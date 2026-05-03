# xterm 기반 터미널 전환

- **ID**: 014
- **날짜**: 2026-05-03
- **유형**: 리팩토링

## 작업 요약
명령 단위 전송 방식 대신 xterm 기반의 상호작용 터미널로 전환했다. Electron main process에서 터미널 세션과 resize/input/output IPC 흐름을 관리하도록 구성했다.

## 원문 요청사항
`````text
터미널 기능을 커맨드 별도 전송 하게 하지말고 xterm 사용해서 만들어줘.
`````

## 변경 파일 목록
- `src/app/app.ts`: xterm 세션 상태와 입출력 처리 추가
- `src/app/app.html`: 터미널 surface 추가
- `electron/main.cjs`: 터미널 세션 IPC 추가
- `electron/preload.cjs`: terminal API 노출
- `package.json`: xterm 의존성 추가
