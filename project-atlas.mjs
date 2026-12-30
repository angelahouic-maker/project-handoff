import {linkedIds, setLinks} from "./planning.mjs?v=matrix1";
const defaults = {
  discovery: "需求與場域盤點",
  setup: "進駐與設備設定",
  validation: "場域驗證",
  delivery: "成果審查與交付",
};
const checks = { pending: "待查核", review: "審查中", passed: "已通過", retry: "待補正" };
const projectStates = { planning: "規劃中", active: "執行中", validation: "場域驗證中", closed: "已結案" };

function httpsLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {}
  return "";
}

export function createProjectAtlas({
  context,
  esc,
  dateKey,
  modal,
  formBody,
  save,
  openProject,
  openLog,
  readMedia,
  render,
}) {
  let selection = { project: "", year: "", section: "", stage: "", check: "" };
  let filters = { year: "", team: "", status: "", query: "", metric: "", layout: "cards" };
  const yearNow = () => String(Number(dateKey().slice(0, 4)) - 1911);
  const atlas = (project) => (project.overviewOnly ? {} : (project.atlas ?? {}));
  const years = (project) => Object.keys(atlas(project).years ?? {}).sort((a, b) => Number(a) - Number(b));
  const projectLogs = (project) =>
    project.overviewOnly ? [] : context().workLogs.filter((log) => log.project === project.id);
  const control = (action, label, id = "", active = null, details = "") =>
    `<button type="button" class="atlas-control" data-command="atlas-${action}" data-id="${esc(id)}" ${active === null ? "" : `aria-pressed="${active}"`} ${details}>${esc(label)}</button>`;
  const linkButton = (action, label, id = "", details = "") =>
    `<button type="button" class="atlas-link" data-command="atlas-${action}" data-id="${esc(id)}" ${details}>${esc(label)}</button>`;
  const pill = (label, tone = "") => `<span class="atlas-pill ${tone}">${esc(label)}</span>`;
  const field = (name, label, value = "", max = 120, required = false) =>
    `<label>${label}<input name="${name}" maxlength="${max}" value="${esc(value)}" ${required ? "required" : ""}></label>`;
  const area = (name, label, value = "", max = 1500) =>
    `<label>${label}<textarea name="${name}" rows="3" maxlength="${max}">${esc(value)}</textarea></label>`;
  const opts = (items, selected) =>
    items
      .map(
        ([value, label]) =>
          `<option value="${esc(value)}" ${value === selected ? "selected" : ""}>${esc(label)}</option>`,
      )
      .join("");
  const select = (name, label, items, selected) =>
    `<label>${label}<select name="${name}">${opts(items, selected)}</select></label>`;
  const images = (record) =>
    (record?.media ?? []).filter((file) =>
      ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type),
    );
  const photo = (record, file) =>
    `<img alt="${esc(file.name)}" data-atlas-record="${esc(record.id)}" data-atlas-file="${esc(file.id)}">`;
  const prettyDate = (value) =>
    value ? value.replace(/^(\d{4})-/, (_, year) => `${Number(year) - 1911}/`).replace("-", "/") : "";
  const upcoming = (point) => {
    if (!point.due || point.status === "passed") return false;
    const start = Date.parse(dateKey() + "T00:00:00Z");
    const days = (Date.parse(point.due + "T00:00:00Z") - start) / 86400000;
    return days >= 0 && days <= 30;
  };

  const titles = {
    group: "子項設定",
    assign: "歸類工作",
    media: "執行影像",
    report: "計畫文件與工作產出",
  };
  const extras = Object.keys(titles);
  const yearStates = [
    ["", "未設定"],
    ["規劃中", "規劃中"],
    ["進行中", "進行中"],
    ["已完成", "已完成"],
    ["延遲", "延遲"],
  ];
  const phaseList = (data) => (data.phases?.length ? Object.fromEntries(data.phases) : defaults);
  const dateInput = (name, label, value) =>
    `<label>${label}<input type="date" name="${name}" value="${esc(value)}"></label>`;
  const upload = (label, accept) =>
    `<label>${label}（最多 20 MB）<input type="file" name="upload" accept="${accept}"></label>`;
  const regular = (task) => !task.urgent && task.category !== "presentation";
  const projectWork = (p) => context().tasks.filter((t) => t.project === p.id && regular(t));
  const branches = (section) => section?.groups ?? [];
  const allGroups = (data) => Object.values(data.years ?? {}).flatMap((y) => y.sections.flatMap(branches));
  const assigned = (group, id) => group.items?.find((item) => item.id === id);
  const labelsOf = (data) => Object.entries(phaseList(data));
  const removeBox =
    '<label class="inline-label"><input type="checkbox" name="unlink">解除本筆關聯（保留來源檔案）</label>';
  const orderField = (index, count) =>
    `<label>顯示順序<input name="position" type="number" min="1" max="${count}" value="${index + 1}" required></label>`;
  function insertAt(items, value, position) {
    items.splice(Math.max(0, Number(position) - 1), 0, value);
  }

  // Reuse the uploaded object when retrying the same form after a failed metadata save.
  const storedFiles = new WeakMap();
  async function storeFile(project, file, kind) {
    const { role, store, cloudEnabled, putLocalMedia, mediaTypes } = context();
    const allowed = kind === "poster" ? mediaTypes.filter((t) => t.startsWith("image/")) : mediaTypes;
    const documentType = /\.(pdf|docx|pptx|xlsx)$/i.test(file.name);
    if (
      !file.size ||
      file.size > 20971520 ||
      !(allowed.includes(file.type) || (kind === "report" && documentType))
    ) {
      throw new Error("請檢查檔案格式及大小，單檔最多 20 MB。");
    }
    const prior = storedFiles.get(file);
    if (prior?.path.startsWith(project.team + "/" + role + "/")) return prior;
    const id = crypto.randomUUID();
    const path = `${project.team}/${role}/${id}`;
    if (cloudEnabled) {
      const { error } = await store.upload(path, file, { upsert: false });
      if (error) throw new Error(error.message);
    } else await putLocalMedia(id, file);
    const saved = { id, path, name: file.name.slice(0, 240), type: file.type };
    storedFiles.set(file, saved);
    return saved;
  }

  async function loadFile(file) {
    const { cloudEnabled, store, getLocalMedia } = context();
    if (!cloudEnabled) {
      const blob = await getLocalMedia(file.id);
      if (!blob) throw new Error("這台裝置找不到檔案。");
      return blob;
    }
    const { data, error } = await store.download(file.path);
    if (error) throw new Error(error.message);
    return data;
  }

  function visual(file, record) {
    const attr = `data-atlas-file="${esc(file.id)}" ${record ? `data-atlas-record="${esc(record.id)}"` : `data-asset="${esc(JSON.stringify(file))}"`}`;
    return String(file.type).startsWith("video/")
      ? `<video ${attr} autoplay muted playsinline loop controls aria-label="${esc(file.name)}"></video>`
      : `<img ${attr} alt="${esc(file.name)}">`;
  }

  function latestDocuments(data) {
    return [...new Map((data.documents ?? []).map((d) => [d.series || d.id, d])).values()];
  }
  function documentLink(doc) {
    const url = httpsLink(doc.url);
    const name = doc.name + (doc.version ? " · " + doc.version : "");
    return url
      ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(name)} ↗</a>`
      : linkButton("download", name + " ↓", doc.id);
  }

  async function download(id, preview = false, projectId = selection.project) {
    const p = context().projects.find((p) => p.id === projectId && !p.overviewOnly);
    const doc = p && atlas(p).documents?.find((d) => d.id === id);
    if (!doc?.file) throw new Error("找不到檔案。");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await loadFile(doc.file));
    if (preview) {
      const body =
        doc.file.type === "application/pdf"
          ? `<iframe title="文件預覽" src="${a.href}" style="width:100%;height:62vh"></iframe>`
          : String(doc.file.type).startsWith("video/")
            ? `<video controls style="width:100%" src="${a.href}"></video>`
            : `<img style="width:100%" alt="文件預覽" src="${a.href}">`;
      modal(doc.name, body);
      document
        .querySelector("dialog[open]")
        .addEventListener("close", () => URL.revokeObjectURL(a.href), { once: true });
      return;
    }
    a.download = doc.file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }

  function extraFields(kind, id, project, data, section, stage) {
    const tasks =
      kind === "report"
        ? context().tasks.filter((t) => t.project === project.id && !t.overviewOnly)
        : projectWork(project);
    if (kind === "group")
      return field("name", "子項名稱", branches(section).find((g) => g.id === id)?.name, 100, true);
    if (kind === "assign") {
      return (
        select(
          "task",
          "工作項（重新歸類會移動原有工作）",
          [["", "請選擇工作項"], ...tasks.map((t) => [t.id, t.title])],
          id,
        ) + "<fieldset data-wbs-fields></fieldset>"
      );
    }
    if (kind === "media") {
      const files = projectLogs(project).flatMap((log) =>
        (log.media ?? []).map((file) => [JSON.stringify([log.id, file.id]), `${log.title} / ${file.name}`]),
      );
      const items = stage?.media ?? [];
      const index = items.findIndex((m) => m.id === id);
      const item = items[index];
      return (
        select(
          "source",
          "從工作紀錄簿選取",
          [["", "使用上傳檔案"], ...files],
          item?.ref && JSON.stringify(item.ref),
        ) +
        upload("或上傳照片、GIF、影片", context().mediaTypes.join(",")) +
        field("caption", "影像說明", item?.caption, 180) +
        orderField(item ? index : items.length, items.length + (item ? 0 : 1)) +
        (item ? removeBox : "")
      );
    }
    const doc = data.documents?.find((d) => d.id === id);
    return (
      field("name", "檔名或標題", doc?.name, 150) +
      field("version", "版本", doc?.version || "v1", 40, true) +
      area("changes", "修改摘要", "", 400) +
      select(
        "scope",
        "顯示範圍",
        [
          ["project", "全計畫（核定計畫書）"],
          ["year", "目前年度"],
          ...(section ? [["stage", "目前分項"]] : []),
        ],
        doc?.scope,
      ) +
      select(
        "task",
        "關聯工作（選填）",
        [["", "計畫文件"], ...tasks.map((t) => [t.id, t.title])],
        doc?.task,
      ) +
      upload("上傳 PDF、Office 文件或影像", ".pdf,.docx,.xlsx,.pptx," + context().mediaTypes.join(",")) +
      field("url", "或填入 HTTPS 文件連結", doc?.url, 1500) +
      (doc ? removeBox : "")
    );
  }

  function bindTask(project, id, branch) {
    const data = structuredClone(atlas(project));
    const groups = allGroups(data);
    const group = groups.find((g) => g.id === branch.group);
    if (branch.group && !group)
      throw new Error("請重新選擇子項。");
    for (const g of groups) g.items = (g.items ?? []).filter((item) => item.id !== id);
    if (group) {
      const parent = Object.values(data.years)
        .flatMap((y) => y.sections)
        .find((s) => branches(s).includes(group));
      const ids=linkedIds(branch);
      if (ids.some(key=>!Object.values(parent.stages??{}).some(m=>(!m.groupId||m.groupId===group.id)&&m.checks?.some(c=>c.id===key))))
        throw new Error("請重新選擇查核點。");
      const phase=Object.hasOwn(phaseList(data),branch.phase)?branch.phase:labelsOf(data)[0][0];
      const item={id,phase};
      setLinks(item,ids);
      group.items.push(item);
    }
    return data;
  }

  async function updateExtra(kind, { year, id, data, fields, val, project }) {
    const section = year.sections.find((s) => s.id === val("section"));
    const phase = val("stage");
    const file = fields.get("upload");
    const task = val("task");
    if (
      task &&
      !context().tasks.some(
        (t) =>
          t.project === project.id && !t.overviewOnly && t.id === task && (kind === "report" || regular(t)),
      )
    )
      throw new Error("請確認工作項目。");
    if (kind === "group") {
      const dest = year.sections.find((s) => s.id === val("parentSection"));
      if (!dest || !val("name")) throw new Error("請確認分項與子項名稱。");
      dest.groups ??= [];
      const group = id ? branches(section).find((g) => g.id === id) : { id: crypto.randomUUID(), items: [] };
      if (!group) throw new Error("找不到子項。");
      if (id && dest !== section) {
        if (Object.values(section.stages??{}).some(m=>m.groupId===id)) throw Error("請先移轉子項的里程碑。");
        if (indicators(group).some(k=>k.points.length) || group.items.some((i) => i.check)) throw new Error("請先解除工作與 KPI 的查核點連結，再移動子項。");
        section.groups = section.groups.filter((g) => g.id !== id);
      }
      if (!id || section !== dest) dest.groups.push(group);
      Object.assign(group, {
        name: val("name"),
        owner: val("nodeOwner"),
        description: val("nodeDescription"),
      });
      map.open?.add(dest.id);
      map.open?.add(group.id);
    } else if (kind === "assign") {
      if (!task) throw new Error("請先建立工作。");
      data.years = bindTask(project, task, {
        group: val("group"),
        phase: val("phase"),
        checkIds: fields.getAll("wbsCheck"),
      }).years;
      if (map.id === project.id) {
        const parent = year.sections.find((s) => branches(s).some((g) => g.id === val("group")));
        if (parent) {
          map.open.add(parent.id);
          map.open.add(val("group"));
        }
        map.task = "";
      }
    } else if (kind === "media") {
      if (!section || !Object.hasOwn(phaseList(data), phase)) throw new Error("請選擇分項。");
      const stage = (section.stages[phase] ??= { checks: [] });
      const item = stage.media?.find((m) => m.id === id) ?? { id: crypto.randomUUID() };
      stage.media = (stage.media ?? []).filter((m) => m.id !== id);
      if (fields.has("unlink")) return;
      if (file?.size) {
        item.file = await storeFile(project, file, "media");
        delete item.ref;
      } else if (val("source")) {
        item.ref = JSON.parse(val("source"));
        delete item.file;
      } else if (!item.file) throw new Error("請選取工作紀錄影像或上傳新檔案。");
      item.caption = val("caption");
      insertAt(stage.media, item, val("position"));
    } else if (kind === "report") {
      data.documents ??= [];
      const previous = data.documents.find((d) => d.id === val("previous"));
      if (id || fields.has("unlink") || (val("previous") && !previous)) throw Error("請從文件庫新增版本。");
      const version = val("version");
      if (!version) throw Error("請填寫版本。");
      if (previous && (previous.task || "") !== task) throw Error("新版本須關聯同一工作。");
      if (
        previous &&
        data.documents.some(
          (d) =>
            (d.series || d.id) === (previous.series || previous.id) &&
            d.version?.trim().toLowerCase() === version.toLowerCase(),
        )
      )
        throw Error("版號已存在。");
      const doc = { id: crypto.randomUUID() };
      if (previous && fields.has("restore")) {
        if (previous.file) doc.file = previous.file;
        else if (httpsLink(previous.url)) doc.url = httpsLink(previous.url);
        else throw Error("找不到可還原的來源。");
        doc.restoredFrom = previous.id;
      } else if (file?.size) doc.file = await storeFile(project, file, "report");
      else if (httpsLink(val("url"))) doc.url = httpsLink(val("url"));
      else throw Error("請選擇檔案或填入 HTTPS 連結。");
      doc.summary = val("changes");
      data.documents.push({
        ...doc,
        series: previous?.series || previous?.id || doc.series || doc.id,
        actor: context().role,
        at: Date.now(),
        name: val("name") || doc.file?.name || "開啟文件",
        version: val("version"),
        scope: val("scope"),
        year: val("year"),
        section: val("section"),
        phase,
        task,
      });
    }
  }

  // KPI belongs to a subproject. Keep references to stable IDs, including the exact document version.
  const operators = { ge: "≥", le: "≤", eq: "=" };
  const indicators = group => group?.kpis ?? [];
  const annualGroups = year => (year?.sections ?? []).flatMap(branches);
  function result(k) {
    return score({...k,rule: k.op==="ge"?"gte":k.op==="le"?"lte":"eq"});
  }
  function scoreLabel(list) {
    const count = list.filter(k => result(k) === "達標").length;
    return list.length ? `KPI 達標 ${count}/${list.length}（${Math.round(100*count/list.length)}%）` : "KPI 尚未設定";
  }
  function sources(project, section, group, year=selection.year) {
    const tasks = projectWork(project).filter(t => assigned(group,t.id));
    const stages = Object.entries(section.stages ?? {}).filter(([,m])=>!m.groupId||m.groupId===group.id);
    const points = stages.flatMap(([phase,stage]) =>
      (stage.checks ?? []).map(c => ({...c, phase, milestone:stage.milestone})));
    const annual = atlas(project).years?.[year];
    return { tasks, points, moments:(annual?.moments??[]).filter(m=>!m.atlasTrash), docs:atlas(project).documents ?? [], logs:projectLogs(project) };
  }
  function editIndicator(project, groupId, id) {
    if (!project || project.overviewOnly || !context().canEdit(project.id)) return;
    const year = atlas(project).years?.[selection.year];
    const section = year?.sections.find(s => branches(s).some(g => g.id === groupId));
    const group = branches(section).find(g => g.id === groupId);
    if (!group) throw Error("請重新選擇子項。");
    const k = indicators(group).find(i => i.id === id) ?? {};
    const src = sources(project, section, group);
    const box = (key,label,title) => {
      const rows = src[key].map(item => `<label><input type="checkbox" name="${key}" value="${esc(item.id)}"
        ${k[key]?.includes(item.id) ? "checked" : ""}> ${esc(title(item))}</label>`);
      const missing = k[key]?.filter(ref=>!src[key].some(item=>item.id===ref)) ?? [];
      if (missing.length) rows.push(`<p>有 ${missing.length} 筆來源已移動或移除，儲存時將解除失效關聯。</p>`);
      return `<fieldset class="collaborators"><legend>${label}（可複選）</legend>${rows.join("") || "尚無資料"}</fieldset>`;
    };
    const hidden = { project:project.id, year:selection.year, section:section.id, groupId, id,
      expected:context().version(project.team,project.id), kind:"kpi" };
    const number = (key,label,required) => `<label>${label}<input type="number" name="${key}" step="any" value="${esc(k[key])}" ${required?"required":""}></label>`;
    modal((id?"編輯":"新增")+" KPI",formBody(
      Object.entries(hidden).map(([key,v])=>`<input type="hidden" name="${key}" value="${esc(v)}">`).join("")+
      `<b>${esc(selection.year)} 年 ／ ${esc(section.name)} ／ ${esc(group.name)}</b>`+
      field("code","指標編號",k.code,32)+field("name","成果指標 *",k.name,100,true)+
      select("op","判定方式",Object.entries(operators),k.op)+number("target","目標值 *",true)+
      field("unit","單位（如 cm、%、份）",k.unit,15)+number("actual","實測值（留空為待驗證）",false)+
      dateInput("due","預計達成日",k.due)+
      box("tasks","本子項工作",t=>t.title)+
      box("moments","年度里程碑歷程",m=>m.date+" · "+m.title)+
      box("points","子項里程碑與查核點",p=>[p.milestone,p.code,p.target].filter(Boolean).join(" ／ "))+
      box("docs","成果文件版本",d=>[d.name,d.version].filter(Boolean).join(" · "))+
      box("logs","工作紀錄",l=>[l.date,l.title].filter(Boolean).join(" · "))+
      area("note","實測說明、未達標原因及改善措施",k.note,700)+
      (id?'<label class="inline-label"><input name="removeKpi" type="checkbox">刪除此 KPI，保留原始工作與佐證</label>':""),
      "儲存","atlas-save"));
  }
  function writeIndicator(project, year, id, fields, val) {
    const section = year.sections.find(s=>s.id===val("section"));
    const group = branches(section).find(g=>g.id===val("groupId"));
    if (!group) throw Error("找不到子項，請重新整理。");
    const list = group.kpis ??= [];
    const index = list.findIndex(k=>k.id===id);
    if (id && index<0) throw Error("指標已移除。");
    if (id && fields.has("removeKpi")) {
      if (!confirm("確定刪除這個 KPI？")) throw Error("已取消刪除。");
      list.splice(index,1);
      return;
    }
    const k = { id:id||crypto.randomUUID(),name:val("name"),code:val("code"),op:val("op"),
      target:val("target"),actual:val("actual"),unit:val("unit"),due:val("due"),note:val("note") };
    if (!k.name || !k.target || !Object.hasOwn(operators,k.op) ||
        ![k.target,k.actual].every(n=>Number.isFinite(Number(n)))) throw Error("請確認指標名稱、目標與實測數字。");
    if(k.code && list.some(other=>other.id!==id && other.code===k.code)) throw Error("此子項已有相同編號。");
    for (const [key,items] of Object.entries(sources(project,section,group,val("year")))) {
      k[key] = [...new Set(fields.getAll(key))];
      if (k[key].some(ref=>!items.some(item=>item.id===ref))) throw Error("關聯項目已變更，請重新開啟表單。");
    }
    if (id) {
      const archived = (year.moments ?? []).filter(m => m.atlasTrash && list[index].moments?.includes(m.id));
      k.moments.push(...archived.map(m => m.id));
    }
    if (id) list[index]=k;
    else list.push(k);
    selection.kpi=k.id;
  }

  function logEvidence(record) {
    const project = context().projects.find(p=>p.id===record.project);
    if (!project || project.overviewOnly || !context().canEdit(project.id)) return;
    const options = Object.entries(atlas(project).years??{}).flatMap(([year,annual])=>
      annualGroups(annual).flatMap(group=>indicators(group).map(k=>({year,group,k}))));
    if (!options.length) throw Error("請先到專案流程建立子項 KPI。");
    const rows = options.map(({year,group,k})=>
      `<label><input type="checkbox" name="indicator" value="${esc(k.id)}" ${k.logs.includes(record.id)?"checked":""}>
      ${esc(year)} 年 ／ ${esc(group.name)} ／ ${esc(k.name)}</label>`).join("");
    modal("連結 KPI 佐證",formBody(`
      <input type="hidden" name="project" value="${esc(project.id)}">
      <input type="hidden" name="expected" value="${esc(context().version(project.team,project.id))}">
      <input type="hidden" name="record" value="${esc(record.id)}">
      <b>${esc(record.title)}</b><p>勾選要引用本紀錄的指標。實測值請在 KPI 編輯頁確認。</p>
      <fieldset class="collaborators"><legend>子項成果</legend>${rows}</fieldset>`,"儲存","log-evidence"));
  }
  async function saveLogEvidence(fields) {
    const project=context().projects.find(p=>p.id===fields.get("project"));
    const id=fields.get("record");
    if (!project || project.overviewOnly || !context().canEdit(project.id) ||
        !projectLogs(project).some(l=>l.id===id)) throw Error("找不到可連結的紀錄。");
    const data=structuredClone(atlas(project));
    const selected=new Set(fields.getAll("indicator"));
    for (const k of allGroups(data).flatMap(indicators)) {
      const ids=new Set(k.logs);
      if (selected.has(k.id)) ids.add(id);
      else ids.delete(id);
      k.logs=[...ids];
    }
    if (new Blob([JSON.stringify(data)]).size > 262144) throw Error("圖鑑內容已達 256 KB，請縮短摘要。");
    await save(project,data,fields.get("expected"));
  }
  function outcomeTable(project,section,group,review=false) {
    const src = sources(project,section,group);
    const edit = !review && context().canEdit(project.id);
    const list = indicators(group);
    const linked = (k,key,display) => (k[key]??[]).map(id=>{
      const entry = src[key].find(item=>item.id===id);
      return entry ? display(entry) : "<small>來源已移動或移除，請重新關聯</small>";
    }).join("<br>");
    const rows = list.map(k=>{
      const moments = linked(k,"moments",m=>linkButton("kpi-moment",m.date+" · "+m.title,m.id));
      const points = linked(k,"points",p=>linkButton("kpi-check",
        [p.milestone,p.code,p.target,p.due,checks[p.status]].filter(Boolean).join(" · "),p.id));
      const proof = [linked(k,"docs",documentLink),linked(k,"logs",l=>linkButton("log",l.title,l.id))];
      const work = linked(k,"tasks",t=>`<button class="atlas-link" data-command="detail" data-id="${esc(t.id)}">${esc(t.title)}</button>`);
      const label = result(k);
      return `<tr class="${selection.kpi===k.id?"kpi-active":""}">
        <th>${linkButton("kpi-focus",[k.code,k.name].filter(Boolean).join(" "),k.id)}
        <small>${esc(k.due)}</small>${edit?linkButton("kpi-edit","編輯",k.id):""}</th>
        <td>${esc(operators[k.op])} ${esc(k.target)} ${esc(k.unit)}</td>
        <td>${k.actual!==""?esc(k.actual)+" "+esc(k.unit):"—"}<br>${pill(label,label==="達標"?"":"amber")}</td>
        <td>${work||"—"}</td><td>${[moments,points].filter(Boolean).join("<br>")||"—"}</td><td>${proof.filter(Boolean).join("<br>")||"待補"}</td></tr>
        ${k.note?`<tr><td colspan="6">執行說明　${esc(k.note)}</td></tr>`:""}`;
    }).join("");
    return `<div class="atlas-row"><h3>${esc(group.name)} ｜ ${scoreLabel(list)}</h3>
      ${edit?control("kpi-new","＋ 新增 KPI",group.id):""}</div>
      ${rows?`<div class="kpi-scroll"><table><thead><tr><th>成果指標</th><th>目標</th><th>實測</th><th>關聯工作</th><th>里程碑與查核</th><th>成果佐證</th></tr></thead><tbody>${rows}</tbody></table></div>`:""}
      ${review?"":`<div class="atlas-inline">人力配置　${src.tasks.map(t=>context().memberName(t.owner)+" · "+esc(t.title)).join(" ／ ")||"尚無工作"}
      ${project.archive?"":`<button class="atlas-link" data-command="res-workload" data-id="${esc(project.id)}">人員負荷模擬</button>`}</div>`}`;
  }
  // Existing Supabase snapshots use section.stages as keyed containers.
  // A new container represents exactly one milestone, owned by groupId.
  function milestones(project,section,group) {
    const editable=context().canEdit(project.id);
    const action=(kind,label,key="",id="")=>editable
      ? control("audit",label,id,null,`data-editor="${kind}" data-section="${esc(section.id)}" data-group="${esc(group?.id)}" data-phase="${esc(key)}"`) : "";
    const rows=Object.entries(section.stages??{}).filter(([,entry])=>
      (!entry.groupId || entry.groupId===group?.id) && (entry.milestone || entry.checks?.length || entry.targetDate));
    const cards=rows.map(([key,entry])=>{
      const points=entry.checks??[];
      const body=points.map(point=>{
        const kpis=branches(section).flatMap(indicators).filter(k=>k.points?.includes(point.id));
        const work=relatedWork(project,section,key).filter(({item})=>linkedIds(item).includes(point.id));
        return `<tr><th>${esc([point.code,point.target].filter(Boolean).join(" "))}
          <small>${work.map(({task})=>esc(task.title)).join("、")}</small>
          ${action("check","編輯",key,point.id)}</th>
          <td>${esc(prettyDate(point.due)||"待定")}</td>
          <td>${kpis.map(k=>linkButton("kpi-focus",k.name+" "+operators[k.op]+" "+k.target+" "+k.unit,k.id)).join("<br>")||"—"}</td>
          <td>${esc(point.actual||kpis.map(k=>k.actual!==""?k.actual+" "+k.unit:"待驗證").join("、")||"待填")}</td>
          <td>${pill(checks[point.status]||"待查核",point.status==="passed"?"":"amber")}</td>
          <td>${linkButton("kpi-check","查看佐證 ↗",point.id)}</td></tr>`;
      }).join("");
      return `<article class="milestone-card" data-milestone="${esc(key)}">
        <div class="atlas-row"><strong>${entry.groupId?"里程碑":"分項共用"}　${esc(entry.milestone||"既有查核點")}　${esc(prettyDate(entry.targetDate))}</strong>
        ${pill(flowReview(project,section,key).label)}
        <div class="atlas-inline">${action("stage","編輯里程碑",key)}${action("check","＋ 查核點",key)}</div></div>
        ${entry.story?`<p>${esc(entry.story)}</p>`:""}
        ${body?`<div class="kpi-scroll"><table><thead><tr><th>查核點</th><th>預定日期</th><th>關聯 KPI</th><th>實測值</th><th>查核狀態</th><th>佐證</th></tr></thead><tbody>${body}</tbody></table></div>`:"<p>尚未建立查核點。</p>"}</article>`;
    });
    return `<div class="audit">${group?action("stage","＋ 新增里程碑"):""}${cards.join("")||"<p>請先建立里程碑，再新增查核點。</p>"}</div>`;
  }

  function outcomes(project,sections,flow) {
    const groups=sections.flatMap(branches);
    const group=groups.find(g=>g.id===selection.group) || groups[0];
    const orphaned=sections.filter(s=>!branches(s).length && Object.values(s.stages??{}).some(m=>m.milestone||m.checks?.length))
      .map(s=>`<h3>${esc(s.name)}</h3>${milestones(project,s)}`).join("");
    if (!group) return orphaned;
    selection.group=group.id;
    const section=sections.find(s=>branches(s).includes(group));
    const src=sources(project,section,group);
    const codes=context().breakdown(project,selection.year).codes;
    const edit=context().canEdit(project.id);
    const tabs=[["kpi","成果 KPI"],["audit","里程碑與查核"]];
    if(flow && context().canBudget(project)) tabs.push(["budget","預算分配"]);
    if(!project.archive) tabs.push(["people","人力配置"]);
    tabs.push(["proof","成果佐證"]);
    const active=tabs.some(([key])=>key===selection.panel)?selection.panel:"audit";
    const docIds=new Set(indicators(group).flatMap(k=>k.docs));
    const logIds=new Set(indicators(group).flatMap(k=>k.logs));
    const taskIds=new Set(src.tasks.map(t=>t.id));
    const proof=[
      ...src.docs.filter(d=>docIds.has(d.id)||taskIds.has(d.task)).map(documentLink),
      ...src.logs.filter(l=>logIds.has(l.id)||taskIds.has(l.task)).map(l=>linkButton("log",l.title,l.id)),
      ...src.points.filter(c=>c.record||c.files?.length).map(c=>linkButton("kpi-check",c.target,c.id))
    ];
    const content={
      kpi:()=>outcomeTable(project,section,group),
      audit:()=>milestones(project,section,group),
      budget:()=>'<div data-budget-chart>讀取子項預算中…</div>',
      people:()=>`${src.tasks.map(t=>`<p>${esc(t.title)}　主責 ${context().memberName(t.owner)}　協作 ${(t.collaborators??[]).map(context().memberName).join("、")||"—"}</p>`).join("")||"尚無工作"}
        <button class="atlas-link" data-command="res-workload" data-id="${esc(project.id)}">人員負荷模擬 ↗</button>`,
      proof:()=>`<div class="atlas-inline">${proof.join("　")||"尚無佐證"}${edit?control("report","＋ 上傳文件"):""}</div>`
    };
    return `<section class="atlas atlas-panel atlas-pad stack outcome-panel" data-group="${esc(group.id)}">
      <div class="atlas-row"><h2>${esc(codes.get(group.id))} ${esc(group.name)}</h2>
        <div class="atlas-inline">${flow&&edit?control("map-rename","編輯子項",group.id)+control("map-new","＋ 新增工作",group.id)+control("map-move","移入工作",group.id):""}</div></div>
      ${groups.length>1?`<div class="atlas-inline">${groups.map(g=>control("kpi-group",codes.get(g.id)+" "+g.name,g.id,g===group)).join("")}</div>`:""}
      <div class="outcome-tabs">${tabs.map(([key,label])=>control("panel",label,key,key===active)).join("")}</div>
      ${content[active]()}
    </section>${orphaned}`;
  }

  function yearReport(project,annual) {
    const groups = annualGroups(annual);
    const tasks = projectWork(project).filter(t=>groups.some(g=>assigned(g,t.id)));
    const sections = annual?.sections??[];
    const logIds = new Set(groups.flatMap(indicators).flatMap(k=>k.logs));
    const logs = projectLogs(project).filter(l=>logIds.has(l.id));
    const points = sections.flatMap(s=>Object.values(s.stages??{}).filter(shownStage).flatMap(stage=>stage.checks??[]));
    const docs = latestDocuments(atlas(project)).filter(d=>d.scope==="project"||d.year===selection.year||tasks.some(t=>t.id===d.task));
    return `<details class="atlas-panel atlas-pad annual-review"><summary><strong>年度成果審查模式</strong>　${scoreLabel(groups.flatMap(indicators))} · 工作完成 ${tasks.filter(t=>t.phase==="done").length}/${tasks.length} · 查核通過 ${points.filter(p=>p.status==="passed").length}/${points.length} · 文件 ${docs.length} 份</summary>
      <h2>${esc(selection.year)} 年 ｜ ${esc(annual?.milestone?.trim()||"年度成果與里程碑")}</h2>
      ${!annual?.milestone?.trim()?`<p>${entries(annual).length?"已依本年度里程碑彙整，年度總目標可另行設定。":"本年度尚無里程碑。"} ${context().canEdit(project.id)?linkButton("settings","設定年度總目標"):""}</p>
      ${entries(annual).filter(m=>!m.stage).map(m=>`<p>${esc(m.title)} · ${esc(score(m))}</p>`).join("")}`:""}
      ${sections.map(s=>`<h3>${esc(s.name)}</h3>${branches(s).map(g=>outcomeTable(project,s,g,true)).join("")}
        ${Object.values(s.stages??{}).filter(shownStage).map(stage=>`<p><b>${esc(stage.milestone)}</b> ${esc(stage.targetDate)}</p>
          ${(stage.checks??[]).map(p=>`<p>${linkButton("kpi-check",p.target,p.id)}　${esc(p.due)} · ${esc(checks[p.status])} · ${esc(p.actual||"待填實測")}</p>`).join("")}`).join("")}`).join("")}
      ${logs.length?`<h3>實地驗證與成果紀錄</h3>${logs.map(log=>`
        <p>${linkButton("log",log.title,log.id)}　${esc(log.result)}　${esc(log.conclusion)}</p>
`).join("")}`:""}
      <h3>年度文件與全期計畫書</h3><div class="atlas-inline">${docs.map(documentLink).join("")||"尚未收錄"}</div>
      <p>下一年度　${esc(yearGoal(atlas(project).years?.[Number(selection.year)+1])||"待規劃")}</p></details>`;
  }

  const displayLabels={budget:"匡列預算",kpi:"產出 KPI",owner:"主責人員",progress:"工作進度",audit:"里程碑與查核"};
  const preferenceKey=()=> "atlas-map-options-v1:"+context().role;
  const preferences=new Map();
  function displayFlags(){
    const key=preferenceKey();
    if(!preferences.has(key)){
      const defaults={budget:true,kpi:true,owner:false,progress:false,audit:false};
      try{
        const saved=JSON.parse(localStorage.getItem(key));
        for(const field of Object.keys(defaults)){
          if(typeof saved?.[field]==="boolean") defaults[field]=saved[field];
        }
      }catch{ /* Use defaults if browser storage is unavailable. */ }
      preferences.set(key,defaults);
    }
    return preferences.get(key);
  }
  let map = {};
  function resetMap(id) {
    if (selection.project !== id) selection = { project: id, year: "", section: "", stage: "", check: "" };
    map = { id, filter: "all", zoom: 100, query: "", open: new Set(), task: "", tab: "files" };
    if (selection.section) map.open.add(selection.section);
  }

  function mapView(project, tasks) {
    if (project.overviewOnly) return "<p>目前僅限概覽。</p>";
    if (map.id !== project.id || selection.project !== project.id) resetMap(project.id);
    if (map.task && !tasks.some((t) => t.id === map.task)) map.task = "";
    const data = atlas(project);
    const dates = visibleYears(project);
    if (!dates.length) {
      selection = {project:project.id,year:"",section:"",stage:"",check:""};
      resetMap(project.id);
      return `<section class="atlas atlas-panel atlas-pad stack">
        <div class="atlas-inline"><select aria-label="流程年度" disabled><option>目前無可用年度</option></select>
        ${control("map-atlas","專案圖鑑 ↗")}
        ${context().canEdit(project.id) ? control("settings","計畫設定") : ""}</div>
        <p>請至專案圖鑑復原年度，或從計畫設定新增年度。</p></section>`;
    }
    if (!dates.includes(selection.year)) {
      selection = {project:project.id,year:defaultYear(dates),section:"",stage:"",check:""};
      resetMap(project.id);
    }
    const sections = data.years?.[selection.year]?.sections ?? [];
    const { codes } = context().breakdown(project, selection.year, tasks);
    const { role, memberName, canEdit, card } = context();
    const writable = canEdit(project.id);
    const button = (action, text, id = "", pressed = null) => control("map-" + action, text, id, pressed);
    const matches = (t) => {
      if (
        map.query &&
        ![t.title, t.deliverable, memberName(t.owner), ...(t.outlinePath ?? [])]
          .join(" ")
          .toLowerCase()
          .includes(map.query)
      )
        return false;
      if (map.filter === "help") return t.phase === "blocked";
      if (map.filter === "mine")
        return t.owner === role || t.reviewer === role || t.collaborators?.includes(role);
      return map.filter !== "free" || !t.owner;
    };
    const annualBranches=annualGroups(data.years?.[selection.year]);
    const activeGroup=annualBranches.find(g=>g.id===selection.group) || branches(sections.find(s=>s.id===selection.section))[0] || annualBranches[0];
    selection.group=activeGroup?.id;
    if(activeGroup) selection.section=sections.find(s=>branches(s).includes(activeGroup)).id;
    if(!map.initialized && activeGroup){
      map.initialized=true;
      const owner=sections.find(s=>branches(s).includes(activeGroup));
      map.open.add(owner.id);
      for(const g of branches(owner)) map.open.add(g.id);
    }
    const activeKpi = indicators(activeGroup).find(k=>k.id===selection.kpi);
    const selected = tasks.find((t) => t.id === map.task);
    const filtering = map.filter !== "all" || Boolean(map.query);
    const groups = allGroups(data);
    const pending = tasks.filter((t) => !groups.some((g) => assigned(g, t.id)));
    const scope = tasks.filter(
      (t) => pending.includes(t) || sections.some((s) => branches(s).some((g) => assigned(g, t.id))),
    );
    const flags = displayFlags();
    const fields = Object.entries(displayLabels).filter(([key])=>key!=="budget" || context().canBudget(project));
    const options = fields.map(([key,label])=>`<label><input type="checkbox" data-map-flag="${key}" ${flags[key]?"checked":""}>${label}</label>`).join("");
    const expanded = id => map.open.has(id) || filtering;
    function progress(list) {
      if (!flags.progress || !list.length) return "";
      const done=list.filter(t=>t.phase==="done").length;
      const percent=Math.round(100*done/list.length);
      return `<small>完成 ${done}/${list.length} · ${percent}%</small><progress max="100" value="${percent}"></progress>`;
    }
    function ownerLine(item) {
      return flags.owner ? `<small>主責　${memberName(item.owner)}</small>` : "";
    }
    function heading(item,title,kind,extra="",highlight=false) {
      const toggle=kind==="toggle";
      const aria=toggle?`aria-expanded="${expanded(item.id)}"`:"";
      return `<div class="map-node"><button type="button" class="map-heading" data-id="${esc(item.id)}"
        data-command="atlas-map-${kind}" ${aria} aria-pressed="${highlight}">
        <span>${esc(title)} ${toggle?(expanded(item.id)?"▾":"▸"):""}</span>${extra}</button></div>`;
    }
    function leaf(t,code="") {
      const lit=map.task===t.id || !!(activeKpi?.tasks.includes(t.id)&&assigned(activeGroup,t.id));
      const status=flags.progress?`<small>${context().badge(t)}</small>`:"";
      return `<li>${heading(t,[code,t.title].filter(Boolean).join(" "),"task",ownerLine(t)+status,lit)}</li>`;
    }
    function indicatorCell(g) {
      if(!flags.kpi) return "";
      const items=indicators(g).map(k=>{
        const value=result(k);
        const late=value!=="達標" && k.due && k.due<dateKey();
        const [tone,icon]=late?["late","!"]:value==="達標"?["pass","✓"]:value==="未達標"?["warn","!"]:["wait","·"];
        const title=`${k.name} ${operators[k.op]} ${k.target} ${k.unit}`;
        return `<button type="button" data-command="atlas-kpi-focus" data-id="${esc(k.id)}" aria-pressed="${activeKpi===k}">
          <i class="${tone}" aria-hidden="true">${icon}</i>
          <span>${esc(title)}<small>${late?"已逾期 · ":""}${value}${flags.audit&&k.due?" · "+esc(prettyDate(k.due)):""}</small></span></button>`;
      });
      return `<div class="map-kpis">${items.join("")||control("kpi-group","尚未設定 KPI",g.id)}</div>`;
    }
    function auditLine(s,g) {
      if(!flags.audit) return "";
      return Object.values(s.stages??{}).filter(m=>m.groupId===g.id||!m.groupId).map(m=>{
        const points=m.checks??[];
        if(!m.milestone&&!points.length)return "";
        const complete=points.filter(p=>p.status==="passed").length;
        const dates=points.filter(p=>p.due&&p.status!=="passed").map(p=>p.due).sort();
        return `<small>⚑ ${esc(m.milestone||"分項共用")} ${esc(prettyDate(m.targetDate))}
          ${points.length?`<br>查核通過 ${complete}/${points.length} ${dates.length?"· "+esc(prettyDate(dates[0])):""}`:""}</small>`;
      }).join("");
    }
    function groupRow(s,g) {
      const work=scope.filter(t=>assigned(g,t.id));
      const visible=work.filter(matches);
      if(filtering&&!visible.length)return "";
      const groupTitle=heading(g,codes.get(g.id)+" "+g.name,"toggle",
        ownerLine(g)+progress(work)+auditLine(s,g),g===activeGroup);
      const jobs=expanded(g.id)
        ? `<ul>${visible.map(t=>leaf(t,codes.get(t.id))).join("")||"<li>尚無工作</li>"}</ul>`
        : `<div class="map-folded">${work.length} 項工作</div>`;
      return `<li class="map-group">${groupTitle}${jobs}${indicatorCell(g)}</li>`;
    }
    const tree=sections.map(s=>{
      const groupsHere=branches(s);
      const rows=groupsHere.map(g=>groupRow(s,g)).join("");
      if(filtering&&!rows)return "";
      const open=expanded(s.id);
      const metrics=groupsHere.flatMap(indicators);
      const name=/^(分項|\d)/.test(s.name)?s.name:codes.get(s.id)+" "+s.name;
      const summary=flags.kpi?`<small>${esc(scoreLabel(metrics))}</small>`:"";
      const work=scope.filter(t=>groupsHere.some(g=>assigned(g,t.id)));
      const parent=heading(s,name,"toggle",ownerLine(s)+progress(work)+(open?"":summary));
      const framed=open&&flags.kpi;
      const banner=framed?`<div class="map-banner">分項 ${esc(codes.get(s.id))}　｜　預期產出 ${metrics.length} 項 · ${scoreLabel(metrics)}</div>`:"";
      return `<li class="map-section"><div class="map-frame ${framed?"framed":""}">
        ${banner}${parent}${open?`<ul>${rows||"<li>請新增子項</li>"}</ul>`:""}</div></li>`;
    }).join("");
    const unassigned=pending.some(matches)?`<li>${heading({id:"pending"},"待歸類（跨年度）","toggle")}
      ${expanded("pending")?`<ul class="pending-work">${pending.filter(matches).map(t=>leaf(t)).join("")}</ul>`:""}</li>`:"";
    const rootTitle=heading(project,project.title,"atlas",progress(scope.filter(t=>!pending.includes(t))));

    const rootDocs =
      latestDocuments(data)
        .filter((d) => d.scope === "project" && !d.task)
        .map(documentLink)
        .join("") || "";
    let drawer = "";
    if (selected) {
      const logs = projectLogs(project).filter((l) => l.task === selected.id);
      const documents = latestDocuments(data)
        .filter((d) => d.task === selected.id)
        .map(documentLink);
      const urls = (selected.links ?? [])
        .filter((l) => httpsLink(l.url))
        .map(
          (l, i) =>
            `<a href="${esc(httpsLink(l.url))}" target="_blank" rel="noopener noreferrer">交付版本 ${i + 1} ↗</a>`,
        );
      const section = sections.find((s) => branches(s).some((g) => assigned(g, selected.id)));
      const group = branches(section).find((g) => assigned(g, selected.id));

      const linkedCheck = linkedIds(group && assigned(group, selected.id));
      const checksHere = Object.values(section?.stages??{}).flatMap(m=>m.checks??[]).filter(
        (c) => linkedCheck.includes(c.id),
      );
      const tabs = {
        files: [...documents, ...urls],
        logs: logs.map((l) => linkButton("log", l.title, l.id)),
        checks: checksHere.map((c) => `<p>${esc(c.target)} · ${esc(checks[c.status])}</p>`),
      };
      drawer = `<aside class="map-drawer stack"><div class="atlas-row"><h2>工作詳情</h2>${button("task", "關閉", "")}</div>
        <div class="atlas-inline">${context().workTools(selected)}</div>${card(selected)}<p>審查人　${memberName(selected.reviewer)}<br>截止日　${esc(selected.due || "未排期")}</p>
        <p>${esc(group?.name || "待歸類")}</p>
        <div class="atlas-inline">${[
          ["files", "交付成果"],
          ["logs", "工作紀錄"],
          ["checks", "工作查核"],
        ]
          .map(([k, v]) => button("tab", v, k, map.tab === k))
          .join("")}</div>
        ${tabs[map.tab].join("") || "<p>尚無資料</p>"}
        ${writable ? button("file", "上傳成果", selected.id) + button("move", "調整歸屬", selected.id) : ""}</aside>`;
    }
    return `<section class="atlas map-box atlas-panel">
      <div class="atlas-inline"><select aria-label="流程年度" data-map-year>${opts(
        dates.map((y) => [y, y + " 年"]),
        selection.year,
      )}</select>
      ${button("atlas", "專案圖鑑 ↗")}${writable ? control("edit-section", "＋ 新增分項") + control("settings", "計畫設定") : ""}
      ${button("expand", "展開全部")}${button("collapse", "收合全部")}${button("full", "全螢幕")}</div>
      <div class="atlas-inline">${[
        ["all", "全部"],
        ["mine", "我的工作"],
        ["help", "需協助"],
        ["free", "未指派"],
      ]
        .map(([k, v]) => button("filter", v, k, map.filter === k))
        .join("")}
      <form data-map-search><input name="query" type="search" placeholder="搜尋工作或主責" value="${esc(map.query)}"><button class="atlas-control">搜尋</button></form></div>
      <div class="display-options"><b>顯示選項</b>${options}</div>
      <div class="atlas-inline" data-plan-budget="${flags.budget?'on':'off'}"></div>
      <div class="map-layout"><div class="map-scroll"><div class="map-sheet ${flags.kpi?"with-kpi":""}" style="zoom:${map.zoom}%">
        <div class="tree-titles"><span>總計畫</span><span>分項</span><span>子項</span><span>工作項</span>${flags.kpi?"<span>預期產出 KPI</span>":""}</div>
        <ul class="mind-tree"><li>${rootTitle}<ul>${tree+unassigned||"<li>目前無符合的分項或工作</li>"}</ul></li></ul>
      </div></div>${drawer}</div>
      <div class="atlas-inline">${rootDocs}${writable?control("report","＋ 計畫書"):""}</div>
      <div class="atlas-inline">${button("zoom", "−", "-10")}${button("zoom", map.zoom + "%", "0")}${button("zoom", "＋", "10")}${button("fit", "適合畫面")}
      <small>點選子項查看明細，點選 KPI 標示關聯工作</small></div></section>
      ${outcomes(project,sections,true)}`;
  }

  function mountMap() {
    const root = document.querySelector(".map-box");
    if (!root) return;
    root.classList.toggle("map-full", Boolean(map.full));
    const scroll = root.querySelector(".map-scroll");
    for(const input of root.querySelectorAll("[data-map-flag]")){
      input.onchange=()=>{
        const flags=displayFlags();
        flags[input.dataset.mapFlag]=input.checked;
        if(!flags.kpi) selection.kpi="";
        try{localStorage.setItem(preferenceKey(),JSON.stringify(flags));}catch{}
        map.left=scroll.scrollLeft;
        map.top=scroll.scrollTop;
        render();
        document.querySelector('[data-map-flag="'+input.dataset.mapFlag+'"]')?.focus({preventScroll:true});
      };
    }
    scroll.scrollLeft = map.left || 0;
    scroll.scrollTop = map.top || 0;
    root.querySelector("[data-map-year]").onchange = (event) => {
      selection.year = event.target.value;
      selection.section = selection.stage = selection.check = selection.group = selection.kpi = "";
      resetMap(map.id);
      render();
    };
    root.querySelector("[data-map-search]").onsubmit = (event) => {
      event.preventDefault();
      map.query = event.target.elements.query.value.trim().toLowerCase();
      map.task = "";
      map.left = map.top = 0;
      render();
    };
    scroll.onpointerdown = (event) => {
      if (event.pointerType !== "mouse" || event.target.closest("button,a")) return;
      scroll.setPointerCapture(event.pointerId);
      scroll.onpointermove = (e) => scroll.scrollBy(-e.movementX, -e.movementY);
      scroll.onlostpointercapture = () => (scroll.onpointermove = null);
    };
  }

  function mapAction(action, id) {
    const project = context().projects.find((p) => p.id === map.id);
    if (!project) return;
    const data = atlas(project);
    const sections = data.years?.[selection.year]?.sections ?? [];
    const section = sections.find(
      (s) => s.id === id || branches(s).some((g) => g.id === id || assigned(g, id)),
    );
    const scroll = document.querySelector(".map-scroll");
    map.left = scroll?.scrollLeft || 0;
    map.top = scroll?.scrollTop || 0;
    if (section && ["group", "rename", "move", "file", "task", "new", "toggle"].includes(action)) {
      selection.section = section.id;
      const group = branches(section).find((g) => assigned(g, id));
      selection.group = group?.id || branches(section).find(g=>g.id===id)?.id || branches(section)[0]?.id;
      selection.kpi = "";
      selection.stage = group
        ? assigned(group, id).phase
        : section.current || Object.keys(phaseList(data))[0];
      selection.check = "";
    }
    switch (action) {
      case "atlas":
        map.full = false;
        location.hash = "atlas";
        return;
      case "toggle":
        if (map.open.has(id)) map.open.delete(id);
        else {
          map.open.add(id);
          if(section?.id===id) for(const g of branches(section)) map.open.add(g.id);
        }
        map.task = "";
        break;
      case "expand":
        map.open = new Set(["pending", ...sections.flatMap((s) => [s.id, ...branches(s).map((g) => g.id)])]);
        break;
      case "collapse":
        map.open.clear();
        map.filter = "all";
        map.query = map.task = "";
        map.left = map.top = 0;
        break;
      case "filter":
        map.filter = id;
        map.task = map.query = "";
        map.left = map.top = 0;
        break;
      case "full":
        map.full = !map.full;
        break;
      case "zoom":
        map.zoom = id === "0" ? 100 : Math.min(160, Math.max(30, map.zoom + Number(id)));
        break;
      case "fit": {
        const tree = scroll.querySelector(".map-sheet");
        map.zoom = Math.max(
          20,
          Math.floor(
            100 * Math.min(1, scroll.clientWidth / tree.offsetWidth),
          ),
        );
        map.left = map.top = 0;
        break;
      }
      case "task":
        map.task = id;
        map.tab = "files";
        break;
      case "tab":
        map.tab = id;
        break;
      case "group":
        map.open.add(id);
        return editor("group", "");
      case "rename":
        return editor("group", id);
      case "move":
        map.open.add(id);
        return editor("assign", id);
      case "file":
        editor("report", "");
        const taskField = document.querySelector('form[data-kind="atlas-save"] select[name="task"]');
        if (taskField) {
          taskField.value = id;
          taskField.form.elements.scope.value = "year";
        }
        return;
      case "new":
        map.open.add(id);
        context().newTask({ branch: { group: id, phase: selection.stage } });
        return;
    }
    render();
    const controls = [...document.querySelectorAll(".map-heading")];
    const target = controls.find((el) => el.dataset.id === id);
    if (action === "toggle" && map.open.has(id))
      target
        ?.closest("li")
        ?.querySelector("ul button")
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (action === "task" && id) document.querySelector(".map-drawer")?.scrollIntoView({ block: "nearest" });
  }

  function projectStatus(project) {
    return projectStates[atlas(project).status] ?? "未設定";
  }

  function projectHelp(project) {
    const { tasks, decisions } = context();
    const work = tasks.filter((task) => task.project === project.id);
    const decision = decisions.find(
      (item) => item.state === "pending" && work.some((task) => task.id === item.task),
    );
    const blocked = work.find((task) => task.phase === "blocked");
    return (
      atlas(project).help ||
      (!project.overviewOnly ? decision?.question : "") ||
      (blocked ? (!project.overviewOnly && blocked.problem) || blocked.title : "")
    );
  }

  function defaultYear(dates) {
    return dates.find(y => Number(y) >= Number(yearNow())) ?? dates.at(-1) ?? "";
  }

  function visibleYears(project) {
    const data = atlas(project);
    return years(project).filter(y => !data.years[y].atlasTrash && !data.years[y].atlasHidden);
  }

  // Each card uses one reporting year for its indicator totals and its next check.
  function cardSummary(project) {
    const dates = visibleYears(project);
    const data = atlas(project);
    const points = [];
    const candidates = filters.year ? dates.filter(y => y === filters.year) : dates;
    for (const y of candidates) {
      for (const section of data.years[y].sections ?? []) {
        for (const stage of Object.values(section.stages ?? {})) {
          if (stage.atlasTrash || stage.atlasHidden || stage.hiddenByYear) continue;
          for (const c of stage.checks ?? []) {
            if (c.due && c.status !== "passed" && !data.cardOmissions?.includes(c.id))
              points.push({ ...c, year:y });
          }
        }
      }
    }
    points.sort((a,b) => a.due.localeCompare(b.due));
    const today = dateKey();
    const future = points.find(c => c.due >= today);
    const next = future ?? points.at(-1);
    const populated = candidates.filter(y => {
      const annual = data.years[y];
      return annual.milestone || annualGroups(annual).some(g => indicators(g).length) ||
        annual.moments?.some(m => !m.atlasTrash) || flowStories(annual).some(m =>
          !m.stage.atlasTrash && !m.stage.atlasHidden && !m.stage.hiddenByYear);
    });
    const pool = populated.length ? populated : candidates;
    const y = next?.year ?? pool.find(y => Number(y) >= Number(yearNow())) ?? pool.at(-1);
    return {dates,y,next,soon:Boolean(future && upcoming(future)),late:points.filter(c=>c.due<today).length};
  }

  function cardBin(projects) {
    const rows = [];
    for (const p of projects) {
      if (p.overviewOnly || !context().canEdit(p.id)) continue;
      const data = atlas(p);
      const restore = (label,action,id) => rows.push(
        `<div class="atlas-row"><span>${esc(p.title)} · ${esc(label)}</span>${control(action,"復原",id)}</div>`
      );
      if (data.cardTrash) {
        restore("整張圖鑑卡片","card-restore",p.id);
        continue;
      }
      for (const [y,year] of Object.entries(data.years ?? {})) {
        if (year.atlasTrash) {
          restore(y+" 年度","bin-restore",JSON.stringify([p.id,y,""]));
          continue;
        }
        if (year.atlasHidden) continue;
        for (const s of year.sections ?? []) for (const m of Object.values(s.stages ?? {})) {
          for (const c of m.checks ?? []) if (data.cardOmissions?.includes(c.id))
            restore(y+" 年 · "+c.target,"card-show",JSON.stringify([p.id,c.id]));
        }
      }
    }
    return `<details class="atlas-panel atlas-pad"><summary>首頁回收區（${rows.length}）</summary>
      ${rows.join("") || "尚無已移除的卡片、年度或查核摘要。"}</details>`;
  }

  async function updateCard(action,token) {
    const ctx = context();
    const single = action === "omit" || action === "show";
    const [id,pointId] = single ? JSON.parse(token) : [token];
    const p = ctx.projects.find(item => item.id === id);
    if (savingBin || !p || p.overviewOnly || !ctx.canEdit(id) ||
        !["omit","show","remove","restore"].includes(action)) throw Error("請重新開啟專案圖鑑。");
    const expected = ctx.version(p.team,p.id);
    if (expected == null) throw Error("請重新整理後再試。");
    const data = structuredClone(atlas(p));
    data.years ??= {};
    if (single) {
      const hidden = new Set(data.cardOmissions ?? []);
      if (action === "omit") {
        const point = cardSummary(p).next;
        if (!point || point.id !== pointId) throw Error("查核點已更新，請重新整理。");
        if (!confirm("從首頁移除「"+point.target+"」？\n此項將退出首頁查核統計，流程與行事曆仍可查閱。")) return;
        hidden.add(pointId);
      } else hidden.delete(pointId);
      data.cardOmissions = [...hidden];
    } else if (action === "remove") {
      if (!confirm("將「"+p.title+"」整張卡片移至首頁回收區？\n所有共用此圖鑑的成員都會看到變更。專案流程與工作資料保留。")) return;
      data.cardTrash = true;
    } else delete data.cardTrash;
    savingBin = true;
    try {
      await save(p,data,String(expected));
      if (action === "restore" || action === "show") {
        filters.year = filters.query = filters.metric = filters.team = filters.status = "";
        sourceMode = "all";
      }
      render();
    } finally {
      savingBin = false;
    }
  }

  function cover(project) {
    if (atlas(project).poster) return visual(atlas(project).poster);
    const docs = projectLogs(project);
    const [recordId, fileId] = atlas(project).cover ?? [];
    const record = docs.find((entry) => entry.id === recordId);
    const file = images(record).find((item) => item.id === fileId);
    return file
      ? photo(record, file)
      : `<span class="atlas-cover-placeholder">${esc(project.title.slice(0, 2))}</span>`;
  }

  let sourceMode = "all",
    journalId = "",
    journalTab = "story";
  function libraryTools() {
    const ctx = context();
    return `<div class="atlas-row"><div class="atlas-inline">${[
      ["all", "全部計畫"],
      ["live", "連結專案流程"],
      ["history", "獨立歷史專案"],
    ]
      .map(([id, label]) => control("source", label, id, sourceMode === id))
      .join("")}</div>
 ${ctx.archiveError ? "<p>歷史專案讀取失敗，請確認已安裝 atlas-next.sql 並重新整理。</p>" : ctx.archiveTeams.length ? control("archive", "＋ 獨立新增歷史專案") : ""}</div>`;
  }
  function archiveForm() {
    modal(
      "獨立新增歷史專案",
      formBody(
        `<p>僅收錄於圖鑑，不計入排程與人員負荷。</p>
 ${select(
   "team",
   "執行小組",
   context().archiveTeams.map((t) => [t.id, t.name]),
 )}
 ${field("title", "計畫名稱", "", 100, true)}
 <div class="form-grid"><label>開始日期<input type="date" name="start" required></label><label>結束日期<input type="date" name="end" required></label></div>
 ${area("abstract", "計畫摘要")}${upload("圖鑑封面", "image/*")}`,
        "建立圖鑑",
        "archive-create",
      ),
    );
  }
  async function createArchive(fields) {
    const team = fields.get("team"),
      title = fields.get("title").trim(),
      start = fields.get("start"),
      end = fields.get("end");
    const first = Number(start.slice(0, 4)) - 1911,
      last = Number(end.slice(0, 4)) - 1911;
    if (
      !title ||
      !context().archiveTeams.some((t) => t.id === team) ||
      start > end ||
      first < 1 ||
      last > 999 ||
      last - first > 100
    )
      throw Error("請確認小組、計畫名稱與執行期間。");
    const project = { id: crypto.randomUUID(), title, team, archive: true, revision: 0 };
    const data = { years: {}, status: "closed", start, end, abstract: fields.get("abstract").trim() };
    for (let y = first; y <= last; y++) data.years[y] = { milestone: "", sections: [] };
    const file = fields.get("upload");
    if (file?.size) data.poster = await storeFile(project, file, "poster");
    await save(project, data, 0);
    focus({ ...project, atlas: data });
    sourceMode = "all";
  }
  const progressTypes = [
    ["plan", "規劃中"],
    ["doing", "執行中"],
    ["done", "已完成"],
    ["hold", "需協助"],
  ];
  const comparisons = [
    ["text", "事件／文字"],
    ["gte", "至少 ≥"],
    ["lte", "至多 ≤"],
    ["eq", "等於 ＝"],
  ];
  function score(m) {
    if (!m.rule || m.rule === "text") return progressTypes.find(([key]) => key === m.state)?.[1] || "規劃中";
    if (m.actual === "" || m.actual == null) return "待驗證";
    const a = Number(m.actual),
      t = Number(m.target);
    return (m.rule === "gte" ? a >= t : m.rule === "lte" ? a <= t : a === t) ? "達標" : "未達標";
  }
  // Flow milestones are projections. Only standalone journal entries live in moments.
  function flowReview(project, section, key) {
    const stage = section.stages[key];
    const points = stage.checks ?? [];
    const groups = branches(section).filter(g => !stage.groupId || g.id === stage.groupId);
    const jobs = relatedWork(project, section, key);
    const logs = projectLogs(project);
    const docs = atlas(project).documents ?? [];
    const rows = points.map(point => {
      const work = jobs.filter(j => linkedIds(j.item).includes(point.id)).map(j => j.task);
      const kpis = groups.flatMap(indicators).filter(k => k.points?.includes(point.id));
      const records = logs.filter(l => l.id === point.record || work.some(t => t.id === l.task) ||
        kpis.some(k => k.logs?.includes(l.id)));
      const files = docs.filter(d => work.some(t => t.id === d.task) || kpis.some(k => k.docs?.includes(d.id)));
      const links = [...(point.files ?? []), ...work.flatMap(t => t.links ?? [])].filter(f => httpsLink(f.url));
      const proof = [
        ...records.map(l => linkButton("log",l.title || l.date,l.id)),
        ...files.map(documentLink),
        ...links.map(f => `<a target="_blank" rel="noopener noreferrer" href="${esc(httpsLink(f.url))}">${esc(f.name || "交付檔案")} ↗</a>`)
      ];
      return {point,work,kpis,proof,records,attachments:proof.slice(records.length)};
    });
    const work = [...new Set(rows.flatMap(row => row.work))];
    const kpis = [...new Set(rows.flatMap(row => row.kpis))];
    const passed = points.filter(c => c.status === "passed").length;
    const finished = work.filter(t => t.phase === "done").length;
    let label = "待查核";
    if (!points.length) label = "待設查核點";
    else if (points.some(c => c.status === "retry")) label = "待補正";
    else if (rows.some(r => !r.work.length || !r.kpis.length)) label = "待關聯工作或 KPI";
    else if (finished < work.length) label = "執行中";
    else if (kpis.some(k => result(k) !== "達標")) label = "待驗證";
    else if (rows.some(r => !r.proof.length)) label = "待補佐證";
    else if (passed === points.length) label = "已達成";
    if (stage.targetDate && stage.targetDate < dateKey() && label !== "已達成") label = "已逾期 · " + label;
    const summary = `工作 ${finished}/${work.length} ｜ ${scoreLabel(kpis)} ｜ 查核 ${passed}/${points.length}`;
    return {rows, label, summary};
  }

  function flowStories(year) {
    return (year?.sections ?? []).flatMap(section =>
      Object.entries(section.stages ?? {}).filter(([,s]) => s.milestone).map(([key,stage]) => ({
        section, key, stage, id: "flow:" + JSON.stringify([section.id,key]),
        title: stage.milestone, date: stage.targetDate || "", rule:"text"
      })));
  }

  const shownStage = stage => !stage.atlasTrash && !stage.atlasHidden && !stage.hiddenByYear;
  function entries(year) {
    if (!year || year.atlasTrash || year.atlasHidden) return [];
    return [...(year.moments??[]).filter(m=>!m.atlasTrash),
      ...flowStories(year).filter(m=>shownStage(m.stage))]
      .sort((a,b)=>(a.date||"9999").localeCompare(b.date||"9999"));
  }
  function yearGoal(year) {
    if (!year || year.atlasTrash || year.atlasHidden) return "";
    if (year.milestone?.trim()) return year.milestone;
    const list=entries(year);
    const targets=list.filter(m=>m.stage);
    if(targets.length) return "流程里程碑 · "+targets[0].title+(targets.length>1?" 等 "+targets.length+" 項":"");
    return list.length?"獨立歷程 · "+list.length+" 筆":"待設定";
  }
  let storyGroup="",storyStatus="",presenting=false,mediaIndex=0;
  function resetStories(){
    storyGroup=storyStatus=journalId="";
    journalTab="story";
    presenting=false;
    mediaIndex=0;
  }
  function sourceMedia(project,m){
    const target=m.stage||m;
    const logs=m.stage?[...new Set(flowReview(project,m.section,m.key).rows.flatMap(r=>r.records))]
      :projectLogs(project).filter(l=>l.id===m.log);
    const choices=new Map();
    function add(file,record,selected=false){
      if(!file) return;
      const id=JSON.stringify([record?.id||"",file.id]);
      choices.set(id,{id,file,record,selected:selected||choices.get(id)?.selected});
    }
    add(m.file,null,true);
    for(const item of m.stage?.media??[]){
      const record=projectLogs(project).find(l=>l.id===item.ref?.[0]);
      if(item.file) add(item.file,null,true);
      else if(record) add(record.media?.find(f=>f.id===item.ref[1]),record,true);
    }
    for(const log of logs) for(const file of log.media??[]) add(file,log);
    for(const file of target.storyUploads??[]) add(file,null,true);
    const selected=(target.storySelection??[...choices.values()].filter(x=>x.selected).map(x=>x.id))
      .map(id=>choices.get(id)).filter(Boolean);
    return {choices,selected};
  }
  function editDisplay(project,id){
    const m=entries(atlas(project).years?.[selection.year]).find(x=>x.id===id);
    if(!m || project.overviewOnly || !context().canEdit(project.id)) throw Error("請重新開啟里程碑。");
    const {choices,selected}=sourceMedia(project,m);
    const hidden={project:project.id,id,year:selection.year,expected:context().version(project.team,project.id)};
    const all=[...new Set([...selected,...choices.values()])];
    modal("編輯成果摘要與展示影像",formBody(
      Object.entries(hidden).map(([name,value])=>`<input type="hidden" name="${name}" value="${esc(value)}">`).join("")+
      area("story","成果摘要",(m.stage||m).story,m.stage?1500:12500)+
      `<p>勾選展示影像，用上下箭頭調整順序。第一個勾選的項目為主畫面。</p>
      <div class="ms-options">${all.map(({id,file,record},i)=>`<div class="ms-option">
        <label><input type="checkbox" name="show" value="${esc(id)}" ${i<selected.length?"checked":""}>
        ${visual(file,record).replace("autoplay muted playsinline loop controls",'muted playsinline preload="metadata"')}<span>${esc(file.name)}<br><small>${esc(record?record.date+" · "+record.title:"里程碑附件")}</small></span></label>
        <button type="button" data-order="-1" aria-label="前移">↑</button><button type="button" data-order="1" aria-label="後移">↓</button></div>`).join("")||"尚無可選影像，可在下方加入。"}</div>
      <label>新增照片或影片（每檔最多 20 MB）<input type="file" name="upload" multiple accept="${context().mediaTypes.join(",")}"></label>`,
      "儲存展示內容","journal-display"));
    const form=document.querySelector('form[data-kind="journal-display"]');
    form?.addEventListener("click",event=>{
      const button=event.target.closest("[data-order]");
      if(!button)return;
      const row=button.closest(".ms-option");
      if(button.dataset.order==="1")row.nextElementSibling?.after(row);
      else row.previousElementSibling?.before(row);
    });
    if(form) void hydrate(form,new MapForDialog(form));
  }
  class MapForDialog extends Map {
    constructor(form){
      super();
      form.closest("dialog").addEventListener("close",()=>{
        for(const url of this.values()) URL.revokeObjectURL(url);
        this.clear();
      },{once:true});
    }
  }
  async function saveDisplay(fields){
    const project=context().projects.find(p=>p.id===fields.get("project"));
    if(!project || project.overviewOnly || !context().canEdit(project.id)) throw Error("沒有編輯權限。");
    const data=structuredClone(atlas(project));
    const m=entries(data.years?.[fields.get("year")]).find(x=>x.id===fields.get("id"));
    if(!m || String(context().version(project.team,project.id))!==fields.get("expected")) throw Error("資料已更新，請重新開啟里程碑。");
    const target=m.stage||m;
    const {choices}=sourceMedia(project,m);
    const selected=[...new Set(fields.getAll("show"))];
    if(selected.some(id=>!choices.has(id))) throw Error("來源影像已異動，請重新選取。");
    target.story=String(fields.get("story")??"").trim();
    target.storySelection=selected;
    const uploads=fields.getAll("upload").filter(file=>file.size);

    if(uploads.some(file=>file.size>20971520 || !context().mediaTypes.includes(file.type))) throw Error("請確認影像格式與大小。");
    for(const file of uploads){
      const saved=await storeFile(project,file,"media");
      (target.storyUploads??=[]).push(saved);
      selected.push(JSON.stringify(["",saved.id]));
    }
    if(new Blob([JSON.stringify(data)]).size>262144)throw Error("圖鑑內容超過 256 KB，請減少文字或附件。");
    await save(project,data,fields.get("expected"));
    journalId=m.id;
    mediaIndex=0;
  }
  function gallery(project,m,writable){
    const {selected}=sourceMedia(project,m);
    if(mediaIndex>=selected.length)mediaIndex=0;
    const current=selected[mediaIndex];
    const thumbs=selected.map((x,i)=>i).filter(i=>i!==mediaIndex).slice(0,3);
    return `<div class="atlas-row"><b>精選影像　${current?mediaIndex+1+" / "+selected.length:""}</b>
      <div class="atlas-inline">${selected.length>1?control("photo","上一張",String((mediaIndex+selected.length-1)%selected.length))+control("photo","下一張",String((mediaIndex+1)%selected.length)):""}
      ${current?control("enlarge","放大"):""}${writable&&!presenting?control("display","管理展示影像與摘要",m.id):""}</div></div>
      ${current?`<div class="ms-gallery ${thumbs.length?"":"ms-only"}"><div class="ms-main">${visual(current.file,current.record)}</div>
      <div class="ms-side">${thumbs.map(i=>`<button type="button" data-command="atlas-photo" data-id="${i}" aria-label="${esc(selected[i].file.name)}">
        ${visual(selected[i].file,selected[i].record).replace("autoplay muted playsinline loop controls",'muted playsinline preload="metadata"')}
        <span>${selected[i].file.type.startsWith("video/")?"▶ 影片":"照片 "+(i+1)}</span></button>`).join("")}</div></div>
        <small>${esc(current.file.name)}　${esc(current.record?.title)}</small>`:`<small>尚未選取展示影像</small>`}`;
  }
  function reviewCard(project,entry,writable,review){
    const {stage,section}=entry;
    const group=branches(section).find(g=>g.id===stage.groupId);
    const work=[...new Set(review.rows.flatMap(r=>r.work))];
    const kpis=[...new Set(review.rows.flatMap(r=>r.kpis))];
    const records=[...new Set(review.rows.flatMap(r=>r.records))];
    const metrics=[["工作完成",work,t=>t.phase==="done"],["KPI 達標",kpis,k=>result(k)==="達標"],["查核通過",review.rows,r=>r.point.status==="passed"]];
    const docs=[...new Set(review.rows.flatMap(r=>r.attachments))];
    const fold=(title,list)=>`<details><summary>${title}　${list.length}</summary>${list.map(x=>`<p>${x}</p>`).join("")||"尚未關聯"}</details>`;
    return `<article class="stack">
      <small>${esc(selection.year)} 年 · ${esc(section.name)} ／ ${esc(group?.name||"分項共用")}</small>
      <div class="atlas-row"><h2>${esc(entry.title)}</h2>${pill(review.label)}</div>
      <small>預定日期　${esc(prettyDate(entry.date)||"待定")}</small>
      <div class="ms-metrics">${metrics.map(([name,list,match])=>{
        const n=list.filter(match).length;
        return `<div>${name}　<b>${list.length?n+" / "+list.length:"未設定"}</b><progress value="${n}" max="${list.length||1}"></progress></div>`;
      }).join("")}</div>
      ${gallery(project,entry,writable)}
      <div><b>成果摘要</b><p class="atlas-text">${esc(stage.story||"尚未填寫")}</p></div>
      <b>預期產出與查核結果</b>
      <div class="atlas-table"><table><thead><tr><th>項目</th><th>目標</th><th>實測</th><th>狀態</th></tr></thead><tbody>
      ${kpis.map(k=>`<tr><td>${presenting?esc(k.name):linkButton("kpi-focus",k.name,k.id)}</td><td>${esc([operators[k.op],k.target,k.unit].join(" "))}</td><td>${esc(k.actual===""?"待填":k.actual)}</td><td>${pill(result(k))}</td></tr>`).join("")}
      ${review.rows.map(({point})=>`<tr><td>${presenting?"查核點":linkButton("kpi-check","查核點",point.id)}</td><td>${esc(point.target)}</td><td>${esc(point.actual||"待填")}</td><td>${pill(checksLabel(point.status))}</td></tr>`).join("")}
      </tbody></table>${review.rows.length?"":"待設定查核點"}</div>
      ${presenting?"":fold("關聯工作",work.map(t=>esc(t.title)+(t.phase==="done"?" ✓":"")))+
        fold("工作紀錄與佐證",records.map(l=>linkButton("log",l.date+" · "+l.title,l.id)))+
        fold("成果文件",docs)+(writable?binButton("move","從圖鑑移除",selection.year,entry.id):"")}
    </article>`;
  }
  function binButton(action,label,y,id="") {
    return control("bin-"+action,label,JSON.stringify([selection.project,y,id]));
  }

  function recyclePanel(data) {
    const rows = [];
    const admin = context().admin;
    function row(y,id,title,locked=false) {
      rows.push(`<div class="atlas-row"><span>${esc(y)} 年 · ${esc(title)}</span>
        <div class="atlas-inline">${locked ? "請先復原年度" : binButton("restore","復原",y,id)}
        ${admin ? binButton("purge","永久刪除",y,id) : ""}</div></div>`);
    }
    for (const [y,year] of Object.entries(data.years ?? {})) {
      const locked = year.atlasTrash === true;
      if (locked) row(y,"","年度卡片（含 "+(year.moments?.length || 0)+" 筆獨立歷程）");
      for (const m of year.moments ?? []) if (m.atlasTrash) row(y,m.id,m.title,locked);
      for (const m of flowStories(year)) if (m.stage.atlasTrash) row(y,m.id,"流程顯示項目 · "+m.title,locked);
    }
    return `<details class="atlas-panel atlas-pad"><summary>圖鑑回收區（${rows.length}）</summary>
      ${rows.join("") || "回收區目前是空的。"}</details>`;
  }

  let savingBin = false;
  async function changeBin(action, payload) {
    const [projectId,y,id] = JSON.parse(payload);
    const ctx = context();
    const project = ctx.projects.find(p => p.id === projectId);
    if (savingBin || !project || (selection.project && projectId !== selection.project) || project.overviewOnly ||
        !ctx.canEdit(projectId) || !["move","restore","purge"].includes(action)) throw Error("請重新開啟圖鑑。");
    const purge = action === "purge";
    if (purge && !ctx.admin) throw Error("永久刪除限管理員操作。");
    const expected = ctx.version(project.team, project.id);
    if (expected == null) throw Error("請重新整理後再試。");
    const data = structuredClone(atlas(project));
    if (!selection.project && (id || action === "purge")) throw Error("請開啟圖鑑內頁。");
    const year = data.years?.[y];
    if (!year) throw Error("年度已變更，請重新整理。");
    const flow = flowStories(year).find(m => m.id === id);
    const target = id ? flow?.stage ?? year.moments?.find(m => m.id === id) : year;
    if (!target || target.atlasHidden || Boolean(target.atlasTrash) !== (action !== "move"))
      throw Error("項目已變更，請重新整理。");
    if (id && year.atlasTrash && !purge) throw Error("請先復原年度。");
    const name = id ? flow?.title ?? target.title : y+" 年度卡片";
    const affected = (year.moments ?? []).filter(m => !id || m.id === id);
    const ids = new Set(affected.map(m => m.id));
    const refs = Object.values(data.years).flatMap(annualGroups).flatMap(indicators)
      .filter(k => k.moments?.some(ref => ids.has(ref)));
    if (action === "restore") {
      delete target.atlasTrash;
    } else {
      const message = [purge ? "永久刪除後無法從回收區復原。" : "移至圖鑑回收區？",name];
      if (!id) message.push("包含本年度所有獨立歷程（含先前單獨移除者）共 "+affected.length+" 筆。",...affected.map(m=>m.title));
      if (purge && refs.length) message.push("會解除 "+refs.length+" 個 KPI 的歷程引用。");
      if (!id || flow) message.push("流程來源只移除圖鑑顯示。共用年度目標、分項、工作及查核資料保留。");
      message.push("原始工作紀錄與附件檔案保留。");
      if (!confirm(message.join("\n"))) return;
      if (!purge) target.atlasTrash = true;
      else {
        for (const k of refs) k.moments = k.moments.filter(ref => !ids.has(ref));
        year.moments = (year.moments ?? []).filter(m => !ids.has(m.id));
        if (!id || flow) {
          delete target.atlasTrash;
          target.atlasHidden = true;
          if (!id) for (const m of flowStories(year)) {
            delete m.stage.atlasTrash;
            m.stage.hiddenByYear = true;
          }
        }
      }
    }
    savingBin = true;
    try {
      await save(project,data,String(expected));
      if (!selection.project && action === "restore") {
        filters.year = y;
        filters.metric = filters.team = filters.status = filters.query = "";
        sourceMode = "all";
      }
      if (selection.project === projectId) {
        if (action === "restore") selection.year = y;
        journalId = action === "restore" ? id : "";
        journalTab = "story";
      }
      render();
    } finally {
      savingBin = false;
    }
  }


  function storyPanel(project,year,writable){
    const all=entries(year);
    const reviews=new Map(all.filter(m=>m.stage).map(m=>[m.id,flowReview(project,m.section,m.key)]));
    const status=m=>reviews.get(m.id)?.label||score(m);
    const group=m=>m.section?.id||"standalone";
    const list=all.filter(m=>(!storyGroup||group(m)===storyGroup)&&(!storyStatus||status(m)===storyStatus));
    const m=list.find(x=>x.id===journalId)||list.at(-1);
    if(m?.id!==journalId){journalId=m?.id||"";mediaIndex=0;}
    if(!m)presenting=false;
    const pick=r=>control("pick-story",(r.date?r.date.slice(5).replace("-","/"):"待定")+
      (r.stage?" · 流程　":" · 補登　")+r.title+"　｜ "+status(r),r.id,r===m);
    const filter=(key,title,values,current)=>`<select aria-label="${title}" data-atlas-filter="${key}">${opts([["",title],...values],current)}</select>`;
    const bar=presenting?`<div class="atlas-row"><b>${esc(project.title)} · ${esc(selection.year)} 年度</b>
      <div class="atlas-inline">${control("pick-story","上一筆",list[(list.indexOf(m)+list.length-1)%list.length].id)}
      ${control("pick-story","下一筆",list[(list.indexOf(m)+1)%list.length].id)}${control("present","結束展示")}</div></div>`:
      `<div class="atlas-row"><div class="atlas-inline">${control("story-tab","里程碑歷程","story",journalTab==="story")}
      ${control("story-tab","年度時間軸","timeline",journalTab==="timeline")}
      ${control("story-tab","量化查核點","check",journalTab==="check")}</div>
      <div class="atlas-inline">${writable?control("moment","＋ 補登獨立歷程"):""}${m?control("present","成果展示"):""}</div></div>
      ${journalTab==="check"?"":`<div class="atlas-inline">
      ${filter("storyGroup","全部分項",[...(year.sections??[]).map(s=>[s.id,s.name]),["standalone","獨立歷程"]],storyGroup)}
      ${filter("storyStatus","全部狀態",[...new Set(all.map(status))].map(s=>[s,s]),storyStatus)}
      <small>共 ${list.length} 筆</small>${storyGroup||storyStatus?linkButton("reset-story","清除篩選"):""}</div>`}`;
    let content="";
    if(journalTab==="timeline"){
      const quarters=[1,2,3,4];
      if(list.some(x=>!x.date))quarters.push(0);
      content=`<div class="ms-timeline">${quarters.map(q=>`<div><b>${q?"第"+q+"季":"日期待定"}</b>
        ${list.filter(x=>(x.date?Math.ceil(+x.date.slice(5,7)/3):0)===q).map(pick).join("")||"<small>尚無里程碑</small>"}</div>`).join("")}</div>`;
    }else if(journalTab==="check"){
      const rows=all.filter(r=>r.rule && r.rule!=="text").map(r=>`<tr><td>${control("pick-story",r.title,r.id)}</td><td>${esc(comparisons.find(x=>x[0]===r.rule)?.[1])} ${esc(r.target)} ${esc(r.unit)}</td><td>${esc(r.actual===""?"待填":r.actual)}</td><td>${pill(score(r))}</td></tr>`);
      for(const section of year.sections??[])for(const stage of Object.values(section.stages??{}).filter(shownStage)){
        for(const c of stage.checks??[])rows.push(`<tr><td>${esc(section.name)} · ${esc(stage.milestone||"查核點")}</td><td>${esc(c.target)}</td><td>${esc(c.actual||"待填")}</td><td>${pill(checksLabel(c.status))}</td></tr>`);
      }
      content=`<div class="atlas-table"><table><thead><tr><th>年度項目</th><th>預定目標</th><th>實測</th><th>狀態</th></tr></thead><tbody>${rows.join("")}</tbody></table>${rows.length?"":"尚無量化項目"}</div>`;
    }else if(m){
      const doc=atlas(project).documents?.find(d=>d.id===m.doc);
      const related=annualGroups(year).flatMap(indicators).filter(k=>k.moments?.includes(m.id));
      const card=m.stage?reviewCard(project,m,writable,reviews.get(m.id)):`<article class="stack">
        <div class="atlas-row"><h2>${esc(m.title)}</h2>${pill(score(m))}</div>
        <small>${esc(prettyDate(m.date))}　${esc(m.place)}</small>
        ${gallery(project,m,writable)}
        <div><b>成果摘要</b><p class="atlas-text">${esc(m.story||"尚未填寫")}</p></div>
        ${m.rule&&m.rule!=="text"?`<p>目標 ${esc(comparisons.find(x=>x[0]===m.rule)?.[1])} ${esc(m.target)} ${esc(m.unit)}　／ 實測 ${esc(m.actual===""?"待填":m.actual)}</p>`:""}
        <p>${esc(m.evidence)}</p>
        ${related.map(k=>pill(k.name+" · "+result(k))).join("")}
        ${presenting?"":`<div class="atlas-inline">${m.log?linkButton("log","來源工作紀錄 ↗",m.log):""}${doc?documentLink(doc):""}
        ${writable?linkButton("moment","編輯里程碑",m.id)+binButton("move","刪除里程碑",selection.year,m.id):""}</div>`}</article>`;
      content=`<div class="journal">${presenting?"":"<div>"+list.map(pick).join("")+"</div>"}${card}</div>`;
    }else content=all.length?"沒有符合篩選的歷程。":"本年度尚無里程碑。可從專案流程建立或手動補登。";
    return `<section class="atlas-panel atlas-pad stack ms-panel ${presenting?"ms-present":""}">${bar}${content}</section>`;
  }
  function checksLabel(status) {
    return checks[status] || "待查核";
  }
  function momentEditor(project, id = "", log) {
    if (!project || !context().canEdit(project.id)) throw Error("沒有編輯權限。");
    const data = atlas(project);
    const all = Object.values(data.years ?? {}).flatMap((y) => y.moments ?? []);
    const old = all.find((r) => (id ? r.id === id : log && r.log === log.id));
    if (old && Object.values(data.years ?? {}).some(a => (a.atlasTrash || a.atlasHidden) && a.moments?.includes(old)))
      throw Error("請先復原來源年度。");
    if (old?.atlasTrash) throw Error("此筆歷程在回收區，請先復原。");
    const m = old ?? {
      title: log?.title,
      date: log?.date,
      place: log?.location,
      log: log?.id,
      story: [log?.activity, log?.result, log?.conclusion].filter(Boolean).join("\n"),
      state: log ? "done" : "plan",
    };
    const date =
      m.date || (!selection.year || selection.year === yearNow() ? dateKey() : String(Number(selection.year) + 1911) + "-01-01");
    const expected = context().version(project.team, project.id);
    modal(
      old ? "編輯里程碑" : "新增里程碑",
      formBody(
        `<input type="hidden" name="id" value="${esc(old?.id)}"><input type="hidden" name="project" value="${esc(project.id)}"><input type="hidden" name="expected" value="${esc(expected)}">
 <p>${esc(project.title)} · 依日期自動歸入年度</p>
 ${field("title", "里程碑名稱", m.title, 120, true)}
 <div class="form-grid"><label>日期<input type="date" name="date" value="${esc(date)}" required></label>${select("state", "執行狀態", progressTypes, m.state)}</div>
 ${field("place", "地點", m.place, 160)}${area("story", "執行論述", m.story, 12500)}
 ${select("log", "關聯工作紀錄與影像", [["", "無"], ...projectLogs(project).map((l) => [l.id, l.date + " " + l.title])], m.log)}
 ${upload("補充照片、GIF 或影片", "image/*,video/*")}
 ${m.file ? '<label><input type="checkbox" name="clear"> 移除原補充影像</label>' : ""}
 ${field("evidence", "成果佐證", m.evidence, 360)}
 ${select("doc", "連結圖鑑文件版本", [["", "無"], ...(data.documents ?? []).map((d) => [d.id, d.name + " " + (d.version || "")])], m.doc)}
 ${select("rule", "量化判定", comparisons, m.rule)}
 <div class="form-grid"><label>目標值<input type="number" step="any" name="target" value="${esc(m.target)}"></label><label>實測值<input name="actual" type="number" step="any" value="${esc(m.actual)}"></label></div>${field("unit", "單位（例如 cm、%）", m.unit, 24)}`,
        "儲存里程碑",
        "journal",
      ),
    );
  }
  async function saveMoment(fields) {
    const v = (k) => String(fields.get(k) ?? "").trim();
    const project = context().projects.find((p) => p.id === v("project"));
    if (!project || !context().canEdit(project.id)) throw Error("沒有編輯權限。");
    const data = structuredClone(atlas(project));
    data.years ??= {};
    const y = String(Number(v("date").slice(0, 4)) - 1911);
    if (!/^[1-9]\d{0,2}$/.test(y) || !v("title") || (v("rule") !== "text" && !v("target")))
      throw Error("請確認名稱、日期與量化目標值。");
    const item = Object.fromEntries(
      [
        "date",
        "title",
        "story",
        "place",
        "state",
        "rule",
        "target",
        "actual",
        "unit",
        "log",
        "doc",
        "evidence",
      ].map((k) => [k, v(k)]),
    );
    if (data.years[y]?.atlasTrash || data.years[y]?.atlasHidden)
      throw Error("請先復原年度或重新設定該年度。");
    item.id = v("id") || crypto.randomUUID();
    if (v("id") && !Object.values(data.years).some(a => a.moments?.some(m => m.id === item.id && !m.atlasTrash && !a.atlasTrash)))
      throw Error("此筆歷程已移除，請重新整理。");
    for (const year of Object.values(data.years)) {
      const old = year.moments?.find((r) => r.id === item.id);
      if (item.log && year.moments?.some((r) => r.log === item.log && r.id !== item.id))
        throw Error("此工作紀錄已收錄，請編輯原里程碑。");
      if (old) {
        if(old.storyUploads) item.storyUploads=old.storyUploads;
        if(old.storySelection) item.storySelection=old.storySelection.filter(token=>{
          const [logId,fileId]=JSON.parse(token);
          return logId ? item.log===logId : fileId!==old.file?.id || (!fields.has("clear")&&!fields.get("upload")?.size);
        });
        if (old.file && !fields.has("clear")) item.file = old.file;
        year.moments = year.moments.filter((r) => r !== old);
      }
    }
    if (fields.get("upload")?.size) {
      item.file = await storeFile(project, fields.get("upload"), "media");
      item.storySelection?.unshift(JSON.stringify(["",item.file.id]));
    }
    const year = (data.years[y] ??= { milestone: "", sections: [] });
    (year.moments ??= []).push(item);
    await save(project, data, v("expected"));
    focus({ ...project, atlas: data }, null, { year: y });
    resetStories();
    journalId = item.id;
    journalTab = "story";
    location.hash = "atlas";
  }
  function library() {
    const { projects:allProjects, teams, canEdit } = context();
    const projects = allProjects.filter(p => !atlas(p).cardTrash);
    const possibleYears = [...new Set(projects.flatMap(visibleYears))].sort((a,b)=>Number(a)-Number(b));
    if (!possibleYears.includes(filters.year)) filters.year = "";
    const summaries = new Map(projects.map(p => [p,cardSummary(p)]));
    const scoped = projects.filter((project) => {
      if ((sourceMode === "live" && project.archive) || (sourceMode === "history" && !project.archive))
        return false;
      const {dates} = summaries.get(project);
      return (
        (!filters.year || dates.includes(filters.year)) &&
        (!filters.team || project.team === filters.team) &&
        (!filters.status || projectStatus(project) === filters.status) &&
        (!filters.query ||
          `${project.title} ${project.goal ?? ""} ${atlas(project).abstract ?? ""} ${atlas(project).tags ?? ""} ${atlas(project).category ?? ""}`
            .toLowerCase()
            .includes(filters.query.toLowerCase()))
      );
    });
    const visible = scoped.filter((project) =>
      filters.metric === "help"
        ? projectHelp(project)
        : filters.metric === "due"
          ? summaries.get(project).soon
          : true,
    );
    const metric = (
      key,
      count,
      label,
      detail,
    ) => `<button class="atlas-metric" type="button" data-command="atlas-metric" data-id="${key}" aria-pressed="${filters.metric === key}">
      <span>${label}</span><strong>${count}</strong><small>${detail}</small></button>`;
    const filter = (name, label, items, value) =>
      `<label>${label}<select data-atlas-filter="${name}">${opts(items, value)}</select></label>`;
    const cards = visible
      .map((project) => {
        const {dates,y,next,late} = summaries.get(project);
        const editable = !project.overviewOnly && canEdit(project.id);
        const annual = atlas(project).years?.[y];
        const help = projectHelp(project);
        const team = teams.find((item) => item.id === project.team);
        return `<article class="atlas-card atlas-panel" data-command="atlas-project" data-id="${esc(project.id)}">${filters.layout === "cards" ? `<div class="atlas-cover">${cover(project)}</div>` : ""}
        <div class="atlas-card-body"><div class="atlas-inline">${pill(projectStatus(project))}${pill(project.archive ? "獨立歷史專案" : "連結專案流程")}${help ? pill("需主管協助", "amber") : ""}</div>
          <h2>${esc(project.title)}</h2><p class="atlas-muted">${esc(team?.name ?? "")}${dates.length ? " · " + esc(dates.join("、")) + " 年" : ""}</p>
          ${y&&!project.overviewOnly?`<p>${esc(y)} 年 · ${scoreLabel(annualGroups(annual).flatMap(indicators))}</p>`:""}
          <div class="atlas-next"><small>${next ? (next.due < dateKey() ? "逾期查核點" : "下一個查核點") : y ? "年度里程碑" : "尚無可顯示年度"}</small>
            <strong>${esc(next?.target || yearGoal(annual) || (y ? "待設定" : ""))}</strong>
            ${next ? `<span>${esc(prettyDate(next.due))}</span>` : ""}${help ? `<span class="atlas-help-text">${esc(help)}</span>` : ""}</div>
          ${late ? pill("逾期查核 "+late+" 項","amber") : ""}
          <div class="atlas-inline">${linkButton("project","查看計畫 →",project.id)}
          ${editable ? control("card-remove","移除卡片",project.id) : ""}</div>
          ${editable && y ? `<div class="atlas-inline">
            ${next?.id ? linkButton("card-omit","移除此查核摘要",JSON.stringify([project.id,next.id])) : ""}
            ${linkButton("bin-move","刪除 "+y+" 年度",JSON.stringify([project.id,y,""]))}
          </div>` : ""}</div></article>`;
      })
      .join("");
    return `<div class="atlas"><header class="atlas-heading"><h1>專案圖鑑</h1><p>查看完整計畫、近期查核與場域成果。</p></header>
      ${libraryTools()}${cardBin(allProjects)}<div class="atlas-metrics">${metric("", scoped.length, "全部計畫", "目前篩選範圍")}
        ${metric("help", scoped.filter((project) => projectHelp(project)).length, "需主管協助", "待協調或決策")}
        ${metric("due", scoped.filter((project) => summaries.get(project).soon).length, "即將查核", "未來 30 天")}</div>
      <form class="atlas-filters" data-atlas-search>
        ${filter("year", "年度", [["", "全部年度"], ...possibleYears.map((y) => [y, y + " 年"])], filters.year)}
        ${filter("team", "小組", [["", "全部小組"], ...teams.map((team) => [team.id, team.name])], filters.team)}
        ${filter("status", "狀態", [["", "全部狀態"], ...Object.values(projectStates).map((status) => [status, status]), ["未設定", "未設定"]], filters.status)}
        <label>搜尋名稱、摘要或技術<input type="search" name="query" value="${esc(filters.query)}"></label><button class="atlas-control" type="submit">搜尋</button>
      </form>
      <div class="atlas-row"><h2>計畫清單</h2><div class="atlas-inline">${control("layout", "卡片", "cards", filters.layout === "cards")}${control("layout", "清單", "list", filters.layout === "list")}</div></div>
      <div class="atlas-grid ${filters.layout === "list" ? "list" : ""}">${cards || '<p class="atlas-panel atlas-pad">沒有符合條件的專案。</p>'}</div></div>`;
  }

  function detail(project) {
    const { teams, canEdit } = context();
    const data = atlas(project);
    const stages = phaseList(data);
    const planYears = data.years ?? {};
    const displayedYears = visibleYears(project);
    const hasYears = displayedYears.length > 0;
    if (!displayedYears.includes(selection.year))
      selection.year = defaultYear(displayedYears);
    const year = hasYears ? planYears[selection.year] : undefined;
    const sections = year?.sections ?? [];
    if (!sections.some((item) => item.id === selection.section)) selection.section = sections[0]?.id ?? "";
    const section = sections.find((item) => item.id === selection.section);
    if (!Object.hasOwn(stages, selection.stage))
      selection.stage = section?.current || Object.keys(stages)[0];
    const points = Object.values(section?.stages??{}).flatMap(m=>m.checks??[]);
    const point = points.find((item) => item.id === selection.check);
    const writable = !project.overviewOnly && canEdit(project.id);
    const help = projectHelp(project);
    const docs = latestDocuments(data).filter(
      (d) =>
        d.scope === "project" ||
        (d.year === selection.year &&
          (d.scope === "year" || d.section === section?.id)),
    );
    const tasks =
      context()
        .breakdown(project, selection.year)
        .nodes.find((s) => s.id === section?.id)
        ?.list ??
      [];
    const gallery = Object.values(section?.stages??{}).flatMap(m=>m.media??[]).map((item) => {
      const record = projectLogs(project).find((log) => log.id === item.ref?.[0]);
      const file = item.file || record?.media?.find((f) => f.id === item.ref?.[1]);
      return `<figure>${file ? visual(file, record) : "來源影像已移除"}
        <figcaption>${esc(item.caption || file?.name)} ${writable ? linkButton("media", "編輯", item.id) : ""}</figcaption></figure>`;
    });
    const stageCodes = context().breakdown(project, selection.year).codes;
    const workRow = (t) => {
      const group = branches(section).find((g) => assigned(g, t.id));
      const code = stageCodes.get(t.id);
      const links = (t.links ?? []).flatMap((link, index) =>
        index !== t.links.length - 1
          ? []
          : httpsLink(link.url)
            ? `<a href="${esc(httpsLink(link.url))}" target="_blank" rel="noopener noreferrer">${t.phase === "done" ? "已核可" : "最新交付"} v${index + 1} ↗</a>`
            : "",
      );
      const logs = projectLogs(project).filter((log) => log.task === t.id);
      return `<tr><th><button class="atlas-link" data-command="detail" data-id="${esc(t.id)}">${esc(code)}　${esc(t.title)}</button></th>
        <td>${context().memberName(t.owner)}</td><td>${esc(t.deliverable)}
        <div class="atlas-inline"><button class="atlas-link" data-command="hub-files" data-id="${esc(t.id)}">全部版本</button>${links.join("")}${latestDocuments(
          data,
        )
          .filter((d) => d.task === t.id)
          .map(documentLink)
          .join("")}
        ${logs.map((log) => linkButton("log", log.title, log.id)).join("")}</div></td><td>${context().badge(t)}</td></tr>`;
    };

    return `<div class="atlas"><div class="atlas-row">${linkButton("home", "← 專案圖鑑")}
      <div class="atlas-inline">${project.archive ? (context().projects.some((p) => !p.archive && p.id === data.linked && p.team === project.team) ? control("flow", "查看關聯流程 ↗", data.linked) : pill("獨立歷史專案")) : control("flow", "查看專案流程 ↗", project.id)}${writable ? control("settings", "編輯圖鑑") : ""}</div></div>
      <header class="atlas-panel atlas-pad stack"><div class="atlas-inline"><h1>${esc(project.title)}</h1>${pill(projectStatus(project))}${data.category ? pill(data.category) : ""}${data.tags ? pill(data.tags) : ""}</div>
      <p>計畫期間　${esc(prettyDate(data.start) || "待設定")} – ${esc(prettyDate(data.end) || "待設定")}　·　${esc(teams.find((t) => t.id === project.team)?.name)}</p>
      <p class="atlas-text"><b>計畫摘要　</b>${esc(data.abstract || project.goal || "待填寫")}</p>
      ${help ? `<div class="atlas-assist"><strong>需主管協助</strong>${esc(help)}</div>` : ""}</header>
      ${
        project.overviewOnly
          ? "<p>此帳號僅可查看專案摘要。</p>"
          : `
      <section class="atlas-panel atlas-pad stack"><h2>年度里程碑</h2><div class="atlas-years">
        ${displayedYears
          .map(
            (
              y,
            ) => `<div class="stack"><button style="width:100%" class="atlas-year atlas-panel" type="button" data-command="atlas-year" data-id="${esc(y)}" aria-pressed="${y === selection.year}">
        <strong>${esc(y)} 年</strong>${esc(yearGoal(planYears[y]) || "待設定")}<small>${esc(planYears[y]?.state)}</small></button>${writable ? binButton("move","刪除年度",y) : ""}</div>`,
          )
          .join("")}</div>
        ${year?.result ? `<p class="atlas-text">年度成果　${esc(year.result)}</p>` : ""}
        </section>
        ${writable ? recyclePanel(data) : ""}
        ${!hasYears ? "<p>目前沒有可顯示的年度，可由回收區復原或至編輯圖鑑設定年度。</p>" : `
        ${yearReport(project,year)}
        ${storyPanel(project, year, writable)}
        <section class="atlas-panel atlas-pad">
        <div class="atlas-inline"><strong>計畫分項</strong>${sections.map((s) => control("section", s.name, s.id, s === section)).join("")}
        ${writable ? linkButton("edit-section", "＋ 新增分項") + (section ? linkButton("edit-section", "編輯分項", section.id) + linkButton("group","＋ 新增子項") : "") : ""}</div>
      </section>
      ${
        section
          ? `${outcomes(project,[section],false)}
        <section class="atlas-panel atlas-pad stack">
        <div class="atlas-row"><h2>執行影像</h2>
        ${writable ? control("media", "從工作紀錄簿選取 / 新增影像") : ""}</div>
        <div class="phase-media">${gallery.join("") || "<p class='atlas-muted'>此分項尚無影像。</p>"}</div>
        ${Object.values(section.stages??{}).filter(m=>m.story&&!m.milestone).map(m=>`<p class="atlas-text">${esc(m.story)}</p>`).join("")}</section>
        <section class="atlas-panel atlas-pad stack"><div class="atlas-row"><h2>工作項與對應產出</h2>
        <div class="atlas-inline">${writable && allGroups(data).length ? linkButton("assign", "歸類工作") : ""}<button type="button" class="atlas-link" data-command="hub-files" data-project="${esc(project.id)}">成果文件庫 ↗</button></div></div>
        ${
          tasks.length
            ? `<div class="atlas-table"><table><thead><tr><th>工作項</th><th>主責</th><th>交付成果與紀錄</th><th>工作狀態</th></tr></thead>
        <tbody>${tasks.map(workRow).join("")}</tbody></table></div>`
            : "<p>請在專案流程建立子項，將工作歸入子項。</p>"
        }</section>`
          : "<p>請先新增分項，再新增子項及查核點。</p>"
      }
      `}
      <div>
      <section class="atlas-panel atlas-pad"><div class="atlas-row"><h2>計畫書與報告</h2>${writable ? linkButton("report", "＋ 上傳檔案") : ""}</div>
      ${docs.map((d) => `<div class="atlas-row file-row">${documentLink(d)}${d.file && (d.file.type === "application/pdf" || context().mediaTypes.includes(d.file.type)) ? linkButton("preview", "預覽", d.id) : ""}${writable ? linkButton("new-version", "新增版本", d.id) : ""}</div>`).join("") || "尚未加入文件"}</section></div>
      ${point ? evidence(project, point) : ""}`
      }</div>`;
  }

  function evidence(project, point) {
    const record = projectLogs(project).find((item) => item.id === point.record);
    const related = annualGroups(atlas(project).years?.[selection.year]).flatMap(indicators).filter(k=>k.points.includes(point.id));
    return `<section class="atlas-panel atlas-pad" id="atlas-evidence"><h2>${esc(point.target)}｜查核佐證</h2>
      ${related.map(k=>`<p>${linkButton("kpi-focus",k.name,k.id)} · ${result(k)}　
        ${(atlas(project).documents??[]).filter(d=>k.docs.includes(d.id)).map(documentLink).join("　")}
        ${projectLogs(project).filter(l=>k.logs.includes(l.id)).map(l=>linkButton("log",l.title,l.id)).join("　")}</p>`).join("")}
      <div class="atlas-evidence">
        <div><h3>執行照片</h3><div class="atlas-photos">${
          images(record)
            .map((file) => photo(record, file))
            .join("") || '<p class="atlas-muted">尚無關聯照片。</p>'
        }</div>
          ${record ? linkButton("log", "開啟原始工作紀錄 →", record.id) : '<p class="atlas-muted">尚無可檢視的來源紀錄。</p>'}</div>
        <div><h3>執行論述</h3><p class="atlas-text">${esc(point.summary || record?.result || record?.activity || "尚未填寫。")}</p></div>
        <div><h3>交付檔案</h3>${
          (point.files ?? [])
            .map((file) => {
              const url = httpsLink(file.url);
              return `<p>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(file.name || "開啟檔案")} ↗</a>` : esc(file.name)}
            ${pill(file.state || "待提交", "amber")}</p>`;
            })
            .join("") || '<p class="atlas-muted">尚未設定交付檔案。</p>'
        }</div>
      </div></section>`;
  }

  function view() {
    const project = context().projects.find((item) => item.id === selection.project);
    return project ? detail(project) : library();
  }

  function relatedWork(project, section, phase) {
    const work = new Map(projectWork(project).map(t=>[t.id,t]));
    const owner=section.stages?.[phase]?.groupId;
    return branches(section).filter(g=>!owner||g.id===owner).flatMap(group=>(group.items??[])
      .filter(item=>work.has(item.id))
      .map(item=>({item,group,task:work.get(item.id)})));
  }

  function linkFields(project,section,phase,id) {
    if (project.archive) return "";
    const rows=relatedWork(project,section,phase);
    return `<fieldset class="collaborators"><legend>關聯工作（可複選）</legend>
      ${rows.map(({item,group,task})=>`<label><input type="checkbox" name="related" value="${esc(item.id)}"
        ${linkedIds(item).includes(id)?"checked":""}> ${esc(group.name)} ／ ${esc(task.title)}</label>`).join("") ||
      "目前尚無工作，可於建立工作時勾選查核點。"}</fieldset>`;
  }

  function auditEditor(el) {
    const {section,group,phase,editor:kind,id}=el.dataset;
    if (!["stage","check"].includes(kind)) return;
    Object.assign(selection,{section,group,stage:phase,check:id,panel:"audit"});
    editor(kind,id);
  }

  function editor(kind, id) {
    const { projects, canEdit, version } = context();
    const project = projects.find((item) => item.id === selection.project);
    if (!project || project.overviewOnly || !canEdit(project.id)) return;
    const data = atlas(project);
    const year = data.years?.[selection.year];
    const section = year?.sections.find((item) => item.id === (kind === "section" ? id : selection.section));
    if(kind==="media" && section && id) {
      const source=Object.entries(section.stages).find(([,m])=>m.media?.some(file=>file.id===id));
      if(!source) throw Error("找不到原始影像。");
      selection.stage=source[0];
    }
    const stage = section?.stages[selection.stage];
    const point = stage?.checks.find((item) => item.id === id);
    const docs = projectLogs(project);
    const fileStates = ["草稿", "待提交", "已提交", "已確認"];
    const fileValues = [["", "未設定"], ...fileStates.map((name) => [name, name])];
    const hidden = Object.entries({
      project: project.id,
      expected: version(project.team, project.id),

      year: selection.year,
      section: selection.section,
      stage: selection.stage,
      id,
      kind,
    })
      .map(([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`)
      .join("");
    let fields, title;
    if (extras.includes(kind)) {
      title = titles[kind];
      fields = extraFields(kind, id, project, data, section, stage);
    } else if (kind === "settings") {
      title = "圖鑑設定";
      const media = docs.flatMap((record) =>
        images(record).map((file) => [JSON.stringify([record.id, file.id]), `${record.title}｜${file.name}`]),
      );
      fields =
        (project.archive
          ? field("archiveTitle", "專案名稱", project.title, 100, true) +
            select(
              "linked",
              "關聯既有流程（選填，僅建立捷徑）",
              [
                ["", "保持獨立"],
                ...context()
                  .projects.filter((p) => !p.archive && p.team === project.team && !p.overviewOnly)
                  .map((p) => [p.id, p.title]),
              ],
              data.linked,
            )
          : "") +
        field("category", "計畫類型", data.category, 80) +
        field("tags", "技術領域／關鍵字", data.tags, 240) +
        select("status", "計畫狀態", [["", "未設定"], ...Object.entries(projectStates)], data.status) +
        `<div class="form-grid">${dateInput("start", "計畫開始", data.start)}${dateInput("end", "計畫結束", data.end)}</div>` +
        area("abstract", "計畫摘要", data.abstract ?? project.goal) +
        upload("上傳新封面（優先顯示）", "image/png,image/jpeg,image/gif,image/webp") +
        (data.poster
          ? '<label><input type="checkbox" name="clearPoster">移除自訂封面，改用下方選項</label>'
          : "") +
        field("help", "需主管協助事項", data.help, 240) +
        select(
          "cover",
          "計畫封面",
          [["", "使用計畫字首"], ...media],
          data.cover ? JSON.stringify(data.cover) : "",
        ) +
        `<label>設定年度（民國）<input type="number" name="editYear" min="1" max="999" value="${esc(selection.year || (data.years?.[yearNow()] ? "" : yearNow()))}" required></label>` +
        `<p class="muted">輸入已有年度可更新該年度里程碑，輸入新年度可新增。</p>` +
        field("milestone", "年度里程碑", year?.milestone, 180) +
        dateInput("targetDate","年度里程碑預定日",year?.targetDate) +
        select("yearState", "年度狀態", yearStates, year?.state) +
        area("result", "年度實際成果", year?.result);
    } else if (kind === "section") {
      title = id ? "編輯計畫分項" : "新增計畫分項";
      fields = field("name", "分項名稱", section?.name, 100, true);
    } else if (kind === "stage") {
      if (!section) return;
      title = stage ? "編輯里程碑" : "新增里程碑";
      const choices=branches(section).map(g=>[g.id,g.name]);
      if (stage && !stage.groupId) choices.unshift(["","分項共用"]);
      fields = select("ownerGroup","所屬子項",choices,stage?stage.groupId||"":selection.group)+
        field("milestone","里程碑名稱 *",stage?.milestone,180,true)+
        dateInput("targetDate","預定日期",stage?.targetDate)+area("story","執行說明",stage?.story);
    } else {
      if (!section || !stage) return;
      title = id ? "編輯查核點" : "新增查核點";
      fields =
        `<strong>${esc(stage?.milestone || "分項共用查核點")}</strong>`+
        linkFields(project,section,selection.stage,id) +
        (stage?.groupId ? `<fieldset class="collaborators"><legend>關聯 KPI</legend>${
          indicators(branches(section).find(g=>g.id===stage.groupId)).map(k=>
          `<label><input type="checkbox" name="auditKpi" value="${esc(k.id)}" ${k.points.includes(id)?"checked":""}> ${esc(k.name)}</label>`).join("")||"請先建立 KPI"}</fieldset>` : "")+
        field("code", "查核點編號", point?.code, 40) +
        field("target", "原訂查核目標", point?.target, 180, true) +
        `<label>預定查核日<input name="due" type="date" value="${esc(point?.due)}"></label>` +
        area("actual", "實際結果", point?.actual, 600) +
        select("status", "查核狀態", Object.entries(checks), point?.status ?? "pending") +
        select(
          "record",
          "關聯工作紀錄",
          [["", "尚未關聯"], ...docs.map((log) => [log.id, `${log.date ?? ""}｜${log.title}`])],
          point?.record,
        ) +
        area("summary", "執行論述", point?.summary) +
        [0, 1, 2]
          .map((index) => {
            const file = point?.files?.[index];
            return `<fieldset><legend>交付檔案 ${index + 1}</legend>${field("fileName" + index, "檔名", file?.name, 120)}
            <label>連結 <input type="url" name="fileUrl${index}" maxlength="1500" value="${esc(file?.url)}" placeholder="https://"></label>
            ${select("fileState" + index, "檔案狀態", fileValues, file?.state)}</fieldset>`;
          })
          .join("");
    }
    if (kind === "group" || kind === "section") {
      const current = kind === "group" ? branches(section).find((g) => g.id === id) : section;
      const choices = Object.entries(context().assignable(project.id));
      fields =
        `<p>總計畫 · ${esc(project.title)}　${esc(selection.year)} 年</p>` +
        (kind === "group"
          ? select(
              "parentSection",
              "所屬分項",
              year.sections.map((s) => [s.id, s.name]),
              section.id,
            )
          : "") +
        fields +
        select("nodeOwner", "負責人", [["", "未指派"], ...choices], current?.owner) +
        area("nodeDescription", "說明", current?.description, 500);
    }
    modal(title, formBody(hidden + fields, "儲存", "atlas-save"));
    const form = document.querySelector('form[data-kind="atlas-save"]');
    if (kind === "assign") {
      const active = projectWork(project).find((t) => t.id === id);
      const preset = allGroups(data).find((g) => g.id === id);
      context().picker(
        form,
        project,
        active ? context().branchFor(active) : { group: preset?.id, phase: selection.stage },
        selection.year,
        true,
      );
      if (!active && !preset)
        form.elements.task.onchange = () => {
          const chosen = projectWork(project).find((t) => t.id === form.elements.task.value);
          context().picker(form, project, chosen ? context().branchFor(chosen) : {}, selection.year, true);
        };
    }
    if (kind === "assign" && projectWork(project).some((t) => t.id === id)) {
      form.elements.task.disabled = true;
      form.insertAdjacentHTML("beforeend", `<input type="hidden" name="task" value="${esc(id)}">`);
    }
    if (kind === "settings") {
      form.elements.editYear.addEventListener("change", (event) => {
        const target = data.years?.[event.target.value];
        form.elements.milestone.value = target?.milestone ?? "";
        form.elements.targetDate.value = target?.targetDate ?? "";
        form.elements.yearState.value = target?.state ?? "";
        form.elements.result.value = target?.result ?? "";
      });
    }
  }

  async function submit(fields) {
    const val = (key) => String(fields.get(key) ?? "").trim();
    const { projects, canEdit } = context();
    const project = projects.find((item) => item.id === val("project"));
    if (!project || project.overviewOnly || !canEdit(project.id)) throw new Error("沒有編輯此圖鑑的權限。");
    const data = structuredClone(atlas(project));
    data.years ??= {};
    const kind = val("kind");
    const yearKey = kind === "settings" ? val("editYear") : val("year");
    if (!/^[1-9]\d{0,2}$/.test(yearKey)) throw new Error("請輸入有效民國年度。");
    const year = (data.years[yearKey] ??= { milestone: "", sections: [] });
    if (kind !== "settings" && (year.atlasTrash || year.atlasHidden))
      throw Error("該年度已移除，請先復原再編輯。");
    const id = val("id");
    let selectedSection = val("section");
    let selectedCheck = "";
    if (kind==="kpi") {
      writeIndicator(project,year,id,fields,val);
    } else if (extras.includes(kind)) {
      await updateExtra(kind, { year, id, data, fields, val, project });
    } else if (kind === "settings") {
      if (year.atlasTrash) throw Error("此年度在圖鑑回收區，請先復原或選擇其他年度。");
      if (year.atlasHidden) {
        if(!confirm("是否重新顯示此年度的共用流程資料？已永久刪除的獨立歷程無法復原。")) throw Error("已取消。");
        delete year.atlasHidden;
        for (const m of flowStories(year)) delete m.stage.hiddenByYear;
      }
      if (project.archive) data.linked = val("linked");
      data.tags = val("tags");
      data.category = val("category");
      data.start = val("start");
      data.end = val("end");
      if (data.start && data.end && data.end < data.start) throw new Error("請確認計畫起訖日。");
      data.abstract = val("abstract");
      year.state = val("yearState");
      year.result = val("result");
      if (fields.has("clearPoster")) delete data.poster;
      if (fields.get("upload")?.size) data.poster = await storeFile(project, fields.get("upload"), "poster");
      let image;
      if (val("cover")) {
        image = JSON.parse(val("cover"));
        const record = projectLogs(project).find((log) => log.id === image[0]);
        if (!images(record).some((file) => file.id === image[1]))
          throw new Error("封面必須是此專案的工作紀錄照片。");
      }
      data.cover = image ?? [];
      data.help = val("help");
      data.status = Object.hasOwn(projectStates, val("status")) ? val("status") : "";
      year.milestone = val("milestone");
        year.targetDate = val("targetDate");
    } else if (kind === "section") {
      const name = val("name");
      if (!name || name.length > 100) throw new Error("請輸入分項名稱。");
      if (year.sections.some((item) => item.id !== id && item.name === name))
        throw new Error("同年度已有同名分項。");
      if (id) {
        const section = year.sections.find((item) => item.id === id);
        if (!section) throw new Error("找不到分項。");
        section.name = name;
      } else {
        selectedSection = crypto.randomUUID();
        year.sections.push({ id: selectedSection, name, stages: {} });
      }
    } else {
      const section = year.sections.find((item) => item.id === selectedSection);
      // Keep the legacy JSON key format required by handoff_save_project_atlas.
      const stageKey=val("stage") || "s-"+crypto.randomUUID();
      if (!section || !Object.hasOwn(section.stages,stageKey) && (kind!=="stage" || val("stage")))
        throw Error("找不到對應的里程碑。");
      const stage=section.stages[stageKey] ??= {checks:[]};
      if (kind==="stage") {
        const owner=val("ownerGroup");
        if (!val("milestone") || (owner && !branches(section).some(g=>g.id===owner)) ||
            (!owner && (!val("stage") || stage.groupId))) throw Error("請確認子項與里程碑名稱。");
        const ids=new Set(stage.checks.map(c=>c.id));
        if (owner && branches(section).some(g=>g.id!==owner &&
            (indicators(g).some(k=>k.points.some(id=>ids.has(id))) ||
             g.items.some(item=>linkedIds(item).some(id=>ids.has(id)))))){
          throw Error("其他子項仍有工作或 KPI 連結這些查核點，請先解除關聯。");
        }
        Object.assign(stage,{groupId:owner,milestone:val("milestone"),targetDate:val("targetDate"),story:val("story")});
      } else if (kind === "check") {
        const target = val("target");
        const status = val("status");
        const actual = val("actual");
        const record = val("record");
        if (!target || !Object.hasOwn(checks, status) || (status === "passed" && !actual))
          throw new Error("請填寫查核目標。標為已通過時需填寫實際結果。");
        if (record && !projectLogs(project).some((log) => log.id === record))
          throw new Error("請選擇本專案的工作紀錄。");
        const files = [0, 1, 2]
          .map((index) => ({
            name: val("fileName" + index),
            url: val("fileUrl" + index),
            state: val("fileState" + index),
          }))
          .filter((file) => file.name || file.url);
        if (files.some((file) => file.url && !httpsLink(file.url)))
          throw new Error("交付檔案請使用 HTTPS 連結。");
        selectedCheck = id || crypto.randomUUID();
        const point = {
          id: selectedCheck,
          code: val("code"),
          target,
          due: val("due"),
          actual,
          status,
          record,
          summary: val("summary"),
          files,
        };
        if (!project.archive) {
          const linked=new Set(fields.getAll("related"));
          for (const {item} of relatedWork(project,section,stageKey)) {
            const ids=new Set(linkedIds(item));
            if(linked.has(item.id)) ids.add(selectedCheck);
            else ids.delete(selectedCheck);
            setLinks(item,[...ids]);
          }
        }
        if (stage.groupId) {
          const selected=new Set(fields.getAll("auditKpi"));
          for(const k of indicators(branches(section).find(g=>g.id===stage.groupId))){
            const ids=new Set(k.points);
            if (selected.has(k.id)) ids.add(selectedCheck);
            else ids.delete(selectedCheck);
            k.points=[...ids];
          }
        }
        const index = stage.checks.findIndex((item) => item.id === id);
        if (id && index < 0) throw new Error("找不到這個查核點。");
        if (index < 0) stage.checks.push(point);
        else stage.checks[index] = point;
      } else throw new Error("無法辨識圖鑑表單。");
    }
    if (kind === "section") {
      const node = year.sections.find((s) => s.id === selectedSection);
      Object.assign(node, { owner: val("nodeOwner"), description: val("nodeDescription") });
      map.open?.add(node.id);
    }
    const liveTasks = new Set(
      context()
        .tasks.filter((t) => t.project === project.id)
        .map((t) => t.id),
    );
    for (const group of allGroups(data)) group.items = group.items.filter((t) => liveTasks.has(t.id));
    if (new Blob([JSON.stringify(data)]).size > 262144) throw new Error("圖鑑內容已達 256 KB，請縮短摘要。");
    await save(
      project.archive && kind === "settings" ? { ...project, title: val("archiveTitle") } : project,
      data,
      val("expected"),
    );
    selection = {
      project: project.id,
      panel:kind==="kpi"?"kpi":selection.panel,
      group:kind==="stage"?val("ownerGroup")||selection.group:kind==="kpi"?val("groupId"):kind==="group"?(id||year.sections.find(s=>s.id===val("parentSection"))?.groups?.at(-1)?.id):selection.group,
      kpi:kind==="kpi"?selection.kpi:"",
      year: kind === "assign" && val("group") ? val("wbsYear") : yearKey,
      section:
        kind === "group" ? val("parentSection") : kind === "assign" ? val("wbsSection") : selectedSection,
      stage: val("stage"),
      check: selectedCheck,
    };
  }

  async function command(action, id) {
    if (action.startsWith("card-")) return updateCard(action.slice(5),id);
    if (action.startsWith("bin-")) return changeBin(action.slice(4),id);
    if (action==="panel"){
      selection.panel=id;
      if(id==="budget") map.full=false;
      render();
      return;
    }
    if (action.startsWith("map-")) return mapAction(action.slice(4), id);
    if (action === "new-version") {
      const project = context().projects.find((p) => p.id === selection.project);
      const doc = project?.atlas?.documents?.find((d) => d.id === id);
      if (doc)
        return addDocument(
          project,
          context().tasks.find((t) => t.id === doc.task),
          id,
        );
      return;
    }
    if (extras.includes(action)) return editor(action, id);
    if (action === "download" || action === "preview") return download(id, action === "preview");
    const { projects, workLogs } = context();
    const activeProject = projects.find((p) => p.id === selection.project);
    if (action.startsWith("kpi-") && activeProject && !activeProject.overviewOnly) {
      const sections = atlas(activeProject).years?.[selection.year]?.sections ?? [];
      if (action==="kpi-moment") {
        resetStories();
        const annual = atlas(activeProject).years?.[selection.year];
        if (annual?.atlasTrash || annual?.atlasHidden || annual?.moments?.find(m => m.id === id)?.atlasTrash)
          throw Error("這筆圖鑑歷程已移除。");
        journalTab="story";
        journalId=id;
        selection.check="";
        if(location.hash!=="#atlas") location.hash="atlas";
        else render();
        requestAnimationFrame(()=>document.querySelector(".journal")?.scrollIntoView({block:"center"}));
        return;
      }
      if (action==="kpi-check") {
        for (const section of sections) {
          for (const [phase,stage] of Object.entries(section.stages??{})) {
            if (!stage.checks?.some(c=>c.id===id)) continue;
            Object.assign(selection,{section:section.id,group:stage.groupId||selection.group,stage:phase,check:id,panel:"audit"});
            if (location.hash!=="#atlas") location.hash="atlas";
            else render();
            requestAnimationFrame(()=>document.querySelector("#atlas-evidence")?.scrollIntoView({block:"center"}));
            return;
          }
        }
        return;
      }
      const group = sections.flatMap(branches).find(g=>g.id===id||indicators(g).some(k=>k.id===id));
      if (!group) return;
      if (action==="kpi-edit"||action==="kpi-new") return editIndicator(activeProject,group.id,action==="kpi-edit"?id:"");
      const section = sections.find(s=>branches(s).includes(group));
      if (selection.section!==section.id) {
        selection.stage=section.current||"";
        selection.check="";
      }
      selection.section=section.id;
      selection.group=group.id;
      selection.check="";
      if(action==="kpi-focus"||!indicators(group).length) selection.panel="kpi";
      selection.kpi=action==="kpi-focus" && selection.kpi!==id?id:"";
      if(location.hash==="#project") {
        const scroll=document.querySelector(".map-scroll");
        map.left=scroll?.scrollLeft||0;
        map.top=scroll?.scrollTop||0;
        map.open.add(section.id);
        map.open.add(group.id);
        map.task="";
        map.filter="all";
        map.query="";
      }
      render();
      if(action!=="kpi-focus" || location.hash!=="#project")
        document.querySelector(".outcome-panel")?.scrollIntoView({block:"nearest"});
      return;
    }
    switch (action) {
      case "archive":
        return archiveForm();
      case "source":
        sourceMode = id;
        filters.metric = filters.year = filters.team = filters.query = filters.status = "";
        break;
      case "display":
        return editDisplay(activeProject,id);
      case "photo":
        mediaIndex=Number(id);
        break;
      case "enlarge": {
        const el=document.querySelector(".ms-main");
        if(el?.requestFullscreen) await el.requestFullscreen();
        else if(el) window.open(el.firstElementChild.src,"_blank","noopener");
        return;
      }
      case "reset-story":
        resetStories();
        break;
      case "present":
        presenting=!presenting;
        journalTab="story";
        break;
      case "story-tab":
        journalTab = id;
        break;
      case "pick-story":
        if(journalTab==="check") storyGroup=storyStatus="";
        mediaIndex=0;
        journalId = id;
        journalTab = "story";
        break;
      case "moment":
        return momentEditor(activeProject, id);
      case "settings":
      case "edit-section":
      case "edit-stage":
      case "edit-check":
        editor(action.replace(/^edit-/, ""), id);
        return;
      case "flow":
        resetMap(id);
        if (selection.group) map.open.add(selection.group);
        openProject(id);
        return;
      case "log": {
        const record = workLogs.find((log) => log.id === id && log.project === selection.project);
        if (record) openLog(record);
        return;
      }
      case "home":
        resetStories();
        selection.project = "";
        break;
      case "project":
        resetStories();
        journalId = "";
        if (!projects.some((project) => project.id === id)) return;
        selection = { project: id, year: cardSummary(projects.find(p => p.id === id)).y || "", section: "", stage: "", check: "" };
        break;
      case "year":
        resetStories();
        selection.year = id;
        selection.section = "";
        selection.stage = "";
        selection.check = "";
        break;
      case "section":
        selection.section = id;
        selection.stage = "";
        selection.check = "";
        break;
      case "stage":
        selection.stage = id;
        selection.check = "";
        break;
      case "check":
        selection.check = selection.check === id ? "" : id;
        break;
      case "metric":
        filters.metric = filters.metric === id ? "" : id;
        break;
      case "layout":
        filters.layout = id === "list" ? "list" : "cards";
        break;
      default:
        return;
    }
    render();
    if(["present","pick-story","story-tab"].includes(action)){
      const panel=document.querySelector(".ms-panel");
      if(panel?.classList.contains("ms-present")) panel.scrollTop=0;
      else panel?.scrollIntoView({block:"start"});
    }
    const controls = document.querySelectorAll(`[data-command="atlas-${action}"]`);
    [...controls].find((control) => control.dataset.id === id)?.focus({ preventScroll: true });
    if (action === "project" || action === "home") {
      const heading = document.querySelector(".atlas h1");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus();
      window.scrollTo(0, 0);
    }
  }

  function setFilter(name, value) {
    if(name==="storyGroup" || name==="storyStatus"){
      if(name==="storyGroup") storyGroup=value;
      else storyStatus=value;
      mediaIndex=0;
      render();
      return;
    }
    if (!["year", "team", "status", "query"].includes(name)) return;
    filters[name] = value;
    render();
    document
      .querySelector(`[data-atlas-filter="${name}"], [data-atlas-search] [name="${name}"]`)
      ?.focus({ preventScroll: true });
  }

  async function hydrate(root, mediaUrls) {
    const records = context().workLogs;
    const report = root.querySelector(".annual-review");
    if (report && !report.open) {
      report.addEventListener("toggle",()=>{
        if(report.open) void hydrate(report,mediaUrls);
      },{once:true});
    }
    await Promise.all(
      [...root.querySelectorAll("[data-atlas-file]")].map(async (img) => {
        if(img.closest(".annual-review:not([open])")) return;
        const record = records.find((log) => log.id === img.dataset.atlasRecord);
        const file = img.dataset.asset
          ? JSON.parse(img.dataset.asset)
          : record?.media?.find((image) => image.id === img.dataset.atlasFile);
        if (!file) return;
        try {
          const blob = img.dataset.asset ? await loadFile(file) : await readMedia(file);
          if (!img.isConnected || img.closest("dialog:not([open])")) return;
          const url = URL.createObjectURL(blob);
          mediaUrls.set(img, url);
          img.src = url;
        } catch {
          if (!img.isConnected) return;
          const message = document.createElement("span");
          message.className = "atlas-photo-unavailable";
          message.textContent = "暫時無法讀取影像";
          img.replaceWith(message);
        }
      }),
    );
  }

  function focus(project, task, point) {
    resetStories();
    const data = atlas(project);
    const available = visibleYears(project);
    const year = defaultYear(available);
    selection = { project: project.id, year, section: "", stage: "", check: "" };
    resetMap(project.id);
    if (point) {
      if (point.year && !available.includes(String(point.year))) return;
      Object.assign(selection, point, {year:String(point.year || year)});
      if(point.section) map.open.add(point.section);
      if(point.group) map.open.add(point.group);
      return;
    }
    if (!task || task.project !== project.id) return;
    map.task = task.id;
    for (const [key, annual] of Object.entries(data.years ?? {})) {
      for (const section of annual.sections ?? []) {
        for (const group of branches(section)) {
          const item = assigned(group, task.id);
          if (!item) continue;
          if (!available.includes(key)) {
            map.task = "";
            return;
          }
          Object.assign(selection, { year: key, section: section.id, stage: item.phase });
          selection.group=group.id;
          map.open.add(section.id);
          map.open.add(group.id);
          return;
        }
      }
    }
    map.open.add("pending");
  }
  function addDocument(project, task, previousId, restore = false) {
    focus(project, task);
    const previous = atlas(project).documents?.find((d) => d.id === previousId);
    if (previous && previous.year && atlas(project).years?.[previous.year]) {
      Object.assign(selection, { year: previous.year, section: previous.section, stage: previous.phase });
    }
    editor("report", "");
    const form = document.querySelector('form[data-kind="atlas-save"]');
    if (!form) return;
    form.elements.task.value = task?.id || "";
    form.elements.scope.value = previous?.scope || (task ? "year" : "project");
    if (previous) {
      form.elements.name.value = previous.name;
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "previous";
      input.value = previousId;
      form.append(input);
      const series = atlas(project).documents.filter(
        (d) => (d.series || d.id) === (previous.series || previous.id),
      );
      let next = series.length + 1;
      while (series.some((d) => d.version?.toLowerCase() === `v${next}`)) next++;
      form.elements.version.value = "v" + next;
      form.elements.changes.required = true;
      form.elements.task.disabled = true;
      form.insertAdjacentHTML("beforeend", `<input type="hidden" name="task" value="${esc(previous.task)}">`);
      if (restore) {
        form.insertAdjacentHTML("beforeend", '<input type="hidden" name="restore" value="yes">');
        form.elements.changes.value = "還原自 " + (previous.version || previous.name);
        for (const key of ["upload", "url"]) form.elements[key].closest("label").hidden = true;
        document.querySelector("#dialog-title").textContent = "還原為新版";
        form.querySelector('[type="submit"]').textContent = "建立還原版本";
      } else document.querySelector("#dialog-title").textContent = "新增文件版本";
    }
  }
  return {
    auditEditor, logEvidence, saveLogEvidence,
    createArchive,
    momentEditor,
    saveDisplay,
    saveMoment,
    phases: labelsOf,
    visibleYears,
    currentYear: () => selection.year,
    focus,
    download,
    addDocument,
    view,
    command,
    submit,
    setFilter,
    hydrate,
    mapView,
    mountMap,
    bindTask,
    home() {
      resetStories();
      selection.project = "";
    },
  };
}
