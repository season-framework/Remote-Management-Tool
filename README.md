# Remote Management

Electron + Angular + Tailwind 기반 SSH 관리 데스크톱 앱입니다.

## 주요 기능

- `~/.ssh/config` Host 블록 목록화, 추가, 수정, 삭제, 순서 이동
- `id_rsa`, `id_rsa.pub` 신규 발급, 재발급, 삭제
- Host별 원격 `authorized_keys`에 로컬 `id_rsa.pub` 등록
- 전역 매크로 저장 후 Host에서 선택 실행
- 매크로 업로드 항목에서 하나의 버튼으로 파일 또는 폴더 선택
- 비밀번호가 필요한 Host 접속 테스트와 매크로 실행
- 실행 결과 stdout/stderr 로그 확인

## 실행

```bash
npm run electron:dev
```

빌드 결과를 Electron으로 확인하려면:

```bash
npm run electron:preview
```

Angular 단독 빌드:

```bash
npm run build
```

## Codex 인스트럭션

프로젝트 작업 규칙은 `codex-instructions/00-index.md`를 먼저 확인하세요. 기능별 세부 규칙은 같은 폴더의 문서로 분리되어 있습니다.

## 보안 메모

- Renderer는 Node.js API에 직접 접근하지 않고 preload API만 사용합니다.
- `~/.ssh/config` 저장 전 백업을 생성합니다.
- private key 내용은 UI나 로그에 표시하지 않습니다.
- 원격 실행은 사용자의 SSH 설정과 인증 상태에 의존합니다.
