# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""UI copy i18n: config value, injection and dictionary consistency."""
from __future__ import annotations

import json
import re
import sys
import unittest

from support import requires_real_pack  # noqa: E402
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "skills" / "timus-app-data" / "scripts"
sys.path.insert(0, str(SCRIPTS))

import page_i18n  # noqa: E402
from pack_lib import default_pack_path, PackError, _normalize_init, load_config, validate_config  # noqa: E402

PACK = default_pack_path()


def pack_with(language: str | None) -> dict:
    config = load_config(str(PACK))
    if language is None:
        config["init"].pop("language", None)
    else:
        config["init"]["language"] = language
    return {"apps": config["metadata"]["apps"], "init": config["init"], "config": config}


class LanguageConfigTest(unittest.TestCase):
    def test_normalize_accepts_prefixes(self):
        self.assertEqual(page_i18n.normalize_lang("en"), "en")
        self.assertEqual(page_i18n.normalize_lang("en-US"), "en")
        self.assertEqual(page_i18n.normalize_lang("ZH_CN"), "zh")
        self.assertEqual(page_i18n.normalize_lang("fr"), "zh")
        self.assertEqual(page_i18n.normalize_lang(None), "zh")

    def test_default_language_is_zh(self):
        self.assertEqual(_normalize_init({"billing_item": {"id": "TJF-1", "name": "x"}})["language"], "zh")
        self.assertEqual(_normalize_init({"language": "EN", "billing_item": {}})["language"], "en")

    def test_invalid_language_rejected(self):
        config = load_config(str(PACK))
        config["init"]["language"] = "fr"
        with self.assertRaises(PackError):
            validate_config(config)


class InjectTest(unittest.TestCase):
    PAGE = b'<html lang="zh-CN"><head><title>Config</title></head><body>Save</body></html>'

    def test_zh_page_gets_en_zh_dictionary(self):
        out = page_i18n.inject(self.PAGE, pack_with("zh")).decode()
        self.assertIn('<html lang="zh-CN" data-i18n-pending', out)
        self.assertIn('window.__LANG__="zh"', out)
        self.assertIn("window.__I18N__=", out)
        self.assertIn("data-i18n-pending] body{visibility:hidden}", out)
        payload = json.loads(out.split("window.__I18N__=", 1)[1].split(";</script>", 1)[0])
        self.assertEqual(payload["text"]["Save"], "保存")
        self.assertEqual(payload["lang"], "zh")
        self.assertEqual(page_i18n.inject(self.PAGE, pack_with(None)), page_i18n.inject(self.PAGE, pack_with("zh")))

    def test_en_page_gets_zh_en_dictionary(self):
        out = page_i18n.inject(self.PAGE, pack_with("en")).decode()
        self.assertIn('<html lang="en" data-i18n-pending', out)
        self.assertIn('window.__LANG__="en"', out)
        payload = json.loads(out.split("window.__I18N__=", 1)[1].split(";</script>", 1)[0])
        self.assertEqual(payload["text"]["保存"], "Save")
        self.assertEqual(payload["lang"], "en")

    def test_metadata_labels_merged_for_en(self):
        payload = page_i18n.payload(pack_with("en"))
        self.assertEqual(payload["text"]["组织单元"].lower(), "organization unit")
        self.assertEqual(payload["text"]["负责人"], "Owner")
        self.assertEqual(payload["text"]["进行中"], "In progress")

    @requires_real_pack
    def test_option_values_ship_as_enums(self):
        # Enum values translate anywhere, so short status words reach board headers and lane titles.
        enums = page_i18n.enums(pack_with("en"))
        self.assertEqual(enums["对接中"], "Engaging")
        self.assertEqual(enums["待处理"], "Pending")
        self.assertEqual(enums["产品"], "Product")
        # Table names travel the same way: cascade column titles come from the pack's form labels.
        self.assertEqual(enums["模块结构"], "Module Structure")
        en_page = page_i18n.inject(self.PAGE, pack_with("en")).decode()
        injected = json.loads(en_page.split("window.__I18N_ENUMS__=", 1)[1].split(";</script>", 1)[0])
        self.assertEqual(injected["对接中"], "Engaging")
        zh_page = page_i18n.inject(self.PAGE, pack_with("zh")).decode()
        self.assertEqual(zh_page.split("window.__I18N_ENUMS__=", 1)[1].split(";</script>", 1)[0], "{}")


class DictionaryTest(unittest.TestCase):
    def test_en_zh_shape_and_direction(self):
        data = json.loads(page_i18n.DICT_PATH.read_text(encoding="utf-8"))
        self.assertEqual(data["lang"], "zh")
        self.assertIsInstance(data["text"], dict)
        self.assertTrue(data["text"])
        self.assertIsInstance(data["patterns"], list)
        for key, value in data["text"].items():
            self.assertTrue(key.strip(), "empty copy key")
            self.assertNotRegex(key, r"[\u4e00-\u9fff]", "source key must be English: " + key)
            self.assertRegex(value, r"[\u4e00-\u9fff]", "translation must be Chinese: " + key)
        for pattern, replacement in data["patterns"]:
            re.compile(pattern)
            self.assertRegex(replacement, r"[\u4e00-\u9fff]")

    def test_legacy_dictionary_keeps_reverse_direction(self):
        data = json.loads(page_i18n.LEGACY_DICT_PATH.read_text(encoding="utf-8"))
        self.assertEqual(data["lang"], "en")
        self.assertTrue(data["text"])
        for key, value in data["text"].items():
            self.assertRegex(key, r"[\u4e00-\u9fff]", "legacy key must be Chinese: " + key)
            self.assertNotRegex(value, r"[\u4e00-\u9fff]", "legacy translation must not contain Chinese: " + key)
        for pattern, replacement in data["patterns"]:
            re.compile(pattern)
            self.assertNotRegex(replacement, r"[\u4e00-\u9fff]")

    def test_script_is_plain_js(self):
        script = page_i18n.SCRIPT_PATH.read_text(encoding="utf-8")
        self.assertIn("window.__I18N__", script)
        self.assertNotIn("document.write", script)


if __name__ == "__main__":
    unittest.main()
