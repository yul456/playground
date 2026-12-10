import { lazy, Suspense, useRef, useState } from "react";
import { HUB_URL } from "../shared/site.js";
import { useFileDrop } from "../shared/useFileDrop.js";

// 파일 종류마다 보기가 따로 있고, 그 종류의 파일을 처음 열 때 엔진과 함께 받는다
// (한글 엔진은 29MB라 워드·엑셀만 보는 사람은 받지 않게 한다)
const VIEWS = {
  hwp: lazy(() => import("./HwpView.jsx")),
  word: lazy(() => import("./WordView.jsx")),
  excel: lazy(() => import("./ExcelView.jsx")),
};
const KINDS = { hwp: "hwp", hwpx: "hwp", docx: "word", xlsx: "excel" };
const NAMES = { hwp: "한글", word: "워드", excel: "엑셀" };
// 옛 형식은 브라우저에서 읽을 엔진이 없어 새 형식으로 저장해 달라고만 한다
const OLD = { doc: "워드", xls: "엑셀" };
const ACCEPT = Object.keys(KINDS)
  .map((ext) => `.${ext}`)
  .join(",");

export default function App() {
  // 연 파일과 그 보기. id는 같은 파일을 다시 열어도 보기를 새로 그리게 한다
  const [opened, setOpened] = useState(null);
  const [note, setNote] = useState("");
  const inputRef = useRef(null);
  const lastId = useRef(0);

  const open = (files) => {
    const file = files?.[0];
    if (!file) return;
    const ext = file.name.includes(".") ? file.name.split(".").pop().toLowerCase() : "";
    const kind = KINDS[ext];
    if (!kind) {
      setNote(
        OLD[ext]
          ? `옛 ${OLD[ext]} 형식(.${ext})은 열지 못합니다: "${file.name}". ${OLD[ext]}에서 .${ext}x로 저장한 뒤 열어 주세요.`
          : `열 수 있는 파일이 아닙니다: "${file.name}". 한글(HWP·HWPX), 워드(DOCX), 엑셀(XLSX) 파일을 엽니다.`,
      );
      return;
    }
    setNote(files.length > 1 ? `파일은 하나씩 엽니다. 놓은 ${files.length}개 가운데 "${file.name}"을 열었습니다.` : "");
    lastId.current += 1;
    setOpened({ file, kind, id: lastId.current });
  };

  const dragging = useFileDrop((dataTransfer) => open(dataTransfer.files));
  const View = opened && VIEWS[opened.kind];

  return (
    <main className={`container docview-page${dragging ? " dragging" : ""}`}>
      <a className="back-link" href={HUB_URL}>
        ← Playground
      </a>
      <h1>문서 보기</h1>
      <p className="subtitle">
        한글(HWP·HWPX), 워드(DOCX), 엑셀(XLSX) 파일을 끌어다 놓거나 골라서 봅니다. 파일은 이 컴퓨터 밖으로 나가지 않습니다.
      </p>

      <section className="card docview-pick">
        <button type="button" onClick={() => inputRef.current.click()}>
          파일 고르기
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          hidden
          onChange={(event) => {
            open(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
        />
        {opened && (
          <span className="docview-name">
            {NAMES[opened.kind]} · {opened.file.name}
          </span>
        )}
        {note && (
          <p className="docview-note" role="alert">
            {note}
          </p>
        )}
      </section>

      {View && (
        <Suspense
          fallback={
            <section className="docview-stage">
              <p className="docview-status">{NAMES[opened.kind]} 보기를 준비하는 중…</p>
            </section>
          }
        >
          <View key={opened.id} file={opened.file} />
        </Suspense>
      )}
    </main>
  );
}
