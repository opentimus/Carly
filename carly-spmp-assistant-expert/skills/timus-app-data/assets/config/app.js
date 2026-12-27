const DATA = __DATA_JSON__;
const LOCAL = typeof window !== "undefined" && window.__TIMUS_LOCAL__ === true;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const LANGS = ["en"];
const LANG_LABELS = {en:"英", ja:"日", ko:"韩"};
const LANG_HEADERS = {en:"EN", ja:"JA", ko:"KO"};
function zhOf(app, key){
  /* Faithful to metadata original: fields keep S. prefix, table names unchanged */
  return String(((app || {}).sources || {})[key] || "");
}
const langHead = () => (String(window.__LANG__ || "zh") === "en" ? LANG_HEADERS : LANG_LABELS);
const FORM_KEY = "表单";
const LANGS_ALLOWED = ["zh", "en"];
const LANG_LABELS_UI = {zh: "中文", en: "English"};
const THEMES_ALLOWED = ["light", "dark"];
const THEME_LABELS_UI = {light: "浅色", dark: "深色"};

let STATE = {
  config: JSON.parse(JSON.stringify(DATA.config || {})),
  version: DATA.version || "",
  file: DATA.file || "skills/timus-app-data/references/timus-team.yaml"
};
let activeTab = "init";
let selectedApp = "";
let selectedTable = "";
let tableQuery = "";
let dirty = false;
let saving = false;
let syncing = false;
let toastTimer = 0;

function blankApp(){
  return {team_code:"", tables:{}, table_ids:{}, field_types:{}, i18n:{}, options:{}, option_i18n:{}, roles:{}, members:{}};
}
function normalizeConfig(){
  const cfg = STATE.config = STATE.config || {};
  const meta = cfg.metadata = cfg.metadata || {};
  /* chatbot no longer exposed on page; keep original value (default OTER) so metadata stays complete when packaging */
  meta.chatbot = String(meta.chatbot || "OTER");
  /* connector not exposed on page; keep original value (default timus-runtime) */
  meta.connector = String(meta.connector || "timus-runtime");
  meta.apps = meta.apps && typeof meta.apps === "object" ? meta.apps : {};
  if(!Object.keys(meta.apps).length) meta.apps["03.SPMP.TIMUS"] = blankApp();
  for(const [name, app] of Object.entries(meta.apps)){
    if(!app || typeof app !== "object") meta.apps[name] = blankApp();
    const item = meta.apps[name];
    item.team_code = String(item.team_code || "");
    item.tables = item.tables && typeof item.tables === "object" && !Array.isArray(item.tables) ? item.tables : {};
    for(const [table, fields] of Object.entries(item.tables)){
      item.tables[table] = Array.isArray(fields) ? fields.map(String) : [String(fields)];
    }
    for(const section of ["table_ids","field_types","i18n","roles","members","option_i18n"]){
      item[section] = item[section] && typeof item[section] === "object" && !Array.isArray(item[section]) ? item[section] : {};
    }
    const nextI18n = {};
    for(const [table, fields] of Object.entries(item.i18n)){
      if(!fields || typeof fields !== "object" || Array.isArray(fields)) continue;
      const fieldMap = {};
      for(const [field, langs] of Object.entries(fields)){
        if(!langs || typeof langs !== "object" || Array.isArray(langs)) continue;
        const names = {};
        for(const lang of LANGS) if(langs[lang] != null) names[lang] = String(langs[lang]);
        if(Object.keys(names).length) fieldMap[field] = names;
      }
      if(Object.keys(fieldMap).length) nextI18n[table] = fieldMap;
    }
    item.i18n = nextI18n;
    const nextOptionI18n = {};
    for(const [key, options] of Object.entries(item.option_i18n)){
      if(!options || typeof options !== "object" || Array.isArray(options)) continue;
      const optionMap = {};
      for(const [option, langs] of Object.entries(options)){
        if(!langs || typeof langs !== "object" || Array.isArray(langs)) continue;
        const names = {};
        for(const lang of LANGS) if(langs[lang] != null) names[lang] = String(langs[lang]);
        if(Object.keys(names).length) optionMap[option] = names;
      }
      if(Object.keys(optionMap).length) nextOptionI18n[key] = optionMap;
    }
    item.option_i18n = nextOptionI18n;
    item.options = item.options && typeof item.options === "object" && !Array.isArray(item.options) ? item.options : {};
    for(const [key, values] of Object.entries(item.options)){
      item.options[key] = Array.isArray(values) ? values.map(String) : (values ? [String(values)] : []);
    }
  }
  const init = cfg.init = cfg.init && typeof cfg.init === "object" ? cfg.init : {};
  init.language = LANGS_ALLOWED.includes(String(init.language || "").toLowerCase()) ? String(init.language).toLowerCase() : "zh";
  init.theme = THEMES_ALLOWED.includes(String(init.theme || "").toLowerCase()) ? String(init.theme).toLowerCase() : "dark";
  const billing = init.billing_item = init.billing_item && typeof init.billing_item === "object" ? init.billing_item : {};
  billing.id = String(billing.id || "");
  billing.name = String(billing.name || "");
}
function currentApp(){
  const apps = STATE.config.metadata.apps;
  if(!selectedApp || !apps[selectedApp]) selectedApp = Object.keys(apps)[0] || "";
  return apps[selectedApp] || blankApp();
}
function currentTable(){
  const app = currentApp();
  const names = Object.keys(app.tables);
  if(!selectedTable || !names.includes(selectedTable)) selectedTable = names[0] || "";
  return selectedTable;
}
function markDirty(){
  if(!LOCAL) return;
  dirty = true;
}
function markClean(){
  dirty = false;
}
function showMessage(text, bad){
  const el = $("message");
  if(!el) return;
  if(!text){ el.textContent = ""; el.className = "message hidden"; return; }
  el.textContent = text;
  el.className = "message " + (bad ? "bad" : "ok");
}
function toast(msg, bad){
  const el = $("toast");
  if(!el) return;
  el.textContent = msg;
  el.className = "show" + (bad ? " bad" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ""; }, 2800);
}
async function api(url, options){
  let res;
  try{
    res = await fetch(url, Object.assign({cache:"no-store"}, options || {}));
  }catch(err){
    const offline = new Error("本机页面服务已退出，请重新运行 python3 -S runtime/open.py 打开页面");
    offline.status = 0;
    throw offline;
  }
  let data = {};
  try{ data = await res.json(); }catch(err){}
  if(!res.ok){
    const error = new Error(data.errorMessage || ("请求失败（" + res.status + "）"));
    error.status = res.status;
    throw error;
  }
  return data;
}
function setTab(tab){
  activeTab = tab;
  document.querySelectorAll(".tab").forEach(btn => {
    const on = btn.dataset.tab === tab;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
  $("panel-init").classList.toggle("hidden", tab !== "init");
  $("panel-metadata").classList.toggle("hidden", tab !== "metadata");
  $("panel-members").classList.toggle("hidden", tab !== "members");
  closeMemberPop();
  renderHeader();
}
function applyReadonly(){
  if(LOCAL) return;
  document.querySelectorAll("#panel-init input, #panel-init select, #panel-init button, #panel-metadata input, #panel-metadata select, #panel-metadata button:not(.table-item), #panel-members button").forEach(el => { el.disabled = true; });
}
function renderHeader(){
  const path = $("filePath");
  if(path) path.textContent = STATE.file || "skills/timus-app-data/references/timus-team.yaml";
  const metadata = activeTab === "metadata";
  const busy = saving || syncing;
  const btn = $("btnSave");
  btn.disabled = !LOCAL || busy;
  btn.textContent = metadata
    ? (syncing ? "同步中…" : "同步远端")
    : activeTab === "members"
      ? "添加成员"
      : (saving ? "保存中…" : "保存配置");
  $("readonlyBar").classList.toggle("hidden", LOCAL);
}
function renderInit(){
  const billing = STATE.config.init.billing_item;
  if($("initLanguage")) $("initLanguage").value = STATE.config.init.language;
  if($("initTheme")) $("initTheme").value = STATE.config.init.theme;
  $("initItemId").value = billing.id;
  $("initItemName").value = billing.name;
}
function renderTableList(){
  const app = currentApp();
  const names = Object.keys(app.tables);
  const query = tableQuery.trim().toLowerCase();
  const list = names.filter(name => !query || name.toLowerCase().includes(query));
  $("tableList").innerHTML = list.length ? list.map(name =>
    '<button type="button" class="table-item' + (name === selectedTable ? " active" : "") + '" data-table="' + esc(name) + '" translate="no">' +
      '<span class="table-item-dot" aria-hidden="true"></span>' +
      '<span class="table-item-name">' + esc(name) + '</span>' +
    '</button>'
  ).join("") : '<p class="empty small">没有匹配的表</p>';
}
function renderTableDetail(){
  const app = currentApp();
  const table = currentTable();
  const root = $("tableDetail");
  if(!table){
    root.innerHTML = '<p class="empty">请选择或新增一张表</p>';
    applyReadonly();
    return;
  }
  const fields = app.tables[table] || [];
  const types = app.field_types[table] || {};
  const i18n = app.i18n[table] || {};
  const formNames = i18n[FORM_KEY] || {};
  const pending = new Set(app.pending || []);
  const langs = LANGS;
  const heads = '<thead><tr><th class="col-name">系统字段</th><th>类型</th><th>中文</th>' + langs.map(lang => '<th>' + langHead()[lang] + '</th>').join("") + '</tr></thead>';
  const formRows = '<tr>' +
    '<td class="readonly-cell" translate="no">' + esc(table) + (pending.has(table) ? ' <span class="pending-tag">待确认</span>' : "") + '</td>' +
    '<td class="readonly-cell" translate="no">' + esc(types[table] || "Text") + '</td>' +
    '<td class="readonly-cell">' + esc(zhOf(app, table)) + '</td>' +
    langs.map(lang => '<td><input type="text" readonly data-role="form-i18n" data-lang="' + lang + '" value="' + esc(formNames[lang] || "") + '" aria-label="' + langHead()[lang] + ' name" placeholder="' + langHead()[lang] + '"></td>').join("") +
  '</tr>';
  const fieldsHtml = fields.map(field => {
    const names = i18n[field] || {};
    const isPending = pending.has(field) || /\.unknown_[0-9a-f]{4}$/.test(field);
    return '<tr>' +
      '<td class="readonly-cell" translate="no">' + esc(field) + (isPending ? ' <span class="pending-tag">待确认</span>' : "") + '</td>' +
      '<td class="readonly-cell" translate="no">' + esc(types[field] || "Text") + '</td>' +
      '<td class="readonly-cell">' + esc(zhOf(app, field)) + '</td>' +
      langs.map(lang => '<td><input type="text" readonly data-role="field-i18n" data-field="' + esc(field) + '" data-lang="' + lang + '" value="' + esc(names[lang] || "") + '" aria-label="' + langHead()[lang] + ' name" placeholder="' + langHead()[lang] + '"></td>').join("") +
    '</tr>';
  }).join("");
  const enumFields = fields.filter(field => (types[field] || "Text") === "SingleSelect" || Object.prototype.hasOwnProperty.call(app.options || {}, field));
  const enumHtml = enumFields.length ? enumFields.map(field => {
    const key = field;
    const values = (app.options || {})[key] || [];
    const optionI18n = (app.option_i18n || {})[key] || {};
    const rows = values.length ? values.map(value => {
      const names = optionI18n[value] || {};
      return '<tr>' +
        '<td class="readonly-cell" translate="no">' + esc(key) + '</td>' +
        '<td class="readonly-cell">' + esc(types[field] || "SingleSelect") + '</td>' +
        '<td translate="no"><input type="text" readonly data-role="option-value" data-key="' + esc(key) + '" data-old="' + esc(value) + '" value="' + esc(value) + '" aria-label="选项"></td>' +
        langs.map(lang => '<td><input type="text" readonly data-role="option-i18n" data-key="' + esc(key) + '" data-option="' + esc(value) + '" data-lang="' + lang + '" value="' + esc(names[lang] || "") + '" aria-label="' + langHead()[lang] + ' name" placeholder="' + langHead()[lang] + '"></td>').join("") +
      '</tr>';
    }).join("") : '<tr class="empty-row"><td colspan="' + (4 + langs.length) + '">暂无选项</td></tr>';
    return '<div class="enum-group">' +
      '<div class="enum-group-head"><h4 translate="no">' + esc(zhOf(app, field)) + '</h4><span class="hint">' + esc(field) + ' · SingleSelect</span></div>' +
      '<div class="member-table-wrap lang-table-wrap">' +
        '<table class="member-table lang-table enum-table">' +
          '<thead><tr><th class="col-name">系统字段</th><th>类型</th><th>中</th>' + langs.map(lang => '<th>' + langHead()[lang] + '</th>').join("") + '</tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
        '</table>' +
      '</div>' +
    '</div>';
  }).join("") : '<p class="empty small">暂无 SingleSelect 字段</p>';
  root.innerHTML =
    '<div class="detail-head">' +
      '<div><h2 translate="no">' + esc(table) + '</h2><span class="hint">表定义、表单、多语种与枚举</span></div>' +
    '</div>' +
    '<div class="section-head"><h3>表单</h3></div>' +
    '<div class="member-table-wrap lang-table-wrap">' +
      '<table class="member-table lang-table">' + heads +
        '<tbody>' + formRows + '</tbody>' +
      '</table>' +
    '</div>' +
    '<div class="section-head"><h3>多语种</h3></div>' +
    '<div class="member-table-wrap lang-table-wrap">' +
      '<table class="member-table lang-table">' + heads +
        '<tbody>' + fieldsHtml + '</tbody>' +
      '</table>' +
    '</div>' +
    '<div class="section-head"><h3>枚举选项</h3></div>' +
    '<div class="enum-groups">' + enumHtml + '</div>';
  applyReadonly();
}
function renderAll(){
  normalizeConfig();
  currentApp();
  currentTable();
  renderHeader();
  renderInit();
  renderMembers();
  renderTableList();
  renderTableDetail();
  setTab(activeTab);
}
function renameOption(app, table, key, oldValue, next){
  if(!next){ toast("选项不能为空", true); renderTableDetail(); return; }
  const values = app.options[key] || [];
  if(next !== oldValue && values.includes(next)){ toast("选项已存在", true); renderTableDetail(); return; }
  if(next === oldValue) return;
  app.options[key] = values.map(value => value === oldValue ? next : value);
  if(app.option_i18n && app.option_i18n[key]){
    const nextNames = {};
    for(const [option, langs] of Object.entries(app.option_i18n[key])) nextNames[option === oldValue ? next : option] = langs;
    app.option_i18n[key] = nextNames;
  }
  markDirty();
  renderTableDetail();
}
function validateLocal(){
  const cfg = STATE.config;
  const meta = cfg.metadata || {};
  const apps = meta.apps || {};
  const appNames = Object.keys(apps);
  if(!appNames.length) throw new Error("至少需要一个应用");
  for(const appName of appNames){
    const app = apps[appName];
    if(!String(app.team_code || "").trim()) throw new Error("应用 " + appName + " 缺少 team_code");
    const tables = app.tables || {};
    const tableNames = Object.keys(tables);
    if(!tableNames.length) throw new Error("应用 " + appName + " 至少需要一张表");
    const ids = Object.values(app.table_ids || {});
    if(new Set(ids).size !== ids.length) throw new Error("表 ID 不能重复");
    for(const table of tableNames){
      const fields = tables[table] || [];
      if(!fields.length) throw new Error("表 " + table + " 至少需要一个字段");
      const seen = new Set();
      for(const field of fields){
        if(!String(field).trim()) throw new Error("表 " + table + " 存在空字段名");
        if(field === FORM_KEY) throw new Error("表 " + table + " 的字段名不能为：" + FORM_KEY);
        if(seen.has(field)) throw new Error("表 " + table + " 存在重复字段：" + field);
        seen.add(field);
      }
      if(!String((app.table_ids || {})[table] || "").trim()) throw new Error("表 " + table + " 缺少表 ID");
      const types = (app.field_types || {})[table] || {};
      for(const field of fields){
        if(!String(types[field] || "").trim()) throw new Error("表 " + table + " 字段 " + field + " 缺少字段类型");
      }
    }
    for(const [table, fields] of Object.entries(app.field_types || {})){
      if(!tables[table]){
        if(fields && Object.keys(fields).length) throw new Error("field_types 包含未登记表：" + table);
        continue;
      }
      for(const field of Object.keys(fields || {})){
        if(!tables[table].includes(field)) throw new Error("表 " + table + " 的字段类型包含未登记字段：" + field);
      }
    }
    for(const [table, langFields] of Object.entries(app.i18n || {})){
      if(!tables[table] && langFields && Object.keys(langFields).length) throw new Error("i18n 包含未登记表：" + table);
      for(const [field, langs] of Object.entries(langFields || {})){
        if(field !== FORM_KEY && (!tables[table] || !tables[table].includes(field))) throw new Error("表 " + table + " 的多语种包含未登记字段：" + field);
        for(const [lang, text] of Object.entries(langs || {})){
          if(!LANGS.includes(lang)) throw new Error("多语种不支持的语言代码：" + lang);
          if(typeof text !== "string") throw new Error("多语种名称须为字符串");
        }
      }
    }
    for(const [key, values] of Object.entries(app.options || {})){
      if(!Array.isArray(values) || !values.length) throw new Error("枚举选项 " + key + " 不能为空");
    }
    for(const [key, options] of Object.entries(app.option_i18n || {})){
      if(!Object.prototype.hasOwnProperty.call(app.options || {}, key)) throw new Error("选项多语种包含未登记枚举：" + key);
      for(const [option, langs] of Object.entries(options || {})){
        if(!(app.options[key] || []).includes(option)) throw new Error("选项多语种包含未登记选项：" + key + " / " + option);
        for(const [lang, text] of Object.entries(langs || {})){
          if(!LANGS.includes(lang)) throw new Error("选项多语种不支持的语言代码：" + lang);
          if(typeof text !== "string") throw new Error("选项多语种名称须为字符串");
        }
      }
    }
    for(const [table, roleMap] of Object.entries(app.roles || {})){
      if(!tables[table] && roleMap && Object.keys(roleMap).length) throw new Error("roles 包含未登记表：" + table);
      for(const [role, field] of Object.entries(roleMap || {})){
        if(!String(role).trim()) throw new Error("角色名不能为空");
        if(!String(field || "").trim()) throw new Error("角色 " + role + " 缺少字段映射");
      }
    }
    for(const [name, id] of Object.entries(app.members || {})){
      if(!String(name).trim() || !String(id).trim()) throw new Error("成员名称和 ID 不能为空");
    }
  }
  const language = String((cfg.init || {}).language || "").toLowerCase();
  if(!LANGS_ALLOWED.includes(language)) throw new Error("语言仅支持中文或英文");
  const theme = String((cfg.init || {}).theme || "").toLowerCase();
  if(!THEMES_ALLOWED.includes(theme)) throw new Error("主题风格仅支持浅色或深色");
  const billing = (cfg.init || {}).billing_item || {};
  if(!String(billing.id || "").trim() || !String(billing.name || "").trim()) throw new Error("初始化配置的计费项 ID 和名称必填");
}
async function save(){
  if(!LOCAL || saving || syncing) return;
  try{
    validateLocal();
  }catch(err){
    showMessage(err.message, true);
    toast(err.message, true);
    return;
  }
  saving = true;
  renderHeader();
  showMessage("");
  try{
    const out = await api("./config/save", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({config: STATE.config, version: STATE.version})
    });
    STATE.version = out.version;
    saving = false;
    markClean();
    renderHeader();
    showMessage("配置已保存，其他页面下次打开生效");
    toast("保存成功");
    const rendered = String(window.__LANG__ || "zh").toLowerCase();
    const renderedTheme = String(window.__THEME__ || "dark").toLowerCase();
    if(STATE.config.init.language !== rendered || STATE.config.init.theme !== renderedTheme){
      window.location.reload();
      return;
    }
  }catch(err){
    saving = false;
    renderHeader();
    const text = err.status === 409 ? (err.message || "配置已被其他操作修改，请刷新页面后再保存") : (err.message || "保存失败");
    showMessage(text, true);
    toast(text, true);
  }
}
async function syncRemote(){
  if(!LOCAL || saving || syncing) return;
  if(dirty && !window.confirm("同步远端将刷新配置并丢弃未保存的修改，确定继续？")) return;
  syncing = true;
  renderHeader();
  showMessage("正在同步远端本体与元数据，请稍候…");
  try{
    const out = await api("./config/sync", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({app: selectedApp, version: STATE.version})
    });
    STATE.config = out.config;
    STATE.version = out.version;
    syncing = false;
    markClean();
    renderAll();
    const summary = out.summary || {};
    const text = "已同步远端元数据" + (summary.tables != null
      ? "：" + summary.tables + " 张表 / " + (summary.fields || 0) + " 个字段"
      : "");
    showMessage(text);
    toast("同步完成");
  }catch(err){
    syncing = false;
    renderHeader();
    const text = err.status === 409
      ? (err.message || "配置已被其他操作修改，请刷新页面后再同步")
      : (err.message || "同步失败");
    showMessage(text, true);
    toast(text, true);
  }
}
function renderMembers(){
  const app = currentApp();
  const members = app.members || {};
  const names = Object.keys(members);
  $("memberRows").innerHTML = names.length ? names.map(name =>
    '<tr>' +
      '<td translate="no">' + esc(name) + '</td>' +
      '<td class="member-id" translate="no">' + esc(members[name]) + '</td>' +
      '<td class="member-act"><button type="button" class="link-btn danger" data-remove-member="' + esc(name) + '" aria-label="移除 ' + esc(name) + '">移除</button></td>' +
    '</tr>'
  ).join("") : '<tr class="empty-row"><td colspan="3">还没有成员，点击右上角「添加成员」</td></tr>';
  applyReadonly();
}

/* Add member popover: opens below top-right button; save writes and commits config */
function positionMemberPop(){
  const pop = $("memberPop");
  if(!pop || pop.classList.contains("hidden")) return;
  const btn = $("btnSave");
  const vw = window.innerWidth || 1024, vh = window.innerHeight || 768;
  const w = Math.min(320, Math.max(240, vw - 24));
  pop.style.width = w + "px";
  const r = btn && btn.getBoundingClientRect ? btn.getBoundingClientRect() : {left: vw - 200, right: vw - 24, bottom: 80};
  const h = pop.offsetHeight || 200;
  const left = Math.max(12, Math.min(vw - w - 12, r.right - w));
  let top = r.bottom + 8;
  if(top + h > vh - 12) top = Math.max(12, r.top - h - 8);
  pop.style.left = Math.round(left) + "px";
  pop.style.top = Math.round(top) + "px";
}
function openMemberPop(){
  if(!LOCAL) return;
  const pop = $("memberPop");
  if(!pop) return;
  $("memberName").value = "";
  $("memberId").value = "";
  $("memberErr").textContent = "";
  pop.classList.remove("hidden");
  positionMemberPop();
  $("memberName").focus();
}
function closeMemberPop(){
  const pop = $("memberPop");
  if(pop) pop.classList.add("hidden");
}
function submitMember(event){
  if(event) event.preventDefault();
  const app = currentApp();
  const name = $("memberName").value.trim();
  const id = $("memberId").value.trim();
  const err = $("memberErr");
  if(!name){ err.textContent = "请填写姓名"; $("memberName").focus(); return; }
  if(!/^ou_[A-Za-z0-9_-]{6,}$/.test(id)){
    err.textContent = id ? "open_id 格式应为 ou_ 开头" : "请填写 open_id";
    $("memberId").focus();
    return;
  }
  if(Object.prototype.hasOwnProperty.call(app.members, name)){ err.textContent = "该姓名已存在"; $("memberName").focus(); return; }
  if(Object.values(app.members).includes(id)){ err.textContent = "该 open_id 已存在"; $("memberId").focus(); return; }
  app.members[name] = id;
  markDirty();
  closeMemberPop();
  renderMembers();
  toast("已添加成员：" + name);
  save();
}
function removeMember(name){
  const app = currentApp();
  if(!Object.prototype.hasOwnProperty.call(app.members, name)) return;
  delete app.members[name];
  markDirty();
  renderMembers();
  toast("已移除成员：" + name);
  save();
}

function bindEvents(){
  document.querySelectorAll(".tab").forEach(btn => btn.addEventListener("click", () => setTab(btn.dataset.tab)));
  if($("initLanguage")) $("initLanguage").addEventListener("change", e => {
    const before = STATE.config.init.language;
    STATE.config.init.language = LANGS_ALLOWED.includes(e.target.value) ? e.target.value : "zh";
    if(STATE.config.init.language === before) return;
    markDirty();
    showMessage("语言已切换为「" + LANG_LABELS_UI[STATE.config.init.language] + "」，保存后刷新页面生效");
  });
  if($("initTheme")) $("initTheme").addEventListener("change", e => {
    const before = STATE.config.init.theme;
    STATE.config.init.theme = THEMES_ALLOWED.includes(e.target.value) ? e.target.value : "dark";
    if(STATE.config.init.theme === before) return;
    markDirty();
    showMessage("主题风格已切换为「" + THEME_LABELS_UI[STATE.config.init.theme] + "」，保存后生效");
  });
  $("initItemId").addEventListener("input", e => { STATE.config.init.billing_item.id = e.target.value; markDirty(); });
  $("initItemName").addEventListener("input", e => { STATE.config.init.billing_item.name = e.target.value; markDirty(); });
  $("tableSearch").addEventListener("input", e => { tableQuery = e.target.value; renderTableList(); });
  $("tableList").addEventListener("click", e => {
    const btn = e.target.closest("[data-table]");
    if(!btn) return;
    selectedTable = btn.dataset.table;
    renderTableList();
    renderTableDetail();
  });
  $("btnSave").addEventListener("click", () => {
    if(activeTab === "metadata") syncRemote();
    else if(activeTab === "members") openMemberPop();
    else save();
  });
  $("memberRows").addEventListener("click", e => {
    const btn = e.target.closest ? e.target.closest("[data-remove-member]") : null;
    if(btn) removeMember(btn.dataset.removeMember);
  });
  $("memberForm").addEventListener("submit", submitMember);
  $("memberCancel").addEventListener("click", closeMemberPop);
  document.addEventListener("click", e => {
    const pop = $("memberPop");
    if(!pop || pop.classList.contains("hidden")) return;
    if(e.target.closest && (e.target.closest("#memberPop") || e.target.closest("#btnSave"))) return;
    closeMemberPop();
  });
  document.addEventListener("keydown", e => {
    if(e.key === "Escape") closeMemberPop();
  });
  window.addEventListener("resize", positionMemberPop);
  window.addEventListener("scroll", positionMemberPop, {passive:true});
}
function init(){
  normalizeConfig();
  renderAll();
  bindEvents();
  markClean();
}
init();
