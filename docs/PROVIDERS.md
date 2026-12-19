# 어댑터(provider)

collector는 `custos.config.json`의 `providers` 배열을 위에서부터 실행한다. 파일이 없거나 파일에 `providers`가 없으면 `claude`, `codex`, `agy`, `grok`을 기본 옵션으로 돌린다. 명령이 설치돼 있지 않은 도구는 건너뛴다.

최상위 옵션 `hide_unused`(기본 `true`): 모든 창이 사용률 0%이고 리셋 시각이 없는 소스는 보내지 않는다. 지금 창에서 쓰지 않은 도구를 대시보드에서 빼려는 것이다. 쓰기 시작하면 리셋 시각이 생겨 다시 나타난다. 끄려면 `"hide_unused": false`.

공통 옵션

| 키 | 뜻 | 기본 |
|---|---|---|
| `type` | 어댑터 이름 | 필수 |
| `key` | 대시보드에 보일 이름(소문자, 숫자, `-`, `_`, 24자까지) | 어댑터 이름 |
| `enabled` | `false`면 건너뜀 | `true` |
| `command` | 실행할 명령 | 어댑터별 |
| `timeout_ms` | 명령 제한 시간 | 30000 |
| `plan` | 대시보드에 보일 요금제 이름(예: `"Max"`). 도구가 보낸 값보다 우선 | 없음 |

최상위 옵션 `always_show`: `hide_unused`와 상관없이 늘 보낼 소스 키 목록(예: `["agy-3p"]`). 키는 `--dry-run` 출력의 `hidden` 줄에서 확인한다.

## claude

| 키 | 뜻 | 기본 |
|---|---|---|
| `snapshot_file` | statusLine 스크립트가 쓰는 파일 | `~/.claude/usage-latest.json` |

창: `5h`(rate_limits.five_hour), `weekly`(rate_limits.seven_day). Claude Code가 보내지 않은 창은 빠진다. `model`은 statusLine 입력의 `model.display_name`(마지막에 쓴 모델)이다. statusLine에는 요금제 이름이 없어서 `plan`은 `subscription`으로 오고, 설정의 `plan`으로 바꿀 수 있다.

## codex

| 키 | 뜻 | 기본 |
|---|---|---|
| `mode` | `session-log` 또는 `app-server` | `session-log` |
| `sessions_dir` | 세션 로그 폴더 | `$CODEX_HOME/sessions` 또는 `~/.codex/sessions` |
| `app_server_args` | `app-server` 모드에서 넘길 인자 | `["app-server"]` |

- `session-log`: 가장 최근 세션 파일의 마지막 `token_count` 이벤트에서 `rate_limits`를 읽는다. 마지막으로 codex를 실행한 시점의 값이다. 같은 파일의 마지막 `turn_context`에서 `model`을 읽는다.
- `app-server`: `codex app-server`를 잠깐 띄워 `initialize` → `account/rateLimits/read`를 부른다. 메시지를 보내지 않으므로 토큰을 쓰지 않는다. 실험 상태다.
- 창 이름은 길이로 정한다: 300분 `5h`, 10080분 `weekly`, 43200분 `30d`, 그 밖은 `<분>m`. 무료 플랜은 30일 창 하나만 오는 것을 확인했다.

## agy (Antigravity CLI)

`agy usage --json`의 `command.data.groups[].buckets[]`를 읽는다. 모델 그룹마다 소스 하나를 만든다(`agy-gemini`, `agy-3p` 등). `remaining_fraction`을 사용률로 바꾼다. 리셋 시각이 없는 창은 아직 쓰지 않은 창이다. 그룹에 모델 목록(`models` 배열 또는 `description` 글)이 있으면 `models`로 보낸다(이 한도를 같이 쓰는 모델).

| 옵션 | 뜻 | 기본 |
|---|---|---|
| `groups` | 보낼 그룹 이름 목록(예: `["gemini"]`). 없으면 전부 | 없음 |
| `command` | 실행 파일 | `agy` |

Windows에서는 collector가 부르는 agy의 자동 업데이트 확인을 끈다(`AGY_CLI_DISABLE_AUTO_UPDATE=true`). 이 확인이 따로 콘솔을 만드는 프로세스를 띄워서, 약 15분마다 터미널 창이 잠깐 열렸다 닫혔다. 직접 실행하는 agy에는 영향이 없다. agy를 collector로만 쓴다면 `agy update`로 직접 업데이트한다.

## grok (Grok Build CLI, 실험)

`grok usage --json`을 실행하고, 출력 안에서 `used_percent`, `remaining_fraction`, `used`/`limit` 같은 흔한 필드를 찾는다. 공식 출력 형식을 확인하지 못해서 실험 상태다. 실제 출력과 다르면 이슈로 출력 예를 보내 주면 맞춘다(계정 정보는 지우고).

## command (아무 도구)

| 키 | 뜻 |
|---|---|
| `command` | 실행할 명령 |
| `args` | 인자 배열 |

명령은 소스 하나 또는 `{ "sources": { ... } }`를 JSON으로 출력한다.

```json
{
  "ok": true,
  "captured_at": 1767600000,
  "plan": "pro",
  "model": "my-model-large",
  "models": ["my-model-large", "my-model-small"],
  "via": "my-cli",
  "windows": [
    { "name": "5h", "used_pct": 12.5, "resets_at": 1767610000, "window_mins": 300 }
  ]
}
```

- `used_pct`: 0 이상. 100을 넘으면 초과 사용.
- `model`(마지막에 쓴 모델), `models`(이 한도를 같이 쓰는 모델): 선택. 모르면 빼거나 `null`.
- `resets_at`, `captured_at`: Unix 초. 모르면 `null`.
- 값을 못 읽으면 `{ "ok": false, "error": "이유" }`. 추정으로 채우지 않는다.

## 새 어댑터 만들기

`providers/<name>.mjs`에서 `{ type, collect(options) }`를 default export하고 `custos.mjs`의 `PROVIDERS`에 넣는다. `collect`는 위 형식의 `{ sources }`를 돌려주거나, 도구가 없으면 `{ skip: true, reason }`을 돌려준다. 파싱은 순수 함수로 따로 export하고 `test/`에 실제 출력 예로 테스트를 붙인다. 외부 명령은 `lib/exec.mjs`의 `run`으로 부른다(Windows의 `.cmd` 실행 파일과 설치 여부 판단을 처리한다).
