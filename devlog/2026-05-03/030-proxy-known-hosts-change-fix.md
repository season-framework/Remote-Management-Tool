# Proxy 환경 known_hosts 오류 대응

- **ID**: 030
- **날짜**: 2026-05-03
- **유형**: 버그 수정

## 작업 요약
ProxyJump/ProxyCommand를 사용하는 SSH 접속에서도 known_hosts 변경 오류를 감지하고 처리할 수 있도록 보완했다. 프록시 대상 Host/IP가 메시지에 섞여도 수정 흐름이 동작하도록 했다.

## 원문 요청사항
`````text
ssh 접속에 proxy 쓰는 경우 아래 오류도 확인해서 대응할 수 있게 고쳐줘

오류: Authenticated to 220.82.71.2 ([220.82.71.2]:22) using "publickey". @@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@ @ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @ @@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@ IT IS POSSIBLE THAT SOMEONE IS DOING SOMETHING NASTY! Someone could be eavesdropping on you right now (man-in-the-middle attack)! It is also possible that a host key has just been changed. The fingerprint for the ED25519 key sent by the remote host is SHA256:qjd9k3gk/noETL4/Exz6y2eV9EuonWrlChyjGZgOKkg. Please contact your system administrator. Add correct host key in /Users/proin/.ssh/known_hosts to get rid of this message. Offending ED25519 key in /Users/proin/.ssh/known_hosts:66 Host key for 172.21.177.145 has changed and you have requested strict checking. Host key verification failed. Killed by signal 1.
`````

## 변경 파일 목록
- `electron/main.cjs`: proxy 경유 known_hosts 오류 파싱 보강
- `src/app/app.ts`: proxy Host의 오류 수정 상태 반영
