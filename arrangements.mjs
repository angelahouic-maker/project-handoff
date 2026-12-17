import {addDays,formatScheduleDates,formatScheduleTimes} from "./calendar.mjs?v=20261217-arrangements";

export function upcomingArrangements(items,today,person="") {
  const end=addDays(today,6);
  return items.filter(item=>item.start<=end && item.due>=today && (!person || item.people.includes(person)))
    .sort((a,b)=>a.start.localeCompare(b.start) || (a.startTime || "").localeCompare(b.startTime || ""));
}

export function arrangementList({title,id,items,empty,unavailable=false,context,esc}) {
  return `<section class="panel arrangement-panel" id="${esc(id)}" tabindex="-1">
    <div class="section-head"><h2>${esc(title)}</h2><a class="text-button" href="#calendar">團隊行事曆</a></div>
    ${unavailable ? '<p class="empty">目前無法載入人員安排。</p>' : items.map(item=>{
      const time=formatScheduleTimes(item.startTime,item.endTime);
      const detail=[formatScheduleDates(item.start,item.due),time,item.place].filter(Boolean).join(" · ");
      return `<article class="event arrangement-row"><button type="button" class="text-button" data-command="arrangement-view" data-id="${esc(item.id)}">${esc(item.title)}</button>
        <small>${esc(detail)}</small><small>${esc(context(item))}</small></article>`;
    }).join("") || `<p class="empty">${esc(empty)}</p>`}
  </section>`;
}
