#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Build standalone pages. Online previews always go through the Carly runtime."""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
SKILLS = HERE.parents[1]
PACK = HERE.parent / "references" / "timus-team.yaml"
TMP = Path(tempfile.gettempdir()) / "timus-board"
PAGE_SKILLS = {
    "board": "manage-todo",
    "organization": "manage-organization",
    "members": "manage-organization-member",
    "defect": "manage-defect",
}
TEMPLATES = {name: SKILLS / skill / "assets/index.html.tpl" for name, skill in PAGE_SKILLS.items()}
TEMPLATES["channel"] = TEMPLATES["customer"] = HERE.parent / "assets/customer/index.html.tpl"
TEMPLATES["project"] = SKILLS / "manage-project/assets/index.html.tpl"
TEMPLATES["master"] = TEMPLATES["organization"]
OUTPUT = {"organization": str(TMP / "organization.html"), "members": str(TMP / "members.html"),
          "board": str(TMP / "manage-todo.html"),
          "channel": str(TMP / "channel.html"),
          "project": str(TMP / "project.html"),
          "customer": str(TMP / "customer-project.html"),
          "defect": str(TMP / "defect-board.html"),
          "master": str(TMP / "master.html")}
TITLES = {"board": "Todo board", "master": "Organization management", "organization": "Organization management",
          "members": "Members", "defect": "Defect board", "channel": "Channel management",
          "customer": "Customer management", "project": "Project management"}

APP = "03.SPMP.TIMUS"
TODO, MEMBER, UNIT = "sys.todo", "sys.member", "sys.org"
DEFECT, TASK = "sys.defect", "sys.task"
CUSTOMER, PROJECT, CHANNEL = "sys.customer", "sys.project", "sys.channel"
PRICING, DUE = "sys.pricing", "sys.due"

sys.path.insert(0, str(HERE))
try:  # modules this tree keeps out of git; see runtime/ext.py
    import overlay  # noqa: F401,E402
except ImportError:
    pass
from build_cred import write_cred  # noqa: E402
from build_html import BuildError, render  # noqa: E402
from pack_lib import PackError, billing_item, load_pack, role_field, table_options  # noqa: E402


def _fields(pack: dict[str, Any], table: str, roles: tuple[str, ...],
            required: bool = True) -> dict[str, str]:
    return {role: field for role in roles
            if (field := role_field(pack, APP, table, role, required))}


def _members(pack: dict[str, Any]) -> list[dict[str, str]]:
    items = [{"label": name, "value": open_id}
             for name, open_id in pack["apps"][APP]["members"].items() if name and open_id]
    if not items:
        raise BuildError("semantic pack members list is empty")
    return items


def _board(args: argparse.Namespace, pack: dict[str, Any]) -> dict[str, Any]:
    team = pack["apps"][APP]["team_code"]
    fields = _fields(pack, TODO, ("task", "status", "assignee", "task_id", "unit"))
    fields.update(_fields(pack, TODO, ("points", "created", "priority"), required=False))
    statuses = table_options(pack, APP, TODO, fields.get("status", ""))
    if not statuses:
        raise BuildError("semantic pack has no status options for {}".format(TODO))
    # Labels stay data-side values; the page renders them in the UI language from this metadata map.
    option_i18n = (pack["apps"][APP].get("option_i18n") or {}).get(fields.get("status", ""), {})
    return {
        "title": args.title, "subtitle": "",
        "columns": [{"key": "task", "label": "Todo"}], "rows": [],
        "board": {
            "app_name": team, "table_name": TODO, "fields": fields, "statuses": statuses,
            "status_i18n": option_i18n,
            "members": [],
            "member_table": {"app_name": team, "table_name": MEMBER,
                             "fields": _fields(pack, MEMBER, ("member", "unit_id", "role"))},
            "unit_table": {"app_name": team, "table_name": UNIT,
                           "fields": _fields(pack, UNIT, ("unit_id", "unit"))},
            "page_size": 50,
        },
    }


def _directory(args: argparse.Namespace, pack: dict[str, Any]) -> dict[str, Any]:
    team = pack["apps"][APP]["team_code"]
    unit_fields = _fields(pack, UNIT, ("unit_id", "unit", "owner", "note"))
    member_fields = _fields(pack, MEMBER, ("member", "unit_id", "role", "member_id", "type"))
    return {
        "title": args.title, "subtitle": "",
        "master": {
            "app_name": team,
            "unit": {"table": UNIT, "fields": unit_fields},
            "member": {"table": MEMBER, "fields": member_fields},
            "types": table_options(pack, APP, MEMBER, member_fields.get("type", "")),
            "page_size": 100,
        },
        "members": _members(pack),
    }


def _defect(args: argparse.Namespace, pack: dict[str, Any]) -> dict[str, Any]:
    team = pack["apps"][APP]["team_code"]
    fields = _fields(pack, DEFECT, ("bug", "bug_id", "task_id", "assignee", "level",
                                    "status", "description", "project"))
    statuses = table_options(pack, APP, DEFECT, fields["status"])
    levels = table_options(pack, APP, DEFECT, fields["level"])
    if not statuses or not levels:
        raise BuildError("semantic pack has no defect status or issue level options")
    return {
        "title": args.title,
        "defect": {
            "app_name": team, "table_name": DEFECT, "fields": fields,
            "statuses": statuses, "levels": levels, "page_size": 50,
        },
        "task": {
            "app_name": team, "table_name": TASK,
            "fields": _fields(pack, TASK, ("task_id", "task", "project", "assignee")),
            "page_size": 100,
        },
        "project": {
            "app_name": team, "table_name": PROJECT,
            "fields": _fields(pack, PROJECT, ("project_id", "project", "unit_id", "unit", "status")),
            "page_size": 100,
        },
        "member": {
            "app_name": team, "table_name": MEMBER,
            "fields": _fields(pack, MEMBER, ("member", "member_id", "unit_id", "role")),
            "page_size": 200,
        },
    }


def _customer(args: argparse.Namespace, pack: dict[str, Any]) -> dict[str, Any]:
    cards = {
        "app_name": pack["apps"][APP]["team_code"],
        "page_size": 100, "statuses": {},
    }
    for key, table, roles in (
        ("channel", CHANNEL, ("channel_id", "channel", "contact", "note")),
        ("customer", CUSTOMER, ("customer_id", "customer", "contact", "channel_id", "channel", "status", "note")),
        ("project", PROJECT, ("project_id", "project", "customer_id", "unit_id", "unit", "status", "note")),
        ("unit", UNIT, ("unit_id", "unit")),
    ):
        fields = _fields(pack, table, roles)
        cards[key] = {"table": table, "fields": fields}
        if "status" in fields:
            options = table_options(pack, APP, table, fields["status"])
            if not options:
                raise BuildError(f"semantic pack has no status options for {table}")
            cards["statuses"][key] = options
    item = billing_item(pack)
    cards["pricing"] = {
        "table": PRICING,
        "fields": _fields(pack, PRICING, ("id", "project", "item_id", "item", "unit", "price")),
        "itemId": item["id"], "itemName": item["name"],
    }
    cards["ledger"] = {
        "table": DUE,
        "fields": _fields(pack, DUE, ("pricing", "kind", "qty", "deadline")),
    }
    cards["defaults"] = {"project_status": cards["statuses"]["project"][0]}
    return {"title": args.title, "subtitle": "", "cards": cards}


def _channel(args, pack):
    payload = _customer(args, pack)
    payload["cards"]["channelPage"] = True
    return payload



def _project(args, pack):
    cards = {
        "app_name": pack["apps"][APP]["team_code"],
        "page_size": 100,
        "statuses": {},
        "projectPage": True,
    }
    for key, table, roles in (
        ("customer", CUSTOMER, ("customer_id", "customer", "contact", "status")),
        ("project", PROJECT, ("project_id", "project", "customer_id", "unit_id", "unit", "status", "note")),
        ("unit", UNIT, ("unit_id", "unit")),
        ("pricing", PRICING, ("id", "project", "item_id", "item", "unit", "price")),
    ):
        fields = _fields(pack, table, roles)
        cards[key] = {"table": table, "fields": fields}
        if key == "project":
            options = table_options(pack, APP, table, fields["status"])
            if not options:
                raise BuildError(f"semantic pack has no status options for {table}")
            cards["statuses"]["project"] = options
    item = billing_item(pack)
    cards["pricing"]["itemId"] = item["id"]
    cards["pricing"]["itemName"] = item["name"]
    cards["ledger"] = {
        "table": DUE,
        "fields": _fields(pack, DUE, ("pricing", "kind", "qty", "deadline")),
    }
    cards["defaults"] = {"project_status": cards["statuses"]["project"][0]}
    return {"title": args.title, "subtitle": "", "cards": cards}

def customer_writes(cards: dict[str, Any]) -> dict:
    """Whitelist card-page write fields by table and operation; org units are read-only."""
    writes = {}
    for key, roles in (
        ("channel", ("channel", "contact", "note")),
        ("customer", ("customer", "contact", "channel_id", "status", "note")),
        ("project", ("project", "unit_id", "status", "note")),
    ):
        if key == ("project" if cards.get("channelPage") else "channel"):
            continue
        table, fields = cards[key]["table"], cards[key]["fields"]
        names = {fields[role] for role in roles}
        writes[table, "add"] = names | {fields["customer_id"]} if key == "project" else names
        writes[table, "edit"] = names
    return writes


BUILDERS = {"board": _board, "master": _directory, "organization": _directory, "members": _directory, "defect": _defect, "customer": _customer, "channel": _channel, "project": _project}


def main() -> int:
    parser = argparse.ArgumentParser(description="generate a todo, master data, customer/project or defect page")
    parser.add_argument("command", choices=BUILDERS)
    parser.add_argument("--output")
    parser.add_argument("--template")
    parser.add_argument("--title")
    parser.add_argument("--cred", action="store_true", help="export local credentials; only allowed outside the repository")
    parser.add_argument("--serve", action="store_true", help="return the page URL from the shared service")
    parser.add_argument("--relay-port", type=int, default=47831)
    parser.add_argument("--no-cache", action="store_true")
    parser.add_argument("--no-force", action="store_true", help="refuse to overwrite an existing file")
    parser.add_argument("--force", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    view = args.command
    args.title = args.title or TITLES[view]
    output = Path(args.output or OUTPUT[view])
    try:
        payload = BUILDERS[view](args, load_pack(str(PACK), APP))
        result = render(payload, args.template or TEMPLATES[view], str(output), not args.no_force)
        directory = view in ("organization", "members", "master")
        if args.cred and not directory:
            result["cred"] = write_cred(output.resolve().parent, args.relay_port, False)
        if args.serve or (directory and args.cred):
            cmd = [sys.executable, "-S", str(HERE.parents[2] / "runtime/open.py"), view]
            if args.no_cache:
                cmd.append("--refresh")
            result["url"] = subprocess.check_output(cmd, text=True).strip()
    except SystemExit as err:
        print(str(err), file=sys.stderr)
        return 2
    except (BuildError, PackError, OSError, subprocess.CalledProcessError, KeyError) as err:
        print("generation failed: {}".format(err), file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
