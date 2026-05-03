# Windows NSIS 이전 언인스톨러 오탐 차단과 릴리즈 재생성

- **ID**: 053
- **날짜**: 2026-05-03
- **유형**: 버그 수정 | 문서 업데이트 | 설정 변경

## 작업 요약
Windows 설치 시 실제 프로세스가 없는데도 이전 설치기의 언인스톨러가 실행 중 프로세스 오탐 메시지로 설치를 막는 경로를 차단했다.
NSIS `customInit` 단계에서 현재/레거시 install 및 uninstall 레지스트리 키를 먼저 정리하도록 변경하고, 같은 문제가 재발하지 않도록 릴리즈 패키징 인스트럭션을 추가했다.

## 원문 요청사항
```text
윈도우에서 설치프로그램에서 프로세스 다 꺼져있는데 설치가 안되. 프로세스가 살아있다고 안되는데 이 부분 확인해서 설치파일 고쳐주고, 이 조치 내용 이전에도 있었는데 내용 확인해서 릴리즈 만들때 윈도우용은 이 문제 없도록 인스트럭션 업데이트해줘
```

## 변경 파일 목록
- `build/installer.nsh`
  - `customInit`에서 실행 중 앱 종료 시도 후 현재/레거시 설치 레지스트리 키를 정리하도록 변경
  - 이전 언인스톨러가 먼저 실행되어 `cannot be closed` 메시지로 설치를 막는 경로 차단
- `codex-instructions/00-index.md`
  - 릴리즈/패키징 인스트럭션 참조 추가
  - Windows 릴리즈 전 NSIS 규칙 확인 항목 추가
- `codex-instructions/11-release-packaging.md`
  - Windows NSIS 설치기 프로세스 오탐 방지 규칙 추가
  - `customInit` 레지스트리 정리 위치와 검증 절차 문서화
- `release/`
  - 수정된 설치기 설정이 반영된 0.0.4 mac arm64/x64, Windows x64 릴리즈 산출물 재생성
- `devlog.md`
  - 053 작업 요약 행 추가
- `devlog/2026-05-03/053-windows-nsis-stale-uninstaller-fix.md`
  - 053 작업 상세 기록 추가
