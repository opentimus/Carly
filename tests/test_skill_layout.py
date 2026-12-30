# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Check skill registration, naming and business page assets."""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILLS = ROOT / "skills"


class SkillLayoutTests(unittest.TestCase):
    def test_manifest_matches_registered_directories(self):
        config = json.loads((ROOT / ".codebuddy-plugin/plugin.json").read_text(encoding="utf-8"))
        paths = config["skills"]
        self.assertCountEqual(paths, ["./skills/" + p.parent.name for p in SKILLS.glob("*/SKILL.md")])
        for path in paths:
            directory = ROOT / path
            with self.subTest(skill=directory.name):
                front = (directory / "SKILL.md").read_text(encoding="utf-8").split("---", 2)[1]
                self.assertRegex(front, rf"(?m)^name: {re.escape(directory.name)}$")
                if directory.name != "timus-app-data":
                    self.assertRegex(directory.name, r"^[a-z]+(?:-[a-z]+)+$")

    def test_business_page_assets(self):
        for path in SKILLS.glob("*/assets"):
            if path.parent.name == "timus-app-data":
                continue
            with self.subTest(skill=path.parent.name):
                template = (path / "index.html.tpl").read_text(encoding="utf-8")
                for marker, asset in (("__STYLE_CSS__", "style.css"), ("__APP_JS__", "app.js")):
                    self.assertEqual(template.count(marker), 1)
                    self.assertGreater((path / asset).stat().st_size, 0)

    def test_documented_entry_points(self):
        docs = [ROOT / "AGENTS.md", ROOT / "README.md", *ROOT.glob("agents/*.md"), *SKILLS.glob("*/SKILL.md")]
        for doc in docs:
            for rel in re.findall(r"skills/[a-z-]+/(?:SKILL\.md|scripts/[\w-]+\.(?:py|js))", doc.read_text(encoding="utf-8")):
                self.assertTrue((ROOT / rel).is_file(), f"{doc.name} references missing {rel}")
