export function addDays(day, offset) {
  const date = new Date(day+"T00:00:00Z");
  date.setUTCDate(date.getUTCDate()+offset);
  return date.toISOString().slice(0,10);
}

export function yearMonthShift(month, offset) {
  const date = new Date(month+"-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth()+offset);
  return date.toISOString().slice(0,7);
}

export function scheduleRange(task) {
  if (!task.start && !task.due) return null;
  return {start:task.start || task.due,end:task.due || task.start};
}

export function overlaps(task, candidate) {
  const first=scheduleRange(task), second=scheduleRange(candidate);
  return Boolean(task.id !== candidate.id && task.owner === candidate.owner && task.phase !== "done" &&
    first && second && first.start <= second.end && second.start <= first.end);
}

const categories = {presentation:"簡報",report:"報告",proposal:"計畫書",other:"其他"};
export {categories};

export function splitScheduleTitle(value) {
  const title = String(value ?? "").trim();
  const tagged = /^【([^】]+)】\s*(.+)$/.exec(title);
  return tagged ? {prefix:tagged[1].trim(),title:tagged[2].trim()} : {prefix:"",title};
}

export function formatScheduleDate(value) {
  const [year,month,day] = value.split("-");
  return `${year}年${Number(month)}月${Number(day)}日`;
}

function renderCalendar({month,first,last,count,scheduled,selectedTaskId,projectName,members,write,canEdit,esc}) {
  const selected = scheduled.find(task=>task.id===selectedTaskId) ?? scheduled[0];
  const offset = new Date(first+"T00:00:00Z").getUTCDay();
  const cells = Array.from({length:Math.ceil((count+offset)/7)*7},(_,index)=>{
    const day = addDays(first,index-offset);
    if (day < first || day > last) return '<div class="calendar-day outside" aria-hidden="true"></div>';
    const events = scheduled.flatMap(task=>{
      const {start,end} = scheduleRange(task);
      const marker = start === end && day === start ? "" :
        day === start ? "開始" : day === end ? "截止" : day === first && start < first ? "進行中" : null;
      if (marker === null) return [];
      const parts = splitScheduleTitle(task.title);
      return `<button class="calendar-event ${task.urgent?"urgent":""}" data-command="calendar-select" data-id="${esc(task.id)}" type="button" aria-pressed="${task.id===selected.id}" title="${esc(task.title)}"${marker?` aria-label="${esc(task.title)}（${marker}）"`:""}>${esc(parts.prefix || parts.title)}${marker?`<small>${marker}</small>`:""}</button>`;
    });
    return `<div class="calendar-day"><div class="calendar-day-head"><time datetime="${day}">${Number(day.slice(-2))}</time>${write?`<button class="text-button" aria-label="${day} 新增臨時工作" data-date="${day}" data-command="schedule-urgent" type="button">＋</button>`:""}</div>${events.join("")}</div>`;
  }).join("");

  let detail = '<h2>活動詳情</h2><p class="empty">本月沒有符合篩選的工作。</p>';
  if (selected) {
    const {start,end} = scheduleRange(selected);
    const date = start === end ? formatScheduleDate(start) : `${formatScheduleDate(start)} 至 ${formatScheduleDate(end)}`;
    const id = esc(selected.id);
    const time = [selected.startTime,selected.endTime].filter(Boolean).join("–");
    detail = `<p class="calendar-project">${esc(projectName(selected.project))}</p>
      <h2>${esc(selected.title)}</h2>
      <dl class="calendar-facts">
        <dt>日期</dt><dd>${esc(date)}</dd>
        <dt>時間</dt><dd>${esc(time || "分享時可填寫")}</dd>
        <dt>地點</dt><dd>${esc(selected.place || "分享時可填寫")}</dd>
        <dt>主責</dt><dd>${esc(members[selected.owner] || "未指派")}</dd>
      </dl>
      <div class="calendar-detail-actions">
        <button type="button" class="button calendar-share-button" data-command="line-calendar-share" data-id="${id}">分享到 LINE 群組</button>
        <button type="button" class="button" data-command="line-calendar-copy" data-id="${id}">複製活動資訊</button>
      </div>
      <p class="calendar-copy-status muted" data-calendar-share-status role="status"></p>
      <textarea class="calendar-copy-text" data-calendar-copy-text readonly rows="4" hidden aria-label="活動訊息"></textarea>
      <div class="calendar-detail-links">
        <button type="button" class="text-button" data-command="detail" data-id="${id}">查看工作詳情</button>
        ${canEdit(selected.project) ? `<button type="button" class="text-button" data-command="schedule-edit" data-id="${id}">編輯排程</button>` : ""}
      </div>`;
  }
  return `<div class="calendar-workspace">
    <section class="panel schedule-calendar calendar-month" aria-labelledby="calendar-month-label">
      <div class="calendar-month-head">
        <h2 id="calendar-month-label">${Number(month.slice(0,4))} 年 ${Number(month.slice(5))} 月</h2>
        <div class="date-switch">
          <button type="button" class="button" data-command="schedule-prev">上個月</button>
          <button type="button" class="button" data-command="schedule-next">下個月</button>
          <button type="button" class="text-button" data-command="schedule-today">今天</button>
        </div>
      </div>
      <div class="calendar-grid">${Array.from("日一二三四五六",day=>`<b>${day}</b>`).join("")}${cells}</div>
    </section>
    <section class="panel calendar-detail" aria-label="活動詳情">${detail}</section>
  </div>`;
}

export function renderSchedule({mode,month,tasks,projects,members,filter,write,esc,icon,selectedTaskId="",canEdit=()=>false}) {
  const first=month+"-01";
  const last=addDays(yearMonthShift(month,1)+"-01",-1);
  const count=Number(last.slice(-2));
  const filterChoices = (items,selected) => items.map(([key,label]) =>
    `<option value="${esc(key)}" ${key === selected ? "selected" : ""}>${esc(label)}</option>`).join("");
  const selected = tasks.filter(task => (!filter.project || task.project===filter.project) &&
    (!filter.owner || task.owner===filter.owner) && (!filter.urgent || task.urgent));
  const scheduled = selected.filter(task => {
    const dates=scheduleRange(task);
    return dates && dates.start <= last && dates.end >= first;
  }).sort((a,b)=>scheduleRange(a).start.localeCompare(scheduleRange(b).start));
  const title=mode==="calendar"?"團隊行事曆":"專案甘特圖";
  const projectName = id => projects.find(project=>project.id===id)?.title ?? "專案";
  const heading = `<div class="page-title"><div><h1>${title}</h1><p>${mode==="calendar" ? "點選活動，查看行程或分享到 LINE 群組。" : "查看工作、交付期限與臨時插單。"}</p></div>
    ${write ? `<button class="button primary" data-command="schedule-urgent" type="button">${icon("plus")} 新增臨時工作</button>` : ""}</div>
    <div class="panel schedule-tools">
    ${mode==="calendar" ? "" : `<div class="date-switch"><button class="button" data-command="schedule-prev" type="button">上個月</button><strong>${month.replace("-"," 年 ")} 月</strong><button class="button" data-command="schedule-next" type="button">下個月</button><button class="text-button" data-command="schedule-today" type="button">今天</button></div>`}
    <div class="schedule-filters"><label>專案 <select id="schedule-project"><option value="">全部專案</option>${filterChoices(projects.map(p=>[p.id,p.title]),filter.project)}</select></label>
    <label>主責 <select id="schedule-owner"><option value="">全體人員</option>${filterChoices(Object.entries(members),filter.owner)}</select></label>
    <label><input type="checkbox" id="schedule-urgent-filter" ${filter.urgent?"checked":""}> 只看臨時工作</label></div></div>`;
  if(mode==="calendar") {
    return heading + renderCalendar({month,first,last,count,scheduled,selectedTaskId,projectName,members,write,canEdit,esc});
  }
  const bars = scheduled.map(task=>{
    const {start,end}=scheduleRange(task);
    const left=start<first?1:Number(start.slice(-2));
    const right=end>last?count:Number(end.slice(-2));
    return `<div class="gantt-row"><div class="gantt-caption"><button type="button" class="text-button" data-command="detail" data-id="${esc(task.id)}">${esc(task.title)}</button><small>${esc(projectName(task.project))} · ${esc(members[task.owner] || "未指派")}</small></div>
    <div class="gantt-track"><button type="button" class="gantt-bar ${task.urgent?"urgent":""}" style="grid-column:${left}/${right+1}" data-command="detail" data-id="${esc(task.id)}" title="${esc(task.title)} · ${start} ～ ${end}">${esc(task.title)}</button></div></div>`;
  }).join("");
  const backlog = selected.filter(task=>!scheduleRange(task)).map(task=>`<button type="button" class="button" data-command="detail" data-id="${esc(task.id)}">${esc(task.title)}</button>`).join("");
  return `${heading}<section class="panel gantt-wrap"><div class="gantt" style="--days:${count}"><div class="gantt-row"><b class="gantt-caption">工作項目</b><div class="gantt-track gantt-days">${Array.from({length:count},(_,i)=>`<span>${i+1}</span>`).join("")}</div></div>${bars}</div>${bars?"":'<p class="empty">本月沒有符合篩選的工作。</p>'}</section>
    <section class="panel schedule-agenda"><h2>尚未排程</h2><div class="backlog">${backlog || '<p class="empty">目前沒有未排程工作。</p>'}</div></section>`;
}
