// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {runInNewContext}=require("node:vm");
const source=readFileSync(__dirname+"/../skills/timus-app-data/assets/api.js","utf8");

function simulate(pages){
  const calls=[];
  const ctx={LOCAL_PAGE:true,PAGE_PATH:"/page",fetch:async (url,opts)=>{
    calls.push([url,JSON.parse(opts.body)]);
    return {ok:true,json:async()=>pages.shift()};
  }};
  runInNewContext(source,ctx);
  return {calls,read:()=>ctx.readRows("SPMP","任务进度",["S.任务"],1)};
}
test("Pagination supports page numbers, cursors and totals across pages",async()=>{
  const {calls,read}=simulate([{rows:[1],total:3},{rows:[2],pageToken:"x+y"},{rows:[3]}]);
  assert.deepEqual(Array.from(await read()),[1,2,3]);
  assert.match(calls[1][0],/pageNum=2/);
  assert.match(calls[2][0],/pageToken=x%2By/);
  assert.deepEqual(calls[0][1].record.payloadFieldList,[{name:"S.任务"}]);
});
test("Interrupted pagination, duplicate cursors or business rejection never shows partial data",async()=>{
  for(const pages of [
    [{rows:[1],total:2},{rows:[]}],
    [{rows:[1],pageToken:"x"},{rows:[2],pageToken:"x"}],
    [{rows:[1],success:false,message:"拒绝"}]
  ])await assert.rejects(simulate(pages).read(),/did not load fully|拒绝/);
});
