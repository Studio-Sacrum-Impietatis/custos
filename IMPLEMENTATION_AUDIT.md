# 구현 점검

## 2026-12-18 (0.1 첫 판)

### 확인한 것
- 테스트: `worker` 14개, `collector` 10개 통과(Node 22, Linux). 파서 테스트는 실제 도구 출력 형식을 그대로 옮긴 예로 했다(계정 정보 제거).
- 데이터 출처, Windows 11에서 실제 확인:
  - Claude Code 2.1.352 statusLine 입력에 `rate_limits.seven_day`가 왔다. `five_hour`는 그때 오지 않았다(문서상 창별로 없을 수 있음).
  - Codex CLI 0.179.0 세션 로그 `token_count` 이벤트의 `rate_limits`. 무료 플랜은 `primary` 30일(43200분) 창 하나, `secondary` 없음.
  - Antigravity CLI 1.6.0 `agy usage --json`: TTY 없이 동작, 토큰 0.
- 공식 근거: Claude Code statusline 문서(`rate_limits`), openai/codex app-server README와 프로토콜 스키마(`account/rateLimits/read`).

### 아직 확인하지 않은 것
- collector 전체 실행과 Worker 배포 뒤 끝까지 흐름(시험 예정).
- codex `app-server` 모드: 한 번 시험에서 30초 안에 응답이 없었다. 원인 미확인.
- grok 어댑터: 실제 출력 형식 미확인.

### 보안 점검
- 토큰 비교는 길이와 무관한 상수 시간 비교(`safeEqual`). 빈 토큰은 항상 거부, 시크릿이 없으면 503.
- 입력: 크기 제한 16KB, 스키마 검증, 문자열 길이 제한. 대시보드는 모든 값을 HTML 이스케이프, CSP로 스크립트 금지.
- 쿠키: `HttpOnly; Secure; SameSite=Strict`, 30일.
- 알려진 한계: MCP 주소와 `?key=`에 읽기 토큰이 들어가 브라우저 기록·로그에 남을 수 있다. 읽기 전용 사용률 데이터라 감수하고, 필요하면 Cloudflare Access를 앞에 둔다.
