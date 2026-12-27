"""Small exact-match router. routes.yaml uses the JSON subset of YAML."""
import json
import os
import re
from functools import lru_cache

ROOT = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
CONFIG = os.path.join(ROOT, "config", "routes.yaml")


def index(routes):
    names = {}
    for key, row in routes.items():
        values = [key, row["title"], row.get("view", key), *row["aliases"], row["skill"]]
        for value in values:
            token = value.strip().casefold()
            if not token:
                raise ValueError(f"空白路由 {value}")
            existing = names.get(token)
            if existing is None:
                names[token] = key
                continue
            if existing == key:
                continue
            if value == row["skill"] and routes.get(existing, {}).get("skill") == row["skill"]:
                continue
            raise ValueError(f"重复或空白路由 {value}")
    return names


@lru_cache(maxsize=1)
def _load(stamp):
    with open(CONFIG, encoding="utf-8") as f:
        routes = json.load(f)
    return routes, index(routes)


def registry():
    return _load(os.stat(CONFIG).st_mtime_ns)


def resolve(value):
    routes, names = registry()
    token = value.strip().casefold()
    key = names.get(token)
    if not key:
        token = re.sub(r"^(?:请)?(?:打开|进入|查看|显示)", "", token).strip()
        key = names.get(re.sub(r"(?:页面|界面|页)$", "", token).strip())
    if not key:
        raise ValueError("没有匹配的页面。可用入口 " + "、".join(r["title"] for r in routes.values() if "view" in r))
    return key


def guide():
    rows = registry()[0]
    lines = ["<!-- routes:start -->"]
    for key, row in rows.items():
        if "view" in row:
            lines.append(f'- {row["title"]} `{key}` → `{row["skill"]}`')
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
        sys.exit("路由表有变更，请运行 python3 runtime/router.py --write")
