#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Derive the public demo pack from a real one.

The real pack describes one customer workspace: platform table ids, Chinese table and column
names, business options, roles, members and formulas. None of that belongs in a public tree, so
the demo keeps only what a page needs to render: app key, team code, sys.* tables and fields,
their types and English labels. Everything customer specific is replaced by a placeholder.

  python3 skills/timus-app-data/scripts/make_demo_pack.py <real pack> [-o demo path]
"""
from __future__ import annotations

import argparse
import copy
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from pack_lib import default_pack_path, load_config, write_config  # noqa: E402

MEMBERS = 6
HEADER = ("# Public demo pack: anonymised. Platform table ids, Chinese names, options, roles and "
          "formulas are deliberately absent; the real pack lives outside this repository.")


def title(text: str) -> str:
    return text.replace("_", " ").title()


def anonymise(config: dict) -> dict:
    apps = {}
    for app_key, app in ((config.get("metadata") or {}).get("apps") or {}).items():
        tables, sources, labels, types, options = {}, {}, {}, {}, {}
        for table_key, fields in (app.get("tables") or {}).items():
            tables[table_key] = list(fields or [])
            sources[table_key] = title(table_key.split(".", 1)[-1])
            labels[table_key] = {}
            kinds = (app.get("field_types") or {}).get(table_key) or {}
            types[table_key] = {}

            for field_key in fields or []:
                suffix = field_key.rsplit(".", 1)[-1]
                kind = kinds.get(field_key, "Text")
                sources[field_key] = "S." + title(suffix)
                labels[table_key][field_key] = {"en": title(suffix)}
                types[table_key][field_key] = kind
                if kind == "SingleSelect":
                    options[field_key] = ["Option 1", "Option 2", "Option 3"]
        apps[app_key] = {
            "team_code": app.get("team_code", ""),
            "tables": tables,
            "table_ids": {},
            "field_types": types,
            "i18n": labels,
            "options": options,
            "option_i18n": {},
            # Role and relation bindings only name sys.* keys, which the code already uses.
            "roles": copy.deepcopy(app.get("roles") or {}),
            "members": {"User {}".format(index + 1): "on_demo{:04d}".format(index + 1)
                        for index in range(MEMBERS)},
            "sources": sources,
            "pending": {},
            "relations": copy.deepcopy(app.get("relations") or {}),
            "formulas": {},
        }
    demo = {"metadata": {"chatbot": "demo", "connector": "demo", "apps": apps},
            "init": dict(config.get("init") or {})}
    demo["init"]["billing_item"] = {"id": "DEMO-1", "name": "Demo item"}
    return demo


def main() -> int:
    parser = argparse.ArgumentParser(description="Write the anonymised public demo pack")
    parser.add_argument("pack", nargs="?", help="real pack to derive from")
    parser.add_argument("-o", "--output", help="demo path (default: the shipped demo pack)")
    args = parser.parse_args()
    source = Path(args.pack) if args.pack else default_pack_path()
    target = Path(args.output) if args.output else HERE.parent / "references" / "demo-team.yaml"
    demo = anonymise(load_config(str(source)))
    write_config(str(target), demo, header=HEADER)
    print("{} -> {}".format(source, target))
    return 0


if __name__ == "__main__":
    sys.exit(main())
