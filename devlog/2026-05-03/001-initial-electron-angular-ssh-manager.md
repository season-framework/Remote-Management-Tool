# Electron Angular SSH 관리 앱 초기 구성

- **ID**: 001
- **날짜**: 2026-05-03
- **유형**: 기능 추가

## 작업 요약
Electron, Angular, Tailwind 기반 SSH 관리 앱을 구성했다. SSH config Host, 전역 키, 매크로 실행, Codex instruction 문서 체계의 기반을 만들었다.

## 원문 요청사항
`````text
~/.ssh/config 이 경로에 ssh 파일을 관리하는 데스크톱 어플리케이션(electron)을 만드려고 하는데 아래 기능을 포함해서 관리 프로그램 만들어줘.

- ~/.ssh/config (홈디렉토리, mac 기준, 윈도우는 환경에 맞춰서 자동 설정) host 등록 관리하는데, 지금 저 경로에 있는 파일의 패턴을 확인해서 UI로 손쉽게 관리 할 수 있도록 해줘. (host 단위로 리스팅 되도록하고 추가/수정/변경/위치이동 가능하게)
- id_rsa, id_rsa.pub 에 대한 신규발급/재발급/삭제 기능이 필요한데 UI로 관리할 수 있도록 만들어줘.
- 매크로 관리 기능 만들어줘. 매크로는 서버 접속하고 실행될 쉘 스크립트가 정의되어 있고, 추가적으로 명령어 실행 전에 현재 시스템 경로에서 원격 서버로 옮길 파일(대상파일, 서버업로드경로 지정)에 대한 정보가 필요해. 
- ~/.ssh/config 목록 관리 기능에서 두개의 액션 버튼을 만드는데, 한개는 원격서버 id_rsa.pub key 등록/패치 기능이고, 한개는 드롭다운 형태로 매크로 실행하는 기능이야. 기본적으로 매크로가 없는 경우는 표시 안하고, 등록된 매크로가 있으면 원격서버에서 등록된 매크로 실행되게 해줘.

electron을 사용해서 만들고, ui는 angular 사용해서 만들어줘. css는 tailwind로 하고, 이와 관련해서 이 시스템에 대해 시스템 정의, 개발 요소, 개발 규칙 등을 정의해서 codex가 참고할 인스트럭션을 구성해줘. 한 파일로 만들면 너무 길어질거같으니까 폴더를 만들고 폴더 내에 인스트럭션 파일을 요소 별로 체계적으로 정리해서 만들어줘. 항상 모든 인스트럭션을 참고할 수 없으니까 맨 처음 봐야할 목차 형태의 인디케이터 역할을 하는 문서도 필수적으로 만들어줘.
`````

## 변경 파일 목록
- `src/app/app.ts`: Angular 상태, 이벤트, 렌더링, 기능 로직 변경
- `src/app/app.html`: 화면 구성과 액션 UI 변경
- `src/app/app.css`: Tailwind 보완 스타일과 컴포넌트 표면 조정
- `src/app/ssh-api.types.ts`: renderer/preload API 타입 확장
- `electron/main.cjs`: SSH, SFTP, 파일, 매크로, 백업, 패키징 관련 main process 로직 변경
- `electron/preload.cjs`: renderer에 노출하는 IPC API 확장
- `codex-instructions/00-index.md`: Codex가 먼저 읽을 목차 갱신
- `codex-instructions/*.md`: 시스템 정의, 아키텍처, 기능별 개발 규칙 문서화
- `package.json`: Electron/Angular/Tailwind 실행 스크립트와 의존성 구성
