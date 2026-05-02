# Architecture

## 프로세스 경계

- Electron main process
  - 로컬 파일 시스템 접근.
  - `ssh`, `scp`, `ssh-keygen` 실행.
  - `~/.ssh/config`, `id_rsa`, `id_rsa.pub`, 매크로 저장소 읽기/쓰기.
  - 저장 전 백업 생성.
- Electron preload
  - `contextBridge`로 최소 API만 renderer에 노출.
  - Node.js API를 renderer에 직접 노출하지 않는다.
- Angular renderer
  - UI 상태 관리와 입력 검증.
  - preload API 호출.
  - 명령 결과 로그 표시.

## 데이터 흐름

1. Renderer가 `readConfig()` 호출.
2. Main process가 SSH config를 읽고 Host 블록 단위로 파싱.
3. Renderer는 Host 목록과 편집 폼을 표시.
4. 사용자가 저장하면 renderer가 Host draft 목록을 `saveConfig()`로 전달.
5. Main process가 기존 config 백업 후 새 config를 직렬화해 저장.

## 저장소

- SSH config: 사용자 홈의 `.ssh/config`
- SSH key: 사용자 홈의 `.ssh/id_rsa`, `.ssh/id_rsa.pub`
- Macro JSON: Electron `app.getPath('userData')/macros.json`

## IPC 원칙

- IPC channel은 기능 단위로 명명한다.
- Renderer에서 임의 shell command를 넘기는 범용 IPC를 만들지 않는다.
- 파일 선택은 Electron dialog를 통해 파일 경로만 반환한다.
- 오류는 사용자에게 표시 가능한 메시지로 정리해 throw한다.
