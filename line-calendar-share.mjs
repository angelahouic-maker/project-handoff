// Replace this value with the LIFF ID from LINE Developers Console.
const liffId = "2013231565-eYVtutUG";
const form = document.querySelector("#share-form");
const status = document.querySelector("#share-status");
const preview = document.querySelector("#preview");
const copy = document.querySelector("#copy-message");
const share = document.querySelector("#share-message");
const endpoint = new URL("./line-calendar-share.html", location.href).href;
let pending = false;

function setStatus(message) {
  status.textContent = message;
}

function formatDate(value) {
  if (!value) return "";
  const [year, month, day] = value.split("-");
  return `${year}年${Number(month)}月${Number(day)}日`;
}

function updatePreview() {
  const {title, start, end, startTime, endTime, place} = Object.fromEntries(new FormData(form));
  const beginning = [formatDate(start), startTime].filter(Boolean).join(" ");
  const ending = [formatDate(end), endTime].filter(Boolean).join(" ");
  const oneDay = start === end;
  const dates = oneDay
    ? [formatDate(start), [startTime, endTime].filter(Boolean).join("–")].filter(Boolean).join(" ")
    : `${beginning} 至 ${ending}`;
  preview.value = [
    `【團隊行程】${title.trim()}`,
    `日期時間：${dates}`,
    place.trim() ? `地點：${place.trim()}` : "",
  ].filter(Boolean).join("\n");

  form.elements.title.setCustomValidity(title.trim() ? "" : "請輸入活動名稱。");
  const invalidRange = end < start ||
    (oneDay && startTime && endTime && endTime < startTime);
  form.elements.end.setCustomValidity(invalidRange ? "結束日期與時間須在開始之後。" : "");
  form.elements.startTime.setCustomValidity(endTime && !startTime ? "請先填入開始時間。" : "");
  return preview.value;
}

function saveDraft() {
  sessionStorage.setItem("handoff-line-calendar-share", JSON.stringify(Object.fromEntries(new FormData(form))));
}

function loadSdk() {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://static.line-scdn.net/liff/edge/2/sdk.js";
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
}

async function setup() {
  let draft;
  try {
    draft = JSON.parse(sessionStorage.getItem("handoff-line-calendar-share"));
  } catch {
    setStatus("無法讀取活動資訊，請返回團隊行事曆重新開啟。");
    return;
  }
  if (!draft?.title) {
    setStatus("請在 To Do Check 的活動詳情中開啟分享。");
    return;
  }
  for (const field of ["title", "start", "end", "startTime", "endTime", "place"]) {
    form.elements[field].value = draft[field] ?? "";
  }
  form.hidden = false;
  updatePreview();
  if (liffId === "YOUR_LIFF_ID") {
    setStatus("尚未設定 LIFF ID。目前可以先複製活動資訊。");
    return;
  }
  try {
    await loadSdk();
    await window.liff.init({liffId});
    share.disabled = false;
    if (!window.liff.isLoggedIn()) share.textContent = "登入 LINE 並繼續";
  } catch {
    setStatus("LINE 分享暫時無法載入，可以先複製活動資訊。");
  }
}

form.addEventListener("input", updatePreview);
copy.addEventListener("click", async () => {
  const message = updatePreview();
  if (!form.reportValidity()) return;
  try {
    await navigator.clipboard.writeText(message);
    setStatus("已複製，可以貼到 LINE 群組。");
  } catch {
    preview.focus();
    preview.select();
    setStatus("請手動複製選取的訊息。");
  }
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (pending || share.disabled) return;
  const message = updatePreview();
  if (!form.reportValidity()) return;
  pending = true;
  share.disabled = true;
  try {
    const liff = window.liff;
    if (!liff.isLoggedIn()) {
      saveDraft();
      liff.login({redirectUri: endpoint});
      return;
    }
    if (!liff.isApiAvailable("shareTargetPicker")) {
      setStatus("這個環境無法開啟 LINE 群組選擇器，可以先複製活動資訊。");
      return;
    }
    const result = await liff.shareTargetPicker([{type: "text", text: message}], {isMultiple: true});
    setStatus(result?.status === "success"
      ? "活動訊息已送出。請在各群組的共用行事曆新增行程。"
      : "已取消分享。");
  } catch {
    setStatus("分享未完成，請再試一次，或複製資訊到 LINE 群組。");
  } finally {
    pending = false;
    share.disabled = false;
  }
});

await setup();
