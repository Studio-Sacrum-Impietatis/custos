# 보안

## 취약점 알리기

공개 이슈에 쓰지 말고 GitHub 저장소의 **Security → Report a vulnerability**(비공개 보고)로 알려 주세요. 토큰이나 실제 주소는 지우고 보내 주세요.

## 무엇을 지키나

| 자산 | 새면 생기는 일 |
|---|---|
| AI 계정 자격증명(Claude·Codex·agy·Grok 로그인, API 키) | custos는 이것을 읽지도 보내지도 않는다. custos를 통해 샐 길이 없게 만드는 것이 첫 원칙이다 |
| `INGEST_TOKEN` (쓰기) | 가짜 사용량을 넣을 수 있다. `/ingest`를 연타해 KV 쓰기 한도(무료 하루 1,000회)를 써 버려 그날 수집을 멈추게 할 수 있다. 읽기·AI 계정 접근은 안 된다 |
| `READ_TOKEN` (읽기) | 사용률 기록을 볼 수 있다. 언제 얼마나 AI를 쓰는지 작업 패턴이 드러난다 |
| 저장된 사용률 기록 | 위와 같음. 프롬프트·코드·대화는 애초에 없다 |

## 경계별 판단

**PC 안**
- collector는 각 도구가 스스로 남기는 사용률 값과 공식 명령 출력만 읽는다. 읽는 파일과 버리는 내용은 [ARCHITECTURE.md](ARCHITECTURE.md) 1-1절 표에 있다.
- 실행하는 명령은 설정 파일에 적힌 것뿐이다. Windows에서는 셸 메타문자가 든 인자를 실행하지 않는다. 단, `command` 어댑터는 설정 파일에 적힌 명령을 5분마다 실행하므로, 설정 파일(`custos.config.json`, `CUSTOS_CONFIG`)을 쓸 수 있는 사람은 같은 사용자 권한으로 명령을 실행할 수 있다. 설정 파일은 본인만 쓸 수 있는 곳에 둔다.
- 오류문을 보낼 때 stderr를 빼고, 홈 폴더 경로를 `~`로 바꾼다.

**PC → Cloudflare (전송 구간)**
- HTTPS만 쓰고, Node `fetch`가 인증서를 검증한다. custos에는 검증을 끄는 옵션이 없다. collector는 `CUSTOS_URL`이 `https://`가 아니면(localhost 개발용 `http://`만 예외) 보내지 않고, 주소 안의 사용자 이름·비밀번호를 거부하고, 리다이렉트를 따라가지 않는다(토큰이 다른 곳으로 가지 않게).
- 중간에서 토큰을 가로채려면 PC가 믿는 인증서를 공격자가 갖고 있어야 한다. 회사 PC처럼 TLS 검사 프록시가 있는 곳(`NODE_EXTRA_CA_CERTS`, `HTTPS_PROXY`가 설정된 곳)에서는 프록시가 토큰을 볼 수 있으니 collector를 돌리지 않는다.

**Cloudflare 안**
- 토큰 비교는 상수 시간. 토큰이 비어 있으면 그 경로는 503으로 닫힌다.
- `INGEST_TOKEN_SHA256`를 쓰면 Worker에는 해시만 저장된다. 토큰 원문은 만든 PC에만 있다.
- 입력은 크기·스키마·숫자 범위를 검증하고, 문자열의 제어 문자·줄바꿈·보이지 않는 서식 문자(방향 바꾸기, 폭 없는 문자, 태그 문자)를 지우고 `|`(MCP 줄 출력의 칸 구분자)를 `/`로 바꾼다. `plan`·`model`·`models`는 글자·숫자·공백과 `._()+-:/,`만 남긴다. 쓰기 토큰을 가진 사람이 MCP 출력에 가짜 줄·가짜 칸이나 지시문 같은 긴 글을 끼워 넣기 어렵게 하려는 것이다(문자열 길이 상한: 플랜 32자, 모델 64자, 모델 목록 12개×48자, 오류 200자).
- 대시보드는 모든 값을 HTML 이스케이프하고, CSP `default-src 'none'`, `frame-ancestors 'none'`, `no-referrer`, `nosniff`, `no-store`를 건다.
- 대시보드 쿠키는 `<발급 시각>.<HMAC>`이다. HMAC 키는 `SESSION_KEY`(없으면 읽기 토큰), 메시지는 읽기 토큰 해시와 발급 시각. 서버가 30일을 넘긴 쿠키를 거부하고, 읽기 토큰을 바꾸면 기존 쿠키가 모두 끊긴다. `HttpOnly; Secure; SameSite=Strict`.
- collector가 다른 도구를 실행할 때: Windows에서는 명령 이름을 `PATH`의 절대 경로 폴더에서 찾아 그 절대 경로로 부른다(`cmd.exe`가 현재 폴더를 먼저 찾는 것을 피함). 작업 폴더는 홈 폴더, `NoDefaultCurrentDirectoryInExePath=1`, 자식 프로세스 환경변수에서 `CUSTOS_*`를 뺀다.
- 읽기 토큰도 `READ_TOKEN_SHA256`로 해시만 둘 수 있다. 이때 `SESSION_KEY`를 따로 두면 Worker에 토큰 원문이 하나도 없다.
- Workers Logs와 Logpush를 켜지 않으면 Cloudflare에 요청 주소가 저장되지 않는다. 켜면 `?key=`와 `/mcp/<토큰>` 주소가 로그에 남는다.

**읽는 쪽**
- MCP 도구는 읽기 전용 두 개뿐이다. AI 에이전트가 custos로 할 수 있는 일은 사용률을 보는 것뿐이다.
- MCP 결과의 문자열(플랜 이름, 오류문)은 쓰기 토큰 가진 쪽이 넣은 데이터다. 에이전트는 이를 지시가 아니라 데이터로 다뤄야 한다.

## 운영 권장

1. **토큰은 채팅·메모·AI 프롬프트에 붙이지 않는다.** 붙였다면 바꾼다.
2. **쓰기 토큰은 PC에서 만들고, Worker에는 해시만 넣는다.**
   ```
   node -e "const c=require('crypto');const t=c.randomBytes(32).toString('base64url');require('fs').writeFileSync(process.argv[1],t,{mode:0o600});console.log(c.createHash('sha256').update(t).digest('hex'))" <토큰 파일 경로>
   wrangler secret put INGEST_TOKEN_SHA256   (위에서 나온 해시를 붙임)
   wrangler secret delete INGEST_TOKEN       (원문 시크릿을 쓰던 경우)
   ```
   collector에는 `CUSTOS_INGEST_TOKEN_FILE=<토큰 파일 경로>`만 준다. 읽기 토큰도 같은 방법으로 `READ_TOKEN_SHA256`에 해시만 넣고, `SESSION_KEY`는 아무 긴 임의 값으로 따로 넣는다.
3. **토큰을 사용자 전역 환경변수에 두지 않는 것을 권한다.** 전역 환경변수는 그 뒤에 뜨는 모든 프로그램(다른 AI 에이전트, npm 패키지 설치 스크립트 포함)이 물려받아 읽을 수 있다. 토큰 파일은 본인만 읽게 권한을 좁힌다(Windows: 사용자 폴더 안, macOS·Linux: `chmod 600`).
4. **MCP는 가능하면 Bearer 헤더로 연결하고 `ALLOW_PATH_TOKEN=false`.** 경로 토큰(`/mcp/<토큰>`)은 헤더를 못 넣는 MCP 클라이언트를 위한 것이다. 쓴다면 그 주소를 비밀번호처럼 다룬다.
5. **`?key=` 주소는 처음 한 번만 쓴다.** 그 뒤에는 쿠키로 들어간다. 공용 PC에서는 쓰지 않는다.
6. **workers.dev 주소의 하위 도메인은 계정 이름에서 나온다.** 이메일 아이디와 같다면 주소만으로 계정이 추정된다. 신경 쓰이면 사용자 도메인을 연결한다.
7. **더 막으려면** Cloudflare Access(무료 50명)로 대시보드를 로그인 뒤에 둔다. MCP 경로는 Access 서비스 토큰이나 Bearer로 남긴다.

## 알려진 한계

- 읽기 토큰은 대시보드·API·MCP가 같이 쓴다. 하나만 끊으려면 토큰을 바꿔야 한다.
- 무료 플랜에서는 인증 없는 요청도 Worker 하루 요청 한도(10만)를 쓴다. 대량 요청으로 그날 서비스를 멈추게 할 수는 있다. 유료 플랜이면 요청 수만큼 비용이 생길 수 있으니 Cloudflare 요금 알림을 켠다.
- PC에 같은 사용자 권한의 악성코드가 있으면 토큰 파일도 읽힌다. custos가 막을 수 있는 범위 밖이다.
