# Codex Instruction Index

이 문서는 이 프로젝트에서 Codex가 가장 먼저 읽어야 하는 목차입니다. 작업 범위에 맞는 문서를 골라 읽고, 보안 영향이 있는 작업은 반드시 관련 규칙을 함께 확인합니다.

## 필수 순서

1. `01-system-definition.md`
   - 앱의 목적, 사용자, 지원 플랫폼, 핵심 기능 범위.
2. `02-architecture.md`
   - Electron main/preload/Angular renderer 경계와 데이터 흐름.
3. `08-development-rules.md`
   - 코드 작성, 테스트, UX, 변경 범위 원칙.

## 기능별 참조

- SSH config Host 관리: `03-ssh-config-management.md`
- id_rsa/id_rsa.pub 관리: `04-key-management.md`
- 매크로 저장/업로드/원격 실행: `05-macro-execution.md`
- Angular + Tailwind UI 규칙: `06-ui-guidelines.md`
- 보안, 권한, 운영 리스크: `07-security-and-operations.md`

## 빠른 판단 규칙

- 파일 시스템, SSH command, key material에 접근하는 코드는 Electron main process에 둔다.
- Renderer는 preload가 노출한 제한된 API만 호출한다.
- `~/.ssh/config` 저장 전에는 반드시 백업을 만든다.
- 사용자의 private key 내용을 UI나 로그에 노출하지 않는다.
- 원격 명령 실행 결과는 성공/실패와 stdout/stderr를 로그 패널에 보여준다.
