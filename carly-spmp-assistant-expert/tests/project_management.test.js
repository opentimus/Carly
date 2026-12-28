// node --test tests/project_management.test.js
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {runInNewContext} = require("node:vm");
const template = readFileSync(__dirname + "/../skills/manage-project/assets/app.js", "utf8");
const api = readFileSync(__dirname + "/../skills/timus-app-data/assets/api.js", "utf8");
const script = template.replace("__API_JS__", api);

function page(fetch, local = true, statuses = ["进行中", "已结束"]) {
  const elements = {};
  const document = {
    body: {style: {}},
    addEventListener() {},
    querySelectorAll() { return []; },
    getElementById(id) {
      return elements[id] ??= {
        classList: {toggle() {}, add() {}, remove() {}, contains() { return false; }},
        setAttribute() {}, focus() {},
        dataset: {}, value: "", innerHTML: "", textContent: "",
        querySelector() { return null; }, querySelectorAll() { return []; },
        addEventListener(type, fn) { this.listeners ??= {}; this.listeners[type] = fn; },
      };
    },
  };
  const window = {addEventListener() {}, __TIMUS_LOCAL__: local};
  const cards = {
    app_name: "SPMP", page_size: 100, projectPage: true,
    statuses: {project: statuses}, defaults: {project_status: statuses[0]},
    customer: {table: "customers", fields: {customer_id: "cid", customer: "name", contact: "contact", status: "status"}},
    project: {table: "projects", fields: {project_id: "pid", project: "name", customer_id: "owner", unit_id: "unitId", unit: "unit", status: "status", note: "note"}},
    unit: {table: "units", fields: {unit_id: "uid", unit: "name"}},
    pricing: {table: "prices", itemId: "TJF-400", itemName: "产品开发-开发服务", fields: {id: "S.定价ID", project: "S.项目ID", item_id: "S.计费项ID", item: "S.计费项", unit: "S.计费子项", price: "S.单价"}},
    ledger: {table: "ledger", fields: {pricing: "S.定价ID", kind: "S.收支类型", qty: "S.数量", deadline: "S.截止日"}},
  };
  const context = {window, document, fetch, URLSearchParams, location: {hash: ""}, __DATA_JSON__: {cards}, setTimeout(fn) { fn(); }, clearTimeout() {}};
  return runInNewContext(script.replace(/reloadAll\(\);\s*$/, "({reloadAll, route, location, openNewProject, openEditProject, openAddPricing, openEditPricing, confirm:()=>MODAL_OK(), createProject, saveProject, saveNewPrices, savePriceEdit, setProjectStatus, signProject, toggleLane, nextSignStep, prevSignStep, toggleStatusMenu, elements:document, ADD_PATH, EDIT_PATH, list:()=>({customers,projects,units,prices})})"), context);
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
  await app.createProject();
  assert.equal(adds, 1);
  assert.equal(el("modalRoot").innerHTML, "");
  assert.equal(app.location.href, "/go?route=requirement&project=P1");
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



test("Project cards are grouped into status swimlanes and dragging updates status", async () => {
  const writes = [];
  let status = "进行中";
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
  const grid = el("projectGrid").innerHTML;
  assert.match(grid, /proj-lane/);
  assert.match(grid, /data-lane-status="进行中"[^>]*>[\s\S]*项目甲/);
  assert.doesNotMatch(grid, /project-status-menu|data-act="set-status"|data-act="toggle-status"/);
  assert.match(grid, /data-pid="P1"[^>]*draggable="true"/);
  const source = readFileSync(__dirname + "/../skills/manage-project/assets/app.js", "utf8");
  assert.match(source, /addEventListener\("dragstart"/);
  assert.match(source, /addEventListener\("drop"/);
  await app.setProjectStatus("P1", "已结束");
  assert.deepEqual(writes[0], {tableName: "projects", record: {id: "R1", payloadFieldList: [{name: "status", value: "已结束"}]}});
});

test("Moving a requirement project into the signed lane opens the signing wizard without changing status yet", async () => {
  const statuses = {P1: "需求中", P2: "已签约", P3: "已结项"};
  const writes = [];
  const app = page(async (url, {body}) => {
    const {tableName} = JSON.parse(body);
    if (!url.includes("/page?")) writes.push({tableName});
    if (tableName === "projects") return {ok: true, json: async () => ({rows: Object.entries(statuses).map(([pid, status]) => ({id: pid, payloadFieldList: [{name: "pid", value: pid}, {name: "name", value: "项目" + pid}, {name: "owner", value: "C1"}, {name: "unitId", value: "U1"}, {name: "unit", value: "TIMUS"}, {name: "status", value: status}]}))})};
    if (tableName === "customers") return {ok: true, json: async () => ({rows: [{id: "C1", payloadFieldList: [{name: "cid", value: "C1"}, {name: "name", value: "客户甲"}]}]})};
    if (tableName === "units") return {ok: true, json: async () => ({rows: [{id: "U1", payloadFieldList: [{name: "uid", value: "U1"}, {name: "name", value: "TIMUS"}]}]})};
    return {ok: true, json: async () => ({rows: []})};
  }, true, ["需求中", "已签约", "已结项"]);
  await app.reloadAll();
  const el = app.elements.getElementById;
  const grid = el("projectGrid").innerHTML;
  assert.doesNotMatch(grid, /data-act="sign-project"/);
  assert.match(grid, /data-act="edit-project" data-pid="P1"/);
  app.signProject("P2");
  assert.equal(app.location.hash, "");
  await app.setProjectStatus("P1", "已签约");
  assert.equal(writes.length, 0);
  assert.equal(app.location.hash, "#sign=P1");
  app.route();
  const view = el("viewSign").innerHTML;
  assert.match(view, /Pricing standard/);
  assert.match(view, /Receivables/);
  assert.match(view, /Payables/);
  assert.match(view, /<span class="sign-step-no">1<\/span>/);
  assert.equal(el("modalRoot").innerHTML, "");
  assert.equal(el("pageTitle").textContent, "Project signing");
});

test("Lanes with more than three cards collapse and toggle to show all cards", async () => {
  const pids = ["P1", "P2", "P3", "P4", "P5"];
  const app = page(async (url, {body}) => {
    const {tableName} = JSON.parse(body);
    if (tableName === "projects") return {ok: true, json: async () => ({rows: pids.map(pid => ({id: "R" + pid, payloadFieldList: [{name: "pid", value: pid}, {name: "name", value: "项目" + pid}, {name: "owner", value: "C1"}, {name: "unitId", value: "U1"}, {name: "unit", value: "TIMUS"}, {name: "status", value: "已结项"}]}))})};
    if (tableName === "customers") return {ok: true, json: async () => ({rows: [{id: "C1", payloadFieldList: [{name: "cid", value: "C1"}, {name: "name", value: "客户甲"}]}]})};
    if (tableName === "units") return {ok: true, json: async () => ({rows: [{id: "U1", payloadFieldList: [{name: "uid", value: "U1"}, {name: "name", value: "TIMUS"}]}]})};
    return {ok: true, json: async () => ({rows: []})};
  }, true, ["需求中", "已签约", "已结项"]);
  await app.reloadAll();
  const el = app.elements.getElementById;
  assert.equal((el("projectGrid").innerHTML.match(/class="cust-card project-card"/g) || []).length, 3);
  assert.match(el("projectGrid").innerHTML, /data-act="toggle-lane" data-status="已结项"[^>]*aria-expanded="false"[\s\S]*Show more[\s\S]*\+2/);
  app.toggleLane("已结项");
  assert.equal((el("projectGrid").innerHTML.match(/class="cust-card project-card"/g) || []).length, 5);
  assert.match(el("projectGrid").innerHTML, /data-act="toggle-lane" data-status="已结项"[^>]*aria-expanded="true"[\s\S]*Show less/);
  app.toggleLane("已结项");
  assert.equal((el("projectGrid").innerHTML.match(/class="cust-card project-card"/g) || []).length, 3);
});

test("Signing a requirement project saves pricing, ledger items and marks it signed", async () => {
  const writes = [];
  const db = {
    projects: [{id: "R1", pid: "P1", name: "项目甲", owner: "C1", unitId: "U1", unit: "TIMUS", status: "需求中"}],
    prices: [], ledger: [],
  };
  const app = page(async (url, {body}) => {
    const {tableName, record} = JSON.parse(body);
    if (!url.includes("/page?")) {
      writes.push({tableName, record});
      const map = Object.fromEntries(record.payloadFieldList.map(f => [f.name, f.value]));
      if (tableName === "prices") db.prices.push({id: "PR" + (db.prices.length + 1), ...map, "S.定价ID": "TDJ-" + (db.prices.length + 1)});
      if (tableName === "ledger") db.ledger.push(map);
      if (tableName === "projects" && url.endsWith("/edit")) db.projects[0].status = map.status;
    }
    if (tableName === "projects") return {ok: true, json: async () => ({rows: db.projects.map(row => ({id: row.id, payloadFieldList: [{name: "pid", value: row.pid}, {name: "name", value: row.name}, {name: "owner", value: row.owner}, {name: "unitId", value: row.unitId}, {name: "unit", value: row.unit}, {name: "status", value: row.status}]}))})};
    if (tableName === "customers") return {ok: true, json: async () => ({rows: [{id: "C1", payloadFieldList: [{name: "cid", value: "C1"}, {name: "name", value: "客户甲"}]}]})};
    if (tableName === "units") return {ok: true, json: async () => ({rows: [{id: "U1", payloadFieldList: [{name: "uid", value: "U1"}, {name: "name", value: "TIMUS"}]}]})};
    if (tableName === "prices") return {ok: true, json: async () => ({rows: db.prices.map(row => ({id: row.id, payloadFieldList: Object.entries(row).filter(([k]) => k !== "id").map(([name, value]) => ({name, value}))}))})};
    return {ok: true, json: async () => ({rows: []})};
  }, true, ["需求中", "已签约", "已结项"]);
  await app.reloadAll();
  const el = app.elements.getElementById;
  app.signProject("P1");
  app.route();
  assert.equal(writes.length, 0);
  const priceRow = {querySelector: sel => sel.includes("price") ? {value: "100", focus(){}} : sel.includes("unit") ? {value: "开发", focus(){}} : null};
  el("signPriceRows").children = [priceRow];
  await app.nextSignStep();
  assert.match(el("viewSign").innerHTML, /Receivables/);
  const ledgerRow = {querySelector: sel => sel.includes("ledger-unit") ? {value: "开发", focus(){}} : sel.includes("ledger-qty") ? {value: "2", focus(){}} : sel.includes("ledger-due") ? {value: "2026-12-31", focus(){}} : null};
  el("signLedgerRows").children = [ledgerRow];
  await app.nextSignStep();
  assert.match(el("viewSign").innerHTML, /Payables/);
  el("signLedgerRows").children = [];
  await app.nextSignStep();
  assert.deepEqual(writes.map(w => w.tableName), ["prices", "ledger", "projects"]);
  const pricePayload = Object.fromEntries(writes[0].record.payloadFieldList.map(f => [f.name, f.value]));
  assert.equal(pricePayload["S.项目ID"][0].text, "P1");
  assert.equal(pricePayload["S.计费子项"][0].text, "开发");
  assert.equal(pricePayload["S.单价"], 100);
  const ledgerPayload = Object.fromEntries(writes[1].record.payloadFieldList.map(f => [f.name, f.value]));
  assert.equal(ledgerPayload["S.定价ID"][0].text, "TDJ-1");
  assert.equal(ledgerPayload["S.收支类型"], "应收");
  assert.equal(ledgerPayload["S.数量"], 2);
  assert.equal(ledgerPayload["S.截止日"], "2026-12-31 00:00:00");
  assert.deepEqual(writes[2].record, {id: "R1", payloadFieldList: [{name: "status", value: "已签约"}]});
  assert.match(el("viewSign").innerHTML, /Signing complete/);
});
