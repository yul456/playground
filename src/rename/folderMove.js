// 폴더 이름 바꾸기 (2026-12-01, 내가 낸 개선 후보를 사용자가 골랐다).
// 크롬은 진짜 폴더의 이름을 직접 바꾸지 못한다: 폴더 핸들에는 move()가 없다 (크롬 158, local-tests/rename/probe-dir-move.mjs로 확인).
// 그래서 새 이름의 폴더를 만들어 안의 파일을 하나씩 옮기고(파일의 move는 폴더를 넘어서도 된다), 비워진 옛 폴더를 지운다.
// 파일은 옮기기만 하고 지우지 않는다. 폴더는 비어 있을 때만 지운다(안의 것까지 한꺼번에 지우는 방식을 쓰지 않는다).
// 이름은 다 바뀌거나 그대로이거나 둘 중 하나가 되게 한다: 옮기지 못한 파일이 있거나 옛 폴더를 지우지 못하면
// (브라우저가 보여 주지 않아 옮기지 못한 파일이 남은 경우: 바로 가기 .lnk·.url 등) 옮긴 것을 모두 도로 돌려놓는다.
// 그것마저 안 되면 파일이 두 폴더에 나뉘어 있다고 알린다(split).
// 화면 코드는 없다. File System Access API를 쓰므로 브라우저에서 돈다 (시험은 e2e.mjs가 OPFS 폴더로, real-folder.mjs가 진짜 폴더로 한다)
import { nameKey } from "./names.js";

const explain = (error) => ({ text: REASONS[error?.name] ?? error?.message ?? String(error), detail: `${error?.name ?? "Error"}: ${error?.message ?? ""}` });
const REASONS = {
  NoModificationAllowedError: "다른 프로그램이 그 폴더의 파일을 쓰고 있습니다.",
  InvalidStateError: "다른 프로그램이 그 폴더의 파일을 쓰고 있습니다.",
  NotAllowedError: "폴더에 쓸 권한이 없습니다.",
  SecurityError: "폴더에 쓸 권한이 없습니다.",
  NotFoundError: "폴더나 파일이 없어졌습니다.",
  AbortError: "브라우저나 보안 프로그램의 검사를 통과하지 못한 파일이 있습니다(실행 파일, 바로 가기 등).",
  TypeError: "브라우저가 받지 않는 이름입니다.",
};

// 그 폴더(parent)에 그 이름이 있는지: "folder" · "file" · null
async function kindIn(parent, name) {
  try {
    await parent.getDirectoryHandle(name);
    return "folder";
  } catch (error) {
    if (error.name === "TypeMismatchError") return "file";
    if (error.name !== "NotFoundError") throw error;
  }
  try {
    await parent.getFileHandle(name);
    return "file";
  } catch (error) {
    if (error.name === "NotFoundError" || error.name === "TypeMismatchError") return null;
    throw error;
  }
}

async function entriesOf(dir) {
  const entries = [];
  for await (const entry of dir.values()) entries.push(entry);
  return entries;
}

// from 폴더에서 브라우저가 보여 주는 것을 모두 to 폴더로 옮긴다 (안의 폴더는 to에 만들어 가며)
async function moveTree(from, to, stopped) {
  for (const entry of await entriesOf(from)) {
    if (stopped()) throw new DOMException("멈춤", "StopError");
    if (entry.kind === "file") await entry.move(to, entry.name);
    else await moveTree(entry, await to.getDirectoryHandle(entry.name, { create: true }), stopped);
  }
}

// 비어 있는 폴더(안에 빈 폴더만 있는 것 포함)를 지운다. 파일이 하나라도 남아 있으면 지우지 못하고 오류가 난다
async function removeEmpty(parent, name) {
  const dir = await parent.getDirectoryHandle(name);
  for (const entry of await entriesOf(dir)) {
    if (entry.kind === "file") throw new DOMException("파일이 남아 있음", "InvalidModificationError");
    await removeEmpty(dir, entry.name);
  }
  await parent.removeEntry(name);
}

// 옮기다 만 것을 되돌린다: to 폴더에 있는 것을 모두 from 폴더로 도로 옮기고 to를 지운다. 다 되돌렸으면 true.
// 옮긴 파일을 적어 두었다가 그것만 되돌리지 않고 to를 통째로 훑는다. 옮기기가 실패로 끝났어도 파일은 이미 옮겨져 있을 수 있어서다
// (브라우저가 옮긴 뒤에 하는 검사에서 막힌 경우). to는 이번에 새로 만든 폴더라 안에 든 것은 모두 from에서 온 것이다.
// from이나 그 안의 폴더는 지우다 만 것일 수 있어 없으면 다시 만든다
async function moveBack(parent, from, to) {
  try {
    await moveTree(await parent.getDirectoryHandle(to), await parent.getDirectoryHandle(from, { create: true }), () => false);
    await removeEmpty(parent, to);
    return true;
  } catch {
    return false;
  }
}

// 한 번 옮기기: parent 안의 from 폴더를 to라는 새 폴더로. to가 이미 있으면 안 된다 (부르는 쪽이 본다).
// 결과: { ok: true } · { ok: false, text, detail, split: 파일이 두 폴더에 나뉘어 남았는지 }. 오류를 던지지 않는다
async function moveOnce(parent, from, to, stopped) {
  let step = "open";
  try {
    const source = await parent.getDirectoryHandle(from);
    const target = await parent.getDirectoryHandle(to, { create: true });
    step = "move";
    await moveTree(source, target, stopped);
    // 옛 폴더를 지운다. 비어 있을 때만 지워진다: 브라우저가 보여 주지 않아 옮기지 못한 파일이 남았으면 여기서 막힌다
    step = "remove";
    await removeEmpty(parent, from);
    return { ok: true };
  } catch (error) {
    if (step === "open") return { ok: false, ...explain(error) };
    let reason = explain(error);
    if (error?.name === "StopError") reason = { text: "멈췄습니다.", detail: "" };
    else if (step === "remove" && error?.name === "InvalidModificationError") {
      reason = { text: "이 폴더에는 브라우저가 옮기지 못하는 파일(바로 가기 등)이 들어 있어 이름을 바꿀 수 없습니다.", detail: reason.detail };
    }
    if (await moveBack(parent, from, to)) return { ok: false, ...reason };
    return { ok: false, ...reason, split: true, text: `${reason.text} 파일이 "${from}"과(와) "${to}" 두 폴더에 나뉘어 있습니다.` };
  }
}

// parent 폴더 안의 from 폴더 이름을 to로 바꾼다.
// 결과: { ok: true } · { ok: false, text, detail, split?: 파일이 두 폴더에 나뉘어 남았다(폴더를 다시 읽어야 한다) }
// 대소문자만 바꾸는 것(윈도우·맥에서는 같은 폴더가 나온다)은 임시 이름을 거쳐 두 번 옮긴다
export async function renameFolder(parent, from, to, { stopped = () => false } = {}) {
  try {
    if (from === to) return { ok: true };
    if (nameKey(from) === nameKey(to)) {
      let temp = "";
      for (let n = 1; ; n++) {
        temp = `rename-tmp-${n}`;
        if (!(await kindIn(parent, temp))) break;
      }
      const first = await moveOnce(parent, from, temp, stopped);
      if (!first.ok) return first;
      const second = await moveOnce(parent, temp, to, stopped);
      if (second.ok || second.split) return second;
      // 새 이름으로 가지 못했으면 원래 이름으로 돌려놓는다. 그것도 안 되면 지금 이름(임시 이름)을 알린다
      const back = await moveOnce(parent, temp, from, () => false);
      return back.ok ? second : { ...second, split: true, text: `${second.text} 지금 폴더 이름이 "${temp}"입니다.` };
    }
    const taken = await kindIn(parent, to);
    if (taken) return { ok: false, text: taken === "folder" ? "같은 이름의 폴더가 이미 있습니다." : "같은 이름의 파일이 있습니다.", detail: "" };
    return await moveOnce(parent, from, to, stopped);
  } catch (error) {
    return { ok: false, ...explain(error) };
  }
}

// 폴더 이름을 바꿀 수 없으면 까닭을 돌려준다 (바꿀 수 있으면 null).
// folders: 읽은 폴더들 [{ path, others }], index: 바꿀 폴더, name: 새 이름, names: 폴더마다의 새 이름 { [index]: 이름 }(자기 것 포함),
// fileNames(parentIndex): 그 위 폴더 바로 안의 파일 이름들, problem(name): 이름 자체의 문제(names.js nameProblem)
export function folderProblem(folders, index, name, names, fileNames, problem) {
  const folder = folders[index];
  if (!folder.path.length) return "고른 폴더 자체의 이름은 바꿀 수 없습니다";
  const bad = problem(name);
  if (bad) return bad;
  const current = folder.path.at(-1);
  const parentPath = folder.path.slice(0, -1).join("/");
  const parent = folders.findIndex((each) => each.path.join("/") === parentPath);
  const key = nameKey(name);
  // 그 위 폴더에 있는 다른 이름들: 다른 폴더·숨김 파일(others), 파일, 그리고 같은 위 폴더의 다른 폴더가 받을 새 이름
  const taken = new Set();
  for (const other of folders[parent]?.others ?? []) if (other !== current) taken.add(nameKey(other));
  for (const file of fileNames(parent)) taken.add(nameKey(file));
  folders.forEach((each, k) => {
    if (k === index || each.path.length !== folder.path.length || each.path.slice(0, -1).join("/") !== parentPath) return;
    if (names[k] !== undefined) taken.add(nameKey(names[k]));
  });
  return taken.has(key) ? "그 폴더에 같은 이름이 이미 있습니다" : null;
}
