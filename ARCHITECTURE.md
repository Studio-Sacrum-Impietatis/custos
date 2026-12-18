# 구조

## 흐름

1. collector(`collector/custos.mjs`)가 켜진 어댑터를 차례로 돌려 스냅숏 하나를 만든다.
2. `CUSTOS_URL`이 있으면 `POST /ingest`로 보낸다. 없으면 한 줄로 출력만 한다.
3. Worker가 검증한 뒤 KV `day:<현지 날짜>` 배열 끝에 붙인다(하루 600개까지, `RETENTION_DAYS` 뒤 만료).
4. 대시보드·`/api/latest`·MCP `get_usage`는 어제와 오늘 기록을 합쳐 소스마다 가장 최근 값을 보여 준다. 그래서 PC 여러 대가 서로 다른 도구를 보내도 섞이지 않는다.
5. `get_history`는 최근 N일(최대 14일)을 시간당 1개로 줄여 돌려준다.

## 폴더

| 경로 | 역할 |
|---|---|
| `collector/custos.mjs` | CLI. 설정 읽기, 어댑터 실행, 한 줄 출력, 전송, `--every` 반복 |
| `collector/providers/` | 도구별 어댑터. 파싱은 순수 함수로 export |
| `collector/lib/exec.mjs` | 명령 실행(시간 제한, Windows 셸 처리), 시각·창 이름 도우미 |
| `collector/statusline/` | Claude Code statusLine 스크립트. 상태줄을 그리며 `rate_limits`를 파일로 남김 |
| `collector/schedule/` | Windows 로그온 작업 등록 스크립트 |
| `worker/src/index.js` | 라우팅, 인증, KV 읽기·쓰기 |
| `worker/src/core.js` | 스냅숏 검증, 요약, 줄 형식, 시간 묶음, 상수 시간 비교 |
| `worker/src/mcp.js` | MCP(Streamable HTTP, JSON 응답만) 처리와 도구 정의 |
| `worker/src/dashboard.js` | 서버에서 그리는 HTML. 스크립트 없음, CSP `default-src 'none'` |
| `*/test/` | Node 내장 테스트 러너 |

## 스냅숏 형식 (v1)

```json
{
  "v": 1,
  "ts": 1767600000,
  "sources": {
    "claude": { "ok": true, "captured_at": 1767599000, "plan": "subscription", "via": "statusline",
                "windows": [{ "name": "weekly", "used_pct": 36, "resets_at": 1767800000, "window_mins": 10080 }] },
    "agy-gemini": { "ok": false, "error": "timed out" }
  }
}
```

검증 규칙(`core.js validateSnapshot`): 16KB 이하, `v`=1, `ts`는 서버 시각 기준 하루 전~10분 뒤, 소스 1~12개, 키 `^[a-z0-9][a-z0-9_-]{0,23}$`, 창 6개까지, `used_pct` 0~1000. 문자열은 길이를 자른다.

## HTTP

| 경로 | 메서드 | 인증 | 응답 |
|---|---|---|---|
| `/health` | 아무거나 | 없음 | `ok` |
| `/ingest` | POST | `INGEST_TOKEN` | `{ok, stored, count}` |
| `/` | GET | `READ_TOKEN`(쿠키, `?key=`, Bearer) | 대시보드. `?key=`로 오면 쿠키를 심고 303 |
| `/api/latest` | GET | `READ_TOKEN` | 요약 JSON |
| `/mcp`, `/mcp/<token>` | POST | `READ_TOKEN`(경로 또는 Bearer) | JSON-RPC |

## MCP

- 지원: `initialize`(2025-11-25, 2025-06-18, 2025-03-26), `ping`, `tools/list`, `tools/call`. 알림은 202.
- 상태를 두지 않는다(세션 ID 없음, SSE 없음). 배치 요청은 400.
- 도구: `get_usage`(인자 없음), `get_history`(`days` 1~14, `source`).

## 결정

- 의존성 0: collector와 Worker 모두 표준 라이브러리만 쓴다. 설치·공급망 위험을 줄이고 누구나 복사해 쓰게 하려고.
- 공식 경로만: 각 도구가 스스로 남기거나 공식 명령·프로토콜로 내주는 값만 읽는다. OAuth 토큰을 꺼내 비공식 API를 부르지 않는다.
- PC는 밖으로만 보낸다: 로컬 서버나 포트 개방 없이 쓰려고 집계 지점을 Worker에 뒀다.
- 저장은 KV 하나: 5분 주기 단일 쓰기 기준 무료 한도 안. 동시 쓰기가 많아지면 D1로 옮긴다(ROADMAP).
