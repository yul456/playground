# Playground

이것저것 만들어 보는 도구 모음입니다. React + Vite로 기능마다 페이지를 따로 빌드해 GitHub Pages에 배포합니다.

- 사이트: https://yul456.github.io/playground/
- 날씨: https://yul456.github.io/playground/weather/
- 사다리 타기: https://yul456.github.io/playground/ladder/
- 돌림판: https://yul456.github.io/playground/wheel/
- 구슬 레이스: https://yul456.github.io/playground/ball/
- 지뢰찾기: https://yul456.github.io/playground/mines/
- 숫자 야구: https://yul456.github.io/playground/baseball/
- 스도쿠: https://yul456.github.io/playground/sudoku/
- 리버시: https://yul456.github.io/playground/reversi/
- 골프 스코어카드: https://yul456.github.io/playground/golf/scorecard/
- 골프 라운드 날씨: https://yul456.github.io/playground/golf/weather/
- 골프 3D 코스: https://yul456.github.io/playground/golf/3d/
- 사진 세로로 붙이기: https://yul456.github.io/playground/stitch/
- 사진 형식 바꾸기: https://yul456.github.io/playground/convert/
- 사진 비교: https://yul456.github.io/playground/photo-compare/
- 사진 자르기: https://yul456.github.io/playground/crop/
- 영상 장면 뽑기: https://yul456.github.io/playground/video-frames/
- 움짤 만들기: https://yul456.github.io/playground/gif/
- 화면 녹화: https://yul456.github.io/playground/screen-record/
- 페이지 도우미(크롬 확장 프로그램 안내·ZIP): https://yul456.github.io/playground/photo-saver/
- 오디오 자르기: https://yul456.github.io/playground/audio-cut/
- 오디오 형식 바꾸기: https://yul456.github.io/playground/audio-convert/
- 파일 이름 바꾸기: https://yul456.github.io/playground/rename/
- JSON 보기: https://yul456.github.io/playground/json/
- 글 비교: https://yul456.github.io/playground/diff/
- 문서 보기: https://yul456.github.io/playground/doc-view/

## 실행

Node 26을 씁니다 (`.nvmrc`).

```bash
npm install
npm run dev        # http://localhost:5500/playground/
npm run build      # 경계 검사 후 dist/ 생성
npm run preview    # 빌드 결과를 5500 포트에서 확인
```

다른 프로젝트가 5173 포트를 쓰고 있어 개발 서버는 5500으로 고정했습니다.

## 구조

```
index.html              첫 화면(기능 목록) 입구
weather/index.html      날씨 기능 입구
ladder/index.html       사다리 타기 입구
wheel/index.html        돌림판 입구
ball/index.html         구슬 레이스 입구
mines/index.html        지뢰찾기 입구
baseball/index.html     숫자 야구 입구
sudoku/index.html       스도쿠 입구
reversi/index.html      리버시 입구
golf/index.html         예전 골프 주소. 날씨 공유 링크(?lat=…)는 golf/weather/로, 나머지는 golf/scorecard/로 넘긴다
golf/scorecard/        골프 스코어카드 입구 (index.html)
golf/weather/          골프 라운드 날씨 입구
golf/3d/               골프 3D 코스 입구
stitch/index.html       사진 세로로 붙이기 입구
convert/index.html      사진 형식 바꾸기 입구
photo-compare/index.html 사진 비교 입구
crop/index.html         사진 자르기 입구
video-frames/index.html 영상 장면 뽑기 입구
gif/index.html          움짤 만들기 입구
screen-record/index.html 화면 녹화 입구
photo-saver/index.html  페이지 도우미(크롬 확장 프로그램) 안내 페이지 입구. 빌드하면 옆에 photo-saver.zip이 생긴다
                        (확장 프로그램이 새 판을 알아보는 version.json도 함께 생긴다)
audio-cut/index.html    오디오 자르기 입구
audio-convert/index.html 오디오 형식 바꾸기 입구
rename/index.html       파일 이름 바꾸기 입구
json/index.html         JSON 보기 입구
diff/index.html         글 비교 입구
doc-view/index.html     문서 보기 입구
extensions/
  photo-saver/          페이지 도우미 크롬 확장 프로그램(1.18.0까지 이름은 페이지 사진 받기). 빌드 없이 이 폴더째 설치한다
src/
  shared/               여러 기능이 함께 쓰는 것 (base.css, site.js, weatherCodes.js, WeatherIcon.jsx, geo.js, Confetti.jsx, random.js,
                        고른 폴더에 저장하는 saveToFolder.js, download.js, format.js, fileNames.js,
                        그림 머리와 JPG 크기 한계 imageInfo.js, 긴 그림을 나눌 줄 찾기 rowCuts.js, JPG 품질 jpgQuality.js,
                        만든 그림에 넣는 표시 resultMark.js,
                        고른 폴더 읽기 folderScan.js, 오디오 태그 보이기·견주기 audioTags.js, 깨진 한글 고치기 textRepair.js,
                        폴더 고르기와 저장 권한 folderAccess.js, 끌어다 놓은 폴더·파일 받기 dropItems.js·useFileDrop.js,
                        지난번 폴더 다시 열기 lastFolder.js, 저장한 그림을 새 탭에서 보기 viewFile.js,
                        바꾼 뒤 원본을 "원본" 폴더로 옮기기 keepOriginal.js,
                        JPG 조각 읽기와 색 정보(ICC) 옮기기 jpegMeta.js, PNG 조각 pngMeta.js,
                        색 정보 읽고 넣기 colorProfile.js, JPG 품질 알아보기 jpegQuality.js·useJpegQualities.js)
  home/                 첫 화면. FEATURES 배열에 기능 카드를 두고 GROUPS의 묶음별로 보인다
  weather/              날씨 기능
  ladder/               사다리 타기
  wheel/                돌림판
  ball/                 구슬 레이스 (코스 데이터는 ball/courses/에 하나씩)
  mines/                지뢰찾기
  baseball/             숫자 야구
  sudoku/               스도쿠 (규칙·문제 만들기·풀이기는 sudoku.js)
  reversi/              리버시 (규칙과 컴퓨터는 reversi.js)
  golf/                 골프 메뉴 세 페이지(스코어카드·라운드 날씨·3D 코스)가 함께 쓰는 폴더 (3D 코스 데이터는 golf/courses3d/)
  stitch/               사진 세로로 붙이기 (PNG를 줄 단위로 이어 쓰는 png.js, 백그라운드 작업 stitchWorker.js,
                        폴더로 붙이기 folders.js, 사진을 골라 붙이기 photos.js·PickedSection.jsx)
  convert/              사진 형식 바꾸기 (폴더 읽기와 건너뛰기 규칙 folders.js, 백그라운드 작업 convertWorker.js)
  photo-compare/        사진 비교 (칸 나누기 규칙 tiles.js, 판과 설정 versions.js, 그림 열기·칸 만들기·용량 재기 compareWorker.js,
                        받은 칸 기억 session.js, 캔버스에 그리는 보기 칸 Viewer.jsx)
  crop/                 사진 자르기 (설정·저장 이름 rules.js, 직선 경계·누른 곳 맞추기·여백 regions.js, 그림 머리와 색 정보 옮기기 imageMeta.js,
                        자르고 저장할 그림 만들기 cropWorker.js·cropJobs.js, 고치는 칸 Editor.jsx, 목록의 작은 그림 Thumb.jsx)
  video-frames/         영상 장면 뽑기 (장면 찾기 scenes.js, Mediabunny로 영상 열기·작게 보기·장면 그림 만들기 video.js,
                        시각·저장 이름 names.js, 설정 settings.js)
  photo-saver/          페이지 도우미 안내 페이지 (설치 방법, ZIP 받기)
  audio-cut/            오디오 자르기 (MP3를 조각 단위로 자르는 mp3.js, WAV를 자르는 wav.js, 태그 읽기 tags.js,
                        다른 형식을 Mediabunny로 자르는 media.js, OGG 태그 칸 보정 oggTags.js, 파형 analyze.js·Waveform.jsx)
  audio-convert/        오디오 형식 바꾸기 (형식·저장할 이름 규칙 formats.js, Mediabunny로 바꾸기 convert.js,
                        MP3의 ID3v2.3 태그 id3.js, 형식별 태그 tags.js, 깨진 한글·WebM 제목 바로잡기 sourceTags.js,
                        WAV에 ID3 조각 넣기 wavChunk.js)
  rename/               파일 이름 바꾸기 (이름 규칙과 바꾸는 순서 names.js, 폴더 읽기 folder.js, 실제로 이름을 바꾸고 태그를 저장하는 disk.js,
                        MP3의 ID3 태그를 틀 단위로 읽고 쓰는 id3.js, 화면의 칸으로 읽고 고치는 tags.js, 장르 표 genres.js,
                        FLAC 태그 flac.js, M4A 태그 mp4.js, WAV 태그 wav.js, 형식마다 읽기·쓰기를 고르는 formats.js, 바이트 도구 bytes.js,
                        앨범 아트로 넣을 그림 준비 picture.js, 앨범 아트 찾기(검색 사이트 연동, 구글 이미지 검색 주소) covers.js,
                        한꺼번에 고치기 Batch.jsx, 표의 줄 Rows.jsx, 그림 파일 미리보기 Thumb.jsx, 표 정렬 sort.js)
  json/                 JSON 보기 (글을 읽고 틀린 자리를 알리는 parse.js, 펼친 대로 화면 줄을 만드는 tree.js,
                        줄을 그리는 Tree.jsx)
  gif/                  움짤 만들기 (GIF 파일을 만드는 gifEncode.js, 영상의 화면을 읽는 video.js)
  screen-record/        화면 녹화 (형식·화면 공유 조건·이름 규칙 record.js, 녹화한 파일 다시 담기 tidy.js)
  diff/                 글 비교 (줄·글자 단위로 견주고 접을 줄을 정하는 diff.js)
  doc-view/             문서 보기 (종류마다 따로 받는 보기 HwpView.jsx·WordView.jsx·ExcelView.jsx, 엑셀 파일 읽기 xlsx.js)
scripts/
  zip-folder.mjs        폴더를 ZIP으로 묶는다 (vite.config.js가 확장 프로그램 ZIP을 만들 때 쓴다)
  check-copies.mjs      확장 프로그램이 복사해 쓰는 파일(png.js, imageInfo.js)이 원본과 같은지 검사 (npm run check에서 돈다)
  check-boundaries.mjs  기능 폴더 경계 검사 (npm run build 전에 자동 실행)
  golf-courses.mjs      국내 골프장 목록(src/golf/golfCourses.js)을 OpenStreetMap에서 새로 받는다 (손으로 실행)
  golf-3d.mjs           골프 3D 코스의 홀·그린 데이터(src/golf/courses3d/)를 OpenStreetMap에서 새로 받는다 (golf-courses.mjs 다음에 손으로 실행)
  ball-sim.mjs          구슬 레이스를 화면 없이 여러 판 돌려 한 판 길이·끼임·자리 쏠림을 본다 (코스를 고친 뒤 손으로 실행)
vite.config.js          기준 경로(/playground/), 포트, 기능 페이지 목록
```

| 기능 | 폴더 | 이 기능이 쓰는 패키지 |
|---|---|---|
| 날씨 | `src/weather/`, `weather/` | `leaflet` |
| 사다리 타기 | `src/ladder/`, `ladder/` | 없음 |
| 돌림판 | `src/wheel/`, `wheel/` | 없음 |
| 구슬 레이스 | `src/ball/`, `ball/` | `planck` (물리 엔진, Box2D를 자바스크립트로 옮긴 것) |
| 지뢰찾기 | `src/mines/`, `mines/` | 없음 |
| 숫자 야구 | `src/baseball/`, `baseball/` | 없음 |
| 스도쿠 | `src/sudoku/`, `sudoku/` | 없음 |
| 리버시 | `src/reversi/`, `reversi/` | 없음 |
| 골프 (스코어카드·라운드 날씨·3D 코스) | `src/golf/`, `golf/` | `leaflet` (라운드 날씨 지도), `maplibre-gl` (3D 코스 지도). 사진 인식은 패키지 없이 숫자 모양 견본 `digitTemplates.js`와 비교하는 자체 코드 |
| 사진 세로로 붙이기 | `src/stitch/`, `stitch/` | 없음 (PNG 압축은 브라우저 내장 CompressionStream, JPG는 브라우저 내장 인코더) |
| 사진 형식 바꾸기 | `src/convert/`, `convert/` | 없음 (JPG는 브라우저 내장 인코더로 만든다. PNG·JPG끼리 바꿀 때 원본의 색 정보를 `src/shared/colorProfile.js`로 옮긴다) |
| 사진 비교 | `src/photo-compare/`, `photo-compare/` | 없음 (품질별 JPG는 브라우저 내장 인코더로 보이는 칸만 만든다) |
| 사진 자르기 | `src/crop/`, `crop/` | 없음 (브라우저 내장 인코더로 만들고, 원본의 색 정보 조각은 자체 코드 `imageMeta.js`·`src/shared/jpegMeta.js`·`pngMeta.js`로 옮긴다) |
| 영상 장면 뽑기 | `src/video-frames/`, `video-frames/` | `mediabunny` (영상을 열고 크롬의 WebCodecs로 풀어 장면을 찾고 그림을 만든다, MPL-2.0). 장면 찾기는 자체 코드 `scenes.js` |
| 오디오 자르기 | `src/audio-cut/`, `audio-cut/` | `mediabunny` (MP3·WAV가 아닌 형식을 다시 압축하지 않고 자르기, MPL-2.0, 그런 파일을 열 때만 받음), `@mediabunny/flac-encoder` (FLAC을 다시 압축해야 할 때만 받음, MPL-2.0). MP3·WAV는 패키지 없이 자체 코드 |
| 오디오 형식 바꾸기 | `src/audio-convert/`, `audio-convert/` | `mediabunny` (풀고 다시 만들기, 바꾸기를 누를 때 받음), `@mediabunny/mp3-encoder` (LAME, MP3로 바꿀 때만 받음), `@mediabunny/flac-encoder` (FLAC으로 바꿀 때만 받음), `@mediabunny/aac-encoder` (FFmpeg의 AAC 인코더, 크롬이 그 설정으로 AAC를 만들지 못할 때만 받음). 모두 MPL-2.0 |
| 파일 이름 바꾸기 | `src/rename/`, `rename/` | 없음 (이름은 브라우저의 `FileSystemFileHandle.move`로 바꾸고, MP3·M4A·FLAC·WAV 태그는 자체 코드(`id3.js`, `mp4.js`, `flac.js`, `wav.js`)로 읽고 쓴다. 앨범 아트 찾기는 MH Covers(https://covers.musichoarders.xyz)를 새 창으로 열어 사용자가 고른 그림을 받고, 구글 이미지 검색은 새 탭으로 열기만 한다(복사한 그림을 붙여 넣어 받는다)) |
| JSON 보기 | `src/json/`, `json/` | 없음 (브라우저 내장 JSON.parse 대신 자체 코드 `parse.js`로 읽는다. 큰 수·키 순서·겹친 키를 적힌 그대로 보이려는 것) |
| 움짤 만들기 | `src/gif/`, `gif/` | `mediabunny` (영상의 화면 읽기, 영상을 고를 때 받음). GIF 파일은 패키지 없이 자체 코드 `gifEncode.js`로 만든다 |
| 화면 녹화 | `src/screen-record/`, `screen-record/` | `mediabunny` (녹화한 파일을 다시 압축하지 않고 다시 담아 길이·찾아가기 표를 넣기, 녹화가 끝날 때 받음). 녹화는 브라우저의 `getDisplayMedia`와 `MediaRecorder` |
| 글 비교 | `src/diff/`, `diff/` | 없음 (자체 코드 `diff.js`로 견준다) |
| 문서 보기 | `src/doc-view/`, `doc-view/` | `@rhwp/core` (한글 HWP·HWPX를 쪽마다 SVG로 그리는 Rust·WASM 엔진, MIT, 한글 파일을 처음 열 때 받음), `docx-preview` (워드 DOCX를 HTML로 그림, Apache-2.0, 워드 파일을 열 때 받음), `jszip` (DOCX·XLSX의 ZIP 풀기, MIT 또는 GPL-3.0 가운데 MIT로 씀), `numfmt` (엑셀의 숫자·날짜 형식, MIT). 엑셀 XLSX는 자체 코드 `xlsx.js`가 jszip·numfmt로 읽는다 |
| 페이지 도우미 | `extensions/photo-saver/`, `src/photo-saver/`, `photo-saver/` | 없음 (확장 프로그램은 빌드 없이 쓰는 자바스크립트, 이어 붙이기는 `src/stitch/png.js`와 `src/shared/imageInfo.js` 복사본을 쓰고, ZIP은 Node 내장 zlib로 묶음) |

새 패키지를 추가하면 위 표에 어느 기능이 쓰는지 적어 둡니다. 기능을 분리할 때 옮길 패키지를 고르는 기준이 됩니다.

골프장 목록 `src/golf/golfCourses.js`와 3D 코스 데이터 `src/golf/courses3d/`는 OpenStreetMap 데이터(© OpenStreetMap 기여자, ODbL)입니다. 화면에 출처를 표시하고, `node scripts/golf-courses.mjs`와 `node scripts/golf-3d.mjs`로 새로 받습니다.

## 규칙: 기능 폴더 경계

- 기능 폴더(`src/<기능>/`)는 **자기 폴더와 `src/shared/`만** 가져다 씁니다. 다른 기능 폴더는 가져다 쓰지 않습니다.
- `src/shared/`는 기능 폴더를 가져다 쓰지 않습니다.
- 여러 기능이 쓰게 된 코드는 `src/shared/`로 옮깁니다.
- 브라우저 저장소(localStorage) 키는 `playground.<기능>.`으로 시작한다. 모든 기능이 같은 주소(yul456.github.io)를 써서 저장소를 함께 쓰기 때문이다.
- 기능 사이 이동은 import가 아니라 링크(`<a href>`)로 합니다. 첫 화면으로 돌아가는 링크는 `src/shared/site.js`의 `HUB_URL`을 씁니다.

`npm run build` 전에 `npm run check`가 자동으로 돌아 이 규칙을 어기면 빌드가 멈춥니다. 이 규칙을 지키면 기능 하나를 별도 repo로 옮길 때 폴더 복사만으로 끝납니다.

## 기능 추가

1. `새기능/index.html`을 만든다 (`weather/index.html`을 복사해 script 경로만 `/src/새기능/main.jsx`로 바꾼다).
2. `src/새기능/main.jsx`, `App.jsx`를 만든다. `main.jsx`에서 `../shared/base.css`를 불러온다.
3. `vite.config.js`의 `input`에 `새기능: resolve(import.meta.dirname, "새기능/index.html")`을 추가한다.
4. `src/home/App.jsx`의 `FEATURES`에 `{ path: "새기능/", group: "묶음", ... }`을 추가한다. 묶음은 같은 파일의 `GROUPS` 가운데 하나다(첫 화면이 묶음별로 보인다).
5. 위 "구조" 표에 기능과 패키지를 적는다.

## 배포

main에 푸시하면 `.github/workflows/pages.yml`이 빌드해서 GitHub Pages에 올립니다.
저장소 Settings → Pages → Source는 **GitHub Actions**여야 합니다.
`vite.config.js`의 `base`는 저장소 이름(`/playground/`)과 같아야 합니다.

## 기능을 별도 repo로 분리하기

날씨 기능을 `weather` repo로 옮기는 경우를 예로 듭니다. 새 주소는 `https://yul456.github.io/weather/`가 됩니다.
같은 `yul456.github.io` 주소 아래라서 위치 권한과 브라우저 저장소는 그대로 이어집니다.

### 1. 커밋 기록을 유지한 채 폴더만 꺼내기

[git-filter-repo](https://github.com/newren/git-filter-repo)가 필요합니다 (`brew install git-filter-repo`). 반드시 새로 clone한 사본에서 합니다.

```bash
git clone https://github.com/yul456/playground.git weather
cd weather
git filter-repo --path src/weather/ --path src/shared/ --path weather/index.html --path .nvmrc --path-rename weather/index.html:index.html
```

### 2. 새 repo에서 정리

- `index.html`의 script 경로를 `/src/weather/main.jsx` 그대로 둔다 (경로가 루트 기준이라 바꿀 필요 없음).
- `package.json`: playground에서 복사하고, 위 "구조" 표를 보고 이 기능이 쓰는 패키지만 남긴다 (`react`, `react-dom`, `leaflet`, `vite`, `@vitejs/plugin-react`).
- `vite.config.js`: playground에서 복사하고 `base: "/weather/"`, `input`은 `index.html` 하나만 둔다.
- `scripts/check-boundaries.mjs`, `.github/workflows/pages.yml`: 그대로 복사한다.
- `src/shared/site.js`의 `HUB_URL`을 `"https://yul456.github.io/playground/"`로 바꾼다.
- GitHub에 `weather` repo를 만들어 push하고, Settings → Pages → Source를 **GitHub Actions**로 바꾼다.

### 3. playground에서 정리

- `src/weather/`, `weather/index.html`을 지우고 `vite.config.js`의 `input`에서 `weather`를 뺀다.
- `src/home/App.jsx`의 `FEATURES`에서 `path: "weather/"`를 `url: "https://yul456.github.io/weather/"`로 바꾼다.
- 예전 주소로 들어오는 사람을 새 주소로 보내는 페이지를 `public/weather/index.html`에 둔다. `public/` 아래 파일은 빌드 때 그대로 복사된다.

  ```html
  <!doctype html>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="0; url=https://yul456.github.io/weather/">
  <link rel="canonical" href="https://yul456.github.io/weather/">
  <a href="https://yul456.github.io/weather/">새 주소로 이동</a>
  ```

- 위 "구조" 표에서 날씨 행을 빼고, 다른 기능이 쓰지 않는 패키지만 지운다 (`leaflet`은 골프도 쓰므로 남긴다).
