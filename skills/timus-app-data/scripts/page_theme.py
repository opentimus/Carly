#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Theme injection: set data-theme on the root element from init.theme and enforce color-scheme. Stdlib only.

Theme values live in pack_lib.THEME_OPTIONS; every page (Chinese pages and the config page included) gets it.
The theme ships with the first byte, needs no script and never flickers.
"""
from __future__ import annotations

from typing import Any

from pack_lib import DEFAULT_THEME, THEME_OPTIONS

# html[data-theme] outranks the page :root{color-scheme:light dark} and is injected after inline styles.
# Editable controls inside draggable cards inherit user-select:none and lose Cmd/Ctrl+A; force text selection on them.
STYLE = ('<style>html[data-theme="light"]{color-scheme:light}'
         'html[data-theme="dark"]{color-scheme:dark}'
         'input,textarea,[contenteditable]:not([contenteditable="false"]){-webkit-user-select:text!important;user-select:text!important}</style>')

# Make Cmd/Ctrl+A select the whole editable value on every page, even inside draggable cards or embedded webviews.
SELECT_SCRIPT = (
    '<script>(function(){'
    'function isEditable(el){if(!el)return false;'
    'if(el.tagName==="TEXTAREA")return !el.disabled&&!el.readOnly;'
    'if(el.tagName==="INPUT"){var t=(el.getAttribute("type")||"text").toLowerCase();'
    'if(["checkbox","radio","button","submit","reset","file","range","color","hidden","image"].indexOf(t)>=0)return false;'
    'return !el.disabled&&!el.readOnly;}'
    'return !!el.isContentEditable;}'
    'document.addEventListener("keydown",function(e){'
    'if(!(e.metaKey||e.ctrlKey)||e.altKey||e.shiftKey)return;'
    'if(String(e.key||"").toLowerCase()!=="a")return;'
    'var el=e.target;if(!isEditable(el))return;'
    'e.preventDefault();'
    'if(el.tagName==="INPUT"||el.tagName==="TEXTAREA"){'
    'try{if(el.select)el.select();else if(el.setSelectionRange)el.setSelectionRange(0,el.value.length);}catch(err){}'
    'return;}'
    'var host=el.closest?el.closest("[contenteditable]"):el;'
    'try{var r=document.createRange();r.selectNodeContents(host||el);'
    'var s=window.getSelection();if(s){s.removeAllRanges();s.addRange(r);}}catch(err){}'
    '});})();</script>'
)


def normalize_theme(value: Any) -> str:
    text = str(value or "").strip().lower()
    return text if text in THEME_OPTIONS else DEFAULT_THEME


def pack_theme(pack: dict[str, Any]) -> str:
    init = pack.get("init") if isinstance(pack, dict) else {}
    return normalize_theme((init or {}).get("theme"))


def inject(page: bytes | str, pack: dict[str, Any]) -> bytes:
    raw = page.decode("utf-8") if isinstance(page, (bytes, bytearray)) else str(page)
    theme = pack_theme(pack)
    attr = 'data-theme="' + theme + '"'
    if '<html lang="zh-CN"' in raw:
        text = raw.replace('<html lang="zh-CN"', '<html lang="zh-CN" ' + attr, 1)
    elif "<html" in raw:
        text = raw.replace("<html", "<html " + attr, 1)
    else:
        text = raw
    snippet = STYLE + SELECT_SCRIPT + '<script>window.__THEME__="' + theme + '";</script>'
    if "</head>" in text:
        text = text.replace("</head>", snippet + "</head>", 1)
    elif "</body>" in text:
        text = text.replace("</body>", snippet + "</body>", 1)
    else:
        text = text + snippet
    return text.encode("utf-8")
