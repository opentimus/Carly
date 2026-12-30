# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
import sys
from pathlib import Path
from types import SimpleNamespace
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runtime"))
from pages import Page
import build_page as build
pack = build.load_pack(str(build.PACK), build.APP)
page = Page("project", "manage-project", pack)
team = page.team

def req(op, table, fields, rid="R1"):
    record = {"payloadFieldList": fields}
    if op in ("edit", "delete"): record["id"] = rid
    return {"appName": team, "tableName": table, "record": record}

assert page.allowed("page", {"appName": team, "tableName": "签约项目", "record": {}})
assert page.allowed("add", req("add", "签约项目", [{"name": "S.客户ID", "value": [{"text": "C1", "type": "text"}]}]))
assert page.allowed("edit", req("edit", "签约项目", [{"name": "S.项目", "value": [{"text": "新名称", "type": "text"}]}]))
assert page.allowed("add", req("add", "定价标准", [{"name": "S.计费项ID", "value": [{"text": "TJF-400", "type": "text"}]}, {"name": "S.单价", "value": 100}]))
assert page.allowed("edit", req("edit", "定价标准", [{"name": "S.单价", "value": 120}]))
assert not page.allowed("delete", req("delete", "签约项目", [], "R1"))
assert not page.allowed("delete", req("delete", "定价标准", [], "R1"))
assert not page.allowed("edit", req("edit", "客户关系", [{"name": "S.客户", "value": [{"text": "X", "type": "text"}]}]))
assert not page.allowed("edit", req("edit", "定价标准", [{"name": "S.项目ID", "value": [{"text": "P2", "type": "text"}]}]))
assert not page.allowed("add", req("add", "组织单元", [{"name": "S.组织单元", "value": [{"text": "X", "type": "text"}]}]))
print("project permissions ok")
