#!/usr/bin/env python3
"""把 payload 渲染为自包含 HTML 页面。纯标准库。"""
from __future__ import annotations

import argparse
import html
import json
import sys
import tempfile
from pathlib import Path
from typing import Any

from skill_files import read_template

HERE = Path(__file__).resolve().parent
WORKSPACE = HERE.parents[2]
DEFAULT_TEMPLATE = HERE.parent / "assets" / "app.html.tpl"


def source_map_script() -> str:
    """注入 sys.* ↔ 平台中文名映射，供非本机模式（静态导出页直连网关）在客户端翻译。"""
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
    """仅本机服务提供同源接口，导出文件不启用本机写入。"""
    marker = '<script>window.__TIMUS_LOCAL__=true</script>'
    return (page.replace('<script src="timus-cred.js"></script>', marker)
                .replace("<!-- directory-local -->", marker).encode())


def render_html(payload: dict[str, Any], template: str) -> str:
    if not isinstance(payload, dict) or not payload.get("title"):
        raise BuildError("payload 须为对象且包含 title")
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
            raise BuildError("模板引用了 __THEME_CSS__，但同目录缺少 theme.css")
        text = text.replace("__THEME_CSS__", theme.read_text(encoding="utf-8"))
    if "__TITLE__" not in text or "__DATA_JSON__" not in text:
        raise BuildError("模板缺少 __TITLE__ 或 __DATA_JSON__ 占位符")
    data = (json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")
            .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))
    return text.replace("__TITLE__", html.escape(str(payload["title"]))).replace("__DATA_JSON__", data)


def render(payload: dict[str, Any], template: str, output: str, force: bool) -> dict[str, Any]:
    page = render_html(payload, template)
    target = Path(output).expanduser().resolve()
    roots = (WORKSPACE, Path.cwd().resolve(), Path(tempfile.gettempdir()).resolve())
    if not any(target.is_relative_to(root) for root in roots):
        raise BuildError("输出路径须在项目目录 / 当前目录 / 临时目录内：{}".format(target))
    if target.exists() and not force:
        raise BuildError("输出文件已存在，如需覆盖请加 --force：{}".format(target))
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(page, encoding="utf-8")
    return {"output": str(target), "rows": len(payload.get("rows", []))}


def main() -> int:
    parser = argparse.ArgumentParser(description="生成 Timus 数据页面")
    parser.add_argument("--payload", required=True, help="页面数据 JSON")
    parser.add_argument("--output", required=True, help="输出 HTML 路径（须在项目目录 / 当前目录 / 临时目录内）")
    parser.add_argument("--template", default=str(DEFAULT_TEMPLATE), help="模板路径")
    parser.add_argument("--force", action="store_true", help="允许覆盖已存在的输出文件")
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
