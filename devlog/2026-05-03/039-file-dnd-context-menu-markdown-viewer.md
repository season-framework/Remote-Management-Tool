# 파일 드래그 업로드, 컨텍스트 메뉴, Markdown 뷰어

- **ID**: 039
- **날짜**: 2026-05-03
- **유형**: 기능 추가

## 작업 요약
파일/폴더 드래그앤드롭 업로드와 원격 항목 우클릭 메뉴를 추가했다. 이름 변경, 다운로드, 이동, 폴더 다운로드, 원격 드래그 이동, GitHub 스타일 Markdown 뷰어를 구현했다.

## 원문 요청사항
`````text
- 파일 목록에 드래그앤드랍으로 파일/폴더 업로드하는 기능 만들어줘
- 오른쪽 마우스 누르면 "이름 변경", "다운로드", "이동" 기능 만들어주고 폴더 다운로드 기능도 만들어줘. 그리고 드래그 드랍으로 파일을 다른 폴더로 이동시키는 기능도 만들어줘.
- md 파일 누르면 md 파일 뷰어로 파일 열리는 기능 만들어주는데 파일이 열리면 크기/수정일 안보이고 이름 부분만 좌측으로 남고 오른쪽 영역에 뷰어가 열리게 해줘. md 뷰어는 깃허브 스타일로 열리도록해줘
`````

## 변경 파일 목록
- `electron/main.cjs`: SFTP recursive upload/download/move/delete 기반 추가
- `src/app/app.ts`: drag/drop, context menu, markdown renderer 상태 추가
- `src/app/app.html`: 파일 목록 split view와 context menu 추가
- `src/app/app.css`: GitHub markdown 스타일 추가
