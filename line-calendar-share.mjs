import {formatCalendarMessage} from "./calendar.mjs?v=20261217-arrangements";

const liffId = "2013231565-eYVtutUG";
const content = document.querySelector("#share-content");
const status = document.querySelector("#share-status");
const preview = document.querySelector("#preview");
const copy = document.querySelector("#copy-message");
const share = document.querySelector("#share-message");
let picker = null;
let sending = false;

function loadSdk() {
  return new Promise((resolve,reject)=>{
    const script = document.createElement("script");
    script.src = "https://static.line-scdn.net/liff/edge/2/sdk.js";
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
}

async function setupPicker() {
  try {
    await loadSdk();
    const liff = window.liff;
    if (!liff.isInClient()) return;
    await liff.init({liffId});
    if (liff.isLoggedIn() && liff.isApiAvailable("shareTargetPicker")) picker = liff;
  } catch {
    // The regular LINE share link is still available.
  }
}

function setup() {
  let draft;
  try {
    draft = JSON.parse(sessionStorage.getItem("handoff-line-calendar-share"));
  } catch {}
  if (!draft?.title || !draft.start || !draft.end) {
    status.textContent = "請從團隊行事曆的活動詳情開啟分享。";
    return;
  }

  const message = formatCalendarMessage(draft);
  preview.value = message;
  share.href = "https://line.me/R/share?text=" + encodeURIComponent(message);
  content.hidden = false;
  copy.addEventListener("click",async ()=>{
    try {
      await navigator.clipboard.writeText(message);
      status.textContent = "已複製活動資訊。";
    } catch {
      preview.focus();
      preview.select();
      status.textContent = "請長按訊息預覽並選「拷貝」。";
    }
  });
  share.addEventListener("click",async event=>{
    if (!picker) return;
    event.preventDefault();
    if (sending) return;
    sending = true;
    status.textContent = "正在開啟 LINE 群組選擇器。";
    try {
      const result = await picker.shareTargetPicker([{type:"text",text:message}],{isMultiple:true});
      status.textContent = result?.status === "success" ? "已分享活動資訊。" : "已取消分享。";
    } catch {
      picker = null;
      status.textContent = "多群組選擇器未能完成操作。請確認未送出後，再點一次使用 LINE 一般分享。";
    } finally {
      sending = false;
    }
  });
  void setupPicker();
}

setup();
