// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const DATA = __DATA_JSON__;
const D = DATA.defect || {};
const CRED = (typeof window !== "undefined" && window.__TIMUS_CRED__) || null;
const LOCAL_PAGE = typeof window !== "undefined" && window.__TIMUS_LOCAL__ === true;
const READY = LOCAL_PAGE || !!(CRED && CRED.apiBase && CRED.token);
const PAGE_PATH = "/internal/lowcode/normal/app/table/record/page";
const EDIT_PATH = "/internal/lowcode/normal/app/table/record/edit";
const ADD_PATH = "/internal/lowcode/normal/app/table/record/add";
const F = D.fields || {};
const T = DATA.task || {};
const TF = T.fields || {};
/* Task owner field: the board derives a defect owner from the task it belongs to */
const TASK_OWNER_FIELD = TF.assignee || "sys.task.assignee";
const P = DATA.project || {};
const PF = P.fields || {};
const STATUSES = Array.isArray(D.statuses) ? D.statuses : ["待启动", "处理中", "已完成", "已验收"];
const LEVELS = Array.isArray(D.levels) ? D.levels : ["S", "A", "B+", "B", "C"];
const LEVEL_COLOR = {"S":"var(--err)", "A":"var(--orange)", "B+":"var(--warn)", "B":"var(--blue)", "C":"var(--hint)"};
const $ = id => document.getElementById(id);
const board = $("board");
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const GRADS = [["#6e56cf", "#a06bff"], ["#2f6df6", "#4fa8ff"], ["#2c9d78", "#54cf9a"], ["#c4633f", "#e0956b"], ["#8e5bd0", "#c07be0"], ["#2a7f9e", "#4cb4cf"]];

const records = new Map();
let tasks = [];
let contractProjects = [];
let currentProject = "";
let currentProjectId = "";
const tx = new Map();
const busy = new Set();
let drag = null;
let marked = null;
let toastTimer = 0;

function textOf(value){
  if(value == null) return "";
  if(Array.isArray(value)) return value.map(textOf).filter(Boolean).join("");
  if(typeof value === "object"){
    if(value.text != null) return String(value.text);
    if(value.name != null) return String(value.name);
    if(value.value != null) return textOf(value.value);
    if(value.id != null) return String(value.id);
    return "";
  }
  return String(value);
}

function personOf(value){
  const arr = Array.isArray(value) ? value : (value && Array.isArray(value.value) ? value.value : []);
  for(const item of arr){
    if(item && typeof item === "object" && item.id){
      return {id: String(item.id), name: String(item.name || item.en_name || item.text || "")};
    }
  }
  return {id: "", name: ""};
}

/* Lookup relation (project etc.): take record id and display text */
function linkOf(value){
  const arr = Array.isArray(value) ? value : (value && Array.isArray(value.value) ? value.value : []);
  for(const item of arr){
    if(item && typeof item === "object" && item.id){
      return {id: String(item.id), name: String(item.text || item.name || item.en_name || "")};
    }
  }
  return {id: "", name: ""};
}

function parseDefect(row){
  if(!row || !row.id) return null;
  const map = {};
  (row.payloadFieldList || []).forEach(f => { if(f && f.name) map[f.name] = f.value; });
  const person = personOf(map[F.assignee]);
  const projLink = linkOf(map[F.project]);
  return {
    id: String(row.id),
    title: textOf(map[F.bug]) || "(no title)",
    code: textOf(map[F.bug_id]),
    taskId: textOf(map[F.task_id]),
    level: textOf(map[F.level]),
    status: textOf(map[F.status]),
    desc: textOf(map[F.description]),
    project: textOf(map[F.project]) || projLink.name,
    projectRecordId: projLink.id,
    assignee: person.id,
    assigneeName: person.name
  };
}

function parseTask(row){
  if(!row || !row.id) return null;
  const map = {};
  (row.payloadFieldList || []).forEach(f => { if(f && f.name) map[f.name] = f.value; });
  const id = textOf(map[TF.task_id]);
  if(!id) return null;
  const owner = personOf(map[TF.assignee || TASK_OWNER_FIELD]);
  return {id: id, name: textOf(map[TF.task]), project: textOf(map[TF.project]),
          ownerId: owner.id, ownerName: owner.name};
}

function parseProjectRow(row){
  if(!row || !row.id) return null;
  const map = {};
  (row.payloadFieldList || []).forEach(f => { if(f && f.name) map[f.name] = f.value; });
  const id = textOf(map[PF.project_id]);
  if(!id) return null;
  return {id: id, recordId: String(row.id), name: textOf(map[PF.project]), unit: textOf(map[PF.unit]), status: textOf(map[PF.status])};
}

async function fetchProjects(){
  if(!P.table_name || !PF.project_id) return [];
  try{
    const rows = await fetchAll(P, [PF.project_id, PF.project, PF.unit_id, PF.unit, PF.status].filter(Boolean));
    const seen = new Set();
    const out = [];
    rows.forEach(row => {
      const p = parseProjectRow(row);
      if(p && !seen.has(p.id)){ seen.add(p.id); out.push(p); }
    });
    return out;
  }catch(err){
    return [];
  }
}

async function fetchTasks(){
  if(!T.table_name || !TF.task_id) return [];
  try{
    const rows = await fetchAll(T, [TF.task_id, TF.task, TF.project, TASK_OWNER_FIELD].filter(Boolean));
    const seen = new Set();
    const out = [];
    rows.forEach(row => {
      const t = parseTask(row);
      if(t && !seen.has(t.id)){ seen.add(t.id); out.push(t); }
    });
    const {compare} = new Intl.Collator("zh", {numeric: true});
    return out.sort((a, b) => compare(a.id, b.id));
  }catch(err){
    return [];
  }
}

function avatarHtml(label, unassigned){
  if(unassigned) return '<span class="ava empty">—</span>';
  const name = String(label || "?");
  const code = Array.from(name.trim())[0] || "?";
  let hash = 0;
  for(const ch of name) hash = (hash * 31 + ch.codePointAt(0)) % 9973;
  const g = GRADS[hash % GRADS.length];
  return '<span class="ava" style="--g1:' + g[0] + ';--g2:' + g[1] + '">' + esc(code.toUpperCase()) + '</span>';
}

function stateHtml(id){
  const t = tx.get(id);
  if(!t) return '<span class="state"></span>';
  return '<span class="state ' + t.cls + '">' + esc(t.text) + '</span>';
}

function cardHtml(r){
  const t = tx.get(r.id);
  const cls = "card-item" + (t ? " " + t.cls : "");
  const lc = LEVEL_COLOR[r.level] || "#8b8b95";
  const code = r.code ? '<span class="code">#' + esc(r.code) + '</span>' : "";
  const tag = r.taskId ? '<span class="tag" title="' + esc(r.taskId) + '">' + esc(r.taskId) + '</span>' : "";
  const desc = r.desc ? '<div class="cd" title="' + esc(r.desc) + '">' + esc(r.desc) + '</div>' : "";
  return '<article class="' + cls + '" data-id="' + esc(r.id) + '" data-status="' + esc(r.status) + '" data-assignee="' + esc(r.assignee) + '" style="--lc:' + lc + '">' +
    '<div class="card-top"><span class="lvl">' + esc(r.level || "-") + '</span>' + code + '</div>' +
    '<div class="ct">' + esc(r.title) + '</div>' +
    '<div class="cmeta">' + tag + stateHtml(r.id) + '</div>' +
    desc +
    '</article>';
}

function legendHtml(){
  return '<span>Severity</span>' +
    LEVELS.map(l => '<span class="lg"><i class="dia" style="background:' + (LEVEL_COLOR[l] || "#8b8b95") + '"></i>' + esc(l) + '</span>').join("");
}

function render(){
  const people = new Map();
  const totals = new Map(STATUSES.map(status => [status, 0]));
  const unknown = [];
  function person(value, label){
    if(!people.has(value)) people.set(value, {value, label, unassigned: !value, count: 0, cells: new Map()});
    return people.get(value);
  }
  for(const r of records.values()){
    if(currentProject && r.project !== currentProject) continue;
    const p = person(r.assignee || "", r.assigneeName || "Unassigned");
    p.count++;
    if(!totals.has(r.status)){
      unknown.push(r);
      continue;
    }
    totals.set(r.status, totals.get(r.status) + 1);
    if(!p.cells.has(r.status)) p.cells.set(r.status, []);
    p.cells.get(r.status).push(r);
  }
  const parts = ['<div class="hcell corner">Owner</div>'];
  STATUSES.forEach((status, i) => {
    const total = totals.get(status);
    parts.push('<div class="hcell st" data-i="' + i + '"><span class="nm">' + esc(status) +
      '</span><span class="n">' + total + '</span></div>');
  });
  const sorted = [...people.values()].sort((a,b) => a.unassigned - b.unassigned || a.label.localeCompare(b.label, "zh"));
  sorted.forEach(p => {
    parts.push('<div class="rowhead' + (p.unassigned ? " unassigned" : "") + '">' +
      avatarHtml(p.label, p.unassigned) +
      '<span class="rh-txt"><b title="' + esc(p.label) + '">' + esc(p.label) + '</b><span>' + p.count + ' defects</span></span>' +
      '</div>');
    STATUSES.forEach(status => {
      const cards = (p.cells.get(status) || []).sort((a,b) => a.code.localeCompare(b.code, "zh")).map(cardHtml).join("");
      parts.push('<div class="cell" data-status="' + esc(status) + '" data-assignee="' + esc(p.value) + '">' + cards + '</div>');
    });
  });
  board.innerHTML = parts.join("");
  renderUnknown(unknown);
}

function renderUnknown(unknown){
  $("unknownBox").classList.toggle("hidden", unknown.length === 0);
  $("unknownCount").textContent = String(unknown.length);
  $("unknownCells").innerHTML = unknown.map(r =>
    '<div class="cell" data-status="' + esc(r.status) + '" data-assignee="' + esc(r.assignee) + '">' +
    '<div class="u-status">' + esc(r.status || "Empty status") + '</div>' + cardHtml(r) + '</div>'
  ).join("");
}

function paintState(id){
  const card = board.querySelector('.card-item[data-id="' + id + '"]') ||
               $("unknownCells").querySelector('.card-item[data-id="' + id + '"]');
  if(!card) return;
  const t = tx.get(id);
  card.classList.toggle("saving", !!t && t.cls === "saving");
  card.classList.toggle("err", !!t && t.cls === "err");
  const el = card.querySelector(".state");
  if(el){
    el.className = "state " + (t ? t.cls : "");
    el.textContent = t ? t.text : "";
  }
}

function conn(text, kind){
  const el = $("connBar");
  el.textContent = text;
  el.className = "conn" + (kind ? " " + kind : "");
}

if(typeof window !== "undefined" && window.addEventListener){
  window.addEventListener("timus:local-down", () => {
    conn("Local service stopped or restarted — reopen with open.py to verify the save.", "err");
  });
}

function toast(message, kind){
  const el = $("toast");
  el.textContent = message;
  el.classList.remove("hidden");
  el.classList.toggle("ok", kind === "ok");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 4500);
}

__API_JS__

function fetchAll(cfg,names){
  return readRows(cfg.app_name,cfg.table_name,names,cfg.page_size);
}

function showDefects(rows){
  records.clear();
  tx.clear();
  /* Owner: keep the defect owner when it matches a member, otherwise take the owner of the linked task */
  const owners = new Map(tasks.map(t => [String(t.id), t]));
  const roster = new Map();
  (memberCache || []).forEach(m => {
    if(m.id) roster.set("id:" + m.id, m);
    if(m.name) roster.set("name:" + m.name, m);
  });
  for(const row of rows){
    const item = parseDefect(row);
    if(!item) continue;
    const hit = (item.assignee && roster.get("id:" + item.assignee)) ||
                (item.assigneeName && roster.get("name:" + item.assigneeName));
    if(hit){
      item.assignee = hit.id || item.assignee;
      item.assigneeName = hit.name || item.assigneeName;
    }else{
      const task = owners.get(String(item.taskId || ""));
      if(task && task.ownerId){ item.assignee = task.ownerId; item.assigneeName = task.ownerName; }
    }
    records.set(item.id, item);
  }
  render();
  renderCards();
}

async function loadDefects(){
  board.inert = true;
  conn("Loading…", "");
  try{
    showDefects(await fetchAll(D, [F.bug, F.bug_id, F.task_id, F.level, F.status, F.description, F.project, F.assignee]));
    conn("Connected · " + records.size + " defects", "ok");
  }catch(err){
    conn("Failed to load: " + err.message, "err");
    toast("Failed to load: " + err.message);
  }finally{
    board.inert = false;
  }
}

function cellAt(x, y){
  const el = document.elementFromPoint(x, y);
  return el ? el.closest(".cell") : null;
}

function markCell(x, y){
  const cell = cellAt(x, y);
  if(cell === marked) return;
  if(marked) marked.classList.remove("drop");
  marked = cell;
  if(marked) marked.classList.add("drop");
}

function startDrag(){
  const card = drag.card;
  drag.active = true;
  drag.ghost = document.createElement("div");
  drag.ghost.id = "ghost";
  drag.ghost.textContent = card.querySelector(".ct").textContent;
  drag.ghost.style.width = Math.max(160, card.offsetWidth) + "px";
  document.body.appendChild(drag.ghost);
  card.classList.add("dragging");
  document.body.classList.add("dragging");
}

function moveGhost(x, y){
  if(!drag || !drag.ghost) return;
  drag.ghost.style.transform = "translate(" + (x + 10) + "px," + (y + 10) + "px)";
}

function endDrag(){
  if(!drag) return;
  if(drag.ghost && drag.ghost.parentNode) drag.ghost.parentNode.removeChild(drag.ghost);
  if(drag.card) drag.card.classList.remove("dragging");
  if(marked) marked.classList.remove("drop");
  document.body.classList.remove("dragging");
  marked = null;
  drag = null;
}

function scheduleClear(id){
  setTimeout(() => {
    const cur = tx.get(id);
    if(cur && cur.cls === "ok"){
      tx.delete(id);
      paintState(id);
    }
  }, 2200);
}

async function flushStatus(rec, status){
  busy.add(rec.id);
  const prev = rec.status;
  rec.status = status;
  try{
    tx.set(rec.id, {cls: "saving", text: "Saving…"});
    render();
    await apiPost(EDIT_PATH, {
      appName: D.app_name,
      tableName: D.table_name,
      record: {id: rec.id, payloadFieldList: [{name: F.status, value: rec.status}]}
    });
    tx.set(rec.id, {cls: "ok", text: "Saved"});
    paintState(rec.id);
    scheduleClear(rec.id);
  }catch(err){
    rec.status = prev;
    tx.set(rec.id, {cls: "err", text: "Failed: reverted"});
    render();
    const title = String(rec.title || "").trim();
    const shortTitle = title.length > 18 ? title.slice(0, 18) + "…" : title;
    toast("Save failed (" + (shortTitle || rec.id) + "): " + err.message);
  }finally{
    busy.delete(rec.id);
  }
}

function onDown(event){
  if(!READY || creating || board.inert) return;
  if(event.pointerType === "mouse" && event.button !== 0) return;
  const card = event.target.closest(".card-item");
  if(!card) return;
  drag = {card: card, id: card.dataset.id, x0: event.clientX, y0: event.clientY, active: false, ghost: null};
  event.preventDefault();
}

function onMove(event){
  if(!drag) return;
  if(!drag.active){
    const dx = event.clientX - drag.x0;
    const dy = event.clientY - drag.y0;
    if(Math.sqrt(dx * dx + dy * dy) < 6) return;
    startDrag();
  }
  event.preventDefault();
  moveGhost(event.clientX, event.clientY);
  markCell(event.clientX, event.clientY);
}

function onUp(event){
  if(!drag) return;
  const active = drag.active;
  const rec = records.get(drag.id);
  const cell = active ? cellAt(event.clientX, event.clientY) : null;
  const target = cell ? {status: cell.dataset.status, assignee: cell.dataset.assignee} : null;
  endDrag();
  if(!active || !target || !rec){
    if(!active && rec) openDetail(rec);
    return;
  }
  if(STATUSES.indexOf(target.status) < 0){
    toast("Can only drop into a status column: " + STATUSES.join(" / "));
    return;
  }
  if((target.assignee || "") !== (rec.assignee || "")){
    toast("The owner is linked automatically and cannot be changed manually");
  }
  if(target.status !== rec.status && !busy.has(rec.id)) flushStatus(rec, target.status);
}

function toggleUnknown(){
  const grid = $("unknownCells");
  const hide = !grid.classList.contains("hidden");
  grid.classList.toggle("hidden", hide);
  $("btnToggleUnknown").textContent = hide ? "Expand" : "Collapse";
}

/* ---------- Create defect: task lanes on the left; click to append a defect, one round can span multiple tasks ---------- */
let createTask = "";
let createRows = [];
let creating = false;
let createOpen = false;

function blankCreateRow(taskId){
  return {task: taskId || "", level: LEVELS[0] || "", bug: "", desc: ""};
}
function createCandidates(){
  return tasks.filter(t => !currentProject || t.project === currentProject);
}
function setCreateHint(text){
  $("createHint").textContent = text || "";
}
/* Task name is split by - as "customer requirement-specialty subcontract-system module-module structure-process detail-version".
   When segments are insufficient, pad from right to left; title is "process detail: version"; four-level structure collapses into groups, checking a task adds one defect. */
const TASK_LEVELS = [
  {key: "need", label: "Customer requirement"},
  {key: "sub", label: "Subcontract"},
  {key: "module", label: "System module"},
  {key: "struct", label: "Module structure"}
];
let createQuery = "";
const collapsedGroups = new Set();
const collator = new Intl.Collator("zh", {numeric: true});

function parseTaskName(name){
  const raw = String(name == null ? "" : name).trim();
  const parts = raw ? raw.split("-").map(p => p.trim()).filter(Boolean) : [];
  const pick = offset => (parts.length > offset ? parts[parts.length - 1 - offset] : "");
  return {
    need: pick(5), sub: pick(4), module: pick(3), struct: pick(2), item: pick(1), version: pick(0),
    parts, raw
  };
}
function taskTitle(vm){
  return vm.item || vm.raw || "Untitled task";
}
function resetCreateFilters(){
  createQuery = "";
  collapsedGroups.clear();
  const search = $("createSearch");
  if(search) search.value = "";
}
function countRowsFor(taskId){
  return createRows.reduce((n, r) => n + (r.task === taskId ? 1 : 0), 0);
}
function createItems(){
  const tokens = createQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return createCandidates()
    .map(task => ({task, vm: parseTaskName(task.name), queued: countRowsFor(task.id)}))
    .filter(item => !tokens.length || tokens.every(tok => item.vm.raw.toLowerCase().includes(tok)));
}
function taskGroups(items){
  const root = {key: "", level: -1, label: "", children: [], items: []};
  items.forEach(item => {
    let node = root;
    TASK_LEVELS.forEach((lv, level) => {
      const label = item.vm[lv.key];
      if(!label) return; /* Skip a level that is missing instead of creating an "Uncategorized" shell */
      let child = node.children.find(c => c.label === label);
      if(!child){
        child = {key: node.key + "|" + label, level, label, children: [], items: []};
        node.children.push(child);
      }
      node = child;
    });
    node.items.push(item);
  });
  return root;
}
function groupLeaves(node){
  return node.items.length + node.children.reduce((n, child) => n + groupLeaves(child), 0);
}
function taskRowHtml(item){
  const queued = item.queued;
  return '<button type="button" class="task-item' + (queued ? " selected" : "") + '" role="checkbox"' +
    ' aria-checked="' + (queued ? "true" : "false") + '" data-tid="' + esc(item.task.id) +
    '" title="' + esc(item.vm.raw) + '">' +
    '<i class="tick" aria-hidden="true">' + (queued ? "✓" : "") + '</i>' +
    '<b>' + esc(item.task.id) + '</b>' +
    '<span class="task-title">' + esc(taskTitle(item.vm)) + '</span>' +
    (queued ? '<em title="Added ' + queued + ' items">' + queued + '</em>' : "") +
    '</button>';
}
function groupsHtml(node, out){
  node.children
    .slice()
    .sort((a, b) => collator.compare(a.label, b.label))
    .forEach(child => {
      const closed = !createQuery && collapsedGroups.has(child.key);
      out.push('<button type="button" class="tg-head l' + child.level + '" data-g="' + esc(child.key) + '" aria-expanded="' +
        (closed ? "false" : "true") + '"><i class="tg-caret">' + (closed ? "▸" : "▾") + '</i>' +
        '<span>' + esc(child.label) + '</span><em>' + groupLeaves(child) + '</em></button>');
      if(!closed) groupsHtml(child, out);
    });
  node.items.forEach(item => out.push(taskRowHtml(item)));
  return out;
}
function renderCreateTasks(){
  const items = createItems();
  const total = createCandidates().length;
  const selected = new Set(createRows.map(r => r.task)).size;
  $("createTaskCount").textContent = (items.length === total ? total : items.length + "/" + total) +
    " tasks · selected " + selected;
  const html = groupsHtml(taskGroups(items), []);
  $("createTaskList").innerHTML = html.length ? html.join("") : '<div class="task-empty">No matching tasks</div>';
  renderCreateRows();
}
function renderCreateRows(){
  const box = $("defectRows");
  box.innerHTML = "";
  if(!createRows.length){
    const empty = document.createElement("div");
    empty.className = "rows-empty";
    empty.textContent = "Check tasks below to add defects; you can check several tasks in a row";
    box.appendChild(empty);
  }
  createRows.forEach((row, i) => {
    const line = document.createElement("div");
    line.className = "defect-row";
    const tid = document.createElement("span");
    tid.className = "tid"; tid.textContent = row.task; tid.title = row.task;
    const lv = document.createElement("select");
    lv.className = "lv";
    lv.setAttribute("aria-label", "Issue severity");
    lv.innerHTML = LEVELS.map(l => '<option value="' + esc(l) + '"' + (l === row.level ? " selected" : "") + '>' + esc(l) + '</option>').join("");
    lv.onchange = () => { row.level = lv.value; };
    const bug = document.createElement("input");
    bug.className = "bug"; bug.placeholder = "One-line defect summary"; bug.value = row.bug;
    bug.setAttribute("aria-label", "Defect");
    bug.oninput = () => { row.bug = bug.value; setCreateHint(""); };
    const del = document.createElement("button");
    del.type = "button"; del.className = "del"; del.textContent = "×"; del.title = "Delete this defect";
    del.setAttribute("aria-label", "Delete this defect");
    del.onclick = () => removeCreateRow(i);
    line.appendChild(tid); line.appendChild(lv); line.appendChild(bug); line.appendChild(del);
    box.appendChild(line);
  });
  const selected = new Set(createRows.map(r => r.task)).size;
  $("createSummary").textContent = selected + " tasks selected · " + createRows.length + " to create";
  $("btnSubmitCreate").disabled = !createRows.length;
  $("btnSubmitCreate").textContent = createRows.length > 1 ? "Create " + createRows.length + " items" : "Create";
}
function focusLastBug(){
  const bugs = $("defectRows").querySelectorAll ? $("defectRows").querySelectorAll(".bug") : [];
  const last = bugs[bugs.length - 1];
  if(last && last.focus) last.focus();
}
function removeCreateRow(index){
  createRows.splice(index, 1);
  renderCreateTasks();
  setCreateHint("");
}
function clearCreateRows(){
  if(!createRows.length) return;
  createRows = [];
  renderCreateTasks();
  setCreateHint("");
}
/* Multi-select: each task maps to one defect on the right; checking appends a row, clicking the task again removes that row */
function pickCreateTask(id){
  if(!id) return;
  const index = createRows.findIndex(r => r.task === id);
  if(index >= 0){ removeCreateRow(index); return; }
  createRows.push(blankCreateRow(id));
  createTask = id;
  renderCreateTasks();
  setCreateHint("");
  focusLastBug();
}

function createPageOpen(){
  return createOpen;
}

/* Create page full-screen workspace: hide top project bar so content sits at the top */
function setCreateMode(on){
  const body = typeof document !== "undefined" ? document.body : null;
  if(body && body.classList) body.classList.toggle("create-mode", !!on);
}

function openCreate(){
  if(!READY){
    toast("Read-only mode — cannot create defects");
    return;
  }
  createTask = "";
  createRows = [];
  resetCreateFilters();
  renderCreateTasks();
  setCreateHint(tasks.length ? "" : "Task progress did not load — refresh and try again");
  $("homeView").classList.add("hidden");
  $("detailView").classList.add("hidden");
  $("createView").classList.remove("hidden");
  $("createSub").textContent = [currentProject, currentProjectId].filter(Boolean).join(" · ");
  createOpen = true;
  setCreateMode(true);
  $("createTitle").focus();
}

function closeCreate(){
  if(!createOpen) return;
  createOpen = false;
  setCreateMode(false);
  $("createView").classList.add("hidden");
  route();
}

async function createDefects(){
  if(creating) return;
  if(busy.size) return toast("Wait for the pending status save to finish");
  if(!createRows.length) return setCreateHint("Select a task on the left first");
  const rows = createRows.map(r => ({
    task: r.task || "",
    level: r.level || LEVELS[0] || "",
    bug: String(r.bug || "").trim(),
    desc: String(r.desc || "").trim()
  }));
  if(rows.some(r => !r.task)) return setCreateHint("Select a task on the left first");
  if(rows.some(r => !r.bug)) return setCreateHint("Defect cannot be empty");
  const btn = $("btnSubmitCreate");
  creating = true;
  btn.disabled = true;
  $("btnCreateDefect").disabled = true;
  let ok = 0;
  const failed = [], done = new Set();
  for(let i = 0; i < rows.length; i++){
    const row = rows[i];
    $("createHint").textContent = "Creating " + (i + 1) + "/" + rows.length + "…";
    const list = [
      {name: F.task_id, value: [{text: row.task, type: "text"}]},
      {name: F.level, value: row.level},
      {name: F.bug, value: [{text: row.bug, type: "text"}]}
    ];
    if(row.desc) list.push({name: F.description, value: [{text: row.desc, type: "text"}]});
    try{
      await apiPost(ADD_PATH, {appName: D.app_name, tableName: D.table_name, record: {payloadFieldList: list}});
      ok++; done.add(i);
    }catch(err){
      failed.push(row.task + " " + row.bug + "：" + err.message);
    }
  }
  btn.disabled = false;
  $("btnCreateDefect").disabled = false;
  creating = false;
  if(failed.length){
    /* Failed rows stay in the dialog for retry; successful ones are removed from the list */
    createRows = createRows.filter((_, i) => !done.has(i));
    renderCreateTasks();
    $("createHint").textContent = "Created " + ok + " items; failed: " + failed.join("; ");
  }else{
    closeCreate();
    toast("Created " + ok + " defects, refreshing…", "ok");
  }
  if(ok) await loadDefects();
}

let detailRec = null;
let memberCache = null;
let detailProjectBase = "";

async function fetchMembers(){
  if(memberCache) return memberCache;
  const MBR = DATA.member || {};
  const MF = MBR.fields || {};
  if(!MBR.table_name || !MF.member) return (memberCache = []);
  try{
    const rows = await fetchAll(MBR, [MF.member, MF.member_id, MF.unit_id, MF.unit, MF.role].filter(Boolean));
    const out = [], seen = new Set();
    rows.forEach(row => {
      const map = {};
      (row.payloadFieldList || []).forEach(f => { if(f && f.name) map[f.name] = f.value; });
      const person = personOf(map[MF.member]);
      const key = person.id || person.name;
      if(!key || seen.has(key)) return;
      seen.add(key);
      out.push({id: person.id, name: person.name || "Untitled", unit: textOf(map[MF.unit]), role: textOf(map[MF.role])});
    });
    out.sort((a, b) => String(a.name).localeCompare(String(b.name), "zh"));
    memberCache = out;
  }catch(err){
    memberCache = [];
  }
  return memberCache;
}

function detailRow(label, inner){
  return '<div class="df-row"><span class="df-label">' + esc(label) + '</span><span class="df-ctrl">' + inner + '</span></div>';
}
function selectHtml(field, options, value){
  return '<select class="df-input" data-field="' + field + '">' +
    options.map(o => '<option value="' + esc(o.value) + '"' + (String(o.value) === String(value) ? ' selected' : '') + '>' + esc(o.label) + '</option>').join("") +
    '</select>';
}

async function openDetail(rec){
  detailRec = rec;
  $("detailTitle").textContent = rec.title || "Defect details";
  $("detailSub").textContent = rec.code ? ("Defect ID " + rec.code) : "";
  $("detailBody").innerHTML = '<div class="df-loading">Loading…</div>';
  $("detailMask").classList.remove("hidden");

  const members = await fetchMembers();
  if(detailRec !== rec) return;

  const taskOpts = [{value: "", label: "(Not linked)"}];
  const taskSeen = new Set([""]);
  tasks.forEach(t => { if(t.id && !taskSeen.has(t.id)){ taskSeen.add(t.id); taskOpts.push({value: t.id, label: t.id + (t.name ? " · " + t.name : "")}); } });
  if(rec.taskId && !taskSeen.has(rec.taskId)) taskOpts.push({value: rec.taskId, label: rec.taskId});

  const projOpts = [{value: "", label: "(None)"}];
  const projSeen = new Set([""]);
  contractProjects.forEach(p => {
    const v = p.recordId || p.id;
    if(v && !projSeen.has(v)){ projSeen.add(v); projOpts.push({value: v, label: p.name || p.id}); }
  });
  let projValue = rec.projectRecordId || "";
  if(!projValue && rec.project){
    const hit = contractProjects.find(p => String(p.name) === String(rec.project) || String(p.id) === String(rec.project));
    if(hit) projValue = hit.recordId || hit.id;
  }
  if(projValue && !projSeen.has(projValue)) projOpts.push({value: projValue, label: rec.project || projValue});
  detailProjectBase = projValue;

  const memOpts = [{value: "", label: "Unassigned"}];
  const memSeen = new Set([""]);
  members.forEach(m => { if(m.id && !memSeen.has(m.id)){ memSeen.add(m.id); memOpts.push({value: m.id, label: m.name + (m.role ? " · " + m.role : "")}); } });
  if(rec.assignee && !memSeen.has(rec.assignee)) memOpts.push({value: rec.assignee, label: rec.assigneeName || rec.assignee});

  $("detailBody").innerHTML =
    detailRow("Defect", '<input class="df-input" data-field="title" value="' + esc(rec.title || "") + '">') +
    detailRow("Task", selectHtml("taskId", taskOpts, rec.taskId || "")) +
    detailRow("Project", selectHtml("project", projOpts, projValue)) +
    detailRow("Severity", selectHtml("level", LEVELS.map(l => ({value: l, label: l})), rec.level || "")) +
    detailRow("Status", selectHtml("status", STATUSES.map(s => ({value: s, label: s})), rec.status || "")) +
    detailRow("Owner", selectHtml("assignee", memOpts, rec.assignee || "")) +
    detailRow("Description", '<textarea class="df-input df-area" data-field="desc" rows="3">' + esc(rec.desc || "") + '</textarea>');
}

function closeDetail(){
  $("detailMask").classList.add("hidden");
  detailRec = null;
}

async function saveDetail(){
  if(!READY) return toast("Read-only mode — cannot save");
  const rec = detailRec;
  if(!rec || busy.size) return;
  const get = field => {
    const el = $("detailBody").querySelector('[data-field="' + field + '"]');
    return el ? String(el.value || "").trim() : "";
  };
  const title = get("title");
  if(!title) return toast("Defect cannot be empty");
  const list = [];
  if(title !== (rec.title || "")) list.push({name: F.bug, value: [{text: title, type: "text"}]});
  const taskId = get("taskId");
  if(taskId !== (rec.taskId || "")) list.push({name: F.task_id, value: [{text: taskId, type: "text"}]});
  const projectId = get("project");
  if(projectId !== detailProjectBase) list.push({name: F.project, value: projectId ? [{id: projectId}] : []});
  const level = get("level");
  if(level && level !== (rec.level || "")) list.push({name: F.level, value: level});
  const status = get("status");
  if(status && status !== (rec.status || "")) list.push({name: F.status, value: status});
  const assignee = get("assignee");
  if(assignee !== (rec.assignee || "")) list.push({name: F.assignee, value: assignee ? [{id: assignee}] : []});
  const desc = get("desc");
  if(desc !== (rec.desc || "")) list.push({name: F.description, value: [{text: desc, type: "text"}]});

  if(!list.length){ closeDetail(); toast("No changes", "ok"); return; }

  const btn = $("btnSaveDetail");
  btn.disabled = true;
  btn.textContent = "Saving…";
  try{
    await apiPost(EDIT_PATH, {appName: D.app_name, tableName: D.table_name, record: {id: rec.id, payloadFieldList: list}});
    toast("Saved", "ok");
    closeDetail();
    await loadDefects();
  }catch(err){
    toast("Save failed: " + err.message);
  }finally{
    btn.disabled = false;
    btn.textContent = "Save";
  }
}

/* ---------- Project card home ⇄ quality management detail (same structure as task progress page) ---------- */
function projectKey(p){ return p.id || p.name; }
function projectNo(p){
  const m = String((p && p.id) || "").match(/\d+/g);
  return m ? Number(m[m.length - 1]) : NaN;
}
function compareProjectNoDesc(a, b){
  const na = projectNo(a), nb = projectNo(b);
  if(!isNaN(na) && !isNaN(nb) && na !== nb) return nb - na;
  return String((b && b.id) || "").localeCompare(String((a && a.id) || ""), "zh-Hans-CN", {numeric: true, sensitivity: "base"});
}
function cardProjects(){
  const list = contractProjects.slice();
  const seen = new Set(list.map(p => p.name));
  const add = name => {
    if(name && !seen.has(name)){ seen.add(name); list.push({id: "", name: name, unit: "", status: ""}); }
  };
  records.forEach(r => add(r.project));
  tasks.forEach(t => add(t.project));
  return list;
}
function findProject(pid){
  if(!pid) return null;
  return cardProjects().find(p => projectKey(p) === pid) || null;
}
function defectStatsOf(name){
  let count = 0, open = 0, severe = 0;
  const top = LEVELS[0];
  for(const r of records.values()){
    if(r.project !== name) continue;
    count++;
    const si = STATUSES.indexOf(r.status);
    if(si < 0 || si < STATUSES.length - 1) open++;
    if(top && r.level === top) severe++;
  }
  return {count: count, open: open, severe: severe};
}
function renderCards(){
  const box = $("projectCards");
  if(!box || typeof document.createElement !== "function") return;
  box.textContent = "";
  const input = $("projectSearch");
  const q = String((input && input.value) || "").trim().toLowerCase();
  const list = cardProjects().filter(p => {
    if(!q) return true;
    return [p.name, p.id, p.unit, p.status].some(v => String(v || "").toLowerCase().indexOf(q) >= 0);
  }).sort(compareProjectNoDesc);
  if(!list.length){
    const p = document.createElement("p");
    p.className = "empty-state";
    p.textContent = cardProjects().length ? "No matching projects" : "No active signed projects";
    box.appendChild(p);
    return;
  }
  list.forEach(project => {
    const s = defectStatsOf(project.name);
    const name = project.name || "Untitled project";
    const initial = Array.from(String(name).trim())[0] || "?";
    const card = document.createElement("article");
    card.className = "project-card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.dataset.pid = projectKey(project);
    card.setAttribute("aria-label", "View defects of \"" + name + "\"");

    const head = document.createElement("div");
    head.className = "project-head";
    const avatar = document.createElement("span");
    avatar.className = "project-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = initial.toUpperCase();
    head.appendChild(avatar);

    const title = document.createElement("div");
    title.className = "project-title";
    const h = document.createElement("h3");
    const nameEl = document.createElement("span");
    nameEl.className = "project-name";
    nameEl.textContent = name;
    h.appendChild(nameEl);
    const countEl = document.createElement("span");
    countEl.className = "project-count";
    countEl.textContent = String(s.count || 0);
    countEl.setAttribute("aria-label", (s.count || 0) + " defects");
    h.appendChild(countEl);
    title.appendChild(h);

    const meta = document.createElement("p");
    meta.className = "project-meta";
    meta.textContent = (project.id || "No ID") + " · " + (project.unit || "No delivery unit assigned");
    title.appendChild(meta);
    head.appendChild(title);
    card.appendChild(head);

    const foot = document.createElement("div");
    foot.className = "project-foot";
    const enter = document.createElement("span");
    enter.className = "project-enter";
    enter.textContent = "Defects";
    foot.appendChild(enter);
    card.appendChild(foot);
    box.appendChild(card);
  });
}
function showHome(){
  createOpen = false;
  setCreateMode(false);
  $("homeView").classList.remove("hidden");
  $("detailView").classList.add("hidden");
  $("createView").classList.add("hidden");
  $("backBtn").classList.add("hidden");
  $("titleDivider").classList.add("hidden");
  $("pageTitle").textContent = "Quality management";
  $("pageSub").classList.add("hidden");
  renderCards();
}
function showDetail(project){
  createOpen = false;
  setCreateMode(false);
  $("homeView").classList.add("hidden");
  $("detailView").classList.remove("hidden");
  $("createView").classList.add("hidden");
  $("backBtn").classList.remove("hidden");
  $("titleDivider").classList.remove("hidden");
  $("pageTitle").textContent = project.name || "Quality management";
  const sub = $("pageSub");
  sub.textContent = [project.id, project.unit].filter(Boolean).join(" · ");
  sub.classList.remove("hidden");
  currentProject = project.name || "";
  currentProjectId = project.id || "";
  render();
}
function hashProject(){
  const m = String(location.hash || "").match(/#project=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}
function route(){
  const project = findProject(hashProject());
  if(project){ showDetail(project); return; }
  if(location.hash){
    try{ history.replaceState(null, "", location.pathname + location.search); }catch(err){}
  }
  showHome();
}

function init(){
  board.style.setProperty("--cols", String(STATUSES.length));
  $("legend").innerHTML = legendHtml();
  $("btnCreateDefect").onclick = openCreate;
  $("btnToggleUnknown").onclick = toggleUnknown;
  $("btnCloseCreate").onclick = closeCreate;
  $("btnCloseDetail").onclick = closeDetail;
  $("btnCancelDetail").onclick = closeDetail;
  $("btnSaveDetail").onclick = saveDetail;
  $("btnSubmitCreate").onclick = createDefects;
  $("btnClearRows").onclick = clearCreateRows;
  /* Task tree uses event delegation: collapsing groups and checking tasks need no rebind after re-render */
  $("createTaskList").addEventListener("click", event => {
    const target = event.target && event.target.closest ? event.target : null;
    if(!target) return;
    const head = target.closest("[data-g]");
    if(head){
      const key = head.dataset.g;
      if(collapsedGroups.has(key)) collapsedGroups.delete(key); else collapsedGroups.add(key);
      renderCreateTasks();
      return;
    }
    const item = target.closest(".task-item");
    if(item && item.dataset.tid) pickCreateTask(item.dataset.tid);
  });
  $("createSearch").addEventListener("input", event => {
    createQuery = event.target.value || "";
    renderCreateTasks();
  });
  $("btnBackCreate").onclick = closeCreate;
  $("detailMask").addEventListener("pointerdown", event => {
    if(event.target === $("detailMask")) closeDetail();
  });
  document.addEventListener("keydown", event => {
    if((event.metaKey || event.ctrlKey) && event.key === "Enter" && createPageOpen()){
      event.preventDefault();
      createDefects();
      return;
    }
    if(event.key !== "Escape") return;
    if(createPageOpen()) closeCreate();
    if(!$("detailMask").classList.contains("hidden")) closeDetail();
  });
  document.addEventListener("pointerdown", onDown);
  document.addEventListener("pointermove", onMove, {passive: false});
  document.addEventListener("pointerup", onUp);
  document.addEventListener("pointercancel", endDrag);
  /* Project card list ⇄ detail: hash driven */
  $("backBtn").addEventListener("click", event => {
    event.preventDefault();
    if(location.hash) location.hash = "";
    else route();
  });
  $("projectCards").addEventListener("click", event => {
    const card = event.target.closest && event.target.closest(".project-card");
    if(!card || !card.dataset.pid) return;
    location.hash = "project=" + encodeURIComponent(card.dataset.pid);
  });
  $("projectCards").addEventListener("keydown", event => {
    if(event.key !== "Enter" && event.key !== " ") return;
    const card = event.target.closest && event.target.closest(".project-card");
    if(!card || !card.dataset.pid) return;
    event.preventDefault();
    location.hash = "project=" + encodeURIComponent(card.dataset.pid);
  });
  $("projectSearch").addEventListener("input", renderCards);
  window.addEventListener("hashchange", route);
  $("btnCreateDefect").disabled = true;
  if(DATA.seed?.length || !READY) showDefects(DATA.seed || []);
  if(!READY){
    conn("Read-only · not connected to platform", "warn");
    route();
    return;
  }
  route();
  /* Tasks and members first: the board resolves each defect owner against them */
  Promise.all([fetchTasks(), fetchProjects(), fetchMembers()]).then(([rows, projs]) => {
    tasks = rows;
    contractProjects = projs;
    renderCards();
    route();
    $("btnCreateDefect").disabled = false;
    return loadDefects();
  });
}

init();
