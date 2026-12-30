# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""SPMP finance pages. Field keys come from the Carly pack; derived categories stay in the browser."""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

from build_html import render_html
from pack_lib import load_pack

HERE = Path(__file__).resolve().parent
SKILLS = HERE.parents[1]
PACK = HERE.parent / "references/timus-team.yaml"
ASSETS = HERE.parent / "assets/finance"
APP = "03.SPMP.TIMUS"
PAGES = {
    "pricing": ("manage-project-pricing", "Pricing"),
    "receivable": ("manage-receivable-payable", "Receivable / Payable"),
    "payment": ("manage-cash-flow", "Cash In / Out"),
    "analytics": ("analyze-business", "Business Analysis"),
}
PRICE, DUE, CASH, PROJECT = "sys.pricing", "sys.due", "sys.cash", "sys.project"


def tables(page):
    if page == "pricing":
        return {PRICE, PROJECT}
    if page in ("receivable", "payment", "analytics"):
        # Receivable/payment/analytics pages also read sys.project: receivable spreads the full table; others show customer/project/unit
        return {PRICE, DUE, CASH, PROJECT}
    return {PRICE, DUE, CASH}


def writes(page, app):
    rules = {
        "pricing": {(PRICE, "add"): ("project", "item_id", "item", "unit", "price"),
                    (PRICE, "edit"): ("unit", "price")},
        "receivable": {(DUE, "add"): ("pricing", "kind", "qty", "deadline"),
                       (DUE, "edit"): ("deadline",)},
        "payment": {(DUE, "add"): ("pricing", "kind", "qty", "deadline"),
                    (CASH, "add"): ("ledger", "kind", "amount", "note"),
                    (CASH, "edit"): ("ledger",)},
        "analytics": {},
    }
    allowed = {}
    for (table, op), roles in rules[page].items():
        fields = {app["roles"][table][role] for role in roles}
        if any(app["field_types"][table][f] not in ("Text", "Number", "SingleSelect", "DateTime") for f in fields):
            raise ValueError(f"{table} write config contains read-only fields")
        allowed[table, op] = fields
    return allowed


def render(page, pack):
    skill, title = PAGES[page]
    app = pack["apps"][APP]
    if app["team_code"] != "SPMP":
        raise ValueError("finance pages only support SPMP")
    payload = {"title": title, "view": page, "app_name": app["team_code"],
               "subtitle": "Reconcile cash entries, outstanding balances and unclaimed transactions by project"}
    for name, table in (("prices", PRICE), ("ledger", DUE), ("cash", CASH), ("projects", PROJECT)):
        if table in tables(page):
            fields = app["roles"][table]
            if table == PROJECT:
                fields = {k: fields[k] for k in ("project_id", "project", "customer", "unit") if k in fields}
            payload[name] = {"app_name": app["team_code"], "table_name": table, "fields": fields}
    template = SKILLS / skill / "assets/index.html.tpl"
    result = render_html(payload, str(template))
    for name in ("api", "match", "cards"):
        marker = "/* " + name + ".js */"
        if marker in result:
            result = result.replace(marker, (ASSETS / (name + ".js")).read_text(encoding="utf-8"))
    return result


def main(page):
    parser = argparse.ArgumentParser(description=PAGES[page][1])
    parser.add_argument("--output", type=Path)
    parser.add_argument("--render-only", action="store_true")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    if args.render_only and not args.output:
        parser.error("--render-only requires --output")
    result = {"app_name": "SPMP"}
    if args.output:
        html = render(page, load_pack(str(PACK)))
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with args.output.open("w" if args.force else "x", encoding="utf-8") as stream:
            stream.write(html)
        result["output"] = str(args.output)
    if not args.render_only:
        result["page_url"] = subprocess.check_output(
            [sys.executable, "-S", str(SKILLS.parent / "runtime/open.py"), page], text=True).strip()
    print(json.dumps(result, ensure_ascii=False))
