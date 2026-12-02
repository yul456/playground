// PNG 조각(청크) 읽기와 넣기. 사진 자르기(crop/imageMeta.js)에서 옮겨 왔다 (2026-12-02. 색 정보 옮기기를 붙이기·사진 형식 바꾸기도 써서).
// 화면 API를 쓰지 않아 Node에서 시험할 수 있다. read(start, end)는 파일의 그 범위 바이트(Uint8Array)를 돌려준다
import { joinBytes } from "./jpegMeta.js";

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export const pngTypeOf = (bytes, at) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
export const u32 = (bytes, at) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;

export const isPngBytes = (head) => head.length >= 8 && PNG_SIGNATURE.every((value, i) => head[i] === value);

// PNG 조각들을 그림 데이터(IDAT) 앞까지 돈다: [{ type, at, length }]
export async function pngChunks(read) {
  const chunks = [];
  for (let at = 8, count = 0; count < 500; count++) {
    const head = await read(at, at + 8);
    if (head.length < 8) break;
    const type = pngTypeOf(head, 4);
    const length = u32(head, 0);
    if (type === "IDAT" || type === "IEND") break;
    chunks.push({ type, at, length });
    at += 12 + length;
  }
  return chunks;
}

// 브라우저가 만든 PNG(bytes)에 조각들을 넣는다. 머리(IHDR) 바로 뒤에 넣고, 같은 종류의 조각이 있으면 뺀다
export function withPngChunks(bytes, chunks) {
  if (!chunks.length || !isPngBytes(bytes) || pngTypeOf(bytes, 12) !== "IHDR") return bytes;
  const parts = [bytes.subarray(0, 33)];
  const types = new Set(chunks.map((chunk) => pngTypeOf(chunk, 4)));
  parts.push(...chunks);
  let at = 33;
  while (at + 12 <= bytes.length) {
    const length = u32(bytes, at);
    const type = pngTypeOf(bytes, at + 4);
    const end = at + 12 + length;
    if (!types.has(type)) parts.push(bytes.subarray(at, end));
    at = end;
    if (type === "IEND") break;
  }
  return joinBytes(parts);
}
