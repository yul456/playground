// 그림 파일 머리를 읽는다: 보이는 크기(JPG의 회전 정보까지 따진다), 색 정보 조각.
// 자른 그림을 브라우저 인코더로 만들면 원본의 색 정보(아이폰 스크린샷의 Display P3 등)가 빠진다.
// 그래서 원본 화소를 색 변환 없이 풀어 자르고, 원본의 색 정보 조각을 결과에 옮겨 넣는다. 그러면 PNG는 자른 곳 말고는
// 화소와 색 정보가 원본과 같다 (크롬 157: PNG에는 색 정보 조각을 쓰지 않고, JPG에는 sRGB 정보(APP2)를 넣는다).
// 화면 API를 쓰지 않아 Node에서 시험할 수 있다. read(start, end)는 파일의 그 범위 바이트(Uint8Array)를 돌려준다
import { iccPngChunk, jpegIccProfile } from "../shared/colorProfile.js";
import { isJpegBytes, jpegIccSegments, jpegSegments, startsWith, withJpegIcc } from "../shared/jpegMeta.js";
import { isPngBytes, pngChunks, pngTypeOf as typeOf, u32, withPngChunks } from "../shared/pngMeta.js";

// JPG·PNG 조각 읽기와 색 정보(ICC) 옮기기는 사진 형식 바꾸기·붙이기도 써서 shared/jpegMeta.js·pngMeta.js·colorProfile.js로 옮겼다 (2026-12-02)
export { isJpegBytes, isPngBytes, jpegIccSegments, withJpegIcc, withPngChunks };

// 옮겨 넣을 PNG 조각: 색 정보(iCCP·sRGB·gAMA·cHRM·cICP)와 인쇄 해상도(pHYs).
// 회전 정보(eXIf)는 옮기지 않는다. 자를 때 이미 돌려 놓았다
const PNG_KEEP = new Set(["iCCP", "sRGB", "gAMA", "cHRM", "cICP", "pHYs"]);
const EXIF_ID = [69, 120, 105, 102, 0, 0]; // "Exif\0\0"

// JPG의 회전 정보(EXIF Orientation, 1~8). 없으면 1
async function jpegOrientation(read, segments) {
  for (const { marker, at, length } of segments) {
    if (marker !== 0xe1 || length < 16) continue;
    const body = await read(at + 4, at + 2 + length);
    if (!startsWith(body, 0, EXIF_ID)) continue;
    const tiff = 6;
    const little = body[tiff] === 0x49;
    const u16 = (i) => (little ? body[i] | (body[i + 1] << 8) : (body[i] << 8) | body[i + 1]);
    const u32le = (i) => (little ? (body[i] | (body[i + 1] << 8) | (body[i + 2] << 16) | (body[i + 3] << 24)) >>> 0 : u32(body, i));
    const ifd = tiff + u32le(tiff + 4);
    if (ifd + 2 > body.length) return 1;
    const count = u16(ifd);
    for (let k = 0; k < count; k++) {
      const entry = ifd + 2 + k * 12;
      if (entry + 12 > body.length) break;
      if (u16(entry) === 0x0112) {
        const value = u16(entry + 8);
        return value >= 1 && value <= 8 ? value : 1;
      }
    }
    return 1;
  }
  return 1;
}

// 보이는 크기 { width, height }. JPG는 회전 정보가 5~8(옆으로 누운 사진)이면 폭과 높이를 바꾼다.
// PNG·JPG가 아니면(WebP 등) null이라 그림을 열어 크기를 본다
export async function imageSize(read) {
  const head = await read(0, 33);
  if (isPngBytes(head)) {
    if (typeOf(head, 12) !== "IHDR") return null;
    return { width: u32(head, 16), height: u32(head, 20) };
  }
  if (!isJpegBytes(head)) return null;
  const segments = await jpegSegments(read);
  for (const { marker, at } of segments) {
    // SOF0~SOF15 가운데 C4(DHT)·C8(JPG)·CC(DAC)는 크기 조각이 아니다
    if (marker < 0xc0 || marker > 0xcf || marker === 0xc4 || marker === 0xc8 || marker === 0xcc) continue;
    const sof = await read(at + 4, at + 9);
    if (sof.length < 5) return null;
    const height = (sof[1] << 8) | sof[2];
    const width = (sof[3] << 8) | sof[4];
    return (await jpegOrientation(read, segments)) >= 5 ? { width: height, height: width } : { width, height };
  }
  return null;
}

// 원본 PNG에서 옮겨 넣을 조각들(조각 통째, 길이·이름·CRC 포함)
export async function pngColorChunks(read) {
  const head = await read(0, 8);
  if (!isPngBytes(head)) return [];
  const kept = [];
  for (const { type, at, length } of await pngChunks(read)) {
    if (PNG_KEEP.has(type)) kept.push(await read(at, at + 12 + length));
  }
  return kept;
}

// 원본 JPG의 색 정보(ICC)를 PNG의 색 정보 조각(iCCP)으로 만든다 (JPG를 잘라 PNG로 저장할 때. 2026-12-01).
// 색 정보가 없거나 조각이 빠져 있으면 빈 배열이다 (그때 그림은 색 정보 없는 PNG가 되고, 보는 프로그램은 sRGB로 본다. 색 정보 없는 JPG와 같다)
export async function jpegIccAsPngChunks(read) {
  const profile = await jpegIccProfile(read);
  return profile ? [await iccPngChunk(profile)] : [];
}
