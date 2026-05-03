# 태그 검색과 서버 터미널 탭 추가

- **ID**: 013
- **날짜**: 2026-05-03
- **유형**: 기능 추가

## 작업 요약
태그 드롭다운에 검색 기능을 추가했다. 실행 비밀번호 안내 문구를 제거하고 서버 터미널 접속 탭을 추가했다.

## 원문 요청사항
`````text
- 태그 선택하는거에서 드롭다운 메뉴에서 검색 가능하게 업데이트해줘.
- 실행에서 "비밀번호는 저장하지 않고 현재 요청에만 사용합니다. 비밀번호가 비어 있으면 로컬 OpenSSH 설정으로 실행합니다." 이 상태 문구 없애줘.
- 서버 터미널 접속하는 탭 만들어줘
`````

## 변경 파일 목록
- `src/app/app.ts`: Angular 상태, 이벤트, 렌더링, 기능 로직 변경
- `src/app/app.html`: 화면 구성과 액션 UI 변경
- `src/app/app.css`: Tailwind 보완 스타일과 컴포넌트 표면 조정
- `src/app/ssh-api.types.ts`: renderer/preload API 타입 확장
- `electron/main.cjs`: SSH, SFTP, 파일, 매크로, 백업, 패키징 관련 main process 로직 변경
- `electron/preload.cjs`: renderer에 노출하는 IPC API 확장
