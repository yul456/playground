// 엑셀(XLSX) 파일을 표로 보이게 읽는다. XLSX는 XML 파일을 묶은 ZIP이라 JSZip과 브라우저의 DOMParser로 읽고,
// 숫자·날짜는 numfmt로 엑셀처럼 꾸민다.
// ExcelJS를 쓰지 않은 까닭: 한국어 엑셀이 번호로만 적는 날짜 형식(27~36번)을 잃어 날짜가 숫자로 보였고,
// npm audit에 걸리는 의존 패키지가 딸려 왔다 (2026-12-10).
import JSZip from "jszip";
import { format, formatColor, getFormatFromId, isDateFormat } from "numfmt";

const FORMAT = { locale: "ko", throws: false };
// 한국어 엑셀에 내장된 날짜·시각 형식 (ECMA-376 18.8.30의 ko-KR 표, ExcelJS의 표와 같다).
// numfmt는 이 번호들을 yyyy-mm-dd 같은 것으로만 채워서 31번 날짜가 "2026년 12월 11일" 대신 "2026-12-11"로 보였다
const KOREAN_FORMATS = {
  27: 'yyyy"年" mm"月" dd"日"',
  28: "mm-dd",
  29: "mm-dd",
  30: "mm-dd-yy",
  31: 'yyyy"년" mm"월" dd"일"',
  32: 'h"시" mm"분"',
  33: 'h"시" mm"분" ss"초"',
  34: "yyyy-mm-dd",
  35: "yyyy-mm-dd",
  36: 'yyyy"年" mm"月" dd"日"',
  50: 'yyyy"年" mm"月" dd"日"',
  51: "mm-dd",
  52: "yyyy-mm-dd",
  53: "yyyy-mm-dd",
  54: "mm-dd",
  55: "yyyy-mm-dd",
  56: "yyyy-mm-dd",
  57: 'yyyy"年" mm"月" dd"日"',
  58: "mm-dd",
};

// XML 도우미. 접두사(x: 등)를 붙여 쓴 파일도 있어 태그는 이름(localName)으로 찾는다
const kids = (node, name) => (node ? [...node.children].filter((el) => el.localName === name) : []);
const kid = (node, name) => kids(node, name)[0] ?? null;
const yes = (value) => value === "1" || value === "true";
// <b/>, <b val="1"/>는 켬, <b val="0"/>은 끔
const flag = (el) => !!el && !/^(0|false)$/.test(el.getAttribute("val") ?? "");
// r:id 속성 (관계 이름공간은 판에 따라 주소가 달라 이름으로 찾는다)
const relId = (el) => [...el.attributes].find((attr) => attr.localName === "id" && attr.namespaceURI)?.value;

async function readXml(zip, path) {
  const entry = path && zip.file(path);
  if (!entry) return null;
  const doc = new DOMParser().parseFromString(await entry.async("string"), "application/xml");
  return doc.getElementsByTagName("parsererror").length ? null : doc.documentElement;
}

// 관계 파일(_rels/….rels)에 적힌 부분 파일들: id → { type, path }. 대상 경로는 그 파일이 있는 폴더 기준이거나 /로 시작한다
async function readRels(zip, partPath) {
  const dir = partPath.slice(0, partPath.lastIndexOf("/") + 1);
  const root = await readXml(zip, `${dir}_rels/${partPath.slice(dir.length)}.rels`);
  const rels = new Map();
  for (const rel of kids(root, "Relationship")) {
    if (rel.getAttribute("TargetMode") === "External") continue;
    const target = rel.getAttribute("Target") ?? "";
    const parts = [];
    for (const part of (target.startsWith("/") ? target.slice(1) : dir + target).split("/")) {
      if (part === "..") parts.pop();
      else if (part !== ".") parts.push(part);
    }
    rels.set(rel.getAttribute("Id"), { type: (rel.getAttribute("Type") ?? "").split("/").pop(), path: parts.join("/") });
  }
  return rels;
}

// 테마 색. 엑셀의 테마 색 번호는 lt1·dk1·lt2·dk2 차례로 시작한다 (테마 파일은 dk1부터라 앞의 두 쌍이 바뀐다).
// 테마 파일이 없으면 오피스 기본 테마의 색을 쓴다
const THEME = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
const OFFICE_THEME = ["FFFFFF", "000000", "E7E6E6", "44546A", "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47", "0563C1", "954F72"];
// 번호로 적는 옛 색 (엑셀 기본 팔레트). 64는 시스템 글자색, 65는 시스템 바탕색
const INDEXED = [
  "000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF",
  "000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF",
  "800000", "008000", "000080", "808000", "800080", "008080", "C0C0C0", "808080",
  "9999FF", "993366", "FFFFCC", "CCFFFF", "660066", "FF8080", "0066CC", "CCCCFF",
  "000080", "FF00FF", "FFFF00", "00FFFF", "800080", "800000", "008080", "0000FF",
  "00CCFF", "CCFFFF", "CCFFCC", "FFFF99", "99CCFF", "FF99CC", "CC99FF", "FFCC99",
  "3366FF", "33CCCC", "99CC00", "FFCC00", "FF9900", "FF6600", "666699", "969696",
  "003366", "339966", "003300", "333300", "993300", "993366", "333399", "333333",
  "000000", "FFFFFF",
];

async function readTheme(zip, path) {
  const root = await readXml(zip, path);
  const scheme = root?.getElementsByTagNameNS("*", "clrScheme")[0];
  return THEME.map((name, i) => {
    const color = kid(scheme, name)?.firstElementChild;
    return color?.getAttribute("lastClr") ?? color?.getAttribute("val") ?? OFFICE_THEME[i];
  });
}

// 밝기 조절(tint): 음수면 어둡게, 양수면 밝게. HSL의 밝기만 바꾼다 (ECMA-376의 방법)
function tinted(hex, tint) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const range = max - min;
  let hue = 0;
  let sat = 0;
  if (range) {
    sat = light > 0.5 ? range / (2 - max - min) : range / (max + min);
    hue = (max === r ? (g - b) / range + (g < b ? 6 : 0) : max === g ? (b - r) / range + 2 : (r - g) / range + 4) / 6;
  }
  const l = tint < 0 ? light * (1 + tint) : light * (1 - tint) + tint;
  const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat;
  const p = 2 * l - q;
  const channel = (t) => {
    t = (t + 1) % 1;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
  };
  const rgb = sat ? [channel(hue + 1 / 3), channel(hue), channel(hue - 1 / 3)] : [l, l, l];
  return rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
}

function readFont(el, colorOf) {
  if (!el) return {};
  const underline = kid(el, "u");
  return {
    name: (kid(el, "name") ?? kid(el, "rFont"))?.getAttribute("val") ?? null,
    size: Number(kid(el, "sz")?.getAttribute("val")) || null,
    bold: flag(kid(el, "b")),
    italic: flag(kid(el, "i")),
    underline: !!underline && underline.getAttribute("val") !== "none",
    strike: flag(kid(el, "strike")),
    color: colorOf(kid(el, "color")),
  };
}

// 칸 바탕색. 무늬 채우기(점·빗금)는 무늬 없이 무늬 색으로 칠한다
function fillColor(el, colorOf) {
  const pattern = kid(el, "patternFill");
  if (pattern) {
    const type = pattern.getAttribute("patternType") ?? (kid(pattern, "fgColor") ? "solid" : "none");
    if (type === "none") return null;
    return colorOf(kid(pattern, "fgColor")) ?? (type === "solid" ? null : colorOf(kid(pattern, "bgColor")));
  }
  const stop = kid(kid(el, "gradientFill"), "stop");
  return stop ? colorOf(kid(stop, "color")) : null;
}

const LINES = {
  thin: "1px solid",
  hair: "1px dotted",
  dotted: "1px dotted",
  dashed: "1px dashed",
  dashDot: "1px dashed",
  dashDotDot: "1px dashed",
  medium: "2px solid",
  mediumDashed: "2px dashed",
  mediumDashDot: "2px dashed",
  mediumDashDotDot: "2px dashed",
  slantDashDot: "2px dashed",
  thick: "3px solid",
  double: "3px double",
};

function readBorder(el, colorOf) {
  const border = {};
  for (const side of ["left", "right", "top", "bottom"]) {
    const line = kid(el, side);
    const style = LINES[line?.getAttribute("style")];
    if (style) border[side] = `${style} ${colorOf(kid(line, "color")) ?? "#000"}`;
  }
  return border;
}

async function readStyles(zip, path, theme) {
  const root = await readXml(zip, path);
  const custom = kids(kid(kid(root, "colors"), "indexedColors"), "rgbColor").map((el) => (el.getAttribute("rgb") ?? "").slice(-6));
  const palette = custom.length ? custom : INDEXED;
  const colorOf = (el) => {
    if (!el || yes(el.getAttribute("auto"))) return null;
    const rgb = el.getAttribute("rgb");
    const themeIndex = el.getAttribute("theme");
    const index = el.getAttribute("indexed");
    const hex = rgb ? rgb.slice(-6) : themeIndex != null ? theme[Number(themeIndex)] : index != null ? (palette[Number(index)] ?? INDEXED[Number(index)]) : null;
    if (!/^[0-9a-f]{6}$/i.test(hex ?? "")) return null;
    const tint = Number(el.getAttribute("tint") ?? 0);
    return `#${tint ? tinted(hex, tint) : hex}`;
  };
  const numFmts = new Map(kids(kid(root, "numFmts"), "numFmt").map((el) => [Number(el.getAttribute("numFmtId")), el.getAttribute("formatCode")]));
  const fonts = kids(kid(root, "fonts"), "font").map((el) => readFont(el, colorOf));
  const fills = kids(kid(root, "fills"), "fill").map((el) => fillColor(el, colorOf));
  const borders = kids(kid(root, "borders"), "border").map((el) => readBorder(el, colorOf));
  const xfs = kids(kid(root, "cellXfs"), "xf").map((el) => {
    const id = Number(el.getAttribute("numFmtId") ?? 0);
    const align = kid(el, "alignment");
    return {
      // 163번까지는 엑셀에 내장된 형식이라 파일에 적지 않는다 (한국어 엑셀의 형식으로 채운다)
      format: numFmts.get(id) ?? KOREAN_FORMATS[id] ?? (id < 164 ? getFormatFromId(id, "ko") : null) ?? "General",
      font: fonts[Number(el.getAttribute("fontId") ?? 0)] ?? fonts[0] ?? {},
      fill: fills[Number(el.getAttribute("fillId") ?? 0)] ?? null,
      border: borders[Number(el.getAttribute("borderId") ?? 0)] ?? {},
      horizontal: align?.getAttribute("horizontal") ?? "general",
      vertical: align?.getAttribute("vertical") ?? "bottom",
      wrap: yes(align?.getAttribute("wrapText")),
      indent: Number(align?.getAttribute("indent") ?? 0),
    };
  });
  if (!xfs.length) xfs.push({ format: "General", font: fonts[0] ?? {}, fill: null, border: {}, horizontal: "general", vertical: "bottom", wrap: false, indent: 0 });
  return { colorOf, xfs, font: fonts[0] ?? {} };
}

// 글 한 칸(si, is). 글자 모양이 섞였으면 [{ text, font }] 조각들로 돌려준다. 읽는 법 표시(rPh)는 뺀다
function readText(node, colorOf) {
  const runs = kids(node, "r");
  if (!runs.length) return kid(node, "t")?.textContent ?? "";
  return runs.map((run) => ({ text: kid(run, "t")?.textContent ?? "", font: readFont(kid(run, "rPr"), colorOf) }));
}

// "AB12" → 열 28, 줄 12
export function columnOf(ref) {
  let column = 0;
  for (const ch of ref.toUpperCase()) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) break;
    column = column * 26 + code - 64;
  }
  return column;
}
const rowOf = (ref) => Number(ref.replace(/^[A-Za-z]+/, "")) || 0;

function formatted(pattern, value) {
  try {
    return format(pattern, value, FORMAT);
  } catch {
    return String(value);
  }
}

// 칸 하나: 보일 글(text, 글자 모양이 섞였으면 runs), 숫자 형식이 정한 글자색(color),
// 기본 정렬을 정하는 값의 종류(kind: text·number·bool·error)
function readCell(el, { strings, styles, date1904 }) {
  const xf = styles.xfs[Number(el.getAttribute("s") ?? 0)] ?? styles.xfs[0];
  const type = el.getAttribute("t") ?? "n";
  const value = kid(el, "v")?.textContent ?? null;
  const cell = { xf, kind: "text", text: "" };
  if (type === "s" || type === "inlineStr") {
    const text = type === "s" ? strings[Number(value)] : readText(kid(el, "is"), styles.colorOf);
    if (Array.isArray(text)) cell.runs = text;
    else cell.text = formatted(xf.format, text ?? "");
  } else if (type === "str" || type === "d") cell.text = formatted(xf.format, value ?? "");
  else if (type === "b") Object.assign(cell, { kind: "bool", text: value === "1" ? "TRUE" : "FALSE" });
  else if (type === "e") Object.assign(cell, { kind: "error", text: value ?? "" });
  else if (value != null && value !== "") {
    // 1904 날짜 체계로 만든 파일은 날짜 일련번호가 1462일 작다 (numfmt는 1900 체계만 안다)
    const number = Number(value) + (date1904 && isDateFormat(xf.format) ? 1462 : 0);
    cell.kind = "number";
    cell.text = formatted(xf.format, number);
    cell.color = formatColor(xf.format, number, { throws: false }) ?? null;
  } else {
    // 계산한 값이 저장되지 않은 수식은 수식을 보인다
    const formula = kid(el, "f")?.textContent;
    if (formula) cell.text = `=${formula}`;
  }
  return cell;
}

async function readSheet(zip, path, book) {
  const root = await readXml(zip, path);
  if (root?.localName !== "worksheet") throw new Error("시트를 읽지 못했습니다");
  const view = kid(kid(root, "sheetViews"), "sheetView");
  const defaults = kid(root, "sheetFormatPr");
  const sheet = {
    rows: new Map(),
    cols: [],
    merges: [],
    maxRow: 0,
    maxCol: 0,
    gridLines: !/^(0|false)$/.test(view?.getAttribute("showGridLines") ?? ""),
    // 기본 줄 높이(pt), 기본 열 너비(글자 수). 열 너비가 없으면 baseColWidth로 엑셀처럼 셈한다
    rowHeight: Number(defaults?.getAttribute("defaultRowHeight")) || 15,
    colWidth: Number(defaults?.getAttribute("defaultColWidth")) || null,
    baseWidth: Number(defaults?.getAttribute("baseColWidth")) || 8,
    // 보이지 않는 것: 그림·차트, 조건부 서식
    drawing: !!kid(root, "drawing"),
    conditional: kids(root, "conditionalFormatting").length > 0,
  };
  for (const col of kids(root, "cols").flatMap((cols) => kids(cols, "col"))) {
    const style = col.getAttribute("style");
    const info = { width: Number(col.getAttribute("width")) || null, hidden: yes(col.getAttribute("hidden")), xf: style ? book.styles.xfs[Number(style)] : null };
    for (let c = Number(col.getAttribute("min")); c <= Math.min(Number(col.getAttribute("max")), 16384); c++) sheet.cols[c] = info;
  }
  let r = 0;
  for (const row of kids(kid(root, "sheetData"), "row")) {
    r = Number(row.getAttribute("r")) || r + 1;
    const cells = new Map();
    let c = 0;
    for (const el of kids(row, "c")) {
      c = el.getAttribute("r") ? columnOf(el.getAttribute("r")) : c + 1;
      cells.set(c, readCell(el, book));
      sheet.maxCol = Math.max(sheet.maxCol, c);
    }
    sheet.rows.set(r, {
      height: Number(row.getAttribute("ht")) || null,
      hidden: yes(row.getAttribute("hidden")),
      xf: yes(row.getAttribute("customFormat")) ? book.styles.xfs[Number(row.getAttribute("s") ?? 0)] : null,
      cells,
    });
    if (cells.size) sheet.maxRow = r;
  }
  for (const el of kids(kid(root, "mergeCells"), "mergeCell")) {
    const [from, to = from] = (el.getAttribute("ref") ?? "").split(":");
    const merge = { r1: rowOf(from), c1: columnOf(from), r2: rowOf(to), c2: columnOf(to) };
    if (!merge.r1 || !merge.c1) continue;
    sheet.merges.push(merge);
    sheet.maxRow = Math.max(sheet.maxRow, merge.r2);
    sheet.maxCol = Math.max(sheet.maxCol, merge.c2);
  }
  return sheet;
}

// 통합 문서를 연다. 시트는 고를 때 읽는다(read)
export async function openWorkbook(file) {
  const zip = await JSZip.loadAsync(file);
  const top = await readRels(zip, "");
  const bookPath = [...top.values()].find((rel) => rel.type === "officeDocument")?.path ?? "xl/workbook.xml";
  const root = await readXml(zip, bookPath);
  if (root?.localName !== "workbook") throw new Error("엑셀 통합 문서가 아닙니다");
  const rels = await readRels(zip, bookPath);
  const part = (type) => [...rels.values()].find((rel) => rel.type === type)?.path;
  const styles = await readStyles(zip, part("styles"), await readTheme(zip, part("theme")));
  const strings = kids(await readXml(zip, part("sharedStrings")), "si").map((si) => readText(si, styles.colorOf));
  const book = { strings, styles, date1904: yes(kid(root, "workbookPr")?.getAttribute("date1904")) };
  const sheets = kids(kid(root, "sheets"), "sheet").map((el) => {
    const rel = rels.get(relId(el));
    return { name: el.getAttribute("name") ?? "", hidden: (el.getAttribute("state") ?? "visible") !== "visible", path: rel?.path, chart: rel?.type === "chartsheet" };
  });
  return { sheets, font: styles.font, read: (sheet) => readSheet(zip, sheet.path, book) };
}
