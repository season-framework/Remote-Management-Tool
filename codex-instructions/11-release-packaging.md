# Release Packaging

## 기본 절차

- 릴리즈 생성 전 현재 버전과 `package.json`의 electron-builder 설정을 확인한다.
- 기존 릴리즈 파일을 교체하는 요청이면 `release/` 폴더를 삭제한 뒤 다시 생성한다.
- 전체 릴리즈는 `npm run dist:all`을 사용한다.
- Windows만 재패키징하는 경우에도 NSIS 설정 검증 후 `npm run dist:win`을 사용한다.
- 패키징 후 `release/` 최상위에 필요한 설치 파일이 있는지 확인한다.

## Windows NSIS 설치기 규칙

- `build/installer.nsh`는 Windows 설치 안정성의 필수 파일이다. Windows 릴리즈 작업에서 이 include를 제거하거나 `package.json > build.nsis.include` 연결을 끊지 않는다.
- `customCheckAppRunning`은 기본 NSIS 앱 실행 검사 UI 대신 앱 프로세스 종료만 시도해야 한다. 프로세스가 없는데도 `Remote Management cannot be closed. Please close it manually and click Retry to continue.` 메시지가 반복되는 경로를 만들면 안 된다.
- 이전 설치기의 잘못된 앱 실행 감지 때문에 새 설치가 막히지 않도록, `customInit`에서 기존/레거시 install 및 uninstall 레지스트리 키를 먼저 정리한다.
- 레지스트리 정리는 `customInstall`만으로 두면 늦다. electron-builder의 `installSection.nsh`는 `customInstall` 이전에 `uninstallOldVersion`을 실행하므로, 이전 언인스톨러가 먼저 실행되어 같은 오류를 다시 만들 수 있다.
- `customInit`의 순서는 유지한다.
  - 실행 중인 `${APP_EXECUTABLE_FILENAME}` 프로세스를 `taskkill`로 종료 시도한다.
  - `${UNINSTALL_REGISTRY_KEY}`, `${INSTALL_REGISTRY_KEY}`, 레거시 `e30582ec-f064-5e74-b4d4-cd418ff72823` 키를 HKCU/HKLM에서 정리한다.
- 실제 앱 프로세스가 남아 있는 경우는 `taskkill`이 처리하게 하고, 프로세스가 없는 경우에는 설치가 계속 진행되어야 한다.

## 검증

- Windows 설치기 수정 후에는 최소 `npm run dist:win`을 실행한다.
- 전체 릴리즈를 요청받은 경우 `rm -rf release && npm run dist:all`로 mac arm64/x64와 Windows x64 산출물을 모두 다시 만든다.
- 생성 후 `release/Remote Management-*-win-x64.exe`가 갱신되었는지 확인한다.
- `release/builder-debug.yml`에서 `build/installer.nsh` include가 포함되어 있는지 확인한다.
- 이전 버전 산출물 삭제 요청이 있었으면 `release/`에 오래된 버전 파일이 남아 있지 않은지 확인한다.
