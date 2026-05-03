# known_hosts 변경 감지와 수정 버튼 추가

- **ID**: 029
- **날짜**: 2026-05-03
- **유형**: 기능 추가

## 작업 요약
REMOTE HOST IDENTIFICATION HAS CHANGED 오류를 접속 테스트 결과에서 감지하도록 했다. 오류 발생 시 사용자에게 오류 수정 버튼을 제공하고, Host 상태 표시는 dot만 남기도록 정리했다.

## 원문 요청사항
`````text
아래 문제가 있는데 문제 해결하는 로직을 접속테스트할때 넣어줘. 테스트하면 오류가 있으면 오류 나오게 하고 오류 나오면 오류 수정하기 기능을 버튼으로 만들어주면될거같아. 그리고 지금 새로고침에서 전체 조회할때 접속 테스트 성공한것도 실패로 나오는 경우가 있고, 성공 실패 글자랑 겉에 버튼은 빼고 동그라미만 남겨줘

오류: Authenticated to 220.82.71.2 ([220.82.71.2]:22) using "publickey". @@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@ @ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @ @@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@ IT IS POSSIBLE THAT SOMEONE IS DOING SOMETHING NASTY! Someone could be eavesdropping on you right now (man-in-the-middle attack)! It is also possible that a host key has just been changed. The fingerprint for the ED25519 key sent by the remote host is SHA256:qjd9k3gk/noETL4/Exz6y2eV9EuonWrlChyjGZgOKkg. Please contact your system administrator. Add correct host key in /Users/proin/.ssh/known_hosts to get rid of this message. Offending ED25519 key in /Users/proin/.ssh/known_hosts:66 Host key for 172.21.177.145 has changed and you have requested strict checking. Host key verification failed. Killed by signal 1.
`````

## 변경 파일 목록
- `electron/main.cjs`: known_hosts 오류 파싱과 수정 IPC 추가
- `src/app/app.ts`: 오류 상태 저장, 수정 버튼, Host dot 상태 반영
- `src/app/app.html`: 실행 결과 오류 수정 UI와 Host dot UI 조정
