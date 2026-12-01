// 바꾼 뒤 원본을 그 폴더 안의 "원본" 폴더로 옮긴다 (2026-12-01 사용자 요청. 사진·오디오 형식 바꾸기가 쓴다).
// 브라우저에서 지우면 휴지통을 거치지 않아 되돌릴 수 없어서, 지우지 않고 옮겨 둔다(사진 자르기의 "원본 자리에 같은 이름으로"와 같은 폴더).
// "원본" 폴더에 같은 이름이 있으면 " (2)"를 붙인다. 결과: 옮긴 뒤의 이름
import { freeName, KEEP_FOLDER } from "./fileNames.js";

export async function moveToKeep(dir, handle) {
  const keep = await dir.getDirectoryHandle(KEEP_FOLDER, { create: true });
  const taken = new Set();
  for await (const entry of keep.values()) taken.add(entry.name.toLowerCase());
  const ext = /\.[^.]+$/.exec(handle.name)?.[0] ?? "";
  const name = freeName(handle.name.slice(0, handle.name.length - ext.length), ext, taken);
  await handle.move(keep, name);
  return name;
}
