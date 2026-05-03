# Codex Remote connections 설정 버튼과 0.0.5 릴리즈

- **ID**: 054
- **날짜**: 2026-05-03
- **유형**: 기능 추가 | 설정 변경

## 작업 요약
설정의 정보 탭 하단에 `Codex 설정하기` 버튼을 추가하고, 클릭 시 현재 OS의 사용자 홈 기준 `~/.codex/config.toml`에 `[features] remote_connections = true` 설정을 자동 적용하도록 구성했다.
설정이 이미 적용된 경우 파일을 변경하지 않고 완료 확인 모달만 표시하며, 앱 버전을 0.0.5로 올려 새 릴리즈 산출물을 생성했다.

## 원문 요청사항
````text
아래는 codex 설정 추가해야하는 사항인데 설정 - 정보 탭에 하단에 "Codex 설정하기" 버튼으로 자동으로 설정 진행할 수 있게 해줘. 설정이 되어있으면 하면되고 안되어있으면 안하고 적용됐다는 확인창 모달만 띄워줘. Windows / Mac 에 따라서 자동으로 인식해서 할 수 있도록 해줘. 다 하고 나면 릴리즈 0.0.5 버전으로 새로 만들어줘

## Remote connections 기능 활성화
~/.codex/config.toml에 다음 값을 추가합니다.

[features]
remote_connections = true
````

## 변경 파일 목록
- `electron/main.cjs`
  - OS별 홈 디렉터리 기준 `~/.codex/config.toml` 경로 계산 추가
  - `[features] remote_connections = true`를 idempotent하게 추가/갱신하는 IPC 핸들러 추가
- `electron/preload.cjs`
  - `configureCodexRemoteConnections` preload API 추가
- `src/app/ssh-api.types.ts`
  - Codex 설정 결과 타입과 preload API 계약 추가
- `src/app/app.html`
  - 설정 정보 탭 하단에 `Codex 설정하기` 버튼 추가
  - 적용 결과 확인 모달 추가
- `src/app/app.ts`
  - Codex 설정 실행 상태와 완료 모달 상태 관리 추가
- `package.json`
  - 앱 버전 0.0.5로 갱신
- `package-lock.json`
  - 루트 패키지 버전 0.0.5로 갱신
- `release/`
  - 0.0.5 mac arm64/x64, Windows x64 릴리즈 산출물 생성
- `devlog.md`
  - 054 작업 요약 행 추가
- `devlog/2026-05-03/054-codex-remote-connections-release-005.md`
  - 054 작업 상세 기록 추가
