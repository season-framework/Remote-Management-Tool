# 매크로 스크립트 Monaco 에디터 적용

- **ID**: 019
- **날짜**: 2026-05-03
- **유형**: 기능 추가

## 작업 요약
매크로 관리 화면의 shell script 입력을 textarea에서 Monaco editor로 변경했다. 설정 화면의 남은 높이를 계산해 editor가 화면 높이에 맞게 채워지도록 layout 동기화를 추가했다.

## 원문 요청사항
`````text
매크로 관리 페이지에서 쉘 스크립트 부분 에디터를 모나코 에디터로 변경해줘. 높이는 전체 화면 크기 인식해서 전체화면대비 남아있는 영역 높이가 채워지도록 해줘
`````

## 변경 파일 목록
- `src/app/app.ts`: Monaco lazy loading, shell language token provider, layout observer 추가
- `src/app/app.html`: macro script editor host 적용
- `src/app/app.css`: editor 영역 높이/표면 스타일 보완
- `package.json`: monaco-editor 의존성 반영
