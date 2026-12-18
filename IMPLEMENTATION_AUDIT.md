# 구현 점검

## 2026-12-18 (0.1 첫 판)

### 확인한 것
- 테스트: `worker` 14개, `collector` 14개 통과(Node 22·26 LTS, Linux). 파서 테스트는 실제 도구 출력 형식을 그대로 옮긴 예로 했다(계정 정보 제거).
- 데이터 출처, Windows 11에서 실제 확인:
  - Claude Code 2.1.352 statusLine 입력에 `rate_limits.seven_day`가 왔다. `five_hour`는 그때 오지 않았다(문서상 창별로 없을 수 있음).
  - Codex CLI 0.179.0 세션 로그 `token_count` 이벤트의 `rate_limits`. 무료 플랜은 `primary` 30일(43200분) 창 하나, `secondary` 없음.
  - Antigravity CLI 1.6.0 `agy usage --json`: TTY 없이 동작, 토큰 0.
- 공식 근거: Claude Code statusline 문서(`rate_limits`), openai/codex app-server README와 프로토콜 스키마(`account/rateLimits/read`).

- 끝까지 흐름(Windows 11 → Cloudflare Worker): collector가 스냅샷 1개를 `/ingest`로 보내 저장됐고, 대시보드와 MCP `get_usage`가 같은 값을 돌려줬다.

### 고친 것
- Windows에서 `shell: true`에 인자 배열을 넘기면 Node가 실행마다 DEP0190 경고를 냈다. 이제 `cmd.exe /d /s /c`를 직접 부르고 인자는 따옴표로 감싼다. `" % ! ^ & | < >`와 줄바꿈이 든 인자는 거부한다.
- 한국어 Windows에서는 "명령을 찾을 수 없음" 메시지가 영어가 아니라서 설치 안 된 grok이 매번 `n/a`로 찍혔다. 이제 메시지 대신 cmd.exe 종료 코드 9009로 판단해 건너뛴다.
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
