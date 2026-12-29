# 구조와 동작

custos는 두 부분이다. 사용자 PC에서 도는 **collector**가 AI 도구들의 사용률을 읽어 보내고, Cloudflare의 **Worker**가 받아 저장한 뒤 대시보드·API·MCP로 보여 준다. PC는 밖으로 보내기만 하고, 포트를 열거나 서버를 띄우지 않는다.

```
 사용자 PC                                                        Cloudflare
┌──────────────────────────────────────────────┐   HTTPS      ┌──────────────────────────────┐
│ Claude Code ─statusLine─> ~/.claude/          │   POST       │ Worker                       │
│                          usage-latest.json ─┐ │   /ingest    │  검증 → KV day:<날짜> 배열    │
│ Codex CLI ──세션 로그──> ~/.codex/sessions ─┤ │  Bearer      │                              │
│ agy ───────`agy usage --json`──────────────┤ ├─────────────>│  GET /            대시보드    │──> 브라우저
│ grok ──────`grok usage --json`─────────────┤ │ INGEST_TOKEN │  GET /api/latest  JSON        │──> 스크립트
│ 기타 ──────command 어댑터──────────────────┘ │              │  POST /mcp        MCP         │──> AI 에이전트
│            collector (custos.mjs, 5분마다)    │              │        (READ_TOKEN)          │
└──────────────────────────────────────────────┘              └──────────────────────────────┘
```

## 1. PC 쪽: 값을 모으는 방법

### 1-1. 도구별로 읽는 곳

| 소스 | 읽는 곳 | 읽는 값 | 읽지 않는 것 |
|---|---|---|---|
| `claude` | `~/.claude/usage-latest.json` (statusLine 스크립트가 씀) | `five_hour`, `seven_day`의 `used_percentage`, `resets_at`, 마지막에 쓴 모델 이름(`model.display_name`). 요금제는 `claude auth status --json`의 `planTier`, `subscriptionType` | `~/.claude/.credentials.json`, 대화 내용, `claude auth status`가 함께 내주는 이메일·조직(출력에 있지만 버린다). 세션 ID는 statusLine 스크립트가 세션을 구분하는 데만 쓰고 원문을 남기거나 보내지 않는다 |
| `codex` | `~/.codex/sessions/**/*.jsonl` 중 가장 최근 파일 | 마지막 `token_count` 이벤트의 `rate_limits`(창별 `used_percent`, `window_minutes`, `resets_at`, `plan_type`), 마지막 `turn_context`의 `model` | `~/.codex/auth.json`, 대화 내용(파일을 읽지만 `rate_limits` 줄 말고는 버린다) |
| `codex` (`mode: app-server`) | `codex app-server`를 잠깐 띄워 JSON-RPC `account/rateLimits/read` 한 번 | 같은 값, 공식 프로토콜 | 다른 요청은 보내지 않는다 |
| `agy-<그룹>` | `agy usage --json` 출력 | 모델 그룹별 `remaining_fraction`, `reset_time`, 그 한도를 같이 쓰는 모델 이름 | 계정 정보 |
| `grok` (실험) | `grok usage --json` 출력 | 출력 안의 사용률 % 필드 | 계정 정보 |
| `command` | 설정한 명령의 표준 출력 | 정해진 JSON 형식 그대로 | — |

**statusLine 스크립트**(`collector/statusline/statusline-usage.mjs`): Claude Code는 응답이 올 때마다 statusLine 명령에 세션 정보를 표준 입력으로 넘긴다. 구독 플랜이면 그 안에 `rate_limits`가 있다. 스크립트는 상태줄을 그리면서 `rate_limits`만 `usage-latest.json`에 덮어쓴다(임시 파일에 쓴 뒤 이름 바꾸기). Claude Code는 새 응답이 없어도(예: 권한 모드를 바꿀 때) statusLine을 다시 실행하고, 이때 쉬던 세션은 마지막 응답 때의 옛 값을 넘긴다. 그래서 파일이 쓰인 지 하루가 안 됐고, 들어온 값의 창이 파일보다 먼저 리셋되거나 같은 창인데 사용률이 더 낮으면 쓰지 않는다. 단, 그 세션이 방금 받은 새 값이면 낮아도 쓴다(요금제 변경, 한도 상향, 이른 초기화). 새 응답이 왔는지는 입력의 `context_window.current_usage`(마지막 API 호출의 토큰 수)로 안다. 세션마다 이 값의 해시를 `~/.claude/usage-sessions/`에 적어 두고, 전에 본 세션에서 이 값이 달라졌으면 방금 응답을 받은 것이다. 첫 응답 전과 `/compact` 뒤의 빈 값은 응답으로 치지 않는다. 처음 보는 세션은 낮은 값을 쓰지 않고 적어만 둔다. Claude Code를 쓰지 않는 동안에는 이 파일이 갱신되지 않으므로 대시보드에 "stale"로 보인다. 값이 틀린 것이 아니라 마지막으로 잰 시각이 오래됐다는 뜻이다. Codex 세션 로그도 같다.

### 1-2. 한 번 도는 순서 (`custos.mjs`)

1. 설정 읽기: `--config`, `CUSTOS_CONFIG`, `collector/custos.config.json` 순. 없으면 기본(`claude`, `codex`). 기본에는 이 PC의 파일을 읽는 어댑터만 둔다. `agy`와 `grok`은 돌 때마다 계정의 사용량을 조회하므로 설정에 넣어야 돈다.
2. 어댑터를 위에서부터 하나씩 실행(각각 시간 제한, 기본 30초). 시간이 지나면 명령을 끝낸다. Windows에서는 `taskkill /T /F`로 `cmd.exe` 아래 프로세스까지 끝낸다(`killTree`).
   - 명령이 설치돼 있지 않으면 건너뛴다. 판단: `ENOENT`, Windows는 실행 전에 `PATH`·`PATHEXT`에서 명령 파일을 찾는다(`onWindowsPath`). 실제 Windows 11에서 `cmd.exe /d /s /c`는 없는 명령에 9009가 아니라 1을 돌려주고 메시지는 언어마다 달라서, 실행 결과로는 구별할 수 없다.
   - Windows에서 명령은 `cmd.exe /d /s /c "<절대 경로> <인자>"`로 직접 부른다(`.cmd` 실행 파일 때문). 명령 이름은 `PATH`의 절대 경로 폴더에서 찾은 파일로 바꾼다(`resolveWindowsCommand`). `cmd.exe`는 현재 폴더를 `PATH`보다 먼저 찾기 때문에, 이름만 넘기면 collector를 손으로 실행한 폴더의 `agy.cmd` 같은 파일이 대신 실행될 수 있다. 인자에 `" % ! ^ & | < >`나 줄바꿈이 있으면 실행하지 않는다.
   - 모든 자식 프로세스: 작업 폴더는 홈 폴더, 환경변수에서 `CUSTOS_*`를 빼고, Windows에서는 `NoDefaultCurrentDirectoryInExePath=1`과 `AGY_CLI_DISABLE_AUTO_UPDATE=true`를 넣는다. 뒤의 것은 agy의 자동 업데이트 확인이 새 콘솔 창을 띄우는 것을 막는다([docs/PROVIDERS.md](docs/PROVIDERS.md)의 agy).
3. 걸러내기:
   - **안 쓰는 AI 숨기기**(`hide_unused`, 기본 켬): 모든 창이 사용률 0%이고 리셋 시각도 없는 소스는 보내지 않는다. 지금 창에서 한 번도 안 쓴 도구라는 뜻이다. 한 번이라도 쓰면 리셋 시각이 생겨 다시 나타난다.
   - **늘 보이기**(`always_show`): 여기 적은 소스 키(예: `["agy-3p"]`)는 안 써도 숨기지 않는다. 아직 안 쓴 다른 모델 한도의 남은 양을 늘 보고 싶을 때 쓴다.
   - `agy`는 `groups`로 보고 싶은 모델 그룹만 고를 수 있다(예: `["gemini"]`).
   - **요금제 라벨**(어댑터 옵션 `plan`): Claude는 `claude auth status --json`에서, Codex는 세션 로그에서 읽는다. Claude 명령은 collector를 켤 때와 그 뒤 하루 한 번만 실행하고, 그 사이에는 메모리에 둔 이름을 쓴다(실패해도 하루 뒤에 다시 읽는다). 도구가 요금제를 알려 주지 않을 때만(agy) 설정에 적은 이름을 `(set by hand)`를 붙여 보낸다. 적어 둔 이름은 요금제를 바꿔도 그대로 남으므로 도구가 알려 준 이름을 이기지 못한다. 둘 다 없으면 비운다.
   - 끄고 싶은 어댑터는 `"enabled": false`.
4. 실패 처리: 어댑터가 실패하면 그 소스만 `{ ok: false, error }`로 보낸다. 오류문은 첫 줄만, 160자까지, 홈 폴더 경로는 `~`로 바꾸고, 명령의 stderr는 빼고 보낸다. stderr 전문은 `--quiet`가 아닐 때 PC 화면에만 찍힌다.
5. 출력: 한 줄 요약(또는 `--json`).
6. 전송: `CUSTOS_URL`이 있으면 `POST <URL>/ingest`, 헤더 `Authorization: Bearer <토큰>`. 토큰은 `CUSTOS_INGEST_TOKEN_FILE`(파일 경로)을 먼저 보고, 없으면 `CUSTOS_INGEST_TOKEN`. 20초 시간 제한.
7. `--every <초>`면 위를 반복한다. 한 번 실패해도 멈추지 않고 다음 주기에 다시 한다.

### 1-3. 예약 실행 (Windows)

`collector/schedule/install-windows-task.ps1`이 로그온 1분 뒤 시작하는 작업을 만든다. 작업은 PowerShell로 `node custos.mjs --quiet --every 300`을 숨김 창으로 띄우고 끝난다. 그래서 작업 상태는 "준비"로 보이고, 실제 수집은 node 프로세스가 한다. 관리자 권한은 쓰지 않는다. 지우기: `-Remove`.

## 2. 서버 쪽: 받고 저장하는 방법

### 2-1. `/ingest`

1. 토큰 확인: `INGEST_TOKEN`(원문) 또는 `INGEST_TOKEN_SHA256`(해시만 저장, 받은 토큰을 해시해 비교). 비교는 상수 시간. 둘 다 없으면 503.
2. 크기 16KB 이하, JSON.
3. 스키마 검증(`core.js validateSnapshot`): `v`=1, `ts`는 서버 시각 기준 하루 전~10분 뒤, 소스 1~12개, 키 `^[a-z0-9][a-z0-9_-]{0,23}$`, 창 6개까지, `used_pct` 0~1000. 문자열은 길이를 자르고 제어 문자·줄바꿈을 공백으로 바꾸고, 보이지 않는 서식 문자(`\p{Cf}`)를 지우고, `|`를 `/`로 바꾼다(MCP 줄 출력이나 대시보드에 가짜 줄·칸을 끼워 넣지 못하게). `plan`·`model`·`models`는 글자·숫자·공백과 `._()+-:/,`만 남긴다.
4. 저장: KV 키 `day:<현지 날짜>`(`TZ_OFFSET_MINUTES` 기준)의 배열 끝에 붙인다. 하루 600개까지, `RETENTION_DAYS`(기본 35일) 뒤 KV가 자동 삭제.

### 2-2. 최신 값 만들기

대시보드·`/api/latest`·MCP `get_usage`는 같은 계산을 쓴다.

1. 어제와 오늘 배열을 시간순으로 읽어 소스마다 가장 최근 값을 남긴다. PC 여러 대가 서로 다른 도구를 보내도 섞이지 않는다.
2. 가장 최근 스냅숏보다 `DROP_AFTER_MINUTES`(기본 60분) 넘게 오래 안 온 소스는 뺀다. collector 설정에서 끈 도구나 지운 도구가 대시보드에 남지 않게 하려는 것이다. PC가 꺼져 모든 소스가 함께 멈추면 아무것도 빠지지 않고 전부 "stale"로 보인다.
3. 창마다 남은 %(`100 - used`), 리셋 시각이 지났는지, 측정이 `STALE_AFTER_MINUTES`(기본 30분)보다 오래됐는지를 붙인다.

대시보드 화면(`dashboard.js`)은 여기에 보기용 규칙만 더한다. API와 MCP 값은 바꾸지 않는다.
- 맨 위 요약 줄: 다 쓴 도구와 돌아오는 시간, 여유가 가장 많은 도구, 가장 빠듯한 도구, 오래된 값·못 읽은 도구 수.
- 카드 순서: 쓸 수 있는 도구 중 가장 빠듯한 창이 적은 순 → 아직 안 쓴 도구 → 오래된 값 → 못 읽은 도구.
- 상태 표시: 다 씀(빨간 "used up"), 오래된 값(점선 "old data · 4h", 막대는 회색, 색으로 여유를 말하지 않음), 못 읽음(빨간 "unavailable"). 오래된 값은 "곧 바닥"(주황)과 다른 표시를 쓴다.
- 남은 %는 정수로, 리셋은 "resets in 2d 15h · 12-21 11:53"처럼 남은 시간과 시각을 함께 보인다. 측정 시각·출처 줄은 카드 맨 아래에 둔다.
- 최근 추세선: 한도마다 저장된 최근 `TREND_DAYS`일(기본 7, 0~7) 기록에서 `trendSeries`가 도구·한도·시간별로 가장 늦은 정상 측정값을 뽑아 서버에서 인라인 SVG로 그린다(`TREND_DAYS=0`이면 끄고 KV도 이틀만 읽는다). 세로 범위는 남은 비율 0~100%로 고정하고, 점이 1개 이하이면 그리지 않으며, 비어 있는 시간은 이어 그리지 않는다. 화면 읽기 프로그램용 짧은 설명(`aria-label`)을 붙이고 기존 CSP(`default-src 'none'`)를 유지한다.

### 2-3. 읽는 길

| 경로 | 인증 | 내용 |
|---|---|---|
| `GET /` | 쿠키 또는 `?key=<READ_TOKEN>` 또는 Bearer | 서버에서 그린 HTML. 스크립트 없음, 5분마다 새로고침 |
| `GET /api/latest` | 같음 | 위 계산 결과 JSON |
| `POST /mcp`, `POST /mcp/<READ_TOKEN>` | Bearer 또는 경로 토큰(`ALLOW_PATH_TOKEN=false`면 Bearer만) | MCP JSON-RPC |
| `GET /health` | 없음 | `ok` |

**대시보드 로그인**: `?key=<READ_TOKEN>`으로 한 번 열면 서버가 쿠키를 심고 `?key=` 없는 주소로 303을 보낸다. 쿠키 값은 `<발급 시각>.<HMAC-SHA256>`이다(키: `SESSION_KEY`, 없으면 읽기 토큰. 메시지: 읽기 토큰의 SHA-256과 발급 시각). 쿠키가 새도 토큰 원문은 드러나지 않는다. 서버는 발급 30일이 지난 쿠키를 거부하고, 읽기 토큰이나 `SESSION_KEY`를 바꾸면 모든 쿠키가 무효가 된다. 읽기 토큰은 `READ_TOKEN_SHA256`로 해시만 둘 수도 있다. 쿠키 속성 `HttpOnly; Secure; SameSite=Strict; Max-Age=30일`.

**MCP**: Streamable HTTP에서 JSON 응답만 쓴다(세션 ID·SSE 없음, 배치 요청 400). `initialize`(2025-11-25, 2025-06-18, 2025-03-26), `ping`, `tools/list`, `tools/call`. 도구 두 개, 모두 읽기 전용:
- `get_usage`: 소스·창마다 한 줄(`시각 | 소스 창 [플랜] | used % | left % | resets 시각 | stale`)과 같은 내용의 구조화 데이터. 서버 안내문과 도구 설명에서 AI 에이전트에게 `agy usage`를 직접 실행하지 말고 이 도구를 쓰라고 알린다(Windows에서 agy의 업데이트 확인이 창을 열 수 있다).
- `get_history`: 최근 `days`일(1~14)을 시간당 1개로 줄인 기록, `source`로 하나만 고를 수 있다.

## 3. 무엇이 어디에 남는가

| 위치 | 내용 | 얼마나 |
|---|---|---|
| PC `~/.claude/usage-latest.json` | Claude 창별 사용률·리셋 시각, 측정 시각, Claude Code 버전 | 다음 응답 때 덮어씀 |
| PC `~/.claude/usage-sessions/*.json` | 세션별 마지막 API 호출 토큰 수의 SHA-256 앞 16자리. 파일 이름은 세션 ID의 SHA-256 앞 16자리(원래 ID는 안 남김). 보내지 않는다 | 8일 동안 안 쓰이면 다음에 새로 적을 때 지움 |
| PC 토큰 파일 또는 환경변수 | `INGEST_TOKEN` | 사용자가 지울 때까지 |
| 전송 중 | 스냅숏 JSON(사용률 %, 리셋·측정 시각, 플랜 이름, `via`, 짧은 오류문) | HTTPS |
| Cloudflare KV | 위 스냅숏 | `RETENTION_DAYS` 뒤 자동 삭제 |
| Cloudflare Worker 시크릿 | `INGEST_TOKEN` 또는 해시, `READ_TOKEN` 또는 해시, `SESSION_KEY` | 바꿀 때까지 |
| Cloudflare 로그 | 기본으로 남기지 않음(Workers Logs·Logpush를 켜지 않으면 요청 주소가 저장되지 않는다) | — |
| 브라우저 | 세션 쿠키(HMAC 값), `?key=`로 처음 연 주소는 방문 기록 | 30일 / 사용자가 지울 때까지 |

보내지 않는 것: 프롬프트, 코드, 대화, 파일 내용, AI 계정 토큰·API 키, 세션 ID, 사용자 이름(오류문의 홈 경로는 `~`로 바꿈).

## 4. 폴더

| 경로 | 역할 |
|---|---|
| `collector/custos.mjs` | CLI. 설정 읽기, 어댑터 실행, 걸러내기, 한 줄 출력, 전송, `--every` 반복 |
| `collector/providers/` | 도구별 어댑터. 파싱은 순수 함수로 export |
| `collector/lib/exec.mjs` | 명령 실행(시간 제한, Windows `cmd.exe` 처리, 설치 여부), 시각·창 이름 도우미 |
| `collector/statusline/` | Claude Code statusLine 스크립트 |
| `collector/schedule/` | Windows 로그온 작업 등록 스크립트 |
| `scripts/release-notes.mjs` | GitHub Release 본문 앞에 `PATCH_NOTES.md`의 해당 버전 절을 붙이는 스크립트. 릴리스가 만들어지면 `release-please.yml`이 실행한다 |
| `worker/src/index.js` | 라우팅, 인증, KV 읽기·쓰기, 최신 값 계산 |
| `worker/src/core.js` | 스냅숏 검증, 요약, 줄 형식, 시간 묶음, 추세 시계열, 상수 시간 비교, 해시·HMAC |
| `worker/src/mcp.js` | MCP 처리와 도구 정의 |
| `worker/src/dashboard.js` | 서버에서 그리는 HTML. CSP `default-src 'none'` |
| `*/test/` | Node 내장 테스트 러너 |

## 5. 스냅숏 형식 (v1)

```json
{
  "v": 1,
  "ts": 1767600000,
  "sources": {
    "claude": { "ok": true, "captured_at": 1767599000, "plan": "Max", "model": "Opus", "via": "statusline",
                "windows": [{ "name": "weekly", "used_pct": 36, "resets_at": 1767800000, "window_mins": 10080 }] },
    "agy-3p": { "ok": true, "captured_at": 1767599900, "plan": null, "models": ["Claude Opus 5.5", "Claude Sonnet 5.5"], "via": "agy usage",
                "windows": [{ "name": "weekly", "used_pct": 0, "resets_at": null, "window_mins": 10080 }] },
    "agy-gemini": { "ok": false, "error": "timed out" }
  }
}
```

`model`(마지막에 쓴 모델, 64자까지)과 `models`(그 한도를 같이 쓰는 모델, 12개·각 48자까지)는 선택 필드다. 없으면 `null`. 사용 가능한 모델 전체 목록은 받지 않는다. 자주 바뀌지 않고, Claude는 목록을 내주는 공식 경로가 없다.

`ts`는 collector가 보낸 시각, `captured_at`은 그 값을 실제로 잰 시각(예: statusLine이 마지막으로 쓴 때)이다. 둘이 다르면 대시보드에 "몇 분 전 측정"으로 보인다.

## 6. 결정

- 의존성 0: collector와 Worker 모두 표준 라이브러리만 쓴다. 설치·공급망 위험을 줄이고 누구나 복사해 쓰게 하려고.
- 공식 경로만: 각 도구가 스스로 남기거나 공식 명령·프로토콜로 내주는 값만 읽는다. OAuth 토큰을 꺼내 비공식 API를 부르지 않는다.
- PC는 밖으로만 보낸다: 로컬 서버나 포트 개방 없이 쓰려고 집계 지점을 Worker에 뒀다.
- 저장은 KV 하나: 5분 주기 단일 쓰기 기준 무료 한도 안. 동시 쓰기가 많아지면 D1로 옮긴다(ROADMAP).
- 보안 판단과 남은 위험은 [SECURITY.md](SECURITY.md).
