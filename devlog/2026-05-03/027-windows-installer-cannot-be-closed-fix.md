# Windows 설치 닫힘 감지 메시지 대응

- **ID**: 027
- **날짜**: 2026-05-03
- **유형**: 버그 수정

## 작업 요약
설치 시 Remote Management 프로세스를 닫으라는 메시지가 계속 뜨는 문제를 분석했다. 프로세스 감지와 설치 중 앱 실행 정책을 보완했다.

## 원문 요청사항
`````text
remote management cannot be closed. please close it manually and click retry to continue 이런 메시지가 설치할때 뜨는데, 관리자 권한으로 실행해도 안되. 프로세스를 다 찾아봤는데 안떠있는 상태고, 컴퓨터를 껐다 키는것도 해봤는데 이 메시지가 떠
`````

## 변경 파일 목록
- `build/installer.nsh`: 실행 중 프로세스 확인 로직 조정
- `package.json`: NSIS runAfterFinish/shortcut/install 옵션 조정
