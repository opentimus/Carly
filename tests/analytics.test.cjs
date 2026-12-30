// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const sandbox=require('./sandbox.cjs');
const html = require('./render_page.cjs')('analyze-business');
const js=html.split('<script>').pop().split('</script>')[0];
function run(code){
  return vm.runInNewContext(js.slice(0,js.indexOf('$("drClose").onclick'))+code,
    sandbox.context({assert}));
}
test('Annual aggregation, direction and reversal corrections',()=>run(`
  year=2026;
  recs=[{no:'1',deadline:'2026-01-01',amount:100,kind:'应收'},
    {no:'2',deadline:'2026-12-31',amount:20,kind:'应付'},
    {no:'3',deadline:'2027-01-01',amount:95,kind:'应收'},
    {no:'',deadline:'',amount:50,kind:'应收'}];
  cashes=[['1','实收',100],['1','实收',-5],['2','实付',20],['1','实付',10],['','实收',50]]
    .map(([ledger,kind,amount])=>({ledger,kind,amount,matched:false}));
  matchCash(recs,cashes);
  assert.deepEqual(totals(annual()),[100,20,95,20]);
  assert.equal(cashes.filter(c=>!c.matched).length,2);
  side='应收';assert.equal(rate(annual()),'95.00%');
`));
test('Cross-year forecast includes today and excludes overdue, settled and dateless entries',()=>run(`
  const rows=['2026-12-29','2026-12-30','2027-01-05','2027-01-06','2027-01-29','2027-03-30','']
    .map(deadline=>({deadline,amount:10,paid:2}));
  rows.push({deadline:'2027-01-01',amount:10,paid:12});
  assert.deepEqual([7,30,90].map(n=>forecast(rows,'2026-12-30',n).length),[2,3,4]);
  assert.equal(remaining(rows.at(-1)),0);
`));
test('Collection rate precision and shared billing IDs across contracts',()=>run(`
  assert.equal(rate([{amount:86618,paid:86606}]),'99.99%');
  assert.notEqual(rate([{amount:100000,paid:99999}]),'100.00%');
`));
test('Empty transaction numbers never match and repeated calculations do not double count',()=>run(`
  const records=[{no:"",kind:"应收"},{no:"A",kind:"应收"}];
  const payments=["","A"].map(ledger=>({ledger,kind:"实收",amount:20}));
  matchCash(records,payments);
  matchCash(records,payments);
  assert.deepEqual(records.map(r=>r.paid),[0,20]);
  assert.equal(payments[0].matched,null);
`));
