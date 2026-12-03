// 사진 자르기의 규칙: 설정, 자를 곳 맞추기, 저장할 이름. 브라우저 API를 쓰지 않아 Node에서 시험할 수 있다
import { DEFAULT_JPG_QUALITY, JPG_QUALITIES } from "../shared/jpgQuality.js";
import { JPG_MAX_SIDE, MAX_PIXELS } from "../shared/imageInfo.js";

// localStorage 키는 기능 이름을 앞에 붙여 다른 기능과 겹치지 않게 한다
export const STORAGE_KEY = "playground.crop.v1";

// 자를 수 있는 그림 (크롬이 여는 형식. HEIC는 열지 못한다)
export const IMAGE_NAME = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

// 저장하는 곳: folder(원본이 있는 폴더 안의 새 폴더에 같은 이름으로, 기본) · beside(원본 옆에 이름 뒤에 붙일 말을 붙여) ·
// replace(원본 자리에 같은 이름으로. 원본은 그 폴더 안의 "원본" 폴더로 옮긴다. 폴더를 골랐을 때만. 2026-12-01 사용자 요청)
export const SAVE_MODES = ["folder", "beside", "replace"];
// replace일 때 원본을 옮겨 두는 폴더와, 지우기로 한 사진을 옮기는 폴더 (브라우저에서 지우면 휴지통을 거치지 않아 되돌릴 수 없어서 옮긴다)
export { KEEP_FOLDER, TRASH_FOLDER } from "../shared/fileNames.js";
// 저장 형식 (2026-12-01 사용자 요청): same(원본 형식 그대로, 기본) · png(자른 사진을 모두 PNG로. 다시 압축하지 않아 자른 화소가 그대로 남는다)
// jpg(같은 날 사용자 요청: PNG를 잘라 JPG로 받기): 자른 사진을 모두 JPG로. 투명한 곳은 흰색이 되고, JPG 한 장에 담지 못하는 크기는 PNG로 저장한다
export const FORMATS = ["same", "png", "jpg"];
// WebP로 저장할 때의 품질 (2026-12-01 사용자 요청: JPG 품질과 따로 고르고, 무손실도 고를 수 있게). 크롬은 100을 무손실 WebP로 만든다
export const WEBP_QUALITIES = [100, 95, 90, 85];
export const DEFAULT_FOLDER = "자른 사진";
export const DEFAULT_SUFFIX = "_자름";
// 크기마다 기억해 두는 자를 곳의 수 (오래된 것부터 버린다)
const MAX_SIZES = 50;

export const ZERO = Object.freeze({ top: 0, bottom: 0, left: 0, right: 0 });
export const SIDES = ["top", "bottom", "left", "right"];
export const isZero = (crop) => SIDES.every((side) => !crop[side]);
export const sameCrop = (a, b) => SIDES.every((side) => (a?.[side] ?? 0) === (b?.[side] ?? 0));
export const sizeKey = (width, height) => `${width}x${height}`;

const toInt = (value) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// 자를 곳을 그림 안에 맞춘다: 0 이상의 정수, 자르고 남는 그림이 1px 이상. 먼저 적힌 쪽(위·왼쪽)을 먼저 지킨다
export function clampCrop(crop, width, height) {
  const top = Math.min(toInt(crop?.top), height - 1);
  const bottom = Math.min(toInt(crop?.bottom), height - 1 - top);
  const left = Math.min(toInt(crop?.left), width - 1);
  const right = Math.min(toInt(crop?.right), width - 1 - left);
  return { top, bottom, left, right };
}

// 자르고 남는 크기
export const croppedSize = (width, height, crop) => ({ width: width - crop.left - crop.right, height: height - crop.top - crop.bottom });

// 파일 이름에 쓸 수 없는 글자(윈도우)와 앞뒤 빈칸, 끝의 점을 뺀다
const FORBIDDEN = /[\\/:*?"<>|]/g;
const isControl = (ch) => ch.charCodeAt(0) < 32;
export function cleanName(text) {
  return [...String(text ?? "")]
    .filter((ch) => !isControl(ch))
    .join("")
    .replace(FORBIDDEN, "")
    .trim()
    .replace(/[. ]+$/, "");
}

// 설정: { sizes: { "1080x2340": 자를 곳 } (크기마다 마지막으로 쓴 것), saveMode, folderName, suffix, quality: JPG 품질, webpQuality: WebP 품질(100은 무손실),
//   format: 저장 형식(FORMATS),
//   together: 같은 크기 사진은 함께 자르기 (2026-12-01부터 처음 값은 끔: 사용자가 사진마다 따로 자르는 일이 더 많다고 했다),
//   borderSide: 테두리 선의 어느 쪽에 맞출지 "inner" | "outer" (2026-12-03, 처음 값 안쪽: 사용자가 보통 선 안쪽만 남긴다고 했다).
//     바깥쪽이면 끌 때 선의 바깥쪽 경계에도 붙고 테두리 줄이 바깥쪽 기준으로 본다. 2026-12-02의 snapOuter(선 바깥쪽에도 붙기 칸)를 합쳤다
//     (사용자 결정). 저장된 snapOuter는 고를 수 있는 값이 아니라 읽지 않는다(처음 값 안쪽),
//   showJpgQuality: JPG마다 저장된 품질 보기 (2026-12-02 사용자 요청, 처음 값 켬) }
export function readSettings(saved) {
  const settings = { sizes: {}, saveMode: SAVE_MODES[0], folderName: DEFAULT_FOLDER, suffix: DEFAULT_SUFFIX, quality: DEFAULT_JPG_QUALITY, webpQuality: DEFAULT_JPG_QUALITY, format: FORMATS[0], together: false, fitWidth: false, subfolders: false, borderSide: "inner", showJpgQuality: true };
  if (!saved || typeof saved !== "object") return settings;
  if (saved.sizes && typeof saved.sizes === "object") {
    const entries = Object.entries(saved.sizes).filter(([key, crop]) => /^\d+x\d+$/.test(key) && crop && typeof crop === "object");
    for (const [key, crop] of entries.slice(-MAX_SIZES)) {
      const [width, height] = key.split("x").map(Number);
      settings.sizes[key] = clampCrop(crop, width, height);
    }
  }
  if (SAVE_MODES.includes(saved.saveMode)) settings.saveMode = saved.saveMode;
  // 이름 칸은 친 그대로 저장한다 (쓸 때 cleanName으로 거른다)
  if (typeof saved.folderName === "string") settings.folderName = saved.folderName.slice(0, 100);
  if (typeof saved.suffix === "string") settings.suffix = saved.suffix.slice(0, 100);
  if (JPG_QUALITIES.includes(saved.quality)) settings.quality = saved.quality;
  if (WEBP_QUALITIES.includes(saved.webpQuality)) settings.webpQuality = saved.webpQuality;
  if (FORMATS.includes(saved.format)) settings.format = saved.format;
  if (typeof saved.together === "boolean") settings.together = saved.together;
  // 긴 사진을 폭에 맞춰 보기, 안의 폴더까지 읽기 (2026-12-01)
  if (typeof saved.fitWidth === "boolean") settings.fitWidth = saved.fitWidth;
  if (typeof saved.subfolders === "boolean") settings.subfolders = saved.subfolders;
  if (saved.borderSide === "inner" || saved.borderSide === "outer") settings.borderSide = saved.borderSide;
  if (typeof saved.showJpgQuality === "boolean") settings.showJpgQuality = saved.showJpgQuality;
  return settings;
}

// 크기마다 기억한 자를 곳에 하나를 더한다 (같은 크기는 맨 뒤로 옮긴다. 많으면 오래된 것부터 버린다)
export function rememberSize(sizes, key, crop) {
  const next = { ...sizes };
  delete next[key];
  next[key] = { ...crop };
  const keys = Object.keys(next);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_SIZES))) delete next[old];
  return next;
}

const extOf = (name) => /\.[^.]+$/.exec(name)?.[0] ?? "";
const baseOf = (name) => name.slice(0, name.length - extOf(name).length);

// WebP에 담을 수 있는 가장 긴 변. 크롬은 이보다 긴 캔버스를 WebP로 만들면 오류 없이 잘라 버린다
export const WEBP_MAX_SIDE = 16383;

// 만들 형식. 크롬이 만들 수 있는 형식(PNG·JPG·WebP)은 같은 형식으로, 나머지(GIF·BMP·AVIF)는 PNG로 만든다.
// PNG·JPG는 원본 화소를 색 변환 없이 풀고 색 정보를 옮긴다(raw). 나머지는 색을 sRGB로 바꿔 푼다.
// 확장자는 원본의 것을 그대로 쓴다(.jpeg, .PNG 등). size: 자르고 남는 크기. WebP 한 장에 담기에 너무 크면 PNG로 만든다.
// webp: 이 브라우저가 WebP를 만들 수 있는지. 사파리처럼 만들지 못하는 브라우저(달라고 하면 PNG를 준다)에서는 WebP도 전처럼 PNG로 만든다.
// format: 사용자가 고른 저장 형식(FORMATS). png면 무엇이든 PNG로 만든다. JPG도 색 변환 없이 풀어(raw) 자른 화소와 색 정보가 그대로 남는다.
// jpg면 무엇이든 JPG로 만든다. JPG가 아닌 원본은 색을 sRGB로 바꿔 푼다(넓은 색 영역 PNG의 색 정보를 JPG에 옮기지 않아서).
// JPG 한 장에 담지 못하는 크기(한 변 65,500px, 화소 수 한계)면 PNG로 만들고 tooBig을 붙인다 (그 줄에 알린다)
export function outputType(name, type = "", size = null, { webp = true, format = "same" } = {}) {
  const ext = extOf(name);
  if (format === "jpg") {
    const isJpg = type === "image/jpeg" || /^\.jpe?g$/i.test(ext);
    const fitsJpg = !size || (size.width <= JPG_MAX_SIDE && size.height <= JPG_MAX_SIDE && size.width * size.height <= MAX_PIXELS);
    if (fitsJpg) return { mime: "image/jpeg", ext: isJpg ? ext || ".jpg" : ".jpg", raw: isJpg };
    return { mime: "image/png", ext: /^\.png$/i.test(ext) ? ext : ".png", raw: isJpg || type === "image/png" || /^\.png$/i.test(ext), tooBig: true };
  }
  if (type === "image/jpeg" || /^\.jpe?g$/i.test(ext)) return format === "png" ? { mime: "image/png", ext: ".png", raw: true } : { mime: "image/jpeg", ext: ext || ".jpg", raw: true };
  if (type === "image/png" || /^\.png$/i.test(ext)) return { mime: "image/png", ext: ext || ".png", raw: true };
  if (format === "png") return { mime: "image/png", ext: ".png", raw: false };
  const fits = !size || (size.width <= WEBP_MAX_SIDE && size.height <= WEBP_MAX_SIDE);
  if (webp && (type === "image/webp" || /^\.webp$/i.test(ext)) && fits) return { mime: "image/webp", ext: ext || ".webp", raw: false };
  return { mime: "image/png", ext: ".png", raw: false };
}

// 이름 뒤에 " (2)" …을 붙여 겹치지 않는 이름을 고른다 (shared/fileNames.js. 여러 메뉴가 함께 쓴다)
import { freeName } from "../shared/fileNames.js";
export { freeName };

// 저장할 것들을 정한다. items: [{ id, name, type, crop, size: 자르고 남는 크기, more: 그 사진에서 더 자를 곳들 [{ crop, size }] }]
// (저장하기로 고른 것, 목록 순서. more는 없어도 된다).
// 자를 곳이 둘 이상인 사진(2026-12-01. 자르지 않는 곳은 세지 않는다)은 곳마다 이름에 번호를 붙여 따로 저장한다:
//   { id, action: "crop", parts: [{ name: 이름_1.확장자 …, crop, overwrite }] }. 그 이름들 가운데 하나라도 쓸 수 없으면 " (2)"를 붙인다.
// mode folder: 새 폴더에 같은 이름으로 저장한다. 자를 곳이 없는 사진은 원본 그대로 복사한다(그 폴더만으로 한 벌이 되게).
//   그 폴더에 같은 이름이 있으면 덮어쓴다(overwrite 표시). 이번에 저장할 것끼리 이름이 겹치면 번호를 붙인다
// mode beside: 원본 옆에 이름 뒤에 붙일 말을 붙여 저장한다. 자를 곳이 없는 사진은 건너뛴다. 원본이나 다른 파일을 덮어쓰지 않는다.
// mode replace: 원본 자리에 같은 이름으로 저장한다(원본은 부르는 쪽이 먼저 옮긴다). 자를 곳이 없는 사진은 건너뛴다(그대로 둔다).
//   freed: 저장 전에 옮겨져 비는 이름들(소문자. 자를 사진과 지울 사진의 원본). 그 밖의 파일은 덮어쓰지 않는다
//   (확장자가 바뀌어 다른 파일과 겹치면 번호를 붙인다)
// existing: 저장할 폴더에 이미 있는 파일 이름(소문자), webp·format: outputType에 넘긴다 (WebP를 만들 수 있는지, 고른 저장 형식).
// 저장 형식을 PNG로 골라도 자르지 않는 사진은 형식을 바꾸지 않고 그대로 복사한다
// 돌려주는 것: [{ id, action: crop · copy · skip, name, overwrite, crop: 자를 곳(action이 crop일 때) }]
export function planSaves(items, { mode, suffix = "", existing = new Set(), webp = true, format = "same", freed = new Set() }) {
  const taken = new Set(mode === "beside" || mode === "replace" ? existing : []);
  if (mode === "replace") for (const name of freed) taken.delete(name);
  return items.map((rawItem) => {
    // 자를 곳들 (자르지 않는 곳은 세지 않는다). 둘 이상이면 곳마다 번호를 붙여 따로 저장한다
    const regions = [{ crop: rawItem.crop, size: rawItem.size }, ...(rawItem.more ?? [])].filter((region) => !isZero(region.crop));
    if (regions.length > 1) {
      const base = mode === "beside" ? `${baseOf(rawItem.name)}${suffix}` : baseOf(rawItem.name);
      const exts = regions.map((region) => outputType(rawItem.name, rawItem.type, region.size, { webp, format }).ext);
      // 이름_1, 이름_2 … 가운데 하나라도 쓸 수 없는 이름이면 " (2)"를 붙여 모두 다시 짓는다
      let names = [];
      for (let n = 1; ; n++) {
        const stem = n === 1 ? base : `${base} (${n})`;
        names = exts.map((ext, k) => `${stem}_${k + 1}${ext}`);
        if (!names.some((name) => taken.has(name.toLowerCase()))) break;
      }
      for (const name of names) taken.add(name.toLowerCase());
      const parts = regions.map((region, k) => ({ name: names[k], crop: region.crop, overwrite: mode === "folder" && existing.has(names[k].toLowerCase()) }));
      return { id: rawItem.id, action: "crop", name: names[0], parts };
    }
    // 한 곳뿐이면 그곳을 쓴다 (첫 곳은 자르지 않고 더한 곳만 정했을 수 있다)
    const item = regions.length ? { ...rawItem, ...regions[0] } : rawItem;
    const zero = isZero(item.crop);
    if (zero && (mode === "beside" || mode === "replace")) return { id: item.id, action: "skip", name: "" };
    if (zero) {
      const name = freeName(baseOf(item.name), extOf(item.name), taken);
      taken.add(name.toLowerCase());
      return { id: item.id, action: "copy", name, overwrite: existing.has(name.toLowerCase()) };
    }
    const { ext } = outputType(item.name, item.type, item.size, { webp, format });
    const base = mode === "beside" ? `${baseOf(item.name)}${suffix}` : baseOf(item.name);
    const name = freeName(base, ext, taken);
    taken.add(name.toLowerCase());
    return { id: item.id, action: "crop", name, crop: item.crop, overwrite: mode === "folder" && existing.has(name.toLowerCase()) };
  });
}
