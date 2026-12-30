#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Resolve app / table / field names into platform parameters; reads the pack only."""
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
        raise PackError("resolve needs --table or --name")
    pack = load_pack(pack_path, app)
    a = resolve_app(pack, app)
    t = resolve_table(pack, a, token)
    app_name = str(pack["apps"][a]["team_code"])
    if is_placeholder(app_name):
        raise PackError("team_code is still a placeholder: {}".format(app_name))
    app_cfg = pack["apps"][a]
    if kind == "table":
        return {"app_name": app_name, "table_name": source_of(app_cfg, t) or t,
                "fields": [source_of(app_cfg, f) or f for f in table_fields(pack, a, t)]}
    field = resolve_field(pack, a, t, name)
    return {"app_name": app_name, "table_name": source_of(app_cfg, t) or t,
            "field": source_of(app_cfg, field) or field}


def main() -> None:
    parser = argparse.ArgumentParser(description="resolve names to platform parameters")
    parser.add_argument("--pack", default=str(DEFAULT_PACK))
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("resolve", help="resolve names to platform parameters")
    p.add_argument("kind", choices=("table", "field"))
    p.add_argument("--app", required=True)
    p.add_argument("--table", default="", help="table name; required when kind=field")
    p.add_argument("--name", default="", help="field name; for kind=table acts as a fallback table name")
    args = parser.parse_args()

    try:
        if args.kind == "field" and not args.table:
            raise PackError("resolve field needs --table")
        print(json.dumps(resolve(args.pack, args.app, args.table, args.name, args.kind),
                         ensure_ascii=False, indent=2))
    except (ToolError, OSError) as err:
        emit_error(err)
        sys.exit(2)


if __name__ == "__main__":
    main()
