// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(__dirname+"/../skills/manage-todo/assets/create-todo.js","utf8");
const elements = {};
const people = [{unitId:"1",label:"甲",value:"a"},{unitId:"2",label:"甲",value:"b"}];
const calls = [];
const ctx = vm.createContext({
  $: id => elements[id] ??= {querySelectorAll:()=>[],value:""},
  READY:true, HAS_POINTS:true, MEMBERS:people, F:{task:"task",assignee:"owner",unit:"unit",points:"points",status:"status"},
  B:{},ADD_PATH:"add",unitNameOf:()=>"组",recordIdOf:r=>r.id,loadAll:async()=>{},
  apiPost:async (_,payload)=>{
    const fields=payload.record.payloadFieldList;
    calls.push(fields);
    if(fields[0].value[0].text==="失败") throw Error("异常");
    return {id:"ID1"};
  }
});
vm.runInContext(source+'\ndrawRows=()=>{};drafts={unit:"1",manual:[]};',ctx);
test("Members are limited to the current organization and duplicate names are not auto-matched",()=>{
  assert.equal(ctx.resolveMember("甲"),"a");
  people.push({unitId:"1",label:"甲",value:"c"});
  assert.equal(ctx.resolveMember("甲"),"");
  people.pop();
});
test("Validates content, cross-group owners, story points and status",()=>{
  const row = ctx.newRow("工作","a");
  const fields=()=>ctx.creationFields(row,"组",ctx.groupMembers());
  row.points="1.005";
  assert.equal(fields().at(-1).value,1.01);
  assert.equal(fields()[3].value,"待处理");
  row.points="0.001";
  assert.throws(fields);
  row.points="";
  row.who="b";
  assert.throws(fields);
  row.who="a";
  row.task="错误#";
  assert.throws(fields);
});
test("Prevents duplicate submission, removes succeeded items and keeps failed ones without retry",async()=>{
  const rows=vm.runInContext('drafts.manual=[newRow("通过","a"),newRow("失败","a")]',ctx);
  await Promise.all([ctx.submitDrafts(),ctx.submitDrafts()]);
  assert.equal(calls.length,2);
  assert.equal(vm.runInContext('drafts.manual.length',ctx),1);
  assert.equal(rows[1].selected,false);
  assert.match(elements.feedback.textContent,/ID1/);
  await ctx.submitDrafts();
  assert.equal(calls.length,2);
});
