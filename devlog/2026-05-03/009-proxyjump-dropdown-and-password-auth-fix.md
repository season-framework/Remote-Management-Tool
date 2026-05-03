# ProxyJump 선택 UI와 비밀번호 인증 오류 수정

- **ID**: 009
- **날짜**: 2026-05-03
- **유형**: 버그 수정

## 작업 요약
Host 편집의 추가 옵션 노출을 줄이고 ProxyJump를 검색 가능한 드롭다운으로 변경했다. Proxy 관련 설정이 있는 Host에서 비밀번호 접속 테스트 시 인증 실패가 발생하는 문제를 보완했다.

## 원문 요청사항
`````text
- host 편집에서 추가 옵션 내용은 안나오게 해줘. 어차피 위에서 정의된 내용이 저 옵션에 변경되는거라 없어도 될거같아.
- host 편집에서 proxyjump는 설정안함 / host 중에 proxyjump 설정이 안되어있는 host 목록을 드롭다운으로 선택할 수 있게 해주고, 드롭다운 내에서 검색 가능하도록 해줘.
- 실행에서 전역매크로 드롭다운도 검색 가능한 드롭다운으로 변경해줘
- 실행에서 실행 비밀번호 입력해서 접속테스트할때 아래 오류 발생하는데 고쳐줘. proxy pass 관련된 설정이 있을때 오류야.

[1] Error occurred in handler for 'ssh:testConnection': Error: All configured authentication methods failed
[1]     at doNextAuth (/Users/proin/Documents/remote-mgmt/node_modules/ssh2/lib/client.js:863:21)
[1]     at tryNextAuth (/Users/proin/Documents/remote-mgmt/node_modules/ssh2/lib/client.js:1080:7)
[1]     at USERAUTH_FAILURE (/Users/proin/Documents/remote-mgmt/node_modules/ssh2/lib/client.js:428:11)
[1]     at 51 (/Users/proin/Documents/remote-mgmt/node_modules/ssh2/lib/protocol/handlers.misc.js:408:16)
[1]     at Protocol.onPayload (/Users/proin/Documents/remote-mgmt/node_modules/ssh2/lib/protocol/Protocol.js:2059:10)
[1]     at AESGCMDecipherNative.decrypt (/Users/proin/Documents/remote-mgmt/node_modules/ssh2/lib/protocol/crypto.js:987:26)
[1]     at Protocol.parsePacket [as _parse] (/Users/proin/Documents/remote-mgmt/node_modules/ssh2/lib/protocol/Protocol.js:2028:25)
[1]     at Protocol.parse (/Users/proin/Documents/remote-mgmt/node_modules/ssh2/lib/protocol/Protocol.js:313:16)
[1]     at Socket.<anonymous> (/Users/proin/Documents/remote-mgmt/node_modules/ssh2/lib/client.js:773:21)
[1]     at Socket.emit (node:events:509:28) {
[1]   level: 'client-authentication'
`````

## 변경 파일 목록
- `src/app/app.ts`: Angular 상태, 이벤트, 렌더링, 기능 로직 변경
- `src/app/app.html`: 화면 구성과 액션 UI 변경
- `src/app/app.css`: Tailwind 보완 스타일과 컴포넌트 표면 조정
- `src/app/ssh-api.types.ts`: renderer/preload API 타입 확장
- `electron/main.cjs`: SSH, SFTP, 파일, 매크로, 백업, 패키징 관련 main process 로직 변경
- `electron/preload.cjs`: renderer에 노출하는 IPC API 확장
