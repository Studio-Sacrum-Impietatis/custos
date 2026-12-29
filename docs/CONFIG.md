# Worker 설정

`worker/wrangler.toml`(예시: `wrangler.toml.example`)의 값과 시크릿. 설정 파일에는 주석을 두지 않고 여기서 설명한다.

## vars

| 이름 | 뜻 | 기본 |
|---|---|---|
| `TZ_OFFSET_MINUTES` | 대시보드 시각과 날짜 묶음 기준 시간대(UTC와의 차, 분). 한국은 `540` | `0` |
| `STALE_AFTER_MINUTES` | 측정 뒤 이 시간이 지나면 "오래됨"으로 표시 | `30` |
| `RETENTION_DAYS` | 날짜별 기록 보관 일수(KV 만료) | `35` |
| `WARN_LEFT_PERCENT` | 남은 %가 이 값 이하이면 주황, 그 1/3 이하이면 빨강 | `30` |
| `DASHBOARD_TITLE` | 대시보드 제목 | `custos` |
| `DROP_AFTER_MINUTES` | 가장 최근 스냅숏보다 이만큼 넘게 안 온 소스는 최신 값에서 뺀다(collector에서 끈 도구 정리) | `60` |
| `ALLOW_PATH_TOKEN` | `false`면 MCP에서 `/mcp/<토큰>` 경로 인증을 끄고 Bearer만 받는다 | `true` |
| `TREND_DAYS` | 대시보드 추세선 일수(0~7 정수). `0`이면 추세선을 그리지 않고 KV도 이틀만 읽는다. 범위 밖이거나 숫자가 아니면 `7` | `7` |

## 바인딩

| 이름 | 종류 | 뜻 |
|---|---|---|
| `USAGE` | KV namespace | 스냅숏 저장. 키 `day:YYYY-MM-DD`에 그날 스냅숏 배열 |

## 시크릿 (`wrangler secret put`)

| 이름 | 쓰는 곳 |
|---|---|
| `INGEST_TOKEN` | collector → `POST /ingest` (`Authorization: Bearer`) |
| `INGEST_TOKEN_SHA256` | `INGEST_TOKEN` 대신 쓰는 토큰의 SHA-256(16진수). 있으면 이것을 쓴다. 토큰 원문을 Worker에 두지 않는 방법([SECURITY.md](../SECURITY.md)) |
| `READ_TOKEN` | 대시보드(`?key=`로 한 번, 그 뒤 HMAC 쿠키), `GET /api/latest`, `/mcp/<READ_TOKEN>` 또는 `Authorization: Bearer` |
| `READ_TOKEN_SHA256` | `READ_TOKEN` 대신 쓰는 읽기 토큰의 SHA-256(16진수). 있으면 이것을 쓴다 |
| `SESSION_KEY` | 대시보드 쿠키 HMAC 키. 없으면 읽기 토큰(또는 그 해시)을 키로 쓴다. 따로 두면 Cloudflare 안에서만 만들고 아무도 몰라도 된다 |

## 무료 한도

5분마다 보내면 하루 KV 쓰기 288회다(무료 1,000회/일). 읽기는 `/api/latest`·MCP `get_usage` 호출마다 2회, 대시보드(`GET /`)는 `TREND_DAYS`가 `0`이면 2회, 1~7이면 `TREND_DAYS + 1`회(기본 8회), MCP `get_history`는 일수만큼. 여러 PC에서 보내면 PC 수만큼 쓰기가 늘어난다. 도구나 PC가 많아 대시보드에서 Workers 무료 요금제의 요청당 CPU 한도(10ms)를 넘어 오류 1102가 나오면 `TREND_DAYS`를 줄이거나 `0`으로 끈다.
