import { useEffect, useRef, useState } from "react";
import init, { HwpDocument } from "@rhwp/core";
import wasmUrl from "@rhwp/core/rhwp_bg.wasm?url";

// 한글 엔진(rhwp, WASM 29MB)은 한글 파일을 처음 열 때 받는다. 받지 못했으면 다음에 열 때 다시 받는다
let engine = null;
function loadEngine() {
  engine ??= init({ module_or_path: wasmUrl }).catch((error) => {
    engine = null;
    throw error;
  });
  return engine;
}

// rhwp가 그린 쪽 그림(SVG)을 페이지에 넣기 전에 다듬는다.
// - 문서에서 온 것이 스크립트로 돌지 못하게 script·foreignObject, on… 속성, http·mailto·그림이 아닌 링크를 뺀다
// - 쪽마다 같은 id(body-clip-3 등)를 써서 여러 쪽을 한 페이지에 넣으면 앞쪽의 것을 가리키게 되므로 쪽 번호를 붙인다
function cleanPage(svg, page) {
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  if (root.localName !== "svg") return "";
  for (const el of root.querySelectorAll("script, foreignObject")) el.remove();
  for (const el of [root, ...root.querySelectorAll("*")]) {
    for (const { name, value } of [...el.attributes]) {
      if (/^on/i.test(name)) el.removeAttribute(name);
      else if (name === "id") el.setAttribute(name, `p${page}-${value}`);
      else if (/(^|:)href$/i.test(name)) {
        if (value.startsWith("#")) el.setAttribute(name, `#p${page}-${value.slice(1)}`);
        else if (!/^(https?:|mailto:|data:image\/)/i.test(value)) el.removeAttribute(name);
        else if (el.localName === "a") el.setAttribute("target", "_blank");
      } else if (value.includes("url(#")) el.setAttribute(name, value.replaceAll("url(#", `url(#p${page}-`));
    }
  }
  return new XMLSerializer().serializeToString(root);
}

// rhwp가 알린 까닭의 첫 마디. "유효하지 않은 파일: … (함수 이름 …)"이나 "…: 알 수 없는 파일 형식. 오류코드: …" 꼴이다
const reason = (error) => String(error?.message ?? error).split(/ \(|\. /)[0];

// 파일을 열지 못한 까닭
function failure(error) {
  const text = String(error?.message ?? error);
  if (text.includes("비밀번호가 일치하지 않")) return { step: "password", wrong: true };
  if (text.includes("비밀번호가 필요")) return { step: "password" };
  return { step: "error", message: `이 한글 파일을 읽지 못했습니다. (${reason(error)})` };
}

export default function HwpView({ file }) {
  // engine(엔진 받는 중) → reading → pages(그리는 중·다 그림) | password(암호 묻기) | error
  const [state, setState] = useState({ step: "engine" });
  const [pages, setPages] = useState([]);
  const bytesRef = useRef(null);
  // 그리기마다 번호를 매겨, 파일을 바꾸거나 암호를 다시 넣으면 앞의 그리기를 멈춘다
  const runRef = useRef(0);

  // 문서를 열어(open) 쪽을 하나씩 그린다. 쪽마다 화면에 내보내고 쉬어서, 쪽이 많아도 화면이 멈추지 않는다
  const draw = async (open) => {
    const run = ++runRef.current;
    let doc;
    try {
      doc = open();
    } catch (error) {
      setState(failure(error));
      return;
    }
    try {
      const total = doc.pageCount();
      const done = [];
      for (let i = 0; i < total; i++) {
        if (runRef.current !== run) return;
        done.push(cleanPage(doc.renderPageSvg(i), i + 1));
        setPages(done.slice());
        setState({ step: "pages", total, drawn: i + 1 });
        await new Promise((resolve) => setTimeout(resolve));
      }
    } catch (error) {
      if (runRef.current === run) setState({ step: "error", message: `쪽을 그리다 멈췄습니다. (${reason(error)})` });
    } finally {
      doc.free();
    }
  };

  useEffect(() => {
    const run = runRef.current;
    (async () => {
      try {
        await loadEngine();
      } catch {
        if (runRef.current === run) setState({ step: "error", message: "한글 엔진을 받지 못했습니다. 인터넷 연결을 확인하고 파일을 다시 열어 주세요." });
        return;
      }
      if (runRef.current !== run) return;
      setState({ step: "reading" });
      try {
        bytesRef.current = new Uint8Array(await file.arrayBuffer());
      } catch {
        if (runRef.current === run) setState({ step: "error", message: "파일을 읽지 못했습니다. 한글 파일 하나를 열어 주세요(폴더는 열지 못합니다)." });
        return;
      }
      if (runRef.current === run) draw(() => new HwpDocument(bytesRef.current));
    })();
    return () => {
      runRef.current += 1;
    };
  }, [file]);

  const unlock = (event) => {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    draw(() => HwpDocument.openWithPassword(bytesRef.current, password));
  };

  return (
    <section className="docview-stage">
      {state.step === "engine" && <p className="docview-status">한글 엔진을 받는 중… (처음 한 번만 받습니다)</p>}
      {state.step === "reading" && <p className="docview-status">파일을 읽는 중…</p>}
      {state.step === "pages" && (
        <p className="docview-status">{state.drawn < state.total ? `쪽을 그리는 중… ${state.drawn} / ${state.total}` : `${state.total}쪽`}</p>
      )}
      {state.step === "password" && (
        <form className="docview-password" onSubmit={unlock}>
          <label>
            암호가 걸린 문서입니다. 암호{" "}
            <input name="password" type="password" autoComplete="off" autoFocus />
          </label>
          <button type="submit">열기</button>
          {state.wrong && <p role="alert">암호가 맞지 않습니다.</p>}
        </form>
      )}
      {state.step === "error" && (
        <p className="docview-status" role="alert">
          {state.message}
        </p>
      )}
      {pages.map((svg, i) => (
        <div key={i} className="docview-sheet" dangerouslySetInnerHTML={{ __html: svg }} />
      ))}
    </section>
  );
}
