# Security And Operations

## Electron 보안

- `nodeIntegration`은 false로 유지한다.
- Renderer에는 Node.js 객체를 직접 노출하지 않는다.
- preload에서 노출하는 API는 명시적인 SSH 관리 기능으로 제한한다.
- 임의 command 실행 API를 만들지 않는다.

## 파일 안전성

- `~/.ssh/config` 저장 전 백업은 필수다.
- key 재발급 전 기존 key 파일을 백업한다.
- 권한 설정이 가능한 플랫폼에서는 `.ssh`는 `0700`, config/private key는 `0600`을 적용한다.

## 명령 실행

- `spawn`을 사용하고 shell interpolation을 피한다.
- 원격 shell script에 삽입되는 public key, remote path 등은 shell quote를 적용한다.
- Host alias는 공백과 wildcard를 허용하지 않는다.

## 민감정보

- private key 내용은 절대 읽거나 저장하거나 렌더링하지 않는다.
- 매크로 script에 secret이 들어갈 수 있음을 UX와 문서에서 경고한다.
- stdout/stderr는 사용자가 실행한 명령 결과이므로 로그에 남기되, 외부 전송은 하지 않는다.
- Host 실행 비밀번호는 저장하지 않고 IPC 요청 1회에만 전달한다.

## 운영 제약

- SSH password prompt가 필요한 초기 서버는 GUI 환경에서 실패할 수 있다.
- 서버별 sudo password 입력, TTY 요구 명령은 기본 매크로 실행 모델에서 보장하지 않는다.
- 장시간 실행되는 매크로는 향후 streaming log/cancel 기능을 고려한다.
