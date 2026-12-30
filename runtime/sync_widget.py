# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Bottom-right revision queue: how many local changes still wait for the connector."""
from __future__ import annotations

import json

LABELS = {
    "zh": {"title": "修订", "empty": "没有待推送的变更", "confirm": "确认", "retry": "重试",
           "drop": "删除这条修订",
           "remoteId": "远端", "localId": "本地",
           "off": "仅本地", "pending": "待推送", "failed": "失败", "unknown": "结果未知", "done": "已推送",
           "add": "新增", "edit": "修改", "delete": "删除", "noconn": "未配置远端 · 仅本地运行"},
    "en": {"title": "Revisions", "empty": "No queued changes", "confirm": "Confirm", "retry": "Retry",
           "drop": "Drop this revision",
           "remoteId": "remote", "localId": "local",
           "off": "Local only", "pending": "pending", "failed": "failed", "unknown": "unknown", "done": "done",
           "add": "add", "edit": "edit", "delete": "delete", "noconn": "Remote not configured · local only"},
}

STYLE = (
    "<style>"
    ".carly-rev{position:fixed;right:16px;bottom:16px;z-index:58;font:12px/1.4 -apple-system,BlinkMacSystemFont,"
    "'Segoe UI','PingFang SC',sans-serif;color:light-dark(#181818,#f4f4f4)}"
    ".carly-rev-btn{display:flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:999px;"
    "border:1px solid light-dark(#e3e3e3,#383838);background:light-dark(#ffffff,#262626);"
    "box-shadow:0 4px 14px #0002;cursor:pointer;font:inherit;color:inherit}"
    ".carly-rev-btn[data-state='off']{opacity:.6}"
    ".carly-rev-btn[data-state='error']{border-color:light-dark(#e8b4b4,#6b3535);color:light-dark(#b3261e,#ff9d95)}"
    ".carly-rev-n{min-width:16px;padding:0 5px;border-radius:999px;background:light-dark(#ececec,#333);"
    "font-variant-numeric:tabular-nums;text-align:center}"
    ".carly-rev-btn[data-state='pending'] .carly-rev-n{background:light-dark(#fff3cd,#4a3a12);color:light-dark(#8a6100,#ffcf6b)}"
    ".carly-rev-panel{position:absolute;right:0;bottom:38px;width:300px;max-height:320px;overflow:auto;"
    "padding:10px 12px;border-radius:12px;border:1px solid light-dark(#e3e3e3,#383838);"
    "background:light-dark(#ffffff,#262626);box-shadow:0 12px 32px #0003}"
    ".carly-rev-panel[hidden]{display:none}"
    ".carly-rev-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}"
    ".carly-rev-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}"
    ".carly-rev-item{display:flex;flex-direction:column;gap:2px;padding:6px 26px 6px 8px;border-radius:8px;"
    "position:relative;"
    "max-height:96px;overflow:hidden;background:light-dark(#f7f7f7,#2e2e2e)}"
    ".carly-rev-drop{position:absolute;right:3px;top:3px;width:18px;height:18px;padding:0;border:0;"
    "border-radius:6px;background:transparent;color:inherit;opacity:.45;cursor:pointer;font:inherit;line-height:1}"
    ".carly-rev-drop:hover{opacity:1;background:light-dark(#e8e8e8,#3a3a3a)}"
    ".carly-rev-drop[data-armed]{opacity:1;width:auto;padding:0 5px;font-size:10px;"
    "color:light-dark(#b3261e,#ff9d95);border:1px solid currentColor;height:16px;line-height:14px}"
    ".carly-rev-ids{color:light-dark(#5c5c5c,#b4b4b4);font-size:10.5px;font-variant-numeric:tabular-nums;"
    "font-family:ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere}"
    "@keyframes carlyRevIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}"
    "@keyframes carlyRevOut{to{opacity:0;transform:translateX(10px);max-height:0;"
    "padding-top:0;padding-bottom:0}}"
    ".carly-rev-in{animation:carlyRevIn .28s ease}"
    ".carly-rev-out{animation:carlyRevOut .4s ease forwards}"
    ".carly-rev-meta{color:light-dark(#707070,#a2a2a2);font-size:11px}"
    ".carly-rev-err{color:light-dark(#b3261e,#ff9d95);font-size:11px;overflow-wrap:anywhere}"
    "@keyframes carlyRevSpin{to{transform:rotate(360deg)}}"
    ".carly-rev-icon{display:inline-block;transition:transform .2s ease}"
    ".carly-rev-btn[data-state='loading'] .carly-rev-icon{animation:carlyRevSpin .9s linear infinite}"
    ".carly-rev-btn[data-state='loading']{opacity:.75}"
    "</style>"
)


def labels(lang: str | None) -> dict[str, str]:
    return LABELS["en" if str(lang or "").strip().lower().startswith("en") else "zh"]


PULL_TOKEN = "__CARLY_PULL_AT__"


def html(lang: str = "zh", pull_at: str = "") -> str:
    text = labels(lang)
    return (
        '<div class="carly-rev" id="carlyRev" data-labels="%s" data-pull="%s">'
        '<div class="carly-rev-panel" id="carlyRevPanel" hidden>'
        '<div class="carly-rev-head"><strong>%s</strong></div>'
        '<ul class="carly-rev-list" id="carlyRevList"></ul>'
        '<div class="carly-rev-meta" id="carlyRevEmpty">%s</div>'
        '<div class="carly-rev-meta" id="carlyRevMsg"></div>'
        "</div>"
        '<button class="carly-rev-btn" type="button" id="carlyRevBtn" aria-expanded="false" title="%s">'
        '<span class="carly-rev-icon" aria-hidden="true">⇅</span><span>%s</span>'
        '<span class="carly-rev-n" id="carlyRevCount">0</span></button>'
        "</div>"
        % (json.dumps(text).replace('"', "&quot;"), pull_at or PULL_TOKEN, text["title"],
           text["empty"], text["title"], text["title"])
    )


SCRIPT = (
    "<script>(function(){var root=document.getElementById('carlyRev');if(!root)return;"
    "var labels={};try{labels=JSON.parse(root.getAttribute('data-labels')||'{}')}catch(e){}"
    "var btn=document.getElementById('carlyRevBtn'),panel=document.getElementById('carlyRevPanel'),"
    "list=document.getElementById('carlyRevList'),count=document.getElementById('carlyRevCount'),"
    "empty=document.getElementById('carlyRevEmpty'),"
    "msg=document.getElementById('carlyRevMsg');"
    "function esc(v){return String(v==null?'':v)}"
    "var items={};"
    "function fill(li,item){li.textContent='';"
    "var head=document.createElement('span');"
    "head.title=esc(item.table_key);"
    "head.textContent=(labels[item.op]||esc(item.op))+' · '+(esc(item.title)||esc(item.table_key));"
    "var meta=document.createElement('span');meta.className='carly-rev-meta';"
    "meta.textContent=(labels[item.status]||item.status)+' · '+esc(item.updated_at);"
    "var ids=document.createElement('span');ids.className='carly-rev-ids';"
    "ids.title='rid '+esc(item.rid);"
    "ids.textContent=labels.remoteId+' '+(esc(item.remote_id)||'—')+' · '+labels.localId+' '+(esc(item.local_id)||'—');"
    "var drop=document.createElement('button');drop.type='button';drop.className='carly-rev-drop';"
    "drop.setAttribute('data-drop',esc(item.revision_id));drop.setAttribute('aria-label',labels.drop);"
    "drop.title=labels.drop;drop.textContent='×';"
    "li.appendChild(head);li.appendChild(meta);li.appendChild(ids);li.appendChild(drop);"
    "if(item.error){var err=document.createElement('span');err.className='carly-rev-err';"
    "err.textContent=String(item.error).slice(0,160);li.appendChild(err)}}"
    "function updateEmpty(){var n=list.children.length;"
    "empty.textContent=n?'':labels.empty;empty.hidden=!!n}"
    "function render(state){var counts=state.counts||{};var pending=(counts.pending||0)+(counts.unknown||0);"
    "if(!pending&&hold&&Date.now()<hold){pending=Math.max(1,parseInt(count.textContent||'0',10)||1)}"
    "count.textContent=String(pending);"
    "var on=state.settings&&state.settings.enabled,conn=state.remote!==false;"
    "if(on&&!conn)on=false;"
    "var rb=root.querySelector('.carly-rev-btn');"
    "var pulling=!!state.pulling&&on;"
    "rb.setAttribute('data-state',pulling?'loading':(on?(pending?'pending':'idle'):'off'));"
    "if(!conn)rb.title=labels.noconn;"
    "var err=(state.pull||{}).error||'';"
    "if(err&&on&&!pulling){rb.setAttribute('data-state','error');rb.title=err}"
    "var rows=(state.revisions||[]).slice(0,20),seen={},prev=null;"
    "rows.forEach(function(item){var id=item.revision_id,li=items[id];"
    "if(!li){li=document.createElement('li');li.className='carly-rev-item carly-rev-in';items[id]=li;"
    "setTimeout(function(){if(li)li.classList.remove('carly-rev-in')},320)}"
    "fill(li,item);var ref=prev?prev.nextSibling:list.firstChild;"
    "if(li!==ref)list.insertBefore(li,ref);prev=li;seen[id]=1});"
    "Object.keys(items).forEach(function(id){if(seen[id])return;var li=items[id];delete items[id];"
    "li.classList.add('carly-rev-out');setTimeout(function(){li.remove();updateEmpty()},420)});"
    "updateEmpty()}"
    "function load(){fetch('./sync/status',{cache:'no-store'}).then(function(r){return r.ok?r.json():null})"
    ".then(function(s){if(!s)return;render(s);check(s);if(s.pulling)setTimeout(load,700)}).catch(function(){})}"
    "var base=root.getAttribute('data-pull')||'',KEY='carly.pull.seen';"
    "function check(s){var at=s.last_pull||'',p=s.pull||{};"
    "var n=(p.added||0)+(p.updated||0)+(p.removed||0);"
    "if(!at||!n||at===base)return;base=at;"
    "var seen='';try{seen=sessionStorage.getItem(KEY)||''}catch(e){}"
    "if(seen===at)return;"
    "try{sessionStorage.setItem(KEY,at)}catch(e){}"
    "location.reload();}"
    "btn.addEventListener('click',function(){var open=panel.hidden;panel.hidden=!open;"
    "btn.setAttribute('aria-expanded',open?'true':'false');if(open)load()});"
    "list.addEventListener('click',function(ev){var hit=ev.target.closest('[data-drop]');if(!hit)return;"
    "if(!hit.getAttribute('data-armed')){"
    "hit.setAttribute('data-armed','1');hit.textContent=labels.confirm;"
    "setTimeout(function(){if(hit.getAttribute('data-armed')){hit.removeAttribute('data-armed');hit.textContent='×'}},2600);"
    "return}"
    "hit.removeAttribute('data-armed');hit.textContent='×';"
    "fetch('./sync/drop',{method:'POST',headers:{'Content-Type':'application/json'},"
    "body:JSON.stringify({revisionId:hit.getAttribute('data-drop')})})"
    ".then(function(r){return r.ok?r.json():null}).then(function(s){"
    "msg.textContent=(s&&s.ok===false)?(s.error||labels.failed):'';load()}).catch(function(){});});"
    "load();[400,1200,3000].forEach(function(t){setTimeout(load,t)});"
    "var hold=0,bump=null;window.addEventListener('timus:local-write',function(){"
    "var n=parseInt(count.textContent||'0',10)||0;count.textContent=String(n+1);"
    "hold=Date.now()+1500;btn.setAttribute('data-state','pending');"
    "clearTimeout(bump);bump=setTimeout(load,1200)});"
    "setInterval(load,5000);})();</script>"
)
