# SSH Config Management

## 파싱 단위

- `Host ...` 라인을 Host 블록의 시작으로 본다.
- 다음 `Host ...` 또는 `Match ...` 전까지의 라인을 해당 Host body로 본다.
- `HostName`, `User`, `Port`, `IdentityFile`, `ProxyJump`, `ForwardAgent`, `ServerAliveInterval`, `StrictHostKeyChecking`은 UI의 기본 필드로 승격한다.
- 그 밖의 옵션과 주석은 추가 옵션 textarea에 보존한다.

## 저장 규칙

- 저장 전 기존 config를 `config.backup-YYYYMMDD-HHMMSS` 형태로 백업한다.
- 저장 파일 권한은 가능한 플랫폼에서 `0600`으로 설정한다.
- `.ssh` 디렉터리는 가능한 플랫폼에서 `0700`으로 설정한다.
- UI 기본 필드와 추가 옵션에 같은 key가 있을 경우 기본 필드 값을 우선한다.
- Host 순서 이동은 저장 즉시 config에 반영한다.

## Host 실행 대상

- public key 등록과 매크로 실행은 첫 번째 Host 패턴을 alias로 사용한다.
- 공백, `*`, `?`가 포함된 Host 패턴은 원격 실행 대상에서 제외한다.
- 와일드카드 Host 블록은 편집과 저장은 가능하지만 액션 버튼은 비활성화한다.

## 보존 범위

- Host 앞의 주석과 빈 줄은 해당 Host의 leading text로 보존한다.
- 복잡한 `Match` 블록은 편집 대상이 아니며, Host 앞 또는 파일 끝의 원본 텍스트로 보존한다.
- 전체 SSH config 문법을 재정렬하거나 의미 해석하려 하지 않는다.
