# Development Rules

## 기본 원칙

- 기존 파일을 수정할 때는 관련 기능 범위 안에서만 변경한다.
- SSH, key, macro 관련 변경은 보안 영향을 먼저 검토한다.
- Electron main process와 Angular renderer의 책임을 섞지 않는다.
- 타입은 `src/app/ssh-api.types.ts`에 모아 renderer와 preload API 계약을 명확히 한다.

## 코드 스타일

- Angular는 standalone component 패턴을 사용한다.
- Renderer 상태는 단순 class property와 명시적 method 중심으로 유지한다.
- Electron main process는 CommonJS 파일로 두어 별도 빌드 없이 Electron이 실행할 수 있게 한다.
- shell command는 `spawn(command, args)` 형태를 유지한다.

## 테스트와 검증

- 변경 후 최소 `npm run build`를 실행한다.
- Electron shell/API 변경 후 `npm run electron:preview` 또는 `npm run electron:dev`로 smoke test한다.
- SSH config 파서 변경 시 Host 블록, 주석, 빈 줄, 추가 옵션, 와일드카드 Host를 포함한 샘플을 검증한다.

## UX 확인

- Host 목록에서 매크로가 없으면 매크로 dropdown이 보이지 않아야 한다.
- key가 없으면 key missing 상태가 표시되어야 한다.
- public key 등록 또는 매크로 실행 실패 시 로그 패널에 stdout/stderr가 남아야 한다.
- 긴 경로와 긴 HostName은 레이아웃을 밀지 않고 줄임 처리되어야 한다.
- Angular 상태를 변경한 뒤에는 컴포넌트의 `render(reason)` helper를 명시 호출한다.
- 장기 작업은 `withBusy`를 사용해 작업 시작, 중간 상태 변경, 성공, 실패, 종료 시점마다 렌더가 일어나게 한다.
- Electron IPC, dialog, timeout, drag/drop 콜백은 Angular 이벤트 흐름 밖에서 돌아올 수 있으므로 상태 변경 직후 렌더를 생략하지 않는다.
