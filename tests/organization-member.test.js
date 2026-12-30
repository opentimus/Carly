// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const test = require('node:test');
const assert = require('node:assert/strict');
const directory = require('./directory_helpers.cjs');

test('Deduplicates within an organization, supports multiple memberships, filters, and keeps member IDs on transfer',()=>{
  const {run}=directory("members");
  run('people.set("p","小林");members=[{person:"p",unit:"A",id:"M1",rid:"r1",role:"测试",type:"外包"}]');
  assert.equal(run('duplicate("A","p")'),true);
  assert.equal(run('duplicate("B","p")'),false);
  assert.equal(run('matches("A","测试","外包","小林").length'),1);
  assert.equal(run('matches("A","测试","正式","小林").length'),0);
  assert.deepEqual(JSON.parse(run('JSON.stringify(memberFields("B","p","测试","外包",members[0]))')),
    [{name:"sys.member.unit_id",value:[{text:"B",type:"text"}]}]);
});
test('Editing a member keeps the original organization while new members can choose one',async()=>{
  const {run,node,requests}=directory("members");
  run(`
    units=[{id:"A",name:"一组"},{id:"B",name:"二组"}];
    members=[{unit:"A",person:"p",rid:"r1",role:"测试",type:"正式"},
             {unit:"A",person:"p",rid:"r2",role:"产品",type:"正式"}];
    const history={replaceState(){}};
    dialog=(title,html,label,submit)=>{globalThis.fieldsHtml=html;globalThis.save=submit};
    editMember(members[0]);
  `);
  assert.doesNotMatch(run('fieldsHtml'),/Organization|id="org"/);
  node('role').value='后端研发';
  node('type').value='正式';
  const result=await run('save()');
  assert.equal(requests.length,1);
  assert.deepEqual(requests[0][1].record,{id:'r1',payloadFieldList:[
    {name:'sys.member.role',value:[{text:'后端研发',type:'text'}]}
  ]});
  assert.equal(result.check(),false);
  run('members[0].role="后端研发"');
  assert.equal(result.check(),true);
  /* Saving an edit keeps the page scoped to that organization; unscoped, a new member picks one. */
  run('activeUnit="";editMember(null)');
  assert.match(run('fieldsHtml'),/Organization<select id="org"/);
});
test('Batch submission runs one person at a time, stops on failure and avoids duplicate writes',async()=>{
  const {run,requests}=directory("members");
  run('const original=write;write=(...args)=>args[3][0].value[0].id==="p2"?Promise.reject(Error("write result unknown")):original(...args)');
  const result=await run('addPeople("A",["p1","p2","p3"],"测试","正式")');
  assert.match(result.message,/Added 1 members/);
  assert.equal(requests.length,1);
  assert.equal(requests[0][1].tableName,"sys.member");
  assert.equal(requests[0][1].record.payloadFieldList[0].value[0].id,"p1");
});
