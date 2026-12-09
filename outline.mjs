import {roles,status} from "./model.mjs";
import {canPlan,roster} from "./team.mjs";

export const exampleOutline = `新制圖規劃
  規格確認
    確認設備外形尺寸｜確認版設備外形尺寸表
  圖面製作
    製作安裝介面草圖｜首版草圖與待確認尺寸清單
  圖面審查
    審查安裝介面草圖｜審查意見與修正清單`;

export function parseOutline(source) {
  const entries = [];
  const ancestors = [];
  for (const [index, line] of source.split(/\r?\n|\r/).entries()) {
    const indentation = line.match(/^[ \t]*/)[0].replaceAll("\t","    ").length;
    const text = line.trim().replace(/^(?:[-*+•●▪]\s+|\d+(?:[.)]\s+|、\s*)|#{1,6}\s+)/,"").trim();
    if (!text) continue;
    if (entries.length >= 150) throw new Error("一批最多可預覽 150 個節點，請將大綱分批貼上。");
    while (ancestors.length && ancestors.at(-1).indentation >= indentation) ancestors.pop();
    const [heading,...parts] = text.split("｜");
    const title = heading.trim();
    const deliverable = parts.join("｜").trim();
    if (!title || title.length > 80 || deliverable.length > 160) {
      throw new Error(`第 ${index+1} 行需有名稱，名稱最多 80 字，交付成果最多 160 字。`);
    }
    const parent = ancestors.at(-1);
    if (parent) {
      parent.selected = false;
      parent.branch = true;
    }
    const node = {
      id:`node-${index+1}`,heading:title,title,deliverable,
      trail:ancestors.map(ancestor => ancestor.heading),
      indentation,branch:false,selected:true,owner:"engineer",reviewer:"reviewer",after:"",due:""
    };
    entries.push(node);
    ancestors.push(node);
  }
  if (!entries.length) throw new Error("請貼上心智圖的文字大綱。");
  return entries;
}

export function startOutline(state,{project,entries,role,uid,now = Date.now()}) {
  const selectedProject=state.projects.find(item => item.id === project);
  if (!selectedProject || !canPlan(state,role,project)) {
    throw new Error("請以專案窗口身分選擇要匯入的專案。");
  }
  const chosen = entries.filter(entry => entry.selected);
  if (!chosen.length) throw new Error("請至少勾選一項工作。");
  const selected = new Map(chosen.map(entry => [entry.id,entry]));
  const existing = state.tasks.filter(task => task.project === project);
  const existingById = new Map(existing.map(task => [task.id,task]));
  const members=state.members ? roster(state,selectedProject.team) : roles;
  for (const entry of chosen) {
    const title = entry.title.trim();
    const deliverable = entry.deliverable.trim();
    if (!title || !deliverable || title.length > 80 || deliverable.length > 160) {
      throw new Error(`請確認「${title || entry.heading}」的工作名稱和交付成果。名稱最多 80 字，交付成果最多 160 字。`);
    }
    if (!Object.hasOwn(members,entry.owner) || !Object.hasOwn(members,entry.reviewer) || entry.owner === entry.reviewer) {
      throw new Error(`請為「${title}」選擇不同的主責與審查人。`);
    }
    if (entry.after && !selected.has(entry.after) && !existingById.has(entry.after)) {
      throw new Error(`「${title}」的前置工作未勾選或已不存在，請重新指定。`);
    }
    const visited = new Set([entry.id]);
    let predecessor = entry.after;
    while (selected.has(predecessor)) {
      if (visited.has(predecessor)) throw new Error(`「${title}」的前置工作形成循環，請調整順序。`);
      visited.add(predecessor);
      predecessor = selected.get(predecessor).after;
    }
  }
  const ids = new Map(chosen.map(entry => [entry.id,uid()]));
  const tasks = chosen.map(entry => ({
    id:ids.get(entry.id),project,title:entry.title.trim(),deliverable:entry.deliverable.trim(),
    owner:entry.owner,reviewer:entry.reviewer,after:ids.get(entry.after) ?? entry.after,due:entry.due,
    outlinePath:entry.trail,phase:"ready",links:[]
  }));
  const next = structuredClone(state);
  next.tasks.push(...tasks);
  let ready = 0;
  for (const task of tasks) {
    next.events.push({id:uid(),task:task.id,actor:role,type:"created",detail:`由心智圖建立。交付成果：${task.deliverable}`,at:now});
    if (status(task,next.tasks) === "ready") {
      ready++;
      next.notices.push({id:uid(),task:task.id,role:task.owner,message:`可以開始「${task.title}」。`,at:now});
    }
  }
  return {state:next,created:tasks.length,ready};
}
