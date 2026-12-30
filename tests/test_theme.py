# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""UI theme: config value, injection and style constraints."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "skills" / "timus-app-data" / "scripts"
sys.path.insert(0, str(SCRIPTS))

import page_i18n  # noqa: E402
import page_theme  # noqa: E402
from pack_lib import PackError, _normalize_init, load_config, validate_config  # noqa: E402

PACK = ROOT / "skills" / "timus-app-data" / "references" / "timus-team.yaml"


def pack_with(theme: str | None) -> dict:
    config = load_config(str(PACK))
    if theme is None:
        config["init"].pop("theme", None)
    else:
        config["init"]["theme"] = theme
    return {"apps": config["metadata"]["apps"], "init": config["init"], "config": config}


class ThemeConfigTest(unittest.TestCase):
    def test_normalize_defaults_dark(self):
        self.assertEqual(_normalize_init({"billing_item": {"id": "TJF-1", "name": "x"}})["theme"], "dark")
        self.assertEqual(_normalize_init({"theme": "LIGHT", "billing_item": {}})["theme"], "light")
        self.assertEqual(_normalize_init({"theme": "blue", "billing_item": {}})["theme"], "dark")

    def test_invalid_theme_rejected(self):
        config = load_config(str(PACK))
        config["init"]["theme"] = "blue"
        with self.assertRaises(PackError):
            validate_config(config)

    def test_accepted_themes(self):
        for theme in ("light", "dark"):
            config = load_config(str(PACK))
            config["init"]["theme"] = theme
            validate_config(config)


class ThemeInjectTest(unittest.TestCase):
    PAGE = '<html lang="zh-CN"><head><title>配置</title></head><body>保存</body></html>'.encode()

    def test_dark_default_injected_for_zh_page(self):
        out = page_theme.inject(self.PAGE, pack_with(None)).decode()
        self.assertIn('<html lang="zh-CN" data-theme="dark">', out)
        self.assertIn('window.__THEME__="dark"', out)
        self.assertIn('html[data-theme="dark"]{color-scheme:dark}', out)
        self.assertIn("input,textarea,[contenteditable]:not([contenteditable=\"false\"])", out)
        self.assertIn("user-select:text!important", out)
        self.assertIn('addEventListener("keydown"', out)
        self.assertIn("setSelectionRange(0,el.value.length)", out)
        self.assertIn("</head>", out)

    def test_light_theme_injected(self):
        out = page_theme.inject(self.PAGE, pack_with("light")).decode()
        self.assertIn('<html lang="zh-CN" data-theme="light">', out)
        self.assertIn('window.__THEME__="light"', out)
        self.assertIn('html[data-theme="light"]{color-scheme:light}', out)

    def test_combines_with_i18n_injection(self):
        pack = pack_with("light")
        pack["init"]["language"] = "en"
        out = page_i18n.inject(page_theme.inject(self.PAGE, pack), pack).decode()
        self.assertIn('<html lang="en" data-i18n-pending data-theme="light">', out)
        self.assertIn('window.__THEME__="light"', out)
        self.assertIn("window.__I18N__=", out)


class ThemeStyleTest(unittest.TestCase):
    def test_styles_are_theme_attribute_driven(self):
        for path in sorted((ROOT / "skills").glob("*/assets/**/*.css")):
            text = path.read_text(encoding="utf-8")
            with self.subTest(style=str(path.relative_to(ROOT))):
                self.assertNotIn("prefers-color-scheme", text)
                self.assertNotRegex(text, r"color-scheme:\s*(?:dark|light dark)")

    def test_hardcoded_dark_pages_have_light_override(self):
        for rel in (
            "timus-app-data/assets/config/style.css",
            "timus-app-data/assets/directory.css",
            "analyze-business/assets/style.css",
        ):
            text = (ROOT / "skills" / rel).read_text(encoding="utf-8")
            self.assertIn(':root[data-theme="dark"]', text, rel)


if __name__ == "__main__":
    unittest.main()
