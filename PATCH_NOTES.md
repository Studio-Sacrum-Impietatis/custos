# 패치노트 / Patch notes

버전마다 쓰는 사람에게 달라진 점만 적는다. 커밋 단위 전체 목록은 [Releases](https://github.com/Studio-Sacrum-Impietatis/custos/releases)에 있다.

What changed for users in each version. The full list of commits is on the [Releases](https://github.com/Studio-Sacrum-Impietatis/custos/releases) page.

## 0.3.0

### 켜 두기만 해도 나가던 조회를 줄였어요

- **개선**: Claude 요금제 이름을 5분마다 확인하지 않고, custos를 켤 때와 그 뒤 하루에 한 번만 확인해요. 사용량은 지금처럼 5분마다 갱신돼요. ([#35](https://github.com/Studio-Sacrum-Impietatis/custos/pull/35))
- **개선**: 설정을 따로 하지 않으면 이 PC에 저장된 기록만으로 Claude와 Codex 사용량을 보여 줘요. Antigravity와 Grok은 직접 켜야 확인해요. ([#35](https://github.com/Studio-Sacrum-Impietatis/custos/pull/35))
- 설정 파일 없이 Antigravity나 Grok을 보고 있었다면, `custos.config.json`의 `providers`에 `{ "type": "agy" }`나 `{ "type": "grok" }`을 넣어 주세요. 이미 적어 둔 설정은 그대로 동작해요.
- macOS나 Linux에서 crontab의 `*/5`로 돌리고 있었다면, README에 있는 `@reboot` 줄로 바꿔 주세요. 바꾸지 않으면 요금제 이름을 5분마다 확인해요.
- **알려진 이슈**: 요금제를 바꾸면 이름이 최대 하루 늦게 바뀌어요. custos를 다시 시작하면 바로 바뀌어요.

### Fewer automatic checks while custos runs

- **Improvements**: custos looks up your Claude plan name when it starts and then once a day, not every 5 minutes. Usage still refreshes every 5 minutes. ([#35](https://github.com/Studio-Sacrum-Impietatis/custos/pull/35))
- **Improvements**: Without a config, custos shows Claude and Codex usage from files already on your computer. Antigravity and Grok are checked only if you turn them on. ([#35](https://github.com/Studio-Sacrum-Impietatis/custos/pull/35))
- If you were watching Antigravity or Grok without a config file, add `{ "type": "agy" }` or `{ "type": "grok" }` to `providers` in `custos.config.json`. Providers you already listed keep working.
- If you run custos from crontab with `*/5` on macOS or Linux, switch to the `@reboot` line in the README. Otherwise the plan name is still checked every 5 minutes.
- **Known issues**: After you change plans, the name can take up to a day to follow. Restart custos to update it right away.

## 0.2.0

### Claude 사용량이 하루 동안 멈추던 문제를 고쳤어요

- **새 기능**: Claude 요금제 이름(Pro, Max, Ultra)을 Claude Code에서 자동으로 읽어요. 요금제를 바꾸면 이름도 따라 바뀌고, 설정에 적을 필요가 없어요. ([#29](https://github.com/Studio-Sacrum-Impietatis/custos/pull/29))
- **개선**: 설정의 `plan`에 적은 이름이 실제 요금제를 가리지 않아요. 도구가 요금제를 알려 주지 않을 때만 `(set by hand)`를 붙여 보여 줘요. 예전 예시 설정에는 `Max`가 적혀 있었는데, 그대로 복사해 썼더라도 고칠 필요 없어요. ([#31](https://github.com/Studio-Sacrum-Impietatis/custos/pull/31))
- **개선**: 터미널 한 줄 출력에서도 30분 넘게 지난 숫자에 `(old data)`가 붙어요. ([#31](https://github.com/Studio-Sacrum-Impietatis/custos/pull/31))
- **버그 수정**: 한도가 늘거나 중간에 초기화돼서 사용률이 내려가면, 옛 숫자가 최대 하루 동안 남아 있었어요. 이제 Claude가 다음 답을 하면 내려간 숫자가 보여요. ([#27](https://github.com/Studio-Sacrum-Impietatis/custos/pull/27), [#32](https://github.com/Studio-Sacrum-Impietatis/custos/pull/32))
- 업데이트한 뒤 `collector/statusline/statusline-usage.mjs`를 `~/.claude/`에 다시 복사하고 custos를 다시 시작해 주세요. 이미 열어 둔 Claude Code 창에서는 답을 두 번 받아야 숫자가 바뀌어요.
- **알려진 이슈**: Antigravity는 요금제를 알려 주지 않아서 이름이 비어 있어요. Claude Code가 오래된 버전이면 Max와 Ultra를 구분하지 못해 역시 비어 있어요.

### Claude usage no longer gets stuck for a day

- **New**: custos reads your Claude plan name (Pro, Max, Ultra) from Claude Code, so it changes when your plan does and you never type it in. ([#29](https://github.com/Studio-Sacrum-Impietatis/custos/pull/29))
- **Improvements**: A `plan` name in the config no longer hides your real plan. It shows only when the tool does not report one, marked `(set by hand)`. The old example config said `Max`; if you copied it, there is nothing to fix. ([#31](https://github.com/Studio-Sacrum-Impietatis/custos/pull/31))
- **Improvements**: The one-line readout also marks numbers older than 30 minutes with `(old data)`. ([#31](https://github.com/Studio-Sacrum-Impietatis/custos/pull/31))
- **Bug fixes**: When your usage went down because a limit was raised or reset early, the old number could stay for up to a day. The lower number now shows up after Claude's next reply. ([#27](https://github.com/Studio-Sacrum-Impietatis/custos/pull/27), [#32](https://github.com/Studio-Sacrum-Impietatis/custos/pull/32))
- After updating, copy `collector/statusline/statusline-usage.mjs` to `~/.claude/` again and restart custos. A Claude Code window that was already open needs two replies before its number changes.
- **Known issues**: Antigravity does not report a plan, so its name stays empty. So does Max or Ultra on older Claude Code versions, which do not tell the two apart.

## 0.1.1

### 갑자기 뜨는 터미널 창, 왜 뜨는지 미리 알려 줘요

- **개선**: AI 에이전트가 사용량을 볼 때 `agy usage`를 직접 실행하지 않고 custos에 물어보도록 MCP 안내를 바꿨어요. agy를 직접 실행하면 Windows에서 터미널 창이 뜰 수 있거든요. Worker를 다시 배포하고 MCP를 다시 연결하면 적용돼요. ([#23](https://github.com/Studio-Sacrum-Impietatis/custos/pull/23))
- **개선**: Windows 설치 스크립트와 README가 어떤 때 창이 뜨는지, 어떻게 끄는지 알려 줘요. ([#21](https://github.com/Studio-Sacrum-Impietatis/custos/pull/21), [#23](https://github.com/Studio-Sacrum-Impietatis/custos/pull/23))
- **알려진 이슈**: custos가 시작할 때는 창이 한 번 떴다 사라질 수 있어요. ([#23](https://github.com/Studio-Sacrum-Impietatis/custos/pull/23))

### Know why a terminal window pops up

- **Improvements**: The MCP server now tells AI agents to ask custos instead of running `agy usage`, which can open a terminal window on Windows. Deploy the Worker again and reconnect the MCP server to get this. ([#23](https://github.com/Studio-Sacrum-Impietatis/custos/pull/23))
- **Improvements**: The Windows installer and the README explain when a window can open and how to stop it. ([#21](https://github.com/Studio-Sacrum-Impietatis/custos/pull/21), [#23](https://github.com/Studio-Sacrum-Impietatis/custos/pull/23))
- **Known issues**: A window can still flash once when custos starts. ([#23](https://github.com/Studio-Sacrum-Impietatis/custos/pull/23))

## 0.1.0

### AI 도구들의 남은 사용량을 한 화면에 모았어요

- **새 기능**: Claude Code, Codex, Antigravity의 5시간·주간 한도가 얼마나 남았는지, 언제 다시 채워지는지 한 줄로 보여 줘요. 요금제 이름과 마지막에 쓴 모델도 함께 나와요. ([#2](https://github.com/Studio-Sacrum-Impietatis/custos/pull/2), [#6](https://github.com/Studio-Sacrum-Impietatis/custos/pull/6))
- **새 기능**: Cloudflare Worker를 올리면 웹 대시보드로 볼 수 있고, AI 에이전트도 MCP로 같은 숫자를 읽어요. ([#2](https://github.com/Studio-Sacrum-Impietatis/custos/pull/2), [#8](https://github.com/Studio-Sacrum-Impietatis/custos/pull/8))
- **보안**: Worker에는 토큰 원문 대신 해시만 넣어도 돼요. ([#4](https://github.com/Studio-Sacrum-Impietatis/custos/pull/4), [#10](https://github.com/Studio-Sacrum-Impietatis/custos/pull/10))
- **버그 수정**: Windows에서 약 15분마다 터미널 창이 깜빡이던 문제를 고쳤어요. 대신 agy를 직접 쓰지 않으면 자동으로 업데이트되지 않으니 가끔 `agy update`를 실행해 주세요. ([#12](https://github.com/Studio-Sacrum-Impietatis/custos/pull/12))
- **버그 수정**: 쉬고 있던 Claude Code 창이 최신 사용량을 옛 값으로 덮어쓰지 않아요. 응답 없는 명령은 시간이 지나면 남김없이 끝내요. ([#14](https://github.com/Studio-Sacrum-Impietatis/custos/pull/14))
- **알려진 이슈**: 설정의 `key`에 대문자를 쓰면 그 PC에서 보내는 사용량이 모두 거부돼요. 소문자로 적어 주세요. macOS와 Linux에서는 아직 시험하지 않았어요.

### See what is left on every AI plan in one place

- **New**: One line shows how much of your 5-hour and weekly limits is left in Claude Code, Codex and Antigravity, and when they reset, with the plan name and the last model you used. ([#2](https://github.com/Studio-Sacrum-Impietatis/custos/pull/2), [#6](https://github.com/Studio-Sacrum-Impietatis/custos/pull/6))
- **New**: Deploy the Cloudflare Worker to get a web dashboard, and let AI agents read the same numbers over MCP. ([#2](https://github.com/Studio-Sacrum-Impietatis/custos/pull/2), [#8](https://github.com/Studio-Sacrum-Impietatis/custos/pull/8))
- **Security**: The Worker can hold a hash of each token instead of the token itself. ([#4](https://github.com/Studio-Sacrum-Impietatis/custos/pull/4), [#10](https://github.com/Studio-Sacrum-Impietatis/custos/pull/10))
- **Bug fixes**: On Windows, a terminal window no longer flashes about every 15 minutes. If you never run agy yourself, it no longer updates on its own, so run `agy update` now and then. ([#12](https://github.com/Studio-Sacrum-Impietatis/custos/pull/12))
- **Bug fixes**: An idle Claude Code window no longer replaces fresh usage with old numbers, and a command that hangs is fully stopped at its time limit. ([#14](https://github.com/Studio-Sacrum-Impietatis/custos/pull/14))
- **Known issues**: A capital letter in a `key` setting makes the Worker reject everything that PC sends, so keep keys in lower case. macOS and Linux are not tested yet.
