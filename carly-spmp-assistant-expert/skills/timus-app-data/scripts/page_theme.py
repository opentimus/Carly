#!/usr/bin/env python3
"""Theme injection: set data-theme on the root element from init.theme and enforce color-scheme. Stdlib only.

Theme values live in pack_lib.THEME_OPTIONS; every page (Chinese pages and the config page included) gets it.
The theme ships with the first byte, needs no script and never flickers.
"""
from __future__ import annotations

from typing import Any

from pack_lib import DEFAULT_THEME, THEME_OPTIONS

# html[data-theme] outranks the page :root{color-scheme:light dark} and is injected after inline styles.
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
