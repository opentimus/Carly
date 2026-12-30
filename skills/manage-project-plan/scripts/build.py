#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Render normalized project-plan JSON into a self-contained Gantt HTML page (stdlib only).

The project card home page opens the plan detail view; the detail page reads and writes the sys.plan table directly.
No token is embedded, so the HTML can be shared safely.
"""
from __future__ import annotations

import argparse
import csv
import io
import re
import json
import sys
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "timus-app-data" / "scripts"))
from project_pages import export_html, render_template
from pack_lib import load_pack, resolve_app  # noqa: E402

PACK = Path(__file__).resolve().parents[2] / "timus-app-data" / "references" / "timus-team.yaml"

SKILL = Path(__file__).resolve().parents[1]
TPL = SKILL / "assets" / "index.html.tpl"
KEYS = ("里程碑", "任务", "角色", "估点", "优先级", "第几天开始", "第几天结束")
ADD_PATH = "/internal/lowcode/normal/app/table/record/add"
EDIT_PATH = "/internal/lowcode/normal/app/table/record/edit"
REMOVE_PATH = "/internal/lowcode/normal/app/table/record/delete"
PAGE_PATH = "/internal/lowcode/normal/app/table/record/page"
DEFAULT_RELAY_PORT = 47832


def parse_input(raw: str):
    """Accepts JSON, or CSV / TSV / Markdown tables whose first row is the header."""
    raw = raw.lstrip("\ufeff").strip()
    if raw.startswith(("{", "[")):
        return json.loads(raw)
    lines = [line.strip() for line in raw.splitlines() if line.strip()]
    if len(lines) < 2:
        raise ValueError("provide JSON or a plan table with a header row and data rows")
    if "|" in lines[0] and re.fullmatch(r"[| :\-]+", lines[1]):
        cells = [[v.strip().replace(r"\|", "|") for v in re.split(r"(?<!\\)\|", line.strip("|"))]
                 for line in [lines[0], *lines[2:]]]
    else:
        cells = list(csv.reader(io.StringIO(raw), delimiter="\t" if "\t" in lines[0] else ","))
    header = [plain_key(key) for key in cells[0]]
    if not set(KEYS).issubset(header):
        raise ValueError("plan table is missing fields: " + "、".join(k for k in KEYS if k not in header))
    return [dict(zip(header, row)) for row in cells[1:] if row]


def plain_key(name: str) -> str:
    return str(name).strip().removeprefix("S.")


def normalize(rows: list) -> list:
    out = []
    for index, raw in enumerate(rows, 1):
        if not isinstance(raw, dict):
            raise ValueError("row {} is not an object".format(index))
        source = {plain_key(k): v for k, v in raw.items()}
        item = {}
        for key in KEYS:
            value = source.get(key)
            if value is None or str(value).strip() == "":
                raise ValueError("row {} is missing {}".format(index, key))
            item[key] = value
        try:
            points = Decimal(str(item["估点"])).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            if not points.is_finite():
                raise ValueError
            item["估点"] = float(points)
        except (InvalidOperation, ValueError) as exc:
            raise ValueError("row {} S.估点 is not a valid number".format(index)) from exc
        for key in ("优先级", "第几天开始", "第几天结束"):
            try:
                value = Decimal(str(item[key]))
                if not value.is_finite() or value != value.to_integral_value():
                    raise ValueError
                item[key] = int(value)
            except (InvalidOperation, ValueError) as exc:
                raise ValueError("row {} {} is not an integer".format(index, key)) from exc
        if item["第几天开始"] < 1:
            raise ValueError("row {} start day must be greater than zero".format(index))
        if item["第几天结束"] < item["第几天开始"]:
            raise ValueError("row {} end day is earlier than start day".format(index))
        out.append(item)
    return out


def render_html(data, app_name, *, projects=None, relay_port=DEFAULT_RELAY_PORT,
                table="sys.plan", feature_app="", feature_table="sys.step", dynamic=False):
    extra = data if isinstance(data, dict) else {}
    if isinstance(data, dict):
        rows = data.get("rows", [])
        project_id = data.get("project_id") or data.get("selected_project") or data.get("sys.project.project_id") or ""
        project_name = data.get("project_name") or data.get("sys.project.project") or ""
    elif isinstance(data, list):
        rows = data
        project_id = ""
        project_name = ""
    else:
        raise ValueError("input JSON must be an object or array")
    if not isinstance(rows, list):
        raise ValueError("rows must be an array (may be empty; rows can be added or imported on the page)")

    rows = sorted(normalize(rows), key=lambda row: row["优先级"]) if rows else []
    plans = extra.get("plansByProject") or {}
    if not isinstance(plans, dict):
        raise ValueError("plansByProject must be an object")
    payload = {
        "project_id": str(project_id),
        "project_name": str(project_name),
        "selected_project": str(extra.get("selected_project") or project_id),
        "projects": projects if projects is not None else (extra.get("projects") or []),
        "plansByProject": plans,
        "fields": extra.get("fields") or {},
        "rows": rows,
        "draft_project_id": str(extra.get("draft_project_id") or (project_id if rows else "")),
    }
    embedded = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    embedded = (embedded.replace("&", "\\u0026").replace("<", "\\u003c")
                .replace(">", "\\u003e").replace("</", "<\\/"))

    conf = {"base": "", "relay": "http://127.0.0.1:{}/relay".format(relay_port),
            "token": "", "app": app_name, "table": table, "addPath": ADD_PATH,
            "pagePath": PAGE_PATH, "editPath": EDIT_PATH, "removePath": REMOVE_PATH,
            "featureApp": feature_app or app_name, "featureTable": feature_table}
    conf_text = json.dumps(conf, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

    rendered = render_template(TPL, dynamic).replace("__CONF__", conf_text).replace("__PLAN_DATA__", embedded)
    return rendered, len(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description="generate the project plan Gantt HTML (direct writes)")
    parser.add_argument("--input", default="-", help="input JSON, CSV, TSV or Markdown path; - for stdin")
    parser.add_argument("--output", required=True, help="output HTML path")
    parser.add_argument("--app", default="03.SPMP.TIMUS", help="platform app_name")
    parser.add_argument("--table", default="sys.plan", help="table key sys.plan (translated to the platform table name on outbound calls)")
    parser.add_argument("--relay-port", type=int, default=DEFAULT_RELAY_PORT, help="preview CSP relay port")
    parser.add_argument("--feature-app", default="", help="app_name of the import-plan feature source; defaults to the app")
    parser.add_argument("--feature-table", default="sys.step", help="table key of the import-plan step source")
    args = parser.parse_args()

    raw = sys.stdin.read() if args.input == "-" else Path(args.input).read_text(encoding="utf-8")
    data = parse_input(raw)
    # Platform appName must be the pack team_code (SPMP); passing the app name returns 403 team_not_found
    pack = load_pack(str(PACK), target_app=args.app)
    app_name = str(pack["apps"][resolve_app(pack, args.app)]["team_code"])
    rendered, count = render_html(data, app_name, relay_port=args.relay_port, table=args.table,
                                  feature_app=args.feature_app, feature_table=args.feature_table)
    target = Path(args.output)
    cred = export_html(rendered, target, args.relay_port)
    print(json.dumps({"html": str(target), "cred": cred["cred"], "rows": count}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
