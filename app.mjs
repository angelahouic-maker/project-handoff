import {countdown,createBudget,formalDates} from "./planning.mjs?v=matrix1";
import {unzipSync} from "./vendor/outline-zip.mjs";
import {createResources} from "./resources.mjs?v=atlas-next-1";
import {createProjectAtlas} from "./project-atlas.mjs?v=atlas1230r1";
import {arrangementList,upcomingArrangements} from "./arrangements.mjs?v=20261217-arrangements";
import { renderSignupName } from "./member-signup.mjs";
import {canViewFunding,openProjectFunding,saveProjectFunding} from "./project-funding.mjs";
import {membersPageAllowed,memberEditable,createDemoTeam,saveDemoMember} from "./membership.mjs";
import {addDays,yearMonthShift,renderSchedule,overlaps,categories,splitScheduleTitle,formatCalendarMessage,formatScheduleDates,formatScheduleTimes} from "./calendar.mjs?v=atlas1230r1";
import {accessLabels,teamLabels,organizationWide,seniorManager,canManageTeam,canManageGroups,displayAccess,canPlan,seesOverview,isAdmin,roster,demoWorkspace,scopeDemo,mergeDemo} from "./team.mjs";
import {cloudEnabled,connectCloud,rpc,saveMedia,fetchMedia} from "./cloud.mjs";
import {mediaTypes,putLocalMedia,getLocalMedia,deleteLocalMedia,exportLog} from "./worklogs.mjs?v=atlas1230r1";
import {readScreenshot} from "./screenshot-outline.mjs";
import {parseOutline,startOutline,exampleOutline} from "./outline.mjs";
import {roles,labels,sample,status,actions,change,eventLabels,evidenceUrl,upgrade,dateKey,managerOverview,manage,decisionOutcomes} from "./model.mjs?v=20261217-arrangements";

const paths = {
  workload:'<path d="M3 18V6h18v12zM9 6v12m6-12v12M3 12h18"/>',
  finance:'<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="12" cy="12" r="3"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  gantt:'<path d="M3 5h13M7 10h14m-17 5h8m3 5h6"/>',
  members:'<circle cx="12" cy="8" r="3"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/>',
  outline:'<rect x="9" y="2" width="6" height="5" rx="1"/><rect x="2" y="17" width="6" height="5" rx="1"/><rect x="16" y="17" width="6" height="5" rx="1"/><path d="M12 7v5m-7 5v-5h14v5"/>',
  manager:'<path d="M3 20h18M5 16v-4h3v4m3 0V8h3v8m3 0V4h3v12"/>',
  inbox:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  project:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  log:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 9h6m-6 4h6m-6 4h4"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
  plus:'<path d="M12 5v14M5 12h14"/>', check:'<path d="m5 12 4 4L19 6"/>',
  alert:'<path d="M12 4 2.7 20h18.6L12 4Zm0 6v4m0 3h.01"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>', download:'<path d="M12 3v12m-4-4 4 4 4-4M5 17v4h14v-4"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
const esc = value => String(value ?? "").replace(/[&<>"']/g, character => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[character]));
const key = "handoff-integrated-v1";
const uid = () => crypto.randomUUID();
const $ = selector => document.querySelector(selector);
const noState = () => ({teams:[],members:{},projects:[],tasks:[],workLogs:[],events:[],notices:[],decisions:[],arrangements:[]});
let state = noState();
let localState;
const arrangementsKey = "handoff-personnel-arrangements-v1";
let demoArrangements = [];
function refreshDemoArrangements() {
  try {
    const saved = JSON.parse(localStorage.getItem(arrangementsKey));
    demoArrangements = Array.isArray(saved) ? saved : [];
  } catch {
    demoArrangements = [];
  }
}
let cloud;
let role = cloudEnabled ? "" : "lead";
let authMessage = cloudEnabled ? "正在檢查登入狀態。" : "";
let signedIn = false;
let loginSessionUser = null;
let writing = false;
const versions=new Map();
if (!cloudEnabled) {
  let stored;
  try {stored=JSON.parse(localStorage.getItem(key));} catch {}
  localState=demoWorkspace(upgrade(stored ?? sample()),dateKey());
  state=scopeDemo(localState,role);
  refreshDemoArrangements();
}
let projectId = state.projects.find(item => !item.overviewOnly)?.id ?? state.projects[0]?.id ?? "";
let scheduleMonth = dateKey().slice(0,7);
let calendarSelectedTaskId = "";
let scheduleFilter = {project:"",owner:"",urgent:false,kind:""};
let logFilter = {project:"",date:"",author:""};
const memberName = id => esc(state.members[id]?.name ?? roles[id] ?? "未指派");
const plan = (id=projectId) => canPlan(state,role,id);
const projectTeam = id => state.projects.find(p=>p.id===id)?.team;
const taskTeam = task => projectTeam(task?.project);
const assignable = id => roster(state,projectTeam(id));
const writeTeams = () => {
  const member=state.members[role];
  if (!member?.active) return [];
  return state.teams.filter(team=>organizationWide(member) || member.teams?.[team.id]==="lead");
};
const canArrangeTeam = id => writeTeams().some(team=>team.id===id && !team.overviewOnly);

function currentArrangements() {
  if (cloudEnabled) return state.arrangements;
  const visible = new Set(state.teams.filter(team=>!team.overviewOnly).map(team=>team.id));
  return demoArrangements.filter(item=>visible.has(item.team));
}

const teamName = id => state.teams.find(team=>team.id===id)?.name || "小組";
const arrangementNames = item => item.people.map(id=>state.members[id]?.name || "未顯示的成員").join("、");

let refreshGeneration=0;

async function refreshCloud() {
  const generation=++refreshGeneration;
  const data = await rpc("handoff_read");
  const next = noState();
  next.members = data.members;
  if(data.access&&next.members[data.actor]?.active){
   try{next.archives=await rpc("handoff_archives",{action_name:"list",payload:{}})}
   catch{next.archiveError=true;}
  }
  if (!data.access && data.actor) {
    try {
      next.signupProfile = await rpc("handoff_signup_name");
    } catch (error) {
      next.signupProfileError = error.message;
    }
  }

  if (next.members[data.actor]?.active) {
    try {
      next.myUnit = await rpc("handoff_my_unit");
    } catch {
      next.myUnitError = true;
    }
  }

  if (isAdmin(next, data.actor)) {
    try {
      next.pendingAccounts = await rpc("handoff_pending_signup_names");
    } catch (error) {
      next.pendingAccountsError = error.message;
    }
  }

  if (isAdmin(next, data.actor)) {
    try {
      next.memberEmails = await rpc("handoff_member_emails");
    } catch (error) {
      next.memberEmailsError = error.message;
    }
  }
  
  if (next.members[data.actor]?.active) {
    try {
      const arrangements = await rpc("handoff_read_arrangements");
      next.arrangements = Array.isArray(arrangements) ? arrangements : [];
    } catch {
      next.arrangementsUnavailable = true;
    }
  }

  if (generation !== refreshGeneration) return;
  if(role!==data.actor) {
    libraryFilter={};
    logFilter={};
    scheduleFilter={project:"",owner:"",urgent:false,kind:""};
    calendarSelectedTaskId="";
    atlasView.home();
  }
  role = data.actor;

  next.teams=data.teams;
  versions.clear();
  for (const snapshot of data.snapshots) {
    versions.set(snapshot.team,snapshot.version);
    for (const key of Object.keys(snapshot.data)) {
      if (Array.isArray(next[key])) next[key].push(...snapshot.data[key]);
    }
  }
  for (const [id,member] of Object.entries(next.members)) roles[id]=member.name;
  state=next;
  authMessage=data.access ? "" : "已登入。請管理員開通此帳號並設定小組。";
  if (!projectById(projectId)) projectId=state.projects[0]?.id ?? "";
}

async function loadAccount() {
  try {
    cloud ??= await connectCloud();
    const {data,error}=await cloud.auth.getSession();
    if (error) throw error;
    signedIn=Boolean(data.session);
    loginSessionUser = data.session?.user ?? null;
    if (signedIn) await refreshCloud();
    else {
      refreshGeneration++;
      role="";state=noState();versions.clear();
      authMessage="請使用 Google 帳號登入。";
    }
  } catch(error) {authMessage=error.message;state=noState();role="";}
  render();
}

async function cloudWrite(team,command,payload,expected=versions.get(team)) {
  if (writing) throw new Error("上一筆操作仍在儲存。");
  writing=true;
  try {
    try {
      if(command==="structure")await rpc("handoff_import_structure",{team_id:team,expected,payload});
      else if (command==="project-atlas") await rpc("handoff_save_project_atlas",{team_id:team,expected,project_id:payload.id,atlas:payload.atlas});
      else if(command==="wbs-task")await rpc("handoff_save_wbs_task",{team_id:team,expected,payload});
      else if (command==="project-details") await rpc("handoff_update_project",{team_id:team,expected,payload});
      else if (command === "project-delete") {
        await rpc("handoff_delete_empty_project", {
          team_id: team,
          expected,
          payload
        });
      }
      else if (command === "task-delete") {
        await rpc("handoff_delete_task", { team_id: team, expected, payload });
      }
      else await rpc("handoff_write",{team_id:team,expected,command,payload});
    }
    catch(error) {
      if (error.message.startsWith("資料已被其他人更新")) await refreshCloud();
      throw error;
    }
    try {await refreshCloud();}
    catch {
      versions.delete(team);
      flash("資料已儲存。請重新整理以載入最新版本。");
    }
  } finally {writing=false;}
}

async function commit(next,{team,command,payload,expected}) {
  if (cloudEnabled) await cloudWrite(team,command,payload,expected);
  else save(next);
}
const outlineKey = "handoff-outline-drafts-v1";
let outlineDrafts = {};
try {
  const savedOutline = JSON.parse(sessionStorage.getItem(outlineKey));
  if (savedOutline?.drafts) outlineDrafts = savedOutline.drafts;
  if (location.hash === "#outline" && state.projects.some(project => project.id === savedOutline?.project)) {
    projectId = savedOutline.project;
  }
} catch {}
const outlineDraft = () => outlineDrafts[projectId] ??= {source:"",parsed:"",preview:false,entries:[]};
const screenshots = new Map();
const screenshotOf = id => screenshots.get(id);
const screenshotInputs = ["image/png","image/jpeg","image/webp"];

function chooseScreenshot(file) {
  if (!file) return;
  const current = screenshotOf(projectId);
  if (current?.running) return;
  if (!screenshotInputs.includes(file.type) && !(!file.type && /\.(png|jpe?g|webp)$/i.test(file.name))) {
    outlineError(new Error("請選擇 PNG、JPEG 或 WebP 截圖。"));
    return;
  }
  if (file.size > 12*1024*1024) {
    outlineError(new Error("截圖需小於或等於 12 MB。請縮小檔案或改用分段截圖。"));
    return;
  }
  if (current?.url) URL.revokeObjectURL(current.url);
  screenshots.set(projectId,{url:URL.createObjectURL(file),name:file.name});
  render();
}

async function recognizeScreenshot() {
  const id = projectId;
  const imageData = screenshotOf(id);
  if (!imageData || imageData.running || !plan()) return;
  const draft = outlineDraft();
  const active = () => projectId === id && page() === "outline" && !draft.preview && draft.mode === "image";
  const progress = text => {
    imageData.progress = text;
    if (active()) $("#screenshot-progress").textContent = text;
  };
  imageData.running = true;
  imageData.error = "";
  progress("正在準備辨識");
  render();
  try {
    const image = new Image();
    image.src = imageData.url;
    try { await image.decode(); }
    catch { throw new Error("無法開啟這張圖片。請換一張 PNG、JPEG 或 WebP 截圖。"); }
    const result = await readScreenshot(image,{omitLast:draft.omitLast === true,onProgress:progress});
    draft.source = result.outline;
    imageData.result = result;
    rememberOutline();
  } catch(error) {
    imageData.error = error.message || "無法辨識截圖，請重試。";
  } finally {
    imageData.running = false;
    imageData.progress = "";
    if (active()) render();
  }
}

function rememberOutline() {
  try { sessionStorage.setItem(outlineKey,JSON.stringify({drafts:outlineDrafts,project:projectId})); }
  catch {}
}
let metric = "";
let modalTaskId = null;
let toastTimer;
const dialog = $("#dialog");
const actionText = {submit:"交付成果",block:"需要協助",approve:"核可成果",revise:"退回修改",resolve:"解除卡關"};
const pages = {workload:"人員負荷模擬",finance:"經費分析",manager:"主管總覽",inbox:"待處理",project:"專案流程",atlas:"專案圖鑑",outline:"從心智圖建立專案架構",calendar:"團隊行事曆",gantt:"甘特圖",worklogs:"工作紀錄簿",members:"成員與小組",log:"成果文件庫",notifications:"站內通知",profile:"我的資料"};
const timestamp = new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const formatTime = value => timestamp.format(value);
const taskById = id => state.tasks.find(task => task.id === id);
const projectById = id => state.projects.find(project => project.id === id);
function canCreateTeam() {
  return canManageGroups(state.members[role]);
}

function canEditProject(id) {
  const member = state.members[role];
  const project = projectById(id);
  if (!member?.active || !project) return false;
  return organizationWide(member) ||
    Object.hasOwn(member.teams ?? {}, project.team);
}

function page() {
  const name = location.hash.slice(1);
  if (!Object.hasOwn(pages,name) || (name==="manager"&&!seesOverview(state,role)) ||
      (name==="outline"&&(!projectId||!plan())) || (name==="members"&&!membersPageAllowed(state.members[role]))) return "inbox";
  return name;
}

function flash(text) {
  $("#toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").textContent = "",4500);
}

function save(next) {
  const merged=mergeDemo(localState,state,next);
  localStorage.setItem(key,JSON.stringify(merged));
  localState=merged;
  state=scopeDemo(merged,role);
}

function badge(task) {
  const current = status(task,state.tasks);
  return `<span class="pill ${current}">${labels[current]}</span>`;
}
function button(label, command, extra = "", primary = false) {
  return `<button type="button" class="button ${primary ? "primary" : ""}" data-command="${command}" ${extra}>${label}</button>`;
}
function card(task) {
  const project = projectById(task.project);
  const current = status(task,state.tasks);
  const subject = current === "blocked" ? task.problem : current === "revision" ? task.revision : task.deliverable;
  if(task.overviewOnly) return `<article class="card"><h3>${esc(task.title)}</h3>${badge(task)}<p>僅供概覽</p></article>`;
  const controls = actions(task,state,role).map((action,index) => button(actionText[action],"action",`data-id="${task.id}" data-action="${action}"`,index === 0)).join("");
  return `<article class="card"><div class="card-top"><span class="card-icon">${icon(current === "blocked" ? "alert" : "log")}</span><div><small>${esc(project.title)}${task.outlinePath?.length > 1 ? " · "+esc(task.outlinePath.at(-1)) : ""} · ${memberName(task.owner)}</small><h3>${esc(task.title)}</h3></div>${badge(task)}</div>
  ${project.atlas?.workNotes?.[task.id]?`<p>${esc(project.atlas.workNotes[task.id])}</p>`:""}
  <p>${esc(subject)}</p><small>${esc(branchFor(task).path||"")} ${task.due?"期限 "+esc(task.due):""}</small>
  <div class="hub-links">${jump("工作紀錄","worklogs",task.id)}${jump("成果文件","files",task.id)}</div><div class="card-actions">${controls}${button("查看詳情","detail",`data-id="${task.id}"`)}</div></article>`;
}

function taskSection(title,tasks) {
  return `<section class="panel"><div class="section-head"><h2>${title}</h2><span class="pill">${tasks.length} 項</span></div>${tasks.length ? tasks.map(card).join("") : '<p class="empty">目前沒有需要處理的工作。</p>'}</section>`;
}

function timeline(project,brief = false, projectTasks = null) {
  const tasks = projectTasks ?? 
    state.tasks.filter(task => task.project === project.id);
  const done = tasks.filter(task => task.phase === "done").length;
  return `<section class="panel"><div class="section-head"><h2>${brief ? esc(project.title) : "工作順序"}</h2><span class="pill">${done} / ${tasks.length} 已確認</span></div>
  ${brief ? `<p class="muted">${esc(project.goal)}</p>` : ""}
  <ol class="steps">${tasks.map((task,index) => `<li><span class="step-index">${index+1}</span><button type="button" data-command="detail" data-id="${task.id}">${esc(task.title)}<small>${status(task,state.tasks)==="waiting" ? "等待「"+esc(taskById(task.after)?.title)+"」" : memberName(task.owner)}</small></button>${badge(task)}</li>`).join("")}</ol>
  ${tasks.length ? "" : '<p class="empty">新增第一項工作來安排交付。</p>'}
  ${brief ? `<button type="button" class="text-button" data-command="project" data-id="${project.id}">查看完整流程</button>` : ""}</section>`;
}

const sorted = records => [...records].sort((left,right) => right.at-left.at);

function eventRow(event) {
  const task = taskById(event.task);
  return `<article class="event"><strong>${task?jump(task.title,"detail",task.id):"已移除工作"}</strong> <span class="pill">${esc(eventLabels[event.type]||event.type)}</span><p>${esc(event.detail)}</p><small>${memberName(event.actor)} · ${formatTime(event.at)}</small></article>`;
}

function inbox() {
  const myArrangements = upcomingArrangements(currentArrangements(),dateKey(),role);
  const personnel = arrangementList({
    title:"我的人員安排｜未來 7 天",id:"inbox-arrangements",items:myArrangements,
    empty:"未來 7 天沒有我的人員安排。",unavailable:state.arrangementsUnavailable,
    context:item=>teamName(item.team),esc
  });
  const own = state.tasks.filter(task => (task.owner === role || task.collaborators?.includes(role)) && ["ready","revision"].includes(status(task,state.tasks)));
  const review = state.tasks.filter(task => task.reviewer === role && task.phase === "review");
  const blocked = state.tasks.filter(task => task.phase === "blocked" && (plan(task.project) || task.owner === role));
  const coordination = state.tasks.filter(task => task.phase === "blocked" && task.coordination?.assignee === role && task.owner !== role);
  const groups = [
    {id:"own",title:"可開始的工作",icon:"inbox",tasks:own},
    {id:"blocked",title:"需要協助",icon:"alert",tasks:blocked},
    {id:"review",title:"待我審查",icon:"check",tasks:review}
  ];
  return `<section class="hero"><div><small>${memberName(role)}的工作空間</small><h1>待處理</h1><p>查看待辦工作與自己的人員安排。</p></div><div class="stack"><time class="manager-date" datetime="${dateKey()}">${dateKey().replaceAll("-", " / ")}</time><a class="button" href="#project">${icon("project")} 查看專案</a></div></section>
  <div data-countdown>${countdown(state.projects,esc)}</div>
  <h2 class="arrangement-section-title">專案工作</h2>
  <div class="metrics">${groups.map(group => `<button class="metric" type="button" data-command="metric" data-id="${group.id}" aria-pressed="${metric === group.id}"><span class="metric-icon">${icon(group.icon)}</span><span><strong>${group.tasks.length}</strong><small>${group.title}</small></span></button>`).join("")}</div>
  <div class="columns"><div class="stack">${groups.filter(group => !metric || metric === group.id).map(group => taskSection(group.title,group.tasks)).join("")}${!metric && coordination.length ? taskSection("待我協調",coordination) : ""}</div>
  <div class="stack">${projectId ? timeline(projectById(projectId),true) : '<p class="panel empty">目前沒有已授權的專案。</p>'}<section class="panel"><div class="section-head"><h2>近期工作</h2>${jump("全部歷程","history")}</div>${sorted(state.events).slice(0,3).map(eventRow).join("")}</section></div></div>${personnel}`;
}


function formalSummary(today) {
  const dates=state.projects.filter(p=>!p.overviewOnly)
    .flatMap(p=>formalDates(p).map(d=>({...d,project:p})))
    .filter(d=>!d.done && d.due<=addDays(today,30))
    .sort((a,b)=>a.due.localeCompare(b.due));
  return `<details class="panel audit" open><summary>里程碑與正式查核（逾期及未來 30 天） · ${dates.length}</summary>
    ${dates.map(d=>`<p>${esc(d.due)} ${d.due<today?"逾期":""}　${d.type}　${esc(d.project.title)}　
      <button class="text-button" data-command="formal" data-section="${esc(d.section)}" data-group="${esc(d.group)}" data-phase="${esc(d.phase)}" data-year="${esc(d.year)}" data-id="${esc(d.project.id)}">${esc(d.title)}</button></p>`).join("")||"目前無待查核日期"}</details>`;
}

function managerPage() {
  const {today,decisions,blocked,milestones} = managerOverview(state);
  const upcoming = upcomingArrangements(currentArrangements(),today);
  const personnel = arrangementList({
    title:"人員安排｜未來 7 天",id:"manager-arrangements",items:upcoming,
    empty:"未來 7 天沒有可查閱的人員安排。",unavailable:state.arrangementsUnavailable,
    context:item=>[arrangementNames(item),teamName(item.team)].join(" · "),esc
  });
  const displayDate = (date) => date.slice(5).replace("-","/");
  const actionNeeded = blocked.filter(task => !task.coordination || task.coordination.due < today).length;
  const showContext = task => `${esc(projectById(task.project).title)} · ${esc(task.title)}`;
  const planOverview=state.teams.map(team=>{
    const projects=state.projects.filter(project=>project.team===team.id);
    return `<section class="panel"><div class="section-head"><h2>${esc(team.name)}</h2><small>${projects.length} 個計畫</small></div>
      ${projects.map(project=>{
        const work=state.tasks.filter(task=>task.project===project.id);
        const done=work.filter(task=>task.phase==="done").length;
        return `<article class="event"><button class="text-button" type="button" data-command="project" data-id="${project.id}">${esc(project.title)}</button><small>${done} / ${work.length} 項已確認</small>
      ${Object.keys(project.atlas?.years??{}).map(y=>breakdown(project,y).nodes.map(s=>`<details><summary>${esc(y)} 年 · ${esc(s.name)}　${s.list.filter(t=>t.phase==="done").length} / ${s.list.length}</summary>
      ${s.groups.map(g=>`<p>${esc(g.name)}　${g.list.filter(t=>t.phase==="done").length} / ${g.list.length} 完成 · ${g.list.filter(t=>t.phase==="blocked").length} 項需協助</p>`).join("")}</details>`).join("")).join("")}</article>`;
      }).join("")||'<p class="empty">沒有計畫。</p>'}</section>`;
  }).join("");
  return `<section class="hero manager-hero">
    <div><small>精密機電組</small><h1>主管總覽</h1><p>查看專案進度與小組人員的安排。</p></div>
    <span class="manager-date">${today.replaceAll("-"," / ")}</span>
  </section>
  <div data-countdown>${countdown(state.projects,esc)}</div>
  ${formalSummary(today)}
  <div class="hub-links"><a class="button" href="#workload">人員負荷模擬</a><a class="button" href="#finance">經費分析</a></div>
  <nav class="manager-metrics" aria-label="總覽區塊">
    <a class="metric" href="#manager-decisions" data-command="section" data-id="manager-decisions"><span class="metric-icon">${icon("inbox")}</span><span><strong>${decisions.length}</strong><small>等我決定</small></span></a>
    <a class="metric" href="#manager-blocked" data-command="section" data-id="manager-blocked"><span class="metric-icon">${icon("alert")}</span><span><strong>${actionNeeded}</strong><small>待安排或逾期協調</small></span></a>
    <a class="metric" href="#manager-milestones" data-command="section" data-id="manager-milestones"><span class="metric-icon">${icon("check")}</span><span><strong>${milestones.length}</strong><small>本週與逾期交付</small></span></a>
    <a class="metric" href="#manager-arrangements" data-command="section" data-id="manager-arrangements"><span class="metric-icon">${icon("calendar")}</span><span><strong>${state.arrangementsUnavailable?"—":upcoming.length}</strong><small>未來 7 天人員安排</small></span></a>
  </nav>
  <h2 class="arrangement-section-title">專案工作</h2>
  <div class="columns manager-columns"><div class="stack">
    <section class="panel" id="manager-decisions" tabindex="-1">
      <div class="section-head"><h2>等我決定</h2><span class="pill">${decisions.length} 項</span></div>
      ${decisions.map(item => {
        const task = taskById(item.task);
        return `<article class="manager-item decision-item">
          <div class="manager-item-top"><small>${showContext(task)} · ${memberName(item.by)}提出</small><span class="pill ${item.due <= today ? "blocked" : ""}">${item.due < today ? "已逾期 · " : item.due === today ? "今天 · " : "決策期限 · "}${displayDate(item.due)}</span></div>
          <h3>${esc(item.question)}</h3>
          <div class="decision-proposal"><strong>承辦建議</strong><p>${esc(item.proposal)}</p></div>
          <p class="manager-impact"><b>影響</b>　${esc(item.impact)}</p>
          <div class="manager-actions">${Object.entries(decisionOutcomes).map(([action,label]) => button(label,"manage",`data-id="${item.id}" data-action="${action}"`,action === "adopt")).join("")}
          <button class="text-button" type="button" data-command="detail" data-id="${task.id}">查看原工作</button></div>
        </article>`;
      }).join("") || '<p class="empty">目前沒有待決策事項。</p>'}
    </section>
    <section class="panel" id="manager-blocked" tabindex="-1">
      <div class="section-head"><h2>需要我協調</h2><span class="pill">${blocked.length} 項卡關</span></div>
      ${blocked.map(task => {
        const entry = task.coordination;
        return `<article class="manager-item">
          <div class="manager-item-top"><small>${esc(projectById(task.project).title)} · ${memberName(task.owner)}</small><span class="pill ${!entry || entry.due < today ? "blocked" : "ready"}">${!entry ? "待安排" : entry.due < today ? "回覆逾期" : "協調中"}</span></div>
          <h3>${esc(task.title)}</h3><p>${esc(task.problem)}</p>
          ${entry ? `<p class="manager-impact"><b>${memberName(entry.assignee)}</b> · ${displayDate(entry.due)} 前回覆${entry.note ? " · "+esc(entry.note) : ""}</p>` : ""}
          <div class="manager-actions">${plan(task.project) ? button(entry ? "調整協調安排" : "安排協調","manage",`data-id="${task.id}" data-action="coordinate"`)+button("解除卡關","action",`data-id="${task.id}" data-action="resolve"`) : ""}<button class="text-button" type="button" data-command="detail" data-id="${task.id}">查看詳情</button></div>
        </article>`;
      }).join("") || '<p class="empty">目前沒有需要協調的卡關。</p>'}
    </section>
  </div><div class="stack">
    <section class="panel" id="manager-milestones" tabindex="-1">
      <div class="section-head"><h2>本週重要交付</h2><span class="pill">${milestones.length} 項</span></div>
      ${milestones.map(task => `<article class="milestone">
        <div class="milestone-date ${task.due < today ? "overdue" : ""}"><strong>${displayDate(task.due)}</strong><small>${task.due < today ? "逾期" : task.due === today ? "今日" : "到期"}</small></div>
        <div><button class="milestone-title" type="button" data-command="detail" data-id="${task.id}">${esc(task.title)}</button><small>${esc(projectById(task.project).title)} · ${memberName(task.owner)}</small>${badge(task)}</div>
      </article>`).join("") || '<p class="empty">本週沒有到期或逾期的未確認交付。</p>'}
      <a class="text-button" href="#project">查看專案流程</a>
    </section>
    <section class="panel"><h2>成果待審與補正</h2>
      ${state.tasks.filter(t=>!projectById(t.project)?.overviewOnly && ["review","revision"].includes(t.phase)).map(t=>`<div class="hub-links">${badge(t)} ${jump(t.title,"detail",t.id)} ${memberName(t.owner)} ${jump("成果文件","files",t.id)}</div>`).join("")||'<p class="muted">目前沒有待審或補正工作。</p>'}</section>
    <section class="panel"><div class="section-head"><h2>最近的主管處理</h2>${jump("全部歷程","history")}</div>
      ${sorted(state.events.filter(item => ["decisionAnswered","coordinated","resolved"].includes(item.type))).slice(0,4).map(eventRow).join("") || '<p class="empty">決策和協調完成後會顯示在這裡。</p>'}
    </section>
  </div></div><section class="schedule-agenda" aria-label="小組計畫總覽"><div class="section-head"><h2>小組計畫總覽</h2></div><div class="team-overview">${planOverview}</div></section>${personnel}`;
}

const archiveKey = key + "-history";
function archives() {
  const list = cloudEnabled ? (state.archives ?? []) : JSON.parse(localStorage.getItem(archiveKey) || "[]");
  return list
    .filter((a) => state.teams.some((t) => !t.overviewOnly && t.id === a.team))
    .map((a) => ({ ...a, archive: true }));
}
function archiveById(id) {
  return archives().find((a) => a.id === id);
}
function atlasWritable(id) {
  const item = archiveById(id);
  return item ? canArrangeTeam(item.team) : canEditProject(id);
}
async function saveArchive(project, data, expected) {
  if (!canArrangeTeam(project.team)) throw Error("需由該組主管或管理員維護。");
  const payload = {
    id: project.id,
    title: project.title,
    team: project.team,
    revision: Number(expected),
    atlas: data,
  };
  if (cloudEnabled) {
    await rpc("handoff_archives", { action_name: "save", payload });
    try {
      await refreshCloud();
    } catch {
      flash("已儲存，請重新載入圖鑑。");
    }
  } else {
    const list = JSON.parse(localStorage.getItem(archiveKey) || "[]");
    const old = list.find((a) => a.id === project.id);
    if ((old?.revision ?? 0) !== payload.revision) throw Error("歷史專案已更新。");
    localStorage.setItem(
      archiveKey,
      JSON.stringify([
        { ...payload, revision: payload.revision + 1 },
        ...list.filter((a) => a.id !== project.id),
      ]),
    );
  }
}
async function saveAtlas(project, data, expectedValue) {
  if(project.archive)return saveArchive(project,data,expectedValue);
  saveNumbers(project, data, orderedWork(project));
  const expected = Number(expectedValue);
  if (!/^\d+$/.test(expectedValue) || !Number.isSafeInteger(expected)) {
    throw new Error("請先重新整理工作台，再試一次。");
  }
  if (cloudEnabled) {
    await cloudWrite(project.team, "project-atlas", { id: project.id, atlas: data }, expected);
    return;
  }
  const stored = localStorage.getItem(key);
  if (stored) localState = demoWorkspace(upgrade(JSON.parse(stored)), dateKey());
  state = scopeDemo(localState, role);
  const latest = projectById(project.id);
  if (
    !latest ||
    !canEditProject(project.id) ||
    latest.overviewOnly ||
    (latest.atlas?.revision ?? 0) !== expected
  ) {
    throw new Error("圖鑑已變更，請重新開啟表單。");
  }
  const next = {
    ...state,
    projects: state.projects.map((item) =>
      item.id === project.id ? { ...item, atlas: { ...data, revision: expected + 1 } } : item,
    ),
  };
  save(next);
}

function workTools(task) {
  if (task.overviewOnly || !plan(task.project)) return "";
  const attr = `data-id="${esc(task.id)}"`;
  return button("編輯工作", "schedule-edit", attr) + button("刪除工作", "task-delete", attr);
}

function calendarOnly(task, project=projectById(task.project)) {
  return project?.atlas?.calendarOnly?.includes(task.id) === true;
}
function orderedWork(project) {
  const ids = project.atlas?.taskOrder;
  const rank = new Map((Array.isArray(ids) ? ids : []).map((id, index) => [id, index]));
  return state.tasks
    .filter((task) => task.project === project.id && !calendarOnly(task, project))
    .sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
}

// Derive the tree from the existing atlas. Task IDs remain stable across moves.
function breakdown(project, year, tasks = orderedWork(project)) {
  const data = project.atlas ?? {};
  const annual = data.years?.[year] ?? {};
  const work = tasks.filter((t) => !calendarOnly(t,project) && !t.urgent && t.category !== "presentation");
  const links = new Map();
  for (const y of Object.values(data.years ?? {}))
    for (const s of y.sections ?? [])
      for (const g of s.groups ?? []) for (const item of g.items ?? []) links.set(item.id, g.id);
  const codes = new Map();
  const number = (items, prefix = "") => {
    const reserved = new Set(
      items.map((a) => annual.locked && annual.numbers?.[a.id]).filter((x) => typeof x === "string"),
    );
    let n = 1;
    for (const item of items) {
      let code = annual.locked && annual.numbers?.[item.id];
      if (typeof code !== "string") {
        while (reserved.has(prefix + n)) n++;
        code = prefix + n++;
      }
      codes.set(item.id, code);
    }
  };
  const sections = annual.sections ?? [];
  number(sections);
  const nodes = sections.map((s) => {
    number(s.groups ?? [], codes.get(s.id) + "-");
    const groups = (s.groups ?? []).map((g) => {
      const list = work.filter((t) => links.get(t.id) === g.id);
      number(list, codes.get(g.id) + "-");
      return { ...g, list };
    });
    return { ...s, groups, list: groups.flatMap((g) => g.list) };
  });
  return { nodes, codes, annual, free: work.filter((t) => !links.has(t.id)) };
}
function saveNumbers(project, data, tasks) {
  const live = new Set((tasks ?? orderedWork(project)).map((t) => t.id));
  for (const id of data.calendarOnly ?? []) live.add(id);
  if (data.workNotes)
    for (const id of Object.keys(data.workNotes)) if (!live.has(id)) delete data.workNotes[id];
  for (const [year, annual] of Object.entries(data.years ?? {})) {
    if (annual.locked)
      annual.numbers = Object.fromEntries(breakdown({ ...project, atlas: data }, year, tasks).codes);
    else delete annual.numbers;
  }
  return data;
}
function picker(form, project, initial = {}, yearDefault = "", assign = false) {
  const box = form.querySelector("[data-wbs-fields]");
  const data = project.atlas ?? {};
  const years = atlasView.visibleYears(project);
  let year =
    years.find((y) => data.years[y].sections.some((s) => s.groups?.some((g) => g.id === initial.group))) ||
    yearDefault;
  if (!years.includes(year)) year = years.at(-1) || "";
  const field = (name, label, entries, value, placeholder) =>
    `<label>${label}<select name="${name}">${placeholder ? `<option value="">${placeholder}</option>` : ""}${options(entries, value)}</select></label>`;
  function draw(sectionId, groupId, phase, check) {
    const { nodes, codes } = breakdown(project, year);
    const section = nodes.find((s) => s.id === sectionId || s.groups.some((g) => g.id === groupId));
    const groups = section?.groups ?? [];
    const group = groups.find((g) => g.id === groupId);
    const phases = atlasView.phases(data);
    const active = phases.some(([key])=>key===phase) ? phase : phases[0][0];
    const checks=Object.values(section?.stages??{})
      .filter(m=>!m.groupId||m.groupId===group?.id)
      .flatMap(m=>(m.checks??[]).map(c=>({...c,milestone:m.milestone})));
    const choices = (list) => list.map((x) => [x.id, codes.get(x.id) + " " + x.name]);
    box.innerHTML = `<legend>計畫歸屬</legend><div class="form-grid">
    ${field(
      "wbsYear",
      "執行年度",
      years.map((y) => [y, y + " 年"]),
      year,
      years.length ? "" : "尚未設定年度",
    )}
    ${field("wbsSection", "所屬分項", choices(nodes), section?.id, nodes.length ? "選擇分項" : "請先新增分項")}
    ${field("group", "所屬子項", choices(groups), group?.id, section ? (groups.length ? "請選擇子項" : "請先新增子項") : "待歸類")}
    <input type="hidden" name="phase" value="${esc(active)}">
    </div>${group ? `<fieldset class="collaborators"><legend>對應查核點（可複選）</legend>
      ${checks.map(c=>`<label><input type="checkbox" name="wbsCheck" value="${esc(c.id)}" ${[check].flat().includes(c.id)?"checked":""}> ${esc([c.milestone,c.code,c.target].filter(Boolean).join(" "))}</label>`).join("")||"請在里程碑與查核新增子項的查核點。"}</fieldset>` : ""}
    <small>${group ? "歸屬路徑：" + esc(project.title + " / " + section.name + " / " + group.name) : "未選分項時，工作會列入待歸類。"} </small>`;
    form.elements.group.disabled = !section;
    form.elements.group.required = !!section;
    form.elements.phase.disabled = !group;

  }
  box.onchange = (e) => {
    const f = form.elements;
    switch (e.target.name) {
      case "wbsYear":
        year = f.wbsYear.value;
        draw();
        break;
      case "wbsSection":
        draw(f.wbsSection.value);
        break;
      case "group":
        draw(f.wbsSection.value, f.group.value, f.phase.value, new FormData(form).getAll("wbsCheck"));
        break;
      case "phase":
        draw(f.wbsSection.value, f.group.value, f.phase.value);
        break;
    }
  };
  draw(initial.section, initial.group, initial.stage || initial.phase, initial.checkIds ?? initial.check);
  if (!assign) togglePicker(form);
}
function togglePicker(form) {
  const skip = form.elements.calendarOnly?.checked || form.elements.urgent.checked || form.elements.category.value === "presentation";
  const fieldset = form.querySelector("[data-wbs-fields]");
  fieldset.disabled = skip;
  fieldset.hidden = skip;
}
function branchControls(level, id, index, count) {
  return `<span class="wbs-actions">
  <span data-grip aria-hidden="true" title="拖曳排序">⠿</span>
  <button type="button" data-shift="-1" aria-label="上移" ${index === 0 ? "disabled" : ""}>↑</button>
  <button type="button" data-shift="1" aria-label="下移" ${index === count - 1 ? "disabled" : ""}>↓</button>
  ${button(level === "section" ? "＋ 子項" : "＋ 工作", "atlas-map-" + (level === "section" ? "group" : "new"), `data-id="${esc(id)}"`)}
  ${button("編輯", level === "section" ? "atlas-edit-section" : "atlas-map-rename", `data-id="${esc(id)}"`)}
  ${button("刪除", "wbs-remove", `data-id="${esc(id)}"`)}
 </span>`;
}
function wbsTable(project) {
  const year = atlasView.currentYear();
  if (!year) return "";
  const { annual, nodes, free, codes } = breakdown(project, year);
  const edit = canEditProject(project.id);
  const progress = (list) => {
    const done = list.filter((t) => t.phase === "done").length;
    return list.length
      ? `${done} / ${list.length} 完成 · ${Math.round((100 * done) / list.length)}%`
      : "尚無工作";
  };
  function part(item, level, index, count, children) {
    return `<details open class="wbs-part" data-level="${level}" data-node="${esc(item.id)}">
    <summary><b>${esc(codes.get(item.id))}　${esc(item.name)}</b>
    <small>${progress(item.list)}${item.owner ? " · " + memberName(item.owner) : ""}</small>
    ${edit ? branchControls(level, item.id, index, count) : ""}</summary>
    ${item.description ? `<p>${esc(item.description)}</p>` : ""}${children}</details>`;
  }
  return `<details open class="panel flow-table wbs-root" data-project="${esc(project.id)}" data-flow-group="tree" data-year="${esc(year)}">
 <summary>工作明細 · ${esc(year)} 年　${esc(project.title)}　<small>${progress(nodes.flatMap((s) => s.list))}</small></summary>
 <div class="wbs-bar">${edit ? button("＋ 新增分項", "atlas-edit-section") + button(annual.locked ? "解除編號鎖定" : "鎖定編號", "wbs-lock") : ""}
 <small>${annual.locked ? "編號已鎖定，移動後保留原編號。" : "編號依順序自動更新。"} 拖曳 ⠿ 可排序，移至另一個子項時會請你確認。</small></div>
 ${nodes.map((s, i) => part(s, "section", i, nodes.length, s.groups.map((g, j) => part(g, "group", j, s.groups.length, workTable(project, g.name, g.list, g.id, codes))).join("") || "<p>請在此分項新增子項。</p>")).join("") || "<p>先建立分項，再新增子項和工作。</p>"}
 ${free.length ? workTable(project, "待歸類工作（跨年度）", free, "pending") : ""}
 </details>`;
}

function workTable(project, title, tasks, group, codes) {
  const movable = plan(project.id) && (tasks.length > 1 || group !== "extra");
  const rows = tasks
    .map(
      (task, index) => `
    <li data-work-id="${esc(task.id)}">
      <div class="flow-line">
        <div class="flow-grip">
          ${movable ? `<span data-grip title="按住拖曳排序" aria-hidden="true">⠿</span>` : ""}
          <span class="flow-index">${esc(codes?.get(task.id) ?? index + 1)}</span>
        </div>
        <button type="button" class="flow-name" aria-expanded="false" data-expand-work>
          ${esc(task.title)}<small>${esc(branchFor(task).path || task.deliverable || "查看工作內容")}</small>
        </button>
        <div class="flow-meta">${memberName(task.owner)}<small>${esc(task.due || "未排期")}</small></div>
        ${badge(task)}
        <div class="flow-tools">
          ${
            movable
              ? `<button type="button" data-shift="-1" aria-label="上移 ${esc(task.title)}" ${index === 0 ? "disabled" : ""}>↑</button>
          <button type="button" data-shift="1" aria-label="下移 ${esc(task.title)}" ${index === tasks.length - 1 ? "disabled" : ""}>↓</button>`
              : ""
          }
          ${group !== "extra" && canEditProject(project.id) ? button("歸類", "atlas-assign", `data-id="${esc(task.id)}"`) : ""}${workTools(task)}
        </div>
      </div>
      <div class="flow-detail" hidden>${card(task)}</div>
    </li>`,
    )
    .join("");
  if (codes)
    return `<div class="flow-table wbs-list" data-flow-group="${esc(group)}"><ol>${rows}</ol>${tasks.length ? "" : "<p data-empty-group>尚無工作，可拖曳工作到這裡。</p>"}</div>`;
  return `<details class="panel flow-table" data-flow-group="${group}" data-project="${esc(project.id)}" ${tasks.length ? "open" : ""}>
    <summary>${title}　<span class="pill">${tasks.length} 項</span></summary>
    ${movable ? "<p>拖曳 ⠿ 或按 ↑ ↓ 自動儲存順序。排程與前置關係請在「編輯工作」調整。</p>" : ""}
    <ol>${rows}</ol>${tasks.length ? "" : "<p>尚無工作。</p>"}
  </details>`;
}

let sortingWork = false;
async function mutateTree(change, focusId) {
  const project = projectById(projectId);
  if (!project || project.overviewOnly || !canEditProject(project.id) || sortingWork || writing) return;
  const tree = document.querySelector(".wbs-root");
  if (!tree || tree.dataset.project !== project.id) return;
  const data = structuredClone({ years: {}, ...project.atlas });
  const annual = data.years[tree.dataset.year];
  const version = cloudEnabled ? versions.get(project.team) : (data.revision ?? 0);
  try {
    const updated = change(data, annual, project);
    if (!updated) return;
    sortingWork = true;
    tree.setAttribute("aria-busy", "true");
    await saveAtlas(project, updated, version);
    if (!cloudEnabled || versions.has(project.team)) flash("已儲存專案架構。");
  } catch (error) {
    flash(error.message);
  } finally {
    if (sortingWork) {
      sortingWork = false;
      tree.removeAttribute("aria-busy");
      if (page() === "project" && projectId === project.id) {
        render();
        const moved = [...document.querySelectorAll("[data-node],[data-work-id]")].find(
          (el) => (el.dataset.node || el.dataset.workId) === focusId,
        );
        moved?.scrollIntoView({ block: "nearest" });
      }
    }
  }
}
function removeNode(id) {
  return mutateTree((data, year, project) => {
    const section = year.sections.find((s) => s.id === id || s.groups?.some((g) => g.id === id));
    if (!section) return;
    const isSection = section.id === id;
    const list = isSection ? year.sections : section.groups;
    const node = list.find((x) => x.id === id);
    if (
      isSection
        ? node.groups?.length ||
          Object.keys(node.stages ?? {}).length ||
          data.documents?.some((d) => d.section === id)
        : Object.values(section.stages??{}).some(m=>m.groupId===id) || node.kpis?.length || node.items?.some((i) => taskById(i.id)?.project === project.id)
    ) {
      throw new Error("此項目仍有 KPI、下層項目、里程碑或文件。請先移轉或整理關聯資料。");
    }
    if (!confirm("確定刪除「" + node.name + "」？")) return;
    list.splice(list.indexOf(node), 1);
    return data;
  });
}
function moveWork(row, target) {
  if (!target || target === row) return;
  const id = row.dataset.node || row.dataset.workId;
  return mutateTree((data, annual, project) => {
    if (row.dataset.node) {
      if (target.parentElement !== row.parentElement) return;
      const list =
        row.dataset.level === "section"
          ? annual.sections
          : annual.sections.find((s) => s.groups?.some((g) => g.id === id))?.groups;
      if (!list) return;
      const from = list.findIndex((x) => x.id === id),
        to = list.findIndex((x) => x.id === target.dataset.node);
      if (from < 0 || to < 0) return;
      list.splice(to, 0, list.splice(from, 1)[0]);
      return data;
    }
    if (!plan(project.id)) return;
    const origin = row.closest("[data-flow-group]").dataset.flowGroup;
    const dest = target.closest("[data-flow-group]").dataset.flowGroup;
    const ids = orderedWork(project).map((t) => t.id);
    const from = ids.indexOf(id);
    if (from < 0) return;
    if (origin !== dest) {
      const section = annual?.sections.find((s) => s.groups?.some((g) => g.id === dest));
      const group = section?.groups.find((g) => g.id === dest);
      if (!group || origin === "extra") return;
      const task = taskById(id);
      const old = branchFor(task);
      const phase = old.stage || section.current || atlasView.phases(data)[0][0];
      if (
        !confirm(
          "將「" +
            task.title +
            "」移到「" +
            section.name +
            " / " +
            group.name +
            "」？" +
            (old.check && old.section !== section.id ? "原查核點將解除連結。" : ""),
        )
      )
        return;
      data = atlasView.bindTask(project, id, {
        group: dest,
        phase,
        checkIds: (old.checkIds??[old.check]).filter(key=>Object.values(section.stages??{})
            .some(m=>(!m.groupId||m.groupId===dest)&&m.checks.some(c=>c.id===key))),
      });
    }
    const index = target.dataset.workId ? ids.indexOf(target.dataset.workId) : ids.length;
    if (index < 0) return;
    ids.splice(from, 1);
    ids.splice(index, 0, id);
    data.taskOrder = ids;
    return data;
  }, id);
}
document.addEventListener("click", (event) => {
  const row = event.target.closest("[data-work-id],[data-node]");
  if (!row) return;
  const expand = event.target.closest("[data-expand-work]");
  if (expand) {
    const body = row.querySelector(".flow-detail");
    body.hidden = !body.hidden;
    expand.setAttribute("aria-expanded", String(!body.hidden));
  }
  const shift = event.target.closest("[data-shift]");
  if (shift) {
    event.preventDefault();
    const siblings = [...row.parentElement.children].filter((el) => el.matches("[data-work-id],[data-node]"));
    moveWork(row, siblings[siblings.indexOf(row) + Number(shift.dataset.shift)]);
  }
});
document.addEventListener("pointerdown", (event) => {
  const grip = event.target.closest("[data-grip]");
  if (!grip || !event.isPrimary || event.button !== 0 || writing || sortingWork) return;
  const row = grip.closest("[data-work-id],[data-node]");
  const pointer = event.pointerId;
  let target,
    frame,
    y = event.clientY,
    x = event.clientX;
  const start = y;
  function highlight() {
    target?.classList.remove("drop-before", "drop-after");
    const hit = document.elementFromPoint(x, y);
    target = null;
    if (!hit || Math.abs(y - start) < 5) return;
    if (row.dataset.node) {
      const peer = hit.closest('[data-level="' + row.dataset.level + '"]');
      if (peer?.parentElement === row.parentElement) target = peer;
    } else {
      const from = row.closest("[data-flow-group]");
      const dest = hit.closest("[data-flow-group]");
      if (!dest) return;
      if (dest !== from && (from.dataset.flowGroup === "extra" || !dest.closest('[data-level="group"]')))
        return;
      target = hit.closest("[data-work-id]") || dest.querySelector("[data-empty-group]");
    }
    if (target && target !== row)
      target.classList.add(row.compareDocumentPosition(target) & 4 ? "drop-after" : "drop-before");
  }
  function scroll() {
    if (!row.isConnected) return;
    const delta = y < 68 ? -10 : y > innerHeight - 55 ? 10 : 0;
    if (delta) {
      window.scrollBy(0, delta);
      highlight();
    }
    frame = requestAnimationFrame(scroll);
  }
  grip.setPointerCapture(pointer);
  row.classList.add("flow-dragging");
  grip.onpointermove = (e) => {
    if (e.pointerId !== pointer) return;
    y = e.clientY;
    x = e.clientX;
    highlight();
    if (!frame) frame = requestAnimationFrame(scroll);
  };
  grip.onpointerup =
    grip.onpointercancel =
    grip.onlostpointercapture =
      (e) => {
        if (e.pointerId !== pointer) return;
        cancelAnimationFrame(frame);
        grip.onpointermove = grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = null;
        row.classList.remove("flow-dragging");
        target?.classList.remove("drop-before", "drop-after");
        if (e.type === "pointerup" && row.isConnected) moveWork(row, target);
      };
});

function projectPage() {
  const project = projectById(projectId);
  const projectTasks = project && !project.overviewOnly ? orderedWork(project) : [];

  const isPresentationOrUrgent = task =>
    task.category === "presentation" || task.urgent === true;

  const regularTasks = projectTasks.filter(task => !isPresentationOrUrgent(task));
  const separateTasks = projectTasks.filter(isPresentationOrUrgent);

  const groups = new Map();
  for (const item of state.projects) {
    if (!groups.has(item.team)) groups.set(item.team,[]);
    groups.get(item.team).push(item);
  }
  const rail=[...groups].map(([team,projects])=>`<div class="project-group">
    <h3>${esc(state.teams.find(item=>item.id===team)?.name ?? "專案")}</h3>
    ${projects.map(item=>`<button class="project-choice" type="button" data-command="project" data-id="${esc(item.id)}" ${item.id===projectId?'aria-current="true"':""}>
      ${icon("project")}<span>${esc(item.title)}</span>
    </button>`).join("")}</div>`).join("");
  const heading=`<div class="page-title"><div><h1>專案流程</h1><p>展開分項與子項，查看工作及交付成果。</p></div>${writeTeams().length ? button(icon("plus")+" 新增專案","new-project") : ""}</div>`;
  const summary=project?`<article class="panel project-summary">
    <div class="section-head"><div><p class="muted">${esc(state.teams.find(team=>team.id===project.team)?.name ?? "專案")}</p><h2>${esc(project.title)}</h2></div>
      <div class="manager-actions">
        ${project.overviewOnly?"":button("人員負荷","res-workload",`data-id="${esc(project.id)}"`)+button("經費分析","res-finance",`data-id="${esc(project.id)}"`)}
        ${cloudEnabled && canViewFunding(project, state.members[role])
          ? button("專案經費", "project-funding", `data-id="${esc(project.id)}"`)
          : ""}
        ${canEditProject(project.id)
          ? button("編輯專案", "project-edit", `data-id="${esc(project.id)}"`)
          : ""}
        ${cloudEnabled && isAdmin(state, role)
          ? button("刪除專案", "project-delete", `data-id="${esc(project.id)}"`)
          : ""}
      </div></div>

    <dl class="project-facts">
      <div><dt>交付目標</dt><dd>${esc(project.goal || "—")}</dd></div>
      ${project.details ? `<div><dt>詳細說明</dt><dd>${esc(project.details)}</dd></div>` : ""}
    </dl>
    ${canEditProject(project.id) ? `<div class="project-tools">
      ${plan(project.id) ? `<a class="button" href="#outline">${icon("outline")} 從心智圖建立專案架構</a>` : ""}
      ${button("設定倒數","event-edit")}${button(icon("plus")+" 新增工作","new-task","",true)}</div>` : ""}
  </article>`:'<section class="panel empty">目前沒有已授權的專案。</section>';
  return `${heading}
    <div class="project-layout">
      <aside class="panel project-rail">
        <div class="section-head">
          <h2>專案清單</h2>
          <span class="pill">${state.projects.length} 個</span>
        </div>
        <nav aria-label="專案清單">
          ${rail || '<p class="empty">尚無專案。</p>'}
        </nav>
      </aside>

      <div class="stack project-body">
        ${summary}

        ${project ? `
          ${atlasView.mapView(project,regularTasks)}

          ${project.overviewOnly ? "" : wbsTable(project)
            + workTable(project,"簡報與臨時插單",separateTasks,"extra")}

        ` : ""}
      </div>
    </div>`;
}

async function readStructureFile(file) {
  if (!file) return;
  if (file.size > 12582912) throw Error("匯入檔案上限 12 MB。");
  const rows = [];
  function add(title, depth) {
    if (depth > 12 || rows.length >= 150) throw Error("一批最多 150 節點，請將過深的大綱分批匯入。");
    rows.push(
      "  ".repeat(depth) +
        String(title || "未命名")
          .replace(/[\r\n]+/g, " ")
          .trim(),
    );
  }
  if (/\.xmind$/i.test(file.name)) {
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (e) => {
        if (e.name !== "content.json") return false;
        if (e.originalSize > 5000000) throw Error("心智圖內容太大，請分批匯入。");
        return true;
      },
    });
    if (!entries["content.json"]) throw Error("此 XMind 版本請先匯出 OPML。");
    const sheets = JSON.parse(new TextDecoder().decode(entries["content.json"]));
    if (!Array.isArray(sheets) || !sheets[0]?.rootTopic) throw Error("未找到 XMind 主題。");
    const visit = (node, n) => {
      add(node.title, n);
      for (const child of node.children?.attached ?? []) visit(child, n + 1);
    };
    visit(sheets[0].rootTopic, 0);
    if (sheets.length > 1) flash("已讀取第一張工作表，其餘請另行匯入。");
  } else if (/\.opml$/i.test(file.name)) {
    const raw = await file.text();
    if (/<!DOCTYPE/i.test(raw)) throw Error("請提供一般 OPML 檔案。");
    const doc = new DOMParser().parseFromString(raw, "application/xml");
    function visit(node, n) {
      for (const child of node.children)
        if (child.localName === "outline") {
          add(child.getAttribute("text") || child.getAttribute("title"), n);
          visit(child, n + 1);
        }
    }
    if (!doc.querySelector("opml>body")) throw Error("OPML 格式不正確。");
    visit(doc.querySelector("opml>body"), 0);
  } else {
    const text = await file.text();
    let base = 0;
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const heading = line.match(/^(#{1,6})\s+(.+)/);
      if (heading) {
        base = heading[1].length;
        add(heading[2], base - 1);
      } else rows.push("  ".repeat(base) + line);
    }
  }
  const source = rows.join("\n");
  if (!source || source.length > 30000 || rows.length > 150)
    throw Error("大綱需有 1–150 個節點且不超過 3 萬字。");
  return source;
}

function importEditor() {
  const project = projectById(projectId);
  if (!project || !plan(project.id)) throw Error("需要此計畫的排程權限。");
  const draft = outlineDraft();
  const source = draft.source;
  const nodes = parseOutline(source);
  const root =
    nodes[0].branch &&
    nodes.slice(1).every((n) => n.trail.length > 0) &&
    (nodes[0].title === project.title || nodes.some((n) => n.trail.length >= 3));
  const people = Object.entries(assignable(project.id));
  const expected = cloudEnabled ? versions.get(project.team) : (project.atlas?.revision ?? 0);
  const types = [
    ["s", "分項"],
    ["g", "子項"],
    ["t", "工作項"],
    ["?", "待確認"],
    ["x", "略過"],
  ];
  const rows = nodes.map((node, i) => {
    let title = node.title;
    const code = title.match(/^(\d+(?:[-－.]\d+){1,2})[\s.、：:]+/);
    const mark = title.match(/【([^】]+)】/);
    const matches = people.filter(([, name]) => name === mark?.[1]?.trim());
    let type = ["s", "g", "t"][node.trail.length - Number(root)] || "?";
    if (code) type = code[1].split(/[-－.]/).length === 3 ? "t" : "g";
    if (/^分項[一二三四五六七八九十\d]+/.test(title)) type = "s";
    if (root && !i) type = "x";
    if (
      (!root && nodes.every((n) => !n.trail.length) && !code && !title.startsWith("分項")) ||
      /^[^、，,]{1,6}[、，,]/.test(title) ||
      people.some(([, name]) => name === title)
    )
      type = "?";
    if (matches.length === 1) title = title.replace(mark[0], "").trim();
    title = title
      .replace(/^(?:分項[一二三四五六七八九十\d]+|\d+(?:[-－.]\d+){1,2})(?:[\s.、：:]+)/, "")
      .trim();
    return {
      id: uid(),
      type,
      title,
      owner: matches.length === 1 ? matches[0][0] : "",
      result: node.deliverable || "",
      parent: "",
    };
  });
  let year = atlasView.currentYear() || String(Number(dateKey().slice(0, 4)) - 1911);
  const phases = atlasView.phases(project.atlas ?? {});
  const remembered = draft.structure;
  if (remembered?.source === source && remembered.rows?.length) {
    rows.splice(0, rows.length, ...remembered.rows);
    year = remembered.year;
  }
  modal(
    "確認專案架構",
    formBody(
      `<p>匯入至「${esc(project.title)}」。總計畫列請選略過。自動歸屬會依上方最近的父層更新。</p>
 <div class="form-grid"><label>民國年度<input name="importYear" type="number" min="1" max="999" required value="${esc(year)}"></label>
 <input type="hidden" name="phase" value="${esc(remembered?.phase||phases[0][0])}"></div>
 <p>同層同名分項與子項自動合併；重複工作略過。工作展開「指派」可設定主責與交付成果。</p>
 <div id="import-lines"></div><p id="import-note" role="status"></p>
 <details open><summary>建立結果預覽</summary><div id="import-preview"></div></details>`,
      "確認批次建立",
      "import-tree",
    ),
  );
  const form = dialog.querySelector("form");
  const lines = form.querySelector("#import-lines");
  const submit = form.querySelector('[type="submit"]');
  dialog.classList.add("wide-import");
  dialog.addEventListener("close", () => dialog.classList.remove("wide-import"), { once: true });
  function draw() {
    lines.innerHTML = rows
      .map(
        (r, i) => `<div class="import-row" data-index="${i}">
   <select aria-label="層級" data-key="type">${options(types, r.type)}</select>
   <input aria-label="節點名稱" data-key="title" maxlength="80" value="${esc(r.title)}">
   <select aria-label="所屬上層" data-key="parent"></select>
   <div><span draggable="true" title="拖曳調整順序" class="import-grip">⠿</span><button type="button" data-delta="-1" ${i ? "" : "disabled"}>↑</button><button type="button" data-delta="1" ${i === rows.length - 1 ? "disabled" : ""}>↓</button></div>
   ${
     r.type === "t"
       ? `<details><summary>指派 · ${esc(people.find((x) => x[0] === r.owner)?.[1] || "未指派")}</summary>
   <label>主責<select data-key="owner">${options([["", "未指派"], ...people], r.owner)}</select></label>
   <label>交付成果<input data-key="result" maxlength="160" placeholder="預設：工作名稱＋成果" value="${esc(r.result)}"></label></details>`
       : ""
   }</div>`,
      )
      .join("");
    preview();
  }
  function build() {
    const data = structuredClone(project.atlas ?? {});
    data.years ??= {};
    const annual = (data.years[year] ??= { milestone: "", sections: [] });
    const sections = annual.sections;
    const items = [],
      problems = [],
      summary = [];
    let lastS,
      lastG,
      addedS = 0,
      addedG = 0,
      skipped = 0;

    const groups = () => sections.flatMap((s) => (s.groups ?? []).map((g) => ({ s, g })));
    for (const [i, r] of rows.entries()) {
      const select = lines.children[i].querySelector('[data-key="parent"]');
      const candidates =
        r.type === "g"
          ? sections.map((s) => [s.id, s.name])
          : groups().map(({ s, g }) => [g.id, s.name + " / " + g.name]);
      const automatic = r.type === "g" ? lastS : lastG;
      select.disabled = !["g", "t"].includes(r.type);
      select.innerHTML = select.disabled
        ? options([["", r.type === "s" ? project.title : "—"]])
        : options([["", "自動 · " + (automatic?.name || "請選擇")], ...candidates], r.parent);
      if (r.parent && !candidates.some((c) => c[0] === r.parent) && !select.disabled)
        select.innerHTML += '<option selected value="invalid">請重選上層</option>';
      if (r.type === "x") continue;
      const title = r.title.trim();
      if (!title || r.type === "?") {
        problems.push(i + 1);
        if (r.type === "s") lastS = null;
        if (r.type === "s" || r.type === "g") lastG = null;
        continue;
      }
      if (r.type === "s") {
        lastS = sections.find((s) => s.name === title);
        if (!lastS) {
          lastS = { id: r.id, name: title, groups: [], stages: {} };
          sections.push(lastS);
          addedS++;
        }
        lastG = null;
      } else if (r.type === "g") {
        lastS = r.parent ? sections.find((s) => s.id === r.parent) : lastS;
        lastG = null;
        if (!lastS) {
          problems.push(i + 1);
          continue;
        }
        lastS.groups ??= [];
        lastG = lastS.groups.find((g) => g.name === title);
        if (!lastG) {
          lastG = { id: r.id, name: title, items: [] };
          lastS.groups.push(lastG);
          addedG++;
        }
      } else {
        const pair = groups().find(({ g }) => g.id === (r.parent || lastG?.id));
        if (!pair) {
          problems.push(i + 1);
          continue;
        }
        const { s, g } = pair;
        if (g.items.some((i) => (taskById(i.id) || items.find((t) => t.id === i.id))?.title === title)) {
          skipped++;
          continue;
        }
        if (r.owner && !people.some(([id]) => id === r.owner)) {
          problems.push(i + 1);
          continue;
        }
        const task = {
          id: r.id,
          project: project.id,
          title,
          deliverable: r.result.trim() || title + "成果",
          owner: r.owner,
          reviewer: "",
          collaborators: [],
          after: "",
          due: "",
          start: "",
          category: "other",
          urgent: false,
          outlinePath: [project.title, s.name, g.name, title],
        };
        items.push(task);
        g.items.push({ id: r.id, phase: form.elements.phase.value });
      }
    }
    for (const s of sections)
      for (const g of s.groups ?? [])
        for (const link of g.items) {
          const task = items.find((t) => t.id === link.id);
          if (task) summary.push([s.name, g.name, task.title].join(" → "));
        }
    return { data, items, problems, summary, addedS, addedG, skipped };
  }
  function preview() {
    const { problems, summary, addedS, addedG, items, skipped } = build();
    submit.disabled = !!problems.length || !(addedS + addedG + items.length);
    form.querySelector("#import-note").textContent =
      `新增 ${addedS} 分項、${addedG} 子項、${items.length} 工作，略過 ${skipped} 筆同名工作。` +
      (problems.length ? "請確認第 " + problems.join("、") + " 列。" : "");
    form.querySelector("#import-preview").innerHTML = summary.map((t) => `<div>${esc(t)}</div>`).join("");
    draft.structure = { year, source, rows, phase: form.elements.phase.value };
    rememberOutline();
  }
  form.oninput = (e) => {
    const row = e.target.closest("[data-index]");
    if (row) {
      const r = rows[row.dataset.index];
      r[e.target.dataset.key] = e.target.value;
      if (e.target.dataset.key === "type") {
        r.parent = "";
        draw();
        return;
      }
      if (e.target.dataset.key === "owner")
        row.querySelector("summary").textContent = "指派 · " + e.target.selectedOptions[0].textContent;
    }
    if (e.target.name === "importYear") year = e.target.value;
    preview();
  };
  let dragged = null;
  lines.ondragstart = (e) => {
    if (!e.target.matches(".import-grip")) return;
    dragged = Number(e.target.closest("[data-index]").dataset.index);
    e.dataTransfer.setData("text/plain", String(dragged));
  };
  lines.ondragover = (e) => {
    if (dragged !== null) e.preventDefault();
  };
  lines.ondragend = () => {
    dragged = null;
  };
  lines.ondrop = (e) => {
    const dest = e.target.closest("[data-index]");
    if (dragged === null || !dest) return;
    e.preventDefault();
    rows.splice(Number(dest.dataset.index), 0, rows.splice(dragged, 1)[0]);
    dragged = null;
    draw();
  };
  lines.onclick = (e) => {
    const step = Number(e.target.dataset.delta);
    if (!step) return;
    const i = Number(e.target.closest("[data-index]").dataset.index);
    rows.splice(i + step, 0, rows.splice(i, 1)[0]);
    draw();
  };
  form.saveTree = async () => {
    const { data, items, problems, addedS, addedG } = build();
    if (problems.length || !(addedS + addedG + items.length) || !plan(project.id))
      throw Error("請確認權限與階層。");
    saveNumbers(project, data, orderedWork(project).concat(items));
    if (cloudEnabled)
      await cloudWrite(project.team, "structure", { project: project.id, items, atlas: data }, expected);
    else {
      const stored = JSON.parse(localStorage.getItem(key) || "null");
      if ((stored?.projects.find((p) => p.id === project.id)?.atlas?.revision ?? 0) !== expected)
        throw Error("版本已更新，請重新整理。");
      const next = structuredClone(state);
      data.revision = expected + 1;
      next.projects.find((p) => p.id === project.id).atlas = data;
      for (const t of items) {
        next.tasks.push({ ...t, phase: "ready", links: [] });
        next.events.push({
          id: uid(),
          task: t.id,
          actor: role,
          type: "created",
          at: Date.now(),
          detail: t.deliverable,
        });
        if (t.owner) notice(next, [t.owner], t.id, "新增工作：" + t.title, Date.now());
      }
      save(next);
    }
    delete outlineDrafts[project.id];
    rememberOutline();
    atlasView.focus(projectById(project.id), null, { year });
    location.hash = "project";
  };
  draw();
}
function outlinePage() {
  const draft = outlineDraft();
  const project = projectById(projectId);
  const heading = `<div class="page-title outline-title"><div><h1>從心智圖建立專案架構</h1><p>匯入至「${esc(project.title)}」</p></div><a class="button" href="#project">返回專案流程</a></div>`;
  if (!draft.preview) {
    const screenshot = screenshotOf(projectId);
    const imageMode = draft.mode === "image";
    const data = screenshot?.result;
    const busy = screenshot?.running;
    const toggle = `<div class="outline-input-picker" aria-label="匯入方式">
      <button type="button" class="button" data-command="outline-mode" data-id="text" aria-pressed="${!imageMode}">貼上文字</button>
      <button type="button" class="button" data-command="outline-mode" data-id="image" aria-pressed="${imageMode}">上傳截圖</button>
    </div>`;
    const editor = `<section class="panel outline-source-panel">
      <label>匯入 XMind、OPML、Markdown 或文字（XMind 僅第一張工作表）
      <input type="file" id="outline-structured" accept=".xmind,.opml,.md,.txt" ${busy?"disabled":""}></label>
      ${button("載入四層範例","structure-example",busy?"disabled":"")}
      <div class="section-head"><h2>${imageMode ? "核對辨識大綱" : "貼上心智圖大綱"}</h2>${imageMode ? "" : button("載入新制圖範例","outline-example")}</div>
      ${data && imageMode ? `<p class="outline-ocr-result" role="status">${data.flat ? "已擷取文字，請依原圖補上階層。" : "已整理大綱，請依原圖核對節點名稱和層級。"} ${data.unreadable ? `有 ${data.unreadable} 個節點無法讀出文字。` : ""}${data.ignored ? ` 已排除最右欄 ${data.ignored} 個節點。` : ""}</p>` : ""}
      <label class="outline-field" for="outline-source"><span>文字大綱</span><textarea id="outline-source" rows="12" maxlength="30000" spellcheck="false" placeholder="${imageMode ? "辨識結果會填入這裡，你可以直接修正" : "將心智圖的文字大綱貼在這裡"}" ${busy ? "readonly" : ""}>${esc(draft.source)}</textarea></label>
      <p class="muted">一行一個節點，用空格或 Tab 保留階層。若已有交付成果，可寫成「工作名稱｜交付成果」。</p>
      ${!imageMode ? '<p id="outline-error" class="form-error" role="alert" tabindex="-1" hidden></p>' : ""}
      <div class="outline-actions">${button("預覽分項、子項與工作","structure-preview",busy?"disabled":"",true)}${button("僅建立工作草稿","outline-parse",busy?"disabled":"")}</div>
    </section>`;
    const upload = `<section class="panel screenshot-panel">
      <div class="section-head"><h2>心智圖截圖</h2></div>
      <label class="outline-field" for="outline-image">選擇截圖
        <input id="outline-image" type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" ${busy ? "disabled" : ""}>
      </label>
      <p class="muted">PNG、JPEG 或 WebP，上限 12 MB。辨識在此瀏覽器進行。</p>
      ${screenshot?.url ? `<figure class="outline-figure"><a href="${screenshot.url}" target="_blank" rel="noopener noreferrer" aria-label="另開原圖查看"><img src="${screenshot.url}" alt="心智圖原圖預覽"></a><figcaption>${esc(screenshot.name)} · 點圖可放大</figcaption></figure>` : ""}
      <label class="screenshot-check"><input id="outline-ignore-last" type="checkbox" ${draft.omitLast ? "checked" : ""} ${busy ? "disabled" : ""}> 排除最右欄（例如協作人員）</label>
      <p id="screenshot-progress" class="muted" aria-live="polite">${esc(screenshot?.progress)}</p>
      <p class="form-error" role="alert" ${screenshot?.error ? "" : "hidden"}>${esc(screenshot?.error)}</p>
      <p id="outline-error" class="form-error" role="alert" tabindex="-1" hidden></p>
      <div class="outline-actions">${button("辨識並填入大綱","outline-recognize",!screenshot || busy ? "disabled" : "",true)}</div>
    </section>`;
    return `${heading}${toggle}${imageMode ? `<div class="outline-image-layout">${upload}${editor}</div>` : editor}`;
  }
  const entries = draft.entries;
  const selected = entries.filter(entry => entry.selected);
  const existing = state.tasks.filter(task => task.project === projectId);
  const existingMap = new Map(existing.map(task => [task.id,task]));
  const roleOptions = (current = "") => Object.entries(assignable(projectId)).map(([id,name]) =>
    `<option value="${id}" ${current === id ? "selected" : ""}>${esc(name)}</option>`).join("");
  const ready = selected.filter(entry => !entry.after || existingMap.get(entry.after)?.phase === "done").length;
  const nodeTree = entries.map(entry => `<li class="outline-node ${entry.branch ? "outline-branch" : ""}" style="--depth:${Math.min(entry.trail.length,6)}"><label>
    <input type="checkbox" data-outline-select="${entry.id}" ${entry.selected ? "checked" : ""}>
    <span>${esc(entry.heading)}${entry.branch ? ' <small>分支</small>' : ""}</span></label></li>`).join("");
  const rows = selected.map(entry => {
    const newOptions = selected.filter(candidate => candidate.id !== entry.id).map(candidate => `<option value="${candidate.id}" ${candidate.id === entry.after ? "selected" : ""}>${esc(candidate.title || candidate.heading)}</option>`).join("");
    const currentOptions = existing.map(task => `<option value="${task.id}" ${task.id === entry.after ? "selected" : ""}>${esc(task.title)}</option>`).join("");
    const missing = entry.after && !existingMap.has(entry.after) && !selected.some(candidate => candidate.id === entry.after);
    const afterOptions = (missing ? `<option value="${esc(entry.after)}" selected>原前置工作未勾選，請重新選擇</option>` : "")+
      (newOptions ? `<optgroup label="本次匯入">${newOptions}</optgroup>` : "")+
      (currentOptions ? `<optgroup label="專案現有工作">${currentOptions}</optgroup>` : "");
    return `<article class="outline-job" aria-label="${esc(entry.heading)}">
      <div class="outline-job-head"><div><small>${esc(entry.trail.join(" / ") || project.title)}</small><h3>${esc(entry.heading)}</h3></div><span class="pill ${!entry.after || existingMap.get(entry.after)?.phase === "done" ? "ready" : "waiting"}" data-outline-status="${entry.id}">${!entry.after || existingMap.get(entry.after)?.phase === "done" ? "可立即開始" : "等待前置"}</span></div>
      <div class="outline-fields" data-outline-row="${entry.id}">
        <label class="outline-field outline-wide">工作名稱<input data-outline-field="title" value="${esc(entry.title)}" maxlength="80"></label>
        <label class="outline-field outline-wide">交付成果<input data-outline-field="deliverable" value="${esc(entry.deliverable)}" maxlength="160" placeholder="例如：確認版設備尺寸表"></label>
        <label class="outline-field">主責<select data-outline-field="owner">${roleOptions(entry.owner)}</select></label>
        <label class="outline-field">審查人<select data-outline-field="reviewer">${roleOptions(entry.reviewer)}</select></label>
        <label class="outline-field">前置工作<select data-outline-field="after"><option value="">可立即開始</option>${afterOptions}</select></label>
        <label class="outline-field">期限（選填）<input type="date" data-outline-field="due" value="${esc(entry.due)}"></label>
      </div>
    </article>`;
  }).join("");
  return `${heading}<div class="outline-layout"><section class="panel outline-tree">
    <div class="section-head"><h2>原始大綱</h2><button type="button" class="text-button" data-command="outline-edit">編輯大綱</button></div>
    <p class="muted">預選末端節點，也可勾選要獨立交付的分支。</p><ul>${nodeTree}</ul>
  </section><section class="panel outline-review">
    <div class="section-head"><h2>工作草稿</h2><span class="pill">${selected.length} 項</span></div>
    <p class="muted">有先後順序的工作，請指定前置工作。啟動時只通知可立即開始的主責。</p>
    ${selected.length > 1 ? `<div class="outline-batch"><label class="outline-field">批次主責<select id="outline-batch-owner">${roleOptions("engineer")}</select></label><label class="outline-field">批次審查人<select id="outline-batch-reviewer">${roleOptions("reviewer")}</select></label>${button("套用到勾選項目","outline-assign")}</div>` : ""}
    ${rows || '<p class="empty">先從原始大綱勾選要建立的工作。</p>'}
    <p id="outline-error" class="form-error" role="alert" tabindex="-1" hidden></p>
    <div class="outline-actions"><span class="muted" id="outline-summary" aria-live="polite">${ready} 項可開始，${selected.length-ready} 項等待前置</span>${button("建立並啟動工作","outline-start",selected.length ? "" : "disabled",true)}</div>
  </section></div>`;
}

function outlineError(error) {
  const target = $("#outline-error");
  target.textContent = error.name === "QuotaExceededError" ? "瀏覽器儲存空間不足，這批工作尚未建立。" : error.message;
  target.hidden = false;
  target.focus();
}

function refreshOutlineReadiness(draft) {
  const entries = draft.entries.filter(entry => entry.selected);
  let ready = 0;
  for (const entry of entries) {
    const canStart = !entry.after || taskById(entry.after)?.phase === "done";
    if (canStart) ready++;
    const badge = $(`[data-outline-status="${entry.id}"]`);
    badge.textContent = canStart ? "可立即開始" : "等待前置";
    badge.className = `pill ${canStart ? "ready" : "waiting"}`;
  }
  $("#outline-summary").textContent = `${ready} 項可開始，${entries.length-ready} 項等待前置`;
}


let libraryFilter = {};
function workLabel(task){
 return [branchFor(task).path,task.title].filter(Boolean).join(" / ");
}
function branchFor(task) {
  const project = projectById(task?.project);
  if (!project || project.overviewOnly || task.urgent || task.category==="presentation") return {};
  for (const [year, annual] of Object.entries(project.atlas?.years ?? {})) {
    for (const section of annual.sections ?? []) {
      for (const group of section.groups ?? []) {
        const item = group.items?.find((entry) => entry.id === task.id);
        if (item)
          return {
            year,
            section: section.id,
            group: group.id,
            stage: item.phase,check:item.check,checkIds:item.checkIds,
            path: `${year} 年 / ${section.name} / ${group.name}`,
          };
      }
    }
  }
  return {};
}
function jump(label, command, id = "", project = "") {
  return `<button type="button" class="text-button" data-command="hub-${command}" data-id="${esc(id)}" data-project="${esc(project)}">${esc(label)}</button>`;
}
function related(task) {
  if (task.overviewOnly) return "";
  const logs = state.workLogs.filter((record) => record.task === task.id);
  return `<div class="hub-links">${calendarOnly(task)?"":jump("專案流程", "project", task.id)+jump("圖鑑", "atlas", task.id)}
    ${task.start || task.due ? jump("行事曆", "calendar", task.id) : "尚未排程"}${calendarOnly(task)?"":jump("甘特圖", "gantt", task.id)}
    ${jump("工作紀錄 " + logs.length, "worklogs", task.id)}${jump("成果文件", "files", task.id)}</div>`;
}
function logTree() {
  const groups = new Map();
  for (const task of state.tasks) {
    const p = projectById(task.project);
    if (!p || p.overviewOnly || (logFilter.project && p.id !== logFilter.project)) continue;
    const path =
      calendarOnly(task) ? "行事曆工作" : branchFor(task).path || (task.urgent || task.category === "presentation" ? "臨時工作與簡報" : "待歸類");
    const heading = p.title + " / " + path;
    const key = JSON.stringify([p.id, path]);
    if (!groups.has(key)) groups.set(key, {heading, tasks: []});
    groups.get(key).tasks.push(task);
  }
  return `<aside class="panel hub-tree"><h2>依工作查看</h2>
    ${jump("全部紀錄", "scope")}${jump("未綁定工作的紀錄", "scope", "~")}
    ${[...groups.values()]
      .map(
        ({
          heading: path,
          tasks,
        }) => `<details ${groups.size <= 3 || tasks.some((t) => t.id === logFilter.task) ? "open" : ""}>
    <summary>${esc(path)}</summary>${tasks.map((t) => `<div class="${logFilter.task === t.id ? "hub-active" : ""}">${jump(t.title, "scope", t.id)}</div>`).join("")}</details>`,
      )
      .join("")}</aside>`;
}
function logDefaults(task) {
  return {
    date: dateKey(),
    title: task?.title?.slice(0, 100),
    section: branchFor(task).path?.slice(0, 160),
    location: task?.place?.slice(0, 160),
  };
}
function priorLog(taskId) {
  return (
    taskId &&
    state.workLogs
      .filter((r) => r.task === taskId && r.next)
      .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt)[0]
  );
}
function carryButton(taskId) {
  const r = priorLog(taskId);
  return r ? jump("帶入 " + r.date + " 的下一步", "carry", r.id) : "";
}
function logActions(record, task) {
  return `<div class="hub-links">${task ? jump("工作詳情", "detail", task.id) : ""}
    ${canEditProject(record.project)?button("★ 收錄至專案圖鑑","collect-moment",`data-id="${esc(record.id)}"`):""}
    ${canEditProject(record.project)?button("連結 KPI 佐證","log-evidence",`data-id="${esc(record.id)}"`):""}
    ${jump("查看圖鑑", "atlas", task?.id, record.project)}
    ${jump("成果文件", "files", task?.id, record.project)}
    ${task && record.problem && actions(task, state, role).includes("block") ? jump("提出協助需求", "help", record.id) : ""}
    ${record.next && canEditProject(record.project) ? jump("下一步建立工作", "follow", record.id) : ""}</div>`;
}
function fileIndex() {
  const rows = [];
  for (const project of state.projects) {
    if (project.overviewOnly) continue;
    const add = (kind, data) => rows.push({ kind, project, ...data });
    const atlas = project.atlas ?? {};
    const latest=new Map((atlas.documents??[]).map(d=>[d.series||d.id,d.id]));
    for (const d of atlas.documents ?? []) {
      const current=latest.get(d.series||d.id)===d.id;
      add("計畫與工作文件", {
        name: d.name,
        version: d.version,
        task: d.task,
        doc: d.id,
        url: d.url,
        actor: d.actor,
        at: d.at,
        series: d.series || d.id,
        file: d.file,
        current,
        info:[current?"最新版":"歷史版本",d.year&&d.scope!=="project"?d.year+" 年":"",d.summary].filter(Boolean).join(" · "),
      });
    }
    for (const [year, annual] of Object.entries(atlas.years ?? {})) {
      for (const section of annual.sections ?? []) {
        for (const [stage, data] of Object.entries(section.stages ?? {})) {
          for (const point of data.checks ?? []) {
            for (const f of point.files ?? []) {
              if (f.url)
                add("查核佐證", {
                  name: f.name || point.target,
                  url: f.url,
                  version: f.state,
                  info: year + " 年 · " + section.name + " · " + point.target,
                  task: logById(point.record)?.task,
                  focus: { year, section: section.id, stage, check: point.id },
                });
            }
          }
        }
      }
    }
    for (const t of state.tasks.filter((t) => t.project === project.id)) {
      const links = t.links ?? [];
      links.forEach((link, i) =>
        add("送審成果", {
          ...link,
          task: t.id,
          name: t.deliverable || t.title,
          version: "v" + (i + 1),
          info:
            i < links.length - 1
              ? "歷史版本"
              : { done: "已核可", review: "待審查", revision: "退回修改" }[t.phase] || "已送出",
        }),
      );
    }
    for (const r of state.workLogs.filter((r) => r.project === project.id)) {
      for (const file of r.media ?? [])
        add("紀錄附件", {
          name: file.name,
          record: r.id,
          file,
          actor: r.author,
          task: r.task,
          at: r.updatedAt,
          info: r.date + " · " + r.title,
        });
    }
  }
  return rows.sort((a, b) => (b.at || 0) - (a.at || 0));
}
function safeLink(url) {
  try {
    return evidenceUrl(url);
  } catch {
    return "";
  }
}
function fileCard(row, index) {
  const t = taskById(row.task);
  const url = safeLink(row.url);
  const label = row.file ? row.file.name : row.name;
  const open = url
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">開啟連結 ↗</a>`
    : row.file
      ? jump("下載", "download", index)
      : "連結無效";
  return `<article class="hub-file">
    <div><small>${esc(row.kind)} · ${esc(row.project.title)} ${t ? " / " + esc(workLabel(t)) : ""}</small>
    <h3>${esc(row.name)} ${row.version ? `<span class="pill">${esc(row.version)}</span>` : ""}</h3>
    <small>${esc([row.info, label !== row.name ? label : "", row.at ? formatTime(row.at) : ""].filter(Boolean).join(" · "))} ${row.actor ? memberName(row.actor) : ""}</small></div>
    <div class="hub-links">${open}
    ${t ? jump("工作與審查", "detail", t.id) : ""}
    ${row.record ? jump("原始紀錄", "record", row.record) : jump("圖鑑", "source", index)}
    ${row.doc ? jump("版本紀錄", "versions", index) : ""}
    ${row.doc && canEditProject(row.project.id) ? (row.current?jump("新增版本","version",index):jump("還原為新版","restore",index)) : ""}</div></article>`;
}
let displayedFiles = [];
function logPage() {
  const f = libraryFilter;
  const task = taskById(f.task);
  const projects = state.projects.filter((p) => !p.overviewOnly);
  const kinds = ["計畫與工作文件", "送審成果", "查核佐證", "紀錄附件"];
  const rows = fileIndex().filter(
    (row) =>
      (!f.project || row.project.id === f.project) &&
      (!f.task || row.task === f.task) &&
      (!f.mine || row.actor === role) &&
      (!f.kind || row.kind === f.kind) &&
      (!f.series || row.series === f.series) &&
      [
        row.name,
        row.file?.name,
        row.info,
        row.version,
        row.project.title,
        taskById(row.task)?.title,
        state.members[row.actor]?.name,
        row.url,
      ]
        .join(" ")
        .toLowerCase()
        .includes((f.query || "").toLowerCase()),
  );
  displayedFiles = rows;
  const events = sorted(
    state.events.filter(
      (e) =>
        (!f.mine || e.actor === role) &&
        (!f.project || taskById(e.task)?.project === f.project) &&
        (!f.task || e.task === f.task),
    ),
  );
  const writable = projects.filter((p) => canEditProject(p.id));
  const upload =
    f.history || f.series ? null : f.project ? writable.find((p) => p.id === f.project) : writable[0];
  return `<div class="page-title"><div><h1>成果文件庫</h1><p>${esc(task?.title || "計畫文件、送審版本、查核佐證與現場附件")}</p></div>
    ${upload ? button("＋ 新增文件", "hub-upload", `data-project="${esc(upload.id)}"`, true) : ""}</div>
    <div class="hub-links">${jump("文件 " + rows.length, "list")}${jump("交付與審查歷程 " + events.length, "history")}
    ${jump("清除篩選", "reset")}${f.series ? " · 版本紀錄" : ""}${f.mine ? (f.history ? " · 我的操作" : " · 我的上傳") : ""}</div>
    <form class="panel hub-filters" id="library-form">
    <label>專案<select name="project"><option value="">全部專案</option>${options(
      projects.map((p) => [p.id, p.title]),
      f.project,
    )}</select></label>
    ${
      f.history
        ? ""
        : `<label>來源<select name="kind"><option value="">全部來源</option>${options(
            kinds.map((k) => [k, k]),
            f.kind,
          )}</select></label>
    <label>關鍵字<input name="query" value="${esc(f.query)}" placeholder="檔名、工作、上傳人"></label>`
    }
    <button class="button" type="submit">篩選</button></form>
    <section class="panel">${f.history ? events.map(eventRow).join("") || "尚無歷程。" : rows.map(fileCard).join("") || "沒有符合的文件。"}</section>`;
}
document.addEventListener("submit", (event) => {
  if (event.target.id !== "library-form") return;
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.target));
  if (values.project !== libraryFilter.project) {
    delete libraryFilter.task;
    delete libraryFilter.series;
  }
  Object.assign(libraryFilter, values);
  render();
});
function goTo(pageName) {
  if (dialog.open) dialog.close();
  if (location.hash === "#" + pageName) render();
  else location.hash = pageName;
}
async function hubAction({ command, id, project }) {
  const action = command.slice(4);
  const row = displayedFiles[Number(id)];
  const task = taskById(id);
  const p = projectById(task?.project || project);
  const record = logById(id);
  switch (action) {
    case "download": {
      if (row.doc) return atlasView.download(row.doc, false, row.project.id);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await fetchAttachment(row.file));
      a.download = row.file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      return;
    }
    case "restore":
      return atlasView.addDocument(row.project,taskById(row.task),row.doc,true);
    case "version":
      return atlasView.addDocument(row.project, taskById(row.task), row.doc);
    case "upload":
      if (
        !libraryFilter.project &&
        state.projects.filter((item) => canEditProject(item.id) && !item.overviewOnly).length > 1
      ) {
        return modal(
          "選擇文件所屬專案",
          state.projects
            .filter((item) => !item.overviewOnly && canEditProject(item.id))
            .map((item) => button(esc(item.title), "hub-upload-to", `data-project="${esc(item.id)}"`))
            .join(" "),
        );
      }
      return atlasView.addDocument(p, taskById(libraryFilter.task));
    case "upload-to":
      return atlasView.addDocument(p);
    case "source":
      atlasView.focus(row.project, taskById(row.task), row.focus);
      return goTo("atlas");
    case "record":
      logFilter = { project: record.project, record: id };
      return goTo("worklogs");
    case "detail":
      return details(task);
    case "scope":
      logFilter.task = id;
      delete logFilter.record;
      return render();
    case "mine":
      libraryFilter = { mine: true };
      return goTo("log");
    case "mylogs":
      logFilter = { author: role };
      return goTo("worklogs");
    case "versions":
      libraryFilter = { project: row.project.id, series: row.series };
      return render();
    case "history":
    case "list":
      libraryFilter =
        page() === "log" ? { ...libraryFilter, history: action === "history" } : { history: true };
      return goTo("log");
    case "reset":
      libraryFilter = {};
      return render();
    case "files":
      libraryFilter = { project: p.id, task: task?.id };
      return goTo("log");
    case "worklogs":
      logFilter = { project: p.id, task: task?.id };
      return goTo("worklogs");
    case "project":
    case "atlas":
      projectId = p.id;
      atlasView.focus(p, task);
      return goTo(action);
    case "calendar":
    case "gantt":
      scheduleFilter = { project: p.id, owner: "", urgent: false, kind: "task" };
      scheduleMonth = (task.start || task.due || dateKey()).slice(0, 7);
      calendarSelectedTaskId = id;
      return goTo(action);
    case "carry": {
      const field = dialog.querySelector('[name="activity"]');
      const combined = [field.value, record.next].filter(Boolean).join("\n");
      if (combined.length > field.maxLength) throw new Error("內容超過欄位長度，請先精簡工作內容。");
      field.value = combined;
      return;
    }
    case "help":
      if (!actions(taskById(record.task), state, role).includes("block")) return flash("工作狀態已更新。");
      actionDialog(taskById(record.task), "block");
      dialog.querySelector('[name="value"]').value = record.problem.slice(0, 500);
      return;
    case "follow": {
      if (!canEditProject(record.project)) return flash("目前無權新增工作。");
      projectId = record.project;
      const branch = branchFor(taskById(record.task));
      newTask({ branch: branch.group ? { ...branch, phase: branch.stage } : undefined });
      const title = dialog.querySelector('[name="title"]');
      if (title) title.value = record.next.slice(0, title.maxLength > 0 ? title.maxLength : 100);
      return;
    }
  }
}

function notifications() {
  const entries = sorted(state.notices.filter(notice => notice.role === role));
  return `<div class="page-title"><div><h1>站內通知</h1><p>${memberName(role)}的交接通知</p></div>${entries.some(entry => !entry.read) ? button("全部標為已讀","read-all") : ""}</div>
  <section class="panel">${entries.map(entry => `<article class="event ${entry.read ? "" : "unread"}"><strong>${esc(entry.message)}</strong><small>${formatTime(entry.at)}</small><button type="button" class="text-button" data-command="notice" data-id="${entry.id}">查看工作</button></article>`).join("") || '<p class="empty">目前沒有通知。</p>'}</section>`;
}

function render() {
  const current=page();
  displayedFiles=[];
  for (const url of mediaUrls.values()) URL.revokeObjectURL(url);
  mediaUrls.clear();
  $("#role-controls").innerHTML=cloudEnabled? `<span class="session-label">${role?memberName(role):"正式會員"}</span>
    ${signedIn?button("重新整理","cloud-refresh")+button("登出","cloud-logout"):button("Google 登入","cloud-login","",true)}`:
    `<label class="role">示範身分 <select id="role" aria-label="示範身分">${Object.entries(localState.members).map(([id,p])=>`<option value="${esc(id)}" ${id===role?"selected":""}>${esc(p.name==="主管"&&p.access==="manager"?"第一級主管":p.name)}</option>`).join("")}</select></label>`;
  if (cloudEnabled && state.members[role]?.active) $("#role-controls").insertAdjacentHTML("beforeend",'<a class="text-button" href="#profile">我的資料</a>');
  const nav=["inbox",...(seesOverview(state,role)?["manager"]:[]),"atlas","project","calendar","gantt","workload","finance","worklogs","log","profile",...(membersPageAllowed(state.members[role])?["members"]:[])];
  $("#navigation").innerHTML = nav.map(name => `<a class="nav-link" href="#${name}" ${current === name || (name === "project" && current === "outline") ? 'aria-current="page"' : ""}>${icon(name === "worklogs" || name === "atlas" ? "log" : name === "profile" ? "members" : name)}${pages[name]}</a>`).join("");
  const unread = state.notices.filter(notice => notice.role === role && !notice.read).length;
  $("#bell").innerHTML = icon("bell")+(unread ? `<b>${unread}</b>` : "");
  $("#bell").setAttribute("aria-label",unread ? `站內通知，${unread} 則未讀` : "站內通知");
  $("#crumb").textContent=pages[current];
  $("#mode-label").textContent=cloudEnabled?"Supabase 工作區":"示範工作區";
  if (cloudEnabled && signedIn && state.signupProfile) {
    $("#crumb").textContent = "填寫基本資料";
    renderSignupName($("#main"), {
      profile: state.signupProfile,
      rpc,
      reload: loadAccount,
      esc
    });
    return;
  }
  if (cloudEnabled && (!role || !state.members[role]?.active)) {
    $("#main").innerHTML=`<section class="panel"><h1>會員登入</h1><p>${esc(state.signupProfileError || authMessage)}</p></section>`;
    return;
  }
  const views={workload:()=>resources.page("workload"),finance:()=>resources.page("finance"),inbox,manager:managerPage,project:projectPage,atlas:atlasView.view,outline:outlinePage,log:logPage,notifications,profile: profilePage,
    calendar:()=>schedulePage("calendar"),gantt:()=>schedulePage("gantt"),worklogs:workLogPage,members:membersPage};
  const collapsed=new Set([...document.querySelectorAll(".wbs-part:not([open])")].filter(el=>el.closest(".wbs-root").dataset.project===projectId).map(el=>el.dataset.node));
  const openGroups = new Map(Array.from(document.querySelectorAll("details.flow-table"))
    .filter(panel => panel.dataset.project === projectId)
    .map(panel => [panel.dataset.flowGroup, panel.open]));
  $("#main").innerHTML=views[current]();
  for(const part of document.querySelectorAll(".wbs-part"))if(collapsed.has(part.dataset.node))part.open=false;
  for (const panel of document.querySelectorAll("details.flow-table")) {
    if (openGroups.has(panel.dataset.flowGroup)) panel.open = openGroups.get(panel.dataset.flowGroup);
  }
  if(current==="workload"||current==="finance") void resources.mount();
  if (current==="project") {
    atlasView.mountMap();
    const p=projectById(projectId);
    const container=$("[data-plan-budget]");
    if(container && p && !p.overviewOnly && canViewFunding(p,state.members[role]) && (container.dataset.planBudget==="on" || $("[data-budget-chart]")))
      void allocationView.mount(p,atlasView.currentYear(),container);
    if(scrollAudit){
      const target=[...document.querySelectorAll("[data-milestone]")].find(el=>el.dataset.milestone===scrollAudit);
      (target||$(".project-body .audit"))?.scrollIntoView({block:"center"});
      scrollAudit=false;
    }
  }
  if (current==="worklogs") {
    const first=$("#main .log-card [data-command='log-media']");
    if(first) void previewMedia(first.dataset.id,first.dataset.action);
  }
  if (current==="atlas") void atlasView.hydrate($("#main"),mediaUrls);
}

function modal(title,content) {
  $("#dialog-content").innerHTML = `<div class="modal"><div class="section-head"><h2 id="dialog-title">${esc(title)}</h2><button class="icon-button" type="button" data-command="close" aria-label="關閉">${icon("close")}</button></div>${content}</div>`;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector("[autofocus],input,textarea,button")?.focus();
}

function details(task) {
  if(!task) return flash("目前找不到這筆工作。");
  if(task.overviewOnly) return modal(task.title,`<p>${badge(task)} · 僅供概覽</p>`);
  modalTaskId = task.id;
  const predecessor = taskById(task.after);
  const latest = task.links?.at(-1);
  const decisions = state.decisions.filter(item => item.task === task.id);
  const pending = decisions.some(item => item.state === "pending");
  const canRequest = role === task.owner && task.phase !== "done" && !pending;
  const calendarShare = page() === "calendar" && (task.start || task.due);
  modal(task.title,`<div class="detail"><div>${badge(task)} · ${esc(projectById(task.project).title)}</div><p><b>交付物</b>　${esc(task.deliverable)}</p><p><b>主責</b>　${memberName(task.owner)}　<b>審查</b>　${memberName(task.reviewer)}</p>
  ${task.outlinePath?.length ? `<p><b>心智圖來源</b>　${esc(task.outlinePath.join(" / "))}</p>` : ""}
  ${task.start ? `<p><b>開始</b>　${esc(task.start)}</p>` : ""}
  ${task.due ? `<p><b>期限</b>　${esc(task.due)}</p>` : ""}
  ${calendarShare ? `<div class="modal-actions">
    ${button("分享到 LINE 群組", "line-calendar-share", `data-id="${esc(task.id)}"`)}
    ${button("複製活動資訊", "line-calendar-copy", `data-id="${esc(task.id)}"`)}
    <p class="muted" data-calendar-share-status role="status"></p>
  </div>` : ""}
  ${task.urgent ? `<p><b>臨時工作</b>　${esc(task.category==="other" && task.categoryOther ? task.categoryOther : (categories[task.category]??"其他"))}</p>` : ""}
  ${task.collaborators?.length ? `<p><b>協作</b>　${task.collaborators.map(memberName).join("、")}</p>` : ""}
  ${predecessor ? `<p><b>前置工作</b>　${esc(predecessor.title)}　${badge(predecessor)}</p>` : ""}
  ${task.problem && task.phase === "blocked" ? `<p><b>卡關說明</b>　${esc(task.problem)}</p>` : ""}
  ${task.resolution && task.phase !== "blocked" ? `<p><b>處理回覆</b>　${esc(task.resolution)}</p>` : ""}
  ${task.revision && task.phase === "revision" ? `<p><b>修改意見</b>　${esc(task.revision)}</p>` : ""}
  ${related(task)}
  <details><summary>交付與審查歷程</summary>${sorted(state.events.filter(e=>e.task===task.id)).map(eventRow).join("")||"尚無紀錄"}</details>
  ${latest ? `<div><b>交付版本</b>${task.links.map((link,index) => `<div><a href="${esc(safeLink(link.url)||"#")}" target="_blank" rel="noopener noreferrer">開啟第 ${index+1} 版成果</a> <small>${formatTime(link.at)}</small></div>`).join("")}</div>` : ""}
  ${task.phase === "blocked" && task.coordination ? `<p><b>協調安排</b>　${memberName(task.coordination.assignee)} · ${esc(task.coordination.due)} 前回覆${task.coordination.note ? " · "+esc(task.coordination.note) : ""}</p>` : ""}
  ${decisions.length ? `<div class="detail-decisions"><b>主管決策</b>${[...decisions].reverse().map(item => `<article><strong>${esc(item.question)}</strong><p>${item.state === "pending" ? "待確認 · "+esc(item.due) : decisionOutcomes[item.outcome]+" · "+esc(item.result)}</p></article>`).join("")}</div>` : ""}
  <div class="modal-actions">${canWriteLog(task.project)?button("新增關聯紀錄","log-new",`data-id="${task.id}"`):""}${plan(task.project) ? button("編輯排程","schedule-edit",`data-id="${task.id}"`) : ""}${canRequest ? button("請主管決策","manage",`data-id="${task.id}" data-action="request"`) : ""}${actions(task,state,role).map((action,index) => button(actionText[action],"action",`data-id="${task.id}" data-action="${action}"`,index === 0)).join("")}</div></div>`);
}

function formBody(fields,submit,kind) {
  return `<form data-kind="${kind}">${fields}<p class="form-error" role="alert" hidden></p><div class="modal-actions">${button("取消","close")}<button class="button primary" type="submit">${submit}</button></div></form>`;
}

function actionDialog(task,action) {
  if (!actions(task,state,role).includes(action)) return;
  modalTaskId = task.id;
  const sampleLink = new URL("./sample-drawing.txt",location.href).href;
  const fields = {
    submit:`<label>成果連結<input type="url" name="value" placeholder="https://…" required maxlength="2048" autofocus></label><p class="muted">送出後會通知 ${memberName(task.reviewer)} 審查。</p><button class="text-button" type="button" data-command="sample" data-link="${esc(sampleLink)}">填入示範成果連結</button>`,
    approve:"<p>確認核可這次交付？已就緒的後續工作會自動通知接手人。</p>",
    revise:'<label>修改意見<textarea name="value" required maxlength="500" rows="3" autofocus></textarea></label>',
    block:'<label>需要什麼協助<textarea name="value" required maxlength="500" rows="3" autofocus></textarea></label>',
    resolve:'<label>處理回覆<textarea name="value" required maxlength="500" rows="3" autofocus></textarea></label>'
  };
  modal(actionText[action],formBody(`<p class="muted">${esc(task.title)}</p>${fields[action]}<input type="hidden" name="action" value="${action}">`,"確認送出","action"));
}


function managerDialog(id,action) {
  const decision = state.decisions.find(item => item.id === id);
  const task = taskById(decision?.task ?? id);
  if (!task) return;
  const date = dateKey();
  const dueField = (label,value = date) => `<label>${label}<input type="date" name="due" min="${date}" value="${esc(value)}" required></label>`;
  const hidden = `<input type="hidden" name="action" value="${action}"><input type="hidden" name="id" value="${id}">`;
  let title,fields,submit;
  switch(action) {
    case "request":
      title = "請主管決策";
      submit = "送出決策";
      fields = `<label>需要主管決定什麼？<textarea name="question" rows="2" required maxlength="180" autofocus></textarea></label>
        <label>你的建議<textarea name="proposal" rows="2" required maxlength="320"></textarea></label>
        <label>若未決定會影響什麼？<textarea name="impact" rows="2" required maxlength="320"></textarea></label>${dueField("決策期限")}`;
      break;
    case "coordinate": {
      const current = task.coordination;
      title = current ? "調整協調安排" : "安排協調";
      submit = "確認安排";
      fields = `<p>${esc(task.problem)}</p><label>協調人<select name="assignee">${Object.entries(assignable(task.project)).map(([person,name]) => `<option value="${person}" ${person === (current?.assignee ?? "lead") ? "selected" : ""}>${esc(name)}</option>`).join("")}</select></label>
        ${dueField("回覆期限",current?.due && current.due >= date ? current.due : date)}
        <label>協調重點（選填）<textarea name="note" rows="2" maxlength="320">${esc(current?.note)}</textarea></label>`;
      break;
    }
    case "adopt":
      title = "採用建議";
      submit = "確認採用";
      fields = `<p>${esc(decision?.proposal)}</p><p class="muted">送出後，原工作會保留決定並通知承辦。</p>`;
      break;
    case "adjust":
    case "clarify":
      title = decisionOutcomes[action];
      submit = "送出回覆";
      fields = `<p>${esc(decision?.question)}</p><label>${action === "adjust" ? "調整後的安排" : "需要補充的資料"}<textarea name="note" rows="3" maxlength="500" required autofocus></textarea></label>`;
      break;
    default: return;
  }
  modal(title,formBody(`<p class="muted">${esc(task.title)}</p>${fields}${hidden}`,submit,"manage"));
}

function options(entries,selected="") {
  return entries.map(([value,label])=>`<option value="${esc(value)}" ${value===selected?"selected":""}>${esc(label)}</option>`).join("");
}

function schedulePage(mode) {
  const canAddWork = mode === "calendar" ? canEditProject : plan;
  const tasks = mode==="calendar"
    ? state.tasks.map(t=>({...t,calendarOnly:calendarOnly(t)}))
    : state.tasks.filter(t=>!calendarOnly(t));
  return renderSchedule({mode,month:scheduleMonth,tasks,projects:state.projects,breakdown,
    members:roster(state),filter:scheduleFilter,write:state.projects.some(project=>canAddWork(project.id)),
    selectedTaskId:calendarSelectedTaskId,canEdit:plan,arrangements:currentArrangements(),
    canArrange:canArrangeTeam,writeArrangements:writeTeams().some(team=>!team.overviewOnly),
    arrangementsUnavailable:state.arrangementsUnavailable,esc,icon});
}

function arrangementFields(team, item={}) {
  const projects=state.projects.filter(project=>project.team===team && !project.overviewOnly);
  const members=Object.entries(roster(state,team));
  return `<label>關聯專案（選填）<select name="project"><option value="">無關聯專案</option>${options(projects.map(project=>[project.id,project.title]),item.project)}</select></label>
    <fieldset class="collaborators"><legend>安排人員 <span class="required-mark" aria-hidden="true">*</span></legend>
      ${members.map(([id,name])=>`<label><input type="checkbox" name="people" value="${esc(id)}" ${item.people?.includes(id)?"checked":""}> ${esc(name)}</label>`).join("") || '<p class="muted">這個小組尚無可安排的成員。</p>'}
    </fieldset>`;
}

function arrangementEditor(item, date=dateKey()) {
  const teams=writeTeams().filter(team=>!team.overviewOnly);
  const team=item?.team || teams.find(team=>team.id===projectTeam(scheduleFilter.project))?.id || teams[0]?.id;
  if (!team || !canArrangeTeam(team)) return;
  const fields=`<p class="muted">活動與人員行程可關聯專案，僅供排程，不建立專案工作項。</p><input type="hidden" name="id" value="${esc(item?.id)}">
    <input type="hidden" name="updatedAt" value="${esc(item?.updatedAt)}">
    <label><span>安排名稱 <span class="required-mark" aria-hidden="true">*</span></span><input name="title" value="${esc(item?.title)}" maxlength="80" required autofocus></label>
    <label><span>小組 <span class="required-mark" aria-hidden="true">*</span></span><select name="team" ${item?"disabled":"required"}>${options(teams.map(t=>[t.id,t.name]),team)}</select></label>
    <div class="stack" data-arrangement-fields>${arrangementFields(team,item)}</div>
    <div class="form-grid"><label><span>開始日 <span class="required-mark" aria-hidden="true">*</span></span><input type="date" name="start" value="${esc(item?.start ?? date)}" required></label>
    <label>結束日（選填）<input type="date" name="due" value="${esc(item?.due ?? "")}"></label></div>
    <div class="form-grid"><label>開始時間（選填）<input type="time" name="startTime" value="${esc(item?.startTime)}"></label>
    <label>結束時間（選填）<input type="time" name="endTime" value="${esc(item?.endTime)}"></label></div>
    <label>地點（選填）<input name="place" value="${esc(item?.place)}" maxlength="120"></label>`;
  modal(item?"編輯人員安排":"新增活動／人員安排",formBody(fields,"儲存安排","arrangement"));
}

function arrangementDetails(item) {
  if (!item) return;
  const project=projectById(item.project);
  modal(item.title,`<div class="detail">
    <p>${esc(teamName(item.team))}${project?" · "+esc(project.title):""}</p>
    <p><b>人員</b>　${esc(arrangementNames(item))}</p>
    <p><b>日期</b>　${esc(formatScheduleDates(item.start,item.due))}</p>
    <p><b>時間</b>　${esc(formatScheduleTimes(item.startTime,item.endTime) || "未設定")}</p>
    <p><b>地點</b>　${esc(item.place || "未設定")}</p>
    ${canArrangeTeam(item.team)?`<div class="modal-actions">${button("編輯人員安排","arrangement-edit",`data-id="${esc(item.id)}"`)}</div>`:""}
  </div>`);
}

async function saveArrangement(fields) {
  const value=name=>String(fields.get(name)??"").trim();
  const id=value("id");
  const previous=currentArrangements().find(item=>item.id===id);
  if (id && !previous) throw new Error("找不到這筆人員安排。");
  const team=previous?.team || value("team");
  if (!canArrangeTeam(team)) throw new Error("沒有編排這個小組的權限。");
  const start=value("start");
  const item={id,updatedAt:value("updatedAt"),team,title:value("title"),project:value("project"),
    people:[...new Set(fields.getAll("people"))],start,due:value("due") || start,
    startTime:value("startTime"),endTime:value("endTime"),place:value("place")};
  const members=roster(state,team);
  if (!item.title || !item.start || !item.people.length || item.people.length>30 ||
      item.people.some(person=>!Object.hasOwn(members,person))) throw new Error("請填寫安排名稱、起始日，並選擇本組人員。");
  if (item.project && projectTeam(item.project)!==team) throw new Error("請選擇同組的關聯專案。");
  if (item.due<item.start || (item.due===item.start && item.startTime && item.endTime && item.endTime<item.startTime)) {
    throw new Error("結束日期或時間須在開始之後。");
  }
  if (cloudEnabled) {
    if (writing) throw new Error("上一筆操作仍在儲存。");
    writing=true;
    try {
      item.id=await rpc("handoff_save_arrangement",{payload:item});
      try {await refreshCloud();}
      catch {state.arrangementsUnavailable=true;}
    } finally {writing=false;}
  } else {
    refreshDemoArrangements();
    if (id && demoArrangements.find(entry=>entry.id===id)?.updatedAt!==item.updatedAt) {
      throw new Error("安排已變更，請重新開啟。");
    }
    item.id=id || uid();
    item.updatedAt=new Date().toISOString();
    const all=demoArrangements.filter(entry=>entry.id!==item.id).concat(item);
    localStorage.setItem(arrangementsKey,JSON.stringify(all));
    demoArrangements=all;
  }
  if (page()==="calendar") {
    calendarSelectedTaskId=item.id;
    scheduleMonth=item.start.slice(0,7);
    if(["task","solo"].includes(scheduleFilter.kind) || scheduleFilter.urgent) {
      scheduleFilter.kind="personnel";
      scheduleFilter.urgent=false;
    }
    if (scheduleFilter.project && scheduleFilter.project!==item.project) scheduleFilter.project="";
    if (scheduleFilter.owner && !item.people.includes(scheduleFilter.owner)) scheduleFilter.owner="";
  }
}

function newProject() {
  const teams=writeTeams();
  if (!teams.length) return;
  modal("新增專案",formBody(`<label>小組<select name="team">${options(teams.map(team=>[team.id,team.name]),projectTeam(projectId))}</select></label>
    <label>專案名稱<input name="title" maxlength="80" required></label><label>交付目標<textarea name="goal" maxlength="200" required rows="3"></textarea></label>`,"建立專案","project"));
}

function editProject(project) {
  if (!project || !canEditProject(project.id)) return;
  modal("編輯專案",formBody(`
    <input type="hidden" name="id" value="${esc(project.id)}">
    <input type="hidden" name="expected" value="${esc(versions.get(project.team))}">
    <label>專案名稱<input name="title" value="${esc(project.title)}" maxlength="80" required autofocus></label>
    <label>交付目標<textarea name="goal" maxlength="200" required rows="3">${esc(project.goal)}</textarea></label>
    <label>詳細說明<textarea name="details" maxlength="2000" rows="6" placeholder="例如計畫範圍、背景與注意事項">${esc(project.details)}</textarea></label>
  `,"儲存專案","project-edit"));
}

function newTask({urgent=false,calendar=false,date="",task,branch}={}) {
  const selected=task?.project || ((urgent||calendar)?scheduleFilter.project:"") || projectId;
  const writable=state.projects.filter(project=>task || urgent ? plan(project.id) : canEditProject(project.id));
  const project=writable.find(p=>p.id===selected) ?? writable[0];
  if (!project) {flash("請先建立可編排的專案。");return;}
  const ownerOptions=Object.entries(assignable(project.id));
  const defaults=task ?? {project:project.id,urgent,start:date,due:date,collaborators:[]};
  const owner=defaults.owner ?? "";
  const reviewer=defaults.reviewer ?? "";
  const previous=state.tasks.filter(item=>item.project===project.id&&item.id!==task?.id).map(item=>[item.id,item.title]);
  const taskTitle=splitScheduleTitle(defaults.title);
  modalTaskId=task?.id ?? null;
  const requiredMark='<span class="required-mark" aria-hidden="true">*</span>';
  const fields=`<input type="hidden" name="id" value="${esc(task?.id)}"><label><span>專案 ${task?"":requiredMark}</span><select name="project" ${task?"disabled":"required"}>${options(writable.map(p=>[p.id,p.title]),project.id)}</select></label>
    ${calendar || task ? `<label class="inline-label"><input type="checkbox" name="calendarOnly" ${(task?calendarOnly(task):calendar)?"checked":""}> 獨立排程（不列入專案流程與甘特圖）</label>` : ""}
    <fieldset data-wbs-fields></fieldset>
    <label>標題前綴（選填）<input name="titlePrefix" value="${esc(taskTitle.prefix)}" maxlength="80" placeholder="例如：場域驗證"></label>
    <label><span>工作名稱 ${requiredMark}</span><input name="title" value="${esc(taskTitle.title)}" maxlength="80" required autofocus></label>
    <label>工作內容<textarea rows="2" maxlength="700" name="workDescription">${esc(project.atlas?.workNotes?.[task?.id]??"")}</textarea></label>
    <label><span>交付成果 ${requiredMark}</span><input name="deliverable" value="${esc(defaults.deliverable)}" maxlength="160" required></label>
    <div class="form-grid"><label>主責<select name="owner"><option value="">未指派</option>${options(ownerOptions,owner)}</select></label>
    <label>審查人<select name="reviewer"><option value="">未指派</option>${options(ownerOptions,reviewer)}</select></label></div>
    <label>主責預估工時（小時）<input type="number" min="0" max="99999" step="0.01" name="ownerHours" disabled><small data-hours-tip></small></label>
    <fieldset class="collaborators"><legend>協作人員</legend>${ownerOptions.map(([id,name])=>`<label><input type="checkbox" name="collaborators" value="${id}" ${defaults.collaborators?.includes(id)?"checked":""}> ${esc(name)}</label>`).join("") || "請先將成員加入小組。"}</fieldset>
    <div class="form-grid"><label>開始日<input type="date" name="start" value="${esc(defaults.start)}"></label><label>截止日<input type="date" name="due" value="${esc(defaults.due)}"></label></div>
    <div class="form-grid"><label>開始時間（選填）<input type="time" name="startTime" value="${esc(defaults.startTime)}"></label><label>結束時間（選填）<input type="time" name="endTime" value="${esc(defaults.endTime)}"></label></div>
    <label>地點（選填）<input name="place" maxlength="120" value="${esc(defaults.place)}"></label>
    <p id="schedule-conflicts" class="muted" aria-live="polite"></p>
    <div class="form-grid"><label>前置工作<select name="after"><option value="">可立即開始</option>${options(previous,defaults.after)}</select></label><label>類別<select name="category"><option value="">一般工作</option>${options(Object.entries(categories),defaults.category|| (urgent?"presentation":""))}</select></label></div>
    <label ${defaults.category==="other"?"":"hidden"}>自訂類別（選填）<input name="categoryOther" maxlength="60" value="${esc(defaults.categoryOther)}" ${defaults.category==="other"?"":"disabled"}></label>
    <label class="inline-label"><input type="checkbox" name="urgent" ${defaults.urgent?"checked":""}> 標記為臨時插單</label>`;
  modal(task?"編輯工作":urgent?"新增臨時工作":"新增工作",formBody(fields,task?"儲存工作":"建立工作","task"));
  const form=dialog.querySelector("form");
  resources.bindHours(form,task);
  picker(form,project,branch??(task?branchFor(task):{}),project.id===projectId?atlasView.currentYear():"");
  updateConflicts(dialog.querySelector("form"));
}

function updateConflicts(form) {
  const fields=new FormData(form);
  const probe={id:fields.get("id"),owner:fields.get("owner"),start:fields.get("start"),due:fields.get("due")};
  const conflicts=state.tasks.filter(task=>overlaps(task,probe));
  const message=$("#schedule-conflicts");
  if (message) message.textContent=conflicts.length?`時段重疊：${conflicts.map(task=>task.title).slice(0,4).join("、")}`:"";
}

function updateTaskProject(form) {
  const project=form.elements.project.value;
  const members=Object.entries(assignable(project));
  const owner=form.elements.owner.value;
  const reviewer=form.elements.reviewer.value;
  form.elements.owner.innerHTML='<option value="">未指派</option>'+options(members,owner);
  form.elements.reviewer.innerHTML='<option value="">未指派</option>'+options(members,reviewer);
  form.elements.after.innerHTML='<option value="">可立即開始</option>'+options(state.tasks.filter(t=>t.project===project).map(t=>[t.id,t.title]));
  form.querySelector(".collaborators").innerHTML='<legend>協作人員</legend>'+members.map(([id,name])=>
    `<label><input type="checkbox" name="collaborators" value="${esc(id)}"> ${esc(name)}</label>`).join("");
  updateConflicts(form);
}

const logFields=[
  ["title","子項或紀錄標題",100],["section","分項名稱",160],["entryDate","進場日期",0],
  ["date","作業日期",0],["participants","參與人員",160],["focus","本週主要工作內容",4000],
  ["activity","工作內容",4000],["location","地點",160],["result","執行內容與產出",4000],
  ["problem","異常／問題",4000],["conclusion","產出成果里程碑與結論",4000],["next","下一步",4000]
];

function workLogPage() {
  const selected=taskById(logFilter.task);
  const preferred=projectById(logFilter.project);
  const records=state.workLogs.filter(record=>(!logFilter.task || (logFilter.task==="~"?!record.task:record.task===logFilter.task)) && (!logFilter.record || logFilter.record===record.id) && (!logFilter.project || record.project===logFilter.project) &&
    (!logFilter.date || record.date>=logFilter.date) && (!logFilter.end || record.date<=logFilter.end) && (!logFilter.author || record.author===logFilter.author))
    .sort((a,b)=>b.date.localeCompare(a.date) || b.updatedAt-a.updatedAt);
  return `<div class="page-title"><div><h1>工作紀錄簿</h1><p>查看場域紀錄、照片、影片和執行結果。</p></div>
    <div class="hub-links">${button("匯出交接週報","export")}${(selected?canWriteLog(selected.project):preferred?canWriteLog(preferred.id):state.projects.some(p=>canWriteLog(p.id)))?button(icon("plus")+" 新增紀錄","log-new",`data-id="${esc(selected?.id)}"`,true):""}</div></div>
    <div class="panel schedule-filters">
    <label>專案 <select id="log-project"><option value="">全部專案</option>${options(state.projects.map(p=>[p.id,p.title]),logFilter.project)}</select></label>
    <label>作業起日 <input id="log-date" type="date" value="${esc(logFilter.date)}"></label>
    <label>作業迄日 <input id="log-end" type="date" value="${esc(logFilter.end)}"></label>
    <label>記錄人 <select id="log-author"><option value="">全體記錄人</option>${options(Object.entries(state.members).map(([id,m])=>[id,m.name]),logFilter.author)}</select></label></div>
    <div class="panel schedule-filters">
      <label><input type="checkbox" id="pick-logs"> 全選篩選結果（${records.length} 筆）</label>
      ${button("合併下載 Word","logs-export")}<span id="picked-total">已選 0 筆</span>
      <small>依日期由早至晚排列。有影片時下載 ZIP，內含 Word 和影片原檔。</small>
      ${logFilter.end && logFilter.date>logFilter.end ? '<strong role="alert">起日不可晚於迄日</strong>':""}
    </div>
    ${logFilter.record ? button("顯示此專案全部紀錄","atlas-log-clear") : ""}
    <div class="hub-grid">${logTree()}<div class="stack log-list">
    ${selected?`<section class="panel"><h2>${esc(selected.title)}</h2><p>主責　${memberName(selected.owner)}　${badge(selected)}</p>${related(selected)}</section>`:""}${records.map(record=>{
      const task=taskById(record.task);
      const project=projectById(record.project);
      const line=text=>esc(text||"—");
      const cells=[["異常／問題",record.problem],["產出成果里程碑與結論",record.conclusion],["下一步",record.next]];
      const media=(record.media??[]).map(file=>`<div class="media-card"><button type="button" class="text-button" data-command="log-media" data-id="${record.id}" data-action="${esc(file.id)}">${esc(file.name)}</button><div class="media-preview" id="preview-${esc(file.id)}"></div></div>`).join("");
      return `<article class="panel log-card"><div class="section-head"><div><h2>${esc(record.title)}</h2><small>${esc(project.title)}${task?" · "+esc(task.title):""}</small></div>
        <div class="manager-actions"><label><input type="checkbox" data-log-choice value="${esc(record.id)}"> 選取</label>${record.author===role||isAdmin(state,role)?button("編輯紀錄","log-edit",`data-id="${record.id}"`):""}${button("下載 Word","log-export",`data-id="${record.id}"`)}</div></div>
        <p class="hub-summary">${esc(record.date)} · ${memberName(record.author)} · ${esc(record.location)}<br>${line(record.activity)}</p>
        ${record.problem?`<p class="hub-problem">需要留意　${esc(record.problem)}</p>`:""}
        ${record.next?`<p>下一步　${esc(record.next)}</p>`:""}
        ${logActions(record,task)}
        <div class="hub-media">${media}</div>
        <details><summary>完整工作紀錄表</summary><div class="log-table-wrap"><table class="log-table"><tbody>
          <tr><th colspan="2">${line(record.section||project.title)}</th><th colspan="2">${line(record.title)}</th></tr>
          <tr><td>${line(record.entryDate)}</td><td>記錄人　${memberName(record.author)}</td><td colspan="2">參與人員　${line(record.participants)}</td></tr>
          <tr><th colspan="4">本週主要工作內容　${line(record.focus)}</th></tr>
          <tr><th>作業日期</th><th>工作內容</th><th>地點</th><th>執行內容與產出</th></tr>
          <tr><td>${line(record.date)}</td><td>${line(record.activity)}</td><td>${line(record.location)}</td><td>${line(record.result)}</td></tr>
          ${cells.map(([title,value])=>`<tr><th colspan="4">${title}</th></tr><tr><td colspan="4">${line(value)}</td></tr>`).join("")}
        </tbody></table></div></details></article>`;
    }).join("") || '<p class="panel empty">沒有符合篩選的工作紀錄。</p>'}</div></div>`;
}

const canWriteLog = project => isAdmin(state,role)||Object.hasOwn(state.members[role]?.teams??{},projectTeam(project));
const mediaUrls=new Map();
const logById=id=>state.workLogs.find(record=>record.id===id);
const fetchAttachment=async attachment=>{
  const blob=await (cloudEnabled?fetchMedia(attachment.path):getLocalMedia(attachment.id));
  if (!blob) throw new Error("找不到附件檔案。");
  return blob;
};

function filterLogTasks(form, initial) {
  const project = projectById(form.elements.logProject.value);
  const section = form.elements.logSection;
  const group = form.elements.logGroup;
  const task = form.elements.logTask;
  const selected = initial ? branchFor(initial) : {};
  const logTasks = orderedWork(project).concat(state.tasks.filter(t=>t.project===project.id && calendarOnly(t,project)));
  const parents = Object.entries(project.atlas?.years ?? {}).flatMap(([year, annual]) =>
    annual.sections.map((s) => ({ ...s, year })),
  );
  section.innerHTML =
    '<option value="">全部分項</option>' +
    options(
      parents.map((s) => [s.id, s.year + " 年 / " + s.name]),
      selected.section,
    );
  function refreshGroups() {
    const parent = parents.find((s) => s.id === section.value);
    group.disabled = !parent;
    group.innerHTML =
      '<option value="">全部子項</option>' +
      options(
        (parent?.groups ?? []).map((g) => [g.id, g.name]),
        selected.group,
      );
  }
  function refreshTasks() {
    const list = logTasks.filter((t) => {
      const path = branchFor(t);
      return (
        (!section.value || path.section === section.value) && (!group.value || path.group === group.value)
      );
    });
    task.innerHTML =
      '<option value="">專案紀錄</option>' +
      options(
        list.map((t) => [t.id, workLabel(t)]),
        task.value,
      );
    task.dispatchEvent(new Event("change", { bubbles: true }));
  }
  refreshGroups();
  section.onchange = () => {
    selected.group = "";
    refreshGroups();
    refreshTasks();
  };
  group.onchange = refreshTasks;
  if (initial) {
    const old = task.value;
    const list = logTasks.filter((t) => !group.value || branchFor(t).group === group.value);
    task.innerHTML =
      '<option value="">專案紀錄</option>' +
      options(
        list.map((t) => [t.id, workLabel(t)]),
        old,
      );
  }
}

function logEditor({record,task}={}) {
  if (record && record.author!==role && !isAdmin(state,role)) return;
  const writable=state.projects.filter(project=>canWriteLog(project.id));
  const preferred=record?.project ?? task?.project ?? (logFilter.project||projectId);
  const project=writable.find(project=>project.id===preferred) ?? writable[0];
  if (!project) {flash("請先建立專案。");return;}
  const fields=logFields.map(([key,label,max])=>{
    const value=record?.[key] ?? (logDefaults(task)[key]??"");
    const required=["title","date","activity"].includes(key)?"required":"";
    if (max===0) return `<label>${label}<input name="${key}" type="date" value="${esc(value)}" ${required}></label>`;
    return `<label>${label}${max>200?`<textarea name="${key}" maxlength="${max}" rows="2" ${required}>${esc(value)}</textarea>`:
      `<input name="${key}" value="${esc(value)}" maxlength="${max}" ${required}>`}</label>`;
  }).join("");
  const retained=(record?.media??[]).map(file=>`<label class="inline-label"><input type="checkbox" name="retained" value="${esc(file.id)}" checked> 保留 ${esc(file.name)}</label>`).join("");
  modal(record?"編輯工作紀錄":"新增工作紀錄",formBody(`<input type="hidden" name="id" value="${esc(record?.id)}">
    <input type="hidden" name="fixedProject" value="${record||task?esc(project.id):""}">
    <label>專案<select name="logProject" ${record||task?"disabled":""}>${options(writable.map(p=>[p.id,p.title]),project.id)}</select></label>
    <div class="form-grid"><label>依分項篩選<select name="logSection"></select></label><label>依子項篩選<select name="logGroup"></select></label></div>
    <label>關聯工作<select name="logTask"><option value="">專案紀錄</option>${options(state.tasks.filter(t=>t.project===project.id).map(t=>[t.id,workLabel(t)]),record?.task ?? task?.id)}</select></label>
    ${!record?`<div id="log-carry">${carryButton(task?.id)}</div>`:""}
    ${fields}${retained}<label>圖片、GIF 或影片<input type="file" name="media" multiple accept="${mediaTypes.join(",")}"></label>
    <p class="muted">每檔最多 20 MB，每筆最多 12 個附件。</p>`,"儲存紀錄","worklog"));
  filterLogTasks(dialog.querySelector("form"),record?taskById(record.task):task);
}

function profilePage() {
  const me = state.members[role];
  const myMemberships = me?.teams ?? {};
  const myTeams = state.teams.filter(
    team => Object.hasOwn(myMemberships, team.id)
  );

  const unit = state.myUnitError
    ? "讀取失敗，請重新整理"
    : state.myUnit || "尚未設定";

  const teamSections = myTeams.map(team => {
    const members = Object.values(state.members).filter(
      member => member.active && Object.hasOwn(member.teams ?? {}, team.id)
    );

    return `<section class="panel">
      <div class="section-head">
        <h2>${esc(team.name)}</h2>
        <span class="pill">${members.length} 人</span>
      </div>
      ${members.map(member => `<article class="event">
        <strong>${esc(member.name)}</strong>
        <small>${esc(teamLabels[member.teams[team.id]])}</small>
      </article>`).join("")}
    </section>`;
  }).join("");

  return `<div class="page-title"><div><h1>我的資料</h1></div></div>
    <div class="stack">
      <section class="panel">
        <h2>個人資訊</h2>
        <div class="hub-links"><a href="#inbox">待處理</a>${jump("我的紀錄","mylogs")}${jump("我上傳的文件","mine")}</div>
        <dl class="project-facts">
          <div><dt>姓名</dt><dd>${esc(me?.name || "尚未設定")}</dd></div>
          ${cloudEnabled ? `
            <div>
              <dt>登入 Email</dt>
              <dd>${esc(
                (loginSessionUser?.id === role ? loginSessionUser?.email : "") || "未提供"
              )}</dd>
            </div>
          ` : ""}
          <div><dt>單位</dt><dd>${esc(unit)}</dd></div>
          <div><dt>組別</dt><dd>${esc(
            myTeams.map(team => team.name).join("、") || "尚未分組"
          )}</dd></div>
        </dl>
      </section>
      <h2>我的小組成員</h2>
      ${teamSections || '<p class="panel empty">目前尚未加入任何小組。</p>'}
    </div>`;
}

function membersPage() {
  const members=Object.entries(state.members);
  const actor=state.members[role];
  const manage=canManageGroups(actor);
  const memberSummary=(id,member)=>`<article class="event">
    <strong>${memberName(id)}</strong> <span class="pill">${esc(displayAccess(member))}</span>
    ${cloudEnabled && isAdmin(state, role) && state.memberEmails?.[id]
      ? `<small>登入 Email：${esc(state.memberEmails[id])}
      </small>`
        : ""}
    <small>${member.active?"啟用":"停權"} · ${state.teams.filter(team=>Object.hasOwn(member.teams??{},team.id))
      .map(team=>esc(team.name)+" "+teamLabels[member.teams[team.id]]).join("、")||"尚無小組"}</small>
    ${memberEditable(state,role,member)&&(seniorManager(actor)||id!==role) ?
      button("編輯會員","member-edit",`data-id="${esc(id)}"`) : ""}
  </article>`;
  return `<div class="page-title"><div><h1>成員與小組</h1><p>查看帳號角色與小組歸屬。</p></div></div>
    <div class="columns"><section class="panel"><div class="section-head"><h2>會員角色</h2>
       ${seniorManager(actor)?button("設定會員","member-new","",true):""}</div>
       ${cloudEnabled && isAdmin(state, role) && state.memberEmailsError
         ? `<p class="muted">會員 Email 讀取失敗：${esc(state.memberEmailsError)}</p>`
         : ""}
       ${members.map(([id,member])=>memberSummary(id,member)).join("")}
       ${cloudEnabled && isAdmin(state, role) ? `
        <h3>待開通帳號</h3>
        ${state.pendingAccountsError
          ? `<p class="muted">讀取失敗：${esc(state.pendingAccountsError)}</p>`
          : (state.pendingAccounts ?? []).map(({email, name}) => `
            <article class="event">
              <strong>${esc(name || email)}</strong>
              ${name
                ? `<small>${esc(email)}</small>`
                : '<small>尚未填寫姓名</small>'}
              ${button("開通會員", "member-pending", `data-email="${esc(email)}"`)}
            </article>
          `).join("") || '<p class="muted">目前沒有待開通的 Google 帳號。</p>'}
      ` : ""}
      </section>
    <section class="panel"><div class="section-head"><h2>小組</h2>${manage?button("新增小組","team-new"):""}</div>
      ${state.teams.map(team=>{
        const group=members.filter(([,member])=>Object.hasOwn(member.teams??{},team.id));
        return `<article class="event"><strong>${esc(team.name)}</strong>
          ${group.map(([id,member])=>`<div class="manager-actions"><small>${memberName(id)}（${teamLabels[member.teams[team.id]]}）</small>
            ${canManageTeam(actor,team.id)&&memberEditable(state,role,member)&&(seniorManager(actor)||id!==role)?
              button("編輯組員","member-edit",`data-id="${esc(id)}" data-team="${esc(team.id)}"`):""}</div>`).join("")||"<small>尚無組員</small>"}
          ${canManageTeam(actor,team.id)?button("加入組員","member-new",`data-id="${esc(team.id)}"`):""}</article>`;
      }).join("")}</section></div>`;
}

function memberEditor({id="",team="",email=""}={}) {
  const actor=state.members[role];
  const current=state.members[id];
  const requestedName = state.pendingAccounts
    ?.find(account => account.email === email)?.name;
  const global=seniorManager(actor);
  const admin=isAdmin(state,role);
  if (!canManageGroups(actor) || (id && !current) ||
      (current && (!memberEditable(state,role,current) || (!global && id===role))) ||
      (team && !canManageTeam(actor,team))) return;
  const teams=state.teams.filter(item=>canManageTeam(actor,item.id));
  const membership=teams.filter(item=>Object.hasOwn(current?.teams??{},item.id));
  const selected=team || membership[0]?.id || (!global ? teams[0]?.id : "") || "";
  const suggested=membership.find(item=>item.id===selected);
  const roleChoices=admin?Object.entries(accessLabels):[["member","組員"]];
  modal(id?"編輯會員":team?"加入組員":"設定會員",formBody(`
    <input type="hidden" name="id" value="${esc(id)}">
    ${current?`<p class="muted">會員　${esc(current.name)}</p>`:
      `<label>Google 電子信箱<input name="email" type="email" maxlength="240" value="${esc(email)}" ${email ? "readonly" : ""} required></label>`}
    ${global?`<label>顯示名稱<input name="name" value="${esc(current?.name ?? requestedName)}" maxlength="80" required></label>`:
      '<p class="muted">依既有會員帳號調整小組，帳號名稱與啟用狀態由上級設定。</p>'}
    <label>帳號角色<select name="access">${options(roleChoices,current?.access??"member")}</select></label>
    <label>所屬小組<select name="team" ${!global?"required":""}><option value="">${global?"不調整小組":"選擇小組"}</option>${options(teams.map(item=>[item.id,item.name]),selected)}</select></label>
    <label>原小組（轉組時選擇）<select name="from"><option value="">保留原有小組</option>${options(membership.map(item=>[item.id,item.name]))}</select></label>
    <label>小組角色<select name="kind">${options([...Object.entries(teamLabels),["remove","移出所選小組"]],current?.teams?.[suggested?.id]??"member")}</select></label>
    ${global?`<label class="inline-label"><input name="active" type="checkbox" ${current?.active!==false?"checked":""}> 啟用帳號</label>`:""}`
    ,"儲存會員","members"));
}

function notice(next,recipients,task,message,at) {
  for (const id of new Set(recipients.filter(Boolean))) next.notices.push({id:uid(),task,role:id,message,at});
}

async function saveSchedule(fields, next) {
  const value = (name) => String(fields.get(name) ?? "").trim();
  const previous = taskById(value("id"));
  const project = previous?.project ?? value("project");
  if (!projectById(project) || !(previous ? plan(project) : canEditProject(project))) {
    throw new Error("沒有操作此專案工作的權限。");
  }
  const owner = value("owner"),
    reviewer = value("reviewer"),
    members = assignable(project);
  if (
    (owner && !Object.hasOwn(members, owner)) ||
    (reviewer && !Object.hasOwn(members, reviewer)) ||
    (owner && owner === reviewer)
  )
    throw new Error("有指派時，主責與審查人須為不同的本組成員。");
  const prefix = value("titlePrefix");
  const name = value("title");
  if (/[【】]/.test(prefix)) throw new Error("標題前綴請直接輸入文字，系統會加上括號。");
  const title = prefix ? `【${prefix}】${name}` : name;
  const item = {
    id: previous?.id ?? uid(),
    project,
    title,
    deliverable: value("deliverable"),
    owner,
    reviewer,
    collaborators: [...new Set(fields.getAll("collaborators"))].filter((id) => id !== owner),
    start: value("start"),
    due: value("due"),
    startTime: value("startTime"),
    endTime: value("endTime"),
    place: value("place"),
    after: value("after"),
    urgent: fields.has("urgent"),
    category: value("category"),
    categoryOther: value("category") === "other" ? value("categoryOther") : "",
  };
  if (!name || !item.deliverable) throw new Error("請填寫名稱及交付成果。");
  if (item.title.length > 80) throw new Error("標題前綴與工作名稱合計不得超過 80 個字（含括號）。");
  if (item.collaborators.some((id) => !members[id])) throw new Error("協作人員須為本組成員。");
  if (item.start && item.due && item.due < item.start) throw new Error("截止日須在開始日當天或之後。");
  if (
    (!item.start || !item.due || item.start === item.due) &&
    item.startTime &&
    item.endTime &&
    item.endTime < item.startTime
  ) {
    throw new Error("同一天的結束時間須在開始時間之後。");
  }
  const visited = new Set([item.id]);
  let preceding = item.after;
  while (preceding) {
    const ancestor = taskById(preceding);
    if (!ancestor || ancestor.project !== project || visited.has(preceding))
      throw new Error("前置工作須在同專案且不能形成循環。");
    visited.add(preceding);
    preceding = ancestor.after;
  }
  const task = { phase: "ready", links: [], ...previous, ...item };
  const now = Date.now();
  if (previous) {
    next.tasks = next.tasks.map((old) => (old.id === task.id ? task : old));
    next.events.push({
      id: uid(),
      task: task.id,
      actor: role,
      type: "scheduled",
      detail: "已調整工作及排程。",
      at: now,
    });
    notice(
      next,
      [owner, previous.owner, ...item.collaborators, ...(previous.collaborators ?? [])],
      task.id,
      `「${task.title}」的排程已調整。`,
      now,
    );
  } else {
    next.tasks.push(task);
    next.events.push({
      id: uid(),
      task: task.id,
      actor: role,
      type: "created",
      detail: task.deliverable,
      at: now,
    });
    if (status(task, next.tasks) === "ready")
      notice(next, [owner, ...item.collaborators], task.id, `可以開始「${task.title}」。`, now);
  }
  const parent = projectById(project);
  const old = previous ? branchFor({ ...previous, urgent: false, category: "" }) : {};
  const independent = fields.has("calendarOnly");
  if (independent && !item.start && !item.due) throw Error("獨立排程請至少填寫一個日期。");
  if (independent && old.group && !confirm("移出專案流程將解除子項與查核點關聯，確定繼續？")) throw Error("已取消移出。");
  const group = independent || item.urgent || item.category === "presentation" ? "" : value("group");
  const branch = { group, phase: value("phase"), checkIds: fields.getAll("wbsCheck") };
  const description = value("workDescription");
  const estimate = resources.estimateFor(fields, parent, task);
  const payload = { items: [item], editing: !!previous, estimate };
  if (independent || calendarOnly(task,parent) || group || old.group || description || parent.atlas?.workNotes?.[task.id]) {
    const atlas = atlasView.bindTask(parent, task.id, branch);
    atlas.years ??= {};
    const independentIds = new Set((atlas.calendarOnly ?? []).filter(id=>taskById(id)));
    if (independent) independentIds.add(task.id);
    else independentIds.delete(task.id);
    atlas.calendarOnly = [...independentIds];
    atlas.workNotes ??= {};
    if (description) atlas.workNotes[task.id] = description;
    else delete atlas.workNotes[task.id];
    saveNumbers(
      parent,
      atlas,
      orderedWork(parent)
        .filter((t) => t.id !== task.id)
        .concat(task),
    );
    if (!cloudEnabled) {
      atlas.revision = (atlas.revision ?? 0) + 1;
      next.projects = next.projects.map((p) => (p.id === project ? { ...p, atlas } : p));
    }
    payload.atlas = atlas;
  }
  if (cloudEnabled) {
    await cloudWrite(parent.team, "wbs-task", payload);
  } else {
    resources.saveDemoWithHours(estimate, () => save(next));
  }
  if (group && page() === "project" && taskById(task.id))
    atlasView.focus(projectById(project), taskById(task.id));
  projectId = project;
  if (page() === "calendar") {
    calendarSelectedTaskId = task.id;
    scheduleFilter.kind = "";
    if (scheduleFilter.project) scheduleFilter.project = project;
    if (scheduleFilter.owner && scheduleFilter.owner!==owner) scheduleFilter.owner="";
    if (!task.urgent) scheduleFilter.urgent=false;
  }
  if (["calendar", "gantt"].includes(page()) && (item.start || item.due))
    scheduleMonth = (item.start || item.due).slice(0, 7);
}

async function saveWorkLog(fields,next) {
  const value=name=>String(fields.get(name)??"").trim();
  const previous=logById(value("id"));
  if (previous && previous.author!==role && !isAdmin(state,role)) throw new Error("不能編輯這筆紀錄。");
  const task=taskById(value("logTask"));
  const fixedProject=previous?.project ?? (value("fixedProject")||value("logProject")||task?.project);
  if (!projectById(fixedProject) || !canWriteLog(fixedProject) || (task && task.project!==fixedProject) || (value("logTask")&&!task)) throw new Error("請確認專案與關聯工作。");
  const record=Object.fromEntries(logFields.map(([name])=>[name,value(name)]));
  if (!record.title||!record.activity||!record.date) throw new Error("請填寫標題、作業日期及工作內容。");
  const retained=new Set(fields.getAll("retained"));
  if(previous) {
    const atlas=projectById(fixedProject).atlas??{};
    const refs=[atlas.cover];
    for(const year of Object.values(atlas.years??{})){
      if(year.atlasTrash || year.atlasHidden) continue;
      const stages=(year.sections??[]).flatMap(s=>Object.values(s.stages??{}));
      for(const item of [...stages,...(year.moments??[])]){
        if(item.atlasTrash || item.atlasHidden || item.hiddenByYear) continue;
        for(const token of item.storySelection??[]){
          try {refs.push(JSON.parse(token));} catch {continue;}
        }
      }
    }
    for(const year of Object.values(atlas.years??{})) for(const section of year.sections??[]) {
      for(const stage of Object.values(section.stages??{})) for(const item of stage.media??[]) refs.push(item.ref);
    }
    if(refs.some(ref=>ref?.[0]===previous.id && !retained.has(ref[1]) && (previous.media??[]).some(file=>file.id===ref[1]))) {
      throw new Error("此附件已用於圖鑑，請先在圖鑑移除引用。");
    }
  }
  const media=(previous?.media??[]).filter(file=>retained.has(file.id));
  const files=fields.getAll("media").filter(file=>file.name);
  if (files.length+media.length>12 || files.some(file=>file.size>20*1024*1024 || !mediaTypes.includes(file.type))) {
    throw new Error("每筆最多 12 個附件，每檔最多 20 MB。請使用圖片、GIF、MP4 或 WebM。");
  }
  const team=projectTeam(fixedProject);
  const uploaded=[];
  try {
    for (const file of files) {
      const id=uid();
      const path=team+"/"+role+"/"+id;
      if (cloudEnabled) await saveMedia(path,file);
      else await putLocalMedia(id,file);
      uploaded.push({id,path,type:file.type,name:file.name.slice(0,240)});
    }
    const entry={...record,id:previous?.id??uid(),project:fixedProject,author:previous?.author??role,
      task:task?.id??"",media:[...media,...uploaded],updatedAt:Date.now()};
    next.workLogs=[...next.workLogs.filter(log=>log.id!==entry.id),entry];
    await commit(next,{team,command:"log",payload:entry});
  } catch(error) {
    if (!cloudEnabled) await deleteLocalMedia(uploaded.map(file=>file.id)).catch(()=>{});
    throw error;
  }
  if (!cloudEnabled) await deleteLocalMedia((previous?.media??[]).filter(file=>!retained.has(file.id)).map(file=>file.id)).catch(()=>{});
  logFilter={project:fixedProject,date:"",author:"",task:task?.id};
  location.hash="worklogs";
}

async function previewMedia(recordId,attachmentId) {
  const attachment=logById(recordId)?.media.find(file=>file.id===attachmentId);
  const target=attachment&&document.getElementById("preview-"+attachment.id);
  if (!target) return;
  if (mediaUrls.has(attachment.id)) {
    URL.revokeObjectURL(mediaUrls.get(attachment.id));mediaUrls.delete(attachment.id);
    target.replaceChildren();return;
  }
  if(target.getAttribute("aria-busy")==="true") return;
  target.setAttribute("aria-busy","true");
  target.textContent="正在讀取附件。";
  try {
    const blob=await fetchAttachment(attachment);
    if (!target.isConnected) return;
    const url=URL.createObjectURL(blob);
    mediaUrls.set(attachment.id,url);
    const preview=document.createElement(attachment.type.startsWith("video/")?"video":"img");
    preview.src=url;
    if (preview.tagName==="VIDEO") {preview.controls=true;preview.playsInline=true;preview.preload="metadata";}
    else preview.alt=attachment.name;
    const link=document.createElement("a");
    link.textContent="下載原檔";link.href=url;link.download=attachment.name;
    target.replaceChildren(preview,link);
  } catch(error) {target.textContent=error.message;} finally {target.removeAttribute("aria-busy");}
}

function report() {
  const since = Date.now()-7*86400000;
  const records = sorted(state.events.filter(entry => entry.at >= since));
  const lines = records.map(entry => {
    const task = taskById(entry.task);
    return `${formatTime(entry.at)} ｜ ${projectById(task?.project)?.title||"—"} ｜ ${task?.title||"已移除工作"} ｜ ${eventLabels[entry.type]} ｜ ${entry.detail}`;
  });
  const url = URL.createObjectURL(new Blob(["\uFEFF專案交接週報（最近七天）\n\n",lines.join("\n") || "本週沒有交接紀錄。"],{type:"text/plain;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "專案交接週報.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}

dialog.addEventListener("submit",async event => {
  event.preventDefault();
  const form=event.target;
  const submit=form.querySelector('button[type="submit"]');
  if (submit.disabled) return;
  const fields=new FormData(form);
  const value=name=>String(fields.get(name)??"").trim();
  const next=structuredClone(state);
  submit.disabled=true;
  try {
    switch(form.dataset.kind) {
      case "action": {
        const task=taskById(modalTaskId);
        const payload={id:task.id,action:value("action"),value:value("value")};
        if (payload.action==="submit" && !task.reviewer) throw new Error("請先在編輯排程指派審查人，再送出審查。");
        const result=cloudEnabled?null:change(state,{...payload,role,uid});
        await commit(result,{team:taskTeam(task),command:"action",payload});
        break;
      }
      case "manage": {
        const values=Object.fromEntries([...fields].map(([name,item])=>[name,item.trim()]));
        const payload={id:value("id"),action:value("action"),value:values};
        const decision=state.decisions.find(item=>item.id===payload.id);
        const task=taskById(decision?.task??payload.id);
        const result=cloudEnabled?null:manage(state,{...payload,role,uid});
        await commit(result,{team:taskTeam(task),command:"manage",payload});
        break;
      }
      case "project": {
        const team=value("team");
        if (!writeTeams().some(item=>item.id===team)||!value("title")||!value("goal")) throw new Error("請確認小組、專案名稱及目標。");
        const project={id:uid(),team,title:value("title"),goal:value("goal")};
        next.projects.push(project);
        await commit(next,{team,command:"project",payload:project});
        projectId=project.id;
        break;
      }
      case "project-edit": {
        const current=projectById(value("id"));
        if (!current || !canEditProject(current.id)) throw new Error("沒有編輯這個專案的權限。");
        const {id,team}=current;
        const title=value("title"),goal=value("goal"),details=value("details");
        if (!title || title.length>80 || !goal || goal.length>200 || details.length>2000) {
          throw new Error("請確認專案名稱、交付目標及詳細說明的字數。");
        }
        const project={...current,title,goal,details};
        next.projects=next.projects.map(item=>item.id===id?project:item);
        await commit(next,{team,command:"project-details",payload:{id,title,goal,details},expected:Number(value("expected"))});
        projectId=id;
        break;
      }
      case "res-cost":
      case "res-hours":
      case "res-simulate":
        await resources.save(form);
        break;
      case "project-funding":
        await saveProjectFunding(form, projectById(value("id")), resources.fundingRpc);
        break;
      case "task": await saveSchedule(fields,next); break;
      case "arrangement": await saveArrangement(fields); break;
      case "log-evidence": await atlasView.saveLogEvidence(fields); break;
      case "worklog": await saveWorkLog(fields,next); break;
      case "archive-create":await atlasView.createArchive(fields);break;
      case "journal-display":await atlasView.saveDisplay(fields);break;
      case "journal":await atlasView.saveMoment(fields);break;
      case "import-tree":await form.saveTree();break;
      case "allocation": await allocationView.save(fields); break;
      case "event-save": {
        const p=projectById(value("project"));
        if(!p||!canEditProject(p.id)||p.overviewOnly) throw Error("沒有設定權限。");
        const data=structuredClone(p.atlas??{});
        data.years??={};
        if(fields.has("remove")) delete data.event;
        else {
          if(!value("title")||!value("date"))throw Error("請填寫活動名稱與目標日。");
          data.event={title:value("title"),date:value("date")};
        }
        await saveAtlas(p,data,value("expected"));
        break;
      }
      case "atlas-save": await atlasView.submit(fields); break;
      case "team": {
        if (!canCreateTeam()) throw new Error("沒有新增小組的權限。");
        if (!value("name")) throw new Error("請輸入小組名稱。");
        if (cloudEnabled) {await rpc("handoff_admin",{command:"team",payload:{name:value("name")}});await refreshCloud();}
        else {createDemoTeam(next,role,value("name"),uid());save(next);}
        break;
      }
      case "members": {
        if (!canManageGroups(state.members[role])) throw new Error("沒有設定會員的權限。");
        const payload={id:value("id"),email:value("email").toLowerCase(),name:value("name"),access:value("access"),
          team:value("team"),kind:value("kind"),from:value("from"),active:fields.has("active")};
        if (cloudEnabled) {await rpc("handoff_admin",{command:"account",payload});await refreshCloud();}
        else {saveDemoMember(next,localState.members,role,payload,uid);save(next);}
        break;
      }
      default: throw new Error("無法辨識表單。");
    }
    dialog.close();render();flash(form.dataset.kind==="res-simulate"?"試算完成。":"已儲存。");
  } catch(error) {
    const target=form.querySelector(".form-error");
    target.hidden=false;target.textContent=error.name==="QuotaExceededError"?"瀏覽器儲存空間不足。":error.message;
  } finally {submit.disabled=false;}
});

document.addEventListener("click",async event => {
  if(event.target.closest('#navigation a[href="#log"]')) {
    libraryFilter={};
    if(page()==="log") render();
  }
  if(event.target.closest('#navigation a[href="#worklogs"]')) {
    logFilter={};
    if(page()==="worklogs") render();
  }
  if (event.target.closest('#navigation a[href="#atlas"]')) {
    atlasView.home();
    if (page()==="atlas") render();
    return;
  }
  const control = event.target.closest("[data-command]");
  if (!control) return;
  const {command,id,action,link} = control.dataset;
  if(command==="log-evidence"){
    try { atlasView.logEvidence(logById(id)); } catch(error){ flash(error.message); }
    return;
  }
  if(command==="atlas-audit") return atlasView.auditEditor(control);

  if(command==="formal"){
    const p=projectById(id);
    if(!p)return;
    projectId=id;
    const {year,section,group,phase}=control.dataset;
    atlasView.focus(p,null,{year,section,group,panel:"audit"});
    if(!section) return goTo("atlas");
    scrollAudit=phase;
    goTo("project");
    return;
  }
  if(command==="event-edit"){
    const p=projectById(projectId);
    if(!p||!canEditProject(p.id)||p.overviewOnly)return;
    const event=p.atlas?.event;
    const version=cloudEnabled?versions.get(p.team):p.atlas?.revision??0;
    modal("專案倒數",formBody(`<input type="hidden" name="expected" value="${esc(version)}">
      <input type="hidden" name="project" value="${esc(p.id)}">
      <label>活動名稱<input name="title" maxlength="100" value="${esc(event?.title??"2027 台灣機器人與智慧自動化展")}"></label>
      <label>目標日期<input type="date" name="date" value="${esc(event?.date??"2027-08-04")}"></label>
      <p>連結至 ${esc(p.title)}，主管總覽依臺灣日期倒數。</p>
      ${event?'<label><input type="checkbox" name="remove"> 移除此專案倒數</label>':""}`,"儲存","event-save"));
    return;
  }
  if(command==="wbs-remove")return removeNode(id);
  if(command==="wbs-lock")return mutateTree((data,annual)=>{
    if(!annual?.sections?.length)throw new Error("請先建立分項。");
    if(annual.locked&&!confirm("解除後會依目前順序重新編號，確定繼續？"))return;
    annual.locked=!annual.locked;
    return data;
  });
  if(command.startsWith("res-")){
    try {await resources.command(command.slice(4),id)} catch(error){flash(error.message)}
    return;
  }
  if(command.startsWith("hub-")) {
    try { await hubAction(control.dataset); } catch(error) { flash(error.message); }
    return;
  }
  if (command.startsWith("atlas-") && command!=="atlas-log-clear") {
    try { await atlasView.command(command.slice(6),id); }
    catch(error) { flash(error.message); }
    return;
  }
  switch(command) {
    case "section": {
      event.preventDefault();
      const target = document.getElementById(id);
      target.scrollIntoView({block:"start"});
      target.focus({preventScroll:true});
      break;
    }
    case "cloud-login":
      try {
        if (!cloud) await loadAccount();
        if (!cloud) return;
        const {error}=await cloud.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+location.pathname}});
        if (error) throw error;
      } catch(error) {flash(error.message);}
      break;
    case "cloud-logout":
      try {const {error}=await cloud.auth.signOut();if(error) throw error;await loadAccount();}
      catch(error) {flash(error.message);}
      break;
    case "cloud-refresh": await loadAccount(); break;
    case "schedule-prev": scheduleMonth=yearMonthShift(scheduleMonth,-1);render();break;
    case "schedule-next": scheduleMonth=yearMonthShift(scheduleMonth,1);render();break;
    case "schedule-today": scheduleMonth=dateKey().slice(0,7);render();break;
    case "arrangement-new": arrangementEditor();break;
    case "arrangement-view": arrangementDetails(currentArrangements().find(item=>item.id===id));break;
    case "arrangement-edit": {
      const item=currentArrangements().find(entry=>entry.id===id);
      if (item) arrangementEditor(item);
      break;
    }
    case "arrangement-delete": {
  const item = currentArrangements().find(entry => entry.id === id);

  if (!item || !canArrangeTeam(item.team) || writing) break;
  if (!window.confirm(`確定刪除「${item.title}」嗎？`)) break;

  writing = true;
  control.disabled = true;

  try {
    if (cloudEnabled) {
      await rpc("handoff_delete_arrangement", {
        p_id: item.id,
        p_team: item.team,
        p_updated_at: item.updatedAt
      });

      state.arrangements = state.arrangements.filter(entry => entry.id !== id);
      await refreshCloud().catch(() => {});
    } else {
      refreshDemoArrangements();
      const latest = demoArrangements.find(entry => entry.id === id);

      if (latest?.updatedAt !== item.updatedAt) {
        throw new Error("安排已變更或已移除，請重新整理後再試。");
      }

      const remaining = demoArrangements.filter(entry => entry.id !== id);
      localStorage.setItem(arrangementsKey, JSON.stringify(remaining));
      demoArrangements = remaining;
    }

    if (calendarSelectedTaskId === id) calendarSelectedTaskId = "";
    render();
    flash("已刪除人員安排。");
  } catch (error) {
    flash(error.message);
  } finally {
    writing = false;
    control.disabled = false;
  }

  break;
}
    case "task-delete":
    case "task-delete-confirm": {
      const task = taskById(id);

      if (!task) {
        flash("找不到這筆工作，請重新整理。");
        break;
      }

      if (!plan(task.project)) {
        flash("你沒有刪除這筆工作的權限。");
        break;
      }

      if (writing) {
        flash("工作正在儲存，請稍後再試。");
        break;
      }

  if (task.links?.length || projectById(task.project)?.atlas?.documents?.some(d=>d.task===id)) {
    flash("已有交付版本或關聯文件，請保留這筆工作。");
    break;
  }
  if (state.tasks.some(item => item.after === id)) {
    flash("其他工作仍以前置工作關聯這筆工作，請先修改前置關聯。");
    break;
  }

  if (state.workLogs.some(item => item.task === id) ||
      state.decisions.some(item => item.task === id)) {
    flash("這筆工作已有關聯工作紀錄或主管決策，無法刪除。");
    break;
  }

  const team = taskTeam(task);
  const expected = versions.get(team);

  if (cloudEnabled && !Number.isInteger(expected)) {
    flash("請先重新整理工作台，再試一次。");
    break;
  }

  if (command === "task-delete") {
    modal("確認刪除工作", `<div class="detail">
      <p>確定刪除「${esc(task.title)}」？這筆工作的通知和事件紀錄也會移除。</p>
      <div class="modal-actions">
        ${button("取消", "close")}
        ${button("確定刪除", "task-delete-confirm", `data-id="${esc(id)}"`, true)}
      </div>
    </div>`);
    break;
  }

  dialog.close();

  control.disabled = true;

  try {
    const next = structuredClone(state);
    next.tasks = next.tasks.filter(item => item.id !== id);
    next.events = next.events.filter(item => item.task !== id);
    next.notices = next.notices.filter(item => item.task !== id);

    await commit(next, {
      team,
      command: "task-delete",
      payload: { id },
      expected
    });

    if (calendarSelectedTaskId === id) calendarSelectedTaskId = "";
    render();
    if (!taskById(id)) flash("已刪除工作。");
  } catch (error) {
    render();
    flash(error.message);
  } finally {
    control.disabled = false;
  }

  break;
}
    case "schedule-new": newTask({calendar:true,date:control.dataset.date || dateKey()});break;
    case "schedule-urgent": newTask({urgent:true,date:control.dataset.date || dateKey()});break;
    case "schedule-edit": {
      const task=taskById(id);
      if (task && plan(task.project)) newTask({task});
      break;
    }
    case "calendar-select": {
      calendarSelectedTaskId=id;
      render();
      const selected=Array.from(document.querySelectorAll("[data-command='calendar-select']")).find(button=>button.dataset.id===id);
      selected?.focus({preventScroll:true});
      break;
    }
    case "line-calendar-share":
    case "line-calendar-copy": {
      const task = control.dataset.arrangement ? currentArrangements().find(item=>item.id===id) : taskById(id);
      if (!task || (!task.start && !task.due)) break;
      const start = task.start || task.due;
      const end = task.due || task.start;
      const area = control.closest(".calendar-detail, .detail");
      const status = area?.querySelector("[data-calendar-share-status]");
      const fallback = area?.querySelector("[data-calendar-copy-text]");
      const {startTime = "", endTime = "", place = ""} = task;
      const title = task.title;
      if (command === "line-calendar-share") {
        try {
          sessionStorage.setItem("handoff-line-calendar-share", JSON.stringify({title,start,end,startTime,endTime,place}));
          location.assign(new URL("./line-calendar-share.html", location.href));
        } catch {
          if (status) status.textContent="無法開啟分享頁，請先複製活動資訊。";
        }
        break;
      }
      const message = formatCalendarMessage({title,start,end,startTime,endTime});
      try {
        await navigator.clipboard.writeText(message);
        if (fallback) fallback.hidden=true;
        if (status) status.textContent="已複製活動資訊。";
      } catch {
        if (fallback) {
          fallback.value=message;
          fallback.hidden=false;
          fallback.focus();
          fallback.select();
        }
        if (status) status.textContent=fallback ? "請手動複製下方訊息。" : "請從分享頁手動複製訊息預覽。";
      }
      break;
    }
    case "atlas-log-clear": delete logFilter.record;render();break;
    case "log-new": logEditor({task:taskById(id)});break;
    case "log-edit": logEditor({record:logById(id)});break;
    case "log-media": await previewMedia(id,action);break;
    case "logs-export": {
      const records = [...document.querySelectorAll("[data-log-choice]:checked")]
        .map(input=>logById(input.value)).filter(Boolean).sort((a,b)=>a.date.localeCompare(b.date));
      if (!records.length) { flash("請先勾選要下載的工作紀錄。"); break; }
      control.disabled=true;
      try {
        await exportLog(records,{project:r=>projectById(r.project)?.title??"專案",
          author:r=>state.members[r.author]?.name??"記錄人",readMedia:fetchAttachment});
      } catch(error){flash(error.message);}
      finally {control.disabled=false;}
      break;
    }
    case "log-export": {
      const record=logById(id);
      if (!record) break;
      control.disabled=true;
      try {await exportLog(record,{project:projectById(record.project).title,author:state.members[record.author]?.name??"記錄人",readMedia:fetchAttachment});}
      catch(error) {flash(error.message);}
      finally {control.disabled=false;}
      break;
    }
    case "team-new":
      if (canCreateTeam()) modal("新增小組",formBody('<label>小組名稱<input name="name" maxlength="80" required></label>',"建立小組","team"));
      break;
    case "member-new": memberEditor({team:id});break;
    case "member-pending":
      if (cloudEnabled && isAdmin(state, role)) {
        memberEditor({email: control.dataset.email});
      }
      break;

    case "member-edit": memberEditor({id,team:control.dataset.team});break;
    case "manage": managerDialog(id,action); break;
    case "outline-mode":
      outlineDraft().mode = id;
      rememberOutline();
      render();
      $(`[data-command="outline-mode"][data-id="${id}"]`).focus();
      break;
    case "outline-recognize":
      void recognizeScreenshot();
      break;
    case "outline-example":
      outlineDraft().source = exampleOutline;
      rememberOutline();
      $("#outline-source").value = exampleOutline;
      $("#outline-source").focus();
      break;
    case "outline-parse": {
      const draft = outlineDraft();
      try {
        if (draft.source !== draft.parsed || !draft.entries.length) {
          const members=Object.keys(assignable(projectId));
          draft.entries = parseOutline(draft.source).map(entry=>({
            ...entry,owner:members.includes(entry.owner)?entry.owner:members[0]??"",
            reviewer:members.includes(entry.reviewer)?entry.reviewer:members[1]??""
          }));
          draft.parsed = draft.source;
        }
        draft.preview = true;
        rememberOutline();
        render();
        $("#main h1").setAttribute("tabindex","-1");
        $("#main h1").focus();
      } catch(error) { outlineError(error); }
      break;
    }
    case "outline-edit":
      outlineDraft().preview = false;
      rememberOutline();
      render();
      $("#outline-source").focus();
      break;
    case "outline-assign": {
      const draft = outlineDraft();
      const owner = $("#outline-batch-owner").value;
      const reviewer = $("#outline-batch-reviewer").value;
      if (owner === reviewer) {
        outlineError(new Error("批次指定時，主責與審查人需為不同身分。"));
        break;
      }
      for (const entry of draft.entries.filter(item => item.selected)) {
        entry.owner = owner;
        entry.reviewer = reviewer;
      }
      rememberOutline();
      render();
      $("#outline-batch-owner").value = owner;
      $("#outline-batch-reviewer").value = reviewer;
      $("#outline-batch-owner").focus();
      break;
    }
    case "structure-example":
      outlineDraft().source=[projectById(projectId).title,"  安全功能平台與場域驗證","    吾老莊場域驗證","      場域空間建模｜建模檔","      床邊定位測試｜定位報告","    安全功能平台","      安全區域測試","      宜君、奕杰"].join("\n");
      rememberOutline();render();break;
    case "structure-preview":
      try{importEditor()}catch(error){outlineError(error)}break;
    case "collect-moment":{
      const log=logById(id);
      if(log&&canEditProject(log.project))atlasView.momentEditor(projectById(log.project),"",log);
      break;
    }
    case "outline-start": {
      try {
        const result = startOutline(state,{project:projectId,entries:outlineDraft().entries,role,uid});
        await commit(result.state,{team:projectTeam(projectId),command:"tasks",payload:{
          items:result.state.tasks.filter(task=>!taskById(task.id))
        }});
        delete outlineDrafts[projectId];
        const screenshot = screenshotOf(projectId);
        if (screenshot?.url) URL.revokeObjectURL(screenshot.url);
        screenshots.delete(projectId);
        rememberOutline();
        location.hash = "project";
        flash(`已建立 ${result.created} 項工作，${result.ready} 項可立即開始。`);
      } catch(error) { outlineError(error); }
      break;
    }
    case "metric": metric = metric === id ? "" : id; render(); break;
    case "project":
      if (!projectById(id)) break;
      projectId=id;
      rememberOutline();
      if (location.hash==="#project") {
        render();
        document.querySelector('.project-choice[aria-current="true"]')?.focus({preventScroll:true});
      } else location.hash="project";
      break;
    case "project-edit": editProject(projectById(id)); break;
      case "project-funding": {
      const project = projectById(id);
      if (!cloudEnabled || !canViewFunding(project, state.members[role])) break;
      
      control.disabled = true;
      try {
        await openProjectFunding(project, isAdmin(state, role), {
          rpc, modal, formBody, dialog, esc
        });
      } catch (error) {
        flash(error.message);
      } finally {
        control.disabled = false;
      }
      break;
    }
    case "project-delete": {
      const project = projectById(id);
      if (!project || !cloudEnabled || !isAdmin(state, role)) break;

      try {
        const records=await rpc("handoff_resources",{p_action:"read",p_data:{}});
        if(records.some(row=>row.project===id&&row.team===project.team&&row.kind==="cost")) {
          flash("此專案有經費紀錄，請保留專案。");
          break;
        }
      } catch(error) {
        flash("無法核對經費資料，請先確認 resources.sql 已安裝。");
        break;
      }
      if (Object.keys(project.atlas?.years??{}).length || project.atlas?.documents?.length || currentArrangements().some(a=>a.project===id) || state.tasks.some(task => task.project === id) ||
          state.workLogs.some(record => record.project === id)) {
        flash("此專案已有圖鑑、安排、工作或紀錄，無法刪除。");
        break;
      }

      const expected = versions.get(project.team);
      if (!Number.isInteger(expected)) {
        flash("請先重新整理工作台，再試一次。");
        break;
      }

      if (!window.confirm(`確定要刪除「${project.title}」？刪除後無法復原。`)) {
        break;
      }

      try {
        await cloudWrite(project.team, "project-delete", { id }, expected);
        if (scheduleFilter.project === id) scheduleFilter.project = "";
        if (logFilter.project === id) logFilter.project = "";
        render();
        if (!projectById(id)) flash("專案已刪除。");
      } catch (error) {
        render();
        flash(error.message);
      }
      break;
    }

    case "detail": details(taskById(id)); break;
    case "action": actionDialog(taskById(id),action); break;
    case "close": dialog.close(); break;
    case "export": report(); break;
    case "new-task": newTask(); break;
    case "new-project": newProject(); break;
    case "sample": {
      const input = dialog.querySelector("[name=value]");
      input.value = link;
      input.focus();
      break;
    }
    case "notice":
    case "read-all": {
      const next = structuredClone(state);
      const entries = next.notices.filter(notice => notice.role === role && (command === "read-all" || notice.id === id));
      entries.forEach(entry => entry.read = true);
      try {
        if (cloudEnabled) {
          for (const team of new Set(entries.map(entry=>taskTeam(taskById(entry.task))).filter(Boolean))) {
            await cloudWrite(team,"read",{id:command==="notice"?id:null});
          }
        } else save(next);
      } catch(error) {flash(error.message);}
      render();
      if (command === "notice" && entries.length) details(taskById(entries[0].task));
      break;
    }
  }
});

document.addEventListener("input", event => {
  const field = event.target;
  if (field.id === "outline-source") {
    outlineDraft().source = field.value;
    rememberOutline();
  }
  if (field.dataset.outlineField) {
    const draft = outlineDraft();
    const row = field.closest("[data-outline-row]");
    const entry = draft.entries.find(item => item.id === row.dataset.outlineRow);
    entry[field.dataset.outlineField] = field.value;
    if (field.dataset.outlineField === "after") refreshOutlineReadiness(draft);
    if (field.dataset.outlineField === "title") {
      for (const option of document.querySelectorAll(`select[data-outline-field="after"] option[value="${entry.id}"]`)) {
        option.textContent = entry.title || entry.heading;
      }
    }
    rememberOutline();
  }
});

document.addEventListener("change",event => {
  if(event.target.id==="outline-structured"){
    const draft=outlineDraft(),file=event.target.files[0];
    if(file)readStructureFile(file).then(text=>{
      draft.source=text;rememberOutline();if(page()==="outline"&&draft===outlineDraft())render();
    }).catch(err=>flash(err.message));
    return;
  }
  if (event.target.id === "outline-image") {
    chooseScreenshot(event.target.files[0]);
  }
  if (event.target.id === "outline-ignore-last") {
    outlineDraft().omitLast = event.target.checked;
    rememberOutline();
  }
  if (event.target.dataset.outlineSelect) {
    const id = event.target.dataset.outlineSelect;
    const draft = outlineDraft();
    draft.entries.find(entry => entry.id === id).selected = event.target.checked;
    rememberOutline();
    render();
    $(`[data-outline-select="${id}"]`).focus({preventScroll:true});
  }
  const target=event.target;
  const form=target.closest("form");
  if (form?.dataset.kind==="task") {
    if (target.name==="project") {
      updateTaskProject(form);
      picker(form,projectById(target.value));
    }
    else if (target.name==="category") {
      const custom=form.elements.categoryOther;
      custom.disabled=target.value!=="other";
      custom.closest("label").hidden=custom.disabled;
    } else updateConflicts(form);
    if(["category","urgent","calendarOnly"].includes(target.name))togglePicker(form);
    if(["owner","project"].includes(target.name))resources.bindHours(form,taskById(form.elements.id.value));
  }
  if (form?.dataset.kind==="arrangement" && target.name==="team") {
    form.querySelector("[data-arrangement-fields]").innerHTML=arrangementFields(target.value);
  }
  if (form?.dataset.kind==="worklog" && target.name==="logProject") {
    form.elements.logTask.innerHTML='<option value="">專案紀錄</option>'+options(state.tasks.filter(t=>t.project===target.value).map(t=>[t.id,workLabel(t)]));
  }
  if(form?.dataset.kind==="worklog"&&target.name==="logProject")filterLogTasks(form);
  if(target.id==="pick-logs" || target.matches("[data-log-choice]")){
    const choices=[...document.querySelectorAll("[data-log-choice]")];
    if(target.id==="pick-logs") for(const input of choices) input.checked=target.checked;
    const n=choices.filter(input=>input.checked).length;
    $("#pick-logs").checked=n>0 && n===choices.length;
    $("#pick-logs").indeterminate=n>0 && n<choices.length;
    $("#picked-total").textContent=`已選 ${n} 筆`;
    return;
  }
  if(target.id==="log-project") delete logFilter.task;
  if(form?.dataset.kind==="worklog" && ["logProject","logTask"].includes(target.name) && !form.elements.id.value) {
    const task=taskById(form.elements.logTask.value);
    const defaults=logDefaults(task);
    for(const key of ["title","location","section"]) {
      const input=form.elements[key];
      if(!input.value||input.value===input.defaultValue) input.value=input.defaultValue=defaults[key]??"";
    }
    $("#log-carry").innerHTML=carryButton(task?.id);
  }
  const filters={"schedule-kind":[scheduleFilter,"kind"],"schedule-project":[scheduleFilter,"project"],"schedule-owner":[scheduleFilter,"owner"],
    "schedule-urgent-filter":[scheduleFilter,"urgent"],"log-project":[logFilter,"project"],"log-date":[logFilter,"date"],"log-end":[logFilter,"end"],"log-author":[logFilter,"author"]};
  if (target.dataset.atlasFilter) { atlasView.setFilter(target.dataset.atlasFilter,target.value);return; }
  if (filters[target.id]) {
    if (target.id.startsWith("log-")) delete logFilter.record;
    const [filter,key]=filters[target.id];filter[key]=target.type==="checkbox"?target.checked:target.value;render();
  }
  if (event.target.id === "role") {
    if(dialog.open) dialog.close();
    role = event.target.value;
    state=scopeDemo(localState,role);
    projectId=state.projects.some(project=>project.id===projectId)?projectId:state.projects[0]?.id??"";
    scheduleFilter={project:"",owner:"",urgent:false,kind:""};
    libraryFilter={};
    logFilter={project:"",date:"",author:""};
    metric = "";
    render();
    if (page() === "notifications") flash(`已切換到${memberName(role)}的通知`);
  }
});
window.addEventListener("hashchange",() => {
  metric = "";
  if (dialog.open) dialog.close();
  if (page() === "outline") rememberOutline();
  const jumpingToAudit=page()==="project" && scrollAudit;
  render();
  if(jumpingToAudit) return;
  const evidence = page()==="atlas" && $("#atlas-evidence");
  if(evidence) evidence.scrollIntoView({block:"center"});
  else window.scrollTo(0,0);
});
window.addEventListener("storage", event => {
  if (!cloudEnabled && event.key===arrangementsKey) {
    refreshDemoArrangements();
    if (!dialog.open) render();
    return;
  }
  if (event.key !== key || !event.newValue) return;
  if (cloudEnabled || dialog.open) return;
  try {localState=demoWorkspace(JSON.parse(event.newValue),dateKey());state=scopeDemo(localState,role);render();}
  catch {}
});
const atlasView = createProjectAtlas({
  context: () => ({
    projects:[...state.projects,...archives()], archiveError:state.archiveError,archiveTeams:writeTeams().filter(t=>!t.overviewOnly),workLogs:state.workLogs, tasks:state.tasks.filter(t=>!calendarOnly(t)),
    canBudget:p=>canViewFunding(p,state.members[role]),
    memberName, role, badge, card, workTools, newTask, cloudEnabled, breakdown,picker,assignable:id=>roster(state,archiveById(id)?.team??projectTeam(id)),branchFor,
    store:cloud?.storage.from("handoff-atlas-files-v2"),
    putLocalMedia, getLocalMedia, mediaTypes,
    teams:state.teams, decisions:state.decisions, canEdit:atlasWritable, admin:isAdmin(state,role),
    version:(team,id) => archiveById(id)?.revision??(cloudEnabled ? versions.get(team) : (projectById(id)?.atlas?.revision ?? 0))
  }),
  esc, dateKey, modal, formBody, render, readMedia:fetchAttachment,
  openProject(id) {
    projectId=id;
    rememberOutline();
    location.hash="project";
  },
  openLog(record) {
    logFilter={project:record.project,date:"",author:"",record:record.id};
    location.hash="worklogs";
  },
  save:saveAtlas
});
const resources=createResources({
  context:()=>({state,role,branchFor,workLabel,arrangements:currentArrangements(),
    budget(project){
      if(!project||!canViewFunding(project,state.members[role]))return;
      return openProjectFunding(project,isAdmin(state,role),{rpc:resources.fundingRpc,modal,formBody,dialog,esc});
    }}),
  rpc,cloudEnabled,esc,options,modal,formBody,dateKey,render,goTo
});

let scrollAudit=false;
const allocationView=createBudget({esc,rpc,cloudEnabled,breakdown,modal,formBody,render,
  context:()=>({role,admin:isAdmin(state,role),
    funding:p=>resources.fundingRpc("handoff_project_funding",{p_team:p.team,p_project:p.id})})});
setInterval(()=>{
  const target=$("[data-countdown]");
  if(target)target.innerHTML=countdown(state.projects,esc);
},60000);
const atlasStyles=document.createElement("link");
atlasStyles.rel="stylesheet";
atlasStyles.href=new URL("./project-atlas.css?v=atlas1230r1",import.meta.url);
document.head.append(atlasStyles);
document.addEventListener("submit",event=>{
  if (!event.target.matches("[data-atlas-search]")) return;
  event.preventDefault();
  atlasView.setFilter("query",String(new FormData(event.target).get("query") ?? "").trim());
});

render();
if(cloudEnabled) void loadAccount();
