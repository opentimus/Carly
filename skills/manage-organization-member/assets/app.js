// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const DATA = __DATA_JSON__;
__DIRECTORY_JS__
__API_JS__
let firstLoad=true, activeUnit="", editState=null, editSaving=false;
const orphan="__unassigned__";
function unitOptions(uid){return units.filter(u=>u.id).map(u=>option(u.id,u.name+" · "+u.id,uid)).join("")}
function typeOptions(current){return M.types.map(t=>option(t,t,current)).join("")}
function matches(unit,role="",type="",query=""){
  const q=query.trim().toLowerCase();
  return members.filter(m=>(!unit||(unit===orphan?!unitFor(m.unit):unit===m.unit))&&
    (!role||m.role===role)&&(!type||m.type===type)&&
    (!q||(displayName(m.person)+" "+m.id).toLowerCase().includes(q)));
}
function render(){
  if(firstLoad){
    const hit=unitParam?units.find(u=>u.id===unitParam||u.name===unitParam):null;
    activeUnit=hit?hit.id:"";
    firstLoad=false;
  }
  if(activeUnit&&!unitFor(activeUnit))activeUnit="";
  $("add").disabled=!units.some(u=>u.id);
  renderRows();
}
function renderRows(){
  const uid=activeUnit;
  const byUnit=new Map(units.map(u=>[u.id,u]));
  const list=matches(uid);
  const selected=unitFor(uid);
  $("unitLink").href="../organization/"+(selected?"?unit="+encodeURIComponent(uid):"");
  badges([["Member",new Set(list.map(m=>m.person).filter(Boolean)).size],...M.types.map(t=>[t,list.filter(m=>m.type===t).length])]);
  $("rows").innerHTML=list.map(m=>{
    const name=displayName(m.person),u=byUnit.get(m.unit);
    const link=u?'<a href="../organization/?unit='+encodeURIComponent(u.id)+'">'+esc(u.name)+'</a>':esc(m.unit||"No organization");
    const editing=!!editState&&editState.rid===m.rid;
    const roleCell=editing
      ?'<td><input class="inline-edit role-edit" data-edit-role value="'+esc(editState.role)+'" placeholder="Role"'+(editState.saving?" disabled":"")+'></td>'
      :'<td>'+esc(m.role||"—")+'</td>';
    const typeCell=editing
      ?'<td><select class="inline-edit type-edit" data-edit-type'+(editState.saving?" disabled":"")+'>'+option("","Not set",editState.type||"")+typeOptions(editState.type||"")+'</select></td>'
      :'<td><span class="chip '+(m.type==="正式"?"formal":"")+'">'+esc(m.type||"Not set")+'</span></td>';
    const actions=editing
      ?'<td><button class="link" data-action="save-edit"'+(editState.saving?" disabled":"")+'>'+(editState.saving?"Saving…":"Save")+'</button><button class="link" data-action="cancel-edit"'+(editState.saving?" disabled":"")+'>Cancel</button></td>'
      :'<td><button class="link" data-action="edit">Edit</button><button class="link danger" data-action="remove">Remove</button></td>';
    return '<tr data-rid="'+esc(m.rid)+'"><td><div class="person"><span class="avatar">'+esc(Array.from(name)[0])+'</span>'+
      '<div><b>'+esc(name)+'</b><small>'+esc(m.id)+'</small></div></div></td><td>'+link+'</td>'+roleCell+typeCell+actions+'</tr>';
  }).join("")||'<tr><td colspan="5" style="text-align:center;padding:44px;color:var(--muted)">'+
    (!units.length?"Create an organization in organization management first":members.length?(uid?"This organization has no members yet":"No members found"):"No members added yet")+'</td></tr>';
}
function setFilter(uid){
  activeUnit=unitFor(uid)?uid:"";
  syncUnit();
}
function syncUnit(){
  const uid=activeUnit;
  history.replaceState(null,"",location.pathname+(unitFor(uid)?"?unit="+encodeURIComponent(uid):""));
  renderRows();
}
function duplicate(uid,person,rid){
  return members.some(m=>m.unit===uid&&m.person===person&&m.rid!==rid);
}
function isOwner(m){return !!m.person && unitFor(m.unit)?.owner===m.person}
function roster(uid){
  const target=uid!==undefined?uid:($("org")?$("org").value:"");
  const joined=new Set(members.filter(m=>m.unit===target).map(m=>m.person));
  $("roster").innerHTML=[...people].map(([id,name])=>{
    const exists=joined.has(id);
    return '<label><input type="checkbox" name="person" value="'+esc(id)+'"'+(exists?" disabled":"")+'>'+esc(name)+
      (exists?"<small>Joined</small>":"")+'</label>';
  }).join("");
}
function memberFields(uid,person,role,type,current){
  const fields=[];
  if(!current)fields.push(field(MF.member,userValue(person)));
  if(uid!==current?.unit)fields.push(field(MF.unit_id,inputText(uid)));
  if(role!==(current?.role||""))fields.push(field(MF.role,inputText(role)));
  if(type!==(current?.type||""))fields.push(field(MF.type,type));
  return fields;
}
async function addPeople(uid,ids,role,type){
  if(!ids.length)throw Error("Select a member");
  if(new Set(ids).size!==ids.length||ids.some(id=>duplicate(uid,id)))throw Error("A member cannot be added to the same organization twice");
  const done=[];
  for(const id of ids){
    try{
      await write(MB,"add",null,memberFields(uid,id,role,type));
      done.push(id);
    }catch(error){
      if(!done.length&&!error.message.includes("result unknown"))throw error;
      return {message:"Added "+done.length+" members, stopped at "+displayName(id)+". "+error.message+" The rest was not submitted — review and try again.",bad:true};
    }
  }
  return {message:done.length+" members added",check:()=>done.every(id=>duplicate(uid,id))};
}
function editMember(m,batch=false){
  const chosen=activeUnit;
  const fixedUnit=unitFor(chosen)?chosen:(units.length===1?units[0].id:"");
  /* When organization is fixed (entered from organization page), assign to current organization directly and hide organization selector */
  const orgField=(m||fixedUnit)?"":'<label>Organization<select id="org" required><option value="">Select an organization</option>'+unitOptions("")+'</select></label>';
  const who=m?'<p>Member　<b>'+esc(displayName(m.person))+'</b> · '+esc(m.id)+'</p>':
    batch?'<div><p>Select members</p><div id="roster"></div><small>Selected members share the role and type below.</small></div>':
    '<label>Member<select id="person" required><option value="">Select a member</option>'+personOptions()+'</select></label>';
  dialog(m?"Edit member":batch?"Add members in bulk":"New member",
    orgField+who+
    '<label>Role<input id="role" value="'+esc(m?.role)+'" placeholder="Optional"></label>',
    m?"Save changes":batch?"Confirm bulk add":"Confirm add",async()=>{
      const orgEl=$("org");
      const dest=m?m.unit:(fixedUnit||(orgEl?orgEl.value:""));
      const role=$("role").value.trim(),type=m?(m.type||""):"";
      if(!unitFor(dest))throw Error(m?"Original organization no longer exists — check the member's organization first":"Select a valid organization");
      let result;
      if(m){
        const fields=memberFields(dest,m.person,role,type,m);
        if(!fields.length)return;
        await write(MB,"edit",m.rid,fields);
        result={message:"Member updated",check:()=>members.some(x=>x.rid===m.rid&&x.unit===dest&&x.role===role&&x.type===type)};
      }else{
        const ids=batch?[...$("roster").querySelectorAll("input:checked")].map(el=>el.value):[$("person").value].filter(Boolean);
        result=await addPeople(dest,ids,role,type);
      }
      setFilter(dest);
      return result;
    });
  if(!m&&batch){
    roster(fixedUnit);
    const orgEl=$("org");
    if(orgEl)orgEl.onchange=()=>roster();
  }
}
function startRowEdit(m){
  if(!m||busy||editSaving)return;
  editState={rid:m.rid,role:m.role||"",type:m.type||"",saving:false};
  renderRows();
  const inp=$("rows").querySelector("[data-edit-role]");
  if(inp){try{inp.focus();if(inp.select)inp.select()}catch(e){}}
}
function cancelRowEdit(){
  if(editSaving)return;
  editState=null;
  renderRows();
}
async function saveRowEdit(m){
  if(!m||busy||editSaving)return;
  const roleEl=$("rows").querySelector("[data-edit-role]");
  const typeEl=$("rows").querySelector("[data-edit-type]");
  const role=roleEl?roleEl.value.trim():"";
  const type=typeEl?typeEl.value:"";
  const fields=[];
  if(role!==(m.role||""))fields.push(field(MF.role,inputText(role)));
  if(type!==(m.type||""))fields.push(field(MF.type,type));
  if(!fields.length){editState=null;renderRows();return;}
  editSaving=true;
  if(editState){editState.role=role;editState.type=type;editState.saving=true;}
  renderRows();
  try{
    await write(MB,"edit",m.rid,fields);
    editState=null;
    await refresh("Member updated",()=>members.some(x=>x.rid===m.rid&&x.role===role&&x.type===type));
  }catch(error){
    if(error.message.includes("result unknown")){
      editState=null;
      editSaving=false;
      await refresh(error.message,null,true);
      return;
    }
    if(editState)editState.saving=false;
    renderRows();
    notify("Update failed: "+error.message,true);
    editSaving=false;
    return;
  }
  editSaving=false;
}
function removeMember(m){
  if(isOwner(m))return notify("This member owns the organization — change or clear the owner first.",true);
  dialog("Remove member",'<p>Remove "'+esc(displayName(m.person))+'" from "'+esc(unitFor(m.unit)?.name||m.unit)+'"? Only the membership is removed; the account and history are kept.</p>',
    "Confirm removal",async()=>{
      await write(MB,"delete",m.rid);
      return {message:"Member removed",check:()=>!members.some(x=>x.rid===m.rid)};
    },true);
}
let addMemberUnit="";
function positionAddMemberPanel(){
  const panel=$("addMemberPanel"),btn=$("add");
  if(!panel||panel.classList.contains("hidden"))return;
  const vw=window.innerWidth||1024,vh=window.innerHeight||768;
  const w=Math.min(340,Math.max(260,vw-24));
  const r=btn&&btn.getBoundingClientRect?btn.getBoundingClientRect():{right:vw-16,bottom:64};
  const left=Math.max(12,Math.min(vw-w-12,r.right-w));
  panel.style.width=w+"px";
  panel.style.left=Math.round(left)+"px";
  const h=panel.offsetHeight||260;
  let top=r.bottom+8;
  if(top+h>vh-12)top=Math.max(12,vh-h-12);
  panel.style.top=Math.round(top)+"px";
}
function openAddMemberPanel(){
  if(busy)return;
  const panel=$("addMemberPanel");
  if(!panel)return;
  const chosen=activeUnit;
  const fixedUnit=unitFor(chosen)?chosen:(units.length===1?units[0].id:"");
  addMemberUnit=fixedUnit;
  const orgField=$("amOrgField"),target=$("amTarget");
  if(fixedUnit){
    if(orgField)orgField.classList.add("hidden");
    if(target){target.classList.remove("hidden");target.textContent="Will join: "+(unitFor(fixedUnit)?.name||fixedUnit)+" · "+fixedUnit;}
  }else{
    if(orgField)orgField.classList.remove("hidden");
    if(target){target.classList.add("hidden");target.textContent="";}
    const orgEl=$("amOrg");
    if(orgEl)orgEl.innerHTML=option("","Select an organization","")+unitOptions("");
  }
  const personEl=$("amPerson");
  if(personEl)personEl.innerHTML=option("","Select a member","")+personOptions();
  $("amRole").value="";
  $("addMemberError").textContent="";
  panel.classList.remove("hidden");
  positionAddMemberPanel();
  $("add").setAttribute("aria-expanded","true");
  if(personEl)try{personEl.focus()}catch(e){}
}
function closeAddMemberPanel(){
  const panel=$("addMemberPanel");
  if(!panel)return;
  panel.classList.add("hidden");
  $("add").setAttribute("aria-expanded","false");
}
async function submitAddMember(e){
  if(e)e.preventDefault();
  if(saving||busy)return;
  const errEl=$("addMemberError");
  const orgEl=$("amOrg");
  const dest=addMemberUnit||(orgEl?orgEl.value:"");
  const person=$("amPerson")?$("amPerson").value:"";
  const role=($("amRole")?$("amRole").value:"").trim();
  errEl.textContent="";
  if(!unitFor(dest)){errEl.textContent="Select a valid organization";return;}
  if(!person){errEl.textContent="Select a member";return;}
  saving=true;
  $("addMemberForm").inert=true;
  $("amCancel").disabled=$("amSubmit").disabled=true;
  $("amSubmit").textContent="Adding…";
  try{
    const result=await addPeople(dest,[person],role,"");
    if(result&&result.bad){errEl.textContent=result.message;return;}
    closeAddMemberPanel();
    setFilter(dest);
    await refresh(result?result.message:"1 member added",result?result.check:null,result&&result.bad);
  }catch(error){
    errEl.textContent="Add failed: "+error.message;
    if(error.message.includes("result unknown")){
      closeAddMemberPanel();
      await refresh(error.message,null,true);
    }
  }finally{
    saving=false;
    $("addMemberForm").inert=false;
    $("amCancel").disabled=$("amSubmit").disabled=false;
    $("amSubmit").textContent="Confirm add";
  }
}
if(typeof window!=="undefined"&&window.addEventListener){
  window.addEventListener("resize",()=>{const p=$("addMemberPanel");if(p&&!p.classList.contains("hidden"))positionAddMemberPanel()});
  window.addEventListener("scroll",()=>{const p=$("addMemberPanel");if(p&&!p.classList.contains("hidden"))positionAddMemberPanel()},{passive:true});
}
document.addEventListener("click",e=>{
  const panel=$("addMemberPanel");
  if(!panel||panel.classList.contains("hidden"))return;
  if(e.target.closest&&(e.target.closest("#addMemberPanel")||e.target.closest("#add")))return;
  if(saving)return;
  closeAddMemberPanel();
});
document.addEventListener("keydown",e=>{
  if(e.key!=="Escape"||saving)return;
  const panel=$("addMemberPanel");
  if(panel&&!panel.classList.contains("hidden"))closeAddMemberPanel();
});
$("add").onclick=()=>{if(!busy)openAddMemberPanel()};
$("amCancel").onclick=closeAddMemberPanel;
$("addMemberForm").onsubmit=submitAddMember;
$("rows").onclick=e=>{
  const btn=e.target.closest("[data-action]");
  if(!btn||busy||editSaving)return;
  const m=members.find(x=>x.rid===btn.closest("tr").dataset.rid);
  if(!m)return;
  const action=btn.dataset.action;
  if(action==="edit")startRowEdit(m);
  else if(action==="save-edit")saveRowEdit(m);
  else if(action==="cancel-edit")cancelRowEdit();
  else if(action==="remove")removeMember(m);
};
$("rows").onkeydown=e=>{
  if(!editState)return;
  const tr=e.target.closest("tr");
  if(!tr||tr.dataset.rid!==editState.rid)return;
  if(e.key==="Escape"){e.preventDefault();cancelRowEdit();return;}
  if(e.key==="Enter"&&e.target.matches&&e.target.matches("[data-edit-role]")){
    e.preventDefault();
    const m=members.find(x=>x.rid===editState.rid);
    if(m)saveRowEdit(m);
  }
};
init();
