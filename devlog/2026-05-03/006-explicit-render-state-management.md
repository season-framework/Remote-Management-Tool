# 렌더 상태관리 전수 보강

- **ID**: 006
- **날짜**: 2026-05-03
- **유형**: 버그 수정

## 작업 요약
비동기 작업의 시작, 진행, 종료 지점마다 명시적 렌더 갱신을 호출하도록 상태관리 흐름을 점검했다. 작업 완료 후 UI가 오래된 상태로 남지 않도록 공통 render 큐를 강화했다.

## 원문 요청사항
`````text
render 상태관리가 잘 안되는데, 전수조사해서 상태관리를 명시적으로 작업 단계마다 필요시점, 종료시점에 무조건 명시적 render 되도록 업데이트해줘
`````

## 변경 파일 목록
- `src/app/app.ts`: Angular 상태, 이벤트, 렌더링, 기능 로직 변경
- `src/app/app.html`: 화면 구성과 액션 UI 변경
- `src/app/app.css`: Tailwind 보완 스타일과 컴포넌트 표면 조정
- `src/app/ssh-api.types.ts`: renderer/preload API 타입 확장
- `electron/main.cjs`: SSH, SFTP, 파일, 매크로, 백업, 패키징 관련 main process 로직 변경
- `electron/preload.cjs`: renderer에 노출하는 IPC API 확장
