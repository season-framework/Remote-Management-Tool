# Key Management

## 관리 대상

- private key: `~/.ssh/id_rsa`
- public key: `~/.ssh/id_rsa.pub`
- 키 타입은 RSA를 기본으로 하며 bits 기본값은 4096이다.
- 키 관리는 Host별 설정이 아니라 앱 전역 설정이다.

## 신규 발급

- 기존 `id_rsa` 또는 `id_rsa.pub`가 있으면 신규 발급은 실패시킨다.
- 사용자가 재발급을 명시한 경우에만 기존 파일을 백업 후 삭제하고 새로 만든다.
- 생성은 `ssh-keygen -t rsa -b <bits> -f <path> -N "" -C <comment>`를 사용한다.

## 삭제

- 삭제는 `id_rsa`와 `id_rsa.pub`를 모두 대상으로 한다.
- 삭제 전 UI에서 확인을 받는다.
- 삭제 후 상태를 다시 읽어 UI를 갱신한다.

## 표시 제한

- public key와 fingerprint는 UI에 표시할 수 있다.
- private key 내용은 절대 읽어서 UI, 로그, IPC 응답에 포함하지 않는다.
- 명령 로그에도 private key 내용이나 passphrase를 남기지 않는다.
