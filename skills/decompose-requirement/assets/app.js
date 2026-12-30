// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const BOARD = __BOARD_CONFIG__;
const APP = BOARD.app;
const DEFS = BOARD.columns;
const PROJ = BOARD.project || {};
const REQ = BOARD.requirements || null;
const COL_IDX = Object.fromEntries(DEFS.map((d, i) => [d.key, i]));
const DEF = k => DEFS[COL_IDX[k]];
// Contracted project IDs introduced to the project panel: stored only in this browser; the trash only removes from here, never deletes platform data
const LS_PROJECTS = 'timus.cascade.projects';
function readPicked(){
  try{
    const raw = JSON.parse(localStorage.getItem(LS_PROJECTS) || '[]');
    return Array.isArray(raw) ? raw.map(String).filter(Boolean) : [];
  }catch(e){ return []; }
}
function savePicked(list){
  try{ localStorage.setItem(LS_PROJECTS, JSON.stringify(list)); }catch(e){}
}
// Last selected project: stored only in this browser, restored automatically on next visit; falls back to the first when not in the introduced list
const LS_FILTER = 'timus.cascade.filterProject';
function readFilterProj(){
  try{ return String(localStorage.getItem(LS_FILTER) || ''); }catch(e){ return ''; }
}
function saveFilterProj(id){
  try{
    if(id) localStorage.setItem(LS_FILTER, id);
    else localStorage.removeItem(LS_FILTER);
  }catch(e){}
}
const state = {projects:[], picked:readPicked(), filterProject:readFilterProj(), curProject:null, cols:{}, drag:null,
  reqs:[], pickReqs:new Set(), reqLoading:false, reqErr:null,
  projErr:null, filtOpen:false, kw:''};
DEFS.forEach(d => state.cols[d.key] = {version:0, all:[], items:[], sel:null, loading:false, loaded:false, error:null});
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function cred(){ return window.__TIMUS_CRED__; }

async function requestOnce(mode, op, query, body){
  const c = cred();
  if(!c && !window.__TIMUS_LOCAL__) throw new Error('Missing local credentials timus-cred.js');
  const base = window.__TIMUS_LOCAL__ ? './api' : mode === 'relay' ? c.relay : c.apiBase;
  if(!base) throw new Error('Credentials missing ' + (mode === 'relay' ? 'relay' : 'apiBase'));
  let url = base.replace(/\/$/, '') + BOARD.path_prefix + op;
  if(query) url += '?' + new URLSearchParams(query).toString();
  let res;
  try{
    const headers = {'Content-Type':'application/json'};
    if(!window.__TIMUS_LOCAL__) headers.Authorization = 'Bearer ' + c.token;
    res = await fetch(url, {method:'POST', headers, body: JSON.stringify(body)});
  }catch(err){
    const e = new Error(err && err.message ? err.message : 'Network unreachable');
    e.network = true;
    throw e;
  }
  if(op !== 'page' && res.status === 502) throw new Error('Write result unknown — refresh to verify');
  let j; try{ j = await res.json(); }catch(_){ throw new Error('Response is not JSON (HTTP ' + res.status + ')'); }
  const bad = !res.ok || j.errorCode || j.success === false ||
    (j.code && !['0','200','ok','success'].includes(String(j.code).toLowerCase()));
  if(bad) throw new Error(j.errorMessage || j.message || ('HTTP ' + res.status));
  return j;
}

let PATH_MODE = null;
async function api(op, query, body){
  if(body.appName !== APP) throw new Error('Only SPMP is allowed');
  if(window.__TIMUS_LOCAL__){
    try{ return await requestOnce(null, op, query, body); }
    catch(err){
      if(op !== 'page' && err.network) throw new Error('Write result unknown — refresh to verify');
      throw err;
    }
  }
  const head = PATH_MODE || (location.protocol === 'file:' ? 'direct' : 'relay');
  const modes = head === 'relay' ? ['relay','direct'] : ['direct','relay'];
  let lastNet = null;
  for(const mode of modes){
    if(mode === 'relay' && !(cred() && cred().relay)) continue;
    try{
      const out = await requestOnce(mode, op, query, body);
      PATH_MODE = mode;
      return out;
    }catch(err){
      if(!err.network) throw err;
      if(op !== 'page') throw new Error('Network interrupted — write result unknown, refresh to verify');
      lastNet = err;
    }
  }
  throw new Error('Request not delivered: make sure csp_relay.py is running at 127.0.0.1:47831' + (lastNet ? ' (' + lastNet.message + ')' : ''));
}

function valueText(v){
  if(v == null) return '';
  if(typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
  if(Array.isArray(v)) return v.map(x => (x && typeof x === 'object') ? (x.text ?? x.name ?? '') : (x == null ? '' : x)).filter(x => x !== '').join('');
  if(typeof v === 'object'){ if(Array.isArray(v.value)) return valueText(v.value); if(v.text != null) return v.text; return ''; }
  return '';
}
function norm(row){
  const m = {__id: row.id};
  (row.payloadFieldList || []).forEach(f => { m[f.name] = valueText(f.value); });
  return m;
}

const PAGE_SIZE = 500;

// Cascade delete needs complete downstream data; disallow partial results when pagination is interrupted.
async function fetchAll(table, qf, appName){
  const body = {appName: appName || APP, tableName: table, record:{}};
  if(qf.length) body.record.queryFieldList = qf;
  if(table === PROJ.contract_table){
    body.record.payloadFieldList = [PROJ.id_field, PROJ.name_field].map(name => ({name}));
  }
  const out = [], cursors = new Set();
  let pageNum = 1, cursor = '', total = 0;
  while(true){
    const query = {pageNum:String(pageNum++), pageSize:String(PAGE_SIZE)};
    if(cursor) query.pageToken = cursor;
    const result = await api('page', query, body);
    const data = result.data || result;
    const rows = data.rows || [];
    out.push(...rows.map(norm));
    total = Number(data.total || total);
    if(total && out.length >= total) break;
    cursor = data.pageToken || '';
    if(!rows.length || (!total && !cursor)) break;
    if(cursor && cursors.has(cursor)) throw new Error(table + ' duplicate pagination cursor');
    if(cursor) cursors.add(cursor);
  }
  if(out.length < total) throw new Error(table + ' data did not load fully — refresh');
  return out;
}

async function loadCol(key){
  const d = DEF(key), c = state.cols[key];
  const version = ++c.version;
  c.loading = true; c.error = null;
  try{
    // The first column is always fully fetched; project scope is filtered locally in reshape, so switching projects issues no requests
    const rows = await fetchAll(d.table, [], APP);
    if(version !== c.version) return;
    const selPk = c.sel?.[d.pk];
    c.all = rows;
    c.byId = new Map(rows.map(row => [String(row[d.pk]),row]));
    c.loaded = true;
    c.sel = selPk == null ? null : (c.byId.get(String(selPk)) || null);
  }catch(e){
    if(version !== c.version) return;
    c.error = e.message || String(e); c.all = []; c.byId = new Map(); c.loaded = false; c.sel = null;
  }
  c.loading = false;
  schedulePaint(COL_IDX[key]);
}

// Only start updating from the leftmost changed column in the same frame.
let pending = DEFS.length;
function schedulePaint(start = 0){
  if(pending === DEFS.length) requestAnimationFrame(() => {
    const first = pending;
    pending = DEFS.length;
    render(first);
  });
  pending = Math.min(pending, start);
}

function reshape(i){
  const d = DEFS[i], c = state.cols[d.key];
  const parent = DEFS[i - 1];
  const prev = parent && state.cols[parent.key];
  if(prev ? !prev.items.length : PROJ.filter_field && !state.filterProject){
    c.items = [];
    c.sel = null;
    return;
  }
  let ids;
  if(prev){
    ids = new Set();
    for(const row of prev.sel ? [prev.sel] : prev.items){
      const id = row[parent.pk];
      if(id != null && id !== '') ids.add(String(id));
    }
  }
  c.items = c.all.filter(it => {
    if(parent){
      if(!ids.has(String(it[d.fk] ?? ''))) return false;
    }else if(PROJ.filter_field && String(it[PROJ.filter_field] ?? '') !== state.filterProject) return false;
    return !d.req_field || !state.pickReqs.size || state.pickReqs.has(String(it[d.req_field] ?? ''));
  });
  if(c.sel && !c.items.includes(c.sel)) c.sel = null;
}

// Project dropdown: dedupe project ID / project from the configured source table (default "Contracted Projects"); there is no "All projects" option
async function loadProjects(rowsP){
  if(!PROJ.id_field) return;
  try{
    let rows = [];
    if(PROJ.source_table) rows = rowsP ? await rowsP : await fetchAll(PROJ.source_table, [], PROJ.source_app || APP);
    const seen = new Set();
    const list = [];
    rows.forEach(it => {
      const id = String(it[PROJ.id_field] || '').trim();
      if(!id || seen.has(id)) return;
      seen.add(id);
      list.push({
        id,
        name: it[PROJ.name_field] || id,
        status: PROJ.status_field ? String(it[PROJ.status_field] || '') : ''
      });
    });
    const active = PROJ.active_status || '';
    list.sort((a, b) => {
      const ra = active && a.status === active ? 0 : 1;
      const rb = active && b.status === active ? 0 : 1;
      return ra - rb || String(b.id).localeCompare(String(a.id));
    });
    // Only show approved + introduced projects; drop projects that no longer exist on the platform from the local introduced list
    const byId = new Map(list.map(p => [p.id, p]));
    const kept = state.picked.filter(id => byId.has(id));
    if(kept.length !== state.picked.length){ state.picked = kept; savePicked(kept); }
    const visible = kept.map(id => byId.get(id));
    state.projErr = null;
    state.projects = visible;
    state.curProject = visible.find(p => p.id === state.filterProject) || visible[0] || null;
    state.filterProject = state.curProject?.id || '';
    saveFilterProj(state.filterProject);
  }catch(e){
    state.projErr = e.message || String(e);
    toast('Failed to load project list: ' + (e.message || e), true);
  }
  renderFilt();
  schedulePaint();
}

// Requirements are fetched once into a full-table cache; the panel cascades by current project (reqsInProject)
async function loadReqOptions(rowsP){
  if(!REQ || !REQ.table){ state.reqs = []; state.reqLoading = false; renderFilt(); return; }
  state.reqLoading = true; state.reqErr = null; renderFilt();
  try{
    const rows = rowsP ? await rowsP : await fetchAll(REQ.table, [], REQ.app || APP);
    state.reqs = rows.map(it => ({
      id: String(it[REQ.pk] || '').trim(),
      name: String(it[REQ.title] || '').trim() || String(it[REQ.pk] || ''),
      desc: (REQ.meta || []).map(f => it[f]).filter(Boolean).join(' · '),
      projId: REQ.project_field ? String(it[REQ.project_field] || '').trim() : '',
      record: it
    })).filter(r => r.id);
  }catch(e){
    state.reqErr = e.message || String(e); state.reqs = [];
  }
  state.reqLoading = false;
  // Remove selected requirements that no longer exist in the table
  if(state.pickReqs.size){
    const ok = new Set(state.reqs.map(r => r.id));
    for(const id of state.pickReqs) if(!ok.has(id)) state.pickReqs.delete(id);
  }
  renderFilt();
  schedulePaint();
}

// Requirements cascade with the project: only keep requirements under the current project as options
function reqsInProject(){
  if(!state.filterProject) return [];
  return state.reqs.filter(r => r.projId === state.filterProject);
}

function reqPickText(){
  const n = state.pickReqs.size;
  if(!n) return '';
  if(n === 1){
    const hit = state.reqs.find(r => r.id === [...state.pickReqs][0]);
    return hit ? hit.name : '1 requirement';
  }
  return n + ' requirements';
}

// Top button label: project name + requirement scope (hidden when no requirement selected, to reduce noise)
function filtText(){
  const p = state.curProject ? state.curProject.name : 'No project selected';
  const r = reqPickText();
  return r ? p + ' · ' + r : p;
}

// Combined panel: project radio (single) + requirement checkbox (multi), two search boxes filter independently
function renderFilt(reqOnly = false){
  const btn = $('#btnFilt');
  if(btn){
    btn.classList.toggle('on', state.filtOpen || state.pickReqs.size > 0);
    const tx = $('#filtTx');
    if(tx){ tx.textContent = filtText(); tx.title = (state.curProject ? state.curProject.name + ' ' + state.curProject.id : '') + (state.pickReqs.size ? ' · Selected requirements: ' + state.pickReqs.size : ''); }
    const dot = $('#filtDot');
    if(dot) dot.hidden = state.pickReqs.size === 0;
  }
  if(state.filtOpen){
    if(!reqOnly) renderProjList();
    renderFiltReqList();
  }
}

function renderProjList(){
  const box = $('#fpProjList');
  if(!box) return;
  const kw = (state.kw || '').trim().toLowerCase();
  const list = state.projects.filter(p => !kw || (p.name + ' ' + p.id).toLowerCase().includes(kw));
  const cnt = $('#fpProjCnt');
  if(cnt) cnt.textContent = state.projects.length + ' projects';
  if(state.projErr){ box.innerHTML = '<div class="fp-empty">Failed to load: ' + esc(state.projErr) + '</div>'; return; }
  if(!state.projects.length){ box.innerHTML = '<div class="fp-empty">Click + at top right to add a signed project</div>'; return; }
  if(!list.length){ box.innerHTML = '<div class="fp-empty">No matching projects</div>'; return; }
  box.innerHTML = list.map(p =>
    '<div class="fp-row' + (p.id === state.filterProject ? ' cur' : '') + '">' +
      '<input type="radio" name="fpProj" data-pid="' + esc(p.id) + '"' + (p.id === state.filterProject ? ' checked' : '') + '>' +
      '<span class="nm">' + esc(p.name) + '</span><span class="cd">' + esc(p.id) + '</span>' +
      '<button class="fp-ico del" data-pdel="' + esc(p.id) + '" title="Remove from the list (front-end only; platform data is kept)">' + ICON_TRASH + '</button></div>'
  ).join('');
}

function renderFiltReqList(){
  const box = $('#fpReqList');
  if(!box) return;
  const all = reqsInProject();               // Only list requirements under the current project
  const cnt = $('#fpReqCnt');
  const picked = r => state.pickReqs.has(r.id);
  const pickedHere = all.filter(picked).length;
  if(cnt) cnt.textContent = state.reqLoading ? 'Loading…' : (pickedHere ? 'Selected ' + pickedHere + ' / ' + all.length : all.length + ' items');
  if(state.reqLoading){ box.innerHTML = '<div class="skel"></div><div class="skel"></div>'; return; }
  if(state.reqErr){ box.innerHTML = '<div class="fp-empty">Failed to load: ' + esc(state.reqErr) + '</div>'; return; }
  if(!state.filterProject){ box.innerHTML = '<div class="fp-empty">Select a project above first</div>'; return; }
  if(!all.length){ box.innerHTML = '<div class="fp-empty">This project has no customer requirements yet</div>'; return; }
  const kw = (state.kw || '').trim().toLowerCase();
  const shown = !kw ? all : all.filter(r => (r.name + ' ' + r.id).toLowerCase().includes(kw));
  const hiddenPicked = kw ? pickedHere - shown.filter(picked).length : 0;
  if(!shown.length){
    box.innerHTML = '<div class="fp-empty">No matching requirements</div>' +
      (hiddenPicked ? '<div class="fp-grp"><span>' + hiddenPicked + ' more selected items hidden by search</span><span class="ln"></span></div>' : '');
    return;
  }
  let html = shown.map(r =>
    '<div class="fp-row"><input type="checkbox" data-rid="' + esc(r.id) + '"' +
      (state.pickReqs.has(r.id) ? ' checked' : '') + '>' +
      '<span class="nm" title="' + esc(r.desc || r.name) + '">' + esc(r.name) + '</span>' +
      '<span class="cd">' + esc(r.id) + '</span>' +
      '<button class="fp-ico" data-redit="' + esc(r.record.__id ?? '') + '" title="Edit requirement">' + ICON_EDIT + '</button>' +
      '<button class="fp-ico del" data-rdel="' + esc(r.record.__id ?? '') + '" title="Delete the requirement and its linked process details">' + ICON_TRASH + '</button></div>'
  ).join('');
  if(hiddenPicked) html += '<div class="fp-grp"><span>' + hiddenPicked + ' more selected items hidden by search</span><span class="ln"></span></div>';
  box.innerHTML = html;
}

function toggleFiltPanel(force){
  const on = force == null ? !state.filtOpen : !!force;
  state.filtOpen = on;
  $('#filtPanel').classList.toggle('on', on);
  renderFilt();
}

async function loadAll(){
  await Promise.all(DEFS.map(d => loadCol(d.key)));
}

function loadFilters(){
  const sameSrc = !!(REQ && REQ.table && PROJ.source_table === REQ.table &&
    (PROJ.source_app || APP) === (REQ.app || APP));
  const shared = sameSrc ? fetchAll(REQ.table, [], REQ.app || APP) : undefined;
  return Promise.all([loadProjects(shared), loadReqOptions(shared)]);
}

function boot(){
  return Promise.all([loadAll(), loadFilters()]);
}

// ---------- Requirement create / edit (merged into filter panel) ----------
// Two entry points: project group "+" adds a project + first requirement; requirement group "+" adds a requirement under the current project
let editingReq = null;

const ICON_TRASH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg>';
const ICON_EDIT = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';


// Generic field controls (fields config of the requirement table)
function reqFieldCtl(f, i, v, tag){
  const id = 'data-' + tag + '="' + i + '"';
  if(f.type === 'textarea') return '<textarea rows="2" ' + id + '>' + esc(v) + '</textarea>';
  if(f.type === 'select') return '<select ' + id + '><option value="">Please select</option>' +
    f.options.map(o => '<option value="' + esc(o) + '"' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select>';
  if(f.type === 'number') return '<input type="number" step="0.01" ' + id + ' value="' + esc(v) + '">';
  return '<input ' + id + ' value="' + esc(v) + '" autocomplete="off">';
}

function reqFieldsHtml(tag, rec){
  const val = n => rec && rec[n] != null ? String(rec[n]) : '';
  return (REQ.fields || []).map((f, i) =>
    '<div class="fld"><label>' + esc(f.label) + (f.required ? '<span class="req">*</span>' : '') + '</label>' +
    reqFieldCtl(f, i, val(f.name), tag) + '</div>'
  ).join('');
}

// Contracted projects are maintained on the customer card page; here we only introduce the project into the front-end list, requirements are created in the requirement group "+".
async function openProjCreate(){
  const box = $('#fpProjForm');
  if(!box.hidden){ closeProjCreate(); return; }
  $('#fpProjAdd').classList.add('on');
  box.hidden = false;
  box.innerHTML = '<div class="fld"><label>Signed project<span class="req">*</span></label>' +
    '<select data-newproj="id"><option value="">Loading…</option></select></div>' +
    '<div class="row"><button class="ghost" id="fpProjCancel">Cancel</button><button class="primary" id="fpProjSave" disabled>Import project</button></div>';
  $('#fpProjCancel').onclick = closeProjCreate;
  const button = $('#fpProjSave'), select = box.querySelector('[data-newproj="id"]');
  button.onclick = submitProjCreate;
  try{
    const rows = await fetchAll(PROJ.contract_table, [], APP);
    const picked = new Set(state.projects.map(p => p.id));
    const seen = new Set();
    const options = rows.filter(r => {
      const id = String(r[PROJ.id_field] || '').trim();
      if(!id || seen.has(id) || picked.has(id)) return false;
      seen.add(id);
      return true;
    });
    select.innerHTML = '<option value="">' + (options.length ? 'Select a signed project' : 'No contract projects available to import') + '</option>' +
      options.map(r => {
        const id = String(r[PROJ.id_field] || '').trim();
        return '<option value="' + esc(id) + '">' + esc(r[PROJ.name_field] || '') + ' (' + esc(id) + ')</option>';
      }).join('');
    button.disabled = !options.length;
  }catch(err){
    select.innerHTML = '<option value="">Failed to load signed projects</option>';
    toast(err.message, true);
  }
}

function closeProjCreate(){
  const box = $('#fpProjForm');
  if(box){ box.hidden = true; box.innerHTML = ''; }
  const b = $('#fpProjAdd');
  if(b) b.classList.remove('on');
}

function reqPayload(tag, pid){
  const text = value => [{text:String(value ?? ''), type:'text'}];
  const payload = [];
  if(tag !== 'editreq'){
    if(!pid) return toast('Select a project first', true);
    payload.push({name:REQ.project_field, value:text(pid)});
  }
  for(const [i, f] of (REQ.fields || []).entries()){
    const el = document.querySelector('[data-' + tag + '="' + i + '"]');
    const raw = el?.value.trim();
    if(!raw){
      if(!f.required) continue;
      toast('Fill in ' + f.label, true);
      el?.focus();
      return;
    }
    const value = f.type === 'number' ? Number(raw) : f.type === 'select' ? raw : text(raw);
    payload.push({name:f.name, value});
  }
  return payload;
}

async function submitProjCreate(){
  const select = document.querySelector('[data-newproj="id"]');
  const pid = select.value;
  if(!pid){ toast('Select a signed project', true); select.focus(); return; }
  if(!state.picked.includes(pid)){
    state.picked.push(pid);
    savePicked(state.picked);
  }
  const btn = $('#fpProjSave');
  btn.disabled = true; btn.textContent = 'Adding project…';
  try{
    closeProjCreate();
    // After introducing, switch to that project automatically so structure breakdown can continue
    state.filterProject = pid;
    saveFilterProj(pid);
    state.pickReqs = new Set();
    DEFS.forEach(d => state.cols[d.key].sel = null);
    await loadProjects();
    toast('Project introduced: ' + pid);
  }catch(e){
    toast('Import failed: ' + (e.message || e), true);
    btn.disabled = false; btn.textContent = 'Import project';
  }
}

// Requirement group "+": add a requirement under the current project
function openReqCreate(){
  if(!REQ || !REQ.table) return;
  if(!state.filterProject){ toast('Select a project first', true); return; }
  const box = $('#fpReqForm');
  if(!box){ return; }
  if(!box.hidden){ closeReqCreate(); return; }
  editingReq = null;
  $('#fpReqAdd').classList.add('on');
  box.hidden = false;
  box.innerHTML =
    reqFieldsHtml('newreq', null) +
    '<div class="row"><button class="ghost" id="fpReqCancel">Cancel</button><button class="primary" id="fpReqSave">Create</button></div>';
  $('#fpReqCancel').onclick = closeReqCreate;
  $('#fpReqSave').onclick = () => submitReqForm('newreq', null);
  const el = box.querySelector('[data-newreq="0"]');
  if(el) el.focus();
}

function openReqEdit(rec){
  if(!REQ || !REQ.table || !rec) return;
  editingReq = rec;
  $('#fpReqForm').hidden = false;
  $('#fpReqForm').innerHTML =
    reqFieldsHtml('editreq', rec) +
    '<div class="row"><button class="ghost" id="fpReqCancel">Cancel</button><button class="primary" id="fpReqSave">Save</button></div>';
  $('#fpReqCancel').onclick = closeReqCreate;
  $('#fpReqSave').onclick = () => submitReqForm('editreq', rec);
  const el = $('#fpReqForm').querySelector('input,textarea,select');
  if(el) el.focus();
}

function closeReqCreate(){
  editingReq = null;
  const box = $('#fpReqForm');
  if(box){ box.hidden = true; box.innerHTML = ''; }
  const b = $('#fpReqAdd');
  if(b) b.classList.remove('on');
}

async function submitReqForm(tag, rec){
  if(!REQ || !REQ.table) return;
  const payload = reqPayload(tag, state.filterProject);
  if(!payload) return;
  const btn = $('#fpReqSave');
  btn.disabled = true; btn.textContent = 'Saving…';
  try{
    if(rec){
      await api('edit', null, {appName: REQ.app || APP, tableName: REQ.table, record:{id:rec.__id, payloadFieldList: payload}});
      toast('Requirement saved');
    } else {
      await api('add', null, {appName: REQ.app || APP, tableName: REQ.table, record:{payloadFieldList: payload}});
      toast('Requirement created');
    }
    closeReqCreate();
    await loadFilters();
  }catch(e){
    toast('Save failed: ' + (e.message || e), true);
    btn.disabled = false; btn.textContent = rec ? 'Save' : 'Create';
  }
}

// ---------- Cascade delete: project / requirement ----------
// Concurrent at the same level; on failure keep parents to avoid orphan records.
async function batchDelete(jobs){
  let ok = 0;
  const fails = [];
  for(const {app, table, recs, title, pk} of jobs){
    await Promise.all(recs.map(async r => {
      try{
        await api('delete', null, {appName:app || APP, tableName:table, record:{id:r.__id}});
        ok++;
      }catch(e){ fails.push((r[title] || r[pk] || 'record') + ': ' + e.message); }
    }));
    if(fails.length) break;
  }
  return {ok, fails};
}

// Process details are looked up by "Requirement ID": deleting a requirement must also clear all details under it
async function featsOfReq(reqId){
  const d = DEF('process');
  if(!d || !d.req_field || !reqId) return [];
  return fetchAll(d.table, [{name: d.req_field, operator: 'eq', value: String(reqId)}], APP);
}

async function delReq(rec){
  if(!REQ || !REQ.table || !rec) return;
  const nm = rec[REQ.title] || rec[REQ.pk] || 'this requirement';
  const reqId = String(rec[REQ.pk] || '');
  let feats = [];
  try{ feats = await featsOfReq(reqId); }catch(e){ toast('Failed to query linked process details: ' + (e.message || e), true); return; }
  const tip = feats.length
    ? 'Deleting requirement "' + nm + '" also deletes its ' + feats.length + ' linked process details.\nThis cannot be undone. Delete anyway?'
    : 'Delete requirement "' + nm + '"? This cannot be undone.';
  if(!await askConfirm('Delete requirement', tip)) return;

  toast(feats.length ? 'Deleting ' + (feats.length + 1) + ' records…' : 'Deleting records…');
  const d = DEF('process');
  const jobs = [];
  if(feats.length) jobs.push({...d, recs: feats});
  jobs.push({...REQ, recs: [rec]});

  const {fails} = await batchDelete(jobs);
  if(fails.length){
    toast('Requirement deletion incomplete: ' + fails[0] + (fails.length > 1 ? ' (' + fails.length + ' failed)' : ''), true);
  } else {
    toast(feats.length ? 'Deleted requirement "' + nm + '" and its ' + feats.length + ' process items' : 'Requirement deleted');
  }
  if(editingReq && String(editingReq.__id) === String(rec.__id)) closeReqCreate();
  await Promise.all([loadFilters(), loadCol('process')]);
}

// Remove from project panel: only modifies the local introduced list; does not delete contracted projects, requirements or breakdown records
function removePickedProject(projectId){
  state.picked = state.picked.filter(id => id !== projectId);
  savePicked(state.picked);
  state.projects = state.projects.filter(p => p.id !== projectId);
  const changed = state.filterProject === projectId;
  if(changed){
    state.pickReqs = new Set();
    DEFS.forEach(d => state.cols[d.key].sel = null);
    state.curProject = state.projects[0] || null;
    state.filterProject = state.curProject?.id || '';
    saveFilterProj(state.filterProject);
  }
  renderFilt();
  if(changed) render();
}


const columnIcons = [
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l10 10-10 10L2 12zM8 12l3 3 5-6"/></svg>'
];
function render(start = 0){
  const board = $('#board');
  board.style.setProperty('--cols', DEFS.length);
  if(board.children.length !== DEFS.length){
    board.innerHTML = DEFS.map((d,i) =>
      '<section class="col" data-col="' + d.key + '">' +
        '<div class="col-head"><div class="col-name">' + (columnIcons[i] || '') + '<b>' + esc(d.label) + '</b>' +
          '<span class="cnt">0</span></div>' +
          '<button class="add" data-add="' + d.key + '" title="Add">+</button></div>' +
        '<div class="col-body"></div></section>'
    ).join('');
  }
  for(let i = start; i < DEFS.length; i++){
    reshape(i);
    renderCol(DEFS[i].key);
  }
  renderCrumb();
  if(start) return;
  const noCred = !window.__TIMUS_LOCAL__ && !(cred() && cred().apiBase && cred().token);
  $('#roBanner').classList.toggle('on', noCred);
  $('#roBanner').textContent = noCred ? 'timus-cred.js not found next to this file — read-only preview. Ask the assistant to regenerate the page when writing is needed.' : '';
}

function renderCol(key){
  const d = DEF(key), c = state.cols[key];
  const col = document.querySelector('.col[data-col="' + key + '"]');
  if(!col) return;
  const body = col.querySelector('.col-body');
  if(body) body.innerHTML = renderBody(d, c);
  const cnt = col.querySelector('.cnt');
  if(cnt) cnt.textContent = c.items ? c.items.length : 0;
}

function renderBody(d, c){
  if(c.loading) return '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  if(c.error) return '<div class="err">Failed to load: ' + esc(c.error) + '<br><button data-retry="' + d.key + '">Retry</button></div>';
  if(!c.items.length){
    const di = COL_IDX[d.key] || 0;
    const anyAnc = di > 0 && DEFS.slice(0, di).some(x => state.cols[x.key].sel);
    const tip = di === 0 ? 'No data' : (anyAnc ? 'No data under the parent' : 'No data for this project');
    return '<div class="empty">' + esc(tip) + '</div>';
  }
  return c.items.map((it, i) => cardHtml(d, it, i)).join('');
}

function fmtPoint(v){
  const n = Number(v);
  return (String(v).trim() !== '' && Number.isFinite(n)) ? n.toFixed(2) : String(v == null ? '' : v);
}
// Card detail uses short numbers: 3 stays 3, 2.5 stays 2.5, no zero padding
function fmtNum(v){
  const n = Number(v);
  if(String(v).trim() === '' || !Number.isFinite(n)) return String(v == null ? '' : v);
  return Number.isInteger(n) ? String(n) : String(parseFloat(n.toFixed(2)));
}
function toneOf(b, value){
  if(b.tones && b.tones[value]) return b.tones[value];
  return value === b.options[b.options.length - 1] ? 'ok' : 'warn';
}

// Detail row: join "A · B · C" by field order in meta config; skip empty values, no zero padding for numbers
function metaText(d, it){
  return (d.meta || []).map(f => {
    const v = it[f];
    if(v == null) return '';
    return typeof v === 'number' ? fmtNum(v) : String(v).trim();
  }).filter(Boolean).join(' · ');
}

function cardHtml(d, it, i){
  const sel = state.cols[d.key].sel === it ? ' sel' : '';
  const title = it[d.title] || '(Untitled)';
  const id = it[d.pk] || '';
  const inherited = d.inherit.filter(rule => rule.display_only).map(rule =>
    ancestorRecord(rule.ancestor, d.key, it)?.[rule.source]);
  const meta = [...inherited, metaText(d, it)].filter(Boolean).join(' · ');
  let tags = '';
  (d.badges || []).forEach(b => {
    const raw = it[b.field];
    if(raw === '' || raw == null) return;
    if(b.kind === 'toggle') tags += '<span class="tag ' + toneOf(b, raw) + '" data-toggle="' + d.key + ':' + i + '" title="Click to toggle">' + esc(raw) + '</span>';
    else if(b.kind === 'point') tags += '<span class="tag pt">' + esc(b.label || 'Value') + ' ' + esc(fmtPoint(raw)) + '</span>';
    else tags += '<span class="tag role">' + esc(raw) + '</span>';
  });
  return '<div class="card' + sel + '" draggable="true" data-card="' + d.key + ':' + i + '">' +
    '<div class="card-top"><span class="card-title">' + esc(title) + '</span>' +
      '<button class="more" data-more="' + d.key + ':' + i + '" title="More">···</button></div>' +
    (meta ? '<div class="meta">' + esc(meta) + '</div>' : '') +
    '<div class="meta"><span class="id">' + esc(id) + '</span></div>' +
    (tags ? '<div class="tags">' + tags + '</div>' : '') + '</div>';
}

function renderCrumb(){
  const parts = [];
  const cp = state.curProject;
  parts.push('<span class="cur">' + esc(cp ? cp.name : 'No project selected') + '</span>');
  DEFS.forEach((d, idx) => {
    const c = state.cols[d.key];
    if(c.sel){
      parts.push('<i>›</i><span class="' + (idx === DEFS.length - 1 || !hasChildSel(idx) ? 'cur' : 'lnk') + '" data-crumb="' + idx + '">' + esc(c.sel[d.title]) + '</span>');
    }
  });
  $('#crumb').innerHTML = parts.join('');
}
function hasChildSel(idx){ return DEFS.slice(idx + 1).some(d => state.cols[d.key].sel); }

function clearFrom(idx){
  for(let i = idx; i < DEFS.length; i++) state.cols[DEFS[i].key].sel = null;
  render(idx);
}

function selectCard(card){
  const [key, idx] = card.dataset.card.split(':');
  const c = state.cols[key];
  const row = c.items[idx];
  if(!row) return;
  c.sel = c.sel === row ? null : row;
  card.parentElement.querySelector('.sel')?.classList.remove('sel');
  card.classList.toggle('sel', !!c.sel);
  clearFrom(COL_IDX[key] + 1);
}

// Start from the selected record in startKey column, walk up the fk chain to targetKey column
function ancestorRecord(targetKey, startKey, item = state.cols[startKey]?.sel){
  const si = COL_IDX[startKey], ti = COL_IDX[targetKey];
  if(si == null || ti == null || ti >= si) return null;
  if(!item) return null;
  for(let i = si; i > ti; i--){
    const pid = item[DEFS[i].fk];
    if(pid == null || pid === '') return null;
    const parent = DEFS[i-1];
    item = state.cols[parent.key].byId?.get(String(pid));
    if(!item) return null;
  }
  return item;
}

function inheritValue(rule, parentKey){
  const src = parentKey ? ancestorRecord(rule.ancestor, parentKey) : null;
  const v = src ? src[rule.source] : '';
  return v == null ? '' : String(v);
}

async function fillRefOptions(idx, f, selected){
  const el = document.querySelector('[data-field="' + idx + '"]');
  if(!el) return;
  try{
    const qf = [];
    if(f.project_field && state.filterProject) qf.push({name:f.project_field, operator:'eq', value:state.filterProject});
    const cached = f.table === REQ?.table && (REQ.app || APP) === APP &&
      f.project_field === REQ.project_field && !state.reqLoading && !state.reqErr;
    const rows = cached ? reqsInProject().map(r => r.record) : await fetchAll(f.table, qf, APP);
    const opts = rows.map(r => ({v:String(r[f.value] || ''), t:r[f.title] || String(r[f.value] || '')})).filter(o => o.v);
    el.innerHTML = '<option value="">' + (opts.length ? 'Please select' : 'No records yet — create one first') + '</option>' +
      opts.map(o => '<option value="' + esc(o.v) + '">' + esc(o.t + ' · ' + o.v) + '</option>').join('');
    if(selected != null) el.value = selected;
  }catch(e){
    el.innerHTML = '<option value="">Failed to load — reopen the form</option>';
  }
}

function openForm(key, rec){
  const d = DEF(key);
  const isEdit = !!rec;
  if(!rec && !state.filterProject) return toast('Select a project or create the first requirement first', true);
  if(!rec && d.parent && !state.cols[d.parent].sel) return toast('Select the parent first', true);
  const val = n => rec && rec[n] != null ? rec[n] : '';
  let parentInfo = '';
  if(d.parent){
    const p = rec ? ancestorRecord(d.parent, key, rec) : state.cols[d.parent].sel;
    const pd = DEF(d.parent);
    parentInfo = '<div class="fld"><label>Belongs to ' + esc(pd.label) + '</label><div class="ro">' +
      (p ? esc(p[pd.title]) + ' · ' + esc(p[pd.pk]) : '(Not selected — select the parent first)') + '</div></div>';
  }
  let projInfo = '';
  if(d.project_form && PROJ.form_id_field){
    const cp = state.curProject || {};
    projInfo = '<div class="fld"><label>Owning project</label><div class="ro">' +
      (cp.id ? esc(cp.name) + ' · ' + esc(cp.id) : '(No project selected at top right; fill in the project after creating)') + '</div></div>';
  }
  const inheritInfo = (d.inherit || []).map(rule => {
    const v = isEdit ? (rule.display_only ? ancestorRecord(rule.ancestor, key, rec)?.[rule.source] : val(rule.field)) : inheritValue(rule, d.parent);
    return '<div class="fld"><label>' + esc(rule.label) + '</label><div class="ro">' +
      esc(v || '(no parent yet)') + '</div></div>';
  }).join('');
  const fields = d.fields.map((f, i) => {
    const v = val(f.name);
    let ctl;
    if(f.type === 'textarea') ctl = '<textarea data-field="' + i + '">' + esc(v) + '</textarea>';
    else if(f.type === 'select') ctl = '<select data-field="' + i + '"><option value="">Please select</option>' +
      f.options.map(o => '<option value="' + esc(o) + '"' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select>';
    else if(f.type === 'ref') ctl = '<select data-field="' + i + '"><option value="">Loading…</option></select>';
    else if(f.type === 'number') ctl = '<input type="number" step="0.01" data-field="' + i + '" value="' + esc(v) + '">';
    else ctl = '<input data-field="' + i + '" value="' + esc(v) + '">';
    return '<div class="fld"><label>' + esc(f.label) + (f.required ? '<span class="req">*</span>' : '') + '</label>' + ctl + '</div>';
  }).join('');

  $('#modal').innerHTML =
    '<h3>' + (isEdit ? 'Edit ' : 'New ') + esc(d.label) + '</h3>' +
    '<p class="sub">' + (d.parent ? 'Inherited from the parent — no relation ID needed' : '') + '</p>' +
    parentInfo + projInfo + inheritInfo + fields +
    '<div class="modal-foot"><button class="ghost" id="btnCancel">Cancel</button>' +
    '<button class="primary" id="btnSave">' + (isEdit ? 'Save' : 'Create') + '</button></div>';
  $('#mask').classList.add('on');
  $('#btnCancel').onclick = closeModal;
  $('#btnSave').onclick = () => submitForm(key, rec, d);
  (d.fields || []).forEach((f, i) => {
    if(f.type === 'ref') fillRefOptions(i, f, val(f.name));
  });
}

function closeModal(){
  $('#mask').classList.remove('on');
  $('#modal').classList.remove('wide');
  $('#modal').innerHTML = '';
  if(confirmResolver){ const done = confirmResolver; confirmResolver = null; done(false); }
}

// Native confirm() in built-in browser may be rewritten by host as non-blocking and return false; deletion must use an in-page confirm dialog
let confirmResolver = null;
function askConfirm(title, message){
  return new Promise(resolve => {
    closeModal();
    confirmResolver = resolve;
    const done = ok => {
      const fn = confirmResolver;
      confirmResolver = null;
      closeModal();
      if(fn) fn(ok);
    };
    $('#modal').innerHTML =
      '<h3>' + esc(title) + '</h3>' +
      '<p class="sub" style="white-space:pre-wrap;margin-bottom:0">' + esc(message) + '</p>' +
      '<div class="modal-foot">' +
        '<button type="button" class="ghost" data-cf="no">Cancel</button>' +
        '<button type="button" class="danger" data-cf="yes">Confirm delete</button>' +
      '</div>';
    $('#modal').querySelector('[data-cf="no"]').onclick = () => done(false);
    $('#modal').querySelector('[data-cf="yes"]').onclick = () => done(true);
    $('#mask').classList.add('on');
  });
}

async function submitForm(key, rec, d){
  const payload = [];
  if(!rec && d.parent){
    const p = state.cols[d.parent].sel;
    const pd = DEF(d.parent);
    if(!p){ toast('Select the parent first', true); return; }
    payload.push({name:d.fk, value:[{text:String(p[pd.pk] || ''), type:'text'}]});
  }
  if(!rec && d.project_form && PROJ.form_id_field){
    const cp = state.curProject || {};
    if(!cp.id) return toast("Select a project first", true);
    payload.push({name:PROJ.form_id_field, value:[{text:String(cp.id), type:'text'}]});
    if(cp.name && PROJ.form_name_field) payload.push({name:PROJ.form_name_field, value:[{text:cp.name, type:'text'}]});
  }
  (d.inherit || []).forEach(rule => {
    if(rec || rule.display_only) return;
    const v = inheritValue(rule, d.parent);
    if(v) payload.push({name:rule.field, value:[{text:v, type:'text'}]});
  });
  for(let i = 0; i < d.fields.length; i++){
    const f = d.fields[i];
    const el = document.querySelector('[data-field="' + i + '"]');
    const raw = el ? el.value.trim() : '';
    if(f.required && !raw){ toast('Fill in ' + f.label, true); if(el) el.focus(); return; }
    if(f.type === 'number'){ if(raw !== '') payload.push({name:f.name, value:Number(raw)}); }
    else if(f.type === 'select'){ if(raw) payload.push({name:f.name, value:raw}); }
    else if(f.type === 'ref'){ if(raw) payload.push({name:f.name, value:[{text:raw, type:'text'}]}); }
    else payload.push({name:f.name, value:[{text:raw, type:'text'}]});
  }
  const btn = $('#btnSave'); btn.disabled = true; btn.textContent = 'Saving…';
  try{
    if(rec){
      await api('edit', null, {appName:APP, tableName:d.table, record:{id:rec.__id, payloadFieldList:payload}});
      toast('Saved');
    } else {
      await api('add', null, {appName:APP, tableName:d.table, record:{payloadFieldList:payload}});
      toast('Created');
    }
    closeModal();
    await loadCol(key);
  }catch(e){
    toast('Save failed: ' + (e.message || e), true);
    btn.disabled = false; btn.textContent = rec ? 'Save' : 'Create';
  }
}

// Requirement dropdown options: same source as single-record form fillRefOptions, filtered by current project
async function refOptions(f){
  const qf = [];
  if(f.project_field && state.filterProject) qf.push({name:f.project_field, operator:'eq', value:state.filterProject});
  const cached = REQ && f.table === REQ.table && (REQ.app || APP) === APP &&
    f.project_field === REQ.project_field && !state.reqLoading && !state.reqErr;
  const rows = cached ? reqsInProject().map(r => r.record) : await fetchAll(f.table, qf, APP);
  return rows.map(r => ({v:String(r[f.value] || ''), t:r[f.title] || String(r[f.value] || '')})).filter(o => o.v);
}

// Batch create (process details): customer requirement is chosen once at the top; the table only accepts multiple process detail rows
function batchControl(f, i){
  if(f.type === 'textarea') return '<textarea data-bfield="' + i + '"></textarea>';
  if(f.type === 'select') return '<select data-bfield="' + i + '"><option value="">Please select</option>' +
    f.options.map(o => '<option value="' + esc(o) + '">' + esc(o) + '</option>').join('') + '</select>';
  if(f.type === 'number') return '<input type="number" step="0.01" data-bfield="' + i + '">';
  return '<input data-bfield="' + i + '">';
}
function batchRowHtml(rowFields, cols){
  const cells = rowFields.map(x => '<div>' + batchControl(x.f, x.i) + '</div>').join('');
  return '<div class="brow" style="grid-template-columns:' + cols + '">' + cells +
    '<button type="button" class="ghost bdel" title="Remove this row">×</button>' +
    '<div class="berr"></div></div>';
}
function updateBatchHint(){
  const rows = document.querySelectorAll('#batchRows .brow');
  const h = $('#batchHint');
  if(h) h.textContent = rows.length + ' rows';
}
function openBatchForm(key){
  const d = DEF(key);
  if(!state.filterProject) return toast('Select a project or create the first requirement first', true);
  if(d.parent && !state.cols[d.parent].sel) return toast('Select the parent first', true);
  const refFields = d.fields.map((f, i) => ({f, i})).filter(x => x.f.type === 'ref');
  const rowFields = d.fields.map((f, i) => ({f, i})).filter(x => x.f.type !== 'ref');
  const refHtml = refFields.map(x => {
    const f = x.f;
    return '<div class="fld"><label>' + esc(f.label) + (f.required ? '<span class="req">*</span>' : '') +
      '</label><select data-bref="' + x.i + '"><option value="">Loading…</option></select></div>';
  }).join('');
  const cols = rowFields.map(x => x.f.type === 'number' ? '80px' : x.f.type === 'textarea' ? '1.2fr' : '1fr').join(' ') + ' 26px';
  const head = '<div class="bhead" style="grid-template-columns:' + cols + '">' +
    rowFields.map(x => '<div>' + esc(x.f.label) + (x.f.required ? '<span class="req">*</span>' : '') + '</div>').join('') +
    '<div></div></div>';
  const row = batchRowHtml(rowFields, cols);
  $('#modal').classList.add('wide');
  $('#modal').innerHTML =
    '<h3>Bulk add ' + esc(d.label) + '</h3>' +
    '<p class="sub">' + (d.parent ? 'Inherited from the parent — no relation ID needed; ' : '') + 'Fill in multiple rows at once; blank rows are ignored</p>' +
    refHtml +
    '<div class="bwrap">' + head + '<div id="batchRows">' + row + row + '</div></div>' +
    '<div class="batch-actions"><button type="button" class="ghost" id="btnAddRow">+ Add row</button>' +
    '<span class="sub" id="batchHint"></span></div>' +
    '<div class="modal-foot"><button class="ghost" id="btnCancel">Cancel</button>' +
    '<button class="primary" id="btnSave">Batch create</button></div>';
  $('#mask').classList.add('on');
  $('#btnCancel').onclick = closeModal;
  $('#btnSave').onclick = () => submitBatchForm(key, d, refFields, rowFields);
  $('#btnAddRow').onclick = () => {
    $('#batchRows').insertAdjacentHTML('beforeend', batchRowHtml(rowFields, cols));
    updateBatchHint();
  };
  $('#batchRows').addEventListener('click', e => {
    const btn = e.target.closest('.bdel'); if(!btn) return;
    const rows = $('#batchRows').querySelectorAll('.brow');
    if(rows.length <= 1){
      rows[0].querySelectorAll('input,textarea,select').forEach(el => {
        if(el.tagName === 'SELECT') el.selectedIndex = 0; else el.value = '';
      });
      const err = rows[0].querySelector('.berr'); if(err) err.textContent = '';
      return;
    }
    btn.closest('.brow').remove();
    updateBatchHint();
  });
  refFields.forEach(x => {
    const el = $('#modal').querySelector('[data-bref="' + x.i + '"]');
    if(!el) return;
    refOptions(x.f).then(opts => {
      const prev = el.value;
      const def = state.pickReqs.size === 1 ? [...state.pickReqs][0] : '';
      el.innerHTML = '<option value="">' + (opts.length ? 'Please select' : 'No records yet — create one first') + '</option>' +
        opts.map(o => '<option value="' + esc(o.v) + '">' + esc(o.t + ' · ' + o.v) + '</option>').join('');
      if(prev && opts.some(o => o.v === prev)) el.value = prev;
      else if(def && opts.some(o => o.v === def)) el.value = def;
    }).catch(() => {
      el.innerHTML = '<option value="">Failed to load — reopen the form</option>';
    });
  });
  updateBatchHint();
}
function collectBatchRow(row, d, rowFields, refVals){
  const vals = rowFields.map(x => {
    const el = row.querySelector('[data-bfield="' + x.i + '"]');
    return el ? String(el.value || '').trim() : '';
  });
  if(vals.every(v => !v)) return {empty:true};
  for(let j = 0; j < rowFields.length; j++){
    const x = rowFields[j];
    if(x.f.required && !vals[j]){
      const el = row.querySelector('[data-bfield="' + x.i + '"]');
      return {error:'Fill in ' + x.f.label, focus:el};
    }
  }
  const payload = [];
  if(d.parent){
    const p = state.cols[d.parent].sel;
    const pd = DEF(d.parent);
    if(!p) return {error:'Select the parent first'};
    payload.push({name:d.fk, value:[{text:String(p[pd.pk] || ''), type:'text'}]});
  }
  if(d.project_form && PROJ.id_field){
    const cp = state.curProject || {};
    if(!cp.id) return {error:'Select a project first'};
    payload.push({name:PROJ.id_field, value:[{text:String(cp.id), type:'text'}]});
    if(cp.name && PROJ.name_field) payload.push({name:PROJ.name_field, value:[{text:cp.name, type:'text'}]});
  }
  (d.inherit || []).forEach(rule => {
    if(rule.display_only) return;
    const v = inheritValue(rule, d.parent);
    if(v) payload.push({name:rule.field, value:[{text:v, type:'text'}]});
  });
  d.fields.forEach((f, i) => {
    if(f.type === 'ref'){
      const raw = refVals[i];
      if(raw) payload.push({name:f.name, value:[{text:raw, type:'text'}]});
      return;
    }
    const raw = vals[rowFields.findIndex(x => x.i === i)];
    if(f.type === 'number'){ if(raw !== '') payload.push({name:f.name, value:Number(raw)}); }
    else if(f.type === 'select'){ if(raw) payload.push({name:f.name, value:raw}); }
    else if(raw !== '') payload.push({name:f.name, value:[{text:raw, type:'text'}]});
  });
  return {payload};
}
async function submitBatchForm(key, d, refFields, rowFields){
  const refVals = {};
  for(const x of refFields){
    const el = $('#modal').querySelector('[data-bref="' + x.i + '"]');
    const v = el ? String(el.value || '').trim() : '';
    if(x.f.required && !v){
      toast('Select ' + x.f.label, true);
      if(el) el.focus();
      return;
    }
    refVals[x.i] = v;
  }
  const rows = [...document.querySelectorAll('#batchRows .brow')];
  const jobs = [];
  for(const row of rows){
    const r = collectBatchRow(row, d, rowFields, refVals);
    if(r.empty) continue;
    if(r.error){ toast(r.error, true); if(r.focus) r.focus.focus(); return; }
    jobs.push({row, payload:r.payload});
  }
  if(!jobs.length){ toast('Fill in at least one row', true); return; }
  const btn = $('#btnSave');
  btn.disabled = true;
  let ok = 0;
  const fails = [];
  for(let i = 0; i < jobs.length; i++){
    btn.textContent = 'Saving ' + (i + 1) + '/' + jobs.length + '…';
    try{
      await api('add', null, {appName:APP, tableName:d.table, record:{payloadFieldList:jobs[i].payload}});
      ok++;
      jobs[i].row.remove();
    }catch(e){
      const msg = e.message || String(e);
      fails.push(msg);
      const err = jobs[i].row.querySelector('.berr');
      if(err) err.textContent = 'Failed: ' + msg;
      jobs[i].row.classList.add('bad');
    }
  }
  btn.disabled = false;
  btn.textContent = 'Batch create';
  if(fails.length){
    toast('Created ' + ok + ', ' + fails.length + ' failed: ' + fails[0], true);
    updateBatchHint();
    await loadCol(key);
    return;
  }
  toast('Created ' + ok + ' items');
  closeModal();
  await loadCol(key);
}

// Collect all descendants of a record along the fk chain (excluding itself), ordered from nearest to farthest level
function descendantsOf(key, rec){
  const out = [];
  const pk0 = rec ? String(rec[DEF(key).pk] || '') : '';
  if(!pk0) return out;
  let ids = new Set([pk0]);
  for(let j = COL_IDX[key] + 1; j < DEFS.length; j++){
    const d = DEFS[j];
    if(!d.fk) break;
    const hits = (state.cols[d.key].all || []).filter(it => {
      const fk = it[d.fk];
      return fk != null && fk !== '' && ids.has(String(fk));
    });
    if(!hits.length) break;
    out.push({...d, recs:hits});
    ids = new Set(hits.map(h => String(h[d.pk])));
  }
  return out;
}

// Deleting a record also deletes all its descendants (deepest first)
async function delRec(key, rec){
  const d = DEF(key);
  if(!rec) return;
  const nm = rec[d.title] || rec[d.pk] || 'this record';

  // Descendants must be computed from full data; if any column failed to load, re-fetch first to avoid missing deletes and orphan data
  if(DEFS.some(x => state.cols[x.key].loading)) return toast('Data is loading, try again later', true);
  if(DEFS.some(x => !state.cols[x.key].loaded)){
    await loadAll();
    if(DEFS.some(x => !state.cols[x.key].loaded)){ toast('Some columns did not load; cannot confirm descendants — deletion cancelled', true); return; }
  }

  const plan = descendantsOf(key, rec);
  const count = plan.reduce((n, job) => n + job.recs.length, 0);
  const detail = plan.map(job => job.label + ' ' + job.recs.length).join(', ');
  const tip = count
    ? 'Deleting "' + nm + '" also deletes its ' + count + ' descendant records (' + detail + ').\nThis cannot be undone. Delete anyway?'
    : 'Delete "' + nm + '"? This action cannot be undone.';
  if(!await askConfirm('Delete requirement', tip)) return;

  toast('Deleting ' + (count + 1) + ' records…');
  const jobs = [{...d, recs:[rec]}, ...plan].reverse();
  const {ok, fails} = await batchDelete(jobs);
  if(fails.length) toast('Deletion incomplete (' + ok + ' deleted): ' + fails[0], true);
  else toast(count ? 'Deleted "' + nm + '" and its ' + count + ' descendants' : 'Deleted');
  await Promise.all(jobs.map(job => loadCol(job.key)));
}

async function toggleBadge(key, idx){
  const d = DEF(key), rec = state.cols[key].items[idx];
  const b = (d.badges || []).find(x => x.kind === 'toggle');
  if(!rec || !b) return;
  const cur = String(rec[b.field] || b.options[0]);
  const next = b.options[(b.options.indexOf(cur) + 1) % b.options.length];
  try{
    await api('edit', null, {appName:APP, tableName:d.table, record:{id:rec.__id, payloadFieldList:[{name:b.field, value:next}]}});
    rec[b.field] = next; renderCol(key); toast('Switched to ' + next);
  }catch(e){ toast('Toggle failed: ' + (e.message || e), true); }
}

function openMenuAt(x, y, items){
  const m = $('#menu');
  m.innerHTML = items.map(i => '<button' + (i.danger ? ' class="danger"' : '') + ' data-act="' + i.act + '">' + esc(i.label) + '</button>').join('');
  m.style.left = Math.min(x, window.innerWidth - 120) + 'px';
  m.style.top = Math.min(y, window.innerHeight - 90) + 'px';
  m.classList.add('on');
  m.onclick = ev => {
    const b = ev.target.closest('button'); if(!b) return;
    m.classList.remove('on');
    const it = items.find(i => i.act === b.dataset.act);
    if(it && it.run) it.run();
  };
}

function openMenu(key, idx, x, y){
  const rec = state.cols[key].items[idx];
  openMenuAt(x, y, [
    {act:'edit', label:'Edit', run:() => openForm(key, rec)},
    {act:'del', label:'Delete', danger:true, run:() => delRec(key, rec)}
  ]);
}

$('#board').addEventListener('click', e => {
  const add = e.target.closest('[data-add]');
  if(add){
    const k = add.dataset.add;
    if(k === 'process') openBatchForm(k); else openForm(k, null);
    return;
  }
  const retry = e.target.closest('[data-retry]');
  if(retry){ loadCol(retry.dataset.retry); return; }
  const tog = e.target.closest('[data-toggle]');
  if(tog){ const [k, i] = tog.dataset.toggle.split(':'); toggleBadge(k, +i); return; }
  const more = e.target.closest('[data-more]');
  if(more){ const [k, i] = more.dataset.more.split(':'); const r = more.getBoundingClientRect(); openMenu(k, +i, r.right, r.bottom); return; }
  const card = e.target.closest('[data-card]');
  if(card) selectCard(card);
});
$('#crumb').addEventListener('click', e => {
  const s = e.target.closest('[data-crumb]'); if(!s) return;
  const idx = +s.dataset.crumb;
  if(idx < 0 || !DEFS[idx]) return;
  clearFrom(idx);
});
// Combined filter panel: project radio / requirement multi-select
$('#btnFilt').onclick = e => { e.stopPropagation(); toggleFiltPanel(); };
$('#fpProjList').addEventListener('change', e => {
  const rd = e.target.closest('[data-pid]'); if(!rd) return;
  const id = rd.dataset.pid;
  if(id === state.filterProject) return;
  closeReqCreate(); closeProjCreate();
  state.filterProject = id;
  saveFilterProj(id);
  state.curProject = state.projects.find(p => p.id === id) || null;
  // Requirements follow the project: after switching, keep only selected requirements under this project
  const scoped = new Set(reqsInProject().map(r => r.id));
  state.pickReqs = new Set([...state.pickReqs].filter(x => scoped.has(x)));
  DEFS.forEach(d => state.cols[d.key].sel = null);
  renderFilt();
  // First column is already fully cached; switching projects recomputes locally without requests
  render();
});
$('#fpReqList').addEventListener('change', e => {
  const cb = e.target.closest('[data-rid]'); if(!cb) return;
  const id = cb.dataset.rid;
  if(cb.checked) state.pickReqs.add(id); else state.pickReqs.delete(id);
  renderFilt(true); render(COL_IDX.process);
});
$('#fpAll').onclick = () => { state.pickReqs = new Set(reqsInProject().map(r => r.id)); renderFilt(true); render(COL_IDX.process); };
$('#fpNone').onclick = () => { state.pickReqs = new Set(); renderFilt(true); render(COL_IDX.process); };
$('#fpDone').onclick = () => toggleFiltPanel(false);
$('#fpSearch').addEventListener('input', e => {
  state.kw = e.target.value;
  renderProjList(); renderFiltReqList();
});
$('#filtPanel').addEventListener('click', e => e.stopPropagation());
// Create / edit requirement inside the panel
$('#fpProjAdd').onclick = e => { e.stopPropagation(); closeReqCreate(); openProjCreate(); };
$('#fpReqAdd').onclick = e => { e.stopPropagation(); closeProjCreate(); openReqCreate(); };
$('#fpProjList').addEventListener('click', e => {
  const del = e.target.closest('[data-pdel]');
  if(!del) return;
  e.preventDefault(); e.stopPropagation();
  removePickedProject(del.dataset.pdel);
});
$('#fpReqList').addEventListener('click', e => {
  const btn = e.target.closest('[data-redit],[data-rdel]');
  if(!btn) return;
  e.preventDefault(); e.stopPropagation();
  const id = btn.dataset.redit ?? btn.dataset.rdel;
  const rec = id && state.reqs.find(r => String(r.record.__id) === id)?.record;
  if(!rec) return;
  if(btn.dataset.redit != null){ closeProjCreate(); openReqEdit(rec); }
  else delReq(rec);
});
document.addEventListener('keydown', e => {
  if(e.key !== 'Escape') return;
  if(confirmResolver){ closeModal(); return; }
  const pf = $('#fpProjForm'), rf = $('#fpReqForm');
  if(pf && !pf.hidden){ closeProjCreate(); return; }
  if(rf && !rf.hidden){ closeReqCreate(); return; }
  if(state.filtOpen) toggleFiltPanel(false);
});
$('#mask').addEventListener('click', e => { if(e.target.id === 'mask') closeModal(); });
document.addEventListener('click', e => { if(!e.target.closest('#menu') && !e.target.closest('[data-more]') && !e.target.closest('[data-rdel]')) $('#menu').classList.remove('on'); });
document.addEventListener('click', e => {
  if(state.filtOpen && !e.target.closest('.filt')) toggleFiltPanel(false);
});

$('#board').addEventListener('dragstart', e => {
  const card = e.target.closest('[data-card]'); if(!card) return;
  const [k, i] = card.dataset.card.split(':');
  state.drag = {key:k, idx:+i};
  card.classList.add('drag');
});
$('#board').addEventListener('dragover', e => { if(state.drag){ e.preventDefault(); } });
$('#board').addEventListener('drop', e => {
  const target = e.target.closest('[data-card]'); if(!target || !state.drag) return;
  const [tk, ti] = target.dataset.card.split(':');
  if(tk !== state.drag.key){ state.drag = null; return; }
  const arr = state.cols[tk].items;
  const [moved] = arr.splice(state.drag.idx, 1);
  arr.splice(+ti, 0, moved);
  state.drag = null;
  renderCol(tk);
});
$('#board').addEventListener('dragend', () => { document.querySelectorAll('.card.drag').forEach(el => el.classList.remove('drag')); state.drag = null; });

let toastTimer;
function toast(msg, isErr){
  const t = $('#toast'); t.textContent = msg;
  t.className = 'toast on' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast' + (isErr ? ' err' : ''); }, 2400);
}

function consumeProjectParam(){
  try{
    if(typeof location === "undefined" || !location.search) return "";
    const params = new URLSearchParams(location.search);
    const project = String(params.get("project") || "").trim();
    if(!project) return "";
    if(!state.picked.includes(project)){
      state.picked.push(project);
      savePicked(state.picked);
    }
    state.filterProject = project;
    saveFilterProj(project);
    if(typeof history !== "undefined" && history.replaceState){
      params.delete("project");
      const qs = params.toString();
      history.replaceState(null, "", (location.pathname || "") + (qs ? "?" + qs : "") + (location.hash || ""));
    }
    return project;
  }catch(e){ return ""; }
}
consumeProjectParam();
boot();
render();
