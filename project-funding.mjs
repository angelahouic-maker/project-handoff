const statuses = {
  planning: "規劃中", applied: "已送件", partial: "部分確認",
  confirmed: "已確認", declined: "未取得"
};
const numberFormat = new Intl.NumberFormat("zh-TW");
const money = value => `NT$ ${numberFormat.format(value)}`;

export function canViewFunding(project, member) {
  return Boolean(project && member?.active && (
    ["admin", "manager", "manager2"].includes(member.access) ||
    (member.access === "member" && member.teams?.[project.team] === "lead")
  ));
}

export function fundingTotals(budget, sources) {
  let confirmed = 0;
  let forecast = 0;
  for (const item of sources) {
    const fixed = Number(item.confirmed);
    const estimate = Number(item.estimated);
    if (item.status === "confirmed" || item.status === "partial") confirmed += fixed;
    if (item.status === "confirmed") forecast += fixed;
    else if (item.status === "partial") forecast += Math.max(fixed, estimate);
    else if (item.status !== "declined") forecast += estimate;
  }
  return {confirmed, forecast, estimatedGap: Math.max(0, budget - forecast),
    unconfirmedGap: Math.max(0, budget - confirmed)};
}

function totalsHtml(budget, sources) {
  const {confirmed, forecast, estimatedGap, unconfirmedGap} = fundingTotals(budget, sources);
  return `<dl class="project-facts">
    <div><dt>計畫總經費需求</dt><dd>${money(budget)}</dd></div>
    <div><dt>預估可取得（含已確認）</dt><dd>${money(forecast)}</dd></div>
    <div><dt>已確認經費</dt><dd>${money(confirmed)}</dd></div>
    <div><dt>預估缺口</dt><dd>${money(estimatedGap)}</dd></div>
    <div><dt>尚待確認的經費</dt><dd>${money(unconfirmedGap)}</dd></div>
  </dl>`;
}

function sourceRow(item, esc) {
  return `<fieldset class="panel" data-funding-row>
    <legend>經費來源</legend>
    <label>來源名稱<input name="sourceName" maxlength="80" value="${esc(item.name)}" required></label>
    <label>預估金額（元）<input name="estimated" type="number" min="0" max="999999999999" step="1" value="${esc(item.estimated)}" required></label>
    <label>確認金額（元）<input name="confirmed" type="number" min="0" max="999999999999" step="1" value="${esc(item.confirmed)}" required></label>
    <label>狀態<select name="fundingStatus">
      ${Object.entries(statuses).map(([key, label]) => `<option value="${key}" ${key === item.status ? "selected" : ""}>${label}</option>`).join("")}
    </select></label>
    <button class="button" type="button" data-funding-action="remove">移除這筆來源</button>
  </fieldset>`;
}

function readSources(form) {
  return [...form.querySelectorAll("[data-funding-row]")].map(row => ({
    name: row.querySelector('[name="sourceName"]').value.trim(),
    estimated: Number(row.querySelector('[name="estimated"]').value),
    confirmed: Number(row.querySelector('[name="confirmed"]').value),
    status: row.querySelector('[name="fundingStatus"]').value
  }));
}

export async function openProjectFunding(project, editable, {rpc, modal, formBody, dialog, esc}) {
  const record = await rpc("handoff_project_funding", {p_team: project.team, p_project: project.id});
  const {budget, sources, version} = record ?? {budget: 0, sources: [], version: 0};
  const title = `專案經費｜${project.title}`;
  if (!editable) {
    const rows = sources.map(item => `<article class="event"><strong>${esc(item.name)}</strong>
      <small>${esc(statuses[item.status])} · 預估 ${money(item.estimated)} · 確認 ${money(item.confirmed)}</small></article>`).join("");
    modal(title, record ? `${totalsHtml(budget, sources)}${rows}` : '<p>尚未設定專案經費。</p>');
    return;
  }

  modal(title, formBody(`
    <input type="hidden" name="id" value="${esc(project.id)}">
    <input type="hidden" name="fundingVersion" value="${esc(version)}">
    <label>計畫總經費需求（元）<input name="budget" type="number" min="0" max="999999999999" step="1" value="${record ? esc(budget) : ""}" required></label>
    <div data-funding-totals>${totalsHtml(budget, sources)}</div>
    <div class="stack" data-funding-sources>${sources.map(item => sourceRow(item, esc)).join("")}</div>
    <button class="button" type="button" data-funding-action="add">新增經費來源</button>
  `, "儲存經費", "project-funding"));

  const form = dialog.querySelector('form[data-kind="project-funding"]');
  const list = form.querySelector("[data-funding-sources]");
  const add = form.querySelector('[data-funding-action="add"]');
  const update = () => {
    const items = readSources(form);
    add.disabled = items.length >= 20;
    form.querySelector("[data-funding-totals]").innerHTML = totalsHtml(Number(form.elements.budget.value), items);
  };
  form.addEventListener("input", update);
  form.addEventListener("click", event => {
    const control = event.target.closest("[data-funding-action]");
    if (!control) return;
    if (control.dataset.fundingAction === "add") {
      if (list.children.length >= 20) return;
      list.insertAdjacentHTML("beforeend", sourceRow({name: "", estimated: 0, confirmed: 0, status: "planning"}, esc));
      list.lastElementChild.querySelector("input").focus();
    } else {
      control.closest("[data-funding-row]").remove();
    }
    update();
  });
  update();
}

export async function saveProjectFunding(form, project, rpc) {
  if (!project) throw new Error("找不到此專案。");
  await rpc("handoff_project_funding", {
    p_team: project.team,
    p_project: project.id,
    p_expected: Number(form.elements.fundingVersion.value),
    p_payload: {budget: Number(form.elements.budget.value), sources: readSources(form)}
  });
}
