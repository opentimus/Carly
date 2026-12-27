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
const STATUS_UI = {"待启动":"Not started","进行中":"In progress","已结束":"Closed"};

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
  const names = [PRF.project, PRF.item_id, PRF.item, PRF.unit, PRF.price].filter(Boolean);
  if(!names.length) return [];
  const rows = await readRows(APP, PR.table, names, PAGE_SIZE);
  const fields = {projectId: PRF.project, itemId: PRF.item_id, item: PRF.item, unit: PRF.unit, price: PRF.price};
  return rows.map(row => {
    const values = fieldMap(row), item = {rid: row.id};
    for(const [key, field] of Object.entries(fields)) item[key] = textOf(values[field]).trim();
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
  return '<article class="cust-card project-card" tabindex="0" data-pid="' + esc(p.pid) + '" data-status="' + esc(p.status) + '">' +
    '<div class="cust-head"><h3>' + esc(p.name) + '</h3>' +
      '<span class="project-status-control"><button type="button" class="chip project-status-chip" data-act="toggle-status" data-pid="' + esc(p.pid) + '" data-v="' + esc(p.status) + '" aria-expanded="false" aria-label="Change project status; current ' + esc(p.status || "Not set") + '">' + (p.status ? esc(STATUS_UI[p.status] || p.status) : "Not set") + '</button>' +
      '<span class="project-status-menu" hidden>' + ['待启动','进行中','已结束'].map(status => '<button type="button" class="' + (status===p.status ? 'selected' : '') + '" data-act="set-status" data-pid="' + esc(p.pid) + '" data-status="' + esc(status) + '">' + esc(STATUS_UI[status] || status) + '</button>').join("") + '</span></span></div>' +
    '<p class="cust-meta"><span>' + esc(p.pid || "No ID") + '</span><span> · </span><span>' + esc(customer || "Customer unknown") + '</span></p>' +
    '<p class="cust-meta"><span>' + esc(unit || "No delivery unit assigned") + '</span><span> · </span><span>' + list.length + ' pricing details</span></p>' +
    (p.note ? '<p class="cust-names" title="' + esc(p.note) + '">' + esc(p.note) + '</p>' : '') +
    '<div class="cust-foot"><span class="cust-ops"><button class="icon-btn" data-act="edit-project" data-pid="' + esc(p.pid) + '">' +
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 2.5l2 2-8 8H3.5v-2l8-8z"/></svg>Edit</button></span></div></article>';
}
let selectedProjectStatus = "";
const projectStatusFilters = $("projectStatusFilters");
function selectProjectStatus(status){
  selectedProjectStatus = status;
  projectStatusFilters.querySelectorAll("button[data-status]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.status === status));
  });
}
projectStatusFilters.addEventListener("click", ev => {
  const button = ev.target.closest("button[data-status]");
  if(!button) return;
  selectProjectStatus(button.dataset.status);
  renderProjects();
});
function pidDesc(a, b){
  return String(b.pid).localeCompare(String(a.pid), "zh-Hans-CN", {numeric:true});
}
function renderProjects(){
  const query = ($("filterCards").value || "").trim().toLowerCase();
  const all = projects.filter(p => p.pid);
  const list = all.filter(p => (!selectedProjectStatus || p.status === selectedProjectStatus) && (!query || [p.name, p.pid, customerName(p.customerId), p.unit || unitName(p.unitId), p.status, p.note].some(v => String(v || "").toLowerCase().includes(query)))).sort(pidDesc);
  $("projectGrid").innerHTML = list.length ? list.map(projectCardHtml).join("") : '<p class="empty-state">' + (all.length ? "No matching projects" : "No signed projects yet · click \"+ Signed project\" at top right to start") + '</p>';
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
  const pid = currentPid(), p = projectOf(pid), detail = !!p;
  if(detail) closeEditProjPop();
  $("viewProjects").classList.toggle("hidden", detail);
  $("viewDetail").classList.toggle("hidden", !detail);
  $("badges").classList.toggle("hidden", detail);
  $("tabs").classList.toggle("hidden", detail);
  $("btnBack").classList.toggle("hidden", !detail);
  if(detail){
    renderDetail();
  } else {
    $("pageTitle").textContent = "Project management";
    $("pageSub").classList.add("hidden");
    $("statProjects").textContent = projects.filter(p => p.pid).length;
    $("statActive").textContent = projects.filter(p => p.status === "进行中").length;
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
function openNewProject(){
  openModal({title:"Signed project", okLabel:"Save and continue", body:
    fField("Project name", fInput("newProjName", "", "Enter the project name"), true) +
    fField("Customer", fSel("newProjCustomer", customerOpts(), "", customers.length ? "Select a customer" : "No customers"), true) +
    fField("Delivery unit", fSel("newProjUnit", unitOpts(), "", units.length ? "Select a delivery unit" : "No delivery units"), true) +
    fField("Status", fSel("newProjStatus", projectStatusOpts(), DEFAULT_PJ_STATUS, "Select a status"), true) +
    (PF.note ? fField("Note", fArea("newProjNote", "", "Optional")) : ""),
    onOk: () => createProject()
  });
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
  const name=val("newProjName").trim(), customerId=val("newProjCustomer"), unitId=val("newProjUnit"), status=val("newProjStatus");
  if(!name){ toast("Project name is required", true); return false; }
  if(!customerId || !customerById.has(customerId)){ toast("Select a customer", true); return false; }
  if(!unitId || !unitById.has(unitId)){ toast("Select a delivery unit", true); return false; }
  if(!status){ toast("Select a status", true); return false; }
  if(projects.some(p => p.customerId===customerId && p.name===name)){ toast("A project with the same name already exists for this customer", true); return false; }
  const list=[{name:PF.customer_id,value:textVal(customerId)},{name:PF.project,value:textVal(name)},{name:PF.unit_id,value:textVal(unitId)},{name:PF.status,value:status}];
  if(PF.note && val("newProjNote").trim()) list.push({name:PF.note,value:textVal(val("newProjNote").trim())});
  const before = new Set(projects.map(p=>p.rid));
  let result;
  try{
    result = await apiPost(ADD_PATH, {appName:APP, tableName:PJ.table, record:{payloadFieldList:list}});
  }catch(err){
    if(!err.message.includes("result unknown")){ toast(err.message, true); return false; }
    openModal({title:"Signed project", body:"The project write result is unknown; check the project list before retrying.", okLabel:"Reload projects", onOk:()=>reloadAll()});
    return false;
  }
  async function lookup(){
    try{ projects=await loadProjects(); prices=await loadPrices(); renderOk(); }
    catch(err){ toast("Project saved, but reloading the list failed: "+err.message, true); return false; }
    const rid=result.recordId || result.id;
    const matches=projects.filter(p=>p.customerId===customerId && p.name===name && !before.has(p.rid) && (!rid || String(p.rid)===String(rid)));
    if(matches.length!==1 || !matches[0].pid){ toast("Could not confirm a unique project ID; try again later", true); return false; }
    const p=matches[0];
    openModal({title:"Pricing standard", context:p.name, okLabel:"Price later", body:steps(2) + priceInfoHtml(p), onOk:()=>openProject(p.pid)});
    return true;
  }
  await lookup();
  return false;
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
  if(next) next.querySelector("input").focus(); else addPriceRow();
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
async function setProjectStatus(pid, status){
  if(!['待启动','进行中','已结束'].includes(status)) return;
  const p = projectOf(pid); if(!p || p.status === status) return;
  closeStatusMenus();
  const btn = Array.from(document.querySelectorAll('.project-status-chip')).find(el => el.dataset.pid === pid);
  if(btn?.disabled) return;
  if(btn) btn.disabled = true;
  try{
    await apiPost(EDIT_PATH, {appName:APP, tableName:PJ.table, record:{id:p.rid, payloadFieldList:[{name:PF.status, value:status}]}});
  }catch(err){
    if(btn) btn.disabled = false;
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
    if(act==="toggle-status") return toggleStatusMenu(btn);
    if(act==="set-status") return setProjectStatus(pid, btn.dataset.status);
    if(act==="modal-close") return closeModal();
    if(act==="modal-ok") return runModalOk();
    if(act==="add-project") return openNewProject();
    if(act==="edit-project") return openEditProject(pid, btn);
    if(act==="back"){ location.hash=""; return; }
    if(act==="add-pricing") return openAddPricing();
    if(act==="edit-pricing") return openEditPricing(rid);
    if(act==="remove-price"){ btn.closest(".price-line").remove(); return; }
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
$("filterCards").addEventListener("input", renderProjects);
window.addEventListener("hashchange", () => { updateIndexes(); route(); });
reloadAll();
