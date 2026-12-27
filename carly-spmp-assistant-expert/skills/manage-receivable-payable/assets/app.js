const D = __DATA_JSON__;
const A = D.ledger;
const ADD_PATH = "/internal/lowcode/normal/app/table/record/add";
const EDIT_PATH = "/internal/lowcode/normal/app/table/record/edit";
const $ = id => document.getElementById(id);
const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];

let araps=new Map(), subjectNames=new Map(), childrenByRoot=new Map();
let projectMeta=new Map();   /* cid → {customer, name, unit}, from the contracted projects table */
let billingByFid=new Map();
let activeCid="";
let activeL1="", activeSubj="", activeSide="", createState=null, calCursor=null, selectedDate="", dueEditId="";
let toastTimer=null;

function esc(v){return String(v==null?"":v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
/* cards.js */
const formatAmount = new Intl.NumberFormat("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2}).format;
function money(v){return "¥" + (Number(v)||0).toFixed(2);}
function cardMoney(v){
  const n=Math.round((Number(v)||0)*100)/100;
  return "¥"+formatAmount(n);
}
function sumRows(rows){
  const s={rec:0,recPaid:0,pay:0,payPaid:0,recN:0,payN:0};
  rows.forEach(r=>{
    const amt=r.amount, paid=r.paid;
    if(r.kind==="应付"){s.pay+=amt;s.payPaid+=paid;s.payN++;}
    else{s.rec+=amt;s.recPaid+=paid;s.recN++;}
  });
  return s;
}
function pct(paid,total){return total>0?Math.max(0,Math.min(100,paid/total*100)):0;}
function todayStr(){const d=new Date();return d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate());}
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
/* match.js */
function cmpStr(a,b){const x=String(a||""),y=String(b||"");return x<y?-1:x>y?1:0;}
function buildAraps(rows){
  const m=new Map();
  rows.forEach(r=>{if(!r.cid)return;if(!m.has(r.cid))m.set(r.cid,[]);m.get(r.cid).push(r);});
  m.forEach(list=>list.sort((a,b)=>cmpStr(a.deadline,b.deadline)||cmpStr(a.bid,b.bid)));
  return new Map([...m.entries()].sort((a,b)=>compare(a[0],b[0])));
}
/* Receivable list is laid out over the whole "Contracted Projects" table: projects without ledger entries show 0 */
async function addAllProjects(){
  const cfg=D.projects;
  if(!cfg||!cfg.table_name)return;
  const idField=cfg.fields&&cfg.fields.project_id;
  if(!idField)return;
  try{
    const rows=await readRows(cfg);
    const f=cfg.fields;
    rows.forEach(row=>{
      const map=mapOf(row);
      const cid=textOf(map[idField]).trim();
      if(!cid)return;
      projectMeta.set(cid,{
        customer:textOf(map[f.customer]).trim(),
        name:textOf(map[f.project]).trim(),
        unit:textOf(map[f.unit]).trim()
      });
      if(!araps.has(cid))araps.set(cid,[]);
    });
    araps=new Map([...araps.entries()].sort((a,b)=>compare(a[0],b[0])));
  }catch(e){/* If contracted projects fail to load, fall back to only projects with entries; page is not blocked */}
}
async function loadAll(silent){
  if(!silent)$("skeleton").classList.remove("hidden");
  $("errBar").classList.add("hidden");
  if(!silent)setConn("Loading…","");
  try{
    const {catalog,records}=await loadAccounts();
    const subjectRows=catalog.subjects.sort((a,b)=>compare(a.code,b.code));
    subjectNames=new Map(subjectRows.map(s=>[s.code,s.name]));
    childrenByRoot=new Map();
    for(const {code,name} of subjectRows){
      if(!name)continue;
      const root=subjectNames.get(code.split("-")[0]);
      if(!root)continue;
      if(!childrenByRoot.has(root))childrenByRoot.set(root,new Set());
      if(code.includes("-"))childrenByRoot.get(root).add(name);
    }
    billingByFid=catalog.bills;
    araps=buildAraps(records);
    for(const line of catalog.lines){
      if(line.cid&&!araps.has(line.cid))araps.set(line.cid,[]);
    }
    await addAllProjects();
    $("summary").textContent=araps.size+" projects · "+records.filter(r=>r.cid).length+" cash entries";
    render();setConn("Connected · ready to create entries","");
    return true;
  }catch(e){showError("Failed to load: "+e.message);setConn("Connection error","err");return false;}
  finally{$("skeleton").classList.add("hidden");}
}
function showError(msg){$("errBar").textContent=msg;$("errBar").classList.remove("hidden");}
function render(){
  searchText.clear();
  const cards=[];
  araps.forEach((rows,cid)=>{
    const meta=projectMeta.get(cid)||{};
    searchText.set(cid,[cid,meta.customer,meta.name,meta.unit].concat(rows.flatMap(r=>[r.bill,r.subject,r.code,r.item,r.kind])).join(" ").toLowerCase());
    const s=sumRows(rows), recPct=pct(s.recPaid,s.rec), payPct=pct(s.payPaid,s.pay);
    const metaHtml=(meta.customer||meta.name||meta.unit)
      ?'<div class="card-meta">'
        +(meta.customer?'<span><i>Customer</i>'+esc(meta.customer)+'</span>':'')
        +(meta.name?'<span><i>Project</i>'+esc(meta.name)+'</span>':'')
        +(meta.unit?'<span><i>Delivery unit</i>'+esc(meta.unit)+'</span>':'')
        +'</div>'
      :'';
    cards.push('<div class="card" role="button" tabindex="0" data-card="'+esc(cid)+'">'
      +'<div class="card-top"><span class="cid">'+esc(cid)+'</span><span class="cnum">'+rows.length+' details</span></div>'
      +metaHtml
      +'<div class="amounts">'
      +'<div class="cblock"><div class="crow"><span class="clabel">Receivable<small>'+s.recN+' entries</small></span><b class="cval">'+cardMoney(s.rec)+'</b></div>'
      +'<div class="crow sub"><span class="clabel">Received</span><b class="cval">'+cardMoney(s.recPaid)+'</b></div>'
      +'<div class="cbar"><i style="width:'+recPct.toFixed(1)+'%"></i></div></div>'
      +'<div class="cblock pay"><div class="crow"><span class="clabel">Payable<small>'+s.payN+' entries</small></span><b class="cval">'+cardMoney(s.pay)+'</b></div>'
      +'<div class="crow sub"><span class="clabel">Paid</span><b class="cval">'+cardMoney(s.payPaid)+'</b></div>'
      +'<div class="cbar"><i style="width:'+payPct.toFixed(1)+'%"></i></div></div></div>'
      +'</div>');
  });
  $("cards").innerHTML=cards.join("");
  filterCards();
  if(activeCid&&araps.has(activeCid))renderDetail(activeCid);
}
function rowCodeOf(r){return r.code||((billingByFid.get(r.bid)||{}).code)||"";}
function rootNameOfRow(r){
  const code=rowCodeOf(r);
  const root=code.split("-")[0];
  return subjectNames.get(root)||root||r.subject||"Uncategorized";
}
function subjectNameOfRow(r){
  return r.subject||subjectNames.get(rowCodeOf(r))||"";
}
function progressOf(r){
  const total=r.amount, paid=r.paid;
  const p=pct(paid,total);
  return {paid,total,pct:p,label:Math.round(p)+"%"};
}
function openRecords(id){
  const row=araps.get(activeCid)?.find(r=>r.id===id);
  if(!row)return;
  const pg=progressOf(row), isRec=row.kind==="应收";
  $("rcTitle").textContent=isRec?"Receipt records":"Payment records";
  const parts=[row.subject,row.bill,row.item].filter(Boolean);
  $("rcSummary").innerHTML='<div class="rc-main">'+esc(parts.join(" · ")||"—")+'</div>'
    +'<div class="rc-meta"><span>'+esc(isRec?"Receivable":"Payable")+'</span><span> '+money(pg.total)+'</span>'
    +'<span> · </span><span>'+esc((isRec?"Received ":"Paid ")+money(pg.paid))+'</span>'
    +'<span> · </span><span>'+esc("Progress "+pg.label)+'</span></div>';
  const list=row.cash.slice().sort((a,b)=>cmpStr(a.id,b.id));
  $("rcList").innerHTML=list.length?list.map(c=>{
    const neg=c.amount<0;
    return '<div class="rc-item"><div><span class="id">'+esc(c.no||"—")+'</span>'+(c.kind?'<span class="rc-kind">'+esc(c.kind)+'</span>':"")+'</div>'
      +'<span class="amt'+(neg?" neg":"")+'">'+(neg?"-":"+")+money(Math.abs(c.amount))+'</span>'
      +(c.note?'<div class="note">'+esc(c.note)+'</div>':"")+'</div>';
  }).join(""):'<div class="rc-empty">'+(isRec?"No receipt records":"No payment records")+'</div>';
  openMask("maskRecords");
}
function pad2(n){return String(n).padStart(2,"0");}
function calendarHtml(rows){
  if(!calCursor)calCursor=new Date();
  const y=calCursor.getFullYear(), m=calCursor.getMonth();
  const days=new Date(y,m+1,0).getDate(), firstW=new Date(y,m,1).getDay();
  const prefix=y+"-"+pad2(m+1)+"-", today=todayStr();
  const byDay=new Map();
  rows.forEach(r=>{
    const d=r.deadline||"";
    if(!d.startsWith(prefix))return;
    if(!byDay.has(d))byDay.set(d,[]);
    byDay.get(d).push(r);
  });
  let cells="";
  for(let i=0;i<firstW;i++)cells+='<div class="cal-day"></div>';
  for(let d=1;d<=days;d++){
    const key=prefix+pad2(d), list=byDay.get(key)||[];
    const dots=list.map(r=>{
      const pg=progressOf(r), done=pg.pct>=100;
      const cls=done?"done":(r.kind==="应付"?"pay":"rec");
      const tip=r.kind+" · "+money(r.amount)+" · "+pg.label+" · "+(r.bill||"")+" / "+(r.item||"");
      return '<span class="cdot '+cls+'" title="'+esc(tip)+'"></span>';
    }).join("");
    const dayAttr=list.length?' data-cal-day="'+key+'"':"";
    cells+='<div class="cal-day'+(list.length?" has":"")+(key===today?" today":"")+(key===selectedDate?" selected":"")+'"'+dayAttr+'><span class="num">'+d+'</span><div class="cal-dots">'+dots+'</div></div>';
  }
  return '<section class="cal"><div class="cal-head"><span class="cal-title">'+MONTHS[m]+'<small>'+y+'</small></span>'
    +'<div class="cal-nav"><button type="button" data-cal-nav="-1" aria-label="Previous month">‹</button><button type="button" data-cal-nav="1" aria-label="Next month">›</button></div></div>'
    +'<div class="cal-week"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div>'
    +'<div class="cal-grid">'+cells+'</div>'
    +'<div class="cal-legend"><span><i class="rec"></i>Receivable open</span><span><i class="pay"></i>Payable open</span><span><i class="done"></i>Completed</span></div>'
    +'</section>';
}
function renderDetail(cid){
  activeCid=cid;
  const rows=araps.get(cid)||[], s=sumRows(rows);
  const meta=projectMeta.get(cid)||{}, name=meta.name||"";
  $("dpName").textContent=name||cid;
  $("dpName").classList.toggle("is-code",!name);
  $("dpCid").textContent=name?cid:"";
  $("dpCid").classList.toggle("hidden",!name);
  $("dpMeta").innerHTML=(meta.customer?'<span class="meta-grp"><span class="meta-lead">Customer</span><span class="meta-cust">'+esc(meta.customer)+'</span></span><i class="meta-sep"></i>':"")
    +'<span class="meta-grp"><span class="meta-lead">Income</span>'
    +'<span class="meta-pair"><b>'+cardMoney(s.rec)+'</b><i>/</i><b class="sub">'+cardMoney(s.recPaid)+'</b></span></span>'
    +'<i class="meta-sep"></i>'
    +'<span class="meta-grp"><span class="meta-lead">Expense</span>'
    +'<span class="meta-pair"><b>'+cardMoney(s.pay)+'</b><i>/</i><b class="sub">'+cardMoney(s.payPaid)+'</b></span></span>';

  activeL1="";activeSubj="";
  const recvRows=rows.filter(r=>r.kind==="应收"), payRows=rows.filter(r=>r.kind==="应付");
  if(activeSide!=="应收"&&activeSide!=="应付") activeSide=recvRows.length?"应收":(payRows.length?"应付":"应收");
  const sideRows=activeSide==="应付"?payRows:recvRows;
  const baseRows=sideRows.slice().sort((a,b)=>cmpStr(a.deadline,b.deadline)||cmpStr(a.kind,b.kind)||cmpStr(a.no,b.no));
  const shown=selectedDate?baseRows.filter(r=>r.deadline===selectedDate):baseRows;

  const head='<div class="dhead"><span>Billing sub-item</span><span>Receivable / Payable</span><span class="r">Unit price × Qty</span><span class="r">Amount</span><span class="r">Due date</span><span class="r">Progress</span></div>';
  const rowsHtml=shown.map(r=>{
    const pg=progressOf(r), kind=r.kind||"应收";
    return '<div class="drow" data-drow="'+esc(r.id)+'"><span class="dmain">'
      +'<span class="du-item">'+esc(r.item||"—")+'</span></span>'
      +'<span class="dkind '+(kind==="应付"?"pay":"rec")+'">'+esc(kind)+'</span>'
      +'<span class="dcalc">'+money(r.price)+' <i>×</i> '+esc(r.qty)+'</span>'
      +'<span class="damt">'+money(r.amount)+'</span>'
      +'<span class="ddue">'+(dueEditId===r.id?'<input type="date" class="due-input" data-due-input="'+esc(r.id)+'" value="'+esc(r.deadline||"")+'" aria-label="Change the due date">':'<button type="button" class="due-btn" data-due-edit="'+esc(r.id)+'" title="Click to change the due date">'+esc(r.deadline||"Not filled")+'</button>')+'</span>'
      +'<span class="dprog" title="Collected '+money(pg.paid)+' / Receivable-payable '+money(pg.total)+'"><span class="dbar"><i style="width:'+pg.pct.toFixed(1)+'%"></i></span><b>'+pg.label+'</b></span></div>';
  }).join("");
  const emptyMsg=selectedDate?"No details for this date.":"No details for this filter.";
  const listHtml=shown.length?(head+rowsHtml):'<div class="empty">'+emptyMsg+'</div>';
  const tabsHtml='<div class="dtabs side-tabs" id="dpSideTabs" role="tablist" aria-label="Cash type">'
    +'<button type="button" class="dtab'+(activeSide==="应收"?" on":"")+'" data-side="应收" role="tab" aria-selected="'+(activeSide==="应收")+'">Receivable<span class="n">'+recvRows.length+'</span></button>'
    +'<button type="button" class="dtab'+(activeSide==="应付"?" on":"")+'" data-side="应付" role="tab" aria-selected="'+(activeSide==="应付")+'">Payable<span class="n">'+payRows.length+'</span></button>'
    +'</div>';
  $("dGroups").innerHTML='<div class="dbody">'+calendarHtml(baseRows)
    +'<div class="dleft">'+tabsHtml
    +'<div class="dlist">'+listHtml+'</div></div></div>';
}
/* Edit API DateTime only accepts millisecond timestamps; passing a date string returns 403 (table_data_update_failed) */
function dateMs(v){
  const m=String(v||"").match(/(\d{4})-(\d{2})-(\d{2})/);
  if(!m)return null;
  const t=new Date(+m[1],+m[2]-1,+m[3]).getTime();
  return Number.isFinite(t)?t:null;
}
async function saveDue(id,val){
  const r=(araps.get(activeCid)||[]).find(x=>x.id===id);
  if(!r)return;
  if(!val){toast("Select a due date",true);return;}
  if(val===r.deadline){dueEditId="";renderDetail(activeCid);return;}
  const ms=dateMs(val);
  if(ms==null){toast("The due date format is invalid",true);return;}
  try{
    await api(EDIT_PATH,A,{record:{id:r.id,payloadFieldList:[{name:A.fields.deadline,value:ms}]}});
    dueEditId="";toast("Due date saved");await loadAll(true);
  }catch(e){toast("Save failed: "+e.message,true);}
}
/* Add ledger entry: small popover next to button; pick type, billing sub-item, enter quantity to create */
function updatePop(){
  const s=createState;
  if(!s)return;
  const line=Number.isInteger(s.idx)?s.lines[s.idx]:null;
  const qty=Number($("cQty").value), due=$("cDue").value;
  const ok=!!(line&&line.bid&&Number.isFinite(line.price)&&qty>0&&due&&$("cDue").validity.valid);
  $("cCalc").textContent=ok?cardMoney(line.price)+" × "+qty+" =":"—";
  $("cAmount").textContent=cardMoney(ok?line.price*qty:0);
  $("cSave").disabled=s.busy||!ok;
  $("cSave").textContent=s.busy?"Creating…":"Create "+s.kind;
}
async function loadPopLines(s){
  $("cHint").textContent="Loading billing sub-items…";updatePop();
  try{
    const catalog=await priceCatalog();
    if(createState!==s)return;
    const bills=new Map(catalog.bills);
    s.lines=catalog.lines.filter(p=>p.cid===s.cid&&p.bid&&Number.isFinite(p.price));
    if(!s.lines.length){$("cLineList").innerHTML="";$("cHint").textContent="No pricing for this project yet; add it on the Project pricing page";updatePop();return;}
    s.idx=0;
    $("cLineList").innerHTML=s.lines.map((l,i)=>
      '<button type="button" class="pop-line'+(i===0?" on":"")+'" role="option" aria-selected="'+(i===0)+'" data-i="'+i+'">'
      +'<span class="pl-main"><b>'+esc(l.unit||"Missing billing sub-item")+'</b></span>'
      +'<span class="pl-price">'+(Number.isFinite(l.price)?cardMoney(l.price):"Missing unit price")+'</span></button>'
    ).join("");
    $("cHint").textContent="";
    updatePop();$("cQty").focus();
  }catch(e){
    if(createState===s){$("cHint").textContent="Failed to load pricing: "+e.message;updatePop();}
  }
}
function closeAddPop(){
  const pop=$("addPop");
  if(!pop||pop.classList.contains("hidden"))return;
  if(createState?.busy)return;
  createState=null;
  pop.classList.add("hidden");
  $("btnAddPay").setAttribute("aria-expanded","false");
}
function toggleAddPop(open){
  if(createState?.busy)return;
  const pop=$("addPop"), btn=$("btnAddPay");
  const next=open===undefined?pop.classList.contains("hidden"):open;
  if(!next){closeAddPop();return;}
  if(!activeCid)return;
  const s=createState={cid:activeCid,kind:"应收",lines:[],busy:false};
  paintSeg($("cKind"),s.kind);
  $("cLineList").innerHTML="";
  $("cQty").value="";$("cDue").value=todayStr();
  $("cCalc").textContent="—";$("cAmount").textContent=cardMoney(0);$("cHint").textContent="";
  updatePop();
  pop.classList.remove("hidden");btn.setAttribute("aria-expanded","true");
  loadPopLines(s);
}
function sleepMs(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
/* After creation wait for the new record to become readable (amount formula/read-write latency), then auto refresh page data */
async function refreshAfterCreate(cid,beforeIds){
  for(let i=0;i<8;i++){
    if(i)await sleepMs(450);
    const ok=await loadAll(true);
    if(!ok)continue;
    const list=araps.get(cid)||[];
    if(list.some(r=>!beforeIds.has(r.id)))return true;
  }
  return false;
}
async function saveCreatePay(){
  const s=createState;
  if(!s||s.busy||s.cid!==activeCid)return;
  const line=Number.isInteger(s.idx)?s.lines[s.idx]:null;
  const qty=Number($("cQty").value), due=$("cDue").value;
  if(!line||!(qty>0)||!due||!$("cDue").validity.valid){toast("Fill in the billing sub-item, quantity and due date",true);return;}
  const beforeIds=new Set((araps.get(s.cid)||[]).map(r=>r.id));
  s.busy=true;$("cHint").textContent="";updatePop();
  try{
    await api(ADD_PATH,A,{record:payloadFor({cid:s.cid,bid:line.bid,price:line.price,kind:s.kind,qty:qty,due:due+" 00:00:00"}).record});
    s.busy=false;
    activeL1=activeSubj=selectedDate="";activeSide=s.kind;
    closeAddPop();
    toast("Created "+s.kind+" · "+cardMoney(line.price*qty));
    const refreshed=await refreshAfterCreate(s.cid,beforeIds);
    if(!refreshed)location.reload();
  }catch(e){
    s.busy=false;
    $("cHint").textContent=e.network?"Network interrupted — write result unknown, refresh to verify":"Create failed: "+e.message;
    updatePop();$("cSave").disabled=true;
    await loadAll(true);
  }
}
function openDetail(cid, noHash){
  if(!cid)return;
  closeAddPop();
  calCursor=new Date();selectedDate="";dueEditId="";activeSide="";
  renderDetail(cid);
  $("topBar").classList.add("hidden");
  $("galleryView").classList.add("hidden");
  $("detailView").classList.remove("hidden");
  window.scrollTo({top:0,behavior:"smooth"});
  const want="#c="+encodeURIComponent(cid);
  if(!noHash&&location.hash!==want)history.pushState(null,"",want);
}
function closeDetail(noHash){
  closeAddPop();
  dueEditId="";
  activeCid="";
  $("topBar").classList.remove("hidden");
  $("detailView").classList.add("hidden");
  $("galleryView").classList.remove("hidden");
  if(!noHash&&location.hash)history.pushState(null,"",location.pathname+location.search);
}
function syncFromHash(){
  if(createState?.busy){history.pushState(null,"","#c="+encodeURIComponent(createState.cid));return;}
  // On browser forward or back, the popover must not reuse the previous project's pricing.
  closeAddPop();
  closeMask("maskRecords");
  const m=/^#c=(.+)$/.exec(location.hash||"");
  if(m){openDetail(decodeURIComponent(m[1]),true);}else{closeDetail(true);}
}
window.addEventListener("popstate",syncFromHash);
function openMask(id){$(id).classList.remove("hidden");}
function closeMask(id){$(id).classList.add("hidden");}
function paintSeg(wrap,kind){
  wrap.querySelectorAll("button[data-kind]").forEach(b=>{
    const on=b.dataset.kind===kind;
    b.classList.toggle("on",on);
    if(b.dataset.kind==="应付")b.classList.toggle("pay",on);
  });
}
function payloadFor(p){
  return {appName:A.app_name,tableName:A.table_name,
    record:{payloadFieldList:ledgerFields(p.bid,p.kind,Number(p.qty),p.due)}};
}
$("search").oninput=filterCards;
$("cards").onkeydown=e=>{
  if(e.target.matches("[data-card]")&&(e.key==="Enter"||e.key===" ")){
    e.preventDefault();
    e.target.click();
  }
};
$("cards").onclick=e=>{const c=e.target.closest("[data-card]");if(c)openDetail(c.dataset.card);};
$("btnAddPay").onclick=()=>toggleAddPop();
$("cKind").onclick=e=>{
  const b=e.target.closest("[data-kind]");
  if(b&&createState&&!createState.busy){
    createState.kind=b.dataset.kind;
    paintSeg($("cKind"),createState.kind);
    $("cHint").textContent="";
    updatePop();
  }
};
$("cQty").oninput=()=>{$("cHint").textContent="";updatePop();};
$("cDue").oninput=updatePop;
$("cSave").onclick=saveCreatePay;
function paintLines(){
  const s=createState;
  if(!s)return;
  $("cLineList").querySelectorAll(".pop-line").forEach(el=>{
    const on=Number(el.dataset.i)===s.idx;
    el.classList.toggle("on",on);
    el.setAttribute("aria-selected",String(on));
  });
}
$("cLineList").onclick=e=>{
  const b=e.target.closest("[data-i]");
  if(!b||!createState||createState.busy)return;
  createState.idx=Number(b.dataset.i);
  $("cHint").textContent="";
  paintLines();updatePop();
};
$("cLineList").onkeydown=e=>{
  const s=createState;
  if(!s||s.busy)return;
  if(e.key==="ArrowDown"||e.key==="ArrowUp"){
    e.preventDefault();
    const n=s.lines.length;
    if(!n)return;
    s.idx=(s.idx+(e.key==="ArrowDown"?1:-1)+n)%n;
    paintLines();updatePop();
    const on=$("cLineList").querySelector(".pop-line.on");
    if(on)on.scrollIntoView({block:"nearest"});
    return;
  }
  if(e.key==="Enter"){e.preventDefault();if(!$("cSave").disabled)saveCreatePay();return;}
  if(e.key==="Escape"){e.stopPropagation();closeAddPop();$("btnAddPay").focus();}
};
["cQty","cDue"].forEach(id=>$(id).addEventListener("keydown",e=>{
  if(e.key==="Escape"){e.stopPropagation();closeAddPop();$("btnAddPay").focus();return;}
  if(e.key==="Enter"){e.preventDefault();if(!$("cSave").disabled)saveCreatePay();}
}));
$("dGroups").onclick=e=>{
  const nav=e.target.closest("[data-cal-nav]");
  if(nav){const base=calCursor||new Date();calCursor=new Date(base.getFullYear(),base.getMonth()+(Number(nav.dataset.calNav)||0),1);selectedDate="";renderDetail(activeCid);return;}
  const dayEl=e.target.closest("[data-cal-day]");
  if(dayEl){const d=dayEl.dataset.calDay;selectedDate=selectedDate===d?"":d;renderDetail(activeCid);return;}
  const dueBtn=e.target.closest("[data-due-edit]");
  if(dueBtn){dueEditId=dueBtn.dataset.dueEdit;renderDetail(activeCid);const inp=$("dGroups").querySelector(".due-input");if(inp){inp.focus();inp.showPicker?.();}return;}
  const rowEl=e.target.closest("[data-drow]");
  if(rowEl){openRecords(rowEl.dataset.drow);return;}
  const side=e.target.closest(".dtab[data-side]");
  if(side){if(activeSide!==side.dataset.side){activeSide=side.dataset.side;selectedDate="";renderDetail(activeCid);}return;}
  const l1=e.target.closest(".dtab[data-l1]");
  if(l1){activeL1=l1.dataset.l1;activeSubj="";selectedDate="";renderDetail(activeCid);return;}
  const subj=e.target.closest(".dtag[data-subj]");
  if(subj){activeSubj=subj.dataset.subj;selectedDate="";renderDetail(activeCid);return;}
};
$("dGroups").onchange=e=>{
  const inp=e.target.closest("[data-due-input]");
  if(inp)saveDue(inp.dataset.dueInput,inp.value);
};
$("dGroups").onkeydown=e=>{
  const inp=e.target.closest("[data-due-input]");
  if(!inp)return;
  if(e.key==="Enter"){e.preventDefault();saveDue(inp.dataset.dueInput,inp.value);}
  if(e.key==="Escape"){e.preventDefault();e.stopPropagation();dueEditId="";renderDetail(activeCid);}
};
$("maskRecords").onclick=e=>{if(e.target===$("maskRecords"))closeMask("maskRecords");};
document.addEventListener("click",e=>{const c=e.target.closest("[data-close]");if(c)closeMask(c.dataset.close);});
document.addEventListener("click",e=>{
  if(!createState||$("addPop").classList.contains("hidden"))return;
  if(e.target.closest("#addPop")||e.target.closest("#btnAddPay"))return;
  closeAddPop();
});
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"){
    if(createState){closeAddPop();$("btnAddPay").focus();return;}
    if(!$("maskRecords").classList.contains("hidden")){closeMask("maskRecords");return;}
    if(!$("detailView").classList.contains("hidden"))closeDetail();
  }
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){e.preventDefault();$("search").focus();}
  if(e.key.toLowerCase()==="r"&&!["INPUT","TEXTAREA"].includes(document.activeElement.tagName))loadAll(false);
});
$("btnBack").onclick=()=>closeDetail();
if(location.hash)syncFromHash();
loadAll();
