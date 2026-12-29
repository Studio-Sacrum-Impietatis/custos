# 구현 점검

## 2026-12-18 (0.1 첫 판)

### 확인한 것
- 테스트: `worker` 18개, `collector` 17개 통과(Node 26 LTS, Linux). 파서 테스트는 실제 도구 출력 형식을 그대로 옮긴 예로 했다(계정 정보 제거).
- 데이터 출처, Windows 11에서 실제 확인:
  - Claude Code 2.1.352 statusLine 입력에 `rate_limits.seven_day`가 왔다. `five_hour`는 그때 오지 않았다(문서상 창별로 없을 수 있음).
  - Codex CLI 0.179.0 세션 로그 `token_count` 이벤트의 `rate_limits`. 무료 플랜은 `primary` 30일(43200분) 창 하나, `secondary` 없음.
  - Antigravity CLI 1.6.0 `agy usage --json`: TTY 없이 동작, 토큰 0.
- 공식 근거: Claude Code statusline 문서(`rate_limits`), openai/codex app-server README와 프로토콜 스키마(`account/rateLimits/read`).

- 끝까지 흐름(Windows 11 → Cloudflare Worker): collector가 스냅샷 1개를 `/ingest`로 보내 저장됐고, 대시보드와 MCP `get_usage`가 같은 값을 돌려줬다.

### 고친 것
- Windows에서 `shell: true`에 인자 배열을 넘기면 Node가 실행마다 DEP0190 경고를 냈다. 이제 `cmd.exe /d /s /c`를 직접 부르고 인자는 따옴표로 감싼다. `" % ! ^ & | < >`와 줄바꿈이 든 인자는 거부한다.
- 한국어 Windows에서는 "명령을 찾을 수 없음" 메시지가 영어가 아니라서 설치 안 된 grok이 매번 `n/a`로 찍혔다. 처음에는 cmd.exe 종료 코드 9009로 판단하게 했지만, 한국어 Windows 11 실기에서 `cmd.exe /d /s /c "grok usage --json"`의 종료 코드는 1이었다. 그래서 실행 전에 `PATH`·`PATHEXT`로 명령 파일을 찾아 없으면 건너뛰게 바꿨다(9009 판단은 남겨 둠). 실기 `--dry-run`에서 `note: grok: skipped (command not found: grok)` 확인.
- codex `app-server`가 응답 전에 끝나면 30초를 기다리지 않고 종료 코드와 stderr로 바로 실패를 알린다.

### 아직 확인하지 않은 것
- 위 Windows 수정의 실제 Windows 실행(단위 테스트만 함).
- codex `app-server` 모드: 한 번 시험에서 30초 안에 응답이 없었다. 원인 미확인.
- grok 어댑터: 실제 출력 형식 미확인.

### 보안 점검
- 토큰 비교는 길이와 무관한 상수 시간 비교(`safeEqual`). 빈 토큰은 항상 거부, 시크릿이 없으면 503.
- 입력: 크기 제한 16KB, 스키마 검증, 문자열 길이 제한. 대시보드는 모든 값을 HTML 이스케이프, CSP로 스크립트 금지.
- 쿠키: `HttpOnly; Secure; SameSite=Strict`, 30일.
- 외부 명령: 설정 파일의 명령과 인자만 실행한다. Windows에서 셸 메타문자가 든 인자는 실행하지 않는다.
- 알려진 한계: MCP 주소와 `?key=`에 읽기 토큰이 들어가 브라우저 기록·로그에 남을 수 있다. 읽기 전용 사용률 데이터라 감수하고, 필요하면 Cloudflare Access를 앞에 둔다.

## 2026-12-18 보안 점검

두 갈래로 따로 봤다: 클라우드에서 코드·배포 설정을, 사용자 Windows PC에서 같은 코드와 PC 환경(TLS·프록시 환경변수)을. 결론이 같았다.

### 결론
- AI 계정 자격증명이 custos를 통해 빠져나갈 길은 없다. collector는 `.credentials.json`, `auth.json`을 열지 않고, 사용률 값만 읽어 보낸다.
- 전송 구간: HTTPS, Node가 인증서를 검증한다. PC에 검증을 끄거나 프록시를 거치게 하는 환경변수(`NODE_TLS_REJECT_UNAUTHORIZED`, `NODE_EXTRA_CA_CERTS`, `HTTP(S)_PROXY`, `NODE_OPTIONS`)가 없음을 확인했다.
- 배포된 Worker: 토큰 두 개는 secret 종류로 저장돼 있고, Workers Logs(observability)와 Logpush는 꺼져 있다(Cloudflare API로 확인).
- 공개 레포 기록 전체에 실제 토큰·KV id·계정 이름·PC 경로가 없음을 `git log --all -p`로 확인했다.

### 찾은 것과 조치
| 심각도 | 내용 | 조치 |
|---|---|---|
| 중 | 쓰기 토큰이 설정 과정에서 작업 지시문에 평문으로 들어갔다 | 토큰 교체(운영, 레포 밖) |
| 중 | 쓰기 토큰을 사용자 전역 환경변수에 두면 이후 뜨는 모든 프로그램이 물려받는다 | `CUSTOS_INGEST_TOKEN_FILE` 추가, 문서에서 파일 방식 권장 |
| 중 | 읽기 토큰이 URL에 들어가는 길 2개(`?key=`, `/mcp/<토큰>`) | `ALLOW_PATH_TOKEN=false` 옵션, `?key=`는 첫 방문만(기존) |
| 하 | 대시보드 쿠키 값이 읽기 토큰 원문 | HMAC 값으로 바꿈 |
| 하 | 쓰기 토큰 원문이 Worker 시크릿에 있음 | `INGEST_TOKEN_SHA256`(해시만 저장) 추가 |
| 하 | 쓰기 토큰으로 넣은 문자열에 줄바꿈을 넣어 MCP 줄 출력에 가짜 줄을 만들 수 있음 | 제어 문자·줄바꿈 제거 |
| 하 | 오류문에 홈 경로(사용자 이름)와 stderr가 실려 감 | 첫 줄만, `~`로 바꾸고 stderr 뺌 |
| 하 | statusLine 파일에 세션 ID 저장(전송은 안 함) | 저장하지 않음 |
| 하 | Windows `shell: true` 실행 | 앞 커밋에서 `cmd.exe` 직접 호출로 바꿈 |
| 참고 | workers.dev 하위 도메인이 계정 이름에서 나와 주소로 계정이 추정될 수 있음 | 문서화, 사용자 도메인 권장 |
| 참고 | 무료 플랜 요청·KV 쓰기 한도를 연타로 소진 가능 | 문서화(알려진 한계) |

### 후속 (#3)
- 읽기 토큰도 해시(`READ_TOKEN_SHA256`)로, 쿠키 키는 `SESSION_KEY`로 분리. 운영 Worker는 두 토큰 모두 해시만 두고 `SESSION_KEY`는 Cloudflare 안에서 만들어 넣었다.

### 아직 확인하지 않은 것
- 해시 저장 토큰, HMAC 쿠키, 경로 토큰 끄기는 단위 테스트와 배포 뒤 실제 호출로 확인 예정.

## 2026-12-18 요금제·모델 표시 (#5)

### 바꾼 것
- 스냅숏 소스에 선택 필드 `model`(마지막에 쓴 모델), `models`(그 한도를 같이 쓰는 모델) 추가. 버전은 그대로 v1(옛 collector가 보낸 스냅숏도 그대로 받는다).
- collector: 어댑터 옵션 `plan`(요금제 라벨), 최상위 `always_show`(숨기지 않을 소스 키).
- Claude는 statusLine 입력의 `model.display_name`, Codex는 세션 로그 마지막 `turn_context.model`, agy는 `usage --json`의 그룹별 모델 목록.
- Worker: 검증(문자열 길이·개수 제한, 제어 문자 제거), `/api/latest`·MCP·텍스트 줄·대시보드에 표시.

### 판단 근거
- Claude Code statusLine 문서: 입력에 `model.id`, `model.display_name`, `rate_limits.five_hour`·`seven_day`만 있다. 요금제 이름과 모델별 한도는 없다. 그래서 요금제는 설정 라벨로 받는다. 계정 파일(`~/.claude.json`)은 읽지 않는다.
- Codex app-server 프로토콜 스키마: `account/read`의 `planType`, `model/list`, `account/rateLimits/read`의 `rateLimitsByLimitId`. 실제 무료 계정의 세션 로그는 `limit_id` `codex` 하나라 모델별 한도는 없었다.
- 모델 이름은 공개 정보라 새로 생기는 민감 정보는 없다. 계정·이메일은 여전히 보내지 않는다.

### 확인
- 테스트: `collector` 24개, `worker` 20개 통과(Node 24.x, 26.15.1, Linux).
- Windows 11 실기(병합 전 임시 작업 폴더, 전송 없이 `--dry-run --json`): codex `model` gpt-6-luna, agy-gemini `models` 5개(그룹 `description`의 "Models within this group: …"에서 읽음). agy `usage --json`에는 요금제 필드가 없다.
- 설정 파일에 `providers`가 없으면 아무 어댑터도 돌지 않던 문제를 실기 점검에서 찾아, 기본 어댑터를 쓰게 고쳤다.

## 2026-12-18 대시보드 다듬기 (#7)

### 근거
- 디자인 검수(agy·협의실 의장, 같은 캡처 4장): 오래된 값이 초록 100%로 가장 믿음직해 보임, 오래된 값과 "곧 바닥"이 같은 주황, "다 씀" 상태 표시 없음, 리셋이 절대 시각뿐, 보조 글자 대비, 측정 줄이 흐름을 끊음, 소수·정수 % 섞임, 요약 줄·순서 없음.

### 바꾼 것
- 위 항목을 모두 반영했다(ARCHITECTURE 2-2 끝의 대시보드 규칙). 보조 글자 대비는 밝은 화면 4.5→5.5:1, 어두운 화면 5.8→6.9:1.
- API·MCP 값은 그대로다(정수 반올림·순서는 화면에만).

### 확인
- 테스트: `worker` 21개, `collector` 24개 통과(Node 24, 26.15.1).
- 같은 고정 데이터(다 씀, 빠듯함, 여유, 안 씀, 오래된 값, 못 읽음)로 전·후를 밝은·어두운 화면, 데스크톱·휴대폰에서 캡처해 비교했다(캡처는 레포 밖).

## 2026-12-18 보안 재검토 반영 (#9)

Codex·agy가 앞선 보안 결론(SECURITY.md)을 반박해 보는 검토를 했다. 지적마다 코드를 직접 열어 맞는지 확인한 뒤 고쳤다.

| 지적 | 확인 | 조치 |
|---|---|---|
| Windows에서 명령 이름만 `cmd.exe`에 넘기고 작업 폴더를 정하지 않아, 손으로 실행한 폴더의 `agy.cmd`·`codex.cmd`가 먼저 실행됨(예약 작업은 System32에서 돌아 해당 없음) | 맞음. `cmd.exe`는 현재 폴더를 `PATH`보다 먼저 찾는다 | 절대 경로로 바꿔 실행, 작업 폴더 = 홈, `NoDefaultCurrentDirectoryInExePath=1`, 자식 환경에서 `CUSTOS_*` 제거 |
| 쿠키가 고정 메시지 HMAC이고 서버 만료 검사가 없어 읽기 토큰을 바꿔도 세션이 안 끊김 | 맞음 | 쿠키 v2(발급 시각 + 읽기 토큰 해시를 HMAC), 서버에서 30일 검사. 배포하면 기존 쿠키는 한 번 다시 `?key=`로 들어가야 한다 |
| `cleanText`가 보이지 않는 서식 문자와 `|`를 통과시킴, 새 `model`·`models`가 그 공간을 넓힘 | 맞음 | `\p{Cf}` 제거, `|`→`/`, `plan`·`model`·`models` 허용 문자 목록 |
| collector가 `http://` 주소에도 토큰을 보내고 리다이렉트를 따라감 | 맞음(설정 실수 때 위험) | `https://`만(localhost 예외), 주소 안 계정 거부, `redirect: 'error'` |
| MCP 도구 이름을 일반 객체에서 찾아 `constructor`가 걸림 | 맞음(영향 작음: 내용 없는 응답) | `Object.hasOwn` |
| `SESSION_KEY`가 없으면 503으로 막기 | 채택 안 함 | 키가 없을 때 읽기 토큰(또는 그 해시, 둘 다 시크릿)을 키로 쓴다. 해시만 둔 배포도 쿠키 로그인을 쓸 수 있게 둔다. 운영 배포에는 `SESSION_KEY`가 있다 |

### 확인
- 테스트: `collector` 27개, `worker` 23개 통과(Node 24, 26.15.1). 실제 Windows 실행은 집 PC에서 확인한다.

## 2026-12-19 Windows 터미널 창 깜빡임 (#11)

### 원인
- agy는 마지막 업데이트 확인(`last_check.timestamp`)이 오래되면 `agy usage --json`에서도 업데이트 확인을 한다. 이때 agy 프로세스가 두 단계 더 생기고, 마지막 프로세스가 새 콘솔을 만들어 기본 터미널(Windows Terminal) 창이 열린다. `windowsHide`는 collector가 직접 띄운 프로세스에만 적용된다.
- `--every 300`에서는 3번에 1번(약 15분) 걸렸다. collector에는 15분 값이 없다.

### 바꾼 것
- Windows의 자식 프로세스 환경에 `AGY_CLI_DISABLE_AUTO_UPDATE=true`(agy 공식 문서의 설정)를 넣는다. 예약 작업과 실행 주기는 그대로다.

### 확인
- Windows 11, Antigravity CLI 1.6.1, 프로세스 시작 기록으로 비교:

| 조건 | agy 프로세스 | 터미널 창 |
|---|---|---|
| 최근에 확인함 | 1개 | 없음 |
| 확인한 지 16분 지남 | 3개 | 열림 |
| 16분 지남 + `AGY_CLI_DISABLE_AUTO_UPDATE=true` | 1개 | 없음 |

- 세 경우 모두 사용량 출력은 정상이었다.
- 고친 collector를 백그라운드로 52분(2026-12-19 23:16 ~ 12-20 00:08) 관측했다. 수집 10번 모두 agy 프로세스는 1개였고 터미널 창은 열리지 않았다. 고치기 전에는 22:32, 22:48, 23:03에 열렸다.

## 2026-12-19 옛 상태줄 값, 시간 초과 뒤 남는 프로세스 (#13)

### 원인
- `statusline-usage.mjs`가 측정 시각을 늘 지금으로 적었다. statusLine은 새 응답이 없어도 다시 실행되므로, 쉬던 세션의 옛 값이 다른 세션의 새 값을 덮어쓸 수 있었다.
- Windows에서 명령은 `cmd.exe`를 거쳐 실행되는데, 시간 초과 때 `cmd.exe`만 끝났다. 2초 제한 시험에서 실제 프로세스가 살아 있었다.

### 바꾼 것
- 파일이 쓰인 지 하루가 안 됐고, 들어온 값의 창이 더 먼저 리셋되거나 같은 창인데 사용률이 더 낮으면 파일을 그대로 둔다.
- 시간 초과와 codex `app-server` 정리에서 프로세스 트리를 끝낸다(`killTree`). 명령은 끝났는데 백그라운드 프로세스가 출력을 잡고 있어도 시간 제한에서 기다림을 멈춘다.

### 알려진 한계
- 같은 창에서 사용률이 정말로 내려가면(예: 요금제 변경) 최대 하루 동안 옛 값이 남고 "old data"로 보인다.
- 쉬던 세션의 값이 파일 값과 같거나, 파일이 하루 넘게 오래됐으면 측정 시각이 지금으로 찍힌다.

### 확인
- 테스트: `collector` 33개, `worker` 23개 통과(Windows 11, Node 26.15.1). 시간 초과와 옛 값 테스트는 고치기 전에 실패했다.

## 2026-12-20 버전 관리 (#15)

### 바꾼 것
- release-please를 넣었다. main에 쌓인 커밋으로 릴리스 PR을 만들고, 그 PR을 병합하면 태그, GitHub Release, `CHANGELOG.md`가 생긴다. 첫 버전은 `v0.1.0`이다.
- 코드에 따로 적혀 있던 버전(codex `app-server` 클라이언트 정보, MCP 서버 정보)을 `package.json`에서 읽는다. 두 `package.json`은 release-please가 같이 올린다.

### 알려진 한계
- 릴리스 PR은 GitHub Actions의 기본 토큰으로 만들어져 `test` 워크플로가 돌지 않을 수 있다. 병합 전에 main의 테스트가 통과했는지 본다.

## 2026-12-24 진짜로 내려간 사용률이 하루 동안 막힘 (#26)

### 원인
- 쉬던 세션의 옛 값을 막는 검사(#13)가 "같은 창인데 더 낮으면 옛 값"으로 판단했다. 한도가 늘거나 창 중간에 초기화되면 리셋 시각은 그대로인데 사용률만 내려가서, 새 값도 최대 하루 동안 버렸다. 2026-12-19 기록의 알려진 한계가 실제로 일어났다.

### 바꾼 것
- 세션마다 마지막 API 호출의 토큰 수(`context_window.current_usage`)를 해시로 `~/.claude/usage-sessions/`에 적는다. 쉬는 세션은 이 값이 그대로이므로, 전에 본 세션에서 이 값이 바뀌었으면 방금 받은 응답으로 보고 사용률이 낮아도 쓴다.
- 세션 ID 원문은 남기지 않는다(2026-12-18 보안 검토 결정 유지). 파일 이름과 내용 모두 SHA-256 앞 16자리이고, 보내지 않는다.

### 처음 방법이 실패한 이유
- #27은 세션별 마지막 사용률을 적고, 들어온 값이 다른 세션의 마지막 값과 같으면 옛 값의 반복으로 봤다. 사용률은 정수라 여러 세션이 같은 숫자를 받는 일이 흔하다. 실제 PC에서 다른 세션이 먼저 36%를 적어 둔 탓에 새 세션의 진짜 36%가 버려졌다. 지금 방법은 다른 세션의 값을 보지 않는다.

### 알려진 한계
- 업데이트 전부터 열려 있던 세션은 두 번째 응답부터, 새로 연 세션은 첫 응답부터 낮은 값을 쓴다. 세션 ID나 `current_usage`가 없는 옛 버전은 전처럼 최대 하루 기다린다.
- 보조 에이전트만 일하는 동안에는 주 세션의 토큰 수가 그대로라, 주 세션이 다음 응답을 받을 때 내려간 값을 쓴다.

### 확인
- Claude Code 2.1.357을 가짜 로컬 API에 붙여 대화형으로 실행하고 statusLine 입력을 기록했다(Linux). `current_usage`는 응답마다 바뀌고, 권한 모드 변경에는 그대로였다. 새 세션과 `/clear` 뒤에는 `null`, `/compact` 뒤에는 모두 0이었다. `/resume`으로 다른 대화로 옮기면 그 대화의 마지막 값이 그대로 나왔다.
- 테스트: 여러 세션이 같은 값을 받는 경우, 새 세션의 첫 응답, `/compact`·`/resume`·`/clear` 뒤의 옛 값. 앞의 것은 #27의 스크립트에서 실패한다.
- 이 시험에는 구독 한도(`rate_limits`)가 없었다. 실제 구독 계정에서 끝까지 되는지는 따로 확인한다.

## 2026-12-24 Claude 요금제 이름 자동 읽기 (#26)

### 바꾼 것
- 손으로 적던 Claude 요금제 이름을 공식 명령 `claude auth status --json`에서 읽는다. 도구가 알려 준 이름이 설정의 `plan`보다 우선한다. 적어 둔 이름은 요금제를 바꿔도 남아서, 그 사실을 모르는 사용자에게 틀린 이름을 보여 주기 때문이다.
- 도구가 요금제를 알려 주지 않으면 설정의 `plan`을 `(set by hand)`를 붙여 보이고, 그것도 없으면 비운다. 전에는 Claude 요금제를 모를 때 `subscription`으로 보냈다.
- 예시 설정에서 `claude`의 `plan`을 뺐다.
- 한 줄 출력에서 잰 지 30분이 넘은 값에 `(old data)`를 붙인다. 대시보드와 MCP는 전부터 표시한다.

### 판단 근거
- Windows 11, Claude Code 2.1.357, Ultra 계정에서 실제 출력을 확인했다: `subscriptionType`은 `max`, `planTier`는 `max_20x`. 공식 요금제 페이지(claude.com/pricing)의 Max는 Pro의 5배이고, Max 20x는 2026-10-30에 Ultra로 이름이 바뀌었다(언론 보도로 확인).
- `planTier`와 `subscriptionType`은 공식 문서의 필드 설명에 없다. 이름이나 값이 바뀌면 요금제가 비고 사용률은 그대로 나온다.
- agy `usage --json`에는 요금제 필드가 없다(1.6.1). agy 요금제 이름은 설정에 적어야 보인다.

### 아직 확인하지 않은 것
- `max_5x`와 Pro·Team·Enterprise 계정의 실제 출력.
- 요금제를 바꾼 직후 `claude auth status`가 새 이름을 내기까지 걸리는 시간.

## 2026-12-24 계정 서비스 자동 조회 줄이기 (#34)

### 바꾼 것
- `claude auth status --json`: 5분마다 실행하면 하루 최대 288번이던 것을 collector를 켤 때 한 번, 그 뒤 하루 한 번으로 줄였다. 사용률은 이 PC의 파일에서 읽으므로 전과 같이 실행할 때마다 갱신된다.
- 기본 어댑터에서 `agy`와 `grok`을 뺐다. 설정 파일이 없거나 `providers`가 빠졌을 때, 사용자가 고르지 않은 조회가 5분마다 돌았다. 예시 설정에서도 `agy`를 껐다.
- crontab 예시를 5분마다 새로 실행하는 방식에서 `@reboot`과 `--every 300`으로 바꿨다. 읽은 시각은 메모리에만 있어서, 매번 새로 실행하면 요금제 이름도 매번 읽는다.

### 판단 근거
- 읽기에 실패해도 하루를 기다린다. 실패할 때마다 다시 읽으면 로그아웃된 PC에서 횟수가 예전으로 돌아간다. 그동안 이름은 비거나 설정의 `plan`이 `(set by hand)`와 함께 보인다.

### 확인
- 테스트: 가짜 명령으로 288번 돌려 실행 1번, 하루 뒤 2번째 실행과 새 이름, 실패한 명령도 하루 1번, 기본 어댑터가 `claude`와 `codex`뿐인지. 실제 `agy`와 `grok`은 실행하지 않았다.

### 알려진 한계
- 요금제를 바꾸면 이름은 최대 하루 늦게 바뀐다. collector를 다시 시작하면 바로 읽는다.
- 예전 crontab 줄을 그대로 쓰면 요금제 이름을 실행할 때마다 읽는다.

## 2026-12-29 대시보드 7일 추세선 (#38)

### 바꾼 것
- `worker/src/core.js`: 스냅숏 목록에서 소스·한도·시간별로 가장 늦은 정상 측정값을 골라 남은 비율(0~100%) 시계열을 만드는 `trendSeries`를 추가했다(`ok: false` 제외, 초과 사용률은 0%로 고정, `Object.create(null)`로 프로토타입 이름 충돌 방지).
- `worker/src/index.js`: `TREND_DAYS` 환경 변수(기본 7, 0~7 정수, 잘못된 값은 7)를 추가했다. `GET /`에서 `TREND_DAYS`가 0이면 추세선을 그리지 않고 KV도 이틀만 읽으며, 1~7이면 `TREND_DAYS + 1`일 KV 키를 병렬로 읽어 최신 스냅숏(최근 이틀)과 추세선(`trendSeries`)을 만든다. `hourlyDownsample`을 거치지 않고 스냅숏을 바로 `trendSeries`에 넘겨, 여러 PC가 같은 시간에 서로 다른 도구를 보내거나 한 시간의 마지막 읽기만 실패해도 기록이 빠지지 않는다. `/api/latest`, MCP 응답(`hourlyDownsample` 포함), 대시보드 CSP는 바꾸지 않았다.
- `worker/src/dashboard.js`: 한도 행마다 서버에서 만든 인라인 SVG 추세선(`renderTrend`)을 넣었다. 세로축은 0~100%로 고정하고, 점이 1개 이하이면 그리지 않으며, 비어 있는 시간은 선을 끊고 고립된 점은 점으로 표시한다. `role="img"`와 `aria-label`(이스케이프 적용)을 붙이고, 오래된 값(`muted`) 행은 막대와 같이 회색으로 그린다.

### 확인
- 테스트: `cd worker && npm test` 30개 통과(기록 없음, 한 점, 중간이 빈 기록, 한도 초기화, 라벨 이스케이프, 다중 PC·마지막 실패 보존, `TREND_DAYS` 0/3/잘못된 값과 KV 읽기 횟수, CSP·`/api/latest`·MCP 불변 포함). 로컬 Node가 22.23.5이므로 Node 24·26 실행은 PR CI로 확인한다.
- 지어낸 표본 데이터로 넓은 화면(1280×900)과 휴대폰 너비(375×812)에서 가로 넘침 없음과 추세선 렌더링을 확인했다(캡처는 레포 밖).

## 2026-12-29 릴리스 본문 패치노트 스크립트 (#33)

- `scripts/release-notes.mjs`와 테스트(`collector/test/release-notes.test.mjs`)를 추가해 `PATCH_NOTES.md`의 해당 버전 절을 릴리스 본문 자동 목록 앞에 붙인다(의존성·네트워크·`gh` 호출 없음, 로컬 Node `v22.23.5`에서 `collector` 56개·`worker` 30개 통과 및 `v0.1.1`·`v0.3.0` 확인, Node 24+는 PR CI 확인).
- `release-please.yml`이 릴리스를 만든 뒤 그 태그를 받아 이 스크립트를 돌리고 `gh release edit`로 본문을 바꾼다. 스크립트가 실패하거나 결과가 비면 멈추고, 자동으로 만들어진 본문은 그대로 남는다. 새 비밀값과 권한은 없다(`contents: write`는 원래 있었음).
- 확인 전: 실제 릴리스에서의 실행. 다음 릴리스(0.4.0) 때 본다. 워크플로의 명령은 v0.3.0 본문으로 `gh release edit`만 빼고 로컬에서 돌렸고, 제목 줄이 없는 본문에서는 종료 코드 1로 멈췄다.

## 2026-12-29 심볼릭 링크 경로로 collector 실행 시 무응답 종료 수정 (#43)

- `collector/custos.mjs`: 끝의 실행 판정을 `scripts/release-notes.mjs`와 같은 `isMainModule()`(`realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))`, `argv[1]`이 없거나 예외가 나면 `false`)로 바꿨다.
- `collector/test/custos.test.mjs`: 직접 실행, 폴더·파일 심볼릭 링크 실행(폴더는 `'junction'`, 파일 링크만 권한 예외 시 건너뜀), 다른 모듈에서의 `import`, `argv[1]`이 없거나 없는 파일일 때의 `--help` 동작을 검증하는 테스트 5개를 추가했다.
- 확인(`v24.24.0`, Linux): `collector` 63개·`worker` 30개 테스트 통과. `--help` 실행 비교(모두 종료 코드 0): 고치기 전 직접 실행 153바이트, 폴더·파일 심볼릭 링크 각 0바이트 → 고친 뒤 직접 실행·폴더 심볼릭 링크·파일 심볼릭 링크 모두 153바이트.
- 확인 전: Windows에서의 실제 실행.
