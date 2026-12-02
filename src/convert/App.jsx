import { useEffect, useRef, useState } from "react";
import { download } from "../shared/download.js";
import { inHeldFolder, partRange } from "../shared/fileNames.js";
import { fileSize, number } from "../shared/format.js";
import { SPLIT_EXAMPLES, SPLIT_LABELS, SPLIT_MODES } from "../shared/imageInfo.js";
import { DEFAULT_JPG_QUALITY, JPG_QUALITIES } from "../shared/jpgQuality.js";
import { explainSaveError, fileExists, removeEmptyFile, SAVE_TRIES, saveToFile, saveToFolder } from "../shared/saveToFolder.js";
import { HUB_URL } from "../shared/site.js";
import { jpegQualityText, jpegQualityTitle } from "../shared/jpegQuality.js";
import { useJpegQualities } from "../shared/useJpegQualities.js";
import {
  addFile,
  directionOf,
  folderKey,
  groupFileList,
  measureFiles,
  outNames,
  pickedScan,
  planFolders,
  scanDirectory,
} from "./folders.js";
import { cancelJob, runJob } from "./jobs.js";
import { DEFAULT_TARGET, SOURCES, TARGETS } from "./formats.js";
import {
  WRITE_BLOCKED_NOTE,
  askToWrite,
  canPickFolder,
  canWriteNow,
  isWriteBlockedError,
  pickFolder as chooseFolder,
  pickSaveFolder,
  reopenFolder,
} from "../shared/folderAccess.js";
import { forgetFolder, recallFolder, rememberFolder } from "../shared/lastFolder.js";
import { fileIn, viewFile } from "../shared/viewFile.js";
import { dropRepeatedNames, dropTarget } from "../shared/dropItems.js";
import { useFileDrop } from "../shared/useFileDrop.js";
import { moveToKeep } from "../shared/keepOriginal.js";

// localStorage 키는 기능 이름을 앞에 붙여 다른 기능과 겹치지 않게 한다
const STORAGE_KEY = "playground.convert.v1";
// 고를 수 있는 품질(shared/jpgQuality.js의 JPG_QUALITIES, JPG·WebP)의 설명. 기본값도 거기 있다 (처음엔 100이었다가 95로 바꿨고, 2026-12-02에 다시 100으로 했다).
// JPG의 줄어드는 정도는 PNG 사진(3840×2160 두 장)을 바꿔 잰 어림이다. 85는 재지 않았고, 90(13%)과 전에 있던 80(9%) 사이로 어림했다.
// WebP는 재지 않아 크기는 적지 않는다
const QUALITY_HINTS = {
  100: ["화질이 원본과 거의 같습니다.", " PNG 사진은 60%쯤으로 줄어듭니다."],
  95: ["눈으로 구분하기 어렵습니다.", " PNG 사진은 20%쯤으로 줄어듭니다."],
  90: ["흔히 쓰는 값입니다.", " PNG 사진은 13%쯤으로 줄어듭니다."],
  85: ["확대하면 차이가 보일 수 있습니다.", " PNG 사진은 11%쯤으로 줄어듭니다."],
};
const qualityHint = (value, target) => {
  // 크롬은 WebP 100을 무손실로 만든다 (화소가 원본과 같다. 사진 자르기 시험에서 확인. 2026-12-01)
  if (target.key === "webp" && value === 100) return "무손실입니다. 화소가 원본과 같고, 용량은 95의 몇 배가 됩니다.";
  const [what, size] = QUALITY_HINTS[value] ?? ["", ""];
  return target.key === "jpg" ? what + size : what;
};
const QUALITIES = JPG_QUALITIES.map((value) => ({ value }));

// 만들 형식 한 장에 담기에 너무 긴 그림(JPG 65,500px, WebP 16,383px 넘음)은 여러 장으로 나누거나(기본) 바꾸지 않는다.
// 나누는 방법은 균등하게(기본) · 최대 + 나머지 (shared/imageInfo.js의 SPLIT_MODES)

// 설정: { target: 만들 형식(formats.js TARGETS의 key), sources: 바꿀 파일의 형식(formats.js SOURCES의 key들), quality: JPG·WebP 품질,
//   split: 너무 긴 그림을 여러 장으로 나눌지, splitMode: 나누는 방법(shared/imageInfo.js SPLIT_MODES) }.
// 2026-11-30 전의 설정(direction)은 옮기지 않는다 (없어진 값은 기본값으로: CLAUDE.md "반드시 지킬 것")
function loadSettings() {
  const settings = {
    target: DEFAULT_TARGET,
    sources: SOURCES.map((source) => source.key),
    quality: DEFAULT_JPG_QUALITY,
    split: true,
    // 2026-12-02부터 기본은 최대 + 나머지, 원본 옮기기 켬 (사용자가 기본값 고르기 페이지에서 골랐다)
    splitMode: "max",
    // 바꾼 뒤 원본을 그 폴더 안의 "원본" 폴더로 옮기기 (2026-12-01. 처음 값은 끔이었다가 2026-12-02부터 켬)
    moveOriginal: true,
    // JPG로 바꿀 때 JPG도 품질만 바꿔 원본 자리에 다시 저장하기 (2026-12-02, 처음 값 끔)
    sameJpg: false,
    // JPG마다 저장된 품질 보기 (2026-12-02 사용자 요청, 처음 값 켬)
    showJpgQuality: true,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (TARGETS.some((t) => t.key === saved?.target)) settings.target = saved.target;
    if (Array.isArray(saved?.sources)) settings.sources = SOURCES.map((source) => source.key).filter((key) => saved.sources.includes(key));
    if (JPG_QUALITIES.includes(saved?.quality)) settings.quality = saved.quality;
    if (typeof saved?.split === "boolean") settings.split = saved.split;
    if (SPLIT_MODES.includes(saved?.splitMode)) settings.splitMode = saved.splitMode;
    if (typeof saved?.moveOriginal === "boolean") settings.moveOriginal = saved.moveOriginal;
    if (typeof saved?.sameJpg === "boolean") settings.sameJpg = saved.sameJpg;
    if (typeof saved?.showJpgQuality === "boolean") settings.showJpgQuality = saved.showJpgQuality;
  } catch {
    // 저장소를 못 쓰는 환경(사생활 보호 모드 등)이면 기본값으로 시작한다
  }
  return settings;
}

// 크롬·엣지는 고른 폴더에 바로 쓸 수 있다(File System Access API). 다른 브라우저는 폴더를 읽기만 한다

// 결과를 기억할 이름. 폴더 경로와 파일 이름으로 만든다
const itemKey = (folder, item) => `${folder.path.join("/")}/${item.name}`;

// 바꿀 것이 한 장뿐이고 결과도 한 장이면 그 파일 (아니면 null).
// 파일을 직접 골랐을 때 이러면 저장할 폴더 대신 저장 창으로 자리와 이름을 묻는다 (2026-12-01 사용자 결정)
const singleOf = (items) => (items.length === 1 && !items[0].exists && !items[0].tooLong && items[0].outs.length === 1 ? items[0] : null);

// onView(name): 저장한 그림을 새 탭에서 연다 (2026-12-01. 다운로드로 받은 것은 폴더에 없어 단추를 보이지 않는다)
function ResultText({ result, exists, tooLong, to, onView }) {
  if (!result) {
    if (exists) return <span className="cv-warn">같은 이름의 {to}가 이미 있어 건너뜁니다</span>;
    return tooLong ? <span className="cv-warn">{to} 한 장보다 길어 바꾸지 않습니다</span> : null;
  }
  if (result.type === "done") {
    // 단색이나 글자가 많은 그림은 JPG가 PNG보다 커지기도 한다. 그런 결과는 눈에 띄게 알린다
    const bigger = result.to > result.from;
    const viewable = result.savedTo === "folder" && !result.saveError;
    return (
      <>
        <span className={bigger ? "cv-warn" : "cv-ok"}>
          {result.savedTo === "folder" ? "저장함" : "다운로드함"} · {fileSize(result.from)} → {fileSize(result.to)} (
          {Math.round((result.to / result.from) * 100)}%){result.parts > 1 && ` · ${result.parts}장으로 나눔`}
          {bigger && " · 원본보다 커졌습니다"}
          {result.kept && ` · 원본은 원본/${result.kept}`}
        </span>
        {result.keepError && <span className="cv-warn"> · 원본을 옮기지 못했습니다: {result.keepError}</span>}
        {viewable &&
          result.names.map((name, k) => (
            <button key={name} type="button" className="cv-view" title={`${name} 파일을 새 탭에서 엽니다`} onClick={() => onView(result, name)}>
              {result.names.length > 1 ? `보기 ${k + 1}` : "보기"}
            </button>
          ))}
      </>
    );
  }
  if (result.type === "skipped") return <span className="cv-warn">건너뜀: 같은 이름의 {to}가 이미 있습니다</span>;
  if (result.type === "long") return <span className="cv-warn">건너뜀: {to} 한 장보다 깁니다</span>;
  if (result.type === "cancelled") return <span>멈춤</span>;
  return <span className="cv-error">바꾸지 못함: {result.message}</span>;
}

export default function App() {
  const [settings, setSettings] = useState(loadSettings);
  // 고른 폴더: { name, folders: [{ path, dir, files }] (folders.js scanDirectory), canSave: 원본 옆에 저장할 수 있는지 }.
  // 끌어다 놓은 폴더는 읽을 수만 있어 canSave가 "ask"다: 바꾸기를 누를 때 그 폴더(root)에 저장해도 되는지 브라우저가 묻는다.
  // 파일을 직접 골랐으면(끌어다 놓은 파일도) picked가 붙고 폴더가 하나뿐이다 (folders.js pickedScan). 저장할 곳은 바꿀 때 묻는다
  const [source, setSource] = useState(null);
  // JPG 품질만 바꾸기는 폴더를 골랐을 때만 한다 (원본을 그 폴더 안의 "원본" 폴더로 옮겨야 한다. 고른 파일은 그 폴더에 쓸 권한이 없다)
  const sameJpg = settings.sameJpg && !source?.picked;
  const direction = directionOf(settings.target, settings.sources, { sameJpg });
  const target = direction.target;
  const quality = QUALITIES.find((q) => q.value === settings.quality) ?? QUALITIES.find((q) => q.value === DEFAULT_JPG_QUALITY);
  // 그 형식 한 장에 담을 수 있는 높이에 한계가 있는지 (PNG는 없어 나누기 옵션을 보이지 않는다)
  const limited = Number.isFinite(target.maxSide);
  // 체크를 끈 파일(itemKey). 폴더나 파일을 새로 고르면 모두 다시 켠다.
  // 폴더를 고른 뒤 바꿀 파일만 골라 둘 수 있다. 그러면 묻지 않고 원래 자리에 저장한다
  const [off, setOff] = useState(() => new Set());
  const [status, setStatus] = useState("idle"); // idle · scanning · ready · running · done
  // 파일마다의 결과 { [itemKey]: done · skipped · error · cancelled }
  const [results, setResults] = useState({});
  // { key: 지금 바꾸는 파일, done: 끝낸 파일 수, total: 바꿀 파일 수, fraction: 이 파일 안의 비율, text }
  const [progress, setProgress] = useState(null);
  const [notice, setNotice] = useState("");
  // 브라우저가 폴더에 쓰기를 막아 두었으면(회사 PC 정책 등) 읽기만 하고 결과는 다운로드로 받는다
  const [writeBlocked, setWriteBlocked] = useState(false);
  // 지난번에 고른 폴더 (shared/lastFolder.js). 있으면 "다시 열기" 단추를 보인다
  const [lastDir, setLastDir] = useState(null);
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  // 파일을 직접 골랐을 때, 바꾸기를 누르고 고른 저장 폴더. 한 장만 바꿀 때는 저장 창에서 고른 파일(pickedFileRef)
  const pickedDirRef = useRef(null);
  const pickedFileRef = useRef(null);
  // 이번에 원본 옆에 저장할 수 있는지 (끌어다 놓은 폴더는 바꾸기를 누를 때 물어서 정한다)
  const canSaveRef = useRef(false);
  const allRef = useRef(null);
  const stopRef = useRef(false);
  // 폴더에 쓰는 중인 스트림. 멈추기를 누르면 그만 쓰게 한다
  const savingRef = useRef(null);
  const running = status === "running";
  const busy = running || status === "scanning";
  // 저장 창을 띄울 수 있는지 (크롬·엣지, 쓰기를 막아 두지 않은 브라우저)
  const canAskFile = typeof window.showSaveFilePicker === "function" && !writeBlocked;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // 저장 실패는 무시한다. 화면에서는 계속 쓸 수 있다
    }
  }, [settings]);

  useEffect(() => {
    recallFolder("convert").then(setLastDir);
  }, []);

  // 고른(끌어다 놓은) 폴더를 다음에 다시 열 수 있게 기억한다
  function remember(dir) {
    rememberFolder("convert", dir);
    setLastDir(dir);
  }

  // 바꾸는 동안 탭을 닫거나 새로 고치려 하면 브라우저가 한 번 묻게 한다
  useEffect(() => {
    if (!running) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  function open(scan, canSave) {
    setSource({ ...scan, canSave });
    // 원본을 옮겨 둔 폴더("원본"·"지운 사진")의 파일은 처음부터 끈다
    setOff(new Set(scan.folders.filter((folder) => inHeldFolder(folder.path)).flatMap((folder) => folder.files.map((item) => itemKey(folder, item)))));
    setResults({});
    setProgress(null);
    setStatus("ready");
  }

  async function pickFolder() {
    setNotice("");
    if (!canPickFolder()) {
      inputRef.current.click();
      return;
    }
    const chosen = await chooseFolder({ id: "convert", startIn: "pictures", blocked: writeBlocked });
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
      const scan = await measureFiles(await scanDirectory(dir), direction);
      const { writable } = chosen;
      open(scan, writable);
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
      forgetFolder("convert");
      setLastDir(null);
      return;
    }
    setStatus("scanning");
    try {
      open(await measureFiles(await scanDirectory(opened.dir), direction), opened.writable);
    } catch (err) {
      setSource(null);
      setStatus("idle");
      setNotice(`폴더를 읽지 못했습니다. ${err.message}`);
    }
  }

  // 고른 파일들의 그림 크기를 읽은 뒤 목록에 올린다 (너무 길어 여러 장으로 나눌 파일을 미리 알려고)
  async function openMeasured(scan, canSave) {
    setStatus("scanning");
    try {
      open(await measureFiles(scan, direction), canSave);
    } catch (err) {
      setSource(null);
      setStatus("idle");
      setNotice(`파일을 읽지 못했습니다. ${err.message}`);
    }
  }

  function onFiles(e) {
    const files = [...e.target.files];
    e.target.value = "";
    if (files.length) openMeasured(groupFileList(files), false);
  }

  // 폴더 대신 바꿀 파일을 직접 고른다
  async function pickFiles() {
    setNotice("");
    if (typeof window.showOpenFilePicker !== "function") {
      fileInputRef.current.click();
      return;
    }
    let handles;
    try {
      handles = await window.showOpenFilePicker({
        id: "convert-files",
        startIn: "pictures",
        multiple: true,
        types: [{ description: `${direction.from} 그림`, accept: direction.accept }],
      });
    } catch (err) {
      if (err.name === "AbortError") return; // 고르지 않고 닫음
      setNotice(`파일을 열지 못했습니다. ${err.message}`);
      return;
    }
    openMeasured(pickedScan(handles.map((handle) => ({ name: handle.name, handle }))), false);
  }

  function onPickedFiles(e) {
    const files = [...e.target.files];
    e.target.value = "";
    if (files.length) openMeasured(pickedScan(files.map((file) => ({ name: file.name, file }))), false);
  }

  // 화면에 끌어다 놓은 폴더 하나(그 안의 폴더까지)나 파일들을 연다. 폴더는 "폴더 고르기", 파일은 "파일 고르기"와 같다.
  // 끌어다 놓은 폴더는 읽을 수만 있어서, 저장해도 되는지는 바꾸기를 누를 때 묻는다
  async function onDropped(dataTransfer) {
    setNotice("");
    const dropped = await dropTarget(dataTransfer);
    if (!dropped) return;
    if (dropped.notice) {
      setNotice(dropped.notice);
      return;
    }
    if (dropped.files) {
      // 서로 다른 폴더의 같은 이름 파일을 한꺼번에 놓았으면 처음 것만 받는다
      const { files, repeated } = dropRepeatedNames(dropped.files);
      if (repeated) setNotice(`이름이 같은 파일 ${number(repeated)}개는 뺐습니다. 결과를 한 폴더에 같은 이름으로 저장해서 하나만 바꿀 수 있습니다.`);
      openMeasured({ ...pickedScan(files), name: "끌어다 놓은 파일" }, false);
      return;
    }
    setStatus("scanning");
    try {
      const scan = await measureFiles(await scanDirectory(dropped.dir), direction);
      const writable = !writeBlocked && (await canWriteNow(dropped.dir));
      open({ ...scan, root: dropped.dir }, writable || (writeBlocked ? false : "ask"));
      remember(dropped.dir);
    } catch (err) {
      setSource(null);
      setStatus("idle");
      setNotice(`폴더를 읽지 못했습니다. ${err.message}`);
    }
  }
  const dragging = useFileDrop(onDropped, busy);

  // 작업자가 알려 오는 진행을 이 파일 안의 비율과 글로 바꾼다
  const describe = ({ phase, part, parts }) => {
    if (phase === "open") return { fraction: 0.1, text: "여는 중" };
    if (phase === "find") return { fraction: 0.2, text: "자를 자리 찾는 중" };
    const which = parts > 1 ? ` (${part}/${parts}장)` : "";
    return { fraction: 0.3 + (0.6 * (part - 1)) / parts, text: `${direction.to}로 만드는 중${which}` };
  };

  // 하나라도 이미 있는 이름이 있나
  const anyExists = async (dir, names) => (await Promise.all(names.map((name) => fileExists(dir, name)))).some(Boolean);

  // 파일 하나를 바꿔 원본과 같은 폴더에 저장한다. 그 폴더에 쓸 수 없으면(또는 끝내 저장하지 못하면) 다운로드로 받는다.
  // 파일을 직접 골랐으면 바꾸기를 누를 때 고른 폴더에 저장한다.
  // 너무 길어 여러 장으로 나눴으면 이름에 번호를 붙여(x_1.jpg …) 모두 저장한다. 끝내 저장하지 못한 장만 다운로드로 받는다
  // 바꾼 뒤 원본을 그 폴더 안의 "원본" 폴더로 옮긴다 (옵션. 원본 옆에 저장했을 때만: 고른 파일은 그 폴더에 쓸 권한이 없다)
  async function keepOriginal(folder, item, dir) {
    if (!settings.moveOriginal || item.replace || source.picked || !item.source.handle || dir !== folder.dir) return {};
    try {
      return { kept: await moveToKeep(dir, item.source.handle) };
    } catch (err) {
      return { keepError: explainSaveError(err).text };
    }
  }

  async function convertOne(folder, item, report) {
    // 저장 창에서 고른 파일 (파일을 직접 골랐고 바꿀 것이 한 장일 때)
    const toFile = pickedFileRef.current;
    let dir = null;
    if (source.picked) dir = pickedDirRef.current;
    else if (canSaveRef.current) dir = folder.dir;
    // 폴더를 읽은 뒤에 같은 이름의 파일이 생겼을 수도 있다. 덮어쓰지 않도록 바꾸기 전에 한 번 더 본다
    // (JPG 품질만 바꾸기는 원본과 같은 이름이라 보지 않는다)
    if (dir && !item.replace && (await anyExists(dir, item.outs))) return { type: "skipped" };
    const file = item.source.file ?? (await item.source.handle.getFile());
    const options = { target: target.key, quality: settings.quality, split: settings.split && !item.replace, splitMode: settings.splitMode };
    const made = await runJob(file, options, (p) => report(describe(p)));
    if (made.type !== "done") return made;
    // 크기를 미리 읽지 못했으면(머리가 이상한 파일) 장수가 계획과 다를 수 있다. 그때는 새 이름들이 있는지 다시 본다
    const names = outNames(item.out, made.parts.length);
    if (dir && names.length !== item.outs.length && (await anyExists(dir, names))) return { type: "skipped" };
    const to = made.parts.reduce((sum, part) => sum + part.blob.size, 0);
    const result = { type: "done", from: file.size, to, parts: names.length, names };
    const saving = (which = "") => ({
      stopped: () => stopRef.current,
      hold: (writable) => {
        savingRef.current = writable;
      },
      onTry: (n) => report({ fraction: 0.9, text: `${n === 1 ? "저장하는 중" : `다시 저장하는 중 (${n}/${SAVE_TRIES})`}${which}` }),
    });
    if (toFile) {
      if (names.length > 1) {
        // 크기를 미리 읽지 못한 그림이 여러 장으로 나뉘었다. 파일 하나에 담을 수 없어 다운로드로 받는다
        made.parts.forEach((part, k) => download(part.blob, names[k]));
        const saveError = { text: `길어서 ${names.length}장으로 나뉘어 파일 하나에 담을 수 없었습니다.` };
        return { ...result, savedTo: "download", toFile: true, fellBack: names.length, saveError };
      }
      const saved = await saveToFile(toFile, made.parts[0].blob, saving());
      if (saved.cancelled) return { type: "cancelled" };
      if (!saved.ok) {
        download(made.parts[0].blob, names[0]);
        return { ...result, savedTo: "download", toFile: true, fellBack: 1, saveError: explainSaveError(saved.error) };
      }
      // 저장 창에서 이름을 바꿨을 수 있다
      return { ...result, names: [toFile.name], savedTo: "folder", file: toFile };
    }
    if (!dir) {
      made.parts.forEach((part, k) => download(part.blob, names[k]));
      return { ...result, savedTo: "download" };
    }
    if (item.replace) return replaceOriginal(dir, item, made.parts[0].blob, result, saving());
    let saveError = null;
    let fellBack = 0;
    for (const [k, part] of made.parts.entries()) {
      const which = names.length > 1 ? ` (${k + 1}/${names.length}장)` : "";
      const saved = await saveToFolder(dir, names[k], part.blob, saving(which));
      if (saved.cancelled) return { type: "cancelled" };
      if (!saved.ok) {
        download(part.blob, names[k]);
        saveError ??= explainSaveError(saved.error);
        fellBack++;
      }
    }
    // dir: 저장한 폴더 (결과 줄의 "보기"가 쓴다)
    if (!fellBack) return { ...result, savedTo: "folder", dir, ...(await keepOriginal(folder, item, dir)) };
    return { ...result, savedTo: fellBack === names.length ? "download" : "folder", saveError, fellBack };
  }

  // JPG 품질만 바꾸기: 원본을 그 폴더 안의 "원본" 폴더로 옮기고, 바꾼 JPG를 원본 자리에 같은 이름으로 저장한다 (2026-12-02 사용자 결정,
  // 사진 자르기의 "원본 자리에 같은 이름으로"와 같은 방식). 원본을 지우지 않는다. 원본을 옮기지 못하면 저장하지 않는다.
  // 저장하지 못했거나 멈췄으면 원본을 제자리로 돌려놓는다(저장하지 못한 것은 다운로드로 받는다). 원본 파일은 바꾸기 전에 다 읽어 두었다
  async function replaceOriginal(dir, item, blob, result, saving) {
    const handle = item.source.handle;
    let kept;
    try {
      kept = await moveToKeep(dir, handle);
    } catch (err) {
      return { type: "error", message: `원본을 "원본" 폴더로 옮기지 못해 저장하지 않았습니다 (${explainSaveError(err).text})` };
    }
    const saved = await saveToFolder(dir, item.out, blob, saving);
    if (saved.ok) return { ...result, savedTo: "folder", dir, kept, replaced: true };
    let back = "";
    try {
      await handle.move(dir, item.name);
    } catch (err) {
      back = ` 원본을 제자리로 돌려놓지 못했습니다. "원본/${kept}"에 있습니다 (${explainSaveError(err).text}).`;
    }
    if (saved.cancelled) return back ? { type: "error", message: `멈췄습니다.${back}` } : { type: "cancelled" };
    download(blob, item.out);
    const saveError = explainSaveError(saved.error);
    return { ...result, savedTo: "download", fellBack: 1, saveError: back ? { ...saveError, text: `${saveError.text}${back}` } : saveError };
  }

  // 저장한 그림을 새 탭에서 연다 (저장 창에서 고른 파일이나, 저장한 폴더의 그 이름)
  async function view(result, name) {
    const opened = await viewFile(result.file ? () => result.file.getFile() : fileIn(result.dir, name));
    if (!opened) setNotice(`"${name}" 파일을 열지 못했습니다. 파일을 옮겼거나 브라우저가 새 탭을 막았습니다.`);
  }

  async function start() {
    const jobs = planFolders(source, direction, settings.split)
      .flatMap((folder) => folder.items.map((item) => ({ folder, item, key: itemKey(folder, item) })))
      .filter((job) => !off.has(job.key));
    // 저장할 곳을 묻는 창은 버튼을 누른 바로 그때만 띄울 수 있어서 맨 먼저 한다
    let pickedDir = null;
    let pickedFile = null;
    let canSave = source.canSave === true;
    const one = source.picked && canAskFile ? singleOf(jobs.map((job) => job.item)) : null;
    if (one) {
      // 한 장만 바꿀 때는 저장 창으로 자리와 이름을 묻는다. 그 파일이 있는 폴더에서 열린다
      try {
        pickedFile = await window.showSaveFilePicker({
          id: "convert-save-file",
          suggestedName: one.out,
          startIn: one.source.handle ?? "pictures",
          types: [{ description: target.label, accept: { [target.type]: [`.${target.ext}`] } }],
        });
      } catch (err) {
        if (err.name === "AbortError") return; // 고르지 않고 닫음
        // 창을 띄우지 못하면(파일 쓰기를 막아 둔 브라우저 등) 다운로드로 받는다. 쓰기가 막힌 것이면 다음부터 묻지 않는다
        if (isWriteBlockedError(err)) setWriteBlocked(true);
      }
    } else if (source.picked) {
      // 파일을 직접 골랐으면 그 폴더에 쓸 권한이 없어 저장할 폴더를 한 번 묻는다. 첫 파일이 있는 폴더에서 열린다
      const where = await pickSaveFolder({ id: "convert-save", startIn: source.folders[0].files[0]?.handle ?? "pictures", blocked: writeBlocked });
      if (where.cancelled) return; // 고르지 않고 닫음
      if (where.blocked) setWriteBlocked(true); // 쓰기가 막힌 것을 이번에 알았다. 이번 것도 다음 것도 다운로드로 받는다
      pickedDir = where.dir ?? null;
    } else if (source.canSave === "ask") {
      // 끌어다 놓은 폴더: 이 폴더에 저장해도 되는지 브라우저가 묻는다. 허락하지 않으면 다운로드로 받는다
      canSave = await askToWrite(source.root);
      if (canSave) setSource((s) => ({ ...s, canSave: true }));
    }
    pickedDirRef.current = pickedDir;
    pickedFileRef.current = pickedFile;
    canSaveRef.current = canSave;
    stopRef.current = false;
    setStatus("running");
    setResults({});
    for (const [done, { folder, item, key }] of jobs.entries()) {
      if (stopRef.current) break;
      const at = { key, done, total: jobs.length };
      let result;
      if (item.exists) {
        result = { type: "skipped" };
      } else if (item.tooLong) {
        // 너무 긴 그림은 나누지 않기로 했다 (열지도 않는다)
        result = { type: "long" };
      } else {
        setProgress({ ...at, fraction: 0, text: "여는 중" });
        try {
          result = await convertOne(folder, item, (p) => setProgress({ ...at, ...p }));
        } catch (err) {
          result = { type: "error", message: err.message };
        }
      }
      setResults((all) => ({ ...all, [key]: result }));
      // 저장한 파일을 폴더 목록에 적어 둔다. 다시 돌리면 이미 있는 것으로 보고 건너뛴다.
      // 파일을 직접 골랐을 때는 적지 않는다. 다음에 다른 폴더를 고를 수 있어, 있는지는 고른 폴더에서 그때 본다
      // (품질만 바꾼 JPG는 원본과 같은 이름이라 이미 목록에 있다. 또 적으면 줄이 둘이 된다)
      if (result.savedTo === "folder" && !source.picked && !result.replaced) {
        setSource((s) => result.names.reduce((scan, name) => addFile(scan, folder.path, name), s));
      }
      // 품질만 바꿔 원본 자리에 저장한 JPG는 체크를 끈다. 다시 누르면 바꾼 것을 또 바꾸게 된다
      if (result.replaced) setOff((now) => new Set(now).add(key));
      if (result.type === "cancelled") break;
    }
    // 저장 창은 새 이름을 고르면 빈 파일을 먼저 만든다. 바꾸지 못했거나 멈췄으면 그 빈 파일을 지운다
    if (pickedFile) await removeEmptyFile(pickedFile);
    setProgress(null);
    setStatus("done");
  }

  function stop() {
    stopRef.current = true;
    cancelJob();
    // 폴더에 쓰는 중이면 그만 쓴다. 쓰다 만 임시 파일은 브라우저가 버린다
    savingRef.current?.abort(new DOMException("멈춤", "AbortError")).catch(() => {});
  }

  // 방향이나 품질을 바꾸면 지난 결과는 지운다. 남겨 두면 다른 설정으로 만든 결과처럼 보인다
  // 만들 형식이나 바꿀 파일의 형식을 바꾸면 새로 바꿀 파일의 그림 크기를 읽는다 (여러 장으로 나눌 파일을 미리 알려고. 이미 읽은 파일은 다시 읽지 않는다)
  useEffect(() => {
    if (!source || status !== "ready") return;
    let gone = false;
    measureFiles(source, direction).then((measured) => {
      if (gone) return;
      const changed = measured.folders.some((folder, k) => folder.files.some((file, j) => file !== source.folders[k].files[j]));
      // 재는 동안 다른 폴더나 파일을 열었으면 버린다. 안 그러면 화면이 옛 폴더로 되돌아간다 (2026-12-01 검토에서 찾음)
      if (changed) setSource((now) => (now === source ? measured : now));
    });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [direction.key]);

  // 바꿀 파일의 형식 하나를 켜고 끈다
  const toggleSource = (key) =>
    changeSettings({ sources: settings.sources.includes(key) ? settings.sources.filter((k) => k !== key) : [...settings.sources, key] });

  function changeSettings(patch) {
    setSettings((s) => ({ ...s, ...patch }));
    if (status === "done") {
      setResults({});
      setStatus("ready");
    }
  }

  function toggleFile(key) {
    setOff((set) => {
      const next = new Set(set);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  // 폴더 체크박스: 그 폴더의 파일이 모두 켜져 있으면 모두 끄고, 하나라도 꺼져 있으면 모두 켠다
  function toggleFolder(folder) {
    const keysOf = folder.items.map((item) => itemKey(folder, item));
    setOff((set) => {
      const next = new Set(set);
      const allOn = keysOf.every((key) => !next.has(key));
      for (const key of keysOf) {
        if (allOn) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }

  const folders = source ? planFolders(source, direction, settings.split) : [];
  const keys = folders.map(folderKey);
  const allKeys = folders.flatMap((folder) => folder.items.map((item) => itemKey(folder, item)));
  // JPG의 저장된 품질 (shared/jpegQuality.js). 품질만 바꿔 원본 자리에 다시 저장한 JPG는 그 자리의 새 파일을 읽는다
  // (원본의 핸들은 "원본" 폴더로 옮겨진 파일을 가리킨다)
  const replaced = (folder, item) => item.replace && results[itemKey(folder, item)]?.type === "done" && folder.dir;
  const qualityKey = (folder, item) => `${itemKey(folder, item)}${replaced(folder, item) ? "|done" : ""}`;
  const loadFor = (folder, item) => () =>
    replaced(folder, item)
      ? folder.dir.getFileHandle(item.name).then((handle) => handle.getFile())
      : item.source.file
        ? Promise.resolve(item.source.file)
        : item.source.handle.getFile();
  const qualities = useJpegQualities(
    folders.flatMap((folder) => folder.items.map((item) => ({ key: qualityKey(folder, item), name: item.name, load: loadFor(folder, item) }))),
    settings.showJpgQuality,
  );
  const fileCount = allKeys.length;
  // 체크해 둔 파일
  const chosen = folders.flatMap((folder) => folder.items.filter((item) => !off.has(itemKey(folder, item))));
  const existingCount = chosen.filter((item) => item.exists).length;
  // 너무 길어 여러 장으로 나눌 파일 수 (건너뛸 파일은 빼고)
  const splitCount = chosen.filter((item) => !item.exists && item.outs.length > 1).length;
  // 너무 길어 바꾸지 않을 파일 수 (나누지 않기로 했을 때)
  const longCount = chosen.filter((item) => item.tooLong).length;
  const all = Object.values(results);
  const made = all.filter((r) => r.type === "done");
  const skippedCount = all.filter((r) => r.type === "skipped").length;
  const longSkipped = all.filter((r) => r.type === "long").length;
  const failedCount = all.filter((r) => r.type === "error").length;
  const fallbackCount = made.filter((r) => r.saveError).length;
  const biggerCount = made.filter((r) => r.to > r.from).length;
  const overall = progress ? (progress.done + progress.fraction) / progress.total : 0;

  // 모두 고르기 체크박스는 일부만 골랐을 때 가운데 줄(indeterminate)로 보인다. 이 상태는 HTML 속성이 없어 직접 넣는다
  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = chosen.length > 0 && chosen.length < fileCount;
  });

  function toggleAll() {
    setOff(chosen.length === fileCount ? new Set(allKeys) : new Set());
  }

  let saveNote;
  if (source?.picked && canAskFile && singleOf(chosen)) {
    saveNote = "바꿀 때 저장 창으로 저장할 자리와 이름을 묻습니다. 창은 그 파일이 있는 폴더에서 열립니다. 원본은 그대로 둡니다.";
  } else if (source?.picked && canPickFolder() && !writeBlocked) {
    saveNote = `바꿀 때 저장할 폴더를 묻습니다. 창은 첫 파일이 있는 폴더에서 열리고, 그 폴더를 그대로 고르면 원본 옆에 저장됩니다. 묻지 않고 원래 자리에 저장하려면 "폴더 고르기"로 폴더를 고른 뒤 바꿀 파일만 체크하세요.`;
  } else if (source?.canSave === "ask") {
    saveNote = "바꾸기를 누르면 이 폴더에 저장해도 되는지 브라우저가 묻습니다. 허용하면 바꾼 파일을 원본과 같은 폴더에 저장하고, 허용하지 않으면 다운로드 폴더로 받습니다. 원본은 그대로 둡니다.";
  } else if (source) {
    saveNote = source.canSave
      ? `바꾼 파일은 원본과 같은 폴더에 저장합니다. 원본은 그대로 둡니다.`
      : "다운로드 폴더로 받습니다. 브라우저가 여러 파일 다운로드를 물으면 허용을 눌러 주세요.";
  } else {
    saveNote =
      canPickFolder() && !writeBlocked
        ? `바꾼 파일은 원본과 같은 폴더에 저장합니다. 원본은 그대로 둡니다.`
        : "이 브라우저에서는 결과를 다운로드 폴더로 받습니다. 크롬·엣지에서는 원본과 같은 폴더에 바로 저장합니다.";
  }

  // JPG 품질만 바꾸기로 원본 자리에 저장할 파일이 있으면 알린다 (위의 "원본은 그대로 둡니다"와 다르다)
  const replaceCount = chosen.filter((item) => item.replace).length;
  if (source && replaceCount) saveNote += ` 다만 JPG ${number(replaceCount)}개는 품질만 바꿔 원본 자리에 같은 이름으로 저장하고, 원본은 그 폴더 안의 "원본" 폴더로 옮깁니다.`;

  let footerText = "";
  if (running) {
    footerText = `${(progress?.done ?? 0) + 1}/${progress?.total ?? chosen.length} · ${Math.floor(overall * 100)}%`;
  } else if (status === "done") {
    const parts = [`사진 ${number(all.length)}개 중 ${number(made.length)}개를 바꿨습니다`];
    if (made.length) {
      const from = made.reduce((sum, r) => sum + r.from, 0);
      const to = made.reduce((sum, r) => sum + r.to, 0);
      parts[0] += ` (${fileSize(from)} → ${fileSize(to)})`;
    }
    if (skippedCount) parts.push(`${number(skippedCount)}개는 이미 ${direction.to}가 있어 건너뛰었습니다`);
    if (longSkipped) parts.push(`${number(longSkipped)}개는 ${direction.to} 한 장보다 길어 건너뛰었습니다`);
    if (failedCount) parts.push(`${number(failedCount)}개는 바꾸지 못했습니다`);
    if (biggerCount) parts.push(`${number(biggerCount)}개는 원본보다 커졌습니다`);
    if (fallbackCount) {
      parts.push(`${number(fallbackCount)}개는 다운로드 폴더로 받았습니다. 브라우저가 여러 파일 다운로드를 물으면 허용을 눌러 주세요`);
    }
    footerText = `${parts.join(". ")}.`;
  } else if (chosen.length) {
    const count = chosen.length - existingCount - longCount;
    footerText = count ? `사진 ${number(count)}개를 바꿉니다.` : "바꿀 사진이 없습니다.";
    if (splitCount) footerText += ` ${number(splitCount)}개는 길어서 여러 장으로 나눕니다.`;
    if (existingCount) footerText += ` ${number(existingCount)}개는 이미 ${direction.to}가 있어 건너뜁니다.`;
    if (longCount) footerText += ` ${number(longCount)}개는 ${direction.to} 한 장보다 길어 건너뜁니다.`;
  }

  return (
    <main className={`container cv-page${dragging ? " dragging" : ""}`}>
      <a className="back-link" href={HUB_URL}>← Playground</a>
      <header>
        <h1>사진 형식 바꾸기</h1>
        <p className="subtitle">
          폴더를 고르면 그 폴더와 안의 폴더에 있는 사진을 JPG·PNG·WebP로 바꿔 원본과 같은 자리에 저장합니다. 바꿀 파일을
          직접 고르거나, 폴더나 파일을 이 화면에 끌어다 놓아도 됩니다. 사진은 이 PC 밖으로 나가지 않고 브라우저 안에서만
          처리합니다.
        </p>
      </header>

      <section className="card">
        <fieldset className="cv-options" disabled={running}>
          <legend>바꿀 형식</legend>
          {TARGETS.map((t) => (
            <label key={t.key}>
              <input type="radio" name="target" checked={target.key === t.key} onChange={() => changeSettings({ target: t.key })} />
              {t.label}
            </label>
          ))}
        </fieldset>
        <fieldset className="cv-options" disabled={running}>
          <legend>바꿀 파일</legend>
          {SOURCES.map((src) =>
            src.key === "jpg" && target.key === "jpg" ? (
              // JPG를 JPG로: 품질만 바꿔 원본 자리에 다시 저장한다 (2026-12-02). 설정은 바꿀 파일의 형식과 따로 둔다(formats.js directionOf)
              <label key={src.key} title={source?.picked ? "폴더를 골랐을 때만 됩니다 (원본을 그 폴더 안의 원본 폴더로 옮겨야 해서)" : "JPG를 고른 품질로 다시 저장해 원본 자리에 같은 이름으로 둡니다"}>
                <input
                  type="checkbox"
                  name="sources"
                  value={src.key}
                  checked={sameJpg}
                  disabled={Boolean(source?.picked)}
                  onChange={() => changeSettings({ sameJpg: !settings.sameJpg })}
                />
                JPG (품질만 바꾸기)
              </label>
            ) : (
              <label key={src.key} title={src.key === target.key ? `${target.label}로 바꿀 때는 ${src.label} 파일은 바꾸지 않습니다` : undefined}>
                <input
                  type="checkbox"
                  name="sources"
                  value={src.key}
                  checked={src.key !== target.key && settings.sources.includes(src.key)}
                  disabled={src.key === target.key}
                  onChange={() => toggleSource(src.key)}
                />
                {src.label}
              </label>
            ),
          )}
        </fieldset>
        {target.key === "jpg" && (sameJpg || (settings.sameJpg && source?.picked)) && (
          <p className="cv-hint">
            {source?.picked
              ? "JPG 품질만 바꾸기는 폴더를 골랐을 때만 됩니다. 원본을 그 폴더 안의 \"원본\" 폴더로 옮겨야 하는데, 파일을 직접 고르면 그 폴더에 쓸 권한이 없습니다."
              : `JPG는 고른 품질로 다시 저장해 원본 자리에 같은 이름으로 둡니다. 원본은 지우지 않고 그 폴더 안의 "원본" 폴더로 옮깁니다. 다시 저장할 때마다 화질이 조금씩 줄고, 원본보다 높은 품질로 저장하면 파일이 커집니다. 찍은 날짜 같은 EXIF는 옮기지 않습니다.`}
          </p>
        )}
        {target.quality && (
          <>
            <fieldset className="cv-options" disabled={running}>
              <legend>{target.label} 품질</legend>
              {QUALITIES.map((q) => (
                <label key={q.value}>
                  <input type="radio" name="quality" checked={quality.value === q.value} onChange={() => changeSettings({ quality: q.value })} />
                  {q.value === 100 && target.key === "webp" ? "100 (무손실)" : q.value}
                </label>
              ))}
            </fieldset>
            <p className="cv-hint">{qualityHint(quality.value, target)}</p>
          </>
        )}
        {limited && (
          <>
            <fieldset className="cv-options" disabled={running}>
              <legend>너무 긴 그림</legend>
              <label>
                <input type="radio" name="split" checked={settings.split} onChange={() => changeSettings({ split: true })} />
                {direction.to} 여러 장으로 나누기
              </label>
              <label>
                <input type="radio" name="split" checked={!settings.split} onChange={() => changeSettings({ split: false })} />
                바꾸지 않기
              </label>
            </fieldset>
            {settings.split && (
              <fieldset className="cv-options" disabled={running}>
                <legend>나누는 방법</legend>
                {SPLIT_MODES.map((mode) => (
                  <label key={mode}>
                    <input
                      type="radio"
                      name="splitMode"
                      checked={settings.splitMode === mode}
                      onChange={() => changeSettings({ splitMode: mode })}
                    />
                    {SPLIT_LABELS[mode]}
                  </label>
                ))}
              </fieldset>
            )}
            <p className="cv-hint">
              {settings.split
                ? `높이가 ${number(target.maxSide)}px을 넘는 그림은 ${target.label} 여러 장(x_1.${target.ext}, x_2.${target.ext} …)으로 나눠 저장합니다.${target.key === "jpg" ? ` 예: 높이 150,000px → ${SPLIT_EXAMPLES[settings.splitMode]}.` : ""} 자를 자리 근처의 빈 줄이나 사진 경계에서 자르므로 조금씩 다릅니다.`
                : `높이가 ${number(target.maxSide)}px을 넘는 그림은 ${target.label} 한 장에 담을 수 없어 바꾸지 않습니다.`}
            </p>
          </>
        )}
        <div className="cv-actions">
          <button type="button" onClick={pickFolder} disabled={busy}>
            {source && !source.picked ? "다른 폴더 고르기" : "폴더 고르기"}
          </button>
          <button type="button" className="secondary" onClick={pickFiles} disabled={busy}>
            {source?.picked ? "다른 파일 고르기" : "파일 고르기"}
          </button>
          {lastDir && !source && (
            <button type="button" className="secondary" onClick={reopenLast} disabled={busy} title="지난번에 고른 폴더를 다시 엽니다">
              "{lastDir.name}" 다시 열기
            </button>
          )}
          <input ref={inputRef} type="file" webkitdirectory="" multiple hidden onChange={onFiles} />
          <input ref={fileInputRef} type="file" accept={Object.values(direction.accept).flat().join(",")} multiple hidden onChange={onPickedFiles} />
        </div>
        {!source && <p className="cv-save">{saveNote}</p>}
        {notice && (
          <p className="cv-notice" role="alert">
            {notice}
          </p>
        )}
      </section>

      {status === "scanning" && <section className="card cv-muted">폴더를 살펴보는 중…</section>}

      {source && status !== "scanning" && (
        <section className="card">
          <div className="cv-summary">
            <h2>{source.name}</h2>
            <span>
              {!source.picked && `바꿀 사진이 든 폴더 ${number(folders.length)}개 · `}
              사진 {number(fileCount)}개
            </span>
          </div>
          {folders.length === 0 ? (
            <p>{source.picked ? `바꿀 사진(${direction.from})이 없습니다.` : `이 폴더와 그 안의 폴더에는 바꿀 사진(${direction.from})이 없습니다.`}</p>
          ) : (
            <>
              <label className="cv-all">
                <input ref={allRef} type="checkbox" checked={chosen.length === fileCount} disabled={running} onChange={toggleAll} />
                모두 고르기 ({number(chosen.length)}/{number(fileCount)})
              </label>
              <ol className="cv-list">
                {folders.map((folder, i) => {
                  // 이 폴더에서 체크해 둔 파일 수. 일부만 골랐으면 폴더 체크박스가 가운데 줄로 보인다
                  const on = folder.items.filter((item) => !off.has(itemKey(folder, item))).length;
                  return (
                    <li key={keys[i]} className={[!on && "off", source.picked && "picked"].filter(Boolean).join(" ") || undefined}>
                      <label className="cv-row">
                        {!source.picked && (
                          <input
                            type="checkbox"
                            ref={(el) => {
                              if (el) el.indeterminate = on > 0 && on < folder.items.length;
                            }}
                            checked={on === folder.items.length}
                            disabled={running}
                            onChange={() => toggleFolder(folder)}
                          />
                        )}
                        <span className="cv-folder">
                          {folder.path.length ? folder.path.join(" / ") : source.picked ? source.name : `${source.name} (고른 폴더)`}
                        </span>
                        <span className="cv-muted">
                          사진 {number(folder.items.length)}개
                        </span>
                      </label>
                      <ul className="cv-files">
                        {folder.items.map((item) => {
                          const key = itemKey(folder, item);
                          const result = results[key];
                          const current = running && progress?.key === key;
                          const checked = !off.has(key);
                          const quality = qualities[qualityKey(folder, item)];
                          return (
                            <li key={item.name} className={[current && "current", !checked && "off"].filter(Boolean).join(" ") || undefined}>
                              <div className="cv-out">
                                <label className="cv-file">
                                  <input type="checkbox" checked={checked} disabled={running} onChange={() => toggleFile(key)} />
                                  <span className="cv-name">
                                    {item.name} → {partRange(result?.names ?? item.outs)}
                                  </span>
                                  {quality && (
                                    <span className="cv-quality" title={jpegQualityTitle(quality)}>
                                      {jpegQualityText(quality)}
                                    </span>
                                  )}
                                </label>
                                {current ? (
                                  <span>{progress.text}</span>
                                ) : (
                                  <ResultText result={result} exists={checked && item.exists} tooLong={checked && item.tooLong} to={direction.to} onView={view} />
                                )}
                              </div>
                              {result?.saveError && (
                                <p className="cv-fallback" title={result.saveError.detail}>
                                  {result.parts > 1 && result.fellBack < result.parts ? `${result.parts}장 중 ${result.fellBack}장은 ` : ""}
                                  {result.toFile ? "고른 파일에" : source.picked ? "고른 폴더에" : "원본 옆에"} 저장하지 못해 다운로드 폴더로
                                  받았습니다. {result.saveError.text}
                                </p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
          {running && (
            <div className="cv-bar">
              <span style={{ width: `${overall * 100}%` }} />
            </div>
          )}
          <div className="cv-footer">
            {running ? (
              <button type="button" className="secondary" onClick={stop}>
                멈추기
              </button>
            ) : (
              <button type="button" onClick={start} disabled={chosen.length === existingCount + longCount}>
                {status === "done" ? "다시 바꾸기" : "바꾸기"}
              </button>
            )}
            <span className="cv-muted">{footerText}</span>
          </div>
          <p className="cv-save">{saveNote}</p>
          {!source.picked && (
            <label className="cv-keep" title="바꾼 파일을 원본 옆에 저장한 뒤, 원본은 그 폴더 안의 원본 폴더로 옮깁니다. 지우지 않습니다">
              <input type="checkbox" checked={settings.moveOriginal} disabled={busy} onChange={(e) => changeSettings({ moveOriginal: e.target.checked })} />
              바꾼 뒤 원본은 그 폴더 안의 "원본" 폴더로 옮기기
            </label>
          )}
          <label className="cv-check" title="JPG 파일마다 어느 품질로 저장됐는지 알아봐 이름 옆에 보입니다. 원본보다 높은 품질로 다시 저장하면 용량만 커집니다">
            <input type="checkbox" checked={settings.showJpgQuality} onChange={(e) => changeSettings({ showJpgQuality: e.target.checked })} />
            JPG 품질 보기
          </label>
        </section>
      )}

      <section className="cv-notes">
        <h2>알아 둘 것</h2>
        <ul>
          <li>바꾼 파일은 원본과 같은 폴더에 같은 이름으로 저장합니다(x.png → x.jpg). 원본은 지우지 않습니다.</li>
          <li>
            JPG로 바꿀 때 바꿀 파일의 "JPG (품질만 바꾸기)"를 켜면 JPG도 고른 품질로 다시 저장합니다(폴더를 골랐을 때만). 같은 이름으로 원본
            자리에 저장하고 원본은 그 폴더 안의 "원본" 폴더로 옮깁니다. 다 고친 사진의 용량을 줄일 때 씁니다.
          </li>
          <li>
            만들 수 있는 형식은 JPG·PNG·WebP이고, 바꿀 수 있는 파일은 PNG·JPG·WebP·GIF·BMP·AVIF입니다. 아이폰 사진(HEIC)은 크롬이
            열지 못해 바꿀 수 없습니다. 움직이는 GIF·WebP는 첫 장면만 바뀝니다.
          </li>
          <li>
            한 장에 담을 수 있는 높이는 JPG {number(TARGETS[0].maxSide)}px, WebP {number(TARGETS[2].maxSide)}px입니다. 그보다 긴 그림은
            여러 장(x_1.jpg, x_2.jpg …)으로 나눠 저장합니다. 폭이 넓으면 한 장의 높이가 더 짧아집니다. 나누지 않기로 하면 그런
            그림은 바꾸지 않습니다. 폭이 그 높이보다 넓은 그림은 나눠도 그 형식으로 만들 수 없어 건너뜁니다. PNG는 길이에 한계가
            없습니다.
          </li>
          <li>
            나누는 방법은 둘입니다. 균등하게는 장마다 비슷한 길이로, 최대 + 나머지는 앞에서부터 한 장에 최대한 담고 남은 것을
            마지막 장에 담습니다. 장수는 같습니다. 어느 쪽이든 자를 자리 근처에서 한 가지 색으로만 된 줄(빈 줄)을 찾아 자르고,
            그런 줄이 없으면 위아래가 가장 크게 달라지는 줄(사진을 이어 붙인 그림에서는 대개 사진과 사진의 경계)에서 자릅니다.
            그래도 사진이나 글자의 중간이 잘릴 수 있습니다.
          </li>
          <li>
            폴더를 고르면 그 안의 바꿀 파일이 폴더별로 나옵니다. 바꿀 파일만 체크해 두면 그 파일만 바꿔 원래 자리에 저장합니다.
          </li>
          <li>
            파일 고르기는 고른 파일만 바꿉니다. 브라우저가 고른 파일의 폴더에 쓸 권한은 주지 않아서, 바꿀 때 저장할 폴더를
            한 번 묻습니다. 한 장만 바꿀 때는 폴더 대신 저장 창으로 자리와 이름을 묻습니다. 묻지 않게 하려면 폴더 고르기를
            쓰세요.
          </li>
          <li>
            폴더를 한 번 고르면 다음에 열 때 "○○ 다시 열기" 단추가 나옵니다. 누르면 그 폴더를 바로 다시 엽니다(브라우저가
            허용할지 한 번 물을 수 있습니다). 저장한 그림은 결과 줄의 "보기"로 새 탭에서 확인합니다.
          </li>
          <li>
            폴더 하나나 파일들을 이 화면에 끌어다 놓아도 됩니다. 끌어다 놓은 폴더는 바꾸기를 누를 때 그 폴더에 저장해도
            되는지 브라우저가 한 번 묻고, 끌어다 놓은 파일은 파일 고르기와 같습니다.
          </li>
          <li>
            같은 이름의 파일이 이미 있으면 덮어쓰지 않고 건너뜁니다. 한 폴더에 x.png와 x.webp가 함께 있으면 둘 다 x.jpg가 되므로,
            먼저 바꾼 것만 저장하고 다음 것은 건너뜁니다. 여러 장으로 나눌 그림은 나눈 이름 가운데 하나라도 있으면 건너뜁니다.
          </li>
          <li>
            JPG·WebP는 품질이 100이어도 원본과 완전히 같지는 않습니다. 하나도 달라지면 안 되는 그림은 PNG로 바꾸거나 그대로
            두세요. JPG로 바꾸면 투명한 부분은 흰색이 되고, PNG·WebP는 투명한 부분을 그대로 담습니다.
          </li>
          <li>
            사진은 JPG·WebP가 훨씬 작지만, 단색이나 글자가 많은 그림(화면 캡처 등)은 더 커지기도 합니다. JPG를 PNG로 바꾸면
            대개 몇 배 커집니다. 결과 줄에 바꾸기 전과 후의 크기가 나옵니다. 큰 그림은 메모리를 많이 써서 바꾸지 못할 수도
            있습니다.
          </li>
          <li>
            원본 옆에 저장하지 못하면 잠깐 뒤 다시 해 보고, 그래도 안 되면 다운로드 폴더로 받습니다. 백신이나 클라우드
            백업 같은 다른 프로그램이 그 파일을 잡고 있을 때 생깁니다.
          </li>
          <li>바탕화면·문서·다운로드 폴더 자체는 크롬·엣지가 고르지 못하게 막습니다. 그 안의 폴더를 고르세요.</li>
          <li>
            사진을 한 장으로 이어 붙이려면 <a href={`${import.meta.env.BASE_URL}stitch/`}>사진 세로로 붙이기</a>를 쓰세요.
          </li>
        </ul>
      </section>
    </main>
  );
}
