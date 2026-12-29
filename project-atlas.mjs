import {linkedIds, setLinks} from "./planning.mjs?v=kpi1";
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
    phase: "階段設定",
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
    const phases = labelsOf(data);
    const tasks =
      kind === "report"
        ? context().tasks.filter((t) => t.project === project.id && !t.overviewOnly)
        : projectWork(project);
    if (kind === "phase") {
      const index = phases.findIndex(([key]) => key === id);
      return (
        field("name", "階段名稱（套用此計畫所有年度）", phaseList(data)[id], 60, true) +
        orderField(index < 0 ? phases.length : index, phases.length + (id ? 0 : 1))
      );
    }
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
          ...(section ? [["stage", "目前階段"]] : []),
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
    if (branch.group && (!group || !Object.hasOwn(phaseList(data), branch.phase)))
      throw new Error("請重新選擇子項與階段。");
    for (const g of groups) g.items = (g.items ?? []).filter((item) => item.id !== id);
    if (group) {
      const parent = Object.values(data.years)
        .flatMap((y) => y.sections)
        .find((s) => branches(s).includes(group));
      const ids=linkedIds(branch);
      if (ids.some(key=>!parent.stages?.[branch.phase]?.checks?.some(c=>c.id===key)))
        throw new Error("請重新選擇查核點。");
      const item={id,phase:branch.phase};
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
    if (kind === "phase") {
      if (!val("name")) throw new Error("請填寫階段名稱。");
      data.phases = labelsOf(data).filter(([key]) => key !== id);
      insertAt(data.phases, [id || "s-" + crypto.randomUUID(), val("name")], val("position"));
    } else if (kind === "group") {
      const dest = year.sections.find((s) => s.id === val("parentSection"));
      if (!dest || !val("name")) throw new Error("請確認分項與子項名稱。");
      dest.groups ??= [];
      const group = id ? branches(section).find((g) => g.id === id) : { id: crypto.randomUUID(), items: [] };
      if (!group) throw new Error("找不到子項。");
      if (id && dest !== section) {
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
      if (!section || !Object.hasOwn(phaseList(data), phase)) throw new Error("請選擇分項及階段。");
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
    const stages = Object.entries(section.stages ?? {});
    const points = stages.flatMap(([phase,stage]) =>
      (stage.checks ?? []).map(c => ({...c, phase, milestone:stage.milestone})));
    const annual = atlas(project).years?.[year];
    return { tasks, points, moments:annual?.moments??[], docs:atlas(project).documents ?? [], logs:projectLogs(project) };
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
      box("points","本分項里程碑與查核點",p=>[phaseList(atlas(project))[p.phase],p.milestone,p.code,p.target].filter(Boolean).join(" ／ "))+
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
  function outcomes(project,sections,flow) {
    const groups = sections.flatMap(branches);
    const group = groups.find(g=>g.id===selection.group) || groups[0];
    if (!group) return "";
    selection.group = group.id;
    const section = sections.find(s=>branches(s).includes(group));
    const codes = context().breakdown(project,selection.year).codes;
    return `<section class="atlas atlas-panel atlas-pad stack outcome-panel" data-group="${esc(group.id)}">
      <div class="atlas-inline"><b>子項成果</b>${groups.map(g=>control("kpi-group",codes.get(g.id)+" "+g.name,g.id,g===group)).join("")}</div>
      ${outcomeTable(project,section,group)}
      ${flow?'<div data-budget-chart hidden></div>':""}</section>`;
  }
  function yearReport(project,annual) {
    const groups = annualGroups(annual);
    const tasks = projectWork(project).filter(t=>groups.some(g=>assigned(g,t.id)));
    const sections = annual?.sections??[];
    const logIds = new Set(groups.flatMap(indicators).flatMap(k=>k.logs));
    const logs = projectLogs(project).filter(l=>logIds.has(l.id));
    const points = sections.flatMap(s=>Object.values(s.stages??{}).flatMap(stage=>stage.checks??[]));
    const docs = latestDocuments(atlas(project)).filter(d=>d.scope==="project"||d.year===selection.year||tasks.some(t=>t.id===d.task));
    return `<details class="atlas-panel atlas-pad annual-review"><summary><strong>年度成果審查模式</strong>　${scoreLabel(groups.flatMap(indicators))} · 工作完成 ${tasks.filter(t=>t.phase==="done").length}/${tasks.length} · 查核通過 ${points.filter(p=>p.status==="passed").length}/${points.length} · 文件 ${docs.length} 份</summary>
      <h2>${esc(selection.year)} 年 ｜ ${esc(annual?.milestone||"尚未設定年度目標")}</h2>
      ${sections.map(s=>`<h3>${esc(s.name)}</h3>${branches(s).map(g=>outcomeTable(project,s,g,true)).join("")}
        ${Object.values(s.stages??{}).map(stage=>`<p><b>${esc(stage.milestone)}</b> ${esc(stage.targetDate)}</p>
          ${(stage.checks??[]).map(p=>`<p>${linkButton("kpi-check",p.target,p.id)}　${esc(p.due)} · ${esc(checks[p.status])} · ${esc(p.actual||"待填實測")}</p>`).join("")}`).join("")}`).join("")}
      ${logs.length?`<h3>實地驗證與成果紀錄</h3>${logs.map(log=>`
        <p>${linkButton("log",log.title,log.id)}　${esc(log.result)}　${esc(log.conclusion)}</p>
        <div class="phase-media">${(log.media??[]).map(file=>`<figure>${visual(file,log)}</figure>`).join("")}</div>`).join("")}`:""}
      <h3>年度文件與全期計畫書</h3><div class="atlas-inline">${docs.map(documentLink).join("")||"尚未收錄"}</div>
      <p>下一年度　${esc(atlas(project).years?.[Number(selection.year)+1]?.milestone||"待規劃")}</p></details>`;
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
    const dates = years(project);
    if (!dates.includes(selection.year))
      selection.year = dates.includes(yearNow()) ? yearNow() : dates.at(-1) || yearNow();
    const sections = data.years?.[selection.year]?.sections ?? [];
    const { codes } = context().breakdown(project, selection.year, tasks);
    const { role, memberName, badge, canEdit, card } = context();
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
    const activeGroup = annualGroups(data.years?.[selection.year]).find(g=>g.id===selection.group);
    const activeKpi = indicators(activeGroup).find(k=>k.id===selection.kpi);
    const selected = tasks.find((t) => t.id === map.task);
    const filtering = map.filter !== "all" || Boolean(map.query);
    const groups = allGroups(data);
    const pending = tasks.filter((t) => !groups.some((g) => assigned(g, t.id)));
    const scope = tasks.filter(
      (t) => pending.includes(t) || sections.some((s) => branches(s).some((g) => assigned(g, t.id))),
    );
    function node(action, id, title, list, tools = "", children = "") {
      const done = list.filter((t) => t.phase === "done").length;
      const percent = list.length ? Math.round((done / list.length) * 100) : 0;
      return `<li><div class="map-node"><button class="map-heading" data-command="atlas-map-${action}" data-id="${esc(id)}">
        ${esc(title)} ${children ? "−" : "›"}<small>${done} / ${list.length} 完成 · ${percent}%</small>
        <progress value="${percent}" max="100"></progress></button><div class="atlas-inline">${tools}</div></div>
        ${children ? `<ul>${children}</ul>` : ""}</li>`;
    }
    function leaf(t, code = "") {
      return `<li><div class="map-node"><button class="map-heading" aria-pressed="${map.task === t.id || !!(activeKpi?.tasks.includes(t.id) && assigned(activeGroup,t.id))}" data-command="atlas-map-task" data-id="${esc(t.id)}">
        ${esc(code)} ${esc(t.title)}<small>${memberName(t.owner)} · ${esc(t.due || "未排期")}</small>${badge(t)}</button>
        ${writable ? linkButton("assign", "歸類工作", t.id) : ""}</div></li>`;
    }
    const expanded = (id) => map.open.has(id) || filtering;
    const tree = sections
      .map((s, i) => {
        const list = scope.filter((t) => branches(s).some((g) => assigned(g, t.id)));
        if (filtering && !list.some(matches)) return "";
        const children = branches(s)
          .map((g, j) => {
            const work = list.filter((t) => assigned(g, t.id));
            if (filtering && !work.some(matches)) return "";
            const tools = writable
              ? button("new", "＋ 工作", g.id) + button("move", "移入", g.id) + button("rename", "編輯", g.id)
              : "";
            return node(
              "toggle",
              g.id,
              `${codes.get(g.id)} ${g.name}`,
              work,
              control("kpi-group",scoreLabel(indicators(g)),g.id,selection.group===g.id) + tools,
              expanded(g.id)
                ? work
                    .filter(matches)
                    .map((t) => leaf(t, codes.get(t.id)))
                    .join("") || "<li>尚無工作</li>"
                : "",
            );
          })
          .join("");
        return node(
          "toggle",
          s.id,
          `分項 ${codes.get(s.id)}　${s.name}`,
          list,
          writable ? button("group", "＋ 子項", s.id) + linkButton("edit-section", "編輯", s.id) : "",
          expanded(s.id) ? children || "<li>請新增子項</li>" : "",
        );
      })
      .join("");
    const unassigned = pending.some(matches)
      ? node(
          "toggle",
          "pending",
          "待歸類（跨年度）",
          pending,
          "",
          expanded("pending")
            ? pending
                .filter(matches)
                .map((t) => leaf(t))
                .join("")
            : "",
        )
      : "";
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
      const phase = group && assigned(group, selected.id).phase;
      const linkedCheck = linkedIds(group && assigned(group, selected.id));
      const checksHere = (section?.stages[phase]?.checks ?? []).filter(
        (c) => linkedCheck.includes(c.id),
      );
      const tabs = {
        files: [...documents, ...urls],
        logs: logs.map((l) => linkButton("log", l.title, l.id)),
        checks: checksHere.map((c) => `<p>${esc(c.target)} · ${esc(checks[c.status])}</p>`),
      };
      drawer = `<aside class="map-drawer stack"><div class="atlas-row"><h2>工作詳情</h2>${button("task", "關閉", "")}</div>
        <div class="atlas-inline">${context().workTools(selected)}</div>${card(selected)}<p>審查人　${memberName(selected.reviewer)}<br>截止日　${esc(selected.due || "未排期")}</p>
        <p>${esc(phaseList(data)[phase] || "待歸類")}</p>
        <div class="atlas-inline">${[
          ["files", "交付成果"],
          ["logs", "工作紀錄"],
          ["checks", "階段查核"],
        ]
          .map(([k, v]) => button("tab", v, k, map.tab === k))
          .join("")}</div>
        ${tabs[map.tab].join("") || "<p>尚無資料</p>"}
        ${writable ? button("file", "上傳成果", selected.id) + button("move", "調整分組或階段", selected.id) : ""}</aside>`;
    }
    return `<section class="atlas map-box atlas-panel">
      <div class="atlas-inline"><select aria-label="流程年度" data-map-year>${opts(
        (dates.length ? dates : [selection.year]).map((y) => [y, y + " 年"]),
        selection.year,
      )}</select>
      ${button("atlas", "專案圖鑑 ↗")}${writable ? control("edit-section", "＋ 新增分項") + control("settings", "計畫設定") + control("phases", "執行階段設定") : ""}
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
      <div class="atlas-inline" data-plan-budget></div>
      <div class="map-layout"><div class="map-scroll"><ul class="mind-tree" style="zoom:${map.zoom}%">
        ${node(
          "atlas",
          project.id,
          project.title,
          scope.filter((t) => !pending.includes(t)),
          rootDocs + (writable ? control("report", "＋ 計畫書") : ""),
          tree + unassigned || "<li>目前無符合的分項或工作</li>",
        )}</ul></div>${drawer}</div>
      <div class="atlas-inline">${button("zoom", "−", "-10")}${button("zoom", map.zoom + "%", "0")}${button("zoom", "＋", "10")}${button("fit", "適合畫面")}
      <small>進度依年度已歸類工作確認件數計算</small></div></section>
      ${outcomes(project,sections,true)}`;
  }

  function mountMap() {
    const root = document.querySelector(".map-box");
    if (!root) return;
    root.classList.toggle("map-full", Boolean(map.full));
    const scroll = root.querySelector(".map-scroll");
    scroll.scrollLeft = map.left || 0;
    scroll.scrollTop = map.top || 0;
    root.querySelector("[data-map-year]").onchange = (event) => {
      selection.year = event.target.value;
      selection.section = selection.stage = selection.check = "";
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
    map.left = scroll.scrollLeft;
    map.top = scroll.scrollTop;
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
        else map.open.add(id);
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
        const tree = scroll.querySelector(".mind-tree");
        map.zoom = Math.max(
          20,
          Math.floor(
            100 * Math.min(1, scroll.clientWidth / tree.offsetWidth, scroll.clientHeight / tree.offsetHeight),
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

  function nextCheck(project, year, upcomingOnly = false) {
    const selectedYears = Object.entries(atlas(project).years ?? {}).filter(([key]) => !year || key === year);
    return selectedYears
      .flatMap(([, item]) =>
        item.sections.flatMap((section) =>
          Object.values(section.stages).flatMap((stage) => stage.checks ?? []),
        ),
      )
      .filter((point) => point.due && point.status !== "passed" && (!upcomingOnly || upcoming(point)))
      .sort((a, b) => a.due.localeCompare(b.due))[0];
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
  function storyPanel(project, year, writable) {
    const list = [...(year?.moments ?? [])].sort((a, b) => a.date.localeCompare(b.date));
    const m = list.find((r) => r.id === journalId) || list.at(-1);
    const record = m && projectLogs(project).find((l) => l.id === m.log);
    const doc = m && atlas(project).documents?.find((d) => d.id === m.doc);
    const relatedKpis = annualGroups(year).flatMap(indicators).filter(k=>k.moments?.includes(m?.id));
    const metric = (r) =>
      r.rule !== "text"
        ? `${comparisons.find((x) => x[0] === r.rule)?.[1].slice(-1)} ${esc(r.target)} ${esc(r.unit)}　／　實測 ${r.actual === "" ? "待填" : esc(r.actual + " " + r.unit)}`
        : esc(r.evidence || "");
    const checks = (year?.sections ?? []).flatMap((s) =>
      Object.entries(s.stages ?? {}).flatMap(([key, st]) =>
        st.checks.map((c) => [s.name, phaseList(atlas(project))[key], c]),
      ),
    );
    return `<section class="atlas-panel atlas-pad stack"><div class="atlas-row"><div class="atlas-inline">
 ${control("story-tab", "里程碑歷程", "story", journalTab === "story")}${control("story-tab", "量化查核點", "check", journalTab === "check")}</div>
 ${writable ? control("moment", "＋ 新增里程碑") : ""}</div>
 ${
   journalTab === "check"
     ? `<div class="atlas-table"><table><thead><tr><th>年度項目</th><th>目標／實測</th><th>狀態</th></tr></thead><tbody>
 ${list
   .filter((r) => r.rule !== "text")
   .map(
     (r) =>
       `<tr><td>${control("pick-story", r.title, r.id)}</td><td>${metric(r)}</td><td>${pill(score(r))}</td></tr>`,
   )
   .join("")}
 ${checks.map(([s, phase, c]) => `<tr><td>${esc(s)} · ${esc(phase)}</td><td>${esc(c.target)} ／ ${esc(c.actual || "待填")}</td><td>${pill(checksLabel(c.status))}</td></tr>`).join("")}</tbody></table>${!checks.length && !list.some((r) => r.rule !== "text") ? "尚無數值里程碑或階段查核點。" : ""}</div>`
     : m
       ? `<div class="journal">
 <div>${list.map((r) => control("pick-story", r.date.slice(5).replace("-", "/") + "　" + r.title, r.id, r.id === m.id)).join("")}</div>
 <article><div class="atlas-row"><h2>${esc(m.title)}</h2>${pill(score(m))}</div><small>${esc(prettyDate(m.date))}　${esc(m.place)}</small>
 ${relatedKpis.map(k=>linkButton("kpi-focus",k.name+" · "+result(k),k.id)).join("　")}
 ${m.file ? visual(m.file) : ""}${(record?.media ?? []).map((file) => visual(file, record)).join("")}
 <p class="atlas-text">${esc(m.story)}</p><p>${metric(m)}</p>${m.rule !== "text" ? esc(m.evidence) : ""}
 <div class="atlas-inline">${record ? linkButton("log", "來源工作紀錄 ↗", record.id) : m.log ? "原紀錄已移除" : ""}${doc ? documentLink(doc) : ""}${writable ? linkButton("moment", "編輯里程碑", m.id) : ""}</div></article></div>`
       : "<p>本年度尚無里程碑。可自行新增，或從工作紀錄簿收錄。</p>"
 }</section>`;
  }
  function checksLabel(status) {
    return checks[status] || "待查核";
  }
  function momentEditor(project, id = "", log) {
    if (!project || !context().canEdit(project.id)) throw Error("沒有編輯權限。");
    const data = atlas(project);
    const all = Object.values(data.years ?? {}).flatMap((y) => y.moments ?? []);
    const old = all.find((r) => (id ? r.id === id : log && r.log === log.id));
    const m = old ?? {
      title: log?.title,
      date: log?.date,
      place: log?.location,
      log: log?.id,
      story: [log?.activity, log?.result, log?.conclusion].filter(Boolean).join("\n"),
      state: log ? "done" : "plan",
    };
    const date =
      m.date || (selection.year === yearNow() ? dateKey() : String(Number(selection.year) + 1911) + "-01-01");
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
    item.id = v("id") || crypto.randomUUID();
    for (const year of Object.values(data.years)) {
      const old = year.moments?.find((r) => r.id === item.id);
      if (item.log && year.moments?.some((r) => r.log === item.log && r.id !== item.id))
        throw Error("此工作紀錄已收錄，請編輯原里程碑。");
      if (old) {
        if (old.file && !fields.has("clear")) item.file = old.file;
        year.moments = year.moments.filter((r) => r !== old);
      }
    }
    if (fields.get("upload")?.size) item.file = await storeFile(project, fields.get("upload"), "media");
    const year = (data.years[y] ??= { milestone: "", sections: [] });
    (year.moments ??= []).push(item);
    await save(project, data, v("expected"));
    focus({ ...project, atlas: data }, null, { year: y });
    journalId = item.id;
    journalTab = "story";
    location.hash = "atlas";
  }
  function phaseEditor(project) {
    const data = atlas(project);
    const phases = labelsOf(data);
    const colors = { ...data.phaseColors };
    const used = (id) =>
      Object.values(data.years ?? {}).some((y) =>
        y.sections.some(
          (s) =>
            s.current === id ||
            s.stages?.[id] ||
            branches(s).some((g) => g.items.some((t) => t.phase === id)),
        ),
      ) || data.documents?.some((d) => d.phase === id);
    modal(
      "執行階段設定",
      formBody(
        `<p>${esc(project.title)} · 套用全部年度，已引用的階段可改名或排序。</p>
 <input type="hidden" name="project" value="${esc(project.id)}"><input type="hidden" name="expected" value="${esc(context().version(project.team, project.id))}">
 <div id="stage-lines"></div><div class="atlas-inline"><button class="button" type="button" id="more-phase">＋ 新增階段</button>
 ${select("template", "從其他計畫追加階段", [
   ["", "選擇範本"],
   ...context()
     .projects.filter((p) => p.id !== project.id && !p.overviewOnly)
     .map((p) => [p.id, p.title]),
 ])}</div>
 <label>工作表單預覽<select id="phase-sample"></select></label>`,
        "儲存階段",
        "phase-list",
      ),
    );
    const lines = document.getElementById("stage-lines");
    const sample = document.getElementById("phase-sample");
    function preview() {
      sample.innerHTML = opts(phases, sample.value);
    }
    function draw() {
      lines.innerHTML = phases
        .map(
          ([id, name], i) => `<div class="stage-row">
   <input type="hidden" name="stageId" value="${esc(id)}"><input type="color" aria-label="顏色" name="color" value="${esc(colors[id] || "#12755c")}">
   <input required aria-label="階段名稱" name="phaseName" maxlength="60" value="${esc(name)}">
   <button type="button" data-step="-1" ${!i ? "disabled" : ""}>↑</button><button type="button" data-step="1" ${i === phases.length - 1 ? "disabled" : ""}>↓</button>
   <button type="button" data-step="0" ${used(id) || phases.length === 1 ? "disabled" : ""}>移除</button></div>`,
        )
        .join("");
      preview();
    }
    lines.oninput = (e) => {
      const i = [...lines.children].indexOf(e.target.parentElement);
      if (e.target.name === "color") colors[phases[i][0]] = e.target.value;
      else phases[i][1] = e.target.value;
      preview();
    };
    lines.onclick = (e) => {
      if (!e.target.dataset.step) return;
      const i = [...lines.children].indexOf(e.target.parentElement),
        delta = Number(e.target.dataset.step);
      const [item] = phases.splice(i, 1);
      if (delta) phases.splice(i + delta, 0, item);
      draw();
    };
    document.getElementById("more-phase").onclick = () => {
      phases.push(["s-" + crypto.randomUUID(), ""]);
      draw();
      lines.lastElementChild.querySelector("[name=phaseName]").focus();
    };
    lines.closest("form").elements.template.onchange = (e) => {
      const from = context().projects.find((p) => p.id === e.target.value);
      if (!from) return;
      for (const [key, title] of labelsOf(atlas(from)))
        if (!phases.some((p) => p[1] === title)) {
          const id = "s-" + crypto.randomUUID();
          phases.push([id, title]);
          colors[id] = atlas(from).phaseColors?.[key];
        }
      draw();
    };
    draw();
  }
  async function savePhases(fields) {
    const p = context().projects.find((p) => p.id === fields.get("project"));
    if (!p || !context().canEdit(p.id)) throw Error("沒有權限。");
    const data = structuredClone(atlas(p));
    data.years ??= {};
    const ids = fields.getAll("stageId"),
      names = fields.getAll("phaseName").map((n) => n.trim()),
      colors = fields.getAll("color");
    if (!names.length || names.includes("") || new Set(names).size !== names.length)
      throw Error("階段名稱請勿留空或重複。");
    data.phases = ids.map((id, i) => [id, names[i]]);
    data.phaseColors = Object.fromEntries(ids.map((id, i) => [id, colors[i]]));
    await save(p, data, fields.get("expected"));
    if (!ids.includes(selection.stage)) selection.stage = ids[0];
  }

  function library() {
    const { projects, teams } = context();
    const possibleYears = [...new Set(projects.flatMap(years).concat(yearNow()))].sort();
    const scoped = projects.filter((project) => {
      if ((sourceMode === "live" && project.archive) || (sourceMode === "history" && !project.archive))
        return false;
      const dates = years(project);
      return (
        (!filters.year || (dates.length ? dates.includes(filters.year) : filters.year === yearNow())) &&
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
          ? Boolean(nextCheck(project, filters.year, true))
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
        const next = nextCheck(project, filters.year);
        const y = filters.year || (years(project).includes(yearNow()) ? yearNow() : years(project).at(-1));
        const help = projectHelp(project);
        const team = teams.find((item) => item.id === project.team);
        return `<article class="atlas-card atlas-panel" data-command="atlas-project" data-id="${esc(project.id)}">${filters.layout === "cards" ? `<div class="atlas-cover">${cover(project)}</div>` : ""}
        <div class="atlas-card-body"><div class="atlas-inline">${pill(projectStatus(project))}${pill(project.archive ? "獨立歷史專案" : "連結專案流程")}${help ? pill("需主管協助", "amber") : ""}</div>
          <h2>${esc(project.title)}</h2><p class="atlas-muted">${esc(team?.name ?? "")}${years(project).length ? " · " + esc(years(project).join("、")) + " 年" : ""}</p>
          ${y&&!project.overviewOnly?`<p>${esc(y)} 年 · ${scoreLabel(annualGroups(atlas(project).years[y]).flatMap(indicators))}</p>`:""}
          <div class="atlas-next"><small>${next ? "下一個查核點" : "年度里程碑"}</small>
            <strong>${esc(next?.target || atlas(project).years?.[y]?.milestone || "待設定")}</strong>
            ${next ? `<span>${esc(prettyDate(next.due))}</span>` : ""}${help ? `<span class="atlas-help-text">${esc(help)}</span>` : ""}</div>
          ${linkButton("project", "查看計畫 →", project.id)}</div></article>`;
      })
      .join("");
    return `<div class="atlas"><header class="atlas-heading"><h1>專案圖鑑</h1><p>查看完整計畫、近期查核與場域成果。</p></header>
      ${libraryTools()}<div class="atlas-metrics">${metric("", scoped.length, "全部計畫", "目前篩選範圍")}
        ${metric("help", scoped.filter((project) => projectHelp(project)).length, "需主管協助", "待協調或決策")}
        ${metric("due", scoped.filter((project) => Boolean(nextCheck(project, filters.year, true))).length, "即將查核", "未來 30 天")}</div>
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
    const displayedYears = years(project);
    if (!displayedYears.length) displayedYears.push(yearNow());
    if (!displayedYears.includes(selection.year))
      selection.year = displayedYears.includes(yearNow()) ? yearNow() : displayedYears.at(-1);
    const year = planYears[selection.year];
    const sections = year?.sections ?? [];
    if (!sections.some((item) => item.id === selection.section)) selection.section = sections[0]?.id ?? "";
    const section = sections.find((item) => item.id === selection.section);
    if (!Object.hasOwn(stages, selection.stage))
      selection.stage = section?.current || Object.keys(section?.stages ?? {})[0] || Object.keys(stages)[0];
    const stage = section?.stages[selection.stage];
    const points = stage?.checks ?? [];
    const point = points.find((item) => item.id === selection.check);
    const writable = !project.overviewOnly && canEdit(project.id);
    const help = projectHelp(project);
    const row = (item) => `<tr class="${item.id === selection.check ? "selected" : ""}"><th scope="row">
      ${item.code ? `<small>${esc(item.code)}</small>` : ""}${esc(item.target)}<small>${relatedWork(project,section,selection.stage).filter(({item:entry})=>linkedIds(entry).includes(item.id)).map(({task})=>esc(task.title)).join("、")}</small>${item.due ? `<small>${esc(prettyDate(item.due))} 到期</small>` : ""}</th>
      <td>${esc(item.actual || "待填實測結果")}</td><td>${pill(checks[item.status] ?? checks.pending, item.status === "passed" ? "" : "amber")}</td>
      <td>${linkButton("check", item.id === selection.check ? "收合佐證 ↑" : "查看佐證 ↓", item.id, `aria-expanded="${item.id === selection.check}"`)}
      ${writable ? linkButton("edit-check", "編輯", item.id) : ""}</td></tr>`;
    const docs = latestDocuments(data).filter(
      (d) =>
        d.scope === "project" ||
        (d.year === selection.year &&
          (d.scope === "year" || (d.section === section?.id && d.phase === selection.stage))),
    );
    const tasks =
      context()
        .breakdown(project, selection.year)
        .nodes.find((s) => s.id === section?.id)
        ?.list.filter((t) => branches(section).some((g) => assigned(g, t.id)?.phase === selection.stage)) ??
      [];
    const gallery = (stage?.media ?? []).map((item) => {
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
    const current = section?.current || Object.keys(section?.stages ?? {})[0] || Object.keys(stages)[0];
    return `<div class="atlas"><div class="atlas-row">${linkButton("home", "← 專案圖鑑")}
      <div class="atlas-inline">${project.archive ? (context().projects.some((p) => !p.archive && p.id === data.linked && p.team === project.team) ? control("flow", "查看關聯流程 ↗", data.linked) : pill("獨立歷史專案")) : control("flow", "查看專案流程 ↗", project.id)}${writable ? control("settings", "編輯圖鑑") + control("phases", "執行階段設定") : ""}</div></div>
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
            ) => `<button class="atlas-year atlas-panel" type="button" data-command="atlas-year" data-id="${esc(y)}" aria-pressed="${y === selection.year}">
        <strong>${esc(y)} 年</strong>${esc(planYears[y]?.milestone || "待設定")}<small>${esc(planYears[y]?.state)}</small></button>`,
          )
          .join("")}</div>
        ${year?.result ? `<p class="atlas-text">年度成果　${esc(year.result)}</p>` : ""}
        </section>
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
        <div class="atlas-row"><h2>執行階段</h2><div class="atlas-inline">${writable ? linkButton("phase", "＋ 新增階段") + linkButton("phase", "名稱與順序", selection.stage) + linkButton("edit-stage", "編輯進度與說明") : ""}</div></div>
        <div class="phase-path">${Object.entries(stages)
          .map(([key, name], i) =>
            control(
              "stage",
              i + 1 + "　" + name + (current === key ? " · 目前" : ""),
              key,
              selection.stage === key,
              /^#[a-f0-9]{6}$/i.test(data.phaseColors?.[key])
                ? `style="border-left:5px solid ${data.phaseColors[key]}"`
                : "",
            ),
          )
          .join("")}</div>
        <div class="atlas-row"><h2>${esc(stage?.milestone || section.name + " · " + stages[selection.stage])}</h2>
        ${writable ? control("media", "從工作紀錄簿選取 / 新增影像") : ""}</div>
        <div class="phase-media">${gallery.join("") || "<p class='atlas-muted'>此階段尚無影像。</p>"}</div>
        <p class="atlas-text">${esc(stage?.story)}</p></section>
        <section class="atlas-panel atlas-pad stack"><div class="atlas-row"><h2>工作項與對應產出</h2>
        <div class="atlas-inline">${writable && allGroups(data).length ? linkButton("assign", "歸類工作") : ""}<button type="button" class="atlas-link" data-command="hub-files" data-project="${esc(project.id)}">成果文件庫 ↗</button></div></div>
        ${
          tasks.length
            ? `<div class="atlas-table"><table><thead><tr><th>工作項</th><th>主責</th><th>交付成果與紀錄</th><th>工作狀態</th></tr></thead>
        <tbody>${tasks.map(workRow).join("")}</tbody></table></div>`
            : "<p>請在專案流程建立子項，將工作歸入此階段。</p>"
        }</section>`
          : "<p>請先新增分項，再設定執行階段與查核點。</p>"
      }
      <div class="phase-bottom"><section class="atlas-panel atlas-pad"><div class="atlas-row"><h2>查核點達成情形</h2>
      ${writable && section ? linkButton("edit-check", "＋ 新增查核點") : ""}</div>
      ${
        points.length
          ? `<div class="atlas-table"><table><thead><tr><th>核定目標</th><th>實際成果</th><th>查核狀態</th><th>佐證</th></tr></thead>
      <tbody>${points.map(row).join("")}</tbody></table></div>`
          : "<p>此階段尚無查核點。</p>"
      }</section>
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
    return branches(section).flatMap(group=>(group.items??[])
      .filter(item=>item.phase===phase && work.has(item.id))
      .map(item=>({item,group,task:work.get(item.id)})));
  }

  function linkFields(project,section,phase,id) {
    if (project.archive) return "";
    const rows=relatedWork(project,section,phase);
    return `<fieldset class="collaborators"><legend>連結同分項、同階段工作（可複選）</legend>
      ${rows.map(({item,group,task})=>`<label><input type="checkbox" name="related" value="${esc(item.id)}"
        ${linkedIds(item).includes(id)?"checked":""}> ${esc(group.name)} ／ ${esc(task.title)}</label>`).join("") ||
      "此階段尚無工作，可於建立工作時勾選查核點。"}</fieldset>`;
  }

  function auditView(project) {
    const data=atlas(project);
    const annual=data.years?.[selection.year];
    const edit=context().canEdit(project.id);
    const labels=phaseList(data);
    const action=(kind,text,s="",phase="",id="")=>edit
      ? control("audit",text,id,null,`data-section="${esc(s)}" data-phase="${esc(phase)}" data-editor="${kind}"`) : "";
    const annualChecks=(annual?.sections??[]).flatMap(section=>
      Object.values(section.stages??{}).flatMap(stage=>stage.checks??[]));
    const completed=annualChecks.filter(c=>c.status==="passed").length;
    const sections=(annual?.sections??[]).map(section=>{
      const phases=Object.entries(labels).map(([phase,label])=>{
        const stage=section.stages?.[phase];
        const points=stage?.checks??[];
        const work=relatedWork(project,section,phase);
        const passed=points.filter(c=>c.status==="passed").length;
        const missing=work.filter(({item})=>!points.some(c=>linkedIds(item).includes(c.id)));
        const tools=(kind,text,id)=>action(kind,text,section.id,phase,id);
        return `<details class="audit-phase" ${points.length||work.length||stage?.milestone?"open":""}>
          <summary>${esc(label)} ｜ ${esc(stage?.milestone||"尚未設定階段里程碑")}　${esc(stage?.targetDate)}
          · ${points.length?passed+"/"+points.length+" 查核通過":"未設定查核點"}</summary>
          <div class="atlas-inline">${tools("stage","編輯階段里程碑")}${tools("check","＋ 新增查核點")}</div>
          ${points.map(point=>{
            const linked=work.filter(({item})=>linkedIds(item).includes(point.id));
            return `<article class="audit-point"><div class="atlas-row"><b>${esc(point.code)}　${esc(point.target)}</b>
              <span>${esc(point.due||"查核日未定")} · ${esc(checks[point.status])}</span></div>
              <p>實際結果　${esc(point.actual||"待填")}</p>
              ${linked.map(({group,task})=>`<div class="atlas-inline"><small>${esc(group.name)}</small>
              <button class="text-button" data-command="detail" data-id="${esc(task.id)}">${esc(task.title)}</button>
              ${context().badge(task)}<button class="button" data-command="hub-files" data-id="${esc(task.id)}">成果文件</button></div>`).join("")||"<p>尚未連結工作</p>"}
              ${tools("check","連結工作／填寫查核結果",point.id)}</article>`;
          }).join("")}
          ${missing.length?`<div class="atlas-inline">尚未對應查核點：${missing.map(({task})=>edit?linkButton("assign",task.title,task.id):esc(task.title)).join("　")}</div>`:""}
          </details>`;
      }).join("");
      return `<h3>${esc(section.name)}</h3>${phases}`;
    }).join("");
    return `<details class="panel atlas audit"><summary>里程碑與查核 ｜ ${esc(selection.year)} 年 · ${esc(annual?.milestone||"尚未設定年度里程碑")}　${esc(annual?.targetDate)}</summary>
      <p>年度狀態：${esc(annual?.state||"尚未設定")}　查核通過：${completed} / ${annualChecks.length}
        ${annual?.state==="已完成"&&completed<annualChecks.length?" · 尚有查核點未通過，請核對年度狀態。":""}</p>
      ${edit?control("settings","設定年度里程碑"):""}${sections||"<p>請先新增分項，再依執行階段設定查核點。</p>"}</details>`;
  }

  function auditEditor(el) {
    const {section,phase,editor:kind,id}=el.dataset;
    if (!["stage","check"].includes(kind)) return;
    Object.assign(selection,{section,stage:phase,check:id});
    editor(kind,id);
  }


  function editor(kind, id) {
    const { projects, canEdit, version } = context();
    const project = projects.find((item) => item.id === selection.project);
    if (!project || project.overviewOnly || !canEdit(project.id)) return;
    const data = atlas(project);
    const stages = phaseList(data);
    const year = data.years?.[selection.year];
    const section = year?.sections.find((item) => item.id === (kind === "section" ? id : selection.section));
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
        `<label>設定年度（民國）<input type="number" name="editYear" min="1" max="999" value="${esc(selection.year)}" required></label>` +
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
      title = "編輯階段里程碑";
      fields =
        field("milestone", "階段里程碑", stage?.milestone, 180) +
        dateInput("targetDate","階段里程碑預定日",stage?.targetDate) +
        area("story", "執行說明", stage?.story) +
        select("current", "目前進行階段", Object.entries(stages), section.current || selection.stage);
    } else {
      if (!section) return;
      title = id ? "編輯查核點" : "新增查核點";
      fields =
        linkFields(project,section,selection.stage,id) +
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
    const stages = phaseList(data);
    const kind = val("kind");
    const yearKey = kind === "settings" ? val("editYear") : val("year");
    if (!/^[1-9]\d{0,2}$/.test(yearKey)) throw new Error("請輸入有效民國年度。");
    const year = (data.years[yearKey] ??= { milestone: "", sections: [] });
    const id = val("id");
    let selectedSection = val("section");
    let selectedCheck = "";
    if (kind==="kpi") {
      writeIndicator(project,year,id,fields,val);
    } else if (extras.includes(kind)) {
      await updateExtra(kind, { year, id, data, fields, val, project });
    } else if (kind === "settings") {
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
      const stageKey = val("stage");
      if (!section || !Object.hasOwn(stages, stageKey)) throw new Error("找不到分項或階段。");
      const stage = (section.stages[stageKey] ??= { milestone: "", checks: [] });
      if (kind === "stage") {
        stage.milestone = val("milestone");
        stage.targetDate = val("targetDate");
        stage.story = val("story");
        if (Object.hasOwn(stages, val("current"))) section.current = val("current");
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
      group:kind==="kpi"?val("groupId"):kind==="group"?(id||year.sections.find(s=>s.id===val("parentSection"))?.groups?.at(-1)?.id):selection.group,
      kpi:kind==="kpi"?selection.kpi:"",
      year: kind === "assign" && val("group") ? val("wbsYear") : yearKey,
      section:
        kind === "group" ? val("parentSection") : kind === "assign" ? val("wbsSection") : selectedSection,
      stage: val("stage"),
      check: selectedCheck,
    };
  }

  async function command(action, id) {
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
            Object.assign(selection,{section:section.id,stage:phase,check:id});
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
      selection.kpi=action==="kpi-focus" && selection.kpi!==id?id:"";
      if(location.hash==="#project") {
        map.full=false;
        map.open.add(section.id);
        map.open.add(group.id);
        map.task="";
        map.filter="all";
        map.query="";
      }
      render();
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
      case "story-tab":
        journalTab = id;
        break;
      case "pick-story":
        journalId = id;
        journalTab = "story";
        break;
      case "moment":
        return momentEditor(activeProject, id);
      case "phases":
        if (activeProject && context().canEdit(activeProject.id)) phaseEditor(activeProject);
        return;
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
        selection.project = "";
        break;
      case "project":
        journalTab = "story";
        journalId = "";
        if (!projects.some((project) => project.id === id)) return;
        selection = { project: id, year: filters.year, section: "", stage: "", check: "" };
        break;
      case "year":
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
          if (!img.isConnected) return;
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
    const data = atlas(project);
    const available = years(project);
    const year = available.includes(yearNow()) ? yearNow() : available.at(-1) || yearNow();
    selection = { project: project.id, year, section: "", stage: "", check: "" };
    resetMap(project.id);
    if (point) {
      Object.assign(selection, point);
      return;
    }
    if (!task || task.project !== project.id) return;
    map.task = task.id;
    for (const [key, annual] of Object.entries(data.years ?? {})) {
      for (const section of annual.sections ?? []) {
        for (const group of branches(section)) {
          const item = assigned(group, task.id);
          if (!item) continue;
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
    auditView, auditEditor, logEvidence, saveLogEvidence,
    createArchive,
    momentEditor,
    saveMoment,
    savePhases,
    phases: labelsOf,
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
      selection.project = "";
    },
  };
}
