// "사진·영상 장면 새 탭에 띄우기"(1.44.0)가 연 탭 (1.45.0부터 "구글 렌즈로 찾기"가 렌즈로 넘기지 못한 것도). 서비스 워커가 담아 둔 사진이나 장면을 주소의 id로 한 번 받아 보인다.
// 구글이 확장 프로그램에서 바로 올린 그림은 받지 않아서(403), 사용자가 이 그림을 오른쪽 클릭해 크롬의 구글 이미지 검색을 쓴다
const id = new URLSearchParams(location.search).get("id");
const shot = id ? await chrome.runtime.sendMessage({ type: "frame-get", id }).catch(() => null) : null;
const info = document.getElementById("info");
if (!shot) {
  // 서비스 워커는 그림을 한 번만 넘기고 버린다 (새로 고치면 없다)
  info.textContent = "그림이 없습니다. 페이지에서 다시 오른쪽 클릭해 띄워 주세요.";
} else {
  const photo = shot.kind === "photo";
  info.textContent = [shot.title, shot.label, shot.width ? `${shot.width}×${shot.height}` : ""].filter(Boolean).join(" · ");
  document.title = `${photo ? "사진" : "장면"} ${shot.label} · ${shot.title}`;
  // 구글 렌즈로 찾기(1.45.0)에서 렌즈로 바로 넘기지 못해 여기 띄웠으면 그 까닭을 먼저 적는다
  const notes = [shot.lensNote];
  if (shot.screen) notes.push(`사이트가 ${photo ? "사진을 직접 받지" : "영상의 화면을 읽지"} 못하게 해서 화면에 보이는 크기로 담았습니다 (위에 떠 있던 것도 함께 담겼을 수 있습니다).`);
  const note = document.getElementById("note");
  note.textContent = notes.filter(Boolean).join(" ");
  note.hidden = !note.textContent;
  const img = document.getElementById("frame");
  img.src = shot.url;
  img.hidden = false;
  document.getElementById("hint").hidden = false;
}
