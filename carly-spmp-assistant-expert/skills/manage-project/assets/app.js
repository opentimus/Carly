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
  const opts = ['<option value="">' + esc(placeholder || "请选择") + '</option>'].concat(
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
    '<button class="m-x" data-act="modal-close" aria-label="关闭"><svg viewBox="0 0 16 16" aria-hidden="true" style="width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.6;stroke-linecap:round"><path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/></svg></button></div>' +
    '<div class="m-body">' + (cfg.body || "") + '</div><div class="m-foot"><button class="m-cancel" data-act="modal-close">' + esc(cfg.cancelLabel || "取消") + '</button>' +
    '<button class="m-ok" data-act="modal-ok">' + esc(cfg.okLabel || "保存") + '</button></div></div></div>';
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
    const error = !input.value.trim() ? (input.tagName==="SELECT" ? "请选择" : "请填写")+name : input.type==="number" && !(Number(input.value)>0) ? "单价必须大于 0" : "";
    if(error){ field.querySelector(".field-error").textContent = error; input.setAttribute("aria-invalid","true"); input.focus(); return; }
  }
  const previous = document.activeElement; modal.setAttribute("aria-busy","true"); modal.inert = true; ok.disabled = true;
  let keep = false;
  try{ keep = (await MODAL_OK()) === false; } catch(err){ toast("提交失败：" + err.message, true); keep = true; }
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
      '<span class="project-status-control"><button type="button" class="chip project-status-chip" data-act="toggle-status" data-pid="' + esc(p.pid) + '" data-v="' + esc(p.status) + '" aria-expanded="false" aria-label="切换项目状态，当前 ' + esc(p.status || "未设置") + '">' + (p.status ? esc(p.status) : "未设置") + '</button>' +
      '<span class="project-status-menu" hidden>' + ['待启动','进行中','已结束'].map(status => '<button type="button" class="' + (status===p.status ? 'selected' : '') + '" data-act="set-status" data-pid="' + esc(p.pid) + '" data-status="' + esc(status) + '">' + esc(status) + '</button>').join("") + '</span></span></div>' +
    '<p class="cust-meta">' + esc(p.pid || "未编号") + (customer ? ' · ' + esc(customer) : ' · 客户未知') + '</p>' +
    '<p class="cust-meta">' + esc(unit || "未分配交付单元") + ' · ' + list.length + ' 条定价明细</p>' +
    (p.note ? '<p class="cust-names" title="' + esc(p.note) + '">' + esc(p.note) + '</p>' : '') +
    '<div class="cust-foot"><span class="cust-ops"><button class="icon-btn" data-act="edit-project" data-pid="' + esc(p.pid) + '">' +
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 2.5l2 2-8 8H3.5v-2l8-8z"/></svg>编辑</button></span></div></article>';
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
  $("projectGrid").innerHTML = list.length ? list.map(projectCardHtml).join("") : '<p class="empty-state">' + (all.length ? "没有匹配的项目" : "还没有签约项目 · 点右上角「+ 签约项目」开始") + '</p>';
}
function currentPid(){ return new URLSearchParams(location.hash.slice(1)).get("project") || ""; }
function renderDetail(){
  const p = projectOf(currentPid());
  if(!p) return false;
  const unit = p.unit || unitName(p.unitId);
  $("pageTitle").textContent = p.name;
  $("pageSub").textContent = [p.pid, p.status, customerName(p.customerId) || "客户未知", unit || "未分配交付单元"].filter(Boolean).join(" · ");
  $("pageSub").classList.remove("hidden");
  const list = pricesOf(p.pid);
  $("pricingHint").textContent = "计费项 · " + (PR.itemName || "") + " · " + (PR.itemId || "");
  $("pricingList").innerHTML = list.length ? list.map(price => '<div class="pricing-row" data-rid="'+esc(price.rid)+'">' +
    '<div class="p-main"><strong>'+esc(price.unit || "未命名子项")+'</strong><span>'+esc(price.item || PR.itemName || "计费项")+' · '+esc(price.itemId || PR.itemId || "")+'</span></div>' +
    '<div class="p-price"><b>'+esc(formatMoney(price.price))+'</b><small>单价</small></div>' +
    '</div>').join("") :
    '<div class="pricing-empty">该项目还没有定价明细，点击右上角「+ 添加明细」录入计费子项和单价。</div>';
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
    $("pageTitle").textContent = "项目管理";
    $("pageSub").classList.add("hidden");
    $("statProjects").textContent = projects.filter(p => p.pid).length;
    $("statActive").textContent = projects.filter(p => p.status === "进行中").length;
    $("statPrices").textContent = prices.length;
    renderProjects();
  }
}

function steps(step){
  return '<div class="steps" aria-label="签约进度">' + ["基本信息","定价标准"].map((label,i) => {
    const done=i+1<step, active=i+1===step;
    return '<span class="'+(done?"done":active?"current":"")+'"'+(active?' aria-current="step"':'')+'><b>'+(done?"✓":i+1)+'</b>'+label+'</span>';
  }).join('<i></i>')+'</div>';
}
function openNewProject(){
  openModal({title:"签约项目", okLabel:"保存并下一步", body:
    fField("项目名称", fInput("newProjName", "", "请输入项目名称"), true) +
    fField("客户", fSel("newProjCustomer", customerOpts(), "", customers.length ? "请选择客户" : "暂无客户"), true) +
    fField("交付单元", fSel("newProjUnit", unitOpts(), "", units.length ? "请选择交付单元" : "暂无交付单元"), true) +
    fField("状态", fSel("newProjStatus", projectStatusOpts(), DEFAULT_PJ_STATUS, "请选择状态"), true) +
    (PF.note ? fField("备注", fArea("newProjNote", "", "选填")) : ""),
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
  wrap.setAttribute("aria-label", "编辑项目");
  wrap.innerHTML =
    '<label class="pop-fld">项目名称<i class="req">*</i><input id="epName" value="' + esc(p.name) + '" placeholder="必填" autocomplete="off"></label>' +
    '<label class="pop-fld">客户<i class="req">*</i><select id="epCustomer">' + opts(customerOpts(), p.customerId, customers.length ? "请选择客户" : "暂无客户") + '</select></label>' +
    '<label class="pop-fld">交付单元<i class="req">*</i><select id="epUnit">' + opts(unitOpts(), p.unitId, units.length ? "请选择交付单元" : "暂无交付单元") + '</select></label>' +
    (PF.note ? '<label class="pop-fld">备注<input id="epNote" value="' + esc(p.note || "") + '" placeholder="选填" autocomplete="off"></label>' : "") +
    '<div class="pop-foot">' +
      '<span class="hint" id="epHint" role="status"></span>' +
      '<button type="button" class="pop-cancel" id="epCancel">取消</button>' +
      '<button type="button" class="pop-submit" id="epSave">保存</button>' +
    '</div>';
  card.appendChild(wrap);
  const hint = $("epHint");
  const close = () => closeEditProjPop();
  $("epCancel").onclick = close;
  $("epSave").onclick = async () => {
    const name = $("epName").value.trim(), customerId = $("epCustomer").value, unitId = $("epUnit").value;
    const note = PF.note ? $("epNote").value.trim() : "";
    hint.textContent = "";
    if(!name){ hint.textContent = "请填写项目名称"; $("epName").focus(); return; }
    if(!customerId){ hint.textContent = "请选择客户"; $("epCustomer").focus(); return; }
    if(!unitId){ hint.textContent = "请选择交付单元"; $("epUnit").focus(); return; }
    if(projects.some(x => x.pid !== pid && x.customerId === customerId && x.name === name)){ hint.textContent = "该客户下已存在同名项目"; $("epName").focus(); return; }
    const patch = [];
    if(name !== p.name) patch.push({name: PF.project, value: textVal(name)});
    if(customerId !== p.customerId) patch.push({name: PF.customer_id, value: textVal(customerId)});
    if(unitId !== p.unitId) patch.push({name: PF.unit_id, value: textVal(unitId)});
    if(PF.note && note !== (p.note || "")) patch.push({name: PF.note, value: textVal(note)});
    if(!patch.length){ toast("没有改动"); close(); return; }
    const btn = $("epSave");
    btn.disabled = true; btn.textContent = "保存中…";
    try{
      await submitProjectEdit(pid, patch);
      closeEditProjPop();
    }catch(err){
      hint.textContent = "保存失败：" + err.message;
      btn.disabled = false; btn.textContent = "保存";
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
  if(!name){ toast("项目名称不能为空", true); return false; }
  if(!customerId || !customerById.has(customerId)){ toast("请选择客户", true); return false; }
  if(!unitId || !unitById.has(unitId)){ toast("请选择交付单元", true); return false; }
  if(!status){ toast("请选择状态", true); return false; }
  if(projects.some(p => p.customerId===customerId && p.name===name)){ toast("该客户下已存在同名项目", true); return false; }
  const list=[{name:PF.customer_id,value:textVal(customerId)},{name:PF.project,value:textVal(name)},{name:PF.unit_id,value:textVal(unitId)},{name:PF.status,value:status}];
  if(PF.note && val("newProjNote").trim()) list.push({name:PF.note,value:textVal(val("newProjNote").trim())});
  const before = new Set(projects.map(p=>p.rid));
  let result;
  try{
    result = await apiPost(ADD_PATH, {appName:APP, tableName:PJ.table, record:{payloadFieldList:list}});
  }catch(err){
    if(!err.message.includes("未知")){ toast(err.message, true); return false; }
    openModal({title:"签约项目", body:"项目写入结果未知，请核对项目列表后再操作。", okLabel:"重新加载项目", onOk:()=>reloadAll()});
    return false;
  }
  async function lookup(){
    try{ projects=await loadProjects(); prices=await loadPrices(); renderOk(); }
    catch(err){ toast("项目已保存，列表回查失败："+err.message, true); return false; }
    const rid=result.recordId || result.id;
    const matches=projects.filter(p=>p.customerId===customerId && p.name===name && !before.has(p.rid) && (!rid || String(p.rid)===String(rid)));
    if(matches.length!==1 || !matches[0].pid){ toast("未能确认唯一的项目编号，请稍后重新查询", true); return false; }
    const p=matches[0];
    openModal({title:"定价标准", context:p.name, okLabel:"稍后定价", body:steps(2) + priceInfoHtml(p), onOk:()=>openProject(p.pid)});
    return true;
  }
  await lookup();
  return false;
}
function priceInfoHtml(p){
  return '<div class="price-context">' +
    '<div class="pc-item"><span class="pc-label">项目</span><strong>' + esc(p.name) + '</strong>' + (p.pid ? '<span class="pc-id">' + esc(p.pid) + '</span>' : '') + '</div>' +
    '<div class="pc-item"><span class="pc-label">关联计费项</span><strong>' + esc(PR.itemName || "未设置") + '</strong>' + (PR.itemId ? '<span class="pc-id">' + esc(PR.itemId) + '</span>' : '') + '</div>' +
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
  if(!name || !customerId || !unitId){ toast("请完整填写项目信息", true); return false; }
  if(projects.some(x=>x.pid!==pid && x.customerId===customerId && x.name===name)){ toast("该客户下已存在同名项目", true); return false; }
  const patch=[];
  if(name!==p.name) patch.push({name:PF.project,value:textVal(name)});
  if(customerId!==p.customerId) patch.push({name:PF.customer_id,value:textVal(customerId)});
  if(unitId!==p.unitId) patch.push({name:PF.unit_id,value:textVal(unitId)});
  const note=PF.note?val("editProjNote").trim():"";
  if(PF.note && note!==(p.note||"")) patch.push({name:PF.note,value:textVal(note)});
  if(!patch.length){ toast("没有改动"); return true; }
  await submitProjectEdit(pid, patch);
  return true;
}
async function submitProjectEdit(pid, patch){
  const p = projectOf(pid); if(!p || !p.rid) return;
  try{
    await apiPost(EDIT_PATH, {appName:APP, tableName:PJ.table, record:{id:p.rid, payloadFieldList:patch}});
    toast("已保存项目");
  }catch(err){
    if(err.message.includes("未知")){
      toast("项目修改结果未知，正在重新加载", true);
      await reloadAll(false);
    } else throw err;
    return;
  }
  projects=await loadProjects(); renderOk();
}
function priceRow(n){
  return '<section class="price-line">' +
    '<div class="f"><input class="f-in" placeholder="计费子项" aria-label="计费子项" enterkeyhint="next"><span class="field-error" role="alert"></span></div>' +
    '<div class="f"><input class="f-in" type="number" min="0" step="any" inputmode="decimal" placeholder="0.00" aria-label="单价" enterkeyhint="next"><span class="field-error" role="alert"></span></div>' +
    (n>1 ? '<button class="remove-price" data-act="remove-price" aria-label="移除此行" title="移除此行">×</button>' : '') +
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
  openModal({title:"编辑定价明细", context:price.unit, okLabel:"保存", body:
    fField("计费项", '<div class="readonly-value">'+esc(price.item || PR.itemName || "计费项")+' · '+esc(price.itemId || PR.itemId || "")+'</div>') +
    fField("计费子项", fInput("editPriceUnit", price.unit, "请输入计费子项"), true) +
    fField("单价", '<input class="f-in" id="editPriceValue" type="number" min="0" step="any" inputmode="decimal" value="'+esc(price.price)+'" placeholder="0.00">', true),
    onOk:()=>savePriceEdit(price.rid, price.unit, price.price)
  });
}
function papRowHtml(){
  return '<div class="pap-line">' +
    '<input class="pap-in" placeholder="计费子项" aria-label="计费子项" autocomplete="off">' +
    '<input class="pap-in pap-num" type="number" min="0" step="any" inputmode="decimal" placeholder="单价" aria-label="单价">' +
    '<button type="button" class="pap-del" aria-label="移除该行" title="移除该行">×</button>' +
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
  $("papInfo").innerHTML = '项目 <b>' + esc(p.name) + '</b> · 计费项 ' + esc(PR.itemName || "") + ' · ' + esc(PR.itemId || "");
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
    if(!unit){ hint.textContent = "请填写计费子项"; nameInput.focus(); return; }
    if(names.has(unit) || existing.has(unit)){ hint.textContent = "计费子项「" + unit + "」已存在"; nameInput.focus(); return; }
    if(!Number.isFinite(price) || price <= 0){ hint.textContent = "单价必须大于 0"; priceInput.focus(); return; }
    names.add(unit);
    lines.push({row, unit, price});
  }
  if(!lines.length){
    hint.textContent = "请至少填写一条计费子项与单价";
    const el = $("papRows").querySelector("input"); if(el) el.focus();
    return;
  }
  btn.disabled = true; btn.textContent = "保存中…";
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
        hint.textContent = "已保存 " + saved + " 条，停止于「" + line.unit + "」。" +
          (err.message.includes("未知") ? "写入结果未知，请刷新核对，避免重复提交。" : err.message);
        if(saved > 0){ try{ prices = await loadPrices(); renderOk(); }catch{} }
        return;
      }
      saved++;
    }
    toast("已添加 " + lines.length + " 条定价明细");
    closePricingAddPop();
    prices = await loadPrices();
    renderOk();
  }catch(err){
    hint.textContent = "保存后刷新失败：" + err.message;
  }finally{
    btn.disabled = false; btn.textContent = "保存明细";
  }
}
async function savePriceEdit(rid, oldUnit, oldPrice){
  const unit=val("editPriceUnit").trim(), price=Number(val("editPriceValue"));
  if(!unit){ toast("计费子项不能为空", true); return false; }
  if(!(price>0)){ toast("单价必须大于 0", true); return false; }
  const p=projectOf(currentPid()); if(!p) return false;
  if(prices.some(x=>x.projectId===p.pid && x.rid!==rid && x.unit===unit)){ toast("该计费子项已存在", true); return false; }
  const patch=[];
  if(unit!==oldUnit) patch.push({name:PRF.unit,value:textVal(unit)});
  if(Number(oldPrice)!==price) patch.push({name:PRF.price,value:price});
  if(!patch.length){ toast("没有改动"); return true; }
  try{ await apiPost(EDIT_PATH,{appName:APP,tableName:PR.table,record:{id:rid,payloadFieldList:patch}}); toast("已保存定价明细"); }
  catch(err){
    if(err.message.includes("未知")){ toast("修改结果未知，正在重新加载", true); await reloadAll(false); return false; }
    toast(err.message, true); return false;
  }
  try{ prices=await loadPrices(); renderDetail(); }catch(err){ toast("保存成功，刷新失败："+err.message, true); }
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
    if(err.message.includes("未知")){
      toast("项目状态修改结果未知，正在重新加载核对", true);
      await reloadAll(false);
    }else toast(err.message, true);
    return;
  }
  try{
    projects = await loadProjects();
    updateIndexes();
    route();
    toast("项目状态已切换为「" + status + "」");
  }catch(err){
    toast("状态已保存，刷新失败：" + err.message, true);
    await reloadAll(false);
  }
}

async function reloadAll(showError=true){
  conn("加载中…", "");
  try{
    [customers,projects,units,prices]=await Promise.all([loadCustomers(),loadProjects(),loadUnits(),loadPrices()]);
    conn("", "ok"); renderOk();
  }catch(err){ conn((showError?"加载失败：":"刷新失败：")+err.message, "err"); toast((showError?"加载失败：":"刷新失败：")+err.message, true); }
}
async function reloadPrices(){
  try{ prices=await loadPrices(); renderDetail(); }catch(err){ toast("刷新失败："+err.message, true); }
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
