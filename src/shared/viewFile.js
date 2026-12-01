// 방금 저장한 그림을 새 탭에서 열어 본다 (결과 줄의 "보기". 2026-12-01 사용자 결정: 탐색기로 가지 않고 결과를 확인하려는 것).
// 파일은 이 PC에서 읽어 브라우저 안의 주소(blob:)로 연다. 밖으로 나가지 않는다.
// getFile: 그 파일(File)을 돌려주는 함수. 폴더 핸들과 이름이면 fileIn(dir, name)을 쓴다.
// 결과: 열었으면 true. 파일이 없어졌거나 읽지 못했거나 브라우저가 새 탭을 막았으면 false
export async function viewFile(getFile) {
  // 새 탭은 단추를 누른 바로 그때 열어야 브라우저가 막지 않는다. 먼저 빈 탭을 열고, 파일을 읽은 뒤 그 탭을 그림으로 보낸다
  const tab = window.open("about:blank", "_blank");
  if (!tab) return false; // 브라우저가 새 탭을 막았다
  try {
    // 주소는 풀지 않는다(revoke). 풀면 그 탭을 새로 고칠 때 그림이 사라지고, 파일에 걸린 주소라 메모리를 잡지도 않는다
    tab.location.replace(URL.createObjectURL(await getFile()));
    return true;
  } catch {
    tab.close();
    return false;
  }
}

export const fileIn = (dir, name) => async () => (await dir.getFileHandle(name)).getFile();
