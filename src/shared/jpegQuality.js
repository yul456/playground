// JPG가 어느 품질로 저장됐는지 알아본다 (2026-12-02 사용자 요청. 사진 형식 바꾸기·사진 자르기·사진 비교가 켜고 끄며 보인다).
// JPG 머리의 압축표(DQT)를 표준표(IJG, 크롬·포토샵 밖 대부분의 프로그램이 쓰는 libjpeg의 표)를 품질 1~100으로 줄이고 늘린 것과 견줘
// 가장 가까운 품질을 고른다. 똑같은 표가 있으면 그 품질이 맞고(크롬 등 libjpeg로 만든 JPG), 없으면(휴대폰·카메라·포토샵이 따로 만든 표) "약"이다.
// 색 줄임(4:4:4 · 4:2:2 · 4:2:0)은 크기 조각(SOF)에서 읽는다.
// 화면 API를 쓰지 않아 Node에서 시험할 수 있다. read(start, end)는 파일의 그 범위 바이트(Uint8Array)를 돌려준다
import { isJpegBytes, jpegSegments } from "./jpegMeta.js";

// 표준표 (가로 줄 차례)
const LUMA = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103,
  77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const CHROMA = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, ...Array(32).fill(99),
];
// 파일에는 지그재그 차례로 적혀 있다: k번째 값이 가로 줄 차례의 몇 번째인지
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15,
  23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

// libjpeg의 jpeg_quality_scaling + jpeg_add_quant_table. baseline이면 255까지, 아니면(16비트 표) 32767까지
function scaled(base, quality, max) {
  const scale = quality < 50 ? Math.floor(5000 / quality) : 200 - quality * 2;
  return base.map((value) => Math.min(max, Math.max(1, Math.floor((value * scale + 50) / 100))));
}
const STANDARD = [255, 32767].flatMap((max) => Array.from({ length: 100 }, (_, i) => ({ quality: i + 1, luma: scaled(LUMA, i + 1, max), chroma: scaled(CHROMA, i + 1, max) })));

// 압축표 조각들: { 번호: 가로 줄 차례 64개 }
function readTables(body, tables) {
  for (let at = 0; at < body.length; ) {
    const precision = body[at] >> 4;
    const id = body[at] & 15;
    const size = precision ? 128 : 64;
    if (at + 1 + size > body.length) break;
    const table = new Array(64);
    for (let k = 0; k < 64; k++) table[ZIGZAG[k]] = precision ? (body[at + 1 + 2 * k] << 8) | body[at + 2 + 2 * k] : body[at + 1 + k];
    tables[id] = table;
    at += 1 + size;
  }
}

// { quality: 1~100, exact: 표준표와 똑같은지, sampling: "4:4:4" 등 · null } · null(JPG가 아니거나 표가 없다)
export async function jpegQualityOf(read) {
  if (!isJpegBytes(await read(0, 3))) return null;
  const tables = {};
  let sampling = null;
  let lumaId = 0;
  let chromaId = 1;
  for (const { marker, at, length } of await jpegSegments(read)) {
    if (marker === 0xdb) readTables(await read(at + 4, at + 2 + length), tables);
    // 크기 조각(SOF0~15, C4·C8·CC 말고): 성분마다 번호·가로세로 표본 수·압축표 번호
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const sof = await read(at + 4, at + 2 + length);
      const count = sof[5];
      const parts = Array.from({ length: count }, (_, k) => ({ h: sof[7 + k * 3] >> 4, v: sof[7 + k * 3] & 15, table: sof[8 + k * 3] }));
      if (parts.length) lumaId = parts[0].table;
      if (parts.length >= 3) {
        chromaId = parts[1].table;
        const [y, cb] = parts;
        const h = y.h / cb.h;
        const v = y.v / cb.v;
        sampling = h === 1 && v === 1 ? "4:4:4" : h === 2 && v === 1 ? "4:2:2" : h === 2 && v === 2 ? "4:2:0" : null;
      }
    }
  }
  const luma = tables[lumaId];
  if (!luma) return null;
  const chroma = tables[chromaId] && chromaId !== lumaId ? tables[chromaId] : null;
  let best = null;
  for (const standard of STANDARD) {
    let error = 0;
    for (let i = 0; i < 64; i++) error += Math.abs(luma[i] - standard.luma[i]) + (chroma ? Math.abs(chroma[i] - standard.chroma[i]) : 0);
    if (!best || error < best.error) best = { quality: standard.quality, error };
  }
  return { quality: best.quality, exact: best.error === 0, sampling };
}

// 화면에 보일 글: "품질 90" · "품질 약 92"
export const jpegQualityText = (info) => (info ? `품질 ${info.exact ? "" : "약 "}${info.quality}` : "");

// 마우스를 올렸을 때 보일 설명
export const jpegQualityTitle = (info) =>
  info
    ? `${info.exact ? "표준 압축표와 똑같아 이 품질로 저장한 것입니다" : "따로 만든 압축표라, 이 사이트의 품질 칸으로 치면 가장 가까운 값입니다"}${info.sampling ? ` · 색 ${info.sampling}${info.sampling === "4:4:4" ? "(줄이지 않음)" : "(줄임)"}` : ""}`
    : "";
