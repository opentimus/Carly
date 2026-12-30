#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Import an Excel workbook (one sheet per table, header row = platform field names) into the SQLite store.

Uses only the standard library. Each known sheet replaces the rows of the matching table;
values are converted to the shapes business pages expect (User -> [{id,name}], Number -> number, others -> text).
"""
from __future__ import annotations

import argparse
import datetime
import json
import re
import sys
import zipfile
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import data_backend  # noqa: E402
from pack_lib import PackError, key_of_source, load_config  # noqa: E402

NS = {"main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "rel": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}
REL_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def _column_index(ref: str) -> int:
    letters = re.match(r"([A-Za-z]+)", ref or "")
    if not letters:
        return 0
    index = 0
    for char in letters.group(1).upper():
        index = index * 26 + (ord(char) - ord("A") + 1)
    return index - 1


def _cell_text(cell: ElementTree.Element, shared: list[str]) -> str:
    kind = cell.get("t", "")
    if kind == "inlineStr":
        inline = cell.find("main:is", NS)
        if inline is None:
            return ""
        return "".join(node.text or "" for node in inline.iter("{%s}t" % NS["main"]))
    value = cell.find("main:v", NS)
    raw = "" if value is None or value.text is None else value.text
    if kind == "s":
        try:
            return shared[int(raw)]
        except (ValueError, IndexError):
            return ""
    if kind == "b":
        return "TRUE" if raw == "1" else "FALSE"
    return raw


def read_workbook(path: Path) -> list[tuple[str, list[list[str]]]]:
    with zipfile.ZipFile(path) as archive:
        shared: list[str] = []
        if "xl/sharedStrings.xml" in archive.namelist():
            root = ElementTree.fromstring(archive.read("xl/sharedStrings.xml"))
            for item in root.findall("main:si", NS):
                shared.append("".join(node.text or "" for node in item.iter("{%s}t" % NS["main"])))
        rels_root = ElementTree.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
        targets = {rel.get("Id"): rel.get("Target", "") for rel in rels_root}
        workbook = ElementTree.fromstring(archive.read("xl/workbook.xml"))
        result: list[tuple[str, list[list[str]]]] = []
        for sheet in workbook.findall("main:sheets/main:sheet", NS):
            name = sheet.get("name", "")
            target = targets.get(sheet.get(REL_NS), "")
            if not target:
                continue
            member = target.lstrip("/")
            if not member.startswith("xl/"):
                member = "xl/" + member
            root = ElementTree.fromstring(archive.read(member))
            rows: list[list[str]] = []
            for row in root.findall("main:sheetData/main:row", NS):
                values: dict[int, str] = {}
                for cell in row.findall("main:c", NS):
                    index = _column_index(cell.get("r", ""))
                    values[index] = _cell_text(cell, shared).strip()
                if not values:
                    continue
                width = max(values) + 1
                rows.append([values.get(i, "") for i in range(width)])
            result.append((name, rows))
        return result


def convert_value(app: dict[str, Any], table_key: str, field_key: str, kind: str, raw: str) -> Any:
    text = raw.strip()
    if kind == "User":
        if not text:
            return []
        open_id = str((app.get("members") or {}).get(text) or "")
        person: dict[str, Any] = {"id": open_id or text}
        person["name"] = text
        return [person]
    if kind == "Number":
        try:
            number = float(text)
        except ValueError:
            return text
        return int(number) if number.is_integer() else number
    if kind == "DateTime" and re.fullmatch(r"\d+(?:\.\d+)?", text):
        # Excel stores dates as serial day counts from 1899-12-30.
        seconds = round(float(text) * 86400)
        moment = datetime.datetime(1899, 12, 30) + datetime.timedelta(seconds=seconds)
        return moment.strftime("%Y-%m-%d %H:%M:%S")
    if kind in ("AutoNumber", "SingleSelect", "DateTime", "Checkbox"):
        if kind == "Checkbox":
            return text.lower() in ("true", "1", "yes", "是", "已完成")
        return text
    return text


def import_workbook(path: Path, config: dict[str, Any], db_path: Path | None = None,
                    app_name: str = "") -> dict[str, Any]:
    apps = config["metadata"]["apps"]
    target_app = app_name or data_backend.APP
    if target_app not in apps:
        matches = [key for key, app in apps.items() if app.get("team_code") == target_app]
        if not matches:
            raise PackError("unknown app: {}".format(target_app))
        target_app = matches[0]
    app = apps[target_app]
    team_code = str(app.get("team_code") or "")
    table_by_source: dict[str, str] = {}
    sources = app.get("sources") or {}
    for table_key in app.get("tables") or {}:
        table_by_source[sources.get(table_key, "")] = table_key
    backend = data_backend.sqlite_backend(config, db_path)
    summary: dict[str, int] = {}
    skipped: list[str] = []
    for sheet_name, rows in read_workbook(path):
        table_key = table_by_source.get(sheet_name.strip())
        if not table_key:
            skipped.append(sheet_name)
            continue
        if not rows:
            summary[table_key] = 0
            continue
        header = rows[0]
        fields: list[str | None] = []
        for column in header:
            if not column.strip():
                fields.append(None)
                continue
            if not column.startswith("S."):
                raise PackError("sheet {} has a header without the S. prefix: {}".format(sheet_name, column))
            field_key = key_of_source(app, column.strip(), table_key)
            if not field_key:
                raise PackError("sheet {} column {} is not a registered field of {}".format(sheet_name, column, table_key))
            fields.append(field_key)
        types = (app.get("field_types") or {}).get(table_key) or {}
        records: list[dict[str, Any]] = []
        for row in rows[1:]:
            if not any(cell.strip() for cell in row):
                continue
            record: dict[str, Any] = {}
            for index, field_key in enumerate(fields):
                if not field_key:
                    continue
                raw = row[index] if index < len(row) else ""
                if raw.strip() == "" and types.get(field_key) != "User":
                    continue
                record[field_key] = convert_value(app, table_key, field_key, types.get(field_key, "Text"), raw)
            if record:
                records.append(record)
        summary[table_key] = backend.replace_table(team_code, table_key, records)
    return {"db": str(backend.path), "tables": summary, "skipped_sheets": skipped,
            "rows": sum(summary.values())}


def main() -> int:
    parser = argparse.ArgumentParser(description="Import an Excel workbook into the local SQLite store")
    parser.add_argument("--file", required=True, help="Excel workbook (.xlsx)")
    parser.add_argument("--pack", default="", help="semantic pack path (default: metadata in this skill)")
    parser.add_argument("--db", default="", help="SQLite file path (default: init.sqlite_path or data/timus.sqlite)")
    parser.add_argument("--app", default="", help="app name or team code")
    args = parser.parse_args()
    try:
        source = Path(args.file).expanduser().resolve()
        if not source.is_file():
            raise PackError("workbook not found: {}".format(source))
        config = load_config(args.pack) if args.pack else data_backend.load_config_cached()
        result = import_workbook(source, config, Path(args.db).expanduser() if args.db else None, args.app)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except (PackError, OSError, zipfile.BadZipFile, KeyError, ElementTree.ParseError) as err:
        print("import failed: {}".format(err), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
