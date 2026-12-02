// 사진 형식 바꾸기가 만들 형식(TARGETS)과 바꿀 파일의 형식(SOURCES), 형식마다의 크기 한계 (2026-11-30, 사용자 요청으로 PNG → JPG에서 넓혔다).
// 화면(App.jsx, folders.js)과 작업자(convertWorker.js)가 함께 쓴다. 브라우저 API를 부르지 않아 Node에서 시험할 수 있다.
// 크롬이 캔버스로 만들 수 있는 형식은 JPG·PNG·WebP이고, 읽을 수 있는 형식은 아래 SOURCES다(아이폰의 HEIC는 크롬이 열지 못한다)
import { JPG_MAX_SIDE, MAX_PIXELS } from "../shared/imageInfo.js";

// WebP에 담을 수 있는 가장 긴 변. 크롬은 이보다 긴 캔버스를 WebP로 만들면 오류 없이 잘라 버린다
export const WEBP_MAX_SIDE = 16383;

// 만들 형식. maxSide: 한 장에 담을 수 있는 가장 긴 변, quality: 품질을 고르는지, alpha: 투명한 곳을 담는지(아니면 흰 바탕에 그린다)
export const TARGETS = [
  { key: "jpg", label: "JPG", ext: "jpg", type: "image/jpeg", maxSide: JPG_MAX_SIDE, quality: true, alpha: false },
  { key: "png", label: "PNG", ext: "png", type: "image/png", maxSide: Infinity, quality: false, alpha: true },
  { key: "webp", label: "WebP", ext: "webp", type: "image/webp", maxSide: WEBP_MAX_SIDE, quality: true, alpha: true },
];

// 바꿀 파일의 형식. 확장자로 알아본다. accept: 파일 고르기 창에 보일 형식
export const SOURCES = [
  { key: "png", label: "PNG", match: /\.png$/i, accept: { "image/png": [".png"] } },
  { key: "jpg", label: "JPG", match: /\.(jpe?g|jfif)$/i, accept: { "image/jpeg": [".jpg", ".jpeg", ".jfif"] } },
  { key: "webp", label: "WebP", match: /\.webp$/i, accept: { "image/webp": [".webp"] } },
  { key: "gif", label: "GIF", match: /\.gif$/i, accept: { "image/gif": [".gif"] } },
  { key: "bmp", label: "BMP", match: /\.bmp$/i, accept: { "image/bmp": [".bmp"] } },
  { key: "avif", label: "AVIF", match: /\.avif$/i, accept: { "image/avif": [".avif"] } },
];

// 2026-12-02부터 기본은 PNG (2026-12-02 사용자가 기본값 고르기 페이지에서 골랐다)
export const DEFAULT_TARGET = "png";
export const targetOf = (key) => TARGETS.find((target) => target.key === key) ?? TARGETS.find((target) => target.key === DEFAULT_TARGET);
export const sourceOf = (name) => SOURCES.find((source) => source.match.test(name)) ?? null;

// 바꾸는 방법: 만들 형식(target)과 바꿀 파일의 형식들(sources, SOURCES의 key). 만들 형식과 같은 형식의 파일은 바꾸지 않는다.
// 다만 sameJpg면 JPG를 JPG로 품질만 바꿔 다시 저장한다 (2026-12-02 사용자 요청: 다 고친 사진의 용량만 줄이려고).
// 이 설정은 바꿀 파일의 형식(sourceKeys)과 따로 둔다. sourceKeys에는 처음부터 JPG가 들어 있어서, 거기에 맡기면 PNG를 JPG로 바꾸던 폴더의 JPG까지 다시 저장된다.
// 결과: { target, sources, source: 바꿀 파일인지 보는 { test(name) }, same(name): 품질만 바꿀 파일인지, accept, from: "PNG·WebP"처럼 바꿀 형식 이름, to, ext, type }
export function directionOf(targetKey, sourceKeys = SOURCES.map((source) => source.key), { sameJpg = false } = {}) {
  const target = targetOf(targetKey);
  const keepsJpg = sameJpg && target.key === "jpg";
  const sources = SOURCES.filter((source) => (source.key !== target.key ? sourceKeys.includes(source.key) : keepsJpg));
  const jpg = SOURCES.find((source) => source.key === "jpg");
  return {
    key: `${sources.map((source) => source.key).join("+")}-${target.key}`,
    same: (name) => keepsJpg && jpg.match.test(name),
    target,
    sources,
    source: { test: (name) => sources.some((source) => source.match.test(name)) },
    accept: Object.assign({}, ...sources.map((source) => source.accept)),
    from: sources.map((source) => source.label).join("·") || "사진",
    to: target.label,
    ext: target.ext,
    type: target.type,
  };
}

// 한 장에 담을 수 있는 가장 긴 높이. 형식의 한계와 캔버스의 화소 수 한계 가운데 짧은 것이다
export const maxHeightFor = (target, width) => Math.min(target.maxSide, Math.floor(MAX_PIXELS / Math.max(1, width)));

const px = (n) => `${n.toLocaleString("ko-KR")}px`;

// 폭이 너무 넓어 나눠도 이 형식으로 만들 수 없으면 그 까닭. 만들 수 있으면 null
export function widthProblemFor(target, width) {
  if (width > target.maxSide) return `폭이 ${px(target.maxSide)}을 넘어 ${target.label}로 만들 수 없습니다 (폭 ${px(width)})`;
  if (width > MAX_PIXELS) return `폭이 너무 넓어 브라우저가 다루지 못합니다 (폭 ${px(width)})`;
  return null;
}

// 이 크기를 한 장으로 만들 수 없으면 그 까닭 (나누지 않기로 했을 때 보인다). 만들 수 있으면 null
export function sizeProblemFor(target, width, height) {
  const size = `${width.toLocaleString("ko-KR")}×${px(height)}`;
  if (width > target.maxSide || height > target.maxSide) return `한 변이 ${px(target.maxSide)}을 넘어 ${target.label} 한 장으로 만들 수 없습니다 (${size})`;
  if (width * height > MAX_PIXELS) return `화소가 너무 많아 브라우저가 다루지 못합니다 (${size})`;
  return null;
}
