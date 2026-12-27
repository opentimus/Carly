#!/usr/bin/env python3
"""待办写库前一次性解析：平台参数、角色字段、成员 open_id、组织单元、可选估点。

用法：
  prep_task.py --input - <<'JSON'
  {"unit": "TIMUS", "members": {"Barry": "on_xxx"}, "items": [{"task": "检查字幕", "assignee": "Barry"}]}
  JSON

members / units 用平台实时查询结果覆盖本地语义包；unit 为默认组织单元（按名称写入）。
字段全部来自 roles，估点字段不存在时自动忽略。
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from errors import ToolError, emit_error
from pack_lib import (  # pyright: ignore[reportMissingImports]
    Bridge, PackError, is_placeholder, load_pack, resolve_app, resolve_table, role_field, source_of,
)
from point_util import PointError, normalize

SKILL = Path(__file__).resolve().parents[1]
DEFAULT_PACK = SKILL / "references" / "timus-team.yaml"
APP = "03.SPMP.TIMUS"
TABLE = "sys.todo"


def _extra_members(raw: Any) -> dict[str, str]:
    """平台查到的成员：{姓名: open_id} 或 [{"name","open_id"}]，覆盖本地缓存。"""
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
    """组织单元清单：["TIMUS"] 或 [{"id","name"}]，返回可接受的名称集合。"""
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
            raise PackError("{} 仍为占位符（{}），禁止作为平台参数".format(label, value))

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
            problems.append(f"第 {index} 条待办须为对象")
            continue
        task = str(item.get("task") or "").strip()
        assignee = str(item.get("assignee") or "").strip()
        raw_points = item.get("points")
        unit_text = str(item.get("unit") or default_unit or "").strip()
        if not task:
            problems.append("第 {} 条缺少待办文本".format(index))
            continue
        if assignee in open_ids:
            open_id = assignee
        else:
            open_id = members.get(assignee, "")
        if not open_id:
            problems.append("第 {} 条负责人「{}」不在该组织单元的成员中；可选：{}".format(
                index, assignee, "、".join(sorted(members))))
            continue
        if unit_field:
            if not unit_text:
                problems.append("第 {} 条缺少组织单元".format(index))
                continue
            if allowed_units and unit_text not in allowed_units:
                problems.append("第 {} 条组织单元「{}」不在组织单元表；可选：{}".format(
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
                    problems.append("第 {} 条估点不合法：{}".format(index, err))
                    continue
                payload.append({"name": points_field, "value": points})
        out.append(payload)

    if not out:
        raise PackError("；".join(problems) or "没有可写入的待办")
    result: dict[str, Any] = {"app_name": app_name, "table_name": table_name, "payloads": out}
    if problems:
        result["failed"] = problems
    if ignored:
        result["ignored_points"] = ignored
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description="待办写库前一次性解析（只读本地语义包）")
    parser.add_argument("--app", default=APP)
    parser.add_argument("--table", default=TABLE)
    parser.add_argument("--pack", default=str(DEFAULT_PACK))
    parser.add_argument("--input", default="-", help="JSON 文件路径，- 表示 stdin")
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
            raise PackError("输入须为待办数组，或 {\"items\": [...]}")
        pack = load_pack(args.pack, args.app, (args.table,))
        print(json.dumps(build(pack, args.app, args.table, items, extra_members, default_unit, unit_names),
                         ensure_ascii=False, separators=(",", ":")))
    except (ToolError, OSError, json.JSONDecodeError) as err:
        emit_error(err)
        sys.exit(2)


if __name__ == "__main__":
    main()
