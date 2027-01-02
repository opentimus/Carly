// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const DATA = __DATA_JSON__;
const B = DATA.board || {};
const CRED = (typeof window !== "undefined" && window.__TIMUS_CRED__) || null;
const LOCAL_PAGE = window.__TIMUS_LOCAL__ === true;
const READY = LOCAL_PAGE || !!(CRED && CRED.apiBase && CRED.token);
const PAGE_PATH = "/internal/lowcode/normal/app/table/record/page";
const EDIT_PATH = "/internal/lowcode/normal/app/table/record/edit";
const ADD_PATH = "/internal/lowcode/normal/app/table/record/add";
const DEL_PATH = "/internal/lowcode/normal/app/table/record/delete";
const F = B.fields || {};
const HAS_POINTS = !!F.points;
const HAS_UNIT = !!F.unit;
const HAS_CREATED = !!F.created;
const HAS_PRIORITY = !!F.priority;
const STATUSES = Array.isArray(B.statuses) ? B.statuses : [];
/* Status values are data (the Chinese option names); their labels come from the pack's option_i18n. */
const LANG = (typeof window !== "undefined" && window.__LANG__) || "zh";
const STATUS_I18N = (B.status_i18n && typeof B.status_i18n === "object") ? B.status_i18n : {};
function statusLabel(status){
  const row = status ? STATUS_I18N[status] : null;
  const text = row && typeof row === "object" ? row[LANG] : "";
  return text || status || "";
}
const HIDDEN_STATUSES = new Set(["已验收"]);
const BOARD_STATUSES = STATUSES.filter(s => !HIDDEN_STATUSES.has(s));
const COLLAPSE_STATUS = "已完成";
const COLLAPSE_LIMIT = 3;
const expandedCells = new Set();
const MT = B.member_table || null;
const UT = B.unit_table || null;
const ORPHAN = "__none__";
let MEMBERS = Array.isArray(B.members) ? B.members : [];
let UNITS = [];
const UNIT_KEY = "carly.todo.unit";
function savedUnit(){ try{return localStorage.getItem(UNIT_KEY) || "";}catch(e){return "";} }
function saveUnit(v){ try{ if(v) localStorage.setItem(UNIT_KEY, v); else localStorage.removeItem(UNIT_KEY); }catch(e){} }
let currentUnit = savedUnit();
const PAGE_SIZE = Number(B.page_size) || 50;
const $ = id => document.getElementById(id);
const board = $("board");
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const MEMBER_NAME = {};
function syncMemberNames(){ MEMBERS.forEach(m => { if(m.value) MEMBER_NAME[m.value] = m.label; }); }
syncMemberNames();

let records = new Map();
const tx = new Map();
const saved = new Map();
const busy = new Set();
let drag = null;
let marked = null;
let toastTimer = 0;

function textOf(value){
  if(Array.isArray(value)){
    return value.map(item => {
      if(item == null) return "";
      if(typeof item === "object") return item.text != null ? item.text : (item.name != null ? item.name : (item.id || ""));
      return String(item);
    }).filter(Boolean).join("");
  }
  return value == null ? "" : String(value);
}

function firstId(value){
  if(!Array.isArray(value)) return "";
  for(const item of value){
    if(item && typeof item === "object" && item.id) return String(item.id);
  }
  return "";
}

function numText(value){
  if(value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function shortDate(value){
  const text = String(value == null ? "" : value).trim();
  if(!text) return "";
  const m = text.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if(m) return ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2);
  const num = Number(text);
  if(Number.isFinite(num) && num > 1e9){
    const d = new Date(num < 1e12 ? num * 1000 : num);
    if(!isNaN(d.getTime())){
      return ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    }
  }
  return "";
}

function parseRow(id, map){
  if(!id) return null;
  const assigneeValue = map[F.assignee];
  const assignee = firstId(assigneeValue);
  if(assignee && !MEMBER_NAME[assignee]){
    const named = Array.isArray(assigneeValue) ? assigneeValue.find(x => x && x.id === assignee) : null;
    if(named && named.name) MEMBER_NAME[assignee] = named.name;
  }
  const unitText = HAS_UNIT ? textOf(map[F.unit]).trim() : "";
  return {
    id: String(id),
    task: textOf(map[F.task]) || "(no title)",
    status: textOf(map[F.status]),
    assignee: assignee,
    points: HAS_POINTS ? numText(map[F.points]) : null,
    unitText: unitText,
    code: textOf(map[F.task_id]),
    created: HAS_CREATED ? textOf(map[F.created]).trim() : "",
    priority: HAS_PRIORITY ? textOf(map[F.priority]).trim() : ""
  };
}

function unitNameOf(id){
  const unit = UNITS.find(u => u.id === id);
  return unit ? unit.name : "";
}

const unitIds = new Map();

function matchUnit(r){
  if(!HAS_UNIT || !currentUnit) return true;
  return (unitIds.get(r.unitText) || ORPHAN) === currentUnit;
}

function visible(){
  const out = [];
  records.forEach(r => { if(!HIDDEN_STATUSES.has(r.status) && matchUnit(r)) out.push(r); });
  return out;
}

function columns(rows){
  const pool = currentUnit === ORPHAN ? [] :
    (currentUnit ? MEMBERS.filter(m => m.unitId === currentUnit) : MEMBERS);
  const cols = [];
  const seen = new Set();
  pool.forEach(m => {
    if(!m.value || seen.has(m.value)) return;
    seen.add(m.value);
    cols.push({value: m.value, label: m.label, unassigned: false});
  });
  rows.forEach(r => {
    if(r.assignee && !seen.has(r.assignee)){
      seen.add(r.assignee);
      cols.push({value: r.assignee, label: MEMBER_NAME[r.assignee] || "Unknown member", unassigned: false});
    }
  });
  cols.push({value: "", label: "Unassigned", unassigned: true});
  return cols;
}

function stateHtml(id){
  const t = tx.get(id);
  if(!t) return '<span class="state"></span>';
  return '<span class="state ' + t.cls + '">' + esc(t.text) + '</span>';
}

function avatarHtml(label, unassigned){
  if(unassigned) return '<span class="ava empty">—</span>';
  const name = String(label || "?");
  const code = Array.from(name.trim())[0] || "?";
  return '<span class="ava">' + esc(code.toUpperCase()) + '</span>';
}

function cardHtml(r){
  const t = tx.get(r.id);
  const cls = "card-item" + (t ? " " + t.cls : "");
  const pts = (HAS_POINTS && r.points !== null) ? Number(r.points).toFixed(2) + " pts" : "";
  const tag = (!currentUnit && HAS_UNIT && r.unitText) ?
    '<span class="unit-tag">' + esc(r.unitText) + '</span>' : "";
  const date = shortDate(r.created);
  const foot = (date ? '<span class="cdate">' + esc(date) + ' created</span>' : "") + tag;
  return '<article class="' + cls + '" data-id="' + esc(r.id) + '" data-status="' + esc(r.status) + '" data-assignee="' + esc(r.assignee) + '">' +
    '<button class="del-btn" title="Delete this todo" aria-label="Delete this todo">×</button>' +
    '<div class="ct">' + esc(r.task) + '</div>' +
    '<div class="cmeta"><i class="dot" data-p="' + esc(r.priority || "") + '"></i>' +
    '<span class="cright">' + pts + stateHtml(r.id) + '</span></div>' +
    (foot ? '<div class="cfoot">' + foot + '</div>' : '<div class="cfoot hidden"></div>') +
    '</article>';
}

function byCreated(a, b){
  const left = a.created || "", right = b.created || "";
  if(left && right) return left < right ? -1 : (left > right ? 1 : 0);
  if(left) return -1;
  if(right) return 1;
  return 0;
}

function render(){
  const rows = visible();
  const people = columns(rows);
  const totals = new Map();
  const lanes = new Map(people.map(p => [p.value, {count: 0, points: null, cells: new Map()}]));
  for(const r of rows){
    const lane = lanes.get(r.assignee || "");
    lane.count++;
    if(HAS_POINTS && r.points !== null) lane.points += Number(r.points);
    if(!lane.cells.has(r.status)) lane.cells.set(r.status, []);
    lane.cells.get(r.status).push(r);
    totals.set(r.status, (totals.get(r.status) || 0) + 1);
  }
  const canAdd = !HAS_UNIT || (!!currentUnit && currentUnit !== ORPHAN);
  const parts = ['<div class="hcell corner">Owner</div>'];
  BOARD_STATUSES.forEach(status => {
    const total = totals.get(status) || 0;
    parts.push('<div class="hcell st" data-status-label="' + esc(statusLabel(status)) + '"><span class="nm">' + esc(statusLabel(status)) +
      '</span><span class="n">' + total + '</span></div>');
  });
  people.forEach(p => {
    const {count, points, cells} = lanes.get(p.value);
    const meta = count + " tasks" + (points === null ? "" : " · " + Math.round(points * 100) / 100 + " pts");
    const addBtn = (p.unassigned || !canAdd) ? "" :
      '<button class="add-btn" data-assignee="' + esc(p.value) + '" data-label="' + esc(p.label) +
      '" title="Add a todo for ' + esc(p.label) + '" aria-label="Add a todo for ' + esc(p.label) + '">' +
      '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">' +
      '<path d="M8 3.2v9.6M3.2 8h9.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" fill="none"/></svg></button>';
    parts.push('<div class="rowhead' + (p.unassigned ? " unassigned" : "") + '">' +
      avatarHtml(p.label, p.unassigned) +
      '<span class="rh-txt"><b title="' + esc(p.label) + '">' + esc(p.label) + '</b><span>' + meta + '</span></span>' +
      addBtn + '</div>');
    BOARD_STATUSES.forEach(status => {
      const list = (cells.get(status) || []).sort(byCreated);
      const key = status + "|" + p.value;
      const many = status === COLLAPSE_STATUS && list.length > COLLAPSE_LIMIT;
      const isOpen = many && expandedCells.has(key);
      const shown = many && !isOpen ? list.slice(-COLLAPSE_LIMIT) : list;
      const cards = shown.map(cardHtml).join("");
      const more = many ? (isOpen
        ? '<button type="button" class="more-btn" data-collapse="' + esc(key) + '">Collapse</button>'
        : '<button type="button" class="more-btn" data-expand="' + esc(key) + '">Show ' + (list.length - COLLAPSE_LIMIT) + ' more</button>') : "";
      parts.push('<div class="cell' + (isOpen ? " scroll-y" : "") + '" data-status="' + esc(status) + '" data-status-label="' + esc(statusLabel(status)) + '" data-assignee="' + esc(p.value) + '">' + cards + more + '</div>');
    });
  });
  board.style.setProperty("--cols", String(BOARD_STATUSES.length));
  board.innerHTML = parts.join("");
  $("total").textContent = rows.length;
  renderUnknown(rows);
}

function renderUnknown(rows){
  const unknown = rows.filter(r => STATUSES.indexOf(r.status) < 0);
  $("unknownBox").classList.toggle("hidden", unknown.length === 0);
  $("unknownCount").textContent = String(unknown.length);
  $("unknownCells").innerHTML = unknown.map(r =>
    '<div class="cell" data-status="' + esc(r.status) + '" data-status-label="' + esc(statusLabel(r.status)) + '" data-assignee="' + esc(r.assignee) + '">' +
    '<div class="u-status">' + esc(statusLabel(r.status) || "Empty status") + '</div>' + cardHtml(r) + '</div>'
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
  const foot = card.querySelector(".cfoot");
  if(foot && t) foot.classList.remove("hidden");
}

function conn(text, kind){
  const el = $("connBar");
  el.textContent = text;
  el.className = "conn" + (kind ? " " + kind : "");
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

function fillUnitFilter(){
  unitIds.clear();
  for(const {id, name} of UNITS){
    if(!unitIds.has(name)) unitIds.set(name, id);
  }
  for(const {id} of UNITS) if(!unitIds.has(id)) unitIds.set(id, id);
  const el = $("unitFilter");
  const parts = ['<option value="">All organization units</option>'];
  UNITS.forEach(u => parts.push('<option value="' + esc(u.id) + '">' + esc(u.name) + '</option>'));
  el.innerHTML = parts.join("");
  if(!UNITS.length) return;
  const keep = UNITS.some(u => u.id === currentUnit) || currentUnit === ORPHAN;
  el.value = keep ? currentUnit : "";
  currentUnit = el.value;
}

async function pageAll(app, table, names, onRow){
  for(const row of await readRows(app,table,names,PAGE_SIZE)){
    const map=Object.fromEntries((row.payloadFieldList||[]).map(f=>[f.name,f.value]));
    onRow(row.id,map);
  }
}

async function loadUnits(){
  if(!UT || !READY) return 0;
  const f = UT.fields || {};
  const names = [f.unit_id, f.unit].filter(Boolean);
  if(!names.length) return 0;
  const out = [], seen = new Set();
  await pageAll(UT.app_name, UT.table_name, names, (_, map) => {
    const id = textOf(map[f.unit_id]).trim();
    const name = textOf(map[f.unit]).trim();
    const key = id || name;
    if(key && !seen.has(key)){ seen.add(key); out.push({id: key, name: name || key}); }
  });
  UNITS = out;
  fillUnitFilter();
  return out.length;
}

async function loadMembers(){
  if(!MT || !READY) return 0;
  const f = MT.fields || {};
  const names = [f.member, f.unit_id, f.role].filter(Boolean);
  if(!names.length) return 0;
  const next = [], seen = new Set();
  await pageAll(MT.app_name, MT.table_name, names, (_, map) => {
    const value = firstId(map[f.member]);
    if(!value) return;
    const unitId = f.unit_id ? textOf(map[f.unit_id]).trim() : "";
    const key = unitId + "|" + value;
    if(seen.has(key)) return;
    seen.add(key);
    const named = Array.isArray(map[f.member]) ? map[f.member].find(x => x && x.name) : null;
    next.push({value: value, label: (named && named.name) || textOf(map[f.role]) || value, unitId: unitId});
  });
  MEMBERS = next;
  syncMemberNames();
  return next.length;
}

async function loadTasks(){
  const names = [F.task, F.status, F.assignee, F.task_id,
    ...(HAS_UNIT ? [F.unit] : []), ...(HAS_CREATED ? [F.created] : []), ...(HAS_POINTS ? [F.points] : []),
    ...(HAS_PRIORITY ? [F.priority] : [])];
  const fetched = new Map();
  await pageAll(B.app_name, B.table_name, names, (id, map) => {
    const item = parseRow(id, map);
    if(item) fetched.set(item.id, item);
  });
  return fetched;
}

let loadSeq = 0;
function applyRecords(fetched){
  records = fetched;
  saved.clear();
  busy.clear();
  tx.clear();
  records.forEach(r => saved.set(r.id, {status: r.status, assignee: r.assignee}));
}

async function loadAll(){
  if(!READY){
    conn("Read-only · timus-cred.js not found", "warn");
    render();
    return;
  }
  const seq = ++loadSeq;
  // Directory and tasks load concurrently; cache invalidation is centralized in local service.
  if(!records.size)conn("Loading…","");
  directoryReady = Promise.all([loadUnits(),loadMembers()]).then(()=>{
    if(seq===loadSeq && records.size)render();
  },err=>{if(seq===loadSeq)toast("Failed to load organization data: "+err.message)});
  try{
    const fetched = await loadTasks();
    if(seq !== loadSeq) return;
    applyRecords(fetched);
    render();
    conn("", "");
  }catch(err){
    if(seq !== loadSeq) return;
    conn("Failed to load: " + err.message, "err");
    toast("Failed to load: " + err.message);
    render();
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

function commit(rec, target){
  const nextStatus = target.status;
  const nextAssignee = target.assignee || "";
  if(nextStatus === rec.status && nextAssignee === (rec.assignee || "")) return;
  rec.status = nextStatus;
  rec.assignee = nextAssignee;
  render();
  flush(rec);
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

async function flush(rec){
  if(busy.has(rec.id)) return;
  busy.add(rec.id);
  try{
    while(true){
      const last = saved.get(rec.id);
      const cur = {status: rec.status, assignee: rec.assignee || ""};
      const patch = [];
      if(!last){
        saved.set(rec.id, {status: "", assignee: ""});
        continue;
      }
      if(cur.status !== last.status) patch.push({name: F.status, value: cur.status});
      if(cur.assignee !== last.assignee){
        patch.push({name: F.assignee, value: cur.assignee ? [{id: cur.assignee}] : []});
      }
      if(!patch.length) break;
      tx.set(rec.id, {cls: "saving", text: "Saving…"});
      paintState(rec.id);
      try{
        await apiPost(EDIT_PATH, {
          appName: B.app_name,
          tableName: B.table_name,
          record: {id: rec.id, payloadFieldList: patch}
        });
        saved.set(rec.id, cur);
        tx.set(rec.id, {cls: "ok", text: "Saved"});
        paintState(rec.id);
        scheduleClear(rec.id);
      }catch(err){
        rec.status = last.status;
        rec.assignee = last.assignee;
        tx.set(rec.id, {cls: "err", text: "Failed: reverted"});
        render();
        toast("Save failed (" + rec.task + "): " + err.message);
        break;
      }
    }
  }finally{
    busy.delete(rec.id);
  }
}

function onDown(event){
  if(!READY) return;
  if(event.pointerType === "mouse" && event.button !== 0) return;
  if(event.target.closest(".del-btn")) return;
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
  if(!active || !target || !rec) return;
  if(BOARD_STATUSES.indexOf(target.status) < 0){
    toast("Can only drop into a status column: " + BOARD_STATUSES.map(statusLabel).join(" / "));
    return;
  }
  if(target.status === rec.status && (target.assignee || "") === (rec.assignee || "")) return;
  commit(rec, target);
}

function toggleUnknown(){
  const grid = $("unknownCells");
  const hide = !grid.classList.contains("hidden");
  grid.classList.toggle("hidden", hide);
  $("btnToggleUnknown").textContent = hide ? "Expand" : "Collapse";
}

function recordIdOf(created){
  if(typeof created === "string") return created.trim();
  if(created && typeof created === "object"){
    const id = created.id || created.recordId || (Array.isArray(created.idList) ? created.idList[0] : "");
    if(id) return String(id);
  }
  return "";
}

__CREATE_JS__

let armTimer = null;

function armDelete(btn){
  const card = btn.closest(".card-item");
  if(!card) return;
  if(btn.dataset.armed === "1"){
    deleteTodo(card.dataset.id);
    return;
  }
  btn.dataset.armed = "1";
  btn.textContent = "Confirm delete";
  btn.classList.add("armed");
  clearTimeout(armTimer);
  armTimer = setTimeout(() => {
    if(!document.body.contains(btn)) return;
    btn.dataset.armed = "0";
    btn.textContent = "×";
    btn.classList.remove("armed");
  }, 3000);
}

async function deleteTodo(id){
  const rec = records.get(id);
  if(!rec || busy.has(id)) return;
  busy.add(id);
  tx.set(id, {cls: "saving", text: "Deleting…"});
  paintState(id);
  try{
    await apiPost(DEL_PATH, {
      appName: B.app_name,
      tableName: B.table_name,
      record: {id: id}
    });
    records.delete(id);
    saved.delete(id);
    tx.delete(id);
    render();
    toast("Deleted · " + rec.task, "ok");
  }catch(err){
    tx.set(id, {cls: "err", text: "Delete failed"});
    paintState(id);
    toast("Delete failed (" + rec.task + "): " + err.message);
  }finally{
    busy.delete(id);
  }
}

function init(){
  if(!READY){
    conn("Read-only · timus-cred.js not found", "warn");
  }
  fillUnitFilter();

  $("unitFilter").onchange = () => {
    currentUnit = $("unitFilter").value;
    saveUnit(currentUnit);
    render();
  };
  $("btnToggleUnknown").onclick = toggleUnknown;
  setupCreator();
  const onBoardClick = event => {
    const more = event.target.closest(".more-btn");
    if(more){
      if(more.dataset.expand) expandedCells.add(more.dataset.expand);
      else if(more.dataset.collapse) expandedCells.delete(more.dataset.collapse);
      render();
      return;
    }
    const del = event.target.closest(".del-btn");
    if(del){ armDelete(del); return; }
    const btn = event.target.closest(".add-btn");
    if(!btn) return;
    openQuickCreate(btn);
  };
  board.addEventListener("click", onBoardClick);
  $("unknownCells").addEventListener("click", onBoardClick);
  document.addEventListener("pointerdown", onDown);
  document.addEventListener("pointermove", onMove, {passive: false});
  document.addEventListener("pointerup", onUp);
  document.addEventListener("pointercancel", endDrag);
  render();
  loadAll();
}

init();
