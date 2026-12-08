// 사진을 눌러 자를 곳을 정한다: 누른 곳을 둘러싼 테두리 안쪽, 바깥 여백. 브라우저 API를 쓰지 않아 Node에서 시험할 수 있다.
// image: { width, height, data } (RGBA)
//
// 누른 곳에 맞추기(fitRegion): 누른 화소와 비슷한 색으로 이어진 곳(4방향)을 찾고, 그곳과 그 안에 든 것(글자·그림 등 둘러싸인 것)을
// 남긴다. 테두리가 여러 겹이면 누른 곳에 따라 몇째 겹 안쪽까지 남길지 정해진다 (가장 안쪽 흰 곳을 누르면 그 흰 곳만,
// 둘째 겹 사이를 누르면 둘째 테두리 안쪽 모두). 둘러싼 테두리의 화소가 자를 곳 가장자리에 남지 않게 한다:
//   1. 이어진 곳의 바깥(둘러싼 테두리 쪽)과 닿은 화소가 가장자리 줄에 있으면 그 줄을 안으로 당긴다 (둥근 모서리. 4px까지,
//      그 안에서 다 피할 수 없는 팔각형 같은 비스듬한 모서리면 당기지 않는다)
//   2. 가장자리 줄이 누른 색과 조금씩 다르면(선의 흐린 가장자리) 3px까지 더 당긴다
// 선 안쪽에 맞추기(inside): 테두리 선을 누르면, 그 선이 둘러싼 곳(가장 큰 구멍)에 맞춘다. 사진이 테두리에 바로 붙어 있어
// 사진을 눌러서는 이어진 곳을 찾을 수 없을 때 쓴다.
// 바깥 여백(trimMargins): 네 모서리의 바탕색과 같은 줄을 둘레에서 걷어 낸다
// 직선 경계에 붙이기(snapEdge): 자를 줄을 끌 때, 가까이에 색이 바뀌는 곧은 줄(경계)이 있으면 거기에 딱 붙인다
//
// 직선 경계: 이웃한 두 줄(가로줄이나 세로줄) 사이에서 색이 40 넘게 바뀌는 화소가 그 줄 길이의 절반 이상인 곳 (edgeShare).
// 사진 두 장을 나란히 붙인 그림이면 두 사진이 만나는 세로줄이 그렇다. 사진 속 무늬는 짧아서 경계가 되지 않는다.
// 누르기(fitAt)는 먼저 누른 곳과 같은 색으로 이어진 곳을 본다(fitRegion. 이웃한 화소끼리 STEP 넘게 다르면 넘어가지 않아 옅은 칸 선에서도
// 멈춘다). 그곳이 한 가지 색이고 네 변이 모두 곧은 경계(squareSides)일 때만 그것을 쓴다(테두리 그림, 표의 칸, 화면의 띠).
// 결이 있는 테두리(액자의 나무)는 그 테두리와 안쪽을 남긴다(fitFrame).
// 아니면(사진처럼 색이 고르지 않거나 변이 들쭉날쭉하면) 누른 곳을 둘러싼 직선 경계 안쪽을 남긴다(fitStraight: 큰 경계부터 찾고,
// 그 안에서 누른 곳을 품는 가장 작은 네모. 액자의 매트 안 사진처럼 겹친 네모)

// 같은 곳으로 볼 색 차이 (누른 화소의 색과 채널마다 견준다)
const TOLERANCE = 48;
// 가장자리 줄이 누른 색과 이보다 평균으로 더 다르면 흐린 가장자리로 보고 더 당긴다
const FRINGE = 16;
const FRINGE_MAX = 3;
// 바깥 여백으로 볼 색 차이
const MARGIN_TOLERANCE = 24;
// 한 가지 색으로 칠한 곳으로 볼 색 차이와 그런 화소의 몫 (누르기가 그곳을 쓸지 정한다)
const FLAT_COLOR = 12;
const FLAT_SHARE = 0.6;
// 둘러싼 쪽 화소를 피하려고 변을 당기는 것은 이만큼까지 (둥근 모서리). 팔각형처럼 비스듬한 모서리는 남긴다
const CORNER_MAX = 4;
// 누르기의 이어진 곳: 이웃한 화소끼리 이보다 더 다르면 넘어가지 않는다 (표의 옅은 칸 선 #c8d2df와 줄무늬 칸 #f6f8fb는 46,
// 머리 칸 #e6edf6과는 30, 대화 칸 #e8edf1과 흰 입력 칸은 23 다르다). 사진의 잔무늬는 이보다 작게 바뀌어 그대로 이어진다
const STEP = 20;
// 곧은 변: 변의 줄이 이만큼 이어진 곳이고, 그 화소들이 이만큼 바깥과 STEP 넘게 다르다
const SQUARE = 0.75;

const near = (data, i, color, tolerance) =>
  Math.abs(data[i] - color[0]) <= tolerance && Math.abs(data[i + 1] - color[1]) <= tolerance && Math.abs(data[i + 2] - color[2]) <= tolerance;

// (x, y)와 비슷한 색으로 이어진 곳. mask[p] = 1이면 그곳. box: 둘레 { x0, y0, x1, y1 } (끝 포함),
// flat: 그곳의 화소 가운데 누른 색과 거의 같은(12 안) 것의 몫 (그림처럼 한 가지 색으로 칠한 곳은 1에 가깝고, 사진은 작다).
// step: 이웃한 화소끼리 이보다 더 다르면 넘어가지 않는다 (누른 색과의 차이 tolerance와 함께 본다)
export function floodRegion({ width, height, data }, x, y, tolerance = TOLERANCE, step = Infinity) {
  const start = y * width + x;
  const color = [data[start * 4], data[start * 4 + 1], data[start * 4 + 2]];
  const mask = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  let top = 0;
  stack[top++] = start;
  mask[start] = 1;
  let x0 = x;
  let x1 = x;
  let y0 = y;
  let y1 = y;
  let count = 0;
  let same = 0;
  const visit = (p, from) => {
    if (mask[p] || !near(data, p * 4, color, tolerance)) return;
    const i = p * 4;
    const j = from * 4;
    if (Math.abs(data[i] - data[j]) > step || Math.abs(data[i + 1] - data[j + 1]) > step || Math.abs(data[i + 2] - data[j + 2]) > step) return;
    mask[p] = 1;
    stack[top++] = p;
  };
  while (top) {
    const p = stack[--top];
    count++;
    if (near(data, p * 4, color, FLAT_COLOR)) same++;
    const px = p % width;
    const py = (p - px) / width;
    if (px < x0) x0 = px;
    if (px > x1) x1 = px;
    if (py < y0) y0 = py;
    if (py > y1) y1 = py;
    if (px > 0) visit(p - 1, p);
    if (px < width - 1) visit(p + 1, p);
    if (py > 0) visit(p - width, p);
    if (py < height - 1) visit(p + width, p);
  }
  return { mask, color, box: { x0, y0, x1, y1 }, count, flat: same / count };
}

// 이어진 곳의 둘레 네모(box)에서 곧은 변의 수. 변마다 바깥쪽부터 세 줄 가운데 이어진 곳이 가장 많이 든 줄을 보고, 그 줄의 75% 넘게가
// 이어진 곳이고, 그 화소들의 75% 넘게가 바깥 이웃과 STEP 넘게 다르면(선이나 다른 색. 그림 끝도 된다) 곧은 변이다.
// 둥근 모서리는 괜찮고, 산등성이처럼 들쭉날쭉한 변이나 색이 서서히 바뀌어 멈춘 변(그러데이션)은 아니다
function squareSides({ width, height, data }, { mask, box }) {
  const side = (horizontal, outer, inward, from, to) => {
    let best = outer;
    let most = -1;
    for (let k = 0; k < 3; k++) {
      const at = outer + k * inward;
      if (horizontal ? at < box.y0 || at > box.y1 : at < box.x0 || at > box.x1) break;
      let n = 0;
      for (let t = from; t <= to; t++) if (mask[horizontal ? at * width + t : t * width + at]) n++;
      if (n > most) {
        most = n;
        best = at;
      }
    }
    if (most < (to - from + 1) * SQUARE) return false;
    const out = best - inward;
    if (out < 0 || out >= (horizontal ? height : width)) return true;
    let hard = 0;
    for (let t = from; t <= to; t++) {
      const p = horizontal ? best * width + t : t * width + best;
      if (!mask[p]) continue;
      const q = horizontal ? out * width + t : t * width + out;
      const i = p * 4;
      const j = q * 4;
      if (mask[q] || Math.abs(data[i] - data[j]) > STEP || Math.abs(data[i + 1] - data[j + 1]) > STEP || Math.abs(data[i + 2] - data[j + 2]) > STEP) hard++;
    }
    return hard >= most * SQUARE;
  };
  return (
    Number(side(true, box.y0, 1, box.x0, box.x1)) +
    Number(side(true, box.y1, -1, box.x0, box.x1)) +
    Number(side(false, box.x0, 1, box.y0, box.y1)) +
    Number(side(false, box.x1, -1, box.y0, box.y1))
  );
}

// box 안에서 bad(p)인 화소가 가장자리 줄에 없을 때까지 줄을 안으로 당긴다. 매번 bad 화소가 가장 많은(몫으로) 줄을 당긴다.
// limit: 한쪽을 이만큼 당겼으면 그쪽은 더 당기지 않는다
function shrinkAway(box, width, bad, limit = Infinity) {
  let { x0, y0, x1, y1 } = box;
  const moved = { top: 0, bottom: 0, left: 0, right: 0 };
  const row = (y) => {
    let n = 0;
    for (let x = x0; x <= x1; x++) if (bad(y * width + x)) n++;
    return n / (x1 - x0 + 1);
  };
  const col = (x) => {
    let n = 0;
    for (let y = y0; y <= y1; y++) if (bad(y * width + x)) n++;
    return n / (y1 - y0 + 1);
  };
  for (let guard = 0; x0 <= x1 && y0 <= y1 && guard < 100000; guard++) {
    const sides = [
      ["top", moved.top < limit ? row(y0) : 0],
      ["bottom", moved.bottom < limit ? row(y1) : 0],
      ["left", moved.left < limit ? col(x0) : 0],
      ["right", moved.right < limit ? col(x1) : 0],
    ];
    const [side, share] = sides.reduce((a, b) => (b[1] > a[1] ? b : a));
    if (share === 0) return { x0, y0, x1, y1 };
    moved[side]++;
    if (side === "top") y0++;
    else if (side === "bottom") y1--;
    else if (side === "left") x0++;
    else x1--;
  }
  return null;
}

// 네모의 네 변 위에 bad(p)인 화소가 있는지
function onLines(rect, width, bad) {
  for (let x = rect.x0; x <= rect.x1; x++) if (bad(rect.y0 * width + x) || bad(rect.y1 * width + x)) return true;
  for (let y = rect.y0; y <= rect.y1; y++) if (bad(y * width + rect.x0) || bad(y * width + rect.x1)) return true;
  return false;
}

// box 안에서 inside(p)가 아닌 화소 가운데 box 둘레와 이어진 것(둘러싼 쪽). 4방향으로 퍼진다
function outsideOf(box, width, inside) {
  const bw = box.x1 - box.x0 + 1;
  const bh = box.y1 - box.y0 + 1;
  const out = new Uint8Array(bw * bh);
  const stack = new Int32Array(bw * bh);
  let top = 0;
  const push = (lx, ly) => {
    const q = ly * bw + lx;
    if (out[q] || inside((box.y0 + ly) * width + box.x0 + lx)) return;
    out[q] = 1;
    stack[top++] = q;
  };
  for (let lx = 0; lx < bw; lx++) {
    push(lx, 0);
    push(lx, bh - 1);
  }
  for (let ly = 0; ly < bh; ly++) {
    push(0, ly);
    push(bw - 1, ly);
  }
  while (top) {
    const q = stack[--top];
    const lx = q % bw;
    const ly = (q - lx) / bw;
    if (lx > 0) push(lx - 1, ly);
    if (lx < bw - 1) push(lx + 1, ly);
    if (ly > 0) push(lx, ly - 1);
    if (ly < bh - 1) push(lx, ly + 1);
  }
  return (p) => {
    const px = p % width;
    const py = (p - px) / width;
    return out[(py - box.y0) * bw + (px - box.x0)] === 1;
  };
}

// 가장자리 줄이 누른 색과 평균으로 FRINGE보다 다르면(선의 흐린 가장자리) FRINGE_MAX까지 더 당긴다.
// 그곳(mask)의 화소만 본다. 팔각형의 모서리처럼 줄에 걸친 바깥 화소는 흐린 가장자리가 아니다
// 4줄 안쪽 줄과도 견주는 것은 위아래로 색이 서서히 바뀌는 곳(벽의 그러데이션) 때문이다. 아래쪽을 누르면 위 가장자리 줄이 누른 색과
// 16 넘게 달라 흐린 가장자리로 잘못 보고 3줄을 깎았다. 진짜 흐린 가장자리는 바로 안쪽의 고른 색과도 다르다
const FRINGE_INWARD = 4;
function trimFringe(rect, image, color, mask) {
  const { width, data } = image;
  const gap = (i, j) => Math.max(Math.abs(data[i] - data[j]), Math.abs(data[i + 1] - data[j + 1]), Math.abs(data[i + 2] - data[j + 2]));
  // from: 가장자리 줄의 첫 화소, step: 줄을 따라가는 간격, n: 화소 수, inward: 안쪽 줄 화소까지의 거리(0이면 견주지 않는다)
  const fringe = (from, step, n, inward) => {
    let toSeed = 0;
    let m = 0;
    let toInner = 0;
    let both = 0;
    for (let k = 0; k < n; k++) {
      const p = from + k * step;
      if (mask && !mask[p]) continue;
      const i = p * 4;
      toSeed += Math.max(Math.abs(data[i] - color[0]), Math.abs(data[i + 1] - color[1]), Math.abs(data[i + 2] - color[2]));
      m++;
      if (inward && (!mask || mask[p + inward])) {
        toInner += gap(i, (p + inward) * 4);
        both++;
      }
    }
    if (m < n * 0.3 || toSeed / m <= FRINGE) return false;
    return !both || toInner / both > FRINGE;
  };
  // 남길 곳이 얇으면 안쪽 줄과 견주지 않는다 (전처럼 누른 색과만 견준다)
  const into = (span) => (span > FRINGE_INWARD * 2 ? FRINGE_INWARD : 0);
  let { x0, y0, x1, y1 } = rect;
  for (let k = 0; k < FRINGE_MAX && y0 < y1 && fringe(y0 * width + x0, 1, x1 - x0 + 1, into(y1 - y0) * width); k++) y0++;
  for (let k = 0; k < FRINGE_MAX && y1 > y0 && fringe(y1 * width + x0, 1, x1 - x0 + 1, -into(y1 - y0) * width); k++) y1--;
  for (let k = 0; k < FRINGE_MAX && x0 < x1 && fringe(y0 * width + x0, width, y1 - y0 + 1, into(x1 - x0)); k++) x0++;
  for (let k = 0; k < FRINGE_MAX && x1 > x0 && fringe(y0 * width + x1, width, y1 - y0 + 1, -into(x1 - x0)); k++) x1--;
  return { x0, y0, x1, y1 };
}

const toCrop = (rect, width, height) => ({ top: rect.y0, bottom: height - 1 - rect.y1, left: rect.x0, right: width - 1 - rect.x1 });

// 누른 곳 (x, y)에 맞춘 자를 곳 { top, bottom, left, right } 와 어떻게 맞췄는지(how: area · inside). 못 찾으면 null.
// inside: 누른 선이 둘러싼 곳에 맞춘다(선은 잘라 낸다). 둘러싼 곳이 없으면 이어진 곳에 맞춘다.
// step: 이어진 곳을 찾을 때 이웃한 화소끼리의 차이 한도 (floodRegion). area에는 곧은 변의 수(square)도 붙인다
export function fitRegion(image, x, y, { inside = false, step = Infinity } = {}) {
  const { width, height } = image;
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  const region = floodRegion(image, x, y, TOLERANCE, step);
  const { mask, box, color } = region;
  const isRegion = (p) => mask[p] === 1;
  const outside = outsideOf(box, width, isRegion);
  if (inside) {
    // 선 안쪽: 이어진 곳(선)도 바깥도 아닌 화소가 구멍이다. 가장 큰 구멍의 둘레에 맞추고, 선이 가장자리에 남지 않게 당긴다
    const hole = largestHole(box, width, (p) => !isRegion(p) && !outside(p));
    const rect = hole && shrinkAway(hole, width, (p) => isRegion(p) || outside(p));
    if (rect) {
      // 선의 흐린 가장자리(둥근 모서리의 회색 화소 등)는 선과 같은 색이 아니어서 구멍에 든다. 안쪽 색보다 선의 색에 가까운 화소가
      // 가장자리 줄에 있으면 3px까지 더 당긴다 (안쪽 색은 가운데 화소. 사진이 들어 있으면 덜 맞지만 3px까지만 당긴다)
      const { data } = image;
      const mid = (((rect.y0 + rect.y1) >> 1) * width + ((rect.x0 + rect.x1) >> 1)) * 4;
      const innerColor = [data[mid], data[mid + 1], data[mid + 2]];
      const gap = (i, c) => Math.max(Math.abs(data[i] - c[0]), Math.abs(data[i + 1] - c[1]), Math.abs(data[i + 2] - c[2]));
      const lineLike = (p) => gap(p * 4, color) < gap(p * 4, innerColor);
      return { ...toCrop(shrinkAway(rect, width, lineLike, FRINGE_MAX) ?? rect, width, height), how: "inside" };
    }
  }
  // 둥근 모서리처럼 4px 안에서 둘러싼 쪽 화소를 다 피할 수 있을 때만 당긴다. 팔각형처럼 비스듬한 모서리는 당겨도 피할 수 없어
  // 당기지 않은 둘레(곧은 변에 닿은 네모)를 쓴다
  let rect = shrinkAway(box, width, outside, CORNER_MAX);
  if (!rect) return null;
  if (onLines(rect, width, outside)) rect = box;
  return {
    ...toCrop(trimFringe(rect, image, color, mask), width, height),
    how: "area",
    flat: region.flat,
    count: region.count,
    square: squareSides(image, region),
    bridged: bridged(region, width),
  };
}

// 이어진 곳이 가는 다리로만 이어진 두 덩어리인지: 둘레 네모 안의 어느 줄(칸)에 이어진 곳이 네모 폭(높이)의 BRIDGE 안만 있고, 그 위·아래
// (왼쪽·오른쪽)에 이어진 곳이 BRIDGE_MASS 넘게씩 있으면 그렇다. 어두운 칸 둘이 좁은 여백으로 붙고 말풍선이 여백에 걸치면, 누른 칸의 바탕이
// 흐린 줄을 타고 검은 테두리로, 말풍선의 검은 둘레를 지나 옆 칸으로 퍼져 칸 둘이 한꺼번에 잡혔다(2026-12-04, 만든 웹툰 그림 55·56)
// 그 줄(칸)이 둘레 네모의 양 끝 어디에도 닿지 않으면(BRIDGE_END px 안) 양쪽 덩어리가 작아도 그렇다. 한 칸의 테두리와 거기 닿은 검은 머리는
// 머리 아래 줄들이 옆 테두리만 있어 가늘지만 양 끝에 닿는다. 칸이 여럿 든 긴 그림에서 어두운 칸 위아래의 칸은 테두리와 검은 머리뿐이라
// 덩어리의 1%·8%였다(2026-12-04, 만든 웹툰 그림 64. 칸 사이 여백 줄에는 말풍선 둘레만 가운데에 있다)
const BRIDGE = 0.05;
const BRIDGE_MASS = 0.2;
const BRIDGE_END = 2;
function bridged({ mask, box, count }, width) {
  const bw = box.x1 - box.x0 + 1;
  const bh = box.y1 - box.y0 + 1;
  const rows = new Int32Array(bh);
  const cols = new Int32Array(bw);
  // 줄(칸)마다 이어진 곳이 둘레 네모의 양 끝에 닿는지
  const rowEnds = new Uint8Array(bh);
  const colEnds = new Uint8Array(bw);
  for (let y = box.y0; y <= box.y1; y++) {
    for (let x = box.x0; x <= box.x1; x++) {
      if (mask[y * width + x]) {
        rows[y - box.y0]++;
        cols[x - box.x0]++;
        if (x - box.x0 <= BRIDGE_END || box.x1 - x <= BRIDGE_END) rowEnds[y - box.y0] = 1;
        if (y - box.y0 <= BRIDGE_END || box.y1 - y <= BRIDGE_END) colEnds[x - box.x0] = 1;
      }
    }
  }
  const split = (counts, across, ends) => {
    let before = 0;
    for (let k = 0; k < counts.length; k++) {
      const after = count - before - counts[k];
      const mass = ends[k] ? count * BRIDGE_MASS : 1;
      if (counts[k] < across * BRIDGE && before >= mass && after >= mass) return true;
      before += counts[k];
    }
    return false;
  };
  return split(rows, bw, rowEnds) || split(cols, bh, colEnds);
}

// box 안에서 hole(p)인 화소들이 이어진 덩어리 가운데 가장 큰 것의 둘레
function largestHole(box, width, hole) {
  const bw = box.x1 - box.x0 + 1;
  const bh = box.y1 - box.y0 + 1;
  const seen = new Uint8Array(bw * bh);
  const stack = new Int32Array(bw * bh);
  let best = null;
  for (let start = 0; start < bw * bh; start++) {
    if (seen[start]) continue;
    const sx = start % bw;
    const sy = (start - sx) / bw;
    if (!hole((box.y0 + sy) * width + box.x0 + sx)) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    let count = 0;
    let x0 = sx;
    let x1 = sx;
    let y0 = sy;
    let y1 = sy;
    while (top) {
      const q = stack[--top];
      count++;
      const lx = q % bw;
      const ly = (q - lx) / bw;
      if (lx < x0) x0 = lx;
      if (lx > x1) x1 = lx;
      if (ly < y0) y0 = ly;
      if (ly > y1) y1 = ly;
      for (const [nx, ny] of [[lx - 1, ly], [lx + 1, ly], [lx, ly - 1], [lx, ly + 1]]) {
        if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
        const n = ny * bw + nx;
        if (seen[n] || !hole((box.y0 + ny) * width + box.x0 + nx)) continue;
        seen[n] = 1;
        stack[top++] = n;
      }
    }
    if (!best || count > best.count) best = { count, x0: box.x0 + x0, y0: box.y0 + y0, x1: box.x0 + x1, y1: box.y0 + y1 };
  }
  return best;
}

// 바깥 여백: 네 모서리 가운데 셋 이상이 같은 색이면 그 색을 바탕으로 보고, 그 색만 있는 줄을 둘레에서 걷어 낸다.
// 자를 곳 { top, bottom, left, right } 또는 null (바탕색을 정하지 못했거나 걷어 낼 줄이 없거나 모두 바탕색)
export function trimMargins({ width, height, data }) {
  const at = (x, y) => (y * width + x) * 4;
  const corners = [at(0, 0), at(width - 1, 0), at(0, height - 1), at(width - 1, height - 1)].map((i) => [data[i], data[i + 1], data[i + 2]]);
  const bg = corners.find((c) => corners.filter((d) => near([d[0], d[1], d[2]], 0, c, MARGIN_TOLERANCE)).length >= 3);
  if (!bg) return null;
  const rowPlain = (y) => {
    for (let x = 0; x < width; x++) if (!near(data, at(x, y), bg, MARGIN_TOLERANCE)) return false;
    return true;
  };
  const colPlain = (x, y0, y1) => {
    for (let y = y0; y <= y1; y++) if (!near(data, at(x, y), bg, MARGIN_TOLERANCE)) return false;
    return true;
  };
  let y0 = 0;
  while (y0 < height && rowPlain(y0)) y0++;
  if (y0 === height) return null;
  let y1 = height - 1;
  while (y1 > y0 && rowPlain(y1)) y1--;
  let x0 = 0;
  while (x0 < width && colPlain(x0, y0, y1)) x0++;
  let x1 = width - 1;
  while (x1 > x0 && colPlain(x1, y0, y1)) x1--;
  if (y0 === 0 && x0 === 0 && y1 === height - 1 && x1 === width - 1) return null;
  return toCrop({ x0, y0, x1, y1 }, width, height);
}

// 경계로 볼 색 차이와, 자를 줄의 길이 가운데 색이 바뀌어야 하는 몫
const EDGE = 40;
const EDGE_SHARE = 0.5;
// 경계는 둘레보다 뚜렷해야 한다: 4줄 떨어진 양쪽 줄보다 이만큼 더 많이 바뀌어야 한다 (자글자글한 무늬는 어느 줄이나 많이 바뀌어 경계가 아니다)
const PROMINENCE = 0.25;
const AROUND = 4;
// 또렷한 경계가 반 화소 자리에 있어 두 줄로 나뉜 것도 본다: 두 줄이 같은 쪽으로 한 줄마다 RAMP_STEP 이상, 합쳐 EDGE 넘게 바뀌면
// (2026-12-03, 반 화소 자리의 옅은 회색 선 #b0b0b0: 흰 바탕 → 선이 255 → 215 → 175로 두 줄에 나뉘어 어느 한 줄도 EDGE를 넘지 않아
// 선을 찾지 못했다). 한 줄마다 10이면 사진 속 부드러운 경계까지 경계가 되어 사진 시험 11개가 깨졌다
const RAMP_STEP = 20;

// 화소 i(경계 b의 줄 b)와 j(줄 b − 1) 사이가 두 줄에 나뉜 경계인지 (바로 옆 줄과 EDGE 넘게 다른 것은 부르는 쪽에서 먼저 본다).
// s: 한 줄 건너의 거리(가로 경계면 폭 × 4, 세로면 4), size: 줄 수. b − 1 → b → b + 1 또는 b − 2 → b − 1 → b가 위처럼 나뉘어 바뀌면 그렇다.
// 두 줄 가운데 한 줄이 혼자 EDGE를 넘으면 그 줄이 경계이고 다른 줄은 아니다(또렷한 경계 옆의 흐린 꼬리까지 경계가 되면 사진 시험의 자리가
// 1줄씩 밀렸다). 나뉜 두 줄의 바로 바깥 줄은 거의 그대로여야 한다(고른 색 → 두 줄 → 고른 색. 사진 속 무늬의 두 줄 변화까지 세면
// 액자 속 사진의 아래 변을 찾기 전에 innerRect가 볼 줄(NESTED_K)이 다 찼다). 사진 속 무늬에도 그런 곳이 꽤 있어(줄마다 24~55px 이어짐)
// innerRect가 겹친 네모의 변을 고를 때는 나뉜 경계를 보지 않는다(longestRun의 ramps = false)
// 화소 i와 j의 세 채널 차이 가운데 가장 큰 것
function maxStep(data, i, j) {
  const a = Math.abs(data[i] - data[j]);
  const g = Math.abs(data[i + 1] - data[j + 1]);
  const z = Math.abs(data[i + 2] - data[j + 2]);
  return a > g ? (a > z ? a : z) : g > z ? g : z;
}

function splitEdge(data, i, j, s, b, size) {
  for (let ch = 0; ch < 3; ch++) {
    const d = data[i + ch] - data[j + ch];
    if (d < RAMP_STEP && d > -RAMP_STEP) continue;
    // b − 1 → b → b + 1
    if (b - 2 >= 0 && b + 2 <= size - 1) {
      const n = data[i + s + ch] - data[i + ch];
      if (n * d > 0 && Math.abs(n) >= RAMP_STEP && Math.abs(n) <= EDGE && Math.abs(d + n) > EDGE &&
        Math.abs(data[j + ch] - data[j - s + ch]) < RAMP_STEP && Math.abs(data[i + 2 * s + ch] - data[i + s + ch]) < RAMP_STEP) return true;
    }
    // b − 2 → b − 1 → b
    if (b - 3 >= 0 && b + 1 <= size - 1) {
      const p = data[j + ch] - data[j - s + ch];
      if (p * d > 0 && Math.abs(p) >= RAMP_STEP && Math.abs(p) <= EDGE && Math.abs(d + p) > EDGE &&
        Math.abs(data[j - s + ch] - data[j - 2 * s + ch]) < RAMP_STEP && Math.abs(data[i + s + ch] - data[i + ch]) < RAMP_STEP) return true;
    }
  }
  return false;
}

// 경계 b와 견줄 둘레의 세기: 4줄 떨어진 양쪽(score(b ± AROUND)) 가운데 센 쪽.
// 다만 센 쪽이 같은 선의 반대쪽 끝이면(둘 사이 가운데 줄은 바뀌지 않고, 반대편 4줄 옆이 더 약하면) 그쪽은 빼고 견준다.
// 두께가 딱 4px인 선은 바깥·안쪽 경계가 서로의 4줄 옆이라 둘 다 지워졌다 (2026-12-02). 양쪽이 같이 센 줄무늬는 전처럼 지운다
// 가운데 줄이 바뀌어도 그쪽 8줄 옆이 바뀌지 않으면 같은 선으로 본다 (2026-12-07): 720폭의 2px 테두리를 1080폭으로 늘리면 선이 끝에서 끝까지 흐려져
// (255 → 212 → 43 → 3 → 48 → 203 → 252) 이웃한 경계 여섯이 모두 줄 전체에서 바뀐다. 양 끝의 경계 둘씩은 4줄 옆이 같은 선의 반대쪽 끝인데 가운데
// 줄도 바뀌는 줄이라 지워져, 끌면 가운데 경계에 붙고 선의 흐린 두 줄이 남았다(만든 웹툰 그림 74: 왼쪽 41, 선 안쪽은 43)
function aroundOf(score, b, here) {
  const lo = score(b - AROUND);
  const hi = score(b + AROUND);
  const plain = (at) => score(at) < here * 0.4;
  if (hi > lo && (plain(b + AROUND / 2) || plain(b + AROUND * 2))) return lo;
  if (lo > hi && (plain(b - AROUND / 2) || plain(b - AROUND * 2))) return hi;
  return Math.max(lo, hi);
}
// 끌 때는 끊이지 않고 이만큼(줄 길이의 몫) 바뀌는 곧은 줄에도 붙는다. 줄이 길면 이 길이(px)만 넘어도 된다
const SNAP_RUN = 0.3;
const SNAP_RUN_PX = 100;

// 자를 줄(side)을 at 자리 가까이(radius 안)의 직선 경계에 붙인다. 붙일 경계가 없으면 null.
// at과 돌려주는 값은 줄의 자리다: top·left는 남길 첫 줄(칸), bottom·right는 잘라 낼 첫 줄(칸) (crop.bottom = 높이 − 자리).
// 경계 b는 b − 1과 b 사이다. 그 사이에서 색이 크게 바뀌는 화소가 자를 줄 길이(지금 남길 곳의 폭이나 높이)의 절반 이상이면 경계다.
// 가장 뚜렷한 경계에 붙이고(비슷하면 at에 가까운 것), 흐린 경계(두세 줄에 걸쳐 바뀜)면 남길 쪽 끝까지 가서 흐린 줄이 남지 않게 한다.
// outer가 false면 선의 바깥쪽 경계에는 붙지 않는다 (2026-12-02 사용자 요청: 보통 선 안쪽만 남기려고 자른다. 화면의 처음 값).
// 선의 바깥쪽: 남길 쪽으로 LINE_MAX 줄 안에 같은 선의 반대쪽 끝(또 하나의 경계)이 있고, 그 사이 띠가 한 가지 색인 경계 (lineEnd)
export function snapEdge({ width, height, data }, side, at, crop, radius, { outer = true } = {}) {
  const horizontal = side === "top" || side === "bottom";
  const from = horizontal ? crop.left : crop.top;
  const to = horizontal ? width - crop.right : height - crop.bottom;
  const size = horizontal ? height : width;
  if (to - from < 8) return null;
  const image = { width, height, data };
  const strength = (b) => snapScore(image, horizontal, b, from, to);
  const lo = Math.max(1, Math.round(at - radius));
  const hi = Math.min(size - 1, Math.round(at + radius));
  const found = [];
  for (let b = lo; b <= hi; b++) {
    const s = strength(b);
    if (s > 0) found.push({ b, s });
  }
  const keep = side === "top" || side === "left" ? 1 : -1;
  // 선 안쪽 그림이 선과 비슷하게 어두워 안쪽 끝이 경계가 못 되는 선(칸마다 잰 선)은 그 바깥쪽 끝 대신 안쪽 끝에 붙인다 (누르기와 같게. 2026-12-04)
  // 선의 바깥쪽 끝으로 보이는 경계라도, 바로 뒤(잘라 낼 쪽)에 줄 전체에 걸친 선이 있고(칸마다 잰 선) 남길 쪽의 반대쪽 끝이 그 절반도 안 되는
  // 길이에만 있으면 버리지 않는다 (2026-12-07): 그 경계는 테두리의 안쪽 끝이고, 남길 쪽 가까이에 테두리와 나란한 짧은 선이 있을 뿐이다.
  // 테두리 바로 안쪽에 가로 속도선이 있는 칸에서 테두리 안쪽 끝(184)과 속도선(189, 줄의 28%) 사이의 흰 띠를 선으로 보아, 끌어도 붙지 않거나
  // (위 174에서) 속도선 사이에 붙었다(위 199·아래 1403, 테두리 안쪽은 184·1416. 만든 웹툰 그림 110). 칸 밖으로 나온 살색 덩어리의 가장자리
  // (65, 줄의 11%)와 테두리 안쪽 끝(44) 사이도 그렇게 보인다. 전에는 테두리 바깥쪽 끝(40)이 걸러지지 않고 안쪽 끝으로 옮겨져 맞았는데,
  // aroundOf를 고친 뒤 40이 걸러지자 선 가운데(42)에 붙었다(그림 115)
  const kept = outer
    ? found
    : found
        .filter((f) => {
          const c = lineEnd(image, horizontal, f.b, keep, from, to, strength);
          if (!c) return true;
          const back = bandFrom(image, horizontal, f.b, -keep, from, to);
          if (!back || back.extent < LINE_EXTENT || back.share < BAND_SHARE) return false;
          const far = bandFrom(image, horizontal, c, -keep, from, to);
          return !far || far.extent < back.extent / 2;
        })
        .map((f) => {
          const c = bandInward(image, horizontal, f.b, keep, from, to);
          return c ? { b: c, s: f.s } : f;
        });
  if (!kept.length) return null;
  const top = Math.max(...kept.map((f) => f.s));
  let best = kept.filter((f) => f.s >= top - 0.05).reduce((a, f) => (Math.abs(f.b - at) < Math.abs(a.b - at) ? f : a)).b;
  for (let k = 0; k < 3 && strength(best + keep) > 0; k++) best += keep;
  return best;
}

// 누르기에서 선의 안쪽 끝으로 볼 때 그 경계에서 바뀌는 곳의 몫 (말풍선이 가린 곳은 바뀌지 않는다)
const LINE_PART = 0.1;
// 선이 줄 길이의 이만큼 넘게 걸쳐 있어야 한다: 경계에서 색이 바뀌고 선 가운데 줄이 선 색인 자리의 처음부터 끝까지
// (말풍선이 가운데를 가려도 선은 양 끝에 보인다)
const LINE_EXTENT = 0.9;

// 이만큼(줄) 안의 띠까지 선으로 본다. 더 두꺼운 띠(액자의 넓은 매트 등)는 한 영역이라 양쪽 경계에 모두 붙는다
const LINE_MAX = 24;
// 선의 처음과 끝 줄의 평균 색이 이만큼 안이면 한 가지 색의 띠(선)로 본다
const LINE_SAME = 24;

// 줄(horizontal) 또는 칸 at의 [from, to) 평균 색
function lineColor({ width, data }, horizontal, at, from, to) {
  const sum = [0, 0, 0];
  for (let k = from; k < to; k++) {
    const i = horizontal ? (at * width + k) * 4 : (k * width + at) * 4;
    sum[0] += data[i];
    sum[1] += data[i + 1];
    sum[2] += data[i + 2];
  }
  return sum.map((v) => v / Math.max(1, to - from));
}

// 경계 b가 선의 바깥쪽 경계이면 그 선의 반대쪽 끝(남길 쪽 경계), 아니면 0. keep: 남길 쪽(1이면 b보다 큰 줄, −1이면 작은 줄). strength: 경계의
// 세기(0이면 경계 아님).
// 흐린 경계(이어진 세 줄까지)를 지나, 바뀌지 않는 줄을 하나 이상 건너 LINE_MAX 안에 또 경계가 있고 그 사이 띠의 처음과 끝 색이 같으면 그렇다.
// 1px 선은 두 경계가 붙어 있어 흐린 경계로 본다(전처럼 선을 잘라 내는 쪽에 붙는다)
function lineEnd(image, horizontal, b, keep, from, to, strength) {
  const size = horizontal ? image.height : image.width;
  let end = b;
  for (let n = 0; n < 3 && strength(end + keep) > 0; n++) end += keep;
  if (strength(end + keep) > 0) return 0;
  for (let c = end + keep; Math.abs(c - b) <= LINE_MAX && c >= 1 && c <= size - 1; c += keep) {
    if (strength(c) <= 0) continue;
    // 띠의 줄: keep이 1이면 end … c − 1, −1이면 c … end − 1
    // 띠가 네 줄 이상이면 양 끝 줄은 빼고 견준다. 선의 끝 줄은 바깥·안쪽과 섞인 흐린 줄일 때가 많다(웹툰 칸의 4px 테두리: 끝 줄이 27·8로
    // 달라 선으로 보지 않아 바깥쪽에 붙었다. 2026-12-02 사용자가 보낸 사진)
    let [first, last] = keep > 0 ? [end, c - 1] : [c, end - 1];
    const mid = Math.floor((first + last) / 2);
    if (last - first >= 3) {
      first++;
      last--;
    }
    const a = lineColor(image, horizontal, first, from, to);
    const z = lineColor(image, horizontal, last, from, to);
    if (Math.max(...a.map((v, k) => Math.abs(v - z[k]))) > LINE_SAME) return 0;
    // 선의 두 끝은 같은 선의 끝이어야 한다: 이쪽 끝에서 바뀌는 칸과 저쪽 끝에서 바뀌는 칸의 띠 가운데 줄 색이 같다. 테두리 바로 안쪽을 지나는
    // 검은 글자(둘레 없음)의 가로획 아래 끝(5줄 안쪽)이 저쪽 끝으로 보여, 테두리 안쪽 끝과 그 사이의 하늘이 선이 되어 누르기·끌기가 테두리 안쪽에서
    // 6줄 더 들어갔다(2026-12-04, 만든 웹툰 그림 52. 이쪽 끝의 띠는 하늘, 저쪽 끝의 띠는 글자의 검은 획이다)
    const near = bandColor(image, horizontal, [b, end], mid, from, to);
    const far = bandColor(image, horizontal, [c, c + keep], mid, from, to);
    if (near && far && Math.max(...near.map((v, k) => Math.abs(v - far[k]))) > LINE_SAME) return 0;
    return c;
  }
  return 0;
}

// 경계 rows(가운데 어느 하나)에서 색이 바뀌는 칸들의 mid 줄 색 (채널마다 가운데 값). 그런 칸이 BAND_MIN개보다 적으면 null
function bandColor({ width, height, data }, horizontal, rows, mid, from, to) {
  const size = horizontal ? height : width;
  const s = horizontal ? width * 4 : 4;
  const idx = (row, k) => (horizontal ? (row * width + k) * 4 : (k * width + row) * 4);
  const [r0, r1] = [Math.min(...rows), Math.max(...rows)];
  const at = [];
  for (let k = from; k < to; k++) {
    for (let r = Math.max(1, r0); r <= Math.min(size - 1, r1); r++) {
      const i = idx(r, k);
      const m = maxStep(data, i, i - s);
      if (m > EDGE || (m >= RAMP_STEP && splitEdge(data, i, i - s, s, r, size))) {
        at.push(idx(mid, k));
        break;
      }
    }
  }
  if (at.length < BAND_MIN) return null;
  return [0, 1, 2].map((ch) => at.map((i) => data[i + ch]).sort((x, y) => x - y)[at.length >> 1]);
}

// 경계 b(b − 1과 b 사이)에서 색이 EDGE 넘게 바뀌는 화소의 몫. horizontal이면 가로 경계(줄 b − 1과 b)를 [from, to) 칸에서,
// 아니면 세로 경계(칸 b − 1과 b)를 [from, to) 줄에서 잰다
export function edgeShare({ width, height, data }, horizontal, b, from, to) {
  if (to <= from) return 0;
  const s = horizontal ? width * 4 : 4;
  const size = horizontal ? height : width;
  let n = 0;
  for (let k = from; k < to; k++) {
    const i = horizontal ? (b * width + k) * 4 : (k * width + b) * 4;
    const m = maxStep(data, i, i - s);
    if (m > EDGE || (m >= RAMP_STEP && splitEdge(data, i, i - s, s, b, size))) n++;
  }
  return n / (to - from);
}

// 경계 b가 둘레보다 뚜렷하면 그 몫, 아니면 0 (4줄 떨어진 양쪽보다 PROMINENCE 넘게 많이 바뀌어야 한다)
function straightShare(image, horizontal, b, from, to) {
  const share = edgeShare(image, horizontal, b, from, to);
  if (share < EDGE_SHARE * 0.6) return share;
  const size = horizontal ? image.height : image.width;
  const side = (at) => (at < 1 || at > size - 1 ? 0 : edgeShare(image, horizontal, at, from, to));
  return share - aroundOf(side, b, share) >= PROMINENCE ? share : 0;
}

// 경계 b에서 색이 바뀌는 화소가 끊이지 않고 이어진 가장 긴 길이의 몫 (2화소까지 끊긴 것은 이어진 것으로 본다).
// ramps: 두 줄에 나뉜 경계도 볼지 (changed)
function longestRun({ width, height, data }, horizontal, b, from, to, ramps = true) {
  const s = horizontal ? width * 4 : 4;
  const size = horizontal ? height : width;
  let best = 0;
  let run = 0;
  let gap = 0;
  for (let k = from; k < to; k++) {
    const i = horizontal ? (b * width + k) * 4 : (k * width + b) * 4;
    const m = maxStep(data, i, i - s);
    if (m > EDGE || (ramps && m >= RAMP_STEP && splitEdge(data, i, i - s, s, b, size))) {
      run += gap + 1;
      gap = 0;
      if (run > best) best = run;
    } else if (run && gap < 2) gap++;
    else {
      run = 0;
      gap = 0;
    }
  }
  return to > from ? best / (to - from) : 0;
}

// 경계 b에서 색이 바뀌는 화소 가운데 BAND_RUN px 넘게 이어진 곳에 든 몫. 끊기지 않고 바뀌는 조각들 사이의 1px 틈은 이어진 것으로 보고,
// 2px 틈은 양쪽 조각이 모두 4px(틈의 두 배) 이상일 때만 이어진 것으로 본다 (2026-12-08. 전에는 longestRun처럼 2px 틈을 늘 이었다).
// 690폭으로 줄인 그림의 망점은 점 2~3px·틈 2~3px이라 2px 틈으로 이어져 망점 줄의 몫이 0.62~0.76이 되고, 누르기가 망점 안에서 멈췄다
// (만든 웹툰 그림 128: 28~662 × 193~200 등. 이제 0). 망점이 닿은 테두리의 끝은 틈이 1px뿐이거나(그림 112 왼쪽: 조각 1~15px·틈은 모두 1px)
// 조각이 틈보다 훨씬 길어(그림 125 왼쪽·127 아래: 조각 6px·틈 2px) 그대로 1.00이다. 1px 틈만 이으면 뒤의 둘이 0이 되어 테두리를 놓친다
function solidShare({ width, height, data }, horizontal, b, from, to) {
  const s = horizontal ? width * 4 : 4;
  const size = horizontal ? height : width;
  let changed = 0;
  let solid = 0;
  // 지금 이어진 곳의 길이(틈도 센다)와 그 안의 바뀐 화소 수, 앞 조각의 길이와 끝난 자리
  let run = 0;
  let count = 0;
  let before = 0;
  let end = 0;
  // 지금 조각의 길이
  let piece = 0;
  const add = (k) => {
    const gap = k - piece - end;
    if (!before || !(gap === 1 || (gap === 2 && before >= 4 && piece >= 4))) {
      if (run >= BAND_RUN) solid += count;
      run = 0;
      count = 0;
    } else run += gap;
    run += piece;
    count += piece;
    changed += piece;
    before = piece;
    end = k;
    piece = 0;
  };
  for (let k = from; k < to; k++) {
    const i = horizontal ? (b * width + k) * 4 : (k * width + b) * 4;
    const m = maxStep(data, i, i - s);
    if (m > EDGE || (m >= RAMP_STEP && splitEdge(data, i, i - s, s, b, size))) piece++;
    else if (piece) add(k);
  }
  if (piece) add(to);
  if (run >= BAND_RUN) solid += count;
  return changed ? solid / changed : 0;
}

// 끌 때 붙을 경계의 세기 (0이면 경계가 아님). 줄 길이의 절반 이상이 바뀌거나, 끊이지 않고 바뀌는 곧은 줄이 줄 길이의 30%나 100px을
// 넘으면(20px 이상) 경계다.
// 팔각형처럼 곧은 변이 자를 줄의 일부만 덮어도 붙는다 (위아래를 먼저 늘린 뒤 옆을 늘릴 때). 어느 쪽이든 4줄 떨어진 양쪽보다 뚜렷해야 한다
function snapScore(image, horizontal, b, from, to) {
  const size = horizontal ? image.height : image.width;
  if (b < 1 || b > size - 1) return 0;
  const score = (at) => (at < 1 || at > size - 1 ? 0 : Math.max(edgeShare(image, horizontal, at, from, to), longestRun(image, horizontal, at, from, to)));
  const here = score(b);
  const long = longestRun(image, horizontal, b, from, to);
  const span = to - from;
  const enough = here >= EDGE_SHARE || (long >= Math.min(SNAP_RUN, SNAP_RUN_PX / span) && long * span >= 20);
  if (!enough) return 0;
  // 짧은 곧은 줄(긴 줄의 12% 등)도 둘레보다 뚜렷하면 되도록, 뚜렷한 정도는 그 세기의 60%까지만 요구한다
  return here - aroundOf(score, b, here) >= Math.min(PROMINENCE, here * 0.6) ? here : 0;
}

// 겹친 네모를 찾을 때: 변이 될 줄은 바뀌는 화소가 끊이지 않고 이만큼(px) 넘게 이어지고, 쪽마다 누른 곳에서 가까운 몇 개만 본다.
// 네모의 변은 제 길이의 80% 넘게 바뀌어야 하고, 네모는 가로세로 16px보다 커야 한다
const NESTED_RUN = 24;
const NESTED_K = 8;
const NESTED_MIN = 16;
const COVER = 0.8;

// 줄 b가 [from, to)에서 COVER 넘게 바뀌고 4줄 떨어진 양쪽보다 뚜렷한지
function covers(image, horizontal, b, from, to) {
  const share = edgeShare(image, horizontal, b, from, to);
  if (share < COVER) return false;
  const size = horizontal ? image.height : image.width;
  const side = (at) => (at < 1 || at > size - 1 ? 0 : edgeShare(image, horizontal, at, from, to));
  return share - aroundOf(side, b, share) >= Math.min(PROMINENCE, share * 0.6);
}

// 경계 b에서 색이 바뀌는 화소가 줄 at을 지나며 끊이지 않고 이어진 길이 (px. 2화소까지 끊긴 것은 이어진 것으로 본다. 없으면 0 이하)
function runThrough({ width, data }, horizontal, b, at, from, to) {
  const s = horizontal ? width * 4 : 4;
  const reach = (dir) => {
    let end = at - dir;
    for (let k = at, gap = 0; k >= from && k < to && gap <= 2; k += dir) {
      const i = horizontal ? (b * width + k) * 4 : (k * width + b) * 4;
      if (maxStep(data, i, i - s) > EDGE) {
        end = k;
        gap = 0;
      } else gap++;
    }
    return end;
  };
  return reach(1) - reach(-1) + 1;
}

// 직선 경계로 찾은 네모(rect, 끝 빼고) 안에서 누른 곳을 품는 더 작은 네모 (액자의 매트 안 사진처럼 겹친 네모. 사진이 그림 폭의 절반이 안 되고
// 둘러싼 네모 폭의 80%가 안 되면 rect를 찾는 단계에서는 경계로 보지 않는다). 네 변이 모두 제 길이의 80% 넘게 바뀌는 네모 가운데 가장 작은 것, 없으면 rect
// 변이 될 줄은 쪽마다 누른 곳에서 가까운 NESTED_K개(NESTED_RUN px 넘게 이어진 줄)에 더해, 누른 줄을 지나며 이어진 길이(runThrough)가 그보다 가까운
// 어느 줄 못지않게 긴 줄도 NESTED_K개까지 본다 (2026-12-07): 넓은 여백 가운데의 작은 칸(그림 폭의 30%)은 rect가 그림 전체라 여기서 찾는데, 칸의
// 왼쪽 위를 누르면 오른쪽으로 가까운 8개가 모두 칸 안 그림의 줄(24~64px)이라 15번째인 오른쪽 테두리(294px)를 보지 못해 아무것도 찾지 못했다
// (만든 웹툰 그림 106. 칸 가운데를 누르면 찾았다)
// raw: rect의 변마다 그 변을 찾은 경계. 그 경계가 누른 줄까지 오지 않고 끝난 선이면 다른 칸의 테두리다 (2026-12-07): 큰 칸의 모서리에 겹쳐 그 밖으로
// 나온 작은 칸을 누르면, 작은 칸에 가려지고도 그림의 55%쯤에 남은 큰 칸의 오른쪽·아래 테두리가 rect의 변이 되어, 작은 칸이 거기서 잘리거나
// (644~1036 × 1004~1416, 칸은 644~1066 × 1004~1466) 큰 칸이 잡혔다(만든 웹툰 그림 104). 그런 변은 그 너머 그림 끝까지 줄을 더 찾는다
function innerRect(image, x, y, rect, raw = {}) {
  // rect의 변을 찾은 경계(raw)가 누른 줄의 한쪽에는 없는지 (BAND_RUN px 넘게 이어진 곳이 없다): 누른 곳까지 오지 않고 끝난 선이다.
  // 누른 줄에서만 끊긴 것(말풍선이 가린 제 칸의 테두리)은 양쪽에 다 남아 있어 그렇지 않다: 누른 줄을 지나는지만 보았더니, 여백에 걸친 말풍선이
  // 아래 테두리의 80%쯤을 가린 칸에서 아래 칸까지 잡혔다(만든 웹툰 그림 10: 44~1036 × 104~2296. 그런 장면 25개가 깨졌다)
  const hidden = (horizontal, side) => {
    if (raw[side] === undefined) return false;
    const from = horizontal ? rect.x0 : rect.y0;
    const to = horizontal ? rect.x1 : rect.y1;
    const at = horizontal ? x : y;
    const run = (a, z) => longestRun(image, horizontal, raw[side], a, z) * (z - a);
    return run(from, Math.min(to, at + BAND_RUN)) < BAND_RUN || run(Math.max(from, at - BAND_RUN), to) < BAND_RUN;
  };
  const open = { x0: hidden(false, "x0"), x1: hidden(false, "x1"), y0: hidden(true, "y0"), y1: hidden(true, "y1") };
  const lines = (horizontal, start, side, dir) => {
    const from = horizontal ? rect.x0 : rect.y0;
    const to = horizontal ? rect.x1 : rect.y1;
    const at = horizontal ? x : y;
    const stop = rect[side];
    const end = !open[side] ? stop : dir < 0 ? 0 : horizontal ? image.height : image.width;
    const found = [];
    let more = 0;
    let longest = NESTED_RUN;
    for (let b = start; (dir < 0 ? b > end : b < end) && more < NESTED_K; b += dir) {
      if (b === stop) {
        found.push(b);
        continue;
      }
      const through = runThrough(image, horizontal, b, at, from, to);
      if ((dir < 0 ? b > stop : b < stop) && found.length < NESTED_K) {
        if (longestRun(image, horizontal, b, from, to, false) * (to - from) >= NESTED_RUN) found.push(b);
      } else if (through >= longest) {
        found.push(b);
        more++;
      }
      if (through > longest) longest = through;
    }
    return found.includes(stop) ? found : [...found, stop];
  };
  const lefts = lines(false, x, "x0", -1);
  const rights = lines(false, x + 1, "x1", 1);
  const tops = lines(true, y, "y0", -1);
  const bottoms = lines(true, y + 1, "y1", 1);
  // rect의 변은 이미 경계다. 다만 누른 곳까지 오지 않은 변은 다른 줄처럼 네모의 변을 COVER 넘게 덮을 때만 쓴다: 그대로 두면 큰 칸 아래로 나온
  // 작은 칸의 아랫부분을 눌렀을 때 큰 칸 아래 테두리 밑의 띠(0~1080 × 1420~1500)가 작은 칸보다 작아서 그것이 골라졌다(그림 104).
  // 그 변 너머의 줄은 그 변의 경계가 네모의 변을 따라 거의 없을 때만(LINE_PART 안) 쓴다: 있으면 그 변이 누른 칸의 테두리다
  const ok = (horizontal, b, from, to, side) => {
    if (b === rect[side]) return !open[side] || covers(image, horizontal, raw[side], from, to);
    const beyond = side === "x0" || side === "y0" ? b < rect[side] : b > rect[side];
    if (beyond && edgeShare(image, horizontal, raw[side], from, to) >= LINE_PART) return false;
    return covers(image, horizontal, b, from, to);
  };
  let best = null;
  for (const y0 of tops) {
    for (const y1 of bottoms) {
      if (y1 - y0 < NESTED_MIN) continue;
      const x0 = lefts.find((b) => ok(false, b, y0, y1, "x0"));
      const x1 = rights.find((b) => ok(false, b, y0, y1, "x1"));
      if (x0 === undefined || x1 === undefined || x1 - x0 < NESTED_MIN) continue;
      if (!ok(true, y0, x0, x1, "y0") || !ok(true, y1, x0, x1, "y1")) continue;
      const area = (x1 - x0) * (y1 - y0);
      if (!best || area < best.area) best = { x0, x1, y0, y1, area };
    }
  }
  return best ? { x0: best.x0, x1: best.x1, y0: best.y0, y1: best.y1 } : rect;
}

// 경계 b에서 dir 쪽으로 그은 선이 있으면 그 반대쪽 끝, 없으면 0. 끌 때의 선 찾기(lineEnd)에 더해, b에서 색이 바뀌는 자리마다 선 가운데 줄의
// 색이 고르게(80%가 그 가운데 값과 LINE_SAME 안) 같아야 한다. lineEnd는 줄 평균 색만 견주어서, 사진 모음에서 오른쪽 두 사진 사이의 흰 틈(16줄)이
// 줄 전체로는 선처럼 보였다(왼쪽 큰 사진의 줄들이 평균을 비슷하게 만든다)
function lineFrom(image, horizontal, b, dir, from, to) {
  const c = lineEnd(image, horizontal, b, dir, from, to, (at) => snapScore(image, horizontal, at, from, to));
  // 선의 반대쪽 끝도 바뀌는 화소가 길게 이어진 경계여야 한다(SOLID, 2026-12-08): 720폭을 늘린 그림에서 테두리 안쪽의 망점 석 줄(23줄)이, 가운데 줄이
  // 흰 고른 띠로 보여 아래 테두리 안쪽 끝(1416)에서 망점 줄(1393, 이어진 몫 0)까지가 선이 되고 누르기가 23줄을 더 깎았다(만든 웹툰 그림 127)
  if (!c || solidShare(image, horizontal, c, from, to) < SOLID) return 0;
  const { width, height, data } = image;
  const mid = Math.floor((b + c - 1) / 2);
  const s = horizontal ? width * 4 : 4;
  const size = horizontal ? height : width;
  const at = [];
  const ks = [];
  for (let k = from; k < to; k++) {
    const i = horizontal ? (b * width + k) * 4 : (k * width + b) * 4;
    const m = maxStep(data, i, i - s);
    if (m > EDGE || (m >= RAMP_STEP && splitEdge(data, i, i - s, s, b, size))) {
      at.push(horizontal ? (mid * width + k) * 4 : (k * width + mid) * 4);
      ks.push(k);
    }
  }
  if (!at.length) return 0;
  // 선 색은 가운데 값(평균이면 말풍선의 흰 곳이 섞여 검은 선과도 멀어진다)
  const color = [0, 1, 2].map((ch) => at.map((i) => data[i + ch]).sort((a, z) => a - z)[at.length >> 1]);
  const even = ks.filter((k, n) => near(data, at[n], color, LINE_SAME));
  if (even.length < at.length * 0.8) return 0;
  return (even[even.length - 1] - even[0] + 1) / (to - from) >= LINE_EXTENT ? c : 0;
}

// 칸마다 잰 선 (2026-12-04): 경계 b에서 색이 바뀌는 칸마다, b 너머(dir 쪽)로 고른 색(첫 화소와 BAND_SAME 안)이 몇 줄 이어지는지 잰다.
// 그런 칸이 BAND_MIN개 넘게 있고 그 BAND_AGREE 넘게가 같은 두께(±1)를 가리키고 선 색이 고르면 선으로 보고, 반대쪽 끝(경계)과
// 그런 칸이 걸친 몫(extent)을 돌려준다. 아니면 null.
// lineFrom은 선의 반대쪽 끝도 줄 전체로 재어 경계(snapScore)여야 하는데, 말풍선이 선을 거의 다 가리거나(보이는 곳이 100px 안팎) 선 안쪽 그림이
// 선과 40 안으로 비슷하면(검은 선 안쪽의 검은 머리, 밤 장면) 반대쪽 끝이 경계가 되지 못해, 누르기가 선 바깥쪽에 맞거나 선을 못 찾고 그림 끝까지 갔다
// (2026-12-04 사용자: 안쪽으로 했는데 테두리도 같이 잡히는 웹툰 사진이 있다. 만든 웹툰 칸 그림으로 재현).
// 선의 첫 줄이 흐린 줄(바깥 줄과 다음 줄 사이의 색)이면 다음 줄부터 잰다. 1px 선은 바깥·안쪽 어느 색 사이에도 있지 않아 흐린 줄이 아니다.
// 마지막 줄 다음 줄이 선과 그 다음 줄 사이의 색이고 선 색에 더 가까우면(반 넘게 선인 흐린 줄) 선에 넣는다. 반이 안 되는 흐린 줄(690폭으로 줄인
// 2px 테두리 안쪽의 10%쯤 어두운 줄)까지 넣었더니, 그 줄을 남기는 누르기 뒤에 테두리 줄이 "걸침 1줄"이 되었다(2026-12-04, 만든 웹툰 그림 60·62)
const BAND_SAME = 16;
const BAND_BLEND = 8;
const BAND_MIN = 16;
const BAND_AGREE = 0.6;
const BAND_BEHIND = 0.3;
const BAND_RUN = 16;
// 선의 첫 줄부터 이만큼(줄)까지 흐린 줄(앞뒤 줄 사이의 색)을 건너뛰고 잰다 (2026-12-07. 전에는 한 줄). 낮은 해상도 원본을 늘린 그림은 선의 끝이
// 두 줄에 걸쳐 흐려진다(720폭을 1080폭으로: 254 → 213 → 42 → 1, 540폭을 2배로: 253 → 192 → 64 → 0). 한 줄만 건너뛰면 선의 바깥쪽 끝에서는 둘째
// 흐린 줄을 2줄 두께의 선으로 재고(끝 181), 선의 첫 검은 줄(181)에서는 뒤의 흐린 두 줄을 선으로 보아(bandInward: b 뒤에 선이 있으면 보지 않는다)
// 진짜 안쪽 끝(185)을 찾지 않아, 누르기·끌기가 181에 맞고 선 4줄이 남았다(만든 웹툰 그림 71. 70·74·76·77·80·82도)
const BAND_RAMP = 3;
// 누르기의 경계는 그 경계에서 바뀌는 화소의 이만큼 넘게가 BAND_RUN px 넘게 이어진 곳에 있어야 한다 (solidShare, 2026-12-07). 망점이 테두리에 닿은
// 칸에서 망점 한 줄이 줄 길이의 58~62%를 바꿔 곧은 경계가 되고, 점 줄 사이의 흰 틈이 선으로도 보여, 누르기가 망점 안에서 멈췄다(만든 웹툰 그림 112:
// 왼쪽 84·아래 1353, 테두리 안쪽은 44·1416. 고치기 전부터 그랬다). 망점 줄은 이어진 몫이 0~0.12, 테두리의 양 끝은 1.00
const SOLID = 0.5;
// 화소 m이 a와 z 사이의 색인지 (채널마다, BAND_BLEND 여유)
function blend(data, m, a, z) {
  for (let ch = 0; ch < 3; ch++) {
    const lo = Math.min(data[a + ch], data[z + ch]) - BAND_BLEND;
    const hi = Math.max(data[a + ch], data[z + ch]) + BAND_BLEND;
    if (data[m + ch] < lo || data[m + ch] > hi) return false;
  }
  return true;
}

// 경계 b에서 색이 바뀌는 칸의 절반 넘게가 dir 쪽 다음 경계(b + dir)에서도 같은 쪽으로 EDGE 넘게 바뀌는지: 그 사이 줄은 흐린 줄이다.
// 줄 전체로 재는 흐린 경계(snapScore(b + dir) > 0)를 바뀌는 칸만으로 잰 것 (2026-12-07): 검은 머리가 위 테두리의 60%에 닿은 늘린 그림에서
// 선 안쪽의 흐린 줄(선 2 → 65 → 186 하늘)이 하늘이 보이는 칸(줄의 11%)에서만 바뀌어 줄 전체로는 경계가 못 되고, 누르면 그 줄이 남았다
// (만든 웹툰 그림 70: 위 184, 테두리 줄은 "걸침 1줄". 이제 185).
// 바뀌는 칸은 BAND_MIN개·줄의 LINE_PART 넘게 있어야 한다: 어두운 칸은 선 안쪽 끝에서 바뀌는 칸이 11~30칸(줄의 1~3%)뿐인데 그것만 보고
// 그림을 1~2줄 더 깎았다(그림 27·71)
function blurAhead({ width, height, data }, horizontal, b, dir, from, to) {
  const size = horizontal ? height : width;
  if (b - 1 + (dir > 0 ? 0 : -1) < 0 || b + (dir > 0 ? 1 : 0) > size - 1) return false;
  const s = horizontal ? width * 4 : 4;
  let changed = 0;
  let more = 0;
  for (let k = from; k < to; k++) {
    const i = horizontal ? (b * width + k) * 4 : (k * width + b) * 4;
    if (maxStep(data, i, i - s) <= EDGE) continue;
    changed++;
    // 선 쪽 줄 l, 흐린 줄 m, 그 다음 줄 n
    const [l, m] = dir > 0 ? [i - s, i] : [i, i - s];
    const n = m + dir * s;
    if (maxStep(data, m, n) > EDGE && blend(data, m, l, n)) more++;
  }
  return changed >= Math.max(BAND_MIN, (to - from) * LINE_PART) && more > changed / 2;
}

function bandFrom(image, horizontal, b, dir, from, to) {
  const { width, height, data } = image;
  const size = horizontal ? height : width;
  const s = horizontal ? width * 4 : 4;
  const idx = (row, k) => (horizontal ? (row * width + k) * 4 : (k * width + row) * 4);
  const inside = (row) => row >= 0 && row < size;
  const between = (m, a, z) => blend(data, m, a, z);
  const first = dir > 0 ? b : b - 1;
  const ts = [];
  const ks = [];
  const starts = [];
  const ends = [];
  let changed = 0;
  for (let k = from; k < to; k++) {
    const i = idx(b, k);
    const m = maxStep(data, i, i - s);
    if (!(m > EDGE || (m >= RAMP_STEP && splitEdge(data, i, i - s, s, b, size)))) continue;
    changed++;
    let start = first;
    for (let n = 0; n < BAND_RAMP && inside(start - dir) && inside(start + dir); n++) {
      const a = idx(start - dir, k);
      const p = idx(start, k);
      const z = idx(start + dir, k);
      if (!(maxStep(data, p, z) > BAND_SAME && maxStep(data, p, a) > BAND_SAME && between(p, a, z))) break;
      start += dir;
    }
    const p0 = idx(start, k);
    let e = start + dir;
    while (Math.abs(e - first) <= LINE_MAX && inside(e) && maxStep(data, idx(e, k), p0) <= BAND_SAME) e += dir;
    if (Math.abs(e - first) > LINE_MAX || !inside(e)) continue;
    if (inside(e + dir)) {
      const q = idx(e, k);
      const z = idx(e + dir, k);
      if (maxStep(data, q, z) > maxStep(data, q, p0) && between(q, p0, z)) e += dir;
    }
    ts.push(Math.abs(e - first));
    ks.push(k);
    starts.push(p0);
    ends.push(idx(e, k));
  }
  if (ts.length < BAND_MIN) return null;
  const counts = new Array(LINE_MAX + 4).fill(0);
  for (const t of ts) counts[t]++;
  let mode = 1;
  let most = -1;
  for (let t = 1; t <= LINE_MAX + 1; t++) {
    const n = counts[t - 1] + counts[t] + counts[t + 1];
    if (n > most) {
      most = n;
      mode = t;
    }
  }
  const agree = [];
  for (let n = 0; n < ts.length; n++) if (Math.abs(ts[n] - mode) <= 1) agree.push(n);
  if (agree.length < BAND_MIN || agree.length < ts.length * BAND_AGREE) return null;
  const color = [0, 1, 2].map((ch) => agree.map((n) => data[starts[n] + ch]).sort((a, z) => a - z)[agree.length >> 1]);
  const even = agree.filter((n) => near(data, starts[n], color, LINE_SAME));
  if (even.length < agree.length * 0.8) return null;
  // 두께: 같은 두께를 가리킨 칸의 80%를 덮는 값 (흐린 줄 하나 차이는 더 두꺼운 쪽으로)
  const sorted = even.map((n) => ts[n]).sort((a, z) => a - z);
  const t = sorted[Math.max(0, Math.ceil(sorted.length * 0.8) - 1)];
  // 그 선을 가리킨 칸이 가장 길게 이어진 길이(px)
  let run = 1;
  let longest = 1;
  for (let n = 1; n < even.length; n++) {
    run = ks[even[n]] === ks[even[n - 1]] + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  // 선과 선 다음 줄(안쪽)의 밝기 차 (칸마다 잰 것의 가운데 값)
  const luma = (i) => data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  const contrast = even.map((n) => Math.abs(luma(starts[n]) - luma(ends[n]))).sort((a, z) => a - z)[even.length >> 1];
  // share: b에서 색이 바뀌는 칸 가운데 그 선을 가리킨 칸의 몫, t: 두께, run: 이어진 길이, color: 선 색, contrast: 선과 안쪽의 밝기 차
  return { c: b + dir * t, extent: (ks[even[even.length - 1]] - ks[even[0]] + 1) / (to - from), share: even.length / changed, t, run: longest, color, contrast };
}

// 경계 b가 dir 쪽에 그은 선의 바깥쪽 끝이고 그 선을 칸마다 재어서만 알 수 있으면(선 안쪽 그림이 선과 비슷하게 어두워 안쪽 끝이 약하다)
// 그 선의 안쪽 끝, 아니면 0. 누르기·끌기·테두리 줄이 함께 쓴다.
// b 뒤(dir 반대쪽)에 선이 있으면 b가 이미 선의 안쪽 끝이라 보지 않는다: 곧은 경계 바로 옆의 JPG 얼룩이 칸마다 같은 두께의 띠처럼 보여 누르기가
// 사진을 1~23줄 더 깎았다. 뒤쪽 선은 바뀌는 칸의 BAND_BEHIND 넘게가 가리켜야 한다(말풍선 안 글자의 획이 경계에 걸친 칸 20개가 선으로 보였다).
// 1줄 선은 안쪽 줄과 밝기(휘도)가 BAND_SAME 넘게 달라야 한다: 사진 모음의 사진 첫 줄이 JPG 색 번짐으로 다음 줄과 색이 18쯤 달라 1px 선으로 보여
// 사진을 한 줄 깎았는데, 밝기는 같았다(JPG는 색을 반 해상도로 줄여 담아 번짐이 색에만 생긴다. 잰 값 100.7 대 101.2). 그래서 전에는 1줄 선을 다
// 버렸는데, 720폭으로 줄인 웹툰의 2px 테두리는 1줄 선이 되어 안쪽이 검은 머리(밝기 차 25)나 아주 어두운 칸(30쯤)이면 끌면 테두리 바깥쪽에 붙고,
// 말풍선이 위 테두리의 절반 넘게를 가리면 누르기가 위 테두리를 못 찾고 그림 끝까지 갔다(2026-12-04, 만든 웹툰 그림 59·61·65)
// 선은 b에서 바뀌는 칸의 절반(BAND_SHARE) 넘게가 가리켜야 한다: 테두리 없는 칸의 가장자리에서 반짝이·말풍선이 있는 칸 몇 십 개(4%)가 같은
// 두께를 가리켜 칸을 3~6줄 깎았다(2026-12-04, 만든 웹툰 그림 40. 선을 찾은 칸들은 95% 넘게)
// 다만 뒤의 선(띠) 너머에 앞의 선과 같은 색의 선이 또 있으면, 뒤의 것은 두 칸의 테두리 사이에 낀 좁은 여백(24px 안)이라 막지 않는다: 어두운 칸
// 둘이 좁은 흰 여백으로 붙으면 여백이 뒤의 선으로 보여 누르기·끌기가 테두리 바깥쪽에 맞았다(2026-12-04, 만든 웹툰 그림 55·56)
// b 뒤로 그림 끝까지 LINE_MAX 줄 안이면 두께가 얼마든 밝기 차를 본다 (2026-12-07): 테두리가 그림 끝에 붙은 칸은 선의 바깥쪽 끝이 그림 밖이라 b 뒤의
// 선을 알아볼 수 없고, 선 바로 안쪽의 JPG 색 번짐(2~4줄, 밝기 차 1)이 선으로 보여 누르기·끌기가 그림을 더 깎았다(만든 웹툰 그림 107: 왼쪽 7·아래
// 1491, 선 안쪽은 5·1495). 그래서 그림 끝에서 24줄 안에서는 안쪽 그림과 밝기가 16 안으로 같고 색만 다른 선을 이 길로는 찾지 못한다
const BAND_SHARE = 0.5;
function bandInward(image, horizontal, b, dir, from, to) {
  const band = bandFrom(image, horizontal, b, dir, from, to);
  const behind = dir > 0 ? b : (horizontal ? image.height : image.width) - b;
  if (!band || band.share < BAND_SHARE || ((band.t < 2 || behind <= LINE_MAX) && band.contrast <= BAND_SAME)) return 0;
  const gap = (end) => {
    const far = bandFrom(image, horizontal, end, -dir, from, to);
    return Boolean(far) && Math.max(...far.color.map((v, c) => Math.abs(v - band.color[c]))) <= LINE_SAME;
  };
  const line = lineFrom(image, horizontal, b, -dir, from, to);
  if (line && !gap(line)) return 0;
  const back = bandFrom(image, horizontal, b, -dir, from, to);
  if (back && back.share >= BAND_BEHIND && !gap(back.c)) return 0;
  return band.c;
}

// 누른 곳 (x, y)를 둘러싼 직선 경계 안쪽. 네 쪽으로 가장 가까운 경계(없으면 그림 끝)까지를 남긴다.
// 처음에는 그림 전체 길이로 재서 절반 이상 바뀌는 줄을 찾고, 찾은 네모 안에서 한 번 더 찾을 때는 네모 길이의 80% 넘게 바뀌어야
// 경계로 본다 (네모 안의 글자 띠 같은 짧은 줄에 걸리지 않게). 누른 곳에서 바깥쪽으로 찾으므로 두세 줄에 걸친 흐린 경계는 안쪽 끝에서 멈춘다.
// 마지막으로 그 안에서 누른 곳을 품는 더 작은 네모를 찾는다(innerRect). 그림 전체가 남으면(경계가 없으면) null
export function fitStraight(image, x, y) {
  const { width, height } = image;
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  let rect = { x0: 0, y0: 0, x1: width, y1: height };
  // 흐린 경계(두세 줄에 걸쳐 바뀜)면 안쪽(dir) 끝까지 간다. 끌 때(snapEdge)와 같다. 웹툰 칸의 테두리 안쪽 흐린 줄(163)이 남았다
  // (2026-12-02 사용자가 보낸 사진: 끌면 186, 누르면 185). 누른 곳(at)은 넘지 않는다
  // 찾은 경계가 누른 쪽(dir)에 그은 선의 바깥쪽 끝이면 그 선의 안쪽 끝으로 간다. 선 안쪽 사진이 어두우면 안쪽 끝은 약해서(바뀌는 곳이 적어)
  // 누른 곳에서 바깥으로 찾을 때 지나치고 선의 바깥쪽 끝에서 멈췄다(2026-12-03, 어두운 바탕의 웹툰 칸 그림: 위 201, 끌면 206)
  // 선 안쪽 그림이 선과 비슷하게 어두우면(검은 머리, 밤 장면) 안쪽 끝이 약해 lineFrom이 못 찾는다. 그때는 칸마다 잰 선으로 본다(bandInward, 2026-12-04)
  // 흐린 줄은 그 경계에서 바뀌는 칸만으로도 본다(blurAhead, 2026-12-07)
  const blurIn = (horizontal, b, dir, at, from, to) => {
    const c = lineFrom(image, horizontal, b, dir, from, to) || bandInward(image, horizontal, b, dir, from, to);
    if (c && (dir > 0 ? c <= at : c > at + 1)) b = c;
    const blurry = (e) => snapScore(image, horizontal, e + dir, from, to) > 0 || blurAhead(image, horizontal, e, dir, from, to);
    for (let k = 0; k < 3 && (dir > 0 ? b + dir <= at : b + dir > at + 1) && blurry(b); k++) b += dir;
    return b;
  };
  // 경계: 줄 길이의 need 넘게 바뀌거나, 그 줄이 누른 곳 반대쪽(away)에 그은 선의 안쪽 끝이면(바뀌는 곳이 LINE_PART 넘게이고 줄의 양 끝 가까이까지
// 걸쳐 있고(LINE_EXTENT. 표지판 팔각형의 곧은 변, 표 칸 안의 글자 네모, 사진 속 능선은 줄의 일부에만 있다), 끌 때의
  // 선 바깥쪽 찾기(lineEnd)로 그 너머에 고른 띠와 반대쪽 끝이 있으면). 웹툰 칸의 위 테두리에 말풍선이 걸쳐 테두리가 절반 넘게 가려지면
  // 누르기가 위 테두리를 찾지 못하고 그림 끝이나 테두리 바깥쪽까지 잡혔다(2026-12-03, 만든 웹툰 칸 그림. 끌 때는 붙었다)
  // 칸마다 잰 선(bandFrom)이 줄의 양 끝 가까이까지 걸쳐 있어도 된다 (말풍선이 선의 85%쯤을 가리면 보이는 곳이 100px 안팎이라 줄 전체로는
  // 경계가 되지 못했다. 2026-12-04). 그 선은 BAND_RUN px 넘게 끊기지 않고 이어진 곳이 있어야 한다: 망점(작은 점의 줄)이 줄 전체에 걸친
  // 점선처럼 보여 누르기가 망점 줄에서 멈췄다(만든 웹툰 그림 38. 점 하나는 2px, 가려진 테두리의 보이는 곳은 50px 넘게)
  const lineBand = (horizontal, b, dir, from, to) => {
    const band = bandFrom(image, horizontal, b, dir, from, to);
    return Boolean(band) && band.extent >= LINE_EXTENT && band.run >= BAND_RUN;
  };
  const lineAt = (horizontal, b, away, from, to, need) => {
    if (straightShare(image, horizontal, b, from, to) >= need) return true;
    if (edgeShare(image, horizontal, b, from, to) < LINE_PART) return false;
    if (snapScore(image, horizontal, b, from, to) > 0 && lineFrom(image, horizontal, b, away, from, to) > 0) return true;
    if (lineBand(horizontal, b, away, from, to)) return true;
    // 선이 누른 쪽에 있고 그 안쪽 그림이 선과 비슷하게 어두우면(안쪽 끝이 약하다) 바깥쪽 끝을 경계로 본다. blurIn이 안쪽 끝으로 옮긴다.
    // 어두운 그림이 네 테두리에 다 닿고 말풍선이 위 테두리의 절반쯤을 가리면 위 테두리를 못 찾고 그림 끝까지 갔다(2026-12-04, 만든 웹툰 그림 27)
    return lineBand(horizontal, b, -away, from, to) && bandInward(image, horizontal, b, -away, from, to) > 0;
  };
  // 어느 길로 찾은 경계든 바뀌는 화소가 길게 이어진 곳에 있어야 한다(SOLID. 망점의 줄은 아니다). 값싼 것부터 본다(2026-12-08. 결과는 같다):
  // 어느 길이든 바뀌는 곳이 LINE_PART는 넘어야 하고, 망점 줄은 선 찾기(lineAt)까지 가지 않는다. 망점이 칸 전체를 덮은 그림은 줄마다 선 찾기를
  // 다 해 보느라 누르기 한 번이 0.4~0.9초였다(만든 웹툰 그림 117~137)
  const edgeAt = (horizontal, b, away, from, to, need) =>
    edgeShare(image, horizontal, b, from, to) >= LINE_PART && solidShare(image, horizontal, b, from, to) >= SOLID && lineAt(horizontal, b, away, from, to, need);
  // rect의 변마다 그 변을 찾은 경계 (blurIn으로 옮기기 전)
  const raw = {};
  for (let pass = 0; pass < 3; pass++) {
    const need = pass === 0 ? EDGE_SHARE : 0.8;
    const next = { ...rect };
    // 찾은 경계 (blurIn으로 옮기기 전)
    const at = {};
    for (let b = x; b > rect.x0; b--) {
      if (edgeAt(false, b, -1, rect.y0, rect.y1, need)) {
        at.x0 = b;
        next.x0 = blurIn(false, b, 1, x, rect.y0, rect.y1);
        break;
      }
    }
    for (let b = x + 1; b < rect.x1; b++) {
      if (edgeAt(false, b, 1, rect.y0, rect.y1, need)) {
        at.x1 = b;
        next.x1 = blurIn(false, b, -1, x, rect.y0, rect.y1);
        break;
      }
    }
    for (let b = y; b > rect.y0; b--) {
      if (edgeAt(true, b, -1, rect.x0, rect.x1, need)) {
        at.y0 = b;
        next.y0 = blurIn(true, b, 1, y, rect.x0, rect.x1);
        break;
      }
    }
    for (let b = y + 1; b < rect.y1; b++) {
      if (edgeAt(true, b, 1, rect.x0, rect.x1, need)) {
        at.y1 = b;
        next.y1 = blurIn(true, b, -1, y, rect.x0, rect.x1);
        break;
      }
    }
    // 찾은 경계가 새 네모의 그 변을 따라서는 거의 바뀌지 않으면(LINE_PART 안) 버린다. 칸이 여럿 든 긴 그림에서 다른 칸들의 옆 테두리가 그림 높이의
    // 절반 넘게 이어져, 옆 테두리가 없는 칸을 눌러도 그 자리가 옆 경계로 잡혔다(2026-12-04, 만든 웹툰 그림 18)
    const across = (horizontal, b, from, to) => b === undefined || edgeShare(image, horizontal, b, from, to) >= LINE_PART;
    if (!across(false, at.x0, next.y0, next.y1)) next.x0 = rect.x0;
    if (!across(false, at.x1, next.y0, next.y1)) next.x1 = rect.x1;
    if (!across(true, at.y0, next.x0, next.x1)) next.y0 = rect.y0;
    if (!across(true, at.y1, next.x0, next.x1)) next.y1 = rect.y1;
    if (next.x0 === rect.x0 && next.x1 === rect.x1 && next.y0 === rect.y0 && next.y1 === rect.y1) break;
    for (const side of ["x0", "x1", "y0", "y1"]) if (next[side] !== rect[side]) raw[side] = at[side];
    rect = next;
  }
  rect = innerRect(image, x, y, rect, raw);
  if (rect.x0 === 0 && rect.y0 === 0 && rect.x1 === width && rect.y1 === height) return null;
  return { top: rect.y0, bottom: height - rect.y1, left: rect.x0, right: width - rect.x1, how: "straight" };
}

// 무늬가 있는 테두리(액자의 나무 결): 둘레 네모의 이만큼 넘게를 차지하는 구멍을 품어야 하고, 둘레 네모는 가로세로 이만큼(px)보다 커야 한다
const FRAME_HOLE = 0.25;
const FRAME_FILL = 0.9;
const FRAME_MIN = 32;
// 둘레를 넓힐 때 넘는 띠 바깥과 안쪽의 평균 색이 이만큼 안이면 같은 바탕으로 본다
const FRAME_SAME = 24;
// 액자의 막대(구멍 둘레의 네 변)는 가장 두꺼운 변이 가장 얇은 변의 이만큼 배 안이다
const FRAME_EVEN = 3;

// (x, y) 둘레 (2r+1)×(2r+1)에서 채널마다 가운데 값(중앙값)에 가장 가까운 화소. 결의 짙은 줄처럼 튀는 화소를 눌러도
// 테두리의 보통 색에서 찾게 한다 (누른 화소에서 찾으면 시험 사진 액자의 나무 454곳 가운데 6곳에서 고리가 끊겼다)
function typicalNear({ width, height, data }, x, y, r = 2) {
  const at = [];
  const channels = [[], [], []];
  for (let yy = Math.max(0, y - r); yy <= Math.min(height - 1, y + r); yy++) {
    for (let xx = Math.max(0, x - r); xx <= Math.min(width - 1, x + r); xx++) {
      const i = (yy * width + xx) * 4;
      at.push([xx, yy]);
      for (let k = 0; k < 3; k++) channels[k].push(data[i + k]);
    }
  }
  const middle = channels.map((v) => [...v].sort((a, b) => a - b)[v.length >> 1]);
  let best = 0;
  let bestGap = Infinity;
  for (let n = 0; n < at.length; n++) {
    const gap = Math.max(Math.abs(channels[0][n] - middle[0]), Math.abs(channels[1][n] - middle[1]), Math.abs(channels[2][n] - middle[2]));
    if (gap < bestGap) {
      bestGap = gap;
      best = n;
    }
  }
  return { x: at[best][0], y: at[best][1] };
}

// 무늬가 있는 테두리를 누르면 그 테두리와 안쪽. 결이 있어 한 가지 색이 아니고, 막대 하나하나가 직선 경계 사이에 끼어 있어서
// 직선 경계로 찾으면 누른 막대 한 줄만 잡힌다. 누른 색과 48 안으로 이어진 곳(Alt와 같은 찾기, 이웃 차이 한도 없음)이 네 변이 곧은 고리이고
// 안에 큰 구멍(그 테두리 안쪽)을 품으면 테두리로 본다. 결 때문에 누른 색에 따라 가장자리 한두 줄이 빠질 수 있어 둘레는 가까운(2줄 안)
// 직선 경계에 맞춘다. 고리가 그림 전체를 둘러싸면(액자 둘레의 벽) 쓰지 않는다. 테두리가 아니면 null
function fitFrame(image, x, y) {
  const { width, height } = image;
  const seed = typicalNear(image, x, y);
  const region = floodRegion(image, seed.x, seed.y);
  const { mask, box } = region;
  const bw = box.x1 - box.x0 + 1;
  const bh = box.y1 - box.y0 + 1;
  if (bw < FRAME_MIN || bh < FRAME_MIN) return null;
  if (box.x0 === 0 && box.y0 === 0 && box.x1 === width - 1 && box.y1 === height - 1) return null;
  if (squareSides(image, region) < 4) return null;
  const isRegion = (p) => mask[p] === 1;
  const outside = outsideOf(box, width, isRegion);
  const hole = largestHole(box, width, (p) => !isRegion(p) && !outside(p));
  if (!hole) return null;
  const hw = hole.x1 - hole.x0 + 1;
  const hh = hole.y1 - hole.y0 + 1;
  if (hw < NESTED_MIN || hh < NESTED_MIN || hw * hh < bw * bh * FRAME_HOLE) return null;
  // 구멍은 액자 속 그림처럼 네모여야 한다(둘레 네모의 FRAME_FILL 넘게가 구멍). 웹툰 칸의 고른 바탕(옅은 하늘)을 누르면 가운데 사람이
  // 구멍으로 보여 칸 바탕을 액자로 보고, 둘레를 3줄 안의 경계까지 넓혀 얇은(2~3px) 테두리가 들어갔다(2026-12-04, 만든 웹툰 그림 46:
  // 사람 구멍은 58~84%, 액자 시험 사진의 구멍은 98% 넘게, 1px 테두리를 고리로 본 것은 91%)
  if (hole.count < hw * hh * FRAME_FILL) return null;
  // 고리가 선과 거기 이어진 사진이면(사진의 선과 비슷한 색이 선까지 이어진 것) 선 안쪽. 넓히기 전의 둘레로 본다
  // (넓히면 액자 바깥의 밝은 턱이 들어와 그것을 선으로 보게 된다)
  const ring = { top: box.y0, bottom: height - 1 - box.y1, left: box.x0, right: width - 1 - box.x1, how: "area" };
  const inner = insideLine(image, x, y, ring, mask);
  // 다만 가는 다리로 이어진 덩어리면(bridged) 테두리가 아니다 (2026-12-07): 넓은 칸 아래 나란한 칸 둘 가운데 어두운 칸을 누르면, 그 칸의 바탕이 제
  // 테두리와 여백에 걸친 말풍선의 검은 둘레를 지나 위 칸·옆 칸의 테두리로 이어져 위 칸의 안쪽이 구멍으로 보이고, 칸 셋을 두른 선의 안쪽(34~1046 ×
  // 104~1796)이 잡혔다(만든 웹툰 그림 103. 누른 칸은 554~1046 × 904~1796)
  if (inner !== ring) return bridged(region, width) ? null : inner;
  // 선과 거기 이어진 사진이 아니면 액자여야 한다: 막대 네 변이 비슷하게 두껍다(시험 사진의 액자는 1.8배까지). 칸이 여럿 든 긴 그림에서 검은 머리·
  // 어두운 칸이 검은 테두리와, 칸 사이 여백을 건너는 말풍선의 검은 둘레로 이어져 한 덩어리가 되고 다른 칸의 하늘이 구멍으로 보여, 누르기가 칸 셋을
  // 한꺼번에 잡았다(2026-12-04, 만든 웹툰 그림 64: 위 1828px, 나머지 1px)
  const bars = [hole.y0 - box.y0, box.y1 - hole.y1, hole.x0 - box.x0, box.x1 - hole.x1];
  if (Math.max(...bars) > FRAME_EVEN * Math.max(1, Math.min(...bars))) return null;
  // 둘레 밖으로 3줄 안의 직선 경계(끌 때 붙는 기준) 가운데 가장 바깥 것까지 넓힌다. 액자 바깥 두 줄의 밝은 턱은 짙은 나무를 누르면
  // 같은 색으로 들지 않는데, 가장 뚜렷한 경계에 맞추면 턱과 나무 사이(안쪽)가 골라져 테두리가 두 줄 깎였다.
  // 다만 넘는 띠 바깥의 색이 둘레 안쪽 줄의 색과 비슷하면(바탕에 그은 가는 선) 넘지 않는다. 안 그러면 벽에 그은 3px 선 안쪽의 벽을 눌렀을 때
  // 그 선까지 잡혔다
  const mean = (horizontal, line, from, to) => {
    const sum = [0, 0, 0];
    for (let t = from; t < to; t++) {
      const i = (horizontal ? line * width + t : t * width + line) * 4;
      for (let c = 0; c < 3; c++) sum[c] += image.data[i + c];
    }
    return sum.map((v) => v / (to - from));
  };
  const widen = (horizontal, at, dir, from, to) => {
    const inside = mean(horizontal, dir < 0 ? at : at - 1, from, to);
    let edge = at;
    for (let k = 1; k <= 3; k++) {
      const b = at + dir * k;
      if (b < 1 || b > (horizontal ? height : width) - 1) break;
      if (snapScore(image, horizontal, b, from, to) <= 0) continue;
      const out = mean(horizontal, dir < 0 ? b - 1 : b, from, to);
      if (Math.max(...out.map((v, c) => Math.abs(v - inside[c]))) > FRAME_SAME) edge = b;
    }
    return edge;
  };
  const top = widen(true, box.y0, -1, box.x0, box.x1 + 1);
  const bottom = widen(true, box.y1 + 1, 1, box.x0, box.x1 + 1);
  const left = widen(false, box.x0, -1, box.y0, box.y1 + 1);
  const right = widen(false, box.x1 + 1, 1, box.y0, box.y1 + 1);
  return { top, bottom: height - bottom, left, right: width - right, how: "area" };
}

// 이어진 곳으로 찾은 네모(crop)의 가장자리가 테두리 선이면 그 선 안쪽으로 당긴다. 사진의 누른 곳 색이 테두리 선 색과 48 안이면
// 이어진 곳이 선까지 퍼져 선의 바깥쪽 경계에 맞춰졌다(2026-12-02 사용자: 경계선 안쪽이 아니라 바깥쪽으로 잡혀 선이 들어갈 때가 있다).
// 변마다 가장자리 줄부터 안쪽으로, 또 바로 바깥 줄부터 바깥쪽으로 고른 색(화소의 90%가 첫 줄 평균과 LINE_EVEN 안)의 띠를 잰다(LINE_MAX 줄까지).
// 같은 색이면 두 띠를 합친 것이 그 변의 선이다(흐린 가장자리를 당겨 가장자리가 선 가운데에 올 때가 있다). 선은 네모를 한 바퀴 두르니,
// 어느 변의 안쪽 띠를 선으로 보면 다른 변마다 같은 색(LINE_SAME 안)·같은 두께(1줄 안)의 선이 있어야 한다(선이 사진에 이어지지 않은 변은
// 선이 네모 바로 바깥에 있다). 선 안쪽 사진이 선과 비슷한 색이면 그 변의 띠는 더 두껍게 재지니 그런 변은 하나까지 괜찮다.
// 표의 칸에 든 글자 둘레의 여백은 변마다 두께가 달라 걸리지 않는다. 누른 곳이 선 위면 그대로 둔다.
// ring(무늬가 있는 테두리의 이어진 곳)을 주면, 당길 변 가운데 하나에서 그 변 길이의 30% 넘게가 선 두께만큼만 이어진 곳이어야 한다.
// 사진이 선에 이어진 것이면 사진이 밝은 곳에서는 선만 남는다. 액자의 나무는 막대 폭만큼 고르게 두꺼워 가장자리의 고른 띠를 선으로 보지 않는다
const LINE_EVEN = 16;
const LINE_EVEN_SHARE = 0.9;
const LINE_ONLY = 0.3;
function insideLine(image, x, y, crop, ring = null) {
  const { width, height, data } = image;
  const x0 = crop.left;
  const x1 = width - crop.right;
  const y0 = crop.top;
  const y1 = height - crop.bottom;
  if (x1 - x0 < NESTED_MIN * 2 || y1 - y0 < NESTED_MIN * 2) return crop;
  const even = (horizontal, at, from, to, color) => {
    let n = 0;
    for (let k = from; k < to; k++) {
      const i = horizontal ? (at * width + k) * 4 : (k * width + at) * 4;
      if (near(data, i, color, LINE_EVEN)) n++;
    }
    return n >= (to - from) * LINE_EVEN_SHARE;
  };
  // at부터 dir 쪽으로 고른 띠: { color, t } (가장자리 줄이 고르지 않거나 LINE_MAX 줄을 넘거나 그림 끝까지 이어지면 null)
  const band = (horizontal, at, dir, from, to) => {
    const size = horizontal ? height : width;
    if (at < 0 || at >= size) return null;
    const color = lineColor(image, horizontal, at, from, to);
    if (!even(horizontal, at, from, to, color)) return null;
    let t = 1;
    while (t <= LINE_MAX && at + dir * t >= 0 && at + dir * t < size && even(horizontal, at + dir * t, from, to, color)) t++;
    const end = at + dir * t;
    return t > LINE_MAX || end < 0 || end >= size ? null : { color, t };
  };
  // [가로줄인지, 가장자리 줄, 안쪽 방향, 줄의 시작, 끝, 자를 곳의 이름]
  const sides = [
    [true, y0, 1, x0, x1, "top"],
    [true, y1 - 1, -1, x0, x1, "bottom"],
    [false, x0, 1, y0, y1, "left"],
    [false, x1 - 1, -1, y0, y1, "right"],
  ].map(([horizontal, edge, dir, from, to, name]) => ({
    horizontal, edge, dir, from, to, name,
    inner: band(horizontal, edge, dir, from, to),
    outer: band(horizontal, edge - dir, -dir, from, to),
  }));
  const same = (b, color) => b && Math.max(...b.color.map((v, c) => Math.abs(v - color[c]))) <= LINE_SAME;
  const inT = (side, color) => (same(side.inner, color) ? side.inner.t : 0);
  const outT = (side, color) => (same(side.outer, color) ? side.outer.t : 0);
  // 변 길이의 몇 %가 가장자리부터 t줄 안에서 ring이 끝나는지
  const lineOnly = ({ horizontal, edge, dir, from, to }, t) => {
    let n = 0;
    for (let k = from; k < to; k++) {
      const at = (d) => (horizontal ? (edge + dir * d) * width + k : k * width + edge + dir * d);
      if (ring[at(0)] && !ring[at(t + 1)]) n++;
    }
    return n / (to - from);
  };
  let best = null;
  for (const ref of sides) {
    if (!ref.inner) continue;
    const { color } = ref.inner;
    const T = inT(ref, color) + outT(ref, color);
    if (best && T >= best.T) continue;
    let thicker = 0;
    const trim = [];
    const fits = sides.every((side) => {
      const tin = inT(side, color);
      // 네모 바로 바깥에 다른 색의 선이 있는 변은 이어진 곳이 이미 그 선에서 멈춘 것이라, 안쪽의 같은 색 띠는 선이 아니다. 옅은 그러데이션
      // 하늘을 누르면 가장자리 한두 줄이 고른 띠로 재져 1~2px 테두리 안쪽에 맞은 칸을 한두 줄 더 깎았다(2026-12-04, 만든 웹툰 그림 46)
      if (tin && side.outer && !same(side.outer, color)) return false;
      const total = tin + outT(side, color);
      if (total && Math.abs(total - T) <= 1) return tin ? trim.push([side, tin]) : true;
      if (tin && total > T) return ++thicker <= 1 && trim.push([side, Math.max(1, T - outT(side, color))]);
      return false;
    });
    if (fits && trim.length && (!ring || trim.some(([side, t]) => lineOnly(side, t) >= LINE_ONLY))) best = { T, trim };
  }
  if (!best) return crop;
  const out = { ...crop };
  for (const [{ name }, t] of best.trim) out[name] += t;
  if (x < out.left || x >= width - out.right || y < out.top || y >= height - out.bottom) return crop;
  return out;
}

// 누른 곳에 맞추기. inside(Alt): 누른 선의 안쪽(fitRegion).
// 아니면 같은 색으로 이어진 곳을 먼저 본다(이웃한 화소끼리 STEP 넘게 다르면 넘어가지 않는다). 한 가지 색으로 칠한 곳(그곳 화소의 60% 넘게가
// 누른 색과 12 안: 테두리 그림, 표의 칸, 화면의 띠)이고 16×16보다 크고, 네 변이 모두 곧은 경계(squareSides)이면 그 둘레에 맞춘다.
// 다음으로 무늬가 있는 테두리(fitFrame: 액자의 나무)면 그 테두리와 안쪽.
// 사진은 이어진 곳의 색이 고르지 않거나(얼굴, 옷: 10~20%), 고르더라도(흐린 배경, 노을 속 산) 변이 들쭉날쭉해서 쓰지 않고,
// 누른 곳을 둘러싼 직선 경계 안쪽에 맞춘다(fitStraight: 나란히 붙인 사진이면 누른 쪽 사진). 직선 경계가 없으면 한 가지 색으로 칠한 곳의
// 둘레(표지판의 손, 팔각형 안쪽 등)를 쓴다. 그것도 없으면 null
export function fitAt(image, x, y, { inside = false } = {}) {
  if (inside) return fitRegion(image, x, y, { inside: true });
  const area = fitRegion(image, x, y, { step: STEP });
  let flatCrop = null;
  if (area) {
    const { flat, count, square, bridged: split, ...crop } = area;
    const w = image.width - crop.left - crop.right;
    const h = image.height - crop.top - crop.bottom;
    if (flat >= FLAT_SHARE && w >= 16 && h >= 16 && count >= 64 && !split) {
      if (square === 4) return insideLine(image, x, y, crop);
      flatCrop = insideLine(image, x, y, crop);
    }
  }
  return fitFrame(image, x, y) ?? fitStraight(image, x, y) ?? flatCrop;
}

// 자를 곳의 변마다 테두리 선과 어떻게 놓였는지 (2026-12-03 사용자 요청: 자른 곳이 테두리 안쪽인지 확대 칸을 보며 눈으로 가리기 힘들다).
// { top, bottom, left, right }: 변마다 null(가까이에 테두리 선이 없거나 모름) 또는 { state, rows, fix }.
//   state: inside(선 바로 안쪽에서 잘렸다) · left(선이 통째로 남았다) · cross(자른 줄이 선을 지나 선 일부가 남았다)
//   rows: 남은 선(흐린 줄 포함)의 줄 수, fix: 선 안쪽으로 당긴 그 변의 자를 곳 값 (left·cross일 때),
//   cut: 선 안쪽 끝에서 사진을 더 잘라 낸 줄 수 (inside일 때. 선 바깥 INSIDE_FAR줄 안에 선이 있을 때만 안다)
// outer가 참이면 선 바깥쪽 끝을 기준으로 본다 (2026-12-03 사용자 요청: 기본은 안쪽, 바깥쪽으로도 맞추게):
//   state: outside(선이 다 남고 선 바로 바깥에서 잘렸다) · cut(선이 통째로 잘렸다) · cross(선 일부가 잘렸다)
//   rows: 잘린 선의 줄 수, fix: 선 바깥쪽으로 민 그 변의 자를 곳 값 (cut·cross일 때),
//   extra: 선 바깥쪽 끝 너머로 더 남은 줄 수 (outside일 때. INSIDE_FAR줄까지)
// 선은 누르기가 쓰는 선 찾기(lineFrom: 끌 때의 선 찾기에 더해 줄 길이의 90% 넘게 걸치고 색이 고른 것)로 본다. 사진 속 무늬를 선으로 보지 않게
// 엄하게 본 것이라, 선이 거의 다 가려졌거나 선 안쪽이 선과 같은 색이면 null이다
const INSIDE_FAR = 12;
// 그림 끝에 붙어 남은 테두리 선 (2026-12-08 사용자 요청: 기능이 덜 됐을 때 자른 사진 가운데 테두리가 애매하게 남은 것이 있다. 선 바깥 그림이
// 선과 비슷한 색이라 선이 덜 잘린 것 같다고 했다). 선의 바깥쪽 끝이 그림 밖이라 lineFrom·bandInward로는 찾지 못한다(위 3줄만 남은 선,
// 위 2줄·왼쪽 4줄 선 모두 못 찾았다). 그림 끝(inward 쪽으로 남길 첫 줄)에서 EDGE_CAP줄 안의 경계 b 가운데 그림 끝에 가장 가까운 것으로,
// b에서 BAND_SAME 넘게 바뀌는 칸마다 b 바깥쪽 줄부터 그림 끝 쪽으로 고른 색(BAND_SAME 안)이 LINE_MAX줄 안에서 그림 끝이나 다른 색에 닿고,
// 그런 칸이 BAND_MIN개와 줄의 EDGE_SHARE_MIN 넘게이고, 그 칸들의 선 색이 고르고(80%가 가운데 값과 LINE_SAME 안), 그 칸들이 줄 길이의
// EDGE_EXTENT 넘게 걸쳐 한쪽 끝까지 가고(말풍선이 가린 곳은 빠진다), 그 칸들의 SOLID 넘게가 BAND_RUN 넘게 이어지고(망점이 아니다), 선과 안쪽의 밝기 차가
// BAND_SAME 넘으면(JPG 색 번짐 줄은 밝기가 같다. bandInward와 같다) 그 선의 안쪽 끝(흐린 줄은 3줄까지 넣는다). 없으면 0.
// 바뀌는 칸을 EDGE(40)가 아니라 BAND_SAME으로 본다: 어두운 칸(밝기 30쯤)의 검은 선은 안쪽 끝이 40 넘게 바뀌지 않는다(만든 웹툰 그림 102.
// 선이 다 있으면 바깥쪽 끝에서 칸마다 재어 찾는다, bandInward)
const EDGE_CAP = 32;
const EDGE_SHARE_MIN = 0.3;
const EDGE_EXTENT = 0.5;
// 그림 끝의 띠가 선 앞의 흰 여백이면(선 바깥 바탕까지 남은 사진) 여백을 뺀 자리에서 한 번 더, 그 자리까지 고른 띠(LINE_MAX줄 안)를 찾는다.
// 아래(borderState)의 선 찾기로는 JPG의 빨강(시험의 L07)·여백이 어두운 #333 선(L25)을 찾지 못해 여백만 빼고 선이 남았다(고치기 전부터 그랬다)
function edgeLine(image, horizontal, inward, from, to) {
  const outer = edgeBand(image, horizontal, inward, from, to, inward > 0 ? 0 : horizontal ? image.height : image.width, false);
  // 앞의 띠가 2줄 이하면 여백으로 보지 않는다: 매트 속 사진을 누른 곳만 잘라 낸 그림(test-samples의 액자 속 사진)에서 사진 끝의 2줄 뒤 띠를 또 찾아 2~4줄 더 깎았다
  const rows = inward > 0 ? outer : (horizontal ? image.height : image.width) - outer;
  return outer && ((rows >= 3 && edgeBand(image, horizontal, inward, from, to, outer, true)) || outer);
}

// e(그림 끝이나 앞의 띠를 뺀 자리)에서 안쪽으로 찾는다. whole이면 띠가 e까지 고른 칸만 센다(아니면 그림 끝이나 다른 색에서 멈춰도 된다)
function edgeBand(image, horizontal, inward, from, to, e, whole) {
  const { width, height, data } = image;
  const size = horizontal ? height : width;
  const idx = (row, k) => (horizontal ? (row * width + k) * 4 : (k * width + row) * 4);
  const luma = (i) => data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  const strength = (b) => snapScore(image, horizontal, b, from, to);
  // 띠의 끝 줄 (그림 끝 쪽)
  const last = inward > 0 ? e : e - 1;
  const inBand = (r) => (inward > 0 ? r >= last : r <= last);
  for (let j = 1; j <= (whole ? LINE_MAX : EDGE_CAP) && j < size / 4; j++) {
    let b = e + inward * j;
    // 선 쪽 첫 줄 (위·왼쪽이면 b − 1, 아래·오른쪽이면 b)
    const first = inward > 0 ? b - 1 : b;
    const ks = [];
    const starts = [];
    const ends = [];
    for (let k = from; k < to; k++) {
      const p0 = idx(first, k);
      if (maxStep(data, p0, idx(first + inward, k)) <= BAND_SAME) continue;
      let r = first - inward;
      while (Math.abs(r - first) <= LINE_MAX && inBand(r) && maxStep(data, idx(r, k), p0) <= BAND_SAME) r -= inward;
      // whole이면 e까지 고르되, e 바로 앞의 흐린 두 줄은 봐준다(JPG의 빨간 선은 색이 두 줄쯤 번진다)
      if (Math.abs(r - first) > LINE_MAX || (whole && inBand(r - 2 * inward))) continue;
      ks.push(k);
      starts.push(p0);
      ends.push(idx(first + inward, k));
    }
    if (ks.length < Math.max(BAND_MIN, (to - from) * EDGE_SHARE_MIN)) continue;
    const color = [0, 1, 2].map((ch) => starts.map((i) => data[i + ch]).sort((a, z) => a - z)[starts.length >> 1]);
    const even = [];
    for (let n = 0; n < ks.length; n++) if (near(data, starts[n], color, LINE_SAME)) even.push(n);
    if (even.length < ks.length * 0.8) continue;
    // 걸친 곳: 줄의 EDGE_EXTENT 넘게 걸치고 한쪽 끝(8px이나 줄의 2% 안)까지 간다. lineFrom처럼 LINE_EXTENT(90%)를 바랐더니 말풍선이 모서리에 걸친
    // 칸(만든 웹툰 그림 02·102)을 못 찾았다
    const lo = ks[even[0]] - from;
    const hi = to - 1 - ks[even[even.length - 1]];
    const end = Math.max(8, (to - from) * 0.02);
    if ((to - from - lo - hi) / (to - from) < EDGE_EXTENT || (lo > end && hi > end)) continue;
    let solid = 0;
    for (let n = 0, run = 1; n < even.length; n++) {
      const joined = n + 1 < even.length && ks[even[n + 1]] === ks[even[n]] + 1;
      if (joined) run++;
      else {
        if (run >= BAND_RUN) solid += run;
        run = 1;
      }
    }
    const contrast = even.map((n) => Math.abs(luma(starts[n]) - luma(ends[n]))).sort((a, z) => a - z)[even.length >> 1];
    if (solid < even.length * SOLID) continue;
    if (contrast <= BAND_SAME) continue;
    // 흐린 줄도 줄 전체에 길게 이어져야 한다(SOLID): 망점이 선에 닿은 JPG에서 선 다음의 점 줄까지 2~3줄 더 깎았다(시험의 L16)
    for (let n = 0; n < 3 && strength(b + inward) > 0 && solidShare(image, horizontal, b + inward, from, to) >= SOLID; n++) b += inward;
    return b;
  }
  return 0;
}

export function borderState(image, crop, outer = false) {
  const { width, height } = image;
  const out = {};
  for (const side of ["top", "bottom", "left", "right"]) {
    const horizontal = side === "top" || side === "bottom";
    const size = horizontal ? height : width;
    const inward = side === "top" || side === "left" ? 1 : -1;
    // 남길 곳이 시작하는(끝나는) 경계: 위·왼쪽은 남길 첫 줄, 아래·오른쪽은 잘라 낼 첫 줄
    const e = side === "top" ? crop.top : side === "bottom" ? height - crop.bottom : side === "left" ? crop.left : width - crop.right;
    const from = horizontal ? crop.left : crop.top;
    const to = horizontal ? width - crop.right : height - crop.bottom;
    out[side] = null;
    if (to - from < 16 || (horizontal ? height - crop.top - crop.bottom : width - crop.left - crop.right) < 16) continue;
    const strength = (b) => snapScore(image, horizontal, b, from, to);
    // 자를 줄이 그림 끝이면 먼저 그림 끝에 붙어 남은 선을 찾는다 (edgeLine, 2026-12-08. 안쪽 기준만). 아래처럼 찾으면 남은 선은 바깥쪽 끝이 그림
    // 밖이라 못 찾고, 위 테두리에 걸친 말풍선의 가장자리 같은 상관없는 선(만든 웹툰 그림 02·05·06)이나, 남은 선 1줄 바로 안쪽의 망점 줄을 선으로
    // 보아(JPG 70, 시험의 L16) 그 선만큼 더 깎았다
    if (!outer && crop[side] === 0) {
      const inner = edgeLine(image, horizontal, inward, from, to);
      if (inner) {
        const fix = inward > 0 ? inner : size - inner;
        out[side] = { state: "left", rows: fix, fix };
        continue;
      }
    }
    // e 가까이의 선을 찾는다: 경계마다 그것이 선의 안쪽 끝(선이 바깥쪽에)인지 바깥쪽 끝(선이 안쪽에)인지 본다. 어두운 바탕이면 안쪽 끝이
    // 약해 안쪽 끝으로는 못 찾을 때가 있다(만든 웹툰 칸 5·9). 선은 { outer, inner }: 바깥쪽 끝과 안쪽 끝(흐린 줄 다음) 경계
    // 거리가 같은 선이 둘이면 먼저 본 것을 쓴다. 안쪽 기준은 바깥쪽부터(잘라 낼 쪽에서 들어오며 만나는 선), 바깥쪽 기준은 안쪽부터(남길 그림에서
    // 나가며 만나는 선) 본다. 바깥쪽 기준도 바깥쪽부터 보았더니, 칸 둘이 좁은 흰 여백(24줄 안)으로 붙은 곳에서 선 바깥쪽 끝에 맞춘 뒤 그 여백이
    // 두 칸의 검은 선 사이에 낀 흰 선으로 보여 "선 잘림"이 되고, 누르기가 옆 칸의 선 바깥쪽까지 넓어졌다(2026-12-04, 만든 웹툰 그림 29·32)
    let best = null;
    for (let k = -(INSIDE_FAR + LINE_MAX + 3); k <= INSIDE_FAR + LINE_MAX + 3; k++) {
      const b = e + inward * (outer ? -k : k);
      // 바뀌는 화소가 길게 이어진 경계만 본다(SOLID, 누르기의 edgeAt과 같다. 2026-12-08): 망점이 칸 전체에 든 사진을 칸 안쪽만 잘라 내도
      // 그림 끝 가까이의 점 줄을 선으로 보아 위·왼쪽 5줄, 아래 7줄을 더 깎았다(모든 사진 남은 테두리 빼기 시험의 L16. 고치기 전부터 그랬다)
      if (b < 1 || b > size - 1 || strength(b) <= 0 || solidShare(image, horizontal, b, from, to) < SOLID) continue;
      // b 바깥쪽의 선(b가 그 안쪽 끝)과 b 안쪽의 선(b가 그 바깥쪽 끝)을 다 본다. 같은 b에 둘 다 있으면(칸 둘 사이의 좁은 여백과 그 옆 칸의
      // 테두리. 2026-12-04, 만든 웹툰 그림 55) 위와 같은 차례로 먼저 본 것을 쓴다
      let outerAt = lineFrom(image, horizontal, b, -inward, from, to);
      // 1px 선은 lineFrom(끌 때의 선 찾기)이 흐린 경계로 넘어가 그 너머의 좁은 여백(옆 칸 선까지)을 선으로 잰다. b 바로 뒤에 칸마다 잰 1줄 선
      // (bandInward와 같이 다음 줄과 밝기가 BAND_SAME 넘게 다른 것)이 있으면 그것이 선이다: 13px 여백으로 나란한 칸 둘의 1.33px 테두리에서
      // 바깥쪽 기준이 여백을 건너 옆 칸 선까지 넓어졌다(2026-12-04, 만든 웹툰 그림 68). 밝기를 보지 않으면 빨간 5px 선의 안쪽 끝 줄(JPG 색 번짐으로
      // 색만 다르다)을 1줄 선으로 보아 바깥쪽 기준이 한 줄만 넓혔다(그림 42)
      if (outerAt) {
        const thin = bandFrom(image, horizontal, b, -inward, from, to);
        if (thin && thin.t === 1 && thin.share >= BAND_SHARE && thin.contrast > BAND_SAME && Math.abs(thin.c - b) < Math.abs(outerAt - b)) outerAt = thin.c;
      }
      let behind = outerAt ? { outer: outerAt, inner: b } : null;
      // 칸마다 잰 선 (2026-12-04, 누르기와 같게): 선 안쪽 그림이 선과 비슷하게 어두운 선(bandInward), 줄의 양 끝 가까이까지 걸친 1px 선
      const innerAt = lineFrom(image, horizontal, b, inward, from, to) || bandInward(image, horizontal, b, inward, from, to);
      const ahead = innerAt ? { outer: b, inner: innerAt } : null;
      // 칸마다 잰 바깥쪽 띠는 다른 선이 없을 때만 본다 (선 바깥쪽 끝의 흐린 한 줄이 띠로 재진다)
      if (!behind && !ahead) {
        const back = bandFrom(image, horizontal, b, -inward, from, to);
        if (back && back.extent >= LINE_EXTENT && back.share >= BAND_BEHIND) behind = { outer: back.c, inner: b };
      }
      for (const line of outer ? [ahead, behind] : [behind, ahead]) {
        if (!line) continue;
        // 흐린 줄은 줄 전체에 길게 이어져야 한다(SOLID, 2026-12-08): 망점이 선에 닿은 JPG에서 선 다음의 점 줄까지 넣어 3~4줄 더 깎았다(시험의 L16)
        for (let n = 0; n < 3 && strength(line.inner + inward) > 0 && solidShare(image, horizontal, line.inner + inward, from, to) >= SOLID; n++) line.inner += inward;
        // 바깥쪽 끝도 흐리면 흐린 줄을 선에 넣는다 (바깥쪽 기준일 때 흐린 줄이 잘리지 않게)
        for (let n = 0; n < 3 && strength(line.outer - inward) > 0; n++) line.outer -= inward;
        // e에서 선(바깥쪽 끝 ~ 안쪽 끝)까지의 거리. e가 선 안이면 0
        const lo = Math.min(line.outer, line.inner);
        const hi = Math.max(line.outer, line.inner);
        line.gap = e < lo ? lo - e : e > hi ? e - hi : 0;
        if (!best || line.gap < best.gap) best = line;
      }
      if (best?.gap === 0) break;
    }
    if (!best) continue;
    const kept = (best.inner - e) * inward;
    if (outer) {
      const extra = (best.outer - e) * inward;
      if (extra >= 0) {
        // 선 바깥쪽이 INSIDE_FAR줄보다 많이 남았으면 이 변과는 상관없는 선으로 본다
        if (extra <= INSIDE_FAR) out[side] = { state: "outside", rows: 0, extra };
        continue;
      }
      // 선 안쪽 끝보다 INSIDE_FAR줄 넘게 안쪽에서 잘렸으면 상관없는 선으로 본다 (안쪽 기준과 같다)
      if (kept <= -INSIDE_FAR - 1) continue;
      out[side] = {
        state: kept <= 0 ? "cut" : "cross",
        rows: -extra,
        fix: side === "top" || side === "left" ? best.outer : size - best.outer,
      };
      continue;
    }
    if (kept <= 0) {
      // 선이 INSIDE_FAR줄보다 멀리 바깥이면 이 변과는 상관없는 선으로 본다
      if (-kept <= INSIDE_FAR) out[side] = { state: "inside", rows: 0, cut: -kept };
      continue;
    }
    out[side] = {
      state: (best.outer - e) * inward >= 0 ? "left" : "cross",
      rows: kept,
      fix: side === "top" || side === "left" ? best.inner : size - best.inner,
    };
  }
  return out;
}

// 테두리 선이 남은 변(left·cross)을 그 선 안쪽으로 당긴 자를 곳. 당길 변이 없으면 null.
// outer가 참이면 선이 잘린 변(cut·cross)을 그 선 바깥쪽으로 민다.
// 겹친 테두리처럼 당긴 뒤 또 선이 남으면 네 번까지 되풀이한다
export function trimBorders(image, crop, outer = false) {
  let next = crop;
  for (let round = 0; round < 4; round++) {
    const state = borderState(image, next, outer);
    const sides = Object.entries(state).filter(([, s]) => s && s.fix !== undefined);
    if (!sides.length) break;
    next = { ...next };
    for (const [side, s] of sides) next[side] = s.fix;
  }
  return next === crop ? null : next;
}
