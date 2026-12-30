// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const assert = require('node:assert/strict');
const window = {__TIMUS_LOCAL__:true, addEventListener(){}, removeEventListener(){}};
const location = {hash:"", pathname:"/", search:"", href:""};
const history = {replaceState(){}};
function Option(name, id){return {name, id}}
const elements = {};
function element(){
  return {style:{setProperty(){}}, add(){}, classList:{add(){},remove(){},toggle(){}},
    addEventListener(type, fn){this[type] = fn}, querySelectorAll(){return []}, querySelector(){return null}};
}
const document = {documentElement:element(),addEventListener(){},querySelector(){return null},querySelectorAll(){return []},
  getElementById(id){return elements[id] ??= element()}};
const fetch = async () => { throw Error("offline"); };
// PAGE_SCRIPT
assert.equal(CONF.app, "SPMP");
assert.equal(CRED_MISSING, false);
if (CONF.taskTable) {
  const row={id:"1",任务:"T",任务状态:"产品",估点:2,角色:"后端研发",start:"2026-01-01 00:00:00"};
  rows=[{...row,负责人:"同名",负责人ID:"u1"},{...row,id:"2",负责人:"同名",负责人ID:"u2",角色:"产品"}];
  assert.equal(groupMilestones().get(0),2);
  /* Two-level grouping in card view: group by role first, then split into assignee swimlanes */
  const gs=buildGroups().groups;
  assert.deepEqual(gs.map(g=>g.role),["产品","后端研发"]);
  assert.equal(gs[0].lanes.length,1);
  assert.equal(gs[0].lanes[0].name,"同名");
  assert.equal(gs[0].count,1);
  markClean(row);
  assert.deepEqual(changedFields(row), []);
  row.任务状态="设计";
  row.start="2026-01-02 00:00:00";
  assert.deepEqual(changedFields(row), [
    {name:"sys.task.status",value:"设计"},{name:"sys.task.created",value:new Date(2026,0,2).getTime()}]);
  row.start="";
  assert.deepEqual(changedFields(row), [{name:"sys.task.status",value:"设计"}]);
  assert.equal(fmtDay(dayOf(parseDay("2026-01-01"), 2)), "2026-01-02 00:00:00");
  assert.equal(planIssued({状态:"已下发"}), true);
  assert.equal(planIssued({状态:"未下发"}), false);
  assert.equal(planIssued({状态:""}), false);
  assert.deepEqual(planIssuePayload(), [{name:"sys.plan.status",value:"已下发"}]);
  /* Batch plan import: header detection and validation keep the role field */
  assert.equal(batchHeaderMap(["里程碑","任务","角色","估点","开始","结束"]).角色, 2);
  assert.deepEqual(
    batchValidate([{里程碑:"M",任务:"T",角色:" 开发 ",估点:"2",第几天开始:"1",第几天结束:"2"}]),
    [{里程碑:"M",任务:"T",角色:"开发",估点:2,第几天开始:1,第几天结束:2,why:[]}]);
  currentProject="T";
  rows=[];
  allPlans=[
    {id:"p1",project_id:"T",里程碑:"M",任务:"待导入",状态:"未下发"},
    {id:"p2",project_id:"T",里程碑:"M",任务:"已导入",状态:"已下发"},
    {id:"p3",project_id:"T",里程碑:"M",任务:"历史空状态",状态:""}
  ];
  assert.deepEqual(pendingPlanItems().map(it=>it.p.id), ["p1","p3"]);
  allPlans[1].状态="未下发";
  assert.deepEqual(pendingPlanItems().map(it=>it.p.id), ["p1","p2","p3"]);
  /* Import plan auto-assigns the assignee: first match by role + delivery unit ID (falls back to unit name when the member has no unit ID) */
  const members=[
    {userId:"u1",name:"甲",unitId:"TJF-001",unit:"TIMUS",role:"后端研发"},
    {userId:"u2",name:"乙",unitId:"TJF-001",unit:"TIMUS",role:"后端研发"},
    {userId:"u3",name:"丙",unitId:"TJF-002",unit:"OTHER",role:"后端研发"},
    {userId:"u4",name:"丁",unitId:"",unit:"TIMUS",role:"前端"}
  ];
  assert.equal(pickMember(members,"后端研发","TJF-001","TIMUS").userId,"u1");
  assert.equal(pickMember(members,"前端","TJF-001","TIMUS").userId,"u4");
  assert.equal(pickMember(members,"","TJF-002","OTHER").userId,"u3");
  assert.equal(pickMember(members,"不存在","TJF-001","TIMUS"),null);
  assert.equal(pickMember([],"后端研发","TJF-001","TIMUS"),null);
  assert.equal(pickMember([{userId:"u5",unitId:"TJF-001",role:""}],"","TJF-001","TIMUS").userId,"u5");
  /* Card defect badge: linked by task ID, excluding accepted items; clicking cycles through three statuses */
  DATA.projects=[{id:"T",name:"项目T"}];
  currentProject="T";
  DATA.bugs=[
    {id:"b1",task_id:"TSK-1",project:"项目T",level:"S",title:"缺陷一",status:"待启动"},
    {id:"b2",task_id:"TSK-1",project:"项目T",level:"A",title:"缺陷二",status:"已完成"},
    {id:"b3",task_id:"TSK-1",project:"项目T",level:"B",title:"缺陷三",status:"已验收"},
    {id:"b4",task_id:"TSK-2",project:"项目T",level:"B",title:"别的任务",status:"待启动"},
    {id:"b5",task_id:"TSK-1",project:"别的项目",level:"B",title:"别的项目缺陷",status:"待启动"}
  ];
  assert.equal(bugsOfTask("TSK-1").length,3);
  assert.equal(nextBugStatus("待启动"),"处理中");
  assert.equal(nextBugStatus("处理中"),"已完成");
  assert.equal(nextBugStatus("已完成"),"待启动");
  assert.equal(nextBugStatus("已验收"),"待启动");
  /* Card status pill: click switches to "updating" immediately and cycles through the status options */
  assert.equal(nextStatus("产品"),"设计");
  assert.equal(nextStatus("设计"),"开发");
  assert.equal(nextStatus("开发"),"测试");
  assert.equal(nextStatus("测试"),"上线");
  assert.equal(nextStatus("上线"),"产品");
  assert.equal(nextStatus(""),"设计");
  assert.equal(statusClass("更新中"),"st-updating");
  assert.equal(statusClass("产品"),"st-prod");
  assert.equal(statusClass("设计"),"st-design");
  assert.equal(statusClass("开发"),"st-dev");
  assert.equal(statusClass("测试"),"st-test");
  assert.equal(statusClass("上线"),"st-done");
  /* Card view: seed with the organization member list, including members without tasks; tasks join the swimlane matching role + assignee */
  membersCache=[
    {userId:"u1",name:"甲",avatar:"",role:"产品"},
    {userId:"u2",name:"乙",avatar:"",role:"后端研发"},
    {userId:"u3",name:"丙",avatar:"",role:"后端研发"},
    {userId:"u1",name:"甲",avatar:"",role:"项目"}
  ];
  rows=[
    {id:"t1",任务:"T",任务状态:"产品",估点:2,角色:"产品",负责人:"甲",负责人ID:"u1"},
    {id:"t2",任务:"T2",任务状态:"设计",估点:1,角色:"后端研发",负责人:"乙",负责人ID:""}
  ];
  const mg=buildGroups().groups;
  assert.deepEqual(mg.map(g=>g.role),["产品","后端研发","项目"]);
  const prod=mg.find(g=>g.role==="产品");
  assert.equal(prod.lanes.length,1);
  assert.equal(prod.lanes[0].name,"甲");
  assert.equal(prod.lanes[0].count,1);
  const back=mg.find(g=>g.role==="后端研发");
  assert.equal(back.count,1);
  assert.equal(back.lanes.length,2);
  assert.equal(back.lanes[0].name,"乙");
  assert.equal(back.lanes[0].count,1);
  assert.equal(back.lanes[1].name,"丙");
  assert.equal(back.lanes[1].count,0);
  const proj=mg.find(g=>g.role==="项目");
  assert.equal(proj.count,0);
  assert.equal(proj.lanes.length,1);
  assert.equal(proj.lanes[0].name,"甲");
  membersCache=null;
  /* Row selection: single click, Shift range, Ctrl toggle, prune invalid IDs */
  rows=[{id:"r1"},{id:"r2"},{id:"r3"},{id:"r4"}];
  selectOnlyTask("r2");
  assert.deepEqual(Array.from(selectedTaskIds),["r2"]);
  assert.equal(taskSelAnchor,"r2");
  selectTaskRange(taskSelAnchor,"r4");
  assert.deepEqual(Array.from(selectedTaskIds),["r2","r3","r4"]);
  assert.equal(taskSelAnchor,"r2");
  toggleTaskSelection("r3");
  assert.deepEqual(Array.from(selectedTaskIds),["r2","r4"]);
  rows=rows.filter(r=>r.id!=="r4");
  syncTaskSelectionUi();
  assert.deepEqual(Array.from(selectedTaskIds),["r2"]);
  clearTaskSelection();
  assert.equal(selectedTaskIds.size,0);
} else {
  assert.equal(typeof projectSelect,"undefined");
  assert.equal(typeof refreshSave,"undefined");
  loadPlansFromData();
  assert.deepEqual(PLANS.B, []);
  const stats = statsFor("A");
  assert.equal(stats.planCount, 2);
  assert.equal(stats.milestoneCount, 2);
  assert.equal(stats.totalPoints, 3);
  assert.equal(stats.minDay, 1);
  assert.equal(stats.maxDay, 5);
  renderCards();
  const cards = document.getElementById("projectCards").innerHTML;
  assert.ok(cards.includes('data-pid="A"'));
  assert.ok(cards.includes('data-pid="B"'));
  assert.ok(cards.indexOf('data-pid="B"') < cards.indexOf('data-pid="A"'));
  assert.deepEqual(
    [{id:"TPJ-001"},{id:"TPJ-053"},{id:"TPJ-120"},{id:"TPJ-052"}].sort(compareProjectNoDesc).map(p => p.id),
    ["TPJ-120","TPJ-053","TPJ-052","TPJ-001"]);
  const bCard = cardHtml({id:"B", name:"项目B", unit:"U"});
  assert.ok(bCard.includes('<span class="pc-count"'), "card shows the plan count pill");
  assert.ok(bCard.includes(">0</span>"), "card shows 0 plans");
  assert.ok(bCard.includes("项目B"));
  assert.ok(!bCard.includes("milestones") && !bCard.includes("Planned days"), "card keeps only the plan count");
  currentProject = "A";
  rows = PLANS.A;
  const calls = [];
  apiPost = async (path, payload) => { calls.push({path, payload}); return {id:"rec-9"}; };
  renderAll = () => {};
  insertRow().then(() => {
    assert.equal(calls.length, 1);
    assert.ok(calls[0].path.endsWith("/add"));
    assert.equal(calls[0].payload.tableName, "sys.plan");
    const fields = calls[0].payload.record.payloadFieldList;
    assert.equal(fields[0].name, F.project_id);
    assert.equal(fields[0].value[0].text, "A");
    assert.equal(F.status, "sys.plan.status");
    assert.equal(F.priority, "sys.plan.note");
    assert.deepEqual(fieldValueFor("优先级", 3), [{text:"3",type:"text"}]);
    assert.deepEqual(fields.find(f => f.name === F.priority).value, [{text:"3",type:"text"}]);
    assert.equal(fields.find(f => f.name === F.status).value, "未下发");
    assert.equal(fieldNameFor("状态"), "sys.plan.status");
    assert.deepEqual(fieldValueFor("任务", "x"), [{text:"x",type:"text"}]);
    assert.equal(fields.find(f => f.name === F.day_start).value, 0);
    assert.equal(fields.find(f => f.name === F.day_end).value, 0);
    assert.equal(isUnscheduled(PLANS.A[2]), true);
  assert.equal(dayIndexAt(0, 0, 15), 1);
  assert.equal(dayIndexAt(14 * 28 + 5, 0, 15), 15);
  assert.equal(dayIndexAt(100 + 3 * 28 + 5, 100, 15), 4);
  assert.equal(dayIndexAt(999, 0, 15), 15);
  assert.equal(composeTask({客户需求:"R",专业分包:"L",系统模块:"B",模块结构:"S",工序细项:"F",描述:"D"}), "R-L-B-S-F-D");
  assert.equal(composeTask({客户需求:"R",专业分包:"",系统模块:"B",模块结构:"S",工序细项:"F",描述:"",feaId:"FEA-1"}), "R-B-S-F");
  assert.equal(composeTask({客户需求:"",专业分包:"",系统模块:"",模块结构:"",工序细项:"",描述:"",feaId:"FEA-1"}), "FEA-1");
  assert.deepEqual(
    taskView("论坛模块开发-APP端-论坛模块-我的-订单页-查看订单详情"),
    {title:"APP端: 订单页", tags:["论坛模块开发","论坛模块","我的"],
     tree:[["Customer requirement","论坛模块开发"],["Subcontract","APP端"],["System module","论坛模块"],["Module structure","我的"],["Process detail","订单页"],["Description","查看订单详情"]],
     raw:"论坛模块开发-APP端-论坛模块-我的-订单页-查看订单详情"});
  assert.equal(taskView("功能范围确认").title, "功能范围确认");
  assert.deepEqual(taskView("功能范围确认").tags, []);
  assert.equal(isIssuedFeature({key:"x",状态:"已下发"}), true);
  assert.equal(isIssuedFeature({key:"x",状态:"未下发"}), false);
  assert.deepEqual(
    sortImportFeatures([{key:"a",状态:"已下发"},{key:"b",状态:"未下发"},{key:"c",状态:"已下发"},{key:"d",状态:"未下发"}]).map(f => f.key),
    ["b","d","a","c"]);
    assert.equal(PLANS.A.length, 3);
    assert.equal(PLANS.A[2].id, "rec-9");
    assert.equal(PLANS.A[2]._base.优先级, 3);
    assert.equal(nextMilestoneName(), "新里程碑");
    calls.length = 0;
    return insertRow("M1").then(() => {
      assert.equal(calls.length, 1);
      const second = calls[0].payload.record.payloadFieldList;
      assert.equal(second.find(f => f.name === F.milestone).value[0].text, "M1");
      assert.equal(second.find(f => f.name === F.project_id).value[0].text, "A");
      assert.equal(second.find(f => f.name === F.day_start).value, 0);
      assert.equal(PLANS.A.length, 4);
      calls.length = 0;
      return deletePlanRows([planRowKey(PLANS.A[0])]).then(() => {
        assert.equal(calls.length, 1);
        assert.ok(calls[0].path.endsWith("/delete"));
        assert.deepEqual(calls[0].payload.record, {id: "r1"});
        assert.equal(PLANS.A.length, 3);
        /* Row selection: single click, Shift range, Ctrl toggle, prune invalid rows */
        const savedRows = rows;
        rows = [{id: "s1", _ord: 901}, {id: "s2", _ord: 902}, {id: "s3", _ord: 903}];
        selectOnlyPlanRow(planRowKey(rows[0]));
        assert.equal(selectedPlanKeys.size, 1);
        selectPlanRange(planSelAnchor, planRowKey(rows[2]));
        assert.equal(selectedPlanKeys.size, 3);
        togglePlanSelection(planRowKey(rows[1]));
        assert.equal(selectedPlanKeys.size, 2);
        clearPlanSelection();
        assert.equal(selectedPlanKeys.size, 0);
        rows = savedRows;
        const moved = PLANS.A[2];
        moveRowToGroup(2, "M2", PLANS.A[0], "before");
        assert.equal(PLANS.A[0], moved);
        assert.equal(moved.里程碑, "M2");
        assert.equal(moved.优先级, 1);
        assert.equal(PLANS.A[1].里程碑, "M2");
        assert.equal(PLANS.A[1].优先级, 2);
        assert.equal(PLANS.A[2].里程碑, "");
        assert.equal(PLANS.A[2].优先级, 3);
        const appended = PLANS.A[2];
        moveRowToGroup(2, "M2", null, "end");
        assert.equal(PLANS.A[2], appended);
        assert.equal(appended.里程碑, "M2");
        assert.equal(appended.优先级, 2);
        assert.deepEqual(PLANS.A.map(r => r.里程碑), ["M2", "M2", "M2"]);
        assert.deepEqual(PLANS.A.map(r => r.优先级), [1, 2, 2]);
        return new Promise(r => setTimeout(r, 30)).then(() => {
          const edits = calls.filter(c => c.path.endsWith("/edit")).map(c => c.payload.record);
          const movedEdits = edits.filter(r => r.id === "rec-9" &&
            r.payloadFieldList.some(f => f.name === "sys.plan.milestone"));
          assert.ok(movedEdits.length);
          assert.ok(movedEdits.some(r => {
            const field = r.payloadFieldList.find(f => f.name === F.priority);
            return field && field.value[0] && field.value[0].text === "2";
          }));
          const mkRow = (id, fields) => ({id, payloadFieldList: Object.entries(fields).map(([name, value]) => ({name, value}))});
          const mockImport = {
            "sys.need": [
              mkRow("rq1", {"sys.need.need_id":"REQ-1","sys.need.project_id":[{text:"A",type:"text"}],"sys.need.requirement":[{text:"需求一",type:"text"}]}),
              mkRow("rq2", {"sys.need.need_id":"REQ-2","sys.need.project_id":[{text:"B",type:"text"}],"sys.need.requirement":[{text:"别的项目",type:"text"}]})
            ],
            "sys.step": [
              mkRow("f1", {"sys.step.step_id":"FEA-1","sys.step.need_id":[{text:"REQ-1",type:"text"}],"sys.step.requirement":{value:[{text:"需求一"}]},"sys.step.structure_id":[{text:"STR-1",type:"text"}],"sys.step.step":[{text:"细项1",type:"text"}],"sys.step.description":[{text:"描述1",type:"text"}],"sys.step.points":2,"sys.step.status":"未下发"}),
              mkRow("f3", {"sys.step.step_id":"FEA-3","sys.step.need_id":[{text:"REQ-1",type:"text"}],"sys.step.requirement":{value:[{text:"需求一"}]},"sys.step.structure_id":[{text:"STR-1",type:"text"}],"sys.step.step":[{text:"细项3",type:"text"}],"sys.step.description":[{text:"描述3",type:"text"}],"sys.step.points":4,"sys.step.status":"已下发"}),
              mkRow("f2", {"sys.step.step_id":"FEA-2","sys.step.need_id":[{text:"REQ-2",type:"text"}],"sys.step.requirement":{value:[{text:"别的项目"}]},"sys.step.structure_id":[{text:"STR-1",type:"text"}],"sys.step.step":[{text:"细项2",type:"text"}],"sys.step.description":[{text:"描述2",type:"text"}],"sys.step.points":1,"sys.step.status":"未下发"})
            ],
            "sys.structure": [mkRow("st1", {"sys.structure.structure_id":"STR-1","sys.structure.module_id":[{text:"MOD-1",type:"text"}],"sys.structure.structure":[{text:"结构1",type:"text"}],"sys.structure.module":{value:[{text:"模块1"}]}})],
            "sys.module": [mkRow("md1", {"sys.module.module_id":"MOD-1","sys.module.subcontract_id":[{text:"SUB-1",type:"text"}],"sys.module.module":[{text:"模块1",type:"text"}],"sys.module.subcontract":{value:[{text:"分包1"}]}})],
            "sys.subcontract": [mkRow("sb1", {"sys.subcontract.subcontract_id":"SUB-1","sys.subcontract.subcontract":[{text:"分包1",type:"text"}],"sys.subcontract.role":[{text:"后端开发",type:"text"}]})]
          };
          readRows = async (app, table) => mockImport[table] || [];
          return fetchImportData("A").then(data => {
            assert.equal(data.requirements.length, 1);
            assert.equal(data.requirements[0].id, "REQ-1");
            assert.equal(data.requirements[0].name, "需求一");
            assert.equal(data.features.length, 2);
            const feat = data.features.find(f => f.key === "f1");
            const issued = data.features.find(f => f.key === "f3");
            assert.equal(issued.状态, "已下发");
            assert.equal(feat.状态, "未下发");
            assert.equal(feat.key, "f1");
            assert.equal(feat.客户需求, "需求一");
            assert.equal(feat.专业分包, "分包1");
            assert.equal(feat.角色, "后端开发");
            assert.equal(feat.系统模块, "模块1");
            assert.equal(feat.模块结构, "结构1");
            assert.equal(feat.任务, "需求一-分包1-模块1-结构1-细项1-描述1");
            postNewRow = async row => { row.id = "rec-imp"; row._base = snapshot(row); return {id:"rec-imp"}; };
            renderAll = () => {};
            setStatus = () => {};
            closeImport = () => {};
            importState = {
              step: 2, reqId: "REQ-1", requirements: data.requirements, features: data.features,
              selected: new Set(["f1"]), milestone: "M-IMP", loading: false, error: "",
              notice: "", noticeError: false, busy: false
            };
            return addSelected().then(() => {
              const created = PLANS.A.find(r => r.里程碑 === "M-IMP");
              assert.ok(created);
              assert.equal(created.角色, "后端开发");
            });
          });
        });
      });
    });
  }).catch(err => { console.error(err); process.exitCode = 1; });
}
