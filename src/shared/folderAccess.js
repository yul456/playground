// 폴더를 고르고, 결과를 저장할 폴더를 묻는 일 (여러 메뉴가 같은 규칙으로 쓴다. 2026-11-30 사용자 요청으로 맞췄다).
// - 폴더는 보기·수정을 함께 허락받는다. 쓰기를 막아 둔 브라우저(회사 PC 정책 등)면 다음부터 읽기로만 고르고, 결과는 다운로드로 받는다.
// - 파일을 직접 고른 뒤에는 그 폴더에 쓸 권한이 없어 저장할 폴더를 한 번 묻는다. 쓰기가 막힌 것을 이미 알면 묻지 않고 바로 다운로드로 받는다.
// 쓰기가 막혔는지(blocked)는 메뉴가 기억해 두고 넘긴다 (화면을 다시 그리는 데도 쓰여서 메뉴의 상태로 둔다)
// - 끌어다 놓은 폴더(shared/dropItems.js)는 읽을 수만 있어서, 저장할 때 그 폴더에 써도 되는지 브라우저가 한 번 묻게 한다 (2026-12-01)

export const canPickFolder = () => typeof window.showDirectoryPicker === "function";

// 쓰기를 막아 둔 브라우저가 내는 오류
export const isWriteBlockedError = (err) => err?.name === "NotAllowedError" || err?.name === "SecurityError";

// 쓰기가 막힌 것을 처음 알았을 때 보일 말
export const WRITE_BLOCKED_NOTE = "이 브라우저는 폴더에 저장하지 못하게 되어 있어 결과를 다운로드 폴더로 받습니다. 폴더를 한 번 더 골라 주세요.";

// 읽을 폴더를 고른다. 결과:
// { dir, writable } 고름 (writable이면 그 폴더에 저장할 수 있다) · { cancelled: true } 창을 닫음 ·
// { blocked: true } 쓰기가 막힌 것을 이번에 알았다 (blocked를 기억하고 다시 고르게 한다. 버튼을 누른 그때만 창을 띄울 수 있어서 바로 다시 띄우지 못한다) ·
// { error } 그 밖의 오류
export async function pickFolder({ id, startIn, blocked = false }) {
  try {
    const dir = await window.showDirectoryPicker({ id, ...(startIn ? { startIn } : {}), mode: blocked ? "read" : "readwrite" });
    const writable = !blocked && (await dir.queryPermission?.({ mode: "readwrite" })) === "granted";
    return { dir, writable };
  } catch (err) {
    if (err?.name === "AbortError") return { cancelled: true };
    if (!blocked && isWriteBlockedError(err)) return { blocked: true };
    return { error: err };
  }
}

// 파일을 직접 고른 뒤, 결과를 저장할 폴더를 묻는다. startIn에 고른 파일을 주면 그 파일이 있는 폴더에서 열린다. 결과:
// { dir } 고름 · { cancelled: true } 창을 닫음 (아무것도 하지 않는다) ·
// { download: true, blocked } 다운로드로 받는다 (폴더를 고를 수 없는 브라우저, 쓰기가 막힘. blocked면 이번에 막힌 것을 알았다)
export async function pickSaveFolder({ id, startIn, blocked = false }) {
  if (blocked || !canPickFolder()) return { download: true, blocked: false };
  try {
    return { dir: await window.showDirectoryPicker({ id, ...(startIn ? { startIn } : {}), mode: "readwrite" }) };
  } catch (err) {
    if (err?.name === "AbortError") return { cancelled: true };
    return { download: true, blocked: isWriteBlockedError(err) };
  }
}

// 끌어다 놓은 폴더는 읽을 수만 있다 (shared/dropItems.js). 지금 그 폴더에 저장할 수 있는지 본다 (전에 허락해 둔 폴더면 그렇다)
export async function canWriteNow(dir) {
  try {
    return (await dir.queryPermission?.({ mode: "readwrite" })) === "granted";
  } catch {
    return false;
  }
}

// 끌어다 놓은 폴더에 저장해도 되는지 브라우저가 사용자에게 묻게 한다. 버튼을 누른 바로 그때만 물을 수 있다.
// 결과: 저장할 수 있으면 true. 허락하지 않았거나 쓰기를 막아 둔 브라우저면 false (결과는 다운로드로 받는다)
export async function askToWrite(dir) {
  try {
    return (await dir.requestPermission?.({ mode: "readwrite" })) === "granted";
  } catch {
    return false;
  }
}

// 기억해 둔 폴더(shared/lastFolder.js)를 다시 연다. 버튼을 누른 바로 그때 불러야 한다 (브라우저가 그 폴더를 써도 되는지 다시 물을 수 있다).
// 결과: { dir, writable } 열었다 (pickFolder와 같다) · { denied: true } 허용하지 않았다 · { gone: true } 폴더가 없어졌거나 읽을 수 없다
// blocked(쓰기를 막아 둔 브라우저)면 읽기만 허락받는다
export async function reopenFolder(handle, { blocked = false } = {}) {
  // 그 방식(mode)으로 쓸 수 있는지. 아직 허락받지 않았으면 브라우저가 묻게 한다
  const allowed = async (mode) => (await handle.queryPermission({ mode })) === "granted" || (await handle.requestPermission({ mode })) === "granted";
  try {
    const writable = !blocked && (await allowed("readwrite"));
    // 쓰는 것을 허락받지 못했어도 읽을 수 있으면 읽기로 연다 (결과는 다운로드로 받는다).
    // 읽기는 따로 한 번 더 청한다: 쓰기를 막아 둔 브라우저는 쓰기 청을 묻지도 않고 바로 거절하는데, 그때 함께 뜬 읽기 물음은
    // 아직 답을 기다리는 중이다. 읽기 상태만 보고 끝내면 사용자가 답하기도 전에 "허용하지 않았다"가 된다 (2026-12-01 검토에서 찾음)
    if (!writable && !(await allowed("read"))) return { denied: true };
    // 폴더가 아직 있는지 본다 (지웠거나 이름을 바꿨으면 여기서 실패한다)
    await handle.keys().next();
    return { dir: handle, writable };
  } catch (err) {
    return err?.name === "NotAllowedError" || err?.name === "SecurityError" ? { denied: true } : { gone: true };
  }
}
