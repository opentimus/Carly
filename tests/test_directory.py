# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Validate permissions and cross-table constraints of both pages with a mock directory."""
import json
import sys
import unittest

from support import requires_real_pack  # noqa: E402
from argparse import Namespace
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/timus-app-data/scripts"))
import build_page
import directory_policy as policy
from build_html import local_html, render_html


TABLES = {"组织单元": "sys.org", "组织成员": "sys.member", "待办任务": "sys.todo"}
FIELDS = {
    "sys.org": {"组织单元ID": "unit_id", "组织单元": "unit", "负责人": "owner", "备注": "note"},
    "sys.member": {"成员ID": "member_id", "成员": "member", "组织单元ID": "unit_id", "组织单元": "unit",
                   "角色": "role", "类型": "type"},
    "sys.todo": {"状态": "status"},
}


def fields(table_key, **kwargs):
    names = FIELDS.get(table_key, {})
    return [{"name": table_key + "." + names.get(key, key), "value": value}
            for key, value in kwargs.items()]


@requires_real_pack
class DirectoryTests(unittest.TestCase):
    def setUp(self):
        pack = build_page.load_pack(str(build_page.PACK))
        self.data = build_page.BUILDERS["organization"](Namespace(title="组织管理"), pack)
        self.cfg = self.data["master"]
        self.units = {"u1": {"sys.org.unit_id": "A", "sys.org.unit": [{"text": "研发"}], "sys.org.owner": [{"id": "p"}]},
                      "u2": {"sys.org.unit_id": "B", "sys.org.unit": [{"text": "交付"}]}}
        self.members = {"m1": {"sys.member.member": [{"id": "p"}], "sys.member.unit_id": [{"text": "A"}]}}
        mock = patch.object(policy, "snapshot", side_effect=lambda c, s: self.units if s == c["unit"] else self.members)
        self.snapshot = mock.start()
        self.addCleanup(mock.stop)

    def check(self, view, op, table, rid=None, **values):
        record = {}
        if rid:
            record["id"] = rid
        key = TABLES.get(table, table)
        if values:
            record["payloadFieldList"] = fields(key, **values)
        policy.authorize(view, op, {"appName": "SPMP", "tableName": key, "record": record}, self.cfg)
        policy.validate(view, op, record, self.cfg)

    def test_separate_pages_and_compatibility(self):
        plugin = json.loads((ROOT / ".codebuddy-plugin/plugin.json").read_text())
        for name in ("manage-organization", "manage-organization-member"):
            self.assertIn("./skills/" + name, plugin["skills"])
        self.assertEqual(build_page.TEMPLATES["master"], build_page.TEMPLATES["organization"])
        a, b = [render_html(self.data, str(build_page.TEMPLATES[k])) for k in ("organization", "members")]
        self.assertIn("function editUnit", a)
        self.assertNotIn("function editMember", a)
        self.assertIn("function addPeople", b)
        self.assertNotIn("function editUnit", b)
        self.assertNotIn("__DIRECTORY_", a + b)
        self.assertNotIn("timus-cred.js", a + b)

    def test_local_service_enables_both_views(self):
        for key in ("organization", "members"):
            page = render_html(self.data, build_page.TEMPLATES[key])
            self.assertNotIn("window.__TIMUS_LOCAL__=true", page)
            local = local_html(page).decode()
            self.assertLess(local.index("window.__TIMUS_LOCAL__=true"), local.index("const LOCAL_PAGE"))
            self.assertNotIn("timus-cred.js", local)

    def test_scope(self):
        for view in ["organization", "members"]:
            for table in ["组织单元", "组织成员"]:
                policy.authorize(view, "page", {"appName": "SPMP", "tableName": TABLES[table], "record": {}}, self.cfg)
        for view, table, values in [("members", "组织单元", {"备注": "x"}),
                                    ("members", "组织成员", {"成员": [{"id": "new"}]}),
                                    ("members", "组织成员", {"组织单元": "新"}),
                                    ("organization", "组织单元", {"组织单元ID": "A"}),
                                    ("members", "待办任务", {"状态": "已完成"})]:
            with self.assertRaises(policy.DirectoryError):
                self.check(view, "edit", table, "m1", **values)
        # Merged organization page can manage members of the selected organization.
        self.check("organization", "edit", "组织成员", "m1", 角色="研发")
        self.check("organization", "add", "组织成员", 成员=[{"id": "new"}], 组织单元ID="A", 类型="正式")

    def test_organization(self):
        self.check("organization", "add", "组织单元", 组织单元="新组织", 负责人=[{"id":"p"}], 备注="记录")
        self.check("organization", "edit", "组织单元", "u1", 负责人=[], 备注="说明")
        with self.assertRaisesRegex(policy.DirectoryError, "already exists"):
            self.check("organization", "add", "组织单元", 组织单元=" 研发 ")
        with self.assertRaisesRegex(policy.DirectoryError, "remove or move"):
            self.check("organization", "delete", "组织单元", "u1")
        self.check("organization", "delete", "组织单元", "u2")

    def test_edit_existing_roles_without_changing_membership(self):
        self.members["m1"]["sys.member.role"] = "测试"
        self.members["m2"] = {**self.members["m1"], "sys.member.role": "产品"}
        self.check("members", "edit", "组织成员", "m1", 角色="后端研发")
        self.check("members", "edit", "组织成员", "m1", 组织单元ID="A", 角色="后端研发", 类型="正式")
        with self.assertRaisesRegex(policy.DirectoryError, "member type"):
            self.check("members", "edit", "组织成员", "m1", 类型="无效")
        with self.assertRaisesRegex(policy.DirectoryError, "already in this organization"):
            self.check("members", "add", "组织成员", 成员=[{"id":"p"}], 组织单元ID="A")
        self.members["m3"] = {**self.members["m1"], "sys.member.unit_id": "B"}
        with self.assertRaisesRegex(policy.DirectoryError, "already in this organization"):
            self.check("members", "edit", "组织成员", "m3", 组织单元ID="A")

    def test_multi_membership_and_transfer(self):
        person = [{"id":"p"}]
        self.check("members", "add", "组织成员", 成员=person, 组织单元ID="B", 类型="正式")
        with self.assertRaisesRegex(policy.DirectoryError, "already in this organization"):
            self.check("members", "add", "组织成员", 成员=person, 组织单元ID="A")
        with self.assertRaisesRegex(policy.DirectoryError, "member type"):
            self.check("members", "edit", "组织成员", "m1", 类型="无效")
        self.check("members", "edit", "组织成员", "m1", 角色="研发", 类型="试用期")
        with self.assertRaisesRegex(policy.DirectoryError, "responsible person"):
            self.check("members", "delete", "组织成员", "m1")
        with self.assertRaisesRegex(policy.DirectoryError, "responsible person"):
            self.check("members", "edit", "组织成员", "m1", 组织单元ID="B")
        self.units["u1"]["sys.org.owner"] = []
        self.check("members", "edit", "组织成员", "m1", 组织单元ID="B")
        self.check("members", "delete", "组织成员", "m1")
