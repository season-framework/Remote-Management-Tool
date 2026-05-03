# 실행 메뉴 분리와 매크로 폴더 업로드 지원

- **ID**: 004
- **날짜**: 2026-05-03
- **유형**: 리팩토링

## 작업 요약
Host 편집과 실행 기능을 분리하고 실행 로그를 실행 화면에 통합했다. 매크로 업로드 항목에서 폴더 선택과 폴더 전송을 지원하고, 상단 공간을 줄여 화면 활용도를 높였다.

## 원문 요청사항
`````text
- 실행 기능을 host 편집하고 분리해서 별도 메뉴로 만들어주고, 실행 로그랑 합쳐줘. 순서를 host 편집, 실행(실행 로그 포함), 키관리, 매크로 이렇게 해줘.
- 전역 매크로 관리에서 업로드 파일에 폴더 선택할 수 있도록 변경해줘. ssh 전송할때도 폴더 업로드 되게 해줘야해.
- 화면구성에 상단에 id_rsa ready 이거 없애고, 새로고침은 ssh host + 버튼쪽으로 옮겨주고, 상단 타이틀을 없애서 화면을 더 크게 쓸 수 있도록 변경해줘
`````

## 변경 파일 목록
- `src/app/app.ts`: Angular 상태, 이벤트, 렌더링, 기능 로직 변경
- `src/app/app.html`: 화면 구성과 액션 UI 변경
- `src/app/app.css`: Tailwind 보완 스타일과 컴포넌트 표면 조정
- `src/app/ssh-api.types.ts`: renderer/preload API 타입 확장
- `electron/main.cjs`: SSH, SFTP, 파일, 매크로, 백업, 패키징 관련 main process 로직 변경
- `electron/preload.cjs`: renderer에 노출하는 IPC API 확장
