#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Render the SPMP five-column cascade board page (stdlib only; reads no data, writes no platform state).

Reads references/config.yaml -> normalizes column definitions -> fills assets/index.html.tpl placeholders
-> writes the page; --cred also writes timus-cred.js (mode 600) next to it. The page itself calls the gateway.

Usage:
  build.py --output <page path> [--cred] [--force]
  build.py --check            # validate config only and print the normalized result
"""
from __future__ import annotations

import argparse
import datetime
import html
import json
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
SKILL = HERE.parent
SKILLS = SKILL.parent
DEFAULT_TEMPLATE = SKILL / "assets" / "index.html.tpl"
DEFAULT_CONFIG = SKILL / "references" / "config.yaml"
DATA_SCRIPTS = SKILLS / "timus-app-data" / "scripts"

sys.path.insert(0, str(DATA_SCRIPTS))
from skill_files import read_template

PATH_PREFIX = "/internal/lowcode/normal/app/table/record/"


class BoardError(Exception):
    pass


# ---------- Minimal YAML (maps / lists / inline lists / scalars) ----------

def _scalar(token: str) -> Any:
    token = token.strip()
    if not token:
        return ""
    if len(token) >= 2 and token[0] == token[-1] and token[0] in "\"'":
        return token[1:-1]
    if token.startswith("[") and token.endswith("]"):
        inner = token[1:-1].strip()
        return [_scalar(x) for x in inner.split(",")] if inner else []
    low = token.lower()
    if low in ("true", "false"):
        return low == "true"
    if low in ("null", "~"):
        return None
    try:
        return int(token)
    except ValueError:
        pass
    try:
        return float(token)
    except ValueError:
        return token


def _rows(text: str) -> list[tuple[int, str]]:
    out: list[tuple[int, str]] = []
    for raw in text.splitlines():
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        out.append((len(raw) - len(raw.lstrip(" ")), raw.strip()))
    return out


def _block(rows: list[tuple[int, str]], i: int, indent: int) -> tuple[Any, int]:
    if rows[i][1].startswith("- "):
        items: list[Any] = []
        while i < len(rows) and rows[i][0] == indent and rows[i][1].startswith("- "):
            body = rows[i][1][2:].strip()
            i += 1
            if ":" in body:
                key, _, val = body.partition(":")
                item: dict[str, Any] = {}
                if val.strip():
                    item[key.strip()] = _scalar(val)
                elif i < len(rows) and rows[i][0] > indent:
                    item[key.strip()], i = _block(rows, i, rows[i][0])
                else:
                    item[key.strip()] = {}
                if i < len(rows) and rows[i][0] > indent:
                    more, i = _block(rows, i, rows[i][0])
                    if not isinstance(more, dict):
                        raise BoardError("line {}: inconsistent list item shape".format(i + 1))
                    item.update(more)
                items.append(item)
            else:
                items.append(_scalar(body))
        return items, i

    mapping: dict[str, Any] = {}
    while i < len(rows) and rows[i][0] == indent:
        line = rows[i][1]
        if line.startswith("- "):
            break
        key, sep, val = line.partition(":")
        if not sep:
            raise BoardError("line {}: missing colon separator: {}".format(i + 1, line))
        key = key.strip()
        i += 1
        if val.strip():
            mapping[key] = _scalar(val)
        elif i < len(rows) and rows[i][0] > indent:
            mapping[key], i = _block(rows, i, rows[i][0])
        else:
            mapping[key] = {}
    return mapping, i


def parse_yaml(text: str) -> dict[str, Any]:
    rows = _rows(text)
    if not rows:
        raise BoardError("config file is empty")
    data, _ = _block(rows, 0, rows[0][0])
    if not isinstance(data, dict):
        raise BoardError("config file top level must be a mapping")
    return data


# ---------- Normalization ----------

def _need(mapping: dict[str, Any], key: str, where: str) -> Any:
    value = mapping.get(key)
    if value in (None, "", {}):
        raise BoardError("{} is missing the {} setting".format(where, key))
    return value


def _fields(raw_fields: Any, where: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for f in raw_fields or []:
        if not isinstance(f, dict):
            raise BoardError("{} fields item is not a mapping".format(where))
        field = {
            "name": str(_need(f, "name", where + " fields")),
            "label": str(f.get("label") or f.get("name")),
            "type": str(f.get("type") or "text"),
            "required": bool(f.get("required")),
            "options": [str(x) for x in (f.get("options") or [])],
        }
        if field["type"] not in ("text", "textarea", "number", "select", "ref"):
            raise BoardError("{} field {} has an unsupported type: {}".format(where, field["name"], field["type"]))
        if field["type"] == "select" and not field["options"]:
            raise BoardError("{} field {} is a select but has no options".format(where, field["name"]))
        if field["type"] == "ref":
            field["table"] = str(_need(f, "table", where + " fields (ref needs a source table)"))
            field["value"] = str(_need(f, "value", where + " fields (ref needs a value field)"))
            field["title"] = str(f.get("title") or field["value"])
            field["project_field"] = str(f.get("project_field") or "")
        out.append(field)
    return out


def _badges(raw_badges: Any, where: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for b in raw_badges or []:
        if not isinstance(b, dict):
            raise BoardError("{} badges item is not a mapping".format(where))
        kind = str(b.get("kind") or "")
        if kind not in ("toggle", "point", "role"):
            raise BoardError("{} has an unsupported badge type: {}".format(where, kind))
        badge = {
            "field": str(_need(b, "field", where + " badges")),
            "kind": kind,
            "label": str(b.get("label") or ""),
            "options": [str(x) for x in (b.get("options") or [])],
        }
        if kind == "toggle" and len(badge["options"]) < 2:
            raise BoardError("{} toggle badge needs at least two options".format(where))
        out.append(badge)
    return out


def _inherits(raw_rules: Any, where: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for r in raw_rules or []:
        if not isinstance(r, dict):
            raise BoardError("{} inherit item is not a mapping".format(where))
        out.append({
            "field": str(_need(r, "field", where + " inherit")),
            "label": str(r.get("label") or r.get("field")),
            "ancestor": str(_need(r, "ancestor", where + " inherit (column key to inherit from above)")),
            "source": str(_need(r, "source", where + " inherit (value field)")),
            "display_only": bool(r.get("display_only")),
        })
    return out


def normalize(cfg: dict[str, Any]) -> dict[str, Any]:
    app = str(_need(cfg, "app", "top level"))
    columns_raw = _need(cfg, "columns", "top level")
    if not isinstance(columns_raw, list) or len(columns_raw) < 2:
        raise BoardError("columns must be a list of at least two columns")

    columns: list[dict[str, Any]] = []
    for idx, raw in enumerate(columns_raw):
        if not isinstance(raw, dict):
            raise BoardError("column {} is not a mapping".format(idx + 1))
        key = str(_need(raw, "key", "column {}".format(idx + 1)))
        where = "column {}".format(key)
        col = {
            "key": key,
            "label": str(_need(raw, "label", where)),
            "table": str(_need(raw, "table", where)),
            "pk": str(_need(raw, "pk", where)),
            "title": str(_need(raw, "title", where)),
            "desc": str(raw.get("desc") or ""),
            "meta": [str(x) for x in (raw.get("meta") or []) if str(x).strip()],
            "parent": None,
            "fk": None,
            "parent_pk": str(raw.get("parent_pk") or ""),
            "project_form": bool(raw.get("project_form")),
            "req_field": str(raw.get("req_field") or ""),
            "fields": [],
            "inherit": [],
            "badges": [],
        }
        if idx:
            col["parent"] = columns[-1]["key"]
            col["fk"] = str(_need(raw, "fk", where + " (fk is required for non-first columns)"))

        col["fields"] = _fields(raw.get("fields"), where)

        col["inherit"] = _inherits(raw.get("inherit"), where)

        col["badges"] = _badges(raw.get("badges"), where)
        columns.append(col)

    keys = [c["key"] for c in columns]
    for idx, col in enumerate(columns):
        for rule in col["inherit"]:
            if rule["ancestor"] not in keys[:idx]:
                raise BoardError("column {} inherit.ancestor must be a column to its left: {}".format(col["key"], rule["ancestor"]))

    project = cfg.get("project") or {}
    req = cfg.get("requirements") or {}
    requirements = None
    if req.get("table"):
        requirements = {
            "label": str(req.get("label") or "Customer requirement"),
            "app": str(req.get("app") or app),
            "table": str(req.get("table")),
            "pk": str(req.get("pk") or ""),
            "title": str(req.get("title") or ""),
            "meta": [str(x) for x in (req.get("meta") or []) if str(x).strip()],
            "project_field": str(req.get("project_field") or ""),
            "project_name_field": str(req.get("project_name_field") or ""),
            "editable_project": bool(req.get("editable_project")),
            "fields": _fields(req.get("fields"), "Customer requirement"),
        }
    return {
        "app": app,
        "title": str(cfg.get("title") or "Requirement breakdown board"),
        "subtitle": str(cfg.get("subtitle", app) or ""),
        "path_prefix": PATH_PREFIX,
        "project": {
            "filter_field": str(project.get("filter_field") or ""),
            "id_field": str(project.get("id_field") or ""),
            "name_field": str(project.get("name_field") or ""),
            "source_app": str(project.get("source_app") or ""),
            "source_table": str(project.get("source_table") or ""),
            "contract_table": str(_need(project, "contract_table", "project")),
            "form_id_field": str(project.get("form_id_field") or ""),
            "form_name_field": str(project.get("form_name_field") or ""),
            "status_field": str(project.get("status_field") or ""),
            "active_status": str(project.get("active_status") or ""),
        },
        "requirements": requirements,
        "columns": columns,
    }


def load_board(path: Path = DEFAULT_CONFIG, pack=None):
    """Validate SPMP read/write fields and build the server-side write whitelist."""
    if pack is None:
        from pack_lib import load_pack
        pack = load_pack(str(DATA_SCRIPTS.parent / "references/timus-team.yaml"))
    app = pack["apps"]["03.SPMP.TIMUS"]
    cfg = normalize(parse_yaml(path.read_text(encoding="utf-8")))
    project, req = cfg["project"], cfg["requirements"]
    if not req or {app["team_code"], cfg["app"], project["source_app"], req["app"]} != {"SPMP"}:
        raise BoardError("requirement breakdown, project source and customer needs must use SPMP")
    columns = cfg["columns"]
    if ([c["table"] for c in columns] != ["sys.domain", "sys.subcontract", "sys.module", "sys.structure", "sys.step"]
            or project["source_table"] != project["contract_table"] or req["table"] != "sys.need"
            or project["contract_table"] != "sys.project"):
        raise BoardError("check the SPMP signed projects, customer needs and five-column order")
    types = app["field_types"]
    writes = {}

    def check(table, names):
        for name in names:
            if name and name not in types.get(table, {}):
                raise BoardError(f"{table} does not register field {name}")

    check(project["contract_table"], [project["id_field"], project["name_field"]])
    check(req["table"], [req["project_field"], req["project_name_field"]])
    by_key = {c["key"]: c for c in columns}
    for item in [req, *columns]:
        table = item["table"]
        check(table, [item["pk"], item["title"], item.get("desc"), item.get("req_field"), *item["meta"]])
        names = {f["name"] for f in item["fields"]}
        for field in item["fields"]:
            if field["type"] == "ref":
                check(field["table"], [field["value"], field["title"], field["project_field"]])
        for rule in item.get("inherit", []):
            check(by_key[rule["ancestor"]]["table"], [rule["source"]])
            if not rule["display_only"]:
                names.add(rule["field"])
        if item is req:
            names.add(req["project_field"])
        elif item["project_form"]:
            names.update([project["form_id_field"], project["form_name_field"]])
            check(table, [project["filter_field"]])
        elif item["fk"]:
            # The FK may differ from the parent PK name (module.subcontract_id stores subcontract.subcontract_id); declare parent_pk explicitly.
            if item["parent_pk"]:
                check(by_key[item["parent"]]["table"], [item["parent_pk"]])
            elif item["fk"].rsplit(".", 1)[-1] != by_key[item["parent"]]["pk"].rsplit(".", 1)[-1]:
                raise BoardError(f"{table} parent ID field mismatch")
            names.add(item["fk"])
        check(table, names)
        for name in names:
            if types[table][name] not in ("Text", "Number", "SingleSelect"):
                raise BoardError(f"{table} is not writable: {name}")
        writes[table, "add"] = names
        writes[table, "edit"] = {f["name"] for f in item["fields"]}
    return cfg, writes


# ---------- Rendering ----------

def _inside(path: Path, root: Path) -> bool:
    try:
        path.relative_to(root)
        return True
    except ValueError:
        return False


def render_html(page_cfg: dict[str, Any], template: Path) -> str:
    text = read_template(template)
    for token in ("__PAGE_TITLE__", "__BOARD_CONFIG__", "__PAGE_STAMP__"):
        if token not in text:
            raise BoardError("template is missing placeholder: " + token)

    stamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    data = (json.dumps(page_cfg, ensure_ascii=False)
            .replace("</", "<\\/").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))
    page = (text.replace("__PAGE_TITLE__", html.escape(page_cfg["title"]))
                .replace("__PAGE_STAMP__", stamp)
                .replace("__BOARD_CONFIG__", data))

    if "__BOARD_CONFIG__" in page:
        raise BoardError("placeholder replacement failed")

    return page


def render(page_cfg: dict[str, Any], template: Path, output: Path, force: bool) -> dict[str, Any]:
    page = render_html(page_cfg, template)
    target = output.expanduser().resolve()
    import tempfile
    roots = (Path.cwd().resolve(), Path(tempfile.gettempdir()).resolve())
    if not any(_inside(target, root) for root in roots):
        raise BoardError("output path must stay inside the temp or current directory: {}".format(target))
    if target.exists() and not force:
        raise BoardError("page already exists; pass --force to overwrite: {}".format(target))
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(page, encoding="utf-8")
    return {"page": str(target), "generated_at": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), "bytes": len(page.encode("utf-8"))}


def generate_cred(out_dir: Path) -> dict[str, Any]:
    from build_cred import write_cred  # noqa: E402

    return write_cred(out_dir, 47831, False)


def main() -> int:
    parser = argparse.ArgumentParser(description="generate the SPMP five-column cascade board page")
    parser.add_argument("--output", help="output HTML path (inside the workspace)")
    parser.add_argument("--config", default=str(DEFAULT_CONFIG), help="column definition YAML")
    parser.add_argument("--template", default=str(DEFAULT_TEMPLATE), help="page template")
    parser.add_argument("--cred", action="store_true", help="generate timus-cred.js (600) next to the page")
    parser.add_argument("--force", action="store_true", help="overwrite an existing page")
    parser.add_argument("--check", action="store_true", help="validate the config and print the normalized result only")
    args = parser.parse_args()

    try:
        page_cfg, _ = load_board(Path(args.config))
        if args.check:
            print(json.dumps(page_cfg, ensure_ascii=False, indent=1))
            return 0
        if not args.output:
            raise BoardError("missing --output")
        result = render(page_cfg, Path(args.template), Path(args.output), args.force)
        if args.cred:
            result["cred"] = generate_cred(Path(result["page"]).parent)
        result["columns"] = [{"key": c["key"], "table": c["table"], "fk": c["fk"]} for c in page_cfg["columns"]]
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except (BoardError, OSError, SystemExit) as err:
        print(str(err), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
