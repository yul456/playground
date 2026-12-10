import { useEffect, useRef, useState } from "react";
import { renderAsync } from "docx-preview";
import JSZip from "jszip";

// docx-preview 설정 (https://github.com/VolodymyrBaydalka/docxjs)
const OPTIONS = {
  className: "docx",
  inWrapper: true,
  breakPages: true,
  // Word가 저장할 때 적어 둔 쪽 나눔 자리에서도 쪽을 나눈다. 끄면 직접 넣은 쪽 나눔에서만 나뉘어 여러 쪽이 한 장으로 이어진다
  ignoreLastRenderedPageBreak: false,
  // 그림을 blob 주소 대신 data 주소로 넣는다 (다른 파일을 열 때 풀어 줄 것이 남지 않게)
  useBase64URL: true,
};

// 머리말·꼬리말의 쪽 번호(PAGE)·전체 쪽 수(NUMPAGES) 칸. docx-preview는 Word가 저장해 둔 숫자를 모든 쪽에 똑같이 보이고
// (9쪽 문서가 모든 쪽에 "1 / 1"), 단순 필드(fldSimple)는 통째로 빠뜨린다. 그 칸의 글을 표시 문자로 바꿔 그린 뒤 쪽마다 번호를 넣는다
const MARKS = { PAGE: "\u2060PAGE\u2060", NUMPAGES: "\u2060NUMPAGES\u2060" };
const FIELD = /(<w:instrText[^>]*>\s*(PAGE|NUMPAGES)\b[^<]*<\/w:instrText>(?:(?!w:fldCharType="end")[\s\S])*?w:fldCharType="separate"(?:(?!w:fldCharType="end")[\s\S])*?<w:t(?:\s[^>]*)?>)[^<]*/g;
const SIMPLE_FIELD = /<w:fldSimple\b[^>]*w:instr="\s*(PAGE|NUMPAGES)\b[^"]*"[^>]*>([\s\S]*?)<\/w:fldSimple>/g;

async function markPageFields(file) {
  const zip = await JSZip.loadAsync(file);
  let changed = false;
  for (const path of Object.keys(zip.files).filter((name) => /^word\/(header|footer)\d*\.xml$/.test(name))) {
    const xml = await zip.file(path).async("string");
    const marked = xml
      .replace(FIELD, (all, head, field) => head + MARKS[field])
      .replace(SIMPLE_FIELD, (all, field, runs) => runs.replace(/(<w:t(?:\s[^>]*)?>)[^<]*/, `$1${MARKS[field]}`));
    if (marked !== xml) {
      zip.file(path, marked);
      changed = true;
    }
  }
  return changed ? zip.generateAsync({ type: "blob" }) : file;
}

function numberPages(root) {
  const pages = root.querySelectorAll("section.docx");
  pages.forEach((page, i) => {
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeValue.includes("\u2060")) node.nodeValue = node.nodeValue.replaceAll(MARKS.PAGE, String(i + 1)).replaceAll(MARKS.NUMPAGES, String(pages.length));
    }
  });
}

// 문서의 링크: 다른 사이트는 새 탭으로 열고, 문서 안 책갈피(#…)가 아닌 다른 주소(javascript: 등)는 뺀다
function tidyLinks(root) {
  for (const link of root.querySelectorAll("a[href]")) {
    const href = link.getAttribute("href");
    if (/^(https?:|mailto:)/i.test(href)) link.target = "_blank";
    else if (!href.startsWith("#")) link.removeAttribute("href");
  }
}

export default function WordView({ file }) {
  const boxRef = useRef(null);
  const [state, setState] = useState("reading");

  useEffect(() => {
    let stopped = false;
    // 따로 만든 칸에 그린 뒤 다 되면 바꿔 넣는다 (파일을 바꿔 열면 앞의 것은 버린다)
    const page = document.createElement("div");
    markPageFields(file)
      .then((data) => renderAsync(data, page, page, OPTIONS))
      .then(
        () => {
          if (stopped) return;
          numberPages(page);
          tidyLinks(page);
          boxRef.current.replaceChildren(page);
          setState("done");
        },
        () => {
          if (!stopped) setState("error");
        },
      );
    return () => {
      stopped = true;
    };
  }, [file]);

  return (
    <section className="docview-stage docview-word">
      {state === "reading" && <p className="docview-status">파일을 읽는 중…</p>}
      {state === "error" && (
        <p className="docview-status" role="alert">
          이 워드 파일을 읽지 못했습니다. 파일이 깨졌거나 암호가 걸려 있을 수 있습니다.
        </p>
      )}
      <div ref={boxRef} />
    </section>
  );
}
