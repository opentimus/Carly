#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""One-shot todo write preparation: platform params, role fields, member open_id, org unit, optional points.

Usage:
  prep_task.py --input - <<'JSON'
  {"unit": "TIMUS", "members": {"Barry": "on_xxx"}, "items": [{"task": "Check subtitles", "assignee": "Barry"}]}
  JSON

members / units override the local pack with live platform data; unit is the default org unit (written by name).
All fields come from roles; the points field is ignored when absent.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from errors import ToolError, emit_error
from pack_lib import (  # pyright: ignore[reportMissingImports]
    Bridge, PackError, default_pack_path, is_placeholder, load_pack, resolve_app, resolve_table,
    role_field, source_of,
)
from point_util import PointError, normalize

SKILL = Path(__file__).resolve().parents[1]
DEFAULT_PACK = default_pack_path()
APP = "03.SPMP.TIMUS"
TABLE = "sys.todo"


def _extra_members(raw: Any) -> dict[str, str]:
    """Members from the platform: {name: open_id} or [{"name","open_id"}], overriding the local cache."""
    out: dict[str, str] = {}
    if isinstance(raw, dict):
        for name, open_id in raw.items():
            name, open_id = str(name or "").strip(), str(open_id or "").strip()
            if name and open_id:
                out[name] = open_id
    elif isinstance(raw, list):
        for item in raw:
            if not isinstance(item, dict):
                continue
            name = str(item.get("name") or "").strip()
            open_id = str(item.get("open_id") or item.get("id") or "").strip()
            if name and open_id:
                out[name] = open_id
    return out


def _unit_names(raw: Any) -> set[str]:
    """Org units: ["TIMUS"] or [{"id","name"}]; returns the accepted name set."""
    out: set[str] = set()
    if not isinstance(raw, list):
        return out
    for item in raw:
        if isinstance(item, dict):
            for key in ("name", "unit"):
                value = str(item.get(key) or "").strip()
                if value:
                    out.add(value)
        else:
            value = str(item or "").strip()
            if value:
                out.add(value)
    return out


def build(pack: dict[str, Any], app: str, table: str, items: list[dict[str, Any]],
          extra_members: dict[str, str] | None = None, default_unit: str = "",
          unit_names: set[str] | None = None) -> dict[str, Any]:
    a = resolve_app(pack, app)
    t = resolve_table(pack, a, table)
    app_name = str(pack["apps"][a]["team_code"])
    table_name = source_of(pack["apps"][a], t) or t
    for label, value in (("app_name", app_name), ("table_name", table_name)):
        if is_placeholder(value):
            raise PackError("{} is still a placeholder ({}); it cannot be used as a platform parameter".format(label, value))

    app_cfg = pack["apps"][a]
    fields = {role: source_of(app_cfg, role_field(pack, a, t, role)) for role in ("task", "assignee")}
    unit_field = source_of(app_cfg, role_field(pack, a, t, "unit", required=False)) if role_field(pack, a, t, "unit", required=False) else ""
    points_field = source_of(app_cfg, role_field(pack, a, t, "points", required=False)) if role_field(pack, a, t, "points", required=False) else ""
    members = pack["apps"][a]["members"] if extra_members is None else extra_members
    open_ids = set(members.values())
    allowed_units = unit_names or set()

    out: list[list[dict[str, Any]]] = []
    problems: list[str] = []
    ignored = 0
    for index, item in enumerate(items, start=1):
        if not isinstance(item, dict):
            problems.append(f"todo #{index} must be an object")
            continue
        task = str(item.get("task") or "").strip()
        assignee = str(item.get("assignee") or "").strip()
        raw_points = item.get("points")
        unit_text = str(item.get("unit") or default_unit or "").strip()
        if not task:
            problems.append("todo #{} has no text".format(index))
            continue
        if assignee in open_ids:
            open_id = assignee
        else:
            open_id = members.get(assignee, "")
        if not open_id:
            problems.append("todo #{} assignee \"{}\" is not a member of that organization unit; available: {}".format(
                index, assignee, "、".join(sorted(members))))
            continue
        if unit_field:
            if not unit_text:
                problems.append("todo #{} has no organization unit".format(index))
                continue
            if allowed_units and unit_text not in allowed_units:
                problems.append("todo #{} organization unit \"{}\" is not in the unit table; available: {}".format(
                    index, unit_text, "、".join(sorted(allowed_units))))
                continue

        payload: list[dict[str, Any]] = [
            {"name": fields["task"], "value": [{"text": task, "type": "text"}]},
            {"name": fields["assignee"], "value": [{"id": open_id}]},
        ]
        if unit_field:
            payload.append({"name": unit_field, "value": [{"text": unit_text, "type": "text"}]})
        if raw_points not in (None, ""):
            if not points_field:
                ignored += 1
            else:
                try:
                    points = float(normalize(str(raw_points))["text"])
                except PointError as err:
                    problems.append("todo #{} has an invalid point value: {}".format(index, err))
                    continue
                payload.append({"name": points_field, "value": points})
        out.append(payload)

    if not out:
        raise PackError("; ".join(problems) or "no todo to write")
    result: dict[str, Any] = {"app_name": app_name, "table_name": table_name, "payloads": out}
    if problems:
        result["failed"] = problems
    if ignored:
        result["ignored_points"] = ignored
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description="resolve todo items before writing (reads the local semantic pack only)")
    parser.add_argument("--app", default=APP)
    parser.add_argument("--table", default=TABLE)
    parser.add_argument("--pack", default=str(DEFAULT_PACK))
    parser.add_argument("--input", default="-", help="JSON file path; - for stdin")
    args = parser.parse_args()

    try:
        raw = sys.stdin.read() if args.input == "-" else Path(args.input).expanduser().read_text(encoding="utf-8")
        data = json.loads(raw)
        if isinstance(data, dict):
            items = data.get("items")
            extra_members = _extra_members(data["members"]) if "members" in data else None
            default_unit = str(data.get("unit") or "").strip()
            unit_names = _unit_names(data.get("units"))
        else:
            items, extra_members, default_unit, unit_names = data, None, "", set()
        if not isinstance(items, list) or not items:
            raise PackError("input must be an array of todos or {\"items\": [...]}")
        pack = load_pack(args.pack, args.app, (args.table,))
        print(json.dumps(build(pack, args.app, args.table, items, extra_members, default_unit, unit_names),
                         ensure_ascii=False, separators=(",", ":")))
    except (ToolError, OSError, json.JSONDecodeError) as err:
        emit_error(err)
        sys.exit(2)


if __name__ == "__main__":
    main()
