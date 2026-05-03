# ProxyJump 비밀번호 실행 오류 처리

- **ID**: 008
- **날짜**: 2026-05-03
- **유형**: 버그 수정

## 작업 요약
비밀번호 기반 SSH 실행 경로에서 ProxyJump를 지원하지 못해 발생하던 오류 메시지를 정리했다. ProxyJump Host는 OpenSSH/key 기반 실행을 사용하도록 안내하는 처리 흐름을 보강했다.

## 원문 요청사항
`````text
아래 오류 수정해줘.

Error invoking remote method 'ssh:testConnection': Error: 비밀번호 실행 경로는 현재 ProxyJump를 지원하지 않습니다. ProxyJump가 필요한 Host는 key 기반 OpenSSH 실행을 사용하세요.
`````

## 변경 파일 목록
- `electron/main.cjs`: ProxyJump와 비밀번호 기반 ssh2 실행 경로의 오류 처리 보강
- `src/app/app.ts`: 실행 결과 오류 표시와 render 갱신 보완
