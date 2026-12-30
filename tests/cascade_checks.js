// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const assert = require('node:assert/strict');
const window = {__TIMUS_LOCAL__:true};
const nodes = new Map();
const document = {
  addEventListener(){},
  querySelector(id){
    if(!nodes.has(id)) nodes.set(id, {addEventListener(){}, classList:{toggle(){}, remove(){}, add(){}},
      style:{setProperty(){}}, children:[], querySelector(){return null;}});
    return nodes.get(id);
  }
};
let paint;
function requestAnimationFrame(fn){ paint = fn; }
const calls = [];
async function fetch(){ throw Error('Unexpected network call'); }
/* BOARD */
(async () => {
  assert.equal(APP, 'SPMP');
  await assert.rejects(api('page', {}, {appName:'DEV',tableName:REQ.table}), /SPMP/);
  const requests = [];
  fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.appName, 'SPMP');
    assert.equal(options.headers.Authorization, undefined);
    assert.ok(url.startsWith('./api/'));
    requests.push(url);
    const data = {rows:[{id:'record'}],total:2};
    if(requests.length === 1) data.pageToken = 'a+b';
    return {ok:true,json:async()=>({data})};
  };
  assert.equal((await fetchAll(REQ.table, [])).length, 2);
  assert.ok(requests[1].includes('pageToken=a%2Bb'));
  fetchAll = async table => {
    calls.push(table);
    if(table === REQ.table) return [{[REQ.pk]:'R', [PROJ.id_field]:'P'}];
    if(table === PROJ.contract_table) return [{[PROJ.id_field]:'P', [PROJ.name_field]:'项目P'}];
    const d = DEFS.find(x => x.table === table);
    return ['P','Q'].map(id => ({[d.pk]:id,[d.fk || PROJ.filter_field]:id,[d.req_field]:'R'}));
  };
  const draws = [];
  renderCol = key => draws.push(key);
  state.picked = ['P'];
  await boot();
  paint();
  assert.equal(calls.length, 7);
  assert.deepEqual(DEFS.map(d => state.cols[d.key].items.length), [1,1,1,1,1]);
  draws.length = 0;
  const card = {dataset:{card:'process:0'}, parentElement:document, classList:{toggle(){}, remove(){}}};
  nodes.set('.sel', card);
  selectCard(card);
  assert.equal(state.cols.process.sel, state.cols.process.items[0]);
  selectCard(card);
  assert.equal(state.cols.process.sel, null);
  assert.deepEqual(draws, []);
  state.pickReqs.add('other');
  render(COL_IDX.process);
  assert.deepEqual(draws, ['process']);
  assert.equal(state.cols.process.items.length, 0);
  const root = state.cols.domain.items[0];
  const jobs = descendantsOf('domain', root).reverse();
  assert.equal(jobs.length, 4); // Filtered-out step items still count toward delete confirmation
  await fillRefOptions(0, DEF('process').fields.find(f => f.type === 'ref'), 'R');
  assert.equal(document.querySelector('[data-field="0"]').value, 'R');
  assert.equal(calls.length, 7);
  const feature = DEF('process');
  const saved = [];
  api = async (op, query, body) => saved.push({op,body});
  state.cols.structure.sel = state.cols.structure.items[0];
  state.cols.subcontract.items[0]['sys.subcontract.role'] = '测试';
  assert.match(cardHtml(feature, state.cols.process.all[0], 0), /测试/);
  document.querySelector('[data-newreq="0"]').value = '需求';
  document.querySelector('[data-newreq="1"]').value = '';
  assert.deepEqual(reqPayload('newreq', 'P').map(f => f.name), ['sys.need.project_id','sys.need.requirement']);
  for(const [i,value] of ['R','细项','描述','2.5'].entries()){
    document.querySelector('[data-field="' + i + '"]').value = value;
  }
  toast = () => {};
  await submitForm('process', null, feature);
  assert.equal(saved[0].body.appName, 'SPMP');
  assert.deepEqual(saved[0].body.record.payloadFieldList.map(f=>f.name),
    ['sys.step.structure_id','sys.step.need_id','sys.step.step','sys.step.description','sys.step.points']);
  assert.equal(saved[0].body.record.payloadFieldList.at(-1).value, 2.5);
  state.cols.structure.sel = null;
  await submitForm('process', {__id:'F'}, feature);
  assert.equal(saved[1].op, 'edit');
  assert.ok(!saved[1].body.record.payloadFieldList.some(f=>f.name==='sys.step.structure_id'));
  const deleted = [];
  api = async (_, query, body) => { deleted.push(body.tableName); throw Error('failed'); };
  const result = await batchDelete(jobs);
  assert.equal(result.fails.length, 1);
  assert.deepEqual(deleted, [DEF('process').table]);
  state.picked = ['P'];
  state.projects = [{id:'P', name:'项目P', status:''}];
  state.filterProject = 'P';
  state.curProject = state.projects[0];
  removePickedProject('P');
  assert.deepEqual(state.picked, []);
  assert.equal(state.projects.length, 0);
  assert.equal(state.filterProject, '');
  assert.equal(state.curProject, null);
  state.picked = ['P', 'Q'];
  state.projects = [{id:'P', name:'项目P', status:''}, {id:'Q', name:'项目Q', status:''}];
  state.filterProject = 'P';
  state.curProject = state.projects[0];
  removePickedProject('Q');
  assert.deepEqual(state.picked, ['P']);
  assert.equal(state.projects.length, 1);
  assert.equal(state.filterProject, 'P');
  assert.equal(state.curProject.id, 'P');
})().catch(e => { console.error(e); process.exitCode = 1; });
