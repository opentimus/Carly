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
  $("statActive").textContent = projects.filter(p => p.status === "进行中").length;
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
  const opts = ['<option value="">' + esc(placeholder || "请选择") + '</option>'].concat(
    list.map(o => '<option value="' + esc(o.v) + '"' + (o.v === current ? " selected" : "") + '>' +
      esc(o.t) + '</option>'));
  return '<span class="f-sel"><select class="f-in" id="' + id + '">' + opts.join("") + '</select></span>';
}
function fChannelSel(id, currentId){
  return fSel(id, channels.filter(c => c.cid).map(c => ({v:c.cid, t:c.name})), currentId,
    channels.length ? "选择渠道" : "请先在渠道管理中新建渠道");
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
          '<button class="m-x" data-act="modal-close" aria-label="关闭">' +
            '<svg viewBox="0 0 16 16" aria-hidden="true" style="width:14px;height:14px;stroke:currentColor;' +
            'fill:none;stroke-width:1.6;stroke-linecap:round"><path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/></svg>' +
          '</button>' +
        '</div>' +
        '<div class="m-body">' + (cfg.body || "") + '</div>' +
        '<div class="m-foot">' +
          '<button class="m-cancel" data-act="modal-close">' + esc(cfg.cancelLabel || "取消") + '</button>' +
          (cfg.onBack ? '<button class="m-cancel" data-act="modal-back">上一步</button>' : '') +
          '<button class="m-ok" data-act="modal-ok">' + esc(cfg.okLabel || "保存") + '</button>' +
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
    const error = !input.value.trim() ? (input.tagName==="SELECT" ? "请选择" : "请填写")+name :
      input.type==="number" && !(Number(input.value)>0) ? "单价必须大于 0" : "";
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
  catch(err){ toast("提交失败：" + err.message, true); keep = true; }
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
    title: "新建客户",
    okLabel: "创建客户",
    body: fField("渠道", ch ? fInput("newCustChannel", ch.name, "", true) : fChannelSel("newCustChannel", ""), true) +
      fField("客户名称", fInput("newCustName", "", "如：图天贸易"), true) +
      '<div class="f-grid">' +
        fField("联系人", fInput("newCustContact", "", "选填")) +
        fField("状态", fSel("newCustStatus", statusOpts(CU_STATUS), CU_STATUS[0] || "", "请选择状态")) +
      '</div>' +
      (CF.note ? fField("备注", fArea("newCustNote", "", "选填")) : ""),
    onOk: () => addCustomer(val("newCustName"), val("newCustContact"),
      ch ? ch.cid : val("newCustChannel"), val("newCustStatus"), val("newCustNote"))
  });
}
function openChannel(ch){
  openModal({
    title: ch ? "编辑渠道" : "新建渠道",
    okLabel: ch ? "保存" : "创建渠道",
    body: fField("渠道名称", fInput("newChanName", ch?.name, "如：Emoo"), true) +
      (CHF.contact ? fField("联系人", fInput("newChanContact", ch?.contact, "选填")) : "") +
      (CHF.note ? fField("备注", fArea("newChanNote", ch?.note, "选填")) : ""),
    onOk: () => saveChannel(ch)
  });
}
function steps(step){
  return '<div class="steps" aria-label="签约进度">' +
    ["基本信息","定价标准","应收款项","应付款项"].map((label,i) => {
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
  return '<div class="steps" aria-label="签约进度">' +
    ["基本信息","定价标准","应收款项","应付款项"].map((label,i) => {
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
      fField("项目名称", fInput("addProjName", draft.name, "请输入项目名称"), true) +
      fField("交付单元", fSel("addProjUnit", unitOpts(), draft.unitId, "请选择交付单元"), true);
    nextBtn.textContent = "下一步";
    backBtn.classList.add("hidden");
    setTimeout(() => { const el = $("addProjName"); if(el) el.focus(); }, 0);
  }else if(projStep === 2){
    body.innerHTML =
      '<div class="price-info">项目 · ' + esc(draft.name) + ' · ' + esc(unitNameOf(draft.unitId)) +
      '<br>计费项 · ' + esc(C.pricing.itemName) + ' · ' + esc(C.pricing.itemId) + '</div>' +
      '<div id="priceRows">' + draft.prices.map((p, i) => priceRow(i + 1, p)).join("") + '</div>' +
      '<button type="button" class="more-price" data-act="add-price">＋ 添加计费子项</button>' +
      '<div class="price-tip">填完单价回车自动加下一行</div>' +
      '<p id="priceProgress" class="pp-prog" role="status"></p>';
    nextBtn.textContent = "下一步";
    backBtn.classList.remove("hidden");
    setTimeout(() => { const el = body.querySelector("#priceRows input"); if(el) el.focus(); }, 0);
  }else{
    const kind = projStep === 3 ? "应收" : "应付";
    const list = kind === "应收" ? draft.receivable : draft.payable;
    body.innerHTML =
      '<div class="price-info">项目 · ' + esc(draft.name) + ' · ' + esc(unitNameOf(draft.unitId)) + '</div>' +
      '<div id="ledgerRows">' + (list.length ? list : [null]).map(item => ledgerRowHtml(item)).join("") + '</div>' +
      '<button type="button" class="more-price" data-act="add-ledger">' + (kind === "应收" ? "＋ 新增应收项" : "＋ 新增应付项") + '</button>' +
      '<div class="price-tip">选择计费子项，填数量与截止日（可跳过）</div>' +
      '<p id="ledgerProgress" class="pp-prog" role="status"></p>';
    nextBtn.textContent = kind === "应付" ? "确认签约" : "下一步";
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
  if(!name){ projHint("请填写项目名称"); $("addProjName").focus(); return false; }
  if(projectsOf(cid).some(p => p.name === name)){ projHint("该客户下已存在同名项目"); $("addProjName").focus(); return false; }
  const unitId = val("addProjUnit");
  if(!unitId){ projHint("请选择交付单元"); return false; }
  draft.name = name; draft.unitId = unitId; draft.status = draft.status || DEFAULT_PJ_STATUS;
  openPricingStep();
  return false;
}

function priceRow(n, p){
  p = p || {unit:"", price:""};
  return '<section class="price-line">' +
    fField("计费子项", '<input class="f-in" placeholder="输入子项名称" aria-label="计费子项" enterkeyhint="next" value="'+esc(p.unit)+'">', true) +
    fField("单价", '<input class="f-in" type="number" min="0" step="any" inputmode="decimal" placeholder="0.00" aria-label="单价" enterkeyhint="next" value="'+esc(p.price == null ? "" : p.price)+'">', true) +
    (n>1 ? '<button class="remove-price" data-act="remove-price" aria-label="移除此行" title="移除此行">×</button>' : '') +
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
  if(!box){ projHint("缺少计费子项"); return false; }
  const names = new Set(), lines = [];
  for(const row of Array.from(box.children)){
    const inputs = row.querySelectorAll("input");
    const unitInput = inputs[0], priceInput = inputs[1];
    if(!unitInput || !priceInput) continue;
    const unit = unitInput.value.trim(), price = Number(priceInput.value);
    if(!unit || names.has(unit) || !Number.isFinite(price) || price <= 0){
      setTimeout(() => (!unit || names.has(unit) ? unitInput : priceInput).focus(), 0);
      projHint(!unit ? "请填写计费子项" : names.has(unit) ? "计费子项重复" : "单价必须大于 0");
      return false;
    }
    names.add(unit);
    lines.push({unit, price});
  }
  if(!lines.length){ projHint("请填写计费子项"); return false; }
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
  const opts = ['<option value="">选择计费子项</option>'].concat(
    draft.prices.map(p => {
      const label = p.unit + (p.price ? " · ¥" + p.price : "");
      return '<option value="'+esc(p.unit)+'"'+(p.unit === item.unit ? " selected" : "")+'>'+esc(label)+'</option>';
    })).join("");
  return '<section class="ledger-line">' +
    '<span class="f-sel"><select class="f-in ledger-sub" aria-label="计费子项">'+opts+'</select></span>' +
    '<input class="f-in ledger-qty" type="number" min="0" step="any" inputmode="decimal" placeholder="数量" aria-label="数量" value="'+esc(item.qty == null ? "" : item.qty)+'">' +
    '<input class="f-in ledger-due" type="date" aria-label="截止日" value="'+esc(item.due || "")+'">' +
    '<button class="remove-price" data-act="remove-ledger" aria-label="移除此行" title="移除此行">×</button>' +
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
    if(!unit){ projHint("请选择计费子项"); setTimeout(() => sub.focus(), 0); return false; }
    if(!Number.isFinite(n) || n <= 0){ projHint("数量必须大于 0"); setTimeout(() => qty.focus(), 0); return false; }
    if(!d){ projHint("请选择截止日"); setTimeout(() => due.focus(), 0); return false; }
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
  $("projNext").textContent = "提交中…";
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
  if(res === "unknown" || res === "partial") projHint(res === "unknown" ? "提交中断，请先核对项目与定价是否已保存" : "部分已保存，请到定价/应收页核对补齐");
  renderProjButtons();
  return false;
}
function renderProjButtons(){
  if(!$("projNext")) return;
  $("projNext").textContent = projStep === 1 ? "下一步" : projStep === 4 ? "确认签约" : "下一步";
}

/* Single submit: create project → look up project number → write pricing → match pricing ID → write receivable/payable items */
async function commitDraft(){
  if(!draft) return false;
  const setMsg = msg => { const el = $("ledgerProgress"); if(el) el.textContent = msg; };
  const cid = draft.cid, name = draft.name;

  setMsg("正在创建项目…");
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
    if(err.message.includes("未知")){ toast("项目写入结果未知，请核对项目列表后再操作。", true); return "unknown"; }
    toast("创建项目失败："+err.message, true); return false;
  }
  try{
    projects = await loadProjects(); updateIndexesAndStats(); route();
  }catch(err){
    toast("项目已保存，回查失败："+err.message, true); return "unknown";
  }
  const rid = result.recordId || result.id;
  const matches = projects.filter(p => p.customerId === cid && p.name === name && !before.has(p.rid) &&
    (!rid || String(p.rid) === String(rid)));
  if(matches.length !== 1 || !matches[0].pid){
    toast("未能确认唯一的项目编号，请稍后核对", true);
    return "unknown";
  }
  const pid = matches[0].pid;

  const pfg = C.pricing.fields;
  const {itemId, itemName} = C.pricing;
  for(let i = 0; i < draft.prices.length; i++){
    const p = draft.prices[i];
    setMsg("正在保存定价 "+(i+1)+"/"+draft.prices.length+"…");
    try{
      await apiPost(ADD_PATH, {appName:APP, tableName:C.pricing.table, record:{payloadFieldList:[
        {name:pfg.item_id, value:textVal(itemId)},
        {name:pfg.item, value:textVal(itemName)},
        {name:pfg.project, value:textVal(pid)},
        {name:pfg.unit, value:textVal(p.unit)},
        {name:pfg.price, value:Number(p.price)}
      ]}});
    }catch(err){
      toast("项目已创建，定价「"+p.unit+"」保存失败："+err.message+"；请在项目定价页核对补齐", true);
      return "partial";
    }
  }

  const ledgerLines = draft.receivable.map(x => ({...x, kind:"应收"}))
    .concat(draft.payable.map(x => ({...x, kind:"应付"})));
  if(ledgerLines.length){
    const lf = C.ledger && C.ledger.fields;
    if(!lf || !lf.pricing || !lf.kind || !lf.qty || !lf.deadline){
      toast("项目与定价已保存，缺少应收应付款项字段配置", true);
      return "partial";
    }
    let priced = [];
    try{ priced = await fetchPricing(pid); }catch(err){ priced = []; }
    const priceByUnit = new Map(priced.map(x => [x.unit, x.pricingId]));
    for(const line of ledgerLines){
      const pricingId = priceByUnit.get(line.unit) || "";
      if(!pricingId){
        toast("项目与定价已保存，但未能匹配「"+line.unit+"」的定价ID；请在应收应付页核对补充", true);
        return "partial";
      }
      setMsg("正在保存"+line.kind+"款项…");
      try{
        await apiPost(ADD_PATH, {appName:APP, tableName:C.ledger.table, record:{payloadFieldList:[
          {name:lf.pricing, value:textVal(pricingId)},
          {name:lf.kind, value:line.kind},
          {name:lf.qty, value:line.qty},
          {name:lf.deadline, value:line.due + " 00:00:00"}
        ]}});
      }catch(err){
        toast("项目、定价已保存，"+line.kind+"款项「"+line.unit+"」保存失败："+err.message, true);
        return "partial";
      }
    }
  }

  setMsg("");
  toast("签约完成");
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
  wrap.setAttribute("aria-label", "编辑客户");
  const chanHtml = (!channelPage && CF.channel_id)
    ? '<label class="pop-fld">渠道<i class="req">*</i><select id="ecChannel">' +
      '<option value="">' + (channels.length ? "选择渠道" : "请先在渠道管理中新建渠道") + '</option>' +
      channels.filter(x => x.cid).map(x => '<option value="' + esc(x.cid) + '"' + (x.cid === c.channelId ? " selected" : "") + '>' + esc(x.name) + '</option>').join("") +
      '</select></label>'
    : "";
  const noteHtml = CF.note
    ? '<label class="pop-fld">备注<input id="ecNote" value="' + esc(c.note || "") + '" placeholder="选填" autocomplete="off"></label>'
    : "";
  wrap.innerHTML =
    '<label class="pop-fld">客户名称<i class="req">*</i><input id="ecName" value="' + esc(c.name) + '" placeholder="必填" autocomplete="off"></label>' +
    (CF.contact ? '<label class="pop-fld">联系人<i class="req">*</i><input id="ecContact" value="' + esc(c.contact || "") + '" placeholder="必填" autocomplete="off"></label>' : "") +
    chanHtml +
    noteHtml +
    '<div class="pop-foot">' +
      '<span class="hint" id="ecHint" role="status"></span>' +
      '<button type="button" class="pop-cancel" id="ecCancel">取消</button>' +
      '<button type="button" class="pop-submit" id="ecSave">保存</button>' +
    '</div>';
  card.appendChild(wrap);
  const hint = $("ecHint");
  const close = () => closeCustEditPop();
  $("ecCancel").onclick = close;
  $("ecSave").onclick = async () => {
    const name = $("ecName").value.trim();
    const contact = CF.contact ? $("ecContact").value.trim() : "";
    hint.textContent = "";
    if(!name){ hint.textContent = "请填写客户名称"; $("ecName").focus(); return; }
    if(CF.contact && !contact){ hint.textContent = "请填写联系人"; $("ecContact").focus(); return; }
    if(customers.some(x => x.name === name && x.cid !== cid)){ hint.textContent = "已存在同名客户"; $("ecName").focus(); return; }
    const channelId = (!channelPage && CF.channel_id) ? ($("ecChannel").value || "") : c.channelId;
    if(!channelPage && CF.channel_id && !channelId){ hint.textContent = "请选择渠道"; return; }
    const note = CF.note ? $("ecNote").value.trim() : "";
    const patch = [];
    if(name !== c.name) patch.push({name: CF.customer, value: textVal(name)});
    if(CF.contact && contact !== c.contact) patch.push({name: CF.contact, value: textVal(contact)});
    if(CF.channel_id && channelId !== c.channelId) patch.push({name: CF.channel_id, value: textVal(channelId)});
    if(CF.note && note !== c.note) patch.push({name: CF.note, value: textVal(note)});
    if(!patch.length){ toast("没有改动"); close(); return; }
    $("ecSave").disabled = true; $("ecSave").textContent = "保存中…";
    try{
      await submit(EDIT_PATH, CU, {id: c.rid, payloadFieldList: patch}, "已保存");
      closeCustEditPop();
    }catch(err){
      hint.textContent = "保存失败：" + err.message;
      $("ecSave").disabled = false; $("ecSave").textContent = "保存";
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
    title: "编辑项目",
    okLabel: "保存",
    body: fField("项目名称", fInput("editProjName", p.name, "项目名称"), true) +
      '<div class="f-grid">' +
        (PF.unit_id ? fField("交付单元", fSel("editProjUnit", unitOpts(), p.unitId, "请选择交付单元")) : "") +
        (PF.status ? fField("状态", fSel("editProjStatus", statusOpts(PJ_STATUS), p.status, "未设置")) : "") +
      '</div>' +
      (PF.note ? fField("备注", fArea("editProjNote", p.note, "选填")) : ""),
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
    '<p class="cust-meta">' + list.length + ' 个客户</p>' +
    (ch.note ? '<p class="chan-names" title="' + esc(ch.note) + '">' + esc(ch.note) + '</p>' : '') +
    '<div class="cust-foot cust-ops">' +
      '<button class="icon-btn" data-act="edit-channel" data-cid="' + esc(ch.cid) + '">' +
        '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 2.5l2 2-8 8H3.5v-2l8-8z"/></svg>编辑' +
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
  field.placeholder = channel ? "搜索渠道" : "搜索客户";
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
    : '<p class="hint">还没有合作渠道 · 点右上角「+ 新建渠道」开始</p>';
  setPrimary("+ 新建渠道", "new-channel");
}

function cardHtml(c, orphan){
  const cid = orphan ? ORPHAN : c.cid;
  const list = projectsOf(cid);
  const count = list.length;
  const active = orphan ? 0 : list.filter(p => p.status === "进行中").length;
  const channel = orphan ? "" : channelName(c);
  const statusOptions = (CU_STATUS.length ? CU_STATUS : ["公海", "正常", "对接中"]);
  return '<article class="cust-card' + (orphan ? " orphan" : "") + '" data-cid="' + esc(cid) + '" data-status="' + esc(c.status) + '" tabindex="0">' +
    '<div class="cust-head">' +
      '<h3>' + esc(c.name) + '</h3>' +
      (orphan
        ? '<span class="chip" data-v="' + esc(c.status) + '">' + (c.status ? esc(c.status) : "未设置") + '</span>'
        : '<span class="cust-status-control">' +
          '<button type="button" class="chip cust-status-chip" data-act="toggle-cust-status" data-cid="' + esc(cid) + '" data-v="' + esc(c.status) + '" aria-expanded="false" aria-label="切换客户状态，当前 ' + esc(c.status || "未设置") + '">' + (c.status ? esc(c.status) : "未设置") + '</button>' +
          '<span class="cust-status-menu" hidden>' + statusOptions.map(status => '<button type="button" class="' + (status === c.status ? "selected" : "") + '" data-act="set-cust-status" data-cid="' + esc(cid) + '" data-status="' + esc(status) + '">' + esc(status) + '</button>').join("") + '</span>' +
        '</span>') +
    '</div>' +
    '<p class="cust-meta">' + esc(orphan ? "归属缺失" : c.cid) +
      (c.contact ? ' · ' + esc(c.contact) : '') +
      (channel ? ' · ' + esc(channel) : '') + '</p>' +
    (channelPage ? "" : '<p class="cust-meta">' + count + ' 个项目' + (active ? ' · 进行中 ' + active : '') + '</p>') +
    (c.note && !orphan ? '<p class="cust-names" title="' + esc(c.note) + '">' + esc(c.note) + '</p>' : '') +
    '<div class="cust-foot">' +
      (orphan ? '' :
        '<span class="cust-ops">' +
          '<button class="icon-btn" data-act="edit-cust" data-cid="' + esc(cid) + '">' +
            '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 2.5l2 2-8 8H3.5v-2l8-8z"/></svg>编辑' +
          '</button>' +
          (channelPage ? "" : '<button class="icon-btn" data-act="sign-cust" data-cid="' + esc(cid) + '">' +
            '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>签约项目' +
          '</button>') +
        '</span>') +
    '</div>' +
  '</article>';
}

function renderCustomers(list){
  setPrimary("+ 新建客户", "new-customer");
  const parts = list.map(c => cardHtml(c, false));
  if(projectsOf(ORPHAN).length) parts.push(cardHtml({name:"未归属客户"}, true));
  $("custGrid").innerHTML = parts.length ? parts.join("") : '<p class="hint">还没有客户 · 点右上角「+ 新建客户」开始</p>';
}

function projRowHtml(p){
  return '<div class="proj-row" data-rid="' + esc(p.rid) + '" data-act="edit" title="点击编辑项目">' +
    '<span class="p-id">' + esc(p.pid || "—") + '</span>' +
    '<span class="p-name">' + esc(p.name) + '</span>' +
    '<span class="p-unit">' + (p.unit ? esc(p.unit) : '<span style="color:var(--hint)">未分配</span>') + '</span>' +
    '<span class="chip" data-v="' + esc(p.status) + '">' + (p.status ? esc(p.status) : "未设置") + '</span>' +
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
  $("projList").innerHTML = pool.length ? pool.map(projRowHtml).join("") : '<div class="empty">该客户还没有项目</div>';
  $("projHead").classList.toggle("hidden", !pool.length);
  setPrimary("+ 签约项目", "add-project", !isOrphan);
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
  $("btnBack").textContent = channelPage ? "← 返回渠道" : "← 返回客户";
  $("btnBack").classList.toggle("hidden", !showProjects && !ch);
  $("badges").classList.toggle("hidden", showProjects || !!ch);
  document.querySelectorAll("#badges .badge").forEach((badge, i) => {
    badge.classList.toggle("hidden", channelPage ? i >= 2 : i === 0);
  });
  $("tabs").classList.toggle("hidden", showProjects);
  $("noMatch").classList.add("hidden");
  const search = $("filterCards");
  filters.classList.toggle("hidden", !showCustomers);
  if(search.dataset.tab !== tab){
    search.value = "";
    setStatus("");
  }
  search.dataset.tab = tab;

  const titleEl = $("pageTitle"), subEl = $("pageSub");
  if(showProjects){
    const c = isOrphan ? null : customerOf(cid);
    titleEl.textContent = isOrphan ? "未归属客户" : (c ? c.name : "—");
    const parts = [];
    if(c){
      if(c.cid) parts.push(c.cid);
      if(c.status) parts.push(c.status);
      if(c.contact) parts.push("联系人 " + c.contact);
      const ch = channelName(c);
      if(ch) parts.push("渠道 " + ch);
    }
    subEl.textContent = parts.join(" · ");
    subEl.classList.toggle("hidden", !subEl.textContent.trim());
    renderProjects();
    return;
  }

  const list = ch ? customersByChannel.get(ch.cid) || [] : customers;
  titleEl.textContent = ch ? ch.name : DATA.title;
  subEl.textContent = ch ? [ch.cid, ch.contact, list.length + " 个客户"].filter(Boolean).join(" · ") : "";
  subEl.classList.toggle("hidden", !ch);
  if(showChannels) renderChannels();
  else renderCustomers(list);
  filterCards();
}

async function reload(table){
  if(!READY){
    conn("只读 · 未连接平台", "warn");
    $("custGrid").innerHTML = '<p class="hint">请通过 Carly 重新打开客户与项目页面。</p>';
    return;
  }
  conn("加载中…", "");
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
    const message = (table ? "已写入，刷新失败：" : "加载失败：") + err.message;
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
  if(!value){ toast("客户名称不能为空", true); return false; }
  if(!channelId || !channelById.has(channelId)){ toast("请选择已有渠道", true); return false; }
  if(customers.some(c => c.name === value)){ toast("已存在同名客户", true); return false; }
  if(channelId && !CF.channel_id){ toast("语义包未声明渠道 ID 字段", true); return false; }
  const list = [{name: CF.customer, value: textVal(value)}];
  if(contact.trim() && CF.contact) list.push({name: CF.contact, value: textVal(contact.trim())});
  if(channelId && CF.channel_id) list.push({name: CF.channel_id, value: textVal(channelId)});
  if(status && CF.status) list.push({name: CF.status, value: status});
  if(note && note.trim() && CF.note) list.push({name: CF.note, value: textVal(note.trim())});
  return submit(ADD_PATH, CU, {payloadFieldList: list}, "已创建客户 · " + value);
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
  if(!c || !status || c.status === status || !CU_STATUS.includes(status)) return;
  closeCustomerStatusMenus();
  const btn = Array.from(document.querySelectorAll(".cust-status-chip")).find(el => el.dataset.cid === cid);
  if(btn && btn.disabled) return;
  if(btn) btn.disabled = true;
  try{
    await apiPost(EDIT_PATH, {appName:APP, tableName:CU.table, record:{id:c.rid, payloadFieldList:[{name:CF.status, value:status}]}});
    toast("客户状态已切换为「" + status + "」");
    await reload(CU);
  }catch(err){
    if(btn) btn.disabled = false;
    if(err.message.includes("未知")){
      toast("客户状态修改结果未知，正在重新加载核对", true);
      await reload();
    }else toast(err.message, true);
  }
}

async function saveCustomer(cid){
  const c = customerOf(cid);
  if(!c) return false;
  const name = val("editCustName").trim();
  if(!name){ toast("客户名称不能为空", true); return false; }
  if(customers.some(x => x.name === name && x.cid !== cid)){ toast("已存在同名客户", true); return false; }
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
  if(!patch.length){ toast("没有改动"); return true; }
  return submit(EDIT_PATH, CU, {id: c.rid, payloadFieldList: patch}, "已保存");
}

async function saveChannel(ch){
  const name = val("newChanName").trim();
  if(!name){ toast("渠道名称不能为空", true); return false; }
  if(channels.some(c => c !== ch && c.name === name)){ toast("已存在同名渠道", true); return false; }
  const list = [];
  for(const [field, value, old] of [
    [CHF.channel, name, ch?.name],
    [CHF.contact, val("newChanContact").trim(), ch?.contact],
    [CHF.note, val("newChanNote").trim(), ch?.note]
  ]){
    if(field && value !== (old || "")) list.push({name:field, value:textVal(value)});
  }
  if(!list.length){ toast("没有改动"); return true; }
  if(ch) return submit(EDIT_PATH, CH, {id:ch.rid, payloadFieldList:list}, "已保存渠道");
  return submit(ADD_PATH, CH, {payloadFieldList:list}, "已创建渠道 · " + name);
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
    sel.innerHTML = '<option value="">' + (list.length ? "请选择渠道" : "请先在渠道管理中新建渠道") + '</option>' +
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
  if(!name){ hint.textContent = "请填写客户名称"; $("popCustName").focus(); return; }
  if(!contact){ hint.textContent = "请填写联系人"; $("popCustContact").focus(); return; }
  if(!chId || !channelById.has(chId)){
    hint.textContent = channels.length ? "请选择渠道" : "请先在渠道管理中新建渠道";
    if(!$("popCustChannel").disabled) $("popCustChannel").focus();
    return;
  }
  if(customers.some(c => c.name === name)){ hint.textContent = "已存在同名客户"; $("popCustName").focus(); return; }
  const list = [{name: CF.customer, value: textVal(name)}];
  if(CF.contact) list.push({name: CF.contact, value: textVal(contact)});
  if(CF.channel_id) list.push({name: CF.channel_id, value: textVal(chId)});
  if(status && CF.status) list.push({name: CF.status, value: status});
  if(note && CF.note) list.push({name: CF.note, value: textVal(note)});
  btn.disabled = true; btn.textContent = "创建中…";
  try{
    await apiPost(ADD_PATH, {appName: APP, tableName: CU.table, record: {payloadFieldList: list}});
    await reload(CU);
    $("popCustName").value = ""; $("popCustContact").value = ""; $("popCustNote").value = "";
    toast("已创建客户 · " + name);
    if(!$("custPop").classList.contains("hidden")) $("popCustName").focus();
  }catch(err){
    if(err.message.includes("未知")){
      toast("创建结果未知，正在重新加载核对", true);
      await reload();
    }else hint.textContent = "创建失败：" + err.message;
  }finally{
    btn.disabled = false; btn.textContent = "创建";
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
  if(!name){ hint.textContent = "请填写渠道名称"; $("chanName").focus(); return; }
  if(!contact){ hint.textContent = "请填写联系人"; $("chanContact").focus(); return; }
  if(channels.some(c => c.name === name)){ hint.textContent = "已存在同名渠道"; $("chanName").focus(); return; }
  const list = [{name: CHF.channel, value: textVal(name)}];
  if(CHF.contact) list.push({name: CHF.contact, value: textVal(contact)});
  if(note && CHF.note) list.push({name: CHF.note, value: textVal(note)});
  btn.disabled = true; btn.textContent = "创建中…";
  try{
    await apiPost(ADD_PATH, {appName: APP, tableName: CH.table, record: {payloadFieldList: list}});
    await reload(CH);
    $("chanName").value = ""; $("chanContact").value = ""; $("chanNote").value = "";
    toast("已创建渠道 · " + name);
    if(!$("chanPop").classList.contains("hidden")) $("chanName").focus();
  }catch(err){
    if(err.message.includes("未知")){
      toast("创建结果未知，正在重新加载核对", true);
      await reload();
    }else hint.textContent = "创建失败：" + err.message;
  }finally{
    btn.disabled = false; btn.textContent = "创建";
  }
}

/* Contracting flow changed to step-by-step staging, finally committed once in commitDraft (see saveStep1/openPricingStep/openLedgerStep) */

async function saveProject(rid){
  const p = projects.find(x => x.rid === rid);
  if(!p) return false;
  const name = val("editProjName").trim();
  if(!name){ toast("项目名称不能为空", true); return false; }
  const unitId = PF.unit_id ? val("editProjUnit") : "";
  const status = PF.status ? val("editProjStatus") : "";
  const note = PF.note ? val("editProjNote").trim() : "";
  const patch = [];
  if(name !== p.name) patch.push({name: PF.project, value: textVal(name)});
  if(PF.unit_id && unitId !== p.unitId) patch.push({name: PF.unit_id, value: textVal(unitId)});
  if(PF.status && status !== p.status) patch.push({name: PF.status, value: status});
  if(PF.note && note !== p.note) patch.push({name: PF.note, value: textVal(note)});
  if(!patch.length){ toast("没有改动"); return true; }
  return submit(EDIT_PATH, PJ, {id: rid, payloadFieldList: patch}, "已保存");
}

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
    location.hash = (channelPage ? "#channel=" : "#customer=") + encodeURIComponent(card.dataset.cid);
  }
});

$("chanSubmit").onclick = submitChannelInline;
$("chanCancel").onclick = () => { toggleChanPop(false); $("btnPrimary").focus(); };
$("custSubmit").onclick = submitCustomerInline;
$("custCancel").onclick = () => { toggleCustPop(false); $("btnPrimary").focus(); };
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
