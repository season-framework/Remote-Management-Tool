# Host 목록 스크롤/드래그 정렬 및 렌더 갱신 보강

- **ID**: 003
- **날짜**: 2026-05-03
- **유형**: 버그 수정

## 작업 요약
Host 목록을 영역 내부 스크롤로 바꾸고, 위치 조절 버튼 대신 드래그 정렬을 적용했다. 작업 상태가 끝난 뒤 UI가 갱신되지 않는 문제를 전수 점검해 명시적 render 호출을 보강했다.

## 원문 요청사항
`````text
- ssh hosts에서 스크롤이 전체 페이지로 되는데, 스크롤을 영역 내에서 높이 기준으로 되게 해주고, 지금 pub 등록 버튼이 있어서 지져분한데 없애고 한줄로 나오게 해줘. host 만 나와도 될거같아. 그리고 우측에 위치 조절하는 화살표 없애고 드래그해서 옮겨질수 있도록 해줘
- 지금 상태관리에 문제가 있는지 버튼 누르면 작업중 나오고 끝나면 갱신이 안되는데, 전수조사해서 render 관련해서 명시적 렌더가 필요한 곳에 명시적으로 render가 되도록 해줘.
`````

## 변경 파일 목록
- `src/app/app.ts`: Angular 상태, 이벤트, 렌더링, 기능 로직 변경
- `src/app/app.html`: 화면 구성과 액션 UI 변경
- `src/app/app.css`: Tailwind 보완 스타일과 컴포넌트 표면 조정
- `src/app/ssh-api.types.ts`: renderer/preload API 타입 확장
- `electron/main.cjs`: SSH, SFTP, 파일, 매크로, 백업, 패키징 관련 main process 로직 변경
- `electron/preload.cjs`: renderer에 노출하는 IPC API 확장
