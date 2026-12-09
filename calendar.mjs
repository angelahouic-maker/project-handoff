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

export function renderSchedule({mode,month,tasks,projects,members,filter,write,esc,icon}) {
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
  const pill = task => task.urgent ? `<span class="pill blocked">插單 · ${esc(categories[task.category] ?? "其他")}</span>` : "";
  const items = scheduled.map(task => {
    const dates=scheduleRange(task);
    return `<article class="event"><button class="text-button" type="button" data-command="detail" data-id="${esc(task.id)}">${esc(task.title)}</button> ${pill(task)}<small>${esc(projectName(task.project))} · ${esc(members[task.owner] || "未指派")} · ${esc(dates.start)}${dates.end!==dates.start?" ～ "+esc(dates.end):""}</small></article>`;
  }).join("");
  const heading = `<div class="page-title"><div><h1>${title}</h1><p>查看工作、交付期限與臨時插單。</p></div>
    ${write ? `<button class="button primary" data-command="schedule-urgent" type="button">${icon("plus")} 新增臨時工作</button>` : ""}</div>
    <div class="panel schedule-tools">
    <div class="date-switch"><button class="button" data-command="schedule-prev" type="button">上個月</button><strong>${month.replace("-"," 年 ")} 月</strong><button class="button" data-command="schedule-next" type="button">下個月</button><button class="text-button" data-command="schedule-today" type="button">今天</button></div>
    <div class="schedule-filters"><label>專案 <select id="schedule-project"><option value="">全部專案</option>${filterChoices(projects.map(p=>[p.id,p.title]),filter.project)}</select></label>
    <label>主責 <select id="schedule-owner"><option value="">全體人員</option>${filterChoices(Object.entries(members),filter.owner)}</select></label>
    <label><input type="checkbox" id="schedule-urgent-filter" ${filter.urgent?"checked":""}> 只看臨時工作</label></div></div>`;
  if(mode==="calendar") {
    const offset=new Date(first+"T00:00:00Z").getUTCDay();
    const cells=Array.from({length:Math.ceil((count+offset)/7)*7},(_,index)=>{
      const day=addDays(first,index-offset);
      if (!day.startsWith(month)) return '<div class="calendar-day outside"></div>';
      const events=scheduled.flatMap(task=>{
        const markers=[];
        if(task.start===day) markers.push("開始");
        if(task.due===day) markers.push("截止");
        return markers.map(label=>`<button class="calendar-event ${task.urgent?"urgent":""}" data-command="detail" data-id="${esc(task.id)}" type="button"><b>${label}</b> ${esc(task.title)}</button>`);
      });
      return `<div class="calendar-day"><div class="calendar-day-head"><time datetime="${day}">${Number(day.slice(-2))}</time>${write?`<button class="text-button" aria-label="${day} 新增臨時工作" data-date="${day}" data-command="schedule-urgent" type="button">＋</button>`:""}</div>${events.join("")}</div>`;
    }).join("");
    return `${heading}<section class="panel schedule-calendar"><div class="calendar-grid">${Array.from("日一二三四五六",label=>`<b>${label}</b>`).join("")}${cells}</div></section>
      <section class="panel schedule-agenda"><h2>本月工作</h2>${items || '<p class="empty">本月沒有符合篩選的工作。</p>'}</section>`;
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
