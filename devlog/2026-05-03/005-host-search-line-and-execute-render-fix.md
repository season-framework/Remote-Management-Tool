# Host 검색 위치 이동과 실행 버튼 반응 수정

- **ID**: 005
- **날짜**: 2026-05-03
- **유형**: 버그 수정

## 작업 요약
Host 검색을 새로고침 및 추가 버튼과 같은 라인으로 이동했다. 실행 화면의 접속 테스트와 매크로 실행 버튼이 반응하지 않는 렌더/상태 갱신 문제를 수정했다.

## 원문 요청사항
`````text
- host 검색을 새로고침, + 버튼하고 같은 라인으로 옮기고, ssh hosts하고 entries 표시하는 항목은 없애줘.
- 실행 기능에서 접속테스트/매크로 실행 누르면 반응이 없어.  render 문제인거같아.
`````

## 변경 파일 목록
- `src/app/app.ts`: Angular 상태, 이벤트, 렌더링, 기능 로직 변경
- `src/app/app.html`: 화면 구성과 액션 UI 변경
- `src/app/app.css`: Tailwind 보완 스타일과 컴포넌트 표면 조정
- `src/app/ssh-api.types.ts`: renderer/preload API 타입 확장
- `electron/main.cjs`: SSH, SFTP, 파일, 매크로, 백업, 패키징 관련 main process 로직 변경
- `electron/preload.cjs`: renderer에 노출하는 IPC API 확장
