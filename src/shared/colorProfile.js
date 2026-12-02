// 그림의 색 정보(ICC 프로필)를 읽고 만든 그림에 옮겨 넣는다 (2026-12-02).
// 브라우저는 그림을 열 때 화소를 sRGB로 바꾸고, 만들 때는 색 정보를 넣지 않는다(PNG) · sRGB 정보를 넣는다(JPG).
// 그래서 넓은 색 영역(Display P3, 아이폰 스크린샷 등) 사진을 그대로 다시 만들면 진한 색이 옅어진다.
// 색 정보를 옮길 수 있는 그림은 화소를 색 변환 없이 풀어(colorSpaceConversion: "none") 만들고, 원본의 색 정보를 결과에 넣는다.
// 사용자 규칙: 이미지는 가능하면 품질을 떨어트리지 않는 쪽 (사진 세로로 붙이기 · 사진 형식 바꾸기가 쓴다. 사진 자르기는 crop/imageMeta.js가 조각을 통째로 옮긴다)
// 화면 API는 CompressionStream·DecompressionStream만 써서 Node에서 시험할 수 있다
import { isJpegBytes, jpegIccSegments, joinBytes, withJpegIcc } from "./jpegMeta.js";
import { crc32 } from "./resultMark.js";
import { isPngBytes, pngChunks, withPngChunks } from "./pngMeta.js";

const PROFILE_NAME = Uint8Array.from([73, 67, 67, 32, 80, 114, 111, 102, 105, 108, 101]); // "ICC Profile"
const ICC_ID = Uint8Array.from([73, 67, 67, 95, 80, 82, 79, 70, 73, 76, 69, 0]); // "ICC_PROFILE\0"
// JPG 조각 하나에 담을 수 있는 색 정보 바이트 (65535 - 길이 칸 2 - "ICC_PROFILE\0" 12 - 순번 1 - 전체 수 1)
const JPEG_ICC_PART = 65519;

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

// JPG의 색 정보 조각들을 이어 붙인 프로필. 없으면 null, 조각이 빠져 있으면 undefined
export async function jpegIccProfile(read) {
  const segments = await jpegIccSegments(read);
  if (!segments.length) return null;
  // 조각마다: FF E2 · 길이(2) · "ICC_PROFILE\0"(12) · 순번(1, 1부터) · 전체 수(1) · 데이터
  const parts = segments.map((segment) => ({ order: segment[16], total: segment[17], data: segment.subarray(18) })).sort((a, b) => a.order - b.order);
  if (parts.some((part, k) => part.order !== k + 1 || part.total !== parts.length)) return undefined;
  return joinBytes(parts.map((part) => part.data));
}

// 그림의 색 정보: { profile: 프로필 바이트 } · { profile: null }(색 정보 없음, 보는 프로그램은 sRGB로 본다) ·
// null(옮길 수 없다: PNG·JPG가 아니거나, cICP·gAMA·cHRM만 있거나, 프로필이 깨졌다. 그때는 브라우저가 sRGB로 바꾸게 둔다)
export async function colorProfileOf(read) {
  const head = await read(0, 8);
  if (isJpegBytes(head)) {
    const profile = await jpegIccProfile(read);
    return profile === undefined ? null : { profile };
  }
  if (!isPngBytes(head)) return null;
  const chunks = await pngChunks(read);
  const has = (type) => chunks.some((chunk) => chunk.type === type);
  // cICP(HDR 등)는 iCCP보다 앞서 쓰인다. 프로필로 옮길 수 없다
  if (has("cICP")) return null;
  const icc = chunks.find((chunk) => chunk.type === "iCCP");
  if (icc) {
    const data = await read(icc.at + 8, icc.at + 8 + icc.length);
    // 이름(1~79바이트) + 0 + 압축 방식(0) + 압축한(zlib) 프로필
    const end = data.indexOf(0);
    if (end < 1 || data[end + 1] !== 0) return null;
    try {
      return { profile: await pipe(data.subarray(end + 2), new DecompressionStream("deflate")) };
    } catch {
      return null;
    }
  }
  // sRGB 조각이 있으면 sRGB다. 그것 없이 감마(gAMA)·원색(cHRM)만 있으면 프로필로 옮길 수 없다
  if (!has("sRGB") && (has("gAMA") || has("cHRM"))) return null;
  return { profile: null };
}

const sameBytes = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);

// 여러 그림(붙이기)의 색 정보가 모두 같으면 그것, 하나라도 옮길 수 없거나 서로 다르면 null
export function sharedProfile(infos) {
  if (!infos.length || infos.some((info) => !info)) return null;
  const [first] = infos;
  const same = infos.every((info) => (info.profile && first.profile ? sameBytes(info.profile, first.profile) : info.profile === first.profile));
  return same ? first : null;
}

// 프로필을 PNG의 색 정보 조각(iCCP)으로 만든다
export async function iccPngChunk(profile) {
  const data = joinBytes([PROFILE_NAME, Uint8Array.from([0, 0]), await pipe(profile, new CompressionStream("deflate"))]);
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set([105, 67, 67, 80], 4); // "iCCP"
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
}

// 프로필을 JPG의 색 정보 조각(APP2 ICC_PROFILE)들로 만든다. 큰 프로필은 여러 조각으로 나눈다
export function iccJpegSegments(profile) {
  const total = Math.max(1, Math.ceil(profile.length / JPEG_ICC_PART));
  const segments = [];
  for (let k = 0; k < total; k++) {
    const data = profile.subarray(k * JPEG_ICC_PART, (k + 1) * JPEG_ICC_PART);
    const segment = new Uint8Array(18 + data.length);
    segment.set([0xff, 0xe2, (16 + data.length) >> 8, (16 + data.length) & 0xff]);
    segment.set(ICC_ID, 4);
    segment[16] = k + 1;
    segment[17] = total;
    segment.set(data, 18);
    segments.push(segment);
  }
  return segments;
}

// 만든 PNG·JPG(blob)에 프로필을 넣는다. 다른 형식이면 그대로 돌려준다
export async function withProfile(blob, profile) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let fixed = bytes;
  if (isPngBytes(bytes)) fixed = withPngChunks(bytes, [await iccPngChunk(profile)]);
  else if (isJpegBytes(bytes)) fixed = withJpegIcc(bytes, iccJpegSegments(profile));
  return fixed === bytes ? blob : new Blob([fixed], { type: blob.type });
}
