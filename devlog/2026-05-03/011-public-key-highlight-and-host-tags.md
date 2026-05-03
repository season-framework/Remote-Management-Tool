# Public Key 강조와 Host 태그 관리

- **ID**: 011
- **날짜**: 2026-05-03
- **유형**: 기능 추가

## 작업 요약
원격 public key 목록에서 현재 로컬 public key와 일치하는 항목을 강조했다. Host에 다중 태그를 지정하고 태그별로 필터링할 수 있는 구조를 추가했다.

## 원문 요청사항
`````text
- public key 관리에서 현재 로컬 public key 항목에 대해서는 눈에 더 잘 띄게 만들어줘.
- host 관리에서 카테고리를 관리할 수 있도록 만들어줘. 지금 구분 없이 막 되어있는데 카테고리를 지정할 수 있도록 하고, 카테고리에 따라 구분해서 보는 기능도 추가해줘. 정확히는 카테고리 보다는 태그 형태로 가는게 좋을거같아. 하나의 호스트가 다중의 카테고리(태그)를 가질 수 있어야해.
- 설정 누르면 설정화면에서 host 관리 라고 나오는데 이 부분을 X 버튼으로 변경해줘.
`````

## 변경 파일 목록
- `src/app/app.ts`: Angular 상태, 이벤트, 렌더링, 기능 로직 변경
- `src/app/app.html`: 화면 구성과 액션 UI 변경
- `src/app/app.css`: Tailwind 보완 스타일과 컴포넌트 표면 조정
- `src/app/ssh-api.types.ts`: renderer/preload API 타입 확장
- `electron/main.cjs`: SSH, SFTP, 파일, 매크로, 백업, 패키징 관련 main process 로직 변경
- `electron/preload.cjs`: renderer에 노출하는 IPC API 확장
