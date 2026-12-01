// 지난번에 고른 폴더를 기억했다가 단추 하나로 다시 연다 (2026-12-01 사용자 결정. 붙이기·형식 바꾸기·자르기·이름 바꾸기가 쓴다).
// 폴더 핸들(FileSystemDirectoryHandle)은 localStorage에 넣을 수 없어 IndexedDB에 둔다.
// 저장소는 사이트의 모든 기능과 다른 repo가 함께 쓰므로 이름을 playground.으로 시작한다. 기능마다 하나씩 기억한다(key: 기능 이름).
// 저장소를 못 쓰는 환경(사생활 보호 모드 등)이면 기억하지 않을 뿐이고, 화면은 그대로 쓸 수 있다
const DB_NAME = "playground.folders";
const STORE = "last";

const request = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function store(mode) {
  const open = indexedDB.open(DB_NAME, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE);
  const db = await request(open);
  return { db, items: db.transaction(STORE, mode).objectStore(STORE) };
}

// 고른(끌어다 놓은) 폴더를 기억한다
export async function rememberFolder(key, handle) {
  try {
    const { db, items } = await store("readwrite");
    await request(items.put(handle, key));
    db.close();
  } catch {
    // 기억하지 못해도 쓰는 데는 지장이 없다
  }
}

// 기억해 둔 폴더. 없으면 null
export async function recallFolder(key) {
  try {
    const { db, items } = await store("readonly");
    const handle = await request(items.get(key));
    db.close();
    return handle?.kind === "directory" ? handle : null;
  } catch {
    return null;
  }
}

// 없어진 폴더는 잊는다
export async function forgetFolder(key) {
  try {
    const { db, items } = await store("readwrite");
    await request(items.delete(key));
    db.close();
  } catch {
    // 그대로 둔다
  }
}
