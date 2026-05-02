# System Definition

## 제품 목적

Remote Management는 로컬 사용자의 SSH 환경을 데스크톱 UI로 관리하는 Electron 애플리케이션입니다. 사용자는 `~/.ssh/config`의 Host 블록을 목록으로 보고, 추가/수정/삭제/이동하며, SSH public key 등록과 서버별 매크로 실행을 한 화면에서 처리합니다.

## 대상 사용자

- macOS, Windows, Linux에서 SSH 접속 설정을 반복 관리하는 개발자.
- 서버별 배포, 점검, 파일 업로드 후 명령 실행을 자주 수행하는 운영자.
- 터미널 명령을 알고 있지만 config 편집과 키 배포를 UI로 더 안전하게 처리하고 싶은 사용자.

## 플랫폼 경로

- SSH 디렉터리는 `os.homedir()` 아래 `.ssh`를 기준으로 한다.
- macOS/Linux 기본 경로: `~/.ssh/config`
- Windows 기본 경로: `%USERPROFILE%\\.ssh\\config`
- 플랫폼별 경로 계산은 Electron main process에서 처리한다.

## 핵심 기능

- SSH config Host 블록 목록화.
- Host 추가, 수정, 삭제, 순서 이동.
- `id_rsa`, `id_rsa.pub` 신규 발급, 재발급, 삭제.
- 로컬 `id_rsa.pub`를 원격 서버의 `~/.ssh/authorized_keys`에 idempotent하게 등록.
- 전역 매크로 정의 저장: 이름, 설명, 업로드 파일 목록, 원격 shell script.
- Host 목록 또는 Host 편집 화면에서 전역 매크로를 선택해 원격 실행.
- Host 편집 화면에서 임시 비밀번호를 입력해 접속 테스트와 매크로 실행.

## 비목표

- SSH password vault 구현.
- private key passphrase 저장.
- 전체 SSH config 문법의 완전한 IDE 구현.
- 원격 서버 상태 모니터링 또는 스케줄러.
