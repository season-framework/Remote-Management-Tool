# v0.0.4 및 Intel macOS 릴리즈

- **ID**: 034
- **날짜**: 2026-05-03
- **유형**: 설정 변경

## 작업 요약
앱 버전을 v0.0.4로 올리고 릴리즈 파일을 다시 생성했다. Apple Silicon뿐 아니라 Intel Mac용 x64 DMG/ZIP 산출물도 함께 만들도록 구성했다.

## 원문 요청사항
`````text
버전을 v0.0.4로 올려주고 릴리즈 파일 만들어줘. 인텔 맥 용으로도 만들어줘
`````

## 변경 파일 목록
- `package.json`: 버전, electron-builder, dist script, NSIS/DMG 설정 변경
- `package-lock.json`: 패키지 의존성 잠금 파일 갱신
- `build/installer.nsh`: Windows NSIS 설치/삭제 동작 보완
- `release/*`: macOS/Windows 배포 산출물 생성
