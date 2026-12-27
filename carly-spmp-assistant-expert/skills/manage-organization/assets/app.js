const DATA = __DATA_JSON__;
__DIRECTORY_JS__
__API_JS__

function duplicateName(name,rid){
  return units.some(u=>u.rid!==rid && u.name.trim().toLowerCase()===name.trim().toLowerCase());
}
function render(){
  $("add").disabled=false;
  badges([["组织",units.length],["成员",new Set(members.map(m=>m.person).filter(Boolean)).size]]);
  const counts=new Map();
  for(const m of members)counts.set(m.unit,(counts.get(m.unit)||0)+1);
  const q=$("search").value.trim().toLowerCase();
  const list=units.filter(u=>[u.name,u.id,displayName(u.owner)].join(" ").toLowerCase().includes(q));
  $("cards").innerHTML=list.map(u=>{
    const count=counts.get(u.id)||0;
    const href=u.id?'../members/?unit='+encodeURIComponent(u.id):"";
    const editBtn='<button type="button" class="edit-org" data-edit-org="'+esc(u.rid)+'" title="编辑组织" aria-label="编辑组织">'+
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.2 2.8l2 2L6 12H4v-2l7.2-7.2z"/></svg>编辑组织</button>';
    return '<article data-rid="'+esc(u.rid)+'" data-unit="'+esc(u.id||"")+'" data-href="'+esc(href)+'" tabindex="0" class="'+(unitParam&&[u.id,u.name].includes(unitParam)?"selected":"")+'">'+
      '<div class="head"><div class="person"><span class="avatar">'+esc(Array.from(u.name)[0]||"组")+'</span>'+
      '<div><h2>'+esc(u.name||"未命名组织")+'</h2><small>'+esc(u.id||"编号生成中")+'</small></div></div></div>'+
      '<dl><dt>负责人</dt><dd>'+esc(displayName(u.owner))+'</dd><dt>备注</dt><dd>'+esc(u.note||"—")+'</dd></dl>'+
      '<div class="foot"><span class="sub">'+count+' 名成员</span>'+editBtn+'</div></article>';
  }).join("")||'<div class="empty">'+(q?"未找到匹配的组织":"暂无组织，点击「新建组织」开始。")+'</div>';
  if(unitParam&&!q)document.querySelector(".selected")?.scrollIntoView({block:"nearest"});
}
function editUnit(u){
  dialog(u?"编辑组织":"新建组织",
    '<label>组织名称<input id="name" autofocus required value="'+esc(u?.name)+'" placeholder="填写组织名称"></label>'+
    '<label>负责人<select id="owner">'+option("","未设置",u?.owner)+personOptions(u?.owner)+'</select></label>'+
    '<label>备注<textarea id="note" rows="3" placeholder="选填">'+esc(u?.note)+'</textarea></label>',
    u?"保存修改":"新建组织",async()=>{
      const name=$("name").value.trim(),owner=$("owner").value,note=$("note").value.trim();
      if(!name)throw Error("请输入组织名称");
      if(duplicateName(name,u?.rid))throw Error("该组织名称已存在");
      const fields=[];
      if(name!==u?.name)fields.push(field(UF.unit,inputText(name)));
      if(owner!==(u?.owner||""))fields.push(field(UF.owner,userValue(owner)));
      if(note!==(u?.note||""))fields.push(field(UF.note,inputText(note)));
      if(!fields.length)return;
      await write(U,u?"edit":"add",u?.rid,fields);
      $("search").value="";
      return {message:u?"已更新组织":"已新建组织",check:()=>units.some(x=>(!u||x.rid===u.rid)&&x.name===name&&x.owner===owner&&x.note===note)};
    });
}
function deleteUnit(u){
  if(members.some(m=>m.unit===u.id))return notify("该组织仍有成员，请先移除或调走成员。",true);
  dialog("删除组织",'<p>确认删除「'+esc(u.name)+'」（'+esc(u.id)+'）？删除后不可恢复。</p>',"确认删除",async()=>{
    await write(U,"delete",u.rid);
    return {message:"已删除组织",check:()=>!units.some(x=>x.rid===u.rid)};
  },true);
}
function openUnitMembers(card){
  if(!card)return;
  const href=card.dataset.href||"";
  if(href){location.href=href;return;}
  const unitId=card.dataset.unit||"";
  if(unitId)location.href="../members/?unit="+encodeURIComponent(unitId);
}
$("cards").onclick=e=>{
  const editBtn=e.target.closest("[data-edit-org]");
  if(editBtn){
    const u=units.find(x=>x.rid===editBtn.dataset.editOrg);
    if(u)openEditOrgPanel(u,editBtn);
    return;
  }
  if(e.target.closest("a,button"))return;
  openUnitMembers(e.target.closest("article[data-rid]"));
};
$("cards").onkeydown=e=>{
  if(e.key!=="Enter"&&e.key!==" ")return;
  if(e.target.closest("a,button"))return;
  const card=e.target.closest("article[data-rid]");
  if(!card)return;
  e.preventDefault();
  openUnitMembers(card);
};
let orgPanelAnchor=null, editOrgTarget=null;
function positionCreatePanel(){
  const panel=$("createPanel"),btn=orgPanelAnchor||$("add");
  if(!panel||panel.classList.contains("hidden"))return;
  const vw=window.innerWidth||1024,vh=window.innerHeight||768;
  const w=Math.min(340,Math.max(260,vw-24));
  const r=btn&&btn.getBoundingClientRect?btn.getBoundingClientRect():{right:vw-16,bottom:64,left:vw-16};
  const preferRight=r.right!==undefined?r.right:vw-16;
  const left=Math.max(12,Math.min(vw-w-12,preferRight-w));
  panel.style.width=w+"px";
  panel.style.left=Math.round(left)+"px";
  const h=panel.offsetHeight||320;
  let top=(r.bottom!==undefined?r.bottom:64)+8;
  if(top+h>vh-12)top=Math.max(12,vh-h-12);
  panel.style.top=Math.round(top)+"px";
}
function openCreatePanel(){
  if(busy)return;
  const panel=$("createPanel");
  if(!panel)return;
  editOrgTarget=null;orgPanelAnchor=$("add");
  $("orgPanelTitle").textContent="新建组织";
  $("orgPanelSub").textContent="填写以下信息，名称必填且唯一。";
  $("orgNameLabel").textContent="组织名称";
  $("createSubmit").textContent="新建组织";
  panel.setAttribute("aria-label","新建组织");
  panel.classList.remove("hidden");
  positionCreatePanel();
  $("add").setAttribute("aria-expanded","true");
  $("cName").value="";
  $("cNote").value="";
  $("cOwner").innerHTML=option("","未设置","")+personOptions("");
  $("createError").textContent="";
  const nameEl=$("cName");
  if(nameEl&&nameEl.focus)try{nameEl.focus()}catch(e){}
}
function openEditOrgPanel(u,btn){
  if(!u||busy||saving)return;
  const panel=$("createPanel");
  if(!panel)return;
  editOrgTarget=u;orgPanelAnchor=btn||null;
  $("orgPanelTitle").textContent="编辑组织";
  $("orgPanelSub").textContent="编号："+(u.id||"生成中")+" · 可修改组织代号（名称）、负责人和备注";
  $("orgNameLabel").textContent="组织代号 / 名称";
  $("createSubmit").textContent="保存修改";
  panel.setAttribute("aria-label","编辑组织");
  $("cName").value=u.name||"";
  $("cNote").value=u.note||"";
  $("cOwner").innerHTML=option("","未设置",u.owner||"")+personOptions(u.owner||"");
  $("createError").textContent="";
  panel.classList.remove("hidden");
  positionCreatePanel();
  const nameEl=$("cName");
  if(nameEl&&nameEl.focus)try{nameEl.focus();if(nameEl.select)nameEl.select()}catch(e){}
}
function closeCreatePanel(){
  const panel=$("createPanel");
  if(!panel)return;
  panel.classList.add("hidden");
  $("add").setAttribute("aria-expanded","false");
  orgPanelAnchor=null;editOrgTarget=null;
}
if(typeof window!=="undefined"&&window.addEventListener){
  window.addEventListener("resize",()=>{const p=$("createPanel");if(p&&!p.classList.contains("hidden"))positionCreatePanel()});
  window.addEventListener("scroll",()=>{const p=$("createPanel");if(p&&!p.classList.contains("hidden"))positionCreatePanel()},{passive:true});
}
document.addEventListener("click",e=>{
  const panel=$("createPanel");
  if(!panel||panel.classList.contains("hidden"))return;
  if(e.target.closest&&(e.target.closest("#createPanel")||e.target.closest("#add")||e.target.closest("[data-edit-org]")))return;
  closeCreatePanel();
});
document.addEventListener("keydown",e=>{
  if(e.key!=="Escape"||saving)return;
  const panel=$("createPanel");
  if(panel&&!panel.classList.contains("hidden"))closeCreatePanel();
});
async function submitCreatePanel(event){
  if(event)event.preventDefault();
  if(saving||busy)return;
  const edit=editOrgTarget;
  const nameEl=$("cName"),ownerEl=$("cOwner"),noteEl=$("cNote"),errEl=$("createError");
  const name=nameEl.value.trim(),owner=ownerEl.value,note=noteEl.value.trim();
  errEl.textContent="";
  if(!name){errEl.textContent="请输入"+(edit?"组织代号":"组织名称");try{nameEl.focus()}catch(e){}return;}
  const dup=duplicateName(name,edit?edit.rid:undefined);
  if(dup){errEl.textContent="该组织"+(edit?"代号":"名称")+"已存在";try{nameEl.focus()}catch(e){}return;}
  let fields=[];
  if(edit){
    if(name!==(edit.name||""))fields.push(field(UF.unit,inputText(name)));
    if(owner!==(edit.owner||""))fields.push(field(UF.owner,userValue(owner)));
    if(note!==(edit.note||""))fields.push(field(UF.note,inputText(note)));
    if(!fields.length){closeCreatePanel();return;}
  }else{
    fields.push(field(UF.unit,inputText(name)));
    if(owner)fields.push(field(UF.owner,userValue(owner)));
    if(note)fields.push(field(UF.note,inputText(note)));
  }
  saving=true;
  $("createForm").inert=true;
  $("createCancel").disabled=$("createSubmit").disabled=true;
  $("createSubmit").textContent=edit?"保存中…":"创建中…";
  try{
    await write(U,edit?"edit":"add",edit?edit.rid:undefined,fields);
    if(!edit)$("search").value="";
    closeCreatePanel();
    if(edit){
      await refresh("已更新组织",()=>units.some(x=>x.rid===edit.rid&&x.name===name&&x.owner===owner&&x.note===note));
    }else{
      await refresh("已新建组织",()=>units.some(x=>x.name===name&&x.owner===owner&&x.note===note));
    }
  }catch(error){
    errEl.textContent=error.message;
    if(error.message.includes("结果未知")){
      closeCreatePanel();
      await refresh(error.message,null,true);
    }
  }finally{
    saving=false;
    $("createForm").inert=false;
    $("createCancel").disabled=$("createSubmit").disabled=false;
    $("createSubmit").textContent="新建组织";
    if(editOrgTarget)$("createSubmit").textContent="保存修改";
  }
}
$("search").oninput=render;
$("add").onclick=()=>{if(!busy)openCreatePanel()};
$("createCancel").onclick=closeCreatePanel;
$("createForm").onsubmit=submitCreatePanel;
init();
