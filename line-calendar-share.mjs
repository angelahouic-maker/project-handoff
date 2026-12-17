// Replace this value with the LIFF ID from LINE Developers Console.
const liffId = "2013231565-eYVtutUG";
const form = document.querySelector("#share-form");
const status = document.querySelector("#share-status");
const preview = document.querySelector("#preview");
const copy = document.querySelector("#copy-message");
const share = document.querySelector("#share-message");
const directShare = document.querySelector("#share-direct");
const openInLine = document.querySelector("#share-in-line");
const importPanel = document.querySelector("#share-import");
const paste = document.querySelector("#share-paste");
const importButton = document.querySelector("#share-import-button");
const activityFields = ["title", "start", "end", "startTime", "endTime", "place"];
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
  const heading = title.trim();
  preview.value = [
    /^【[^】]+】/.test(heading) ? heading : `【團隊行程】${heading}`,
    `日期時間：${dates}`,
    place.trim() ? `地點：${place.trim()}` : "",
  ].filter(Boolean).join("\n");

  form.elements.title.setCustomValidity(title.trim() ? "" : "請輸入活動名稱。");
  const invalidRange = end < start ||
    (oneDay && startTime && endTime && endTime < startTime);
  form.elements.end.setCustomValidity(invalidRange ? "結束日期與時間須在開始之後。" : "");
  form.elements.startTime.setCustomValidity(endTime && !startTime ? "請先填入開始時間。" : "");
  directShare.href = "https://line.me/R/share?text=" + encodeURIComponent(preview.value);
  return preview.value;
}


function readPastedActivity(message) {
  const parts = message.trim().match(/^【([^】\r\n]+)】([^\r\n]+)\r?\n日期(?:時間)?[：:]([^\r\n]+)(?:\r?\n地點[：:]([^\r\n]+))?$/);
  if (!parts) return null;

  const [, prefix, title, range, place = ""] = parts;
  const dates = range.trim().match(/^(\d{4})年(\d{1,2})月(\d{1,2})日(?:\s+(\d{2}:\d{2})(?:\s*[–—-]\s*(\d{2}:\d{2}))?)?(?:\s+至\s+(\d{4})年(\d{1,2})月(\d{1,2})日(?:\s+(\d{2}:\d{2}))?)?$/);
  if (!dates) return null;

  const [, year, month, day, startTime = "", sameDayEnd = "", endYear, endMonth, endDay, rangeEnd = ""] = dates;
  const isoDate = (y, m, d) => [y, m.padStart(2, "0"), d.padStart(2, "0")].join("-");
  const start = isoDate(year, month, day);
  const end = endYear ? isoDate(endYear, endMonth, endDay) : start;
  return {title: prefix === "團隊行程" ? title.trim() : `【${prefix}】${title.trim()}`, start, end, startTime, endTime: rangeEnd || sameDayEnd, place: place.trim()};
}

function validateShare() {
  const message = updatePreview();
  if (form.reportValidity()) return message;

  const invalid = form.querySelector("input:invalid");
  const labels = {
    title: "活動名稱",
    start: "開始日期",
    end: "結束日期",
    startTime: "開始時間",
    endTime: "結束時間"
  };
  const label = labels[invalid?.name] || "活動資料";
  setStatus(label + "：" + (invalid?.validationMessage || "請確認欄位。"));
  return null;
}

function lineErrorCode(error) {
  const code = error?.code;
  return typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code)
    ? "（" + code + "）"
    : "";
}

const draftKey = "handoff-line-calendar-share";
const returnKey = "handoff-line-calendar-return";

function saveDraftForLogin() {
  const draft = Object.fromEntries(new FormData(form));
  const id = crypto.randomUUID();
  const saved = {
    ...draft,
    id,
    expiresAt: Date.now() + 10 * 60 * 1000
  };

  sessionStorage.setItem(draftKey, JSON.stringify(saved));

  try {
    localStorage.setItem(returnKey, JSON.stringify(saved));
  } catch {
    // 同一分頁仍可從 sessionStorage 取回草稿。
  }

  const redirect = new URL(endpoint);
  redirect.searchParams.set("draft", id);
  return redirect.href;
}

function readShareDraft(id) {
  const saved = JSON.parse(sessionStorage.getItem(draftKey));
  if (!id) return saved;

  const matches = draft => draft?.id === id && draft.expiresAt > Date.now();

  try {
    const backup = JSON.parse(localStorage.getItem(returnKey));
    if (matches(backup)) {
      sessionStorage.setItem(draftKey, JSON.stringify(backup));
      localStorage.removeItem(returnKey);
      return backup;
    }
  } catch {
    // 嘗試從目前分頁讀取草稿。
  }

  return matches(saved) ? saved : null;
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

function getReturnDraftId() {
  const url = new URL(location.href);
  const direct = url.searchParams.get("draft");
  if (direct) return direct;

  const state = url.searchParams.get("liff.state");
  if (!state) return null;

  try {
    return new URL(state, url.origin).searchParams.get("draft");
  } catch {
    return null;
  }
}

async function setup() {
  const draftIdBeforeInit = getReturnDraftId();
  const configured = liffId !== "YOUR_LIFF_ID";
  let lineReady = false;
  let initError;

  if (configured) {
    try {
      await loadSdk();
      await window.liff.init({ liffId });
      lineReady = true;
    } catch (error) {
      initError = error;
    }
  }

  let draft;
  try {
    draft = readShareDraft(getReturnDraftId() || draftIdBeforeInit);
  } catch {
    draft = null;
  }

  const hasDraft = Boolean(draft?.title);

  for (const field of activityFields) {
    form.elements[field].value = hasDraft ? (draft[field] ?? "") : "";
  }

  form.hidden = false;
  updatePreview();

  share.disabled = !lineReady;
  if (configured && !window.liff?.isInClient?.()) {
    openInLine.href = "https://liff.line.me/" + liffId;
    openInLine.hidden = false;
  }
  importPanel.open = !hasDraft;

  if (lineReady) {
    share.textContent = window.liff.isLoggedIn()
      ? "選擇 LINE 群組"
      : "登入 LINE 並繼續";
  }

  if (!hasDraft) {
    setStatus("請貼上從 To Do Check 複製的活動資訊，或手動填寫。");
  } else if (!configured) {
    setStatus("尚未設定 LIFF ID。目前可以先複製活動資訊。");
  } else if (!lineReady) {
    setStatus("LINE 多群組分享載入失敗" + lineErrorCode(initError) + "。可使用「直接開啟 LINE」或複製活動資訊。");
  }
}

form.addEventListener("input", updatePreview);
copy.addEventListener("click", async () => {
  const message = validateShare();
  if (!message) return;

  try {
    await navigator.clipboard.writeText(message);
    setStatus("已複製活動資訊。請在 LINE App 的分享頁貼上。");
    return;
  } catch {
    preview.focus();
    preview.select();
    preview.setSelectionRange(0, preview.value.length);
    setStatus("自動複製未完成。請長按訊息預覽並選「拷貝」。");
  }
});

importButton.addEventListener("click", () => {
  const draft = readPastedActivity(paste.value);
  if (!draft) {
    setStatus("請貼上 To Do Check 複製的完整活動訊息。");
    paste.focus();
    return;
  }

  for (const field of activityFields) form.elements[field].value = draft[field];
  if (!validateShare()) return;
  paste.value = "";
  importPanel.open = false;
  setStatus("活動已帶入。確認訊息預覽後即可選擇 LINE 群組。");
});

directShare.addEventListener("click", event => {
  if (!validateShare()) {
    event.preventDefault();
    return;
  }
  setStatus("正在開啟 LINE 分享。");
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (pending || share.disabled) return;
  const message = validateShare();
  if (!message) return;
  pending = true;
  share.disabled = true;
  try {
    const liff = window.liff;
    if (!liff.isLoggedIn()) {
      setStatus("正在開啟 LINE 登入。");
      liff.login({ redirectUri: saveDraftForLogin() });
      return;
    }
    if (!liff.isApiAvailable("shareTargetPicker")) {
      setStatus("此環境無法開啟 LINE 多群組選擇器，可使用「直接開啟 LINE」。");
      return;
    }
    setStatus("正在開啟 LINE 群組選擇器。");
    const result = await liff.shareTargetPicker([{type: "text", text: message}], {isMultiple: true});
    setStatus(result?.status === "success"
      ? "活動訊息已送出。請在各群組的共用行事曆新增行程。"
      : "已取消分享。");
  } catch (error) {
    setStatus("LINE 群組選擇器開啟失敗" + lineErrorCode(error) + "。可使用「直接開啟 LINE」。");
  } finally {
    pending = false;
    share.disabled = false;
  }
});

await setup();
