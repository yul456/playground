import { useCallback, useEffect, useRef, useState } from "react";
import { download } from "../shared/download.js";
import { inHeldFolder, partRange } from "../shared/fileNames.js";
import { number } from "../shared/format.js";
import { JPG_MAX_SIDE, SPLIT_EXAMPLES, SPLIT_LABELS, SPLIT_MODES } from "../shared/imageInfo.js";
import { DEFAULT_JPG_QUALITY, JPG_QUALITIES } from "../shared/jpgQuality.js";
import { explainSaveError, SAVE_TRIES, saveToFolder } from "../shared/saveToFolder.js";
import { HUB_URL } from "../shared/site.js";
import {
  cleanSuffix,
  finalNames,
  findMarked,
  FORMATS,
  groupFileList,
  groupKey,
  isImageName,
  NAMINGS,
  OLD_SUFFIX,
  outputNames,
  planGroups,
  scanDirectory,
} from "./folders.js";
import { cancelJob, runJob } from "./jobs.js";
import { addPhotos, sortByName } from "./photos.js";
import PickedSection from "./PickedSection.jsx";
import { describe, MADE } from "./progress.js";
import ResultText from "./ResultText.jsx";
import { WRITE_BLOCKED_NOTE, askToWrite, canPickFolder, canWriteNow, pickFolder as chooseFolder, reopenFolder } from "../shared/folderAccess.js";
import { forgetFolder, recallFolder, rememberFolder } from "../shared/lastFolder.js";
import { fileIn, viewFile } from "../shared/viewFile.js";
import { dropTarget } from "../shared/dropItems.js";
import { useFileDrop } from "../shared/useFileDrop.js";

// localStorage 키는 기능 이름을 앞에 붙여 다른 기능과 겹치지 않게 한다
const STORAGE_KEY = "playground.stitch.v1";
// 저장한 설정의 판. 2판부터 붙일 말을 적은 그대로 이름 뒤에 붙이고 기본값이 빈 값이다.
// 그 전에는 이름 뒤에 "_"와 붙일 말을 붙였고 기본값이 "합본"이었다 (1_합본.jpg)
const SETTINGS_VERSION = 2;
const OLD_DEFAULT_WORD = "합본";
// 전에 쓴 붙일 말을 몇 개까지 기억할지. 고른 폴더에서 지난 결과를 알아보는 데 쓴다
const MAX_USED = 10;

// 저장 형식마다의 설명. JPG 품질의 설명은 받은 JPG를 붙여 다시 저장해 잰 어림이다 (CLAUDE.md 참고)
const FORMAT_LABELS = { jpg: "JPG", png: "PNG" };
const PNG_HINT = "화질이 하나도 깎이지 않습니다. JPG 사진을 붙이면 원본 합계의 몇 배가 됩니다.";
const QUALITY_HINTS = {
  100: "거의 그대로입니다. 받은 JPG 합계의 5배쯤이 됩니다.",
  95: "눈으로 구분하기 어렵습니다. 받은 JPG 합계의 2배쯤이 됩니다.",
  90: "받은 JPG 합계와 비슷하거나 조금 커집니다.",
  85: "받은 JPG 합계와 비슷한 크기가 됩니다. 확대하면 차이가 보일 수 있습니다.",
};

// JPG 한 장에 담기에 너무 긴 묶음(높이 65,500px 넘음)은 여러 장으로 나누거나(기본) PNG 한 장으로 저장한다.
// 나누는 방법은 균등하게(기본) · 최대 + 나머지 (shared/imageInfo.js의 SPLIT_MODES)

// 설정: { suffix: 붙일 말(적은 그대로 이름 뒤에 붙는다. 기본은 빈 값), naming: 이름 방식(folders.js NAMINGS),
//   format: 저장 형식(folders.js FORMATS), quality: JPG 품질, split: 너무 긴 묶음을 JPG 여러 장으로 나눌지(아니면 PNG 한 장),
//   splitMode: 나누는 방법, sameWidth: 폭이 다른 사진은 붙이지 않기(폴더 방식만, 처음 값 끔. 규칙은 shared/imageInfo.js의 otherWidths), used: 전에 만들 때 쓴 붙일 말(새것부터),
//   old: 설정 2판 전에 쓴 붙일 말("_"를 붙여 옮긴 것). 그때 만든 결과는 표시가 없어 이름으로 알아본다 }
function loadSettings() {
  const settings = {
    suffix: "",
    naming: NAMINGS[0],
    // 2026-12-02부터 기본은 PNG · 최대 + 나머지 · 폭이 다른 사진은 붙이지 않기 켬 (사용자가 기본값 고르기 페이지에서 골랐다)
    format: "png",
    quality: DEFAULT_JPG_QUALITY,
    split: true,
    splitMode: "max",
    sameWidth: true,
    used: [],
    old: [],
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    const texts = (list) => (Array.isArray(list) ? list.filter((s) => typeof s === "string") : []);
    if (saved?.v === SETTINGS_VERSION) {
      if (typeof saved.suffix === "string") settings.suffix = saved.suffix;
      settings.used = texts(saved.used).slice(0, MAX_USED);
      settings.old = texts(saved.old).filter(Boolean).slice(0, MAX_USED);
    } else if (saved) {
      // 전 판의 설정을 옮긴다. 기본값(합본)을 그대로 쓰고 있었으면 새 기본값(빈 값)으로 하고, 직접 적어 둔 말은
      // 같은 이름이 나오도록 "_"를 붙인다. 전에 쓴 붙일 말은 표시가 없는 지난 결과를 알아보는 데 쓴다
      const word = typeof saved.suffix === "string" ? saved.suffix.trim() : "";
      if (word && word !== OLD_DEFAULT_WORD) settings.suffix = `_${word}`;
      settings.old = texts(saved.used).filter(Boolean).map((s) => `_${s}`).slice(0, MAX_USED);
    }
    if (NAMINGS.includes(saved?.naming)) settings.naming = saved.naming;
    if (FORMATS.includes(saved?.format)) settings.format = saved.format;
    if (JPG_QUALITIES.includes(saved?.quality)) settings.quality = saved.quality;
    if (typeof saved?.split === "boolean") settings.split = saved.split;
    if (SPLIT_MODES.includes(saved?.splitMode)) settings.splitMode = saved.splitMode;
    if (typeof saved?.sameWidth === "boolean") settings.sameWidth = saved.sameWidth;
  } catch {
    // 저장소를 못 쓰는 환경(사생활 보호 모드 등)이면 기본값으로 시작한다
  }
  return settings;
}

// 크롬·엣지는 고른 폴더에 바로 쓸 수 있다(File System Access API). 다른 브라우저는 폴더를 읽기만 한다

// 사진 고르기 창에 보일 확장자
const PHOTO_EXTENSIONS = [".jpg", ".jpeg", ".jfif", ".png", ".gif", ".webp", ".bmp", ".avif"];

export default function App() {
  const [settings, setSettings] = useState(loadSettings);
  const { suffix, naming, format, quality, split, splitMode, sameWidth, used, old } = settings;
  // 고른 폴더: { name, groups: 하위 폴더 묶음 [{ path, files }], rootFiles: 고른 폴더 바로 안의 사진,
  //   existing: 고른 폴더 바로 안 파일 이름(소문자), marked: 그 가운데 이 화면이 만든 표시가 있는 그림(소문자),
  //   saveDir: 쓸 수 있으면 그 폴더, askDir: 끌어다 놓은 폴더(읽을 수만 있어, 만들기를 누를 때 저장해도 되는지 브라우저가 묻는다) }
  const [source, setSource] = useState(null);
  // 체크를 끈 묶음(groupKey). 폴더를 새로 고르면 모두 다시 켠다
  const [unchecked, setUnchecked] = useState(() => new Set());
  // 묶음에서 뺀 사진 (2026-12-01): "묶음 열쇠::사진 이름". 파일은 건드리지 않고 붙일 때만 뺀다. opened: 사진 목록을 펼친 묶음
  const [leftOut, setLeftOut] = useState(() => new Set());
  const [opened, setOpened] = useState(() => new Set());
  const photoKey = (group, file) => `${groupKey(group)}::${file.name}`;
  const keptFiles = (group) => group.files.filter((file) => !leftOut.has(photoKey(group, file)));
  const [status, setStatus] = useState("idle"); // idle · scanning · ready · running · done
  const [results, setResults] = useState([]);
  // { index: 묶음 번호, step: 고른 묶음 가운데 몇 번째(0부터), total: 고른 묶음 수, fraction, text }
  const [progress, setProgress] = useState(null);
  const [runTotal, setRunTotal] = useState(0);
  const [notice, setNotice] = useState("");
  // 브라우저가 폴더에 쓰기를 막아 두었으면(회사 PC 정책 등) 읽기만 하고 결과는 다운로드로 받는다
  const [writeBlocked, setWriteBlocked] = useState(false);
  // 직접 고른 사진(photos.js). 폴더 대신 사진을 골랐을 때만 있다. 붙이는 순서대로 둔다
  const [picked, setPicked] = useState(null);
  const [pickedRunning, setPickedRunning] = useState(false);
  // 지난번에 고른 폴더 (shared/lastFolder.js). 있으면 "다시 열기" 단추를 보인다
  const [lastDir, setLastDir] = useState(null);
  const inputRef = useRef(null);
  const photoInputRef = useRef(null);
  // 사진 고르기 창을 "사진 더하기"로 열었는지 (파일 입력으로 받을 때 쓴다)
  const addingRef = useRef(false);
  const photoId = useRef(1);
  const allRef = useRef(null);
  const stopRef = useRef(false);
  // 고른 폴더에 쓰는 중인 스트림. 멈추기를 누르면 그만 쓰게 한다
  const savingRef = useRef(null);
  // 이번에 결과를 저장할 폴더 (끌어다 놓은 폴더는 만들기를 누를 때 물어서 정한다. 없으면 다운로드로 받는다)
  const saveDirRef = useRef(null);
  const running = status === "running";
  // 만드는 중에는 설정과 고르기를 잠근다
  const working = running || pickedRunning;
  const busy = working || status === "scanning";

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...settings, v: SETTINGS_VERSION }));
    } catch {
      // 저장 실패는 무시한다. 화면에서는 계속 쓸 수 있다
    }
  }, [settings]);

  useEffect(() => {
    recallFolder("stitch").then(setLastDir);
  }, []);

  // 고른(끌어다 놓은) 폴더를 다음에 다시 열 수 있게 기억한다
  function remember(dir) {
    rememberFolder("stitch", dir);
    setLastDir(dir);
  }

  // 만드는 동안 탭을 닫거나 새로 고치려 하면 브라우저가 한 번 묻게 한다
  useEffect(() => {
    if (!running) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  // 목록에서 뺀 사진의 작은 그림 주소를 푼다
  const forget = (photos) => {
    for (const photo of photos) URL.revokeObjectURL(photo.url);
  };

  function open(scan, saveDir, askDir = null) {
    // 사진을 골라 붙이던 것은 닫는다
    if (picked) forget(picked);
    setPicked(null);
    setSource({ ...scan, saveDir, askDir });
    // 자르기·형식 바꾸기가 원본을 옮겨 둔 폴더("원본"·"지운 사진")는 처음부터 끈다
    setUnchecked(new Set(scan.groups.filter((group) => inHeldFolder(group.path)).map(groupKey)));
    setLeftOut(new Set());
    setOpened(new Set());
    setResults([]);
    setProgress(null);
    setStatus("ready");
  }

  async function pickFolder() {
    setNotice("");
    if (!canPickFolder()) {
      inputRef.current.click();
      return;
    }
    const chosen = await chooseFolder({ id: "stitch", startIn: "pictures", blocked: writeBlocked });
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
    setStatus("scanning");
    try {
      const scan = await scanDirectory(dir);
      const { writable } = chosen;
      open(scan, writable ? dir : null);
      remember(dir);
    } catch (err) {
      setSource(null);
      setStatus("idle");
      setNotice(`폴더를 읽지 못했습니다. ${err.message}`);
    }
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
      forgetFolder("stitch");
      setLastDir(null);
      return;
    }
    setStatus("scanning");
    try {
      open(await scanDirectory(opened.dir), opened.writable ? opened.dir : null);
    } catch (err) {
      setSource(null);
      setStatus("idle");
      setNotice(`폴더를 읽지 못했습니다. ${err.message}`);
    }
  }

  async function onFiles(e) {
    const files = [...e.target.files];
    e.target.value = "";
    if (!files.length) return;
    setStatus("scanning");
    const scan = groupFileList(files);
    // 고른 폴더 바로 안의 그림 가운데 이 화면이 전에 만든 것(표시가 있는 것)을 찾는다
    scan.marked = await findMarked(scan.rootFiles);
    open(scan, null);
  }

  // 고른 사진을 목록에 올린다. entries: [{ file, handle(파일 고르기 창으로 고른 것만) }].
  // add면 이미 고른 사진 뒤에 더하고(같은 사진은 한 번만), 아니면 새로 시작한다. 새로 온 사진은 파일 이름순으로 놓는다
  function takePhotos(entries, add) {
    const fresh = sortByName(
      entries.map(({ file, handle = null }) => ({
        id: photoId.current++,
        name: file.name,
        file,
        handle,
        bytes: file.size,
        modified: file.lastModified,
        url: URL.createObjectURL(file), // 목록에 보일 작은 그림
      })),
    );
    if (add && picked) {
      const { photos, dropped } = addPhotos(picked, fresh);
      forget(dropped);
      setPicked(photos);
    } else {
      if (picked) forget(picked);
      setPicked(fresh);
    }
    // 폴더로 붙이던 것은 닫는다
    setSource(null);
    setResults([]);
    setProgress(null);
    setStatus("idle");
  }

  async function pickPhotos(add) {
    setNotice("");
    addingRef.current = add;
    if (typeof window.showOpenFilePicker !== "function") {
      photoInputRef.current.click();
      return;
    }
    let handles;
    try {
      handles = await window.showOpenFilePicker({
        id: "stitch-photos",
        startIn: "pictures",
        multiple: true,
        types: [{ description: "사진", accept: { "image/*": PHOTO_EXTENSIONS } }],
      });
    } catch (err) {
      if (err.name === "AbortError") return; // 고르지 않고 닫음
      setNotice(`사진을 열지 못했습니다. ${err.message}`);
      return;
    }
    try {
      takePhotos(await Promise.all(handles.map(async (handle) => ({ handle, file: await handle.getFile() }))), add);
    } catch (err) {
      setNotice(`사진을 읽지 못했습니다. ${err.message}`);
    }
  }

  function onPhotoFiles(e) {
    const files = [...e.target.files];
    e.target.value = "";
    if (files.length) takePhotos(files.map((file) => ({ file })), addingRef.current);
  }

  // 화면에 끌어다 놓은 폴더 하나나 사진들을 연다 (2026-12-01). 폴더는 "폴더 고르기"와 같고, 사진은 "사진 고르기"와 같다
  // (사진을 골라 둔 목록이 있으면 "사진 더하기"처럼 그 뒤에 더한다).
  // 끌어다 놓은 폴더는 읽을 수만 있어서, 저장해도 되는지는 만들기를 누를 때 묻는다
  async function onDropped(dataTransfer) {
    setNotice("");
    const dropped = await dropTarget(dataTransfer);
    if (!dropped) return;
    if (dropped.notice) {
      setNotice(dropped.notice);
      return;
    }
    if (dropped.files) {
      const photos = dropped.files.filter((entry) => isImageName(entry.name));
      if (!photos.length) {
        setNotice("놓은 파일 가운데 붙일 사진이 없습니다.");
        return;
      }
      try {
        takePhotos(await Promise.all(photos.map(async ({ handle, file }) => ({ handle, file: file ?? (await handle.getFile()) }))), Boolean(picked));
      } catch (err) {
        setNotice(`사진을 읽지 못했습니다. ${err.message}`);
      }
      return;
    }
    setStatus("scanning");
    try {
      const scan = await scanDirectory(dropped.dir);
      const writable = !writeBlocked && (await canWriteNow(dropped.dir));
      open(scan, writable ? dropped.dir : null, writable || writeBlocked ? null : dropped.dir);
      remember(dropped.dir);
    } catch (err) {
      setSource(null);
      setStatus("idle");
      setNotice(`폴더를 읽지 못했습니다. ${err.message}`);
    }
  }
  const dragging = useFileDrop(onDropped, busy);

  function removePhoto(id) {
    forget(picked.filter((photo) => photo.id === id));
    const rest = picked.filter((photo) => photo.id !== id);
    setPicked(rest.length ? rest : null);
  }

  const addMorePhotos = () => pickPhotos(true);
  const onPickedRunning = useCallback((value) => setPickedRunning(value), []);
  const onPickedBlocked = useCallback(() => setWriteBlocked(true), []);

  // 묶음 하나를 만든다. 그림을 다 만든 뒤, 고른 폴더에 쓸 수 있으면 거기에 저장하고 아니면 다운로드로 받는다.
  // 고른 폴더에 끝내 저장하지 못한 장은 다운로드로 받고, 까닭(saveError)과 그 장수(fellBack)를 함께 돌려준다.
  // planned는 고른 형식으로 지은 이름이다. JPG로 만들 수 없어 PNG로 만들어졌으면 확장자를 바꿔 저장하고,
  // 길어서 JPG 여러 장으로 나눴으면 이름에 번호를 붙인다(결과의 names, name은 "첫 이름 ~ 끝 이름").
  // 그렇게 정한 이름이 쓸 수 없는 이름(blocked: 고른 폴더에 있는 다른 파일, 이번에 다른 묶음이 쓰는 이름)이면 번호를 올린다
  async function saveGroup(files, planned, report, blocked) {
    const made = await runJob(files, { format, quality, split, splitMode, sameWidth }, (p) => report(describe(p)));
    if (made.type !== "done") return made;
    const { parts, ...rest } = made;
    const names = finalNames(planned, made.format, parts.length, blocked);
    const result = { ...rest, name: partRange(names), names, parts: parts.length };
    const dir = saveDirRef.current;
    if (!dir) {
      parts.forEach((part, k) => download(part.blob, names[k]));
      return { ...result, savedTo: "download" };
    }
    let saveError = null;
    let fellBack = 0;
    for (const [k, part] of parts.entries()) {
      const which = parts.length > 1 ? ` (${k + 1}/${parts.length}장)` : "";
      const saved = await saveToFolder(dir, names[k], part.blob, {
        stopped: () => stopRef.current,
        hold: (writable) => {
          savingRef.current = writable;
        },
        onTry: (n) => report({ fraction: MADE, text: `${n === 1 ? "폴더에 저장하는 중" : `다시 저장하는 중 (${n}/${SAVE_TRIES})`}${which}` }),
      });
      if (saved.cancelled) return { type: "cancelled", skipped: result.skipped };
      if (!saved.ok) {
        download(part.blob, names[k]);
        saveError ??= explainSaveError(saved.error);
        fellBack++;
      }
    }
    if (!fellBack) return { ...result, savedTo: "folder" };
    return { ...result, savedTo: fellBack === parts.length ? "download" : "folder", saveError, fellBack };
  }

  async function start() {
    // 끌어다 놓은 폴더: 이 폴더에 저장해도 되는지 브라우저가 묻는다. 버튼을 누른 바로 그때만 물을 수 있어서 맨 먼저 한다.
    // 허락하지 않으면 다운로드로 받는다
    let saveDir = source.saveDir;
    if (!saveDir && source.askDir && (await askToWrite(source.askDir))) {
      saveDir = source.askDir;
      setSource((s) => ({ ...s, saveDir }));
    }
    saveDirRef.current = saveDir;
    const cleaned = cleanSuffix(suffix);
    const { groups, names, isOurs } = planGroups(source, cleaned, used, naming, format, [OLD_SUFFIX, ...old]);
    // 사진을 모두 뺀 묶음은 붙이지 않는다
    const chosen = [...groups.keys()].filter((i) => !unchecked.has(groupKey(groups[i])) && keptFiles(groups[i]).length);
    // 이번에 저장한 이름(소문자). 뒤의 묶음이 같은 이름을 쓰지 않게 한다
    const savedNow = new Set();
    const toFolder = Boolean(saveDir);
    // 이 붙일 말로 만든 결과를 다음에 고른 폴더에서 알아보도록 기억해 둔다
    setSettings((s) => ({ ...s, used: [cleaned, ...s.used.filter((u) => u !== cleaned)].slice(0, MAX_USED) }));
    stopRef.current = false;
    setStatus("running");
    setResults([]);
    setRunTotal(chosen.length);
    for (const [step, index] of chosen.entries()) {
      if (stopRef.current) break;
      const group = groups[index];
      const at = { index, step, total: chosen.length };
      const startedAt = performance.now();
      setProgress({ ...at, fraction: 0, text: "사진 여는 중" });
      let result;
      try {
        const files = await Promise.all(keptFiles(group).map((f) => (typeof f.getFile === "function" ? f.getFile() : f)));
        // 쓸 수 없는 이름: 이번에 이미 저장한 이름, 다른 묶음이 쓰기로 한 이름, 고른 폴더에 있는 다른 파일(지난 결과가 아닌 것)
        const others = new Set(names.filter((_, j) => j !== index).map((name) => name.toLowerCase()));
        const blocked = (lower) => savedNow.has(lower) || others.has(lower) || (toFolder && source.existing.has(lower) && !isOurs(lower));
        result = await saveGroup(files, names[index], (p) => setProgress({ ...at, ...p }), blocked);
      } catch (err) {
        result = { type: "error", message: err.message, skipped: [] };
      }
      result = { ...result, ms: performance.now() - startedAt };
      for (const name of result.names ?? []) savedNow.add(name.toLowerCase());
      if (result.savedTo === "folder") {
        // 저장한 그림은 고른 폴더에 있는 지난 결과가 된다 (표시가 들어 있다). 다시 만들면 덮어쓴다
        const saved = result.names.map((name) => name.toLowerCase());
        setSource((s) => ({ ...s, existing: new Set([...s.existing, ...saved]), marked: new Set([...s.marked, ...saved]) }));
      }
      setResults((list) => {
        const next = [...list];
        next[index] = result;
        return next;
      });
      if (result.type === "cancelled") break;
    }
    setProgress(null);
    setStatus("done");
  }

  // 저장한 그림을 새 탭에서 연다
  async function view(name) {
    if (!(await viewFile(fileIn(saveDirRef.current, name)))) setNotice(`"${name}" 파일을 열지 못했습니다. 파일을 옮겼거나 브라우저가 새 탭을 막았습니다.`);
  }

  function stop() {
    stopRef.current = true;
    cancelJob();
    // 고른 폴더에 쓰는 중이면 그만 쓴다. 쓰다 만 임시 파일은 브라우저가 버리고 원래 있던 파일은 그대로 남는다
    savingRef.current?.abort(new DOMException("멈춤", "AbortError")).catch(() => {});
  }

  // 붙일 말·이름 방식을 바꾸면 지난 결과는 지운다. 남겨 두면 저장하지 않은 새 이름 옆에 "저장함"이 붙어 보인다
  function changeSettings(patch) {
    setSettings((s) => ({ ...s, ...patch }));
    if (status === "done") {
      setResults([]);
      setStatus("ready");
    }
  }

  function toggleGroup(key) {
    setUnchecked((set) => {
      const next = new Set(set);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  const cleaned = cleanSuffix(suffix);
  // 이름 방식 예시: a 폴더를 골랐을 때 그 안의 1 폴더 결과 이름
  const namingExamples = NAMINGS.map((n) => outputNames([{ path: ["1"] }], cleaned, "a", n, format)[0]);
  const { groups, names, avoided } = source
    ? planGroups(source, cleaned, used, naming, format, [OLD_SUFFIX, ...old])
    : { groups: [], names: [], avoided: [] };
  const keys = groups.map(groupKey);
  const checkedCount = groups.filter((group, i) => !unchecked.has(keys[i]) && keptFiles(group).length).length;
  const imageCount = groups.reduce((sum, g) => sum + g.files.length, 0);
  const madeCount = results.filter((r) => r?.type === "done").length;
  // 고른 폴더에 저장하지 못해 다운로드로 받은 묶음 수
  const fallbackCount = results.filter((r) => r?.saveError).length;
  const overall = progress ? (progress.step + progress.fraction) / progress.total : 0;

  // 모두 고르기 체크박스는 일부만 골랐을 때 가운데 줄(indeterminate)로 보인다. 이 상태는 HTML 속성이 없어 직접 넣는다
  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = checkedCount > 0 && checkedCount < groups.length;
  });

  function toggleAll() {
    setUnchecked(checkedCount === groups.length ? new Set(keys) : new Set());
  }

  let saveNote;
  if (source && !source.saveDir && source.askDir) {
    saveNote = `만들기를 누르면 이 폴더(${source.name})에 저장해도 되는지 브라우저가 묻습니다. 허용하면 이 폴더에 바로 저장하고, 허용하지 않으면 다운로드 폴더로 받습니다.`;
  } else if (source) {
    saveNote = source.saveDir
      ? `고른 폴더(${source.name})에 바로 저장합니다.`
      : "다운로드 폴더로 받습니다. 브라우저가 여러 파일 다운로드를 물으면 허용을 눌러 주세요.";
  } else {
    saveNote =
      canPickFolder() && !writeBlocked
        ? "고른 폴더에 바로 저장합니다."
        : "이 브라우저에서는 결과를 다운로드 폴더로 받습니다. 크롬·엣지에서는 고른 폴더에 바로 저장합니다.";
  }

  let footerText = "";
  if (running) footerText = `${(progress?.step ?? 0) + 1}/${progress?.total ?? runTotal} 폴더 · ${Math.floor(overall * 100)}%`;
  else if (status === "done") {
    footerText = `고른 폴더 ${runTotal}개 중 ${madeCount}개를 만들었습니다.`;
    if (fallbackCount) {
      footerText += ` ${fallbackCount}개는 다운로드 폴더로 받았습니다. 브라우저가 여러 파일 다운로드를 물으면 허용을 눌러 주세요.`;
    }
  } else if (groups.length) footerText = `${checkedCount}개 폴더를 붙입니다.`;

  return (
    <main className={`container st-page${dragging ? " dragging" : ""}`}>
      <a className="back-link" href={HUB_URL}>← Playground</a>
      <header>
        <h1>사진 세로로 붙이기</h1>
        <p className="subtitle">
          폴더를 고르면 그 폴더와 안의 폴더마다 사진을 파일 이름순으로 세로로 이어 붙여 한 장씩 만듭니다. 사진을 직접
          골라 한 장으로 붙일 수도 있고, 폴더나 사진을 이 화면에 끌어다 놓아도 됩니다. 사진은 이 PC 밖으로 나가지 않고
          브라우저 안에서만 처리합니다.
        </p>
      </header>

      <section className="card">
        <p className="st-example">
          예: <b>a</b> 폴더를 고르면 그 안의 폴더(<b>1</b>, <b>2</b>…)마다 사진을 붙여 <b>a</b> 폴더에 저장합니다.{" "}
          <b>a</b> 폴더 바로 안에 있는 사진도 따로 붙입니다.
        </p>
        <label className="st-suffix">
          <span>파일 이름 뒤에 붙일 말</span>
          <input
            value={suffix}
            maxLength={40}
            placeholder="없음 (예: _합본)"
            disabled={working}
            onChange={(e) => changeSettings({ suffix: e.target.value })}
          />
        </label>
        <p className="st-suffix-hint">
          적은 그대로 이름 뒤에 붙습니다. <code>_합본</code>이면 <code>1_합본.jpg</code>, 비워 두면 <code>1.jpg</code>입니다. 빈칸도
          적은 대로 들어갑니다.
        </p>
        {/* 폴더 이름으로 이름을 짓는 방식은 폴더로 붙일 때만 쓴다 */}
        {!picked && (
          <fieldset className="st-naming" disabled={working}>
            <legend>파일 이름</legend>
            {NAMINGS.map((n, i) => (
              <label key={n}>
                <input type="radio" name="naming" checked={naming === n} onChange={() => changeSettings({ naming: n })} />
                {n === "folder" ? "폴더 이름" : "위 폴더_폴더 이름"} <code>{namingExamples[i]}</code>
              </label>
            ))}
          </fieldset>
        )}
        {/* 폭이 다른 사진은 붙이지 않기 (2026-11-30 사용자 요청. 확장 프로그램과 같은 규칙, 폴더로 붙일 때만) */}
        {!picked && (
          <fieldset className="st-naming" disabled={working}>
            <label title="묶음마다 기준 폭과 1px이라도 다른 사진은 빼고 붙입니다. 기준은 같은 폭인 사진이 절반을 넘으면 그 폭, 아니면 첫 사진의 폭입니다">
              <input type="checkbox" checked={sameWidth} onChange={(e) => changeSettings({ sameWidth: e.target.checked })} />
              폭이 다른 사진은 붙이지 않기
            </label>
          </fieldset>
        )}
        <fieldset className="st-naming" disabled={working}>
          <legend>저장 형식</legend>
          {FORMATS.map((f) => (
            <label key={f}>
              <input type="radio" name="format" checked={format === f} onChange={() => changeSettings({ format: f })} />
              {FORMAT_LABELS[f]}
            </label>
          ))}
        </fieldset>
        {format === "jpg" && (
          <fieldset className="st-naming" disabled={working}>
            <legend>JPG 품질</legend>
            {JPG_QUALITIES.map((q) => (
              <label key={q}>
                <input type="radio" name="quality" checked={quality === q} onChange={() => changeSettings({ quality: q })} />
                {q}
              </label>
            ))}
          </fieldset>
        )}
        <p className="st-hint">{format === "jpg" ? QUALITY_HINTS[quality] : PNG_HINT}</p>
        {format === "jpg" && (
          <>
            <fieldset className="st-naming" disabled={working}>
              <legend>너무 긴 묶음</legend>
              <label>
                <input type="radio" name="split" checked={split} onChange={() => changeSettings({ split: true })} />
                JPG 여러 장으로 나누기
              </label>
              <label>
                <input type="radio" name="split" checked={!split} onChange={() => changeSettings({ split: false })} />
                PNG 한 장으로
              </label>
            </fieldset>
            {split && (
              <fieldset className="st-naming" disabled={working}>
                <legend>나누는 방법</legend>
                {SPLIT_MODES.map((mode) => (
                  <label key={mode}>
                    <input type="radio" name="splitMode" checked={splitMode === mode} onChange={() => changeSettings({ splitMode: mode })} />
                    {SPLIT_LABELS[mode]}
                  </label>
                ))}
              </fieldset>
            )}
            <p className="st-hint st-split-hint">
              {split
                ? `높이가 ${number(JPG_MAX_SIDE)}px을 넘는 묶음은 사진과 사진 사이에서 나눠 JPG 여러 장으로 저장합니다. 예: 높이 150,000px → ${SPLIT_EXAMPLES[splitMode]}. 사진 사이에서 자르므로 조금씩 다릅니다.`
                : `높이가 ${number(JPG_MAX_SIDE)}px을 넘는 묶음은 JPG 한 장에 담을 수 없어 PNG 한 장으로 저장합니다.`}
            </p>
          </>
        )}
        <div className="st-actions">
          <button type="button" onClick={pickFolder} disabled={busy}>
            {source ? "다른 폴더 고르기" : "폴더 고르기"}
          </button>
          <button type="button" className="secondary" onClick={() => pickPhotos(false)} disabled={busy}>
            {picked ? "다른 사진 고르기" : "사진 고르기"}
          </button>
          {lastDir && !source && !picked && (
            <button type="button" className="secondary" onClick={reopenLast} disabled={busy} title="지난번에 고른 폴더를 다시 엽니다">
              "{lastDir.name}" 다시 열기
            </button>
          )}
          <input ref={inputRef} type="file" webkitdirectory="" multiple hidden onChange={onFiles} />
          <input ref={photoInputRef} type="file" accept="image/*" multiple hidden onChange={onPhotoFiles} />
        </div>
        {!source && !picked && <p className="st-save">{saveNote}</p>}
        {notice && (
          <p className="st-notice" role="alert">
            {notice}
          </p>
        )}
      </section>

      {status === "scanning" && <section className="card st-muted">폴더를 살펴보는 중…</section>}

      {picked && (
        <PickedSection
          photos={picked}
          setPhotos={setPicked}
          onAdd={addMorePhotos}
          onRemove={removePhoto}
          suffix={cleaned}
          format={format}
          quality={quality}
          split={split}
          splitMode={splitMode}
          canAskWhere={typeof window.showSaveFilePicker === "function" && !writeBlocked}
          onBlocked={onPickedBlocked}
          onRunning={onPickedRunning}
        />
      )}

      {source && status !== "scanning" && (
        <section className="card">
          <div className="st-summary">
            <h2>{source.name}</h2>
            <span>
              사진이 든 폴더 {number(groups.length)}개 · 사진 {number(imageCount)}장
            </span>
          </div>
          {groups.length === 0 ? (
            <p>이 폴더와 그 안의 폴더에는 붙일 사진이 없습니다.</p>
          ) : (
            <>
              <label className="st-all">
                <input
                  ref={allRef}
                  type="checkbox"
                  checked={checkedCount === groups.length}
                  disabled={running}
                  onChange={toggleAll}
                />
                모두 고르기 ({checkedCount}/{groups.length})
              </label>
              <ol className="st-list">
                {groups.map((group, i) => {
                  const result = results[i];
                  const current = running && progress?.index === i;
                  const checked = !unchecked.has(keys[i]);
                  return (
                    <li key={keys[i]} className={[current && "current", !checked && "off"].filter(Boolean).join(" ") || undefined}>
                      <label className="st-row">
                        <input type="checkbox" checked={checked} disabled={running} onChange={() => toggleGroup(keys[i])} />
                        <span className="st-folder">
                          {group.path.length ? group.path.join(" / ") : `${source.name} (고른 폴더)`}
                        </span>
                        <span className="st-muted">
                          사진 {number(keptFiles(group).length)}장{keptFiles(group).length < group.files.length && ` (${number(group.files.length - keptFiles(group).length)}장 뺌)`}
                        </span>
                      </label>
                      <button
                        type="button"
                        className="st-pick-toggle"
                        disabled={running}
                        aria-expanded={opened.has(keys[i])}
                        onClick={() =>
                          setOpened((set) => {
                            const next = new Set(set);
                            if (!next.delete(keys[i])) next.add(keys[i]);
                            return next;
                          })
                        }
                      >
                        {opened.has(keys[i]) ? "사진 목록 접기" : "사진 빼기"}
                      </button>
                      {opened.has(keys[i]) && (
                        <div className="st-pick-list">
                          {group.files.map((file) => {
                            const key = photoKey(group, file);
                            return (
                              <div key={key}>
                                <label>
                                  <input
                                    type="checkbox"
                                    checked={!leftOut.has(key)}
                                    disabled={running}
                                    onChange={(e) =>
                                      setLeftOut((set) => {
                                        const next = new Set(set);
                                        if (e.target.checked) next.delete(key);
                                        else next.add(key);
                                        return next;
                                      })
                                    }
                                  />
                                  {file.name}
                                </label>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {group.excluded > 0 && (
                        <p className="st-muted st-small st-excluded">
                          이 화면이 전에 만든 그림 {number(group.excluded)}개는 빼고 붙입니다.
                        </p>
                      )}
                      {avoided[i] && (
                        <p className="st-muted st-small st-avoided">
                          고른 폴더에 같은 이름의 다른 파일이 있어 덮어쓰지 않고 이름에 번호를 붙였습니다.
                        </p>
                      )}
                      <div className="st-out">
                        <span className="st-name">→ {result?.name ?? names[i]}</span>
                        {current ? (
                          <span>{progress.text}</span>
                        ) : (
                          <ResultText
                            result={result}
                            overwrite={checked && Boolean(source.saveDir ?? source.askDir) && source.existing.has(names[i].toLowerCase())}
                            onView={view}
                          />
                        )}
                      </div>
                      {current && (
                        <div className="st-bar">
                          <span style={{ width: `${progress.fraction * 100}%` }} />
                        </div>
                      )}
                      {result?.parts > 1 && (
                        <p className="st-split">
                          JPG 한 장에 담기에는 길어 사진과 사진 사이에서 {result.parts}장으로 나눠 저장했습니다 (
                          {SPLIT_LABELS[result.splitMode]}).
                        </p>
                      )}
                      {result?.note && <p className="st-fallback">PNG로 저장했습니다. {result.note}.</p>}
                      {result?.saveError && (
                        <p className="st-fallback" title={result.saveError.detail}>
                          {result.parts > 1 && result.fellBack < result.parts ? `${result.parts}장 중 ${result.fellBack}장은 ` : ""}
                          고른 폴더에 저장하지 못해 다운로드 폴더로 받았습니다. {result.saveError.text}
                        </p>
                      )}
                      {result?.skipped?.length > 0 && (
                        <p className="st-skipped">열지 못해 뺀 사진: {result.skipped.join(", ")}</p>
                      )}
                      {result?.narrow?.length > 0 && <p className="st-skipped">폭이 달라 뺀 사진: {result.narrow.join(", ")}</p>}
                    </li>
                  );
                })}
              </ol>
            </>
          )}
          <div className="st-footer">
            {running ? (
              <button type="button" className="secondary" onClick={stop}>
                멈추기
              </button>
            ) : (
              <button type="button" onClick={start} disabled={!checkedCount}>
                {status === "done" ? "다시 만들기" : "만들기"}
              </button>
            )}
            <span className="st-muted">{footerText}</span>
          </div>
          <p className="st-save">{saveNote}</p>
        </section>
      )}

      <section className="st-notes">
        <h2>알아 둘 것</h2>
        <ul>
          <li>
            붙이는 순서는 윈도우 탐색기의 파일 이름순과 같습니다. 숫자는 크기대로(1, 2, 10) 놓고, 기호, 숫자, 영문, 한글
            순서입니다.
          </li>
          <li>폭은 폴더에서 가장 넓은 사진에 맞춥니다. 크기를 줄이지 않고, 좁은 사진은 가운데에 두고 양옆을 흰색으로 채웁니다.</li>
          <li>
            JPG는 사진에 알맞고 작습니다. JPG 한 장에는 높이 {number(JPG_MAX_SIDE)}px까지 담을 수 있어서, 그보다 긴 묶음은
            사진과 사진 사이에서 나눠 여러 장(1_1.jpg, 1_2.jpg …)으로 저장합니다. 폭이 넓으면 한 장의 높이가 더
            짧아집니다. 사진 한 장이 그보다 길면 그 사진만 중간에서 자릅니다. 나누지 않기로 하면 PNG 한 장으로 저장하고,
            폭이 {number(JPG_MAX_SIDE)}px을 넘는 묶음도 PNG로 저장합니다. 큰 묶음을 JPG로 만들 때는 메모리를 많이 씁니다.
          </li>
          <li>
            나누는 방법은 둘입니다. 균등하게는 장마다 비슷한 길이로, 최대 + 나머지는 앞에서부터 한 장에 사진을 담을 수 있는
            만큼 담고 남은 사진을 마지막 장에 담습니다. 장수는 같습니다.
          </li>
          <li>
            PNG는 화질을 하나도 잃지 않지만 사진에서는 JPG보다 훨씬 큽니다. 색 글자가 많은 그림은 PNG가 더 또렷합니다. 이미
            만든 PNG는 <a href={`${import.meta.env.BASE_URL}convert/`}>사진 형식 바꾸기</a>에서 JPG로 바꿀 수 있습니다.
          </li>
          <li>
            사진 고르기는 고른 사진을 한 장으로 붙입니다. 처음에는 파일 이름순으로 놓고, 끌어서 옮기거나 ↑ ↓로 순서를
            바꿉니다. 브라우저가 고른 사진의 폴더에 쓸 권한은 주지 않아서, 만들 때 저장할 자리를 한 번 묻습니다.
          </li>
          <li>
            폴더를 한 번 고르면 다음에 열 때 "○○ 다시 열기" 단추가 나옵니다. 누르면 그 폴더를 바로 다시 엽니다(브라우저가
            허용할지 한 번 물을 수 있습니다). 저장한 그림은 결과 줄의 "보기"로 새 탭에서 확인합니다.
          </li>
          <li>
            폴더 하나나 사진들을 이 화면에 끌어다 놓아도 됩니다. 끌어다 놓은 폴더는 만들기를 누를 때 그 폴더에 저장해도
            되는지 브라우저가 한 번 묻습니다. 끌어다 놓은 사진은 사진 고르기와 같고, 고른 사진이 있으면 그 뒤에 더합니다.
          </li>
          <li>
            만든 그림에는 이 화면이 만들었다는 보이지 않는 표시를 넣습니다. 고른 폴더에 같은 이름의 파일이 있을 때, 표시가
            있는 그림(이 화면이 전에 만든 것)은 붙일 사진에서 빼고 새 그림으로 덮어씁니다. 표시가 없는 파일은 덮어쓰지 않고
            새 그림의 이름에 번호를 붙입니다(1 (2).jpg). 표시를 넣기 전에 만든 <code>_합본</code> 그림은 이름으로 알아봅니다.
          </li>
          <li>다 만들기 전에 멈추면 원래 파일은 그대로 남습니다. 여러 장으로 나눠 저장하다 멈추면 그때까지 저장한 장은 남습니다.</li>
          <li>
            고른 폴더에 저장하지 못하면 잠깐 뒤 다시 해 보고, 그래도 안 되면 다운로드 폴더로 받습니다. 백신이나 클라우드
            백업 같은 다른 프로그램이 그 파일을 잡고 있을 때 생깁니다.
          </li>
          <li>고른 폴더 자체의 사진은 브라우저가 그 위 폴더 이름을 알려 주지 않아, 이름 방식과 상관없이 고른 폴더 이름으로 저장합니다.</li>
          <li>바탕화면·문서·다운로드 폴더 자체는 크롬·엣지가 고르지 못하게 막습니다. 그 안의 폴더를 고르세요.</li>
          <li>JPG·PNG·WebP·GIF·BMP를 붙입니다. 아이폰 원본(HEIC)과 TIFF는 브라우저가 열지 못해 빼고 붙입니다.</li>
          <li>
            웹 페이지의 사진은 <a href={`${import.meta.env.BASE_URL}photo-saver/`}>페이지 도우미</a> 확장
            프로그램으로 받으면 페이지 순서대로 번호가 붙어 그대로 붙일 수 있습니다.
          </li>
        </ul>
      </section>
    </main>
  );
}
