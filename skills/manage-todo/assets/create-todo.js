// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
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
  $("selectedCount").textContent = count + " selected";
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
    box.innerHTML = '<div class="spread"><label><input type="checkbox">Todo '+String(i+1).padStart(2,"0")+
      '</label><button>Remove</button></div><textarea aria-label="Todo content" rows="2" placeholder="Type a todo; paste multiple lines to split"></textarea>'+
      '<div class="spread"><select aria-label="Owner"><option value="">Select an owner</option>'+options+'</select>'+
      (HAS_POINTS ? '<input inputmode="decimal" aria-label="Points" placeholder="Points (optional)">' : '')+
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
  $("feedback").textContent = !UNITS.length ? "Create an organization unit first" :
    !drafts.unit ? "Select an organization unit first" : !groupMembers().length ? "Add members to this organization first" : "";
  drawRows();
}

async function openCreator(who=""){
  await directoryReady;
  if(creator.open) return;
  drafts = {unit:unitNameOf(currentUnit) ? currentUnit : "", manual:[newRow()]};
  $("draftUnit").innerHTML = '<option value="">Select an organization unit</option>'+UNITS.map(u =>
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
  if(dirty(drafts.manual) && !confirm("Discard the unsaved draft?")) return;
  creator.close();
}

function creationFields(row,unit,people){
  const task = row.task.trim();
  if(!task || /[#"'<>]/.test(task)) throw Error("Fill in the todo; no #, quotes or angle brackets");
  if(!people.some(m => m.value === row.who)) throw Error("Select an owner from this organization");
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
    if(!/^(?:\d+|\d*\.\d+)$/.test(raw)) throw Error("Points must be a positive number");
    const cents = Math.round(Number(raw+"e2"));
    if(!Number.isSafeInteger(cents) || cents < 1) throw Error("Points must be greater than 0 and within range after rounding to two decimals");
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
    feedback.textContent = "Select an organization unit with members and at least one todo";
    return;
  }
  const queue = [];
  for(const row of selected){
    row.error = "";
    try{ queue.push({row,fields:creationFields(row,unit,groupMembers())}); }
    catch(err){ row.error = err.message; }
  }
  if(queue.length !== selected.length){
    feedback.textContent = "Fix the highlighted todos — nothing was submitted";
    drawRows();
    return;
  }
  lockCreator(true);
  feedback.textContent = "Creating…";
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
        row.error = "Submit failed — check the board, re-check and retry · "+err.message;
      }
    }
  }
  try{
    await Promise.all(Array.from({length:Math.min(4,queue.length)},worker));
    drafts.manual = drafts.manual.filter(row => !done.has(row));
    const summary = unit+" · Created "+done.size+" items"+(done.size < selected.length ? ", "+(selected.length-done.size)+" failed" : "");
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
  $("qcWho").textContent = "Owner " + (btn.dataset.label || MEMBER_NAME[who] || who) + " · Organization: " + (unitNameOf(currentUnit) || "");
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
  if(!task){ errEl.textContent = "Please enter todo text"; try{taskEl.focus()}catch(e){} return; }
  const unitId = currentUnit, unit = unitNameOf(unitId);
  if(!unit || !unitId || unitId === ORPHAN){ errEl.textContent = "Select an organization unit at top right first"; return; }
  const people = MEMBERS.filter(m => m.unitId === unitId);
  let fields;
  const picked = document.querySelector('#qcPrio input:checked');
  const priority = picked ? picked.value : QC_PRIO_DEFAULT;
  try{ fields = creationFields({task, who: quickWho, points: "", priority}, unit, people); }
  catch(err){ errEl.textContent = err.message; return; }
  quickWorking = true;
  $("quickForm").inert = true;
  $("qcCancel").disabled = $("qcSubmit").disabled = true;
  $("qcSubmit").textContent = "Creating…";
  try{
    await apiPost(ADD_PATH, {appName:B.app_name, tableName:B.table_name, record:{payloadFieldList:fields}});
    const pop = $("quickCreate");
    if(pop) pop.classList.add("hidden");
    quickBtn = null; quickWho = "";
    toast("Created · " + task, "ok");
    await loadAll();
  }catch(err){
    errEl.textContent = "Create failed: " + err.message;
  }finally{
    quickWorking = false;
    $("quickForm").inert = false;
    $("qcCancel").disabled = $("qcSubmit").disabled = false;
    $("qcSubmit").textContent = "Create";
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
    if(rows.some(r => r.who) && !confirm("Switching organizations clears the selected owners. Continue?")){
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
