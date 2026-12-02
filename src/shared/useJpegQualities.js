// 목록의 JPG마다 저장된 품질을 알아본다 (shared/jpegQuality.js). 사진 형식 바꾸기·사진 자르기·사진 비교가 "JPG 품질 보기"를 켰을 때 쓴다.
// entries: [{ key, name, load: () => Promise<Blob> }]. 같은 key는 한 번만 읽는다(파일이 바뀌었으면 부르는 쪽이 key를 바꾼다).
// 파일 머리(압축표 조각)만 읽어서 빠르다. 하나씩 차례로 읽는다.
// 돌려주는 값: { [key]: info(jpegQualityOf) · null(JPG가 아니거나 읽지 못함) }. 아직 읽지 않은 key는 없다
import { useEffect, useRef, useState } from "react";
import { jpegQualityOf } from "./jpegQuality.js";

export const isJpgName = (name) => /\.(jpe?g|jfif)$/i.test(name ?? "");

export function useJpegQualities(entries, on) {
  const [found, setFound] = useState({});
  const latest = useRef(entries);
  latest.current = entries;
  const asked = useRef(new Set());
  const running = useRef(false);
  const alive = useRef(true);
  const signature = on ? entries.map((entry) => entry.key).join("\n") : "";

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (!signature || running.current) return;
    running.current = true;
    (async () => {
      for (;;) {
        const next = latest.current.find((entry) => isJpgName(entry.name) && !asked.current.has(entry.key));
        if (!next || !alive.current) break;
        asked.current.add(next.key);
        let info = null;
        try {
          const blob = await next.load();
          info = await jpegQualityOf(async (start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer()));
        } catch {
          // 읽지 못하면 보이지 않는다
        }
        if (alive.current) setFound((old) => ({ ...old, [next.key]: info }));
      }
      running.current = false;
    })();
  }, [signature]);

  return on ? found : {};
}
