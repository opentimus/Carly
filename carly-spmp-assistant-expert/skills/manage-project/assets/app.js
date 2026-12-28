const DATA = __DATA_JSON__;
const CRED = (typeof window !== "undefined" && window.__TIMUS_CRED__) || null;
const LOCAL_PAGE = typeof window !== "undefined" && window.__TIMUS_LOCAL__ === true;
const READY = LOCAL_PAGE || !!(CRED && CRED.apiBase && CRED.token);
const C = DATA.cards || {};
const APP = C.app_name || "";
const CU = C.customer || {}, PJ = C.project || {}, CH = C.channel || {}, UN = C.unit || {}, PR = C.pricing || {};
const CF = CU.fields || {}, PF = PJ.fields || {}, CHF = CH.fields || {}, UNF = UN.fields || {}, PRF = PR.fields || {};
const ST = C.statuses || {};
const PJ_STATUS = Array.isArray(ST.project) ? ST.project : [];
const DEFAULT_PJ_STATUS = (C.defaults && C.defaults.project_status) || PJ_STATUS[0] || "";
const PAGE_SIZE = Number(C.page_size) || 100;
const ORPHAN = "__none__";
const ACTIVE_PJ_STATUS = PJ_STATUS.find(s => /进行中|已签约|执行|active|progress/i.test(s)) || PJ_STATUS[0] || "";
const REQUIREMENT_PJ_STATUS = PJ_STATUS.includes("需求中") ? "需求中" : "";
const SIGNED_PJ_STATUS = PJ_STATUS.includes("已签约") ? "已签约" : (REQUIREMENT_PJ_STATUS ? PJ_STATUS[PJ_STATUS.indexOf(REQUIREMENT_PJ_STATUS) + 1] || "" : "");
let signPid = "", signStep = 1, signDraft = null, signBusy = false, signDonePid = "", signResult = null;

const PAGE_PATH = "/internal/lowcode/normal/app/table/record/page";
const ADD_PATH = "/internal/lowcode/normal/app/table/record/add";
const EDIT_PATH = "/internal/lowcode/normal/app/table/record/edit";

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

let customers = [], projects = [], units = [], prices = [];
let customerById = new Map(), unitById = new Map();
const projectPage = !!C.projectPage;
let toastTimer = 0;

function textOf(v){
  if(v == null) return "";
  if(Array.isArray(v)) return v.map(x => (x && typeof x === "object") ? (x.text != null ? x.text : (x.name || "")) : String(x)).join("");
  if(typeof v === "object") return textOf(v.value);
  return String(v);
}
function fieldMap(row){
  const map = {};
  (row.payloadFieldList || []).forEach(f => { if(f && f.name) map[f.name] = f.value; });
  return map;
}
function toast(msg, bad){
  const el = $("toast");
  el.textContent = msg;
  el.className = "show" + (bad ? " bad" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ""; }, 2600);
}
function conn(msg, cls){
  const el = $("connBar");
  if(cls === "ok"){ el.textContent = ""; el.className = "conn hidden"; return; }
  el.textContent = msg;
  el.className = "conn " + cls;
}

__API_JS__

function textVal(v){ return [{text: String(v), type: "text"}]; }

async function loadRows(table, fields){
  const names = Object.values(fields).filter(Boolean);
  if(!names.length) return [];
  const rows = await readRows(APP,table,names,PAGE_SIZE);
  const entries = Object.entries(fields);
  return rows.map(row => {
    const values = fieldMap(row);
    const item = {rid: row.id};
    for(const [key, field] of entries) item[key] = textOf(values[field] ?? (field === "id" ? row.id : "")).trim();
    return item;
  }).filter(item => item && (item.name || item.pid));
}

const loadCustomers = () => loadRows(CU.table, {
  cid: CF.customer_id, name: CF.customer, contact: CF.contact, status: CF.status
});
const loadProjects = () => loadRows(PJ.table, {
  pid: PF.project_id, name: PF.project, customerId: PF.customer_id, unitId: PF.unit_id,
  unit: PF.unit, status: PF.status, note: PF.note
});
const loadUnits = () => loadRows(UN.table, {uid: UNF.unit_id, name: UNF.unit});
const loadPrices = async () => {
  const names = [PRF.id, PRF.project, PRF.item_id, PRF.item, PRF.unit, PRF.price].filter(Boolean);
  if(!names.length) return [];
  const rows = await readRows(APP, PR.table, names, PAGE_SIZE);
  const fields = {pricingId: PRF.id || "", projectId: PRF.project, itemId: PRF.item_id, item: PRF.item, unit: PRF.unit, price: PRF.price};
  return rows.map(row => {
    const values = fieldMap(row), item = {rid: row.id};
    for(const [key, field] of Object.entries(fields)) item[key] = field ? textOf(values[field]).trim() : "";
    return item;
  }).filter(item => item.projectId);
};
function groupBy(rows, key){
  const groups = new Map();
  for(const row of rows){
    const id = key(row);
    if(!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  }
  return groups;
}


function customerOf(pid){ return customerById.get(pid); }
function customerName(pid){ return customerById.get(pid)?.name || ""; }
function unitName(uid){ return unitById.get(uid)?.name || ""; }
function pricesOf(pid){ return prices.filter(p => p.projectId === pid); }
function projectOf(pid){ return projects.find(p => p.pid === pid); }
function updateIndexes(){
  customerById = new Map(customers.map(c => [c.cid, c]));
  unitById = new Map(units.map(u => [u.uid, u]));
}
function renderOk(){ updateIndexes(); route(); }
function currentPid(){ return new URLSearchParams(location.hash.slice(1)).get("project") || ""; }
function currentSignPid(){
  const match = /^sign=([^&]+)/.exec(location.hash.slice(1));
  return match ? decodeURIComponent(match[1]) : "";
}

function val(id){ const el = $(id); return el ? (el.value || "") : ""; }
function fField(label, control, req){
  return '<label class="f"><span class="f-label">' + esc(label) + (req ? ' <i>*</i>' : '') + '</span>' +
    control + '<span class="field-error" role="alert"></span></label>';
}
function fInput(id, value, placeholder, disabled){
  return '<input type="text" class="f-in" id="' + id + '" value="' + esc(value || "") +
    '" placeholder="' + esc(placeholder || "") + '" autocomplete="off"' + (disabled ? " disabled" : "") + '>';
}
function fArea(id, value, placeholder){
  return '<textarea class="f-ta" id="' + id + '" rows="2" placeholder="' + esc(placeholder || "") + '">' + esc(value || "") + '</textarea>';
}
function fSel(id, list, current, placeholder){
  const opts = ['<option value="">' + esc(placeholder || "Please select") + '</option>'].concat(
    list.map(o => '<option value="' + esc(o.v) + '"' + (o.v === current ? " selected" : "") + '>' + esc(o.t) + '</option>'));
  return '<span class="f-sel"><select class="f-in" id="' + id + '">' + opts.join("") + '</select></span>';
}
const statusOpts = list => list.map(v => ({v, t:v}));
const unitOpts = () => units.filter(u => u.uid).map(u => ({v:u.uid, t:u.name}));
const customerOpts = () => customers.filter(c => c.cid).map(c => ({v:c.cid, t:c.name}));
const projectStatusOpts = () => statusOpts(PJ_STATUS);
let MODAL_OK = null, modalTrigger = null;
function openModal(cfg){
  if(!MODAL_OK) modalTrigger = document.activeElement;
  const page = document.querySelector?.(".wrap"); if(page) page.inert = true;
  MODAL_OK = cfg.onOk || null;
  $("modalRoot").innerHTML = '<div class="mask" id="modalMask"><div class="modal" role="dialog" aria-modal="true" aria-label="' + esc(cfg.title) + '">' +
    '<div class="m-head"><h2 class="m-title">' + esc(cfg.title) + '</h2>' + (cfg.context ? '<span class="m-context">'+esc(cfg.context)+'</span>' : '') +
    '<button class="m-x" data-act="modal-close" aria-label="Close"><svg viewBox="0 0 16 16" aria-hidden="true" style="width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.6;stroke-linecap:round"><path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/></svg></button></div>' +
    '<div class="m-body">' + (cfg.body || "") + '</div><div class="m-foot"><button class="m-cancel" data-act="modal-close">' + esc(cfg.cancelLabel || "Cancel") + '</button>' +
    '<button class="m-ok" data-act="modal-ok">' + esc(cfg.okLabel || "Save") + '</button></div></div></div>';
  document.body.style.overflow = "hidden";
  const root = $("modalRoot"), first = root.querySelector(".f-in:enabled, .f-ta:enabled") || root.querySelector(".m-ok");
  root.querySelectorAll(".f-label i").forEach(label => label.closest(".f").querySelector("input,select,textarea")?.setAttribute("aria-required","true"));
  first?.focus?.({preventScroll:true});
  root.oninput = ev => { ev.target.removeAttribute("aria-invalid"); const e = ev.target.closest(".f")?.querySelector(".field-error"); if(e) e.textContent = ""; };
}
function closeModal(){
  if($("modalRoot").querySelector(".m-ok:disabled")) return;
  MODAL_OK = null; $("modalRoot").innerHTML = ""; document.body.style.overflow = "";
  const page = document.querySelector?.(".wrap"); if(page) page.inert = false;
  const target = modalTrigger?.isConnected ? modalTrigger : $("btnPrimary"); target?.focus?.({preventScroll:true}); modalTrigger = null;
}
async function runModalOk(){
  const ok = $("modalRoot").querySelector(".m-ok"); if(!MODAL_OK || !ok || ok.disabled) return;
  const modal = $("modalRoot").querySelector(".modal");
  for(const field of modal.querySelectorAll(".f")){
    const input = field.querySelector("input,select,textarea"); if(!input || input.disabled || !field.querySelector(".f-label i")) continue;
    const name = field.querySelector(".f-label").textContent.replace("*","").trim();
    const error = !input.value.trim() ? (input.tagName==="SELECT" ? "Select " : "Fill in ")+name : input.type==="number" && !(Number(input.value)>0) ? "Unit price must be greater than 0" : "";
    if(error){ field.querySelector(".field-error").textContent = error; input.setAttribute("aria-invalid","true"); input.focus(); return; }
  }
  const previous = document.activeElement; modal.setAttribute("aria-busy","true"); modal.inert = true; ok.disabled = true;
  let keep = false;
  try{ keep = (await MODAL_OK()) === false; } catch(err){ toast("Submit failed: " + err.message, true); keep = true; }
  finally{ modal.inert = false; modal.removeAttribute("aria-busy"); ok.disabled = false; if(keep && previous?.isConnected) previous.focus({preventScroll:true}); }
  if(!keep && ok.isConnected) closeModal();
}

function setPrimary(label, act, show){
  const btn = $("btnPrimary"); if(!btn) return;
  if(label) btn.textContent = label; if(act) btn.dataset.act = act; btn.classList.toggle("hidden", show === false);
}
function projectCardHtml(p){
  const customer = customerName(p.customerId);
  const unit = p.unit || unitName(p.unitId);
  const list = pricesOf(p.pid);
  const initial = Array.from(String(p.name || "?").trim())[0] || "?";
  return '<article class="cust-card project-card" data-pid="' + esc(p.pid) + '" data-status="' + esc(p.status) + '" draggable="true">' +
    '<div class="cust-head">' +
      '<span class="cust-avatar" aria-hidden="true">' + esc(initial.toUpperCase()) + '</span>' +
      '<div class="cust-title">' +
        '<h3>' + esc(p.name) + '</h3>' +
        '<p class="cust-meta"><span>' + esc(p.pid || "No ID") + '</span><span> · </span><span>' + esc(customer || "Customer unknown") + '</span></p>' +
      '</div>' +
    '</div>' +
    (p.note ? '<p class="cust-names" title="' + esc(p.note) + '">' + esc(p.note) + '</p>' : '') +
    '<div class="cust-foot"><span class="cust-ops"><button class="icon-btn" data-act="edit-project" data-pid="' + esc(p.pid) + '">' +
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 2.5l2 2-8 8H3.5v-2l8-8z"/></svg>Edit</button></span></div></article>';
}
function pidDesc(a, b){
  return String(b.pid).localeCompare(String(a.pid), "zh-Hans-CN", {numeric:true});
}
const LANE_PREVIEW = 3;
const expandedLanes = new Set();
function toggleLane(status){
  const key = String(status || "");
  if(expandedLanes.has(key)) expandedLanes.delete(key); else expandedLanes.add(key);
  renderProjects();
}
function renderProjects(){
  const query = ($("filterCards").value || "").trim().toLowerCase();
  const all = projects.filter(p => p.pid).sort(pidDesc);
  const match = p => !query || [p.name, p.pid, customerName(p.customerId), p.unit || unitName(p.unitId), p.status, p.note].some(v => String(v || "").toLowerCase().includes(query));
  const statuses = PJ_STATUS.length ? PJ_STATUS.slice() : Array.from(new Set(all.map(p => p.status).filter(Boolean)));
  const groups = new Map(statuses.map(status => [status, []]));
  const others = [];
  for(const p of all){
    if(!match(p)) continue;
    const bucket = groups.has(p.status) ? groups.get(p.status) : (others.push(p), null);
    if(bucket) bucket.push(p);
  }
  if(others.length) groups.set("", others);
  const grid = $("projectGrid");
  grid.classList?.toggle("swimlanes", true);
  grid.innerHTML = Array.from(groups.entries()).map(([status, list], idx) => {
    const collapsible = list.length > LANE_PREVIEW;
    const expanded = expandedLanes.has(status);
    const visible = collapsible && !expanded ? list.slice(0, LANE_PREVIEW) : list;
    const hidden = list.length - visible.length;
    const more = collapsible
      ? '<button type="button" class="lane-more" data-act="toggle-lane" data-status="' + esc(status) + '" aria-expanded="' + (expanded ? "true" : "false") + '">' +
        '<span class="lane-more-label">' + (expanded ? "Show less" : "Show more") + '</span>' +
        (expanded ? "" : '<span class="lane-more-count">+' + hidden + '</span>') + '</button>'
      : "";
    return '<section class="proj-lane" data-lane-status="' + esc(status) + '" data-idx="' + idx + '">' +
      '<header class="proj-lane-head"><h3>' + esc(status || "Not set") + '</h3><span class="lane-count">' + list.length + '</span></header>' +
      '<div class="proj-lane-cards">' + (list.length ? visible.map(projectCardHtml).join("") + more : '<p class="lane-empty">No projects</p>') + '</div>' +
    '</section>';
  }).join("");
}
function currentPid(){ return new URLSearchParams(location.hash.slice(1)).get("project") || ""; }
function renderDetail(){
  const p = projectOf(currentPid());
  if(!p) return false;
  const unit = p.unit || unitName(p.unitId);
  $("pageTitle").textContent = p.name;
  $("pageSub").innerHTML = [p.pid, p.status, customerName(p.customerId) || "Customer unknown", unit || "No delivery unit assigned"].filter(Boolean).map(x => '<span>' + esc(x) + '</span>').join('<span> · </span>');
  $("pageSub").classList.remove("hidden");
  const list = pricesOf(p.pid);
  $("pricingHint").textContent = "Billing item · " + (PR.itemName || "") + " · " + (PR.itemId || "");
  $("pricingList").innerHTML = list.length ? list.map(price => '<div class="pricing-row" data-rid="'+esc(price.rid)+'">' +
    '<div class="p-main"><strong>'+esc(price.unit || "Unnamed sub-item")+'</strong><span>'+esc(price.item || PR.itemName || "Billing item")+' · '+esc(price.itemId || PR.itemId || "")+'</span></div>' +
    '<div class="p-price"><b>'+esc(formatMoney(price.price))+'</b><small>Unit price</small></div>' +
    '</div>').join("") :
    '<div class="pricing-empty">No pricing details yet — use "+ Add detail" at top right to enter sub items and unit prices.</div>';
  return true;
}
function formatMoney(v){
  const n = Number(v); if(!Number.isFinite(n)) return v || "—";
  return "¥ " + n.toLocaleString("zh-CN", {minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2});
}
function route(){
  const signHash = currentSignPid();
  if(signDonePid && signHash === signDonePid){
    $("viewProjects").classList.add("hidden");
    $("viewDetail").classList.add("hidden");
    $("viewSign").classList.remove("hidden");
    $("badges").classList.add("hidden");
    $("tabs").classList.add("hidden");
    $("btnBack").classList.toggle("hidden", true);
    setPrimary("", "", false);
    $("pageTitle").textContent = "Project signing";
    $("pageSub").classList.add("hidden");
    renderSignDone();
    return;
  }
  const signData = signHash ? projectOf(signHash) : null;
  const signing = !!signData && !!REQUIREMENT_PJ_STATUS && !!SIGNED_PJ_STATUS && signData.status === REQUIREMENT_PJ_STATUS;
  if(signHash && !signing){
    location.hash = signData ? "#project=" + encodeURIComponent(signHash) : "";
    return;
  }
  const pid = currentPid(), p = projectOf(pid), detail = !!p;
  if(detail || signing) closeEditProjPop();
  $("viewProjects").classList.toggle("hidden", detail || signing);
  $("viewDetail").classList.toggle("hidden", !detail || signing);
  $("viewSign").classList.toggle("hidden", !signing);
  $("badges").classList.toggle("hidden", detail || signing);
  $("tabs").classList.toggle("hidden", detail || signing);
  $("btnBack").classList.toggle("hidden", !detail && !signing);
  setPrimary("+ Create project", "add-project", !detail && !signing);
  if(signing){
    $("btnBack").textContent = "← Back to projects";
    $("pageTitle").textContent = "Project signing";
    $("pageSub").classList.add("hidden");
    if(signPid !== signHash || !signDraft){
      signPid = signHash;
      signStep = 1;
      signDraft = {prices:[{unit:"", price:""}], receivable:[], payable:[], donePrices:[], doneLedger:[]};
    }
    renderSignView();
    return;
  }
  if(detail){
    renderDetail();
  } else {
    $("pageTitle").textContent = "Project management";
    $("pageSub").classList.add("hidden");
    $("statProjects").textContent = projects.filter(p => p.pid).length;
    $("statActive").textContent = projects.filter(p => p.status === ACTIVE_PJ_STATUS).length;
    $("statPrices").textContent = prices.length;
    renderProjects();
  }
}

function steps(step){
  return '<div class="steps" aria-label="Signing progress">' + ["Basic info","Pricing standard"].map((label,i) => {
    const done=i+1<step, active=i+1===step;
    return '<span class="'+(done?"done":active?"current":"")+'"'+(active?' aria-current="step"':'')+'><b>'+(done?"✓":i+1)+'</b>'+label+'</span>';
  }).join('<i></i>')+'</div>';
}
function fillNewProjectPop(){
  $("newProjName").value = "";
  const note = $("newProjNote");
  if(note) note.value = "";
  if($("newProjNoteWrap")) $("newProjNoteWrap").classList.toggle("hidden", !PF.note);
  const cSel = $("newProjCustomer"), uSel = $("newProjUnit");
  cSel.innerHTML = '<option value="">' + esc(customers.length ? "Select a customer" : "No customers") + '</option>' +
    customerOpts().map(o => '<option value="' + esc(o.v) + '">' + esc(o.t) + '</option>').join("");
  uSel.innerHTML = '<option value="">' + esc(units.length ? "Select a delivery unit" : "No delivery units") + '</option>' +
    unitOpts().map(o => '<option value="' + esc(o.v) + '">' + esc(o.t) + '</option>').join("");
  if($("newProjHint")) $("newProjHint").textContent = "";
}
function closeNewProjectPop(){
  const pop = $("projCreatePop");
  if(pop) pop.classList.add("hidden");
  const btn = $("btnPrimary"); if(btn) btn.setAttribute("aria-expanded", "false");
}
function openNewProject(){
  const pop = $("projCreatePop");
  if(!pop) return;
  if(!pop.classList.contains("hidden")){ closeNewProjectPop(); return; }
  fillNewProjectPop();
  pop.classList.remove("hidden");
  const btn = $("btnPrimary"); if(btn) btn.setAttribute("aria-expanded", "true");
  const input = $("newProjName"); if(input && input.focus) input.focus();
}
/* Edit project: popover next to the card, no dialog */
function closeEditProjPop(){
  document.querySelectorAll(".proj-edit-pop").forEach(el => el.remove());
}
function openEditProject(pid, anchor){
  const p = projectOf(pid); if(!p) return;
  closeEditProjPop();
  const card = (anchor && anchor.closest && (anchor.closest("article.cust-card") || anchor.closest(".project-card"))) || null;
  if(!card) return;
  const opts = (list, current, placeholder) =>
    '<option value="">' + esc(placeholder) + '</option>' +
    list.map(o => '<option value="' + esc(o.v) + '"' + (o.v === current ? " selected" : "") + '>' + esc(o.t) + '</option>').join("");
  const wrap = document.createElement("div");
  wrap.className = "add-pop proj-edit-pop";
  wrap.setAttribute("role", "dialog");
  wrap.setAttribute("aria-label", "Edit project");
  wrap.innerHTML =
    '<label class="pop-fld">Project name<i class="req">*</i><input id="epName" value="' + esc(p.name) + '" placeholder="Required" autocomplete="off"></label>' +
    '<label class="pop-fld">Customer<i class="req">*</i><select id="epCustomer">' + opts(customerOpts(), p.customerId, customers.length ? "Select a customer" : "No customers") + '</select></label>' +
    '<label class="pop-fld">Delivery unit<i class="req">*</i><select id="epUnit">' + opts(unitOpts(), p.unitId, units.length ? "Select a delivery unit" : "No delivery units") + '</select></label>' +
    (PF.note ? '<label class="pop-fld">Note<input id="epNote" value="' + esc(p.note || "") + '" placeholder="Optional" autocomplete="off"></label>' : "") +
    '<div class="pop-foot">' +
      '<span class="hint" id="epHint" role="status"></span>' +
      '<button type="button" class="pop-cancel" id="epCancel">Cancel</button>' +
      '<button type="button" class="pop-submit" id="epSave">Save</button>' +
    '</div>';
  card.appendChild(wrap);
  const anchorEl = (anchor && anchor.closest && anchor.closest("button")) || card;
  if(anchorEl && card && anchorEl.getBoundingClientRect && card.getBoundingClientRect){
    const cardRect = card.getBoundingClientRect(), anchorRect = anchorEl.getBoundingClientRect();
    wrap.style.top = Math.round(anchorRect.bottom - cardRect.top + 8) + "px";
    wrap.style.bottom = "auto";
    wrap.style.left = "auto";
    wrap.style.right = Math.max(0, Math.round(cardRect.right - anchorRect.right)) + "px";
  }
  const hint = $("epHint");
  const close = () => closeEditProjPop();
  $("epCancel").onclick = close;
  $("epSave").onclick = async () => {
    const name = $("epName").value.trim(), customerId = $("epCustomer").value, unitId = $("epUnit").value;
    const note = PF.note ? $("epNote").value.trim() : "";
    hint.textContent = "";
    if(!name){ hint.textContent = "Enter the project name"; $("epName").focus(); return; }
    if(!customerId){ hint.textContent = "Select a customer"; $("epCustomer").focus(); return; }
    if(!unitId){ hint.textContent = "Select a delivery unit"; $("epUnit").focus(); return; }
    if(projects.some(x => x.pid !== pid && x.customerId === customerId && x.name === name)){ hint.textContent = "A project with the same name already exists for this customer"; $("epName").focus(); return; }
    const patch = [];
    if(name !== p.name) patch.push({name: PF.project, value: textVal(name)});
    if(customerId !== p.customerId) patch.push({name: PF.customer_id, value: textVal(customerId)});
    if(unitId !== p.unitId) patch.push({name: PF.unit_id, value: textVal(unitId)});
    if(PF.note && note !== (p.note || "")) patch.push({name: PF.note, value: textVal(note)});
    if(!patch.length){ toast("No changes"); close(); return; }
    const btn = $("epSave");
    btn.disabled = true; btn.textContent = "Saving…";
    try{
      await submitProjectEdit(pid, patch);
      closeEditProjPop();
    }catch(err){
      hint.textContent = "Save failed: " + err.message;
      btn.disabled = false; btn.textContent = "Save";
    }
  };
  wrap.addEventListener("keydown", ev => {
    if(ev.key === "Escape"){ ev.preventDefault(); ev.stopPropagation(); close(); return; }
    if(ev.key === "Enter" && ev.target && ev.target.tagName === "INPUT"){ ev.preventDefault(); $("epSave").click(); }
  });
  setTimeout(() => { const el = $("epName"); if(el) el.focus(); }, 0);
}
async function createProject(){
  const name=val("newProjName").trim(), customerId=val("newProjCustomer"), unitId=val("newProjUnit");
  const status=REQUIREMENT_PJ_STATUS || DEFAULT_PJ_STATUS || PJ_STATUS[0] || "";
  const hint=$("newProjHint");
  if(hint) hint.textContent = "";
  if(!name){ toast("Project name is required", true); if(hint) hint.textContent = "Project name is required"; return false; }
  if(!customerId || !customerById.has(customerId)){ toast("Select a customer", true); if(hint) hint.textContent = "Select a customer"; return false; }
  if(!unitId || !unitById.has(unitId)){ toast("Select a delivery unit", true); if(hint) hint.textContent = "Select a delivery unit"; return false; }
  if(!status){ toast("Select a status", true); return false; }
  if(projects.some(p => p.customerId===customerId && p.name===name)){ toast("A project with the same name already exists for this customer", true); if(hint) hint.textContent = "A project with the same name already exists for this customer"; return false; }
  const list=[{name:PF.customer_id,value:textVal(customerId)},{name:PF.project,value:textVal(name)},{name:PF.unit_id,value:textVal(unitId)},{name:PF.status,value:status}];
  const noteText=PF.note && $("newProjNote") ? val("newProjNote").trim() : "";
  if(PF.note && noteText) list.push({name:PF.note,value:textVal(noteText)});
  const submitBtn=$("projCreateSubmit");
  if(submitBtn){ submitBtn.disabled = true; submitBtn.textContent = "Creating…"; }
  let result;
  try{
    result = await apiPost(ADD_PATH, {appName:APP, tableName:PJ.table, record:{payloadFieldList:list}});
  }catch(err){
    if(submitBtn){ submitBtn.disabled = false; submitBtn.textContent = "Create"; }
    if(err.message.includes("result unknown")){
      toast("The project write result is unknown — check the project list before continuing.", true);
      if(hint) hint.textContent = "The project write result is unknown — check the project list before continuing.";
      await reloadAll(false);
    }else{
      toast(err.message, true);
      if(hint) hint.textContent = err.message;
    }
    return false;
  }
  try{
    const before = new Set(projects.map(p => p.rid));
    projects = await loadProjects();
    updateIndexes();
    closeNewProjectPop();
    renderOk();
    toast("Project created");
    const rid = result && (result.recordId || result.id);
    const created = projects.find(p => !before.has(p.rid) && p.customerId === customerId && p.name === name &&
      (!rid || String(p.rid) === String(rid))) ||
      projects.find(p => p.customerId === customerId && p.name === name);
    if(created && created.pid){
      location.href = "/go?route=requirement&project=" + encodeURIComponent(created.pid);
    }
    return true;
  }catch(err){
    if(submitBtn){ submitBtn.disabled = false; submitBtn.textContent = "Create"; }
    toast("Project saved, but reloading the list failed: " + err.message, true);
    return false;
  }finally{
    if(submitBtn){ submitBtn.disabled = false; submitBtn.textContent = "Create"; }
  }
}
function priceInfoHtml(p){
  return '<div class="price-context">' +
    '<div class="pc-item"><span class="pc-label">Project</span><strong>' + esc(p.name) + '</strong>' + (p.pid ? '<span class="pc-id">' + esc(p.pid) + '</span>' : '') + '</div>' +
    '<div class="pc-item"><span class="pc-label">Linked billing item</span><strong>' + esc(PR.itemName || "Not set") + '</strong>' + (PR.itemId ? '<span class="pc-id">' + esc(PR.itemId) + '</span>' : '') + '</div>' +
  '</div>';
}
function openProject(pid){
  const p=projectOf(pid); if(!p) return;
  location.hash="#project="+encodeURIComponent(pid);
  closeModal();
}
async function saveProject(pid){
  const p=projectOf(pid); if(!p) return false;
  const name=val("editProjName").trim(), customerId=val("editProjCustomer"), unitId=val("editProjUnit");
  if(!name || !customerId || !unitId){ toast("Fill in all project details", true); return false; }
  if(projects.some(x=>x.pid!==pid && x.customerId===customerId && x.name===name)){ toast("A project with the same name already exists for this customer", true); return false; }
  const patch=[];
  if(name!==p.name) patch.push({name:PF.project,value:textVal(name)});
  if(customerId!==p.customerId) patch.push({name:PF.customer_id,value:textVal(customerId)});
  if(unitId!==p.unitId) patch.push({name:PF.unit_id,value:textVal(unitId)});
  const note=PF.note?val("editProjNote").trim():"";
  if(PF.note && note!==(p.note||"")) patch.push({name:PF.note,value:textVal(note)});
  if(!patch.length){ toast("No changes"); return true; }
  await submitProjectEdit(pid, patch);
  return true;
}
async function submitProjectEdit(pid, patch){
  const p = projectOf(pid); if(!p || !p.rid) return;
  try{
    await apiPost(EDIT_PATH, {appName:APP, tableName:PJ.table, record:{id:p.rid, payloadFieldList:patch}});
    toast("Project saved");
  }catch(err){
    if(err.message.includes("result unknown")){
      toast("Project update result unknown; reloading", true);
      await reloadAll(false);
    } else throw err;
    return;
  }
  projects=await loadProjects(); renderOk();
}
function priceRow(n){
  return '<section class="price-line">' +
    '<div class="f"><input class="f-in" placeholder="Sub item" aria-label="Sub item" enterkeyhint="next"><span class="field-error" role="alert"></span></div>' +
    '<div class="f"><input class="f-in" type="number" min="0" step="any" inputmode="decimal" placeholder="0.00" aria-label="Unit price" enterkeyhint="next"><span class="field-error" role="alert"></span></div>' +
    (n>1 ? '<button class="remove-price" data-act="remove-price" aria-label="Remove this row" title="Remove this row">×</button>' : '') +
    '</section>';
}
function addPriceRow(){
  const rows=$("priceRows"); rows.insertAdjacentHTML("beforeend", priceRow(rows.children.length+1));
  const row=rows.lastElementChild; row.querySelectorAll("input").forEach(input=>input.setAttribute("aria-required","true"));
  row.querySelector("input").focus(); row.scrollIntoView({block:"nearest"});
}
function advancePrice(row, target){
  const [name, price] = row.querySelectorAll("input");
  if(!name.value.trim()) return name.focus();
  if(target===name || !(Number(price.value)>0)) return price.focus();
  const next=row.nextElementSibling;
  if(next) next.querySelector("input").focus();
  else if(row.closest("#signPriceRows")) addSignPriceRow();
  else addPriceRow();
}
function openEditPricing(rid){
  const price=prices.find(x=>x.rid===rid); if(!price) return;
  openModal({title:"Edit pricing details", context:price.unit, okLabel:"Save", body:
    fField("Billing item", '<div class="readonly-value">'+esc(price.item || PR.itemName || "Billing item")+' · '+esc(price.itemId || PR.itemId || "")+'</div>') +
    fField("Sub item", fInput("editPriceUnit", price.unit, "Enter the sub-item"), true) +
    fField("Unit price", '<input class="f-in" id="editPriceValue" type="number" min="0" step="any" inputmode="decimal" value="'+esc(price.price)+'" placeholder="0.00">', true),
    onOk:()=>savePriceEdit(price.rid, price.unit, price.price)
  });
}
function papRowHtml(){
  return '<div class="pap-line">' +
    '<input class="pap-in" placeholder="Sub item" aria-label="Sub item" autocomplete="off">' +
    '<input class="pap-in pap-num" type="number" min="0" step="any" inputmode="decimal" placeholder="Unit price" aria-label="Unit price">' +
    '<button type="button" class="pap-del" aria-label="Remove this row" title="Remove this row">×</button>' +
  '</div>';
}
function closePricingAddPop(){
  const pop = $("pricingAddPop");
  if(pop) pop.classList.add("hidden");
}
function openAddPricing(){
  const pop = $("pricingAddPop"); if(!pop) return;
  if(!pop.classList.contains("hidden")){ closePricingAddPop(); return; }
  const p = projectOf(currentPid()); if(!p) return;
  closeEditProjPop();
  $("papInfo").innerHTML = 'Project <b>' + esc(p.name) + '</b> · Billing item ' + esc(PR.itemName || "") + ' · ' + esc(PR.itemId || "");
  $("papRows").innerHTML = papRowHtml();
  $("papHint").textContent = "";
  pop.classList.remove("hidden");
  setTimeout(() => { const el = $("papRows").querySelector("input"); if(el) el.focus(); }, 0);
}
async function saveNewPrices(pid){
  const rows = Array.from($("papRows").children), hint = $("papHint"), btn = $("papSave");
  hint.textContent = "";
  const names = new Set(), lines = [];
  const existing = new Set(prices.filter(x => x.projectId === pid).map(x => x.unit));
  for(const row of rows){
    const [nameInput, priceInput] = row.querySelectorAll("input");
    const unit = nameInput.value.trim(), priceRaw = priceInput.value.trim(), price = Number(priceRaw);
    if(!unit && !priceRaw) continue;
    if(!unit){ hint.textContent = "Fill in the sub-item"; nameInput.focus(); return; }
    if(names.has(unit) || existing.has(unit)){ hint.textContent = "Sub-item \"" + unit + "\" already exists"; nameInput.focus(); return; }
    if(!Number.isFinite(price) || price <= 0){ hint.textContent = "Unit price must be greater than 0"; priceInput.focus(); return; }
    names.add(unit);
    lines.push({row, unit, price});
  }
  if(!lines.length){
    hint.textContent = "Add at least one sub-item and unit price";
    const el = $("papRows").querySelector("input"); if(el) el.focus();
    return;
  }
  btn.disabled = true; btn.textContent = "Saving…";
  let saved = 0;
  try{
    for(const line of lines){
      const payload = [{name: PRF.item_id, value: textVal(PR.itemId || "")},
        {name: PRF.item, value: textVal(PR.itemName || "")},
        {name: PRF.project, value: textVal(pid)},
        {name: PRF.unit, value: textVal(line.unit)},
        {name: PRF.price, value: line.price}];
      try{ await apiPost(ADD_PATH, {appName: APP, tableName: PR.table, record: {payloadFieldList: payload}}); }
      catch(err){
        hint.textContent = "Saved " + saved + " entries, stopped at \"" + line.unit + "\". " +
          (err.message.includes("result unknown") ? "Write result unknown; refresh to verify and avoid duplicates." : err.message);
        if(saved > 0){ try{ prices = await loadPrices(); renderOk(); }catch{} }
        return;
      }
      saved++;
    }
    toast("Pricing details added: " + lines.length);
    closePricingAddPop();
    prices = await loadPrices();
    renderOk();
  }catch(err){
    hint.textContent = "Reload after save failed: " + err.message;
  }finally{
    btn.disabled = false; btn.textContent = "Save details";
  }
}
async function savePriceEdit(rid, oldUnit, oldPrice){
  const unit=val("editPriceUnit").trim(), price=Number(val("editPriceValue"));
  if(!unit){ toast("Sub-item cannot be empty", true); return false; }
  if(!(price>0)){ toast("Unit price must be greater than 0", true); return false; }
  const p=projectOf(currentPid()); if(!p) return false;
  if(prices.some(x=>x.projectId===p.pid && x.rid!==rid && x.unit===unit)){ toast("This sub-item already exists", true); return false; }
  const patch=[];
  if(unit!==oldUnit) patch.push({name:PRF.unit,value:textVal(unit)});
  if(Number(oldPrice)!==price) patch.push({name:PRF.price,value:price});
  if(!patch.length){ toast("No changes"); return true; }
  try{ await apiPost(EDIT_PATH,{appName:APP,tableName:PR.table,record:{id:rid,payloadFieldList:patch}}); toast("Pricing details saved"); }
  catch(err){
    if(err.message.includes("result unknown")){ toast("Update result unknown; reloading", true); await reloadAll(false); return false; }
    toast(err.message, true); return false;
  }
  try{ prices=await loadPrices(); renderDetail(); }catch(err){ toast("Saved, but reloading failed: "+err.message, true); }
  return true;
}
function closeStatusMenus(except){
  document.querySelectorAll(".project-status-menu").forEach(menu => {
    if(menu === except) return;
    menu.hidden = true;
    menu.previousElementSibling?.setAttribute("aria-expanded", "false");
  });
}
function toggleStatusMenu(btn){
  const menu = btn.nextElementSibling;
  if(!menu) return;
  const open = menu.hidden;
  closeStatusMenus(open ? menu : null);
  menu.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
  if(open) menu.querySelector(".selected")?.focus();
}
const SIGN_STEPS = [
  {n:1, label:"Pricing standard"},
  {n:2, label:"Receivables"},
  {n:3, label:"Payables"}
];
function signAllUnits(){
  const units = new Set(pricesOf(signPid).map(x => x.unit).filter(Boolean));
  for(const row of (signDraft ? signDraft.prices : [])){
    const unit = String(row.unit || "").trim();
    if(unit) units.add(unit);
  }
  return Array.from(units);
}
function signUnitPriceMap(){
  const map = new Map(pricesOf(signPid).map(x => [x.unit, Number(x.price) || 0]));
  for(const row of (signDraft ? signDraft.prices : [])){
    const unit = String(row.unit || "").trim(), price = Number(row.price);
    if(unit && Number.isFinite(price)) map.set(unit, price);
  }
  return map;
}
function signLedgerOptions(selected){
  const pricesByUnit = signUnitPriceMap();
  return '<option value="">Select a billing item</option>' + signAllUnits().map(unit => {
    const price = pricesByUnit.get(unit);
    const label = unit + (price ? " · ¥" + formatMoney(price) : "");
    return '<option value="' + esc(unit) + '"' + (unit === selected ? ' selected' : '') + '>' + esc(label) + '</option>';
  }).join("");
}
function signPriceEditRowHtml(line, index){
  return '<div class="sign-price-line" data-sign-row="' + index + '">' +
    '<input class="f-in" data-sign="unit" placeholder="Sub item" aria-label="Sub item" autocomplete="off" value="' + esc((line && line.unit) || "") + '">' +
    '<input class="f-in" data-sign="price" type="number" min="0" step="any" inputmode="decimal" placeholder="0.00" aria-label="Unit price" value="' + esc(line && line.price != null ? line.price : "") + '">' +
    '<button type="button" class="sign-row-del" data-act="sign-remove-price" data-row="' + index + '" aria-label="Remove this row" title="Remove">×</button>' +
  '</div>';
}
function signLedgerEditRowHtml(item, index){
  item = item || {unit:"", qty:"", due:""};
  return '<div class="sign-ledger-line" data-sign-row="' + index + '">' +
    '<select class="f-in" data-sign="ledger-unit" aria-label="Sub item">' + signLedgerOptions(item.unit || "") + '</select>' +
    '<input class="f-in" data-sign="ledger-qty" type="number" min="0" step="any" inputmode="decimal" placeholder="Quantity" aria-label="Quantity" value="' + esc(item.qty == null ? "" : item.qty) + '">' +
    '<input class="f-in" data-sign="ledger-due" type="date" aria-label="Due date" value="' + esc(item.due || "") + '">' +
    '<button type="button" class="sign-row-del" data-act="sign-remove-ledger" data-row="' + index + '" aria-label="Remove this row" title="Remove">×</button>' +
  '</div>';
}
function signHeaderHtml(p){
  return '<div class="sign-project">' +
    '<div class="sign-project-main"><h2>' + esc(p.name) + '</h2>' +
      '<p class="sign-project-meta"><span translate="no">' + esc(p.pid) + '</span><span> · </span><span>' + esc(customerName(p.customerId) || "Customer unknown") + '</span><span> · </span><span>' + esc(p.unit || unitName(p.unitId) || "No delivery unit assigned") + '</span><span> · </span><span>' + esc(p.status) + '</span></p>' +
    '</div>' +
  '</div>';
}
function signStepsHtml(){
  return '<ol class="sign-steps">' + SIGN_STEPS.map(item =>
    '<li class="sign-step' + (signStep === item.n ? ' current' : '') + (signStep > item.n ? ' done' : '') + '" data-step="' + item.n + '">' +
      '<span class="sign-step-no">' + (signStep > item.n ? '✓' : item.n) + '</span><span>' + esc(item.label) + '</span>' +
    '</li>').join('<i></i>') + '</ol>';
}
function signAsideHtml(){
  const existing = pricesOf(signPid);
  const priceMap = signUnitPriceMap();
  const newPrices = signDraft ? signDraft.prices.filter(row => String(row.unit || "").trim()) : [];
  const priceCount = existing.length + newPrices.length;
  const recLines = signDraft ? signDraft.receivable : [];
  const payLines = signDraft ? signDraft.payable : [];
  const total = (rows) => rows.reduce((sum, row) => sum + (Number(row.qty) || 0) * (priceMap.get(row.unit) || 0), 0);
  const row = (label, value) => '<div class="sign-sum-row"><dt>' + esc(label) + '</dt><dd>' + value + '</dd></div>';
  return '<aside class="sign-aside" id="signAside">' +
    '<h3>Summary</h3><dl>' +
    row("Pricing standard", '<b>' + priceCount + '</b>') +
    row("Receivables", '<b>' + recLines.length + '</b><small>' + esc(formatMoney(total(recLines))) + '</small>') +
    row("Payables", '<b>' + payLines.length + '</b><small>' + esc(formatMoney(total(payLines))) + '</small>') +
    '</dl>' +
    (PR.itemId || PR.itemName ? '<p class="sign-aside-note">Billing item · ' + esc(PR.itemName || "") + ' · ' + esc(PR.itemId || "") + '</p>' : "") +
  '</aside>';
}
function signStepBodyHtml(p){
  if(signStep === 1){
    const existing = pricesOf(signPid);
    const rows = (signDraft.prices.length ? signDraft.prices : [{unit:"", price:""}]).map(signPriceEditRowHtml).join("");
    const existingHtml = existing.length
      ? '<div class="sign-existing"><div class="sign-existing-head"><h4>Existing pricing details</h4><span class="hint">' + existing.length + '</span></div>' +
        '<ul>' + existing.map(item => '<li><span>' + esc(item.unit) + '</span><b>' + esc(formatMoney(item.price)) + '</b></li>').join("") + '</ul></div>'
      : "";
    return '<section class="sign-card">' +
      '<div class="sign-card-head"><h3>Pricing standard</h3><p>Enter the billing sub-items and unit prices for this project. Each row becomes a pricing detail.</p></div>' +
      existingHtml +
      '<div class="sign-price-list" id="signPriceRows">' + rows + '</div>' +
      '<button type="button" class="sign-add" data-act="sign-add-price">＋ Add sub item</button>' +
      '<p class="sign-hint" id="signHint" role="status"></p>' +
    '</section>';
  }
  const isRec = signStep === 2;
  const list = isRec ? signDraft.receivable : signDraft.payable;
  const rows = list.map(signLedgerEditRowHtml).join("");
  return '<section class="sign-card">' +
    '<div class="sign-card-head"><h3>' + (isRec ? "Receivables" : "Payables") + '</h3><p>' +
      (isRec ? "Add receivable items linked to the pricing sub-items. You can skip this step." : "Add payable items linked to the pricing sub-items. You can skip this step.") +
    '</p></div>' +
    '<div class="sign-ledger-list" id="signLedgerRows">' + (rows || '<p class="sign-empty">No items yet · click the button below to add one</p>') + '</div>' +
    '<button type="button" class="sign-add" data-act="sign-add-ledger">' + (isRec ? "＋ Add receivable item" : "＋ Add payable item") + '</button>' +
    '<p class="sign-hint" id="signHint" role="status"></p>' +
  '</section>';
}
function signActionsHtml(){
  const last = signStep === 3;
  return '<div class="sign-actions">' +
    '<button type="button" class="sign-btn" data-act="sign-cancel">Cancel</button>' +
    '<div class="sign-actions-right">' +
      (signStep > 1 ? '<button type="button" class="sign-btn" data-act="sign-prev">Previous</button>' : "") +
      '<button type="button" class="sign-btn primary" data-act="sign-next">' + (last ? "Confirm signing" : "Next") + '</button>' +
    '</div>' +
  '</div>';
}
function renderSignView(){
  const p = projectOf(signPid), root = $("viewSign");
  if(!p || !root || !signDraft) return;
  root.innerHTML = signHeaderHtml(p) + signStepsHtml() +
    '<div class="sign-shell">' + signStepBodyHtml(p) + signAsideHtml() + '</div>' + signActionsHtml();
}
function renderSignDone(){
  const r = signResult, root = $("viewSign");
  if(!r || !root) return;
  root.innerHTML = '<section class="sign-done">' +
    '<div class="sign-done-icon" aria-hidden="true">✓</div>' +
    '<h2>Signing complete</h2>' +
    '<p class="sign-done-sub">' + esc(r.name) + ' · ' + esc(r.pid) + '</p>' +
    '<div class="sign-done-stats">' +
      '<div><b>' + r.prices + '</b><span>Pricing standard</span></div>' +
      '<div><b>' + r.receivable + '</b><span>Receivables</span></div>' +
      '<div><b>' + r.payable + '</b><span>Payables</span></div>' +
    '</div>' +
    '<div class="sign-done-actions">' +
      '<button type="button" class="sign-btn" data-act="sign-done-back">Back to projects</button>' +
      '<button type="button" class="sign-btn primary" data-act="sign-done-detail">View project details</button>' +
    '</div>' +
  '</section>';
}
function snapshotSignStep(){
  if(!signDraft) return;
  if(signStep === 1){
    const box = $("signPriceRows");
    if(!box) return;
    const out = [];
    for(const row of Array.from(box.children || [])){
      const unit = row.querySelector('[data-sign="unit"]');
      const price = row.querySelector('[data-sign="price"]');
      if(unit && price) out.push({unit:String(unit.value || ""), price:String(price.value == null ? "" : price.value)});
    }
    signDraft.prices = out.length ? out : [{unit:"", price:""}];
  } else {
    const box = $("signLedgerRows");
    if(!box) return;
    const out = [];
    for(const row of Array.from(box.children || [])){
      const unit = row.querySelector('[data-sign="ledger-unit"]');
      const qty = row.querySelector('[data-sign="ledger-qty"]');
      const due = row.querySelector('[data-sign="ledger-due"]');
      if(unit && qty && due) out.push({unit:String(unit.value || ""), qty:String(qty.value == null ? "" : qty.value), due:String(due.value || "")});
    }
    if(signStep === 2) signDraft.receivable = out; else signDraft.payable = out;
  }
}
function refreshSignSummary(){
  const aside = $("signAside");
  if(aside) aside.outerHTML = signAsideHtml();
}
function validateSignStep(step){
  const hint = $("signHint");
  if(hint) hint.textContent = "";
  const setError = msg => { if(hint) hint.textContent = msg; return null; };
  if(step === 1){
    const existingUnits = new Set(pricesOf(signPid).map(item => item.unit));
    const donePrices = new Set(signDraft.donePrices || []);
    const seen = new Set(), lines = [];
    for(const row of signDraft.prices){
      const unit = String(row.unit || "").trim(), priceRaw = String(row.price == null ? "" : row.price).trim();
      if(!unit && !priceRaw) continue;
      if(!unit) return setError("Fill in the sub-item");
      if(seen.has(unit) || (existingUnits.has(unit) && !donePrices.has(unit))) return setError('Sub-item "' + unit + '" already exists');
      const price = Number(priceRaw);
      if(!Number.isFinite(price) || price <= 0) return setError("Unit price must be greater than 0");
      seen.add(unit);
      lines.push({unit, price});
    }
    if(!lines.length && !existingUnits.size && !(signDraft.donePrices || []).length) return setError("Add at least one sub-item and unit price");
    signDraft.prices = lines;
    return lines;
  }
  const isRec = step === 2;
  const units = new Set(signAllUnits()), valid = [];
  for(const row of (isRec ? signDraft.receivable : signDraft.payable)){
    const unit = String(row.unit || ""), qtyRaw = String(row.qty == null ? "" : row.qty).trim(), due = String(row.due || "").trim();
    if(!unit && !qtyRaw && !due) continue;
    if(!unit || !units.has(unit)) return setError("Select a billing sub-item");
    const qty = Number(qtyRaw);
    if(!Number.isFinite(qty) || qty <= 0) return setError("Quantity must be greater than 0");
    if(!due) return setError("Select a due date");
    valid.push({unit, qty, due});
  }
  if(isRec) signDraft.receivable = valid; else signDraft.payable = valid;
  return valid;
}
async function nextSignStep(){
  if(signBusy || !signDraft) return;
  snapshotSignStep();
  if(signStep < 3){
    if(!validateSignStep(signStep)) return;
    signStep += 1;
    renderSignView();
    return;
  }
  if(!validateSignStep(3)) return;
  await submitSigning();
}
function prevSignStep(){
  if(signBusy || signStep <= 1) return;
  snapshotSignStep();
  signStep -= 1;
  renderSignView();
}
function addSignPriceRow(){
  if(signBusy || !signDraft) return;
  snapshotSignStep();
  signDraft.prices.push({unit:"", price:""});
  renderSignView();
  const inputs = $("signPriceRows")?.querySelectorAll('[data-sign="unit"]');
  if(inputs && inputs.length) inputs[inputs.length - 1].focus();
}
function removeSignPriceRow(index){
  if(signBusy || !signDraft) return;
  snapshotSignStep();
  signDraft.prices.splice(index, 1);
  if(!signDraft.prices.length) signDraft.prices.push({unit:"", price:""});
  renderSignView();
}
function addSignLedgerRow(){
  if(signBusy || !signDraft) return;
  snapshotSignStep();
  const list = signStep === 2 ? signDraft.receivable : signDraft.payable;
  list.push({unit:"", qty:"", due:""});
  renderSignView();
}
function removeSignLedgerRow(index){
  if(signBusy || !signDraft) return;
  snapshotSignStep();
  const list = signStep === 2 ? signDraft.receivable : signDraft.payable;
  list.splice(index, 1);
  renderSignView();
}
async function submitSigning(){
  if(signBusy || !signDraft) return;
  const p = projectOf(signPid), hint = $("signHint");
  if(!p || !REQUIREMENT_PJ_STATUS || !SIGNED_PJ_STATUS || p.status !== REQUIREMENT_PJ_STATUS) return;
  signBusy = true;
  const setControls = disabled => {
    document.querySelectorAll("#viewSign [data-act=\"sign-cancel\"], #viewSign [data-act=\"sign-prev\"], #viewSign [data-act=\"sign-next\"]").forEach(btn => {
      btn.disabled = disabled;
      if(btn.dataset && btn.dataset.act === "sign-next") btn.textContent = disabled ? "Submitting…" : "Confirm signing";
    });
  };
  setControls(true);
  const setHint = msg => { const el = $("signHint"); if(el) el.textContent = msg || ""; };
  const restore = () => { signBusy = false; setControls(false); };
  try{
    const donePrices = new Set(signDraft.donePrices || []);
    for(const line of signDraft.prices){
      const unit = String(line.unit || "").trim();
      if(!unit || donePrices.has(unit)) continue;
      setHint("Saving pricing · " + unit + "…");
      await apiPost(ADD_PATH, {appName:APP, tableName:PR.table, record:{payloadFieldList:[
        {name:PRF.item_id, value:textVal(PR.itemId || "")},
        {name:PRF.item, value:textVal(PR.itemName || "")},
        {name:PRF.project, value:textVal(signPid)},
        {name:PRF.unit, value:textVal(unit)},
        {name:PRF.price, value:Number(line.price)}
      ]}});
      donePrices.add(unit);
      signDraft.donePrices = Array.from(donePrices);
    }
    signDraft.prices = signDraft.prices.filter(line => !donePrices.has(String(line.unit || "").trim()));
    setHint("Loading pricing IDs…");
    prices = await loadPrices();
    const priceByUnit = new Map(pricesOf(signPid).map(item => [item.unit, item.pricingId]));
    const ledgerLines = signDraft.receivable.map(x => ({...x, kind:"应收"})).concat(signDraft.payable.map(x => ({...x, kind:"应付"})));
    const lf = C.ledger && C.ledger.fields;
    if(ledgerLines.length && (!C.ledger || !C.ledger.table || !lf || !lf.pricing || !lf.kind || !lf.qty || !lf.deadline)){
      setHint("Receivable/payable fields are not configured");
      restore();
      return;
    }
    const doneLedger = new Set(signDraft.doneLedger || []);
    for(const line of ledgerLines){
      const key = [line.kind, line.unit, line.qty, line.due].join("|");
      if(doneLedger.has(key)) continue;
      const pricingId = priceByUnit.get(line.unit) || "";
      if(!pricingId){ setHint('No pricing ID matched "' + line.unit + '"'); restore(); return; }
      setHint("Saving " + (line.kind === "应收" ? "receivable" : "payable") + " · " + line.unit + "…");
      await apiPost(ADD_PATH, {appName:APP, tableName:C.ledger.table, record:{payloadFieldList:[
        {name:lf.pricing, value:textVal(pricingId)},
        {name:lf.kind, value:line.kind},
        {name:lf.qty, value:Number(line.qty)},
        {name:lf.deadline, value:line.due + " 00:00:00"}
      ]}});
      doneLedger.add(key);
      signDraft.doneLedger = Array.from(doneLedger);
    }
    setHint("Updating project status…");
    await apiPost(EDIT_PATH, {appName:APP, tableName:PJ.table, record:{id:p.rid, payloadFieldList:[{name:PF.status, value:SIGNED_PJ_STATUS}]}});
    const result = {pid:signPid, name:p.name, prices:signDraft.donePrices.length, receivable:signDraft.receivable.length, payable:signDraft.payable.length};
    try{ projects = await loadProjects(); prices = await loadPrices(); updateIndexes(); }catch(_){}
    signResult = result;
    signDonePid = signPid;
    signDraft = null;
    signBusy = false;
    renderSignDone();
    toast("Signing complete");
  }catch(err){
    restore();
    const message = err && err.message ? err.message : "Signing failed";
    setHint(message);
    toast(message, true);
  }
}
function signProject(pid){
  const p = projectOf(pid);
  if(!p || !REQUIREMENT_PJ_STATUS || !SIGNED_PJ_STATUS || p.status !== REQUIREMENT_PJ_STATUS) return;
  if(signPid !== pid){ signPid = ""; signDraft = null; signStep = 1; }
  signDonePid = "";
  signResult = null;
  location.hash = "#sign=" + encodeURIComponent(pid);
}
async function setProjectStatus(pid, status){
  if(!PJ_STATUS.includes(status)) return;
  const p = projectOf(pid); if(!p || p.status === status) return;
  closeStatusMenus();
  if(REQUIREMENT_PJ_STATUS && SIGNED_PJ_STATUS && p.status === REQUIREMENT_PJ_STATUS && status === SIGNED_PJ_STATUS){
    signProject(pid);
    return;
  }
  const card = Array.from(document.querySelectorAll(".project-card")).find(el => el.dataset.pid === pid);
  if(card && card.classList.contains("saving")) return;
  if(card) card.classList.add("saving");
  try{
    await apiPost(EDIT_PATH, {appName:APP, tableName:PJ.table, record:{id:p.rid, payloadFieldList:[{name:PF.status, value:status}]}});
  }catch(err){
    if(card) card.classList.remove("saving");
    if(err.message.includes("result unknown")){
      toast("Project status update result unknown; reloading to verify", true);
      await reloadAll(false);
    }else toast(err.message, true);
    return;
  }
  try{
    projects = await loadProjects();
    updateIndexes();
    route();
    toast("Project status changed to \"" + status + "\"");
  }catch(err){
    toast("Status saved, but reloading failed: " + err.message, true);
    await reloadAll(false);
  }
}

async function reloadAll(showError=true){
  conn("Loading…", "");
  try{
    [customers,projects,units,prices]=await Promise.all([loadCustomers(),loadProjects(),loadUnits(),loadPrices()]);
    conn("", "ok"); renderOk();
  }catch(err){ conn((showError?"Failed to load: ":"Failed to refresh: ")+err.message, "err"); toast((showError?"Failed to load: ":"Failed to refresh: ")+err.message, true); }
}
async function reloadPrices(){
  try{ prices=await loadPrices(); renderDetail(); }catch(err){ toast("Failed to refresh: "+err.message, true); }
}

document.addEventListener("click", ev => {
  if(ev.target.id === "modalMask") return closeModal();
  if(!ev.target.closest(".project-status-control")) closeStatusMenus();
  const card=ev.target.closest(".project-card"), btn=ev.target.closest("[data-act]");
  if(btn){
    const act=btn.dataset.act, pid=btn.dataset.pid || "", rid=btn.dataset.rid || "";
    ev.stopPropagation();
    if(act==="toggle-lane"){ toggleLane(btn.dataset.status || ""); return; }
    if(act==="sign-cancel"){ location.hash=""; return; }
    if(act==="sign-prev") return prevSignStep();
    if(act==="sign-next") return nextSignStep();
    if(act==="sign-add-price") return addSignPriceRow();
    if(act==="sign-remove-price") return removeSignPriceRow(Number(btn.dataset.row));
    if(act==="sign-add-ledger") return addSignLedgerRow();
    if(act==="sign-remove-ledger") return removeSignLedgerRow(Number(btn.dataset.row));
    if(act==="sign-done-back"){ signDonePid=""; signResult=null; location.hash=""; return; }
    if(act==="sign-done-detail"){ const done=signDonePid; signDonePid=""; signResult=null; location.hash="#project="+encodeURIComponent(done); return; }
    if(act==="modal-close") return closeModal();
    if(act==="modal-ok") return runModalOk();
    if(act==="add-project") return openNewProject();
    if(act==="edit-project") return openEditProject(pid, btn);
    if(act==="back"){ location.hash=""; return; }
    if(act==="add-pricing") return openAddPricing();
    if(act==="edit-pricing") return openEditPricing(rid);
    if(act==="remove-price"){ btn.closest(".price-line").remove(); return; }
    if(act==="sign-add-price"){ addSignPriceRow(); return; }
    if(act==="sign-remove-price"){ btn.closest(".price-line").remove(); refreshSignLedgerOptions(); return; }
    if(act==="sign-add-ledger"){ addSignLedgerRow(btn.dataset.kind); return; }
    if(act==="sign-remove-ledger"){ btn.closest(".sign-ledger-line").remove(); return; }
    return;
  }
  if(card && !ev.target.closest("button,input,select,select,.proj-edit-pop")) location.hash="#project="+encodeURIComponent(card.dataset.pid);
});
document.addEventListener("click", ev => {
  if(document.querySelector(".proj-edit-pop") && !ev.target.closest(".proj-edit-pop") && !ev.target.closest(".project-card") && !ev.target.closest('[data-act="edit-project"]')) closeEditProjPop();
});
document.addEventListener("keydown", ev => {
  if(ev.isComposing) return;
  if(ev.key === "Escape" && document.querySelector(".proj-edit-pop")){ closeEditProjPop(); return; }
  if(MODAL_OK && ev.key==="Tab"){
    const controls=$("modalRoot").querySelectorAll("button:enabled,input:enabled,select:enabled,textarea:enabled");
    if(!controls.length) return;
    const first=controls[0], last=controls[controls.length-1];
    if(ev.shiftKey ? ev.target===first : ev.target===last){ ev.preventDefault(); (ev.shiftKey?last:first).focus(); }
    return;
  }
  if(ev.key==="Escape"){
    const createPop = $("projCreatePop");
    if(createPop && !createPop.classList.contains("hidden")){ closeNewProjectPop(); const btn=$("btnPrimary"); if(btn && btn.focus) btn.focus(); return; }
    const menu = document.querySelector(".project-status-menu:not([hidden])");
    if(menu){ const btn=menu.previousElementSibling; closeStatusMenus(); btn?.focus(); return; }
    if(MODAL_OK!==null || $("modalRoot").innerHTML) closeModal();
    return;
  }
  if(ev.key==="Enter"){
    const t=ev.target; if(!t || t.tagName==="TEXTAREA" || t.tagName==="BUTTON" || t.tagName==="SELECT") return;
    const row=t.closest(".price-line");
    if(row){ ev.preventDefault(); if(!ev.repeat) advancePrice(row,t); return; }
    if(t.closest && t.closest(".modal")){ ev.preventDefault(); return runModalOk(); }
  }
  if((ev.key===" " || ev.key==="Enter") && ev.target.matches(".project-card")){ ev.preventDefault(); ev.target.click(); }
});
if($("projCreateCancel")) $("projCreateCancel").onclick = closeNewProjectPop;
if($("projCreateClose")) $("projCreateClose").onclick = closeNewProjectPop;
if($("projCreateSubmit")) $("projCreateSubmit").onclick = createProject;
if($("projCreatePop")) $("projCreatePop").addEventListener("keydown", ev => {
  if(ev.key === "Escape"){ ev.preventDefault(); ev.stopPropagation(); closeNewProjectPop(); return; }
  if(ev.key === "Enter" && ev.target && ev.target.tagName === "INPUT"){ ev.preventDefault(); createProject(); }
});
document.addEventListener("click", ev => {
  const pop = $("projCreatePop");
  if(!pop || pop.classList.contains("hidden")) return;
  if(ev.target.closest && (ev.target.closest("#projCreatePop") || ev.target.closest("[data-act=\"add-project\"]"))) return;
  closeNewProjectPop();
});
if($("viewSign")){
  $("viewSign").addEventListener("click", ev => {
    const stepEl = ev.target && ev.target.closest ? ev.target.closest(".sign-step.done") : null;
    if(!stepEl || signBusy) return;
    snapshotSignStep();
    signStep = Number(stepEl.dataset.step) || signStep;
    renderSignView();
  });
  const liveUpdate = ev => {
    if(!signDraft || signBusy) return;
    if(!ev.target || !ev.target.closest) return;
    if(!ev.target.closest("#signPriceRows, #signLedgerRows")) return;
    snapshotSignStep();
    refreshSignSummary();
  };
  $("viewSign").addEventListener("input", liveUpdate);
  $("viewSign").addEventListener("change", liveUpdate);
}
let draggedProject = "";
document.addEventListener("dragstart", ev => {
  const card = ev.target && ev.target.closest ? ev.target.closest(".project-card[draggable=true]") : null;
  if(!card || !card.dataset.pid) return;
  draggedProject = card.dataset.pid;
  card.classList.add("dragging");
  if(ev.dataTransfer){
    ev.dataTransfer.effectAllowed = "move";
    try{ ev.dataTransfer.setData("text/plain", draggedProject); }catch(_){}
  }
});
document.addEventListener("dragend", ev => {
  const card = ev.target && ev.target.closest ? ev.target.closest(".project-card") : null;
  if(card) card.classList.remove("dragging");
  document.querySelectorAll(".proj-lane.drop").forEach(lane => lane.classList.remove("drop"));
  draggedProject = "";
});
document.addEventListener("dragover", ev => {
  const lane = ev.target && ev.target.closest ? ev.target.closest(".proj-lane") : null;
  if(!lane) return;
  ev.preventDefault();
  if(ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
  lane.classList.add("drop");
});
document.addEventListener("dragleave", ev => {
  const lane = ev.target && ev.target.closest ? ev.target.closest(".proj-lane") : null;
  if(!lane) return;
  const related = ev.relatedTarget;
  if(!related || !lane.contains(related)) lane.classList.remove("drop");
});
document.addEventListener("drop", ev => {
  const lane = ev.target && ev.target.closest ? ev.target.closest(".proj-lane") : null;
  if(!lane) return;
  ev.preventDefault();
  lane.classList.remove("drop");
  let pid = draggedProject;
  if(!pid && ev.dataTransfer){ try{ pid = ev.dataTransfer.getData("text/plain") || ""; }catch(_){} }
  draggedProject = "";
  const status = lane.dataset.laneStatus || "";
  if(pid && status) setProjectStatus(pid, status);
});
$("filterCards").addEventListener("input", renderProjects);
window.addEventListener("hashchange", () => { updateIndexes(); route(); });
reloadAll();
