# custos

여러 AI 코딩 도구의 플랜 사용량(5시간·주간 한도에서 쓴 %와 남은 %, 리셋 시각)을 한곳에 모아 보는 작은 모니터다. 사람은 웹 대시보드로 가끔 보고, AI 에이전트는 MCP 도구로 같은 숫자를 읽는다.

Claude, Gemini, Codex를 같이 굴리다 보면 "어느 쪽 한도가 남았나"를 도구마다 따로 열어 봐야 한다. [ai-bigband](https://github.com/Studio-Sacrum-Impietatis/ai-bigband) 방식처럼 리드 에이전트 하나에 보조 모델 여럿을 붙여 쓰는 환경에서, 일을 어느 모델에 넘길지 정할 때 쓰려고 만들었다.

> custos: 라틴어로 "지키는 사람".

## 지원하는 도구

| 도구 | 읽는 곳 | 모델 호출 | 상태 |
|---|---|---|---|
| Claude Code (구독) | statusLine 입력의 `rate_limits`를 파일로 남긴 것 | 없음 | 동작 확인 |
| Codex CLI | 세션 로그(`~/.codex/sessions`)의 마지막 `rate_limits` | 없음 | 동작 확인 |
| Codex CLI (실시간) | `codex app-server`의 `account/rateLimits/read` | 없음 | 실험 |
| Antigravity CLI (`agy`) | `agy usage --json` | 없음 | 동작 확인, 설정에서 켜야 함 |
| Grok Build CLI | `grok usage --json` | 없음 | 실험 (출력 형식 미확인), 설정에서 켜야 함 |
| 그 밖의 도구 | JSON을 출력하는 아무 명령 (`command` 어댑터) | 도구에 따라 | - |

"동작 확인"은 Windows 11에서 그 값이 실제로 나오는 것을 확인했다는 뜻이다. 다른 OS는 경로만 다르고 같은 방식이지만 아직 확인하지 않았다. README의 예시 숫자는 설명용이다.

## 구성

```
PC (collector)  --POST /ingest-->  Cloudflare Worker + KV  <--GET /--  브라우저
  claude / codex / agy / grok                               <--POST /mcp--  AI 에이전트
```

- `collector/`: 사용자 PC에서 도는 Node 스크립트. 의존성 없음. 도구마다 어댑터 하나(`providers/*.mjs`).
- `worker/`: Cloudflare Worker. 스냅숏 저장, 대시보드, 원격 MCP 서버. 의존성 없음.
- PC는 밖으로 보내기만 한다. PC 포트를 열지 않는다.

서버 없이 collector만 써도 된다. `node collector/custos.mjs`는 지금 값을 한 줄로 출력한다.

```
claude[Max] weekly 64% left (reset 01-08 12:00) @01-05 10:12 | codex[plus] 5h 88% left (reset 01-05 13:40), weekly 71% left (reset 01-09 09:00) @01-05 10:05 | agy-gemini weekly 52% left (reset 01-07 16:11), 5h 90% left (reset 01-05 14:50) @01-05 10:15
```

## 설치

### 1. collector (사용자 PC)

Node 24 이상이 필요하다. 최신 LTS(26)를 권장한다.

```
git clone https://github.com/Studio-Sacrum-Impietatis/custos
cd custos/collector
node custos.mjs --dry-run
```

기본으로 Claude Code와 Codex CLI만 읽는다. Antigravity와 Grok은 돌 때마다 계정의 사용량을 조회하므로 설정에 직접 넣어야 켜진다. 명령이 설치돼 있지 않은 도구는 건너뛴다(`skipped`). 어댑터를 고르거나 옵션을 바꾸려면 `custos.config.example.json`을 `custos.config.json`으로 복사해 고친다. 옵션은 [docs/PROVIDERS.md](docs/PROVIDERS.md).

**Claude Code**는 statusLine 스크립트가 있어야 숫자가 생긴다.

1. `collector/statusline/statusline-usage.mjs`를 `~/.claude/statusline-usage.mjs`로 복사한다. custos를 업데이트하면 다시 복사한다. 스크립트는 `~/.claude/usage-sessions/`에 세션마다 새 응답이 왔는지 구분할 해시도 적는다(보내지 않음).
2. `~/.claude/settings.json`에 넣는다.
   ```json
   "statusLine": { "type": "command", "command": "node ~/.claude/statusline-usage.mjs" }
   ```
3. Claude Code 대화형 세션에서 응답을 한 번 받으면 `~/.claude/usage-latest.json`이 생긴다.

이 값은 claude.ai Pro·Max·Ultra 구독에서만 오고, 세션의 첫 응답 뒤에 온다. 한도는 계정 공통이라 다른 기기나 웹에서 쓴 양도 들어 있지만, 파일은 이 PC의 대화형 세션이 응답을 받을 때만 갱신된다. 요금제 이름은 Claude Code에서 자동으로 읽으므로 적을 필요가 없다. 이미 statusLine을 쓰고 있다면 그 스크립트에 `rate_limits` 저장 부분만 옮겨 넣으면 된다.

### 2. Worker (Cloudflare 무료 플랜으로 충분)

```
cd worker
cp wrangler.toml.example wrangler.toml
npx wrangler kv namespace create USAGE
npx wrangler secret put INGEST_TOKEN_SHA256
npx wrangler secret put READ_TOKEN
npx wrangler deploy
```

- `kv namespace create`가 알려 주는 id를 `wrangler.toml`에 넣는다.
- 쓰기 토큰은 collector를 돌릴 PC에서 만들고 Worker에는 해시만 넣는다. 만드는 명령은 [SECURITY.md](SECURITY.md) 운영 권장 2번. 원문을 그대로 쓰려면 `INGEST_TOKEN`을 넣어도 된다.
- 읽기 토큰은 긴 임의 문자열로 만든다. 예: `node -e "console.log(crypto.randomBytes(32).toString('base64url'))"`
- 설정값은 [docs/CONFIG.md](docs/CONFIG.md).

### 3. collector가 Worker로 보내게 하기

저장소나 설정 파일에 토큰을 적지 않는다.

- `CUSTOS_URL`: Worker 주소 (예: `https://custos.<your-subdomain>.workers.dev`)
- `CUSTOS_INGEST_TOKEN_FILE`: 쓰기 토큰이 든 파일 경로(권장). 본인만 읽을 수 있는 곳에 둔다.
- 또는 `CUSTOS_INGEST_TOKEN`: 토큰 값. 사용자 전역 환경변수에 두면 다른 프로그램도 물려받으니 권하지 않는다([SECURITY.md](SECURITY.md)).

주기 실행:

- Windows: `powershell -File collector/schedule/install-windows-task.ps1` (로그온 때 숨김으로 시작해 5분마다 보냄)
  - **터미널 창**: 시작할 때(로그온, 다시 시작) 창이 한 번 떴다 사라질 수 있다. 그 뒤로 custos는 창을 열지 않는다.
  - 그 뒤에도 가끔 창이 뜨면 custos 밖에서 실행한 `agy`일 수 있다. agy는 약 15분에 한 번 업데이트를 확인하면서 창을 연다. 모든 agy 실행에서 끄려면 `setx AGY_CLI_DISABLE_AUTO_UPDATE true`를 실행하고 agy를 쓰는 프로그램을 다시 연다. 대신 agy가 스스로 업데이트되지 않으니 가끔 `agy update`를 실행한다.
- macOS·Linux: `@reboot CUSTOS_URL=... CUSTOS_INGEST_TOKEN_FILE=... node /path/to/custos/collector/custos.mjs --quiet --every 300` (crontab, PC를 켤 때 시작해 5분마다 보냄). `*/5`로 매번 새로 실행하면 Claude 요금제 이름도 매번 다시 읽는다.

## 보기

- 대시보드: `https://<worker>/?key=<READ_TOKEN>`을 한 번 열면 쿠키가 생기고 주소에서 key가 빠진다. 5분마다 새로 고친다.
- JSON: `GET /api/latest` (`Authorization: Bearer <READ_TOKEN>`)
- MCP: 헤더를 넣을 수 있는 클라이언트는 `https://<worker>/mcp` + `Authorization: Bearer <READ_TOKEN>`, 못 넣는 클라이언트는 `https://<worker>/mcp/<READ_TOKEN>`을 원격 MCP 서버로 추가한다(Streamable HTTP). 도구는 `get_usage`, `get_history` 두 개, 둘 다 읽기 전용.

## 버전과 업데이트

[Releases](https://github.com/Studio-Sacrum-Impietatis/custos/releases)에 버전별로 바뀐 점이 있고, 쓰는 사람에게 달라진 점만 추린 글은 [패치노트](PATCH_NOTES.md)에 있다. 버전은 [유의적 버전](https://semver.org/lang/ko/)을 따르고, collector와 Worker가 같은 번호를 쓴다. 1.0 전에는 가운데 숫자가 오르면(`0.1` → `0.2`) 설정이나 형식이 바뀌었을 수 있으니 릴리스 노트를 먼저 읽는다. 쓰고 있는 버전은 `collector/package.json`의 `version`에 있다.

업데이트:

```
git fetch --tags
git checkout <태그>
```

그다음 세 가지를 새 버전으로 맞춘다.

1. `collector/statusline/statusline-usage.mjs`를 `~/.claude/`에 다시 복사한다.
2. 주기 실행 중인 collector를 다시 시작한다.
3. `worker/`에서 `npx wrangler deploy`를 실행한다.

## 보안

- 보내는 것은 사용률 %, 리셋·측정 시각, 플랜 이름, 짧은 오류문뿐이다. 프롬프트, 코드, 대화, AI 계정 토큰·API 키는 읽지도 보내지도 않는다.
- 쓰기·읽기 토큰을 나눴고, 쓰기 토큰은 Worker에 해시로만 둘 수 있다. 대시보드 쿠키에는 토큰 원문 대신 HMAC 값이 들어간다.
- 전송은 HTTPS, 인증서 검증을 끄는 옵션은 없다.
- 위협 모델, 토큰 다루는 법, 알려진 한계, 취약점 알리는 곳: [SECURITY.md](SECURITY.md). 데이터 흐름 전체: [ARCHITECTURE.md](ARCHITECTURE.md).

## 다른 AI 도구 붙이기

`collector/providers/`에 파일 하나를 추가하고 `custos.mjs`의 `PROVIDERS`에 등록한다. 어댑터는 `collect(options)`에서 `{ sources: { <key>: { ok, captured_at, plan, model, models, via, windows: [{ name, used_pct, resets_at, window_mins }] } } }`(`model`, `models`는 선택)를 돌려주면 된다. 코드를 고치기 싫으면 `command` 어댑터로 같은 JSON을 출력하는 명령을 연결한다. 자세한 형식은 [docs/PROVIDERS.md](docs/PROVIDERS.md).

## 개발

```
cd worker && npm test
cd collector && npm test
```

Node 내장 테스트 러너만 쓴다. 구조는 [ARCHITECTURE.md](ARCHITECTURE.md), 할 일은 [ROADMAP.md](ROADMAP.md), 점검 기록은 [IMPLEMENTATION_AUDIT.md](IMPLEMENTATION_AUDIT.md).

## English summary

custos collects plan usage (percent used and left per limit window, reset time) from Claude Code, Codex CLI, Antigravity CLI and Grok Build CLI on your machine, pushes it to a tiny Cloudflare Worker, and shows it on a web dashboard and through a read-only remote MCP server. No dependencies, no model calls, no unofficial APIs. Run `node collector/custos.mjs` for a one-line local readout. MIT licensed.

## 라이선스

MIT. [LICENSE](LICENSE)

## 후원

이 도구가 쓸모 있었다면 [GitHub Sponsors](https://github.com/sponsors/VinylStage)로 후원할 수 있다.
