const D = __DATA_JSON__;
const R = D.ledger, K = D.cash, KF = K.fields;
const ADD_PATH  = "/internal/lowcode/normal/app/table/record/add";
const EDIT_PATH = "/internal/lowcode/normal/app/table/record/edit";
const BAD = /[#"',}]/;
const $ = id => document.getElementById(id);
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
  const quiet=!text||text.indexOf("已连接")===0;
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
  if(!silent)setConn("加载中…","");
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
    setConn("已连接 · 可创建与修正","");
  }catch(e){showError("加载失败："+e.message);setConn("连接异常","err");}
  finally{$("skeleton").classList.add("hidden");}
}
function showError(msg){$("errBar").textContent=msg;$("errBar").classList.remove("hidden");}

function groupByContract(){
  const map = new Map();
  recs.forEach(r=>{
    const cid = r.cid || "未填项目";
    if(!map.has(cid)) map.set(cid, []);
    map.get(cid).push(r);
  });
  return new Map([...map.entries()].sort((a,b)=>compare(a[0],b[0])));
}
function sumOf(list){return list.reduce((a,r)=>({amt:a.amt+r.amount, got:a.got+r.paid}), {amt:0, got:0});}

function render(){
  searchText.clear();
  const cards=[];
  $("subTitle").textContent=groups.size+" 个项目 · "+recs.length+" 条收付明细";
  groups.forEach((list,cid)=>{
    const meta=projectMeta.get(cid)||{};
    searchText.set(cid,[cid,meta.customer,meta.name,meta.unit].concat(list.flatMap(r=>[r.bid,r.code,r.subject,r.bill,r.item,r.no])).join(" ").toLowerCase());
    const rr=list.filter(r=>sideOfRec(r.kind)==="应收"), pp=list.filter(r=>sideOfRec(r.kind)==="应付");
    const a=sumOf(rr), b=sumOf(pp);
    const pa=a.amt>0?Math.max(0,Math.min(100,a.got/a.amt*100)):0;
    const pb=b.amt>0?Math.max(0,Math.min(100,b.got/b.amt*100)):0;
    const metaHtml=(meta.customer||meta.name||meta.unit)
      ?'<div class="card-meta">'
        +(meta.customer?'<span><i>客户</i>'+esc(meta.customer)+'</span>':'')
        +(meta.name?'<span><i>项目</i>'+esc(meta.name)+'</span>':'')
        +(meta.unit?'<span><i>交付单元</i>'+esc(meta.unit)+'</span>':'')
        +'</div>'
      :'';
    cards.push('<div class="card" data-card="'+esc(cid)+'">'
      +'<div class="card-top"><span class="cid">'+esc(cid)+'</span><span class="cnum">'+list.length+' 条明细</span>'
      +'<button class="open-detail" aria-label="查看 '+esc(cid)+' 详情">查看详情<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M6 4l4 4-4 4"/></svg></button></div>'
      +metaHtml
      +'<div class="amounts">'
      +'<div class="cblock"><div class="amount-row"><span class="clabel">应收<small>'+rr.length+' 笔</small></span><b class="cval">'+money0(a.amt)+'</b></div>'
      +'<div class="amount-row sub"><span class="clabel">实收</span><b class="cval">'+money0(a.got)+'</b></div>'
      +'<div class="cbar"><i style="width:'+pa.toFixed(1)+'%"></i></div></div>'
      +'<div class="cblock pay"><div class="amount-row"><span class="clabel">应付<small>'+pp.length+' 笔</small></span><b class="cval">'+money0(b.amt)+'</b></div>'
      +'<div class="amount-row sub"><span class="clabel">实付</span><b class="cval">'+money0(b.got)+'</b></div>'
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
  return '<section class="cal"><div class="cal-head"><span class="cal-title">'+(m+1)+'月<small>'+y+'</small></span>'
    +'<div class="cal-nav"><button type="button" data-cal-nav="-1" aria-label="上个月">‹</button><button type="button" data-cal-nav="1" aria-label="下个月">›</button></div></div>'
    +'<div class="cal-week"><span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span></div>'
    +'<div class="cal-grid">'+cells+'</div>'
    +'<div class="cal-legend"><span><i class="rec"></i>应收未完成</span><span><i class="pay"></i>应付未完成</span><span><i class="done"></i>已完成</span></div>'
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
  const prog='<span class="dprog" title="已到账 '+money(r.paid)+' / 应收付 '+money(r.amount)+'">'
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
  if(!code)return r.subject||"未归类";
  return nameByCode.get(code.split("-")[0])||code.split("-")[0]||"未归类";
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
     '<div class="vgrp"><span class="vlab">收入</span>'
       +'<span class="vval'+(offR?" off":"")+'" title="应收 '+money0(sr.amt)+' / 实收 '+money0(sr.got)+'">'
       +'<span class="vk">应收</span><span class="n">'+money0(sr.amt)+'</span><span class="s">/</span><span class="n b">'+money0(sr.got)+'</span></span></div>'
    +'<div class="vgrp"><span class="vlab">支出</span>'
       +'<span class="vval'+(offP?" off":"")+'" title="应付 '+money0(sp.amt)+' / 实付 '+money0(sp.got)+'">'
       +'<span class="vk">应付</span><span class="n">'+money0(sp.amt)+'</span><span class="s">/</span><span class="n b">'+money0(sp.got)+'</span></span></div>';

  renderSideTabs(recv,pay);
  renderFilters(mine);
  const picked=(activeSide==="应付"?pay:recv).slice();

  const base=picked.slice().sort((a,b)=>cmpStr(a.deadline||"9999-99-99",b.deadline||"9999-99-99")||cmpStr(a.kind,b.kind)||cmpStr(a.no,b.no));
  const shown=selectedDate?base.filter(r=>r.deadline===selectedDate):base;

  $("dpCal").innerHTML=calendarHtml(base);

  const head=batchMode
    ? '<div class="dhead batch"><span></span><span>计费项 · 计费子项</span><span>应收 / 应付</span>'
      +'<span class="r">单价 × 数量</span><span class="r">金额</span><span class="r">截止日</span><span class="r">进度</span></div>'
    : '<div class="dhead"><span>计费项 · 计费子项</span><span>应收 / 应付</span>'
      +'<span class="r">单价 × 数量</span><span class="r">金额</span><span class="r">截止日</span><span class="r">进度</span></div>';
  $("dpRows").innerHTML = shown.length
    ? head+shown.map(rowHtml).join("")
    : '<div class="empty">'+(selectedDate?"该日期下暂无明细。":"该筛选下暂无明细。")+'</div>';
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
      +'<span class="cn">'+esc((isPay?"付 · ":"收 · ")+([r.bill,r.item].filter(Boolean).join(" · ")||r.bid||"—"))+'</span>'
      +'<span class="cw"><i>¥</i><input data-cartamt="'+esc(id)+'" value="'+Number(val).toFixed(2)+'" inputmode="decimal"></span>'
      +'<button class="cx" data-cartdel="'+esc(id)+'">×</button></span>';
  }).join("");
  $("cartCount").textContent=sum.n;
  $("cartTotal").textContent=money0(sum.total);
  const hint=$("cartHint");
  if(sum.n){
    const pays=ids.filter(id=>{const r=recOf(id);return r&&sideOfRec(r.kind)==="应付";}).length;
    hint.textContent="实收 "+(sum.n-pays)+" 笔 · 实付 "+pays+" 笔";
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
    if(!(amt>0)||amt>left+0.01){toast("金额不合法："+(r.bill||r.bid||"—"),"err");return;}
    items.push({r,amt});
  }
  $("cartConfirm").disabled=true;$("cartConfirm").textContent="提交中…";
  let ok=0;
  try{
    for(const {r,amt} of items){
      await api(ADD_PATH,K,{record:{payloadFieldList:cashPayload(r,amt,"批量登记")}});
      ok++;
    }
    toast("已创建 "+ok+" 笔实收实付");
    exitBatch();
    await loadAll(true);
  }catch(e){
    toast("第 "+(ok+1)+" 笔失败："+e.message,"err");
    $("cartHint").textContent="已成功 "+ok+" 笔，"+(e.network?"请核对下一笔状态":"余下未写入");
    await loadAll(true);
    if(ok>0||e.network)exitBatch();
  }finally{
    $("cartConfirm").disabled=false;$("cartConfirm").textContent="确认";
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
  $("dwTitle").textContent=[r.bill,r.item].filter(Boolean).join(" · ")||r.bid||"未命名";
  $("dwSub").textContent=[r.cid||"未填项目",r.no||"无流水ID",r.deadline?("截止 "+r.deadline):"无截止日"]
    .join(" · ");

  const paidLabel = isPay?"已付款":"已到账";
  const amtCls = over?" od":"";
  $("dwStats").innerHTML=
     '<div class="dstat'+(isPay?" payc":"")+'"><span class="l">'+(isPay?"应付":"应收")+'金额</span>'
       +'<span class="v'+(isPay?" pay":"")+'">'+money0(r.amount)+'</span></div>'
    +'<div class="dstat payc"><span class="l">'+paidLabel+'</span><span class="v pay">'+money0(r.paid)+'</span>'
       +'<div class="dbar2"><i style="width:'+pg.pct.toFixed(1)+'%"></i></div></div>'
    +'<div class="dstat"><span class="l">'+(done?"差额":(isPay?"待付":"待收"))+'</span>'
       +'<span class="v'+amtCls+'">'+(done?"已平":money0(Math.abs(diff)))+'</span>'
       +'<div class="dbar2" style="visibility:hidden"></div></div>';

  $("dwListTitle").textContent=isPay?"付款明细":"到账明细";
  $("dwListSum").textContent=list.length+" 笔 · 合计 "+money(r.paid);
  $("dwList").innerHTML=list.length?list.map(c=>{
    const cp=sideOfCash(c.kind)==="应付";
    const neg=c.amount<0;
    return '<div class="crow'+(cp?' pay':'')+'">'
      +'<div class="cwrap"><span class="ck">'+esc(cp?"付款":"到账")+'</span>'
      +'<span class="cno">'+esc(c.no||"无流水号")+'</span>'
      +(c.note?'<span class="cnote">'+esc(c.note)+'</span>':'')
      +'</div>'
      +'<span class="cam'+(neg?" neg":"")+'">'+(neg?"":"+")+money(c.amount)+'</span>'
      +(neg?'<span class="mini ph">冲正</span>':'<button class="mini" data-rev="'+esc(c.id)+'">冲正</button>')
      +'</div>';
  }).join(""):'<div class="quiet">暂无'+(isPay?"付款":"到账")+'记录，可在下方登记第一笔。</div>';

  $("dwState").innerHTML = done ? "已结清，无可登记余额"
    : over ? ('已超'+(isPay?"付":"收")+' <span class="od">'+money0(-diff)+'</span>，需先冲正')
    : (isPay?"待付 ":"待收 ")+'<b>'+money0(diff)+'</b>';
  $("dwAction").innerHTML = done ? ""
    : '<button class="btn primary" data-drawerfill="'+esc(r.id)+'">登记'+(isPay?"实付":"实收")+'</button>';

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
  $("anomCount").textContent=loose.length?loose.length+" 条":"";
  $("anomList").innerHTML=loose.map(c=>
    '<div class="arow"><span class="an">'+esc(c.ledger||"无记账ID")+'</span>'+
    '<span class="ak">'+esc(c.kind)+'</span>'+
    '<span class="aa">'+money(c.amount)+'</span>'+
    '<button class="btn sm" data-claim="'+esc(c.id)+'">认领</button></div>').join("");
}

function openClaim(id){
  const c=cashOf(id); if(!c) return;
  claimTarget=c;
  const candidates=recs.filter(r=>r.no && ((c.kind==="实收" && r.kind==="应收") || (c.kind==="实付" && r.kind==="应付")));
  $("kInfo").textContent=c.kind+" "+money(c.amount)+" · 原记账 ID "+(c.ledger||"未填");
  $("kTarget").innerHTML='<option value="">'+(candidates.length?"请选择同方向的记账记录":"无同方向的记账记录")+'</option>'+candidates.map(r=>
    '<option value="'+esc(r.no)+'">'+esc(r.no)+' · '+esc(r.cid||"未填项目")+' · '+esc(r.item||r.bill||"")+' · '+money(r.amount)+' · '+esc(r.deadline||"无截止日")+'</option>'
  ).join("");
  $("kHint").textContent="";$("kHint").className="hint";
  $("maskClaim").classList.remove("hidden");
}
async function saveClaim(){
  if(!claimTarget) return;
  const target=$("kTarget").value;
  if(!target){$("kHint").textContent="请选择要挂的应收应付行";$("kHint").className="hint err";return;}
  $("kSave").disabled=true;
  try{
    await api(EDIT_PATH,K,{record:{id:claimTarget.id,payloadFieldList:[
      {name:KF.ledger,value:[{text:target,type:"text"}]}
    ]}});
    $("maskClaim").classList.add("hidden");
    toast("已挂到 "+target);
    claimTarget=null;
    await loadAll(true);
  }catch(e){$("kHint").textContent="认领失败："+e.message;$("kHint").className="hint err";}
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
  if(!r.no) throw new Error("缺少记账 ID，不能登记收付");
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
  if(Math.abs(diff)<=0.01){toast("该条已平，无需再登记","err");return;}
  if(diff<0){toast("该条已超收，先冲正再登记","err");return;}
  fillRec=r;
  const isPay=sideOfRec(r.kind)==="应付";
  $("fTitle").textContent=isPay?"登记实付":"登记实收";
  $("fSub").textContent=(r.cid||"")+" · "+(r.no||"无流水ID");
  $("fMeta").textContent=[r.code,r.subject,r.bill,r.item].filter(Boolean).join("-")+
    (r.deadline?" · 到期 "+r.deadline:" · 无到期日")+" · 剩余 "+money(diff);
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
  if(!(v>0)){h.textContent="金额必须大于 0";h.className="fhint err";btn.disabled=true;btn.textContent="确认登记";return;}
  if(v>diff+0.01){h.textContent="超出剩余 "+money(diff)+"，最多 "+money(diff);h.className="fhint err";btn.disabled=true;btn.textContent="金额超额";return;}
  const left=diff-v;
  h.textContent="登记后剩余 "+money(Math.max(0,left))+(Math.abs(left)<=0.01?" · 结清后该行锁定":"");
  h.className="fhint";btn.disabled=false;
  btn.textContent="确认登记 "+money(v);
}
async function submitFill(){
  if(!fillRec)return;
  const r=fillRec, diff=r.amount-r.paid, v=fillAmount();
  if(!(v>0)||v>diff+0.01){updateFill();return;}
  const isPay=sideOfRec(r.kind)==="应付", note=$("fNote").value.trim();
  if(!r.no){toast("缺少记账 ID，不能登记收付","err");return;}
  const list=cashPayload(r,v,note);
  $("fSave").disabled=true;
  try{
    await api(ADD_PATH,K,{record:{payloadFieldList:list}});
    closeMask("maskFill");fillRec=null;closeDrawer();
    toast("已登记"+(isPay?"实付 ":"实收 ")+money(v));
    await loadAll(true);
  }catch(e){
    $("fHint").textContent="写入失败："+e.message;$("fHint").className="fhint err";
  }finally{$("fSave").disabled=false;}
}
function askReverse(id){
  const c=cashOf(id); if(!c) return;
  const r=c.matched;
  if(!r){toast("找不到对应应收应付行，无法冲正","err");return;}
  askConfirm("冲正这笔"+c.kind,
    "将新增一笔 "+money(-c.amount)+" 的"+c.kind+"，备注「冲正 "+c.no+"」。原记录保留不删除，冲正后该条待收付额会回升。",
    ()=>reverseCash(c,r));
}
async function reverseCash(c,r){
  if(!r.no) throw new Error("缺少记账 ID，不能登记收付");
  const list=[
    {name:KF.ledger,value:[{text:r.no,type:"text"}]},
    {name:KF.kind,value:c.kind},
    {name:KF.amount,value:Number(-c.amount)}
  ];
  if(KF.note) list.push({name:KF.note,value:[{text:"冲正 "+c.no,type:"text"}]});
  await api(ADD_PATH,K,{record:{payloadFieldList:list}});
  closeMask("maskConfirm");closeDrawer();toast("已冲正 "+c.no);
  await loadAll(true);
}

let createPrices=[];
function fillCreateOptions(){
  createPrices=[];
  const sorted=[...contracts.entries()].sort((a,b)=>compare(a[0],b[0]));
  const opts=['<option value="">选择一条定价标准</option>'];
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
  if(!p||!p.bid){$("cHint").textContent="必须关联一条定价标准";$("cHint").className="hint err";return;}
  const cid=p.cid.trim();
  if(!cid){$("cHint").textContent="所选定价缺少项目ID";$("cHint").className="hint err";return;}
  if(BAD.test(cid)){$("cHint").textContent="项目ID 含不支持的字符";$("cHint").className="hint err";return;}
  if(!isFinite(p.price)||p.price<0){$("cHint").textContent="该定价单价异常";$("cHint").className="hint err";return;}
  if(!(qty>0)){$("cHint").textContent="数量需大于 0";$("cHint").className="hint err";return;}
  if(!deadline){$("cHint").textContent="到期日必填";$("cHint").className="hint err";return;}
  $("cSubmit").disabled=true;
  try{
    await api(ADD_PATH,R,{record:{payloadFieldList:ledgerFields(p.bid,newKind,qty,deadline+" 00:00:00")}});
    $("maskCreate").classList.add("hidden");
    toast("已创建"+newKind+" · "+cid);
    await loadAll(true);
    openDetail(cid);
  }catch(e){$("cHint").textContent="写入失败："+e.message;$("cHint").className="hint err";}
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
