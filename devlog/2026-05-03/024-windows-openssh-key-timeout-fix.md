# Windows OpenSSH key 접속 timeout 대응

- **ID**: 024
- **날짜**: 2026-05-03
- **유형**: 버그 수정

## 작업 요약
Windows에서 key 기반 접속 테스트 시 config 경로와 OpenSSH 옵션 문제로 banner exchange timeout이 발생하는 상황을 점검했다. Windows 경로 처리와 접속 테스트 옵션을 보완하고 릴리즈를 다시 생성했다.

## 원문 요청사항
`````text
ssh 접속에서 key 설정해서 들어갈라면 아래 오류가 윈도우에서 발생하는데 확인해서 고쳐주고 릴리즈 다시해줘.

접속 테스트
status: running
host: river.seasonai.net
started: 2026. 5. 2. 오후 7:16:06

Connection test
$ ssh -F C:\Users\river.ssh\config -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 -o ServerAliveCountMax=1 river.seasonai.net true
stderr:
Connection timed out during banner exchange
Connection to UNKNOWN port 65535 timed out
exit: 255, duration: 10040ms

status: failed
finished: 2026. 5. 2. 오후 7:16:16
`````

## 변경 파일 목록
- `electron/main.cjs`: Windows OpenSSH config 경로와 접속 테스트 옵션 보완
- `package.json`: 재배포 설정 유지
- `release/*`: Windows 릴리즈 재생성
