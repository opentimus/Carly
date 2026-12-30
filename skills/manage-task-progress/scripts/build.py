#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Build the task-progress page (Gantt + plan import + direct writes).

After saving, the page calls the gateway directly:
- existing records go through record/edit (record:{id, payloadFieldList})
- imported records go through record/add (record:{payloadFieldList})
- switching projects goes through record/page with on-demand pagination
The token lives in timus-cred.js (mode 600); the HTML itself holds no token and can be shared.
"""
from __future__ import annotations

import argparse
import html
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "timus-app-data" / "scripts"))
from project_pages import export_html, render_template
from pack_lib import load_pack, resolve_app  # noqa: E402

SKILL = Path(__file__).resolve().parents[1]
TPL = SKILL / "assets" / "index.html.tpl"
PACK = Path(__file__).resolve().parents[2] / "timus-app-data" / "references" / "timus-team.yaml"
ADD_PATH = "/internal/lowcode/normal/app/table/record/add"
EDIT_PATH = "/internal/lowcode/normal/app/table/record/edit"
REMOVE_PATH = "/internal/lowcode/normal/app/table/record/delete"
PAGE_PATH = "/internal/lowcode/normal/app/table/record/page"
DEFAULT_RELAY_PORT = 47832


def build(input_path: str, output: str, relay_port: int = DEFAULT_RELAY_PORT,
          app: str = "03.SPMP.TIMUS") -> dict:
    data = json.loads(Path(input_path).read_text(encoding="utf-8"))
    for key in ("projects", "rows", "plans", "status_options"):
        if key not in data:
            raise ValueError("input JSON is missing {}".format(key))
    # Platform appName must be the pack team_code (org code); the gateway rejects app names with team_not_found.
    pack = load_pack(str(PACK), target_app=app)
    app_name = str(pack["apps"][resolve_app(pack, app)]["team_code"])
    return render_page(data, Path(output), relay_port, app_name)


def render_html(data: dict, relay_port: int, app_name: str, *, dynamic=False) -> str:
    payload = {
        "projects": data["projects"], "rows": data["rows"], "plans": data["plans"],
        "status_options": data["status_options"],
        "selected_project": str(data.get("selected_project") or ""),
        "start_date": str(data.get("start_date") or ""),
        "fields": data.get("fields") or {},
        "stats": data.get("stats") or {},
        "prefill": data.get("prefill") or None,
    }
    embedded = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    embedded = (embedded.replace("&", "\\u0026").replace("<", "\\u003c")
                .replace(">", "\\u003e").replace("</", "<\\/"))

    conf = {"base": "", "token": "", "relay": "http://127.0.0.1:{}/relay".format(relay_port),
            "app": app_name, "taskTable": "sys.task", "planTable": "sys.plan", "projectTable": "sys.project",
            "addPath": ADD_PATH, "editPath": EDIT_PATH, "removePath": REMOVE_PATH, "pagePath": PAGE_PATH}
    conf_text = json.dumps(conf, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

    rendered = (render_template(TPL, dynamic).replace("__CONF__", conf_text)
                .replace("__PLAN_DATA__", embedded)
                .replace("__START_DATE__", html.escape(payload["start_date"])))

    return rendered


def render_page(data: dict, target: Path, relay_port: int, app_name: str) -> dict:
    rendered = render_html(data, relay_port, app_name)
    cred = export_html(rendered, target, relay_port)
    return {"html": str(target), "cred": cred["cred"], "projects": len(data["projects"]),
            "rows": len(data["rows"]), "plans": len(data["plans"]),
            "prefilled": len((data.get("prefill") or {}).get("rows") or [])}


def main() -> None:
    parser = argparse.ArgumentParser(description="generate the task progress page")
    parser.add_argument("--input", required=True, help="input JSON path: {projects, rows, plans, status_options, selected_project, start_date}")
    parser.add_argument("--output", required=True, help="output HTML path")
    parser.add_argument("--app", default="03.SPMP.TIMUS", help="platform app_name")
    parser.add_argument("--relay-port", type=int, default=DEFAULT_RELAY_PORT, help="preview CSP relay port")
    args = parser.parse_args()
    print(json.dumps(build(args.input, args.output, args.relay_port, args.app), ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
