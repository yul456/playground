// 새 판 알림 (1.41.0, 2026-12-01. 내가 낸 개선 후보를 사용자가 골랐다).
// 창을 열 때 사이트에 올라온 판을 물어, 지금 쓰는 판보다 새 판이 있으면 창 위에 알린다. 여러 PC에서 쓸 때 어느 PC가 옛 판인지 알려는 것이다.
// 사이트에는 하루에 한 번만 묻는다 (사용자 요청: "하루에 최대 한번 정도까지만"). 물은 날과 그때 들은 판을 localStorage의 updateCheck에 두고,
// 같은 날에는 묻지 않고 그 값을 쓴다. 새 파일을 받아 폴더를 바꾸는 일은 크롬이 막아서 하지 못한다. 알리기만 하고, 바꾸는 것은 업데이트.cmd가 한다.
const KEY = "updateCheck";
// 빌드할 때 ZIP과 함께 사이트에 두는 파일 (vite.config.js의 photoSaverZip): { "version": "1.41.0" }
export const VERSION_URL = "https://yul456.github.io/playground/photo-saver/version.json";

const isVersion = (text) => typeof text === "string" && /^\d+(\.\d+){0,3}$/.test(text);

// 판 번호를 마디마다 숫자로 견준다 ("1.9.0"보다 "1.10.0"이 새 판). a가 더 새 판이면 양수, 같으면 0
export function compareVersions(a, b) {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

// 그 시각의 날짜 (이 PC의 시간대). "하루"는 이 날짜로 가른다
export function dayOf(time) {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// 적어 둔 것: { day: 마지막으로 물은 날, version: 지금까지 들은 사이트의 판 (들은 적이 없으면 null) }
function loadCheck(storage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? "null");
    return { day: typeof saved?.day === "string" ? saved.day : "", version: isVersion(saved?.version) ? saved.version : null };
  } catch {
    return { day: "", version: null };
  }
}

function saveCheck(storage, check) {
  try {
    storage.setItem(KEY, JSON.stringify(check));
    return true;
  } catch {
    return false;
  }
}

// 지금까지 들은 사이트의 판 (묻지 않는다). 없으면 null
export const knownVersion = (storage = localStorage) => loadCheck(storage).version;

// 사이트의 판을 돌려준다. 오늘 이미 물었으면 묻지 않고 들어 둔 판을 돌려준다.
// 묻기 전에 오늘 물었다고 먼저 적는다. 그래서 답을 듣지 못해도(오프라인, 사이트를 막아 둔 PC, 창이 바로 닫힘) 오늘은 다시 묻지 않는다.
// 답을 못 들었거나 답이 판 번호가 아니면 전에 들은 판을 그대로 둔다
export async function latestVersion({ storage = localStorage, fetcher = fetch, now = Date.now() } = {}) {
  const saved = loadCheck(storage);
  const today = dayOf(now);
  if (saved.day === today) return saved.version;
  // 적지 못하면 묻지도 않는다 (적지 못한 채 물으면 창을 열 때마다 묻게 된다)
  if (!saveCheck(storage, { day: today, version: saved.version })) return saved.version;
  try {
    const response = await fetcher(VERSION_URL, { cache: "no-store" });
    const heard = response.ok ? (await response.json())?.version : null;
    if (!isVersion(heard)) return saved.version;
    saveCheck(storage, { day: today, version: heard });
    return heard;
  } catch {
    return saved.version;
  }
}

// 창 위의 알림 줄(note)을 맞춘다. 들어 둔 판으로 먼저 보이고, 오늘 처음이면 사이트에 물은 뒤 다시 맞춘다.
// 사이트의 판이 지금 판보다 새 판일 때만 보인다 (업데이트하면 저절로 사라진다)
export async function showUpdateNote(note, current = chrome.runtime.getManifest().version) {
  const show = (latest) => {
    const newer = Boolean(latest) && compareVersions(latest, current) > 0;
    note.hidden = !newer;
    if (newer) note.textContent = `새 판이 나왔습니다: ${latest} (지금 쓰는 판 ${current}). 폴더의 업데이트.cmd를 실행한 뒤 "다시 불러오기"를 누르세요.`;
  };
  show(knownVersion());
  show(await latestVersion());
}
