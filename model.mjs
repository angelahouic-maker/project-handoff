import {canPlan,isSupervisor} from "./team.mjs";
export const roles = {lead:"專案窗口",engineer:"制圖工程師",reviewer:"審查人員"};
export const labels = {ready:"可開始",waiting:"等待前置",review:"待審查",revision:"需修改",blocked:"需協助",done:"已交付確認"};

export function sample(now = Date.now()) {
  return {
    projects:[{id:"drawing",title:"新制圖規劃",goal:"完成首版圖面與修正清單，交接後續製作。"}],
    tasks:[
      {id:"spec",project:"drawing",title:"確認首版制圖規格",owner:"lead",reviewer:"reviewer",deliverable:"確認版制圖規格",phase:"done",links:[]},
      {id:"draft",project:"drawing",title:"製作首版圖面",owner:"engineer",reviewer:"reviewer",deliverable:"首版圖面與待確認清單",phase:"ready",after:"spec",links:[]},
      {id:"review",project:"drawing",title:"彙整審查結果",owner:"reviewer",reviewer:"lead",deliverable:"核可結果與修正清單",phase:"ready",after:"draft",links:[]},
      {id:"size",project:"drawing",title:"補齊安裝介面尺寸",owner:"engineer",reviewer:"reviewer",deliverable:"設備外形與安裝介面尺寸表",phase:"blocked",previous:"ready",problem:"缺少設備外形尺寸，請協助確認量測窗口。",links:[]}
    ],
    events:[
      {id:"sample-spec",task:"spec",actor:"reviewer",type:"approved",detail:"確認版制圖規格已核可。",at:now-3600000},
      {id:"sample-size",task:"size",actor:"engineer",type:"blocked",detail:"缺少設備外形尺寸，請協助確認量測窗口。",at:now-1800000}
    ],
    notices:[
      {id:"notice-draft",task:"draft",role:"engineer",message:"前置工作已確認，可開始製作首版圖面。",at:now-3600000},
      {id:"notice-size",task:"size",role:"lead",message:"補齊安裝介面尺寸需要協助。",at:now-1800000}
    ]
  };
}


const dayMs = 86400000;
const taipeiDate = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Taipei", year:"numeric", month:"2-digit", day:"2-digit"});
export const dateKey = (now = Date.now()) => taipeiDate.format(now);

export function upgrade(state, now = Date.now()) {
  if (Array.isArray(state.decisions)) return state;
  const next = structuredClone(state);
  next.decisions = [];
  const draft = next.tasks.find(task => task.id === "draft" && task.project === "drawing");
  const review = next.tasks.find(task => task.id === "review" && task.project === "drawing");
  const task = [draft,review].find(item => item && item.phase !== "done");
  if (!task) return next;
  const example = task === draft ? {
    question:"安裝介面尺寸未齊，首版圖面要先出草圖嗎？",
    proposal:"先出草圖，在圖面上標註待確認的安裝介面尺寸。尺寸確認後，再更新正式版。",
    impact:"若等尺寸齊全才出圖，首版圖面送審時程可能順延。"
  } : {
    question:"審查結果可以先交付，再補安裝介面尺寸嗎？",
    proposal:"先交付已核對的審查項目，保留安裝介面尺寸為待確認事項。",
    impact:"若整批等尺寸確認，後續製作同仁將無法先處理已確認的修正。"
  };
  task.due ||= dateKey(now + 2*dayMs);
  next.decisions.push({
    id:"demo-drawing-scope",task:task.id,by:task.owner,state:"pending",at:now,due:dateKey(now),...example
  });
  return next;
}

export function managerOverview(state, now = Date.now()) {
  const byDate = (left, right) => left.due.localeCompare(right.due);
  const today = dateKey(now);
  const weekDay = new Date(today+"T00:00:00Z").getUTCDay();
  const weekEnd = dateKey(now + ((7-weekDay)%7)*dayMs);
  const active = state.tasks.filter(task => task.phase !== "done");
  return {
    today,
    decisions: state.decisions.filter(item => item.state === "pending").sort(byDate),
    blocked: active.filter(task => task.phase === "blocked").sort((left,right) => {
      if (Boolean(left.coordination) !== Boolean(right.coordination)) return left.coordination ? 1 : -1;
      return (left.coordination?.due || "").localeCompare(right.coordination?.due || "");
    }),
    milestones: active.filter(task => task.due && task.due <= weekEnd).sort(byDate)
  };
}

export const decisionOutcomes = {adopt:"採用建議",adjust:"調整安排",clarify:"請補資料"};

export function manage(state, {id, action, role, value, uid, now = Date.now()}) {
  const next = structuredClone(state);
  const decision = next.decisions.find(item => item.id === id);
  const task = next.tasks.find(item => item.id === (decision?.task ?? id));
  if (!task) throw new Error("找不到這筆工作。");
  const addEvent = (type,detail) => next.events.push({id:uid(),task:task.id,actor:role,type,detail,at:now});
  const notify = (recipient,message) => next.notices.push({id:uid(),task:task.id,role:recipient,message,at:now});
  const allowedDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= dateKey(now);

  if (action === "request") {
    if (role !== task.owner || task.phase === "done" ||
        next.decisions.some(item => item.task === task.id && item.state === "pending")) {
      throw new Error("這項工作目前無法再送出決策。");
    }
    const {question,proposal,impact,due} = value;
    if (!question || !proposal || !impact || !allowedDate(due)) {
      throw new Error("請填妥決策問題、建議、影響與決策期限。");
    }
    next.decisions.push({id:uid(),task:task.id,by:role,state:"pending",at:now,question,proposal,impact,due});
    addEvent("decisionRequested",question);
    for (const recipient of leads(next,task.project)) notify(recipient,`「${task.title}」有一項決策待確認。`);
    return next;
  }

  if (action === "coordinate") {
    if (!canPlan(next,role,task.project) || task.phase !== "blocked") throw new Error("只有主管可為卡關工作指派協調人。");
    const {assignee,due,note} = value;
    if (!Object.hasOwn(roles,assignee) || !allowedDate(due)) throw new Error("請選擇協調人及有效的回覆期限。");
    const previous = task.coordination?.assignee;
    task.coordination = {assignee,due,note,at:now};
    addEvent("coordinated",`由${roles[assignee]}協調，${due} 前回覆。${note ? " "+note : ""}`);
    notify(assignee,`請協調「${task.title}」的卡關事項，於 ${due} 前回覆。`);
    if (previous && previous !== assignee) notify(previous,`「${task.title}」已改由${roles[assignee]}協調。`);
    if (task.owner !== assignee) notify(task.owner,`「${task.title}」已由${roles[assignee]}接手協調。`);
    return next;
  }

  if (!Object.hasOwn(decisionOutcomes,action) || !(canPlan(next,role,task.project) || isSupervisor(next.members?.[role])) || decision?.state !== "pending") {
    throw new Error("此決策已更新，請重新查看。");
  }
  const result = action === "adopt" ? decision.proposal : value.note;
  if (!result) throw new Error("請填寫要回覆承辦人的內容。");
  Object.assign(decision,{state:"answered",outcome:action,result,decidedAt:now});
  addEvent("decisionAnswered",`${decisionOutcomes[action]}｜${result}`);
  for (const recipient of new Set([decision.by,task.owner])) {
    notify(recipient,`「${task.title}」的主管回覆：${decisionOutcomes[action]}。`);
  }
  return next;
}

export function status(task, tasks) {
  if (task.phase === "ready" && task.after && tasks.find(item => item.id === task.after)?.phase !== "done") return "waiting";
  return task.phase;
}

export function actions(task, state, role) {
  const phase = status(task, state.tasks);
  if (role === task.reviewer && phase === "review") return ["approve","revise"];
  if ((canPlan(state,role,task.project) || role === task.coordination?.assignee) && phase === "blocked") return ["resolve"];
  if (role === task.owner && ["ready","revision"].includes(phase)) return ["submit","block"];
  return [];
}

export function evidenceUrl(value) {
  try {
    const url = new URL(value);
    if (["https:","http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {}
  throw new Error("請輸入有效的 HTTPS 或 HTTP 成果連結。");
}

export const eventLabels = {submitted:"已送審",approved:"已核可",revised:"退回修改",blocked:"需要協助",resolved:"已解除卡關",created:"已建立工作",decisionRequested:"已提出決策",decisionAnswered:"主管已回覆",coordinated:"已安排協調",scheduled:"已調整排程"};

const leads = (state,project) => state.members ? Object.keys(state.members).filter(id=>
  state.members[id].active && (canPlan(state,id,project) || isSupervisor(state.members[id]))) : ["lead"];

export function change(state, {id, action, role, value = "", now = Date.now(), uid}) {
  const next = structuredClone(state);
  const task = next.tasks.find(item => item.id === id);
  if (!task || !actions(task,next,role).includes(action)) throw new Error("這項工作已更新，請重新查看目前狀態。");
  const note = value.trim();
  if (["revise","block","resolve"].includes(action) && !note) throw new Error("請填寫簡短說明。");
  const notify = (recipient, message, target = task) => {
    if (!recipient) return;
    next.notices.push({id:uid(),task:target.id,role:recipient,message,at:now});
  };
  let type, detail;
  switch(action) {
    case "submit":
      task.links.push({url:evidenceUrl(note),at:now,actor:role});
      task.phase = "review";
      type = "submitted";
      detail = `已交付第 ${task.links.length} 版，等待審查。`;
      notify(task.reviewer,`${task.title}已送審。`);
      break;
    case "approve":
      task.phase = "done";
      type = "approved";
      detail = "成果已核可。";
      notify(task.owner,`${task.title}的成果已核可。`);
      for (const successor of next.tasks.filter(item => item.after === id && item.phase === "ready")) {
        for (const recipient of new Set([successor.owner,...(successor.collaborators ?? [])])) notify(recipient,`前置工作已核可，可以開始「${successor.title}」。`,successor);
      }
      break;
    case "revise":
      task.phase = "revision";
      task.revision = note;
      type = "revised";
      detail = note;
      notify(task.owner,`${task.title}需要修改。`);
      break;
    case "block":
      task.previous = task.phase;
      task.phase = "blocked";
      task.problem = note;
      delete task.coordination;
      delete task.resolution;
      type = "blocked";
      detail = note;
      for (const recipient of leads(next,task.project)) notify(recipient,`${task.title}需要協助。`);
      break;
    case "resolve":
      task.phase = task.previous ?? "ready";
      task.resolution = note;
      delete task.coordination;
      type = "resolved";
      detail = note;
      notify(task.owner,`${task.title}的卡關已解除。`);
      for (const recipient of leads(next,task.project).filter(id=>id!==task.owner && id!==role)) notify(recipient,`${task.title}的卡關已解除。`);
      break;
  }
  next.events.push({id:uid(),task:id,actor:role,type,detail,at:now});
  return next;
}
