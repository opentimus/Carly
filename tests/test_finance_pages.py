# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Table scope and read-only fields of the SPMP finance pages."""
import json
import sys
import unittest

from support import requires_real_pack  # noqa: E402
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/timus-app-data/scripts"))
import finance_pages as finance


@requires_real_pack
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
            ("sys.pricing", "add"): {"sys.pricing.project_id", "sys.pricing.item_id", "sys.pricing.item", "sys.pricing.unit", "sys.pricing.price"},
            ("sys.pricing", "edit"): {"sys.pricing.unit", "sys.pricing.price"},
        })
        ledger_add = {("sys.due", "add"): {"sys.due.pricing_id", "sys.due.kind", "sys.due.qty", "sys.due.deadline"}}
        # The receivable/payable page supports inline due-date edits (deadline is the only writable field)
        self.assertEqual(finance.writes("receivable", self.app), {
            **ledger_add, ("sys.due", "edit"): {"sys.due.deadline"},
        })
        # The cash page does not touch receivables/payables; it only writes cash accruals and new entries
        self.assertEqual(finance.writes("payment", self.app), {
            **ledger_add, ("sys.cash", "edit"): {"sys.cash.ledger"},
            ("sys.cash", "add"): {"sys.cash.ledger", "sys.cash.kind", "sys.cash.amount", "sys.cash.note"},
        })
        self.app["roles"]["sys.due"]["pricing"] = "sys.due.contract_id"
        with self.assertRaises(ValueError):
            finance.writes("receivable", self.app)
