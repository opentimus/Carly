#!/usr/bin/env python3
"""把应用 / 表 / 字段解析成平台参数；只读语义包，不写任何东西。"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from errors import ToolError, emit_error
from pack_lib import (
    PackError, is_placeholder, load_pack, resolve_app, resolve_field,
    resolve_table, source_of, table_fields,
)

DEFAULT_PACK = Path(__file__).resolve().parents[1] / "references" / "timus-team.yaml"


def resolve(pack_path: str, app: str, table: str, name: str, kind: str) -> dict:
    token = table or name
    if not token:
        raise PackError("resolve 需要 --table 或 --name")
    pack = load_pack(pack_path, app)
    a = resolve_app(pack, app)
    t = resolve_table(pack, a, token)
    app_name = str(pack["apps"][a]["team_code"])
    if is_placeholder(app_name):
        raise PackError("team_code 仍为占位符：{}".format(app_name))
    app_cfg = pack["apps"][a]
    if kind == "table":
        return {"app_name": app_name, "table_name": source_of(app_cfg, t) or t,
                "fields": [source_of(app_cfg, f) or f for f in table_fields(pack, a, t)]}
    field = resolve_field(pack, a, t, name)
    return {"app_name": app_name, "table_name": source_of(app_cfg, t) or t,
            "field": source_of(app_cfg, field) or field}


def main() -> None:
    parser = argparse.ArgumentParser(description="解析名称到平台参数")
    parser.add_argument("--pack", default=str(DEFAULT_PACK))
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("resolve", help="解析名称到平台参数")
    p.add_argument("kind", choices=("table", "field"))
    p.add_argument("--app", required=True)
    p.add_argument("--table", default="", help="表名；kind=field 时必填")
    p.add_argument("--name", default="", help="字段名；kind=table 时作为表名备用写法")
    args = parser.parse_args()

    try:
        if args.kind == "field" and not args.table:
            raise PackError("resolve field 需要 --table")
        print(json.dumps(resolve(args.pack, args.app, args.table, args.name, args.kind),
                         ensure_ascii=False, indent=2))
    except (ToolError, OSError) as err:
        emit_error(err)
        sys.exit(2)


if __name__ == "__main__":
    main()
