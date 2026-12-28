// node --test tests/project_management.test.js
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {runInNewContext} = require("node:vm");
const template = readFileSync(__dirname + "/../skills/manage-project/assets/app.js", "utf8");
const api = readFileSync(__dirname + "/../skills/timus-app-data/assets/api.js", "utf8");
const script = template.replace("__API_JS__", api);

function page(fetch, local = true) {
  const elements = {};
  const document = {
    body: {style: {}},
    addEventListener() {},
    querySelectorAll() { return []; },
    getElementById(id) {
      return elements[id] ??= {
        classList: {toggle() {}, add() {}, remove() {}},
        dataset: {}, value: "", innerHTML: "", textContent: "",
        querySelector() { return null; }, querySelectorAll() { return []; },
        addEventListener(type, fn) { this.listeners ??= {}; this.listeners[type] = fn; },
      };
    },
  };
  const window = {addEventListener() {}, __TIMUS_LOCAL__: local};
  const cards = {
    app_name: "SPMP", page_size: 100, projectPage: true,
    statuses: {project: ["进行中", "已结束"]}, defaults: {project_status: "进行中"},
    customer: {table: "customers", fields: {customer_id: "cid", customer: "name", contact: "contact", status: "status"}},
    project: {table: "projects", fields: {project_id: "pid", project: "name", customer_id: "owner", unit_id: "unitId", unit: "unit", status: "status", note: "note"}},
    unit: {table: "units", fields: {unit_id: "uid", unit: "name"}},
    pricing: {table: "prices", itemId: "TJF-400", itemName: "产品开发-开发服务", fields: {project: "S.项目ID", item_id: "S.计费项ID", item: "S.计费项", unit: "S.计费子项", price: "S.单价"}},
  };
  const context = {window, document, fetch, URLSearchParams, location: {hash: ""}, __DATA_JSON__: {cards}, setTimeout(fn) { fn(); }, clearTimeout() {}};
  return runInNewContext(script.replace(/reloadAll\(\);\s*$/, "({reloadAll, route, location, openNewProject, openEditProject, openAddPricing, openEditPricing, confirm:()=>MODAL_OK(), createProject, saveProject, saveNewPrices, savePriceEdit, setProjectStatus, toggleStatusMenu, elements:document, ADD_PATH, EDIT_PATH, list:()=>({customers,projects,units,prices})})"), context);
}

test("Project list groups cards by customer and edits submit only changed fields", async () => {
  const writes = [];
  const db = {
    customers: [{id: "C1", cid: "C1", name: "客户甲", contact: "", status: ""}, {id: "C2", cid: "C2", name: "客户乙", contact: "", status: ""}],
    projects: [{id: "R1", pid: "P1", name: "项目甲", owner: "C1", unitId: "U1", unit: "TIMUS", status: "进行中", note: ""}],
    units: [{id: "U1", uid: "U1", name: "TIMUS"}], prices: []
  };
  const app = page(async (url, {body}) => {
    const {tableName, record} = JSON.parse(body);
    if (!url.includes("/page?")) writes.push({tableName, record});
    const rows = (db[tableName] || []).map(row => ({
      id: row.id, payloadFieldList: Object.entries(row).filter(([k]) => k !== "id").map(([name, value]) => ({name, value: Array.isArray(value) ? value : [{text: String(value), type: "text"}]})),
    }));
    return {ok: true, json: async () => ({rows})};
  });
  await app.reloadAll();
  const el = app.elements.getElementById;
  assert.match(el("projectGrid").innerHTML, /项目甲/);
  assert.match(el("projectGrid").innerHTML, /P1.*客户甲/);
  assert.match(el("projectGrid").innerHTML, /data-act="edit-project"/);
  app.openEditProject("P1");
  el("editProjName").value = "项目甲";
  el("editProjCustomer").value = "C1";
  el("editProjUnit").value = "U1";
  el("editProjStatus").value = "已结束";
  await app.saveProject("P1");
  assert.deepEqual(writes[0].record.payloadFieldList, [{name: "status", value: "已结束"}]);
  assert.equal(writes[0].record.id, "R1");
  assert.equal(writes[0].tableName, "projects");
});

test("Creating a project validates links, reloads the project ID and opens details", async () => {
  const db = {customers: [{id: "C1", cid: "C1", name: "客户甲"}], units: [{id: "U1", uid: "U1", name: "TIMUS"}], projects: [], prices: [{id: "PR1", "S.项目ID": "P1", "S.计费项ID": "TJF-400", "S.计费项": "产品开发-开发服务", "S.计费子项": "设计", "S.单价": 100}]};
  let adds = 0;
  const app = page(async (url, {body}) => {
    const {tableName, record} = JSON.parse(body);
    if (url.endsWith("/add") && tableName === "projects") {
      adds++;
      db.projects.push({id: "R1", pid: "P1", name: record.payloadFieldList[1].value[0].text, owner: record.payloadFieldList[0].value[0].text, unitId: "U1", unit: "TIMUS", status: "进行中", note: ""});
      return {ok: true, json: async () => ({rows: []})};
    }
    const rows = (db[tableName] || []).map(row => ({id: row.id || "x", payloadFieldList: Object.entries(row).filter(([k]) => k !== "id").map(([name, value]) => ({name, value}))}));
    return {ok: true, json: async () => ({rows})};
  });
  await app.reloadAll();
  const el = app.elements.getElementById;
  app.openNewProject();
  el("newProjName").value = "新项目";
  el("newProjCustomer").value = "C1";
  el("newProjUnit").value = "U1";
  el("newProjStatus").value = "进行中";
  await app.createProject();
  assert.equal(adds, 1);
  assert.match(el("modalRoot").innerHTML, /定价标准|P1/);
  el("modalRoot").querySelector = () => null;
  await app.confirm();
  assert.equal(adds, 1);
});

test("Project details add and edit multiple pricing rows, submitting only allowed fields", async () => {
  const writes = [];
  let pricing = [{id: "PR1", "S.项目ID": "P1", "S.计费项ID": "TJF-400", "S.计费项": "产品开发-开发服务", "S.计费子项": "设计", "S.单价": 100}];
  const app = page(async (url, {body}) => {
    const {tableName, record} = JSON.parse(body);
    if (!url.includes("/page?")) writes.push({tableName, record});
    if (url.endsWith("/add")) pricing.push({...Object.fromEntries(record.payloadFieldList.map(f => [f.name, f.value]))});
    if (url.endsWith("/edit")) {
      const row = pricing.find(x => x.id === "PR1");
      for (const f of record.payloadFieldList) row[f.name] = f.value;
    }
    if (tableName === "projects") return {ok: true, json: async () => ({rows: [{id: "R1", payloadFieldList: [{name: "pid", value: "P1"}, {name: "name", value: "项目甲"}, {name: "owner", value: "C1"}, {name: "unitId", value: "U1"}, {name: "unit", value: "TIMUS"}, {name: "status", value: "进行中"}]}]})};
    if (tableName === "customers") return {ok: true, json: async () => ({rows: [{id: "C1", payloadFieldList: [{name: "cid", value: "C1"}, {name: "name", value: "客户甲"}]}]})};
    if (tableName === "units") return {ok: true, json: async () => ({rows: [{id: "U1", payloadFieldList: [{name: "uid", value: "U1"}, {name: "name", value: "TIMUS"}]}]})};
    return {ok: true, json: async () => ({rows: pricing.map(row => ({id: row.id, payloadFieldList: Object.entries(row).filter(([k]) => k !== "id").map(([name, value]) => ({name, value}))}))})};
  });
  await app.reloadAll();
  app.location.hash = "#project=P1";
  app.route();
  const el = app.elements.getElementById;
  assert.match(el("pricingList").innerHTML, /设计.*100/);
  app.openEditPricing("PR1");
  el("editPriceUnit").value = "设计";
  el("editPriceValue").value = "120";
  await app.savePriceEdit("PR1", "设计", "100");
  assert.deepEqual(writes[0], {tableName: "prices", record: {id: "PR1", payloadFieldList: [{name: "S.单价", value: 120}]}});
  const inputs = [
    {value: "开发", removeAttribute(){}, setAttribute(){}, focus(){}},
    {value: "300", removeAttribute(){}, setAttribute(){}, focus(){}},
  ];
  const rows = [{dataset: {}, querySelectorAll: () => inputs}];
  el("priceRows").children = rows;
  await app.saveNewPrices("P1");
  assert.deepEqual(writes[1].record.payloadFieldList.map(f => [f.name, typeof f.value === "number" ? f.value : f.value[0].text]), [
    ["S.计费项ID", "TJF-400"], ["S.计费项", "产品开发-开发服务"], ["S.项目ID", "P1"], ["S.计费子项", "开发"], ["S.单价", 300],
  ]);
});



test("Project status filter combines with keyword search", () => {
  const source = readFileSync(__dirname + "/../skills/manage-project/assets/app.js", "utf8");
  assert.match(source, /projectStatusFilters\.addEventListener\("click"/);
  assert.match(source, /selectedProjectStatus \|\| p\.status === selectedProjectStatus/);
  assert.match(source, /p\.status === selectedProjectStatus/);
  const tpl = readFileSync(__dirname + "/../skills/manage-project/assets/index.html.tpl", "utf8");
  for (const label of ["All", "Not started", "In progress", "Closed"]) assert.match(tpl, new RegExp(`data-status="[^"]*"[^>]*>${label}`));
});

test("Card status labels can be switched and submit only the status field", async () => {
  const writes = [];
  let status = "已结束";
  const app = page(async (url, {body}) => {
    const {tableName, record} = JSON.parse(body);
    if (!url.includes("/page?")) {
      writes.push({tableName, record});
      status = record.payloadFieldList[0].value;
    }
    if (tableName === "projects") return {ok: true, json: async () => ({rows: [{id: "R1", payloadFieldList: [{name: "pid", value: "P1"}, {name: "name", value: "项目甲"}, {name: "owner", value: "C1"}, {name: "unitId", value: "U1"}, {name: "unit", value: "TIMUS"}, {name: "status", value: status}]}]})};
    if (tableName === "customers") return {ok: true, json: async () => ({rows: [{id: "C1", payloadFieldList: [{name: "cid", value: "C1"}, {name: "name", value: "客户甲"}]}]})};
    if (tableName === "units") return {ok: true, json: async () => ({rows: [{id: "U1", payloadFieldList: [{name: "uid", value: "U1"}, {name: "name", value: "TIMUS"}]}]})};
    return {ok: true, json: async () => ({rows: []})};
  });
  await app.reloadAll();
  const el = app.elements.getElementById;
  assert.match(el("projectGrid").innerHTML, /data-act="toggle-status"[^>]*aria-expanded="false"/);
  assert.match(el("projectGrid").innerHTML, /data-act="set-status"[^>]*data-status="进行中"/);
  assert.match(el("projectGrid").innerHTML, /project-status-menu" hidden/);
  const btn = {dataset: {pid: "P1", status: "进行中"}, disabled: false};
  await app.setProjectStatus("P1", "进行中");
  assert.deepEqual(writes[0], {tableName: "projects", record: {id: "R1", payloadFieldList: [{name: "status", value: "进行中"}]}});
});
