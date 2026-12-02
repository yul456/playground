// 사진 하나를 받아 다른 형식으로 바꾼다. 화면이 멈추지 않게 따로 돈다(Web Worker).
// 받는 것: { type: "run", id, file: File, target: 만들 형식(formats.js TARGETS의 key), quality: 품질(1~100, JPG·WebP),
//          split: 너무 긴 그림을 여러 장으로 나눌지(아니면 바꾸지 않는다), splitMode: 나누는 방법(shared/imageInfo.js의 SPLIT_MODES) }
// 보내는 것: progress(phase: open · find · make), done(parts: [{ blob, height }], width, height), error(message)
// 만들 형식 한 장에 담기에 너무 긴 그림은 나눌 자리 근처에서 자를 줄을 찾아 여러 장(parts)으로 만든다. 나머지는 한 장이다.
// JPG는 투명한 곳을 흰 바탕에 그리고, PNG·WebP는 투명한 곳을 그대로 담는다. 움직이는 GIF·WebP는 첫 장면만 바뀐다.
// PNG·JPG를 PNG·JPG로 바꿀 때 원본에 색 정보(ICC)가 있으면 사진 자르기처럼 원본 화소를 색 변환 없이 풀고, 그 색 정보를 결과에 옮겨 넣는다
// (shared/colorProfile.js. JPG → JPG 품질만 바꾸기에서 시작해 2026-12-02에 넓혔다). 안 그러면 넓은 색 영역(Display P3) 사진의 진한 색이 옅어진다.
// WebP로 만들 때와 다른 형식에서 바꿀 때는 전처럼 브라우저가 sRGB로 바꾼다. 회전 정보는 풀 때 적용하고, EXIF(찍은 날짜 등)는 옮기지 않는다.
// 한 번에 하나만 맡는다. 멈출 때는 화면 쪽이 작업자를 통째로 끝낸다 (브라우저가 그림을 열고 만드는 일은 중간에 멈출 수 없다).
// 파일로 저장하는 일은 화면 쪽이 한다 (shared/saveToFolder.js)
import { jpegSize, pngInfo } from "../shared/imageInfo.js";
import { colorProfileOf, withProfile } from "../shared/colorProfile.js";
import { addMark, hasMark } from "../shared/resultMark.js";
import { drawRows, findCuts, release } from "../shared/rowCuts.js";
import { maxHeightFor, sizeProblemFor, sourceOf, targetOf, widthProblemFor } from "./formats.js";

// 바꾸지 못하는 까닭을 화면에 그대로 보일 오류
class Refused extends Error {}

const reader = (blob) => async (start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer());

// 캔버스를 새 형식으로 만든다. 만든 JPG의 크기가 맞는지도 본다. 인코더가 담지 못하는 크기는 오류 없이 잘려 나온 적이 있다
async function encode(canvas, target, quality) {
  const blob = await canvas.convertToBlob({ type: target.type, ...(target.quality ? { quality: quality / 100 } : {}) });
  // 브라우저가 그 형식을 만들지 못하면 PNG를 돌려준다
  if (blob.type !== target.type) throw new Refused(`이 브라우저는 ${target.label}로 만들지 못합니다`);
  if (target.type === "image/jpeg") {
    const made = await jpegSize(reader(blob));
    if (!made || made.width !== canvas.width || made.height !== canvas.height) {
      throw new Refused("브라우저가 그림을 끝까지 담지 못했습니다");
    }
  }
  return blob;
}

// 너무 길어 한 장으로 만들 수 없을 때, 나누지 않기로 했거나 폭이 너무 넓어 나눌 수 없으면 그 까닭
const unsplittable = (target, width, height, split) => widthProblemFor(target, width) ?? (split ? null : sizeProblemFor(target, width, height));

// 그림의 [top, top + rows) 줄을 캔버스에 올린다. flatten이면 흰 바탕에 그리고(JPG), 아니면 투명한 곳을 그대로 둔다(PNG·WebP)
function drawPart(bitmap, top, rows, flatten) {
  if (flatten) return drawRows(bitmap, top, rows, true).canvas;
  const canvas = new OffscreenCanvas(bitmap.width, rows);
  canvas.getContext("2d").drawImage(bitmap, 0, top, bitmap.width, rows, 0, 0, bitmap.width, rows);
  return canvas;
}

async function convert({ file, target: targetKey, quality, split = true, splitMode = "even" }, post) {
  const target = targetOf(targetKey);
  // 1. PNG·JPG는 머리만 읽어 크기를 본다. 바꾸지 않을 그림(나누지 않기로 한 긴 그림, 폭이 너무 넓은 그림)은 열기 전에 거른다.
  //    JPG 머리의 크기는 회전 정보로 세우기 전이라 폭만 거르는 데 쓰지 않고, 연 뒤에 다시 본다
  const kind = sourceOf(file.name)?.key;
  const info = kind === "png" ? await pngInfo(reader(file)).catch(() => null) : null;
  if (info) {
    const problem = unsplittable(target, info.width, info.height, split);
    if (problem) throw new Refused(problem);
  }

  // 2. 그림을 연다 (JPG의 회전 정보를 따라 세운다)
  post({ type: "progress", phase: "open" });
  // 색 정보를 옮길 수 있으면 화소를 색 변환 없이 푼다. 색 정보가 없는 그림은 바꿀 것이 없어 전과 같이 연다
  const color = (kind === "png" || kind === "jpg") && (target.key === "png" || target.key === "jpg") ? await colorProfileOf(reader(file)).catch(() => null) : null;
  const profile = color?.profile ?? null;
  const raw = Boolean(profile);
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, raw ? { imageOrientation: "from-image", colorSpaceConversion: "none" } : { imageOrientation: "from-image" });
  } catch {
    throw new Refused("그림을 열지 못했습니다. 파일이 깨졌거나 브라우저가 열기에 너무 큽니다");
  }
  const { width, height } = bitmap;
  const problem = unsplittable(target, width, height, split);
  if (problem) {
    bitmap.close();
    throw new Refused(problem);
  }
  // 투명한 곳이 있을 수 있는지. PNG는 머리로 알고, JPG는 없고, 다른 형식은 있을 수 있다고 본다
  const alpha = info ? info.alpha : kind !== "jpg";
  // JPG로 만들 때 투명한 곳이 있을 수 있으면 흰 바탕에 그린다 (JPG에는 투명도가 없어 검게 나온다)
  const flatten = alpha && !target.alpha;
  const maxHeight = maxHeightFor(target, width);

  // 3. 한 장에 담기면 캔버스에 올려 새 형식으로 만든다
  if (height <= maxHeight) {
    post({ type: "progress", phase: "make", part: 1, parts: 1 });
    let canvas;
    if (raw || flatten) {
      // 색 변환 없이 푼 화소는 캔버스에 다시 그린다 (사진 자르기와 같은 길)
      canvas = drawPart(bitmap, 0, height, flatten);
      bitmap.close();
    } else {
      // 흰 바탕에 그릴 필요가 없으면 연 그림을 캔버스에 그대로 넘긴다. 다시 그리면 같은 크기의 메모리를 한 벌 더 쓴다
      canvas = new OffscreenCanvas(width, height);
      canvas.getContext("bitmaprenderer").transferFromImageBitmap(bitmap);
    }
    try {
      let blob = await encode(canvas, target, quality);
      if (raw) blob = await withProfile(blob, profile);
      return { parts: [{ blob, height }], width, height };
    } finally {
      release(canvas);
    }
  }

  // 4. 너무 길면 나눌 자리마다 그 근처에서 자를 줄을 찾아 여러 장으로 만든다 (shared/rowCuts.js의 findCuts.
  //    장수는 나누는 방법과 상관없이 같고, 화면도 같은 규칙으로 미리 세어 저장할 이름을 정한다.
  //    사진 비교도 같은 함수로 나눠 보여 준다)
  try {
    post({ type: "progress", phase: "find" });
    const cuts = findCuts(bitmap, maxHeight, splitMode, alpha);
    const parts = [];
    for (let k = 1; k < cuts.length; k++) {
      post({ type: "progress", phase: "make", part: k, parts: cuts.length - 1 });
      const rows = cuts[k] - cuts[k - 1];
      const canvas = drawPart(bitmap, cuts[k - 1], rows, flatten);
      try {
        const blob = await encode(canvas, target, quality);
        parts.push({ blob: raw ? await withProfile(blob, profile) : blob, height: rows });
      } finally {
        release(canvas);
      }
    }
    return { parts, width, height };
  } finally {
    bitmap.close();
  }
}

self.onmessage = async ({ data }) => {
  if (data.type !== "run") return;
  const post = (message) => self.postMessage({ id: data.id, ...message });
  try {
    const made = await convert(data, post);
    // 사진 세로로 붙이기가 만든 그림(표시가 있는 PNG·JPG)을 바꾼 것이면 그 표시(shared/resultMark.js)를 옮겨 넣는다.
    // 붙이기 화면이 바꾼 그림도 지난 결과로 알아보게 하려는 것이다 (WebP에는 표시를 넣지 않는다: addMark가 그대로 돌려준다)
    if (await hasMark(data.file)) for (const part of made.parts) part.blob = await addMark(part.blob);
    post({ type: "done", ...made });
  } catch (err) {
    const message = err instanceof Refused ? err.message : `브라우저가 이 그림을 바꾸지 못했습니다 (${err?.message || err})`;
    post({ type: "error", message });
  }
};
