// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const render = require('./render_page.cjs');

for (const [skill, port, count] of [
  ['manage-project-pricing',47832,2],
  ['manage-receivable-payable',47833,4],
  ['manage-cash-flow',47834,4],
  ['analyze-business',47835,4],
]) {
  test(skill+' same-origin first screen and pagination', async () => {
    const html = render(skill);
    const js = html.split('<script>').pop().split('</script>')[0];
    const requests = [], elements = new Map();
    const noop = () => {};
    function element(id) {
      if (!elements.has(id)) elements.set(id, {
        classList:{add:noop, remove:noop, toggle:noop, contains:()=>false},
        parentElement:{classList:{add:noop,remove:noop,toggle:noop},style:{}},
        children:[],style:{},dataset:{},value:'',textContent:'',addEventListener:noop,
        querySelectorAll:()=>[],querySelector:()=>null,replaceChildren:noop,
        setAttribute:noop,removeAttribute:noop
      });
      return elements.get(id);
    }
    const context = vm.createContext({
      document:{getElementById:element,querySelectorAll:()=>[],addEventListener:noop,body:element('body')},
      window:{addEventListener:noop},location:{origin:'http://127.0.0.1:'+port,protocol:'http:'},
      AbortController, setTimeout:noop, clearTimeout:noop,
      fetch:async (url, opts) => {
        requests.push(url);
        const {appName,tableName,record} = JSON.parse(opts.body);
        assert.equal(appName,'SPMP');
        assert.ok(['sys.pricing','sys.due','sys.cash','sys.project'].includes(tableName));
        assert.ok(record.payloadFieldList.every(f=>f.name.startsWith("sys.")));
        assert.ok(url.startsWith("./api/"));
        const kind = tableName === 'sys.cash' ? '实收' : '应收';
        const fields = {
          'sys.due.contract_id':[{text:'TEST-10'}], 'sys.due.item_id':'B', 'sys.due.pricing_id':'D-01',
          'sys.project.project_id':'TEST-10', 'sys.project.project':'项目TEST',
          'sys.due.item':'产品开发-开发服务', 'sys.due.kind':kind, 'sys.cash.kind':kind,
          'sys.pricing.unit':'项目管理', 'sys.pricing.item':'产品开发-开发服务', 'sys.pricing.item_id':'B',
          'sys.pricing.price_id':'D-01', 'sys.pricing.project_id':'TEST-10', 'sys.pricing.project':'TEST-10',
          'sys.due.ledger_id':'N1', 'sys.cash.cash_id':'N1', 'sys.cash.ledger':'N1',
          'sys.due.deadline':'2026-01-01',
          'sys.due.amount':{value:[20]}, 'sys.cash.amount':{value:[20]},
          'sys.due.qty':2, 'sys.due.price':10, 'sys.pricing.price':10
        };
        const payloadFieldList = Object.entries(fields).map(([name,value])=>({name,value}));
        return {ok:true,json:async()=>({rows:[{id:'1',payloadFieldList}]})};
      }
    });
    vm.runInContext(js, context, {filename:skill});
    await new Promise(setImmediate);
    assert.equal(requests.length,count);
    assert.ok(requests.every(url=>url.includes('/record/page?')));
    assert.equal(element('errBar').textContent+element('errMsg').textContent,'');
    if (skill==='manage-project-pricing' || skill==='manage-cash-flow' || skill==='manage-receivable-payable') {
      const cards=element('cards'), search=element('search');
      assert.match(cards.innerHTML,/TEST-10/);
      let hidden,emptyHidden;
      element('empty').classList.toggle=(_,v)=>emptyHidden=v;
      cards.children=[{dataset:{card:'TEST-10'},classList:{toggle:(_,v)=>hidden=v}}];
      search.value='other'; search.oninput();
      assert.equal(hidden,true);
      assert.equal(emptyHidden,false);
      search.value='test'; search.oninput();
      assert.equal(hidden,false);
      assert.equal(emptyHidden,true);
    }
    if(skill==='manage-project-pricing'){
      const edit=vm.runInContext('editPayload({_id:"R",cid:"TEST-10",b:{name:"开发",fid:"B"},unit:"子项",price:12})',context);
      assert.deepEqual(Array.from(edit.record.payloadFieldList,f=>f.name),["sys.pricing.unit","sys.pricing.price"]);
    }else if(skill==='manage-receivable-payable'){
      assert.equal(vm.runInContext('araps.get("TEST-10")[0].amount',context),20);
      assert.equal(vm.runInContext('araps.get("TEST-10")[0].item',context),"项目管理");
    }else{
      assert.equal(vm.runInContext('recs[0].paid',context),20);
      assert.equal(vm.runInContext('recs[0].bid',context),"D-01");
    }
    if (skill==='manage-cash-flow') {
      element('fAmt').value='1,200.00';
      await vm.runInContext('fillRec={no:"A",amount:1200,paid:0,kind:"应收"};submitFill()',context);
      assert.equal(requests.filter(url=>url.endsWith('/record/add')).length,1);
      assert.equal(requests.length,9);
      assert.doesNotMatch(element('fHint').textContent,/failed/i);
    }
    let i=0;
    context.api=async()=>({rows:[{id:++i}],pageToken:i===1?'next':''});
    assert.equal((await vm.runInContext('readRows(D.prices)',context)).length,2);
    context.api=async()=>({rows:[{id:1}],pageToken:'loop'});
    await assert.rejects(vm.runInContext('readRows(D.prices)',context),/pagination is incomplete/);
  });
}
