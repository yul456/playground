// 오른쪽 클릭한 자리의 사진이나 보던 영상의 지금 장면 (1.44.0, 2026-12-09 사용자 요청: 영상 장면으로 구글 이미지 검색을 많이 하는데,
// 영상을 받아 사이트의 영상 장면 뽑기에 넣지 않고 보던 페이지에서 바로 하고 싶다. 같은 날 네이버 첫 화면처럼 막에 가려진 사진도
// 같은 메뉴로, 썸네일이면 원본으로). 오른쪽 클릭 메뉴가 쓴다(background.js).
import { BASE_FOLDER, cleanFolderName, extFromName } from "./names.js";

export const FRAME_FOLDER = "사진·영상 장면";

// 파일 이름에 넣을 시각: 01분12.5초 · 1시간02분03.5초. 사이트의 영상 장면 뽑기(src/video-frames/names.js의 timeLabel)와 같은 모양이다
export function timeLabel(seconds) {
  const tenths = Math.max(0, Math.floor((Number(seconds) || 0) * 10 + 1e-6));
  const s = Math.floor(tenths / 10);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = `${String(m).padStart(2, "0")}분${String(s % 60).padStart(2, "0")}.${tenths % 10}초`;
  return h ? `${h}시간${rest}` : rest;
}

// 다운로드 폴더 안의 경로: 페이지 사진/사진·영상 장면/페이지 제목_01분12.5초.png · 페이지 사진/사진·영상 장면/원본 이름.jpg
export const framePath = (title, seconds) => `${BASE_FOLDER}/${FRAME_FOLDER}/${cleanFolderName(title, "영상")}_${timeLabel(seconds)}.png`;
export const photoPath = (base, ext) => `${BASE_FOLDER}/${FRAME_FOLDER}/${base}.${ext}`;

// 썸네일 주소 안에 든 원본 주소. 네이버 첫 화면의 사진은 s.pstatic.net/dthumb.phinf/?src="https://…/photo.jpg"&type=f154_100처럼
// 작게 줄인 그림이고 원본 주소가 물음표 뒤에 따옴표째 들어 있다. 주소 끝이 그림 파일 이름이면 썸네일 서버가 아니라고 보고 풀지 않는다
// (물음표 뒤에 페이지 주소를 단 보통 그림 주소에서 엉뚱한 페이지를 받지 않게)
export function innerUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(parsed.protocol) || extFromName(parsed.pathname)) return null;
  for (const value of parsed.searchParams.values()) {
    const text = value.trim().replace(/^["']+|["']+$/g, "");
    if (!/^https?:\/\//i.test(text)) continue;
    try {
      return new URL(text).href;
    } catch {
      // 주소가 아닌 값
    }
  }
  return null;
}

// 받아 볼 주소의 차례: 썸네일 안의 원본 → 그 주소. 페이지가 아는 가장 큰 주소(srcset)부터 지금 보이는 주소 순으로 주고, 같은 주소는 한 번
export function photoUrls(urls) {
  const out = [];
  for (const url of urls) {
    if (!url) continue;
    for (const one of [innerUrl(url), url]) if (one && !out.includes(one)) out.push(one);
  }
  return out;
}

// 오른쪽 클릭한 자리의 사진이나 영상을 찾는다. 메뉴를 누른 프레임에 executeScript로 넣는 함수라 함수 밖의 이름을 쓰면 안 된다.
// 누른 자리는 hide-watch.js가 기억해 둔 것(self.__photoSaverContext)이다. 크롬은 누른 요소만 알려 주는데, 사진이나 영상 위에 막
// (재생 단추, 네이버 사진의 옅은 테두리 막(::before), 저장을 막으려고 덮은 투명 그림)이 덮인 사이트가 많아 그 자리에 겹친 요소를
// 위에서부터 보고(elementsFromPoint) 처음 나오는 영상·사진·배경 그림을 쓴다.
// 돌려주는 것
//   영상: { url: 지금 장면의 PNG data URL, width, height, time, title }
//   사진: { urls: [가장 큰 주소, 지금 보이는 주소], rect, ratio, title } (받는 것은 서비스 워커가 한다)
//   못 찾음·못 담음: { error }: unknown 누른 자리를 모름 · none 사진·영상이 없음 · empty 영상에 아직 화면이 없음 ·
//     black 모두 검정(저작권 보호 영상) · blocked 사이트가 영상의 화면을 읽지 못하게 함(rect·ratio를 함께 주어 화면에서 잘라 내게 한다)
export function grabAt(srcUrl) {
  const MIN = 48; // 이보다 작은 그림(아이콘, 1×1 투명 그림)은 건너뛴다
  const context = self.__photoSaverContext;
  const fresh = context && Date.now() - context.at < 60_000 ? context : null;
  let point = null;
  if (fresh) {
    if (fresh.x != null) point = { x: fresh.x, y: fresh.y };
    else {
      // 오른쪽 클릭 막기 풀기를 거쳐 온 경우는 누른 자리가 없어 누른 요소의 가운데로 본다
      const r = fresh.el.getBoundingClientRect();
      point = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
  }
  const toUrl = (value) => {
    if (typeof value !== "string" || !value.trim()) return null;
    try {
      const url = new URL(value.trim(), document.baseURI);
      if (url.protocol === "http:" || url.protocol === "https:" || /^data:image\//i.test(url.href)) return url.href;
    } catch {
      // 주소가 아닌 값
    }
    return null;
  };
  // srcset에서 가장 큰 그림의 주소 (collect.js의 largest를 줄인 것: 쉼표가 든 주소는 생각하지 않는다)
  const largest = (srcset) => {
    let best = null;
    let bestScore = -1;
    for (const part of srcset.split(/,\s+/)) {
      const [url, descriptor = ""] = part.trim().split(/\s+/);
      const m = descriptor.match(/^(\d+(?:\.\d+)?)[wx]$/);
      const score = m ? Number(m[1]) : 1;
      if (url && score > bestScore) {
        best = url;
        bestScore = score;
      }
    }
    return best;
  };
  const box = (el) => el.getBoundingClientRect();
  const big = (el) => box(el).width >= MIN && box(el).height >= MIN;
  const ready = (v) => v.videoWidth > 0 && v.readyState >= 2;
  // 투명하게 감춘 것(유튜브가 재생 중에 숨기는 단추 줄의 그림자 그림 등)은 건너뛴다
  const shown = (el) => getComputedStyle(el).opacity !== "0";
  const imageOf = (img) => {
    if (img.naturalWidth < MIN && img.naturalHeight < MIN) return null;
    const sets = [];
    for (const el of [img, ...(img.parentElement?.localName === "picture" ? img.parentElement.querySelectorAll("source") : [])]) {
      const value = el.getAttribute("srcset");
      if (value) sets.push(value);
    }
    const urls = [sets.length ? toUrl(largest(sets.join(", "))) : null, toUrl(img.currentSrc) ?? toUrl(img.getAttribute("src"))];
    return urls.some(Boolean) ? urls : null;
  };
  const backgroundOf = (el) => {
    if (el === document.documentElement || el === document.body) return null; // 페이지 바탕 그림은 아니다
    const m = getComputedStyle(el).backgroundImage.match(/url\(\s*(["']?)(.*?)\1\s*\)/);
    const url = m && toUrl(m[2]);
    return url ? [url] : null;
  };
  // 그 요소가 담을 것이면 { video } 또는 { el, urls }
  const pick = (el) => {
    if (!big(el) || !shown(el)) return null;
    if (el.localName === "video") return { video: el };
    const urls = el.localName === "img" ? imageOf(el) : backgroundOf(el);
    return urls ? { el, urls } : null;
  };
  // 열린 shadow root 안의 영상·사진도 본다 (영상 재생기를 웹 컴포넌트로 만든 사이트)
  const all = (selector) => {
    const found = [];
    const walk = (root) => {
      for (const el of root.querySelectorAll("*")) {
        if (el.matches(selector)) found.push(el);
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);
    return found;
  };

  let found = null;
  if (point) {
    // shadow root 안은 그 root에 다시 물어야 보인다 (몇 겹까지)
    let stack = document.elementsFromPoint(point.x, point.y);
    const seen = new Set();
    for (let depth = 0; depth < 4; depth++) {
      const host = stack.find((el) => el.shadowRoot && !seen.has(el));
      if (!host) break;
      seen.add(host);
      stack = host.shadowRoot.elementsFromPoint(point.x, point.y);
    }
    // 화면이 있는 영상이 겹쳐 있으면 그 위의 그림(재생기의 그림자·자막·로고)보다 영상을 쓴다. 없으면 맨 위의 사진·배경 그림, 그다음 화면이 없는 영상
    const picks = stack.map(pick).filter(Boolean);
    found = picks.find((p) => p.video && ready(p.video)) ?? picks.find((p) => p.urls) ?? picks[0] ?? null;
    // pointer-events: none인 사진·영상은 겹친 목록에 나오지 않아서 자리로 찾는다 (화면이 있는 영상, 그다음 작은 것)
    if (!found) {
      const under = all("video, img")
        .filter((el) => {
          const r = box(el);
          return point.x >= r.left && point.x <= r.right && point.y >= r.top && point.y <= r.bottom;
        })
        .sort((a, b) => (b.localName === "video" && ready(b)) - (a.localName === "video" && ready(a)) || box(a).width * box(a).height - box(b).width * box(b).height);
      for (const el of under) if ((found = pick(el))) break;
    }
  }
  // 누른 자리를 모르면 크롬이 알려 준 그림·영상 주소로 (확장 프로그램을 설치하거나 업데이트하기 전에 연 탭)
  if (!found && srcUrl) {
    const el = all("video, img").find((v) => v.currentSrc === srcUrl || v.src === srcUrl);
    if (el) found = pick(el);
  }
  if (!found) return { error: point ? "none" : "unknown" };

  const r = box(found.video ?? found.el);
  const place = { rect: [r.left, r.top, r.width, r.height], ratio: devicePixelRatio, title: document.title };
  if (found.urls) return { urls: found.urls, ...place };

  const video = found.video;
  if (!ready(video)) return { error: "empty" };
  const width = video.videoWidth;
  const height = video.videoHeight;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(video, 0, 0, width, height);
  let url;
  try {
    url = canvas.toDataURL("image/png");
  } catch {
    return { error: "blocked", time: video.currentTime, ...place };
  }
  // 저작권 보호(DRM)가 걸린 영상은 오류 없이 검게 그려진다. 작게 줄여 가장 밝은 값을 본다
  const small = document.createElement("canvas");
  small.width = 64;
  small.height = 36;
  const ctx = small.getContext("2d");
  ctx.drawImage(canvas, 0, 0, 64, 36);
  const data = ctx.getImageData(0, 0, 64, 36).data;
  let brightest = 0;
  for (let i = 0; i < data.length; i += 4) brightest = Math.max(brightest, data[i], data[i + 1], data[i + 2]);
  if (brightest < 8) return { error: "black" };
  return { url, width, height, time: video.currentTime, title: document.title };
}
