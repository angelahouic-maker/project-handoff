
export const demoMembers = {
  lead:{name:"專案窗口",access:"member",teams:{a:"lead"},active:true},
  engineer:{name:"制圖工程師",access:"member",teams:{a:"member"},active:true},
  reviewer:{name:"審查人員",access:"member",teams:{a:"member"},active:true},
  partner:{name:"驗證組工程師",access:"member",teams:{b:"lead"},active:true},
  tester:{name:"場域測試員",access:"member",teams:{b:"member"},active:true},
  supervisor:{name:"第一級主管",access:"manager",teams:{},active:true},
  supervisor2:{name:"第二級主管",access:"manager2",teams:{},active:true},
  admin:{name:"會員管理員",access:"admin",teams:{},active:true}
};
export const accessLabels = {admin:"管理員",manager:"第一級主管",manager2:"第二級主管",member:"組員"};
export const teamLabels = {lead:"第三級主管（Team leader）",member:"組員"};
export const organizationWide = person => person?.active === true && ["admin","manager","manager2"].includes(person.access);
export const seniorManager = person => person?.active === true && ["admin","manager2"].includes(person.access);
export const isSupervisor = person => person?.active === true && ["manager","manager2"].includes(person.access);
export const canManageTeam = (person,team) => person?.active === true &&
  (seniorManager(person) || (person.access==="member" && person.teams?.[team]==="lead"));
export const canManageGroups = person => person?.active === true &&
  (seniorManager(person) || (person.access==="member" && Object.values(person.teams??{}).includes("lead")));
export const displayAccess = person => person.access==="member" && Object.values(person.teams??{}).includes("lead")
  ? teamLabels.lead : accessLabels[person.access];


export function canPlan(state,user,project) {
  if (!state.members) return user==="lead";
  const actor=state.members[user];
  if (!actor?.active) return false;
  if (actor.access === "admin") return true;
  const team=state.projects.find(item=>item.id===project)?.team;
  return team ? actor.teams[team] === "lead" : Object.values(actor.teams).includes("lead");
}
export const seesOverview = (state,user) => organizationWide(state.members[user]) || canPlan(state,user);
export const isAdmin = (state,user) => state.members[user]?.access==="admin" && state.members[user]?.active;
export function roster(state,team) {
  return Object.fromEntries(Object.entries(state.members).filter(([,person])=>person.active &&
    (!team || Object.hasOwn(person.teams,team))).map(([id,person])=>[id,person.name]));
}

export function demoWorkspace(state,today) {
  if (state.members) {
    return {...state,members:{supervisor2:structuredClone(demoMembers.supervisor2),...state.members}};
  }
  const bDate = today;
  return {
    ...state, members:structuredClone(demoMembers), teams:[{id:"a",name:"設計整合組"},{id:"b",name:"場域驗證組"}],
    projects:[...state.projects.map(p=>({...p,team:"a"})),{id:"field",team:"b",title:"場域驗證規劃",goal:"完成測試準備與驗證紀錄。"}],
    tasks:[...state.tasks.map(task=>task.id==="draft"?{...task,start:today}:task),
      {id:"field-prep",project:"field",title:"確認測試動線",deliverable:"場域測試動線清單",owner:"partner",reviewer:"tester",start:bDate,due:bDate,phase:"ready",links:[]}],
    workLogs:[]
  };
}

function projectOverview(project){
  const { id, team, title, goal } = project;
  return { id, team, title, goal, overviewOnly: true };
}

function taskOverview(task) {
  const {
    id, project, title, phase, owner, reviewer,
    start, due, urgent, category, after
  } = task;

  return {
    id, project, title, phase, owner, reviewer,
    start, due, urgent, category, after,
    links: [],
    overviewOnly: true
  };
}

//設定Team Leader專案查閱權限
export function scopeDemo(state, user) {
  const actor = state.members[user];
  const orgWide = organizationWide(actor);
  const overview = actor?.active === true &&
    Object.values(actor.teams ?? {}).includes("lead");

  const privateTeams = state.teams.filter(team =>
    orgWide ||
    (actor?.active === true && Object.hasOwn(actor.teams ?? {}, team.id))
  );
  const teamIds = new Set(privateTeams.map(team => team.id));

  const teams = overview
    ? state.teams.map(team =>
        teamIds.has(team.id) ? team : { ...team, overviewOnly: true }
      )
    : privateTeams;

  const projects = state.projects.flatMap(project =>
    teamIds.has(project.team)
      ? [project]
      : overview ? [projectOverview(project)] : []
  );

  const privateProjects = new Set(
    projects.filter(project => !project.overviewOnly).map(project => project.id)
  );
  const visibleProjects = new Set(projects.map(project => project.id));

  const tasks = state.tasks.flatMap(task =>
    privateProjects.has(task.project)
      ? [task]
      : visibleProjects.has(task.project) ? [taskOverview(task)] : []
  );

  const taskIds = new Set(
    tasks.filter(task => !task.overviewOnly).map(task => task.id)
  );
  const members = Object.fromEntries(
    Object.entries(state.members).filter(([id, member]) =>
      orgWide || id === user ||
      Object.keys(member.teams).some(team => teamIds.has(team))
    )
  );
  const overviewOwners = new Set(
    tasks.filter(task => task.overviewOnly)
      .flatMap(task => [task.owner, task.reviewer])
  );
  const overviewNames = Object.fromEntries(
    Object.entries(state.members)
      .filter(([id]) => overviewOwners.has(id))
      .map(([id, member]) => [id, member.name])
  );

  return {
    ...state,
    teams,
    projects,
    tasks,
    members,
    overviewNames,
    events: state.events.filter(item => taskIds.has(item.task)),
    notices: state.notices.filter(item => taskIds.has(item.task)),
    decisions: state.decisions.filter(item => taskIds.has(item.task)),
    workLogs: state.workLogs.filter(item => privateProjects.has(item.project))
  };
}

export function mergeDemo(previous,scope,next) {
  const merged={...previous};
  for (const name of ["teams","projects","tasks","events","notices","decisions","workLogs"]) {
    const seen=new Set(scope[name].filter(item => !item.overviewOnly).map(item=>item.id));
    merged[name]=[...previous[name].filter(item=>!seen.has(item.id)),...next[name].filter(item => !item.overviewOnly)];
  }
  merged.members={...previous.members,...next.members};
  return merged;
}
