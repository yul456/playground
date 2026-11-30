// 폴더를 고르고, 결과를 저장할 폴더를 묻는 일 (여러 메뉴가 같은 규칙으로 쓴다. 2026-11-30 사용자 요청으로 맞췄다).
// - 폴더는 보기·수정을 함께 허락받는다. 쓰기를 막아 둔 브라우저(회사 PC 정책 등)면 다음부터 읽기로만 고르고, 결과는 다운로드로 받는다.
// - 파일을 직접 고른 뒤에는 그 폴더에 쓸 권한이 없어 저장할 폴더를 한 번 묻는다. 쓰기가 막힌 것을 이미 알면 묻지 않고 바로 다운로드로 받는다.
// 쓰기가 막혔는지(blocked)는 메뉴가 기억해 두고 넘긴다 (화면을 다시 그리는 데도 쓰여서 메뉴의 상태로 둔다)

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
