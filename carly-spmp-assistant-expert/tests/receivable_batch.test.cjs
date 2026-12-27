const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const html = require('./render_page.cjs')('manage-receivable-payable');
const source = html.split('<script>').pop().split('</script>')[0];
const sandbox = {window:{addEventListener(){}}};
vm.runInNewContext(source.slice(0, source.indexOf('$("search").oninput=')), sandbox);
function row(bid,price,value){
  return {line:{bid,price},qty:{value},valid:true,check:{checked:true}};
}
test('coded subject paths and quantity validation',()=>{
  assert.equal(sandbox.codeKey('1-02-3'),'01-02-03');
  const rows=[row('a',800,'2'),row('b',600,'3')];
  assert.equal(sandbox.batchSelection(rows).total,3400);
  for(const value of ['','0','-1','NaN']){
    rows[1].qty.value=value;
    assert.equal(sandbox.batchSelection(rows).ready,false);
  }
  rows[1].check.checked=false;
  assert.equal(sandbox.batchSelection(rows).total,1600);
});
for(const kind of ['应收','应付'])test(kind+' partial failure skips completed lines on retry',async()=>{
  const rows=[row('a',800,'2'),row('b',600,'3'),row('c',10,'1.5')];
  const writes=[];
  function save(){
    return sandbox.submitLines(sandbox.batchSelection(rows).selected,'test',kind,'2026-12-16',record=>{
      if(writes.length===1 && !rows[1].retried){rows[1].retried=true;throw Error('mock failure');}
      writes.push(Object.fromEntries(record.payloadFieldList.map(f=>[f.name,f.value])));
    });
  }
  await assert.rejects(save(),/mock failure/);
  assert.equal(writes.length,1);
  await save();
  assert.deepEqual(writes.map(r=>r['S.定价ID'][0].text),['a','b','c']);
  assert.deepEqual(writes.map(r=>r['S.数量']),[2,3,1.5]);
  for(const r of writes){
    assert.equal(r['S.收支类型'],kind);
    assert.ok(!('S.合约ID' in r) && !('S.单价' in r));
    assert.equal(r['S.截止日'],'2026-12-16 00:00:00');
    assert.equal(Object.keys(r).length,4);
  }
});
