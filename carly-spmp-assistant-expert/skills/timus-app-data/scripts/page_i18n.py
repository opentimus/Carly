#!/usr/bin/env python3
"""界面文案多语种：把语言配置与中英字典注入页面。纯标准库。

语言取值见 pack_lib.LANGS；仅在 en 时注入脚本，zh 走零成本原样返回。
字典文件 assets/i18n/zh-en.json：{"text": {中文: English}, "patterns": [[正则, 替换]]}。
metadata 的多语种名称（表名/字段名/枚举）在注入时自动并入，避免重复维护。
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parent / "assets"
DICT_PATH = ASSETS / "i18n" / "zh-en.json"
SCRIPT_PATH = ASSETS / "i18n" / "i18n.js"
LANGS = ("zh", "en")
DEFAULT_LANG = "zh"
FORM_KEY = "表单"
HIDE_STYLE = "<style>html[data-i18n-pending] body{visibility:hidden}</style>"

_cache: dict[str, Any] = {"stamp": None, "data": {}}


def normalize_lang(value: Any) -> str:
    text = str(value or "").strip().lower().replace("_", "-")
    if text.startswith("en"):
        return "en"
    return DEFAULT_LANG


def pack_lang(pack: dict[str, Any]) -> str:
    init = pack.get("init") if isinstance(pack, dict) else {}
    return normalize_lang((init or {}).get("language"))


def assets() -> tuple[Path, Path]:
    return DICT_PATH, SCRIPT_PATH


def catalog() -> dict[str, Any]:
    info = DICT_PATH.stat()
    stamp = (info.st_mtime_ns, info.st_size)
    if _cache["stamp"] != stamp:
        data = json.loads(DICT_PATH.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise ValueError("多语种字典须为对象")
        _cache["data"] = data
        _cache["stamp"] = stamp
    return _cache["data"]


def pack_labels(pack: dict[str, Any]) -> dict[str, str]:
    """metadata 已维护的中英名称：表名、字段中文名（source 去掉 S. 前缀）、枚举项。"""
    labels: dict[str, str] = {}
    apps = (pack or {}).get("apps") or {}
    if not isinstance(apps, dict):
        return labels
    for app in apps.values():
        if not isinstance(app, dict):
            continue
        i18n = app.get("i18n") or {}
        sources = app.get("sources") or {}
        tables = app.get("tables") or {}
        for table, fields in tables.items():
            names = i18n.get(table) or {}
            form = (names.get(FORM_KEY) or {}).get("en")
            table_zh = str(sources.get(table) or table)
            if form:
                labels.setdefault(table_zh, str(form))
            for field in fields or []:
                en = ((names.get(field) or {}).get("en"))
                if not en:
                    continue
                source = str(sources.get(field) or "")
                zh = source[2:] if source.startswith("S.") else source
                if zh:
                    labels.setdefault(zh, str(en))
        for options in (app.get("option_i18n") or {}).values():
            for option, langs in (options or {}).items():
                en = (langs or {}).get("en")
                if en:
                    labels.setdefault(str(option), str(en))
    return labels


def payload(pack: dict[str, Any]) -> dict[str, Any]:
    data = catalog()
    text = dict(data.get("text") or {})
    for key, value in pack_labels(pack).items():
        text.setdefault(key, value)
    return {"lang": "en", "text": text, "patterns": list(data.get("patterns") or [])}


def script(pack: dict[str, Any]) -> str:
    blob = json.dumps(payload(pack), ensure_ascii=False).replace("</", "<\\/")
    body = SCRIPT_PATH.read_text(encoding="utf-8")
    return ('<script>window.__LANG__="en";window.__I18N__=' + blob + ';</script>'
            + "<script>" + body + "</script>")


def inject(page: bytes | str, pack: dict[str, Any]) -> bytes:
    """按 init.language 注入字典与翻译脚本；zh 原样返回。"""
    raw = page.decode("utf-8") if isinstance(page, (bytes, bytearray)) else str(page)
    if pack_lang(pack) == DEFAULT_LANG:
        return raw.encode("utf-8")
    snippet = HIDE_STYLE + script(pack)
    text = raw.replace('<html lang="zh-CN"', '<html lang="en" data-i18n-pending', 1)
    if 'data-i18n-pending' not in text:
        text = text.replace("<html", '<html data-i18n-pending', 1)
    if "</head>" in text:
        text = text.replace("</head>", snippet + "</head>", 1)
    elif "</body>" in text:
        text = text.replace("</body>", snippet + "</body>", 1)
    else:
        text = text + snippet
    return text.encode("utf-8")
