# Host 목록 선표시와 매크로 실행 중 stdin 입력 지원

- **ID**: 046
- **날짜**: 2026-05-03
- **유형**: 기능 추가

## 작업 요약
초기 실행 시 Host 목록과 기본 데이터를 먼저 렌더링하고, 전체 접속 상태 조회는 각 Host 상태 점만 로딩으로 표시되도록 변경했다. 매크로 실행 중 원격 프로세스가 stdin 입력을 요구할 때 실행 화면에서 입력을 전송할 수 있도록 IPC와 UI를 추가했다.

## 원문 요청사항
`````text
- 호스트 목록 조회할때 목록은 띄우고 상태만 로딩 처리 하는 형태로 보여지게 해줘. 지금 첫 화면에서 로딩이 안되니까 뭔가 고장난거같은 느낌이야.
- 아래 내용을 dev.portal.season.co.kr 호스트 매크로로 추가해줘. "python /opt/app/project/main/migration/migrate.py" 이 코드인데 중간에 yes 라고 입력해야하는 부분이 있는데 이 부분도 대응 할 수 있도록 실행에서 인풋이 요청되면 인풋 보내는 기능을 넣어줘. 
`````

## 변경 파일 목록
- `src/app/app.ts`: 초기 refresh 흐름에서 Host 목록을 먼저 표시하도록 변경, 실행 중 stdin 입력 전송 상태와 액션 추가
- `src/app/app.html`: 실행 화면에 실행 중 입력 전송 UI 추가
- `src/app/ssh-api.types.ts`: 실행 입력 전송 API 타입 추가
- `electron/main.cjs`: 실행 중인 macro run stdin writer 등록/해제, `run:input` IPC, 원격 임시 스크립트 기반 interactive macro 실행 지원
- `electron/preload.cjs`: renderer에 `sendRunInput` API 노출
- `codex-instructions/05-macro-execution.md`: 매크로 실행 중 입력 전송 규칙 추가
- `/Users/proin/Library/Application Support/remote-mgmt/macros.json`: `dev.portal.season.co.kr` Host 전용 `migration migrate.py` 매크로 추가
- `devlog.md`: 이번 작업 요약 행 추가
- `devlog/2026-05-03/046-host-list-first-and-run-input.md`: 이번 작업 상세 이력 추가
