"""界面文案多语种：配置项、注入与字典一致性。"""
from __future__ import annotations

import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "skills" / "timus-app-data" / "scripts"
sys.path.insert(0, str(SCRIPTS))

import page_i18n  # noqa: E402
from pack_lib import PackError, _normalize_init, load_config, validate_config  # noqa: E402

PACK = ROOT / "skills" / "timus-app-data" / "references" / "timus-team.yaml"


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
    PAGE = '<html lang="zh-CN"><head><title>配置</title></head><body>保存</body></html>'.encode()

    def test_zh_page_untouched(self):
        self.assertEqual(page_i18n.inject(self.PAGE, pack_with("zh")), self.PAGE)
        self.assertEqual(page_i18n.inject(self.PAGE, pack_with(None)), self.PAGE)

    def test_en_page_gets_dictionary(self):
        out = page_i18n.inject(self.PAGE, pack_with("en")).decode()
        self.assertIn('<html lang="en" data-i18n-pending', out)
        self.assertIn("window.__LANG__=\"en\"", out)
        self.assertIn("window.__I18N__=", out)
        self.assertIn("data-i18n-pending] body{visibility:hidden}", out)
        payload = json.loads(out.split("window.__I18N__=", 1)[1].split(";</script>", 1)[0])
        self.assertEqual(payload["text"]["保存"], "Save")

    def test_metadata_labels_merged(self):
        payload = page_i18n.payload(pack_with("en"))
        self.assertEqual(payload["text"]["组织单元"].lower(), "organization unit")
        self.assertEqual(payload["text"]["S.负责人"], "Owner")
        self.assertEqual(payload["text"]["进行中"], "In progress")


class DictionaryTest(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(page_i18n.DICT_PATH.read_text(encoding="utf-8"))

    def test_shape(self):
        self.assertEqual(self.data["lang"], "en")
        self.assertIsInstance(self.data["text"], dict)
        self.assertTrue(self.data["text"])
        self.assertIsInstance(self.data["patterns"], list)

    def test_entries_are_chinese_keys_with_english_values(self):
        for key, value in self.data["text"].items():
            self.assertTrue(key.strip(), "空文案键")
            self.assertRegex(key, r"[\u4e00-\u9fff]")
            self.assertNotRegex(value, r"[\u4e00-\u9fff]", "译文不应含中文：" + key)

    def test_patterns_compile(self):
        for pattern, replacement in self.data["patterns"]:
            re.compile(pattern)
            self.assertNotRegex(replacement, r"[\u4e00-\u9fff]")

    def test_script_is_plain_js(self):
        script = page_i18n.SCRIPT_PATH.read_text(encoding="utf-8")
        self.assertIn("window.__I18N__", script)
        self.assertNotIn("document.write", script)


if __name__ == "__main__":
    unittest.main()
