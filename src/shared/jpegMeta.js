// JPG 조각(세그먼트) 읽기와 색 정보(APP2 ICC_PROFILE) 옮기기. 사진 자르기(crop/imageMeta.js)에서 옮겨 왔다 (2026-12-02).
// 브라우저 인코더로 JPG를 다시 만들면 원본의 색 정보 대신 sRGB 정보가 들어간다(크롬 157). 그래서 원본 화소를 색 변환 없이 풀어 만들고,
// 원본의 색 정보 조각을 결과에 옮겨 넣는다. 사진 자르기와 사진 형식 바꾸기(JPG → JPG 품질만 바꾸기)가 쓴다.
// 화면 API를 쓰지 않아 Node에서 시험할 수 있다. read(start, end)는 파일의 그 범위 바이트(Uint8Array)를 돌려준다
const ICC_ID = [73, 67, 67, 95, 80, 82, 79, 70, 73, 76, 69, 0]; // "ICC_PROFILE\0"

export const startsWith = (bytes, at, id) => id.every((value, i) => bytes[at + i] === value);
export const isJpegBytes = (head) => head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;

// JPG 조각들을 그림 데이터(SOS) 앞까지 돈다: [{ marker, at, length }] (length는 표시 2바이트 뒤의 길이 칸 값)
export async function jpegSegments(read) {
  const segments = [];
  for (let at = 2, count = 0; count < 500; count++) {
    const head = await read(at, at + 4);
    if (head.length < 4 || head[0] !== 0xff) break;
    const marker = head[1];
    if (marker === 0xff) {
      at += 1; // 채움 바이트
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break;
    const length = (head[2] << 8) | head[3];
    segments.push({ marker, at, length });
    at += 2 + length;
  }
  return segments;
}

// 원본 JPG의 색 정보(APP2 ICC_PROFILE) 조각들. 큰 정보는 여러 조각으로 나뉘어 있다
export async function jpegIccSegments(read) {
  const head = await read(0, 3);
  if (!isJpegBytes(head)) return [];
  const kept = [];
  for (const { marker, at, length } of await jpegSegments(read)) {
    if (marker !== 0xe2) continue;
    const segment = await read(at, at + 2 + length);
    if (startsWith(segment, 4, ICC_ID)) kept.push(segment);
  }
  return kept;
}

export const joinBytes = (parts) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

// 브라우저가 만든 JPG(bytes)의 색 정보(APP2 ICC_PROFILE)를 원본의 것으로 바꾼다. 원본에 없으면 그대로 둔다
export function withJpegIcc(bytes, segments) {
  if (!segments.length || !isJpegBytes(bytes)) return bytes;
  const head = [bytes.subarray(0, 2)];
  let at = 2;
  let inserted = false;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    if (marker === 0xda) break;
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    const end = at + 2 + length;
    const isIcc = marker === 0xe2 && startsWith(bytes, at + 4, ICC_ID);
    // JFIF(APP0) 뒤, 다른 조각들 앞에 넣는다
    if (!inserted && marker !== 0xe0) {
      head.push(...segments);
      inserted = true;
    }
    if (!isIcc) head.push(bytes.subarray(at, end));
    at = end;
  }
  if (!inserted) head.push(...segments);
  return joinBytes([...head, bytes.subarray(at)]);
}
