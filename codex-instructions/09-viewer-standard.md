# Viewer Standard

이 문서는 파일 탭에서 원격 파일을 여는 모든 기능을 `뷰어`로 표준화하기 위한 규격입니다.

## 기본 개념

- 뷰어는 원격 파일 하나를 여는 탭 단위 상태입니다.
- 파일 목록의 현재 경로와 열린 뷰어 탭은 서로 독립적입니다.
- 사용자가 다른 경로로 이동해도 이미 열린 뷰어는 닫히지 않습니다.
- 같은 세션에서 여러 파일을 열면 오른쪽 영역에 탭으로 쌓입니다.
- Host가 변경되면 이전 Host의 원격 파일 뷰어는 모두 닫습니다.

## 뷰어 종류

- `markdown`: `.md`, `.markdown` 파일을 GitHub 스타일 미리보기로 표시합니다.
- `editor`: Monaco가 편집할 수 있는 텍스트 파일을 편집기로 표시합니다.
- `image`: 이미지 파일을 미리보기로 표시합니다.

## Markdown 규칙

- Markdown 파일을 클릭하면 기본은 미리보기입니다.
- Markdown 미리보기에는 `편집` 액션을 제공합니다.
- `편집` 액션을 누르면 같은 뷰어 탭을 Monaco editor 모드로 전환합니다.
- Markdown 렌더링은 renderer에서 처리하되 HTML escape를 기본으로 합니다.

## Monaco Editor 규칙

- Monaco editor는 renderer에서만 생성합니다.
- 원격 파일 읽기/저장은 preload API를 통해 Electron main process에 위임합니다.
- editor 탭은 `content`, `originalContent`, `dirty` 상태를 가집니다.
- 저장 성공 시 `originalContent`를 현재 내용으로 갱신하고 `dirty`를 false로 바꿉니다.
- `Cmd/Ctrl + S`는 파일 탭의 editor 뷰어가 활성화된 경우 원격 저장으로 동작합니다.
- 텍스트 파일 읽기 제한은 5MB입니다.

## 지원 텍스트 포맷

- 대표 지원 확장자: `html`, `css`, `js`, `ts`, `jsx`, `tsx`, `json`, `py`, `sh`, `zsh`, `bash`, `sql`, `xml`, `yaml`, `yml`, `toml`, `ini`, `java`, `go`, `rs`, `rb`, `php`, `md`, `mdx`, `txt`.
- 확장자가 없더라도 `.bashrc`, `.zshrc`, `.gitconfig`, `Dockerfile`, `Makefile`처럼 명확한 텍스트 설정 파일은 editor로 엽니다.
- 지원 목록에 없는 파일은 다운로드 동작을 유지합니다.

## 이미지 규칙

- 지원 확장자: `png`, `jpg`, `jpeg`, `gif`, `webp`, `bmp`, `svg`, `ico`, `avif`.
- 이미지는 원격에서 base64로 읽어 data URL로 표시합니다.
- 이미지 읽기 제한은 20MB입니다.

## UI 규칙

- 파일 이름 클릭은 파일 종류에 따라 열기, 미리보기, 편집, 다운로드 중 하나로 동작합니다.
- 뷰어가 열려 있으면 파일 목록은 왼쪽 이름 중심 목록으로 축소하고 오른쪽에 뷰어를 표시합니다.
- 열린 파일 탭에는 파일명과 dirty 표시를 보여줍니다.
- 뷰어 탭 닫기는 해당 탭만 닫고 현재 경로는 바꾸지 않습니다.
