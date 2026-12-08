import { useEffect, useMemo, useRef, useState } from "react";
import { download } from "../shared/download.js";
import { compareNames, comparePaths, isHeldFolder, isSkippedFolder, partRange } from "../shared/fileNames.js";
import { fileSize, number } from "../shared/format.js";
import { JPG_QUALITIES } from "../shared/jpgQuality.js";
import { explainSaveError, saveToFolder } from "../shared/saveToFolder.js";
import { HUB_URL } from "../shared/site.js";
import { jpegQualityText, jpegQualityTitle } from "../shared/jpegQuality.js";
import { useJpegQualities } from "../shared/useJpegQualities.js";
import { cropFile } from "./cropJobs.js";
import Editor from "./Editor.jsx";
import { imageSize } from "./imageMeta.js";
import {
  clampCrop,
  cleanName,
  croppedSize,
  DEFAULT_FOLDER,
  freeName,
  IMAGE_NAME,
  isZero,
  outputType,
  planSaves,
  readSettings,
  rememberSize,
  SIDES,
  sizeKey,
  STORAGE_KEY,
  KEEP_FOLDER,
  TRASH_FOLDER,
  WEBP_QUALITIES,
  ZERO,
} from "./rules.js";
import { borderState, fitAt, trimBorders, trimMargins } from "./regions.js";
import Thumb from "./Thumb.jsx";
import {
  WRITE_BLOCKED_NOTE,
  askToWrite,
  canPickFolder,
  canWriteNow,
  pickFolder as chooseFolder,
  pickSaveFolder,
  reopenFolder,
} from "../shared/folderAccess.js";
import { dropTarget } from "../shared/dropItems.js";
import { useFileDrop } from "../shared/useFileDrop.js";
import { forgetFolder, recallFolder, rememberFolder } from "../shared/lastFolder.js";
import { fileIn, viewFile } from "../shared/viewFile.js";

const SIDE_LABELS = { top: "위", bottom: "아래", left: "왼쪽", right: "오른쪽" };
// 크기마다의 자를 곳이 어디서 왔는지 (고르는 칸 아래에 알린다)
const ORIGIN_TEXT = {
  remembered: "지난번에 이 크기 사진에 쓴 값입니다.",
};
// 이보다 화소가 많은 사진은 끌 때 직선 경계에 붙이지 않는다 (화소를 미리 읽어 두면 메모리를 4바이트씩 쓴다)
const SNAP_PIXELS = 40_000_000;

const reader = (blob) => async (start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer());
const isImage = (name) => IMAGE_NAME.test(name) && !name.startsWith(".");

function loadSettings() {
  try {
    return readSettings(JSON.parse(localStorage.getItem(STORAGE_KEY)));
  } catch {
    // 저장소를 못 쓰는 환경(사생활 보호 모드 등)이면 기본값으로 시작한다
    return readSettings(null);
  }
}

let seq = 1;
// 사진 하나: { id, name, type, size: { width, height }(보이는 크기), bytes, error, own: 이 사진만의 자를 곳(없으면 같은 크기의 값),
//   ownMore: 이 사진만의 더 자를 곳들(own일 때만 쓴다), checked, load(),
//   remove: 지우기로 표시함(저장할 때 "지운 사진" 폴더로 옮긴다), moved: 저장하며 원본을 옮겼다(다시 저장하지 않는다) }
function newPhoto({ name, handle = null, file = null, dir = null, path = [] }) {
  const photo = { id: `p${seq++}`, name, type: file?.type ?? "", size: null, bytes: file?.size ?? 0, error: "", own: null, ownMore: [], checked: true, remove: false, moved: false };
  // 안의 폴더까지 읽었을 때: 든 폴더와 그 경로. 목록에는 "폴더/이름"으로 보인다
  photo.dir = dir;
  photo.path = path;
  photo.label = path.length ? `${path.join("/")}/${name}` : name;
  photo.load = () => (file ? Promise.resolve(file) : handle.getFile());
  photo.handle = handle;
  return photo;
}

// 머리에서 크기를 읽지 못하는 형식(WebP 등)은 열어서 본다
async function sizeOf(file) {
  const size = await imageSize(reader(file)).catch(() => null);
  if (size) return size;
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const found = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return found;
}

// 그림의 화소 { width, height, data } (끌 때 직선 경계에 붙이기, 누른 곳에 맞추기, 여백 자르기에 쓴다)
function pixelsFrom(bitmap) {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  return { width: bitmap.width, height: bitmap.height, data: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data };
}

async function pixelsOf(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    return pixelsFrom(bitmap);
  } finally {
    bitmap.close();
  }
}

// 되돌리기에 남길 고친 기록의 수와, 이 시간(ms) 안에 이어서 누른 화살표 키·숫자 칸 고치기는 한 번으로 친다
const HISTORY = 100;
const HISTORY_GAP = 700;

// 원본에서 옮길 이름: 그 폴더(dir)에 없는 이름 (소문자 taken을 함께 고친다)
function moveName(name, taken) {
  const ext = /\.[^.]+$/.exec(name)?.[0] ?? "";
  const picked = freeName(name.slice(0, name.length - ext.length), ext, taken);
  taken.add(picked.toLowerCase());
  return picked;
}

// 그 폴더에 있는 이름들 (소문자)
async function namesIn(dir) {
  const names = new Set();
  for await (const entry of dir.values()) names.add(entry.name.toLowerCase());
  return names;
}

// 폴더 안의 파일들 { name, handle, dir: 든 폴더, path: 고른 폴더부터의 폴더 이름들 }.
// deep이면 안의 폴더까지 읽는다(2026-12-01). 숨김·시스템 폴더, 원본을 옮겨 둔 폴더("원본"·"지운 사진"), 자른 사진을 저장하는 폴더(skip)는 읽지 않는다
async function entriesOf(dir, deep = false, skip = "") {
  const entries = [];
  async function walk(folder, path) {
    const subs = [];
    for await (const entry of folder.values()) {
      if (entry.kind === "file") entries.push({ name: entry.name, handle: entry, dir: folder, path });
      else if (deep && !isSkippedFolder(entry.name) && !isHeldFolder(entry.name) && entry.name !== skip) subs.push(entry);
    }
    subs.sort((a, b) => compareNames(a.name, b.name));
    for (const sub of subs) await walk(sub, [...path, sub.name]);
  }
  await walk(dir, []);
  return entries;
}

// list를 limit개씩 함께 돌린다
async function eachLimit(list, limit, work) {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (next < list.length) {
      const i = next++;
      await work(list[i], i);
    }
  });
  await Promise.all(runners);
}

// 이 브라우저가 WebP를 만들 수 있는지: 1×1 그림을 WebP로 달라고 해 본다 (만들지 못하는 브라우저는 PNG를 준다)
async function canMakeWebp() {
  try {
    const canvas = new OffscreenCanvas(1, 1);
    canvas.getContext("2d");
    return (await canvas.convertToBlob({ type: "image/webp" })).type === "image/webp";
  } catch {
    return false;
  }
}

export default function App() {
  const [settings, setSettings] = useState(loadSettings);
  // 고른 것: { kind: folder(폴더를 골라 그 폴더에 저장할 수 있다. writable이 아니면 다운로드) · files(고른 사진, 저장할 때 폴더를 묻는다), name, dir, writable, startIn }
  // 끌어다 놓은 폴더는 읽을 수만 있어 writable이 "ask"다: 저장하기를 누를 때 그 폴더에 저장해도 되는지 브라우저가 묻는다
  const [source, setSource] = useState(null);
  // 지난번에 고른 폴더 (shared/lastFolder.js). 있으면 "다시 열기" 단추를 보인다
  const [lastDir, setLastDir] = useState(null);
  // 쓰기를 막아 둔 브라우저인지 (알게 되면 폴더는 읽기로만 열고 결과는 다운로드로 받는다. shared/folderAccess.js)
  const [writeBlocked, setWriteBlocked] = useState(false);
  const [photos, setPhotos] = useState([]);
  // 크기마다의 자를 곳과 그 값이 어디서 왔는지
  const [crops, setCrops] = useState({});
  const [origins, setOrigins] = useState({});
  // 한 사진에서 여러 곳을 자를 때(2026-12-01): 크기마다의 더 자를 곳들 { [크기]: [자를 곳 …] }. 첫 곳은 crops에 있다.
  // 다음에 열 때 기억하는 것은 첫 곳뿐이다. region: 지금 고치는 곳 (0이 첫 곳)
  const [more, setMore] = useState({});
  const [region, setRegion] = useState(0);
  const [currentId, setCurrentId] = useState(null);
  const [active, setActive] = useState("top");
  const [bitmap, setBitmap] = useState(null);
  // 고치고 있는 사진의 화소 (끌 때 직선 경계에 붙인다. 아주 큰 사진은 null)
  const [pixels, setPixels] = useState(null);
  const [status, setStatus] = useState("idle"); // idle · reading · ready · saving · done
  const [progress, setProgress] = useState(null);
  const [results, setResults] = useState({});
  // 방금 저장하며 옮긴 원본들 (2026-12-01. "방금 저장한 것 되돌리기"가 쓴다):
  // [{ photoId, handle: 옮긴 원본, dir: 원래 폴더, name: 원래 이름, made: 원본 자리에 저장한 조각 이름들 }]
  const [lastMoves, setLastMoves] = useState(null);
  const [notice, setNotice] = useState("");
  // 모든 사진에서 남은 테두리 빼기 (2026-12-08): 하는 중이면 { done, total }, 끝난 뒤 알림
  const [trimming, setTrimming] = useState(null);
  const [trimNote, setTrimNote] = useState("");
  const [editorNote, setEditorNote] = useState("");
  const runRef = useRef(0);
  // 되돌리기: [{ photoId, key, own, set: 그 사진의 자를 곳들, region: 고치던 곳 }] (고치기 전의 값). 마지막으로 남긴 때
  const historyRef = useRef([]);
  const recordedRef = useRef(0);
  const lastKindRef = useRef("");
  const [historyCount, setHistoryCount] = useState(0);
  // 고치고 있는 사진의 화소 { id, image } (누를 때마다 다시 읽지 않게)
  const pixelsRef = useRef(null);
  const currentRef = useRef(null);
  const changeCropRef = useRef(null);
  const editKeyRef = useRef(null);
  const arrowKeyRef = useRef(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const stopRef = useRef(false);
  const savingRef = useRef(null);
  const folderInput = useRef(null);
  const fileInput = useRef(null);
  const busy = status === "reading" || status === "saving" || Boolean(trimming);
  // 칸에는 친 그대로 두고(빈칸·지우기를 칠 수 있게), 쓸 때 파일 이름에 못 쓰는 글자를 뺀다
  const folderName = cleanName(settings.folderName) || DEFAULT_FOLDER;
  const suffix = cleanName(settings.suffix);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // 저장 실패는 무시한다. 화면에서는 계속 쓸 수 있다
    }
  }, [settings]);

  useEffect(() => {
    recallFolder("crop").then(setLastDir);
  }, []);

  // 이 브라우저가 WebP를 만들 수 있는지 한 번 알아본다. 사파리처럼 만들지 못하는 브라우저는 WebP를 달라고 해도 PNG를 줘서,
  // 그때는 WebP를 전처럼 PNG로 저장한다 (rules.js의 outputType. 2026-12-01 검토에서 찾음: 알아보지 않으면 "만들지 못함"으로 끝났다)
  const [canWebp, setCanWebp] = useState(true);
  useEffect(() => {
    canMakeWebp().then(setCanWebp);
  }, []);

  // 고른(끌어다 놓은) 폴더를 다음에 다시 열 수 있게 기억한다
  function remember(dir) {
    rememberFolder("crop", dir);
    setLastDir(dir);
  }

  // 저장하는 동안 탭을 닫거나 새로 고치려 하면 브라우저가 한 번 묻게 한다
  useEffect(() => {
    if (status !== "saving") return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status]);

  const current = photos.find((p) => p.id === currentId) ?? null;
  currentRef.current = current;
  const keyOf = (photo) => sizeKey(photo.size.width, photo.size.height);
  // 그 사진만의 자를 곳을 쓰는지: "같은 크기 사진은 함께 자르기"를 껐거나(2026-12-01부터 처음 값), 이 사진만 따로 자르기로 했을 때
  const together = settings.together;
  const isOwn = (photo) => Boolean(photo?.own) || !together;
  // 원본 자리에 같은 이름으로 저장하는 것은 폴더를 골랐을 때만 된다 (고른 사진은 그 폴더에 쓸 권한이 없다). 아니면 새 폴더 방식으로
  const saveMode = settings.saveMode === "replace" && source?.kind !== "folder" ? "folder" : settings.saveMode;
  const cropOf = (photo) => (photo?.size ? clampCrop((isOwn(photo) ? photo.own : crops[keyOf(photo)]) ?? ZERO, photo.size.width, photo.size.height) : ZERO);
  // 그 사진에서 더 자를 곳들 (첫 곳 다음부터). 그 사진만의 것을 쓰면 그 사진의 것, 아니면 같은 크기의 것
  const moreOf = (photo) => (photo?.size ? ((isOwn(photo) ? photo.ownMore : more[keyOf(photo)]) ?? []).map((crop) => clampCrop(crop, photo.size.width, photo.size.height)) : []);
  // 그 사진의 자를 곳 모두 (첫 곳이 맨 앞)
  const regionsOf = (photo) => [cropOf(photo), ...moreOf(photo)];
  // 자르지 않는 곳(네 쪽 모두 0)을 뺀, 실제로 자를 곳들
  const cutsOf = (photo) => regionsOf(photo).filter((crop) => !isZero(crop));

  // 지금 고치는 곳 (곳을 뺀 뒤에도 범위 안에 있게)
  const regionAt = current?.size ? Math.min(region, regionsOf(current).length - 1) : 0;
  // 다른 사진을 고치러 간다 (첫 곳부터)
  const show = (id) => {
    setCurrentId(id);
    setRegion(0);
  };

  // 고치고 있는 사진을 연다 (화면에 보일 색으로). 끌 때 직선 경계에 붙이려고 화소도 읽어 둔다
  useEffect(() => {
    setEditorNote("");
    setPixels(null);
    if (!current?.size) {
      setBitmap(null);
      return undefined;
    }
    let alive = true;
    const photo = current;
    photo
      .load()
      .then((file) => createImageBitmap(file, { imageOrientation: "from-image" }))
      .then((made) => {
        if (!alive) {
          made.close();
          return;
        }
        setBitmap((old) => {
          old?.close();
          return made;
        });
        if (made.width * made.height <= SNAP_PIXELS) {
          const image = pixelsFrom(made);
          pixelsRef.current = { id: photo.id, image };
          setPixels(image);
        }
      })
      .catch(() => alive && setEditorNote("이 사진을 열지 못했습니다."));
    return () => {
      alive = false;
    };
  }, [currentId, current?.size]);

  async function open(entries, from) {
    const run = ++runRef.current;
    const list = entries
      .filter((entry) => isImage(entry.name))
      .sort((a, b) => comparePaths(a.path ?? [], b.path ?? []) || compareNames(a.name, b.name))
      .map(newPhoto);
    setSource(from);
    setLastMoves(null);
    setPhotos(list);
    setCurrentId(list[0]?.id ?? null);
    setResults({});
    setCrops({});
    setOrigins({});
    setMore({});
    setRegion(0);
    setActive("top");
    historyRef.current = [];
    setHistoryCount(0);
    pixelsRef.current = null;
    setNotice(list.length ? "" : "자를 수 있는 그림 파일(PNG·JPG·WebP·GIF·BMP·AVIF)이 없습니다.");
    if (!list.length) {
      setStatus("idle");
      return;
    }
    setStatus("reading");
    setProgress({ done: 0, total: list.length });
    const measured = [...list];
    let done = 0;
    await eachLimit(list, 4, async (photo, i) => {
      try {
        const file = await photo.load();
        measured[i] = { ...photo, size: await sizeOf(file), type: file.type || photo.type, bytes: file.size };
      } catch {
        measured[i] = { ...photo, error: "열지 못했습니다", checked: false };
      }
      done++;
      if (run === runRef.current) setProgress({ done, total: list.length });
    });
    if (run !== runRef.current) return;
    setPhotos(measured);
    // 크기마다 자를 곳: 지난번에 그 크기에 쓴 값, 없으면 자르지 않음
    const nextCrops = {};
    const nextOrigins = {};
    for (const photo of measured) {
      if (!photo.size) continue;
      const key = keyOf(photo);
      if (key in nextCrops) continue;
      const remembered = settingsRef.current.sizes[key];
      nextCrops[key] = remembered ? clampCrop(remembered, photo.size.width, photo.size.height) : { ...ZERO };
      if (remembered) nextOrigins[key] = "remembered";
    }
    setCrops(nextCrops);
    setOrigins(nextOrigins);
    setProgress(null);
    setStatus("ready");
  }

  async function pickFolder() {
    setNotice("");
    if (!canPickFolder()) {
      folderInput.current.click();
      return;
    }
    const chosen = await chooseFolder({ id: "crop", startIn: "pictures", blocked: writeBlocked });
    if (chosen.cancelled) return; // 고르지 않고 닫음
    if (chosen.blocked) {
      setWriteBlocked(true);
      setNotice(WRITE_BLOCKED_NOTE);
      return;
    }
    if (chosen.error) {
      setNotice(`폴더를 열지 못했습니다. ${chosen.error.message}`);
      return;
    }
    const { dir } = chosen;
    // 쓰기가 막혀 읽기로만 연 폴더(writable false)는 저장할 때 다운로드로 받는다
    open(await entriesOf(dir, settingsRef.current.subfolders, folderName), { kind: "folder", name: dir.name, dir, writable: chosen.writable });
    remember(dir);
  }

  // 지난번에 고른 폴더를 다시 연다. 브라우저가 그 폴더를 써도 되는지 한 번 물을 수 있다
  async function reopenLast() {
    setNotice("");
    const opened = await reopenFolder(lastDir, { blocked: writeBlocked });
    if (opened.denied) {
      setNotice(`"${lastDir.name}" 폴더를 여는 것을 허용하지 않아 열지 못했습니다.`);
      return;
    }
    if (opened.gone) {
      setNotice(`"${lastDir.name}" 폴더를 찾지 못했습니다. 옮겼거나 이름을 바꿨으면 "폴더 고르기"로 다시 골라 주세요.`);
      forgetFolder("crop");
      setLastDir(null);
      return;
    }
    try {
      open(await entriesOf(opened.dir, settingsRef.current.subfolders, folderName), { kind: "folder", name: opened.dir.name, dir: opened.dir, writable: opened.writable });
    } catch (err) {
      setNotice(`폴더를 읽지 못했습니다. ${err.message}`);
    }
  }

  async function pickFiles() {
    setNotice("");
    if (typeof window.showOpenFilePicker !== "function") {
      fileInput.current.click();
      return;
    }
    let handles;
    try {
      handles = await window.showOpenFilePicker({
        id: "crop-files",
        startIn: "pictures",
        multiple: true,
        types: [{ description: "그림", accept: { "image/*": [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".avif"] } }],
      });
    } catch (err) {
      if (err.name !== "AbortError") setNotice(`사진을 열지 못했습니다. ${err.message}`);
      return;
    }
    open(
      handles.map((handle) => ({ name: handle.name, handle })),
      { kind: "files", name: "고른 사진", startIn: handles[0] },
    );
  }

  // 폴더 고르기 창이 없는 브라우저: 고른 폴더 바로 안의 파일만 읽는다 (저장은 다운로드로)
  function onFolderInput(e) {
    const files = [...e.target.files].filter((file) => file.webkitRelativePath.split("/").length === 2);
    const name = e.target.files[0]?.webkitRelativePath.split("/")[0] ?? "고른 폴더";
    e.target.value = "";
    open(
      files.map((file) => ({ name: file.name, file })),
      { kind: "files", name },
    );
  }

  function onFileInput(e) {
    const files = [...e.target.files];
    e.target.value = "";
    if (files.length) open(files.map((file) => ({ name: file.name, file })), { kind: "files", name: "고른 사진" });
  }

  // 화면 어디에 끌어다 놓아도 받는다 (shared/dropItems.js·useFileDrop.js. 2026-12-01에 다른 메뉴와 맞췄다: 전에는 사진만 받았다).
  // 폴더 하나는 "폴더 고르기"와 같다. 놓은 폴더는 읽을 수만 있어서, 저장해도 되는지는 저장하기를 누를 때 묻는다.
  // 사진들은 "사진 고르기"와 같다. 크롬·엣지는 핸들을 함께 줘서 저장할 폴더를 묻는 창이 그 사진의 폴더에서 열린다.
  // 읽거나 저장하는 중에는 받지 않는다 (그때도 브라우저가 놓은 파일을 열어 화면을 떠나지는 않는다)
  async function onDropped(dataTransfer) {
    setNotice("");
    const dropped = await dropTarget(dataTransfer);
    if (!dropped) return;
    if (dropped.notice) {
      setNotice(dropped.notice);
      return;
    }
    if (dropped.files) {
      open(dropped.files, { kind: "files", name: "끌어다 놓은 사진", startIn: dropped.files.find((entry) => entry.handle)?.handle });
      return;
    }
    try {
      const writable = !writeBlocked && (await canWriteNow(dropped.dir));
      open(await entriesOf(dropped.dir, settingsRef.current.subfolders, folderName), { kind: "folder", name: dropped.dir.name, dir: dropped.dir, writable: writable || (writeBlocked ? false : "ask") });
      remember(dropped.dir);
    } catch (err) {
      setNotice(`폴더를 읽지 못했습니다. ${err.message}`);
    }
  }
  const dragging = useFileDrop(onDropped, busy);

  // 고치기 전의 값을 되돌리기에 남긴다. kind: drag(끌기 하나), key(화살표 키·숫자 칸. 잇달아 고친 것은 한 번으로), action(단추·누르기)
  function record(photo, kind) {
    const now = Date.now();
    const last = historyRef.current.at(-1);
    const own = isOwn(photo);
    const typing =
      kind === "key" && lastKindRef.current === "key" && last?.photoId === photo.id && last.own === own && last.region === regionAt && now - recordedRef.current < HISTORY_GAP;
    recordedRef.current = now;
    lastKindRef.current = kind;
    if (typing) return;
    historyRef.current.push({ photoId: photo.id, key: keyOf(photo), own, set: regionsOf(photo), region: regionAt });
    if (historyRef.current.length > HISTORY) historyRef.current.shift();
    setHistoryCount(historyRef.current.length);
  }

  // 그 사진(own이면 그 사진만, 아니면 같은 크기 모두)의 자를 곳들을 set으로 바꾼다. 첫 곳은 그 크기의 값으로 기억한다
  function applySet(photoId, key, own, set) {
    const [first, ...rest] = set;
    if (own) {
      setPhotos((list) => list.map((p) => (p.id === photoId ? { ...p, own: first, ownMore: rest } : p)));
      return;
    }
    setCrops((all) => ({ ...all, [key]: first }));
    setMore((all) => ({ ...all, [key]: rest }));
    setSettings((s) => ({ ...s, sizes: rememberSize(s.sizes, key, first) }));
  }

  function undo() {
    const entry = historyRef.current.pop();
    setHistoryCount(historyRef.current.length);
    recordedRef.current = 0;
    lastKindRef.current = "";
    if (!entry) return;
    // 모든 사진에서 남은 테두리 빼기는 사진마다의 전 값을 한꺼번에 돌려놓는다
    if (entry.batch) {
      const back = new Map(entry.batch.map((b) => [b.photoId, b]));
      setPhotos((list) => list.map((p) => (back.has(p.id) ? { ...p, own: back.get(p.id).own, ownMore: back.get(p.id).ownMore } : p)));
      setEditorNote(`${number(entry.batch.length)}장의 테두리 빼기를 되돌렸습니다.`);
      setTrimNote("");
      return;
    }
    applySet(entry.photoId, entry.key, entry.own, entry.set);
    setCurrentId(entry.photoId);
    setRegion(entry.region);
    setEditorNote("되돌렸습니다.");
  }

  // 지금 고치는 곳을 고친다. 이 사진만 따로 자르기로 했으면 그 사진만, 아니면 같은 크기 사진 모두에 (첫 곳은 그 크기의 값으로 기억한다).
  // kind: 되돌리기 단위 (record). live는 끄는 중이라 남기지 않는다(끌기를 시작할 때 남겼다)
  function changeCrop(next, kind = "action") {
    if (!current?.size) return;
    const set = regionsOf(current);
    const crop = clampCrop(next, current.size.width, current.size.height);
    if (SIDES.every((side) => crop[side] === set[regionAt][side])) return;
    if (kind !== "live") record(current, kind);
    set[regionAt] = crop;
    applySet(current.id, keyOf(current), isOwn(current), set);
    if (!isOwn(current) && regionAt === 0) setOrigins((all) => ({ ...all, [keyOf(current)]: "edited" }));
  }

  // 사진을 푸느라 기다린 뒤에 고칠 때(pickAt·trimEdges)는 그때의 것으로 고친다. 기다리기 전의 것으로 고치면,
  // 큰 사진을 푸는 동안 "한 곳 더"로 더한 곳이 사라진다 (2026-12-01 검토에서 찾음)
  changeCropRef.current = changeCrop;

  // "같은 크기 사진은 함께 자르기"를 켜고 끈다. 끌 때는 같은 크기에 정해 둔 곳을 사진마다 옮겨 두어, 화면에 보이던 자를 곳이 그대로 남는다.
  // 켤 때는 사진마다 정한 곳을 "이 사진만 따로"로 남긴다 (같은 크기로 묶으려면 그 사진에서 그 칸을 끈다)
  function setTogether(on) {
    if (!on) {
      setPhotos((list) =>
        list.map((p) => (p.own || !p.size ? p : { ...p, own: clampCrop(crops[keyOf(p)] ?? ZERO, p.size.width, p.size.height), ownMore: more[keyOf(p)] ?? [] })),
      );
    }
    changeSettings({ together: on });
  }

  function toggleOwn() {
    if (!current?.size) return;
    const own = current.own ? null : cropOf(current);
    const ownMore = current.own ? [] : moreOf(current);
    setPhotos((list) => list.map((p) => (p.id === current.id ? { ...p, own, ownMore } : p)));
  }

  // 이 사진에서 자를 곳을 하나 더 만든다 (2026-12-01. 사진 두 장이 붙은 그림처럼 한 사진에서 여러 곳을 잘라 따로 저장할 때).
  // 새 곳은 자르지 않음에서 시작한다: 사진을 눌러 맞추거나 줄을 끌어 정한다. 정하지 않은 곳은 저장하지 않는다
  function addRegion() {
    if (!current?.size) return;
    record(current, "action");
    const set = regionsOf(current);
    applySet(current.id, keyOf(current), isOwn(current), [...set, { ...ZERO }]);
    setRegion(set.length);
    setEditorNote(`${set.length + 1}번 곳을 더했습니다. 사진을 눌러 맞추거나 자를 줄을 끌어 정하세요.`);
  }

  // 앞 사진의 자를 곳을 이 사진에 그대로 쓴다 (2026-12-01. 사진마다 따로 자를 때 같은 곳을 자를 사진이 이어지면).
  // 여러 곳이면 모두 가져온다. 크기가 다르면 사진 안에 맞춘다
  function copyPrevious() {
    const prev = usable[index - 1];
    if (!current?.size || !prev?.size) return;
    const set = regionsOf(prev).map((crop) => clampCrop(crop, current.size.width, current.size.height));
    record(current, "action");
    applySet(current.id, keyOf(current), isOwn(current), set);
    setRegion(0);
    setEditorNote(`앞 사진(${prev.name})의 자를 곳을 가져왔습니다.${prev.size.width !== current.size.width || prev.size.height !== current.size.height ? " 크기가 달라 이 사진 안에 맞췄습니다." : ""}`);
  }

  // 지금 고치는 곳을 뺀다 (한 곳은 늘 남는다)
  function dropRegion() {
    if (!current?.size) return;
    const set = regionsOf(current);
    if (set.length < 2) return;
    record(current, "action");
    applySet(current.id, keyOf(current), isOwn(current), set.filter((_, k) => k !== regionAt));
    setRegion(Math.max(0, regionAt - 1));
    setEditorNote(`${regionAt + 1}번 곳을 뺐습니다.`);
  }

  // 고치고 있는 사진의 화소
  async function imageOf(photo) {
    if (pixelsRef.current?.id !== photo.id) pixelsRef.current = { id: photo.id, image: await pixelsOf(await photo.load()) };
    return pixelsRef.current.image;
  }

  // 사진을 눌렀다: 누른 곳을 둘러싼 직선 경계(테두리, 사진과 사진이 만나는 줄 등) 안쪽만 남긴다. Alt를 누른 채면 누른 선의 안쪽만 (regions.js의 fitAt).
  // 테두리 선이 바깥쪽이면 찾은 테두리 선의 바깥쪽 끝까지 넓힌다 (trimBorders, 2026-12-03 사용자 요청. Alt는 일부러 선 안쪽을 고르는 것이라 그대로)
  async function pickAt(x, y, inside) {
    const photo = current;
    if (!photo?.size) return;
    let found;
    let image;
    try {
      image = await imageOf(photo);
      found = fitAt(image, x, y, { inside });
    } catch {
      setEditorNote("사진을 읽지 못했습니다.");
      return;
    }
    if (currentRef.current?.id !== photo.id) return;
    if (!found) {
      setEditorNote("누른 곳을 둘러싼 직선 경계를 찾지 못했습니다. 자를 줄을 끌어 보세요.");
      return;
    }
    const { how, ...crop } = found;
    if (isZero(crop)) {
      setEditorNote("누른 곳은 사진 가장자리까지 이어져 있어 자를 곳이 없습니다. 테두리 안쪽을 눌러 보세요.");
      return;
    }
    const wider = how !== "inside" && settings.borderSide === "outer" ? trimBorders(image, crop, true) : null;
    changeCropRef.current(wider ?? crop);
    const what = { inside: "누른 선의 안쪽", area: "누른 곳과 그 안쪽", straight: "누른 곳을 둘러싼 직선 경계 안쪽" }[how];
    setEditorNote(`${wider ? "누른 곳을 둘러싼 테두리 선 바깥쪽" : what}에 맞췄습니다. 되돌리려면 Ctrl+Z(맥은 ⌘+Z).`);
  }

  // 테두리 선이 남은 변(통째로 남거나 걸친 변)을 선 안쪽으로 당긴다 (regions.js의 trimBorders, 2026-12-03 사용자 요청).
  // 바깥쪽 기준이면 선이 잘린 변을 선 바깥쪽으로 민다
  async function trimBorderLines() {
    const photo = current;
    if (!photo?.size) return;
    const image = await imageOf(photo).catch(() => null);
    if (!image || currentRef.current?.id !== photo.id) return;
    const outer = settings.borderSide === "outer";
    const found = trimBorders(image, crop, outer);
    if (!found) {
      setEditorNote(outer ? "잘린 테두리 선이 없습니다." : "남은 테두리 선이 없습니다.");
      return;
    }
    changeCropRef.current(found);
    setEditorNote(`${outer ? "잘린 테두리 선을 살려 선 바깥쪽" : "남은 테두리 선을 빼고 선 안쪽"}에 맞췄습니다. 되돌리려면 Ctrl+Z(맥은 ⌘+Z).`);
  }

  // 목록의 모든 사진에서 남은 테두리 선을 뺀다 (2026-12-08 사용자 요청: 전에 자른 사진 가운데 테두리가 애매하게 남은 것들을 버튼 하나로).
  // 사진마다 자를 곳(여러 곳이면 모두)에 "남은 테두리 빼기"와 같은 것(trimBorders, 안쪽 기준)을 쓴다. 바뀐 사진은 그 사진만 따로 자르기로 둔다
  // (같은 크기라도 남은 테두리는 사진마다 다르다). 저장은 하지 않는다. 되돌리기 한 단계로 모두 돌려놓는다.
  // 화소가 SNAP_PIXELS를 넘는 사진은 고치는 칸에서처럼 보지 않는다
  async function trimAllBorders() {
    const list = photos.filter((p) => p.size && !p.moved && !p.remove);
    if (!list.length) return;
    setTrimNote("");
    setTrimming({ done: 0, total: list.length });
    const changed = [];
    let big = 0;
    let failed = 0;
    for (const [n, photo] of list.entries()) {
      if (photo.size.width * photo.size.height > SNAP_PIXELS) big++;
      else {
        const image = await (pixelsRef.current?.id === photo.id ? Promise.resolve(pixelsRef.current.image) : photo.load().then(pixelsOf)).catch(() => null);
        if (!image) failed++;
        else {
          const set = regionsOf(photo);
          const next = set.map((crop) => trimBorders(image, crop) ?? crop);
          if (next.some((crop, k) => crop !== set[k])) changed.push({ photo, next });
        }
      }
      setTrimming({ done: n + 1, total: list.length });
    }
    setTrimming(null);
    if (changed.length) {
      historyRef.current.push({ batch: changed.map(({ photo }) => ({ photoId: photo.id, own: photo.own, ownMore: photo.ownMore })) });
      if (historyRef.current.length > HISTORY) historyRef.current.shift();
      setHistoryCount(historyRef.current.length);
      lastKindRef.current = "";
      const next = new Map(changed.map(({ photo, next }) => [photo.id, next]));
      setPhotos((all) => all.map((p) => (next.has(p.id) ? { ...p, own: next.get(p.id)[0], ownMore: next.get(p.id).slice(1) } : p)));
    }
    setTrimNote(
      [
        changed.length ? `${number(changed.length)}장에서 남은 테두리를 뺐습니다(되돌리려면 Ctrl+Z, 맥은 ⌘+Z).` : "테두리가 남은 사진이 없습니다.",
        big ? `너무 큰 사진 ${number(big)}장은 보지 않았습니다.` : "",
        failed ? `${number(failed)}장은 열지 못했습니다.` : "",
      ].filter(Boolean).join(" "),
    );
  }

  // 둘레의 바탕색 여백을 걷어 낸다
  async function trimEdges() {
    const photo = current;
    if (!photo?.size) return;
    const found = trimMargins(await imageOf(photo).catch(() => null) ?? { width: 0, height: 0, data: [] });
    if (currentRef.current?.id !== photo.id) return;
    if (!found) {
      setEditorNote("걷어 낼 바깥 여백이 없습니다.");
      return;
    }
    changeCropRef.current(found);
    setEditorNote("바깥 여백을 걷어 냈습니다.");
  }

  // 크기마다 묶은 목록 (처음 나온 차례). 열지 못한 사진은 맨 뒤에
  const groups = [];
  for (const photo of photos) {
    const key = photo.size ? keyOf(photo) : "error";
    let group = groups.find((g) => g.key === key);
    if (!group) {
      group = { key, size: photo.size, photos: [] };
      groups.push(group);
    }
    group.photos.push(photo);
  }
  groups.sort((a, b) => (a.key === "error") - (b.key === "error"));

  // 왼쪽 목록에 보이는 차례 (PageUp·PageDown, Delete 뒤 다음 사진, 앞 사진처럼이 따른다). 전에는 이름순이라 크기가 섞이면 목록에서 건너뛰었다 (2026-12-08)
  const usable = groups.filter((g) => g.key !== "error").flatMap((g) => g.photos);
  // JPG의 저장된 품질 (shared/jpegQuality.js). 원본 자리에 저장한 사진은 바뀐 파일을 다시 읽는다
  const qualityKey = (photo) => `${photo.id}${results[photo.id] ? "|saved" : ""}`;
  const qualities = useJpegQualities(
    photos.map((photo) => ({ key: qualityKey(photo), name: photo.name, load: photo.load })),
    settings.showJpgQuality,
  );
  const qualityOf = (photo) => {
    const info = qualities[qualityKey(photo)];
    return info ? (
      <span className="cr-quality" title={jpegQualityTitle(info)}>
        {jpegQualityText(info)}
      </span>
    ) : null;
  };
  const index = usable.findIndex((p) => p.id === currentId);
  const go = (step) => {
    const next = usable[index + step];
    if (next) show(next.id);
  };

  // 고치는 칸 어디에서든(숫자 칸 포함) PageUp·PageDown으로 앞뒤 사진으로 가고, Ctrl+Z(맥은 ⌘+Z)로 되돌린다
  function onEditKey(e) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
      e.preventDefault();
      undo();
      return;
    }
    // Delete: 지우기로 표시하고(이미 표시했으면 푼다) 다음 사진으로 간다. 숫자 칸에서는 글자를 지우는 키라 쓰지 않는다 (2026-12-01)
    if (e.key === "Delete" && !e.altKey && !e.ctrlKey && !e.metaKey && e.target.tagName !== "INPUT" && current && source?.kind === "folder" && !current.moved && status !== "saving") {
      e.preventDefault();
      const marking = !current.remove;
      setRemove(current.id, marking);
      setEditorNote(marking ? `${current.name}: 지우기로 했습니다(저장할 때 "${TRASH_FOLDER}" 폴더로 옮깁니다). 다시 Delete를 누르면 풉니다.` : `${current.name}: 지우기를 풀었습니다.`);
      if (marking) go(1);
      return;
    }
    if ((e.key !== "PageUp" && e.key !== "PageDown") || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    go(e.key === "PageUp" ? -1 : 1);
  }
  editKeyRef.current = onEditKey;

  // 사진을 연 뒤 고치는 칸을 한 번 누르지 않아도 단축키가 듣게 한다 (2026-12-02 사용자 요청).
  // 포커스가 고치는 칸 밖(버튼, 빈 곳 등)에 있으면 여기서 받는다. 글자를 넣는 칸과 고르는 칸은 그 칸의 키로 둔다
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || !currentRef.current?.size) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(".cr-edit-card")) return;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key.startsWith("Arrow")) arrowKeyRef.current?.(e);
      else editKeyRef.current?.(e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function setChecked(id, checked) {
    setPhotos((list) => list.map((p) => (p.id === id ? { ...p, checked } : p)));
  }

  // 지우기로 표시하거나 푼다 (2026-12-01 사용자 요청). 저장하기를 누를 때 그 폴더 안의 "지운 사진" 폴더로 옮긴다
  function setRemove(id, remove) {
    setPhotos((list) => list.map((p) => (p.id === id ? { ...p, remove } : p)));
    if (status === "done") {
      setResults({});
      setStatus("ready");
    }
  }

  const setResult = (id, result) => setResults((all) => ({ ...all, [id]: result }));

  async function save() {
    const chosen = photos.filter((p) => p.checked && p.size && !p.remove && !p.moved);
    const removing = source.kind === "folder" ? photos.filter((p) => p.remove && !p.moved) : [];
    if (!chosen.length && !removing.length) return;
    // 고른 사진의 폴더에는 쓸 권한이 없어 저장할 폴더를 한 번 묻는다. 그 폴더를 그대로 고르면 원본이 있는 곳이다.
    // 이 창은 버튼을 누른 바로 그때만 띄울 수 있어서 맨 먼저 한다
    // 쓰기를 막아 둔 브라우저면 묻지 않고 다운로드로 받는다 (shared/folderAccess.js)
    let base = source.kind === "folder" && source.writable === true ? source.dir : null;
    if (source.kind === "folder" && source.writable === "ask") {
      // 끌어다 놓은 폴더: 이 폴더에 저장해도 되는지 브라우저가 묻는다. 허락하지 않으면 다운로드로 받는다
      if (await askToWrite(source.dir)) {
        base = source.dir;
        setSource((s) => ({ ...s, writable: true }));
      }
    } else if (source.kind !== "folder") {
      const where = await pickSaveFolder({ id: "crop-save", startIn: source.startIn ?? "pictures", blocked: writeBlocked });
      if (where.cancelled) return; // 고르지 않고 닫음
      if (where.blocked) setWriteBlocked(true);
      base = where.dir ?? null;
    }
    stopRef.current = false;
    setStatus("saving");
    setResults({});
    setNotice("");
    // 사진이 든 폴더마다 따로 저장한다 (안의 폴더까지 읽었으면 사진마다 제 폴더에. 2026-12-01).
    // 폴더를 골랐으면 그 사진이 든 폴더(photo.dir), 사진을 골랐으면 물은 폴더(base)다. 쓸 수 없으면 dir이 null(다운로드)
    const sized = (photo, crop) => ({ crop, size: croppedSize(photo.size.width, photo.size.height, crop) });
    const replacing = saveMode === "replace" && Boolean(base);
    const dirOf = (photo) => (base ? (photo.dir ?? base) : null);
    const groupsByKey = new Map();
    const groupOf = (photo) => {
      const key = base ? (photo.path ?? []).join("/") : "";
      if (!groupsByKey.has(key)) groupsByKey.set(key, { key, dir: dirOf(photo), photos: [], removing: [], holders: {} });
      return groupsByKey.get(key);
    };
    for (const photo of chosen) groupOf(photo).photos.push(photo);
    for (const photo of removing) groupOf(photo).removing.push(photo);
    const groups = [...groupsByKey.values()];
    const movedIds = new Set();
    const undoMoves = [];
    // 그 폴더 안의 "원본"·"지운 사진" 폴더와 그 안의 이름들. 처음 쓸 때 만든다
    const holder = async (group, name) => {
      group.holders[name] ??= (async () => {
        const dir = await group.dir.getDirectoryHandle(name, { create: true });
        return { dir, taken: await namesIn(dir) };
      })();
      return group.holders[name];
    };
    const total = chosen.length;
    let k = 0;
    for (const group of groups) {
      if (stopRef.current) break;
      let out = group.dir;
      if (out && saveMode === "folder" && group.photos.length) {
        try {
          out = await group.dir.getDirectoryHandle(folderName, { create: true });
        } catch (err) {
          setNotice(`"${folderName}" 폴더를 만들지 못해 다운로드 폴더로 받습니다. ${explainSaveError(err).text}`);
          out = null;
        }
      }
      const existing = out ? await namesIn(out).catch(() => new Set()) : new Set();
      // 원본 자리에 저장할 때: 자를 사진과 지울 사진의 원본은 먼저 옮기므로 그 이름은 빈다
      const freed = new Set(replacing ? [...group.photos.filter((p) => cutsOf(p).length), ...group.removing].map((p) => p.name.toLowerCase()) : []);
      const plan = planSaves(
        group.photos.map((p) => ({ id: p.id, name: p.name, type: p.type, ...sized(p, cropOf(p)), more: moreOf(p).map((crop) => sized(p, crop)) })),
        { mode: saveMode, suffix, existing, webp: canWebp, format: settings.format, freed },
      );
      const byId = new Map(group.photos.map((p) => [p.id, p]));
      for (const item of plan) {
        if (stopRef.current) break;
        const photo = byId.get(item.id);
        setProgress({ done: k++, total, name: photo.label ?? photo.name });
        if (item.action === "skip") {
          setResult(item.id, { type: "skipped" });
          continue;
        }
        try {
          const file = await photo.load();
          // 저장할 조각들: 자를 곳이 여럿이면 곳마다 하나씩, 아니면 하나 (자르지 않으면 원본 그대로)
          const pieces = item.parts ?? [{ name: item.name, crop: item.action === "crop" ? item.crop : null, overwrite: item.overwrite }];
          // 먼저 모두 만든다. 원본 자리에 저장할 때는 원본을 옮긴 뒤에는 그 파일을 읽지 못한다
          const made = [];
          for (const piece of pieces) {
            if (!piece.crop) {
              made.push({ piece, blob: file, size: croppedSize(photo.size.width, photo.size.height, ZERO) });
              continue;
            }
            const type = outputType(photo.name, file.type, croppedSize(photo.size.width, photo.size.height, piece.crop), { webp: canWebp, format: settings.format });
            // 품질은 저장할 형식에 따라: JPG는 JPG 품질, WebP는 WebP 품질 (PNG는 쓰지 않는다)
            const cropped = await cropFile(file, piece.crop, type, type.mime === "image/webp" ? settings.webpQuality : settings.quality);
            if (cropped.error) throw new Error(cropped.error);
            made.push({ piece, blob: cropped.blob, size: { width: cropped.width, height: cropped.height }, tooBig: Boolean(type.tooBig) });
          }
          // 원본 자리에 저장: 원본을 "원본" 폴더로 옮겨 이름을 비운다. 옮기지 못하면 아무것도 저장하지 않는다
          let kept = null;
          if (replacing && item.action === "crop") {
            const keep = await holder(group, KEEP_FOLDER);
            const keptName = moveName(photo.name, keep.taken);
            try {
              await photo.handle.move(keep.dir, keptName);
            } catch (err) {
              throw new Error(`원본을 "${KEEP_FOLDER}" 폴더로 옮기지 못해 저장하지 않았습니다. ${explainSaveError(err).text}`);
            }
            kept = keptName;
            movedIds.add(photo.id);
          }
          const done = [];
          let stopped = false;
          for (const { piece, blob, size, tooBig } of made) {
            const one = { name: piece.name, ...size, bytes: blob.size, overwrite: piece.overwrite, saved: false, tooBig };
            if (out) {
              const saved = await saveToFolder(out, piece.name, blob, {
                stopped: () => stopRef.current,
                hold: (writable) => {
                  savingRef.current = writable;
                },
              });
              if (saved.cancelled) {
                stopped = true;
                break;
              }
              if (saved.ok) one.saved = true;
              else {
                download(blob, piece.name);
                one.reason = explainSaveError(saved.error);
              }
            } else download(blob, piece.name);
            done.push(one);
          }
          // 원본 자리에 하나도 저장하지 못했으면(다운로드로 받았거나 멈춤) 옮긴 원본을 제자리로 돌려놓는다
          if (kept && !done.some((one) => one.saved)) {
            const keep = await holder(group, KEEP_FOLDER);
            try {
              await photo.handle.move(group.dir, photo.name);
              keep.taken.delete(kept.toLowerCase());
              kept = null;
              movedIds.delete(photo.id);
            } catch {
              // 돌려놓지 못하면 원본은 "원본" 폴더에 남는다 (결과 줄에 그 이름이 보인다)
            }
          }
          if (stopped) {
            setResult(item.id, { type: "cancelled", kept });
            break;
          }
          // views: 폴더에 저장한 조각의 이름들 (결과 줄의 "보기"가 dir에서 연다)
          setResult(item.id, {
            type: done.every((one) => one.saved) ? "saved" : "download",
            name: partRange(done.map((one) => one.name)),
            width: done[0].width,
            height: done[0].height,
            bytes: done.reduce((sum, one) => sum + one.bytes, 0),
            pieces: done.length,
            copied: item.action === "copy",
            overwrite: done.some((one) => one.overwrite),
            reason: done.find((one) => one.reason)?.reason,
            views: done.filter((one) => one.saved).map((one) => one.name),
            dir: out,
            kept,
            tooBig: done.some((one) => one.tooBig),
          });
          // 원본 자리에 저장했으면 되돌릴 수 있게 적어 둔다: 저장한 조각을 지우고 원본을 제자리로
          if (kept) undoMoves.push({ photoId: photo.id, handle: photo.handle, dir: group.dir, name: photo.name, made: done.filter((one) => one.saved).map((one) => one.name) });
        } catch (err) {
          setResult(item.id, { type: "error", message: err.message });
        }
      }
      // 지우기로 표시한 사진: 그 폴더 안의 "지운 사진" 폴더로 옮긴다 (브라우저에서 지우면 휴지통을 거치지 않아 되돌릴 수 없다)
      for (const photo of group.removing) {
        if (stopRef.current) break;
        if (!group.dir || !photo.handle) {
          setResult(photo.id, { type: "error", message: "이 폴더에 쓸 수 없어 옮기지 못했습니다." });
          continue;
        }
        try {
          const trash = await holder(group, TRASH_FOLDER);
          const name = moveName(photo.name, trash.taken);
          await photo.handle.move(trash.dir, name);
          movedIds.add(photo.id);
          undoMoves.push({ photoId: photo.id, handle: photo.handle, dir: group.dir, name: photo.name, made: [] });
          setResult(photo.id, { type: "removed", name });
        } catch (err) {
          setResult(photo.id, { type: "error", message: `"${TRASH_FOLDER}" 폴더로 옮기지 못했습니다. ${explainSaveError(err).text}` });
        }
      }
    }
    // 원본을 옮긴 사진은 다시 저장하지 않는다 (그 핸들은 이제 옮긴 자리를 가리킨다)
    if (movedIds.size) setPhotos((list) => list.map((p) => (movedIds.has(p.id) ? { ...p, moved: true } : p)));
    setLastMoves(undoMoves.length ? undoMoves : null);
    // 저장에 쓴 크기마다의 자를 곳을 기억해 둔다. 다음에 같은 크기의 사진을 열면 처음부터 맞춰져 있다
    setSettings((s) => {
      let sizes = s.sizes;
      for (const [key, crop] of Object.entries(crops)) sizes = rememberSize(sizes, key, crop);
      return { ...s, sizes };
    });
    setProgress(null);
    setStatus("done");
  }

  // 방금 저장한 것 되돌리기: 원본 자리에 저장한 조각을 지우고, "원본"·"지운 사진" 폴더로 옮긴 원본을 제자리로 돌려놓는다.
  // 지우는 것은 이 화면이 방금 만든 파일뿐이다 (원본은 옮기기만 한다)
  async function undoSave() {
    const moves = lastMoves ?? [];
    if (!moves.length) return;
    setStatus("saving");
    const back = new Set();
    const failed = [];
    for (const move of moves) {
      try {
        for (const name of move.made) await move.dir.removeEntry(name).catch((err) => (err?.name === "NotFoundError" ? null : Promise.reject(err)));
        await move.handle.move(move.dir, move.name);
        back.add(move.photoId);
      } catch (err) {
        failed.push(`${move.name}: ${explainSaveError(err).text}`);
      }
    }
    setPhotos((list) => list.map((p) => (back.has(p.id) ? { ...p, moved: false } : p)));
    setResults((all) => Object.fromEntries(Object.entries(all).filter(([id]) => !back.has(id))));
    setLastMoves(failed.length ? moves.filter((move) => !back.has(move.photoId)) : null);
    setNotice(failed.length ? `되돌리지 못한 것: ${failed.join(" · ")}` : `${number(back.size)}장을 저장하기 전으로 되돌렸습니다.`);
    setStatus("done");
  }

  // 폴더를 다시 읽는다 (저장한 뒤 이어서 작업하거나, "안의 폴더도 읽기"를 바꿨을 때)
  async function rereadFolder(deep = settings.subfolders) {
    if (source?.kind !== "folder" || !source.dir) return;
    try {
      await open(await entriesOf(source.dir, deep, folderName), source);
    } catch (err) {
      setNotice(`폴더를 읽지 못했습니다. ${err.message}`);
    }
  }

  function stop() {
    stopRef.current = true;
    savingRef.current?.abort(new DOMException("멈춤", "AbortError")).catch(() => {});
  }

  // 저장한 그림을 새 탭에서 연다
  async function view(dir, name) {
    if (!(await viewFile(fileIn(dir, name)))) setNotice(`"${name}" 파일을 열지 못했습니다. 파일을 옮겼거나 브라우저가 새 탭을 막았습니다.`);
  }

  // 저장 방식을 바꾸면 지난 저장 결과는 지운다 (남겨 두면 다른 방식으로 저장한 결과처럼 보인다)
  function changeSettings(patch) {
    setSettings((s) => ({ ...s, ...patch }));
    if (status === "done") {
      setResults({});
      setStatus("ready");
    }
  }

  const chosen = photos.filter((p) => p.checked && p.size && !p.remove && !p.moved);
  // 지우기로 표시한 사진 (저장할 때 "지운 사진" 폴더로 옮긴다)
  const removeCount = source?.kind === "folder" ? photos.filter((p) => p.remove && !p.moved).length : 0;
  const cropCount = chosen.filter((p) => cutsOf(p).length).length;
  const plainCount = chosen.length - cropCount;
  // 여러 곳을 잘라 곳마다 따로 저장할 사진 수
  const manyCount = chosen.filter((p) => cutsOf(p).length > 1).length;
  // 품질을 고르는 형식(JPG·WebP)으로 저장할 사진이 있는지
  const lossy = new Set(chosen.flatMap((p) => cutsOf(p).map((cut) => outputType(p.name, p.type, croppedSize(p.size.width, p.size.height, cut), { webp: canWebp, format: settings.format }).mime)));
  const jpgOut = lossy.has("image/jpeg");
  const webpOut = lossy.has("image/webp");
  const all = Object.values(results);
  const savedCount = all.filter((r) => r.type === "saved").length;
  const downloadCount = all.filter((r) => r.type === "download").length;
  const failCount = all.filter((r) => r.type === "error").length;
  const removedCount = all.filter((r) => r.type === "removed").length;
  const keptCount = all.filter((r) => r.kept).length;
  // 고치고 있는 사진의 자를 곳들과 지금 고치는 곳
  const regions = current?.size ? regionsOf(current) : [ZERO];
  const crop = regions[regionAt] ?? ZERO;
  // 변마다 테두리 선과 어떻게 놓였는지 (화소를 읽은 사진만. 고칠 때마다 다시 잰다, 1080×2050 사진에서 5ms쯤)
  const borders = useMemo(
    () => (pixels && current?.size && pixels.width === current.size.width && pixels.height === current.size.height ? borderState(pixels, crop, settings.borderSide === "outer") : null),
    [pixels, crop, current?.size, settings.borderSide],
  );
  const borderSides = borders ? SIDES.filter((side) => borders[side]) : [];
  const leftover = borderSides.filter((side) => borders[side].fix !== undefined);
  const groupCount = current?.size ? usable.filter((p) => keyOf(p) === keyOf(current)).length : 0;
  const left = current?.size ? croppedSize(current.size.width, current.size.height, crop) : null;

  let saveWhere;
  if (saveMode === "replace") {
    saveWhere = `자른 사진을 "${source?.name}" 폴더의 원본 자리에 같은 이름으로 저장합니다. 원본은 그 안의 "${KEEP_FOLDER}" 폴더로 옮기고, 자르지 않은 사진은 그대로 둡니다.`;
  } else if (saveMode === "folder") {
    saveWhere =
      source?.kind === "folder"
        ? `"${source.name}" 폴더 안에 "${folderName}" 폴더를 만들어 같은 이름으로 저장합니다. 원본은 그대로 둡니다.`
        : `저장할 때 폴더를 묻고, 그 안에 "${folderName}" 폴더를 만들어 같은 이름으로 저장합니다.`;
  } else {
    const example = `이름${suffix}.png`;
    saveWhere =
      source?.kind === "folder"
        ? `원본 옆에 ${example}처럼 이름 뒤에 붙일 말을 붙여 저장합니다. 원본은 그대로 둡니다.`
        : `저장할 때 폴더를 묻고, 거기에 ${example}처럼 저장합니다. 원본이 있는 폴더를 고르면 원본 옆에 저장됩니다.`;
  }
  if (source?.kind === "folder" && source.writable === "ask") saveWhere += " 저장하기를 누르면 이 폴더에 저장해도 되는지 브라우저가 묻습니다. 허용하지 않으면 다운로드 폴더로 받습니다.";
  if (!canPickFolder()) saveWhere = "이 브라우저에서는 다운로드 폴더로 받습니다. 크롬·엣지에서는 고른 폴더에 바로 저장합니다.";
  else if (writeBlocked || (source?.kind === "folder" && !source.writable)) saveWhere = "이 브라우저는 폴더에 저장하지 못하게 되어 있어 다운로드 폴더로 받습니다.";

  let summary = "";
  if (status === "saving" && progress) summary = `${number(progress.done + 1)}/${number(progress.total)} · ${progress.name}`;
  else if (status === "done") {
    const parts = [];
    if (savedCount) parts.push(`${number(savedCount)}장을 저장했습니다`);
    if (downloadCount) parts.push(`${number(downloadCount)}장은 다운로드 폴더로 받았습니다`);
    if (failCount) parts.push(`${number(failCount)}장은 만들지 못했습니다`);
    if (keptCount) parts.push(`원본 ${number(keptCount)}장은 "${KEEP_FOLDER}" 폴더로 옮겼습니다`);
    if (removedCount) parts.push(`${number(removedCount)}장은 "${TRASH_FOLDER}" 폴더로 옮겼습니다`);
    summary = parts.length ? `${parts.join(". ")}.` : "저장한 사진이 없습니다.";
  } else if (chosen.length || removeCount) {
    if (!chosen.length) summary = "";
    else if (saveMode === "folder") summary = `${number(cropCount)}장을 잘라 저장합니다.${plainCount ? ` 자를 곳이 없는 ${number(plainCount)}장은 그대로 복사합니다.` : ""}`;
    else if (saveMode === "replace") summary = `${number(cropCount)}장을 잘라 같은 이름으로 바꿉니다.${plainCount ? ` 자를 곳이 없는 ${number(plainCount)}장은 그대로 둡니다.` : ""}`;
    else summary = `${number(cropCount)}장을 잘라 저장합니다.${plainCount ? ` 자를 곳이 없는 ${number(plainCount)}장은 건너뜁니다.` : ""}`;
    if (manyCount) summary += ` 여러 곳을 자르는 ${number(manyCount)}장은 곳마다 따로 저장합니다(이름_1, 이름_2 …).`;
    if (removeCount) summary += ` 지우기로 한 ${number(removeCount)}장은 "${TRASH_FOLDER}" 폴더로 옮깁니다.`;
    summary = summary.trim();
  }

  const resultText = (result) => {
    if (!result) return null;
    if (result.type === "saved" || result.type === "download") {
      const where = result.type === "saved" ? (result.copied ? "그대로 복사함" : "저장함") : "다운로드함";
      return (
        <span className={result.type === "saved" ? "cr-ok" : "cr-warn"} title={result.reason?.detail}>
          {where} · {result.name} · {result.pieces > 1 ? `${number(result.pieces)}곳` : `${number(result.width)}×${number(result.height)}`} · {fileSize(result.bytes)}
          {result.overwrite && " · 덮어씀"}
          {result.kept && ` · 원본은 ${KEEP_FOLDER}/${result.kept}`}
          {result.tooBig && " · JPG 한 장에 담기에 너무 커서 PNG로 저장"}
          {result.reason && ` · ${result.reason.text}`}
        </span>
      );
    }
    if (result.type === "removed") return <span className="cr-ok">{TRASH_FOLDER} 폴더로 옮김 · {result.name}</span>;
    if (result.type === "skipped") return <span className="cr-muted">{saveMode === "replace" ? "자를 곳이 없어 그대로 둠" : "자를 곳이 없어 건너뜀"}</span>;
    if (result.type === "cancelled") return <span className="cr-muted">멈춤{result.kept && ` · 원본은 ${KEEP_FOLDER}/${result.kept}`}</span>;
    return <span className="cr-error">만들지 못함: {result.message}</span>;
  };

  return (
    <main className={`container cr-page${dragging ? " dragging" : ""}`}>
      <a className="back-link" href={HUB_URL}>← Playground</a>
      <header>
        <h1>사진 자르기</h1>
        <p className="subtitle">
          사진 속 직선 경계(테두리, 화면 캡처의 위아래 띠 등)에 맞춰 위·아래·옆을 화소 단위로 정확히 잘라 냅니다. 한 장씩 고친 뒤 한
          번에 저장하고, 같은 크기의 사진을 한꺼번에 자를 수도 있습니다. 사진은 이 PC 밖으로 나가지 않고 브라우저 안에서만 처리합니다.
        </p>
      </header>

      <section className="card">
        <div className="cr-actions">
          <button type="button" onClick={pickFolder} disabled={busy}>
            {source?.kind === "folder" ? "다른 폴더 고르기" : "폴더 고르기"}
          </button>
          <button type="button" className="secondary" onClick={pickFiles} disabled={busy}>
            사진 고르기
          </button>
          {lastDir && !source && (
            <button type="button" className="secondary" onClick={reopenLast} disabled={busy} title="지난번에 고른 폴더를 다시 엽니다">
              "{lastDir.name}" 다시 열기
            </button>
          )}
          <input ref={folderInput} type="file" webkitdirectory="" multiple hidden onChange={onFolderInput} />
          <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={onFileInput} />
        </div>
        <label className="cr-check cr-together" title="고른 폴더 안의 폴더에 있는 사진까지 읽습니다. 자른 사진은 사진마다 그 사진이 든 폴더를 기준으로 저장합니다">
          <input
            type="checkbox"
            checked={settings.subfolders}
            disabled={busy}
            onChange={(e) => {
              const deep = e.target.checked;
              setSettings((s) => ({ ...s, subfolders: deep }));
              rereadFolder(deep);
            }}
          />
          안의 폴더도 읽기
        </label>
        <p className="cr-hint">
          사진이나 폴더 하나를 이 화면에 끌어다 놓아도 됩니다.{" "}
          {settings.subfolders
            ? `폴더는 안의 폴더까지 읽습니다("원본"·"지운 사진"·"${folderName}" 폴더는 빼고). 자른 사진은 사진마다 그 사진이 든 폴더를 기준으로 저장합니다.`
            : "폴더는 그 폴더 바로 안의 사진을 읽습니다(안의 폴더는 읽지 않습니다)."}
        </p>
        {notice && (
          <p className="cr-notice" role="alert">
            {notice}
          </p>
        )}
      </section>

      {status === "reading" && progress && (
        <section className="card cr-muted">
          사진을 읽는 중… {number(progress.done)}/{number(progress.total)}
        </section>
      )}

      {photos.length > 0 && status !== "reading" && (
        <div className="cr-work">
          <section className="card cr-list-card">
            <div className="cr-summary">
              <h2>{source?.name}</h2>
              <span>
                사진 {number(usable.length)}장 · 크기 {number(groups.filter((g) => g.key !== "error").length)}가지
              </span>
            </div>
            <label className="cr-check cr-together" title="켜면 같은 크기의 사진에 같은 자를 곳이 함께 적용됩니다. 끄면 사진마다 따로 정합니다">
              <input type="checkbox" checked={together} disabled={status === "saving"} onChange={(e) => setTogether(e.target.checked)} />
              같은 크기 사진은 함께 자르기
            </label>
            <div className="cr-trim-all">
              <button type="button" className="secondary" onClick={trimAllBorders} disabled={busy} title="모든 사진에서 가장자리에 남은 테두리 선을 찾아 그 선 안쪽으로 자를 곳을 정합니다. 저장은 저장하기로 합니다">
                {trimming ? `테두리 찾는 중… ${number(trimming.done)}/${number(trimming.total)}` : "모든 사진 남은 테두리 빼기"}
              </button>
              {trimNote && <span className="cr-muted">{trimNote}</span>}
            </div>
            <div className="cr-list">
              {groups.map((group) => {
                const groupCrop = group.size ? clampCrop(crops[group.key] ?? ZERO, group.size.width, group.size.height) : ZERO;
                const cut = SIDES.filter((side) => groupCrop[side]).map((side) => `${SIDE_LABELS[side]} ${number(groupCrop[side])}`);
                return (
                  <div key={group.key} className="cr-group">
                    <div className="cr-group-head">
                      <strong>{group.size ? `${number(group.size.width)}×${number(group.size.height)}` : "열지 못한 사진"}</strong>
                      <span>
                        {number(group.photos.length)}장{together && group.size && ` · ${cut.length ? `${cut.join(" · ")}px 자름` : "자를 곳 없음"}`}
                        {together && more[group.key]?.length > 0 && ` · 모두 ${number(more[group.key].length + 1)}곳`}
                      </span>
                    </div>
                    <ul>
                      {group.photos.map((photo) => {
                        const own = photo.own && photo.size ? clampCrop(photo.own, photo.size.width, photo.size.height) : null;
                        const ownCut = own ? SIDES.filter((side) => own[side]).map((side) => `${SIDE_LABELS[side]} ${number(own[side])}`).join(" · ") : "";
                        return (
                          <li
                            key={photo.id}
                            className={[photo.id === currentId && "on", (!photo.checked || photo.remove || photo.moved) && "off", photo.remove && "removing"].filter(Boolean).join(" ") || undefined}
                          >
                            <input
                              type="checkbox"
                              aria-label={`${photo.name} 저장하기`}
                              checked={photo.checked && !photo.remove && !photo.moved}
                              disabled={!photo.size || photo.remove || photo.moved || status === "saving"}
                              onChange={(e) => setChecked(photo.id, e.target.checked)}
                            />
                            <button type="button" className="cr-row" onClick={() => photo.size && show(photo.id)} disabled={!photo.size}>
                              {photo.size ? <Thumb load={photo.load} width={photo.size.width} height={photo.size.height} crop={cropOf(photo)} /> : <span className="cr-thumb-empty" />}
                              <span className="cr-row-text">
                                <span className="cr-name">{photo.label}</span>
                                {qualityOf(photo)}
                                {photo.error && <span className="cr-error">{photo.error}</span>}
                                {own && (together || ownCut || photo.ownMore?.length > 0) && (
                                  <span className="cr-own">
                                    {together ? "이 사진만: " : ""}
                                    {ownCut || "자르지 않음"}
                                    {photo.ownMore?.length > 0 && ` · 모두 ${number(photo.ownMore.length + 1)}곳`}
                                  </span>
                                )}
                                {photo.remove && !results[photo.id] && <span className="cr-warn">지우기로 함 · 저장할 때 {TRASH_FOLDER} 폴더로 옮깁니다</span>}
                                {resultText(results[photo.id])}
                              </span>
                            </button>
                            {source?.kind === "folder" && !photo.moved && (
                              <button
                                type="button"
                                className="cr-remove"
                                disabled={status === "saving"}
                                title={photo.remove ? "지우기를 취소합니다" : `저장할 때 이 사진을 "${TRASH_FOLDER}" 폴더로 옮깁니다`}
                                onClick={() => setRemove(photo.id, !photo.remove)}
                              >
                                {photo.remove ? "되살리기" : "지우기"}
                              </button>
                            )}
                            {results[photo.id]?.views?.map((name, k, list) => (
                              <button key={name} type="button" className="cr-view" title={`${name} 파일을 새 탭에서 엽니다`} onClick={() => view(results[photo.id].dir, name)}>
                                {list.length > 1 ? `보기 ${k + 1}` : "보기"}
                              </button>
                            ))}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          </section>

          {current?.size && (
            <section className="card cr-edit-card" onKeyDown={onEditKey}>
              <div className="cr-edit-head">
                <button type="button" className="secondary" onClick={() => go(-1)} disabled={index <= 0} aria-label="앞 사진">
                  ←
                </button>
                <strong className="cr-name">{current.label}</strong>
                {qualityOf(current)}
                <span className="cr-muted">
                  {number(index + 1)}/{number(usable.length)}
                </span>
                <button type="button" className="secondary" onClick={() => go(1)} disabled={index >= usable.length - 1} aria-label="다음 사진">
                  →
                </button>
              </div>
              <div className="cr-fields">
                {SIDES.map((side) => (
                  <label key={side} className={active === side ? "on" : undefined}>
                    {SIDE_LABELS[side]}
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={crop[side]}
                      onFocus={() => setActive(side)}
                      onChange={(e) => changeCrop({ ...crop, [side]: e.target.value }, "key")}
                    />
                  </label>
                ))}
                <span className="cr-muted">px</span>
              </div>
              <div className="cr-tools">
                {together && (
                  <label className="cr-check">
                    <input type="checkbox" checked={Boolean(current.own)} onChange={toggleOwn} />
                    이 사진만 따로 자르기
                  </label>
                )}
                <button type="button" className="secondary" onClick={trimEdges}>
                  여백 자르기
                </button>
                <button type="button" className="secondary" onClick={() => changeCrop(ZERO)}>
                  자르지 않기
                </button>
                <button type="button" className="secondary" onClick={undo} disabled={!historyCount}>
                  되돌리기
                </button>
                <button type="button" className="secondary" onClick={copyPrevious} disabled={index <= 0} title="바로 앞 사진의 자를 곳을 이 사진에 그대로 씁니다">
                  앞 사진처럼
                </button>
                {current.size.height > current.size.width * 1.5 && (
                  <label className="cr-check" title="긴 사진을 칸 폭에 맞춰 크게 보고, 칸 안에서 위아래로 스크롤합니다">
                    <input type="checkbox" checked={settings.fitWidth} onChange={(e) => setSettings((s) => ({ ...s, fitWidth: e.target.checked }))} />
                    폭에 맞춰 크게 보기
                  </label>
                )}
                <span className="cr-check" title="안쪽: 끌 때 테두리 선의 안쪽 경계에만 붙어 선이 잘려 나갑니다. 바깥쪽: 선의 바깥쪽 경계에도 붙고, 사진 아래 테두리 줄이 선이 다 남았는지 봅니다">
                  테두리 선
                  <label className="cr-check">
                    <input type="radio" name="borderSide" checked={settings.borderSide === "inner"} onChange={() => setSettings((s) => ({ ...s, borderSide: "inner" }))} />
                    안쪽
                  </label>
                  <label className="cr-check">
                    <input type="radio" name="borderSide" checked={settings.borderSide === "outer"} onChange={() => setSettings((s) => ({ ...s, borderSide: "outer" }))} />
                    바깥쪽
                  </label>
                </span>
                <label className="cr-check" title="JPG 사진마다 어느 품질로 저장됐는지 알아봐 이름 옆에 보입니다. 원본보다 높은 품질로 저장하면 용량만 커집니다">
                  <input type="checkbox" checked={settings.showJpgQuality} onChange={(e) => setSettings((s) => ({ ...s, showJpgQuality: e.target.checked }))} />
                  JPG 품질 보기
                </label>
              </div>
              <div className="cr-tools cr-regions">
                {regions.length > 1 &&
                  regions.map((_, k) => (
                    <button key={k} type="button" className={k === regionAt ? undefined : "secondary"} aria-pressed={k === regionAt} onClick={() => setRegion(k)}>
                      {k + 1}번 곳
                    </button>
                  ))}
                <button type="button" className="secondary" onClick={addRegion} title="이 사진에서 자를 곳을 하나 더 만듭니다. 곳마다 따로 저장합니다">
                  한 곳 더
                </button>
                {regions.length > 1 && (
                  <button type="button" className="secondary" onClick={dropRegion}>
                    이곳 빼기
                  </button>
                )}
              </div>
              {regions.length > 1 && (
                <p className="cr-hint">
                  자를 곳이 {number(regions.length)}곳입니다. 곳마다 이름_1, 이름_2 …로 따로 저장합니다. 아직 정하지 않은 곳(자르지 않는 곳)은
                  저장하지 않습니다.
                </p>
              )}
              <p className="cr-hint">
                {isOwn(current)
                  ? "이 사진에만 적용됩니다."
                  : `같은 크기 사진 ${number(groupCount)}장에 함께 적용됩니다.${origins[keyOf(current)] && ORIGIN_TEXT[origins[keyOf(current)]] ? ` ${ORIGIN_TEXT[origins[keyOf(current)]]}` : ""}`}
              </p>
              {editorNote && <p className="cr-notice">{editorNote}</p>}
              <Editor
                bitmap={bitmap}
                pixels={pixels}
                width={current.size.width}
                height={current.size.height}
                crop={crop}
                others={regions.map((each, k) => ({ crop: each, n: k + 1 })).filter((_, k) => k !== regionAt)}
                number={regions.length > 1 ? regionAt + 1 : null}
                fitWidth={settings.fitWidth && current.size.height > current.size.width * 1.5}
                onChange={changeCrop}
                onBegin={() => current && record(current, "drag")}
                active={active}
                onActive={setActive}
                onPick={pickAt}
                label={current.name}
                keyRef={arrowKeyRef}
                snapOuter={settings.borderSide === "outer"}
                warnSides={leftover}
              />
              {/* 사진 아래에 둔다: 위에 두면 테두리 줄이 생기고 없어질 때마다 사진이 위아래로 밀려 끄는 중에 줄이 마우스 밑에서 움직였다 */}
              {borderSides.length > 0 && (
                <div className="cr-borders">
                  <span className="cr-muted">테두리</span>
                  {borderSides.map((side) => {
                    const b = borders[side];
                    const outer = settings.borderSide === "outer";
                    const text =
                      b.state === "inside"
                        ? `선 안쪽${b.cut ? ` (선에서 ${number(b.cut)}줄 더 잘림)` : ""}`
                        : b.state === "outside"
                          ? `선 바깥쪽${b.extra ? ` (바탕 ${number(b.extra)}줄 더 남음)` : ""}`
                          : b.state === "left"
                            ? `선 ${number(b.rows)}줄 남음`
                            : b.state === "cut"
                              ? `선 ${number(b.rows)}줄 잘림`
                              : `선에 걸침 (${number(b.rows)}줄 ${outer ? "잘림" : "남음"})`;
                    const ok = b.fix === undefined;
                    return (
                      <span key={side} className={ok ? "cr-ok" : "cr-bad"}>
                        {SIDE_LABELS[side]} {ok ? "✓" : "!"} {text}
                      </span>
                    );
                  })}
                  <button type="button" className="secondary" onClick={trimBorderLines} disabled={!leftover.length} title={settings.borderSide === "outer" ? "테두리 선이 잘린 변을 그 선 바깥쪽으로 밉니다" : "테두리 선이 남은 변을 그 선 안쪽으로 당깁니다"}>
                    {settings.borderSide === "outer" ? "테두리 바깥에 맞추기" : "남은 테두리 빼기"}
                  </button>
                </div>
              )}
              <p className="cr-size">
                {number(current.size.width)}×{number(current.size.height)} → <strong>{number(left.width)}×{number(left.height)}px</strong>
              </p>
              <p className="cr-hint">
                사진을 누르면 누른 곳을 둘러싼 직선 경계(테두리, 사진과 사진이 만나는 줄 등) 안쪽만 남기고, 테두리와 그 흐린 가장자리는
                깔끔하게 잘라 냅니다. 테두리가 여러 겹이면 누른 곳에 따라 몇째 겹까지 남길지 정해집니다. 테두리 선을 Alt를 누른 채 누르면 그
                선의 안쪽만 남깁니다(사진이 테두리에 바로 붙어 있을 때). 자를 줄을 끌면 가까운 직선 경계에 붙습니다(초록색, Alt를 누르면 붙지
                않음). "테두리 선"이 안쪽이면 선의 안쪽 경계에만 붙어 선이 잘려 나가고, 바깥쪽이면 바깥쪽 경계에도 붙습니다. 자를 줄 가까이에
                테두리 선이 있으면 사진 아래에 변마다 고른 쪽에 맞았는지(✓) 아닌지(!) 적고, 맞지 않은 줄은 빨간색으로 보입니다. "남은 테두리
                빼기"(바깥쪽이면 "테두리 바깥에 맞추기")를 누르면 그 변들을 선 안쪽(바깥쪽)으로 옮깁니다.
              </p>
              <p className="cr-hint">
                자를 줄(밝은 곳의 테두리)을 끌어 옮기고, 네모 안을 끌면 크기 그대로 네모를 옮기고, 네모 밖에서 끌면 새로 그립니다(네모 안에서
                새로 그리려면 Shift를 누른 채 끕니다). 오른쪽 확대 칸은 사진 위에서는 마우스 밑을, 줄을
                끌거나 화살표 키·숫자 칸으로 고칠 때는 고른 줄(주황색) 근처를 화소째 보여 줍니다. 줄을 고른 뒤 화살표 키로 1px씩(Shift를
                누르면 10px) 옮깁니다(고른 줄이 못 가는 방향이면 위아래 키는 위 줄, 좌우 키는 오른쪽 줄). PageUp·PageDown으로 앞뒤 사진으로 갑니다.
              </p>
            </section>
          )}
        </div>
      )}

      {photos.length > 0 && status !== "reading" && (
        <section className="card">
          <h2>저장</h2>
          <fieldset className="cr-options" disabled={status === "saving"}>
            <legend>저장할 곳</legend>
            <label>
              <input type="radio" name="saveMode" checked={saveMode === "folder"} onChange={() => changeSettings({ saveMode: "folder" })} />새 폴더에 같은
              이름으로
              <input
                type="text"
                className="cr-text"
                aria-label="새 폴더 이름"
                value={settings.folderName}
                onChange={(e) => changeSettings({ folderName: e.target.value })}
              />
            </label>
            <label>
              <input type="radio" name="saveMode" checked={settings.saveMode === "beside"} onChange={() => changeSettings({ saveMode: "beside" })} />
              원본 옆에, 이름 뒤에
              <input
                type="text"
                className="cr-text"
                aria-label="이름 뒤에 붙일 말"
                value={settings.suffix}
                onChange={(e) => changeSettings({ suffix: e.target.value })}
              />
            </label>
            <label title={source?.kind === "folder" ? "원본은 그 폴더 안의 원본 폴더로 옮겨 둡니다" : "폴더를 골랐을 때만 고를 수 있습니다"}>
              <input
                type="radio"
                name="saveMode"
                checked={saveMode === "replace"}
                disabled={source?.kind !== "folder"}
                onChange={() => changeSettings({ saveMode: "replace" })}
              />
              원본 자리에 같은 이름으로
            </label>
          </fieldset>
          <fieldset className="cr-options" disabled={status === "saving"}>
            <legend>저장 형식</legend>
            <label>
              <input type="radio" name="format" checked={settings.format === "same"} onChange={() => changeSettings({ format: "same" })} />
              원본 형식 그대로
            </label>
            <label title="JPG·WebP도 다시 압축하지 않아 자른 화소가 그대로 남습니다. 용량은 커집니다">
              <input type="radio" name="format" checked={settings.format === "png"} onChange={() => changeSettings({ format: "png" })} />
              PNG로
            </label>
            <label title="PNG·WebP 등도 JPG로 저장합니다. 투명한 곳은 흰색이 되고 용량은 줄어듭니다">
              <input type="radio" name="format" checked={settings.format === "jpg"} onChange={() => changeSettings({ format: "jpg" })} />
              JPG로
            </label>
          </fieldset>
          {settings.format === "jpg" && (
            <p className="cr-hint">
              자른 사진을 모두 JPG로 저장합니다(품질은 아래에서 고릅니다). 투명한 곳은 흰색이 됩니다. JPG 한 장에 담지 못할 만큼 큰 사진은 PNG로 저장하고 그 줄에
              알립니다.{settings.saveMode === "folder" && " 자르지 않는 사진은 형식을 바꾸지 않고 그대로 복사합니다."}
            </p>
          )}
          {settings.format === "png" && (
            <p className="cr-hint">
              자른 사진을 모두 PNG로 저장합니다. JPG·WebP도 다시 압축하지 않아 자른 화소가 그대로 남고, 용량은 커집니다(사진은 JPG의 몇 배).
              {settings.saveMode === "folder" && " 자르지 않는 사진은 형식을 바꾸지 않고 그대로 복사합니다."}
            </p>
          )}
          {/* 품질은 저장할 형식마다 따로 고른다 (그 형식으로 저장할 사진이 있을 때만 보인다) */}
          {jpgOut && (
            <fieldset className="cr-options" disabled={status === "saving"}>
              <legend>JPG 품질</legend>
              {JPG_QUALITIES.map((quality) => (
                <label key={quality}>
                  <input type="radio" name="quality" checked={settings.quality === quality} onChange={() => changeSettings({ quality })} />
                  {quality}
                </label>
              ))}
            </fieldset>
          )}
          {webpOut && (
            <fieldset className="cr-options" disabled={status === "saving"}>
              <legend>WebP 품질</legend>
              {WEBP_QUALITIES.map((quality) => (
                <label key={quality} title={quality === 100 ? "화소를 하나도 바꾸지 않고 저장합니다. 용량이 가장 큽니다" : undefined}>
                  <input type="radio" name="webpQuality" checked={settings.webpQuality === quality} onChange={() => changeSettings({ webpQuality: quality })} />
                  {quality === 100 ? "100 (무손실)" : quality}
                </label>
              ))}
            </fieldset>
          )}
          <p className="cr-hint">{saveWhere}</p>
          <div className="cr-footer">
            {status === "saving" ? (
              <button type="button" className="secondary" onClick={stop}>
                멈추기
              </button>
            ) : (
              <button type="button" onClick={save} disabled={!removeCount && (!chosen.length || (saveMode !== "folder" && !cropCount))}>
                {status === "done" ? "다시 저장하기" : chosen.length ? `${number(chosen.length)}장 저장하기` : "저장하기"}
              </button>
            )}
            {status === "done" && lastMoves && (
              <button type="button" className="secondary" onClick={undoSave} title="원본 자리에 저장한 사진을 지우고, 원본·지운 사진 폴더로 옮긴 원본을 제자리로 돌려놓습니다">
                방금 저장한 것 되돌리기
              </button>
            )}
            {status === "done" && source?.kind === "folder" && source.dir && (
              <button type="button" className="secondary" onClick={() => rereadFolder()} title="폴더를 다시 읽어 이어서 작업합니다">
                폴더 다시 읽기
              </button>
            )}
            <span className="cr-muted">{summary}</span>
          </div>
          {status === "saving" && progress && (
            <div className="cr-bar">
              <span style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
          )}
        </section>
      )}

      <section className="cr-notes">
        <h2>알아 둘 것</h2>
        <ul>
          <li>같은 크기의 사진(같은 폰의 스크린샷 등)은 한 장에서 정하면 모두에 적용됩니다. 크기마다 마지막으로 쓴 값을 기억해 두어 다음에 열면 처음부터 맞춰져 있습니다.</li>
          <li>자를 줄을 끌면 가까이(10px 안)에 있는 사진 속 직선 경계, 곧 색이 바뀌는 곧은 줄에 붙습니다(초록색). 색이 바뀌는 곳이 줄 길이의 절반을 넘거나, 곧게 100px(짧은 줄은 줄 길이의 30%) 넘게 이어지면 경계로 봅니다. 그래서 팔각형처럼 곧은 변이 줄의 일부만 덮어도 붙습니다. 경계가 두세 줄에 걸쳐 흐리면 남길 쪽 끝에 붙어 흐린 줄이 남지 않습니다. Alt를 누른 채 끌면 붙지 않습니다.</li>
          <li>사진을 누르면 누른 곳을 둘러싼 직선 경계 안쪽만 남깁니다. 경계가 겹쳐 있으면 누른 곳을 둘러싼 가장 안쪽 네모가 남습니다(사진 두 장을 나란히 붙인 그림이면 누른 쪽 사진, 액자 속 사진이면 사진, 표면 누른 칸). 테두리 그림처럼 한 가지 색으로 칠한 곳을 누르면 그곳과 그 안에 든 것만 남기고, 둘러싼 테두리와 그 흐린 가장자리를 잘라 냅니다. 테두리가 여러 겹이면 가장 안쪽을 누르면 그 안만, 겹 사이를 누르면 그 겹의 안쪽 모두를 남깁니다. 액자의 나무처럼 무늬가 있는 테두리를 누르면 그 테두리와 안쪽을 남깁니다. 테두리 선을 Alt를 누른 채 누르면 그 선 안쪽만 남깁니다. 같은 크기 사진 모두에 함께 적용됩니다.</li>
          <li>"여백 자르기"는 네 모서리와 같은 색으로 된 둘레를 걷어 냅니다. 잘못 고쳤으면 "되돌리기"(Ctrl+Z, 맥은 ⌘+Z)를 누르세요.</li>
          <li>사진 하나만 다르게 자르려면 "이 사진만 따로 자르기"를 켜고 고칩니다.</li>
          <li>
            사진 두 장이 붙은 그림이나 사진 모음처럼 한 사진에서 여러 곳을 자르려면 "한 곳 더"를 누릅니다. 곳마다 눌러 맞추거나 줄을
            끌어 정하면, 저장할 때 이름_1, 이름_2 …로 따로 저장합니다. 함께 자르기를 켰으면 같은 크기 사진에 같은 곳들이 함께
            적용되고, 다음에 열 때 기억하는 것은 첫 곳뿐입니다.
          </li>
          <li>
            폴더를 한 번 고르면 다음에 열 때 "○○ 다시 열기" 단추가 나옵니다(브라우저가 허용할지 한 번 물을 수 있습니다). 끌어다 놓은
            폴더는 저장하기를 누를 때 그 폴더에 저장해도 되는지 묻습니다. 저장한 사진은 그 줄의 "보기"로 새 탭에서 확인합니다.
          </li>
          <li>PNG는 자른 곳 말고는 화소가 원본과 똑같습니다. 아이폰 스크린샷의 넓은 색 영역(Display P3) 같은 색 정보도 그대로 옮깁니다.</li>
          <li>
            저장 형식을 "PNG로" 하면 JPG·WebP를 잘라도 PNG로 저장합니다. 다시 압축하지 않아 자른 화소가 원본 그대로이고(JPG의 색
            정보도 옮깁니다) 용량은 커집니다. 자르지 않는 사진은 형식을 바꾸지 않습니다. 형식만 바꾸려면{" "}
            <a href={`${import.meta.env.BASE_URL}convert/`}>사진 형식 바꾸기</a>를 쓰세요.
          </li>
          <li>
            저장 형식을 "JPG로" 하면 PNG·WebP 등을 잘라도 JPG로 저장합니다. 투명한 곳은 흰색이 되고 용량은 줄어듭니다. 한 변이
            65,500px을 넘는 등 JPG 한 장에 담지 못하는 사진은 PNG로 저장합니다.
          </li>
          <li>JPG와 WebP는 다시 압축하므로 아주 조금 달라집니다. 품질은 JPG와 WebP를 따로 고르고, WebP는 100을 고르면 화소가 그대로인 무손실로 저장합니다. WebP의 투명한 곳은 그대로 남습니다. GIF·BMP·AVIF는 브라우저가 그 형식으로 만들지 못해 PNG로 저장합니다(자른 뒤에도 한 변이 16,383px을 넘는 WebP도). 사진의 회전 정보는 반영해 보이는 대로 자르고, 찍은 날짜 같은 사진 정보(EXIF)는 옮기지 않습니다.</li>
          <li>"새 폴더에 같은 이름으로"는 자를 곳이 없는 사진도 그대로 복사해 그 폴더만으로 한 벌이 되게 합니다(그 폴더를 사진 세로로 붙이기에 넣기 좋습니다). 그 폴더에 같은 이름이 있으면 덮어씁니다.</li>
          <li>"원본 옆에"는 원본이나 다른 파일을 덮어쓰지 않습니다. 같은 이름이 있으면 번호를 붙입니다.</li>
          <li>
            "원본 자리에 같은 이름으로"는 자른 사진을 원본과 같은 이름으로 그 자리에 저장하고, 원본은 그 폴더 안의 "{KEEP_FOLDER}" 폴더로
            옮겨 둡니다. 자르지 않은 사진은 그대로 둡니다. 폴더를 골랐을 때만 고를 수 있습니다.
          </li>
          <li>
            폴더를 골랐으면 사진마다 "지우기"를 눌러 둘 수 있습니다. 저장하기를 누를 때 그 사진을 폴더 안의 "{TRASH_FOLDER}" 폴더로
            옮깁니다. 브라우저에서 지우면 휴지통을 거치지 않고 바로 사라져서, 지우는 대신 옮깁니다. 필요 없으면 그 폴더째 탐색기에서
            지우세요(그때는 휴지통으로 갑니다).
          </li>
          <li>
            처음에는 사진마다 따로 자릅니다. "같은 크기 사진은 함께 자르기"를 켜면 같은 크기의 사진에 같은 자를 곳이 함께 적용되고,
            지난번에 그 크기에 쓴 값으로 맞춰 둡니다.
          </li>
          <li>
            자른 사진을 세로로 이어 붙이려면 <a href={`${import.meta.env.BASE_URL}stitch/`}>사진 세로로 붙이기</a>를 쓰세요.
          </li>
        </ul>
      </section>
    </main>
  );
}
