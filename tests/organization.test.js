// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const test = require('node:test');
const assert = require('node:assert/strict');
const directory = require('./directory_helpers.cjs');

test('Organization names are deduplicated, cards navigate and non-empty organizations block deletion',()=>{
  const {run,node,requests}=directory("organization");
  run('units=[{id:"A +",rid:"r",name:"<研发>",owner:"u",note:"备注"}];members=[{person:"u",unit:"A +"}];render()');
  assert.match(node("cards").innerHTML,/data-unit="A \+"/);
  assert.match(node("cards").innerHTML,/class="org-name">&lt;研发&gt;<\/span><span class="org-count">1<\/span>/);
  assert.doesNotMatch(node("cards").innerHTML,/<dt>Owner<\/dt>|<dt>Note<\/dt>/);
  assert.doesNotMatch(node("cards").innerHTML,/members\//);
  run('openUnitMembers({dataset:{unit:"A +"}})');
  assert.match(node("rows").innerHTML,/data-action="edit"/);
  assert.match(node("cards").innerHTML,/&lt;研发&gt;/);
  assert.equal(run('duplicateName(" <研发> ")'),true);
  run('deleteUnit(units[0])');
  assert.match(node("message").textContent,/still has members/);
  assert.equal(requests.length,0);
});
test('Editing an organization writes only changed owner and note fields',async()=>{
  const {run,node,requests}=directory("organization");
  run('dialog=(t,h,l,submit)=>{globalThis.save=submit};editUnit({rid:"r",name:"一组",owner:"a",note:""})');
  node("name").value="一组";node("owner").value="b";node("note").value="说明";
  await run("save()");
  assert.deepEqual(requests[0][1].record,{id:"r",payloadFieldList:[
    {name:"sys.org.owner",value:[{id:"b"}]}, {name:"sys.org.note",value:[{text:"说明",type:"text"}]}
  ]});
});
