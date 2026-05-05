# SEASON Remote Management Tool

![Remote Management logo](./logo.png)

SSH config 관리, 공개키 배포, 원격 터미널, 파일 브라우징, 반복 작업 매크로, Codex Remote connections 설정을 한 화면에서 다루는 Electron 데스크톱 앱입니다.

Remote Management Tool은 여러 서버의 `~/.ssh/config`를 직접 편집하지 않고도 안전하게 관리하고, 서버별 운영 작업을 UI에서 실행할 수 있게 만든 개발자/운영자용 도구입니다. 단순 SSH 런처가 아니라, 사람이 관리하는 SSH 운영 흐름과 Codex가 이해할 수 있는 프로젝트 작업 규칙을 함께 정리하는 것을 목표로 합니다.

## 이런 경우에 유용합니다

- SSH Host가 많아져서 alias, IP, 사용자, 포트, ProxyJump, 태그를 한눈에 정리하고 싶을 때
- 서버 접속 테스트, public key 등록, 원격 파일 확인, 터미널 접속을 매번 명령어로 반복하고 싶지 않을 때
- 파일/폴더 업로드 후 원격 스크립트를 실행하는 배포·점검 작업을 매크로로 저장하고 싶을 때
- Codex와 함께 프로젝트를 유지보수하면서 아키텍처, 보안 규칙, 릴리즈 절차를 일관되게 전달하고 싶을 때

## 주요 기능

### SSH Host 관리

- `~/.ssh/config`의 `Host` 블록 목록화, 검색, 태그 필터링
- Host 추가, 수정, 삭제, 드래그 정렬
- `HostName`, `User`, `Port`, `IdentityFile`, `ProxyJump`, `ForwardAgent`, `ServerAliveInterval`, `StrictHostKeyChecking` 편집
- wildcard Host와 복잡한 원본 config 텍스트 보존
- 전체 Host 접속 상태 확인 및 known_hosts 충돌 수정 액션

### 키와 접속 관리

- 로컬 `id_rsa` / `id_rsa.pub` 상태 확인
- RSA key 신규 발급, 재발급, 삭제
- 로컬 `id_rsa.pub`를 원격 `~/.ssh/authorized_keys`에 중복 없이 등록
- 원격 authorized_keys 목록 조회 및 항목 삭제
- 비밀번호가 필요한 Host의 접속 테스트와 매크로 실행 지원

### 원격 운영 워크스페이스

- Host별 실행 패널에서 접속 테스트, 매크로 실행, stdin 입력 전송
- xterm 기반 원격 터미널 탭
- 원격 파일 브라우저: 목록 조회, 업로드, 다운로드, 삭제, 드래그 이동
- Markdown 미리보기, Monaco 기반 텍스트 편집, 이미지 미리보기
- Host별 터미널 상태와 실행 로그 유지

### 매크로 자동화

- 전역 매크로와 Host 전용 매크로 저장
- 파일 또는 폴더 업로드 후 원격 shell script 실행
- 실행 단계별 command, exit code, stdout, stderr, duration 로그
- 기본 매크로 지정, 매크로 가져오기/내보내기
- 전체 설정 백업/복원과 전역 매크로 전용 백업/복원

## Codex 연계

이 저장소는 Codex가 프로젝트를 바로 이해하고 안전하게 작업할 수 있도록 문서와 앱 기능을 함께 제공합니다.

- 앱의 설정 화면에서 **Codex Remote connections**를 켤 수 있습니다. 버튼을 누르면 현재 사용자 `~/.codex/config.toml`에 `[features] remote_connections = true` 설정을 적용합니다.
- `codex-instructions/`에는 Codex가 먼저 읽을 작업 규칙이 기능별로 정리되어 있습니다.
- SSH config, key material, 원격 명령 실행처럼 위험도가 있는 영역은 Electron main/preload/renderer 경계와 보안 원칙을 문서화했습니다.
- 파일 뷰어, 매크로 실행, 릴리즈 패키징, devlog 작성 규칙을 분리해 Codex가 변경 범위를 좁히고 일관된 방식으로 유지보수할 수 있게 했습니다.

Codex 작업을 시작할 때는 [`codex-instructions/00-index.md`](./codex-instructions/00-index.md)를 먼저 읽으면 됩니다.

## 기술 스택

- Electron
- Angular
- Tailwind CSS
- ssh2
- xterm.js
- Monaco Editor
- electron-builder

## 실행 방법

의존성 설치:

```bash
npm install
```

개발 모드 실행:

```bash
npm run electron:dev
```

빌드 결과를 Electron으로 확인:

```bash
npm run electron:preview
```

Angular 단독 빌드:

```bash
npm run build
```

설치 파일 생성:

```bash
npm run dist
```

macOS와 Windows 패키징 스크립트도 별도로 제공합니다.

```bash
npm run dist:mac
npm run dist:win
```

## 저장 위치

- SSH config: `~/.ssh/config`
- SSH key: `~/.ssh/id_rsa`, `~/.ssh/id_rsa.pub`
- Macro data: Electron `userData` 경로의 `macros.json`
- Codex config: `~/.codex/config.toml`

## 보안 원칙

- Renderer는 Node.js API에 직접 접근하지 않고 preload에서 노출한 제한 API만 호출합니다.
- SSH config 저장 시 기존 주석과 원본 텍스트를 최대한 보존합니다.
- private key 내용은 UI와 로그에 표시하지 않습니다.
- 비밀번호는 저장하지 않고 현재 요청에만 사용합니다.
- 원격 명령 실행 결과는 로컬 로그 패널에만 표시하며 외부로 전송하지 않습니다.
- 매크로 저장소는 secret vault가 아니므로 토큰, 비밀번호, private key 같은 민감정보를 저장하지 않는 것을 권장합니다.

## 프로젝트 문서

- [`codex-instructions/01-system-definition.md`](./codex-instructions/01-system-definition.md): 제품 목적과 지원 범위
- [`codex-instructions/02-architecture.md`](./codex-instructions/02-architecture.md): Electron main/preload/renderer 구조
- [`codex-instructions/03-ssh-config-management.md`](./codex-instructions/03-ssh-config-management.md): SSH config 관리 규칙
- [`codex-instructions/05-macro-execution.md`](./codex-instructions/05-macro-execution.md): 매크로 모델과 실행 흐름
- [`codex-instructions/09-viewer-standard.md`](./codex-instructions/09-viewer-standard.md): 원격 파일 뷰어 규격
- [`devlog.md`](./devlog.md): 변경 이력
