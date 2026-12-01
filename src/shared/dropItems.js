// 탐색기에서 끌어다 놓은 폴더와 파일을 읽는다 (사진 형식 바꾸기, 오디오 형식 바꾸기, 사진 세로로 붙이기가 쓴다. 2026-12-01).
// 브라우저의 drop 이벤트가 준 DataTransfer만 다루고 화면 코드는 없다 (Node에서는 같은 모양의 것을 만들어 시험한다)

// 끌어다 놓은 것을 폴더와 파일로 나눈다.
// 결과: { dirs: [폴더 핸들], files: [{ name, handle } 또는 { name, file }], lost: 핸들을 받지 못해 안을 읽을 수 없는 폴더 수 }
// 크롬·엣지는 놓은 것마다 핸들을 준다(getAsFileSystemHandle). 폴더는 핸들이 있어야 안을 읽고,
// 파일은 핸들이 있으면 저장할 자리를 묻는 창이 그 파일의 폴더에서 열린다.
// 핸들과 파일은 drop 이벤트 안에서 바로 달라고 해야 한다. 한 번이라도 기다린 뒤에는 브라우저가 놓은 것의 목록을 비운다
export async function readDrop(dataTransfer) {
  // 핸들을 달라고 한다. 주지 않는 브라우저나 주다가 실패한 것은 null
  const handleOf = (item) => {
    try {
      return typeof item.getAsFileSystemHandle === "function" ? Promise.resolve(item.getAsFileSystemHandle()).catch(() => null) : null;
    } catch {
      return null;
    }
  };
  const asked = [...(dataTransfer?.items ?? [])]
    .filter((item) => item.kind === "file")
    .map((item) => ({
      handle: handleOf(item),
      folder: Boolean(item.webkitGetAsEntry?.()?.isDirectory),
      file: item.getAsFile(),
    }));
  const dirs = [];
  const files = [];
  let lost = 0;
  for (const one of asked) {
    const handle = await one.handle;
    if (handle?.kind === "directory") dirs.push(handle);
    else if (handle?.kind === "file") files.push({ name: handle.name, handle });
    else if (one.folder) lost++;
    else if (one.file) files.push({ name: one.file.name, file: one.file });
  }
  return { dirs, files, lost };
}

// 끌어다 놓은 것으로 무엇을 열지 정한다. 폴더 하나(그 안의 폴더까지 읽는다)나 파일들을 받는다.
// 결과: { dir } 폴더 하나 · { files } 파일들 · { notice } 열 수 없는 까닭 · null 놓은 것이 없음
export async function dropTarget(dataTransfer) {
  const { dirs, files, lost } = await readDrop(dataTransfer);
  const folders = dirs.length + lost;
  if (folders > 1) return { notice: "폴더는 하나만 놓아 주세요. 여러 폴더를 한꺼번에 하려면 그 폴더들이 들어 있는 폴더를 놓으세요." };
  if (folders && files.length) return { notice: "폴더 하나만 놓거나, 파일만 놓아 주세요." };
  if (lost) {
    return { notice: `이 폴더는 끌어다 놓아 열지 못했습니다. 브라우저가 막는 폴더(바탕화면·문서·다운로드 폴더 자체 등)이거나 폴더 끌어다 놓기를 받지 않는 브라우저입니다. "폴더 고르기"를 눌러 주세요.` };
  }
  if (dirs.length) return { dir: dirs[0] };
  return files.length ? { files } : null;
}

// 이름이 같은 파일(대소문자만 달라도)은 처음 것만 남긴다. 결과: { files: 남긴 것, repeated: 뺀 수 }
// 고르기 창은 한 폴더에서만 고르지만, 끌어다 놓기는 서로 다른 폴더의 같은 이름 파일을 한꺼번에 줄 수 있다(탐색기의 검색 결과, 펼쳐 둔 목록).
// 결과를 한 폴더에 같은 이름으로 저장하는 메뉴(사진·오디오 형식 바꾸기)가 쓴다: 그런 파일은 어차피 하나만 저장되고,
// 목록의 줄도 이름으로 가려서 둘을 함께 올리면 체크와 결과가 섞인다 (2026-12-01 검토에서 찾음)
export function dropRepeatedNames(files) {
  const seen = new Set();
  const kept = files.filter((file) => {
    const key = file.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { files: kept, repeated: files.length - kept.length };
}
