# Macro Execution

## 매크로 모델

매크로는 전역 매크로와 Host 전용 매크로를 같은 저장소에 보관한다. 다음 정보를 가진다.

- `id`
- `scope`: `global` 또는 `host`
- `hostAlias`: `scope=host`일 때 대상 Host alias
- `name`
- `description`
- `uploads`: `{ localPath, remotePath }[]`
  - 파일/폴더 타입은 저장하지 않고 실행 시 로컬 경로를 stat 해서 자동 판별한다.
- `script`: 원격 서버에서 실행할 shell script
- `createdAt`, `updatedAt`

전역 설정의 매크로 관리 화면은 `scope=global`만 다룬다. Host 전용 매크로는 Host workspace 상단의 `매크로` 탭에서 현재 Host 기준으로 관리한다.

## 백업 범위

- 전체 백업/복원은 전역 매크로와 Host 전용 매크로를 모두 포함한다.
- 매크로 백업/복원은 전역 매크로만 포함하고, 기존 Host 전용 매크로는 보존한다.

## 실행 순서

1. Host alias 유효성 검사.
2. 실행 대상 매크로 조회. 실행 목록에는 전역 매크로와 현재 Host의 Host 전용 매크로를 함께 표시한다.
3. 업로드 항목별 로컬 파일/폴더 존재 확인.
4. 파일은 `scp -F <config> <localPath> <hostAlias>:<remotePath>`로 업로드한다.
5. 폴더는 `scp -r -F <config> <localPath> <hostAlias>:<remotePath>` 또는 `ssh2` 재귀 SFTP로 업로드한다.
6. 업로드가 모두 성공하면 script를 원격 임시 파일로 구성한 뒤 실행한다. stdin은 실행 중인 원격 프로세스 입력용으로 열어둔다.
7. 각 step의 command, exit code, stdout, stderr, duration을 로그에 남긴다.

## 실행 중 입력

- 매크로 실행 중 원격 프로세스가 `yes`, 확인값, 메뉴 번호 등 stdin 입력을 요구할 수 있다.
- 실행 화면은 실행 중인 `runId`에 대해 입력 전송 UI를 제공한다.
- 입력 전송은 현재 실행 프로세스의 stdin으로 전달하고, 전송된 입력값 자체는 민감 정보 보호를 위해 로그에 그대로 남기지 않는다.
- 매크로 스크립트는 SSH stdin으로 직접 전달하지 않는다. 스크립트 전달과 사용자 입력 stdin을 분리해야 실행 중 입력 전송이 동작한다.

## 비밀번호 실행

- 실행 화면에서 입력한 비밀번호는 저장하지 않고 현재 요청에만 사용한다.
- 비밀번호가 입력되면 Electron main process는 `ssh2` 기반 직접 접속 경로를 사용한다.
- 비밀번호가 비어 있으면 기존처럼 로컬 OpenSSH config와 `ssh`/`scp` 명령을 사용한다.
- 현재 비밀번호 경로는 직접 접속용이며 `ProxyJump` Host는 key 기반 OpenSSH 실행을 우선 사용한다.

## 실패 처리

- 업로드 중 하나라도 실패하면 이후 업로드와 스크립트 실행을 중단한다.
- 원격 script exit code가 0이 아니면 실패로 표시한다.
- 실패 메시지는 toast로 간단히 표시하고, 상세 내용은 실행 화면의 로그 영역에 둔다.

## 주의사항

- 매크로 script는 사용자의 로컬 권한이 아니라 원격 SSH 사용자 권한으로 실행된다.
- 매크로 저장소는 암호화 vault가 아니다. 비밀번호, 토큰, secret을 저장하지 않는 UX와 문서를 유지한다.
- password 기반 SSH 최초 접속은 GUI에서 상호작용이 제한될 수 있다. SSH agent, key 기반 인증, OS keychain 설정을 우선 지원 대상으로 본다.
