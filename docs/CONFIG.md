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

## 바인딩

| 이름 | 종류 | 뜻 |
|---|---|---|
| `USAGE` | KV namespace | 스냅숏 저장. 키 `day:YYYY-MM-DD`에 그날 스냅숏 배열 |

## 시크릿 (`wrangler secret put`)

| 이름 | 쓰는 곳 |
|---|---|
| `INGEST_TOKEN` | collector → `POST /ingest` (`Authorization: Bearer`) |
| `READ_TOKEN` | 대시보드(쿠키 또는 `?key=`), `GET /api/latest`, `/mcp/<READ_TOKEN>` 또는 `Authorization: Bearer` |

## 무료 한도

5분마다 보내면 하루 KV 쓰기 288회다(무료 1,000회/일). 읽기는 대시보드·MCP 호출마다 1~2회, 기록 조회는 일수만큼. 여러 PC에서 보내면 PC 수만큼 쓰기가 늘어난다.
