// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const M = DATA.master, U = M.unit, MB = M.member, UF = U.fields, MF = MB.fields;
const LOCAL_PAGE = window.__TIMUS_LOCAL__ === true, CRED = null;
const BASE = "/internal/lowcode/normal/app/table/record/", PAGE_PATH = BASE+"page";
const $ = id => document.getElementById(id);
const esc = v => String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const inputText = v => [{text:v,type:"text"}];
const userValue = id => id ? [{id}] : [];
const field = (name,value) => ({name,value});
const unitParam = new URLSearchParams(location.search).get("unit") || "";
let units=[], members=[], people=new Map(), busy=false, saving=false;
function textOf(v){
  if(Array.isArray(v)) return v.map(textOf).join("");
  if(v && typeof v==="object") return textOf(v.text??v.name??v.value);
  return String(v??"").trim();
}
function unitFor(id){return units.find(u=>u.id===id)}
function displayName(id){return people.get(id)||id||"Not set"}
function option(value,label,selected){
  return '<option value="'+esc(value)+'"'+(value===selected?' selected':'')+'>'+esc(label)+'</option>';
}
function personOptions(current=""){
  return [...people].map(([id,name])=>option(id,name,current)).join("");
}
function badges(entries){
  $("counts").innerHTML=entries.map(([label,n])=>'<span>'+esc(label)+'<b>'+n+'</b></span>').join("");
}
function notify(text,bad=false){
  $("message").textContent=text;
  $("message").classList.toggle("error",bad);
}
async function readTable(source){
  const rows=await readRows(M.app_name,source.table,Object.values(source.fields),M.page_size);
  return rows.map(row=>({rid:row.id,map:Object.fromEntries(row.payloadFieldList.map(f=>[f.name,f.value]))}));
}
async function readDirectory(){
  const [us,ms]=await Promise.all([readTable(U),readTable(MB)]);
  const pool=new Map(DATA.members.map(p=>[p.value,p.label]));
  function user(v){
    const person=v?.[0], id=person?.id||"";
    if(id) pool.set(id,person.name||pool.get(id)||id);
    return id;
  }
  units=us.map(({rid,map})=>({rid,id:textOf(map[UF.unit_id]),name:textOf(map[UF.unit]),
    owner:user(map[UF.owner]),note:textOf(map[UF.note])}));
  members=ms.map(({rid,map})=>({rid,id:textOf(map[MF.member_id]),unit:textOf(map[MF.unit_id]),
    person:user(map[MF.member]),role:textOf(map[MF.role]),type:textOf(map[MF.type])}));
  people=pool;
}
function write(source,op,rid,fields){
  const record={};
  if(rid)record.id=rid;
  if(fields)record.payloadFieldList=fields;
  return apiPost(BASE+op,{appName:M.app_name,tableName:source.table,record});
}
async function refresh(success="",predicate=null,bad=false){
  if(busy)return;
  busy=true;
  $("workspace").inert=true;
  $("add").disabled=true;
  notify(success?"Verifying the save result…":"Loading…");
  try{
    if(!LOCAL_PAGE) throw Error("Open this page from Carly's local management entry");
    for(let i=0;i<4;i++){
      await readDirectory();
      if(!predicate||predicate()) break;
      if(i<3)await new Promise(resolve=>setTimeout(resolve,600));
    }
    render();
    const pending=predicate&&!predicate();
    notify(pending?"The platform accepted it, but the list is not updated yet. Refresh to verify and do not resubmit.":success,pending||bad);
    $("workspace").inert=false;
  }catch(error){
    notify((success?"Submitted, but reload failed. Check and try again.":"Load failed.")+error.message,true);
  }finally{
    busy=false;
    $("workspace").inert=false;
    if($("add"))$("add").disabled=false;
    if($("addMember"))$("addMember").disabled=!unitFor(activeUnitId);
  }
}
function dialog(title,html,label,action,danger=false){
  const box=$("dialog"),form=$("form");
  $("dialogTitle").textContent=title;
  $("fields").innerHTML=html;
  $("error").textContent="";
  $("submit").textContent=label;
  $("submit").className=danger?"primary danger":"primary";
  form.onsubmit=async event=>{
    event.preventDefault();
    if(saving||busy)return;
    saving=true;
    $("fields").inert=true;
    $("cancel").disabled=$("submit").disabled=true;
    $("error").textContent="";
    try{
      const result=await action();
      box.close();
      if(result)await refresh(result.message,result.check,result.bad);
    }catch(error){
      $("error").textContent=error.message;
      if(error.message.includes("result unknown")){
        box.close();
        await refresh(error.message,null,true);
      }
    }finally{
      saving=false;
      $("fields").inert=false;
      $("cancel").disabled=$("submit").disabled=false;
    }
  };
  box.showModal();
  if(danger)$("cancel").focus();
}
function init(){
  $("cancel").onclick=()=>$("dialog").close();
  $("dialog").oncancel=e=>{if(saving)e.preventDefault()};
  window.addEventListener("pageshow",e=>{if(e.persisted&&!$("dialog").open)refresh()});
  refresh();
}
