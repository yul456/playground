import { useEffect, useMemo, useState } from "react";
import { openWorkbook } from "./xlsx.js";

// 한 번에 보일 줄 수 (줄이 많으면 더 보기로 늘린다), 보일 열 수 한도
const ROW_STEP = 1000;
const MAX_COLS = 200;
// 엑셀의 격자선. 바탕색이 있는 칸과 격자선을 끈 시트는 투명하게 둔다(엑셀도 칠한 칸의 격자선은 보이지 않는다)
const GRID = "1px solid #d4d4d4";
const NO_LINE = "1px solid transparent";
const HEAD_WIDTH = 44;
const ALIGN = { left: "left", right: "right", center: "center", centerContinuous: "center", justify: "justify", distributed: "justify", fill: "left" };
const VALIGN = { top: "top", center: "middle", bottom: "bottom", justify: "middle", distributed: "middle" };

function columnName(column) {
  let name = "";
  for (let n = column; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

// 글자 모양 → CSS. 글자 조각(runs)은 칸의 모양을 물려받지 않게 굵기·기울임을 늘 적는다
function fontCss(font) {
  const css = { fontWeight: font.bold ? "bold" : "normal", fontStyle: font.italic ? "italic" : "normal" };
  if (font.name) css.fontFamily = `"${font.name.replaceAll('"', "")}", "맑은 고딕", "Malgun Gothic", sans-serif`;
  if (font.size) css.fontSize = `${font.size}pt`;
  const lines = [font.underline && "underline", font.strike && "line-through"].filter(Boolean);
  if (lines.length) css.textDecoration = lines.join(" ");
  if (font.color) css.color = font.color;
  return css;
}

// 칸 서식(xf)마다 한 번만 만든다
const xfStyles = new WeakMap();
function xfCss(xf) {
  let css = xfStyles.get(xf);
  if (!css) {
    css = { ...fontCss(xf.font), verticalAlign: VALIGN[xf.vertical] ?? "bottom", whiteSpace: xf.wrap ? "pre-wrap" : "pre" };
    if (xf.fill) css.backgroundColor = xf.fill;
    if (xf.indent) css.paddingLeft = 3 + xf.indent * 9;
    if (xf.horizontal === "distributed") css.textAlignLast = "justify";
    xfStyles.set(xf, css);
  }
  return css;
}

// 엑셀의 너비 단위(기본 글꼴의 숫자 폭)를 화면 픽셀로 바꾸려고 기본 글꼴의 숫자 폭을 잰다
function digitWidth(font) {
  const context = document.createElement("canvas").getContext("2d");
  context.font = `${font.size ?? 11}pt "${font.name ?? "Calibri"}", "맑은 고딕", "Malgun Gothic", sans-serif`;
  return Math.round(Math.max(...[..."0123456789"].map((digit) => context.measureText(digit).width))) || 7;
}

// 시트를 화면의 표로 늘어놓는다: 보일 열과 줄(숨긴 것 빼고), 합친 칸, 칸마다의 모양
function layOut(sheet, font, limit) {
  const digit = digitWidth(font);
  // 엑셀이 열 너비(글자 수)를 픽셀로 바꾸는 셈. 기본 너비는 8픽셀 단위로 올린다
  const pixels = (chars) => Math.trunc(((256 * chars + Math.trunc(128 / digit)) / 256) * digit);
  const baseWidth = sheet.colWidth ? pixels(sheet.colWidth) : Math.ceil((sheet.baseWidth * digit + 5) / 8) * 8;
  const cols = [];
  for (let c = 1; c <= Math.min(sheet.maxCol, MAX_COLS); c++) {
    const info = sheet.cols[c];
    if (!info?.hidden) cols.push({ c, width: info?.width ? pixels(info.width) : baseWidth });
  }
  const allRows = [];
  for (let r = 1; r <= sheet.maxRow; r++) if (!sheet.rows.get(r)?.hidden) allRows.push(r);
  const rows = allRows.slice(0, limit);
  const shownCols = new Set(cols.map((col) => col.c));
  const shownRows = new Set(rows);
  const lastRow = rows.at(-1) ?? 0;
  const lastCol = cols.at(-1)?.c ?? 0;
  const key = (r, c) => r * 16385 + c;
  const cellAt = (r, c) => sheet.rows.get(r)?.cells.get(c);
  // 빈 칸도 줄·열에 준 서식을 따른다
  const xfAt = (r, c) => cellAt(r, c)?.xf ?? sheet.rows.get(r)?.xf ?? sheet.cols[c]?.xf ?? null;
  const nextCol = (c) => cols.find((col) => col.c > c)?.c ?? null;
  const nextRow = (r) => allRows.find((row) => row > r) ?? null;

  // 합친 칸: 왼쪽 위 칸이 덮을 줄·열 수(보이는 것만 센다)와 덮여서 그리지 않을 칸
  const merged = new Map();
  const covered = new Set();
  for (const m of sheet.merges) {
    if (!shownRows.has(m.r1) || !shownCols.has(m.c1)) continue;
    let rowSpan = 0;
    let colSpan = 0;
    for (let r = m.r1; r <= Math.min(m.r2, lastRow); r++) if (shownRows.has(r)) rowSpan++;
    for (let c = m.c1; c <= Math.min(m.c2, lastCol); c++) if (shownCols.has(c)) colSpan++;
    merged.set(key(m.r1, m.c1), { rowSpan, colSpan, right: m.c2, bottom: m.r2 });
    for (let r = m.r1; r <= Math.min(m.r2, lastRow); r++) for (let c = m.c1; c <= Math.min(m.c2, lastCol); c++) if (r !== m.r1 || c !== m.c1) covered.add(key(r, c));
  }

  // 테두리는 칸마다 오른쪽·아래만 그린다(첫 줄·첫 열은 위·왼쪽도). 그 칸(합친 칸이면 오른쪽·아래 끝 칸)의 테두리,
  // 없으면 이웃 칸의 왼쪽·위 테두리, 그것도 없으면 격자선. 이웃 칸과 같은 선을 두 번 그리지 않는다.
  // 두 칸이 서로 다른 테두리를 가지면 굵은 것(이중선 > 굵은 선 > 가는 선)을 그린다 (위 칸의 가는 아래 선에 합계 줄의 이중 윗선이 묻혔다)
  const weight = (line) => parseInt(line) + (line.includes("double") ? 0.5 : 0);
  const edge = (own, other, xf, otherXf) =>
    own && other ? (weight(other) > weight(own) ? other : own) : (own ?? other ?? (xf?.fill || otherXf?.fill || !sheet.gridLines ? NO_LINE : GRID));
  const hasText = (r, c) => !!(cellAt(r, c)?.text || cellAt(r, c)?.runs?.length);

  const layoutRows = rows.map((r, ri) => {
    const cells = [];
    for (let ci = 0; ci < cols.length; ci++) {
      const c = cols[ci].c;
      if (covered.has(key(r, c))) continue;
      const span = merged.get(key(r, c));
      const data = cellAt(r, c);
      const xf = xfAt(r, c);
      const right = span ? span.right : c;
      const bottom = span ? span.bottom : r;
      const afterCol = span ? nextCol(right) : (cols[ci + 1]?.c ?? null);
      const belowRow = span ? nextRow(bottom) : (allRows[ri + 1] ?? null);
      const rightXf = xfAt(r, right);
      const bottomXf = xfAt(bottom, c);
      const afterXf = afterCol && xfAt(r, afterCol);
      const belowXf = belowRow && xfAt(belowRow, c);
      const style = {
        ...(xf ? xfCss(xf) : null),
        textAlign: ALIGN[xf?.horizontal] ?? (data?.kind === "number" ? "right" : data?.kind === "bool" || data?.kind === "error" ? "center" : "left"),
        borderRight: edge(rightXf?.border.right, afterXf?.border.left, rightXf, afterXf),
        borderBottom: edge(bottomXf?.border.bottom, belowXf?.border.top, bottomXf, belowXf),
        // 줄을 바꾸지 않는 글은 엑셀처럼 오른쪽 빈 칸으로 넘쳐 보이고, 오른쪽 칸에 글이 있으면 잘린다
        overflow: span || xf?.wrap || !afterCol || hasText(r, afterCol) || covered.has(key(r, afterCol)) || merged.has(key(r, afterCol)) ? "hidden" : "visible",
      };
      if (ri === 0 && xf?.border.top) style.borderTop = xf.border.top;
      if (ci === 0 && xf?.border.left) style.borderLeft = xf.border.left;
      if (data?.color) style.color = data.color;
      cells.push({ c, data, style, rowSpan: span?.rowSpan, colSpan: span?.colSpan });
    }
    const height = sheet.rows.get(r)?.height ?? sheet.rowHeight;
    return { r, height: Math.round((height * 4) / 3), cells };
  });

  return {
    cols,
    rows: layoutRows,
    width: HEAD_WIDTH + cols.reduce((sum, col) => sum + col.width, 0),
    more: allRows.length - rows.length,
    cutCols: sheet.maxCol > MAX_COLS,
  };
}

function Grid({ sheet, font }) {
  const [limit, setLimit] = useState(ROW_STEP);
  const layout = useMemo(() => layOut(sheet, font, limit), [sheet, font, limit]);
  const notes = [
    !sheet.maxRow && "빈 시트입니다.",
    layout.cutCols && `열이 많아 ${columnName(MAX_COLS)}열까지만 보입니다.`,
    sheet.drawing && "이 시트의 그림·차트는 보이지 않습니다.",
    sheet.conditional && "조건부 서식(값에 따라 바뀌는 색 등)은 보이지 않습니다.",
  ].filter(Boolean);

  return (
    <>
      {sheet.maxRow > 0 && (
        <div className="docview-grid">
          <table style={{ width: layout.width }}>
            <colgroup>
              <col style={{ width: HEAD_WIDTH }} />
              {layout.cols.map((col) => (
                <col key={col.c} style={{ width: col.width }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th />
                {layout.cols.map((col) => (
                  <th key={col.c}>{columnName(col.c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {layout.rows.map((row) => (
                <tr key={row.r} style={{ height: row.height }}>
                  <th>{row.r}</th>
                  {row.cells.map((cell) => (
                    <td key={cell.c} rowSpan={cell.rowSpan} colSpan={cell.colSpan} style={cell.style}>
                      {cell.data?.runs
                        ? cell.data.runs.map((run, i) => (
                            <span key={i} style={fontCss(run.font)}>
                              {run.text}
                            </span>
                          ))
                        : cell.data?.text}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {layout.more > 0 && (
        <button type="button" className="secondary docview-more" onClick={() => setLimit(limit + ROW_STEP)}>
          아래로 {Math.min(ROW_STEP, layout.more).toLocaleString()}줄 더 보기 (남은 줄 {layout.more.toLocaleString()})
        </button>
      )}
      {notes.map((note) => (
        <p key={note} className="docview-status">
          {note}
        </p>
      ))}
    </>
  );
}

export default function ExcelView({ file }) {
  const [book, setBook] = useState(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState(0);
  // 읽은 시트: { tab, data } 또는 { tab, failed: true }
  const [sheet, setSheet] = useState(null);

  useEffect(() => {
    let stopped = false;
    openWorkbook(file).then(
      (opened) => !stopped && setBook(opened),
      () => !stopped && setFailed(true),
    );
    return () => {
      stopped = true;
    };
  }, [file]);

  // 숨긴 시트는 엑셀처럼 보이지 않는다
  const sheets = useMemo(() => book?.sheets.filter((item) => !item.hidden) ?? [], [book]);
  const current = sheets[tab];

  useEffect(() => {
    if (!current || current.chart) return;
    let stopped = false;
    book.read(current).then(
      (data) => !stopped && setSheet({ tab, data }),
      () => !stopped && setSheet({ tab, failed: true }),
    );
    return () => {
      stopped = true;
    };
  }, [book, current, tab]);

  if (failed || !book) {
    return (
      <section className="docview-stage">
        <p className="docview-status" role={failed ? "alert" : undefined}>
          {failed ? "이 엑셀 파일을 읽지 못했습니다. 파일이 깨졌거나 암호가 걸려 있을 수 있습니다." : "파일을 읽는 중…"}
        </p>
      </section>
    );
  }

  const ready = sheet?.tab === tab ? sheet : null;
  return (
    <section className="docview-stage">
      {sheets.length > 1 && (
        <div className="docview-tabs" role="tablist" aria-label="시트">
          {sheets.map((item, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === tab} onClick={() => setTab(i)}>
              {item.name}
            </button>
          ))}
        </div>
      )}
      {!current && <p className="docview-status">보이는 시트가 없습니다.</p>}
      {current?.chart && <p className="docview-status">차트 시트는 보이지 않습니다.</p>}
      {current && !current.chart && !ready && <p className="docview-status">시트를 읽는 중…</p>}
      {ready?.failed && (
        <p className="docview-status" role="alert">
          이 시트를 읽지 못했습니다.
        </p>
      )}
      {ready?.data && <Grid key={tab} sheet={ready.data} font={book.font} />}
    </section>
  );
}
