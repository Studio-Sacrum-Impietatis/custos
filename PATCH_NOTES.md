# 패치노트 / Patch notes

버전마다 쓰는 사람에게 달라진 점만 적는다. 커밋 단위 전체 목록은 [Releases](https://github.com/Studio-Sacrum-Impietatis/custos/releases)에 있다.

What changed for users in each version. The full list of commits is on the [Releases](https://github.com/Studio-Sacrum-Impietatis/custos/releases) page.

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
