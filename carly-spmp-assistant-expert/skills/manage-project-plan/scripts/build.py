#!/usr/bin/env python3
"""把归一化后的项目计划 JSON 生成自包含甘特图 HTML（纯标准库）。

项目卡片首页点击进入计划明细；明细页直接读取并自动写入「项目计划」表。
令牌不进页面，本 HTML 可安全分享。
"""
from __future__ import annotations

import argparse
import csv
import io
import re
import json
import sys
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "timus-app-data" / "scripts"))
from project_pages import export_html, render_template
from pack_lib import load_pack, resolve_app  # noqa: E402

PACK = Path(__file__).resolve().parents[2] / "timus-app-data" / "references" / "timus-team.yaml"

SKILL = Path(__file__).resolve().parents[1]
TPL = SKILL / "assets" / "index.html.tpl"
KEYS = ("里程碑", "任务", "角色", "估点", "优先级", "第几天开始", "第几天结束")
ADD_PATH = "/internal/lowcode/normal/app/table/record/add"
EDIT_PATH = "/internal/lowcode/normal/app/table/record/edit"
REMOVE_PATH = "/internal/lowcode/normal/app/table/record/delete"
PAGE_PATH = "/internal/lowcode/normal/app/table/record/page"
DEFAULT_RELAY_PORT = 47832


def parse_input(raw: str):
    """接收 JSON，或首行为列名的 CSV、TSV 和 Markdown 表格。"""
    raw = raw.lstrip("\ufeff").strip()
    if raw.startswith(("{", "[")):
        return json.loads(raw)
    lines = [line.strip() for line in raw.splitlines() if line.strip()]
    if len(lines) < 2:
        raise ValueError("请提供 JSON 或带表头和数据行的计划表格")
    if "|" in lines[0] and re.fullmatch(r"[| :\-]+", lines[1]):
        cells = [[v.strip().replace(r"\|", "|") for v in re.split(r"(?<!\\)\|", line.strip("|"))]
                 for line in [lines[0], *lines[2:]]]
    else:
        cells = list(csv.reader(io.StringIO(raw), delimiter="\t" if "\t" in lines[0] else ","))
    header = [plain_key(key) for key in cells[0]]
    if not set(KEYS).issubset(header):
        raise ValueError("计划表缺少字段：" + "、".join(k for k in KEYS if k not in header))
    return [dict(zip(header, row)) for row in cells[1:] if row]


def plain_key(name: str) -> str:
    return str(name).strip().removeprefix("S.")


def normalize(rows: list) -> list:
    out = []
    for index, raw in enumerate(rows, 1):
        if not isinstance(raw, dict):
            raise ValueError("第 {} 行不是对象".format(index))
        source = {plain_key(k): v for k, v in raw.items()}
        item = {}
        for key in KEYS:
            value = source.get(key)
            if value is None or str(value).strip() == "":
                raise ValueError("第 {} 行缺少 {}".format(index, key))
            item[key] = value
        try:
            points = Decimal(str(item["估点"])).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            if not points.is_finite():
                raise ValueError
            item["估点"] = float(points)
        except (InvalidOperation, ValueError) as exc:
            raise ValueError("第 {} 行 S.估点 不是有效数值".format(index)) from exc
        for key in ("优先级", "第几天开始", "第几天结束"):
            try:
                value = Decimal(str(item[key]))
                if not value.is_finite() or value != value.to_integral_value():
                    raise ValueError
                item[key] = int(value)
            except (InvalidOperation, ValueError) as exc:
                raise ValueError("第 {} 行 {} 不是整数".format(index, key)) from exc
        if item["第几天开始"] < 1:
            raise ValueError("第 {} 行开始天数必须大于零".format(index))
        if item["第几天结束"] < item["第几天开始"]:
            raise ValueError("第 {} 行结束天数小于开始天数".format(index))
        out.append(item)
    return out


def render_html(data, app_name, *, projects=None, relay_port=DEFAULT_RELAY_PORT,
                table="sys.plan", feature_app="", feature_table="sys.step", dynamic=False):
    extra = data if isinstance(data, dict) else {}
    if isinstance(data, dict):
        rows = data.get("rows", [])
        project_id = data.get("project_id") or data.get("selected_project") or data.get("sys.project.project_id") or ""
        project_name = data.get("project_name") or data.get("sys.project.project") or ""
    elif isinstance(data, list):
        rows = data
        project_id = ""
        project_name = ""
    else:
        raise ValueError("输入 JSON 应为对象或数组")
    if not isinstance(rows, list):
        raise ValueError("rows 必须是数组（允许为空，页面可手动新增或导入）")

    rows = sorted(normalize(rows), key=lambda row: row["优先级"]) if rows else []
    plans = extra.get("plansByProject") or {}
    if not isinstance(plans, dict):
        raise ValueError("plansByProject 必须是对象")
    payload = {
        "project_id": str(project_id),
        "project_name": str(project_name),
        "selected_project": str(extra.get("selected_project") or project_id),
        "projects": projects if projects is not None else (extra.get("projects") or []),
        "plansByProject": plans,
        "fields": extra.get("fields") or {},
        "rows": rows,
        "draft_project_id": str(extra.get("draft_project_id") or (project_id if rows else "")),
    }
    embedded = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    embedded = (embedded.replace("&", "\\u0026").replace("<", "\\u003c")
                .replace(">", "\\u003e").replace("</", "<\\/"))

    conf = {"base": "", "relay": "http://127.0.0.1:{}/relay".format(relay_port),
            "token": "", "app": app_name, "table": table, "addPath": ADD_PATH,
            "pagePath": PAGE_PATH, "editPath": EDIT_PATH, "removePath": REMOVE_PATH,
            "featureApp": feature_app or app_name, "featureTable": feature_table}
    conf_text = json.dumps(conf, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

    rendered = render_template(TPL, dynamic).replace("__CONF__", conf_text).replace("__PLAN_DATA__", embedded)
    return rendered, len(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description="生成项目计划甘特图 HTML（直连写入）")
    parser.add_argument("--input", default="-", help="输入 JSON、CSV、TSV 或 Markdown 路径，- 表示 stdin")
    parser.add_argument("--output", required=True, help="输出 HTML 路径")
    parser.add_argument("--app", default="03.SPMP.TIMUS", help="平台 app_name")
    parser.add_argument("--table", default="sys.plan", help="表键 sys.plan（出站翻译为平台表名）")
    parser.add_argument("--relay-port", type=int, default=DEFAULT_RELAY_PORT, help="预览 CSP 转发器端口")
    parser.add_argument("--feature-app", default="", help="「导入计划」特性来源 app_name，默认与应用一致")
    parser.add_argument("--feature-table", default="sys.step", help="「导入计划」工序细项来源表键")
    args = parser.parse_args()

    raw = sys.stdin.read() if args.input == "-" else Path(args.input).read_text(encoding="utf-8")
    data = parse_input(raw)
    # 平台 appName 取语义包 team_code（SPMP），传应用名会 403 team_not_found
    pack = load_pack(str(PACK), target_app=args.app)
    app_name = str(pack["apps"][resolve_app(pack, args.app)]["team_code"])
    rendered, count = render_html(data, app_name, relay_port=args.relay_port, table=args.table,
                                  feature_app=args.feature_app, feature_table=args.feature_table)
    target = Path(args.output)
    cred = export_html(rendered, target, args.relay_port)
    print(json.dumps({"html": str(target), "cred": cred["cred"], "rows": count}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
