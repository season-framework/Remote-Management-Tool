# 회사 로고 아이콘 적용과 릴리즈 재생성

- **ID**: 052
- **날짜**: 2026-05-03
- **유형**: 설정 변경

## 작업 요약
프로젝트 루트의 `logo.png`를 기반으로 mac용 `.icns`, Windows용 `.ico`, Electron 런타임용 PNG 아이콘을 생성했다.
Electron 창 아이콘, mac 앱 번들 아이콘, Windows 설치/실행 아이콘, 웹 favicon에 회사 로고를 적용하고 릴리즈 산출물을 다시 생성했다.

## 원문 요청사항
```text
아이콘이 맘에 안드는데 logo.png 사용해서 회사 로고로 프로그램 로고 변경해서 다시 만들어줘
```

## 변경 파일 목록
- `logo.png`
  - 회사 로고 원본 이미지 추가
- `build/icons/icon.icns`
  - mac 앱 번들용 아이콘 생성
- `build/icons/icon.ico`
  - Windows 앱/설치 파일용 아이콘 생성
- `electron/assets/icon.png`
  - Electron 런타임 창 아이콘용 PNG 생성
- `electron/main.cjs`
  - `BrowserWindow` 아이콘 경로를 회사 로고 PNG로 설정
- `package.json`
  - electron-builder mac/win/nsis 아이콘 설정 추가
- `public/favicon.ico`
  - 앱 favicon을 회사 로고 기반 아이콘으로 교체
- `release/`
  - 로고 변경이 반영된 0.0.4 mac arm64/x64, Windows x64 릴리즈 산출물 재생성
- `devlog.md`
  - 052 작업 요약 행 추가
- `devlog/2026-05-03/052-company-logo-icon-release.md`
  - 052 작업 상세 기록 추가
