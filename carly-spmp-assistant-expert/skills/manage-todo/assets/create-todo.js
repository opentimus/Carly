let directoryReady = Promise.resolve();
const creator = $("creator");
let drafts, working = false;
const QC_PRIO_ORDER = ["低", "中", "高"];
const QC_HAS_PRIORITY = (typeof F !== "undefined") && !!F.priority;
const QC_PRIO_DEFAULT = "中";

function positionCreator(){
  if(!creator.open) return;
  const btn = $("openCreate");
  const vw = window.innerWidth || 1024, vh = window.innerHeight || 768;
  const w = Math.min(460, Math.max(300, vw - 24));
  const r = btn && btn.getBoundingClientRect ? btn.getBoundingClientRect() : {right: vw - 16, bottom: 60};
  const left = Math.max(12, Math.min(vw - w - 12, r.right - w));
  const top = Math.max(12, Math.min(vh - 120, r.bottom + 8));
  creator.style.width = w + "px";
  creator.style.left = Math.round(left) + "px";
  creator.style.top = Math.round(top) + "px";
  creator.style.maxHeight = Math.max(200, vh - top - 12) + "px";
}

function newRow(task="", who=""){
  return {task, who, points:"", priority:QC_PRIO_DEFAULT, selected:true, error:""};
}

function groupMembers(){
  return MEMBERS.filter(m => m.unitId && m.unitId === drafts.unit);
}

function resolveMember(name){
  if(!name) return "";
  const found = groupMembers().filter(m => m.label.toLowerCase() === name.toLowerCase() || m.value === name);
  return found.length === 1 ? found[0].value : "";
}

function updateCount(){
  const count = drafts.manual.filter(row => row.selected).length;
  $("selectedCount").textContent = "已选 " + count + " 条";
  $("submitDrafts").disabled = !READY || !count || working;
}

function lockCreator(value){
  working = value;
  for(const el of creator.querySelectorAll("section,header,footer")) el.inert = value;
  updateCount();
}

function drawRows(){
  const people = groupMembers();
  const options = people.map(m => {
    const duplicate = people.some(p => p.label === m.label && p.value !== m.value);
    return '<option value="'+esc(m.value)+'">'+esc(m.label+(duplicate ? " · "+m.value.slice(-6) : ""))+'</option>';
  }).join("");
  $("draftRows").replaceChildren();
  drafts.manual.forEach((row,i) => {
    const box = document.createElement("div");
    box.className = "draft";
    box.innerHTML = '<div class="spread"><label><input type="checkbox">待办 '+String(i+1).padStart(2,"0")+
      '</label><button>移除</button></div><textarea aria-label="待办内容" rows="2" placeholder="输入待办，粘贴多行可拆分"></textarea>'+
      '<div class="spread"><select aria-label="负责人"><option value="">请选择负责人</option>'+options+'</select>'+
      (HAS_POINTS ? '<input inputmode="decimal" aria-label="估点" placeholder="估点（选填）">' : '')+
      '</div><div class="error" role="status"></div>';
    const check = box.querySelector("input");
    check.checked = row.selected;
    check.onchange = () => { row.selected = check.checked; updateCount(); };
    box.querySelector("button").onclick = () => { drafts.manual.splice(i,1); drawRows(); };
    const task = box.querySelector("textarea");
    task.value = row.task;
    task.oninput = () => row.task = task.value;
    task.onpaste = event => {
      const lines = event.clipboardData.getData("text/plain").split(/\r?\n/).map(t => t.trim()).filter(Boolean);
      if(lines.length < 2 || task.selectionEnd-task.selectionStart !== task.value.length) return;
      event.preventDefault();
      row.task = lines.shift();
      drafts.manual.splice(i+1,0,...lines.map(line => newRow(line,row.who)));
      drawRows();
    };
    const person = box.querySelector("select");
    person.value = row.who;
    person.onchange = () => { row.who = person.value; row.error = ""; box.querySelector(".error").textContent = ""; };
    if(HAS_POINTS){
      const points = box.querySelector("[inputmode]");
      points.value = row.points;
      points.oninput = () => row.points = points.value;
    }
    box.querySelector(".error").textContent = row.error;
    $("draftRows").append(box);
  });
  updateCount();
}

function renderCreator(){
  $("feedback").textContent = !UNITS.length ? "请先创建组织单元" :
    !drafts.unit ? "请先选择组织单元" : !groupMembers().length ? "请先给该组织添加成员" : "";
  drawRows();
}

async function openCreator(who=""){
  await directoryReady;
  if(creator.open) return;
  drafts = {unit:unitNameOf(currentUnit) ? currentUnit : "", manual:[newRow()]};
  $("draftUnit").innerHTML = '<option value="">请选择组织单元</option>'+UNITS.map(u =>
    '<option value="'+esc(u.id)+'">'+esc(u.name)+'</option>').join("");
  $("draftUnit").value = drafts.unit;
  drafts.manual[0].who = resolveMember(who);
  renderCreator();
  creator.show();
  positionCreator();
  if(!drafts.unit) $("draftUnit").focus();
  else $("draftRows").querySelector("textarea").focus();
}

function dirty(rows){
  return rows.some(r => r.task.trim() || r.who || r.points.trim());
}

function dismissCreator(){
  if(working) return;
  if(dirty(drafts.manual) && !confirm("放弃尚未提交的草稿？")) return;
  creator.close();
}

function creationFields(row,unit,people){
  const task = row.task.trim();
  if(!task || /[#"'<>]/.test(task)) throw Error("请填写待办，不能含 #、英文引号或尖括号");
  if(!people.some(m => m.value === row.who)) throw Error("请选择该组织的负责人");
  const list = [
    {name:F.task,value:[{text:task,type:"text"}]},
    {name:F.assignee,value:[{id:row.who}]},
    {name:F.unit,value:[{text:unit,type:"text"}]},
    {name:F.status,value:"待处理"}
  ];
  if(QC_HAS_PRIORITY){
    const priority = QC_PRIO_ORDER.includes(row.priority) ? row.priority : QC_PRIO_DEFAULT;
    list.push({name:F.priority,value:priority});
  }
  const raw = row.points.trim();
  if(HAS_POINTS && raw){
    if(!/^(?:\d+|\d*\.\d+)$/.test(raw)) throw Error("估点须为正数");
    const cents = Math.round(Number(raw+"e2"));
    if(!Number.isSafeInteger(cents) || cents < 1) throw Error("估点保留两位后须大于 0 且在有效范围内");
    list.push({name:F.points,value:cents/100});
  }
  return list;
}

async function submitDrafts(){
  if(working || !READY) return;
  const unit = unitNameOf(drafts.unit);
  const feedback = $("feedback");
  const selected = drafts.manual.filter(r => r.selected);
  if(!unit || !selected.length || !groupMembers().length){
    feedback.textContent = "请选择有成员的组织单元和至少一条待办";
    return;
  }
  const queue = [];
  for(const row of selected){
    row.error = "";
    try{ queue.push({row,fields:creationFields(row,unit,groupMembers())}); }
    catch(err){ row.error = err.message; }
  }
  if(queue.length !== selected.length){
    feedback.textContent = "请修正标出的待办，尚未提交";
    drawRows();
    return;
  }
  lockCreator(true);
  feedback.textContent = "正在创建…";
  const done = new Map();
  let continueAdding = false;
  async function worker(){
    while(queue.length){
      const {row,fields} = queue.shift();
      try{
        const result = await apiPost(ADD_PATH,{appName:B.app_name,tableName:B.table_name,record:{payloadFieldList:fields}});
        done.set(row,recordIdOf(result));
      }catch(err){
        row.selected = false;
        row.error = "提交异常，请核对看板后再勾选重试 · "+err.message;
      }
    }
  }
  try{
    await Promise.all(Array.from({length:Math.min(4,queue.length)},worker));
    drafts.manual = drafts.manual.filter(row => !done.has(row));
    const summary = unit+" · 已创建 "+done.size+" 条"+(done.size < selected.length ? "，异常 "+(selected.length-done.size)+" 条" : "");
    const message = [summary,...Array.from(done.values()).filter(Boolean)].join(" · ");
    if(done.size){
      currentUnit = drafts.unit;
      $("unitFilter").value = currentUnit;
      await loadAll();
    }
    if(!dirty(drafts.manual)){
      /* Keep popover open after creation, reset to a blank todo for consecutive adds */
      drafts.manual = [newRow()];
      feedback.textContent = "";
      drawRows();
      toast(message,"ok");
      continueAdding = true;
    }else{
      feedback.textContent = message;
      drawRows();
    }
  }finally{
    lockCreator(false);
    if(continueAdding){
      const nextTask = $("draftRows").querySelector && $("draftRows").querySelector("textarea");
      if(nextTask) try{ nextTask.focus(); }catch(e){}
    }
  }
}

let quickWho = "", quickBtn = null, quickWorking = false;
function positionQuickCreate(){
  const pop = $("quickCreate"), btn = quickBtn;
  if(!pop || pop.classList.contains("hidden")) return;
  const vw = window.innerWidth || 1024, vh = window.innerHeight || 768;
  const w = Math.min(320, Math.max(240, vw - 24));
  const r = btn && btn.getBoundingClientRect ? btn.getBoundingClientRect() : {left: vw/2-160, top: 100, bottom: 130};
  pop.style.width = w + "px";
  pop.style.left = "0px"; pop.style.top = "0px";
  const h = pop.offsetHeight || 150;
  const left = Math.max(12, Math.min(vw - w - 12, r.left));
  let top = r.bottom + 6;
  if(top + h > vh - 12) top = Math.max(12, r.top - h - 6);
  pop.style.left = Math.round(left) + "px";
  pop.style.top = Math.round(top) + "px";
}
function openQuickCreate(btn){
  if(quickWorking || !READY || !currentUnit || currentUnit === ORPHAN) return;
  const pop = $("quickCreate");
  if(!pop || !btn) return;
  const who = btn.dataset.assignee || "";
  if(!who || !MEMBERS.some(m => m.unitId === currentUnit && m.value === who)) return;
  quickWho = who; quickBtn = btn;
  $("qcWho").textContent = "负责人：" + (btn.dataset.label || MEMBER_NAME[who] || who) + " · 组织：" + (unitNameOf(currentUnit) || "");
  $("qcTask").value = ""; $("qcError").textContent = "";
  const defaultPrio = document.querySelector('#qcPrio input[value="' + QC_PRIO_DEFAULT + '"]');
  if(defaultPrio) defaultPrio.checked = true;
  pop.classList.remove("hidden");
  positionQuickCreate();
  try{ $("qcTask").focus(); }catch(e){}
}
function closeQuickCreate(){
  if(quickWorking) return;
  const pop = $("quickCreate");
  if(pop) pop.classList.add("hidden");
  quickBtn = null; quickWho = "";
}
async function submitQuickCreate(event){
  if(event) event.preventDefault();
  if(quickWorking) return;
  const taskEl = $("qcTask"), errEl = $("qcError");
  const task = taskEl.value.trim();
  if(!task){ errEl.textContent = "请输入待办内容"; try{taskEl.focus()}catch(e){} return; }
  const unitId = currentUnit, unit = unitNameOf(unitId);
  if(!unit || !unitId || unitId === ORPHAN){ errEl.textContent = "请先在右上角选择组织单元"; return; }
  const people = MEMBERS.filter(m => m.unitId === unitId);
  let fields;
  const picked = document.querySelector('#qcPrio input:checked');
  const priority = picked ? picked.value : QC_PRIO_DEFAULT;
  try{ fields = creationFields({task, who: quickWho, points: "", priority}, unit, people); }
  catch(err){ errEl.textContent = err.message; return; }
  quickWorking = true;
  $("quickForm").inert = true;
  $("qcCancel").disabled = $("qcSubmit").disabled = true;
  $("qcSubmit").textContent = "创建中…";
  try{
    await apiPost(ADD_PATH, {appName:B.app_name, tableName:B.table_name, record:{payloadFieldList:fields}});
    const pop = $("quickCreate");
    if(pop) pop.classList.add("hidden");
    quickBtn = null; quickWho = "";
    toast("已创建 · " + task, "ok");
    await loadAll();
  }catch(err){
    errEl.textContent = "创建失败：" + err.message;
  }finally{
    quickWorking = false;
    $("quickForm").inert = false;
    $("qcCancel").disabled = $("qcSubmit").disabled = false;
    $("qcSubmit").textContent = "创建";
  }
}
function setupCreator(){
  const qc = $("quickCreate");
  if(qc){
    $("qcClose").onclick = $("qcCancel").onclick = closeQuickCreate;
    $("quickForm").onsubmit = submitQuickCreate;
    document.addEventListener("click", e => {
      if(qc.classList.contains("hidden")) return;
      if(e.target.closest && (e.target.closest("#quickCreate") || e.target.closest(".add-btn"))) return;
      closeQuickCreate();
    });
    document.addEventListener("keydown", e => {
      if(e.key === "Escape" && !qc.classList.contains("hidden") && !quickWorking) closeQuickCreate();
    });
    if(typeof window !== "undefined" && window.addEventListener){
      window.addEventListener("resize", positionQuickCreate);
      window.addEventListener("scroll", positionQuickCreate, {passive:true});
    }
  }
  if(typeof window!=="undefined"&&window.addEventListener){
    window.addEventListener("resize",positionCreator);
    window.addEventListener("scroll",positionCreator,{passive:true});
  }
  document.addEventListener("click",e=>{
    if(!creator.open||working)return;
    if(e.target.closest&&(e.target.closest("#creator")||e.target.closest("#openCreate")))return;
    dismissCreator();
  });
  $("draftUnit").onchange = event => {
    const rows = drafts.manual;
    if(rows.some(r => r.who) && !confirm("切换组织将清空已选的负责人，继续吗？")){
      event.target.value = drafts.unit;
      return;
    }
    drafts.unit = event.target.value;
    for(const row of rows){ row.who = ""; row.error = ""; }
    renderCreator();
  };
  $("appendDraft").onclick = () => {
    drafts.manual.push(newRow());
    drawRows();
    $("draftRows").lastElementChild.querySelector("textarea").focus();
  };
  $("dismiss").onclick = $("cancelCreate").onclick = dismissCreator;
  creator.oncancel = e => { e.preventDefault(); dismissCreator(); };
  $("submitDrafts").onclick = submitDrafts;
  const entry = new URLSearchParams(location.search).get("create");
  if(["manual","batch"].includes(entry)){
    queueMicrotask(() => openCreator());
  }
}
