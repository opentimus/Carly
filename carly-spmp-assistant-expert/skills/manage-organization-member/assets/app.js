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
  badges([["成员",new Set(list.map(m=>m.person).filter(Boolean)).size],...M.types.map(t=>[t,list.filter(m=>m.type===t).length])]);
  $("rows").innerHTML=list.map(m=>{
    const name=displayName(m.person),u=byUnit.get(m.unit);
    const link=u?'<a href="../organization/?unit='+encodeURIComponent(u.id)+'">'+esc(u.name)+'</a>':esc(m.unit||"未关联组织");
    const editing=!!editState&&editState.rid===m.rid;
    const roleCell=editing
      ?'<td><input class="inline-edit role-edit" data-edit-role value="'+esc(editState.role)+'" placeholder="角色"'+(editState.saving?" disabled":"")+'></td>'
      :'<td>'+esc(m.role||"—")+'</td>';
    const typeCell=editing
      ?'<td><select class="inline-edit type-edit" data-edit-type'+(editState.saving?" disabled":"")+'>'+option("","未设置",editState.type||"")+typeOptions(editState.type||"")+'</select></td>'
      :'<td><span class="chip '+(m.type==="正式"?"formal":"")+'">'+esc(m.type||"未设置")+'</span></td>';
    const actions=editing
      ?'<td><button class="link" data-action="save-edit"'+(editState.saving?" disabled":"")+'>'+(editState.saving?"保存中…":"保存")+'</button><button class="link" data-action="cancel-edit"'+(editState.saving?" disabled":"")+'>取消</button></td>'
      :'<td><button class="link" data-action="edit">编辑</button><button class="link danger" data-action="remove">移除</button></td>';
    return '<tr data-rid="'+esc(m.rid)+'"><td><div class="person"><span class="avatar">'+esc(Array.from(name)[0])+'</span>'+
      '<div><b>'+esc(name)+'</b><small>'+esc(m.id)+'</small></div></div></td><td>'+link+'</td>'+roleCell+typeCell+actions+'</tr>';
  }).join("")||'<tr><td colspan="5" style="text-align:center;padding:44px;color:var(--muted)">'+
    (!units.length?"请先在组织管理中新建组织":members.length?(uid?"该组织暂无成员":"未找到成员"):"暂未添加成员")+'</td></tr>';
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
      (exists?"<small>已加入</small>":"")+'</label>';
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
  if(!ids.length)throw Error("请选择成员");
  if(new Set(ids).size!==ids.length||ids.some(id=>duplicate(uid,id)))throw Error("同一组织不能重复添加成员");
  const done=[];
  for(const id of ids){
    try{
      await write(MB,"add",null,memberFields(uid,id,role,type));
      done.push(id);
    }catch(error){
      if(!done.length&&!error.message.includes("结果未知"))throw error;
      return {message:"已添加 "+done.length+" 人，在「"+displayName(id)+"」处停止。"+error.message+"。其余未提交，请核对后再操作。",bad:true};
    }
  }
  return {message:"已添加 "+done.length+" 名成员",check:()=>done.every(id=>duplicate(uid,id))};
}
function editMember(m,batch=false){
  const chosen=activeUnit;
  const fixedUnit=unitFor(chosen)?chosen:(units.length===1?units[0].id:"");
  /* When organization is fixed (entered from organization page), assign to current organization directly and hide organization selector */
  const orgField=(m||fixedUnit)?"":'<label>所属组织<select id="org" required><option value="">请选择组织</option>'+unitOptions("")+'</select></label>';
  const who=m?'<p>成员　<b>'+esc(displayName(m.person))+'</b> · '+esc(m.id)+'</p>':
    batch?'<div><p>选择成员</p><div id="roster"></div><small>所选成员共用下方角色和类型。</small></div>':
    '<label>成员<select id="person" required><option value="">请选择成员</option>'+personOptions()+'</select></label>';
  dialog(m?"编辑成员":batch?"批量新增成员":"新增成员",
    orgField+who+
    '<label>角色<input id="role" value="'+esc(m?.role)+'" placeholder="选填"></label>',
    m?"保存修改":batch?"确认批量添加":"确认添加",async()=>{
      const orgEl=$("org");
      const dest=m?m.unit:(fixedUnit||(orgEl?orgEl.value:""));
      const role=$("role").value.trim(),type=m?(m.type||""):"";
      if(!unitFor(dest))throw Error(m?"原组织不存在，请先核对成员归属":"请选择有效的组织");
      let result;
      if(m){
        const fields=memberFields(dest,m.person,role,type,m);
        if(!fields.length)return;
        await write(MB,"edit",m.rid,fields);
        result={message:"已更新成员",check:()=>members.some(x=>x.rid===m.rid&&x.unit===dest&&x.role===role&&x.type===type)};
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
    await refresh("已更新成员",()=>members.some(x=>x.rid===m.rid&&x.role===role&&x.type===type));
  }catch(error){
    if(error.message.includes("结果未知")){
      editState=null;
      editSaving=false;
      await refresh(error.message,null,true);
      return;
    }
    if(editState)editState.saving=false;
    renderRows();
    notify("更新失败："+error.message,true);
    editSaving=false;
    return;
  }
  editSaving=false;
}
function removeMember(m){
  if(isOwner(m))return notify("该成员是组织负责人，请先在组织管理更换或清空负责人。",true);
  dialog("移除成员",'<p>确认将「'+esc(displayName(m.person))+'」移出「'+esc(unitFor(m.unit)?.name||m.unit)+'」？仅移除本条成员关系，账号与历史业务记录保留。</p>',
    "确认移除",async()=>{
      await write(MB,"delete",m.rid);
      return {message:"已移除成员",check:()=>!members.some(x=>x.rid===m.rid)};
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
    if(target){target.classList.remove("hidden");target.textContent="将加入："+(unitFor(fixedUnit)?.name||fixedUnit)+" · "+fixedUnit;}
  }else{
    if(orgField)orgField.classList.remove("hidden");
    if(target){target.classList.add("hidden");target.textContent="";}
    const orgEl=$("amOrg");
    if(orgEl)orgEl.innerHTML=option("","请选择组织","")+unitOptions("");
  }
  const personEl=$("amPerson");
  if(personEl)personEl.innerHTML=option("","请选择成员","")+personOptions();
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
  if(!unitFor(dest)){errEl.textContent="请选择有效的组织";return;}
  if(!person){errEl.textContent="请选择成员";return;}
  saving=true;
  $("addMemberForm").inert=true;
  $("amCancel").disabled=$("amSubmit").disabled=true;
  $("amSubmit").textContent="添加中…";
  try{
    const result=await addPeople(dest,[person],role,"");
    if(result&&result.bad){errEl.textContent=result.message;return;}
    closeAddMemberPanel();
    setFilter(dest);
    await refresh(result?result.message:"已添加 1 名成员",result?result.check:null,result&&result.bad);
  }catch(error){
    errEl.textContent="添加失败："+error.message;
    if(error.message.includes("结果未知")){
      closeAddMemberPanel();
      await refresh(error.message,null,true);
    }
  }finally{
    saving=false;
    $("addMemberForm").inert=false;
    $("amCancel").disabled=$("amSubmit").disabled=false;
    $("amSubmit").textContent="确认添加";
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
