# 로드맵

2026-12-30 기준. 공개된 버전은 0.3.0(2026-12-24)이고 0.4.0은 릴리스 PR이 열려 있다.

## 끝난 것
- [x] collector: claude(statusLine 파일), codex(세션 로그), agy(`usage --json`), grok(실험), command
- [x] Worker: ingest, 대시보드, `/api/latest`, MCP `get_usage`·`get_history`
- [x] Windows 로그온 작업 등록 스크립트
- [x] Windows PC에서 collector → Worker → 대시보드·MCP 끝까지 실제 시험
- [x] 보안 점검 반영: 해시 저장 쓰기 토큰, HMAC 쿠키, 경로 토큰 끄기 옵션, 입력 제어 문자 제거, 오류문 경로 가리기, 토큰 파일
- [x] 안 쓰는 AI 숨기기(collector `hide_unused`, Worker `DROP_AFTER_MINUTES`)
- [x] 요금제 라벨(`plan` 옵션), 마지막에 쓴 모델(Claude·Codex), 한도를 같이 쓰는 모델(agy), 늘 보이기(`always_show`)
- [x] 대시보드 디자인 다듬기(정렬 순서, 상단 요약 줄, 오래된 값·다 씀 표시, 남은 시간)
- [x] release-please(버전, 태그, 변경 기록 자동화), 릴리스 본문에 패치노트 넣기(#33, 0.4.0에서 처음 돈다)
- [x] 대시보드에 최근 7일 작은 추세선(스크립트 없이 SVG, #38, 0.4.0에 들어간다)

## 다음
- [ ] codex `app-server` 모드 실제 시험(실시간 값). 시험 전까지 실험 표시. 통과하면 `rateLimitsByLimitId`로 한도가 여러 개인 계정의 모델별 한도를 나눠 보이기
- [ ] grok 어댑터: 실제 `grok usage --json` 출력으로 파서 확정
- [ ] macOS·Linux에서 collector 시험, launchd 예시
- [ ] 경고 알림(남은 %가 기준 아래로 내려가면 웹후크 한 번)
- [ ] Windows 토큰 파일을 DPAPI로 암호화하는 설치 옵션

## 하지 않을 것
- 비공식 사용량 API 호출, 계정 토큰 읽기
- 프롬프트·코드·대화 내용 수집
- 도구별 사용 가능 모델 전체 목록(자주 바뀌지 않고 각 도구의 모델 선택 창에 있다. Claude는 공식 경로가 없다)
