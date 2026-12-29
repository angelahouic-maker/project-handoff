export function linkedIds(item) {
  return [...new Set([item?.check, ...(item?.checkIds ?? [])].filter(Boolean))];
}

export function setLinks(item, ids) {
  item.check = ids[0] || "";
  if (ids.length > 1) item.checkIds = ids;
  else delete item.checkIds;
}

export function formalDates(project) {
  const dates = [];
  for (const [year, annual] of Object.entries(project.atlas?.years ?? {})) {
    if (annual.milestone && annual.targetDate)
      dates.push({year, due:annual.targetDate, title:annual.milestone, type:"年度里程碑", done:annual.state==="已完成"});
    for (const section of annual.sections ?? []) {
      for (const [phase, stage] of Object.entries(section.stages ?? {})) {
        const points = stage.checks ?? [];
        const base = {year, section:section.id, group:stage.groupId||section.groups?.[0]?.id, phase};
        if (stage.milestone && stage.targetDate)
          dates.push({...base, due:stage.targetDate, title:stage.milestone, type:"里程碑",
            done:points.length>0 && points.every(c=>c.status==="passed")});
        for (const c of points) if (c.due)
          dates.push({...base, due:c.due, title:[c.code,c.target].filter(Boolean).join(" "), type:"查核點", done:c.status==="passed"});
      }
    }
  }
  return dates.sort((a,b)=>a.due.localeCompare(b.due));
}

const expo = {title:"2027 台灣機器人與智慧自動化展", date:"2027-08-04"};
function taipeiToday() {
  return new Date(Date.now()+8*3600000).toISOString().slice(0,10);
}
export function countdown(projects, esc) {
  const events = projects.filter(p=>p.atlas?.event?.date).map(p=>({...p.atlas.event,project:p}));
  if (!events.some(e=>e.title===expo.title)) events.push(expo);
  return events.sort((a,b)=>a.date.localeCompare(b.date)).map(e=>{
    const days=(Date.parse(e.date)-Date.parse(taipeiToday()))/86400000;
    if (!Number.isInteger(days)||days<0) return "";
    const action=e.project
      ? `<button class="button" data-command="project" data-id="${esc(e.project.id)}">查看籌備工作 →</button>`
      : '<a class="button" href="https://tairos.chanchao.com.tw/VisitorInfo" target="_blank" rel="noopener">展覽資訊 ↗</a>';
    return `<section class="panel countdown"><div><h2>${esc(e.title)}</h2><small>${esc(e.date)}　${esc(e.project?.title || "台北南港展覽館")}</small></div>
      <strong>${days ? "倒數 "+days+" 天" : "就是今天"}</strong>${action}</section>`;
  }).join("");
}

export function budgetTree(project, year, breakdown) {
  const {nodes,codes}=breakdown(project,year);
  const entry=(item,children=[])=>({id:item.id,title:codes.get(item.id)+" "+(item.name||item.title),children});
  return {id:project.id,title:year+" 年度匡列",children:nodes.map(s=>entry(s,
    s.groups.map(g=>entry(g,g.list.map(t=>entry(t))))))};
}

export function allocation(node,values) {
  const total=values[node.id];
  const assigned=node.children.reduce((sum,c)=>sum+(values[c.id]??0),0);
  return {total,assigned,remaining:total==null?null:total-assigned};
}

export function createBudget({esc, rpc, cloudEnabled, breakdown, modal, formBody, render, context}) {
  let draft;
  const money=n=>n==null?"未匡列":"$"+n.toLocaleString("zh-TW");
  const key=(p,y)=>JSON.stringify([p.team,p.id,y,context().role]);
  async function fetchPlan(p,y,values,version) {
    if(cloudEnabled) return rpc("handoff_atlas_allocation",{
      p_team:p.team,p_project:p.id,p_year:y,p_expected:version??null,p_amounts:values??null
    });
    const storage="atlas-plan:"+JSON.stringify([p.team,p.id,y]);
    const saved=JSON.parse(localStorage.getItem(storage)||'{"amounts":{},"version":0}');
    if(!values) return saved;
    if(saved.version!==version) throw Error("預算已更新，請重新載入。");
    const result={amounts:values,version:version+1};
    localStorage.setItem(storage,JSON.stringify(result));
    return result;
  }
  function visit(node,fn,level=0) {
    fn(node,level);
    node.children.forEach(child=>visit(child,fn,level+1));
  }
  function drawChart(container,lookup,amounts) {
    const panel=container.querySelector(".outcome-panel");
    if (!panel) return;
    const target=panel.querySelector("[data-budget-chart]");
    const group=lookup.get(panel.dataset.group);
    if (!target || !group) return;
    const {total,assigned,remaining}=allocation(group,amounts);
    target.hidden=false;
    const segments=group.children.map(node=>({...node,value:amounts[node.id]}));
    if (remaining>0) segments.push({title:"待分配",value:remaining});
    const colors=["#153654","#245dbb","#557c9c","#376965","#675e4b"];
    const denominator=Math.max(total||0,assigned);
    const rows=segments.map((segment,index)=>{
      const percent=denominator && segment.value!=null ? +(100*segment.value/denominator).toFixed(1):0;
      const color=segment.id?colors[index%colors.length]:"repeating-linear-gradient(135deg,#ddd 0 2px,#fff 2px 5px)";
      const label=segment.title+" "+money(segment.value)+(total>0 && remaining>=0 && segment.value!=null?" · "+percent+"%":"");
      const attrs=segment.id?`data-command="atlas-map-task" data-id="${esc(segment.id)}"`:"disabled";
      return {
        bar:segment.value?`<button type="button" ${attrs} aria-label="${esc(label)}" title="${esc(label)}" style="background:${color};flex:${segment.value}">${percent>=9&&segment.id?percent+"%":""}</button>`:"",
        legend:`<button type="button" ${attrs}><i style="background:${color}"></i>${esc(label)}</button>`
      };
    });
    target.innerHTML=`<div class="atlas-row"><strong>子項預算　${money(total)}</strong><span>${summaryText()}</span></div>
      ${total>0&&remaining>=0?`<div class="budget-band">${rows.map(r=>r.bar).join("")}</div>`:""}
      <div class="atlas-inline budget-key">${rows.map(r=>r.legend).join("")}</div>`;
    function summaryText(){
      if (remaining==null) return "請先設定子項匡列額";
      return "已分配 "+money(assigned)+(remaining<0?" · 超額 "+money(-remaining):" · 待分配 "+money(remaining));
    }
  }
  async function mount(p,y,container) {
    const token=key(p,y);
    const root=budgetTree(p,y,breakdown);
    const showAmounts=container.dataset?.planBudget!=="off";
    container.innerHTML="";
    const info=document.createElement("span");
    info.textContent="讀取中…";
    container.append(info);
    try {
      const [plan,funding]=await Promise.all([fetchPlan(p,y),context().funding(p).catch(()=>null)]);
      if(!container.isConnected || key(p,y)!==token) return;
      const lookup=new Map();
      visit(root,node=>lookup.set(node.id,node));
      const summary=node=>{
        const {total,assigned,remaining}=allocation(node,plan.amounts);
        return "匡列 "+money(total)+(node.children.length?" · 已分配 "+money(assigned)+(remaining==null?"":remaining<0?" · 超出 "+money(-remaining):" · 待分配 "+money(remaining)):"");
      };
      info.textContent="全期經費需求 "+money(funding?.budget)+" ｜ "+y+" 年度 "+summary(root);
      if(showAmounts) for(const el of container.closest(".project-body").querySelectorAll(".map-heading")) {
        const node=lookup.get(el.dataset.id);
        if(!node) continue;
        const caption=document.createElement("small");
        const amount=plan.amounts[node.id];
        const formatted=amount>=10000 && amount%1000===0?(amount/10000).toLocaleString("zh-TW")+" 萬":money(amount);
        caption.textContent=formatted;
        caption.className="map-money";
        el.querySelector("span").after(caption);
      }
      drawChart(container.closest(".project-body"),lookup,plan.amounts);
      if(!context().admin) return;
      const button=document.createElement("button");
      button.className="button";
      button.textContent="調整預算";
      button.onclick=()=>{
        draft={p,y,token,root,plan};
        let fields="<p>單位為新臺幣元。留空表示尚未匡列，0 表示不編列。</p>";
        visit(root,(node,level)=>{
          fields+=`<label style="margin-left:${level*12}px">${esc(node.title)}
            <input name="amt-${esc(node.id)}" type="number" min="0" max="999999999999" step="1" value="${esc(plan.amounts[node.id]??"")}"></label>`;
        });
        modal("調整年度預算",formBody(fields,"儲存預算","allocation"));
      };
      container.append(button);
    } catch(error) {info.textContent="無法載入預算，請確認已安裝匡列預算 SQL。"+error.message;
      const chart=container.closest(".project-body").querySelector("[data-budget-chart]");
      if(chart)chart.textContent="預算讀取失敗。";}
  }
  async function save(fields) {
    const {p,y,token,root,plan}=draft;
    if(!context().admin||token!==key(p,y)) throw Error("請重新確認權限。");
    const amounts={...plan.amounts};
    visit(root,node=>{
      const raw=fields.get("amt-"+node.id);
      if(raw===""){
        delete amounts[node.id];
        return;
      }
      if(!/^\d{1,12}$/.test(raw))throw Error("請輸入非負整數。");
      amounts[node.id]=Number(raw);
    });
    visit(root,node=>{
      const {remaining,assigned,total}=allocation(node,amounts);
      if(remaining<0 || (assigned>0&&total==null)) throw Error(node.title+" 的下層合計 "+money(assigned)+"，請調整上層匡列額。");
    });
    await fetchPlan(p,y,amounts,plan.version);
    draft=null;
  }
  return {mount,save};
}
