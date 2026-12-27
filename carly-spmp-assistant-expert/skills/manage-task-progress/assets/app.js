const CONF=__CONF__;
const LOCAL_PAGE = window.__TIMUS_LOCAL__ === true;
const CRED = window.__TIMUS_CRED__ || null;
const CRED_MISSING = !LOCAL_PAGE && !(CRED?.token && CRED?.apiBase);
const DATA=__PLAN_DATA__;
const DAY=86400000;
const MIN_DAYS=30;    /* Timeline spans at least 30 days: column width adapts; long tasks extend as needed */
const DAY_W_MAX=44;   /* Cell width upper limit: columns are no longer stretched */
const COLS={idx:46,task:460,status:84,role:78,who:100,pt:56};
const labelWidth=()=>matchMedia("(max-width:790px)").matches
  ?COLS.idx+COLS.task
  :COLS.idx+COLS.task+COLS.status+COLS.role+COLS.who+COLS.pt;
const ROW_H=34;
document.documentElement.style.setProperty("--row-height",ROW_H+"px");
const STATUSES=(DATA.status_options&&DATA.status_options.length)?DATA.status_options:["产品","设计","开发","测试","上线"];
const MILE_COLORS=["#4d9de0","#e0a44d","#5fbf7f","#c98be0","#e07a7a","#4dc9c9","#b0b04d"];

let currentProject=DATA.selected_project||"";
let rows=[];
let plansLoaded=false;
let dragIndex=null;
let dropHover=null;
let dragAutoScrollRaf=0;
let dragPointer={x:0,y:0};
let selectedTaskIds=new Set();
let taskSelAnchor="";
let taskDeleting=false;
let pendingTaskDelete=null;
let taskToastTimer=null;
let dayWidth=28,startMs=0,dayCount=0,trackW=0;
const FIELDS=DATA.fields||{};
const F_TASK=FIELDS.task||{};
const F_PLAN=FIELDS.plan||{};
const MEM=DATA.member_table||{};
const MF=MEM.fields||{};
const F_PID=FIELDS.project_id||"sys.project.project_id";
/* Defect issue table: card bottom-right badge + right drawer, linked to task by S.TaskID */
const BUG=DATA.bug_table||{};
const BF=BUG.fields||{};
const BUG_DONE="已验收";
const BUG_FLOW=(DATA.bug_status&&DATA.bug_status.length)?DATA.bug_status:["待启动","处理中","已完成"];
let bugRow=null;
let editing=null;
let loadSerial=0;
let view="gantt";        /* gantt | board */

/* Remember last selected contracted project: only the project ID stored locally, not in token, not written to platform */
const LS_PROJECT="timus.progress.project";
function lastProject(){try{return localStorage.getItem(LS_PROJECT)||""}catch(e){return ""}}
function rememberProject(id){try{if(id)localStorage.setItem(LS_PROJECT,id)}catch(e){}}

function pad(n){return String(n).padStart(2,"0")}
function parseDay(s){const m=String(s||"").match(/(\d{4})-(\d{2})-(\d{2})/);return m?Date.UTC(+m[1],+m[2]-1,+m[3]):null}
function fmtDay(ms){const d=new Date(ms);return d.getUTCFullYear()+"-"+pad(d.getUTCMonth()+1)+"-"+pad(d.getUTCDate())+" 00:00:00"}
function fmtShort(ms){return ms==null?"Unscheduled":fmtDay(ms).slice(0,10)}
const STATUS_CLASS={"产品":"st-prod","设计":"st-design","开发":"st-dev","测试":"st-test","上线":"st-done","未启动":"st-prod","进行中":"st-dev","已完成":"st-done"};
const DONE_STATUS=STATUSES[STATUSES.length-1]||"上线";
function statusClass(s){return (s==="更新中"||s==="Updating")?"st-updating":(STATUS_CLASS[s]||"st-todo")}
function renderStatusLegend(){
  const box=document.getElementById("legendStatus");
  if(!box||typeof box.appendChild!=="function"||typeof document.createElement!=="function")return;
  const title=box.querySelector&&box.querySelector(".lg-title");
  box.innerHTML="";
  if(title)box.appendChild(title);
  STATUSES.forEach(st=>{
    const item=document.createElement("span");
    const bar=document.createElement("i");bar.className="lg-bar "+statusClass(st);
    item.appendChild(bar);item.appendChild(document.createTextNode(st));
    box.appendChild(item);
  });
}
function nextStatus(s){const i=STATUSES.indexOf(s||STATUSES[0]);return STATUSES[(i+1)%STATUSES.length]||STATUSES[0]}
function mileColor(m){let h=0;const s=String(m||"");for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;return MILE_COLORS[h%MILE_COLORS.length]}
function setStatus(){}
function dayDiff(a,b){return Math.round((b-a)/DAY)}
function todayMs(){const n=new Date();return Date.UTC(n.getFullYear(),n.getMonth(),n.getDate())}

function fieldValue(row,name){const items=(row&&row.payloadFieldList)||[];for(const item of items)if(item.name===name)return item.value;return null}
function fieldText(row,name){const value=fieldValue(row,name);if(Array.isArray(value))return (value[0]&&value[0].text)||"";return value==null?"":String(value)}
function fieldNum(row,name){const value=fieldValue(row,name);if(Array.isArray(value))return Number((value[0]&&value[0].text)||0)||0;return Number(value)||0}
function fieldRaw(row,name){const value=fieldValue(row,name);if(Array.isArray(value))return (value[0]&&value[0].text)||"";return value}
function planDay(row,name){const raw=fieldRaw(row,name);if(raw===""||raw==null)return null;const n=Math.round(Number(raw));return Number.isFinite(n)?n:null}

/* Handle three return shapes: Text/AutoNumber direct value, Lookup/User array, Formula's {type,value:[...]} */
function fieldPicks(row,name){
  const value=fieldValue(row,name);
  if(value==null||value==="")return [];
  if(Array.isArray(value))return value.map(x=>x&&(x.text||x.name)).filter(Boolean);
  if(typeof value==="object"){
    const inner=Array.isArray(value.value)?value.value:[value.value];
    return inner.map(x=>x&&(typeof x==="object"?(x.text||x.name):x)).filter(x=>x!=null&&x!=="");
  }
  return [String(value)];
}
function fieldUserName(row,name){const value=fieldValue(row,name);if(Array.isArray(value)&&value[0])return value[0].name||value[0].en_name||value[0].text||"";return fieldPicks(row,name)[0]||""}
function fieldAvatar(row,name){const value=fieldValue(row,name);if(Array.isArray(value)&&value[0])return value[0].avatar_url||"";return ""}
/* open_id of User field: required when writing back S.Owner */
function fieldUserId(row,name){const value=fieldValue(row,name);if(Array.isArray(value)&&value[0])return value[0].id||"";return ""}
/* Risk coefficient → high / mid / normal (match keywords in platform value; normalize when not configured) */
function riskKey(row,name){
  const s=fieldPicks(row,name).join("");
  if(/高/.test(s))return "high";
  if(/中/.test(s))return "mid";
  return "normal";
}
function riskLabel(row){return row.风险==="high"?"High risk":row.风险==="mid"?"Medium risk":"Normal"}
function fmtPoint(v){const n=Number(v);return isFinite(n)?String(Number(n.toFixed(2))):"0"}
function avatarInitial(name){
  const s=String(name||"").trim();
  return s?Array.from(s)[0].toUpperCase():"?";
}
function makeAvatar(name,className){
  const el=document.createElement("span");
  el.className=className;
  el.textContent=avatarInitial(name);
  el.title=name||"Unassigned";
  return el;
}
function taskParts(value){
  const raw=String(value==null?"":value).trim();
  return raw?raw.split("-").map(p=>p.trim()).filter(Boolean):[];
}
/* Drawer title only takes "process detail: description", e.g. "Order page: view order details" */
function taskShortTitle(value){
  const parts=taskParts(value);
  if(parts.length>=5){
    const proc=parts[4],desc=parts.slice(5).join("-");
    return desc?(proc+": "+desc):proc;
  }
  return String(value==null?"":value).trim()||"Task details";
}
function taskView(value){
  const raw=String(value==null?"":value).trim();
  const parts=taskParts(raw);
  if(parts.length>=5){
    const tree=[["Customer requirement",parts[0]],["Subcontract",parts[1]],["System module",parts[2]],["Module structure",parts[3]],["Process detail",parts[4]]];
    if(parts.length>5)tree.push(["Description",parts.slice(5).join("-")]);
    return {title:parts[1]+": "+parts[4],tags:[parts[0],parts[2],parts[3]].filter(Boolean),tree:tree,raw:raw};
  }
  return {title:raw||"Untitled task",tags:[],tree:[["Task",raw||"Untitled task"]],raw:raw};
}
function paintTaskView(view,value){
  const vm=taskView(value);
  view.textContent="";
  const title=document.createElement("span");title.className="task-title";title.textContent=vm.title;
  view.appendChild(title);
  vm.tags.forEach(tag=>{
    const chip=document.createElement("span");chip.className="task-chip";chip.textContent=tag;view.appendChild(chip);
  });
  view.title=vm.raw||"View task levels";
}
/* Task fields in drawer: customer requirement/specialty subcontract/system module/module structure, one plain-text line each (process detail and description in title) */
function renderTaskFields(el,value){
  if(!el)return;
  const rows=(taskView(value).tree||[]).slice(0,4);
  el.textContent="";
  rows.forEach(item=>{
    const label=document.createElement("span");label.className="form-label";label.textContent=item[0];
    const val=document.createElement("span");val.className="form-value";val.textContent=item[1]||"—";
    el.appendChild(label);el.appendChild(val);
  });
}
function closeTaskTree(){
  const box=document.getElementById("taskTree");
  if(!box)return;
  box.classList.add("hidden");box.textContent="";
}
function openTaskTree(anchor,value){
  const box=document.getElementById("taskTree");
  if(!box)return;
  closeTaskTree();
  const vm=taskView(value);
  const head=document.createElement("div");head.className="tree-head";
  const heading=document.createElement("strong");heading.textContent="Task levels";
  const close=document.createElement("button");close.type="button";close.className="tree-close";
  close.setAttribute("aria-label","Close levels");close.textContent="✕";
  close.addEventListener("click",closeTaskTree);
  head.appendChild(heading);head.appendChild(close);
  const list=document.createElement("ol");list.className="tree-list";
  vm.tree.forEach((item,index)=>{
    const node=document.createElement("li");
    node.className="tree-node"+(index===vm.tree.length-1&&vm.tree.length>1?" current":"");
    const label=document.createElement("span");label.className="tree-label";label.textContent=item[0];
    const val=document.createElement("span");val.className="tree-value";val.textContent=item[1]||"—";
    node.appendChild(label);node.appendChild(val);list.appendChild(node);
  });
  const raw=document.createElement("div");raw.className="tree-raw";raw.textContent="Source: "+(vm.raw||"—");
  box.appendChild(head);box.appendChild(list);box.appendChild(raw);
  box.classList.remove("hidden");
  const rect=anchor.getBoundingClientRect();
  const left=Math.max(8,Math.min(rect.left,window.innerWidth-box.offsetWidth-8));
  const top=Math.max(8,Math.min(rect.bottom+4,window.innerHeight-box.offsetHeight-8));
  box.style.left=left+"px";box.style.top=top+"px";
}

/* ---------- Change baseline ----------
   Auto-save compares fields: BASE_STATE stores record id -> snapshot of fields at last write,
   only changed fields are picked before writing, see changedFields() later. */
const BASE_STATE=new Map();
const rowChain=new Map();   /* record id -> per-row serial write chain; consecutive drags let later writes override earlier ones */

let lastTiming={tasks:null,plans:null,rows:0};
function timingText(){
  const bits=[];
  if(lastTiming.tasks!=null)bits.push(lastTiming.rows+" tasks in "+lastTiming.tasks.toFixed(1)+"s");
  if(lastTiming.plans!=null)bits.push("Plans took "+lastTiming.plans.toFixed(1)+"s");
  return bits.join(" · ");
}

async function fetchPage(table,fieldNames,projectId){
  const serial=loadSerial;
  const t0=performance.now();
  const all=await readRows(CONF.app,table,fieldNames,200,
    [{name:F_PID,value:projectId,operator:"eq"}],()=>serial!==loadSerial);
  if(serial!==loadSerial)return [];
  const ms=performance.now()-t0;
  if(table===CONF.taskTable){lastTiming.tasks=ms/1000;lastTiming.rows=all.length}
  else lastTiming.plans=ms/1000;
  return all;
}

async function loadProject(id){
  const serial=++loadSerial;
  currentProject=id;
  rows=[];DATA.plans=[];plansLoaded=false;plansLoading=null;
  allPlans=[];checkedPlans.clear();expandedMiles.clear();currentMileGroup="";   /* Plan page state is cleared when project switches */
  selectedTaskIds.clear();taskSelAnchor="";pendingTaskDelete=null;closeTaskMenu();closeTaskDeleteConfirm();closeAddTask();   /* Row selection is cleared when project switches */
  lastTiming={tasks:null,plans:null,rows:0};
  document.getElementById("warn").classList.add("hidden");
  if(!id){render();setStatus("");return}
  const projName=(DATA.projects.find(p=>p.id===id)||{}).name||id;
  /* First screen prefers tasks prefetched when generating page: hit means zero-wait direct render, miss falls back to record/page */
  let taskRows=null;
  if(DATA.prefill&&DATA.prefill.project===id&&Array.isArray(DATA.prefill.rows)){
    taskRows=DATA.prefill.rows;DATA.prefill=null;
    lastTiming.rows=taskRows.length;
  }
  try{
    if(!taskRows){setStatus('Loading tasks for "'+projName+'"…');taskRows=await fetchPage(CONF.taskTable,Object.values(F_TASK),id)}
    if(serial!==loadSerial)return;
    rows=taskRows.map(r=>({
      id:r.id||"",
      project_id:id,
      "任务ID":fieldText(r,F_TASK.id),
      "里程碑":fieldText(r,F_TASK.milestone),
      "任务状态":fieldText(r,F_TASK.status),
      "任务":fieldText(r,F_TASK.task),
      "角色":fieldText(r,F_TASK.role),
      "估点":Number(fieldNum(r,F_TASK.point).toFixed(2)),
      "负责人":fieldUserName(r,F_TASK.owner),
      "负责人ID":fieldUserId(r,F_TASK.owner),
      "头像":fieldAvatar(r,F_TASK.owner),
      "风险":riskKey(r,F_TASK.risk),
      "start":fieldText(r,F_TASK.start).slice(0,10),
      "end":fieldText(r,F_TASK.end).slice(0,10)
    }));
    /* On load treat as "consistent with platform", so saves skip unchanged rows */
    BASE_STATE.clear();
    rowChain.clear();
    rows.forEach(markClean);
    setStatus(lastTiming.tasks==null?"":timingText());
  }catch(err){
    if(serial!==loadSerial)return;
    setStatus("Failed to load project data: "+err.message,true);
  }
  if(membersState==="error")membersState="idle";
  ensureBoardMembers();
  render();
}

/* Project plan loads on demand: read once when opening "Import plan", then cached */
let plansLoading=null;
async function ensurePlans(){
  if(plansLoaded)return true;
  if(plansLoading)return plansLoading;
  const pid=currentProject,serial=loadSerial;
  plansLoading=(async()=>{
    try{
      const planRows=await fetchPage(CONF.planTable,Object.values(F_PLAN),pid);
      if(serial!==loadSerial)return false;
      DATA.plans=planRows.map(p=>({
        id:p.id||"",                       /* Edit/delete requires record ID */
        project_id:pid,
        "里程碑":fieldText(p,F_PLAN.milestone),
        "任务":fieldText(p,F_PLAN.task),
        "估点":Number(fieldNum(p,F_PLAN.point).toFixed(2)),
        "角色":fieldText(p,F_PLAN.role),
        "第几天开始":planDay(p,F_PLAN.day_start),
        "第几天结束":planDay(p,F_PLAN.day_end),
        "状态":fieldText(p,F_PLAN.status)   /* S.Status: not issued means importable; after import write back issued */
      }));
      plansLoaded=true;
      return true;
    }catch(err){
      if(serial===loadSerial)setImportStatus("Failed to load project plan: "+err.message,true);
      return false;
    }finally{if(serial===loadSerial)plansLoading=null}
  })();
  return plansLoading;
}

const PAGE_PATH = CONF.pagePath;
__API_JS__

function computeRange(){
  let min=Infinity,max=-Infinity;
  rows.forEach(r=>{const s=parseDay(r.start),e=parseDay(r.end);if(s!=null)min=Math.min(min,s);if(e!=null)max=Math.max(max,e)});
  if(!isFinite(min)){min=todayMs();max=min+DAY*9}
  if(!isFinite(max)||max<min)max=min+DAY*9;
  min-=DAY;max+=DAY*2;
  let n=dayDiff(min,max)+1;
  if(n<MIN_DAYS)n=MIN_DAYS;          /* Pad at the end when under 30 days; start stays fixed */
  const scroll=document.getElementById("scroll");
  const avail=Math.max(320,(scroll?scroll.clientWidth:900)-labelWidth()-2);
  dayWidth=Math.max(24,Math.min(DAY_W_MAX,Math.floor(avail/n)));   /* Adaptive column width: 30 days is looser; over-wide is capped at 44px */
  trackW=n*dayWidth;
  startMs=min;dayCount=n;
}

function renderHead(){
  const months=document.getElementById("months"),days=document.getElementById("days");
  months.innerHTML="";days.innerHTML="";
  let i=0;
  while(i<dayCount){
    const cur=new Date(startMs+i*DAY);
    const y=cur.getUTCFullYear(),m=cur.getUTCMonth();
    let len=0;
    while(i+len<dayCount){const d=new Date(startMs+(i+len)*DAY);if(d.getUTCFullYear()!==y||d.getUTCMonth()!==m)break;len++}
    const cell=document.createElement("div");
    cell.className="month";cell.style.width=(len*dayWidth)+"px";cell.style.flex="0 0 "+(len*dayWidth)+"px";
    /* Month label sticky on timeline left edge: current month name always visible during horizontal scroll */
    const label=document.createElement("span");
    label.className="month-name";label.textContent=y+"-"+(m+1);
    cell.appendChild(label);
    months.appendChild(cell);
    i+=len;
  }
  const today=todayMs();
  for(let k=0;k<dayCount;k++){
    const ms=startMs+k*DAY,d=new Date(ms),wd=d.getUTCDay();
    const cell=document.createElement("div");
    cell.className="day"+((wd===0||wd===6)?" weekend":"")+(ms===today?" today":"");
    cell.style.width=dayWidth+"px";cell.style.flex="0 0 "+dayWidth+"px";
    const b=document.createElement("b");b.textContent=String(d.getUTCDate());b.setAttribute("translate","no");
    const s=document.createElement("span");s.textContent=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][wd];
    cell.appendChild(b);cell.appendChild(s);
    days.appendChild(cell);
  }
}

function renderBg(){
  const bg=document.getElementById("gridBg");
  bg.innerHTML="";
  bg.style.left=labelWidth()+"px";bg.style.width=trackW+"px";
  const today=todayMs();
  for(let k=0;k<dayCount;k++){
    const ms=startMs+k*DAY,wd=new Date(ms).getUTCDay();
    if(wd===0||wd===6){
      const el=document.createElement("div");el.className="wk";
      el.style.left=(k*dayWidth)+"px";el.style.width=dayWidth+"px";
      bg.appendChild(el);
    }
    /* Draw separator at month start: aligned with header month cell boundary */
    if(new Date(ms).getUTCDate()===1){
      const el=document.createElement("div");el.className="mline";
      el.style.left=(k*dayWidth)+"px";bg.appendChild(el);
    }
    if(ms===today){
      const line=document.createElement("div");line.className="todayline";
      line.style.left=(k*dayWidth+dayWidth/2)+"px";bg.appendChild(line);
    }
  }
}

function barGeom(row){
  const s=parseDay(row.start)??parseDay(row.end)??startMs;
  const e=parseDay(row.end)??s;
  return {s:s,e:e,left:dayDiff(startMs,s)*dayWidth,width:Math.max(dayWidth,dayDiff(s,e)*dayWidth+dayWidth)};
}

/* Bar text adapts to width: wide bar "N days", narrow bar number only, narrower hides it */
function setBarLabel(bar,width,days){
  const txt=bar.querySelector("span");
  if(!txt)return;
  if(width<26){txt.style.display="none";return}
  txt.style.display="";
  txt.textContent=width<44?String(days):days+" days";
  if(txt.setAttribute)txt.setAttribute("translate",width<44?"no":"yes");
  txt.style.paddingLeft=width<44?"8px":"13px";
}

function groupMilestones(){
  const counts=new Map();
  for(let i=0;i<rows.length;){
    const start=i, name=rows[i].里程碑;
    while(i<rows.length && rows[i].里程碑===name)i++;
    counts.set(start,i-start);
  }
  return counts;
}

/* ---------- Row drag: drag handle to reorder ----------
   Only the left ⠿ handle is draggable; while dragging a compact floating layer is used as preview,
   hovered row shows an accent insertion line (upper half before / lower half after) with midpoint hysteresis to avoid jitter;
   group headers and "+ Add" rows can be drop targets (whole group highlighted, inserted at group end),
   dragging to the edge of a scroll container auto-scrolls; dropping on a row/group header of another milestone rewrites the milestone too and persists it. */
function clearDropMarks(){
  if(!dropHover)return;
  dropHover.classList.remove("drop-before","drop-after","drop-target");
  dropHover=null;
}
function markDrop(el,cls){
  if(dropHover&&dropHover!==el)clearDropMarks();
  dropHover=el;
  if(el.classList.contains(cls))return;
  el.classList.remove("drop-before","drop-after","drop-target");
  el.classList.add(cls);
}
function dropPos(ev,line){
  const rect=line.getBoundingClientRect();
  const y=ev.clientY;
  const mid=rect.top+rect.height/2;
  const current=line.classList.contains("drop-before")?"before":(line.classList.contains("drop-after")?"after":"");
  if(current==="before"&&y<mid+6)return "before";
  if(current==="after"&&y>mid-6)return "after";
  return y<mid?"before":"after";
}
function stopDragAutoScroll(){
  if(dragAutoScrollRaf){cancelAnimationFrame(dragAutoScrollRaf);dragAutoScrollRaf=0}
  const sc=document.getElementById("scroll");
  if(sc&&sc.classList&&sc.classList.remove)sc.classList.remove("drag-scrolling");
}
function syncDropAtPoint(x,y){
  if(dragIndex===null||!document.elementFromPoint)return;
  const el=document.elementFromPoint(x,y);
  if(!el||!el.closest)return;
  if(el.closest("#scroll .track .bar,.handle,.task-view,.status,.role,.who,.pt"))return;
  const rowEl=el.closest("#gantt-rows .row");
  if(rowEl){
    const id=rowEl.dataset?rowEl.dataset.rid:"";
    const index=taskRowIndex(id);
    if(index<0||index===dragIndex){clearDropMarks();return}
    const rect=rowEl.getBoundingClientRect();
    markDrop(rowEl,y<rect.top+rect.height/2?"drop-before":"drop-after");
    return;
  }
  const groupEl=el.closest("#gantt-rows .group-row");
  if(groupEl){markDrop(groupEl,"drop-target");return}
  const addEl=el.closest("#gantt-rows .add-row");
  if(addEl){markDrop(addEl,"drop-target");return}
  clearDropMarks();
}
function startDragAutoScroll(){
  stopDragAutoScroll();
  const sc=document.getElementById("scroll");
  if(!sc||typeof requestAnimationFrame!=="function")return;
  if(sc.classList&&sc.classList.add)sc.classList.add("drag-scrolling");
  const step=()=>{
    dragAutoScrollRaf=0;
    if(dragIndex===null)return;
    const rect=sc.getBoundingClientRect();
    const edge=58;
    const px=dragPointer.x,py=dragPointer.y;
    let dx=0,dy=0;
    if(py>=rect.top-edge&&py<=rect.bottom+edge){
      if(py<rect.top+edge)dy=-Math.ceil((rect.top+edge-py)/edge*10);
      else if(py>rect.bottom-edge)dy=Math.ceil((py-(rect.bottom-edge))/edge*10);
    }
    if(px>=rect.left-edge&&px<=rect.right+edge){
      if(px<rect.left+edge)dx=-Math.ceil((rect.left+edge-px)/edge*10);
      else if(px>rect.right-edge)dx=Math.ceil((px-(rect.right-edge))/edge*10);
    }
    dy=Math.max(-14,Math.min(14,dy));dx=Math.max(-14,Math.min(14,dx));
    if(dy||dx){
      const bt=sc.scrollTop,bl=sc.scrollLeft;
      sc.scrollTop=bt+dy;sc.scrollLeft=bl+dx;
      if((sc.scrollTop!==bt||sc.scrollLeft!==bl)&&document.elementFromPoint)syncDropAtPoint(px,py);
    }
    dragAutoScrollRaf=requestAnimationFrame(step);
  };
  dragAutoScrollRaf=requestAnimationFrame(step);
}
function endRowDrag(){
  stopDragAutoScroll();
  const line=document.querySelector("#gantt-rows .row.dragging");
  if(line)line.classList.remove("dragging");
  dragIndex=null;
  clearDropMarks();
}
function makeTaskDragGhost(row){
  const ghost=document.createElement("div");ghost.className="task-drag-ghost";
  const grip=document.createElement("span");grip.className="tdg-grip";grip.textContent="⠿";
  const main=document.createElement("span");main.className="tdg-main";
  const title=document.createElement("span");title.className="tdg-title";
  title.textContent=taskView(row.任务).title||"Untitled task";
  const sub=document.createElement("span");sub.className="tdg-sub";
  sub.textContent=(row.里程碑||"No milestone")+" · "+(row.任务状态||STATUSES[0]);
  main.appendChild(title);main.appendChild(sub);
  ghost.appendChild(grip);ghost.appendChild(main);
  return ghost;
}
function moveRowToGroup(fromIndex,targetMs,refRow,position){
  if(fromIndex==null||fromIndex<0||fromIndex>=rows.length)return;
  const row=rows[fromIndex];
  if(refRow===row)return;
  const before=rows.slice();
  const ms=String(targetMs==null?"":targetMs);
  const oldMs=String(row.里程碑==null?"":row.里程碑);
  rows.splice(fromIndex,1);
  row.里程碑=ms;
  const refAt=refRow?rows.indexOf(refRow):-1;
  let at;
  if(refAt>=0){at=position==="after"?refAt+1:refAt}
  else{
    let last=-1;
    rows.forEach((item,i)=>{if(String(item.里程碑==null?"":item.里程碑)===ms)last=i});
    at=last>=0?last+1:rows.length;
  }
  rows.splice(at,0,row);
  const moved=before.some((item,i)=>item!==rows[i]);
  if(!moved&&ms===oldMs)return;
  autoSaveRow(row);
  render();
}

function render(){
  if(view==="board"){pruneTaskSelection();renderBoard();updateCount();syncTaskSelectionUi();return}
  renderGantt();
  updateCount();
}

let renderedRange="";
function renderGantt(){
  computeRange();
  const range=[startMs,dayCount,dayWidth,labelWidth(),todayMs()].join("/");
  if(renderedRange!==range){
    renderHead();
    renderBg();
    renderedRange=range;
  }
  const box=document.getElementById("gantt-rows");box.innerHTML="";
  const time=document.querySelector(".h-time");
  time.style.width=trackW+"px";
  if(!rows.length){
    const d=document.createElement("div");d.className="empty";
    d.textContent=currentProject?'No task progress yet. Click "Import plan" at top right to import from the project plan.':'Select a project from the "Signed project" list at top left first';
    box.appendChild(d);
  }
  let i=0;
  while(i<rows.length){
    const rawMs=rows[i].里程碑||"";
    const mile=rawMs||"No milestone";
    let j=i+1;
    while(j<rows.length && (rows[j].里程碑||"No milestone")===mile)j++;
    const group=document.createElement("div");group.className="group-row";
    const gl=document.createElement("div");gl.className="group-label";
    const nm=document.createElement("span");nm.className="group-name";nm.textContent=mile;
    const ct=document.createElement("span");ct.className="group-count";ct.textContent=(j-i)+" items";
    gl.appendChild(nm);gl.appendChild(ct);group.appendChild(gl);
    const gt=document.createElement("div");gt.className="group-track";gt.style.width=trackW+"px";group.appendChild(gt);
    group.title='Drop here to move tasks into "'+mile+'"';
    group.addEventListener("dragover",ev=>{
      if(dragIndex===null)return;
      ev.preventDefault();ev.dataTransfer.dropEffect="move";
      markDrop(group,"drop-target");
    });
    group.addEventListener("dragleave",ev=>{
      if(ev.relatedTarget&&group.contains(ev.relatedTarget))return;
      if(dropHover===group)clearDropMarks();
    });
    group.addEventListener("drop",ev=>{
      ev.preventDefault();
      if(dragIndex===null){endRowDrag();return}
      const from=dragIndex;endRowDrag();
      moveRowToGroup(from,rawMs,null,"end");
    });
    box.appendChild(group);

    for(let index=i;index<j;index++){
      const row=rows[index];
      const line=document.createElement("div");line.className="row";line.dataset.rid=row.id||"";

      const idx=document.createElement("div");idx.className="c idx";
      const idxNo=document.createElement("span");idxNo.className="idx-no";idxNo.textContent=index+1;idxNo.setAttribute("translate","no");
      const selBox=document.createElement("input");selBox.type="checkbox";selBox.className="sel-box";
      selBox.setAttribute("aria-label","Select task: "+(row.任务||"Untitled task"));
      selBox.title="Select (Shift for range; right-click to delete)";
      selBox.disabled=!row.id;
      selBox.checked=!!row.id&&selectedTaskIds.has(row.id);
      idx.appendChild(idxNo);idx.appendChild(selBox);line.appendChild(idx);

      const label=document.createElement("div");label.className="c task";
      const grip=document.createElement("span");grip.className="grip";grip.textContent="⠿";grip.setAttribute("aria-hidden","true");
      grip.draggable=true;grip.title="Drag to reorder or move to another milestone";
      const view=document.createElement("button");view.type="button";view.className="task-view";
      paintTaskView(view,row.任务);
      view.addEventListener("click",ev=>{ev.stopPropagation();openTaskTree(view,row.任务)});
      label.appendChild(grip);label.appendChild(view);
      label.title="(drag ⠿ on the left to reorder or move to another milestone; click to view hierarchy, double-click to edit the task name)";
      label.addEventListener("dblclick",ev=>{
        if(ev.target===grip)return;
        ev.preventDefault();closeTaskTree();
        beginInlineEdit(label,row,"task");
      });
      line.appendChild(label);

      const statusCell=document.createElement("div");statusCell.className="c status";
      const pill=document.createElement("span");pill.className="status-pill "+statusClass(row.任务状态);
      pill.textContent=row.任务状态||STATUSES[0];statusCell.appendChild(pill);line.appendChild(statusCell);
      statusCell.title="Double-click to change status";
      statusCell.addEventListener("dblclick",ev=>{ev.stopPropagation();beginInlineEdit(statusCell,row,"status")});

      const roleCell=document.createElement("div");roleCell.className="c role";
      roleCell.textContent=row.角色||"—";roleCell.title="Double-click to change role";line.appendChild(roleCell);
      roleCell.addEventListener("dblclick",ev=>{ev.stopPropagation();beginInlineEdit(roleCell,row,"role")});

      const who=document.createElement("div");who.className="c who";
      who.appendChild(makeAvatar(row.负责人,"who-avatar"));
      if(row.负责人){
        const wn=document.createElement("span");wn.className="who-name";wn.textContent=row.负责人;who.appendChild(wn);
      }else{
        const wn=document.createElement("span");wn.className="who-name";wn.textContent="Unassigned";wn.style.color="var(--txt3)";who.appendChild(wn);
      }
      who.title="Double-click to change owner";line.appendChild(who);
      who.addEventListener("dblclick",ev=>{ev.stopPropagation();beginInlineEdit(who,row,"owner")});

      const pt=document.createElement("div");pt.className="c pt";
      pt.textContent=fmtPoint(row.估点);pt.setAttribute("translate","no");pt.title="Double-click to change points";line.appendChild(pt);
      pt.addEventListener("dblclick",ev=>{ev.stopPropagation();beginInlineEdit(pt,row,"point")});

      const track=document.createElement("div");track.className="track";track.style.width=trackW+"px";track.style.flex="0 0 "+trackW+"px";
      const g=barGeom(row);
      const days=dayDiff(g.s,g.e)+1;
      const bar=document.createElement("div");
      bar.className="bar "+statusClass(row.任务状态)+" risk-"+row.风险;
      bar.dataset.rid=row.id||"";
      bar.style.left=g.left+"px";bar.style.width=g.width+"px";
      const txt=document.createElement("span");
      const left=document.createElement("div");left.className="handle l";
      const right=document.createElement("div");right.className="handle r";
      bar.appendChild(txt);bar.appendChild(left);bar.appendChild(right);
      setBarLabel(bar,g.width,days);
      bar.title=(row.任务状态||STATUSES[0])+" · "+days+" days";
      left.addEventListener("mousedown",ev=>startDrag(ev,row,bar,"left"));
      right.addEventListener("mousedown",ev=>startDrag(ev,row,bar,"right"));
      bar.addEventListener("mousedown",ev=>{if(ev.target===left||ev.target===right)return;startDrag(ev,row,bar,"move")});
      track.appendChild(bar);line.appendChild(track);

      grip.addEventListener("dragstart",ev=>{
        dragIndex=index;line.classList.add("dragging");
        const dt=ev.dataTransfer;
        if(dt){
          dt.effectAllowed="move";
          try{dt.setData("text/plain",String(index))}catch(e){}
          const ghost=makeTaskDragGhost(row);
          document.body.appendChild(ghost);
          if(dt.setDragImage){try{dt.setDragImage(ghost,14,18)}catch(e){}}
          setTimeout(()=>{if(ghost.parentNode)ghost.parentNode.removeChild(ghost)},0);
        }
        dragPointer.x=ev.clientX||0;dragPointer.y=ev.clientY||0;
        startDragAutoScroll();
      });
      grip.addEventListener("dragend",()=>{endRowDrag()});
      line.addEventListener("dragover",ev=>{
        if(dragIndex===null)return;
        ev.preventDefault();ev.dataTransfer.dropEffect="move";
        if(dragIndex===index){clearDropMarks();return}
        markDrop(line,dropPos(ev,line)==="before"?"drop-before":"drop-after");
      });
      line.addEventListener("dragleave",ev=>{
        if(ev.relatedTarget&&line.contains(ev.relatedTarget))return;
        if(dropHover===line)clearDropMarks();
      });
      line.addEventListener("drop",ev=>{
        ev.preventDefault();
        if(dragIndex===null){endRowDrag();return}
        const from=dragIndex,target=rows[index],pos=dropPos(ev,line);
        endRowDrag();
        moveRowToGroup(from,target.里程碑||"",target,pos);
      });
      box.appendChild(line);
    }
    const addRow=document.createElement("div");addRow.className="add-row";addRow.dataset.mile=mile;
    addRow.title='Click anywhere to add a task under "'+mile+'"';
    const addBtn=document.createElement("button");addBtn.type="button";addBtn.className="add-task-btn";
    addBtn.textContent="+ Add";
    addBtn.title='Add a task under "'+mile+'"';
    addRow.addEventListener("click",()=>openAddTask(mile));
    addRow.appendChild(addBtn);
    addRow.addEventListener("dragover",ev=>{
      if(dragIndex===null)return;
      ev.preventDefault();ev.dataTransfer.dropEffect="move";
      markDrop(addRow,"drop-target");
    });
    addRow.addEventListener("dragleave",ev=>{
      if(ev.relatedTarget&&addRow.contains(ev.relatedTarget))return;
      if(dropHover===addRow)clearDropMarks();
    });
    addRow.addEventListener("drop",ev=>{
      ev.preventDefault();
      if(dragIndex===null){endRowDrag();return}
      const from=dragIndex;endRowDrag();
      moveRowToGroup(from,rawMs,null,"end");
    });
    box.appendChild(addRow);
    i=j;
  }
  mountAddTaskCard();
  syncTaskSelectionUi();
}

/* ---------- Card view: vertical owner swimlanes × horizontal three status columns ---------- */
function statusOf(row){
  const s=row.任务状态;
  return STATUSES.indexOf(s)>=0?s:STATUSES[0];
}
function mdText(s){
  const ms=parseDay(s);
  if(ms==null)return "Unscheduled";
  const d=new Date(ms);
  return pad(d.getUTCMonth()+1)+"-"+pad(d.getUTCDate());
}
function dateText(row){
  const s=parseDay(row.start),e=parseDay(row.end);
  if(s==null&&e==null)return "Unscheduled";
  return mdText(row.start)+" → "+mdText(row.end);
}
/* Two-level grouping: group by role first, then swimlanes by owner within the group; missing role/unassigned sinks to the bottom.
   Lay out "Organization Members" roster first (keep swimlane even with no tasks), then assign tasks to their role and owner. */
function buildGroups(){
  const roles=new Map(),counts=Object.fromEntries(STATUSES.map(s=>[s,0]));
  function ensureRole(role){
    if(!roles.has(role))roles.set(role,{role:role,count:0,pts:0,lanes:new Map()});
    return roles.get(role);
  }
  function ensureLane(role,key,info){
    const grp=ensureRole(role);
    if(!grp.lanes.has(key))grp.lanes.set(key,{role:role,name:info.name||"",id:info.id||"",avatar:info.avatar||"",count:0,pts:0,cards:new Map()});
    const lane=grp.lanes.get(key);
    if(!lane.id&&info.id)lane.id=info.id;
    if(!lane.avatar&&info.avatar)lane.avatar=info.avatar;
    return lane;
  }
  const roster=Array.isArray(membersCache)?membersCache:[];
  const seen=new Set();
  roster.forEach(m=>{
    const role=String(m.role||"").trim();
    const name=String(m.name||"").trim();
    const id=String(m.userId||"");
    if(!name&&!id)return;
    const key=id?("id:"+id):("name:"+name);
    const uniq=role+"|"+key;
    if(seen.has(uniq))return;
    seen.add(uniq);
    ensureLane(role,key,{name:name,id:id,avatar:m.avatar||""});
  });
  rows.forEach(r=>{
    const role=String(r.角色||"").trim();
    const ownerId=String(r.负责人ID||"");
    const ownerName=String(r.负责人||"");
    let key=ownerId?("id:"+ownerId):(ownerName?("name:"+ownerName):"");
    if(!ownerId&&ownerName){
      const hit=roster.find(m=>String(m.role||"").trim()===role&&String(m.name||"").trim()===ownerName&&m.userId);
      if(hit)key="id:"+hit.userId;
    }
    const grp=ensureRole(role);
    const lane=ensureLane(role,key,{name:ownerName,id:ownerId,avatar:r.头像||""});
    const status=statusOf(r);
    counts[status]++;
    if(!lane.cards.has(status))lane.cards.set(status,[]);
    lane.cards.get(status).push(r);
    lane.count++;lane.pts+=Number(r.估点)||0;
    grp.count++;grp.pts+=Number(r.估点)||0;
  });
  const groups=Array.from(roles.values())
    .filter(g=>g.role)
    .sort((a,b)=>b.count-a.count||a.role.localeCompare(b.role,"zh"));
  if(roles.has(""))groups.push(roles.get(""));
  groups.forEach(g=>{
    const all=Array.from(g.lanes.values());
    const named=all.filter(l=>l.name||l.id).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"zh"));
    g.lanes=named.concat(all.filter(l=>!l.name&&!l.id));
  });
  return {groups,counts};
}

function renderBoard(){
  const board=document.getElementById("board");
  board.innerHTML="";
  if(!currentProject){
    const d=document.createElement("div");d.className="empty";
    d.textContent='Select a project from the "Signed project" list at top left first';
    board.appendChild(d);return;
  }
  ensureBoardMembers();
  const roster=Array.isArray(membersCache)?membersCache:[];
  if(!rows.length&&!roster.length){
    const d=document.createElement("div");d.className="empty";
    d.textContent=(membersState==="ready")?"No task progress for this project, and no organization members."
      :(membersState==="error")?"No task progress yet; failed to load organization members."
      :"Loading organization members…";
    board.appendChild(d);return;
  }
  const {groups,counts}=buildGroups();
  const grid=document.createElement("div");grid.className="board-grid";
  grid.style.gridTemplateColumns="var(--lane,150px) repeat("+STATUSES.length+",minmax(var(--card-min,200px),1fr))";

  const corner=document.createElement("div");corner.className="bhead lane";corner.textContent="Role / Owner";
  grid.appendChild(corner);
  STATUSES.forEach(st=>{
    const h=document.createElement("div");h.className="bhead";
    const sw=document.createElement("i");sw.className="hsw "+statusClass(st);
    const nm=document.createElement("span");nm.textContent=st;
    const cn=document.createElement("span");cn.className="bcount";cn.textContent=counts[st];
    h.appendChild(sw);h.appendChild(nm);h.appendChild(cn);
    grid.appendChild(h);
  });

  groups.forEach((grp,gi)=>{
    const head=document.createElement("div");head.className="brole";
    const dot=document.createElement("i");
    /* Pick colors in group order, ensuring role colors on screen do not clash */
    dot.style.background=grp.role?MILE_COLORS[gi%MILE_COLORS.length]:"var(--txt3)";
    const nm=document.createElement("span");nm.className="brole-name";
    nm.textContent=grp.role||"No role";if(!grp.role)nm.style.color="var(--txt3)";
    const mt=document.createElement("span");mt.className="brole-meta";
    mt.textContent=grp.count+" tasks · "+fmtPoint(grp.pts)+" pts · "+grp.lanes.length+" people";
    head.appendChild(dot);head.appendChild(nm);head.appendChild(mt);
    grid.appendChild(head);

    grp.lanes.forEach(lane=>{
      const isNone=!lane.name&&!lane.id;
      const label=document.createElement("div");label.className="blane";
      label.appendChild(makeAvatar(isNone?"":lane.name,"lane-avatar"));
      const info=document.createElement("div");info.className="blane-info";
      const nm=document.createElement("div");nm.className="lane-name";nm.textContent=isNone?"Unassigned":lane.name;if(isNone)nm.style.color="var(--txt3)";
      const mt=document.createElement("div");mt.className="lane-meta";mt.textContent=lane.count+" tasks · "+fmtPoint(lane.pts)+" pts";
      info.appendChild(nm);info.appendChild(mt);label.appendChild(info);
      grid.appendChild(label);

      STATUSES.forEach(st=>{
        const cell=document.createElement("div");cell.className="bcell";
        cell.dataset.status=st;
        cell.dataset.role=grp.role;
        cell.dataset.owner=lane.name;
        cell.dataset.ownerId=lane.id||"";
        cell.dataset.avatar=lane.avatar;
        if(isNone||!lane.id)cell.dataset.nodrop="1";
        const list=(lane.cards.get(st)||[])
          .sort((a,b)=>(parseDay(a.start)??8e15)-(parseDay(b.start)??8e15));
        if(!list.length){
          const e=document.createElement("div");e.className="bempty";e.textContent="—";cell.appendChild(e);
        }else{
          list.forEach(r=>cell.appendChild(cardEl(r)));
        }
        grid.appendChild(cell);
      });
    });
  });
  board.appendChild(grid);
}

/* ---------- Card defect: link "Defect Issues" by TaskID, bottom-right badge + right drawer ---------- */
function fBug(key,fallback){return BF[key]||fallback}
function projectName(id){
  return (DATA.projects.find(p=>p.id===id)||{}).name||"";
}
function bugsOfTask(taskId){
  if(!taskId)return [];
  const name=projectName(currentProject);
  return (DATA.bugs||[]).filter(b=>b.task_id===taskId&&(!name||b.project===name));
}
function openBugsOf(taskId){
  return bugsOfTask(taskId).filter(b=>b.status!==BUG_DONE);
}
function bugCountOf(row){
  return openBugsOf(row.任务ID).length;
}
function nextBugStatus(status){
  const i=BUG_FLOW.indexOf(status);
  return BUG_FLOW[(i+1)%BUG_FLOW.length]||BUG_FLOW[0];
}
function bugStatusClass(status){
  return status==="已完成"?"done":(status==="处理中"?"doing":"todo");
}
/* Task detail drawer: card info + defect list combined; clicking card or badge opens the same drawer */
let pointBase=0;   /* Original estimate points when opening drawer, used to decide whether to show "Revert / Save" */
function openTaskDrawer(row){
  editing=row;
  bugRow=row;
  document.getElementById("bugTitle").textContent=taskShortTitle(row.任务);
  document.getElementById("editSub").textContent=(row.记录来源==="新增"?"New record (not yet saved)":"Record ID: "+(row.id||"-"));
  document.getElementById("eMile").textContent=row.里程碑||"Not set";
  renderTaskFields(document.getElementById("taskFields"),row.任务);
  pointBase=Number(row.估点||0);
  document.getElementById("ePoint").value=pointBase.toFixed(2);
  document.getElementById("pointActions").classList.add("hidden");
  const s=parseDay(row.start),e=parseDay(row.end);
  document.getElementById("eDates").textContent=fmtShort(s)+" → "+fmtShort(e)+" ("+(dayDiff(s,e)+1)+" days)";
  document.getElementById("eRole").textContent=row.角色||"Not set";
  document.getElementById("eOwner").textContent=row.负责人||"Unassigned";
  document.getElementById("eRisk").textContent=riskLabel(row);
  paintStatusPill(document.getElementById("eStatus"),row,false);
  renderBugDrawer();
  document.getElementById("drawerScrim").classList.remove("hidden");
  document.getElementById("bugDrawer").classList.remove("hidden");
}
function closeTaskDrawer(){
  const drawer=document.getElementById("bugDrawer");
  if(drawer)drawer.classList.add("hidden");
  const scrim=document.getElementById("drawerScrim");
  if(scrim)scrim.classList.add("hidden");
  editing=null;bugRow=null;
}
function openBugDrawer(row){openTaskDrawer(row)}
function closeBugDrawer(){closeTaskDrawer()}

/* Status pill: show "Updating" immediately while pending; settles to new status after write-back */
function paintStatusPill(pill,row,pending){
  if(!pill)return;
  const st=pending?"Updating":(row.任务状态||STATUSES[0]);
  pill.className="status-pill clickable "+statusClass(st);
  pill.textContent=st;
  pill.title=pending?"Updating…":("Click to change status → "+nextStatus(st));
}
function cycleTaskStatus(row,pill){
  if(!row||row._statusWriting)return;
  const next=nextStatus(row.任务状态),prev=row.任务状态,label=row.任务||"";
  row._statusWriting=true;
  paintStatusPill(pill,row,true);
  if(CRED_MISSING||!row.id){
    row.任务状态=next;row._statusWriting=false;
    paintStatusPill(pill,row,false);render();
    setStatus('Status of "'+label+'" switched to '+next+" (read-only mode, not saved to platform)",true);
    return;
  }
  apiPost(CONF.editPath,{appName:CONF.app,tableName:CONF.taskTable,
    record:{id:row.id,payloadFieldList:[{name:F_TASK.status,value:next}]}})
    .then(()=>{
      row.任务状态=next;markClean(row);setStatus('Status of "'+label+'" updated to "'+next+'"');
      refreshRisk(row,true);
    })
    .catch(err=>{
      row.任务状态=prev;
      setStatus("Status update failed: "+err.message,true);
    })
    .then(()=>{
      row._statusWriting=false;
      if(bugRow===row)paintStatusPill(document.getElementById("eStatus"),row,false);
      render();
    });
}
document.getElementById("eStatus").addEventListener("click",()=>{
  if(editing)cycleTaskStatus(editing,document.getElementById("eStatus"));
});

function renderBugDrawer(){
  if(!bugRow)return;
  const list=openBugsOf(bugRow.任务ID);
  document.getElementById("bugMeta").textContent=list.length?("Not accepted: "+list.length):"";
  const box=document.getElementById("bugList");
  box.innerHTML="";
  if(!list.length){
    const e=document.createElement("div");e.className="bug-empty";
    e.textContent="No open defects for this task";box.appendChild(e);return;
  }
  list.forEach(b=>{
    const item=document.createElement("div");
    item.className="bug-item";
    if(b.desc)item.title=b.desc;
    const lv=document.createElement("i");lv.className="bug-lv";lv.textContent=b.level||"-";
    const main=document.createElement("span");main.className="bug-main";
    const nm=document.createElement("span");nm.className="bug-name";nm.textContent=b.title||"(no title)";
    main.appendChild(nm);
    if(b.desc){
      const ds=document.createElement("span");ds.className="bug-desc";ds.textContent=b.desc;
      main.appendChild(ds);
    }
    const st=document.createElement("button");
    st.type="button";
    st.className="bug-st status-pill clickable st-"+(b._writing?"updating":bugStatusClass(b.status));
    st.textContent=b._writing?"Updating":(b.status||"");
    st.title=b._writing?"Updating…":("Click to change status → "+nextBugStatus(b.status||""));
    st.disabled=!!b._writing;
    st.addEventListener("click",()=>cycleBug(b));
    item.appendChild(lv);item.appendChild(main);item.appendChild(st);
    box.appendChild(item);
  });
}
async function cycleBug(bug){
  if(bug._writing)return;
  const next=nextBugStatus(bug.status||""),prev=bug.status;
  bug._writing=true;
  renderBugDrawer();
  if(CRED_MISSING||!bug.id){
    bug.status=next;bug._writing=false;renderBugDrawer();render();return;
  }
  try{
    await apiPost(CONF.editPath,{appName:CONF.app,tableName:BUG.table_name,
      record:{id:bug.id,payloadFieldList:[{name:fBug("status","sys.defect.status"),value:next}]}});
    bug.status=next;
    setStatus('Defect switched to "'+next+'"');
  }catch(err){
    bug.status=prev;
    setStatus("Defect status update failed: "+err.message,true);
  }
  bug._writing=false;
  renderBugDrawer();
  render();
}

function cardEl(row){
  const card=document.createElement("div");
  card.className="card risk-"+row.风险+(row.任务状态===DONE_STATUS?" done":"")+(row._writing?" writing":"");
  card.dataset.rid=row.id||"";          /* Update style in place by id after risk recheck */
  card.dataset.id=row.id||"";
  const top=document.createElement("div");top.className="card-top";
  const nm=document.createElement("div");nm.className="card-name";
  paintTaskView(nm,row.任务);
  top.appendChild(nm);
  if(row.风险==="high"||row.风险==="mid"){
    const chip=document.createElement("span");chip.className="risk-chip "+row.风险;
    chip.textContent=row.风险==="high"?"High":"Medium";top.appendChild(chip);
  }
  card.appendChild(top);

  const meta=document.createElement("div");meta.className="card-meta";
  const mile=document.createElement("span");mile.className="card-mile";
  const dot=document.createElement("i");dot.style.background=mileColor(row.里程碑);
  mile.appendChild(dot);mile.appendChild(document.createTextNode(row.里程碑||"No milestone"));
  const pt=document.createElement("span");pt.className="card-pt";pt.textContent=fmtPoint(row.估点)+" pts";
  meta.appendChild(mile);meta.appendChild(pt);
  card.appendChild(meta);

  const dt=document.createElement("div");dt.className="card-date";dt.textContent=dateText(row);
  card.appendChild(dt);

  /* Bottom-right: count of unaccepted defects for this task, click to open right drawer */
  const openBugs=openBugsOf(row.任务ID).length;
  if(openBugs){
    const badge=document.createElement("button");
    badge.type="button";badge.className="card-bugs";
    badge.textContent=openBugs+" defects";badge.title="View open defects";
    badge.addEventListener("pointerdown",ev=>ev.stopPropagation());
    badge.addEventListener("click",ev=>{ev.stopPropagation();openBugDrawer(row)});
    card.appendChild(badge);
  }

  card.title="Click to open task details";
  card.addEventListener("pointerdown",ev=>startCardDrag(ev,row,card));
  return card;
}

/* ---------- Card drag: change status / owner, release to persist ---------- */
let cardDragState=null;
function startCardDrag(ev,row,card){
  if(ev.button!==0)return;
  if(cardDragState)return;
  ev.preventDefault();
  const startX=ev.clientX,startY=ev.clientY;
  const rect=card.getBoundingClientRect();
  const board=document.getElementById("board");
  let ghost=null,moved=false,target=null,done=false;
  cardDragState={row:row};

  function cleanup(){
    window.removeEventListener("pointermove",onMove);
    window.removeEventListener("pointerup",onUp);
    window.removeEventListener("keydown",onKey);
    if(ghost)ghost.remove();
    if(target)target.classList.remove("drop-on");
    card.classList.remove("drag-src");
    document.body.classList.remove("card-dragging");
    cardDragState=null;
  }
  function onMove(e){
    const dx=e.clientX-startX,dy=e.clientY-startY;
    if(!moved){
      if(Math.abs(dx)<5&&Math.abs(dy)<5)return;
      moved=true;
      ghost=card.cloneNode(true);
      ghost.className=card.className+" drag-ghost";
      ghost.style.cssText="position:fixed;left:"+rect.left+"px;top:"+rect.top+"px;width:"+rect.width+"px;z-index:90;pointer-events:none;margin:0";
      document.body.appendChild(ghost);
      card.classList.add("drag-src");
      document.body.classList.add("card-dragging");
    }
    ghost.style.left=(rect.left+dx)+"px";
    ghost.style.top=(rect.top+dy)+"px";
    const el=document.elementFromPoint(e.clientX,e.clientY);
    const cell=el&&el.closest?el.closest(".bcell"):null;
    const ok=cell&&!cell.dataset.nodrop?cell:null;
    if(target&&target!==ok)target.classList.remove("drop-on");
    target=ok;
    if(target)target.classList.add("drop-on");
    const br=board.getBoundingClientRect();
    if(e.clientY<br.top+46)board.scrollTop-=16;
    else if(e.clientY>br.bottom-46)board.scrollTop+=16;
    if(e.clientX<br.left+48)board.scrollLeft-=16;
    else if(e.clientX>br.right-48)board.scrollLeft+=16;
  }
  function finish(commit){
    if(done)return;
    done=true;
    const cell=target;
    cleanup();
    if(!moved){openEditor(row);return}
    if(!commit||!cell)return;
    const st=cell.dataset.status,owner=cell.dataset.owner,ownerId=cell.dataset.ownerId,role=cell.dataset.role||"";
    if(st===statusOf(row)&&row.负责人ID===ownerId&&(row.角色||"")===role)return;   /* Dropping back in place sends no request */
    applyCardMove(row,{status:st,owner,ownerId,role,avatar:cell.dataset.avatar});
  }
  function onUp(){finish(true)}
  function onKey(e){if(e.key==="Escape"){e.preventDefault();finish(false)}}
  window.addEventListener("pointermove",onMove);
  window.addEventListener("pointerup",onUp);
  window.addEventListener("keydown",onKey);
}

function applyCardMove(row,patch){
  const before={st:row.任务状态,owner:row.负责人,ownerId:row.负责人ID,avatar:row.头像,role:row.角色||""};
  let changed=false;
  if(patch.status!==statusOf(row)){row.任务状态=patch.status;changed=true}
  if(patch.ownerId && row.负责人ID!==patch.ownerId){
    row.负责人=patch.owner;row.负责人ID=patch.ownerId;row.头像=patch.avatar;changed=true;
  }
  if(patch.role!=null && (row.角色||"")!==patch.role){
    row.角色=patch.role;changed=true;
  }
  if(!changed)return;
  const fields=[];
  if(row.任务状态!==before.st)fields.push({name:F_TASK.status,value:row.任务状态});
  if(row.负责人ID!==before.ownerId)fields.push({name:F_TASK.owner,value:[{id:row.负责人ID}]});
  if((row.角色||"")!==before.role)fields.push({name:fTask("role","sys.task.role"),value:textVal(row.角色||"")});
  const label=row.任务||"";
  if(CRED_MISSING||!row.id){
    setStatus('Moved "'+label+'" (read-only mode, not saved to platform)',true);
    render();return;
  }
  row._writing=true;
  render();
  const prev=rowChain.get(row.id)||Promise.resolve();
  const task=prev.then(async()=>{
    try{
      await apiPost(CONF.editPath,{appName:CONF.app,tableName:CONF.taskTable,record:{id:row.id,payloadFieldList:fields}});
      markClean(row);        /* Status persisted, baseline catches up to avoid being marked pending-save */
      row._writing=false;
      setStatus('Saved "'+label+'"');
      render();
      /* Status/owner changed, platform risk coefficient recalculates; recheck and refresh */
      refreshRisk(row,true);
      return;
    }catch(err){
      row.任务状态=before.st;row.负责人=before.owner;row.负责人ID=before.ownerId;row.头像=before.avatar;
      row._writing=false;
      setStatus('Write failed, reverted "'+label+'": '+err.message,true);
    }
    render();
  });
  rowChain.set(row.id,task.catch(()=>{}));
}

function updateCount(){
  const total=rows.reduce((s,r)=>s+(Number(r.估点)||0),0);
  document.getElementById("count").textContent=rows.length?(rows.length+" tasks · "+Number(total.toFixed(2))+" pts"):"";
}

/* Gantt inline edit: click cell to switch to input/select; blur or Enter saves, Esc cancels */
function restoreRow(row,old){
  row.任务状态=old.status;row.任务=old.task;row.角色=old.role;row.估点=old.point;
  row.负责人=old.owner;row.负责人ID=old.ownerId;row.头像=old.avatar;
}
async function beginInlineEdit(cell,row,kind){
  if(!row||cell._editing)return;
  cell._editing=true;
  cell.classList.add("cell-editing");
  const old={status:row.任务状态,task:row.任务,role:row.角色,point:row.估点,owner:row.负责人,ownerId:row.负责人ID,avatar:row.头像};
  cell.textContent="";
  let editor;
  if(kind==="owner"){
    cell.textContent="Loading…";
    let members=[];
    try{members=await fetchMembers()}catch(e){members=[]}
    cell.textContent="";
    editor=document.createElement("select");
    const o0=document.createElement("option");o0.value="";o0.textContent="Unassigned";editor.appendChild(o0);
    let found=false;
    members.forEach(m=>{
      const o=document.createElement("option");o.value=m.userId;o.textContent=m.name;o.dataset.avatar=m.avatar||"";
      if(m.userId===row.负责人ID){o.selected=true;found=true}
      editor.appendChild(o);
    });
    if(!found&&row.负责人){const o=document.createElement("option");o.value=row.负责人ID||"";o.textContent=row.负责人;o.selected=true;editor.appendChild(o)}
  }else if(kind==="status"){
    editor=document.createElement("select");
    STATUSES.forEach(s=>{
      const o=document.createElement("option");o.value=s;o.textContent=s;
      if(s===(row.任务状态||STATUSES[0]))o.selected=true;
      editor.appendChild(o);
    });
  }else if(kind==="point"){
    editor=document.createElement("input");editor.type="number";editor.step="0.01";editor.min="0";editor.inputMode="decimal";editor.value=fmtPoint(row.估点);
  }else if(kind==="role"){
    editor=document.createElement("input");editor.type="text";editor.value=row.角色||"";editor.placeholder="e.g. Product";
  }else{
    editor=document.createElement("input");editor.type="text";editor.value=row.任务||"";editor.placeholder="Task name";
  }
  editor.className="cell-editor";
  cell.appendChild(editor);
  try{editor.focus();if(editor.select)editor.select()}catch(e){}

  let done=false;
  const finish=(apply)=>{
    if(done)return;done=true;
    cell._editing=false;cell.classList.remove("cell-editing");
    let changed=apply!==false;
    if(changed){
      if(kind==="status"){
        if(editor.value===(old.status||""))changed=false;else row.任务状态=editor.value;
      }else if(kind==="task"){
        const v=String(editor.value||"").trim();
        if(!v||v===old.task)changed=false;else row.任务=v;
      }else if(kind==="role"){
        const v=String(editor.value||"").trim();
        if(v===old.role)changed=false;else row.角色=v;
      }else if(kind==="point"){
        const n=Number(editor.value||0);
        if(!isFinite(n)||n<0||Number(n.toFixed(2))===Number(old.point||0))changed=false;else row.估点=Number(n.toFixed(2));
      }else if(kind==="owner"){
        const opt=editor.options[editor.selectedIndex];
        const uid=editor.value;
        if(uid===(old.ownerId||""))changed=false;
        else{row.负责人ID=uid;row.负责人=uid?(opt?opt.textContent:""):"";row.头像=uid?(opt?opt.dataset.avatar||"":""):"";}
      }
    }
    if(!changed){render();return}
    autoSaveRow(row).then(ok=>{
      if(!ok&&!(CRED_MISSING||!row.id))restoreRow(row,old);
      render();
    });
  };
  editor.addEventListener("keydown",ev=>{
    if(ev.key==="Enter"){ev.preventDefault();finish(true)}
    else if(ev.key==="Escape"){ev.preventDefault();ev.stopPropagation();finish(false)}
  });
  editor.addEventListener("blur",()=>finish(true));
}
/* Re-sort ascending by start time; unscheduled sinks to bottom; ties broken by end time, then original order (stable) */
function sortByStart(){
  rows=rows.map((r,i)=>({r:r,i:i})).sort(function(a,b){
    const sa=parseDay(a.r.start),sb=parseDay(b.r.start);
    if(sa==null&&sb==null)return a.i-b.i;
    if(sa==null)return 1;
    if(sb==null)return -1;
    if(sa!==sb)return sa-sb;
    const ea=parseDay(a.r.end),eb=parseDay(b.r.end);
    if(ea!=null&&eb!=null&&ea!==eb)return ea-eb;
    return a.i-b.i;
  }).map(x=>x.r);
}

function startDrag(event,row,bar,mode){
  if(event.button!==0)return;
  event.preventDefault();event.stopPropagation();
  const ox=event.clientX,s0=parseDay(row.start),e0=parseDay(row.end);
  let moved=false,lastDelta=0;
  function move(evt){
    const dx=evt.clientX-ox;
    if(!moved&&Math.abs(dx)<4)return;
    moved=true;
    const delta=Math.round(dx/dayWidth)*DAY;
    if(delta===lastDelta)return;
    lastDelta=delta;
    if(mode==="move"){
      const dur=e0-s0,s=Math.max(startMs,s0+delta);
      row.start=fmtDay(s);row.end=fmtDay(s+dur);
    }
    else if(mode==="left"){row.start=fmtDay(Math.min(e0,Math.max(startMs,s0+delta)))}
    else{row.end=fmtDay(Math.max(s0,e0+delta))}
    const g=barGeom(row);
    bar.style.left=g.left+"px";bar.style.width=g.width+"px";
    setBarLabel(bar,g.width,dayDiff(g.s,g.e)+1);
  }
  function up(){
    window.removeEventListener("mousemove",move);window.removeEventListener("mouseup",up);
    if(!moved){openEditor(row);return}
    const name=row.任务||"";
    sortByStart();
    render();
    /* Release to persist: only submit start/end/status fields that actually changed */
    autoSaveRow(row).then(ok=>{
      if(ok)setStatus('Saved the schedule for "'+name+'" and re-sorted by start time.');
    });
  }
  window.addEventListener("mousemove",move);window.addEventListener("mouseup",up);
}

/* ---------- Edit: edit in place in task detail drawer, no separate dialog ---------- */
function openEditor(row){openTaskDrawer(row)}
function closeEditor(){closeTaskDrawer()}

/* Show "Revert / Save" only after estimate points change, on the same line as input */
function syncPointActions(){
  if(!editing)return;
  const cur=Number(document.getElementById("ePoint").value||0);
  const changed=isFinite(cur)&&Math.abs(cur-pointBase)>1e-6;
  document.getElementById("pointActions").classList.toggle("hidden",!changed);
}
document.getElementById("ePoint").addEventListener("input",syncPointActions);

document.getElementById("editCancel").addEventListener("click",()=>{
  if(!editing)return;
  document.getElementById("ePoint").value=pointBase.toFixed(2);
  document.getElementById("pointActions").classList.add("hidden");
});

document.getElementById("editSave").addEventListener("click",async()=>{
  if(!editing)return;
  const row=editing;
  const point=Number(document.getElementById("ePoint").value||0);
  if(!isFinite(point)||point<0){setStatus("Points must be a non-negative number",true);return}
  const btn=document.getElementById("editSave");btn.disabled=true;
  const before=Number(row.估点||0);
  row.估点=Number(point.toFixed(2));
  /* Milestone/task read-only, only estimate points editable: no request if unchanged */
  const touched=before!==Number(point.toFixed(2));
  if(!touched && !isDirty(row)){
    btn.disabled=false;
    document.getElementById("pointActions").classList.add("hidden");
    setStatus('No changes to "'+(row.任务||"")+'"');
    return;
  }
  const saved=await autoSaveRow(row);
  btn.disabled=false;
  if(saved || CRED_MISSING){
    pointBase=Number(row.估点||0);
    closeTaskDrawer();
  }else{
    row.估点=before;   /* Roll back on write failure; button stays visible for retry */
  }
  render();
});

function textVal(v){return [{text:String(v==null?"":v),type:"text"}]}

/* Gateway DateTime field only accepts numeric timestamp (ms); passing "YYYY-MM-DD HH:mm:ss" returns 403
   (kits_lowcode_error_table_data_update_failed). Convert to local midnight ms uniformly here. */
function dateVal(v){
  if(v==null||v==="")return null;
  if(typeof v==="number")return isFinite(v)?v:null;
  const m=String(v).match(/(\d{4})-(\d{2})-(\d{2})/);
  if(!m)return null;
  const t=new Date(+m[1],+m[2]-1,+m[3]).getTime();
  return isFinite(t)?t:null;
}
function dayOf(base,n){return base+(Number(n)-1)*DAY}

/* ---------- Project plan page (import plan): list supports create/update/delete ----------
   Changes go straight to "Project Plan" table and persist on edit; delete really deletes the record, restate then confirm. */
let allPlans=[];              /* All plan rows of current project (including imported ones) */
let checkedPlans=new Set();   /* Checked plan rows (by id or temp key) */

function planKey(p){return p.id?("id:"+p.id):("new:"+p._key)}
function planDayOf(v){const n=Number(v);return (v==null||v===""||!isFinite(n))?null:Math.round(n)}

function setImportStatus(text,isErr){
  const el=document.getElementById("importStatus");
  el.textContent=text||"";el.className="status"+(isErr?" err":"");
}

/* ---------- List grouped by milestone ----------
   Milestone is single-select: only one milestone selected at a time, import targets only it;
   tasks under a milestone can be multi-selected. List collapsed by default, click group header to expand. */
const expandedMiles=new Set();      /* Expanded milestone names (default empty = all collapsed) */
let currentMileGroup="";            /* Currently selected milestone (single-select) */

/* Whether plan is issued: only "issued" is removed from import list; empty treated as not issued (compatible with legacy data) */
function planIssued(p){return String((p&&p.状态)||"").trim()==="已下发"}
/* Field written back to "Project Plan" status after successful import; extracted for testing */
function planIssuePayload(){return [{name:F_PLAN.status||"sys.plan.status",value:"已下发"}]}
function pendingPlanItems(){
  const key=p=>String(p.里程碑||"").trim()+"\u0000"+String(p.任务||"").trim();
  const used=new Set(rows.filter(r=>r.project_id===currentProject).map(key));
  const items=[];
  allPlans.forEach((p,idx)=>{
    if(planIssued(p))return;               /* "Issued" plans no longer enter import list */
    if(used.has(key(p)))return;            /* Fallback: do not import items already in task progress */
    items.push({p,idx});
  });
  return items;
}
function planGroupName(p){return String(p.里程碑||"").trim()||"(No milestone)"}
function groupPlans(items){
  const groups=new Map();
  items.forEach(it=>{
    const g=planGroupName(it.p);
    if(!groups.has(g))groups.set(g,[]);
    groups.get(g).push(it);
  });
  return groups;
}

/* Select a milestone (single-select): switching clears previous group's checks and auto-checks all tasks in this group
   (equivalent to old "select all in group"; the button was removed: single-select means select all, uncheck individually to skip some tasks) */
function selectMileGroup(mile,ids){
  if(currentMileGroup===mile)return false;
  currentMileGroup=mile;
  checkedPlans.clear();
  expandedMiles.add(mile);           /* Selecting expands it, saving one click */
  ids.forEach(id=>checkedPlans.add(id));
  return true;
}

/* ---------- Inline edit: cell input ----------
   Write one field at a time: send record/edit only after validation passes, payload carries only this column to avoid whole-row overwrite. */
function planCell(idx,field,val,opt){
  opt=opt||{};
  const inp=document.createElement("input");
  inp.type=opt.type||"text";
  inp.className="ci "+(opt.cls||"");
  inp.value=val;
  if(opt.placeholder)inp.placeholder=opt.placeholder;
  if(inp.type==="number"){inp.step=opt.step||"1";inp.min=opt.min||"0"}
  inp.dataset.field=field;
  inp.title=(field==="第几天开始"||field==="第几天结束")
    ?"Blank = unscheduled; import uses the day-1 date"
    :(field==="估点"?"number, up to 2 decimal places":"Edit inline; press Enter or click away to save");
  inp.addEventListener("keydown",ev=>{
    if(ev.key==="Enter"){ev.preventDefault();inp.blur()}
    else if(ev.key==="Escape"){ev.preventDefault();ev.stopPropagation();inp.value=val;inp.blur()}
  });
  inp.addEventListener("change",()=>{savePlanField(idx,field,inp.value)});
  return inp;
}

/* Plan table timeline: based on max end day of all plans, at least 15 days */
function planTrackDays(){
  let max=15;
  allPlans.forEach(p=>{
    const a=planDayOf(p.第几天开始),b=planDayOf(p.第几天结束);
    if(a!=null)max=Math.max(max,a);
    if(b!=null)max=Math.max(max,b);
  });
  return max;
}
/* Write back "start day/end day" two fields at once: called on drag release to avoid two per-field writes */
async function savePlanDays(idx,s,e){
  const p=allPlans[idx];if(!p)return;
  const oldA=planDayOf(p.第几天开始),oldB=planDayOf(p.第几天结束);
  if(oldA===s&&oldB===e)return;
  if(CRED_MISSING||!p.id){
    p.第几天开始=s;p.第几天结束=e;
    syncPlansBackend();
    renderPlanTable();
    setImportStatus("Credentials not loaded or row unsaved — changes stay on this page",true);
    return;
  }
  const fields=[
    {name:"sys.plan.start_day",value:s},
    {name:"sys.plan.end_day",value:e}
  ];
  try{
    await apiPost(CONF.editPath,{appName:CONF.app,tableName:CONF.planTable,
      record:{id:p.id,payloadFieldList:fields}});
    p.第几天开始=s;p.第几天结束=e;
    syncPlansBackend();
    renderPlanTable();
    setImportStatus('Saved "'+(p.任务||"-")+'": days '+s+"–"+e);
  }catch(err){
    renderPlanTable();
    setImportStatus("Failed to save schedule: "+err.message,true);
  }
}

/* Timeline track + bar: drag whole left/right to change start/end, pull both ends to stretch, release writes back to project plan table */
function makePlanTrack(p,days,idx,row){
  const track=document.createElement("div");track.className="pt-track";
  const a0=planDayOf(p.第几天开始),b0=planDayOf(p.第几天结束);
  let s=a0==null?1:a0,e=b0==null?s:b0;
  const bar=document.createElement("div");bar.className="pt-bar";
  const label=document.createElement("span");label.className="barlabel";
  const hl=document.createElement("span");hl.className="handle l";
  const hr=document.createElement("span");hr.className="handle r";
  bar.appendChild(label);bar.appendChild(hl);bar.appendChild(hr);
  function paint(){
    bar.style.left=((s-1)*28)+"px";
    bar.style.width=((e-s+1)*28)+"px";
    label.textContent=(s===e)?String(s):(s+"–"+e);
    if(label.setAttribute)label.setAttribute("translate",s===e?"no":"yes");
    bar.title="Drag to move; stretch either end to resize";
  }
  paint();
  function startDrag(ev,mode){
    ev.preventDefault();ev.stopPropagation();
    const originX=ev.clientX,s0=s,e0=e;
    let last=0,moved=false;
    function move(evt){
      const d=Math.round((evt.clientX-originX)/28);
      if(d===last)return;last=d;moved=true;
      if(mode==="move"){
        s=Math.max(1,s0+d);e=Math.max(s,e0+d);
      }else if(mode==="left"){
        s=Math.min(e0,Math.max(1,s0+d));
      }else{
        e=Math.max(s0,e0+d);
      }
      paint();
    }
    function up(){
      window.removeEventListener("mousemove",move);
      window.removeEventListener("mouseup",up);
      if(!moved)return;
      savePlanDays(idx,s,e);
    }
    window.addEventListener("mousemove",move);
    window.addEventListener("mouseup",up);
  }
  hl.addEventListener("mousedown",ev=>startDrag(ev,"left"));
  hr.addEventListener("mousedown",ev=>startDrag(ev,"right"));
  bar.addEventListener("mousedown",ev=>{
    if(ev.target===hl||ev.target===hr)return;
    startDrag(ev,"move");
  });
  track.appendChild(bar);
  return track;
}

async function savePlanField(idx,field,raw){
  const p=allPlans[idx];if(!p)return;
  const oldTask=p.任务||"",oldPt=Number(p.估点||0);
  const oldA=planDayOf(p.第几天开始),oldB=planDayOf(p.第几天结束);
  let value,payload;
  if(field==="任务"){
    value=String(raw==null?"":raw).trim();
    if(!value){setImportStatus("Task name is required",true);renderPlanTable();return}
    if(value===oldTask){renderPlanTable();return}
    payload={name:"sys.plan.task",value:textVal(value)};
  }else if(field==="估点"){
    const n=Number(String(raw==null?"":raw).trim()===""?"0":raw);
    if(!Number.isFinite(n)||n<0){setImportStatus("Points must be a non-negative number",true);renderPlanTable();return}
    value=Number(n.toFixed(2));
    if(value===oldPt){renderPlanTable();return}
    payload={name:"sys.plan.points",value:value};
  }else{
    const t=String(raw==null?"":raw).trim();
    if(t===""){value=null}
    else{
      const n=Math.round(Number(t));
      if(!Number.isFinite(n)||n<1){setImportStatus((field==="第几天开始"?"Start day":"End day")+" must be an integer ≥ 1, or blank",true);renderPlanTable();return}
      value=n;
    }
    const a=field==="第几天开始"?value:oldA;
    const b=field==="第几天结束"?value:oldB;
    if(a!=null&&b!=null&&b<a){setImportStatus("End day cannot be earlier than start day",true);renderPlanTable();return}
    if((field==="第几天开始"?oldA:oldB)===value){renderPlanTable();return}
    payload={name:field==="第几天开始"?"sys.plan.start_day":"sys.plan.end_day",value:value==null?0:value};
  }
  const backup=p[field];
  p[field]=value;                       /* Update local page first, roll back if platform write fails */
  const label=p.任务||"(Untitled)";
  if(CRED_MISSING||!p.id){
    setImportStatus(CRED_MISSING?"Credentials not loaded — changes stay on this page (nothing is written)":"Changed here only (row not saved)",true);
    renderPlanTable();return;
  }
  try{
    await apiPost(CONF.editPath,{appName:CONF.app,tableName:CONF.planTable,
      record:{id:p.id,payloadFieldList:[payload]}});
    syncPlansBackend();
    renderPlanTable();
    setImportStatus('Saved "'+label+'"');
  }catch(err){
    p[field]=backup;
    setImportStatus("Save failed: "+err.message,true);
    renderPlanTable();
  }
}

function renderPlanTable(){
  const box=document.getElementById("planRows");box.innerHTML="";
  const items=pendingPlanItems();

  /* Checked set keeps only persisted rows under current milestone that are still visible */
  const visibleKeys=new Set(items.filter(it=>it.p.id&&planGroupName(it.p)===currentMileGroup).map(it=>planKey(it.p)));
  for(const k of checkedPlans)if(!visibleKeys.has(k))checkedPlans.delete(k);

  if(!allPlans.length){
    const d=document.createElement("div");d.className="pt-empty";
    d.textContent="No plans yet — add plans on the project plan page, then come back to import.";
    box.appendChild(d);updateImportSummary(items.length);return;
  }
  if(!items.length){
    const d=document.createElement("div");d.className="pt-empty";
    d.textContent="All plans are already in task progress — nothing left to import. Add more on the project plan page.";
    box.appendChild(d);updateImportSummary(items.length);return;
  }

  /* Timeline header: lay out 1..N by day, column width matches Gantt bar (28px/day) */
  const days=planTrackDays();
  const table=document.getElementById("planTable");
  if(table)table.style.setProperty("--days",days);
  const trackHead=document.getElementById("planTrackHead");
  if(trackHead){trackHead.textContent="";for(let d=1;d<=days;d++){
    const c=document.createElement("span");c.className="pt-daycell";c.textContent=String(d);trackHead.appendChild(c);
  }}

  const groups=groupPlans(items);
  /* Single-select semantics: selected item must exist; clear if invalid after project switch */
  if(currentMileGroup&&!groups.has(currentMileGroup)){currentMileGroup="";checkedPlans.clear()}

  let planSeq=0;   /* Table # sequential number, independent of allPlans array index */
  groups.forEach((list,mile)=>{
    const expanded=expandedMiles.has(mile);      /* Collapsed by default */
    const selected=mile===currentMileGroup;
    const ids=list.filter(it=>it.p.id).map(it=>planKey(it.p));

    const group=document.createElement("div");
    group.className="pt-group";group.dataset.mile=mile;

    const head=document.createElement("div");
    head.className="pg-head"+(selected?" selected":"")+(expanded?"":" collapsed");

    /* Radio button: select this milestone (unique) */
    const cbWrap=document.createElement("div");cbWrap.className="pt-cb";
    const radio=document.createElement("input");radio.type="radio";radio.name="mileGroup";
    radio.checked=selected;radio.disabled=!ids.length;
    radio.title=ids.length?("Select this milestone to select all of its "+ids.length+" plans"):"This milestone has no importable plans";
    radio.addEventListener("click",ev=>{
      ev.stopPropagation();
      if(!selectMileGroup(mile,ids))return;
      renderPlanTable();
    });
    cbWrap.appendChild(radio);

    const toggle=document.createElement("button");
    toggle.type="button";toggle.className="pg-toggle";
    toggle.setAttribute("aria-expanded",String(expanded));
    toggle.title=expanded?"Collapse milestone":"Expand milestone";
    const caret=document.createElement("span");caret.className="pg-caret";caret.textContent="▼";
    const name=document.createElement("span");name.className="pg-name";name.textContent=mile;name.title=mile;
    const count=document.createElement("span");count.className="pg-count";
    function updateCount(){
      const picked=selected?checkedPlans.size:0;
      count.textContent=list.length+" items"+(picked?(" · "+picked+" chosen"):"");
    }
    updateCount();

    /* Count follows milestone name to avoid falling into an empty middle column */
    toggle.appendChild(caret);toggle.appendChild(name);toggle.appendChild(count);

    head.appendChild(cbWrap);head.appendChild(toggle);

    /* Click group header: unselected -> select and expand; selected -> toggle collapse/expand */
    head.addEventListener("click",ev=>{
      if(ev.target.closest("input"))return;
      if(selectMileGroup(mile,ids)){renderPlanTable();return}
      if(expandedMiles.has(mile))expandedMiles.delete(mile);else expandedMiles.add(mile);
      renderPlanTable();
    });

    group.appendChild(head);

    if(expanded){
      list.forEach(({p,idx})=>{
        const key=planKey(p);
        const row=document.createElement("div");row.className="pt-row";row.dataset.key=key;

        /* Checkbox column */
        const cbWrap2=document.createElement("div");cbWrap2.className="pt-cb";
        const cb=document.createElement("input");cb.type="checkbox";cb.checked=selected&&checkedPlans.has(key);
        cb.disabled=!p.id||!selected;
        cb.title=!selected?"Pick a milestone first (its plans are selected by default)":(p.id?"Checked items are imported; uncheck to skip":"This plan row has no record ID and cannot be imported");
        cb.addEventListener("click",ev=>{
          ev.stopPropagation();
          if(cb.checked)checkedPlans.add(key);else checkedPlans.delete(key);
          updateCount();
          updateImportSummary(items.length);
        });
        cbWrap2.appendChild(cb);

        /* # index */
        planSeq++;
        const idxCell=document.createElement("div");idxCell.className="pt-idx";idxCell.textContent=String(planSeq);

        /* Task, role, estimate points are read-only text; only checkbox import allowed */
        const task=document.createElement("div");task.className="pt-ro ci-task";
        task.textContent=p.任务||"(Untitled)";task.title=p.任务||"";
        const roleCell=document.createElement("div");roleCell.className="pt-ro pt-role";roleCell.textContent=p.角色||"";roleCell.title=p.角色||"";
        const pt=document.createElement("div");pt.className="pt-ro ci-pt";pt.textContent=Number(p.估点||0).toFixed(2);pt.title="Points";

        /* Timeline Gantt bar: read-only display of start/end range */
        const track=makePlanTrack(p,days,idx,row);

        row.appendChild(cbWrap2);row.appendChild(idxCell);
        row.appendChild(task);row.appendChild(roleCell);
        row.appendChild(pt);row.appendChild(track);
        group.appendChild(row);
      });
    }
    box.appendChild(group);
  });
  updateImportSummary(items.length);
}

/* Top: clear selection ("select all in group" merged into single-select milestone, no longer provided separately) */
document.getElementById("planClearSel").addEventListener("click",()=>{
  checkedPlans.clear();renderPlanTable();
});

function updateImportSummary(pendingCount){
  const panel=document.getElementById("importSummary");
  if(panel){
    const pick=currentMileGroup
      ? (' · Milestone "'+currentMileGroup+'" selected '+checkedPlans.size)
      : " · No milestone picked";
    panel.textContent=pendingCount+" pending · "+(allPlans.length-pendingCount)+" in progress"+pick;
  }
  const btn=document.getElementById("importConfirm");
  if(btn){
    btn.textContent=checkedPlans.size?("Import to task progress ("+checkedPlans.size+")"):"Import to task progress";
    btn.disabled=!checkedPlans.size;
  }
  const clearBtn=document.getElementById("planClearSel");
  if(clearBtn)clearBtn.disabled=!checkedPlans.size;
}
/* Open standalone page: lazy-load project plan */
async function openImport(){
  if(!currentProject){setStatus("Select a signed project first",true);return}
  const sd=document.getElementById("startDate");
  if(!sd.value){const n=new Date();sd.value=n.getFullYear()+"-"+pad(n.getMonth()+1)+"-"+pad(n.getDate())}
  document.getElementById("importPage").classList.remove("hidden");
  const proj=DATA.projects.find(p=>p.id===currentProject)||{};
  document.getElementById("importProj").textContent=(proj.name||"")+" ("+currentProject+")"+(proj.unit?" · "+proj.unit:"");
  setImportStatus("");
  checkedPlans.clear();
  if(!plansLoaded){
    document.getElementById("planRows").innerHTML='<div class="pt-empty">Loading project plan…</div>';
    setImportStatus("First visit loads all plans for this project (about 1–2 s)");
    const ok=await ensurePlans();
    if(!ok)return;
    setImportStatus("");
  }
  allPlans=DATA.plans.filter(p=>p.project_id===currentProject);
  /* Expand all milestone groups by default so all plans are visible when dialog opens */
  expandedMiles.clear();
  pendingPlanItems().forEach(it=>expandedMiles.add(planGroupName(it.p)));
  renderPlanTable();
}
function closeImport(){
  document.getElementById("importPage").classList.add("hidden");
  render();   /* Show possibly added task progress when returning to Gantt */
}

/* Sync current project's plan; after switching project read from service. */
function syncPlansBackend(){
  DATA.plans=allPlans.filter(p=>p.id).map(p=>({
    id:p.id,project_id:p.project_id,里程碑:p.里程碑,任务:p.任务,
    估点:p.估点,角色:p.角色,第几天开始:p.第几天开始,第几天结束:p.第几天结束,状态:p.状态
  }));
}

/* ================= Batch import plan =================
   File never goes through any backend: parsed into rows in browser → validated → record/add one by one to "Project Plan" table.
   CSV exported from Excel is often GBK; when UTF-8 decoding produces replacement chars, fall back and decode as GBK again. */
const BATCH_ALIAS={
  "里程碑":["里程碑","milestone","模块","系统模块","阶段"],
  "角色":["角色","role"],
  "任务":["任务","task","任务名","任务名称","需求","工作项"],
  "估点":["估点","point","点位","点数","storypoint","故事点"],
  "第几天开始":["第几天开始","开始天","开始天数","起始天","开始","startday","daystart","start"],
  "第几天结束":["第几天结束","结束天","结束天数","截止天","结束","endday","dayend","end"]
};
let batchRows=[];

function normHead(s){return String(s||"").replace(/[\s\u3000]/g,"").toLowerCase()}
function batchSetStatus(text,isErr){
  const el=document.getElementById("importStatus");
  if(el){el.textContent=text||"";el.className="status"+(isErr?" err":"")}
}
function batchSyncButton(){
  const btn=document.getElementById("batchWrite");
  const ok=batchRows.filter(r=>!r.why.length).length;
  btn.textContent=ok?("Write "+ok+" rows"):"Write 0 rows";
  btn.disabled=!ok;
}

/* Delimiter: most frequent tab / comma / semicolon in first line; fall back to comma if none */
function batchDelim(line){
  const cands=[["\t",(line.match(/\t/g)||[]).length],
               [",",(line.match(/,/g)||[]).length],
               [";",(line.match(/;/g)||[]).length]];
  cands.sort((a,b)=>b[1]-a[1]);
  return cands[0][1]>0?cands[0][0]:",";
}
/* Parse CSV/TSV: support double-quote wrapping, commas and newlines inside fields, "" escaping */
function batchParseDelimited(text){
  const clean=String(text||"").replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n");
  if(!clean.trim())return [];
  const d=batchDelim(clean.split("\n")[0]||"");
  const out=[];let row=[],field="",inQuote=false;
  for(let i=0;i<clean.length;i++){
    const c=clean[i];
    if(inQuote){
      if(c==='"'){if(clean[i+1]==='"'){field+='"';i++}else inQuote=false}
      else field+=c;
    }else if(c==='"')inQuote=true;
    else if(c===d){row.push(field);field=""}
    else if(c==="\n"){row.push(field);out.push(row);row=[];field=""}
    else field+=c;
  }
  if(field!==""||row.length){row.push(field);out.push(row)}
  return out.filter(r=>r.some(c=>String(c==null?"":c).trim()!==""));
}
/* Header detection: any alias match recognizes a column; without a "Task" column use fixed order (milestone,task,estimate points,start,end) */
function batchHeaderMap(cells){
  const map={};
  cells.forEach((cell,i)=>{
    const key=normHead(cell);
    for(const col in BATCH_ALIAS){
      if(map[col]!=null)continue;
      if(BATCH_ALIAS[col].some(a=>normHead(a)===key)){map[col]=i;break}
    }
  });
  return map;
}
function batchJsonRows(list){
  return list.map(o=>{
    const pick=(...names)=>{
      for(const n of names){
        for(const k in o){
          if(normHead(k)===normHead(n))return String(o[k]==null?"":o[k]).trim();
        }
      }
      return "";
    };
    return {里程碑:pick("里程碑","milestone"),任务:pick("任务","task","任务名"),角色:pick("角色","role"),
      估点:pick("估点","point","点位"),第几天开始:pick("第几天开始","开始","startDay","start"),
      第几天结束:pick("第几天结束","结束","endDay","end")};
  });
}
/* Validate: task required, estimate points non-negative number, days integer >= 1 (may be empty), end not earlier than start */
function batchValidate(raw){
  return raw.map(r=>{
    const why=[];
    const task=String(r.任务||"").trim();
    if(!task)why.push("Task is empty");
    const pointRaw=String(r.估点==null?"":r.估点).replace(/[^\d.\-]/g,"");
    let point=pointRaw===""?0:Number(pointRaw);
    if(!isFinite(point)||point<0){why.push("Points is not a non-negative number");point=0}
    const dayCell=(v,label)=>{
      const s=String(v==null?"":v).trim();
      if(s==="")return null;
      const digits=s.replace(/[^\d]/g,"");
      if(digits==="")return null;           /* Text without digits like "Unscheduled" is treated as empty */
      const n=Math.round(Number(digits));
      if(!isFinite(n)||n<1){why.push(label+" must be an integer ≥ 1, or blank");return null}
      return n;
    };
    const a=dayCell(r.第几天开始,"Start day"),b=dayCell(r.第几天结束,"End day");
    if(a!=null&&b!=null&&b<a)why.push("End day is earlier than start");
    return {里程碑:String(r.里程碑||"").trim(),任务:task,角色:String(r.角色||"").trim(),估点:Number(point.toFixed(2)),
      第几天开始:a,第几天结束:b,why};
  });
}

function batchRender(){
  const box=document.getElementById("batchPreview");box.innerHTML="";
  if(!batchRows.length){
    const d=document.createElement("div");d.className="bp-empty";
    d.textContent="Drop or choose a CSV / TSV / JSON file to preview and validate";
    box.appendChild(d);
  }else{
    const head=document.createElement("div");head.className="bp-head";
    ["#","Milestone","Task","Role","Points","Start","End"].forEach(t=>{
      const c=document.createElement("div");c.textContent=t;if(t==="Points")c.className="num";
      head.appendChild(c);
    });
    box.appendChild(head);
    batchRows.forEach((r,i)=>{
      const row=document.createElement("div");
      row.className="bp-row"+(r.why.length?" bad":"");
      const cell=(text,cls)=>{const d=document.createElement("div");d.textContent=text;if(cls)d.className=cls;if(cls==="idx")d.setAttribute("translate","no");d.title=text;return d};
      row.appendChild(cell(String(i+1),"idx"));
      row.appendChild(cell(r.里程碑||"—"));
      row.appendChild(cell(r.任务||"(empty)"));
      row.appendChild(cell(r.角色||"—"));
      row.appendChild(cell(Number(r.估点||0).toFixed(2),"num"));
      row.appendChild(cell(r.第几天开始==null?"Unscheduled":"Day "+r.第几天开始));
      row.appendChild(cell(r.第几天结束==null?"Unscheduled":"Day "+r.第几天结束));
      if(r.why.length){
        const w=document.createElement("div");w.className="why";w.textContent="Skipped:";
        r.why.forEach((why,i)=>{w.appendChild(document.createTextNode((i?" · ":" ")+why))});
        row.appendChild(w);
      }
      box.appendChild(row);
    });
  }
  const ok=batchRows.filter(r=>!r.why.length).length;
  document.getElementById("batchSummary").textContent=batchRows.length
    ? (batchRows.length+" rows · "+ok+" writeable"+(batchRows.length-ok?(" · "+(batchRows.length-ok)+" skipped"):""))
    : "";
  batchSyncButton();
}

function batchAcceptText(text,name,asJson){
  let raw=[];
  try{
    if(asJson||/\.json$/i.test(name)){
      const parsed=JSON.parse(text);
      const list=Array.isArray(parsed)?parsed:(Array.isArray(parsed&&parsed.rows)?parsed.rows:
        (Array.isArray(parsed&&parsed.data)?parsed.data:[]));
      if(!list.length)throw new Error("JSON has no array data (supports [{milestone, task, ...}] or {rows: [...]})");
      raw=batchJsonRows(list);
    }else{
      const matrix=batchParseDelimited(text);
      if(!matrix.length)throw new Error("File is empty or has no parseable table");
      const map=batchHeaderMap(matrix[0]);
      const hasHeader=map["任务"]!=null;
      const body=hasHeader?matrix.slice(1):matrix;
      const idx=hasHeader?map:{"里程碑":0,"任务":1,"估点":2,"第几天开始":3,"第几天结束":4};
      raw=body.map(cells=>{
        const pick=col=>{const i=idx[col];return i==null?"":String(cells[i]==null?"":cells[i]).trim()};
        return {"里程碑":pick("里程碑"),"任务":pick("任务"),"角色":pick("角色"),"估点":pick("估点"),
          "第几天开始":pick("第几天开始"),"第几天结束":pick("第几天结束")};
      });
    }
  }catch(err){
    batchRows=[];batchRender();
    document.getElementById("batchSummary").textContent="Parse failed: "+err.message;
    return;
  }
  batchRows=batchValidate(raw);
  batchRender();
  document.getElementById("batchFileName").textContent=name+" ("+batchRows.length+" rows)";
}

/* Prefer UTF-8; if replacement chars appear, re-decode as GBK (common encoding for Chinese CSV from Excel) */
function batchReadFile(file){
  const reader=new FileReader();
  reader.onload=()=>{
    const buf=reader.result;
    let text=new TextDecoder("utf-8").decode(buf);
    if(/\uFFFD/.test(text)){
      try{text=new TextDecoder("gbk").decode(buf)}catch(e){/* Keep utf-8 result when browser does not support gbk */}
    }
    batchAcceptText(text,file.name,/\.json$/i.test(file.name));
  };
  reader.onerror=()=>{document.getElementById("batchSummary").textContent="Failed to read file"};
  reader.readAsArrayBuffer(file);
}

function openBatchImport(){
  if(!currentProject){setStatus("Select a signed project first",true);return}
  batchRows=[];
  document.getElementById("batchFile").value="";
  document.getElementById("batchFileName").textContent="No file selected (you can also drop one here)";
  batchRender();
  document.getElementById("batchOverlay").classList.remove("hidden");
  batchSetStatus("");
}
function closeBatchImport(){document.getElementById("batchOverlay").classList.add("hidden")}

document.getElementById("batchPick").addEventListener("click",()=>document.getElementById("batchFile").click());
document.getElementById("batchFile").addEventListener("change",ev=>{
  const f=ev.target.files&&ev.target.files[0];if(f)batchReadFile(f);
});
document.getElementById("batchCancel").addEventListener("click",closeBatchImport);
document.getElementById("batchOverlay").addEventListener("click",ev=>{
  if(ev.target.id==="batchOverlay")closeBatchImport();
});
/* Drag-and-drop upload */
(function(){
  const drop=document.getElementById("batchDrop");
  ["dragenter","dragover"].forEach(t=>drop.addEventListener(t,ev=>{ev.preventDefault();drop.classList.add("drag")}));
  ["dragleave","drop"].forEach(t=>drop.addEventListener(t,ev=>{ev.preventDefault();drop.classList.remove("drag")}));
  drop.addEventListener("drop",ev=>{
    const f=ev.dataTransfer&&ev.dataTransfer.files&&ev.dataTransfer.files[0];
    if(f)batchReadFile(f);
  });
})();
/* Template: CSV with BOM so Excel opens it without garbled characters */
document.getElementById("batchTpl").addEventListener("click",()=>{
  const content="\uFEFF里程碑,任务,角色,估点,第几天开始,第几天结束\n示例里程碑,示例任务,,3,1,2\n";
  const blob=new Blob([content],{type:"text/csv;charset=utf-8"});
  const a=document.createElement("a");
  a.href=URL.createObjectURL(blob);a.download="project-plan-template.csv";
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
});

/* Write: serial record/add, report progress one by one */
document.getElementById("batchWrite").addEventListener("click",async()=>{
  const picked=batchRows.filter(r=>!r.why.length);
  if(!picked.length)return;
  if(CRED_MISSING){batchSetStatus("Credentials not loaded — cannot write to the platform",true);return}
  const btn=document.getElementById("batchWrite");btn.disabled=true;
  let ok=0;const failed=[];
  for(let i=0;i<picked.length;i++){
    const r=picked[i];
    batchSetStatus("Writing "+(i+1)+"/"+picked.length+": "+r.任务);
    try{
      /* Omit empty fields: value:null in payload makes gateway return 500 */
      const fields=[
        {name:F_PLAN.project_id||"sys.plan.project_id",value:textVal(currentProject)},
        {name:F_PLAN.task||"sys.plan.task",value:textVal(r.任务)},
        {name:F_PLAN.point||"sys.plan.points",value:Number(r.估点||0)},
        {name:F_PLAN.status||"sys.plan.status",value:"未下发"}
      ];
      if(r.里程碑)fields.push({name:F_PLAN.milestone||"sys.plan.milestone",value:textVal(r.里程碑)});
      if(r.角色)fields.push({name:F_PLAN.role||"sys.plan.role",value:textVal(r.角色)});
      if(r.第几天开始!=null)fields.push({name:F_PLAN.day_start||"sys.plan.start_day",value:r.第几天开始});
      if(r.第几天结束!=null)fields.push({name:F_PLAN.day_end||"sys.plan.end_day",value:r.第几天结束});
      const res=await apiPost(CONF.addPath,{appName:CONF.app,tableName:CONF.planTable,
        record:{payloadFieldList:fields}});
      const id=(typeof res==="string")?res:(res&&(res.recordId||res.id||(res.data&&(typeof res.data==="string"?res.data:res.data.recordId)))||"");
      allPlans.push({id,_key:"b"+Date.now()+Math.random().toString(36).slice(2,6),project_id:currentProject,
        里程碑:r.里程碑,任务:r.任务,估点:r.估点,第几天开始:r.第几天开始,第几天结束:r.第几天结束,状态:"未下发"});
      ok++;
    }catch(err){failed.push(r.任务+": "+err.message)}
  }
  btn.disabled=false;
  syncPlansBackend();
  renderPlanTable();
  const msg=failed.length?("Import finished: "+ok+" succeeded, "+failed.length+" failed"):("Import finished: "+ok+" written");
  batchSetStatus(msg,!!failed.length);
  setImportStatus(msg,!!failed.length);
  if(!failed.length){
    /* All succeeded: close dialog and return to list; on failure stay in dialog to inspect reason */
    setTimeout(()=>{if(!failed.length)closeBatchImport()},900);
    batchRows=[];batchRender();
  }
});

/* ---- Shared edit box for edit / add ---- */
let planEditingIndex=-1;
function openPlanEditor(idx,isNew){
  planEditingIndex=idx;
  const p=allPlans[idx];if(!p)return;
  document.getElementById("planEditTitle").textContent=isNew?"New plan":"Edit plan";
  const saveBtn=document.getElementById("planEditSave");
  saveBtn.textContent=isNew?"Create":"Save";
  saveBtn.disabled=false;
  document.getElementById("pMile").value=p.里程碑||"";
  document.getElementById("pTask").value=p.任务||"";
  document.getElementById("pRole").value=p.角色||"";
  document.getElementById("pPoint").value=Number(p.估点||0).toFixed(2);
  const a=planDayOf(p.第几天开始),b=planDayOf(p.第几天结束);
  document.getElementById("pDayStart").value=a==null?"":a;
  document.getElementById("pDayEnd").value=b==null?"":b;
  document.getElementById("planEditOverlay").classList.remove("hidden");
  document.getElementById("pTask").focus();
}
function closePlanEditor(){document.getElementById("planEditOverlay").classList.add("hidden");planEditingIndex=-1}

/* Cancel during add: drop this unsaved temp row, do not leave it in the list */
function cancelPlanEdit(){
  const p=allPlans[planEditingIndex];
  if(p&&!p.id){allPlans.splice(planEditingIndex,1);renderPlanTable()}
  closePlanEditor();
}
document.getElementById("planEditCancel").addEventListener("click",cancelPlanEdit);
document.getElementById("planEditOverlay").addEventListener("click",ev=>{
  if(ev.target.id==="planEditOverlay")cancelPlanEdit();
});
document.addEventListener("keydown",ev=>{
  if(ev.key!=="Escape")return;
  const dateOv=document.getElementById("importDateOverlay");
  if(dateOv&&!dateOv.classList.contains("hidden")){ev.preventDefault();closeImportDate();return}
  const ov=document.getElementById("planEditOverlay");
  if(!ov.classList.contains("hidden"))cancelPlanEdit();
});

document.getElementById("planEditSave").addEventListener("click",async()=>{
  const p=allPlans[planEditingIndex];if(!p)return;
  const mile=document.getElementById("pMile").value.trim();
  const task=document.getElementById("pTask").value.trim();
  const role=document.getElementById("pRole").value.trim();
  const point=Number(document.getElementById("pPoint").value||0);
  const ds=document.getElementById("pDayStart").value.trim();
  const de=document.getElementById("pDayEnd").value.trim();
  if(!task){setImportStatus("Task name is required",true);return}
  if(!isFinite(point)||point<0){setImportStatus("Points must be a non-negative number",true);return}
  const dayA=ds===""?null:Math.round(Number(ds));
  const dayB=de===""?null:Math.round(Number(de));
  if(ds!==""&&(!isFinite(dayA)||dayA<1)){setImportStatus("Start day must be an integer ≥ 1, or blank",true);return}
  if(de!==""&&(!isFinite(dayB)||dayB<1)){setImportStatus("End day must be an integer ≥ 1, or blank",true);return}
  if(dayA!=null&&dayB!=null&&dayB<dayA){setImportStatus("End day cannot be earlier than start day",true);return}

  const before={里程碑:p.里程碑,任务:p.任务,角色:p.角色,估点:p.估点,第几天开始:p.第几天开始,第几天结束:p.第几天结束};
  p.里程碑=mile;p.任务=task;p.角色=role;p.估点=Number(point.toFixed(2));
  p.第几天开始=dayA;p.第几天结束=dayB;

  if(CRED_MISSING){
    setImportStatus("Credentials not loaded — changes stay on this page (nothing is written)",true);
    closePlanEditor();renderPlanTable();return;
  }
  const btn=document.getElementById("planEditSave");btn.disabled=true;
  const isNew=!p.id;
  try{
    /* Gateway tested: value:null in payload returns 500 (network unstable, please retry later).
      Leave "day N" blank to omit the field, keeping platform original value/empty. */
    const dayFields=[];
    if(dayA!=null)dayFields.push({name:"sys.plan.start_day",value:dayA});
    if(dayB!=null)dayFields.push({name:"sys.plan.end_day",value:dayB});
    const base6=[
      {name:"sys.plan.project_id",value:textVal(currentProject)},
      {name:"sys.plan.milestone",value:textVal(mile)},
      {name:"sys.plan.task",value:textVal(task)},
      {name:"sys.plan.points",value:Number(point.toFixed(2))}
    ];
    if(role)base6.push({name:F_PLAN.role||"sys.plan.role",value:textVal(role)});
    if(isNew){
      const res=await apiPost(CONF.addPath,{appName:CONF.app,tableName:CONF.planTable,
        record:{payloadFieldList:base6.concat(dayFields,[{name:F_PLAN.status||"sys.plan.status",value:"未下发"}])}});
      const id=(typeof res==="string")?res:(res&&(res.recordId||res.id||(res.data&&(typeof res.data==="string"?res.data:res.data.recordId)))||"");
      p.id=id;p.状态="未下发";
      setImportStatus('Added "'+task+'"'+(id?(" (record ID: "+id):""));
    }else{
      /* Only submit fields that actually changed; clearing "day N" sends 0 meaning unscheduled (not null) */
      const diff=[];
      if(before.里程碑!==mile)diff.push({name:"sys.plan.milestone",value:textVal(mile)});
      if(before.任务!==task)diff.push({name:"sys.plan.task",value:textVal(task)});
      if(String(before.角色||"")!==role)diff.push({name:F_PLAN.role||"sys.plan.role",value:textVal(role)});
      if(Number(before.估点||0)!==Number(point.toFixed(2)))diff.push({name:"sys.plan.points",value:Number(point.toFixed(2))});
      const oldA=planDayOf(before.第几天开始),oldB=planDayOf(before.第几天结束);
      if(oldA!==dayA)diff.push({name:"sys.plan.start_day",value:dayA==null?0:dayA});
      if(oldB!==dayB)diff.push({name:"sys.plan.end_day",value:dayB==null?0:dayB});
      if(!diff.length){setImportStatus("Unchanged");btn.disabled=false;closePlanEditor();return}
      await apiPost(CONF.editPath,{appName:CONF.app,tableName:CONF.planTable,
        record:{id:p.id,payloadFieldList:diff}});
      setImportStatus('Saved "'+task+'"');
    }
    syncPlansBackend();
    btn.disabled=false;
    closePlanEditor();
    renderPlanTable();
  }catch(err){
    btn.disabled=false;
    setImportStatus((isNew?"Add":"Save")+" failed: "+err.message,true);
  }
});

/* ---- Gantt milestone group "+ Add": expand inline card below add row for consecutive adds ---- */
let addTaskMile="";
let addTaskOpen=false;
let addTaskCardEl=null;
function setAddTaskStatus(text,isErr){
  const el=document.getElementById("addTaskStatus");
  if(!el)return;
  el.textContent=text||"";el.className="status"+(isErr?" err":"");
}
function resetAddTaskForm(){
  ["aTask","aRole","aPoint","aStart","aEnd"].forEach(function(id){
    const el=document.getElementById(id);
    if(el)el.value="";
  });
}
function mountAddTaskCard(){
  if(!addTaskOpen)return;
  if(!addTaskCardEl)addTaskCardEl=document.getElementById("addTaskCard");
  if(!addTaskCardEl)return;
  const box=document.getElementById("gantt-rows");
  if(!box)return;
  const addRows=box.querySelectorAll(".add-row");
  let target=null;
  for(let i=0;i<addRows.length;i++){
    if((addRows[i].dataset.mile||"")===addTaskMile){target=addRows[i];break}
  }
  if(!target){closeAddTask();return}
  if(addTaskCardEl.parentNode!==box||addTaskCardEl.previousElementSibling!==target){
    box.insertBefore(addTaskCardEl,target.nextSibling);
  }
  addTaskCardEl.classList.remove("hidden");
}
function openAddTask(mile){
  if(!addTaskCardEl)addTaskCardEl=document.getElementById("addTaskCard");
  if(addTaskOpen&&addTaskMile===mile){
    mountAddTaskCard();
    const cur=document.getElementById("aTask");
    if(cur)try{cur.focus()}catch(e){}
    return;
  }
  addTaskMile=mile;
  addTaskOpen=true;
  const mileEl=document.getElementById("addTaskMile");
  if(mileEl)mileEl.textContent=mile?"· "+mile:"";
  resetAddTaskForm();
  setAddTaskStatus("");
  mountAddTaskCard();
  const input=document.getElementById("aTask");
  if(input)try{input.focus()}catch(e){}
}
function closeAddTask(){
  addTaskOpen=false;addTaskMile="";
  setAddTaskStatus("");
  if(!addTaskCardEl)addTaskCardEl=document.getElementById("addTaskCard");
  if(addTaskCardEl){
    addTaskCardEl.classList.add("hidden");
    /* After collapse move back to body hidden, keep element findable by getElementById for re-expansion */
    if(addTaskCardEl.parentNode!==document.body)document.body.appendChild(addTaskCardEl);
  }
}
document.getElementById("addTaskCancel").addEventListener("click",closeAddTask);
document.getElementById("aTask").addEventListener("keydown",ev=>{
  if(ev.key==="Enter"){ev.preventDefault();document.getElementById("addTaskSave").click()}
});
document.getElementById("addTaskSave").addEventListener("click",async()=>{
  if(!addTaskOpen||!addTaskMile)return;
  const task=document.getElementById("aTask").value.trim();
  const role=document.getElementById("aRole").value.trim();
  const point=Number(document.getElementById("aPoint").value||0);
  const sv=document.getElementById("aStart").value,ev=document.getElementById("aEnd").value;
  if(!task){setAddTaskStatus("Task name is required",true);return}
  if(!isFinite(point)||point<0){setAddTaskStatus("Points must be a non-negative number",true);return}
  if(sv&&ev&&parseDay(ev)<parseDay(sv)){setAddTaskStatus("End date cannot be earlier than start date",true);return}
  if(CRED_MISSING){setAddTaskStatus("Credentials not loaded — cannot write to the platform",true);return}
  const btn=document.getElementById("addTaskSave");btn.disabled=true;
  setAddTaskStatus("Saving…");
  try{
    /* add API DateTime only accepts "YYYY-MM-DD HH:mm:ss" string (number returns 500); omit when blank */
    const fields=[
      {name:F_PID,value:textVal(currentProject)},
      {name:fTask("milestone","sys.task.milestone"),value:textVal(addTaskMile)},
      {name:fTask("task","sys.task.task"),value:textVal(task)},
      {name:fTask("point","sys.task.points"),value:Number(point.toFixed(2))}
    ];
    if(role)fields.push({name:fTask("role","sys.task.role"),value:textVal(role)});
    if(sv)fields.push({name:fTask("start","sys.task.created"),value:sv+" 00:00:00"});
    if(ev)fields.push({name:fTask("end","sys.task.end"),value:ev+" 00:00:00"});
    const res=await apiPost(CONF.addPath,{appName:CONF.app,tableName:CONF.taskTable,record:{payloadFieldList:fields}});
    const id=(typeof res==="string")?res:(res&&(res.recordId||res.id||(res.data&&(typeof res.data==="string"?res.data:res.data.recordId)))||"");
    const doneMile=addTaskMile;
    const added={id:id,project_id:currentProject,里程碑:doneMile,任务状态:STATUSES[0],任务:task,角色:role,
      估点:Number(point.toFixed(2)),负责人:"",负责人ID:"",头像:"",风险:"normal",start:sv||"",end:ev||""};
    /* Insert after the last row of this milestone to avoid duplicate groups at list bottom */
    let at=rows.length;
    for(let k=rows.length-1;k>=0;k--){
      if((rows[k].里程碑||"No milestone")===doneMile){at=k+1;break}
    }
    rows.splice(at,0,added);
    markClean(added);
    btn.disabled=false;
    resetAddTaskForm();
    render();
    setAddTaskStatus('Added "'+task+'" — you can keep adding');
    const nextInput=document.getElementById("aTask");
    if(nextInput)try{nextInput.focus()}catch(e){}
    setStatus('Added "'+task+'" to "'+doneMile+'"');
  }catch(err){
    btn.disabled=false;
    setAddTaskStatus("Add failed: "+err.message,true);
  }
});

/* ---- Delete: really delete record, restate then confirm ---- */
async function removePlan(idx){
  const p=allPlans[idx];if(!p)return;
  const label=(p.里程碑?p.里程碑+" / ":"")+(p.任务||"(Untitled)");
  if(!p.id){allPlans.splice(idx,1);renderPlanTable();setImportStatus('Removed unsaved item "'+label+'"');return}
  if(CRED_MISSING){setImportStatus("Credentials not loaded — cannot delete platform records",true);return}
  if(!confirm('Delete "'+label+'"? This cannot be undone.'))return;
  try{
    await apiPost(CONF.removePath,{appName:CONF.app,tableName:CONF.planTable,record:{id:p.id}});
    checkedPlans.delete(planKey(p));
    allPlans.splice(idx,1);
    syncPlansBackend();
    renderPlanTable();
    setImportStatus('Deleted "'+label+'"');
  }catch(err){
    setImportStatus("Delete failed: "+err.message,true);
  }
}

/* ---- Import checks: confirm dialog first, pick date for day 1 before writing task progress ---- */
function openImportDate(){
  if(CRED_MISSING){setImportStatus("Credentials not loaded — cannot write",true);return}
  if(!checkedPlans.size){setImportStatus("No importable plans selected",true);return}
  const sd=document.getElementById("startDate");
  if(!sd.value){const n=new Date();sd.value=n.getFullYear()+"-"+pad(n.getMonth()+1)+"-"+pad(n.getDate())}
  document.getElementById("importDateOverlay").classList.remove("hidden");
  sd.focus();
}
function closeImportDate(){document.getElementById("importDateOverlay").classList.add("hidden")}

/* ---------- Auto-assign owner on import plan ----------
   From "Organization Members" table filter by delivery unit + role, take first member and write to S.Owner;
   after creation loadProject re-reads and platform-returned User field prevails. */
let membersCache=null;
let membersState="idle";   /* idle | loading | ready | error */
async function fetchMembers(){
  if(membersCache)return membersCache;
  const names=[MF.member_id,MF.unit_id,MF.unit,MF.role,MF.member].filter(Boolean);
  if(!MEM.table_name||!names.length)return [];
  const raw=await readRows(MEM.app_name||CONF.app,MEM.table_name,names,MEM.page_size||200);
  membersCache=raw.map(r=>{
    const u=fieldValue(r,MF.member);
    const first=Array.isArray(u)?(u[0]||{}):{};
    return {
      userId:first.id||"",
      name:first.name||first.en_name||first.text||fieldText(r,MF.member),
      avatar:first.avatar_url||"",
      unitId:fieldText(r,MF.unit_id),
      unit:fieldText(r,MF.unit),
      role:fieldText(r,MF.role)
    };
  });
  return membersCache;
}
function ensureBoardMembers(){
  if(membersState!=="idle")return;
  membersState="loading";
  const refresh=()=>{
    if(view!=="board"||!currentProject)return;
    const detail=document.getElementById("detailView");
    if(detail&&detail.classList&&detail.classList.contains("hidden"))return;
    renderBoard();
  };
  fetchMembers().then(()=>{membersState="ready";refresh()})
    .catch(()=>{membersState="error";refresh()});
}
function pickMember(members,role,unitId,unitName){
  const unitOk=m=>(unitId&&m.unitId===unitId)||(!m.unitId&&unitName&&m.unit===unitName);
  return members.find(m=>(!role||m.role===role)&&unitOk(m))||null;
}
document.getElementById("importConfirm").addEventListener("click",openImportDate);
document.getElementById("importDateCancel").addEventListener("click",closeImportDate);
document.getElementById("importDateOverlay").addEventListener("click",ev=>{
  if(ev.target.id==="importDateOverlay")closeImportDate();
});
document.getElementById("startDate").addEventListener("keydown",ev=>{
  if(ev.key==="Enter"){ev.preventDefault();document.getElementById("importGo").click()}
});

document.getElementById("importGo").addEventListener("click",async()=>{
  if(CRED_MISSING){setImportStatus("Credentials not loaded — cannot write",true);return}
  const startVal=document.getElementById("startDate").value;
  const base=parseDay(startVal);
  if(base==null){setImportStatus("Enter the date for day 1",true);return}
  const picked=allPlans.filter(p=>checkedPlans.has(planKey(p))&&p.id&&!planIssued(p));
  if(!picked.length){setImportStatus("No importable plans selected",true);return}
  DATA.start_date=startVal;
  const btn=document.getElementById("importGo");btn.disabled=true;const btnLabel=btn.textContent;btn.textContent="Submitting…";
  setImportStatus("Importing 0/"+picked.length+"…");
  let ok=0;const failed=[],issueFailed=[];
  /* Pick owner from organization members by delivery unit+role; fetch failure does not block import, owner left empty */
  const proj=DATA.projects.find(p=>p.id===currentProject)||{};
  let members=[];
  try{members=await fetchMembers()}
  catch(me){members=[]}
  for(const p of picked){
    try{
      const fallback=startVal+" 00:00:00";
      const a=planDayOf(p.第几天开始),b=planDayOf(p.第几天结束);
      const start=a==null?fallback:fmtDay(dayOf(base,a));
      const end=b==null?fallback:fmtDay(dayOf(base,b));
      /* add API DateTime only accepts "YYYY-MM-DD HH:mm:ss" string (number returns 500) */
      const fields=[
        {name:"sys.task.project_id",value:textVal(currentProject)},
        {name:"sys.task.milestone",value:textVal(p.里程碑)},
        {name:"sys.task.task",value:textVal(p.任务)},
        {name:fTask("role","sys.task.role"),value:textVal(p.角色||"")},
        {name:"sys.task.points",value:Number(Number(p.估点||0).toFixed(2))},
        {name:"sys.task.created",value:start},
        {name:"sys.task.end",value:end}
      ];
      const member=pickMember(members,p.角色||"",proj.unit_id,proj.unit);
      if(member)fields.push({name:F_TASK.owner,value:[{id:member.userId}]});
      const res=await apiPost(CONF.addPath,{appName:CONF.app,tableName:CONF.taskTable,record:{payloadFieldList:fields}});
      const id=(typeof res==="string")?res:(res&&(res.recordId||res.id||(res.data&&(typeof res.data==="string"?res.data:res.data.recordId)))||"");
      const added={id:id,project_id:currentProject,里程碑:p.里程碑,任务状态:STATUSES[0],任务:p.任务,角色:p.角色||"",估点:Number(p.估点||0),
        负责人:member?member.name:"",负责人ID:member?member.userId:"",头像:member?member.avatar:"",风险:"normal",start:start||"",end:end||""};
      rows.push(added);
      markClean(added);
      ok++;setImportStatus("Importing "+ok+"/"+picked.length+"…");
      /* Task entered progress: write "Project Plan" status back to "issued" to avoid duplicate import */
      try{
        await apiPost(CONF.editPath,{appName:CONF.app,tableName:CONF.planTable,
          record:{id:p.id,payloadFieldList:planIssuePayload()}});
        p.状态="已下发";
      }catch(ie){issueFailed.push((p.任务||"-")+": "+ie.message)}
    }catch(err){failed.push((p.任务||"-")+": "+err.message)}
  }
  btn.disabled=false;btn.textContent=btnLabel;
  checkedPlans.clear();
  syncPlansBackend();
  if(ok){closeImportDate();closeImport()}   /* Return to task progress page after import */
  let msg=failed.length?("Import finished: "+ok+" succeeded, "+failed.length+" failed"):("Import finished: "+ok+" written");
  if(issueFailed.length)msg+="; "+issueFailed.length+" plan status write-back failed, mark them \"Issued\" on the project plan page manually";
  /* After creation re-read from task progress table: reload project, owner/avatar from platform response */
  let reloaded=true;
  if(ok){try{await loadProject(currentProject)}catch(e){reloaded=false}}
  setImportStatus(msg,!!failed.length||!!issueFailed.length);setStatus(msg,!!failed.length||!!issueFailed.length);
  if(!ok)renderPlanTable();
});

/* ---------- Auto-save: no save button, persist on change, write only truly changed fields ----------
   BASE_STATE stores each row's "field snapshot at last write"; compare field by field before writing,
   send only differing fields to record/edit to avoid overwriting others' changes with a whole-row rewrite. */
function rowSnapshot(r){
  return {
    milestone:r.里程碑||"",
    status:r.任务状态||"",
    task:r.任务||"",
    point:Number(Number(r.估点||0).toFixed(2)),
    start:r.start||"",
    end:r.end||"",
    role:r.角色||"",
    ownerId:r.负责人ID||""
  };
}
function markClean(r){if(r&&r.id)BASE_STATE.set(r.id,rowSnapshot(r))}

/* Platform field names come from semantic pack resolution; fall back to literal only if unavailable */
function fTask(key,fallback){return F_TASK[key]||fallback}

/* Return fields that truly changed vs baseline for this row; null when no baseline (e.g. added in UI, not persisted) */
function changedFields(row){
  const base=BASE_STATE.get(row.id);
  if(!base)return null;
  const cur=rowSnapshot(row);
  const out=[];
  if(cur.milestone!==base.milestone)out.push({name:fTask("milestone","sys.task.milestone"),value:textVal(cur.milestone)});
  if(cur.status!==base.status)out.push({name:fTask("status","sys.task.status"),value:cur.status||STATUSES[0]});
  if(cur.task!==base.task)out.push({name:fTask("task","sys.task.task"),value:textVal(cur.task)});
  if(cur.point!==base.point)out.push({name:fTask("point","sys.task.points"),value:cur.point});
  if(cur.role!==base.role)out.push({name:fTask("role","sys.task.role"),value:textVal(cur.role)});
  if(cur.ownerId!==base.ownerId)out.push({name:fTask("owner","sys.task.assignee"),value:cur.ownerId?[{id:cur.ownerId}]:[]});
  for(const key of ["start","end"]){
    if(cur[key]===base[key])continue;
    const value=dateVal(cur[key]);
    if(value!=null)out.push({name:F_TASK[key],value});
  }
  return out;
}

// Risk formula recalculates asynchronously; recheck only updates records of current project and version.
const RISK_RETRY=[0,450,900];
function sleep(ms){return new Promise(r=>setTimeout(r,ms))}

async function refreshRisk(row,quiet){
  const serial=loadSerial, snapshot=BASE_STATE.get(row.id);
  const stale=()=>serial!==loadSerial || snapshot!==BASE_STATE.get(row.id);
  const name=F_TASK.risk;
  if(!name)return false;
  const prev=row.风险;
  for(let i=0;i<RISK_RETRY.length;i++){
    if(RISK_RETRY[i])await sleep(RISK_RETRY[i]);
    if(stale())return false;
    let raw;
    try{
      raw=await readRows(CONF.app,CONF.taskTable,[name],200,
        [{name:F_PID,value:currentProject,operator:"eq"}],stale);
    }catch(err){
      return false;
    }
    if(stale())return false;
    const fresh=raw.find(x=>x.id===row.id);
    if(!fresh)return false;
    if(fieldValue(fresh,name)==null)continue;      /* Formula not calculated yet, retry */
    const next=riskKey(fresh,name);
    if(next===prev)return true;
    row.风险=next;
    patchRowRisk(row);                             /* Update only this bar/card, do not rebuild whole DOM */
    if(!quiet)setStatus('Updated "'+(row.任务||"")+'" — risk is now '+riskLabel(row));
    return true;
  }
  return false;
}

/* Risk change only updates a bar/card's class (and card badge), no DOM rebuild */
function patchRowRisk(row){
  const el=document.querySelector((view==="board"?"#board ":"#gantt-rows ")+'[data-rid="'+CSS.escape(row.id)+'"]');
  if(!el)return;
  el.classList.remove("risk-high","risk-mid","risk-normal");
  el.classList.add("risk-"+row.风险);
  if(!el.classList.contains("card"))return;      /* Gantt bar has only a left color strip, no badge needed */
  const top=el.querySelector(".card-top");
  if(!top)return;
  let chip=top.querySelector(".risk-chip");
  if(row.风险==="normal"){
    if(chip)chip.remove();
  }else{
    if(!chip){
      chip=document.createElement("span");
      top.appendChild(chip);
    }
    chip.className="risk-chip "+row.风险;
    chip.textContent=row.风险==="high"?"High":"Medium";
  }
}

function autoSaveRow(row){
  const label=row.任务||row.id||"";
  if(CRED_MISSING||!row.id){
    setStatus('Updated "'+label+'" (read-only mode, not saved to platform)',true);
    return Promise.resolve(false);
  }
  const fields=changedFields(row);
  if(!fields)return Promise.resolve(false);
  if(!fields.length)return Promise.resolve(true);          /* Value matches platform, send no request */
  const prev=rowChain.get(row.id)||Promise.resolve();
  const task=prev.then(async()=>{
    const now=changedFields(row);
    const submitted=rowSnapshot(row);
    if(!now||!now.length)return true;
    try{
      await apiPost(CONF.editPath,{appName:CONF.app,tableName:CONF.taskTable,
        record:{id:row.id,payloadFieldList:now}});
      BASE_STATE.set(row.id,submitted);
      setStatus('Saved "'+label+'"');
      refreshRisk(row,false);
      return true;
    }catch(err){
      setStatus('Save failed for "'+label+'": '+err.message,true);
      return false;
    }
  });
  rowChain.set(row.id,task.catch(()=>{}));
  return task;
}

/* Wait for in-flight writes before switching; do not resubmit when failed or result unknown. */
function isDirty(row){
  if(!row||!row.id)return false;
  const diff=changedFields(row);
  return !!(diff&&diff.length);      /* No baseline (not persisted yet) also counts as clean */
}
async function flushDirty(){
  const dirty=rows.filter(isDirty);
  if(!dirty.length)return true;
  await Promise.all(dirty.map(r=>rowChain.get(r.id)));
  if(!isDirtyAny())return true;
  setStatus("You have unsaved changes — review the current project.",true);
  return false;
}

function isDirtyAny(){return rows.some(isDirty)}

/* ---------- Routing: project card list ⇄ detail ---------- */
function hashProject(){try{return new URLSearchParams(location.hash.slice(1)).get("project")||""}catch(e){return ""}}
function findProject(id){return (DATA.projects||[]).find(p=>p.id===id)||null}
let homeStatus="";
function projectNo(p){const m=String((p&&p.id)||"").match(/\d+/g);return m?Number(m[m.length-1]):NaN}
function compareProjectNoDesc(a,b){
  const na=projectNo(a),nb=projectNo(b);
  if(!isNaN(na)&&!isNaN(nb)&&na!==nb)return nb-na;
  return String((b&&b.id)||"").localeCompare(String((a&&a.id)||""),"zh-Hans-CN",{numeric:true,sensitivity:"base"});
}
function statOf(id){return (DATA.stats&&DATA.stats[id])||{count:0,points:0,milestones:0,minStart:"",maxEnd:""}}
function computeBadges(){
  const stats=DATA.stats||{},projects=DATA.projects||[];
  let withTasks=0,totalTasks=0,totalPoints=0;
  projects.forEach(p=>{
    const s=stats[p.id];if(!s)return;
    if(s.count>0)withTasks++;
    totalTasks+=s.count||0;totalPoints+=s.points||0;
  });
  const set=(id,v)=>{const el=document.getElementById(id);if(el)el.textContent=v};
  set("badgeProjects",String(projects.length));
  set("badgeWithTasks",String(withTasks));
  set("badgeTasks",String(totalTasks));
  set("badgePoints",String(Number(totalPoints.toFixed(2))));
}
function renderCards(){
  const box=document.getElementById("projectCards");
  if(!box)return;
  computeBadges();
  box.textContent="";
  const all=DATA.projects||[];
  const input=document.getElementById("projectSearch");
  const q=String((input&&input.value)||"").trim().toLowerCase();
  const list=all.filter(p=>{
    if(homeStatus&&String(p.status||"")!==homeStatus)return false;
    if(!q)return true;
    return [p.name,p.id,p.unit,p.status].some(v=>String(v||"").toLowerCase().indexOf(q)>=0);
  }).sort(compareProjectNoDesc);
  if(!list.length){
    const p=document.createElement("p");p.className="empty-state";
    p.textContent=all.length?"No matching projects":"No active signed projects";box.appendChild(p);return;
  }
  list.forEach(project=>{
    const s=statOf(project.id);
    const card=document.createElement("article");
    card.className="project-card";card.tabIndex=0;card.setAttribute("role","button");
    card.dataset.pid=project.id||"";
    card.setAttribute("aria-label",'View progress of "'+(project.name||project.id||"Untitled project")+'"');

    const head=document.createElement("div");head.className="project-head";
    const h=document.createElement("h3");h.textContent=project.name||"Untitled project";head.appendChild(h);
    const status=project.status||"";
    const chip=document.createElement("span");chip.className="project-chip";chip.dataset.v=status;chip.textContent=status||"Not set";head.appendChild(chip);
    card.appendChild(head);

    const meta=document.createElement("p");meta.className="project-meta";
    meta.textContent=(project.id||"No ID")+" · "+(project.unit||"No delivery unit assigned");card.appendChild(meta);

    const summary=document.createElement("p");summary.className="project-summary";
    summary.textContent=s.count>0
      ? (s.count+" tasks · "+s.milestones+" milestones · "+Number(s.points||0).toFixed(2)+" pts")
      : "No tasks";
    card.appendChild(summary);

    const sched=document.createElement("p");sched.className="project-sched";
    sched.textContent=(s.minStart||s.maxEnd)
      ? ("Scheduled "+(s.minStart?s.minStart.slice(5):"—")+" → "+(s.maxEnd?s.maxEnd.slice(5):"—"))
      : "Schedule TBD";
    card.appendChild(sched);

    const foot=document.createElement("div");foot.className="project-foot";
    const enter=document.createElement("span");enter.className="project-enter";enter.textContent="View progress →";foot.appendChild(enter);
    card.appendChild(foot);
    box.appendChild(card);
  });
}
function showHome(){
  selectedTaskIds.clear();taskSelAnchor="";pendingTaskDelete=null;closeTaskMenu();closeTaskDeleteConfirm();closeAddTask();
  document.getElementById("homeView").classList.remove("hidden");
  document.getElementById("detailView").classList.add("hidden");
  document.getElementById("backBtn").classList.add("hidden");
  document.getElementById("import").classList.add("hidden");
  document.getElementById("titleDivider").classList.add("hidden");
  document.getElementById("pageTitle").textContent="Task progress";
  document.getElementById("pageSub").classList.add("hidden");
  renderCards();
}
function showDetail(project){
  document.getElementById("homeView").classList.add("hidden");
  document.getElementById("detailView").classList.remove("hidden");
  document.getElementById("backBtn").classList.remove("hidden");
  document.getElementById("import").classList.remove("hidden");
  document.getElementById("titleDivider").classList.remove("hidden");
  document.getElementById("pageTitle").textContent=project.name||"Task progress";
  const sub=document.getElementById("pageSub");
  sub.textContent=[project.id,project.unit].filter(Boolean).join(" · ");
  sub.classList.remove("hidden");
  rememberProject(project.id);
  loadProject(project.id);
}
function route(){
  const pid=hashProject();
  const project=pid?findProject(pid):null;
  if(project){showDetail(project);return}
  if(pid){try{history.replaceState(null,"",location.pathname+location.search)}catch(e){}}
  showHome();
}

/* ---------- View switch ---------- */
function applyView(next){
  view=next;
  if(next!=="gantt"){selectedTaskIds.clear();taskSelAnchor="";closeTaskMenu();closeTaskDeleteConfirm()}
  document.querySelectorAll(".seg-btn").forEach(b=>b.classList.toggle("active",b.dataset.view===next));
  document.getElementById("scroll").classList.toggle("hidden",next!=="gantt");
  document.getElementById("board").classList.toggle("on",next==="board");
  document.getElementById("legendStatus").classList.toggle("hidden",next==="board");
  render();
  syncTaskSelectionUi();
}
async function switchView(next){
  if(next===view)return;
  if(await flushDirty())applyView(next);
}
document.querySelectorAll(".seg-btn").forEach(btn=>{
  btn.addEventListener("click",()=>switchView(btn.dataset.view));
});

/* ---------- Table row selection, context menu and batch delete ---------- */
function taskRowIndex(id){
  if(!id)return -1;
  for(let i=0;i<rows.length;i++)if(rows[i]&&rows[i].id===id)return i;
  return -1;
}
function selectedTaskRows(){
  return rows.filter(r=>r&&r.id&&selectedTaskIds.has(r.id));
}
function pruneTaskSelection(){
  const valid=new Set(rows.filter(r=>r&&r.id).map(r=>r.id));
  for(const id of Array.from(selectedTaskIds))if(!valid.has(id))selectedTaskIds.delete(id);
  if(taskSelAnchor&&!valid.has(taskSelAnchor))taskSelAnchor="";
  if(!selectedTaskIds.size)taskSelAnchor="";
}
function clearTaskSelection(){
  selectedTaskIds.clear();
  taskSelAnchor="";
  closeTaskMenu();
  closeTaskDeleteConfirm();
  syncTaskSelectionUi();
}
function selectOnlyTask(id){
  selectedTaskIds.clear();
  if(id)selectedTaskIds.add(id);
  taskSelAnchor=id||"";
  syncTaskSelectionUi();
}
function toggleTaskSelection(id){
  if(!id)return;
  if(selectedTaskIds.has(id))selectedTaskIds.delete(id);
  else selectedTaskIds.add(id);
  taskSelAnchor=id;
  syncTaskSelectionUi();
}
function selectTaskRange(anchorId,id){
  const a=taskRowIndex(anchorId),b=taskRowIndex(id);
  if(a<0||b<0){selectOnlyTask(id);return}
  selectedTaskIds.clear();
  const from=Math.min(a,b),to=Math.max(a,b);
  for(let i=from;i<=to;i++){const r=rows[i];if(r&&r.id)selectedTaskIds.add(r.id)}
  syncTaskSelectionUi();
}
function syncTaskSelectionUi(){
  pruneTaskSelection();
  const detail=document.getElementById("detailView");
  const detailShown=!!detail&&!(detail.classList&&typeof detail.classList.contains==="function"&&detail.classList.contains("hidden"));
  const gantt=view==="gantt"&&detailShown;
  document.querySelectorAll("#gantt-rows .row").forEach(line=>{
    const id=line.dataset?line.dataset.rid||"":"";
    const on=!!id&&selectedTaskIds.has(id);
    line.classList.toggle("selected",on);
    if(line.setAttribute)line.setAttribute("aria-selected",on?"true":"false");
    const cb=line.querySelector(".idx .sel-box");
    if(cb){cb.checked=on;cb.disabled=!id}
  });
  const count=selectedTaskIds.size;
  const head=document.querySelector("#detailView .head");
  if(head&&head.classList)head.classList.toggle("has-sel",count>0);
  const all=document.getElementById("taskSelAll");
  const total=rows.filter(r=>r&&r.id).length;
  if(all){
    all.disabled=!total;
    all.checked=!!total&&count>=total;
    all.indeterminate=count>0&&count<total;
  }
  const bar=document.getElementById("taskSelBar");
  if(bar&&bar.classList)bar.classList.toggle("hidden",!(gantt&&count>0));
  const sc=document.getElementById("taskSelCount");
  if(sc)sc.textContent=count+" selected";
  const del=document.getElementById("taskSelDelete");
  if(del)del.disabled=taskDeleting||!count;
}
function closeTaskMenu(){
  const menu=document.getElementById("taskMenu");
  if(menu)menu.classList.add("hidden");
}
function openTaskMenu(x,y,id){
  if(!id)return;
  closeTaskMenu();
  if(!selectedTaskIds.has(id))selectOnlyTask(id);
  const picked=selectedTaskRows();
  if(!picked.length)return;
  const menu=document.getElementById("taskMenu");
  const head=document.getElementById("taskMenuHead");
  if(head){
    head.textContent=picked.length>1?(picked.length+" selected"):((picked[0].里程碑||"No milestone")+" / "+(picked[0].任务||"Untitled task"));
    head.title=head.textContent;
  }
  const delBtn=document.getElementById("taskMenuDelete");
  if(delBtn){
    delBtn.textContent=picked.length>1?("Delete records ("+picked.length+")…"):"Delete record…";
    delBtn.disabled=taskDeleting||!picked.some(r=>r.id);
  }
  const clearBtn=document.getElementById("taskMenuClear");
  if(clearBtn)clearBtn.classList.toggle("hidden",picked.length<=1);
  if(!menu)return;
  menu.classList.remove("hidden");
  menu.style.left="0px";menu.style.top="0px";
  const rect=menu.getBoundingClientRect?menu.getBoundingClientRect():{width:196,height:88};
  const w=rect.width||196,h=rect.height||88;
  const vw=window.innerWidth||1024,vh=window.innerHeight||768;
  const left=Math.max(8,Math.min(x,vw-w-8));
  const top=Math.max(8,Math.min(y,vh-h-8));
  menu.style.left=left+"px";menu.style.top=top+"px";
}
function showTaskToast(text,isErr){
  const el=document.getElementById("taskToast");
  if(!el)return;
  el.textContent=text||"";
  el.className="task-toast"+(text?"":" hidden")+(isErr?" err":"");
  if(taskToastTimer){clearTimeout(taskToastTimer);taskToastTimer=null}
  if(text&&!isErr){
    taskToastTimer=setTimeout(()=>{const cur=document.getElementById("taskToast");if(cur)cur.classList.add("hidden")},3200);
  }
}
function setTaskDeleteStatus(text,isErr){
  const st=document.getElementById("delTasksStatus");
  if(!st)return;
  st.textContent=text||"";
  st.className="del-pop-status"+(isErr?" err":"");
}
function positionDeletePop(anchor){
  const pop=document.getElementById("delTasksPop");
  if(!pop)return;
  pop.style.left="0px";pop.style.top="0px";
  const pr=pop.getBoundingClientRect?pop.getBoundingClientRect():{width:236,height:96};
  const pw=pr.width||236,ph=pr.height||96;
  const vw=window.innerWidth||1024,vh=window.innerHeight||768;
  let left=vw/2-pw/2,top=vh/2-ph/2;
  if(anchor){
    const ar=anchor.getBoundingClientRect?anchor.getBoundingClientRect():anchor;
    left=ar.left;
    top=ar.bottom+6;
    if(left+pw>vw-8)left=vw-pw-8;
    if(left<8)left=8;
    if(top+ph>vh-8){
      top=ar.top-ph-6;
      if(top<8)top=Math.max(8,vh-ph-8);
    }
  }
  left=Math.max(8,Math.min(vw-pw-8,left));
  top=Math.max(8,Math.min(vh-ph-8,top));
  pop.style.left=Math.round(left)+"px";
  pop.style.top=Math.round(top)+"px";
}
function openTaskDeleteConfirm(anchor){
  closeTaskMenu();
  if(taskDeleting)return;
  const targets=selectedTaskRows().filter(r=>r.id);
  if(!targets.length){showTaskToast("No task records to delete",true);return}
  pendingTaskDelete=targets;
  const title=document.getElementById("delTasksTitle");
  if(title)title.textContent="Delete "+targets.length+" task progress records?";
  const ok=document.getElementById("delTasksOk");
  if(ok){ok.disabled=false;ok.textContent="Delete"}
  const cancel=document.getElementById("delTasksCancel");
  if(cancel)cancel.disabled=false;
  setTaskDeleteStatus("");
  const pop=document.getElementById("delTasksPop");
  if(!pop)return;
  pop.classList.remove("hidden");
  positionDeletePop(anchor||null);
  if(cancel&&cancel.focus)try{cancel.focus()}catch(e){}
}
function closeTaskDeleteConfirm(){
  if(taskDeleting)return;
  pendingTaskDelete=null;
  const pop=document.getElementById("delTasksPop");
  if(pop)pop.classList.add("hidden");
  setTaskDeleteStatus("");
}
async function deleteSelectedTasks(){
  if(taskDeleting||!pendingTaskDelete||!pendingTaskDelete.length)return;
  const targets=pendingTaskDelete.slice();
  if(CRED_MISSING){setTaskDeleteStatus("Credentials not loaded — cannot delete platform records",true);return}
  const pending=targets.map(r=>rowChain.get(r.id)).filter(Boolean);
  if(pending.length)await Promise.all(pending.map(p=>p.catch(()=>{})));
  if(targets.some(r=>isDirty(r))){setTaskDeleteStatus("Unsaved changes exist — review them before deleting",true);return}
  taskDeleting=true;
  const ok=document.getElementById("delTasksOk");
  const cancel=document.getElementById("delTasksCancel");
  if(ok)ok.disabled=true;
  if(cancel)cancel.disabled=true;
  const projectAtStart=currentProject;
  const deleted=[],failed=[];
  for(let i=0;i<targets.length;i++){
    const row=targets[i];
    setTaskDeleteStatus("Deleting "+(i+1)+"/"+targets.length+"…");
    try{
      await apiPost(CONF.removePath,{appName:CONF.app,tableName:CONF.taskTable,record:{id:row.id}});
      deleted.push(row);
    }catch(err){
      failed.push({row:row,err:err});
    }
  }
  taskDeleting=false;
  if(projectAtStart===currentProject){
    const gone=new Set(deleted.map(r=>r.id));
    if(gone.size){
      rows=rows.filter(r=>!gone.has(r.id));
      gone.forEach(id=>{BASE_STATE.delete(id);rowChain.delete(id);selectedTaskIds.delete(id)});
      if(editing&&gone.has(editing.id))closeTaskDrawer();
    }
    failed.forEach(f=>{if(f.row&&f.row.id)selectedTaskIds.add(f.row.id)});
    if(taskSelAnchor&&!selectedTaskIds.has(taskSelAnchor))taskSelAnchor="";
    if(!selectedTaskIds.size)taskSelAnchor="";
    render();
  }else{
    deleted.forEach(r=>{selectedTaskIds.delete(r.id);BASE_STATE.delete(r.id);rowChain.delete(r.id)});
    syncTaskSelectionUi();
  }
  pendingTaskDelete=null;
  const pop=document.getElementById("delTasksPop");
  if(pop)pop.classList.add("hidden");
  if(ok){ok.disabled=false;ok.textContent="Delete"}
  if(cancel)cancel.disabled=false;
  setTaskDeleteStatus("");
  if(failed.length){
    const first=failed[0].err&&failed[0].err.message?failed[0].err.message:String(failed[0].err||"");
    const msg="Deleted "+deleted.length+" task progress records, failed to delete "+failed.length+": "+first;
    showTaskToast(msg,true);
    setStatus(msg,true);
  }else{
    const msg="Deleted "+deleted.length+" task progress records";
    showTaskToast(msg,false);
    setStatus(msg);
  }
}

/* ---------- init ---------- */
(function init(){
  renderStatusLegend();
  document.addEventListener("click",ev=>{
    const box=document.getElementById("taskTree");
    if(!box||box.classList.contains("hidden"))return;
    if(box.contains(ev.target)||(ev.target.closest&&ev.target.closest(".task-view")))return;
    closeTaskTree();
  },true);
  document.getElementById("bugClose").addEventListener("click",closeBugDrawer);
  document.getElementById("drawerScrim").addEventListener("click",closeBugDrawer);
  /* Table row selection (Shift range / Ctrl·Cmd toggle), context menu and batch delete */
  document.addEventListener("dragover",ev=>{
    if(dragIndex===null)return;
    dragPointer.x=ev.clientX;dragPointer.y=ev.clientY;
  });
  const ganttRows=document.getElementById("gantt-rows");
  ganttRows.addEventListener("mousedown",ev=>{
    if(ev.button!==0||!ev.shiftKey)return;
    const line=ev.target.closest&&ev.target.closest(".row");
    if(!line)return;
    if(ev.target.closest&&ev.target.closest(".track,input:not(.sel-box),select,textarea"))return;
    ev.preventDefault();ev.stopPropagation();
  },true);
  ganttRows.addEventListener("click",ev=>{
    const line=ev.target.closest&&ev.target.closest(".row");
    if(!line)return;
    const id=line.dataset.rid||"";
    if(!id)return;
    /* Timeline date columns not selectable; only drag/stretch time bars */
    if(ev.target.closest&&ev.target.closest(".track"))return;
    const editing=ev.target.closest&&ev.target.closest("input:not(.sel-box),select,textarea");
    if(editing)return;
    if(ev.shiftKey){
      ev.preventDefault();ev.stopPropagation();
      const base=taskSelAnchor&&taskRowIndex(taskSelAnchor)>=0?taskSelAnchor:id;
      selectTaskRange(base,id);
      closeTaskTree();
      return;
    }
    if(ev.metaKey||ev.ctrlKey){
      ev.preventDefault();ev.stopPropagation();
      toggleTaskSelection(id);
      closeTaskTree();
      return;
    }
    const box=ev.target.closest&&ev.target.closest(".sel-box");
    if(box)return;
    selectOnlyTask(id);
  },true);
  ganttRows.addEventListener("change",ev=>{
    const box=ev.target.closest&&ev.target.closest(".sel-box");
    if(!box)return;
    const line=box.closest(".row");
    const id=line&&line.dataset.rid||"";
    if(!id){syncTaskSelectionUi();return}
    if(box.checked)selectedTaskIds.add(id);else selectedTaskIds.delete(id);
    taskSelAnchor=id;
    syncTaskSelectionUi();
  });
  ganttRows.addEventListener("contextmenu",ev=>{
    const line=ev.target.closest&&ev.target.closest(".row");
    if(!line)return;
    if(ev.target.closest&&ev.target.closest("input:not(.sel-box),textarea,select"))return;
    ev.preventDefault();
    closeTaskTree();
    const id=line.dataset.rid||"";
    if(!id){showTaskToast("This task has no record ID, so it cannot be operated on",true);return}
    openTaskMenu(ev.clientX,ev.clientY,id);
  });
  const selAll=document.getElementById("taskSelAll");
  const selectAllTasks=()=>{
    selectedTaskIds=new Set(rows.filter(r=>r&&r.id).map(r=>r.id));
    const first=rows.find(r=>r&&r.id);
    taskSelAnchor=first?first.id:"";
    syncTaskSelectionUi();
  };
  if(selAll)selAll.addEventListener("change",()=>{
    if(selAll.checked)selectAllTasks();
    else clearTaskSelection();
  });
  const selHead=document.getElementById("taskSelHead");
  if(selHead)selHead.addEventListener("click",ev=>{
    if(ev.target===selAll)return;
    const total=rows.filter(r=>r&&r.id).length;
    if(!total)return;
    if(selectedTaskIds.size>=total)clearTaskSelection();
    else selectAllTasks();
  });
  const selDelete=document.getElementById("taskSelDelete");
  if(selDelete)selDelete.addEventListener("click",()=>openTaskDeleteConfirm(selDelete));
  const selClear=document.getElementById("taskSelClear");
  if(selClear)selClear.addEventListener("click",clearTaskSelection);
  const menuDel=document.getElementById("taskMenuDelete");
  if(menuDel)menuDel.addEventListener("click",()=>{
    const rect=menuDel.getBoundingClientRect();
    closeTaskMenu();
    openTaskDeleteConfirm(rect);
  });
  const menuClear=document.getElementById("taskMenuClear");
  if(menuClear)menuClear.addEventListener("click",()=>{closeTaskMenu();clearTaskSelection()});
  const delCancel=document.getElementById("delTasksCancel");
  if(delCancel)delCancel.addEventListener("click",closeTaskDeleteConfirm);
  const delOk=document.getElementById("delTasksOk");
  if(delOk)delOk.addEventListener("click",deleteSelectedTasks);
  document.addEventListener("pointerdown",ev=>{
    const menu=document.getElementById("taskMenu");
    if(!menu||!menu.contains(ev.target))closeTaskMenu();
    const pop=document.getElementById("delTasksPop");
    if(pop&&!pop.classList.contains("hidden")&&!pop.contains(ev.target)){
      if(ev.target.closest&&ev.target.closest("#taskSelDelete,#taskMenuDelete"))return;
      closeTaskDeleteConfirm();
    }
  },true);
  window.addEventListener("scroll",()=>closeTaskMenu(),true);
  window.addEventListener("resize",()=>{closeTaskDeleteConfirm()});
  document.addEventListener("keydown",ev=>{
    if(ev.key!=="Escape")return;
    const tree=document.getElementById("taskTree");
    if(tree&&!tree.classList.contains("hidden")){closeTaskTree();return}
    const drawer=document.getElementById("bugDrawer");
    if(drawer&&!drawer.classList.contains("hidden")){closeBugDrawer();return}
    const menu=document.getElementById("taskMenu");
    if(menu&&!menu.classList.contains("hidden")){closeTaskMenu();return}
    const pop=document.getElementById("delTasksPop");
    if(pop&&!pop.classList.contains("hidden")){closeTaskDeleteConfirm();return}
    if(selectedTaskIds.size)clearTaskSelection();
  });
  /* Project card list ⇄ detail: hash driven; check in-flight changes before returning to list */
  const goHome=async()=>{
    if(isDirtyAny()){
      setStatus("Checking changes in the current project…");
      const saved=await flushDirty();
      if(!saved)return;
    }
    if(location.hash)location.hash="";
    else route();
  };
  document.getElementById("backBtn").addEventListener("click",ev=>{ev.preventDefault();goHome()});
  document.getElementById("projectCards").addEventListener("click",ev=>{
    const card=ev.target.closest&&ev.target.closest(".project-card");
    if(!card||!card.dataset.pid)return;
    location.hash="project="+encodeURIComponent(card.dataset.pid);
  });
  document.getElementById("projectCards").addEventListener("keydown",ev=>{
    if(ev.key!=="Enter"&&ev.key!==" ")return;
    const card=ev.target.closest&&ev.target.closest(".project-card");
    if(!card||!card.dataset.pid)return;
    ev.preventDefault();
    location.hash="project="+encodeURIComponent(card.dataset.pid);
  });
  document.getElementById("projectSearch").addEventListener("input",renderCards);
  document.getElementById("statusFilters").addEventListener("click",ev=>{
    const btn=ev.target.closest&&ev.target.closest("button[data-status]");
    if(!btn)return;
    homeStatus=btn.dataset.status||"";
    document.querySelectorAll("#statusFilters button").forEach(b=>b.setAttribute("aria-pressed",String(b===btn)));
    renderCards();
  });
  window.addEventListener("hashchange",route);
  /* Before close/refresh: browser prompts once if there are unsaved changes */
  window.addEventListener("beforeunload",ev=>{
    if(!isDirtyAny())return;
    ev.preventDefault();ev.returnValue="";
  });
  document.getElementById("import").addEventListener("click",openImport);
  document.getElementById("importBack").addEventListener("click",closeImport);
  if(CRED_MISSING){const w=document.getElementById("warn");w.textContent="timus-cred.js not found next to this file — read-only preview. Ask the assistant to regenerate the page when writing is needed.";w.classList.remove("hidden");document.getElementById("import").disabled=true}
  route();
  let t=null;window.addEventListener("resize",()=>{clearTimeout(t);t=setTimeout(()=>{if(!document.getElementById("detailView").classList.contains("hidden"))render()},150)});
})();
