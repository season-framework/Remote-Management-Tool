# 매크로 실행 스트리밍 로그와 Host별 실행 로그

- **ID**: 016
- **날짜**: 2026-05-03
- **유형**: 기능 추가

## 작업 요약
매크로 실행 중 stdout/stderr가 스트림으로 표시되도록 run event 흐름을 추가했다. 실행 로그를 Host 기준으로 유지해 Host 전환 시 해당 Host의 최근 실행 결과를 보여주도록 했다.

## 원문 요청사항
`````text
- 매크로 실행 기능에서 결과를 스트림으로 나오게 해줘. 실행해놓고 진행이 되고있는건지를 모르겠어서 햇갈려
- 매크로 실행/접속테스트 로그 보는거를 호스트 기준으로 보여지게 해줘
`````

## 변경 파일 목록
- `electron/main.cjs`: run event emitter와 스트리밍 stdout/stderr 전달 추가
- `electron/preload.cjs`: run event subscribe API 추가
- `src/app/app.ts`: Host별 execution state와 로그 append 처리 추가
- `src/app/app.html`: 실행 로그 표시 방식 조정
