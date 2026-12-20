import { fundingTotals, canViewFunding } from "./project-funding.mjs";
import { yearMonthShift } from "./calendar.mjs?v=atlas-next-1";

const categories = ["採購", "出差", "委外", "耗材", "其他"];
const fmt = (n) => n.toLocaleString("zh-TW", { maximumFractionDigits: 1 });
const total = (rows, value) => rows.reduce((sum, row) => sum + value(row), 0);
const money = (n) => "NT$ " + fmt(n);
const monthOf = (date) => date?.slice(0, 7);
const people = (t) => [...new Set([t.owner, ...(t.collaborators || [])].filter(Boolean))];

// Count weekdays in an inclusive date interval, including partial months.
function weekdays(start, end) {
  if (end < start) return 0;
  const first = Date.parse(start),
    days = 1 + (Date.parse(end) - first) / 86400000;
  const day = new Date(first).getUTCDay();
  let count = Math.floor(days / 7) * 5;
  for (let i = 0; i < days % 7; i++) if (![0, 6].includes((day + i) % 7)) count++;
  return count;
}
export function shareOfMonth(start, end, month) {
  if (
    !start ||
    !end ||
    end < start ||
    !Number.isFinite(Date.parse(start)) ||
    !Number.isFinite(Date.parse(end))
  )
    return 0;
  const days = weekdays(start, end);
  if (!days) return monthOf(start) === month ? 1 : 0;
  const first = month + "-01";
  const last = new Date(Date.parse(yearMonthShift(month, 1) + "-01") - 86400000).toISOString().slice(0, 10);
  return weekdays(start > first ? start : first, end < last ? end : last) / days;
}
export function expenseSummary(entries) {
  const active = entries.filter((e) => !e.void);
  const estimate = total(active, (e) => e.estimate);
  const actual = total(active, (e) => e.actual ?? 0);
  const pending = total(active, (e) => (e.actual === null ? e.estimate : 0));
  return { estimate, actual, pending, forecast: actual + pending };
}
export function createResources({
  context,
  rpc,
  cloudEnabled,
  esc,
  options,
  modal,
  formBody,
  dateKey,
  render,
  goTo,
}) {
  let actor,
    view,
    entries = [],
    funds = {},
    filters,
    request = 0,
    scenario,
    allocations = [],
    available = [],
    fundErrors = [];
  let snapshot;
  const demoKey = "todo-resources-2";
  const readDemo = () => JSON.parse(localStorage.getItem(demoKey) || "[]");
  const getProject = (id) => context().state.projects.find((p) => p.id === id && !p.overviewOnly);
  const name = (id) => context().state.members[id]?.name || "未知人員";
  const manages = (p) => canViewFunding(p, context().state.members[actor]);
  function reset() {
    draft = null;
    actor = context().role;
    filters = {
      project: "",
      month: monthOf(dateKey()),
      period: "",
      capacity: 160,
      team: "",
      category: "",
      mine: false,
    };
    scenario = null;
    entries = [];
    funds = {};
    request++;
  }
  const button = (text, command, id = "", primary = false) =>
    `<button type="button" class="button ${primary ? "primary" : ""}" data-command="res-${command}" data-id="${esc(id)}">${esc(text)}</button>`;
  const select = (label, key, list, value) =>
    `<label>${label}<select name="${key}">${options(list, value)}</select></label>`;
  const stat = (label, value, extra = "", tone = "") =>
    `<article class="panel rs-stat ${tone}"><small>${esc(label)}</small><strong>${esc(value)}</strong><small>${esc(extra)}</small></article>`;
  const table = (headers, rows) =>
    `<div class="rs-scroll"><table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("") || `<tr><td colspan="${headers.length}">目前沒有符合的資料</td></tr>`}</tbody></table></div>`;
  function projects() {
    return context().state.projects.filter(
      (p) => !p.overviewOnly && (!filters.team || filters.team === p.team),
    );
  }
  function page(kind) {
    if (actor !== context().role) reset();
    if (view !== kind || draft) {
      draft = null;
      scenario = null;
    }
    view = kind;
    const title = view === "finance" ? "經費分析" : "人員負荷模擬";
    const caption =
      view === "finance"
        ? "預估與實支依同一筆費用追蹤，金額單位為新臺幣。"
        : "沿用工作排程，估算每月人力需求。";
    return `<div class="page-title"><div><h1>${title}</h1><p>${caption}</p></div>${button("重新讀取", "reload")}</div><div class="rs stack" id="rs-view">正在讀取資料…</div>`;
  }
  async function mount() {
    const root = document.getElementById("rs-view");
    const ticket = ++request;
    const identity = actor;
    const valid = () => ticket === request && root?.isConnected && identity === context().role;
    try {
      const data = cloudEnabled
        ? await rpc("handoff_resources", { p_action: "read", p_data: {} })
        : readDemo();
      if (!valid()) return;
      if (scenario && snapshot !== JSON.stringify(data)) scenario = null;
      snapshot = JSON.stringify(data);
      entries = data.filter((r) => {
        const p = getProject(r.project);
        return (
          p && p.team === r.team && (manages(p) || (r.kind === "cost" ? r.author : r.body.person) === actor)
        );
      });
      const budgets = {},
        errors = [];
      if (view === "finance") {
        await Promise.all(
          context()
            .state.projects.filter((p) => !p.overviewOnly && manages(p))
            .map(async (p) => {
              try {
                const result = cloudEnabled
                  ? await rpc("handoff_project_funding", { p_team: p.team, p_project: p.id })
                  : JSON.parse(localStorage.getItem("rs-budget-" + p.id) || "null");
                if (result)
                  budgets[p.id] = {
                    budget: Number(result.budget),
                    ...fundingTotals(Number(result.budget), result.sources || []),
                  };
              } catch {
                errors.push(p.title);
              }
            }),
        );
      }
      if (!valid()) return;
      funds = budgets;
      fundErrors = errors;
      paint();
    } catch (e) {
      if (valid())
        root.innerHTML = `<section class="panel">讀取失敗，請確認已安裝 resources.sql。${esc(e.message)}</section>`;
    }
  }
  function paint() {
    const root = document.getElementById("rs-view");
    if (!root) return;
    const { state } = context();
    if (!projects().some((p) => p.id === filters.project)) filters.project = "";
    const common =
      select(
        "小組",
        "team",
        [["", "全部小組"], ...state.teams.filter((t) => !t.overviewOnly).map((t) => [t.id, t.name])],
        filters.team,
      ) +
      select(
        "專案",
        "project",
        [["", "全部專案"], ...projects().map((p) => [p.id, p.title])],
        filters.project,
      );
    const extra =
      view === "finance"
        ? `<label>費用月份<input name="period" type="month" value="${esc(filters.period)}"></label>
   ${select("費用類別", "category", [["", "全部類別"], ...categories.map((c) => [c, c])], filters.category)}
   <label class="inline-label"><input type="checkbox" name="mine" ${filters.mine ? "checked" : ""}>僅看我的</label>`
        : `<label>起始月份<input type="month" name="month" value="${esc(filters.month)}" required></label>
   <label>每人每月可用工時<input type="number" min="1" max="744" name="capacity" value="${filters.capacity}" required></label>`;
    root.innerHTML =
      `<form class="hub-filters panel">${common}${extra}${button("重設", "reset")}</form>` +
      (view === "finance" ? finance() : workload());
    const form = root.querySelector("form");
    form.onsubmit = (e) => e.preventDefault();
    form.onchange = (e) => {
      if (!form.reportValidity()) return;
      const input = e.target;
      filters[input.name] =
        input.type === "checkbox"
          ? input.checked
          : input.type === "number"
            ? Number(input.value)
            : input.value;
      if (input.name === "team") filters.project = "";
      if (["project", "team", "month"].includes(input.name)) {
        scenario = null;
        draft = null;
      }
      paint();
    };
  }
  function finance() {
    const selected = projects().filter((p) => !filters.project || filters.project === p.id);
    const leaders = selected.filter(manages);
    const ids = new Set(selected.map((p) => p.id));
    const all = entries.filter((e) => e.kind === "cost" && ids.has(e.project));
    const ledger = all
      .filter(
        (e) =>
          (!filters.period || monthOf(e.body.date) === filters.period) &&
          (!filters.category || filters.category === e.body.category) &&
          (!filters.mine || actor === e.author),
      )
      .sort((a, b) => b.body.date.localeCompare(a.body.date));
    const details = ledger.map((e) => e.body);
    const sums = expenseSummary(details);
    const totals = new Map();
    for (const entry of ledger) {
      const task = context().state.tasks.find((t) => t.id === entry.body.task && t.project === entry.project);
      const branch = task ? context().branchFor(task) : {};
      const groupKey = JSON.stringify([entry.project, branch.year, branch.section]);
      if (!totals.has(groupKey)) {
        const section = getProject(entry.project).atlas?.years?.[branch.year]?.sections.find(
          (s) => s.id === branch.section,
        );
        totals.set(groupKey, {
          label:
            getProject(entry.project).title +
            " / " +
            (section ? branch.year + " 年 " + section.name : "未歸入分項"),
          children: new Map(),
          entries: [],
        });
      }
      const parent = totals.get(groupKey);
      parent.entries.push(entry.body);
      if (!parent.children.has(branch.group))
        parent.children.set(branch.group, { label: branch.path || "其他支出", entries: [] });
      parent.children.get(branch.group).entries.push(entry.body);
    }
    function costLine(node, main) {
      const amount = expenseSummary(node.entries);
      return `<tr><td>${main ? "<strong>" : "　"}${esc(node.label)}${main ? "</strong>" : ""}</td><td>${money(amount.estimate)}</td><td>${money(amount.actual)}</td><td>${money(amount.forecast)}</td></tr>`;
    }
    const visible = leaders.filter((p) => funds[p.id]);
    const budget = total(visible, (p) => funds[p.id].budget);
    const confirmed = total(visible, (p) => funds[p.id].confirmed);
    const exp = expenseSummary(all.filter((e) => leaders.some((p) => p.id === e.project)).map((e) => e.body));
    const complete = visible.length === leaders.length;
    const overview = leaders.length
      ? `<div class="section-head"><h2>計畫全期概況</h2><small>主管可見 · 已設定 ${visible.length} / ${leaders.length} 案</small></div>
    ${fundErrors.length ? `<p class="hub-problem">來源讀取失敗，請確認原有專案經費功能。${esc(fundErrors.join("、"))}</p>` : ""}
    <div class="rs-stats">${stat("總經費需求", visible.length ? money(budget) : "待設定", "已設定專案加總")}
    ${stat("已確認經費", visible.length ? money(confirmed) : "待設定", visible.length ? "預估可取得 " + money(total(visible, (p) => funds[p.id].forecast)) : "")}
    ${stat("預估總支出", money(exp.forecast), "實支＋尚待發生")}
    ${stat("確認經費扣除預估支出", complete ? money(confirmed - exp.forecast) : "資料未齊", "跨案合計供調度參考", complete && confirmed < exp.forecast ? "rs-warn" : "")}</div>
    <section class="panel"><h2>各計畫經費</h2>${table(
      ["計畫", "需求", "已確認", "實支", "預估總支出", "實支／需求", "來源"],
      leaders.map((p) => {
        const data = funds[p.id],
          spent = expenseSummary(all.filter((e) => e.project === p.id).map((e) => e.body));
        return `<tr><td>${esc(p.title)}</td><td>${data ? fmt(data.budget) : "—"}</td><td>${data ? fmt(data.confirmed) : "—"}</td><td>${fmt(spent.actual)}</td><td>${fmt(spent.forecast)}</td><td>${data?.budget ? fmt((100 * spent.actual) / data.budget) + "%" : "—"}</td><td>${button(context().state.members[actor].access === "admin" ? "設定" : "查看", "budget", p.id)}</td></tr>`;
      }),
    )}</section>`
      : "";
    return (
      overview +
      `<div class="section-head"><div><h2>${filters.mine || !leaders.length ? "我的費用" : "費用明細"}</h2><small>${esc(filters.period || "全部月份")} · 主管查看管理範圍，組員查看本人</small></div>${selected.length ? button("＋ 登錄費用", "cost", "", true) : ""}</div>
   <div class="rs-stats">${stat("原預估", money(sums.estimate))}${stat("實際花費", money(sums.actual))}${stat("待發生", money(sums.pending))}${stat("預估總支出", money(sums.forecast), "較原預估 " + money(sums.forecast - sums.estimate))}</div>
   <section class="panel"><h2>分項與子項支出</h2>${table(
     ["分項合計／子項明細", "原預估", "實支", "預估總支出"],
     [...totals.values()].flatMap((node) => [
       costLine(node, true),
       ...[...node.children.values()].map((child) => costLine(child, false)),
     ]),
   )}</section>
   <section class="panel"><h2>支出類別 · 實支與待發生</h2>
   ${categories
     .map((c) => {
       const x = expenseSummary(details.filter((d) => d.category === c));
       const pct = (n) => (100 * n) / Math.max(1, sums.forecast);
       return `<div class="rs-bar"><b>${c}</b><div><i style="width:${pct(x.actual)}%"></i><i style="width:${pct(x.pending)}%"></i></div><small>${fmt(x.actual)} ＋ ${fmt(x.pending)}</small></div>`;
     })
     .join("")}</section>
   <section class="panel">${table(
     ["日期", "項目／計畫", "類別", "登錄人", "預估", "實支", "差額", "狀態"],
     ledger.map((e) => {
       const d = e.body,
         t = context().state.tasks.find((t) => t.id === d.task);
       return `<tr><td>${esc(d.date)}</td><td>${esc(d.title)}<br><small>${esc(getProject(e.project).title)} ${t ? esc(t.title) : ""}</small></td><td>${esc(d.category)}</td><td>${esc(name(e.author))}</td><td>${fmt(d.estimate)}</td><td>${d.actual === null ? "—" : fmt(d.actual)}</td><td>${d.actual === null ? "—" : fmt(d.actual - d.estimate)}</td><td>${d.void ? "已作廢" : d.actual === null ? "預估" : "已實支"} ${e.author === actor ? button("編輯", "cost", e.id) : ""}</td></tr>`;
     }),
   )}</section>`
    );
  }
  function costEditor(id) {
    const row = entries.find((e) => e.id === id && e.author === actor && e.kind === "cost");
    if (id && !row) return;
    const d = row?.body || {};
    const list = projects().filter((p) => !row || p.id === row.project);
    const pid = row?.project || filters.project || list[0].id;
    const tasks = (p) => [
      ["", "不指定工作"],
      ...context()
        .state.tasks.filter((t) => t.project === p)
        .map((t) => [t.id, context().workLabel(t)]),
    ];
    const amount = (key, label, required) =>
      `<label>${label}<input name="${key}" type="number" min="0" max="999999999999" step="1" value="${d[key] ?? ""}" ${required ? "required" : ""}></label>`;
    const date = filters.period && filters.period !== monthOf(dateKey()) ? filters.period + "-01" : dateKey();
    modal(
      row ? "編輯費用" : "登錄費用",
      formBody(
        select(
          "專案 *",
          "project",
          list.map((p) => [p.id, p.title]),
          pid,
        ) +
          select("工作", "task", tasks(pid), d.task) +
          `<label>日期 *<input type="date" name="date" value="${esc(d.date || date)}" required></label>` +
          select(
            "類別 *",
            "category",
            categories.map((c) => [c, c]),
            d.category || filters.category,
          ) +
          `<label>項目 *<input name="title" maxlength="120" value="${esc(d.title)}" required></label>` +
          amount("estimate", "預估金額（元） *", true) +
          amount("actual", "實際金額（元，未發生請留空）", false) +
          (row
            ? `<label class="inline-label"><input type="checkbox" name="void" ${d.void ? "checked" : ""}>作廢並排除於統計</label>`
            : ""),
        "儲存費用",
        "res-cost",
      ),
    );
    const form = document.querySelector('form[data-kind="res-cost"]');
    bind(form, row);
    form.elements.project.onchange = () =>
      (form.elements.task.innerHTML = options(tasks(form.elements.project.value)));
  }

  // This draft lives in memory only. Rebuild its hours from the same allocations as the heatmap.
  let draft = null;
  let heatCells = [];
  function monthlyRows(person, month) {
    return allocations.flatMap((a, index) => {
      if (a.person !== person || !a.start) return [];
      const share = shareOfMonth(a.start, a.end, month);
      if (!share) return [];
      const project = getProject(a.t.project);
      return [
        {
          ...a,
          index,
          project,
          amount: a.hours == null ? null : a.hours * share,
          editable: manages(project),
        },
      ];
    });
  }
  function dispatchModel() {
    const rows = monthlyRows(draft.from, draft.month);
    const selected = rows.filter((r) => r.editable && r.amount > 0 && draft.tasks.has(r.t.id));
    const hours = total(selected, (r) => r.amount);
    const baseline = new Map(
      available.map(([id]) => [id, total(monthlyRows(id, draft.month), (r) => r.amount ?? 0)]),
    );
    const candidates = available
      .filter(([id]) => {
        const m = context().state.members[id];
        return id !== draft.from && m?.active && selected.every((r) => m.teams?.[r.project.team]);
      })
      .map(([id, label]) => ({
        id,
        label,
        base: baseline.get(id),
        missing: monthlyRows(id, draft.month).some((r) => r.amount == null),
      }))
      .sort((a, b) => a.base - b.base || a.label.localeCompare(b.label, "zh-TW"));
    return { rows, selected, hours, baseline, candidates };
  }
  function drawDraft(focusSelector) {
    paint();
    const node = document.querySelector(focusSelector);
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: "nearest" });
  }
  function dispatchCommand(key, id) {
    if (key === "cell") {
      const cell = heatCells[Number(id)];
      if (!cell) return;
      scenario = null;
      draft = { ...cell, tasks: new Set() };
    } else if (key === "back") {
      draft = null;
      scenario = null;
      return drawDraft("#rs-heat");
    } else if (!draft) return;
    else if (key === "pick") {
      const row = monthlyRows(draft.from, draft.month).find((a) => a.index === Number(id));
      if (!row?.editable || !(row.amount > 0)) return;
      if (draft.tasks.has(row.t.id)) draft.tasks.delete(row.t.id);
      else draft.tasks.add(row.t.id);
      scenario = null;
      paint();
      const box = document.querySelector(`[data-command="res-pick"][data-id="${row.index}"]`);
      box?.focus({ preventScroll: true });
      if (matchMedia("(max-width: 850px)").matches && draft.tasks.size)
        document.querySelector("#rs-recipients")?.scrollIntoView({ block: "nearest" });
      return;
    } else if (key === "assign") {
      const { candidates, hours } = dispatchModel();
      if (!hours || !candidates.some((c) => c.id === id)) return;
      scenario = { from: draft.from, to: id, hours, month: draft.month };
    } else if (key === "change") {
      scenario = null;
    } else if (key === "unpick") {
      draft.tasks.clear();
      scenario = null;
    }
    drawDraft("#rs-dispatch");
  }
  function dispatchPanel(percent) {
    if (!draft) return "";
    const { rows, selected, hours, baseline, candidates } = dispatchModel();
    const source = baseline.get(draft.from) ?? 0;
    const cap = filters.capacity;
    const color = (n) => (n > cap + 1e-8 ? "over" : n >= cap * 0.8 ? "near" : "safe");
    const gap = (n) => (n > cap + 1e-8 ? "超載 " + fmt(n - cap) : "剩餘 " + fmt(Math.max(0, cap - n)));
    const current = scenario ? 4 : selected.length ? 3 : 1;
    const steps = ["點擊熱點", "展開工作", "勾選工作", "選擇承接人", "比較負荷"];
    const head = `<div class="section-head"><h2>${esc(draft.month)}　${esc(name(draft.from))}的工作調度</h2>${button("返回熱點圖", "back")}</div>
    <ol class="rs-path">${steps.map((s, i) => `<li class="${i <= current ? "on" : ""}"><b>${i + 1}</b> ${s}</li>`).join("")}</ol>
    <p class="muted">${filters.project || filters.team ? "僅計目前篩選範圍，請切回全部專案與小組核對總負荷。" : "依可見專案與已填工時計算。"} 缺估時、未排程或其他小組的不可見工作，可能使結果偏低。</p>`;
    const wrap = (body) => `<section class="panel" tabindex="-1" id="rs-dispatch">${head}${body}</section>`;
    const picked = `<div class="rs-picked"><strong>已選 ${selected.length} 項 · ${fmt(hours)} h</strong>${selected.map((a) => `<div>${esc(a.t.title)} · ${fmt(a.amount)} h</div>`).join("")}</div>`;
    if (scenario) {
      const target = baseline.get(scenario.to);
      const extent = Math.max(cap, source, target + hours) * 1.07;
      const count = (after) =>
        [...baseline].filter(
          ([id, value]) =>
            value + (after ? (id === scenario.to ? hours : id === draft.from ? -hours : 0) : 0) > cap + 1e-8,
        ).length;
      const comparison = (
        id,
        base,
        delta,
      ) => `<article class="rs-comp"><div class="section-head"><h3>${esc(name(id))}</h3><b>${delta > 0 ? "+" : ""}${fmt(delta)} h</b></div>
        ${[base, base + delta].map((n, i) => `<div class="rs-measure ${color(n)}"><div class="section-head"><span>${i ? "試算後" : "調度前"}</span><strong>${fmt(n)} h　${percent(n)}</strong></div><div class="rs-track"><i style="width:${(100 * n) / extent}%"></i><em style="left:${(100 * cap) / extent}%"></em></div></div>`).join("")}
        <b class="${color(base + delta)}">${gap(base + delta)} h</b> · 容量 ${fmt(cap)} h</article>`;
      return wrap(`${picked}<div class="rs-duo">${comparison(draft.from, source, -hours)}${comparison(scenario.to, target, hours)}</div>
      <div class="rs-picked ${target + hours > cap + 1e-8 || source - hours > cap + 1e-8 ? "risk" : ""}"><strong>${target + hours > cap + 1e-8 ? "承接人將超載" : source - hours > cap + 1e-8 ? "原負責人仍超載" : "兩人都在可用工時內"}　·　當月超載人數 ${count(false)} → ${count(true)} 人</strong>
      <div>篩選範圍內共 ${fmt(total([...baseline.values()], (n) => n))} h。此試算只移轉所選月份的工時。</div></div>
      <div class="hub-links">${button("更換承接人", "change", "", true)}${button("重選工作", "unpick")}${button("結束試算", "back")}</div>`);
    }
    const projects = new Map();
    for (const r of rows) projects.set(r.project.id, (projects.get(r.project.id) || 0) + (r.amount || 0));
    const overview = `<h3>負荷來源</h3>${[...projects].map(([id, n]) => `<div class="rs-source">${esc(getProject(id).title)}<b>${fmt(n)} h</b><div class="rs-track"><i style="width:${(100 * n) / Math.max(1, source)}%"></i></div></div>`).join("")}
     <p class="rs-picked">${source > cap ? "至少需分攤 " + fmt(source - cap) + " h 才能回到容量內。" : "本月可用 " + fmt(cap - source) + " h。"} 勾選可移交工作，即可查看承接人。</p>`;
    const recipients = `${picked}<p>移交後，${esc(name(draft.from))}由 ${percent(source)} 降為 <b class="${color(source - hours)}">${percent(source - hours)}</b></p>
    <h3>選擇承接人</h3><p class="muted">按剩餘工時排列 · 目前 → 承接後</p>
    ${
      candidates
        .map(
          (c) => `<button type="button" class="rs-recipient" data-command="res-assign" data-id="${esc(c.id)}">
      <span><b>${esc(c.label)}</b><small>${gap(c.base)} h ${c.missing ? "· 有未估時工作" : ""}</small></span>
      <span>${percent(c.base)} → <b class="${color(c.base + hours)}">${percent(c.base + hours)}</b> ›</span></button>`,
        )
        .join("") || "找不到同時屬於所有選取小組的其他啟用成員，請分組試算。"
    }
    <div class="hub-links">${button("重選工作", "unpick")}</div>`;
    return wrap(`<div class="rs-split"><article><div class="section-head"><h3>本月工作</h3><strong class="${color(source)}">${fmt(source)} / ${cap} h　${percent(source)}</strong></div>
    ${
      rows
        .map((a) => {
          const allowed = a.editable && a.amount > 0;
          const checked = draft.tasks.has(a.t.id);
          return `<label class="rs-task ${checked ? "chosen" : ""}"><input type="checkbox" data-command="res-pick" data-id="${a.index}" ${checked ? "checked" : ""} ${allowed ? "" : "disabled"}>
      <span><strong>${esc(a.t.title)}</strong><small>${esc(a.project.title)} · ${esc(context().branchFor(a.t).path || "")} ${a.person === a.t.owner ? "主責" : "協作"} · ${a.t.due ? "截止 " + esc(a.t.due) : "無截止日"}</small></span>
      <b>${a.amount == null ? "待估" : fmt(a.amount) + " h"}</b></label>`;
        })
        .join("") || "本月沒有排程。"
    }
    <p class="muted">僅管理範圍內、有正工時的項目可勾選。跨月工作只列當月分攤時數。</p></article>
    <aside id="rs-recipients">${selected.length ? recipients : overview}</aside></div>`);
  }

  function workload() {
    const { state, arrangements } = context();
    const selected = projects().filter((p) => !filters.project || p.id === filters.project);
    const tasks = state.tasks.filter(
      (t) =>
        t.phase !== "done" &&
        selected.some((p) => p.id === t.project && (manages(p) || people(t).includes(actor))),
    );
    const ids = new Set();
    for (const p of selected) {
      if (manages(p)) {
        for (const [id, m] of Object.entries(state.members)) if (m.active && m.teams?.[p.team]) ids.add(id);
      } else ids.add(actor);
    }
    allocations = [];
    for (const t of tasks) {
      const participants = people(t);
      for (const person of participants.length ? participants : [""]) {
        if (person !== actor && !manages(getProject(t.project))) continue;
        if (person) ids.add(person);
        const row = entries.find(
          (e) =>
            e.kind === "hours" && e.project === t.project && e.body.task === t.id && e.body.person === person,
        );
        allocations.push({
          t,
          person,
          row,
          hours: row?.body.hours,
          start: t.start || t.due,
          end: t.due || t.start,
        });
      }
    }
    available = [...ids].map((id) => [id, name(id)]);
    const months = Array.from({ length: 12 }, (_, i) => yearMonthShift(filters.month, i));
    const meetings = arrangements.filter(
      (a) =>
        (!filters.team || a.team === filters.team) && (!filters.project || a.project === filters.project),
    );
    const list = allocations.filter((a) => a.start && a.hours != null && a.person);
    const matrix = available.map(([id, label]) => {
      const cells = months.map((month) => {
        const base = total(
          list.filter((a) => a.person === id),
          (a) => a.hours * shareOfMonth(a.start, a.end, month),
        );
        const planned =
          base +
          (scenario?.month === month
            ? scenario.hours * ((scenario.to === id ? 1 : 0) - (scenario.from === id ? 1 : 0))
            : 0);
        const events = meetings.filter(
          (a) => a.people.includes(id) && monthOf(a.start) <= month && monthOf(a.due) >= month,
        ).length;
        return { base, planned, events, month };
      });
      return { id, label, cells };
    });
    const cells = matrix.flatMap((m) => m.cells);
    const overflow = (field) => cells.filter((c) => c[field] > filters.capacity + 1e-8).length;
    const percent = (n) => fmt((n / filters.capacity) * 100) + "%";
    heatCells = [];
    const heat = table(
      ["成員", ...months.map((m) => m.slice(2).replace("-", "/"))],
      matrix.map(
        (m) =>
          `<tr><th>${esc(m.label)}</th>${m.cells
            .map((c) => {
              const ratio = c.planned / filters.capacity;
              return `<td class="rs-cell ${ratio > 1.00000001 ? "hot" : ratio >= 0.8 ? "warm" : ratio > 0 ? "cool" : ""}">
    <button type="button" class="rs-hotspot" data-command="res-cell" data-id="${heatCells.push({ from: m.id, month: c.month }) - 1}" aria-pressed="${draft?.from === m.id && draft.month === c.month}" aria-label="${esc(m.label)} ${esc(c.month)} ${percent(c.planned)} 查看工作"><b>${percent(c.planned)}</b><small>${fmt(c.planned)} h</small>
    ${c.events ? `<small>安排 ${c.events} 件</small>` : ""}
    ${c.base !== c.planned ? `<small>原 ${percent(c.base)}</small>` : ""}</button></td>`;
            })
            .join("")}</tr>`,
      ),
    );
    return `<div class="rs-stats">${stat("成員", ids.size + " 人", "依目前篩選")}
   ${stat("十二個月已估工時", fmt(total(cells, (c) => c.planned)) + " h", "未完成工作")}
   ${stat("超載人月", overflow("planned"), scenario ? "原排程 " + overflow("base") + " 人月" : "超過 100%", overflow("planned") ? "rs-warn" : "")}
   ${stat("待補資料", allocations.length - list.length + " 筆", "缺估時、日期或人員")}</div>
   ${dispatchPanel(percent)}
   <section class="panel" id="rs-heat" tabindex="-1"><div class="section-head"><h2>月別負荷熱點</h2><div class="hub-links">${available.length && !draft ? button("快速試算工時", "simulate", "", true) : ""}${scenario ? button("清除試算", "clear") : ""}</div></div>
   ${scenario ? `<p class="hub-problem">模擬中　${esc(scenario.month)}　${scenario.from ? esc(name(scenario.from)) : "新增工作"} → ${esc(name(scenario.to))}　${fmt(scenario.hours)} h · 僅試算</p>` : ""}
   <p class="muted">點選負荷百分比展開工作，再勾選要移交的項目。綠色低於 80%　黃色 80–100%　紅色超過 100%。橫向捲動查看整年。</p>${heat}
   <p class="muted">每人預估工時按排程內的週一至週五分攤。人員安排另列件數。${state.arrangementsUnavailable ? "人員安排暫無法讀取。" : ""}未估時工作會使負荷偏低。</p></section>
   <section class="panel"><h2>工作估時</h2><p>全部未完成排程，含未排日期的工作</p>
   ${table(
     ["工作／專案", "成員", "起訖日期", "計畫工時", ""],
     allocations.map(
       (a, i) =>
         `<tr><td><button type="button" class="text-button" data-command="detail" data-id="${esc(a.t.id)}">${esc(a.t.title)}</button><br><small>${esc(getProject(a.t.project).title)}</small></td><td>${a.person ? esc(name(a.person)) : "未指派"}</td><td>${a.start ? esc(a.start + " ～ " + a.end) : "未排程"}</td><td>${a.hours == null ? "待估" : fmt(a.hours) + " h"}</td><td>${a.person ? button("估時", "hours", i) : ""}</td></tr>`,
     ),
   )}</section>`;
  }
  function bind(form, row) {
    form.dataset.entry = row?.id || crypto.randomUUID();
    form.dataset.rev = row?.revision || 0;
    form.dataset.actor = actor;
  }
  function hoursEditor(a) {
    modal(
      "設定工作估時",
      formBody(
        `<p>${esc(a.t.title)} · ${esc(name(a.person))}</p><input type="hidden" name="project" value="${esc(a.t.project)}"><input type="hidden" name="task" value="${esc(a.t.id)}"><input type="hidden" name="person" value="${esc(a.person)}"><label>這位成員的全期預估工時<input name="hours" type="number" min="0" max="99999" step=".01" required value="${a.hours ?? ""}"></label>`,
        "儲存估時",
        "res-hours",
      ),
    );
    bind(document.querySelector('form[data-kind="res-hours"]'), a.row);
  }
  function simulate() {
    const months = Array.from({ length: 12 }, (_, i) => yearMonthShift(filters.month, i));
    modal(
      "模擬單月人力調度",
      formBody(
        select(
          "月份",
          "month",
          months.map((m) => [m, m]),
          scenario?.month,
        ) +
          select("來源", "from", [["", "臨時插單"], ...available], scenario?.from) +
          select("承接人員", "to", available, scenario?.to) +
          `<label>工時<input name="hours" type="number" min=".01" max="99999" step=".01" value="${scenario?.hours || 8}" required></label>
   <p>試算會取代上次情境，正式工作與排程維持原設定。</p>`,
        "比較負荷",
        "res-simulate",
      ),
    );
  }
  async function save(form) {
    const kind = form.dataset.kind.slice(4);
    const data = Object.fromEntries(new FormData(form));
    if (kind === "simulate") {
      if (data.from === data.to) throw Error("請選擇不同的承接人員。");
      const hours = Number(data.hours);
      if (data.from) {
        const base = total(
          allocations.filter((a) => a.person === data.from && a.hours),
          (a) => a.hours * shareOfMonth(a.start, a.end, data.month),
        );
        if (hours > base + 1e-8) throw Error("可移轉工時為 " + fmt(base) + " 小時。");
      }
      scenario = { ...data, hours };
      return;
    }
    const p = getProject(data.project);
    if (!p || actor !== context().role || form.dataset.actor !== actor) throw Error("請重新登入確認權限。");
    if (kind === "cost" && !data.title.trim()) throw Error("請填寫費用項目。");
    const body =
      kind === "cost"
        ? {
            category: data.category,
            title: data.title.trim(),
            date: data.date,
            task: data.task,
            estimate: Number(data.estimate),
            actual: data.actual === "" ? null : Number(data.actual),
            void: !!data.void,
          }
        : { person: data.person, task: data.task, hours: Number(data.hours) };
    const item = {
      team: p.team,
      project: p.id,
      kind,
      id: form.dataset.entry,
      revision: Number(form.dataset.rev),
      body,
    };
    if (cloudEnabled) await rpc("handoff_resources", { p_action: kind, p_data: item });
    else {
      const list = readDemo();
      const old = list.find((r) => r.id === item.id);
      if ((old?.revision ?? 0) !== item.revision) throw Error("版本已更新，請重新讀取。");
      if (kind === "cost" && old && old.author !== actor) throw Error("僅能編輯自己的費用。");
      if (kind === "hours" && body.person !== actor && !manages(p)) throw Error("僅能編輯自己的工時。");
      localStorage.setItem(
        demoKey,
        JSON.stringify([
          { ...item, author: old?.author || actor, revision: item.revision + 1 },
          ...list.filter((r) => r.id !== item.id),
        ]),
      );
    }
    if (kind === "hours") scenario = null;
    if (kind === "cost") {
      filters.category = "";
      filters.period = "";
    }
  }
  function command(key, id) {
    if (actor !== context().role) reset();
    switch (key) {
      case "cell":
      case "pick":
      case "assign":
      case "change":
      case "unpick":
      case "back":
        return dispatchCommand(key, id);
      case "reset":
        reset();
        return render();
      case "reload":
        scenario = null;
        return render();
      case "clear":
        draft = null;
        scenario = null;
        return paint();
      case "hours":
        return hoursEditor(allocations[Number(id)]);
      case "simulate":
        return simulate();
      case "cost":
        return costEditor(id);
      case "budget":
        return context().budget(getProject(id));
      case "finance":
      case "workload":
        reset();
        filters.project = id || "";
        return goTo(key);
    }
  }
  async function fundingRpc(method, args) {
    if (cloudEnabled) return rpc(method, args);
    const key = "rs-budget-" + args.p_project;
    const current = JSON.parse(localStorage.getItem(key) || "null");
    if (!args.p_payload) return current;
    if (context().state.members[actor]?.access !== "admin" || (current?.version ?? 0) !== args.p_expected)
      throw Error("請重新確認經費權限與版本。");
    const updated = { ...args.p_payload, version: args.p_expected + 1 };
    localStorage.setItem(key, JSON.stringify(updated));
    return updated;
  }
  async function bindHours(form, task) {
    if (actor !== context().role) reset();
    const project = getProject(form.elements.project.value);
    const owner = form.elements.owner.value;
    const input = form.elements.ownerHours;
    const hint = form.querySelector("[data-hours-tip]");
    const ticket = crypto.randomUUID();
    input.dataset.ticket = ticket;
    input.disabled = true;
    input.value = "";
    form.querySelectorAll("[data-estimate]").forEach((el) => el.remove());
    if (!owner || !project || !(owner === context().role || manages(project))) {
      hint.textContent = owner ? "由主責本人或主管填寫估時。" : "請先選擇主責。";
      return;
    }
    hint.textContent = "讀取估時中…";
    try {
      const rows = task
        ? cloudEnabled
          ? await rpc("handoff_resources", { p_action: "read", p_data: {} })
          : readDemo()
        : [];
      if (input.dataset.ticket !== ticket) return;
      const prev = rows.find(
        (r) =>
          r.kind === "hours" &&
          r.project === project.id &&
          r.body.task === task?.id &&
          r.body.person === owner,
      );
      input.value = prev?.body.hours ?? "";
      form.insertAdjacentHTML(
        "beforeend",
        `<input data-estimate type="hidden" name="hourRecord" value="${esc(JSON.stringify([prev?.id || crypto.randomUUID(), prev?.revision || 0, input.value, owner]))}">`,
      );
      input.disabled = false;
      hint.textContent = "與人員負荷模擬共用，留空保留原估時。";
    } catch {
      if (input.dataset.ticket === ticket) hint.textContent = "讀取失敗，請稍後到人員負荷模擬設定估時。";
    }
  }
  function estimateFor(fields, project, task) {
    const val = fields.get("ownerHours");
    if (!val) return;
    const [id, revision, original, owner] = JSON.parse(fields.get("hourRecord"));
    if (owner !== task.owner) throw Error("主責已變動，請重新設定估時。");
    if (val === original) return;
    return {
      id,
      revision,
      project: project.id,
      team: project.team,
      kind: "hours",
      body: { person: owner, task: task.id, hours: Number(val) },
    };
  }
  function saveDemoWithHours(item, commit) {
    if (!item) return commit();
    const list = readDemo();
    const old = list.find(
      (r) =>
        r.kind === "hours" &&
        r.project === item.project &&
        r.body.task === item.body.task &&
        r.body.person === item.body.person,
    );
    if ((old?.revision ?? 0) !== item.revision) throw Error("估時已更新，請重新開啟工作。");
    const next = [
      { ...item, author: old?.author || context().role, revision: item.revision + 1 },
      ...list.filter((r) => r !== old),
    ];
    localStorage.setItem(demoKey, JSON.stringify(next));
    try {
      commit();
    } catch (error) {
      localStorage.setItem(demoKey, JSON.stringify(list));
      throw error;
    }
  }
  return { page, mount, command, save, fundingRpc, bindHours, estimateFor, saveDemoWithHours };
}
