// 只模拟看板使用的 DOM 接口，不连接平台。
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
  /* 与真实 DOM 一致：textContent 置空即清空子节点 */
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
  assert.match(board.innerHTML, /3 个缺陷/);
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
    {name: "sys.task.project", value: [{text: "甲"}]}
  ]});
  assert.deepEqual(task, {id: "T01", name: "检查", project: "甲"});
  tasks = [task, {id:"T02", project:"乙"}, {id:"T03", project:""}];
  /* 创建弹框：左侧任务按当前项目过滤；点任务即追加一行，一轮可跨多条任务 */
  currentProject = "甲";
  createTask = "";
  createRows = [];
  renderCreateTasks();
  assert.match($("createTaskList").innerHTML, /T01/);
  assert.doesNotMatch($("createTaskList").innerHTML, /T02|T03/);
  pickCreateTask("T01");
  assert.equal(createRows.length, 1);
  assert.equal(createRows[0].task, "T01");
  assert.equal($("createSummary").textContent, "已选 1 个任务 · 待创建 1 条");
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
  /* 多选：每选一个任务右侧多一条缺陷，再次点击该任务撤掉它那一行 */
  currentProject = "";
  createRows = [];
  pickCreateTask("T01");
  pickCreateTask("T02");
  assert.equal(createRows.length, 2);
  assert.deepEqual(createRows.map(r => r.task), ["T01", "T02"]);
  assert.equal($("createSummary").textContent, "已选 2 个任务 · 待创建 2 条");
  assert.equal($("btnSubmitCreate").textContent, "创建 2 条");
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
  /* 项目卡片首页：签约项目编号倒序 + 缺陷统计 + hash 路由 */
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
  assert.equal($("badgeProjects").textContent, "2");
  assert.equal($("badgeDefects").textContent, "4");
  assert.equal($("badgeOpen").textContent, "4");
  const cards = $("projectCards").children;
  assert.deepEqual(cards.map(c => c.dataset.pid), ["TPJ-10", "TPJ-2"]);
  location = {hash:"#project=TPJ-10", pathname:"/", search:""};
  history = {replaceState(){}};
  route();
  assert.equal($("pageTitle").textContent, "甲");
  assert.equal(currentProject, "甲");
  location.hash = "";
  route();
  assert.equal($("pageTitle").textContent, "质量管理");
  assert.equal($("projectCards").children.length, 2);

  /* 创建页任务名解析：末两段拼「工序细项：版本」，缺段时右对齐补位 */
  const vm6 = parseTaskName("论坛模块开发-APP端-论坛模块-擂台-商品详情卡（正面）-初始化版本开发");
  assert.deepEqual([vm6.need, vm6.sub, vm6.module, vm6.struct, vm6.item, vm6.version],
                   ["论坛模块开发", "APP端", "论坛模块", "擂台", "商品详情卡（正面）", "初始化版本开发"]);
  assert.equal(taskTitle(vm6), "商品详情卡（正面）");
  assert.equal(taskTitle(parseTaskName("需求A-分包A-模块A-结构A-版本A")), "结构A");
  assert.equal(taskTitle(parseTaskName("擂台Demo演示")), "擂台Demo演示");

  /* 全部任务按四级分组列出；勾选即加一行，再点撤掉最后一条；搜索按空格分词 */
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
  assert.equal($("createTaskCount").textContent, "3 个任务 · 已选 0");
  pickCreateTask("T01");
  assert.equal(createRows.length, 1);
  assert.match($("createTaskList").innerHTML, /class="task-item selected"[^>]*data-tid="T01"/);
  assert.equal($("createSummary").textContent, "已选 1 个任务 · 待创建 1 条");
  assert.equal($("btnSubmitCreate").textContent, "创建");
  pickCreateTask("T01");
  assert.equal(createRows.length, 0);
  createQuery = "模块B 结构B";
  renderCreateTasks();
  assert.match($("createTaskList").innerHTML, /T02/);
  assert.doesNotMatch($("createTaskList").innerHTML, /T01|T03/);
  createQuery = "";
  renderCreateTasks();
  assert.equal($("createTaskCount").textContent, "3 个任务 · 已选 0");
})().catch(err => {console.error(err); process.exitCode = 1;});
