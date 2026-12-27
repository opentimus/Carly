const test = require('node:test');
const assert = require('node:assert/strict');
const directory = require('./directory_helpers.cjs');

test('组织名称去重、卡片跳转和非空组织删除拦截',()=>{
  const {run,node,requests}=directory("organization");
  run('units=[{id:"A +",rid:"r",name:"<研发>",owner:"u",note:"备注"}];members=[{person:"u",unit:"A +"}];render()');
  assert.match(node("cards").innerHTML,/members\/\?unit=A%20%2B/);
  assert.match(node("cards").innerHTML,/&lt;研发&gt;/);
  assert.equal(run('duplicateName(" <研发> ")'),true);
  run('deleteUnit(units[0])');
  assert.match(node("message").textContent,/still has members/);
  assert.equal(requests.length,0);
});
test('编辑组织只写改动的负责人及备注',async()=>{
  const {run,node,requests}=directory("organization");
  run('dialog=(t,h,l,submit)=>{globalThis.save=submit};editUnit({rid:"r",name:"一组",owner:"a",note:""})');
  node("name").value="一组";node("owner").value="b";node("note").value="说明";
  await run("save()");
  assert.deepEqual(requests[0][1].record,{id:"r",payloadFieldList:[
    {name:"sys.org.owner",value:[{id:"b"}]}, {name:"sys.org.note",value:[{text:"说明",type:"text"}]}
  ]});
});
