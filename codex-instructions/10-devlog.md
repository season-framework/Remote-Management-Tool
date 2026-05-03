# Devlog

이 프로젝트의 모든 개발 작업 완료 후에는 반드시 devlog를 작성해 작업 이력을 남긴다. 위치는 프로젝트 루트(`/Users/proin/Documents/remote-mgmt`) 기준으로 관리한다.

## 디렉토리 구조

```text
remote-mgmt/
├── devlog.md
└── devlog/
    └── {YYYY-MM-DD}/
        └── {NNN}-{slug}.md
```

## 요약 파일

`devlog.md`는 전체 작업 요약 테이블이다. 작업 완료 시 가장 아래에 한 줄을 추가한다.

```markdown
| 날짜 | ID | 작업 내용 | 상세 |
|------|-----|----------|------|
| 2026-05-03 | 001 | Electron + Angular 기반 SSH 관리 앱 초기 구성 | [상세](devlog/2026-05-03/001-initial-electron-angular-ssh-manager.md) |
```

## 상세 파일 형식

```markdown
# {작업 제목}

- **ID**: {NNN}
- **날짜**: {YYYY-MM-DD}
- **유형**: {리팩토링 | 기능 추가 | 버그 수정 | 문서 업데이트 | 설정 변경}

## 작업 요약
{2~3줄 요약}

## 원문 요청사항
````text
{사용자가 요청한 원문을 요약·의역·번역하지 않고 그대로 복사}
````

## 변경 파일 목록
{카테고리별로 변경 파일과 변경 내용 정리}
```

## 작성 규칙

1. 작업 완료 후 즉시 `devlog.md`에 행을 추가하고 상세 파일을 만든다.
2. 하나의 논리적 작업 단위는 하나의 상세 파일로 기록한다.
3. 날짜별 폴더가 없으면 생성한다.
4. 상세 파일의 `NNN`은 해당 날짜 폴더 내 기존 상세 파일 개수 + 1이며 3자리로 제로패딩한다.
5. 날짜가 바뀌면 `NNN`은 다시 `001`부터 시작한다.
6. 상세 파일에는 `## 원문 요청사항` 섹션을 반드시 포함한다.
7. 원문 요청사항은 요약, 의역, 번역하지 않는다.
8. 사용자가 여러 메시지로 요구사항을 보완한 경우, 해당 작업에 반영한 관련 원문 메시지를 시간순으로 모두 남긴다.
9. TODO 기반 작업은 `.github/task/todo.md`의 작업 지시 원문을 그대로 남긴다.
10. 코드 블록 안의 철자, 줄바꿈, 언어 표기를 임의로 고치지 않는다. 원문 안에 코드펜스가 있으면 상세 파일의 원문 블록은 더 긴 fence(````)를 사용해 원문을 보존한다.

## 작업 유형 기준

- `기능 추가`: 사용자 기능, UI, IPC, 저장소 API 등 새 동작 추가.
- `버그 수정`: 오류, 렌더 갱신, 패키징 실패, 인증 실패 등 결함 수정.
- `리팩토링`: 동작은 유지하면서 구조, 상태관리, 저장 모델을 재구성.
- `문서 업데이트`: instruction, devlog, README 등 문서 작업.
- `설정 변경`: 버전, 빌드, 패키징, 설치 설정 변경.

## 변경 파일 목록 작성 기준

- `Renderer`: `src/app/app.ts`, `src/app/app.html`, `src/app/app.css`, `src/app/ssh-api.types.ts`.
- `Electron`: `electron/main.cjs`, `electron/preload.cjs`.
- `Build/Packaging`: `package.json`, `package-lock.json`, `build/*`, `release/*`.
- `Instructions/Docs`: `codex-instructions/*`, `devlog.md`, `devlog/**/*`.
- 파일을 직접 변경하지 않은 요청은 `변경 파일 없음` 또는 `작업 기록/운영 작업`으로 명시한다.
