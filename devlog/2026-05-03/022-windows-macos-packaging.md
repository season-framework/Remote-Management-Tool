# Windows exe와 macOS 설치 파일 패키징

- **ID**: 022
- **날짜**: 2026-05-03
- **유형**: 설정 변경

## 작업 요약
Windows와 macOS에서 설치 가능한 배포 파일을 만들도록 electron-builder 설정과 dist script를 구성했다. macOS DMG/ZIP와 Windows NSIS 산출물을 생성하는 흐름을 추가했다.

## 원문 요청사항
`````text
윈도우에서 쓸 수 있게 exe랑 맥에서 쓸수 있도록 설치파일 패키징해줘
`````

## 변경 파일 목록
- `package.json`: 버전, electron-builder, dist script, NSIS/DMG 설정 변경
- `package-lock.json`: 패키지 의존성 잠금 파일 갱신
- `build/installer.nsh`: Windows NSIS 설치/삭제 동작 보완
- `release/*`: macOS/Windows 배포 산출물 생성
