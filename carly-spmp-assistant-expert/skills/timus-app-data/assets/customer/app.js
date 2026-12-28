const DATA = __DATA_JSON__;
const CRED = (typeof window !== "undefined" && window.__TIMUS_CRED__) || null;
const LOCAL_PAGE = typeof window !== "undefined" && window.__TIMUS_LOCAL__ === true;
const READY = LOCAL_PAGE || !!(CRED && CRED.apiBase && CRED.token);
const C = DATA.cards || {};
const APP = C.app_name || "";
const CU = C.customer || {}, PJ = C.project || {}, CH = C.channel || {}, UN = C.unit || {};
const CF = CU.fields || {}, PF = PJ.fields || {}, CHF = CH.fields || {}, UNF = UN.fields || {};
const ST = C.statuses || {};
const CU_STATUS = Array.isArray(ST.customer) ? ST.customer : [];
const PJ_STATUS = Array.isArray(ST.project) ? ST.project : [];
const DEFAULT_PJ_STATUS = (C.defaults && C.defaults.project_status) || PJ_STATUS[0] || "";
const PAGE_SIZE = Number(C.page_size) || 100;
const ORPHAN = "__none__";
const ACTIVE_PJ_STATUS = PJ_STATUS.find(s => /进行中|已签约|执行|active|progress/i.test(s)) || PJ_STATUS[0] || "";

const PAGE_PATH = "/internal/lowcode/normal/app/table/record/page";
const ADD_PATH = "/internal/lowcode/normal/app/table/record/add";
const EDIT_PATH = "/internal/lowcode/normal/app/table/record/edit";

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

let customers = [], projects = [], channels = [], units = [];
let customerById = new Map(), channelById = new Map();
let projectsByCustomer = new Map(), customersByChannel = new Map();
const channelPage = !!C.channelPage;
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
    for(const [key, field] of entries) item[key] = textOf(values[field]).trim();
    return item;
  }).filter(item => item.name);
}

const loadCustomers = () => loadRows(CU.table, {
  cid: CF.customer_id, name: CF.customer, contact: CF.contact, channelId: CF.channel_id,
  channel: CF.channel, status: CF.status, note: CF.note
});
const loadProjects = () => loadRows(PJ.table, {
  pid: PF.project_id, name: PF.project, customerId: PF.customer_id, unitId: PF.unit_id,
  unit: PF.unit, status: PF.status, note: PF.note
});
const loadChannels = () => loadRows(CH.table, {
  cid: CHF.channel_id, name: CHF.channel, contact: CHF.contact, note: CHF.note
});
const loadUnits = () => loadRows(UN.table, {uid: UNF.unit_id, name: UNF.unit});

function groupBy(rows, key){
  const groups = new Map();
  for(const row of rows){
    const id = key(row);
    if(!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  }
  return groups;
}

function customerOf(cid){ return customerById.get(cid); }
function projectsOf(cid){ return projectsByCustomer.get(cid) || []; }
function channelName(c){ return c.channel || channelById.get(c.channelId)?.name || ""; }
function updateIndexesAndStats(){
  customerById = new Map(customers.map(c => [c.cid, c]));
  channelById = new Map(channels.map(c => [c.cid, c]));
  customersByChannel = groupBy(customers, c => c.channelId);
  projectsByCustomer = groupBy(projects, p => customerById.has(p.customerId) ? p.customerId : ORPHAN);
  $("statChannels").textContent = channels.length;
  $("statCustomers").textContent = customers.length;
  $("statProjects").textContent = projects.length;
  $("statActive").textContent = projects.filter(p => p.status === ACTIVE_PJ_STATUS).length;
}

/* Top-right primary action button: label and action follow current view */
function setPrimary(label, act, show){
  const btn = $("btnPrimary");
  if(!btn) return;
  if(label) btn.textContent = label;
  if(act) btn.dataset.act = act;
  btn.classList.toggle("hidden", show === false);
}

/* ── Modal form ─────────────────────────────── */
let MODAL_OK = null, MODAL_BACK = null, modalTrigger = null;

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
  return '<textarea class="f-ta" id="' + id + '" rows="2" placeholder="' + esc(placeholder || "") + '">' +
    esc(value || "") + '</textarea>';
}
function fSel(id, list, current, placeholder){
  const opts = ['<option value="">' + esc(placeholder || "Please select") + '</option>'].concat(
    list.map(o => '<option value="' + esc(o.v) + '"' + (o.v === current ? " selected" : "") + '>' +
      esc(o.t) + '</option>'));
  return '<span class="f-sel"><select class="f-in" id="' + id + '">' + opts.join("") + '</select></span>';
}
function fChannelSel(id, currentId){
  return fSel(id, channels.filter(c => c.cid).map(c => ({v:c.cid, t:c.name})), currentId,
    channels.length ? "Select a channel" : "Create a channel in channel management first");
}
const statusOpts = list => list.map(v => ({v: v, t: v}));
const unitOpts = () => units.map(u => ({v: u.uid, t: u.name}));

function openModal(cfg){
  if(!MODAL_OK) modalTrigger = document.activeElement;
  const page = document.querySelector?.(".wrap");
  if(page) page.inert = true;
  MODAL_OK = cfg.onOk || null;
  MODAL_BACK = cfg.onBack || null;
  $("modalRoot").innerHTML =
    '<div class="mask" id="modalMask">' +
      '<div class="modal" role="dialog" aria-modal="true" aria-label="' + esc(cfg.title) + '">' +
        '<div class="m-head">' +
          '<h2 class="m-title">' + esc(cfg.title) + '</h2>' +
          (cfg.context ? '<span class="m-context">'+esc(cfg.context)+'</span>' : '') +
          '<button class="m-x" data-act="modal-close" aria-label="Close">' +
            '<svg viewBox="0 0 16 16" aria-hidden="true" style="width:14px;height:14px;stroke:currentColor;' +
            'fill:none;stroke-width:1.6;stroke-linecap:round"><path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/></svg>' +
          '</button>' +
        '</div>' +
        '<div class="m-body">' + (cfg.body || "") + '</div>' +
        '<div class="m-foot">' +
          '<button class="m-cancel" data-act="modal-close">' + esc(cfg.cancelLabel || "Cancel") + '</button>' +
          (cfg.onBack ? '<button class="m-cancel" data-act="modal-back">Back</button>' : '') +
          '<button class="m-ok" data-act="modal-ok">' + esc(cfg.okLabel || "Save") + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  document.body.style.overflow = "hidden";
  const root = $("modalRoot");
  const first = root.querySelector(".f-in:enabled, .f-ta:enabled") || root.querySelector(".m-ok");
  for(const label of root.querySelectorAll(".f-label i")){
    label.closest(".f").querySelector("input,select,textarea").setAttribute("aria-required","true");
  }
  first?.focus({preventScroll:true});
  root.oninput = ev => {
    ev.target.removeAttribute("aria-invalid");
    const error = ev.target.closest(".f")?.querySelector(".field-error");
    if(error) error.textContent = "";
  };
}
function closeModal(){
  if($("modalRoot").querySelector(".m-ok:disabled")) return;
  MODAL_OK = null;
  MODAL_BACK = null;
  $("modalRoot").innerHTML = "";
  document.body.style.overflow = "";
  const page = document.querySelector?.(".wrap");
  if(page) page.inert = false;
  const target = modalTrigger?.isConnected ? modalTrigger : $("btnPrimary");
  target?.focus?.({preventScroll:true});
  modalTrigger = null;
}
async function runModalOk(){
  const ok = $("modalRoot").querySelector(".m-ok");
  if(!MODAL_OK || !ok || ok.disabled) return;
  const modal = $("modalRoot").querySelector(".modal");
  for(const field of modal.querySelectorAll(".f")){
    const input = field.querySelector("input,select,textarea");
    if(!input || input.disabled || !field.querySelector(".f-label i")) continue;
    const name = field.querySelector(".f-label").textContent.replace("*","").trim();
    const error = !input.value.trim() ? (input.tagName==="SELECT" ? "Please select " : "Please enter ")+name :
      input.type==="number" && !(Number(input.value)>0) ? "Unit price must be greater than 0" : "";
    if(error){
      field.querySelector(".field-error").textContent = error;
      input.setAttribute("aria-invalid","true");
      input.focus();
      return;
    }
  }
  const previous = document.activeElement;
  modal.setAttribute("aria-busy","true");
  modal.inert = true;
  ok.disabled = true;
  let keep = false;
  try{ keep = (await MODAL_OK()) === false; }
  catch(err){ toast("Submission failed: " + err.message, true); keep = true; }
  finally{
    modal.inert = false;
    modal.removeAttribute("aria-busy");
    ok.disabled = false;
    if(keep && previous?.isConnected) previous.focus({preventScroll:true});
  }
  if(!keep && ok.isConnected) closeModal();
}

function openNewCustomer(){
  const ch = currentChannel();
  openModal({
    title: "New customer",
    okLabel: "Create customer",
    body: fField("Channel", ch ? fInput("newCustChannel", ch.name, "", true) : fChannelSel("newCustChannel", ""), true) +
      fField("Customer name", fInput("newCustName", "", "e.g. Tutian Trading"), true) +
      '<div class="f-grid">' +
        fField("Contact", fInput("newCustContact", "", "Optional")) +
        fField("Status", fSel("newCustStatus", statusOpts(CU_STATUS), CU_STATUS[0] || "", "Select a status")) +
      '</div>' +
      (CF.note ? fField("Note", fArea("newCustNote", "", "Optional")) : ""),
    onOk: () => addCustomer(val("newCustName"), val("newCustContact"),
      ch ? ch.cid : val("newCustChannel"), val("newCustStatus"), val("newCustNote"))
  });
}
function openChannel(ch){
  openModal({
    title: ch ? "Edit channel" : "New channel",
    okLabel: ch ? "Save" : "Create channel",
    body: fField("Channel name", fInput("newChanName", ch?.name, "e.g. Emoo"), true) +
      (CHF.contact ? fField("Contact", fInput("newChanContact", ch?.contact, "Optional")) : "") +
      (CHF.note ? fField("Note", fArea("newChanNote", ch?.note, "Optional")) : ""),
    onOk: () => saveChannel(ch)
  });
}
function steps(step){
  return '<div class="steps" aria-label="Signing progress">' +
    ["Basics","Pricing standard","Receivables","Payables"].map((label,i) => {
      const done = i+1 < step, active = i+1 === step;
      return '<span class="'+(done?"done":active?"current":"")+'"'+(active?' aria-current="step"':'')+'>' +
        '<b>'+(done?"✓":i+1)+'</b>'+label+'</span>';
    }).join('<i></i>')+'</div>';
}

function projHint(msg){
  const el = $("projHint");
  if(el) el.textContent = msg || "";
}
function projStepsHtml(step){
  return '<div class="steps" aria-label="Signing progress">' +
    ["Basics","Pricing standard","Receivables","Payables"].map((label,i) => {
      const done = i+1 < step, active = i+1 === step;
      return '<span class="'+(done?"done":active?"current":"")+'"'+(active?' aria-current="step"':'')+' title="'+label+'">' +
        '<b>'+(done?"✓":i+1)+'</b>'+label+'</span>';
    }).join('<i></i>')+'</div>';
}
function renderProjStep(){
  const body = $("projBody");
  $("projSteps").innerHTML = projStepsHtml(projStep);
  projHint("");
  const nextBtn = $("projNext"), backBtn = $("projBack");
  if(projStep === 1){
    body.innerHTML =
      fField("Project name", fInput("addProjName", draft.name, "Enter a project name"), true) +
      fField("Delivery unit", fSel("addProjUnit", unitOpts(), draft.unitId, "Select a delivery unit"), true);
    nextBtn.textContent = "Next";
    backBtn.classList.add("hidden");
    setTimeout(() => { const el = $("addProjName"); if(el) el.focus(); }, 0);
  }else if(projStep === 2){
    body.innerHTML =
      '<div class="price-info">Project · ' + esc(draft.name) + ' · ' + esc(unitNameOf(draft.unitId)) +
      '<br>Billing item · ' + esc(C.pricing.itemName) + ' · ' + esc(C.pricing.itemId) + '</div>' +
      '<div id="priceRows">' + draft.prices.map((p, i) => priceRow(i + 1, p)).join("") + '</div>' +
      '<button type="button" class="more-price" data-act="add-price">＋ Add sub item</button>' +
      '<div class="price-tip">Press Enter after the unit price to add the next row</div>' +
      '<p id="priceProgress" class="pp-prog" role="status"></p>';
    nextBtn.textContent = "Next";
    backBtn.classList.remove("hidden");
    setTimeout(() => { const el = body.querySelector("#priceRows input"); if(el) el.focus(); }, 0);
  }else{
    const kind = projStep === 3 ? "应收" : "应付";
    const list = kind === "应收" ? draft.receivable : draft.payable;
    body.innerHTML =
      '<div class="price-info">Project · ' + esc(draft.name) + ' · ' + esc(unitNameOf(draft.unitId)) + '</div>' +
      '<div id="ledgerRows">' + (list.length ? list : [null]).map(item => ledgerRowHtml(item)).join("") + '</div>' +
      '<button type="button" class="more-price" data-act="add-ledger">' + (kind === "应收" ? "＋ Add receivable item" : "＋ Add payable item") + '</button>' +
      '<div class="price-tip">Select a billing sub-item, enter quantity and due date (optional)</div>' +
      '<p id="ledgerProgress" class="pp-prog" role="status"></p>';
    nextBtn.textContent = kind === "应付" ? "Confirm signing" : "Next";
    backBtn.classList.remove("hidden");
  }
  nextBtn.disabled = false;
}
function toggleProjPop(open){
  const pop = $("projPop"), btn = $("btnPrimary");
  if(!pop) return;
  if(projBusy) return;
  const next = open === undefined ? pop.classList.contains("hidden") : open;
  if(!next){
    pop.classList.add("hidden");
    if(btn) btn.setAttribute("aria-expanded", "false");
    return;
  }
  openAddProject(currentCid());
}
function openAddProject(cid){
  if(!cid || !$("projPop")) return;
  toggleChanPop(false);
  toggleCustPop(false);
  draft = {cid, name:"", unitId:"", status:DEFAULT_PJ_STATUS, prices:[{unit:"",price:""}], receivable:[], payable:[]};
  projStep = 1;
  $("projCtx").textContent = customerOf(cid)?.name || cid;
  renderProjStep();
  $("projPop").classList.remove("hidden");
  const btn = $("btnPrimary");
  if(btn) btn.setAttribute("aria-expanded", "true");
}
function saveStep1(cid){
  const name = val("addProjName").trim();
  if(!name){ projHint("Please enter the project name"); $("addProjName").focus(); return false; }
  if(projectsOf(cid).some(p => p.name === name)){ projHint("A project with this name already exists under this customer"); $("addProjName").focus(); return false; }
  const unitId = val("addProjUnit");
  if(!unitId){ projHint("Select a delivery unit"); return false; }
  draft.name = name; draft.unitId = unitId; draft.status = draft.status || DEFAULT_PJ_STATUS;
  openPricingStep();
  return false;
}

function priceRow(n, p){
  p = p || {unit:"", price:""};
  return '<section class="price-line">' +
    fField("Sub item", '<input class="f-in" placeholder="Enter sub item name" aria-label="Sub item" enterkeyhint="next" value="'+esc(p.unit)+'">', true) +
    fField("Unit price", '<input class="f-in" type="number" min="0" step="any" inputmode="decimal" placeholder="0.00" aria-label="Unit price" enterkeyhint="next" value="'+esc(p.price == null ? "" : p.price)+'">', true) +
    (n>1 ? '<button class="remove-price" data-act="remove-price" aria-label="Remove this row" title="Remove this row">×</button>' : '') +
    '</section>';
}

function addPriceRow(){
  const rows = $("priceRows");
  rows.insertAdjacentHTML("beforeend", priceRow(rows.children.length + 1));
  const row = rows.lastElementChild;
  row.querySelectorAll("input").forEach(input=>input.setAttribute("aria-required","true"));
  row.querySelector("input").focus();
  row.scrollIntoView({block:"nearest"});
}

function advancePrice(row, target){
  const [name, price] = row.querySelectorAll("input");
  if(!name.value.trim()) return name.focus();
  if(target === name || !(Number(price.value)>0)) return price.focus();
  const next = row.nextElementSibling;
  if(next) next.querySelector("input").focus();
  else addPriceRow();
}

function unitNameOf(uid){
  const u = units.find(x => x.uid === uid);
  return (u && u.name) || uid || "";
}

function openPricingStep(){
  projStep = 2;
  renderProjStep();
}

function snapshotStep2(){
  const box = $("priceRows");
  if(!box) return;
  const out = [];
  for(const row of Array.from(box.children)){
    const inputs = row.querySelectorAll("input");
    if(!inputs || !inputs.length) continue;
    const unit = String(inputs[0].value || "").trim();
    const price = inputs[1] ? String(inputs[1].value || "").trim() : "";
    if(unit || price) out.push({unit, price});
  }
  draft.prices = out.length ? out : [{unit:"", price:""}];
}

function saveStep2(){
  const box = $("priceRows");
  if(!box){ projHint("Missing billing sub-items"); return false; }
  const names = new Set(), lines = [];
  for(const row of Array.from(box.children)){
    const inputs = row.querySelectorAll("input");
    const unitInput = inputs[0], priceInput = inputs[1];
    if(!unitInput || !priceInput) continue;
    const unit = unitInput.value.trim(), price = Number(priceInput.value);
    if(!unit || names.has(unit) || !Number.isFinite(price) || price <= 0){
      setTimeout(() => (!unit || names.has(unit) ? unitInput : priceInput).focus(), 0);
      projHint(!unit ? "Please enter a sub item" : names.has(unit) ? "Duplicate sub item" : "Unit price must be greater than 0");
      return false;
    }
    names.add(unit);
    lines.push({unit, price});
  }
  if(!lines.length){ projHint("Please enter a sub item"); return false; }
  draft.prices = lines;
  openLedgerStep("应收", 3);
  return false;
}

/* ── Contracted project popover state ── */
let draft = null, projStep = 1, projBusy = false;

async function fetchPricing(pid){
  const cfg = C.pricing;
  if(!cfg || !cfg.table || !cfg.fields) return [];
  const f = cfg.fields;
  const names = [f.id, f.project, f.unit, f.price].filter(Boolean);
  if(!names.length) return [];
  const rows = await readRows(APP, cfg.table, names, PAGE_SIZE);
  return rows.map(row => {
    const map = fieldMap(row);
    return {
      pricingId: textOf(map[f.id]).trim(),
      project: textOf(map[f.project]).trim(),
      unit: textOf(map[f.unit]).trim(),
      price: textOf(map[f.price]).trim()
    };
  }).filter(x => x.pricingId && x.project === pid);
}

function ledgerRowHtml(item){
  item = item || {unit:"", qty:"", due:""};
  const opts = ['<option value="">Select a billing item</option>'].concat(
    draft.prices.map(p => {
      const label = p.unit + (p.price ? " · ¥" + p.price : "");
      return '<option value="'+esc(p.unit)+'"'+(p.unit === item.unit ? " selected" : "")+'>'+esc(label)+'</option>';
    })).join("");
  return '<section class="ledger-line">' +
    '<span class="f-sel"><select class="f-in ledger-sub" aria-label="Sub item">'+opts+'</select></span>' +
    '<input class="f-in ledger-qty" type="number" min="0" step="any" inputmode="decimal" placeholder="Quantity" aria-label="Quantity" value="'+esc(item.qty == null ? "" : item.qty)+'">' +
    '<input class="f-in ledger-due" type="date" aria-label="Due date" value="'+esc(item.due || "")+'">' +
    '<button class="remove-price" data-act="remove-ledger" aria-label="Remove this row" title="Remove this row">×</button>' +
    '</section>';
}

function addLedgerRow(){
  const rows = $("ledgerRows");
  if(!rows) return;
  rows.insertAdjacentHTML("beforeend", ledgerRowHtml(null));
  const line = rows.lastElementChild;
  line.querySelector(".ledger-sub").focus();
  line.scrollIntoView({block:"nearest"});
}

function openLedgerStep(kind, stepNo){
  projStep = stepNo;
  renderProjStep();
}

function snapshotLedger(kind){
  const box = $("ledgerRows");
  if(!box) return;
  const out = [];
  for(const row of Array.from(box.children)){
    const sub = row.querySelector(".ledger-sub"), qty = row.querySelector(".ledger-qty"), due = row.querySelector(".ledger-due");
    if(!sub) continue;
    const unit = sub.value, n = qty ? String(qty.value || "").trim() : "", d = due ? String(due.value || "").trim() : "";
    if(unit || n || d) out.push({unit, qty: n, due: d});
  }
  if(kind === "应收") draft.receivable = out; else draft.payable = out;
}

async function saveStepLedger(kind){
  const isRec = kind === "应收";
  const box = $("ledgerRows");
  const rows = box ? Array.from(box.children) : [];
  const lines = [];
  for(const row of rows){
    const sub = row.querySelector(".ledger-sub");
    const qty = row.querySelector(".ledger-qty");
    const due = row.querySelector(".ledger-due");
    if(!sub) continue;
    const unit = sub.value, n = Number(qty.value), d = String(due.value || "").trim();
    if(!unit && !String(qty.value || "").trim() && !d) continue;
    if(!unit){ projHint("Please select a sub item"); setTimeout(() => sub.focus(), 0); return false; }
    if(!Number.isFinite(n) || n <= 0){ projHint("Quantity must be greater than 0"); setTimeout(() => qty.focus(), 0); return false; }
    if(!d){ projHint("Please select a due date"); setTimeout(() => due.focus(), 0); return false; }
    lines.push({unit, qty: n, due: d});
  }
  if(isRec){
    draft.receivable = lines;
    openLedgerStep("应付", 4);
    return false;
  }
  draft.payable = lines;
  projBusy = true;
  $("projNext").disabled = true; $("projCancel").disabled = true; $("projBack").disabled = true;
  $("projNext").textContent = "Submitting…";
  let res = false;
  try{ res = await commitDraft(); }
  finally{
    projBusy = false;
    $("projCancel").disabled = false; $("projBack").disabled = false;
    $("projNext").disabled = false;
  }
  if(res === true){
    toggleProjPop(false);
    return true;
  }
  if(res === "unknown" || res === "partial") projHint(res === "unknown" ? "Submission interrupted — check whether the project and pricing were saved first" : "Partially saved — check and complete on the Pricing / Receivable pages");
  renderProjButtons();
  return false;
}
function renderProjButtons(){
  if(!$("projNext")) return;
  $("projNext").textContent = projStep === 1 ? "Next" : projStep === 4 ? "Confirm signing" : "Next";
}

/* Single submit: create project → look up project number → write pricing → match pricing ID → write receivable/payable items */
async function commitDraft(){
  if(!draft) return false;
  const setMsg = msg => { const el = $("ledgerProgress"); if(el) el.textContent = msg; };
  const cid = draft.cid, name = draft.name;

  setMsg("Creating the project…");
  const before = new Set(projects.map(p => p.rid));
  let result;
  try{
    result = await apiPost(ADD_PATH, {appName:APP, tableName:PJ.table, record:{payloadFieldList:[
      {name:PF.customer_id, value:textVal(cid)},
      {name:PF.project, value:textVal(name)},
      {name:PF.unit_id, value:textVal(draft.unitId)},
      {name:PF.status, value:draft.status}
    ]}});
  }catch(err){
    if(err.message.includes("result unknown")){ toast("The project write result is unknown — check the project list before continuing.", true); return "unknown"; }
    toast("Failed to create the project: "+err.message, true); return false;
  }
  try{
    projects = await loadProjects(); updateIndexesAndStats(); route();
  }catch(err){
    toast("Project saved, but reload failed: "+err.message, true); return "unknown";
  }
  const rid = result.recordId || result.id;
  const matches = projects.filter(p => p.customerId === cid && p.name === name && !before.has(p.rid) &&
    (!rid || String(p.rid) === String(rid)));
  if(matches.length !== 1 || !matches[0].pid){
    toast("Could not confirm a unique project ID — check again shortly", true);
    return "unknown";
  }
  const pid = matches[0].pid;

  const pfg = C.pricing.fields;
  const {itemId, itemName} = C.pricing;
  for(let i = 0; i < draft.prices.length; i++){
    const p = draft.prices[i];
    setMsg("Saving pricing "+(i+1)+"/"+draft.prices.length+"…");
    try{
      await apiPost(ADD_PATH, {appName:APP, tableName:C.pricing.table, record:{payloadFieldList:[
        {name:pfg.item_id, value:textVal(itemId)},
        {name:pfg.item, value:textVal(itemName)},
        {name:pfg.project, value:textVal(pid)},
        {name:pfg.unit, value:textVal(p.unit)},
        {name:pfg.price, value:Number(p.price)}
      ]}});
    }catch(err){
      toast("Project created, but pricing \""+p.unit+"\" failed to save: "+err.message+"; check and complete on the project pricing page", true);
      return "partial";
    }
  }

  const ledgerLines = draft.receivable.map(x => ({...x, kind:"应收"}))
    .concat(draft.payable.map(x => ({...x, kind:"应付"})));
  if(ledgerLines.length){
    const lf = C.ledger && C.ledger.fields;
    if(!lf || !lf.pricing || !lf.kind || !lf.qty || !lf.deadline){
      toast("Project and pricing saved, but receivable/payable fields are not configured", true);
      return "partial";
    }
    let priced = [];
    try{ priced = await fetchPricing(pid); }catch(err){ priced = []; }
    const priceByUnit = new Map(priced.map(x => [x.unit, x.pricingId]));
    for(const line of ledgerLines){
      const pricingId = priceByUnit.get(line.unit) || "";
      if(!pricingId){
        toast("Project and pricing saved, but no pricing ID matched \""+line.unit+"\"; check and complete on the receivable/payable page", true);
        return "partial";
      }
      setMsg(line.kind === "应收" ? "Saving receivable item…" : "Saving payable item…");
      try{
        await apiPost(ADD_PATH, {appName:APP, tableName:C.ledger.table, record:{payloadFieldList:[
          {name:lf.pricing, value:textVal(pricingId)},
          {name:lf.kind, value:line.kind},
          {name:lf.qty, value:line.qty},
          {name:lf.deadline, value:line.due + " 00:00:00"}
        ]}});
      }catch(err){
        toast("Project and pricing saved, but the " + (line.kind === "应收" ? "receivable" : "payable") + " item \"" + line.unit + "\" failed to save: " + err.message, true);
        return "partial";
      }
    }
  }

  setMsg("");
  toast("Signing complete");
  return true;
}

/* ── Edit customer: popover next to card, no dialog ── */
function closeCustEditPop(){
  document.querySelectorAll(".cust-edit-pop").forEach(el => el.remove());
}
function openEditCustomer(cid, anchor){
  const c = customerOf(cid);
  if(!c) return;
  closeCustEditPop();
  const card = (anchor && anchor.closest && (anchor.closest("article.cust-card") || anchor.closest(".cust-card"))) || null;
  if(!card) return;
  const wrap = document.createElement("div");
  wrap.className = "add-pop wide cust-edit-pop";
  wrap.setAttribute("role", "dialog");
  wrap.setAttribute("aria-label", "Edit customer");
  const chanHtml = (!channelPage && CF.channel_id)
    ? '<label class="pop-fld">Channel<i class="req">*</i><select id="ecChannel">' +
      '<option value="">' + (channels.length ? "Select a channel" : "Create a channel in channel management first") + '</option>' +
      channels.filter(x => x.cid).map(x => '<option value="' + esc(x.cid) + '"' + (x.cid === c.channelId ? " selected" : "") + '>' + esc(x.name) + '</option>').join("") +
      '</select></label>'
    : "";
  const noteHtml = CF.note
    ? '<label class="pop-fld">Note<input id="ecNote" value="' + esc(c.note || "") + '" placeholder="Optional" autocomplete="off"></label>'
    : "";
  wrap.innerHTML =
    '<label class="pop-fld">Customer name<i class="req">*</i><input id="ecName" value="' + esc(c.name) + '" placeholder="Required" autocomplete="off"></label>' +
    (CF.contact ? '<label class="pop-fld">Contact<i class="req">*</i><input id="ecContact" value="' + esc(c.contact || "") + '" placeholder="Required" autocomplete="off"></label>' : "") +
    chanHtml +
    noteHtml +
    '<div class="pop-foot">' +
      '<span class="hint" id="ecHint" role="status"></span>' +
      '<button type="button" class="pop-cancel" id="ecCancel">Cancel</button>' +
      '<button type="button" class="pop-submit" id="ecSave">Save</button>' +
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
  const hint = $("ecHint");
  const close = () => closeCustEditPop();
  $("ecCancel").onclick = close;
  $("ecSave").onclick = async () => {
    const name = $("ecName").value.trim();
    const contact = CF.contact ? $("ecContact").value.trim() : "";
    hint.textContent = "";
    if(!name){ hint.textContent = "Please enter the customer name"; $("ecName").focus(); return; }
    if(CF.contact && !contact){ hint.textContent = "Please enter the contact"; $("ecContact").focus(); return; }
    if(customers.some(x => x.name === name && x.cid !== cid)){ hint.textContent = "A customer with this name already exists"; $("ecName").focus(); return; }
    const channelId = (!channelPage && CF.channel_id) ? ($("ecChannel").value || "") : c.channelId;
    if(!channelPage && CF.channel_id && !channelId){ hint.textContent = "Select a channel"; return; }
    const note = CF.note ? $("ecNote").value.trim() : "";
    const patch = [];
    if(name !== c.name) patch.push({name: CF.customer, value: textVal(name)});
    if(CF.contact && contact !== c.contact) patch.push({name: CF.contact, value: textVal(contact)});
    if(CF.channel_id && channelId !== c.channelId) patch.push({name: CF.channel_id, value: textVal(channelId)});
    if(CF.note && note !== c.note) patch.push({name: CF.note, value: textVal(note)});
    if(!patch.length){ toast("Nothing changed"); close(); return; }
    $("ecSave").disabled = true; $("ecSave").textContent = "Saving…";
    try{
      await submit(EDIT_PATH, CU, {id: c.rid, payloadFieldList: patch}, "Saved");
      closeCustEditPop();
    }catch(err){
      hint.textContent = "Save failed: " + err.message;
      $("ecSave").disabled = false; $("ecSave").textContent = "Save";
    }
  };
  wrap.addEventListener("keydown", ev => {
    if(ev.key === "Escape"){ ev.preventDefault(); ev.stopPropagation(); close(); return; }
    if(ev.key === "Enter" && ev.target && ev.target.tagName === "INPUT"){ ev.preventDefault(); $("ecSave").click(); }
  });
  setTimeout(() => { const el = $("ecName"); if(el){ el.focus(); } }, 0);
}
function openEditProject(rid){
  const p = projects.find(x => x.rid === rid);
  if(!p) return;
  openModal({
    title: "Edit project",
    okLabel: "Save",
    body: fField("Project name", fInput("editProjName", p.name, "Project name"), true) +
      '<div class="f-grid">' +
        (PF.unit_id ? fField("Delivery unit", fSel("editProjUnit", unitOpts(), p.unitId, "Select a delivery unit")) : "") +
        (PF.status ? fField("Status", fSel("editProjStatus", statusOpts(PJ_STATUS), p.status, "Not set")) : "") +
      '</div>' +
      (PF.note ? fField("Note", fArea("editProjNote", p.note, "Optional")) : ""),
    onOk: () => saveProject(rid)
  });
}

function chanCardHtml(ch){
  const list = customersByChannel.get(ch.cid) || [];
  return '<article class="chan-card" tabindex="0" data-cid="' + esc(ch.cid) + '">' +
    '<div class="cust-head">' +
      '<span class="chan-mark">' + esc((ch.name || "?").slice(0, 1)) + '</span>' +
      '<h3>' + esc(ch.name) + '</h3>' +
    '</div>' +
    '<p class="cust-meta">' + esc(ch.cid) +
      (ch.contact ? ' · ' + esc(ch.contact) : '') + '</p>' +
    '<p class="cust-meta">' + list.length + ' customers</p>' +
    (ch.note ? '<p class="chan-names" title="' + esc(ch.note) + '">' + esc(ch.note) + '</p>' : '') +
    '<div class="cust-foot cust-ops">' +
      '<button class="icon-btn" data-act="edit-channel" data-cid="' + esc(ch.cid) + '">' +
        '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 2.5l2 2-8 8H3.5v-2l8-8z"/></svg>Edit' +
      '</button>' +
    '</div>' +
  '</article>';
}

let selectedStatus = "";
const filters = $("statusFilters");
function setStatus(status){
  selectedStatus = status;
  for(const item of filters.querySelectorAll("button")){
    item.setAttribute("aria-pressed", String(item.dataset.status === status));
  }
}
filters.addEventListener("click", ev => {
  const button = ev.target.closest("button[data-status]");
  if(!button) return;
  setStatus(button.dataset.status);
  filterCards();
});

function filterCards(){
  const channel = channelPage && !currentChannel();
  const field = $("filterCards");
  const grid = $(channel ? "chanGrid" : "custGrid");
  field.placeholder = channel ? "Search channels" : "Search customers";
  const query = field.value.trim().toLowerCase();
  const cards = grid.querySelectorAll("article");
  let found = false;
  for(const card of cards){
    if(query && !card.searchTerms){
      card.searchTerms = Array.from(card.querySelectorAll("h3,p,.chip"), el => el.textContent.toLowerCase());
    }
    const match = (!selectedStatus || card.dataset.status === selectedStatus) &&
      (!query || card.searchTerms.some(term => term.includes(query)));
    card.classList.toggle("hidden", !match);
    if(match) found = true;
  }
  $("noMatch").classList.toggle("hidden", !cards.length || found);
}
$("filterCards").addEventListener("input", filterCards);

function renderChannels(){
  $("chanGrid").innerHTML = channels.length
    ? channels.map(chanCardHtml).join("")
    : '<p class="hint">No partner channels yet — click "+ New channel" at top right to start</p>';
  setPrimary("+ New channel", "new-channel");
}

function cardHtml(c, orphan){
  const cid = orphan ? ORPHAN : c.cid;
  const channel = orphan ? "" : channelName(c);
  const draggable = !orphan && !channelPage && !!c.status ? ' draggable="true"' : "";
  const initial = Array.from(String(c.name || "?").trim())[0] || "?";
  return '<article class="cust-card' + (orphan ? " orphan" : "") + '" data-cid="' + esc(cid) + '" data-status="' + esc(c.status) + '"' + draggable + '>' +
    '<div class="cust-head">' +
      '<span class="cust-avatar" aria-hidden="true">' + esc(initial.toUpperCase()) + '</span>' +
      '<div class="cust-title">' +
        '<h3>' + esc(c.name) + '</h3>' +
        '<p class="cust-meta">' + esc(orphan ? "Owner missing" : c.cid) +
          (c.contact ? ' · ' + esc(c.contact) : '') +
          (channel ? ' · ' + esc(channel) : '') + '</p>' +
      '</div>' +
    '</div>' +
    (c.note && !orphan ? '<p class="cust-names" title="' + esc(c.note) + '">' + esc(c.note) + '</p>' : '') +
    '<div class="cust-foot">' +
      (orphan ? '' :
        '<span class="cust-ops">' +
          '<button class="icon-btn" data-act="edit-cust" data-cid="' + esc(cid) + '">' +
            '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 2.5l2 2-8 8H3.5v-2l8-8z"/></svg>Edit' +
          '</button>' +
        '</span>') +
    '</div>' +
  '</article>';
}

function renderCustomers(list){
  setPrimary("+ New customer", "new-customer");
  const grid = $("custGrid");
  if(channelPage){
    grid.classList?.toggle("swimlanes", false);
    const parts = list.map(c => cardHtml(c, false));
    if(projectsOf(ORPHAN).length) parts.push(cardHtml({name:"Unassigned customer"}, true));
    grid.innerHTML = parts.length ? parts.join("") : '<p class="hint">No customers yet — click "+ New customer" at top right to start</p>';
    return;
  }
  grid.classList?.toggle("swimlanes", true);
  const laneOrder = ["公海", "对接中", "正常"];
  const statuses = CU_STATUS.length ? CU_STATUS.slice().sort((a, b) => {
    const ia = laneOrder.indexOf(a), ib = laneOrder.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  }) : [];
  const groups = new Map(statuses.map(status => [status, []]));
  const others = [];
  for(const c of list){
    const bucket = groups.has(c.status) ? groups.get(c.status) : (others.push(cardHtml(c, false)), null);
    if(bucket) bucket.push(cardHtml(c, false));
  }
  if(projectsOf(ORPHAN).length) others.push(cardHtml({name:"Unassigned customer"}, true));
  if(others.length) groups.set("", others);
  const lanes = Array.from(groups.entries()).map(([status, cards]) =>
    '<section class="cust-lane" data-lane-status="' + esc(status) + '">' +
      '<header class="cust-lane-head"><h3>' + esc(status || "Not set") + '</h3><span class="lane-count">' + cards.length + '</span></header>' +
      '<div class="cust-lane-cards">' + (cards.length ? cards.join("") : '<p class="lane-empty">No customers</p>') + '</div>' +
    '</section>').join("");
  grid.innerHTML = lanes || '<p class="hint">No customers yet — click "+ New customer" at top right to start</p>';
}

function projRowHtml(p){
  return '<div class="proj-row" data-rid="' + esc(p.rid) + '" data-act="edit" title="Click to edit the project">' +
    '<span class="p-id">' + esc(p.pid || "—") + '</span>' +
    '<span class="p-name">' + esc(p.name) + '</span>' +
    '<span class="p-unit">' + (p.unit ? esc(p.unit) : '<span style="color:var(--hint)">Unassigned</span>') + '</span>' +
    '<span class="chip" data-v="' + esc(p.status) + '" data-idx="' + PJ_STATUS.indexOf(p.status) + '">' + (p.status ? esc(p.status) : "Not set") + '</span>' +
    '<span class="p-note" title="' + esc(p.note) + '">' + esc(p.note) + '</span>' +
  '</div>';
}

function currentChannel(){
  const id = new URLSearchParams(location.hash.slice(1)).get("channel");
  return channelPage && id ? channelById.get(id) : null;
}

function currentCid(){
  if(channelPage) return "";
  return new URLSearchParams(location.hash.slice(1)).get("customer") || "";
}

function renderProjects(){
  const cid = currentCid();
  const isOrphan = cid === ORPHAN;
  const pool = projectsOf(cid);
  $("projList").innerHTML = pool.length ? pool.map(projRowHtml).join("") : '<div class="empty">This customer has no projects yet</div>';
  $("projHead").classList.toggle("hidden", !pool.length);
  setPrimary("", "", false);
}

function route(){
  const cid = currentCid();
  const isOrphan = cid === ORPHAN;
  const showProjects = !!cid && (isOrphan || !!customerOf(cid));
  const ch = currentChannel();
  const showChannels = channelPage && !ch;
  const showCustomers = !showProjects && !showChannels;
  if(!showChannels) toggleChanPop(false);
  if(!showCustomers) toggleCustPop(false);
  if(!showProjects) toggleProjPop(false);
  if(!showCustomers || showProjects) closeCustEditPop();
  const tab = showChannels ? "channel" : ch ? "channel:" + ch.cid : "customer";

  $("viewChannels").classList.toggle("hidden", !showChannels);
  $("viewCustomers").classList.toggle("hidden", !showCustomers);
  $("viewProjects").classList.toggle("hidden", !showProjects);
  $("btnBack").textContent = channelPage ? "← Back to channels" : "← Back to customers";
  $("btnBack").classList.toggle("hidden", !showProjects && !ch);
  $("badges").classList.toggle("hidden", showProjects || !!ch);
  document.querySelectorAll("#badges .badge").forEach((badge, i) => {
    badge.classList.toggle("hidden", channelPage ? i >= 2 : i === 0);
  });
  $("tabs").classList.toggle("hidden", showProjects);
  $("noMatch").classList.add("hidden");
  const search = $("filterCards");
  filters.classList.toggle("hidden", !showCustomers || !channelPage);
  if(search.dataset.tab !== tab){
    search.value = "";
    setStatus("");
  }
  search.dataset.tab = tab;

  const titleEl = $("pageTitle"), subEl = $("pageSub");
  if(showProjects){
    const c = isOrphan ? null : customerOf(cid);
    titleEl.textContent = isOrphan ? "Unassigned customer" : (c ? c.name : "—");
    const parts = [];
    if(c){
      if(c.cid) parts.push(c.cid);
      if(c.status) parts.push(c.status);
      if(c.contact) parts.push("Contact " + c.contact);
      const ch = channelName(c);
      if(ch) parts.push("Channel " + ch);
    }
    subEl.textContent = parts.join(" · ");
    subEl.classList.toggle("hidden", !subEl.textContent.trim());
    renderProjects();
    return;
  }

  const list = ch ? customersByChannel.get(ch.cid) || [] : customers;
  titleEl.textContent = ch ? ch.name : DATA.title;
  subEl.textContent = ch ? [ch.cid, ch.contact, list.length + " customers"].filter(Boolean).join(" · ") : "";
  subEl.classList.toggle("hidden", !ch);
  if(showChannels) renderChannels();
  else renderCustomers(list);
  filterCards();
}

async function reload(table){
  if(!READY){
    conn("Read-only · not connected to the platform", "warn");
    $("custGrid").innerHTML = '<p class="hint">Reopen the customer and project page through Carly.</p>';
    return;
  }
  conn("Loading…", "");
  try{
    if(table === CU) customers = await loadCustomers();
    else if(table === PJ) projects = await loadProjects();
    else if(table === CH) channels = await loadChannels();
    else if(channelPage) [customers, channels] = await Promise.all([loadCustomers(), loadChannels()]);
    else [customers, projects, channels, units] = await Promise.all([
      loadCustomers(), loadProjects(), loadChannels(), loadUnits()
    ]);
    conn("", "ok");
  }catch(err){
    const message = (table ? "Written, but reload failed: " : "Failed to load: ") + err.message;
    conn(message, "err");
    toast(message, true);
    return;
  }
  updateIndexesAndStats();
  route();
}

async function submit(path, table, record, message){
  await apiPost(path, {appName: APP, tableName: table.table, record});
  toast(message);
  await reload(table);
  return true;
}

async function addCustomer(name, contact, channelId, status, note){
  const value = (name || "").trim();
  if(!value){ toast("Customer name cannot be empty", true); return false; }
  if(!channelId || !channelById.has(channelId)){ toast("Select an existing channel", true); return false; }
  if(customers.some(c => c.name === value)){ toast("A customer with this name already exists", true); return false; }
  if(channelId && !CF.channel_id){ toast("The semantic pack does not declare a channel ID field", true); return false; }
  const list = [{name: CF.customer, value: textVal(value)}];
  if(contact.trim() && CF.contact) list.push({name: CF.contact, value: textVal(contact.trim())});
  if(channelId && CF.channel_id) list.push({name: CF.channel_id, value: textVal(channelId)});
  if(status && CF.status) list.push({name: CF.status, value: status});
  if(note && note.trim() && CF.note) list.push({name: CF.note, value: textVal(note.trim())});
  return submit(ADD_PATH, CU, {payloadFieldList: list}, "Customer created · " + value);
}

function closeCustomerStatusMenus(except){
  const menus = document.querySelectorAll ? document.querySelectorAll(".cust-status-menu") : [];
  for(const menu of menus){
    if(menu === except) continue;
    menu.hidden = true;
    if(menu.previousElementSibling) menu.previousElementSibling.setAttribute("aria-expanded", "false");
  }
}
function toggleCustomerStatusMenu(btn){
  const menu = btn.nextElementSibling;
  if(!menu) return;
  const open = menu.hidden;
  closeCustomerStatusMenus(open ? menu : null);
  menu.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
  if(open && menu.querySelector(".selected")) menu.querySelector(".selected").focus();
}
async function setCustomerStatus(cid, status){
  const c = customerOf(cid);
  if(!c || !status || c.status === status || (CU_STATUS.length && !CU_STATUS.includes(status))) return;
  closeCustomerStatusMenus();
  const card = Array.from(document.querySelectorAll(".cust-card")).find(el => el.dataset.cid === cid);
  if(card && card.classList.contains("saving")) return;
  if(card) card.classList.add("saving");
  try{
    await apiPost(EDIT_PATH, {appName:APP, tableName:CU.table, record:{id:c.rid, payloadFieldList:[{name:CF.status, value:status}]}});
    toast("Customer status switched to \"" + status + "\"");
    await reload(CU);
  }catch(err){
    if(card) card.classList.remove("saving");
    if(err.message.includes("result unknown")){
      toast("Customer status update result unknown — reloading to verify", true);
      await reload();
    }else toast(err.message, true);
  }
}

async function saveCustomer(cid){
  const c = customerOf(cid);
  if(!c) return false;
  const name = val("editCustName").trim();
  if(!name){ toast("Customer name cannot be empty", true); return false; }
  if(customers.some(x => x.name === name && x.cid !== cid)){ toast("A customer with this name already exists", true); return false; }
  const contact = val("editCustContact").trim();
  const channelId = channelPage ? c.channelId : val("editCustChannel");
  const status = val("editCustStatus");
  const note = CF.note ? val("editCustNote").trim() : "";
  const patch = [];
  if(name !== c.name) patch.push({name: CF.customer, value: textVal(name)});
  if(CF.contact && contact !== c.contact) patch.push({name: CF.contact, value: textVal(contact)});
  if(CF.channel_id && channelId !== c.channelId) patch.push({name: CF.channel_id, value: textVal(channelId)});
  if(CF.status && status !== c.status) patch.push({name: CF.status, value: status});
  if(CF.note && note !== c.note) patch.push({name: CF.note, value: textVal(note)});
  if(!patch.length){ toast("Nothing changed"); return true; }
  return submit(EDIT_PATH, CU, {id: c.rid, payloadFieldList: patch}, "Saved");
}

async function saveChannel(ch){
  const name = val("newChanName").trim();
  if(!name){ toast("Channel name cannot be empty", true); return false; }
  if(channels.some(c => c !== ch && c.name === name)){ toast("A channel with this name already exists", true); return false; }
  const list = [];
  for(const [field, value, old] of [
    [CHF.channel, name, ch?.name],
    [CHF.contact, val("newChanContact").trim(), ch?.contact],
    [CHF.note, val("newChanNote").trim(), ch?.note]
  ]){
    if(field && value !== (old || "")) list.push({name:field, value:textVal(value)});
  }
  if(!list.length){ toast("Nothing changed"); return true; }
  if(ch) return submit(EDIT_PATH, CH, {id:ch.rid, payloadFieldList:list}, "Channel saved");
  return submit(ADD_PATH, CH, {payloadFieldList:list}, "Channel created · " + name);
}

/* ── New channel popover: keep popover after creation for consecutive entry ── */
/* ── New customer popover: same as new channel, keep popover after creation for consecutive entry ── */
function toggleCustPop(open){
  const pop = $("custPop"), btn = $("btnPrimary");
  if(!pop) return;
  const next = open === undefined ? pop.classList.contains("hidden") : open;
  if(!next){
    pop.classList.add("hidden");
    if(btn) btn.setAttribute("aria-expanded", "false");
    return;
  }
  toggleChanPop(false);
  const ch = currentChannel(), sel = $("popCustChannel");
  if(ch){
    sel.innerHTML = '<option value="' + esc(ch.cid) + '">' + esc(ch.name) + '</option>';
    sel.value = ch.cid;
    sel.disabled = true;
  }else{
    const list = channels.filter(c => c.cid);
    sel.disabled = false;
    sel.innerHTML = '<option value="">' + (list.length ? "Select a channel" : "Create a channel in channel management first") + '</option>' +
      list.map(c => '<option value="' + esc(c.cid) + '">' + esc(c.name) + '</option>').join("");
    sel.value = "";
  }
  $("popCustNoteWrap").classList.toggle("hidden", !CF.note);
  $("popCustName").value = ""; $("popCustContact").value = ""; $("popCustNote").value = "";
  $("custHint").textContent = "";
  pop.classList.remove("hidden");
  if(btn) btn.setAttribute("aria-expanded", "true");
  $("popCustName").focus();
}
async function submitCustomerInline(){
  const name = $("popCustName").value.trim(), contact = $("popCustContact").value.trim();
  const chId = $("popCustChannel").value, status = CU_STATUS[0] || "";
  const note = CF.note ? $("popCustNote").value.trim() : "";
  const hint = $("custHint"), btn = $("custSubmit");
  hint.textContent = "";
  if(!name){ hint.textContent = "Please enter the customer name"; $("popCustName").focus(); return; }
  if(!contact){ hint.textContent = "Please enter the contact"; $("popCustContact").focus(); return; }
  if(!chId || !channelById.has(chId)){
    hint.textContent = channels.length ? "Select a channel" : "Create a channel in channel management first";
    if(!$("popCustChannel").disabled) $("popCustChannel").focus();
    return;
  }
  if(customers.some(c => c.name === name)){ hint.textContent = "A customer with this name already exists"; $("popCustName").focus(); return; }
  const list = [{name: CF.customer, value: textVal(name)}];
  if(CF.contact) list.push({name: CF.contact, value: textVal(contact)});
  if(CF.channel_id) list.push({name: CF.channel_id, value: textVal(chId)});
  if(status && CF.status) list.push({name: CF.status, value: status});
  if(note && CF.note) list.push({name: CF.note, value: textVal(note)});
  btn.disabled = true; btn.textContent = "Creating…";
  try{
    await apiPost(ADD_PATH, {appName: APP, tableName: CU.table, record: {payloadFieldList: list}});
    await reload(CU);
    $("popCustName").value = ""; $("popCustContact").value = ""; $("popCustNote").value = "";
    toast("Customer created · " + name);
    if(!$("custPop").classList.contains("hidden")) $("popCustName").focus();
  }catch(err){
    if(err.message.includes("result unknown")){
      toast("Creation result unknown — reloading to verify", true);
      await reload();
    }else hint.textContent = "Failed to create: " + err.message;
  }finally{
    btn.disabled = false; btn.textContent = "Create";
  }
}

function toggleChanPop(open){
  const pop = $("chanPop"), btn = $("btnPrimary");
  if(!pop || !channelPage) return;
  const next = open === undefined ? pop.classList.contains("hidden") : open;
  if(!next){
    pop.classList.add("hidden");
    if(btn) btn.setAttribute("aria-expanded", "false");
    return;
  }
  toggleCustPop(false);
  $("chanName").value = ""; $("chanContact").value = ""; $("chanNote").value = "";
  $("chanHint").textContent = "";
  pop.classList.remove("hidden");
  if(btn) btn.setAttribute("aria-expanded", "true");
  $("chanName").focus();
}
async function submitChannelInline(){
  const name = $("chanName").value.trim(), contact = $("chanContact").value.trim(), note = $("chanNote").value.trim();
  const hint = $("chanHint"), btn = $("chanSubmit");
  hint.textContent = "";
  if(!name){ hint.textContent = "Please enter the channel name"; $("chanName").focus(); return; }
  if(!contact){ hint.textContent = "Please enter the contact"; $("chanContact").focus(); return; }
  if(channels.some(c => c.name === name)){ hint.textContent = "A channel with this name already exists"; $("chanName").focus(); return; }
  const list = [{name: CHF.channel, value: textVal(name)}];
  if(CHF.contact) list.push({name: CHF.contact, value: textVal(contact)});
  if(note && CHF.note) list.push({name: CHF.note, value: textVal(note)});
  btn.disabled = true; btn.textContent = "Creating…";
  try{
    await apiPost(ADD_PATH, {appName: APP, tableName: CH.table, record: {payloadFieldList: list}});
    await reload(CH);
    $("chanName").value = ""; $("chanContact").value = ""; $("chanNote").value = "";
    toast("Channel created · " + name);
    if(!$("chanPop").classList.contains("hidden")) $("chanName").focus();
  }catch(err){
    if(err.message.includes("result unknown")){
      toast("Creation result unknown — reloading to verify", true);
      await reload();
    }else hint.textContent = "Failed to create: " + err.message;
  }finally{
    btn.disabled = false; btn.textContent = "Create";
  }
}

/* Contracting flow changed to step-by-step staging, finally committed once in commitDraft (see saveStep1/openPricingStep/openLedgerStep) */

async function saveProject(rid){
  const p = projects.find(x => x.rid === rid);
  if(!p) return false;
  const name = val("editProjName").trim();
  if(!name){ toast("Project name cannot be empty", true); return false; }
  const unitId = PF.unit_id ? val("editProjUnit") : "";
  const status = PF.status ? val("editProjStatus") : "";
  const note = PF.note ? val("editProjNote").trim() : "";
  const patch = [];
  if(name !== p.name) patch.push({name: PF.project, value: textVal(name)});
  if(PF.unit_id && unitId !== p.unitId) patch.push({name: PF.unit_id, value: textVal(unitId)});
  if(PF.status && status !== p.status) patch.push({name: PF.status, value: status});
  if(PF.note && note !== p.note) patch.push({name: PF.note, value: textVal(note)});
  if(!patch.length){ toast("Nothing changed"); return true; }
  return submit(EDIT_PATH, PJ, {id: rid, payloadFieldList: patch}, "Saved");
}

let draggedCustomer = "";
document.addEventListener("dragstart", ev => {
  if(channelPage) return;
  const card = ev.target && ev.target.closest ? ev.target.closest(".cust-card[draggable=true]") : null;
  if(!card || !card.dataset.cid) return;
  draggedCustomer = card.dataset.cid;
  card.classList.add("dragging");
  if(ev.dataTransfer){
    ev.dataTransfer.effectAllowed = "move";
    try{ ev.dataTransfer.setData("text/plain", draggedCustomer); }catch(_){}
  }
});
document.addEventListener("dragend", ev => {
  const card = ev.target && ev.target.closest ? ev.target.closest(".cust-card") : null;
  if(card) card.classList.remove("dragging");
  document.querySelectorAll(".cust-lane.drop").forEach(lane => lane.classList.remove("drop"));
  draggedCustomer = "";
});
document.addEventListener("dragover", ev => {
  if(channelPage) return;
  const lane = ev.target && ev.target.closest ? ev.target.closest(".cust-lane") : null;
  if(!lane) return;
  ev.preventDefault();
  if(ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
  lane.classList.add("drop");
});
document.addEventListener("dragleave", ev => {
  const lane = ev.target && ev.target.closest ? ev.target.closest(".cust-lane") : null;
  if(!lane) return;
  const related = ev.relatedTarget;
  if(!related || !lane.contains(related)) lane.classList.remove("drop");
});
document.addEventListener("drop", ev => {
  if(channelPage) return;
  const lane = ev.target && ev.target.closest ? ev.target.closest(".cust-lane") : null;
  if(!lane) return;
  ev.preventDefault();
  lane.classList.remove("drop");
  let cid = draggedCustomer;
  if(!cid && ev.dataTransfer){ try{ cid = ev.dataTransfer.getData("text/plain") || ""; }catch(_){} }
  draggedCustomer = "";
  const status = lane.dataset.laneStatus || "";
  if(cid && status) setCustomerStatus(cid, status);
});
document.addEventListener("click", ev => {
  if(ev.target.id === "modalMask"){ return closeModal(); }
  if(!ev.target.closest || !ev.target.closest(".cust-status-control")) closeCustomerStatusMenus();
  const card = ev.target.closest(".cust-card,.chan-card");
  const btn = ev.target.closest("[data-act]");
  if(btn){
    const act = btn.dataset.act;
    const cid = btn.dataset.cid || "";
    const rid = btn.dataset.rid || "";
    ev.stopPropagation();
    if(act === "toggle-cust-status") return toggleCustomerStatusMenu(btn);
    if(act === "set-cust-status") return setCustomerStatus(cid, btn.dataset.status);
    if(act === "add-price") return addPriceRow();
    if(act === "remove-price"){
      btn.closest(".price-line").remove();
      $("modalRoot").querySelector(".more-price").focus();
      return;
    }
    if(act === "add-ledger") return addLedgerRow();
    if(act === "remove-ledger"){
      const line = btn.closest(".ledger-line");
      if(line) line.remove();
      return;
    }
    if(act === "modal-back"){ if(MODAL_BACK) return MODAL_BACK(); return; }
    if(act === "modal-close"){ return closeModal(); }
    if(act === "modal-ok"){ return runModalOk(); }
    if(act === "new-channel") return toggleChanPop();
    if(act === "edit-channel" && channelById.has(cid)) return openChannel(channelById.get(cid));
    if(act === "new-customer") return toggleCustPop();
    if(act === "edit-cust"){ return openEditCustomer(cid, btn); }
    if(act === "sign-cust"){
      location.hash = "#customer=" + encodeURIComponent(cid);
      return openAddProject(cid);
    }
    if(act === "back"){
      location.hash = "";
      return;
    }
    if(act === "add-project"){ return toggleProjPop(); }
    if(act === "edit"){ return openEditProject(rid); }
    return;
  }
  if(card && !ev.target.closest("button,input,select,select,.cust-edit-pop")){
    if(channelPage && currentChannel()) return openEditCustomer(card.dataset.cid, card);
    if(card.classList.contains("chan-card")) location.hash = "#channel=" + encodeURIComponent(card.dataset.cid);
  }
});

$("chanSubmit").onclick = submitChannelInline;
$("chanCancel").onclick = () => { toggleChanPop(false); $("btnPrimary").focus(); };
if($("chanClose")) $("chanClose").onclick = () => { toggleChanPop(false); const btn=$("btnPrimary"); if(btn && btn.focus) btn.focus(); };
$("custSubmit").onclick = submitCustomerInline;
$("custCancel").onclick = () => { toggleCustPop(false); $("btnPrimary").focus(); };
if($("custClose")) $("custClose").onclick = () => { toggleCustPop(false); const btn=$("btnPrimary"); if(btn && btn.focus) btn.focus(); };
["popCustName","popCustContact","popCustNote"].forEach(id => {
  const el = $(id);
  if(el) el.addEventListener("keydown", ev => {
    if(ev.key === "Enter"){ ev.preventDefault(); submitCustomerInline(); }
    if(ev.key === "Escape"){ ev.preventDefault(); ev.stopPropagation(); toggleCustPop(false); $("btnPrimary").focus(); }
  });
});
["chanName","chanContact","chanNote"].forEach(id => {
  const el = $(id);
  if(el) el.addEventListener("keydown", ev => {
    if(ev.key === "Enter"){ ev.preventDefault(); submitChannelInline(); }
    if(ev.key === "Escape"){ ev.preventDefault(); ev.stopPropagation(); toggleChanPop(false); $("btnPrimary").focus(); }
  });
});
$("projCancel").onclick = () => { if(!projBusy){ toggleProjPop(false); $("btnPrimary").focus(); } };
$("projBack").onclick = () => {
  if(projBusy) return;
  if(projStep === 2){ snapshotStep2(); projStep = 1; renderProjStep(); }
  else if(projStep === 3){ snapshotLedger("应收"); projStep = 2; renderProjStep(); }
  else if(projStep === 4){ snapshotLedger("应付"); projStep = 3; renderProjStep(); }
};
$("projNext").onclick = async () => {
  if(projBusy) return;
  if(projStep === 1){ saveStep1(draft && draft.cid); return; }
  if(projStep === 2){ saveStep2(); return; }
  if(projStep === 3){ saveStepLedger("应收"); return; }
  await saveStepLedger("应付");
};
$("projPop").addEventListener("keydown", ev => {
  if(ev.key !== "Enter" || ev.isComposing) return;
  const t = ev.target;
  if(!t || t.tagName === "TEXTAREA" || t.tagName === "BUTTON") return;
  if(t.closest(".price-line")) return;
  ev.preventDefault();
  if(!$("projNext").disabled) $("projNext").click();
});
document.addEventListener("click", ev => {
  if(document.querySelector(".cust-edit-pop") && !ev.target.closest(".cust-edit-pop") && !ev.target.closest(".cust-card") && !ev.target.closest("[data-act=\"edit-cust\"]")) closeCustEditPop();
  if(!ev.target.closest("#custPop") && !ev.target.closest("#btnPrimary") && $("custPop") && !$("custPop").classList.contains("hidden")) toggleCustPop(false);
  if(!ev.target.closest("#projPop") && !ev.target.closest("#btnPrimary") && !ev.target.closest('[data-act="sign-cust"]') && $("projPop") && !$("projPop").classList.contains("hidden")) toggleProjPop(false);
  const pop = $("chanPop");
  if(!pop || pop.classList.contains("hidden")) return;
  if(ev.target.closest("#chanPop") || ev.target.closest("#btnPrimary")) return;
  toggleChanPop(false);
});
document.addEventListener("keydown", ev => {
  if(ev.key === "Escape" && document.querySelector(".cust-edit-pop")){ closeCustEditPop(); return; }
  if(ev.key === "Escape" && $("projPop") && !$("projPop").classList.contains("hidden") && !MODAL_OK && !$("modalRoot").innerHTML){
    if(!projBusy){ toggleProjPop(false); $("btnPrimary").focus(); }
    return;
  }
  if(ev.key === "Escape" && $("custPop") && !$("custPop").classList.contains("hidden")){
    toggleCustPop(false);
    $("btnPrimary").focus();
  }
  if(ev.key === "Escape" && $("chanPop") && !$("chanPop").classList.contains("hidden")){
    toggleChanPop(false);
    $("btnPrimary").focus();
  }
});
document.addEventListener("keydown", ev => {
  if(ev.isComposing) return;
  if(MODAL_OK && ev.key === "Tab"){
    const controls = $("modalRoot").querySelectorAll("button:enabled,input:enabled,select:enabled,textarea:enabled");
    const first = controls[0], last = controls[controls.length-1];
    if(ev.shiftKey ? ev.target===first : ev.target===last){
      ev.preventDefault();
      (ev.shiftKey ? last : first).focus();
    }
    return;
  }
  if(ev.key === "Escape"){
    const menu = document.querySelector && document.querySelector(".cust-status-menu:not([hidden])");
    if(menu){
      const btn = menu.previousElementSibling;
      closeCustomerStatusMenus();
      if(btn) btn.focus();
      return;
    }
    if(MODAL_OK !== null || $("modalRoot").innerHTML){ return closeModal(); }
    return;
  }
  if(ev.key === "Enter"){
    const t = ev.target;
    if(!t) return;
    if(t.tagName === "TEXTAREA" || t.tagName === "BUTTON" || t.tagName === "SELECT") return;
    const row = t.closest(".price-line");
    if(row){
      ev.preventDefault();
      if(!ev.repeat) advancePrice(row,t);
      return;
    }
    if(t.closest && t.closest(".modal")){
      ev.preventDefault();
      return runModalOk();
    }
  }
  if((ev.key === " " || ev.key === "Enter") && ev.target.matches(".cust-card,.chan-card")){
    ev.preventDefault();
    ev.target.click();
  }
});

window.addEventListener("hashchange", route);

reload();
