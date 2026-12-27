#!/usr/bin/env python3
"""界面主题注入：按 init.theme 给页面根元素写 data-theme，并强制 color-scheme。纯标准库。

主题取值见 pack_lib.THEME_OPTIONS；所有页面（含中文页与配置页）都注入，
主题随首字节下发、不依赖脚本执行，无闪烁。
"""
from __future__ import annotations

from typing import Any

from pack_lib import DEFAULT_THEME, THEME_OPTIONS

# html[data-theme] 权重高于页面 :root{color-scheme:light dark}，且注入在内联样式之后。
STYLE = ('<style>html[data-theme="light"]{color-scheme:light}'
         'html[data-theme="dark"]{color-scheme:dark}</style>')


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
    snippet = STYLE + '<script>window.__THEME__="' + theme + '";</script>'
    if "</head>" in text:
        text = text.replace("</head>", snippet + "</head>", 1)
    elif "</body>" in text:
        text = text.replace("</body>", snippet + "</body>", 1)
    else:
        text = text + snippet
    return text.encode("utf-8")
