# wiz codex 설정 매크로 업데이트

- **ID**: 017
- **날짜**: 2026-05-03
- **유형**: 기능 추가

## 작업 요약
wiz-vscode VSIX 다운로드/설치와 Codex MCP 설정 파일 갱신, AGENTS.md 작성 절차를 매크로 스크립트에 반영했다. 원격 서버에서 WIZ MCP를 Codex와 함께 사용할 수 있도록 자동화 내용을 정리했다.

## 원문 요청사항
`````text
"wiz codex 설정" 이라는 매크로에서 아래 내용 반영해서 업데이트해줘.

- https://github.com/season-framework/wiz-vscode/releases/download/v1.4.2/wiz-vscode-1.4.2.vsix 이 파일을 다운받아서 "/root/.vscode-server/extensions/season-framework.wiz-vscode-1.4.2/src/mcp/index.js" 이 경로에 설치하는데, vsix 파일이 원래는 vscode에서 관리하는건데, 아마 vscode가 설치가 안되어 있으면 vscode에서 원격 서버에 설치하듯이 설치 한 후에 익스텐션 설치가 필요할 것 같아.

- ~/.codex/config.toml 이 경로에 아래 설정을 자동 입력하도록 추가해줘.
```toml
[mcp_servers.wiz]
command = "node"
args = ["/root/.vscode-server/extensions/season-framework.wiz-vscode-1.4.2/src/mcp/index.js"]
cwd = "/opt/app"
startup_timeout_sec = 30
tool_timeout_sec = 120
required = true

[mcp_servers.wiz.env]
NODE_PATH = "/root/.vscode-server/extensions/season-framework.wiz-vscode-1.4.2/node_modules"
WIZ_WORKSPACE = "/opt/app"
```

- ~/.codex/AGENTS.md 파일에 아래 내용 들어가게 적용해줘.
```md
# Codex Instructions

Follow `.github/copilot-instructions.md`.

Before code changes, if `.github/custom/custom-instructions.md` exists, read it first.
If that file lists reference files, read the relevant referenced files too.

For WIZ work:
- Use WIZ MCP tools first.
- Start with `wiz_workspace_status`.
- Modify only the current WIZ project.
- Use `wiz_source_*`, `wiz_package_*`, and `wiz_project_*` according to the target path.```
`````

## 변경 파일 목록
- `electron/main.cjs`: 매크로 저장/실행 데이터 반영
- `src/app/app.ts`: 매크로 목록 로딩 및 저장 상태 반영
- `src/app/app.html`: 매크로 관리 화면 반영
