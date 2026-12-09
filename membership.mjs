import {canManageGroups,canManageTeam,isAdmin,seniorManager,teamLabels} from "./team.mjs";

export const membersPageAllowed = person => person?.active === true &&
  (canManageGroups(person) || person.access==="manager");

export const memberEditable = (state,actorId,member) => isAdmin(state,actorId) ||
  (member.access==="member" && canManageGroups(state.members[actorId]) &&
   (seniorManager(state.members[actorId]) || state.teams.some(team=>
     canManageTeam(state.members[actorId],team.id) && Object.hasOwn(member.teams??{},team.id))));

export function createDemoTeam(next,actorId,name,id) {
  const actor=next.members[actorId];
  if (!canManageGroups(actor) || !name || name.length>80) throw new Error("請確認小組名稱及建立權限。");
  next.teams.push({id,name});
  if (!seniorManager(actor)) actor.teams[id]="lead";
}

export function saveDemoMember(next, allMembers, actorId, payload, uid) {
  const actor=next.members[actorId];
  const {email,name,access,team,kind,from,active}=payload;
  const direct=payload.id || "";
  const id=direct || Object.keys(allMembers).find(key=>email && allMembers[key].email===email) || uid();
  const existing=allMembers[id];
  if (direct && !existing) throw new Error("找不到會員。");
  if (!canManageGroups(actor)) throw new Error("沒有設定會員的權限。");
  const admin=isAdmin(next,actorId), global=seniorManager(actor);
  if (!Object.hasOwn({admin:true,manager:true,manager2:true,member:true},access)) throw new Error("請確認帳號角色。");
  if (!admin && (access!=="member" || (existing && existing.access!=="member"))) {
    throw new Error("此操作僅適用於組員或第三級主管。");
  }
  if (id===actorId && admin && (access!=="admin" || !active)) throw new Error("請保留目前帳號的管理員權限。");
  if (!global && (!existing || !team)) throw new Error("請選擇自管小組及已開通的會員。");
  if (team && (!next.teams.some(item=>item.id===team) || !canManageTeam(actor,team))) throw new Error("沒有管理該小組的權限。");
  if (team && !Object.hasOwn(teamLabels,kind) && kind!=="remove") throw new Error("請選擇正確的小組角色。");
  if (from && (!team || team===from || kind==="remove" || !canManageTeam(actor,from) ||
    !Object.hasOwn(existing?.teams??{},from))) throw new Error("請確認原小組及移入小組。");
  if (!global && id===actorId) throw new Error("自己的小組主管身分請由上級調整。");
  if (global && (!name || name.length>80)) throw new Error("請填寫顯示名稱。");
  if (!existing && !email) throw new Error("請填寫電子信箱。");

  const teams={...existing?.teams};
  if (from) delete teams[from];
  if (team && kind==="remove") delete teams[team];
  else if (team) teams[team]=kind;

  next.members[id]=global?{...existing,email:existing?.email??email,name,access,active,teams}:{...existing,teams};
}
