const D = __DATA_JSON__;
const R = D.ledger, K = D.cash, KF = K.fields;
const ADD_PATH  = "/internal/lowcode/normal/app/table/record/add";
const EDIT_PATH = "/internal/lowcode/normal/app/table/record/edit";
const BAD = /[#"',}]/;
const $ = id => document.getElementById(id);
const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
let toastTimer = 0;
let groups = new Map(), recs = [], cashes = [], contracts = new Map();
let projectMeta = new Map();   /* cid → {customer, name, unit}, from the contracted projects table */
let subjectRows = [], billingByFid = new Map(), recById = new Map(), cashById = new Map();
let nameByCode = new Map(), l1Codes = [];
let activeCid = "", claimTarget = null, newKind = "应收";
let calCursor = null, selectedDate = "";
let activeL1 = "", activeSubj = "", activeSide = "";
let batchMode = false, cartMap = new Map();

function esc(v){return String(v==null?"":v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
/* cards.js */
const formatAmount = new Intl.NumberFormat("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2}).format;
function money(v){return "¥" + (Number(v)||0).toFixed(2);}
function money0(v){return "¥"+formatAmount(Number(v)||0);}
function cmpStr(a,b){const x=String(a||""),y=String(b||"");return x<y?-1:x>y?1:0;}
function pad2(n){return String(n).padStart(2,"0");}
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
function today(){const d=new Date();return d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate());}
function sideOfRec(kind){return /应付/.test(kind)?"应付":"应收";}
function sideOfCash(kind){return /实付/.test(kind)?"应付":"应收";}

const REQUEST_TIMEOUT = 15000;
/* api.js */
/* match.js */
function recOf(id){return recById.get(id);}
function cashOf(id){return cashById.get(id);}
function progressOf(r){return {paid:r.paid,total:r.amount,pct:r.amount>0?Math.max(0,Math.min(100,r.paid/r.amount*100)):0};}

/* Read contracted projects table to fill customer/project/delivery unit on cards (skip when config is missing) */
async function loadProjectMeta(){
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
    });
  }catch(e){/* If contracted project metadata fails to load, cards omit that row; page is not blocked */}
}
async function loadAll(silent){
  if(!silent)$("skeleton").classList.remove("hidden");
  $("errBar").classList.add("hidden");
  if(!silent)setConn("Loading…","");
  try{
    const {catalog,records,payments}=await loadAccounts();
    recs=records;
    cashes=payments;
    groups=groupByContract();
    await loadProjectMeta();
    subjectRows=catalog.subjects.sort((a,b)=>compare(a.code,b.code));
    buildSubjectIndex();
    billingByFid=catalog.bills;
    contracts=new Map();
    catalog.lines.forEach(c=>{
      if(!c.cid) return;
      if(!contracts.has(c.cid)) contracts.set(c.cid, []);
      contracts.get(c.cid).push(c);
    });
    recById = new Map(recs.map(r=>[r.id,r]));
    cashById = new Map(cashes.map(c=>[c.id,c]));
    render();renderAnomalies();
    setConn("Connected · ready to create and correct","");
  }catch(e){showError("Failed to load: "+e.message);setConn("Connection error","err");}
  finally{$("skeleton").classList.add("hidden");}
}
function showError(msg){$("errBar").textContent=msg;$("errBar").classList.remove("hidden");}

function groupByContract(){
  const map = new Map();
  recs.forEach(r=>{
    const cid = r.cid || "No project";
    if(!map.has(cid)) map.set(cid, []);
    map.get(cid).push(r);
  });
  return new Map([...map.entries()].sort((a,b)=>compare(a[0],b[0])));
}
function sumOf(list){return list.reduce((a,r)=>({amt:a.amt+r.amount, got:a.got+r.paid}), {amt:0, got:0});}

function render(){
  searchText.clear();
  const cards=[];
  $("subTitle").textContent=groups.size+" projects · "+recs.length+" cash entries";
  groups.forEach((list,cid)=>{
    const meta=projectMeta.get(cid)||{};
    searchText.set(cid,[cid,meta.customer,meta.name,meta.unit].concat(list.flatMap(r=>[r.bid,r.code,r.subject,r.bill,r.item,r.no])).join(" ").toLowerCase());
    const rr=list.filter(r=>sideOfRec(r.kind)==="应收"), pp=list.filter(r=>sideOfRec(r.kind)==="应付");
    const a=sumOf(rr), b=sumOf(pp);
    const pa=a.amt>0?Math.max(0,Math.min(100,a.got/a.amt*100)):0;
    const pb=b.amt>0?Math.max(0,Math.min(100,b.got/b.amt*100)):0;
    const metaHtml=(meta.customer||meta.name||meta.unit)
      ?'<div class="card-meta">'
        +(meta.customer?'<span><i>Customer</i>'+esc(meta.customer)+'</span>':'')
        +(meta.name?'<span><i>Project</i>'+esc(meta.name)+'</span>':'')
        +(meta.unit?'<span><i>Delivery unit</i>'+esc(meta.unit)+'</span>':'')
        +'</div>'
      :'';
    cards.push('<div class="card" data-card="'+esc(cid)+'">'
      +'<div class="card-top"><span class="cid">'+esc(cid)+'</span><span class="cnum">'+list.length+' details</span>'
      +'<button class="open-detail" aria-label="View details for '+esc(cid)+'">View details<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M6 4l4 4-4 4"/></svg></button></div>'
      +metaHtml
      +'<div class="amounts">'
      +'<div class="cblock"><div class="amount-row"><span class="clabel">Receivable<small>'+rr.length+' entries</small></span><b class="cval">'+money0(a.amt)+'</b></div>'
      +'<div class="amount-row sub"><span class="clabel">Received</span><b class="cval">'+money0(a.got)+'</b></div>'
      +'<div class="cbar"><i style="width:'+pa.toFixed(1)+'%"></i></div></div>'
      +'<div class="cblock pay"><div class="amount-row"><span class="clabel">Payable<small>'+pp.length+' entries</small></span><b class="cval">'+money0(b.amt)+'</b></div>'
      +'<div class="amount-row sub"><span class="clabel">Paid</span><b class="cval">'+money0(b.got)+'</b></div>'
      +'<div class="cbar"><i style="width:'+pb.toFixed(1)+'%"></i></div></div></div>'
      +'</div>');
  });
  $("cards").innerHTML=cards.join("");
  filterCards();
  if(activeCid && groups.has(activeCid)) renderDetail(activeCid);
}

/* ── Calendar ── */
function calendarHtml(rows){
  if(!calCursor)calCursor=new Date();
  const y=calCursor.getFullYear(), m=calCursor.getMonth();
  const days=new Date(y,m+1,0).getDate(), firstW=new Date(y,m,1).getDay();
  const prefix=y+"-"+pad2(m+1)+"-", td=today();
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
      const pg=progressOf(r);
      const done=Math.abs(pg.total-pg.paid)<=0.01;
      const cls=done?"done":(sideOfRec(r.kind)==="应付"?"pay":"rec");
      const tip=r.kind+" · "+money(r.amount)+" · "+Math.round(pg.pct)+"% · "+(r.bill||"")+(r.item?" / "+r.item:"");
      return '<span class="cdot '+cls+'" title="'+esc(tip)+'"></span>';
    }).join("");
    const dayAttr=list.length?' data-cal-day="'+key+'"':"";
    cells+='<div class="cal-day'+(list.length?" has":"")+(key===td?" today":"")+(key===selectedDate?" selected":"")+'"'+dayAttr+
      '><span class="num">'+d+'</span><div class="cal-dots">'+dots+'</div></div>';
  }
  return '<section class="cal"><div class="cal-head"><span class="cal-title">'+MONTHS[m]+'<small>'+y+'</small></span>'
    +'<div class="cal-nav"><button type="button" data-cal-nav="-1" aria-label="Previous month">‹</button><button type="button" data-cal-nav="1" aria-label="Next month">›</button></div></div>'
    +'<div class="cal-week"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div>'
    +'<div class="cal-grid">'+cells+'</div>'
    +'<div class="cal-legend"><span><i class="rec"></i>Receivable open</span><span><i class="pay"></i>Payable open</span><span><i class="done"></i>Completed</span></div>'
    +'</section>';
}

/* ── Detail rows + right drawer ── */
function rowHtml(r){
  const isPay=sideOfRec(r.kind)==="应付";
  const diff=r.amount-r.paid;
  const done=Math.abs(diff)<=0.01, over=diff<-0.01;
  const pg=progressOf(r);
  const late=r.deadline && r.deadline<today() && diff>0.01;
  const bill=r.bill||"—", item=r.item||"—";
  const base="drow"+(isPay?" pay":"")+(done?" done":"")+(over?" over":"");
  const due='<span class="ddue'+(late?" late":"")+'">'+esc(r.deadline||"—")+'</span>';
  const main='<span class="dmain"><span class="du-bill">'+esc(bill)+'</span><i>·</i><span class="du-item">'+esc(item)+'</span></span>';
  const kind='<span class="dkind '+(isPay?"pay":"rec")+'">'+esc(r.kind)+'</span>';
  const calc='<span class="dcalc">'+money(r.price)+' <i>×</i> '+esc(r.qty)+'</span>';
  const amt='<span class="damt">'+money0(r.amount)+'</span>';
  const prog='<span class="dprog" title="Received '+money(r.paid)+' / Receivable-payable '+money(r.amount)+'">'
    +'<span class="dbar"><i style="width:'+pg.pct.toFixed(1)+'%"></i></span><b>'+Math.round(pg.pct)+'%</b></span>';

  if(batchMode){
    const locked=diff<=0.01;
    const sel=cartMap.has(r.id);
    return '<div class="'+base+' batch'+(sel?" sel":"")+(locked?" lock":"")+'"'
        +' data-pick="'+esc(r.id)+'" tabindex="0" role="checkbox" aria-checked="'+(sel?"true":"false")+'">'
      +'<span class="chk">✓</span>'+main+kind+calc+amt+due+prog
      +'</div>';
  }
  return '<div class="'+base+'" data-drawer="'+esc(r.id)+'" tabindex="0" role="button">'
    +main+kind+calc+amt+due+prog+'</div>';
}

function buildSubjectIndex(){
  nameByCode=new Map(subjectRows.map(x=>[x.code,x.name]));
  l1Codes=[];
  subjectRows.forEach(x=>{
    if(!x.code.includes("-")&&x.name&&!l1Codes.includes(x.name))l1Codes.push(x.name);
  });
}
function l1NameOf(r){
  const code=r.code||((billingByFid.get(r.bid)||{}).code)||"";
  if(!code)return r.subject||"Uncategorized";
  return nameByCode.get(code.split("-")[0])||code.split("-")[0]||"Uncategorized";
}
function l2NameOf(r){
  if(r.subject)return r.subject;
  const code=r.code||((billingByFid.get(r.bid)||{}).code)||"";
  return nameByCode.get(code)||"";
}
function renderFilters(mine){
  activeL1="";activeSubj="";
}

function renderSideTabs(recv,pay){
  if(activeSide!=="应收"&&activeSide!=="应付"){
    activeSide=recv.length?"应收":(pay.length?"应付":"应收");
  }
  const wrap=$("dpSideTabs");
  if(!wrap)return;
  wrap.querySelectorAll("[data-side]").forEach(btn=>{
    const side=btn.dataset.side,on=side===activeSide;
    btn.classList.toggle("on",on);
    btn.setAttribute("aria-selected",String(on));
    const n=btn.querySelector(".n");
    if(n)n.textContent=String(side==="应收"?recv.length:pay.length);
  });
}
function renderDetail(cid){
  activeCid=cid;
  const mine=groups.get(cid)||[];
  const recv=mine.filter(r=>sideOfRec(r.kind)==="应收");
  const pay=mine.filter(r=>sideOfRec(r.kind)==="应付");

  $("dpCid").textContent=cid;

  const sr=sumOf(recv), sp=sumOf(pay);
  const offR=Math.abs(sr.amt-sr.got)>0.01, offP=Math.abs(sp.amt-sp.got)>0.01;
  $("dpSum").innerHTML=
     '<div class="vgrp"><span class="vlab">Income</span>'
       +'<span class="vval'+(offR?" off":"")+'" title="Receivable '+money0(sr.amt)+' / Received '+money0(sr.got)+'">'
       +'<span class="vk">Receivable</span><span class="n">'+money0(sr.amt)+'</span><span class="s">/</span><span class="n b">'+money0(sr.got)+'</span></span></div>'
    +'<div class="vgrp"><span class="vlab">Expense</span>'
       +'<span class="vval'+(offP?" off":"")+'" title="Payable '+money0(sp.amt)+' / Paid '+money0(sp.got)+'">'
       +'<span class="vk">Payable</span><span class="n">'+money0(sp.amt)+'</span><span class="s">/</span><span class="n b">'+money0(sp.got)+'</span></span></div>';

  renderSideTabs(recv,pay);
  renderFilters(mine);
  const picked=(activeSide==="应付"?pay:recv).slice();

  const base=picked.slice().sort((a,b)=>cmpStr(a.deadline||"9999-99-99",b.deadline||"9999-99-99")||cmpStr(a.kind,b.kind)||cmpStr(a.no,b.no));
  const shown=selectedDate?base.filter(r=>r.deadline===selectedDate):base;

  $("dpCal").innerHTML=calendarHtml(base);

  const head=batchMode
    ? '<div class="dhead batch"><span></span><span>Billing item · Sub-item</span><span>Receivable / Payable</span>'
      +'<span class="r">Unit price × Qty</span><span class="r">Amount</span><span class="r">Due date</span><span class="r">Progress</span></div>'
    : '<div class="dhead"><span>Billing item · Sub-item</span><span>Receivable / Payable</span>'
      +'<span class="r">Unit price × Qty</span><span class="r">Amount</span><span class="r">Due date</span><span class="r">Progress</span></div>';
  $("dpRows").innerHTML = shown.length
    ? head+shown.map(rowHtml).join("")
    : '<div class="empty">'+(selectedDate?"No details for this date.":"No details for this filter.")+'</div>';
}

/* ── Batch: receivable/payable items (cart) ── */
function enterBatch(){
  if(!activeCid)return;
  batchMode=true;cartMap.clear();
  $("btnBatch").classList.add("hidden");
  $("cart").classList.remove("hidden");
  renderDetail(activeCid);syncCart();
}
function exitBatch(){
  batchMode=false;cartMap.clear();
  $("btnBatch").classList.remove("hidden");
  $("cart").classList.add("hidden");
  if(activeCid)renderDetail(activeCid);
}
function cartSum(){
  let n=0,total=0;
  cartMap.forEach((amt,id)=>{
    const r=recOf(id);
    if(!r)return;
    n++;total+=Math.max(0,Math.min(amt,r.amount-r.paid));
  });
  return {n,total};
}
function syncCart(){
  if(!batchMode)return;
  const ids=[...cartMap.keys()];
  const sum=cartSum();
  $("cartEmpty").classList.toggle("hidden",ids.length>0);
  $("cartChips").innerHTML=ids.map(id=>{
    const r=recOf(id);
    if(!r)return "";
    const isPay=sideOfRec(r.kind)==="应付";
    const left=r.amount-r.paid;
    const val=cartMap.get(id);
    const bad=!(val>0)||val>left+0.01;
    return '<span class="chip'+(bad?" bad":"")+'">'
      +'<span class="cn">'+esc((isPay?"Pay · ":"Receive · ")+([r.bill,r.item].filter(Boolean).join(" · ")||r.bid||"—"))+'</span>'
      +'<span class="cw"><i>¥</i><input data-cartamt="'+esc(id)+'" value="'+Number(val).toFixed(2)+'" inputmode="decimal"></span>'
      +'<button class="cx" data-cartdel="'+esc(id)+'">×</button></span>';
  }).join("");
  $("cartCount").textContent=sum.n;
  $("cartTotal").textContent=money0(sum.total);
  const hint=$("cartHint");
  if(sum.n){
    const pays=ids.filter(id=>{const r=recOf(id);return r&&sideOfRec(r.kind)==="应付";}).length;
    hint.textContent="Receipts "+(sum.n-pays)+" · Payments "+pays;
    hint.style.color="";
  }else{hint.textContent="";}
  $("cartConfirm").disabled=sum.n===0;
}
function togglePick(id){
  const r=recOf(id);
  if(!r)return;
  const left=r.amount-r.paid;
  if(left<=0.01)return;
  if(cartMap.has(id))cartMap.delete(id);
  else cartMap.set(id,Number(left.toFixed(2)));
  const row=$("dpRows").querySelector('[data-pick="'+id+'"]');
  if(row){
    const on=cartMap.has(id);
    row.classList.toggle("sel",on);
    row.setAttribute("aria-checked",on?"true":"false");
  }
  syncCart();
}
async function submitBatch(){
  const ids=[...cartMap.keys()];
  if(!ids.length)return;
  const items=[];
  for(const id of ids){
    const r=recOf(id);
    if(!r)continue;
    const left=r.amount-r.paid;
    const amt=Number(cartMap.get(id));
    if(!(amt>0)||amt>left+0.01){toast("Invalid amount: "+(r.bill||r.bid||"—"),"err");return;}
    items.push({r,amt});
  }
  $("cartConfirm").disabled=true;$("cartConfirm").textContent="Submitting…";
  let ok=0;
  try{
    for(const {r,amt} of items){
      await api(ADD_PATH,K,{record:{payloadFieldList:cashPayload(r,amt,"批量登记")}});
      ok++;
    }
    toast("Created "+ok+" cash records");
    exitBatch();
    await loadAll(true);
  }catch(e){
    toast("Entry "+(ok+1)+" failed: "+e.message,"err");
    $("cartHint").textContent="Succeeded "+ok+", "+(e.network?"check the next entry status":"the rest was not written");
    await loadAll(true);
    if(ok>0||e.network)exitBatch();
  }finally{
    $("cartConfirm").disabled=false;$("cartConfirm").textContent="Confirm";
  }
}

/* ── Right drawer: single receipt / payment detail ── */
function openDrawer(id){
  const r=recOf(id);
  if(!r)return;
  const isPay=sideOfRec(r.kind)==="应付";
  const diff=r.amount-r.paid;
  const done=Math.abs(diff)<=0.01, over=diff<-0.01;
  const pg=progressOf(r);
  const list=(r.cash||[]).slice().sort((a,b)=>cmpStr(a.no,b.no));

  const kEl=$("dwKind");
  kEl.textContent=r.kind;kEl.className="dh-kind"+(isPay?" pay":"");
  $("dwTitle").textContent=[r.bill,r.item].filter(Boolean).join(" · ")||r.bid||"Untitled";
  $("dwSub").innerHTML=[r.cid||"No project",r.no||"No entry ID",r.deadline?("Due "+r.deadline):"No due date"]
    .map(x=>'<span>'+esc(x)+'</span>').join('<span> · </span>');

  const paidLabel = isPay?"Paid":"Received";
  const amtCls = over?" od":"";
  $("dwStats").innerHTML=
     '<div class="dstat'+(isPay?" payc":"")+'"><span class="l">'+(isPay?"Payable":"Receivable")+' amount</span>'
       +'<span class="v'+(isPay?" pay":"")+'">'+money0(r.amount)+'</span></div>'
    +'<div class="dstat payc"><span class="l">'+paidLabel+'</span><span class="v pay">'+money0(r.paid)+'</span>'
       +'<div class="dbar2"><i style="width:'+pg.pct.toFixed(1)+'%"></i></div></div>'
    +'<div class="dstat"><span class="l">'+(done?"Difference":(isPay?"To pay":"To receive"))+'</span>'
       +'<span class="v'+amtCls+'">'+(done?"Settled":money0(Math.abs(diff)))+'</span>'
       +'<div class="dbar2" style="visibility:hidden"></div></div>';

  $("dwListTitle").textContent=isPay?"Payment details":"Receipt details";
  $("dwListSum").textContent=list.length+" payments · total "+money(r.paid);
  $("dwList").innerHTML=list.length?list.map(c=>{
    const cp=sideOfCash(c.kind)==="应付";
    const neg=c.amount<0;
    return '<div class="crow'+(cp?' pay':'')+'">'
      +'<div class="cwrap"><span class="ck">'+esc(cp?"Payment":"Receipt")+'</span>'
      +'<span class="cno">'+esc(c.no||"No reference no.")+'</span>'
      +(c.note?'<span class="cnote">'+esc(c.note)+'</span>':'')
      +'</div>'
      +'<span class="cam'+(neg?" neg":"")+'">'+(neg?"":"+")+money(c.amount)+'</span>'
      +(neg?'<span class="mini ph">Reverse</span>':'<button class="mini" data-rev="'+esc(c.id)+'">Reverse</button>')
      +'</div>';
  }).join(""):'<div class="quiet">'+(isPay?"No payment records yet; register the first one below.":"No receipt records yet; register the first one below.")+'</div>';

  $("dwState").innerHTML = done ? "Settled — no balance to register"
    : over ? ((isPay?"Overpaid ":"Overreceived ")+'<span class="od">'+money0(-diff)+'</span>, reverse it first')
    : (isPay?"To pay ":"To receive ")+'<b>'+money0(diff)+'</b>';
  $("dwAction").innerHTML = done ? ""
    : '<button class="btn primary" data-drawerfill="'+esc(r.id)+'">Register '+(isPay?"payment":"receipt")+'</button>';

  $("maskDrawer").classList.remove("hidden");
}
function closeDrawer(){
  $("maskDrawer").classList.add("hidden");
}

function resetDetail(){
  calCursor=new Date();selectedDate="";activeL1="";activeSubj="";activeSide="";
  batchMode=false;cartMap.clear();
  $("cart").classList.add("hidden");$("btnBatch").classList.remove("hidden");
  closeDrawer();
}
function openDetail(cid,noHash){
  if(!cid)return;
  resetDetail();
  renderDetail(cid);
  $("topBar").classList.add("hidden");
  $("galleryView").classList.add("hidden");
  $("detailView").classList.remove("hidden");
  window.scrollTo({top:0,behavior:"smooth"});
  const want="#c="+encodeURIComponent(cid);
  if(!noHash&&location.hash!==want)history.pushState(null,"",want);
}
function closeDetail(noHash){
  activeCid="";
  resetDetail();
  $("topBar").classList.remove("hidden");
  $("detailView").classList.add("hidden");
  $("galleryView").classList.remove("hidden");
  if(!noHash&&location.hash)history.pushState(null,"",location.pathname+location.search);
}
function syncFromHash(){
  const m=/^#c=(.+)$/.exec(location.hash||"");
  if(m)openDetail(decodeURIComponent(m[1]),true);else closeDetail(true);
}
window.addEventListener("popstate",syncFromHash);

function renderAnomalies(){
  const loose=cashes.filter(c=>!c.matched);
  $("anomBlock").classList.toggle("hidden",loose.length===0);
  $("anomCount").textContent=loose.length?loose.length+" items":"";
  $("anomList").innerHTML=loose.map(c=>
    '<div class="arow"><span class="an">'+esc(c.ledger||"No ledger ID")+'</span>'+
    '<span class="ak">'+esc(c.kind)+'</span>'+
    '<span class="aa">'+money(c.amount)+'</span>'+
    '<button class="btn sm" data-claim="'+esc(c.id)+'">Claim</button></div>').join("");
}

function openClaim(id){
  const c=cashOf(id); if(!c) return;
  claimTarget=c;
  const candidates=recs.filter(r=>r.no && ((c.kind==="实收" && r.kind==="应收") || (c.kind==="实付" && r.kind==="应付")));
  $("kInfo").innerHTML='<span>'+esc(c.kind)+' '+money(c.amount)+'</span><span> · </span><span>Original ledger ID '+esc(c.ledger||"Not filled")+'</span>';
  $("kTarget").innerHTML='<option value="">'+(candidates.length?"Select a matching-direction entry":"No matching-direction entries")+'</option>'+candidates.map(r=>
    '<option value="'+esc(r.no)+'">'+[r.no,r.cid,r.item||r.bill,money(r.amount),r.deadline].filter(Boolean).map(esc).join(" · ")+'</option>'
  ).join("");
  $("kHint").textContent="";$("kHint").className="hint";
  $("maskClaim").classList.remove("hidden");
}
async function saveClaim(){
  if(!claimTarget) return;
  const target=$("kTarget").value;
  if(!target){$("kHint").textContent="Select the receivable/payable line to link";$("kHint").className="hint err";return;}
  $("kSave").disabled=true;
  try{
    await api(EDIT_PATH,K,{record:{id:claimTarget.id,payloadFieldList:[
      {name:KF.ledger,value:[{text:target,type:"text"}]}
    ]}});
    $("maskClaim").classList.add("hidden");
    toast("Linked to "+target);
    claimTarget=null;
    await loadAll(true);
  }catch(e){$("kHint").textContent="Claim failed: "+e.message;$("kHint").className="hint err";}
  finally{$("kSave").disabled=false;}
}

function openMask(id){$(id).classList.remove("hidden");}
function closeMask(id){$(id).classList.add("hidden");}
let confirmAction = null;
function askConfirm(title,text,action){
  $("kTitle").textContent=title;$("kText").textContent=text;confirmAction=action;openMask("maskConfirm");
}
async function runConfirm(){
  if(!confirmAction)return;
  $("kOk").disabled=true;
  try{await confirmAction;}finally{confirmAction=null;$("kOk").disabled=false;}
}

function cashPayload(r,amount,note){
  if(!r.no) throw new Error("Missing ledger ID; cash entries cannot be registered");
  const list=[
    {name:KF.ledger,value:[{text:r.no,type:"text"}]},
    {name:KF.kind,value:sideOfRec(r.kind)==="应付"?"实付":"实收"},
    {name:KF.amount,value:Number(amount)}
  ];
  if(KF.note&&note) list.push({name:KF.note,value:[{text:note,type:"text"}]});
  return list;
}
let fillRec=null;
function openFill(id){
  const r=recOf(id); if(!r) return;
  const diff=r.amount-r.paid;
  if(Math.abs(diff)<=0.01){toast("This entry is settled; nothing to register","err");return;}
  if(diff<0){toast("This entry is over-received; reverse it first","err");return;}
  fillRec=r;
  const isPay=sideOfRec(r.kind)==="应付";
  $("fTitle").textContent=isPay?"Register payment":"Register receipt";
  $("fSub").innerHTML=[r.cid||"No project",r.no||"No entry ID"].map(x=>'<span>'+esc(x)+'</span>').join('<span> · </span>');
  $("fMeta").innerHTML='<span>'+esc([r.code,r.subject,r.bill,r.item].filter(Boolean).join("-"))+'</span>'
    +'<span> · </span><span>'+esc(r.deadline?("Due "+r.deadline):"No due date")+'</span>'
    +'<span> · </span><span>Remaining '+money(diff)+'</span>';
  $("fAmt").value=diff.toFixed(2);$("fNote").value="";
  updateFill();openMask("maskFill");
  setTimeout(()=>{$("fAmt").focus();$("fAmt").select();},40);
}
function fillAmount(){return Number($("fAmt").value.replace(/[,\s]/g,""))||0;}
function updateFill(){
  if(!fillRec)return;
  const diff=fillRec.amount-fillRec.paid;
  const v=fillAmount();
  const h=$("fHint"), btn=$("fSave");
  if(!(v>0)){h.textContent="Amount must be greater than 0";h.className="fhint err";btn.disabled=true;btn.textContent="Confirm registration";return;}
  if(v>diff+0.01){h.textContent="Exceeds remaining "+money(diff)+", max "+money(diff);h.className="fhint err";btn.disabled=true;btn.textContent="Amount exceeds";return;}
  const left=diff-v;
  h.innerHTML="Remaining after registration "+money(Math.max(0,left))
    +(Math.abs(left)<=0.01?'<span> · </span><span>line locked once settled</span>':"");
  h.className="fhint";btn.disabled=false;
  btn.textContent="Confirm registration "+money(v);
}
async function submitFill(){
  if(!fillRec)return;
  const r=fillRec, diff=r.amount-r.paid, v=fillAmount();
  if(!(v>0)||v>diff+0.01){updateFill();return;}
  const isPay=sideOfRec(r.kind)==="应付", note=$("fNote").value.trim();
  if(!r.no){toast("Missing ledger ID; cash entries cannot be registered","err");return;}
  const list=cashPayload(r,v,note);
  $("fSave").disabled=true;
  try{
    await api(ADD_PATH,K,{record:{payloadFieldList:list}});
    closeMask("maskFill");fillRec=null;closeDrawer();
    toast("Registered "+money(v)+(isPay?" payment":" receipt"));
    await loadAll(true);
  }catch(e){
    $("fHint").textContent="Save failed: "+e.message;$("fHint").className="fhint err";
  }finally{$("fSave").disabled=false;}
}
function askReverse(id){
  const c=cashOf(id); if(!c) return;
  const r=c.matched;
  if(!r){toast("No matching receivable/payable line; cannot reverse","err");return;}
  askConfirm("Reverse this "+c.kind,
    "This adds a "+money(-c.amount)+" "+c.kind+" entry, note \"Reverse "+c.no+"\". The original record is kept; the outstanding amount goes back up after the reversal.",
    ()=>reverseCash(c,r));
}
async function reverseCash(c,r){
  if(!r.no) throw new Error("Missing ledger ID; cash entries cannot be registered");
  const list=[
    {name:KF.ledger,value:[{text:r.no,type:"text"}]},
    {name:KF.kind,value:c.kind},
    {name:KF.amount,value:Number(-c.amount)}
  ];
  if(KF.note) list.push({name:KF.note,value:[{text:"冲正 "+c.no,type:"text"}]});
  await api(ADD_PATH,K,{record:{payloadFieldList:list}});
  closeMask("maskConfirm");closeDrawer();toast("Reversed "+c.no);
  await loadAll(true);
}

let createPrices=[];
function fillCreateOptions(){
  createPrices=[];
  const sorted=[...contracts.entries()].sort((a,b)=>compare(a[0],b[0]));
  const opts=['<option value="">Select a pricing line</option>'];
  sorted.forEach(([cid,rows])=>{
    rows.slice().sort((a,b)=>(a.bill+a.unit).localeCompare(b.bill+b.unit,"zh")).forEach(r=>{
      const index=createPrices.push({...r,cid})-1;
      opts.push('<option value="'+index+'">'+
        esc(cid+" · "+r.bill+(r.unit?" · "+r.unit:"")+" · "+money(r.price))+'</option>');
    });
  });
  $("cPrice").innerHTML=opts.join("");
}
function pickedPrice(){
  const v=$("cPrice").value;
  return v==="" ? null : createPrices[Number(v)];
}
function openCreate(){
  newKind="应收";
  $("cQty").value="1";
  $("cDeadline").value=today();
  $("cHint").textContent="";$("cHint").className="hint";
  renderKinds();fillCreateOptions();$("cPrice").value="";
  $("maskCreate").classList.remove("hidden");
  setTimeout(()=>$("cPrice").focus(),40);
}
function renderKinds(){
  [...$("cKinds").querySelectorAll("button")].forEach(b=>b.classList.toggle("on",b.dataset.kind===newKind));
}
async function submitCreate(){
  const p=pickedPrice();
  const qty=Number($("cQty").value), deadline=$("cDeadline").value;
  if(!p||!p.bid){$("cHint").textContent="Link a pricing line first";$("cHint").className="hint err";return;}
  const cid=p.cid.trim();
  if(!cid){$("cHint").textContent="The selected pricing has no project ID";$("cHint").className="hint err";return;}
  if(BAD.test(cid)){$("cHint").textContent="Project ID contains unsupported characters";$("cHint").className="hint err";return;}
  if(!isFinite(p.price)||p.price<0){$("cHint").textContent="The pricing unit price is invalid";$("cHint").className="hint err";return;}
  if(!(qty>0)){$("cHint").textContent="Quantity must be greater than 0";$("cHint").className="hint err";return;}
  if(!deadline){$("cHint").textContent="Due date is required";$("cHint").className="hint err";return;}
  $("cSubmit").disabled=true;
  try{
    await api(ADD_PATH,R,{record:{payloadFieldList:ledgerFields(p.bid,newKind,qty,deadline+" 00:00:00")}});
    $("maskCreate").classList.add("hidden");
    toast("Created "+newKind+" · "+cid);
    await loadAll(true);
    openDetail(cid);
  }catch(e){$("cHint").textContent="Save failed: "+e.message;$("cHint").className="hint err";}
  finally{$("cSubmit").disabled=false;}
}

const btnCreate=$("btnCreate");if(btnCreate)btnCreate.onclick=()=>openCreate();
$("search").oninput=filterCards;
$("cards").onclick=e=>{const c=e.target.closest("[data-card]");if(c)openDetail(c.dataset.card);};
$("btnBack").onclick=()=>closeDetail();
$("dpCal").addEventListener("click",e=>{
  const nav=e.target.closest("[data-cal-nav]");
  if(nav){
    const base=calCursor||new Date();
    calCursor=new Date(base.getFullYear(),base.getMonth()+(Number(nav.dataset.calNav)||0),1);
    selectedDate="";renderDetail(activeCid);return;
  }
  const day=e.target.closest("[data-cal-day]");
  if(day){
    const d=day.dataset.calDay;
    selectedDate=selectedDate===d?"":d;
    renderDetail(activeCid);
  }
});
$("dpSideTabs").addEventListener("click",e=>{
  const b=e.target.closest("[data-side]");
  if(!b)return;
  if(activeSide===b.dataset.side)return;
  activeSide=b.dataset.side;selectedDate="";
  renderDetail(activeCid);
});
$("dpRows").addEventListener("click",e=>{
  const pick=e.target.closest("[data-pick]");
  if(pick){togglePick(pick.dataset.pick);return;}
  const row=e.target.closest("[data-drawer]");
  if(row)openDrawer(row.dataset.drawer);
});
$("dpRows").addEventListener("keydown",e=>{
  if(e.key!=="Enter"&&e.key!==" ")return;
  const pick=e.target.closest("[data-pick]");
  if(pick){e.preventDefault();togglePick(pick.dataset.pick);return;}
  const row=e.target.closest("[data-drawer]");
  if(row){e.preventDefault();openDrawer(row.dataset.drawer);}
});
$("btnBatch").onclick=enterBatch;
$("cartCancel").onclick=exitBatch;
$("cartConfirm").onclick=submitBatch;
$("cartChips").addEventListener("input",e=>{
  const inp=e.target.closest("[data-cartamt]");
  if(!inp)return;
  const id=inp.dataset.cartamt;
  const r=recOf(id);
  const left=r?r.amount-r.paid:0;
  const v=Number(String(inp.value).replace(/[,\s]/g,""))||0;
  const bad=!(v>0)||v>left+0.01;
  inp.closest(".chip").classList.toggle("bad",bad);
  if(!bad)cartMap.set(id,Math.min(v,left));
  const sum=cartSum();
  $("cartCount").textContent=sum.n;$("cartTotal").textContent=money0(sum.total);
  $("cartConfirm").disabled=sum.n===0||bad;
});
$("cartChips").addEventListener("click",e=>{
  const del=e.target.closest("[data-cartdel]");
  if(!del)return;
  const id=del.dataset.cartdel;
  cartMap.delete(id);
  const row=$("dpRows").querySelector('[data-pick="'+id+'"]');
  if(row){row.classList.remove("sel");row.setAttribute("aria-checked","false");}
  syncCart();
});
$("maskDrawer").addEventListener("click",e=>{
  if(e.target===$("maskDrawer")){closeDrawer();return;}
  const rv=e.target.closest("[data-rev]");
  if(rv){askReverse(rv.dataset.rev);return;}
  const fill=e.target.closest("[data-drawerfill]");
  if(fill){openFill(fill.dataset.drawerfill);}
});
$("fAmt").oninput=updateFill;
$("fSave").onclick=submitFill;
$("kOk").onclick=runConfirm;
$("anomList").onclick=e=>{const b=e.target.closest("[data-claim]");if(b)openClaim(b.dataset.claim);};
$("cKinds").onclick=e=>{const b=e.target.closest("[data-kind]");if(b){newKind=b.dataset.kind;renderKinds();}};
$("cSubmit").onclick=submitCreate;
$("kSave").onclick=saveClaim;
document.addEventListener("click",e=>{const c=e.target.closest("[data-close]");if(c)$(c.dataset.close).classList.add("hidden");});
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"){
    let done=false;
    if(!$("maskDrawer").classList.contains("hidden")){closeDrawer();done=true;}
    ["maskConfirm","maskFill","maskClaim","maskCreate"].forEach(id=>{if(!$(id).classList.contains("hidden")){closeMask(id);done=true;}});
    if(!done&&batchMode){exitBatch();done=true;}
    if(!done&&!$("detailView").classList.contains("hidden"))closeDetail();
  }
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){e.preventDefault();$("search").focus();}
});
$("subTitle").textContent=D.subtitle||"";
if(location.hash)syncFromHash();
loadAll();
