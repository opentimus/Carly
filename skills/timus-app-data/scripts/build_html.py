#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Render a payload into a self-contained HTML page. Standard library only."""
from __future__ import annotations

import argparse
import html
import json
import sys
import tempfile
from functools import lru_cache
from pathlib import Path
from typing import Any

from skill_files import read_template

HERE = Path(__file__).resolve().parent
WORKSPACE = HERE.parents[2]
DEFAULT_TEMPLATE = HERE.parent / "assets" / "app.html.tpl"


def source_map_script() -> str:
    """Inject the sys.* <-> platform name map for client-side translation in exported (non-local) pages."""
    path = HERE.parent / "references" / "timus-team.yaml"
    try:
        return _source_map(path.stat().st_mtime_ns)
    except OSError:
        return ""


@lru_cache(maxsize=4)
def _source_map(_stamp: int) -> str:
    # Keyed by pack mtime so a config save re-reads, while a page render does not reparse the yaml.
    try:
        from pack_lib import load_pack
        pack = load_pack(str(HERE.parent / "references" / "timus-team.yaml"))
        app = pack["apps"].get("03.SPMP.TIMUS", {})
        mapping = app.get("sources") or {}
    except Exception:
        return ""
    if not mapping:
        return ""
    blob = json.dumps(mapping, ensure_ascii=False).replace("</", "<\\/")
    return "window.__TIMUS_SOURCES__=" + blob + ";\n"


class BuildError(Exception):
    pass


def local_html(page: str) -> bytes:
    """Only the local service exposes same-origin APIs; exported files never enable local writes."""
    marker = '<script>window.__TIMUS_LOCAL__=true</script>'
    return (page.replace('<script src="timus-cred.js"></script>', marker)
                .replace("<!-- directory-local -->", marker).encode())


def render_html(payload: dict[str, Any], template: str) -> str:
    if not isinstance(payload, dict) or not payload.get("title"):
        raise BuildError("payload must be an object with a title")
    text = read_template(template)
    for suffix in ("css", "js"):
        marker = "__CREATE_" + suffix.upper() + "__"
        if marker in text:
            text = text.replace(marker, Path(template).with_name("create-todo." + suffix).read_text(encoding="utf-8"))
    for marker, asset in (("__DIRECTORY_JS__", "directory.js"), ("__DIRECTORY_CSS__", "directory.css")):
        if marker in text:
            text = text.replace(marker, (HERE.parent / "assets" / asset).read_text(encoding="utf-8"))
    if "__API_JS__" in text:
        text = text.replace("__API_JS__", source_map_script() + (HERE.parent / "assets/api.js").read_text(encoding="utf-8"))
    if "__THEME_CSS__" in text:
        theme = Path(template).parent / "theme.css"
        if not theme.is_file():
            raise BuildError("template references __THEME_CSS__ but theme.css is missing from the same directory")
        text = text.replace("__THEME_CSS__", theme.read_text(encoding="utf-8"))
    if "__TITLE__" not in text or "__DATA_JSON__" not in text:
        raise BuildError("template is missing the __TITLE__ or __DATA_JSON__ placeholder")
    data = (json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")
            .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))
    return text.replace("__TITLE__", html.escape(str(payload["title"]))).replace("__DATA_JSON__", data)


def render(payload: dict[str, Any], template: str, output: str, force: bool) -> dict[str, Any]:
    page = render_html(payload, template)
    target = Path(output).expanduser().resolve()
    roots = (WORKSPACE, Path.cwd().resolve(), Path(tempfile.gettempdir()).resolve())
    if not any(target.is_relative_to(root) for root in roots):
        raise BuildError("output path must stay inside the project, current or temp directory: {}".format(target))
    if target.exists() and not force:
        raise BuildError("output file already exists; pass --force to overwrite: {}".format(target))
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(page, encoding="utf-8")
    return {"output": str(target), "rows": len(payload.get("rows", []))}


def main() -> int:
    parser = argparse.ArgumentParser(description="generate a Timus data page")
    parser.add_argument("--payload", required=True, help="page data JSON")
    parser.add_argument("--output", required=True, help="output HTML path (inside the project, current or temp directory)")
    parser.add_argument("--template", default=str(DEFAULT_TEMPLATE), help="template path")
    parser.add_argument("--force", action="store_true", help="overwrite an existing output file")
    args = parser.parse_args()
    try:
        payload = json.loads(Path(args.payload).read_text(encoding="utf-8"))
        result = render(payload, args.template, args.output, args.force)
    except (BuildError, OSError, json.JSONDecodeError) as err:
        print(str(err), file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
