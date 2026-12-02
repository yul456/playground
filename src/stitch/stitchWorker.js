// 사진 묶음 하나를 받아 세로로 이어 붙인 그림을 만든다. 화면이 멈추지 않게 따로 돈다(Web Worker).
// 받는 것: { type: "run", id, files: File[], format: 바라는 형식("jpg" · "png"), quality: JPG 품질(1~100),
//            split: JPG 한 장에 담기에 너무 긴 묶음을 여러 장으로 나눌지(아니면 PNG 한 장),
//            splitMode: 나누는 방법(shared/imageInfo.js의 SPLIT_MODES),
//            sameWidth: 폭이 다른 사진은 빼고 붙일지(shared/imageInfo.js의 otherWidths. 뺀 사진 이름은 done의 narrow), sizes: 화면이 이미 잰 사진 크기 [{ width, height }] (없으면 여기서 잰다) }
//          { type: "cancel", id }
// 보내는 것: progress(measure·draw·encode), done(parts: 다 만든 그림 [{ blob, height }], format: 실제로 만든 형식,
//          note: JPG로 만들지 못한 까닭), cancelled, error
// JPG 한 장에 담기에 너무 긴 묶음은 사진과 사진 사이에서 나눠 JPG 여러 장(parts)으로 만든다. 나머지는 한 장이다.
// 만든 그림마다 이 화면이 만들었다는 표시를 넣는다 (shared/resultMark.js). 다음에 고른 폴더에서 지난 결과를 알아보는 데 쓴다.
// 붙일 사진들의 색 정보(ICC)가 모두 같으면(아이폰 스크린샷끼리 등) 화소를 색 변환 없이 풀어 붙이고 그 색 정보를 결과에 넣는다
// (shared/colorProfile.js, 2026-12-02). 안 그러면 넓은 색 영역(Display P3) 사진의 진한 색이 옅어진다. 서로 다르면 전처럼 sRGB로 바꿔 붙인다.
// 파일로 저장하는 일은 화면 쪽(shared/saveToFolder.js)이 한다. 여기서 고른 폴더의 파일에 조각마다 바로 쓰지 않는 까닭도 거기 적었다
import { colorProfileOf, iccPngChunk, sharedProfile, withProfile } from "../shared/colorProfile.js";
import { jpegSize, jpgMaxHeight, otherWidths, sizeProblem, splitAtPhotos, widthProblem } from "../shared/imageInfo.js";
import { addMark } from "../shared/resultMark.js";
import { openPng } from "./png.js";

// 한 번에 그려 PNG로 넘길 화소 수(약 800만 개, 32MB). 폭이 넓으면 줄 수가 줄어든다
const STRIP_PIXELS = 8_000_000;
// 한 번에 그릴 줄 수의 한계. 캔버스는 한 변이 65,535px을 넘을 수 없다.
// 폭이 120px쯤보다 좁은 사진은 화소 수로만 정하면 띠가 그보다 길어져 그림이 그려지지 않았다
const STRIP_ROWS = 16384;
// 만든 데이터를 이만큼씩 Blob으로 묶는다. 브라우저가 큰 Blob은 디스크에 내려 둘 수 있어 메모리를 덜 쓴다
const BLOB_BYTES = 64 << 20;

class Cancelled extends Error {}

let job = null;

self.onmessage = ({ data }) => {
  if (data.type === "cancel") {
    if (job?.id === data.id) job.cancelled = true;
  } else if (data.type === "run") {
    run(data);
  }
};

// 휴대폰 사진의 회전 정보(EXIF)를 따라 세운다. 이 옵션을 모르는 옛 브라우저는 옵션 없이 연다.
// raw: 색 변환 없이 푼다 (색 정보를 결과에 옮겨 넣을 때)
let decodeOptions = { imageOrientation: "from-image" };
const reader = (blob) => async (start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer());
async function decode(file, raw = false) {
  if (raw) return createImageBitmap(file, { ...decodeOptions, colorSpaceConversion: "none" });
  try {
    return await createImageBitmap(file, decodeOptions);
  } catch (err) {
    if (!(err instanceof TypeError) || !decodeOptions) throw err;
    decodeOptions = undefined;
    return createImageBitmap(file);
  }
}

// 처음 크기를 잴 때와 같은 그림인지 본다 (그사이 파일이 바뀌었을 수 있다)
async function openSame(item, raw) {
  const bitmap = await decode(item.file, raw);
  if (bitmap.width !== item.width || bitmap.height !== item.height) {
    bitmap.close();
    throw new Error(`${item.file.name}: 처음 열었을 때와 크기가 다릅니다`);
  }
  return bitmap;
}

// PNG 조각을 받아 Blob 하나로 모은다
function blobSink() {
  const blobs = [];
  let parts = [];
  let size = 0;
  const pack = () => {
    if (parts.length) blobs.push(new Blob(parts));
    parts = [];
    size = 0;
  };
  const sink = {
    blob: null,
    async write(bytes) {
      parts.push(bytes);
      size += bytes.length;
      if (size >= BLOB_BYTES) pack();
    },
    async close() {
      pack();
      sink.blob = new Blob(blobs, { type: "image/png" });
    },
    async abort() {
      blobs.length = 0;
      parts = [];
    },
  };
  return sink;
}

// JPG 한 장을 만든다. 이어 붙인 그림의 [start, end) 줄을 캔버스 한 장에 그려 브라우저의 JPG 인코더에 넘긴다
// (인코더는 캔버스 한 장을 통째로 받는다). 나눠 만들 때는 장마다 부른다.
// 캔버스는 화소마다 4바이트를 쓴다 (4000×24000이면 약 400MB). 만들 수 있는 크기인지는 부르는 쪽이 먼저 본다.
// part: { index: 몇 번째 장(1부터), count: 모두 몇 장, totalRows: 이어 붙인 그림 전체의 높이 }
async function makeJpg(items, width, [start, end], quality, check, post, part, profile) {
  const rows = end - start;
  const canvas = new OffscreenCanvas(width, rows);
  try {
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, rows);
    let y = 0;
    for (const [k, item] of items.entries()) {
      const top = y;
      y += item.height;
      // 이 장에 드는 줄만 그린다. 사진 사이에서 나누므로 보통은 사진 하나가 한 장에 다 들고,
      // 한 장보다 긴 사진만 여러 장에 걸친다
      const from = Math.max(start, top);
      const to = Math.min(end, y);
      if (from >= to) continue;
      check();
      const bitmap = await openSame(item, Boolean(profile));
      // 좁은 사진은 가운데에 둔다
      ctx.drawImage(bitmap, 0, from - top, item.width, to - from, Math.floor((width - item.width) / 2), from - start, item.width, to - from);
      bitmap.close();
      post({ type: "progress", phase: "draw", done: k + 1, total: items.length, rows: to, totalRows: part.totalRows });
    }
    check();
    post({ type: "progress", phase: "encode", part: part.index, parts: part.count, rows: end, totalRows: part.totalRows });
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: quality / 100 });
    // 만든 JPG의 크기가 맞는지 본다. 인코더가 담지 못하는 크기는 오류 없이 잘려 나온 적이 있다
    const made = blob.type === "image/jpeg" ? await jpegSize(async (from, to) => new Uint8Array(await blob.slice(from, to).arrayBuffer())) : null;
    if (!made || made.width !== width || made.height !== rows) throw new Error("JPG가 온전히 만들어지지 않았습니다");
    return profile ? withProfile(blob, profile) : blob;
  } finally {
    // 캔버스가 잡은 메모리를 바로 놓는다
    canvas.width = 0;
    canvas.height = 0;
  }
}

// PNG로 만든다. 사진을 위에서부터 몇백~몇천 줄씩 흰 바탕에 그려 PNG에 붙인다. 좁은 사진은 가운데에 둔다.
// 캔버스 한 장에 다 그리지 않아 길이에 한계가 없고 메모리를 적게 쓴다
async function makePng(items, width, height, check, post, profile) {
  const sink = blobSink();
  const png = await openPng(width, height, sink, profile ? [await iccPngChunk(profile)] : []);
  try {
    const strip = Math.max(1, Math.min(height, STRIP_ROWS, Math.floor(STRIP_PIXELS / width)));
    const canvas = new OffscreenCanvas(width, strip);
    const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
    ctx.fillStyle = "#fff";
    let rowsDone = 0;
    for (const [k, item] of items.entries()) {
      check();
      const bitmap = await openSame(item, Boolean(profile));
      try {
        const x = Math.floor((width - item.width) / 2);
        for (let y = 0; y < item.height; y += strip) {
          check();
          const rows = Math.min(strip, item.height - y);
          ctx.fillRect(0, 0, width, rows);
          ctx.drawImage(bitmap, 0, y, item.width, rows, x, 0, item.width, rows);
          await png.writeRows(ctx.getImageData(0, 0, width, rows).data, rows);
          rowsDone += rows;
          post({ type: "progress", phase: "draw", done: k + 1, total: items.length, rows: rowsDone, totalRows: height });
        }
      } finally {
        bitmap.close();
      }
    }
    await png.finish();
    return sink.blob;
  } catch (err) {
    await png.abort(err);
    throw err;
  }
}

async function run({ id, files, format = "png", quality = 100, split = true, splitMode = "even", sameWidth = false, sizes = null }) {
  const current = { id, cancelled: false };
  job = current;
  const post = (message) => self.postMessage({ id, ...message });
  const check = () => {
    if (current.cancelled) throw new Cancelled();
  };
  const skipped = [];
  try {
    // 1. 크기 재기. 폭(가장 넓은 사진)과 높이(모두 더한 값)를 알아야 형식을 정하고 PNG 머리를 쓸 수 있어서 한 번 열어 본다
    const items = [];
    for (const [k, file] of files.entries()) {
      check();
      const known = sizes?.[k];
      if (known) {
        // 사진을 골라 붙일 때는 화면이 목록을 보이면서 크기를 이미 쟀다. 그릴 때 크기가 같은지 다시 본다
        items.push({ file, width: known.width, height: known.height });
      } else {
        try {
          const bitmap = await decode(file);
          items.push({ file, width: bitmap.width, height: bitmap.height });
          bitmap.close();
        } catch {
          skipped.push(file.name);
        }
      }
      post({ type: "progress", phase: "measure", done: k + 1, total: files.length });
    }
    if (!items.length) throw new Error("열 수 있는 사진이 없습니다");
    // 폭이 다른 사진은 빼고 붙인다 (옵션. 기준과 규칙은 shared/imageInfo.js의 otherWidths, 확장 프로그램도 같은 것을 쓴다)
    const narrow = [];
    if (sameWidth) {
      const other = otherWidths(items.map((item) => item.width));
      for (let k = items.length - 1; k >= 0; k--) if (other[k]) narrow.unshift(items.splice(k, 1)[0].file.name);
    }
    // 사진들의 색 정보가 모두 같고 옮길 수 있으면 그것 (shared/colorProfile.js). 아니면 null이라 sRGB로 바꿔 붙인다
    const profile = sharedProfile(await Promise.all(items.map((item) => colorProfileOf(reader(item.file)).catch(() => null))))?.profile ?? null;
    const width = Math.max(...items.map((item) => item.width));
    const height = items.reduce((sum, item) => sum + item.height, 0);
    const done = (parts, made, note) =>
      post({
        type: "done",
        width,
        height,
        bytes: parts.reduce((sum, part) => sum + part.blob.size, 0),
        count: items.length,
        skipped,
        narrow,
        parts,
        // 여러 장으로 나눴으면 나눈 방법 (화면이 알려 준다)
        splitMode: parts.length > 1 ? splitMode : null,
        format: made,
        note,
      });

    // 2. JPG를 바라면 JPG로 만든다. JPG 한 장에 담기에 너무 길면 사진과 사진 사이에서 나눠 여러 장으로 만든다
    //    (shared/imageInfo.js의 splitAtPhotos. 사진을 직접 고른 화면도 같은 규칙으로 장수를 미리 센다).
    //    나누지 않기로 했거나 폭이 너무 넓어 JPG로 만들 수 없으면, 또는 만들다 실패하면 PNG로 만들고 까닭을 알린다
    let note = null;
    if (format === "jpg") {
      const maxHeight = jpgMaxHeight(width);
      note = widthProblem(width) ?? (!split && height > maxHeight ? sizeProblem(width, height) : null);
      if (!note) {
        try {
          const ranges = height > maxHeight ? splitAtPhotos(items.map((item) => item.height), maxHeight, splitMode) : [[0, height]];
          const parts = [];
          for (const [k, range] of ranges.entries()) {
            const part = { index: k + 1, count: ranges.length, totalRows: height };
            parts.push({ blob: await addMark(await makeJpg(items, width, range, quality, check, post, part, profile)), height: range[1] - range[0] });
          }
          done(parts, "jpg", null);
          return;
        } catch (err) {
          if (err instanceof Cancelled) throw err;
          note = `브라우저가 JPG를 만들지 못했습니다 (${err?.message || err})`;
        }
      }
    }

    // 3. PNG로 만든다. PNG는 길이에 한계가 없어 늘 한 장이다
    done([{ blob: await addMark(await makePng(items, width, height, check, post, profile)), height }], "png", note);
  } catch (err) {
    if (err instanceof Cancelled) post({ type: "cancelled", skipped });
    else post({ type: "error", message: err?.message || String(err), skipped });
  } finally {
    if (job === current) job = null;
  }
}
