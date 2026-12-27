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
    path: EDIT_PATH, appName: "SPMP", tableName: "缺陷问题",
    record: {id: "1", payloadFieldList: [{name: "S.状态", value: "处理中"}]}
  });
  const task = parseTask({id: "t1", payloadFieldList: [
    {name: "S.任务ID", value: "T01"}, {name: "S.任务", value: [{text: "检查"}]},
    {name: "S.项目", value: [{text: "甲"}]}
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
  addCreateRowFor("T01");
  assert.equal(createRows.length, 1);
  assert.equal(createRows[0].task, "T01");
  assert.equal($("createTaskTitle").textContent, "已添加 1 条缺陷");
  createRows[0].level = "B+";
  createRows[0].bug = "  ";
  createRows[0].desc = "复现步骤";
  await createDefects();
  assert.equal(writes.length, 1);
  /* 一轮内跨任务：T01 + T02 各一条，一次提交 */
  currentProject = "";
  createRows = [];
  addCreateRowFor("T01");
  addCreateRowFor("T02");
  createRows[0] = {task:"T01", level:"B+", bug:"按钮不可用", desc:"复现步骤"};
  createRows[1] = {task:"T02", level:"A", bug:"列表错位", desc:""};
  assert.equal($("createTaskTitle").textContent, "已添加 2 条缺陷");
  assert.equal($("btnSubmitCreate").textContent, "创建 2 条");
  await Promise.all([createDefects(), createDefects()]);
  assert.equal(writes.length, 3);
  assert.deepEqual(writes[1], {
    path: ADD_PATH, appName: "SPMP", tableName: "缺陷问题",
    record: {payloadFieldList: [
      {name:"S.任务ID", value:[{text:"T01", type:"text"}]},
      {name:"S.问题级别", value:"B+"},
      {name:"S.缺陷", value:[{text:"按钮不可用", type:"text"}]},
      {name:"S.描述", value:[{text:"复现步骤", type:"text"}]}
    ]}
  });
  assert.deepEqual(writes[2], {
    path: ADD_PATH, appName: "SPMP", tableName: "缺陷问题",
    record: {payloadFieldList: [
      {name:"S.任务ID", value:[{text:"T02", type:"text"}]},
      {name:"S.问题级别", value:"A"},
      {name:"S.缺陷", value:[{text:"列表错位", type:"text"}]}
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
})().catch(err => {console.error(err); process.exitCode = 1;});
