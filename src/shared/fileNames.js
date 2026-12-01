// 고른 폴더를 읽을 때 쓰는 이름 규칙: 이름순, 건너뛸 폴더.

// 윈도우가 드라이브마다 두는 시스템 폴더
const SYSTEM_FOLDERS = new Set(["$recycle.bin", "system volume information"]);

// 숨김 폴더(.으로 시작)와 시스템 폴더는 읽지 않는다
export const isSkippedFolder = (name) => name.startsWith(".") || SYSTEM_FOLDERS.has(name.toLowerCase());

// 이 사이트가 원본을 옮겨 두는 폴더 (2026-12-01): 사진 자르기·형식 바꾸기의 "원본"(바꾸기 전 원본), 사진 자르기의 "지운 사진".
// 폴더를 읽는 메뉴는 이 폴더도 읽어 목록에 보이되 처음부터 체크를 꺼 둔다 (그냥 두면 붙이기가 "원본.jpg"를 만들고 형식 바꾸기가 원본을 또 바꿨다)
export const KEEP_FOLDER = "원본";
export const TRASH_FOLDER = "지운 사진";
export const isHeldFolder = (name) => name === KEEP_FOLDER || name === TRASH_FOLDER;
// 폴더 경로(path: 이름들)가 그런 폴더 안인지
export const inHeldFolder = (path) => path.some(isHeldFolder);

// 이름 뒤에 " (2)", " (3)" …을 붙여 taken(소문자 이름)에 없는 이름을 고른다
export function freeName(base, ext, taken) {
  let name = `${base}${ext}`;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})${ext}`;
  return name;
}

// 윈도우 탐색기의 이름순에 맞춘다: 숫자는 크기대로(1, 2, 10), 대소문자는 가리지 않고, 기호 → 숫자 → 영문 → 한글 순이다.
// 처음엔 "ko" 방식으로 견줬는데, 그러면 한글이 영문보다 앞에 와서(맥 Finder의 순서) 영문과 한글 이름이 섞인 폴더에서
// 탐색기와 순서가 달랐다. 사용자가 탐색기 순서로 맞추자고 해서 "en" 방식으로 바꿨다 (2026-11-17).
// "en" 방식은 한글을 영문 뒤에 가나다순으로 놓는다
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
export const compareNames = (a, b) => collator.compare(a, b);

// 폴더 경로(이름 배열)를 위 폴더부터 이름순으로 견준다
export function comparePaths(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const order = compareNames(a[i], b[i]);
    if (order) return order;
  }
  return a.length - b.length;
}

// 길어서 여러 장으로 나눠 저장하는 그림의 k번째(1부터) 이름: x.jpg → x_1.jpg, x_2.jpg …
// 번호 앞에 0을 붙이지 않는다. 이름순(숫자는 크기대로)으로 놓으면 순서대로 선다.
// (확장 프로그램은 같은 규칙을 background.js에 따로 적어 두었다)
export const partName = (name, k) => name.replace(/(\.[^.]*)?$/, (ext) => `_${k}${ext}`);

// 나눠 저장한 이름들을 한 줄로 보인다: x_1.jpg ~ x_3.jpg
export const partRange = (names) => (names.length > 1 ? `${names[0]} ~ ${names.at(-1)}` : (names[0] ?? ""));
