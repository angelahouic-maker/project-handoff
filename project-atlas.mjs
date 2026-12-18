const stages = {
  discovery: "需求與場域盤點",
  setup: "進駐與設備設定",
  validation: "場域驗證",
  delivery: "成果審查與交付"
};
const checks = {pending:"待查核", review:"審查中", passed:"已通過", retry:"待補正"};
const projectStates = {planning:"規劃中", active:"執行中", validation:"場域驗證中", closed:"已結案"};
const defaultSection = "計畫全案";

function httpsLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {}
  return "";
}

export function createProjectAtlas({context, esc, dateKey, modal, formBody, save, openProject, openLog, readMedia, render}) {
  let selection = {project:"", year:"", section:"", stage:"", check:""};
  let filters = {year:"", team:"", status:"", query:"", metric:"", layout:"cards"};
  const yearNow = () => String(Number(dateKey().slice(0,4))-1911);
  const atlas = project => project.overviewOnly ? {} : (project.atlas ?? {});
  const years = project => Object.keys(atlas(project).years ?? {}).sort();
  const projectLogs = project => project.overviewOnly ? [] : context().workLogs.filter(log => log.project === project.id);
  const control = (action,label,id="",active=null,details="") =>
    `<button type="button" class="atlas-control" data-command="atlas-${action}" data-id="${esc(id)}" ${active === null ? "" : `aria-pressed="${active}"`} ${details}>${esc(label)}</button>`;
  const linkButton = (action,label,id="",details="") =>
    `<button type="button" class="atlas-link" data-command="atlas-${action}" data-id="${esc(id)}" ${details}>${esc(label)}</button>`;
  const pill = (label,tone="") => `<span class="atlas-pill ${tone}">${esc(label)}</span>`;
  const field = (name,label,value="",max=120,required=false) =>
    `<label>${label}<input name="${name}" maxlength="${max}" value="${esc(value)}" ${required ? "required" : ""}></label>`;
  const area = (name,label,value="",max=1500) =>
    `<label>${label}<textarea name="${name}" rows="3" maxlength="${max}">${esc(value)}</textarea></label>`;
  const opts = (items,selected) => items.map(([value,label]) => `<option value="${esc(value)}" ${value===selected?"selected":""}>${esc(label)}</option>`).join("");
  const select = (name,label,items,selected) => `<label>${label}<select name="${name}">${opts(items,selected)}</select></label>`;
  const images = record => (record?.media ?? []).filter(file => ["image/png","image/jpeg","image/webp","image/gif"].includes(file.type));
  const photo = (record,file) => `<img alt="${esc(file.name)}" data-atlas-record="${esc(record.id)}" data-atlas-file="${esc(file.id)}">`;
  const prettyDate = value => value ? value.replace(/^(\d{4})-/, (_,year) => `${Number(year)-1911}/`).replace("-", "/") : "";
  const upcoming = point => {
    if (!point.due || point.status === "passed") return false;
    const start = Date.parse(dateKey()+"T00:00:00Z");
    const days = (Date.parse(point.due+"T00:00:00Z")-start)/86400000;
    return days >= 0 && days <= 30;
  };

  function projectStatus(project) {
    return projectStates[atlas(project).status] ?? "未設定";
  }

  function projectHelp(project) {
    const {tasks,decisions} = context();
    const work = tasks.filter(task => task.project === project.id);
    const decision = decisions.find(item => item.state === "pending" && work.some(task => task.id === item.task));
    const blocked = work.find(task => task.phase === "blocked");
    return atlas(project).help || (!project.overviewOnly ? decision?.question : "") || (blocked ? (!project.overviewOnly && blocked.problem) || blocked.title : "");
  }

  function nextCheck(project,year,upcomingOnly=false) {
    const selectedYears = Object.entries(atlas(project).years ?? {}).filter(([key]) => !year || key === year);
    return selectedYears.flatMap(([,item]) => item.sections.flatMap(section =>
      Object.values(section.stages).flatMap(stage => stage.checks ?? [])))
      .filter(point => point.due && point.status !== "passed" && (!upcomingOnly || upcoming(point)))
      .sort((a,b) => a.due.localeCompare(b.due))[0];
  }

  function cover(project) {
    const docs = projectLogs(project);
    const [recordId, fileId] = atlas(project).cover ?? [];
    const record = docs.find(entry => entry.id === recordId);
    const file = images(record).find(item => item.id === fileId);
    return file ? photo(record,file) : `<span class="atlas-cover-placeholder">${esc(project.title.slice(0,2))}</span>`;
  }

  function library() {
    const {projects,teams} = context();
    const possibleYears = [...new Set(projects.flatMap(years).concat(yearNow()))].sort();
    const scoped = projects.filter(project => {
      const dates = years(project);
      return (!filters.year || (dates.length ? dates.includes(filters.year) : filters.year === yearNow()))
        && (!filters.team || project.team === filters.team)
        && (!filters.status || projectStatus(project) === filters.status)
        && (!filters.query || `${project.title} ${project.goal ?? ""}`.toLowerCase().includes(filters.query.toLowerCase()));
    });
    const visible = scoped.filter(project => filters.metric === "help" ? projectHelp(project)
      : filters.metric === "due" ? Boolean(nextCheck(project,filters.year,true)) : true);
    const metric = (key,count,label,detail) => `<button class="atlas-metric" type="button" data-command="atlas-metric" data-id="${key}" aria-pressed="${filters.metric===key}">
      <span>${label}</span><strong>${count}</strong><small>${detail}</small></button>`;
    const filter = (name,label,items,value) => `<label>${label}<select data-atlas-filter="${name}">${opts(items,value)}</select></label>`;
    const cards = visible.map(project => {
      const next = nextCheck(project,filters.year);
      const y = filters.year || (years(project).includes(yearNow()) ? yearNow() : years(project).at(-1));
      const help = projectHelp(project);
      const team = teams.find(item=>item.id === project.team);
      return `<article class="atlas-card atlas-panel">${filters.layout === "cards" ? `<div class="atlas-cover">${cover(project)}</div>` : ""}
        <div class="atlas-card-body"><div class="atlas-inline">${pill(projectStatus(project))}${help ? pill("需主管協助","amber") : ""}</div>
          <h2>${esc(project.title)}</h2><p class="atlas-muted">${esc(team?.name ?? "")}${years(project).length ? " · "+esc(years(project).join("、"))+" 年" : ""}</p>
          <div class="atlas-next"><small>${next ? "下一個查核點" : "年度里程碑"}</small>
            <strong>${esc(next?.target || atlas(project).years?.[y]?.milestone || "待設定")}</strong>
            ${next ? `<span>${esc(prettyDate(next.due))}</span>` : ""}${help ? `<span class="atlas-help-text">${esc(help)}</span>` : ""}</div>
          ${linkButton("project","查看計畫 →",project.id)}</div></article>`;
    }).join("");
    return `<div class="atlas"><header class="atlas-heading"><h1>專案圖鑑</h1><p>查看完整計畫、近期查核與場域成果。</p></header>
      <div class="atlas-metrics">${metric("",scoped.length,"全部計畫","目前篩選範圍")}
        ${metric("help",scoped.filter(project=>projectHelp(project)).length,"需主管協助","待協調或決策")}
        ${metric("due",scoped.filter(project=>Boolean(nextCheck(project,filters.year,true))).length,"即將查核","未來 30 天")}</div>
      <form class="atlas-filters" data-atlas-search>
        ${filter("year","年度",[["","全部年度"],...possibleYears.map(y=>[y,y+" 年"])],filters.year)}
        ${filter("team","小組",[["","全部小組"],...teams.map(team=>[team.id,team.name])],filters.team)}
        ${filter("status","狀態",[["","全部狀態"],...Object.values(projectStates).map(status=>[status,status]),["未設定","未設定"]],filters.status)}
        <label>搜尋計畫<input type="search" name="query" value="${esc(filters.query)}"></label><button class="atlas-control" type="submit">搜尋</button>
      </form>
      <div class="atlas-row"><h2>計畫清單</h2><div class="atlas-inline">${control("layout","卡片","cards",filters.layout==="cards")}${control("layout","清單","list",filters.layout==="list")}</div></div>
      <div class="atlas-grid ${filters.layout === "list" ? "list" : ""}">${cards || '<p class="atlas-panel atlas-pad">沒有符合條件的專案。</p>'}</div></div>`;
  }

  function detail(project) {
    const {teams,canEdit} = context();
    const data = atlas(project);
    const planYears = data.years ?? {};
    const displayedYears = years(project);
    if (!displayedYears.length) displayedYears.push(yearNow());
    if (!displayedYears.includes(selection.year)) selection.year = displayedYears.includes(yearNow()) ? yearNow() : displayedYears.at(-1);
    const year = planYears[selection.year];
    const sections = year?.sections ?? [];
    if (!sections.some(item=>item.id === selection.section)) selection.section = sections[0]?.id ?? "";
    const section = sections.find(item=>item.id === selection.section);
    if (!Object.hasOwn(stages,selection.stage)) selection.stage = Object.keys(section?.stages ?? {})[0] ?? "validation";
    const stage = section?.stages[selection.stage];
    const points = stage?.checks ?? [];
    const point = points.find(item=>item.id === selection.check);
    const writable = !project.overviewOnly && canEdit(project.id);
    const help = projectHelp(project);
    const row = (item) => `<tr class="${item.id===selection.check ? "selected" : ""}"><th scope="row">
      ${item.code ? `<small>${esc(item.code)}</small>` : ""}${esc(item.target)}${item.due ? `<small>${esc(prettyDate(item.due))} 到期</small>` : ""}</th>
      <td>${esc(item.actual || "待填實測結果")}</td><td>${pill(checks[item.status] ?? checks.pending,item.status==="passed"?"":"amber")}</td>
      <td>${linkButton("check",item.id===selection.check ? "收合佐證 ↑" : "查看佐證 ↓",item.id,`aria-expanded="${item.id===selection.check}"`)}
      ${writable ? linkButton("edit-check","編輯",item.id) : ""}</td></tr>`;
    return `<div class="atlas"><div class="atlas-row atlas-back">${linkButton("home","← 專案圖鑑")}${writable ? control("settings","圖鑑設定") : ""}</div>
      <header class="atlas-heading"><div class="atlas-inline"><h1>${esc(project.title)}</h1>${pill(projectStatus(project))}</div>
        <p>${esc(teams.find(team=>team.id===project.team)?.name ?? "")}${project.goal ? " · "+esc(project.goal) : ""}</p></header>
      ${help ? `<div class="atlas-assist"><strong>需主管協助</strong><span>${esc(help)}</span></div>` : ""}
      <div class="atlas-row"><h2>年度里程碑</h2>${linkButton("flow","查看專案流程 →",project.id)}</div>
      <div class="atlas-years">${displayedYears.map(y=>`<button class="atlas-year atlas-panel" type="button" data-command="atlas-year" data-id="${y}" aria-pressed="${y===selection.year}">
        <strong>${esc(y)} 年</strong><span>${esc(planYears[y]?.milestone || "待設定")}</span></button>`).join("")}</div>
      ${project.overviewOnly ? '<p class="atlas-panel atlas-pad">目前可檢視計畫摘要。查核資料依小組權限開放。</p>' : `<div class="atlas-detail">
        <aside class="atlas-panel atlas-pad atlas-sections"><div class="atlas-row"><h2>計畫分項</h2>${writable ? linkButton("edit-section","新增") : ""}</div>
          ${sections.map(item=>control("section",item.name,item.id,item.id===selection.section)).join("") || '<p class="atlas-muted">尚未設定分項。</p>'}
          ${writable && section ? linkButton("edit-section","編輯分項",section.id) : ""}
        </aside>
        <div class="atlas-detail-body"><section class="atlas-panel atlas-pad">
          <div class="atlas-row"><h2>${esc(section?.name ?? defaultSection)}｜查核摘要</h2></div>
          <p class="atlas-muted">${esc(selection.year)} 年度</p>
          ${section ? `<div class="atlas-inline atlas-stages">${Object.entries(stages).map(([key,name])=>control("stage",name,key,key===selection.stage)).join("")}</div>
          <div class="atlas-stage"><strong>階段里程碑</strong><span>${esc(stage?.milestone || "待設定")}</span>
            ${writable ? linkButton("edit-stage","編輯里程碑") : ""}</div>
          ${points.length ? `<div class="atlas-table"><table><thead><tr><th scope="col">原訂查核目標</th><th scope="col">實際結果</th><th scope="col">查核狀態</th><th scope="col">成果與佐證</th></tr></thead><tbody>${points.map(row).join("")}</tbody></table></div>` :
            '<p class="atlas-muted">這個階段尚無查核點。</p>'}
          ${writable ? control("edit-check","新增查核點") : ""}` : '<p class="atlas-muted">新增分項後即可設定各階段的里程碑及查核點。</p>'}
        </section>${point ? evidence(project,point) : ""}</div></div>`}</div>`;
  }

  function evidence(project,point) {
    const record = projectLogs(project).find(item=>item.id===point.record);
    return `<section class="atlas-panel atlas-pad" id="atlas-evidence"><h2>${esc(point.target)}｜查核佐證</h2>
      <div class="atlas-evidence">
        <div><h3>執行照片</h3><div class="atlas-photos">${images(record).map(file=>photo(record,file)).join("") || '<p class="atlas-muted">尚無關聯照片。</p>'}</div>
          ${record ? linkButton("log","開啟原始工作紀錄 →",record.id) : '<p class="atlas-muted">尚無可檢視的來源紀錄。</p>'}</div>
        <div><h3>執行論述</h3><p class="atlas-text">${esc(point.summary || record?.result || record?.activity || "尚未填寫。")}</p></div>
        <div><h3>交付檔案</h3>${(point.files ?? []).map(file => {
          const url = httpsLink(file.url);
          return `<p>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(file.name || "開啟檔案")} ↗</a>` : esc(file.name)}
            ${pill(file.state || "待提交","amber")}</p>`;
        }).join("") || '<p class="atlas-muted">尚未設定交付檔案。</p>'}</div>
      </div></section>`;
  }

  function view() {
    const project = context().projects.find(item=>item.id===selection.project);
    return project ? detail(project) : library();
  }

  function editor(kind,id) {
    const {projects,canEdit,version} = context();
    const project = projects.find(item=>item.id===selection.project);
    if (!project || project.overviewOnly || !canEdit(project.id)) return;
    const data = atlas(project);
    const year = data.years?.[selection.year];
    const section = year?.sections.find(item=>item.id === (kind==="section" ? id : selection.section));
    const stage = section?.stages[selection.stage];
    const point = stage?.checks.find(item=>item.id===id);
    const docs = projectLogs(project);
    const fileStates = ["草稿","待提交","已提交","已確認"];
    const fileValues = [["","未設定"],...fileStates.map(name=>[name,name])];
    const hidden = Object.entries({project:project.id,expected:version(project.team,project.id),year:selection.year,section:selection.section,stage:selection.stage,id,kind})
      .map(([name,value])=>`<input type="hidden" name="${name}" value="${esc(value)}">`).join("");
    let fields, title;
    if (kind === "settings") {
      title="圖鑑設定";
      const media = docs.flatMap(record=>images(record).map(file=>[JSON.stringify([record.id,file.id]),`${record.title}｜${file.name}`]));
      fields = select("status","計畫狀態",[["","未設定"],...Object.entries(projectStates)],data.status)
        + field("help","需主管協助事項",data.help,240)
        + select("cover","計畫封面",[["","使用計畫字首"],...media],data.cover ? JSON.stringify(data.cover) : "")
        + `<label>設定年度（民國）<input type="number" name="editYear" min="1" max="999" value="${esc(selection.year)}" required></label>`
        + `<p class="muted">輸入已有年度可更新該年度里程碑，輸入新年度可新增。</p>`
        + field("milestone","年度里程碑",year?.milestone,180);
    } else if (kind === "section") {
      title=id ? "編輯計畫分項" : "新增計畫分項";
      fields=field("name","分項名稱",section?.name,100,true);
    } else if (kind === "stage") {
      if (!section) return;
      title="編輯階段里程碑";
      fields=field("milestone","階段里程碑",stage?.milestone,180,true);
    } else {
      if (!section) return;
      title=id ? "編輯查核點" : "新增查核點";
      fields=field("code","查核點編號",point?.code,40)
        + field("target","原訂查核目標",point?.target,180,true)
        + `<label>預定查核日<input name="due" type="date" value="${esc(point?.due)}"></label>`
        + area("actual","實際結果",point?.actual,600)
        + select("status","查核狀態",Object.entries(checks),point?.status ?? "pending")
        + select("record","關聯工作紀錄",[["","尚未關聯"],...docs.map(log=>[log.id,`${log.date ?? ""}｜${log.title}`])],point?.record)
        + area("summary","執行論述",point?.summary)
        + [0,1,2].map(index => {
          const file = point?.files?.[index];
          return `<fieldset><legend>交付檔案 ${index+1}</legend>${field("fileName"+index,"檔名",file?.name,120)}
            <label>連結 <input type="url" name="fileUrl${index}" maxlength="1500" value="${esc(file?.url)}" placeholder="https://"></label>
            ${select("fileState"+index,"檔案狀態",fileValues,file?.state)}</fieldset>`;
        }).join("");
    }
    modal(title,formBody(hidden+fields,"儲存","atlas-save"));
    const form=document.querySelector('form[data-kind="atlas-save"]');
    if (kind==="settings") {
      form.elements.editYear.addEventListener("change",event=>{
        form.elements.milestone.value=data.years?.[event.target.value]?.milestone ?? "";
      });
    }
  }

  async function submit(fields) {
    const val = key => String(fields.get(key) ?? "").trim();
    const {projects,canEdit} = context();
    const project = projects.find(item=>item.id===val("project"));
    if (!project || project.overviewOnly || !canEdit(project.id)) throw new Error("沒有編輯此圖鑑的權限。");
    const data = structuredClone(atlas(project));
    data.years ??= {};
    const kind = val("kind");
    const yearKey = kind==="settings" ? val("editYear") : val("year");
    if (!/^[1-9]\d{0,2}$/.test(yearKey)) throw new Error("請輸入有效民國年度。");
    const year = data.years[yearKey] ??= {milestone:"",sections:[]};
    const id = val("id");
    let selectedSection = val("section");
    let selectedCheck = "";
    if (kind === "settings") {
      let image;
      if (val("cover")) {
        image = JSON.parse(val("cover"));
        const record = projectLogs(project).find(log=>log.id===image[0]);
        if (!images(record).some(file=>file.id===image[1])) throw new Error("封面必須是此專案的工作紀錄照片。");
      }
      data.cover=image ?? [];
      data.help=val("help");
      data.status=Object.hasOwn(projectStates,val("status")) ? val("status") : "";
      year.milestone=val("milestone");
    } else if (kind === "section") {
      const name = val("name");
      if (!name || name.length>100) throw new Error("請輸入分項名稱。");
      if (year.sections.some(item=>item.id!==id && item.name===name)) throw new Error("同年度已有同名分項。");
      if (id) {
        const section = year.sections.find(item=>item.id===id);
        if (!section) throw new Error("找不到分項。");
        section.name=name;
      } else {
        selectedSection=crypto.randomUUID();
        year.sections.push({id:selectedSection,name,stages:{}});
      }
    } else {
      const section = year.sections.find(item=>item.id===selectedSection);
      const stageKey = val("stage");
      if (!section || !Object.hasOwn(stages,stageKey)) throw new Error("找不到分項或階段。");
      const stage = section.stages[stageKey] ??= {milestone:"",checks:[]};
      if (kind === "stage") stage.milestone=val("milestone");
      else if (kind === "check") {
        const target = val("target");
        const status = val("status");
        const actual = val("actual");
        const record = val("record");
        if (!target || !Object.hasOwn(checks,status) || (status==="passed" && !actual)) throw new Error("請填寫查核目標。標為已通過時需填寫實際結果。");
        if (record && !projectLogs(project).some(log=>log.id===record)) throw new Error("請選擇本專案的工作紀錄。");
        const files = [0,1,2].map(index=>({name:val("fileName"+index),url:val("fileUrl"+index),state:val("fileState"+index)}))
          .filter(file=>file.name || file.url);
        if (files.some(file=>file.url && !httpsLink(file.url))) throw new Error("交付檔案請使用 HTTPS 連結。");
        selectedCheck=id || crypto.randomUUID();
        const point = {id:selectedCheck,code:val("code"),target,due:val("due"),actual,status,record,summary:val("summary"),files};
        const index = stage.checks.findIndex(item=>item.id===id);
        if (id && index<0) throw new Error("找不到這個查核點。");
        if (index<0) stage.checks.push(point);
        else stage.checks[index]=point;
      } else throw new Error("無法辨識圖鑑表單。");
    }
    if (new Blob([JSON.stringify(data)]).size>262144) throw new Error("圖鑑內容已達 256 KB，請縮短摘要。");
    await save(project,data,val("expected"));
    selection={project:project.id,year:yearKey,section:selectedSection,stage:val("stage"),check:selectedCheck};
  }

  function command(action,id) {
    const {projects,workLogs} = context();
    switch(action) {
      case "settings": case "edit-section": case "edit-stage": case "edit-check":
        editor(action.replace(/^edit-/,""),id);return;
      case "flow": openProject(id);return;
      case "log": {
        const record = workLogs.find(log=>log.id===id && log.project===selection.project);
        if (record) openLog(record);
        return;
      }
      case "home": selection.project="";break;
      case "project":
        if (!projects.some(project=>project.id===id)) return;
        selection={project:id,year:filters.year,section:"",stage:"",check:""};break;
      case "year": selection.year=id;selection.section="";selection.stage="";selection.check="";break;
      case "section": selection.section=id;selection.stage="";selection.check="";break;
      case "stage": selection.stage=id;selection.check="";break;
      case "check": selection.check=selection.check===id?"":id;break;
      case "metric": filters.metric=filters.metric===id?"":id;break;
      case "layout": filters.layout=id==="list"?"list":"cards";break;
      default: return;
    }
    render();
    const controls = document.querySelectorAll(`[data-command="atlas-${action}"]`);
    [...controls].find(control=>control.dataset.id===id)?.focus({preventScroll:true});
    if (action==="project" || action==="home") {
      const heading=document.querySelector(".atlas h1");
      heading?.setAttribute("tabindex","-1");
      heading?.focus();
      window.scrollTo(0,0);
    }
  }

  function setFilter(name,value) {
    if (!["year","team","status","query"].includes(name)) return;
    filters[name]=value;
    render();
    document.querySelector(`[data-atlas-filter="${name}"], [data-atlas-search] [name="${name}"]`)?.focus({preventScroll:true});
  }

  async function hydrate(root,mediaUrls) {
    const records = context().workLogs;
    await Promise.all([...root.querySelectorAll("img[data-atlas-file]")].map(async img=>{
      const record = records.find(log=>log.id===img.dataset.atlasRecord);
      const file = images(record).find(image=>image.id===img.dataset.atlasFile);
      if (!file) return;
      try {
        const blob = await readMedia(file);
        if (!img.isConnected) return;
        const url = URL.createObjectURL(blob);
        mediaUrls.set(img,url);
        img.src=url;
      } catch {
        if (!img.isConnected) return;
        const message=document.createElement("span");
        message.className="atlas-photo-unavailable";
        message.textContent="暫時無法讀取圖片";
        img.replaceWith(message);
      }
    }));
  }

  return {view,command,submit,setFilter,hydrate};
}
