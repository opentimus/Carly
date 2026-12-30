# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Small exact-match router. routes.yaml uses the JSON subset of YAML.

Each route carries a Chinese title/aliases and an English title/aliases; both are indexed so
open.py and /go resolve entry names in either language, while navigation and docs pick the
title matching the active language.
"""
import json
import os
import re
from functools import lru_cache

ROOT = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
CONFIG = os.path.join(ROOT, "config", "routes.yaml")
ZH_PREFIX = re.compile(r"^(?:请)?(?:打开|进入|查看|显示)")
EN_PREFIX = re.compile(r"^(?:please\s+)?(?:open|enter|view|show|go\s+to|goto)\s+", re.I)
ZH_SUFFIX = re.compile(r"(?:页面|界面|页)$")
EN_SUFFIX = re.compile(r"\s+(?:page|view|screen)$", re.I)


def title_of(row, lang="zh"):
    if str(lang or "").strip().lower().startswith("en"):
        return row.get("title_en") or row["title"]
    return row["title"]


def index(routes):
    """Map every key, title, view, alias and skill name to its route key."""
    names = {}
    for key, row in routes.items():
        values = [key, row["title"], row.get("title_en") or "", row.get("view", key),
                  *row.get("aliases", []), *row.get("aliases_en", []), row["skill"]]
        for value in values:
            token = value.strip().casefold()
            if not token:
                if value:
                    raise ValueError(f"blank route {value!r}")
                continue
            owner = names.setdefault(token, key)
            # A skill named by several routes may also resolve by its own name; the first route wins.
            if owner != key and not (value == row["skill"] and routes[owner]["skill"] == row["skill"]):
                raise ValueError(f"duplicate or blank route {value!r}")
    return names


@lru_cache(maxsize=1)
def _load(stamp):
    with open(CONFIG, encoding="utf-8") as f:
        routes = json.load(f)
    return routes, index(routes)


def registry():
    return _load(os.stat(CONFIG).st_mtime_ns)


def strip_entry(token):
    """Drop a leading verb and trailing page word from a free-form entry name (Chinese or English)."""
    token = ZH_PREFIX.sub("", token).strip()
    token = EN_PREFIX.sub("", token).strip()
    token = ZH_SUFFIX.sub("", token).strip()
    token = EN_SUFFIX.sub("", token).strip()
    return token


def resolve(value, lang="zh"):
    routes, names = registry()
    token = value.strip().casefold()
    key = names.get(token)
    if not key:
        key = names.get(strip_entry(token))
    if not key:
        titles = [title_of(row, lang) for row in routes.values() if "view" in row]
        raise ValueError("no matching page. Available entries: " + ", ".join(titles))
    return key


def guide(lang="en"):
    rows = registry()[0]
    lines = ["<!-- routes:start -->"]
    for key, row in rows.items():
        if "view" in row:
            lines.append(f'- {title_of(row, lang)} `{key}` → `{row["skill"]}`')
    return "\n".join([*lines, "<!-- routes:end -->"])


if __name__ == "__main__":
    import sys
    from pathlib import Path
    path = Path(ROOT) / "AGENTS.md"
    current = path.read_text(encoding="utf-8")
    start = current.index("<!-- routes:start -->")
    end = current.index("<!-- routes:end -->", start) + len("<!-- routes:end -->")
    updated = current[:start] + guide() + current[end:]
    if sys.argv[1:] == ["--write"]:
        if updated != current:
            path.write_text(updated, encoding="utf-8")
    elif updated != current:
        sys.exit("route table changed; run python3 runtime/router.py --write")
