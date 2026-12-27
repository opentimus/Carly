"""用真实配置渲染模板，JavaScript 测试不访问平台。"""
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
        self.assertEqual(self.config["project"]["source_table"], "签约项目")
        self.assertEqual(self.config["requirements"]["app"], "SPMP")
        self.assertEqual([c["pk"] for c in self.config["columns"]],
                         ["S.领域ID", "S.专业ID", "S.模块ID", "S.结构ID", "S.工序ID"])
        self.assertEqual(self.writes["客户需求", "add"], {"S.项目ID", "S.客户需求", "S.描述"})
        self.assertEqual(self.writes["工序细项", "add"],
                         {"S.结构ID", "S.需求ID", "S.工序细项", "S.估点", "S.描述"})
        self.assertNotIn(("签约项目", "add"), self.writes)
        self.assertNotIn("S.结构ID", self.writes["工序细项", "edit"])

    def test_mismatched_config_rejected(self):
        text = board.DEFAULT_CONFIG.read_text(encoding="utf-8")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "invalid.yaml"
            for old, new in [("source_app: SPMP", "source_app: DEV"), ("fk: S.模块ID", "fk: S.结构ID"),
                             ("name: S.估点", "name: S.模块结构"),
                             ("source_table: 签约项目", "source_table: 客户需求")]:
                path.write_text(text.replace(old, new), encoding="utf-8")
                with self.assertRaises(board.BoardError):
                    board.load_board(path)

    def test_html(self):
        self.config["title"] = "</title><script>bad()</script>"
        page = board.render_html(self.config, board.DEFAULT_TEMPLATE)
        self.assertIn("&lt;/title&gt;", page)
        self.assertNotIn("<script>bad()</script>", page)

    @unittest.skipUnless(shutil.which("node"), "看板交互测试需要 Node.js")
    def test_interactions(self):
        page = board.render_html(self.config, board.DEFAULT_TEMPLATE)
        script = page.split("<script>")[-1].split("</script>")[0].rsplit("\nboot();", 1)[0]
        checks = Path(__file__).with_name("cascade_checks.js").read_text(encoding="utf-8")
        subprocess.run(["node"], input=checks.replace("/* BOARD */", script),
                       text=True, check=True, timeout=10)
