# 기존 릴리즈 산출물 정리와 0.0.4 패키징

- **ID**: 051
- **날짜**: 2026-05-03
- **유형**: 설정 변경

## 작업 요약
기존 `release/` 폴더를 삭제해 이전 릴리즈 산출물을 정리한 뒤 현재 워크트리 상태로 새 릴리즈를 생성했다.
mac arm64/x64 DMG 및 ZIP, Windows x64 NSIS 설치 파일을 `release/` 폴더에 다시 생성했다.

## 원문 요청사항
```text
현재 상태를 릴리즈로 만들어줘. 이전 릴리즈 파일 다 날려줘
```

## 변경 파일 목록
- `release/`
  - 기존 릴리즈 산출물 삭제 후 0.0.4 mac arm64/x64, Windows x64 릴리즈 산출물 재생성
- `dist/remote-mgmt/`
  - Angular 빌드 산출물 갱신
- `devlog.md`
  - 051 작업 요약 행 추가
- `devlog/2026-05-03/051-release-clean-and-package-004.md`
  - 051 작업 상세 기록 추가
