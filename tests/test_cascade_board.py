# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Render the template with the real config; JavaScript tests never touch the platform."""
import tempfile
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "skills/timus-app-data/scripts"))
from skill_files import load_builder

board = load_builder("decompose-requirement")


class BoardTests(unittest.TestCase):
    def setUp(self):
        self.config, self.writes = board.load_board()

    def test_spmp_fields(self):
        self.assertEqual(self.config["app"], "SPMP")
        self.assertEqual(self.config["project"]["source_app"], "SPMP")
        self.assertEqual(self.config["project"]["source_table"], "sys.project")
        self.assertEqual(self.config["requirements"]["app"], "SPMP")
        self.assertEqual([c["pk"] for c in self.config["columns"]],
                         ["sys.domain.domain_id", "sys.subcontract.subcontract_id", "sys.module.module_id",
                          "sys.structure.structure_id", "sys.step.step_id"])
        self.assertEqual(self.writes["sys.need", "add"],
                         {"sys.need.project_id", "sys.need.requirement", "sys.need.description"})
        self.assertEqual(self.writes["sys.step", "add"],
                         {"sys.step.structure_id", "sys.step.need_id", "sys.step.step", "sys.step.points", "sys.step.description"})
        self.assertNotIn(("sys.project", "add"), self.writes)
        self.assertNotIn("sys.step.structure_id", self.writes["sys.step", "edit"])

    def test_mismatched_config_rejected(self):
        text = board.DEFAULT_CONFIG.read_text(encoding="utf-8")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "invalid.yaml"
            for old, new in [("source_app: SPMP", "source_app: DEV"),
                             ("fk: sys.module.subcontract_id", "fk: sys.module.module_id"),
                             ("name: sys.step.points", "name: sys.step.structure"),
                             ("source_table: sys.project", "source_table: sys.need")]:
                path.write_text(text.replace(old, new), encoding="utf-8")
                with self.assertRaises(board.BoardError):
                    board.load_board(path)

    def test_html(self):
        self.config["title"] = "</title><script>bad()</script>"
        page = board.render_html(self.config, board.DEFAULT_TEMPLATE)
        self.assertIn("&lt;/title&gt;", page)
        self.assertNotIn("<script>bad()</script>", page)

    @unittest.skipUnless(shutil.which("node"), "board interaction tests need Node.js")
    def test_interactions(self):
        page = board.render_html(self.config, board.DEFAULT_TEMPLATE)
        script = page.split("<script>")[-1].split("</script>")[0].rsplit("\nboot();", 1)[0]
        checks = Path(__file__).with_name("cascade_checks.js").read_text(encoding="utf-8")
        subprocess.run(["node"], input=checks.replace("/* BOARD */", script),
                       text=True, check=True, timeout=10)
