# 태그 드롭다운, SSH Config 직접 편집, 접속 결과 가독성 개선

- **ID**: 012
- **날짜**: 2026-05-03
- **유형**: 기능 추가

## 작업 요약
태그 필터를 드롭다운으로 바꾸고 SSH config 원문 보기/편집 화면을 설정에 추가했다. 접속 테스트 결과를 성공/실패가 눈에 띄도록 정리하고 Host 변경 시 비밀번호가 지워지도록 했다.

## 원문 요청사항
`````text
- 태그가 많아지면 리스트에 위에 나오니까 지져분해지는거같은데, 드롭다운으로 변경해줘.
- 설정에 메뉴로 ssh config 파일을 직접 보여주고 편집하는 기능만들어줘
- 실행 접속테스트 기능 결과가 가독성이 떨어지는데 접속 된거 아닌거를 눈에 확 잘 들어오게 만들어줘.
- 호스트가 변경되면 실행 비밀번호 항목이 지워지게 만들어줘. 지금 계속 비밀번호가 남아있어서 실수하게 되는 경우가 생기는거같아.
`````

## 변경 파일 목록
- `src/app/app.ts`: Angular 상태, 이벤트, 렌더링, 기능 로직 변경
- `src/app/app.html`: 화면 구성과 액션 UI 변경
- `src/app/app.css`: Tailwind 보완 스타일과 컴포넌트 표면 조정
- `src/app/ssh-api.types.ts`: renderer/preload API 타입 확장
- `electron/main.cjs`: SSH, SFTP, 파일, 매크로, 백업, 패키징 관련 main process 로직 변경
- `electron/preload.cjs`: renderer에 노출하는 IPC API 확장
