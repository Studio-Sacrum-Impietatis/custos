# 로드맵

## 0.1 (지금)
- [x] collector: claude(statusLine 파일), codex(세션 로그), agy(`usage --json`), grok(실험), command
- [x] Worker: ingest, 대시보드, `/api/latest`, MCP `get_usage`·`get_history`
- [x] Windows 로그온 작업 등록 스크립트
- [ ] Windows PC에서 collector → Worker → 대시보드·MCP 끝까지 실제 시험

## 다음
- [ ] codex `app-server` 모드 실제 시험(실시간 값). 시험 전까지 실험 표시
- [ ] grok 어댑터: 실제 `grok usage --json` 출력으로 파서 확정
- [ ] macOS·Linux에서 collector 시험, launchd 예시
- [ ] 경고 알림(남은 %가 기준 아래로 내려가면 웹후크 한 번)
- [ ] 대시보드에 최근 7일 작은 추세선(스크립트 없이 SVG)
- [ ] CI(테스트 실행)와 release-please

## 하지 않을 것
- 비공식 사용량 API 호출, 계정 토큰 읽기
- 프롬프트·코드·대화 내용 수집
