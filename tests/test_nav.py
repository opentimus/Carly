# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Left page navigation: numbering, links, current-page marker and injection."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runtime"))

import page_nav  # noqa: E402
from router import registry  # noqa: E402

PAGE = b'<html lang="zh-CN"><head><title>T</title></head><body class="x"><h1>T</h1></body></html>'


class NavItemsTest(unittest.TestCase):
    def test_only_pages_are_numbered_in_route_order(self):
        routes, _ = registry()
        rows = page_nav.items(routes)
        pages = [(key, row) for key, row in routes.items() if "view" in row]
        self.assertEqual([row["key"] for row in rows], [key for key, _ in pages])
        self.assertEqual([row["index"] for row in rows], list(range(1, len(rows) + 1)))
        self.assertNotIn("notify", {row["key"] for row in rows})
        self.assertNotIn("data", {row["key"] for row in rows})

    def test_number_is_stable_and_padded(self):
        routes, _ = registry()
        rows = page_nav.items(routes)
        self.assertTrue(all(row["index"] < 100 for row in rows))
        html = page_nav.nav_html(routes)
        self.assertIn('>%02d<' % rows[0]["index"], html)
        self.assertIn('href="/go?route=%s"' % rows[0]["key"], html)


class InjectTest(unittest.TestCase):
    def test_nav_is_injected_into_body_once(self):
        routes, _ = registry()
        html = page_nav.inject(PAGE, routes, "organization").decode()
        body = html.split("<body", 1)[1].split(">", 1)[0]
        self.assertIn('data-carly-nav="1"', body)
        self.assertIn('class="x"', body)
        self.assertEqual(html.count('class="carly-nav"'), 1)
        self.assertIn('<nav class="carly-nav"', html)
        self.assertIn('aria-label="页面导航"', html)
        self.assertIn('href="/go?route=org"', html)
        self.assertIn('data-route="org"', html)
        org = html.split('href="/go?route=org"', 1)[1].split("</a>", 1)[0]
        self.assertIn('aria-current="page"', org)

    def test_current_page_is_marked_by_view(self):
        routes, _ = registry()
        html = page_nav.inject(PAGE, routes, "progress").decode()
        self.assertIn('href="/go?route=task"', html)
        task = html.split('href="/go?route=task"', 1)[1].split("</a>", 1)[0]
        self.assertIn('aria-current="page"', task)
        other = html.split('href="/go?route=org"', 1)[1].split("</a>", 1)[0]
        self.assertNotIn('aria-current="page"', other)

    def test_page_without_body_still_gets_nav(self):
        html = page_nav.inject(b"<div>x</div>", registry()[0]).decode()
        self.assertTrue(html.startswith("<style>"))
        self.assertIn('class="carly-nav"', html)

    def test_escaping(self):
        routes = {"a": {"view": "v", "title": 'A"<b>', "skill": "s"}}
        html = page_nav.nav_html(routes, "v")
        self.assertIn("A&quot;&lt;b&gt;", html)
        self.assertNotIn('title="A"<b>"', html)


    def test_language_switch_uses_english_titles(self):
        routes, _ = registry()
        html = page_nav.nav_html(routes, "organization", "en")
        self.assertIn("Organization", html)
        self.assertIn('aria-label="Page navigation"', html)
        self.assertNotIn("组织管理", html)
        self.assertIn("组织管理", page_nav.nav_html(routes, "organization", "zh"))


class ResolveTest(unittest.TestCase):
    def test_english_and_chinese_entries_both_resolve(self):
        from router import resolve
        self.assertEqual(resolve("org"), "org")
        self.assertEqual(resolve("Organization"), "org")
        self.assertEqual(resolve("open task page"), "task")
        self.assertEqual(resolve("打开任务管理"), "task")
        self.assertEqual(resolve("Global Config"), "config")
        self.assertEqual(resolve("待办看板"), "todo")


class ScriptTest(unittest.TestCase):
    def test_script_is_plain_js(self):
        self.assertIn("localStorage", page_nav.SCRIPT)
        self.assertIn("data-pin", page_nav.SCRIPT)
        self.assertNotIn("document.write", page_nav.SCRIPT)
        self.assertEqual(page_nav.SCRIPT.count("<script>"), 1)
        self.assertEqual(page_nav.SCRIPT.count("</script>"), 1)


if __name__ == "__main__":
    unittest.main()
