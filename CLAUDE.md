# Playground

React + Vite 멀티 페이지 앱. 기능마다 `<기능>/index.html` + `src/<기능>/`를 두고 GitHub Pages(`/playground/`)로 배포한다. 크롬 확장 프로그램은 `extensions/<이름>/`에 빌드 없이 두고, 사이트에는 안내 페이지와 ZIP만 둔다. 자세한 내용은 README.md.

## 반드시 지킬 것

- 기능 폴더(`src/<기능>/`)는 자기 폴더와 `src/shared/`만 import한다. 다른 기능 폴더를 import하지 않는다. `src/shared/`는 기능 폴더를 import하지 않는다. `npm run check`(빌드 전 자동 실행)가 검사한다.
- 여러 기능이 쓰는 코드는 `src/shared/`로 옮긴다. 기능 간 이동은 링크로 하고, 첫 화면 링크는 `src/shared/site.js`의 `HUB_URL`을 쓴다.
- localStorage 키는 `playground.<기능>.`으로 시작한다 (모든 기능과 다른 repo가 yul456.github.io 저장소를 함께 씀).
- 새 기능은 `vite.config.js`의 `input`과 `src/home/App.jsx`의 `FEATURES`에 함께 추가한다. `FEATURES`에는 첫 화면의 묶음(`group`: `GROUPS`의 하나)도 적는다. 첫 화면은 2026-12-01부터 종류별로 묶어 보인다(내가 낸 개선 후보를 사용자가 골랐다. 전에는 만든 순서대로 한 줄이었다). 묶음과 순서(사진 · 영상·소리 · 파일·글 · 브라우저 확장 · 골프·날씨 · 놀이)는 내가 정했다.
- 패키지를 추가하면 README.md "구조" 표에 어느 기능이 쓰는지 적는다.
- 저장된 설정 값이 지금 고를 수 있는 값(선택지·범위)에 없으면 그 옵션의 기본값으로 한다. 가장 가까운 값으로 옮기지 않는다(사용자 결정, 2026-11-30, 모든 기능과 확장 프로그램 공통).
- 이미지·영상은 기본적으로 품질을 최대한 유지한다. 용량 때문에 줄이는 것은 나중에 사용자가 따로 고르는 일이다(사용자 규칙, 2026-12-02, 모든 기능과 확장 프로그램 공통). 품질에 관한 옵션은 가장 좋은 값을 기본으로 하고, 다시 만들 때 화소·색 정보를 잃지 않게 한다(말없이 줄이거나 sRGB로 바꾸지 않는다). 용량을 줄이는 쪽은 옵션으로만 둔다.
- 폴더를 고르거나(보기·수정) 파일을 직접 고른 뒤 저장할 폴더를 묻는 일은 `src/shared/folderAccess.js`(`pickFolder`·`pickSaveFolder`)로 한다. 쓰기를 막아 둔 브라우저(회사 PC 정책 등)면 폴더는 다음부터 읽기로만 열고, 저장할 폴더는 묻지 않고 결과를 다운로드로 받는다. 메뉴마다 따로 만들지 않는다(2026-11-30 사용자 요청으로 맞췄다).
- `vite.config.js`의 `base`는 저장소 이름과 같아야 한다.
- 개발 서버 포트는 5500 고정 (다른 프로젝트가 5173 사용).
- Node 26 (`.nvmrc`).

## 기능마다의 주의점

기능마다의 주의점(사용자가 정한 것, 그렇게 만든 까닭, 재 본 값, 확인하지 못한 것)은 그 기능 폴더의 `CLAUDE.md`에 있다. 2026-12-01에 이 파일에서 글을 그대로 옮겼다(사용자 결정. 이 파일이 30만 바이트라 대화마다 통째로 읽혔다). 그 폴더의 파일을 읽으면 함께 읽힌다.

- 그 기능의 코드를 읽지 않고 설명하거나 제안할 때도 그 폴더의 `CLAUDE.md`를 먼저 읽는다. 사용자가 하지 않기로 한 것, 다시 제안하지 않기로 한 것이 거기 적혀 있다.
- 새로 알게 된 것과 사용자가 정한 것은 그 폴더의 `CLAUDE.md`에 적는다. 이 파일에는 모든 기능에 걸친 규칙만 둔다.
- 새 기능을 만들면 그 폴더에 `CLAUDE.md`를 만들고 아래 표에 더한다.

| 기능 | 주의점 |
|---|---|
| 골프 (메뉴, 스코어카드 사진 인식, 라운드 날씨, 3D 코스) | `src/golf/CLAUDE.md` |
| 날씨 | `src/weather/CLAUDE.md` |
| 돌림판 · 구슬 레이스 · 지뢰찾기 · 숫자 야구 · 스도쿠 · 리버시 | `src/wheel/` · `src/ball/` · `src/mines/` · `src/baseball/` · `src/sudoku/` · `src/reversi/`의 `CLAUDE.md` (사다리 타기 `src/ladder/`는 적어 둔 것이 없다) |
| 사진 세로로 붙이기 | `src/stitch/CLAUDE.md` |
| 사진 형식 바꾸기 | `src/convert/CLAUDE.md` |
| 사진 비교 | `src/photo-compare/CLAUDE.md` |
| 사진 자르기 | `src/crop/CLAUDE.md` |
| 영상 장면 뽑기 · 움짤 만들기 · 화면 녹화 | `src/video-frames/` · `src/gif/` · `src/screen-record/`의 `CLAUDE.md` |
| 오디오 자르기 · 오디오 형식 바꾸기 | `src/audio-cut/` · `src/audio-convert/`의 `CLAUDE.md` |
| 파일 이름 바꾸기 | `src/rename/CLAUDE.md` |
| JSON 보기 · 글 비교 | `src/json/` · `src/diff/`의 `CLAUDE.md` |
| 문서 보기 (한글 HWP·HWPX, 워드 DOCX, 엑셀 XLSX) | `src/doc-view/CLAUDE.md` |
| 페이지 도우미(확장 프로그램 `extensions/photo-saver/`, 안내 페이지 `src/photo-saver/`) | `extensions/CLAUDE.md` (확장 프로그램 폴더 안에 두면 ZIP에 들어가서 한 단계 위에 둔다. 안내 페이지만 고칠 때도 이것을 읽는다) |

여러 기능이 함께 쓰는 `src/shared/`의 코드는 그것을 처음 만든 기능 쪽에 경위가 적혀 있다.

- 저장(`saveToFolder.js`), JPG 품질 선택지와 잰 값(`jpgQuality.js`), 너무 긴 그림 나누기와 폭이 다른 사진(`imageInfo.js`), 만든 그림의 표시(`resultMark.js`), 이름순(`fileNames.js`): `src/stitch/CLAUDE.md`
- 자를 줄 찾기(`rowCuts.js`): `src/convert/CLAUDE.md`, `src/photo-compare/CLAUDE.md`
- 폴더 읽기(`folderScan.js`), 오디오 태그(`audioTags.js`), 깨진 한글 바로잡기(`textRepair.js`): `src/audio-convert/CLAUDE.md`, `src/rename/CLAUDE.md`
- 폴더 고르기(`folderAccess.js`): 위 "반드시 지킬 것"
- 끌어다 놓기(`dropItems.js`·`useFileDrop.js`, `folderAccess.js`의 `askToWrite`): `src/convert/CLAUDE.md` (사진·오디오 형식 바꾸기, 사진 세로로 붙이기, 사진 자르기, 파일 이름 바꾸기, JSON 보기, 오디오 자르기가 쓴다)
- 원본을 옮겨 두는 폴더 이름과 겹치지 않는 이름(`fileNames.js`의 `KEEP_FOLDER`·`TRASH_FOLDER`·`inHeldFolder`·`freeName`), 바꾼 뒤 원본 옮기기(`keepOriginal.js`): `src/stitch/CLAUDE.md`의 "원본을 옮겨 둔 폴더", `src/convert/CLAUDE.md`
- JPG·PNG 조각 읽기·색 정보(ICC) 옮기기(`jpegMeta.js`·`pngMeta.js`·`colorProfile.js`): `src/crop/CLAUDE.md`(화질과 색), `src/convert/CLAUDE.md`(JPG → JPG 품질만 바꾸기, 넓은 색 영역 사진의 색)
- JPG 품질 알아보기(`jpegQuality.js`·`useJpegQualities.js`): `src/convert/CLAUDE.md`의 "JPG 품질 보기" (사진 형식 바꾸기·사진 자르기·사진 비교가 쓴다)
- 저장한 그림 보기(`viewFile.js`), 지난번 폴더 다시 열기(`lastFolder.js`, `folderAccess.js`의 `reopenFolder`): `src/stitch/CLAUDE.md` (붙이기·사진 형식 바꾸기·사진 자르기가 보기를, 거기에 오디오 형식 바꾸기·파일 이름 바꾸기까지가 다시 열기를 쓴다)
