# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Offline health and latency summary. Does not launch a service or query business records."""
import json
from pathlib import Path
import sys

try:
    from vaultfs import activate as _vault_activate
    _vault_activate()
except ImportError:
    pass

from client import exchange, state_dir
from metrics import summarize
from router import ROOT, registry, guide

root = Path(ROOT)


def inspect():
    from pages import Pages, build, finance_pages
    from build_cred import read_connector
    routes, _ = registry()
    registered = json.loads((root/".codebuddy-plugin/plugin.json").read_text(encoding="utf-8"))["skills"]
    issues = []
    # Skills without a route (send-feishu-message) are registered but never listed here.
    if {"./skills/"+row["skill"] for row in routes.values()} - set(registered):
        issues.append("routes reference unregistered skills")
    if guide() not in (root/"AGENTS.md").read_text(encoding="utf-8"):
        issues.append("quick-route table out of sync")
    pages = Pages()
    for key, row in routes.items():
        folder = root / "skills" / row["skill"]
        if not (folder / "SKILL.md").is_file():
            issues.append(f"{key} is missing SKILL.md")
        if "view" not in row:
            continue
        view = row["view"]
        if build.PAGE_SKILLS.get(view, finance_pages.PAGES.get(view, (row["skill"],))[0]) != row["skill"]:
            issues.append(f"{key} page does not match its skill")
        try:
            page, _ = pages.page(key)
            if any(m in page.html for m in (b"__APP_JS__", b"__DATA_JSON__", b"__PLAN_DATA__", b"__API_JS__")):
                issues.append(f"{key} page not fully rendered")
        except Exception as err:
            issues.append(f"{key} page build failed {type(err).__name__}")
    try:
        import data_backend
        config = data_backend.load_config_cached()
        source = data_backend.data_source(config)
    except Exception:
        data_backend, source = None, "timus-runtime"
    if data_backend is not None and source == "sqlite":
        configured = bool(str(data_backend.sqlite_path(config)))
    else:
        try:
            configured = bool(read_connector()["token"])
        except (SystemExit, OSError, ValueError):
            configured = False
    folder = state_dir()
    status = exchange(folder, {"status":True}) or {"running":False}
    for kind in ("page","query"):
        hits = status.get(kind+"_hits",0)
        total = hits + status.get(kind+"_misses",0)
        if total:
            status[kind+"_hit_percent"] = round(100*hits/total,1)
    return {"skills":len(registered), "pages":len(pages.cached), "issues":issues,
            "data_source":source, "connector_configured":configured,
            "service":status, "launches":summarize(folder)}


if __name__ == "__main__":
    report = inspect()
    print(json.dumps(report, ensure_ascii=False, indent=2))
    sys.exit(int(bool(report["issues"]) or not report["connector_configured"]))
