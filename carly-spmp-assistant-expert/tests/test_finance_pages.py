"""SPMP 财务页面的表范围和只读字段。"""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/timus-app-data/scripts"))
import finance_pages as finance


class FinancePageTests(unittest.TestCase):
    def setUp(self):
        self.pack = finance.load_pack(str(finance.PACK))
        self.app = self.pack["apps"][finance.APP]

    def test_registered_pages(self):
        registered = json.loads((ROOT / ".codebuddy-plugin/plugin.json").read_text())["skills"]
        for key, (skill, _) in finance.PAGES.items():
            self.assertIn("./skills/" + skill, registered)
            page = finance.render(key, self.pack)
            self.assertIn('"app_name": "SPMP"', page)
            self.assertNotIn("timus-cred.js", page)
            self.assertNotIn("__DATA_JSON__", page)
            self.assertNotIn("/record/delete", page)
        self.app["team_code"] = "other"
        with self.assertRaises(ValueError):
            finance.render("analytics", self.pack)

    def test_write_scope(self):
        self.assertEqual(finance.writes("analytics", self.app), {})
        self.assertEqual(finance.writes("pricing", self.app), {
            ("定价标准", "add"): {"S.项目ID", "S.计费项ID", "S.计费项", "S.计费子项", "S.单价"},
            ("定价标准", "edit"): {"S.计费子项", "S.单价"},
        })
        ledger_add = {("应收应付", "add"): {"S.定价ID", "S.收支类型", "S.数量", "S.截止日"}}
        # 应收应付页支持就地改截止日（只有 deadline 一个可写字段）
        self.assertEqual(finance.writes("receivable", self.app), {
            **ledger_add, ("应收应付", "edit"): {"S.截止日"},
        })
        # 实收实付页不改应收应付，只写实收实付的挂账与新增
        self.assertEqual(finance.writes("payment", self.app), {
            **ledger_add, ("实收实付", "edit"): {"S.记账ID"},
            ("实收实付", "add"): {"S.记账ID", "S.收支类型", "S.金额", "S.备注"},
        })
        self.app["roles"]["应收应付"]["pricing"] = "S.合约ID"
        with self.assertRaises(ValueError):
            finance.writes("receivable", self.app)
