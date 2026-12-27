#!/usr/bin/env python3
"""所有页面统一注入左侧页面导航：序号 + 页面名称，链接走本机 /go 换会话地址。

序号直接取 config/routes.yaml 的顺序（router.registry），只列有 view 的路由，
避免手写清单漂移。导航用真实链接、aria-label 与 data-route 暴露结构，
无障碍树即可读到「序号 名称」，Agent 一次调用就能进入目标页面。
"""
from __future__ import annotations

from typing import Any, Iterable

STYLE = (
    "<style>"
    ":root{--carly-nav-w:44px;--carly-nav-w-open:232px}"
    "html body[data-carly-nav]{padding-left:var(--carly-nav-w)}"
    ".carly-nav{position:fixed;inset:0 auto 0 0;z-index:60;display:flex;flex-direction:column;align-items:stretch;"
    "gap:6px;width:var(--carly-nav-w);padding:8px 6px;overflow:hidden;"
    "background:light-dark(#fbfbfc,#242424);border-right:1px solid light-dark(#ebebeb,#303030);"
    "color:light-dark(#181818,#f4f4f4);font:12px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC',sans-serif;"
    "transition:width .16s ease,box-shadow .16s ease}"
    ".carly-nav:hover,.carly-nav:focus-within,.carly-nav[data-pin='1']{width:var(--carly-nav-w-open);"
    "box-shadow:0 0 0 1px light-dark(#00000010,#ffffff10),0 10px 30px #0003}"
    ".carly-nav-head{display:flex;align-items:center;gap:8px;width:100%;height:28px;padding:0 4px;flex:0 0 auto;overflow:hidden}"
    ".carly-nav-badge{flex:0 0 24px;text-align:center;font-size:13px;color:light-dark(#707070,#a2a2a2)}"
    ".carly-nav-title{white-space:nowrap;font-weight:600;opacity:0;transition:opacity .12s}"
    ".carly-nav:hover .carly-nav-title,.carly-nav:focus-within .carly-nav-title,"
    ".carly-nav[data-pin='1'] .carly-nav-title{opacity:1}"
    ".carly-nav-list{flex:1 1 auto;width:100%;min-width:0;min-height:0;margin:0;padding:0;list-style:none;overflow:auto;"
    "overscroll-behavior:contain;scrollbar-width:thin}"
    ".carly-nav-item{display:flex;align-items:center;gap:8px;width:100%;max-width:100%;height:28px;"
    "padding:0 4px;border-radius:6px;overflow:hidden;"
    "color:light-dark(#505050,#c5c5c5);text-decoration:none;white-space:nowrap}"
    ".carly-nav-item:hover{background:light-dark(#ededee,#313131);color:light-dark(#181818,#f4f4f4)}"
    ".carly-nav-item[aria-current='page']{background:light-dark(#e7f0fd,#254567);"
    "color:light-dark(#1769ce,#73afff);font-weight:600}"
    ".carly-nav-idx{flex:0 0 24px;text-align:center;font-size:11px;font-variant-numeric:tabular-nums;"
    "color:light-dark(#707070,#a2a2a2)}"
    ".carly-nav-item[aria-current='page'] .carly-nav-idx{color:inherit}"
    ".carly-nav-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;opacity:0;"
    "transition:opacity .12s}"
    ".carly-nav:hover .carly-nav-name,.carly-nav:focus-within .carly-nav-name,"
    ".carly-nav[data-pin='1'] .carly-nav-name{opacity:1}"
    ".carly-nav-toggle{flex:0 0 auto;width:100%;height:28px;padding:0 4px;border:0;border-radius:6px;cursor:pointer;"
    "background:transparent;color:light-dark(#707070,#a2a2a2);font:inherit;text-align:center}"
    ".carly-nav-toggle:hover{background:light-dark(#ededee,#313131)}"
    ".carly-nav-toggle span{display:inline-block;transition:transform .16s}"
    ".carly-nav[data-pin='1'] .carly-nav-toggle span{transform:rotate(180deg)}"
    "</style>"
)

SCRIPT = (
    "<script>(function(){var KEY='carly.nav.pin';var nav=document.querySelector('.carly-nav');"
    "if(!nav)return;var btn=nav.querySelector('.carly-nav-toggle');"
    "function set(pin){nav.setAttribute('data-pin',pin?'1':'0');"
    "if(!btn)return;btn.setAttribute('aria-expanded',pin?'true':'false');"
    "btn.setAttribute('aria-pressed',pin?'true':'false');}"
    "var saved=false;try{saved=localStorage.getItem(KEY)==='1'}catch(e){}set(saved);"
    "if(!btn)return;btn.addEventListener('click',function(){"
    "var next=nav.getAttribute('data-pin')!=='1';set(next);"
    "try{localStorage.setItem(KEY,next?'1':'0')}catch(e){}});})();</script>"
)


def esc(value: Any) -> str:
    text = str(value if value is not None else "")
    return (text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;").replace("'", "&#39;"))


def items(routes: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """只保留有界面的路由，按 routes.yaml 顺序编号 01、02……"""
    rows = []
    for key, row in routes.items():
        if "view" not in row:
            continue
        rows.append({"index": len(rows) + 1, "key": key, "title": row["title"], "view": row["view"]})
    return rows


def nav_html(routes: dict[str, dict[str, Any]], current_view: str | None = None) -> str:
    links = []
    for row in items(routes):
        label = "%02d %s" % (row["index"], row["title"])
        current = ' aria-current="page"' if current_view and row["view"] == current_view else ""
        links.append(
            '<li><a class="carly-nav-item" href="/go?route=%s" data-route="%s" title="%s" aria-label="%s"%s>'
            '<span class="carly-nav-idx" aria-hidden="true">%02d</span>'
            '<span class="carly-nav-name">%s</span></a></li>'
            % (esc(row["key"]), esc(row["key"]), esc(label), esc(label), current,
               row["index"], esc(row["title"]))
        )
    return (
        '<nav class="carly-nav" data-pin="0" aria-label="页面导航">'
        '<div class="carly-nav-head"><span class="carly-nav-badge" aria-hidden="true">≡</span>'
        '<span class="carly-nav-title">页面导航</span></div>'
        '<ol class="carly-nav-list">%s</ol>'
        '<button class="carly-nav-toggle" type="button" aria-expanded="false" aria-pressed="false" '
        'aria-label="固定页面导航" title="固定页面导航"><span aria-hidden="true">»</span></button>'
        "</nav>" % "".join(links)
    )


def inject(page: bytes | str, routes: dict[str, dict[str, Any]], current_view: str | None = None) -> bytes:
    """在 <body> 开头插入导航，并给 body 打标记以留出左侧宽度。"""
    text = page.decode("utf-8") if isinstance(page, (bytes, bytearray)) else str(page)
    snippet = STYLE + nav_html(routes, current_view) + SCRIPT
    at = text.find("<body")
    if at >= 0:
        end = text.find(">", at)
        if end >= 0:
            body = text[at:end + 1]
            if "data-carly-nav" not in body:
                body = body[:5] + " data-carly-nav=\"1\"" + body[5:]
            text = text[:at] + body + snippet + text[end + 1:]
            return text.encode("utf-8")
    return (snippet + text).encode("utf-8")
