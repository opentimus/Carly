// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
// Only mock the DOM APIs the board uses; no platform connection.
const window = {__TIMUS_LOCAL__: true};
const elements = {};
const document = {getElementById(id){ return elements[id] ??= element(); },
                  createElement(){ return element(); }};
function setTimeout(){}
// BOARD_SCRIPT
function element(){
  const el = {classList: {toggle(){}, remove(){}, add(){}}, querySelector(){ return null; },
              children: [], style: {}, dataset: {}, options: [], innerHTML: "",
              appendChild(c){ el.children.push(c); }, setAttribute(){}, addEventListener(){}, focus(){}};
  /* Matches the real DOM: setting textContent to empty clears child nodes */
  Object.defineProperty(el, "textContent", {
    get(){ return el._text || ""; },
    set(v){ el._text = v; if(v === "") el.children.length = 0; }
  });
  return el;
}
function checkBoard(){
  const assert = require("node:assert/strict");
  const row = (id, project, status) => ({
    id, payloadFieldList: [
      {name: F.project, value: project}, {name: F.status, value: status},
      {name: F.bug_id, value: id}, {name: F.bug, value: "<标题>"}
    ]
  });
  showDefects([row("2","甲","待启动"), row("1","甲","待启动"),
               row("3","乙","处理中"), row("4","甲","其他")]);
  currentProject = "甲";
  render();
  assert.match(board.innerHTML, /3 defects/);
  assert.match(board.innerHTML, /#1.*#2/);
  assert.match(board.innerHTML, /&lt;标题&gt;/);
  assert.doesNotMatch(board.innerHTML, /#3/);
  assert.match($("unknownCells").innerHTML, /#4/);
  return assert;
}
(async () => {
  const assert = checkBoard();
  const rec = records.get("1");
  apiPost = async () => { throw Error("offline"); };
  await flushStatus(rec, "处理中");
  assert.equal(rec.status, "待启动");
  assert.equal(busy.size, 0);
  const writes = [];
  apiPost = async (path, payload) => {
    if (path.startsWith(PAGE_PATH)) return {rows: []};
    writes.push({path, ...payload});
    return {id: "test-only"};
  };
  await flushStatus(rec, "处理中");
  assert.equal(rec.status, "处理中");
  assert.equal(tx.get(rec.id).cls, "ok");
  assert.deepEqual(writes[0], {
    path: EDIT_PATH, appName: "SPMP", tableName: "sys.defect",
    record: {id: "1", payloadFieldList: [{name: "sys.defect.status", value: "处理中"}]}
  });
  const task = parseTask({id: "t1", payloadFieldList: [
    {name: "sys.task.task_id", value: "T01"}, {name: "sys.task.task", value: [{text: "检查"}]},
    {name: "sys.task.project", value: [{text: "甲"}]},
    {name: "sys.task.assignee", value: [{id: "u-bar", name: "Barry"}]}
  ]});
  assert.deepEqual(task, {id: "T01", name: "检查", project: "甲", ownerId: "u-bar", ownerName: "Barry"});
  tasks = [task, {id:"T02", project:"乙"}, {id:"T03", project:""}];
  /* A defect without its own assignee inherits the owner of the task it belongs to */
  showDefects([{id: "9", payloadFieldList: [
    {name: F.project, value: "甲"}, {name: F.status, value: "待启动"},
    {name: F.task_id, value: [{text: "T01"}]}, {name: F.bug, value: "<标题>"}
  ]}]);
  assert.equal(records.get("9").assignee, "u-bar");
  assert.equal(records.get("9").assigneeName, "Barry");
  /* Create dialog: left list filters tasks by current project; clicking a task appends a row, and one round can span several tasks */
  currentProject = "甲";
  createTask = "";
  createRows = [];
  renderCreateTasks();
  assert.match($("createTaskList").innerHTML, /T01/);
  assert.doesNotMatch($("createTaskList").innerHTML, /T02|T03/);
  pickCreateTask("T01");
  assert.equal(createRows.length, 1);
  assert.equal(createRows[0].task, "T01");
  assert.equal($("createSummary").textContent, "1 tasks selected · 1 to create");
  createRows[0].level = "B+";
  createRows[0].bug = "按钮不可用";
  createRows[0].desc = "复现步骤";
  await createDefects();
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[1], {
    path: ADD_PATH, appName: "SPMP", tableName: "sys.defect",
    record: {payloadFieldList: [
      {name:"sys.defect.task_id", value:[{text:"T01", type:"text"}]},
      {name:"sys.defect.level", value:"B+"},
      {name:"sys.defect.bug", value:[{text:"按钮不可用", type:"text"}]},
      {name:"sys.defect.description", value:[{text:"复现步骤", type:"text"}]}
    ]}
  });
  /* Multi-select: each selected task adds a defect row on the right; clicking it again removes that row */
  currentProject = "";
  createRows = [];
  pickCreateTask("T01");
  pickCreateTask("T02");
  assert.equal(createRows.length, 2);
  assert.deepEqual(createRows.map(r => r.task), ["T01", "T02"]);
  assert.equal($("createSummary").textContent, "2 tasks selected · 2 to create");
  assert.equal($("btnSubmitCreate").textContent, "Create 2 items");
  pickCreateTask("T01");
  assert.equal(createRows.length, 1);
  assert.equal(createRows[0].task, "T02");
  pickCreateTask("T01");
  createRows[0] = {task:"T01", level:"B+", bug:"按钮不可用", desc:""};
  createRows[1] = {task:"T02", level:"A", bug:"列表错位", desc:""};
  await Promise.all([createDefects(), createDefects()]);
  assert.equal(writes.length, 4);
  assert.deepEqual(writes[2], {
    path: ADD_PATH, appName: "SPMP", tableName: "sys.defect",
    record: {payloadFieldList: [
      {name:"sys.defect.task_id", value:[{text:"T01", type:"text"}]},
      {name:"sys.defect.level", value:"B+"},
      {name:"sys.defect.bug", value:[{text:"按钮不可用", type:"text"}]}
    ]}
  });
  assert.deepEqual(writes[3], {
    path: ADD_PATH, appName: "SPMP", tableName: "sys.defect",
    record: {payloadFieldList: [
      {name:"sys.defect.task_id", value:[{text:"T02", type:"text"}]},
      {name:"sys.defect.level", value:"A"},
      {name:"sys.defect.bug", value:[{text:"列表错位", type:"text"}]}
    ]}
  });
  /* Project card home: signed project IDs in reverse order + defect stats + hash routing */
  const seedRow = (id, project, status) => ({id, payloadFieldList: [
    {name: F.project, value: project}, {name: F.status, value: status},
    {name: F.bug_id, value: id}, {name: F.bug, value: "<标题>"}]});
  showDefects([seedRow("2","甲","待启动"), seedRow("1","甲","待启动"),
               seedRow("3","乙","处理中"), seedRow("4","甲","其他")]);
  contractProjects = [
    {id:"TPJ-2", name:"乙", unit:"交付一", status:"进行中"},
    {id:"TPJ-10", name:"甲", unit:"", status:"待启动"}
  ];
  tasks = [{id:"T01", name:"检查", project:"乙"}];
  renderCards();
  const cards = $("projectCards").children;
  assert.deepEqual(cards.map(c => c.dataset.pid), ["TPJ-10", "TPJ-2"]);
  location = {hash:"#project=TPJ-10", pathname:"/", search:""};
  history = {replaceState(){}};
  route();
  assert.equal($("pageTitle").textContent, "甲");
  assert.equal(currentProject, "甲");
  location.hash = "";
  route();
  assert.equal($("pageTitle").textContent, "Quality management");
  assert.equal($("projectCards").children.length, 2);

  /* Task name parsing on the create page: join the last two segments as "step item: version"; pad on the left when segments are missing */
  const vm6 = parseTaskName("论坛模块开发-APP端-论坛模块-擂台-商品详情卡（正面）-初始化版本开发");
  assert.deepEqual([vm6.need, vm6.sub, vm6.module, vm6.struct, vm6.item, vm6.version],
                   ["论坛模块开发", "APP端", "论坛模块", "擂台", "商品详情卡（正面）", "初始化版本开发"]);
  assert.equal(taskTitle(vm6), "商品详情卡（正面）");
  assert.equal(taskTitle(parseTaskName("需求A-分包A-模块A-结构A-版本A")), "结构A");
  assert.equal(taskTitle(parseTaskName("擂台Demo演示")), "擂台Demo演示");

  /* All tasks listed in four-level groups; checking adds a row, clicking again removes the last one; search splits on spaces */
  tasks = [
    {id:"T01", name:"需求A-分包A-模块A-结构A-细项A-版本A", project:"甲"},
    {id:"T02", name:"需求A-分包A-模块B-结构B-细项B-版本B", project:"甲"},
    {id:"T03", name:"需求B-分包B-模块C-结构C-细项C-版本C", project:"甲"}
  ];
  currentProject = "甲";
  createRows = [];
  resetCreateFilters();
  renderCreateTasks();
  const tree = $("createTaskList").innerHTML;
  assert.match(tree, /需求A/);
  assert.match(tree, /需求B/);
  assert.match(tree, /task-title">细项A</);
  assert.match(tree, /class="task-item"[^>]*data-tid="T01"/);
  assert.equal($("createTaskCount").textContent, "3 tasks · selected 0");
  pickCreateTask("T01");
  assert.equal(createRows.length, 1);
  assert.match($("createTaskList").innerHTML, /class="task-item selected"[^>]*data-tid="T01"/);
  assert.equal($("createSummary").textContent, "1 tasks selected · 1 to create");
  assert.equal($("btnSubmitCreate").textContent, "Create");
  pickCreateTask("T01");
  assert.equal(createRows.length, 0);
  createQuery = "模块B 结构B";
  renderCreateTasks();
  assert.match($("createTaskList").innerHTML, /T02/);
  assert.doesNotMatch($("createTaskList").innerHTML, /T01|T03/);
  createQuery = "";
  renderCreateTasks();
  assert.equal($("createTaskCount").textContent, "3 tasks · selected 0");
})().catch(err => {console.error(err); process.exitCode = 1;});
