const D = __DATA_JSON__;
const C = D.prices, F = C.fields;
const ADD_PATH = "/internal/lowcode/normal/app/table/record/add";
const EDIT_PATH = "/internal/lowcode/normal/app/table/record/edit";
const $ = id => document.getElementById(id);

let contracts = new Map(), subjects = [], billings = [], billInfo = new Map(), billByFid = new Map(), pickTree = [];
let projectNames = new Map(), projectList = [];
let activeCid = "", activeSubject = "", activeBill = "";
let lineBillId = "", submitting = false, toastTimer = 0;
let editLineId = "", editLine = {unit:"",price:""};

function esc(v){return String(v==null?"":v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
/* cards.js */
function money(v){return "¥" + (Number(v)||0).toFixed(2);}
function setConn(text, kind){
  const box=$("connText"), host=box.parentElement;
  const quiet=!text||text.indexOf("Connected")===0;
  host.classList.toggle("hidden",quiet);
  if(quiet)return;
  box.textContent=text;$("connDot").className="dot"+(kind?" "+kind:"");
}
function toast(msg, bad){
  const t=$("toast"); t.textContent=msg; t.className="toast"+(bad?" err":"");
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.classList.add("hidden"),3600);
}
const REQUEST_TIMEOUT = 12000;
/* api.js */
function cmpCode(a,b){
  const pa=String(a||"").split("-"),pb=String(b||"").split("-");
  for(let i=0;i<Math.max(pa.length,pb.length);i++){
    const x=pa[i],y=pb[i];
    if(x===undefined)return -1; if(y===undefined)return 1;
    if(/^\d+$/.test(x)&&/^\d+$/.test(y)){if(Number(x)!==Number(y))return Number(x)-Number(y);}
    else if(x!==y){return x<y?-1:1;}
  }
  return 0;
}
function buildIndex(){
  const byCode=new Map();
  subjects.forEach(s=>{if(s.code&&!byCode.has(s.code))byCode.set(s.code,s);});
  const roots=[];
  byCode.forEach((node,code)=>{node.children=[];node.bills=[];});
  byCode.forEach((node,code)=>{
    const p=code.includes("-")?code.slice(0,code.lastIndexOf("-")):"";
    if(p&&p!==code&&byCode.has(p))byCode.get(p).children.push(node);
    else roots.push(node);
  });
  billings.forEach(b=>{const host=byCode.get(b.code);if(host)host.bills.push(b);});
  billInfo=new Map();
  billByFid=new Map();
  const seen=new WeakSet();
  function walk(node,path){
    if(seen.has(node))return; seen.add(node);
    node.children.sort((a,b)=>cmpCode(a.code,b.code));
    node.bills.sort((a,b)=>a.name.localeCompare(b.name,"zh"));
    const next=path.concat(node.name);
    node.bills.forEach(b=>{b.path=next;billInfo.set(b.id,b);if(b.fid)billByFid.set(b.fid,b);});
    node.children.forEach(c=>walk(c,next));
  }
  roots.sort((a,b)=>cmpCode(a.code,b.code)).forEach(r=>walk(r,[]));
  billings.forEach(b=>{
    if(billInfo.has(b.id))return;
    const obj=Object.assign({},b,{path:[b.subject||"Uncategorized"]});
    billInfo.set(b.id,obj);
    if(b.fid)billByFid.set(b.fid,obj);
  });
  pickTree=roots;
}
function billOf(idOrFid){return billInfo.get(idOrFid)||billByFid.get(idOrFid)||null;}
function subjectNameOf(bill,fallback){
  if(!bill)return fallback||"—";
  if(bill.subject)return bill.subject;
  const p=bill.path||[];
  return p.length?p[p.length-1]:(fallback||"—");
}
function buildContracts(rows){
  const m=new Map();
  rows.forEach(r=>{if(!r.cid)return;if(!m.has(r.cid))m.set(r.cid,[]);m.get(r.cid).push(r);});
  m.forEach(list=>list.sort((a,b)=>cmpCodeLike(a.bid,b.bid)||a.unit.localeCompare(b.unit,"zh")));
  return new Map([...m.entries()].sort((a,b)=>compare(a[0],b[0])));
}
function cmpCodeLike(a,b){const x=String(a||""),y=String(b||"");return x<y?-1:x>y?1:0;}
async function loadAll(silent){
  if(!silent)$("skeleton").classList.remove("hidden");
  $("errBar").classList.add("hidden");
  if(!silent)setConn("Loading…","");
  try{
    const [catalog, projects]=await Promise.all([priceCatalog(),readRows(D.projects)]);
    subjects=catalog.subjects;
    billings=[...catalog.bills.values()];
    buildIndex();
    contracts=buildContracts(catalog.lines);
    const projectFields=D.projects.fields;
    projectNames=new Map();projectList=[];
    projects.forEach(row=>{
      const fields=mapOf(row),id=textOf(fields[projectFields.project_id]).trim();
      if(!id)return;
      const name=textOf(fields[projectFields.project]).trim()||id;
      projectNames.set(id,name);
      projectList.push({id:id,name:name});
    });
    const all=[...contracts.values()].flat();
    const bids=new Set(all.map(r=>r.bid));
    $("stats").innerHTML='<span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7q0-2 2-2h5l2 2h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2zM3 11h18"/></svg>Signed projects <b>'+projectList.length+'</b></span>'
      +'<span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9M12 3v9h9"/></svg>Priced <b>'+contracts.size+'</b></span>'
      +'<span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/></svg>Pricing details <b>'+all.length+'</b></span>'
      +'<span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10V4h6l10 10-6 6zM8 8h.01"/></svg>Billing item <b>'+bids.size+'</b></span>';
    render();setConn("Connected · ready to view and add","");
  }catch(e){showError("Failed to load: "+e.message);setConn("Connection error","err");}
  finally{$("skeleton").classList.add("hidden");}
}
function showError(msg){$("errBar").textContent=msg;$("errBar").classList.remove("hidden");}
function projectLabel(cid){return projectNames.get(cid)||cid;}
function pidDesc(a,b){return String(b).localeCompare(String(a),"zh-Hans-CN",{numeric:true});}
function render(){
  searchText.clear();
  const cards=[];
  const ids=[...new Set([...projectList.map(p=>p.id),...contracts.keys()])].sort(pidDesc);
  ids.forEach(cid=>{
    const rows=contracts.get(cid)||[];
    searchText.set(cid,[cid,projectLabel(cid)].concat(rows.flatMap(r=>[r.bill,r.subject,r.unit])).join(" ").toLowerCase());
    const units=new Set(rows.map(r=>r.unit).filter(Boolean)).size;
    const bills=new Set(rows.map(r=>r.bid)).size;
    cards.push('<article class="cust-card" tabindex="0" data-card="'+esc(cid)+'">'+
      '<div class="cust-head"><h3>'+esc(projectLabel(cid))+'</h3>'+(rows.length?'<span class="chip">'+rows.length+' pricing rows</span>':'<span class="chip plain">Not priced</span>')+'</div>'+
      '<p class="cust-meta">'+esc(cid)+' · '+bills+' billing items</p>'+
      '<p class="cust-meta">'+units+' sub-items</p>'+
      '<div class="cust-foot"><span class="cust-ops"><button type="button" class="icon-btn" data-open="'+esc(cid)+'"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4"/></svg>View details</button></span></div></article>');
  });
  $("cards").innerHTML=cards.join("");
  $("empty").textContent=ids.length?"No matching projects · try another keyword":"No signed projects yet · sign projects in Project first";
  filterCards();
  if(activeCid)renderDetail(activeCid);
}
function rowSubject(r){const b=billOf(r.bid);return (b&&b.path&&b.path[b.path.length-1])||subjectNameOf(b,r.subject)||"Uncategorized";}
function renderDetail(cid){
  activeCid=cid;const rows=contracts.get(cid)||[];
  $("dpCid").textContent=projectLabel(cid);
  $("dpMeta").innerHTML=[esc(cid),rows.length+" details",new Set(rows.map(r=>r.bid)).size+" billing items"].map(x=>'<span>'+x+'</span>').join('<span> · </span>');
  $("detailSummary").innerHTML=[["Project ID",cid],["Pricing details",rows.length],["Billing item",new Set(rows.map(r=>r.bid)).size],["Sub item",new Set(rows.map(r=>r.unit).filter(Boolean)).size]]
    .map(([k,v])=>'<div class="summary-item"><span>'+esc(k)+'</span><strong title="'+esc(v)+'">'+esc(v)+'</strong></div>').join("");
  // Details: flatten all pricing rows, keep only billing sub-item and unit price
  const shown=rows.slice().sort((a,b)=>String(a.unit||"").localeCompare(String(b.unit||""),"zh"));
  if(editLineId&&!shown.some(r=>r.id===editLineId))editLineId="";
  let body="";
  shown.forEach(r=>{
    if(editLineId===r.id){
      body+='<tr class="dedit" data-row="'+esc(r.id)+'">';
      body+='<td><input data-el="unit" placeholder="Sub item" value="'+esc(editLine.unit)+'"></td>';
      body+='<td><input class="di-price" data-el="price" type="number" min="0.01" step="0.01" value="'+esc(editLine.price)+'"></td>';
      body+='<td><div class="dedit-act"><button class="btn sm primary" data-el-save>Save</button>'
        +'<button class="btn sm" data-el-cancel>Cancel</button></div></td></tr>';
      return;
    }
    body+='<tr data-row="'+esc(r.id)+'">';
    body+='<td class="dunit">'+esc(r.unit||"No billing sub-item")+'</td>';
    body+='<td class="dprice">'+money(r.price)+'</td>';
    body+='<td><div class="row-act"><button class="btn sm" data-row-edit="'+esc(r.id)+'">Edit</button>'
      +'</div></td></tr>';
  });
  $("dGroups").innerHTML=rows.length
    ?('<table class="dtable"><thead><tr><th>Sub item</th><th>Unit price</th><th>Actions</th></tr></thead><tbody>'+body+'</tbody></table>')
    :'<div class="empty">No pricing details yet · click "+ Add pricing row" at top right to start</div>';
  if(editLineId){const inp=$("dGroups").querySelector('[data-el="unit"]');if(inp)inp.focus();}
}
function startEditLine(id){
  const r=(contracts.get(activeCid)||[]).find(x=>x.id===id);
  if(!r)return;
  editLineId=id;editLine={unit:r.unit,price:r.price};
  renderDetail(activeCid);
}
async function saveEditLine(){
  if(!editLineId)return;
  const r=(contracts.get(activeCid)||[]).find(x=>x.id===editLineId);
  if(!r)return;
  const unit=String(editLine.unit||"").trim(),price=Number(editLine.price);
  if(!unit){toast("Fill in the sub-item",true);return;}
  if(!Number.isFinite(price)||!(price>0)){toast("Unit price must be greater than 0",true);return;}
  if((contracts.get(activeCid)||[]).some(x=>x.id!==r.id&&x.bid===r.bid&&x.unit===unit)){
    toast("This sub-item already exists under the billing item",true);return;
  }
  try{
    await api(EDIT_PATH,C,editPayload({_id:r.id,cid:activeCid,b:billOf(r.bid)||{fid:r.bid,name:r.bill,subject:rowSubject(r)},unit:unit,price:price}));
    editLineId="";toast("Saved");await loadAll(true);
  }catch(e){toast("Save failed: "+e.message,true);}
}
function openDetail(cid, noHash){
  if(!cid)return;
  toggleAddPop(false);
  renderDetail(cid);
  $("topBar").classList.add("hidden");
  $("galleryView").classList.add("hidden");
  $("detailView").classList.remove("hidden");
  window.scrollTo({top:0,behavior:"smooth"});
  const want="#c="+encodeURIComponent(cid);
  if(!noHash&&location.hash!==want)history.pushState(null,"",want);
}
function closeDetail(noHash){
  toggleAddPop(false);
  activeCid="";activeSubject="";activeBill="";editLineId="";
  $("topBar").classList.remove("hidden");
  $("detailView").classList.add("hidden");
  $("galleryView").classList.remove("hidden");
  if(!noHash&&location.hash)history.pushState(null,"",location.pathname+location.search);
}
function syncFromHash(){
  const m=/^#c=(.+)$/.exec(location.hash||"");
  if(m){openDetail(decodeURIComponent(m[1]),true);}else{closeDetail(true);}
}
window.addEventListener("popstate",syncFromHash);

/* Add pricing row on detail page: small popover next to button, only billing sub-item and unit price */
function billLabel(id){
  const b=billOf(id);
  if(!b)return id;
  const subject=subjectNameOf(b,"");
  return subject&&subject!==b.name&&!String(b.name).includes(subject)?subject+" / "+b.name:b.name;
}
function lineBillOptions(cid){
  const rows=contracts.get(cid)||[];
  const own=[...new Set(rows.map(r=>r.bid))];
  const ids=own.length?own:billings.map(b=>b.id);
  return ids.map(id=>({id:id,label:billLabel(id)})).sort((a,b)=>a.label.localeCompare(b.label,"zh"));
}
function toggleAddPop(open){
  const pop=$("addPop"), btn=$("btnAddLine");
  if(!pop)return;
  const next=open===undefined?pop.classList.contains("hidden"):open;
  if(!next){pop.classList.add("hidden");btn.setAttribute("aria-expanded","false");return;}
  const cid=activeCid;if(!cid)return;
  const options=lineBillOptions(cid);
  if(!options.length){toast("No billing items available",true);return;}
  $("lineBill").innerHTML=options.map(o=>'<option value="'+esc(o.id)+'">'+esc(o.label)+'</option>').join("");
  const keep=(contracts.get(cid)||[]).find(r=>activeBill&&rowSubject(r)===activeBill);
  lineBillId=keep?keep.bid:options[0].id;
  $("lineBill").value=lineBillId;
  $("popBillWrap").classList.toggle("hidden",options.length<2);
  $("lineUnit").value="";$("linePrice").value="";$("lineHint").textContent="";
  pop.classList.remove("hidden");btn.setAttribute("aria-expanded","true");
  $("lineUnit").focus();
}
function collectLineRow(){
  const b=billOf(lineBillId);
  if(!b)throw new Error("Choose a billing item");
  const unit=$("lineUnit").value.trim(),price=Number($("linePrice").value);
  if(!unit)throw new Error("Fill in the sub-item");
  if(!Number.isFinite(price)||!(price>0))throw new Error("Unit price must be greater than 0");
  if((contracts.get(activeCid)||[]).some(r=>r.bid===b.fid&&r.unit===unit))throw new Error("This sub-item already exists under the billing item");
  return {cid:activeCid,b:b,unit:unit,price:price};
}
function payloadFor(row){
  return {appName:C.app_name,tableName:C.table_name,record:{payloadFieldList:[
    {name:F.project,value:[{text:row.cid,type:"text"}]},
    {name:F.item_id,value:[{text:row.b.fid,type:"text"}]},
    {name:F.item,value:[{text:row.b.name,type:"text"}]},
    {name:F.unit,value:[{text:row.unit,type:"text"}]},
    {name:F.price,value:Number(row.price)}
  ]}};
}
function editPayload(row){
  const base=payloadFor(row).record.payloadFieldList.filter(f=>[F.unit,F.price].includes(f.name));
  return {appName:C.app_name,tableName:C.table_name,record:{id:row._id,payloadFieldList:base}};
}
async function submitLine(){
  if(submitting)return;
  const btn=$("lineSubmit"), hint=$("lineHint");
  hint.textContent="";
  let row;
  try{row=collectLineRow();}catch(e){hint.textContent=e.message;return;}
  submitting=true;btn.disabled=true;btn.textContent="Adding…";
  try{
    await api(ADD_PATH,C,{record:payloadFor(row).record});
    $("lineUnit").value="";$("linePrice").value="";
    toast("Added · "+row.unit);
    await loadAll(true);
    if(!$("addPop").classList.contains("hidden"))$("lineUnit").focus();
  }catch(e){
    if(e.network){toast("Write result unknown; check project pricing",true);await loadAll(true);}
    else hint.textContent="Add failed: "+e.message;
  }finally{submitting=false;btn.disabled=false;btn.textContent="Add";}
}

$("btnAddLine").onclick=()=>toggleAddPop();
$("lineSubmit").onclick=submitLine;
$("lineBill").onchange=e=>{lineBillId=e.target.value;};
["lineUnit","linePrice"].forEach(id=>$(id).addEventListener("keydown",e=>{
  if(e.key==="Enter"){e.preventDefault();submitLine();}
  if(e.key==="Escape"){e.preventDefault();toggleAddPop(false);$("btnAddLine").focus();}
}));
$("search").oninput=filterCards;
$("cards").onkeydown=e=>{
  if(e.key==="Enter"&&e.target.matches("[data-card]"))e.target.click();
};
$("cards").onclick=e=>{
  const c=e.target.closest("[data-card]");
  if(c)openDetail(c.dataset.card);
};
$("btnBack").onclick=()=>closeDetail();
$("dGroups").onclick=e=>{
  const ed=e.target.closest("[data-row-edit]");
  if(ed){startEditLine(ed.dataset.rowEdit);return;}
  if(e.target.closest("[data-el-save]")){saveEditLine();return;}
  if(e.target.closest("[data-el-cancel]")){editLineId="";renderDetail(activeCid);return;}
};
$("dGroups").oninput=e=>{
  const t=e.target.closest("[data-el]");
  if(t&&editLineId)editLine[t.dataset.el]=t.value;
};
$("dGroups").onchange=$("dGroups").oninput;
$("dGroups").onkeydown=e=>{
  if(!editLineId)return;
  if(e.key==="Enter"){e.preventDefault();saveEditLine();}
  if(e.key==="Escape"){e.preventDefault();e.stopPropagation();editLineId="";renderDetail(activeCid);}
};
document.addEventListener("click",e=>{
  const pop=$("addPop");
  if(!pop||pop.classList.contains("hidden"))return;
  if(e.target.closest("#addPop")||e.target.closest("#btnAddLine"))return;
  toggleAddPop(false);
});
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"){
    if(!$("addPop").classList.contains("hidden")){toggleAddPop(false);$("btnAddLine").focus();return;}
    if(!$("detailView").classList.contains("hidden"))closeDetail();
  }
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){e.preventDefault();$("search").focus();}
  if(e.key.toLowerCase()==="r"&&!["INPUT","TEXTAREA"].includes(document.activeElement.tagName))loadAll(false);
});
if(location.hash)syncFromHash();
loadAll();
