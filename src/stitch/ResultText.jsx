import { duration, fileSize, number } from "../shared/format.js";

// 묶음 하나(또는 골라 붙인 한 장)의 결과를 한 줄로 보인다. overwrite는 아직 만들기 전에, 같은 이름으로 전에 만든 그림이 있을 때
// (다른 파일과 이름이 겹치면 덮어쓰지 않고 이름에 번호를 붙이므로 여기 오지 않는다).
// onView(name): 저장한 그림을 새 탭에서 연다 (2026-12-01. 다운로드로 받은 것은 폴더에 없어 단추를 보이지 않는다)
export default function ResultText({ result, overwrite = false, onView = null }) {
  if (!result) return overwrite ? <span className="st-warn">전에 만든 그림을 덮어씁니다</span> : null;
  if (result.type === "done") {
    const viewable = onView && result.savedTo !== "download" && !result.saveError;
    return (
      <>
        <span className="st-ok">
          {result.savedTo === "download" ? "다운로드함" : "저장함"} · {number(result.width)}×{number(result.height)}px ·{" "}
          {result.parts > 1 && `${result.parts}장 · `}
          {fileSize(result.bytes)} · {duration(result.ms)}
        </span>
        {viewable &&
          result.names.map((name, k) => (
            <button key={name} type="button" className="link st-view" title={`${name} 파일을 새 탭에서 엽니다`} onClick={() => onView(name)}>
              {result.names.length > 1 ? `보기 ${k + 1}` : "보기"}
            </button>
          ))}
      </>
    );
  }
  if (result.type === "cancelled") return <span>멈춤</span>;
  return <span className="st-error">만들지 못함: {result.message}</span>;
}
