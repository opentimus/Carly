// node --test tests/customer_cards.test.js
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {runInNewContext} = require("node:vm");
const template = readFileSync(__dirname + "/../skills/timus-app-data/assets/customer/app.js", "utf8");
const api = readFileSync(__dirname + "/../skills/timus-app-data/assets/api.js", "utf8");
const script = template.replace("__API_JS__", api);

function page(fetch, local=false, channelPage=false){
  const elements = {};
  const document = {
    body:{style:{}},
    addEventListener(){}, querySelectorAll(){ return []; },
    getElementById(id){
      return elements[id] ??= {
        querySelector(){}, classList:{toggle(){}, add(){}, remove(){}}, dataset:{}, value:"",
        setAttribute(){}, focus(){},
        addEventListener(type,fn){ this[type]=fn; }, querySelectorAll(){ return []; }
      };
    }
  };
  const window = {addEventListener(){}, __TIMUS_LOCAL__:local, __TIMUS_CRED__:local ? null : {apiBase:"direct", relay:"relay", token:"mock"}};
  const cards = {
    channelPage, app_name:"SPMP", statuses:{project:["进行中","已结束"], customer:["正常","对接中","公海"]},
    customer:{table:"customers", fields:{customer:"name", customer_id:"id", channel_id:"link", status:"status"}},
    pricing:{table:"prices", itemId:"TJF-400", itemName:"产品开发-开发服务",
      fields:{project:"S.项目ID",item_id:"S.计费项ID",item:"S.计费项",unit:"S.计费子项",price:"S.单价"}},
    project:{table:"projects", fields:{project_id:"pid",project:"name", customer_id:"owner", status:"status", unit_id:"unitId"}},
    channel:{table:"channels", fields:{channel:"name", channel_id:"id"}},
    unit:{table:"units", fields:{unit:"name"}}
  };
  const context = {window, document, fetch, URLSearchParams, location:{hash:""}, __DATA_JSON__:{cards}, setTimeout(){}, clearTimeout(){}};
  return runInNewContext(script.replace(/reload\(\);\s*$/, "({reload, route, location, openEditCustomer, openNewCustomer, confirm:()=>MODAL_OK(), setCustomerStatus, addCustomer, saveChannel, currentChannel, openAddProject, saveStep1, openPricingStep, saveStep2, openLedgerStep, saveStepLedger, commitDraft, advancePrice, saveProject, elements:document, apiPost, ADD_PATH, PAGE_PATH})"), context);
}

test("Owned and unowned customers and single-table refresh", async () => {
  const calls = [];
  const db = {customers:[{name:"甲",id:"1"}], projects:[{name:"A",owner:"1",status:"进行中"},{name:"B",owner:"2"}]};
  const app = page(async (_, {body}) => {
    const {tableName} = JSON.parse(body);
    calls.push(tableName);
    const rows = (db[tableName] || []).map(row => ({
      payloadFieldList:Object.entries(row).map(([name,value]) => ({name,value}))
    }));
    return {ok:true,json:async () => ({rows})};
  });
  await app.reload();
  const el = app.elements.getElementById;
  assert.match(el("custGrid").innerHTML, /甲.*1 个项目 · 进行中 1.*未归属客户.*1 个项目/);
  assert.doesNotMatch(el("custGrid").innerHTML, />A<|>B<|暂无项目/);
  app.location.hash = "#customer=1";
  app.route();
  assert.match(el("projList").innerHTML, />A<.*data-act="edit"/);
  assert.doesNotMatch(el("projList").innerHTML, /del-proj|删除/);
  assert.equal(calls.length, 4);
  el("addProjName").value = "C";
  el("addProjUnit").value = "U1";
  el("addProjStatus").value = "进行中";
  app.openAddProject("1");
  assert.equal(app.saveStep1("1"), false);
  assert.equal(calls.length, 4);
});

test("Queries switch relay routes after a disconnect", async () => {
  const calls = [];
  const app = page(async url => { calls.push(url); throw Error("offline"); });
  await assert.rejects(app.apiPost(app.ADD_PATH, {}), /result unknown/);
  assert.equal(calls.length, 1);
  await assert.rejects(app.apiPost(app.PAGE_PATH + "?pageNum=1", {}));
  assert.equal(calls.length, 3);
});

test("Local project creation collects steps without writing, submits once at the end, and edits submit only changed fields", async () => {
  const writes = [];
  const projects = [];
  const app = page(async (url, {headers, body}) => {
    assert.ok(url.startsWith("./api/"));
    assert.equal(headers.Authorization, undefined);
    const {appName, tableName, record} = JSON.parse(body);
    assert.equal(appName, "SPMP");
    if (tableName === "projects") {
      if (!url.includes("/page?")) writes.push(record);
      if (url.endsWith("/add")) projects.push({payloadFieldList:[...record.payloadFieldList,{name:"pid",value:"P"+(projects.length+1)}], id:"r"+(projects.length+1)});
      return {ok:true,json:async () => ({data:{rows:projects}})};
    }
    assert.equal(tableName, "prices");
    if (url.endsWith("/add")) writes.push(record);
    return {ok:true,json:async () => ({rows:[]})};
  }, true);
  const el = app.elements.getElementById;
  app.openAddProject("C1");
  el("addProjName").value = "项目甲";
  el("addProjUnit").value = "U1";
  el("addProjStatus").value = "进行中";
  assert.equal(await app.confirm(), false);
  assert.equal(writes.length, 0);
  assert.match(el("modalRoot").innerHTML, /定价标准.*项目甲/);
  el("priceRows").children = [priceLine("开发", "10")];
  assert.equal(await app.confirm(), false);
  assert.equal(writes.length, 0);
  assert.match(el("modalRoot").innerHTML, /应收款项/);
  el("ledgerRows").children = [];
  assert.equal(await app.confirm(), false);
  assert.match(el("modalRoot").innerHTML, /应付款项/);
  el("ledgerRows").children = [];
  assert.equal(await app.confirm(), true);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0].payloadFieldList, [
    {name:"owner",value:[{text:"C1",type:"text"}]},
    {name:"name",value:[{text:"项目甲",type:"text"}]},
    {name:"unitId",value:[{text:"U1",type:"text"}]},
    {name:"status",value:"进行中"}
  ]);
  el("editProjName").value = "项目甲";
  el("editProjUnit").value = "U1";
  el("editProjStatus").value = "已结束";
  await app.saveProject("r1");
  assert.deepEqual(writes[2], {id:"r1",payloadFieldList:[{name:"status",value:"已结束"}]});
});

test("Channel details filter by ID, new customers link automatically, and channel renames submit only the name", async () => {
  const db = {
    channels:[{name:"渠道甲",id:"A"}],
    customers:[{name:"客户一",id:"1",link:"A"},{name:"客户二",id:"2",link:"B"},{name:"客户三",id:"3",link:"A"}]
  };
  const writes = [];
  const app = page(async (url,{body}) => {
    const {tableName,record} = JSON.parse(body);
    assert.ok(db[tableName]);
    if(!url.includes("/page?")) writes.push(record);
    const rows = db[tableName].map(row => ({id:"r"+row.id,
      payloadFieldList:Object.entries(row).map(([name,value]) => ({name,value}))
    }));
    return {ok:true,json:async () => ({rows})};
  }, true, true);
  await app.reload();
  const el = app.elements.getElementById;
  assert.match(el("chanGrid").innerHTML, /渠道甲.*2 个客户/);
  assert.doesNotMatch(el("chanGrid").innerHTML, /客户一|客户三|暂无客户/);
  assert.match(el("chanGrid").innerHTML, /data-act="edit-channel" data-cid="A".*编辑/);
  const filters = el("statusFilters");
  filters.classList.toggle = (_,hidden)=>{ filters.hidden=hidden; };
  app.route();
  assert.equal(filters.hidden,true);
  app.location.hash = "#channel=A";
  app.route();
  assert.match(el("custGrid").innerHTML, /客户一.*客户三/);
  assert.doesNotMatch(el("custGrid").innerHTML, /客户二|签约|项目/);
  assert.equal(filters.hidden,false);
  const card={dataset:{status:"公海"},classList:{toggle(_,hidden){card.hidden=hidden;}}};
  el("custGrid").querySelectorAll=()=>[card];
  filters.click({target:{closest:()=>({dataset:{status:"正常"}})}});
  assert.equal(card.hidden,true);
  app.location.hash="";
  app.route();
  assert.equal(filters.hidden,true);
  app.location.hash="#channel=A";
  app.route();
  assert.equal(card.hidden,false);
  app.openNewCustomer();
  assert.match(el("modalRoot").innerHTML, /newCustChannel.*newCustName/);
  el("newCustName").value = "新增";
  await app.confirm();
  assert.equal(writes[0].payloadFieldList.find(f => f.name === "link").value[0].text, "A");
  el("newChanName").value = "新名称";
  await app.saveChannel(app.currentChannel());
  app.openEditCustomer("1");
  assert.doesNotMatch(el("modalRoot").innerHTML, /editCustChannel/);
  el("editCustName").value = "客户一改名";
  await app.confirm();
  assert.deepEqual(writes[2].payloadFieldList.map(f => f.name), ["name"]);
  assert.deepEqual(writes[1], {id:"rA",payloadFieldList:[{name:"name",value:[{text:"新名称",type:"text"}]}]});
});

test("Customer management rejects empty and missing channels", async () => {
  const app = page(async () => assert.fail("不应写入"));
  for(const id of ["","missing"]) assert.equal(await app.addCustomer("甲","",id),false);
});

function priceLine(value, amount){
  const inputs = [{value},{value:amount}];
  return {dataset:{},querySelectorAll:()=>inputs};
}

test("One-shot project creation stops before pricing when the project ID cannot be read back", async()=>{
  const prices=[];
  let adds=0;
  const app=page(async(url,{body})=>{
    const {tableName,record}=JSON.parse(body);
    if(tableName==="projects"){
      if(url.endsWith("/add")){
        adds++;
        return {ok:true,json:async()=>({data:{id:"row1"}})};
      }
      return {ok:true,json:async()=>({rows:[]})};
    }
    assert.equal(tableName,"prices");
    if(url.endsWith("/add")) prices.push(record.payloadFieldList);
    return {ok:true,json:async()=>({rows:[]})};
  },true);
  const el=app.elements.getElementById;
  app.openAddProject("C1");
  el("addProjName").value="甲";
  el("addProjStatus").value="进行中";
  el("addProjUnit").value="U1";
  await app.confirm();
  el("priceRows").children=[priceLine("开发","123.5"),priceLine("测试","99")];
  await app.confirm();
  el("ledgerRows").children=[];
  await app.confirm();
  el("ledgerRows").children=[];
  assert.equal(await app.confirm(),false);
  assert.equal(adds,1);
  assert.equal(prices.length,0);
});

test("Customer status and search intersect, and returning to All keeps the search",()=>{
  const el=page(()=>{}).elements.getElementById;
  const cards=["公海","正常","对接中",""].map((status,i)=>{
    const card={dataset:{status},searchTerms:[i===1?"乙":"甲"]};
    card.classList={toggle(_,hidden){card.hidden=hidden;}};
    return card;
  });
  el("custGrid").querySelectorAll=()=>cards;
  const select=status=>el("statusFilters").click({target:{closest:()=>({dataset:{status}})}});
  const visible=()=>cards.filter(c=>!c.hidden).map(c=>c.dataset.status);
  for(const status of ["公海","正常","对接中"]){
    select(status);
    assert.deepEqual(visible(),[status]);
  }
  el("filterCards").value="乙";
  el("filterCards").input();
  assert.deepEqual(visible(),[]);
  select("");
  assert.deepEqual(visible(),["正常"]);
  el("filterCards").value="";
  el("filterCards").input();
  assert.equal(visible().length,4);
});

test("Enter in pricing moves from sub-item to unit price and then to the next row without submitting",()=>{
  const app=page(()=>assert.fail("不应提交"));
  let focused;
  const name={value:"实施",focus(){focused="name";}};
  const price={value:"",focus(){focused="price";}};
  const row={querySelectorAll:()=>[name,price],nextElementSibling:{querySelector:()=>({focus(){focused="next";}})}};
  app.advancePrice(row,name);
  assert.equal(focused,"price");
  app.advancePrice(row,price);
  assert.equal(focused,"price");
  price.value="150";
  app.advancePrice(row,price);
  assert.equal(focused,"next");
});


test("Customer cards are grouped into status swimlanes and dragging updates status", async () => {
  const writes = [];
  const db = {customers:[
    {name:"甲",id:"1",status:"正常"},
    {name:"乙",id:"2",status:"对接中"},
    {name:"丙",id:"3",status:"公海"},
    {name:"丁",id:"4",status:""}
  ], projects:[]};
  const app = page(async (url, {body}) => {
    const {tableName, record} = JSON.parse(body);
    if(!url.includes("/page?")) writes.push({tableName, record});
    const rows = (db[tableName] || []).map((row, i) => ({id: row.id ? "r" + row.id : "r" + i,
      payloadFieldList:Object.entries(row).map(([name,value]) => ({name,value}))}));
    return {ok:true, json:async () => ({rows})};
  });
  await app.reload();
  const el = app.elements.getElementById;
  const html = el("custGrid").innerHTML;
  assert.match(html, /cust-lane/);
  assert.match(html, /data-lane-status="公海".*丙.*data-lane-status="对接中".*乙.*data-lane-status="正常".*甲/s);
  assert.doesNotMatch(html, /cust-status-menu|data-act="set-cust-status"|data-act="toggle-cust-status"/);
  assert.match(html, /data-cid="1"[^>]*draggable="true"/);
  const source = readFileSync(__dirname + "/../skills/timus-app-data/assets/customer/app.js", "utf8");
  assert.match(source, /addEventListener\("dragstart"/);
  assert.match(source, /addEventListener\("drop"/);
  await app.setCustomerStatus("1", "公海");
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0], {tableName:"customers", record:{id:"r1", payloadFieldList:[{name:"status", value:"公海"}]}});
});
