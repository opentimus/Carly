#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Inject the shared left navigation into every page: index + page name, links go through local /go.

Indexes follow config/routes.yaml order (router.registry) and only include routes with a view,
so the list never drifts. Real links plus aria-label and data-route expose the structure;
the accessibility tree reads "index name" so an agent reaches any page in one call.
"""
from __future__ import annotations

from typing import Any, Iterable

from router import title_of
import sync_widget

NAV_LABELS = {
    "zh": {"nav": "页面导航", "pin": "固定页面导航"},
    "en": {"nav": "Page navigation", "pin": "Pin page navigation"},
}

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
    "padding:0 4px;border-radius:6px;border:0;overflow:hidden;font-weight:400;"
    "color:light-dark(#505050,#c5c5c5);text-decoration:none;white-space:nowrap}"
    ".carly-nav-item:hover{background:light-dark(#ededee,#313131);color:light-dark(#181818,#f4f4f4)}"
    ".carly-nav-item[aria-current='page']{background:light-dark(#e7f0fd,#254567);"
    "color:light-dark(#1769ce,#73afff);font-weight:600}"
    ".carly-nav-idx{flex:0 0 24px;text-align:center;font-size:11px;font-variant-numeric:tabular-nums;"
    "padding:0;border:0;color:light-dark(#707070,#a2a2a2)}"
    ".carly-nav-item[aria-current='page'] .carly-nav-idx{color:inherit}"
    ".carly-nav-name{flex:1 1 auto;min-width:0;padding:0;border:0;overflow:hidden;text-overflow:ellipsis;opacity:0;"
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

# The server retires itself when its Python code or connector settings change, so an open tab
# can lose its backend mid-session; say so once instead of only failing the next write.
DOWN_SCRIPT = (
    "<script>window.addEventListener('timus:local-down',function(){"
    "if(document.getElementById('carlyDown'))return;"
    "var d=document.createElement('div');d.id='carlyDown';"
    "d.textContent='Local service stopped (code or settings changed). "
    "本地服务已停止，请重新运行 python3 -S runtime/open.py 打开新地址后重试。';"
    "d.style.cssText='position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:99;"
    "max-width:min(92vw,560px);padding:8px 14px;border-radius:8px;border:1px solid #e0b4b4;"
    "background:#fff4f4;color:#b3261e;font:12px/1.5 -apple-system,BlinkMacSystemFont,PingFang SC,sans-serif;"
    "box-shadow:0 6px 20px #0002';document.body.appendChild(d);});</script>"
)


def esc(value: Any) -> str:
    text = str(value if value is not None else "")
    return (text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;").replace("'", "&#39;"))


def labels(lang: str | None) -> dict[str, str]:
    key = "en" if str(lang or "").strip().lower().startswith("en") else "zh"
    return NAV_LABELS[key]


def items(routes: dict[str, dict[str, Any]], lang: str = "zh") -> list[dict[str, Any]]:
    """Keep only routes that have a view, numbered 01, 02, ... in routes.yaml order."""
    rows = []
    for key, row in routes.items():
        if "view" not in row:
            continue
        rows.append({"index": len(rows) + 1, "key": key, "title": title_of(row, lang), "view": row["view"]})
    return rows


def nav_html(routes: dict[str, dict[str, Any]], current_view: str | None = None, lang: str = "zh") -> str:
    text = labels(lang)
    links = []
    for row in items(routes, lang):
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
        '<nav class="carly-nav" data-pin="0" aria-label="%s">'
        '<div class="carly-nav-head"><span class="carly-nav-badge" aria-hidden="true">≡</span>'
        '<span class="carly-nav-title">%s</span></div>'
        '<ol class="carly-nav-list">%s</ol>'
        '<button class="carly-nav-toggle" type="button" aria-expanded="false" aria-pressed="false" '
        'aria-label="%s" title="%s"><span aria-hidden="true">»</span></button>'
        "</nav>" % (esc(text["nav"]), esc(text["nav"]), "".join(links), esc(text["pin"]), esc(text["pin"]))
    )


def inject(page: bytes | str, routes: dict[str, dict[str, Any]], current_view: str | None = None,
           lang: str = "zh") -> bytes:
    """Insert the nav right after <body> and mark the body so the left gutter is reserved."""
    text = page.decode("utf-8") if isinstance(page, (bytes, bytearray)) else str(page)
    snippet = (STYLE + nav_html(routes, current_view, lang) + SCRIPT + DOWN_SCRIPT
               + sync_widget.STYLE + sync_widget.html(lang) + sync_widget.SCRIPT)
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
