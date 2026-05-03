# 표준 파일 뷰어 탭과 Monaco/Image Preview

- **ID**: 042
- **날짜**: 2026-05-03
- **유형**: 기능 추가

## 작업 요약
Markdown 미리보기, Monaco editor, 이미지 preview를 표준 뷰어 탭 모델로 통합했다. 여러 파일을 탭으로 열고 경로 이동과 독립적으로 유지되도록 구성했다.

## 원문 요청사항
`````text
- 마크다운 프리뷰 기능에서 편집으로 열기 기능 만들어주고 편집으로 열기하면 monaco 에디터로 편집되게 해줘.
- html, css, py, js, ts 등 텍스트 형태로 된 포맷에서 monaco에서 지원 가능한 포맷이면 전부 monaco 에디터 편집창 열리도록 기능 만들어줘.
- 이미지 파일을 누르면 이미지 프리뷰가 뜨도록 해줘.
- 이런 기능들(마크다운 프리뷰, monaco, 이미지뷰어 등)을 뷰어라고 표준화해서 규격을 정리해줘
- 뷰어가 열려있으면 네비게이션에서 다른 경로로 이동해도 뷰어는 열려있게 해주고, 파일 여러개를 키면 탭으로 열리도록 해줘.
`````

## 변경 파일 목록
- `src/app/app.ts`: FileViewerTab 모델, viewer 탭 상태, Monaco 저장, 이미지 data URL 처리 추가
- `src/app/app.html`: viewer tab UI와 markdown/editor/image 영역 추가
- `electron/main.cjs`: 원격 텍스트 저장과 이미지 데이터 읽기 API 추가
- `electron/preload.cjs`: viewer용 file API 노출
- `codex-instructions/09-viewer-standard.md`: 뷰어 표준 규격 문서 추가
