const D = __DATA_JSON__;
const $ = id => document.getElementById(id);
let retryTimer, loading=false, loaded=false;
let recs=[], cashes=[], billInfo=new Map(), subjByCode=new Map(), projectMeta=new Map();
let side="", year=new Date().getFullYear();
function esc(v){return String(v==null?"":v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
const formatAmount = new Intl.NumberFormat("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2}).format;
function money0(v){return "¥"+formatAmount(Number(v)||0);}
function compact(v){
  const n=Number(v)||0, a=Math.abs(n);
  if(a>=10000) return "¥"+ (n/10000).toFixed(a>=100000?0:1) +"万";
  if(a>=1000) return "¥"+ (n/1000).toFixed(1) +"k";
  return "¥"+ Math.round(n);
}
function today(){const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function sideOfRec(kind){return /应付/.test(kind)?"应付":"应收";}
function sideOfCash(kind){return /实付/.test(kind)?"应付":"应收";}
function labelGot(s){return s==="应收"?"实收":"实付";}
function labelRate(s){return s==="应收"?"回款率":"付款率";}

const REQUEST_TIMEOUT = 15000;
/* api.js */
/* match.js */
function pickDefaultYear(){
  const ys=years;
  if(!ys.length) return new Date().getFullYear();
  const now=new Date().getFullYear();
  return ys.includes(now)?now:ys[ys.length-1];
}
let years=[];
function yearSet(){
  const s=new Set();
  recs.forEach(r=>{if(r.deadline) s.add(Number(r.deadline.slice(0,4)));});
  return [...s].filter(y=>y>1990).sort((a,b)=>a-b);
}
/* Browsable range: data years ∪ current year, with a 1-year buffer on each side so paging to an empty year never "gets stuck" */
function yearRange(){
  const ys=years;
  const now=new Date().getFullYear();
  const min=Math.min(now, ...(ys.length?ys:[now]))-1;
  const max=Math.max(now, ...(ys.length?ys:[now]))+1;
  const out=[];
  for(let y=min;y<=max;y++) out.push(y);
  return out;
}
function hasData(y){
  return recs.some(r=>selected(r) && r.deadline && Number(r.deadline.slice(0,4))===y);
}

async function loadAll(){
  if(loading)return;
  clearTimeout(retryTimer);
  loading=true;
  $("errBar").classList.add("hidden");
  try{
    const {catalog,records,payments}=await loadAccounts();
    recs=records;
    cashes=payments;
    years=yearSet();
    if(!yearRange().includes(year))year=pickDefaultYear();
    subjByCode=new Map(catalog.subjects.map(s=>[s.code,s.name]));
    billInfo=catalog.bills;
    if(D.projects&&D.projects.table_name){
      try{
        const rows=await readRows(D.projects),f=D.projects.fields;
        projectMeta=new Map();
        rows.forEach(row=>{
          const map=mapOf(row),cid=textOf(map[f.project_id]).trim();
          if(!cid)return;
          projectMeta.set(cid,{customer:textOf(map[f.customer]).trim(),name:textOf(map[f.project]).trim(),unit:textOf(map[f.unit]).trim()});
        });
      }catch(e){/* If reading contracted projects fails, fall back to showing only the project ID */}
    }
    loaded=true;
    render();
  }catch(e){
    showError((loaded?"更新失败，保留上次结果。":"")+e.message);
    if(e.network)retryTimer=setTimeout(loadAll,4000);
  }finally{
    $("skeleton").classList.add("hidden");
    loading=false;
  }
}
function showError(msg){$("errBar").textContent=msg;$("errBar").classList.remove("hidden");}
const sum=(rows,key)=>rows.reduce((a,r)=>a+r[key],0);
const remaining=r=>Math.max(0,Math.round((r.amount-r.paid)*100)/100);
const dayDiff=(a,b)=>(Date.parse(a)-Date.parse(b))/86400000;
const selected=r=>!side||sideOfRec(r.kind)===side;
const annual=()=>recs.filter(r=>selected(r)&&r.deadline.startsWith(year+"-"));
function totals(rows){
  let income=0,cost=0,received=0,paid=0;
  for(const r of rows){
    if(sideOfRec(r.kind)==="应收"){income+=r.amount;received+=r.paid;}
    else{cost+=r.amount;paid+=r.paid;}
  }
  return [income,cost,received,paid];
}
function forecast(rows,date,n){
  return rows.filter(r=>r.deadline>=date&&dayDiff(r.deadline,date)<n&&remaining(r)>0);
}
function group(rows,key){
  const groups=new Map();
  for(const r of rows){
    const k=key(r);
    if(!groups.has(k))groups.set(k,[]);
    groups.get(k).push(r);
  }
  return groups;
}
function kpi(name,value,note="",warn=false){
  return '<div class="kpi"><div class="lab">'+name+'</div><div class="val'+(warn?' pos':'')+'">'+value+'</div><div class="note">'+note+'</div></div>';
}
function rate(rows){
  const due=sum(rows,"amount"),paid=sum(rows,"paid");
  const n=due>0?paid/due*100:0;
  if(n.toFixed(2)==="100.00"&&rows.some(r=>remaining(r)>0))return n<100?"&lt;100.00%":"100.00%（有未结）";
  return n.toFixed(2)+"%";
}
function pctOf(part,total){
  return (total>0?part/total*100:0).toFixed(2)+"%";
}
function money(v){const full=money0(v);return '<span title="'+full+'">'+(Math.abs(v)>=1000000?compact(v):full)+'</span>';}
function render(){
  if(!loaded)return;
  closeDrawer();
  $("board").classList.remove("hidden");
  $("skeleton").classList.add("hidden");
  renderYears();
  const rows=annual(),date=today(),open=rows.filter(r=>remaining(r)>0);
  const late=open.filter(r=>r.deadline<date).sort((a,b)=>a.deadline.localeCompare(b.deadline));
  const [a,b,c,d]=totals(rows);
  $("kpis").classList.toggle("overview",!side);
  if(!side){
    $("kpis").innerHTML=kpi("应收",money(a),"实收 "+money(c)+" · "+(a>0?pctOf(c,a):"—"))+
      kpi("应付",money(b),"实付 "+money(d)+" · "+(b>0?pctOf(d,b):"—"));
  }else{
    const count=rows.filter(r=>r.amount>0).length;
    const done=rows.filter(r=>r.amount>0&&!remaining(r)).length;
    $("kpis").innerHTML=kpi(side+"总额",money(a+b),rows.length+" 笔")+
      kpi(labelGot(side)+"合计",money(c+d),"按截止日归集")+
      kpi(side==="应收"?"待收":"待付",money(open.reduce((n,r)=>n+remaining(r),0)),open.length+" 笔")+
      kpi(labelRate(side),rate(rows),"结清 "+done+"/"+count+" 笔")+
      kpi("逾期未"+side[1],money(late.reduce((n,r)=>n+remaining(r),0)),late.length+" 笔",!!late.length);
  }
  $("riskSection").hidden=!side||!late.length;
  if(side){
    $("riskList").innerHTML=late.map((r,i)=>'<button class="rk" data-late="'+i+'"><span class="kb"><span class="kt">'+esc([r.cid,r.bill,r.item].filter(Boolean).join(" · "))+'</span><span class="km">'+r.deadline+' · 逾期 '+dayDiff(date,r.deadline)+' 天</span></span><span class="ka">'+money0(remaining(r))+'</span></button>').join("");
    $("riskList").onclick=e=>{const b=e.target.closest("[data-late]");if(b)details("逾期明细",[late[b.dataset.late]]);};
    renderAging(open,date);
  }
  $("ageSection").hidden=!side;
  $("forecastTitle").textContent=side?"预计"+side[1]+"款":"预计净流入";
  renderForecast(date);
  renderChart(rows);
  renderContracts(rows);
  renderAlerts(rows,late);
}
function renderForecast(date){
  const rows=recs.filter(selected), periods=[7,30,90];
  $("forecast").innerHTML=periods.map(n=>{
    const list=forecast(rows,date,n);
    let a=0,b=0;
    for(const r of list)if(sideOfRec(r.kind)==="应收")a+=remaining(r);else b+=remaining(r);
    const v=side?a+b:a-b;
    return '<button data-days="'+n+'"><span>未来 '+n+' 天</span><b class="'+(v<0?'negative':'')+'">'+money(v)+'</b><small>'+
      (side?list.length+" 笔待"+side[1]:"收 "+money0(a)+" · 付 "+money0(b))+'</small></button>';
  }).join("");
  $("forecast").onclick=e=>{
    const b=e.target.closest("[data-days]");
    if(b)details("未来 "+b.dataset.days+" 天",forecast(rows,date,+b.dataset.days));
  };
}
function renderAging(rows,date){
  const groups=[[],[],[],[],[]],labels=["未到期","1–30 天","31–60 天","61–90 天","90 天以上"];
  let total=0,weighted=0;
  for(const r of rows){
    const days=Math.max(0,dayDiff(date,r.deadline));
    groups[Math.min(4,Math.ceil(days/30))].push(r);
    total+=remaining(r);
    weighted+=remaining(r)*days;
  }
  $("aSp").textContent="加权账龄 "+(total?(weighted/total).toFixed(1)+" 天":"—");
  $("aging").innerHTML=total?groups.map((g,i)=>{
    const amt=g.reduce((n,r)=>n+remaining(r),0),share=amt/total*100;
    return '<button class="ag-row" data-ag="'+i+'" '+(!amt?'disabled':'')+'><span class="ag-l">'+labels[i]+'</span><span class="ag-b"><i style="width:'+share+'%;background:var(--'+(i>2?'red':i?'amber':'accent')+')"></i></span><span class="ag-amt">'+money0(amt)+'</span><span class="ag-pct">'+share.toFixed(2)+'%</span></button>';
  }).join(""):'<div class="empty">暂无未结款项</div>';
  $("aging").onclick=e=>{const b=e.target.closest("[data-ag]");if(b)details(labels[b.dataset.ag],groups[b.dataset.ag]);};
}
function renderChart(rows){
  const months=Array.from({length:12},()=>[]);
  for(const r of rows)months[Number(r.deadline.slice(5,7))-1]?.push(r);
  /* One bar = one direction: bar height is receivable/payable, inner fill is actual cash in/out */
  const cssVar=(name,fallback)=>{
    try{return getComputedStyle(document.documentElement).getPropertyValue(name).trim()||fallback}catch(e){return fallback}
  };
  const recGroup={due:0,got:2,dueName:"应收",gotName:"实收",dueColor:cssVar("--chart-rec-due","#58718f"),gotColor:cssVar("--chart-rec-got","#9db8e8")};
  const payGroup={due:1,got:3,dueName:"应付",gotName:"实付",dueColor:cssVar("--chart-pay-due","#8a7250"),gotColor:cssVar("--chart-pay-got","#d6b171")};
  const groups=side==="应收"?[recGroup]:side==="应付"?[payGroup]:[recGroup,payGroup];
  const values=months.map(totals);
  const numbers=values.flatMap(v=>groups.flatMap(g=>[v[g.due],v[g.got]]));
  const hi=Math.max(1,...numbers),lo=Math.min(0,...numbers);
  const y=n=>178-158*(n-lo)/(hi-lo);
  $("mTitle").textContent=year+" 年月度"+(side?side+"与"+labelGot(side):"收支");
  $("legend").innerHTML=groups.map(g=>'<span><i style="background:'+g.dueColor+'"></i>'+g.dueName+'</span><span><i style="background:'+g.gotColor+'"></i>'+g.gotName+'</span>').join("");
  let svg="";
  for(let i=0;i<=3;i++){
    const v=lo+(hi-lo)*i/3;
    svg+='<line class="gline" x1="66" x2="750" y1="'+y(v)+'" y2="'+y(v)+'"/><text class="axis" x="59" y="'+(y(v)+4)+'" text-anchor="end">'+compact(v)+'</text>';
  }
  const bw=groups.length===1?20:15, gap=groups.length===1?0:8;
  const span=groups.length*bw+(groups.length-1)*gap;
  values.forEach((v,i)=>{
    const x=66+i*57,x0=x+28-span/2,base=y(0);
    svg+='<g data-m="'+i+'"><rect width="57" height="200" x="'+x+'" fill="transparent"/>';
    groups.forEach((g,j)=>{
      const due=v[g.due]||0, got=v[g.got]||0, full=Math.max(due,got);
      if(!full)return;
      const bx=x0+j*(bw+gap), top=y(full);
      const tip=g.dueName+" "+money0(due)+" · "+g.gotName+" "+money0(got);
      svg+='<rect x="'+bx+'" y="'+top+'" width="'+bw+'" height="'+Math.max(1,base-top)+'" rx="2" fill="'+g.dueColor+'" fill-opacity=".45"><title>'+tip+'</title></rect>';
      if(got>0){
        const gy=Math.min(y(got),base);
        svg+='<rect x="'+bx+'" y="'+gy+'" width="'+bw+'" height="'+Math.max(1,base-gy)+'" rx="2" fill="'+g.gotColor+'"><title>'+tip+'</title></rect>';
      }
    });
    svg+='<text class="axis m" text-anchor="middle" x="'+(x+28)+'" y="201">'+(i+1)+'</text></g>';
  });
  $("chart").innerHTML=svg;
  $("chart").onclick=e=>{const g=e.target.closest("[data-m]");if(g)details((+g.dataset.m+1)+" 月",months[g.dataset.m]);};
}
function tableRow(name,cols,tag="div",attrs=""){
  return '<'+tag+' class="tr" '+attrs+'><span>'+esc(name)+'</span>'+cols.map(v=>'<span>'+v+'</span>').join("")+'</'+tag+'>';
}
function projectMetaOf(cid){
  const meta=projectMeta.get(cid)||{};
  return {customer:meta.customer||"—",name:meta.name||cid,unit:meta.unit||"—"};
}
function renderContracts(rows){
  const list=Array.from(group(rows,r=>r.cid||"未填项目"),([cid,items])=>{
    const [a,b,c,d]=totals(items);
    return {cid,items,meta:projectMetaOf(cid),sort:side?a+b:a-b,cols:side?[money(a+b),money(c+d),rate(items)]:[money(a),money(b),money(a-b),money(c-d)]};
  }).sort((x,y)=>y.sort-x.sort);
  $("topTitle").textContent=side?(side==="应收"?"项目回款排行":"项目付款排行"):"项目经营贡献";
  const headCols=side?[side,labelGot(side),labelRate(side)]:["应收","应付","收支差额","实际净流入"];
  $("topRows").innerHTML=list.length?tableRow("客户",["项目","交付单元"].concat(headCols))+
    list.map((x,i)=>tableRow(x.meta.customer,[x.meta.name,x.meta.unit].concat(x.cols),"button",'data-contract="'+i+'" title="'+esc(x.cid)+'"')).join(""):'<div class="empty">该年度没有项目明细</div>';
  $("topRows").onclick=e=>{const b=e.target.closest("[data-contract]");if(b){const x=list[b.dataset.contract];details(x.meta.name||x.cid,x.items);}};
}
function details(title,rows){
  showDrawer(title,rows.length+" 笔",detailBlocks(rows),undefined,rows);
}
function subjectPath(r){
  const bill=billInfo.get(r.bid),code=r.code||bill?.code;
  const path=[];
  if(code){
    const parts=code.split("-");
    for(let i=1;i<=parts.length;i++){
      const key=parts.slice(0,i).join("-");
      path.push(subjByCode.get(key)||"未归类");
    }
  }else path.push("未归类");
  path.push(r.item||"未填计费子项");
  return path;
}
function renderAlerts(rows=annual(),late){
  const date=today();
  for(const r of rows)r.path ||= subjectPath(r);
  const alerts=[];
  function add(title,list,draw=drRow){
    if(list.length)alerts.push({title,list,draw});
  }
  if(!side)add("逾期未结",late||rows.filter(r=>r.deadline<date&&remaining(r)>0).sort((a,b)=>a.deadline.localeCompare(b.deadline)));
  add("超额收付",rows.filter(r=>Math.round((r.paid-r.amount)*100)>0));
  add("科目关联缺失",rows.filter(r=>!billInfo.has(r.bid)||r.path.includes("未归类")||r.path.some(n=>n.endsWith(" · 未归类"))));
  add("未填截止日 · 全部",recs.filter(r=>selected(r)&&!r.deadline));
  add("未认领流水 · 全部",cashes.filter(c=>!c.matched&&(!side||sideOfCash(c.kind)===side)),
    c=>'<div class="dr-row">'+esc(c.kind+" · "+c.no)+"　"+money0(c.amount)+'</div>');
  $("alertBar").innerHTML=alerts.map((a,i)=>'<button data-alert="'+i+'">'+a.title+"　"+a.list.length+' ›</button>').join("");
  $("alertBar").onclick=e=>{
    const b=e.target.closest("[data-alert]");
    if(!b)return;
    const a=alerts[b.dataset.alert];
    if(a.draw===drRow)details(a.title,a.list);
    else showDrawer(a.title,a.list.length+" 条",a.list.map(r=>a.draw(r)),undefined,null);
  };
}
function renderYears(){
  const range=yearRange();
  const i=range.indexOf(year);
  const prev=range[i-1], next=range[i+1];
  $("years").innerHTML =
    '<button class="ystep" data-ystep="-1"'+(prev===undefined?' disabled':'')+' title="上一年'+(prev!==undefined?' '+prev:'')+'">‹</button>'+
    '<span class="ynow" id="yNow">'+year+(hasData(year)?'':' ·无数据')+'</span>'+
    '<button class="ystep" data-ystep="1"'+(next===undefined?' disabled':'')+' title="下一年'+(next!==undefined?' '+next:'')+'">›</button>';
}

function customerOf(r){
  const m=projectMeta.get(r.cid)||{};
  return m.customer||"未关联客户";
}
function projectNameOf(r){
  if(!r.cid)return "未填项目";
  const m=projectMeta.get(r.cid)||{};
  return m.name||r.cid;
}
function drRow(r){
  const kind=r.kind||"应收";
  const isPay=kind==="应付";
  const rest=remaining(r);
  const done=rest<=0.01;
  const over=r.paid>r.amount+0.01;
  const pct=r.amount>0?Math.max(0,Math.min(100,r.paid/r.amount*100)):0;
  const badge=done?"已结清":(r.paid>0?"部分"+(isPay?"付":"收"):"未"+(isPay?"付":"收"));
  const bcls=done?"done":(r.paid>0?"part":"open");
  const fullPath=[r.subject,r.bill,r.item].filter(Boolean).join(" / ")||r.bid||"";
  const itemName=r.item||r.bill||r.bid||"未分类";
  const cash=r.cash||[];
  const cashHtml=cash.length?cash.map(c=>'<div class="dc-cl"><span class="dc-cno">'+esc(c.no||"—")+'</span>'
      +(c.note?'<span class="dc-cnote">'+esc(c.note)+'</span>':'')
      +'<b'+(c.amount<0?' class="neg"':'')+'>'+(c.amount<0?"-":"+")+money0(Math.abs(c.amount))+'</b></div>').join("")
    :'<div class="dc-empty">暂无收付流水</div>';
  return '<article class="dc" tabindex="0" data-open="'+(done?"0":"1")+'">'
    +'<button type="button" class="dc-head" aria-expanded="false">'
      +'<span class="dc-proj" title="'+esc(r.cid)+'">'+esc(projectNameOf(r))+'</span>'
      +'<span class="dc-badge '+bcls+'">'+badge+'</span>'
      +'<span class="dc-amt">'+money0(r.amount)+'</span>'
    +'</button>'
    +'<div class="dc-sub">'
      +'<span class="dc-kind '+(isPay?"pay":"rec")+'">'+esc(kind)+'</span>'
      +'<span class="dc-item" title="'+esc(fullPath)+'">'+esc(itemName)+'</span>'
      +'<span class="dc-due">'+(r.deadline?"截止 "+esc(r.deadline.slice(5)):"无截止日")+'</span>'
      +'<span class="dc-calc" title="单价 × 数量">'+money0(r.price)+' × '+esc(r.qty)+'</span>'
    +'</div>'
    +'<div class="dc-progress"><span class="dc-bar"><i style="width:'+pct.toFixed(1)+'%"></i></span>'
      +'<span class="dc-pct">'+Math.round(pct)+'%</span></div>'
    +'<div class="dc-foot">'
      +'<span>'+(isPay?"实付":"实收")+' '+money0(r.paid)+'</span>'
      +(rest>0.01?'<span class="rest">未'+(isPay?"付":"收")+' '+money0(rest)+'</span>':'')
      +(over?'<span class="rest">超额 '+money0(r.paid-r.amount)+'</span>':'')
      +'<span class="dc-more">'+(cash.length?"流水 "+cash.length+" 笔 · 展开":"展开")+'</span>'
    +'</div>'
    +'<div class="dc-cash" hidden>'+cashHtml+'</div>'
    +'</article>';
}
/* Group by customer with subtotal per group, so multiple entries per customer are easy to scan */
function detailBlocks(rows){
  const groups=new Map();
  rows.forEach(r=>{
    const key=customerOf(r);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r);
  });
  const ordered=[...groups.entries()].sort((x,y)=>{
    const ox=x[1].reduce((n,r)=>n+remaining(r),0),oy=y[1].reduce((n,r)=>n+remaining(r),0);
    return oy-ox||sum(y[1],"amount")-sum(x[1],"amount");
  });
  const html=[];
  ordered.forEach(([customer,list])=>{
    list.sort((a,b)=>{
      const x=String(a.deadline||""),y=String(b.deadline||"");
      if(x!==y)return x<y?-1:1;
      const kx=String(a.kind||""),ky=String(b.kind||"");
      return kx<ky?-1:kx>ky?1:0;
    });
    const openSum=list.reduce((n,r)=>n+remaining(r),0);
    html.push('<section class="dr-grp-wrap"><div class="dr-grp"><span>'+esc(customer)+'</span>'
      +'<small>'+(list.length>1?list.length+' 笔 · ':'')+(openSum>0.01?'未结 '+money0(openSum):'已结清')+'</small></div>'
      +list.map(drRow).join("")+'</section>');
  });
  return html;
}
function drawerSummary(rows){
  const recs=rows.filter(r=>r.kind&&sideOfRec(r.kind)==="应收");
  const pays=rows.filter(r=>r.kind&&sideOfRec(r.kind)==="应付");
  const cell=(k,v,open)=>'<div class="dr-kpi'+(open>0.01?" due":" zero")+'"><span>'+k+'</span><b>'+money0(v)+'</b></div>';
  let html="";
  if(recs.length){
    const open=recs.reduce((n,r)=>n+remaining(r),0);
    html+=cell("应收",sum(recs,"amount"),open)+cell("实收",sum(recs,"paid"),0)+cell("未结",open,open);
  }
  if(pays.length){
    const open=pays.reduce((n,r)=>n+remaining(r),0);
    html+=cell("应付",sum(pays,"amount"),open)+cell("实付",sum(pays,"paid"),0)+cell("未付",open,open);
  }
  return html;
}
function showDrawer(title, sub, rows, empty, records){
  $("drTitle").textContent=title;
  $("drSub").textContent=sub;
  const sumHtml=records&&records.length?drawerSummary(records):"";
  $("drSum").innerHTML=sumHtml;
  $("drSum").classList.toggle("hidden",!sumHtml);
  const openCount=records?records.filter(r=>remaining(r)>0.01).length:0;
  const showFilter=!!(records&&records.length>1&&openCount>0&&openCount<records.length);
  $("drFilter").classList.toggle("hidden",!showFilter);
  const chip=$("drOpenOnly");
  chip.textContent="只看未结 ("+openCount+")";
  chip.classList.remove("on");chip.setAttribute("aria-pressed","false");
  $("drBody").classList.remove("hide-settled");
  $("drBody").scrollTop=0;
  $("drBody").innerHTML = rows.length ? rows.join("") : '<div class="empty">'+esc(empty||"没有明细。")+'</div>';
  $("drawer").inert=false;$("drawer").classList.add("on");$("drMask").classList.add("on");
}
function closeDrawer(){$("drawer").inert=true;$("drawer").classList.remove("on");$("drMask").classList.remove("on");}
$("drOpenOnly").onclick=()=>{
  const chip=$("drOpenOnly"), on=chip.getAttribute("aria-pressed")!=="true";
  chip.setAttribute("aria-pressed",String(on));chip.classList.toggle("on",on);
  $("drBody").classList.toggle("hide-settled",on);
  $("drBody").scrollTop=0;
};
$("drBody").onclick=e=>{
  if(e.target.closest(".dc-cash"))return;
  const card=e.target.closest(".dc");
  if(!card)return;
  const box=card.querySelector(".dc-cash"),head=card.querySelector(".dc-head");
  const open=box.hidden;
  box.hidden=!open;
  if(head)head.setAttribute("aria-expanded",String(open));
  const more=card.querySelector(".dc-more");
  if(more)more.textContent=open?"收起流水":"展开流水";
};
$("drClose").onclick=closeDrawer;
$("drMask").onclick=closeDrawer;
$("sideSeg").onclick=e=>{
  const b=e.target.closest("[data-side]"); if(!b)return;
  side=b.dataset.side;
  [...$("sideSeg").querySelectorAll("button")].forEach(x=>x.classList.toggle("on",x.dataset.side===side));
  render();
};
$("years").onclick=e=>{
  const b=e.target.closest("[data-ystep]");
  if(!b) return;
  const range=yearRange(), i=range.indexOf(year);
  const t=range[i+Number(b.dataset.ystep)];
  if(t===undefined) return;
  year=t; render();
};
document.addEventListener("keydown",e=>{
  if(e.key==="Escape" && $("drawer").classList.contains("on")){closeDrawer();return;}
  if(["INPUT","TEXTAREA","SELECT"].includes(document.activeElement.tagName)) return;
  if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
    const range=yearRange(), i=range.indexOf(year);
    const t=range[i+(e.key==="ArrowLeft"?-1:1)];
    if(t!==undefined){e.preventDefault();year=t;render();}
  }
});
document.addEventListener("keydown",e=>{
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){e.preventDefault();}
  if(e.key.toLowerCase()==="r"&&!["INPUT","TEXTAREA","SELECT"].includes(document.activeElement.tagName))loadAll();
});

loadAll();
