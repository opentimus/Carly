const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const render = require('./render_page.cjs');

for (const [skill, port, count] of [
  ['manage-project-pricing',47832,2],
  ['manage-receivable-payable',47833,3],
  ['manage-cash-flow',47834,3],
  ['analyze-business',47835,3],
]) {
  test(skill+' 同源首屏及分页', async () => {
    const html = render(skill);
    const js = html.split('<script>')[1].split('</script>')[0];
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
        assert.ok(['定价标准','应收应付','实收实付','签约项目'].includes(tableName));
        assert.ok(record.payloadFieldList.every(f=>f.name.startsWith("S.")));
        assert.ok(url.startsWith("./api/"));
        const fields = {
          'S.合约ID':[{text:'TEST-10'}], 'S.计费项ID':'B', 'S.定价ID':'D-01','S.项目ID':'TEST-10',
          'S.计费项':'产品开发-开发服务','S.计费子项':'项目管理', 'S.收支类型':tableName==='实收实付'?'实收':'应收',
          'S.记账ID':'N1', 'S.收支ID':'N1', 'S.截止日':'2026-01-01',
          'S.金额':{value:[20]}, 'S.数量':2, 'S.单价':10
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
      assert.deepEqual(Array.from(edit.record.payloadFieldList,f=>f.name),["S.计费子项","S.单价"]);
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
      assert.equal(requests.length,7);
      assert.doesNotMatch(element('fHint').textContent,/失败/);
    }
    let i=0;
    context.api=async()=>({rows:[{id:++i}],pageToken:i===1?'next':''});
    assert.equal((await vm.runInContext('readRows(D.prices)',context)).length,2);
    context.api=async()=>({rows:[{id:1}],pageToken:'loop'});
    await assert.rejects(vm.runInContext('readRows(D.prices)',context),/分页未完成/);
  });
}
