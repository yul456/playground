// 화면 어디에 파일·폴더를 끌어다 놓아도 받는다 (사진 형식 바꾸기, 오디오 형식 바꾸기, 사진 세로로 붙이기가 쓴다. 2026-12-01).
import { useEffect, useRef, useState } from "react";

// onDrop(dataTransfer)는 drop 이벤트 안에서 불린다 (놓은 것은 그 안에서 바로 읽어야 한다. shared/dropItems.js).
// off면(바꾸는 중 등) 놓아도 받지 않는다. 그때도 브라우저가 놓은 파일을 열어 이 화면을 떠나지 않게 막는다.
// 돌려주는 값: 지금 파일을 끌어 화면 위에 올려 두었는지 (테두리를 보이는 데 쓴다)
export function useFileDrop(onDrop, off = false) {
  const [dragging, setDragging] = useState(false);
  const latest = useRef(onDrop);
  latest.current = onDrop;
  useEffect(() => {
    const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    const over = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (off) e.dataTransfer.dropEffect = "none";
      else setDragging(true);
    };
    const leave = (e) => {
      if (!e.relatedTarget) setDragging(false);
    };
    const drop = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      if (!off) latest.current(e.dataTransfer);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [off]);
  return dragging;
}
