# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Regression tests: python3 -m unittest discover -s tests -v"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

from support import requires_real_pack  # noqa: E402
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "skills" / "timus-app-data" / "scripts"
PAGE = SCRIPTS / "build_page.py"
APP = "03.SPMP.TIMUS"
TABLE = "sys.todo"
BARRY_ID = "on_9586d8c62af05dd143b0b1719fce0b35"
sys.path.insert(0, str(SCRIPTS))

import point_util  # noqa: E402
from pack_lib import (  # noqa: E402
    PackError, billing_item, default_pack_path, dump_config, is_placeholder, load_config, load_pack,
    parse_config_text, write_config,
)

PACK = default_pack_path()


def run(script: str, *args: str, stdin: str = "") -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(SCRIPTS / script), *args],
                          input=stdin, capture_output=True, text=True)


class PackTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.pack = Path(self.temp.name) / "pack.yaml"
        shutil.copyfile(PACK, self.pack)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def test_requires_team_code(self) -> None:
        self.assertEqual(load_pack(str(self.pack))["apps"][APP]["team_code"], "SPMP")
        text = self.pack.read_text(encoding="utf-8").replace('team_code: "SPMP"\n', "")
        self.pack.write_text(text, encoding="utf-8")
        with self.assertRaises(PackError):
            load_pack(str(self.pack))

    @requires_real_pack
    def test_roles_members_options(self) -> None:
        pack = load_pack(str(self.pack))["apps"][APP]
        self.assertEqual(pack["roles"][TABLE]["task"], "sys.todo.task")
        self.assertEqual(pack["members"]["Barry"], BARRY_ID)
        self.assertEqual(pack["options"]["sys.member.type"], ["试用期", "正式", "外包"])

    @requires_real_pack
    def test_table_metadata(self) -> None:
        app = load_pack(str(self.pack))["apps"][APP]
        self.assertEqual(len(app["tables"]), 18)
        self.assertEqual(sum(map(len, app["tables"].values())), 136)
        self.assertEqual(app["table_ids"]["sys.plan"], "tbl8r7W4DSqPtYxB")
        self.assertEqual(app["field_types"]["sys.plan"]["sys.plan.status"], "SingleSelect")
        self.assertEqual(app["field_types"]["sys.domain"]["sys.domain.project"], "Text")
        self.assertEqual(app["field_types"]["sys.need"]["sys.need.project"], "Lookup")

    @requires_real_pack
    def test_missing_field_type(self) -> None:
        raw = self.pack.read_text(encoding="utf-8")
        needle = '            sys.plan.status:\n              source: "S.状态"\n              type: "SingleSelect"\n'
        self.assertIn(needle, raw)
        text = raw.replace(needle, '            sys.plan.status:\n              source: "S.状态"\n', 1)
        self.pack.write_text(text, encoding="utf-8")
        with self.assertRaisesRegex(PackError, "missing type"):
            load_pack(str(self.pack))

    @requires_real_pack
    def test_role_field_must_exist(self) -> None:
        text = self.pack.read_text(encoding="utf-8").replace('task: "sys.todo.task"', 'task: "sys.todo.missing"', 1)
        self.pack.write_text(text, encoding="utf-8")
        with self.assertRaises(PackError):
            load_pack(str(self.pack))

    def test_placeholder(self) -> None:
        self.assertTrue(is_placeholder("TODO_APP"))
        self.assertTrue(is_placeholder("tblDemoTask"))
        self.assertFalse(is_placeholder("S.待办"))

    @requires_real_pack
    def test_init_billing_item(self) -> None:
        pack = load_pack(str(self.pack))
        self.assertEqual(pack["init"]["billing_item"], {"id": "TJF-400", "name": "产品开发-开发服务"})
        self.assertEqual(billing_item(pack), {"id": "TJF-400", "name": "产品开发-开发服务"})
        self.assertEqual(pack["meta"]["chatbot"], "OTER")
        config = load_config(str(self.pack))
        config["init"]["billing_item"]["id"] = ""
        with self.assertRaisesRegex(PackError, "billing_item"):
            write_config(str(self.pack), config)

    @requires_real_pack
    def test_config_round_trip_keeps_header(self) -> None:
        config = load_config(str(self.pack))
        text = dump_config(config)
        self.assertEqual(parse_config_text(text), config)
        self.assertTrue(text.startswith("# System field keys"))
        write_config(str(self.pack), config)
        self.assertEqual(load_config(str(self.pack)), config)
        self.assertTrue(self.pack.read_text(encoding="utf-8").startswith("# System field keys"))

    def test_i18n_round_trip_and_validation(self) -> None:
        config = load_config(str(self.pack))
        app = config["metadata"]["apps"][APP]
        app["i18n"] = {"sys.todo": {"sys.todo.task": {"en": "To-do", "ja": "やること", "ko": ""}}}
        text = dump_config(config)
        self.assertNotIn('ko: ""', text)
        parsed = parse_config_text(text)
        self.assertEqual(parsed["metadata"]["apps"][APP]["i18n"], {"sys.todo": {"sys.todo.task": {"en": "To-do", "ja": "やること"}}})
        write_config(str(self.pack), config)
        self.assertEqual(load_config(str(self.pack))["metadata"]["apps"][APP]["i18n"]["sys.todo"]["sys.todo.task"]["ja"], "やること")
        form = load_config(str(self.pack))
        form["metadata"]["apps"][APP]["i18n"]["sys.todo"]["表单"] = {"en": "To-do Form"}
        write_config(str(self.pack), form)
        self.assertEqual(load_config(str(self.pack))["metadata"]["apps"][APP]["i18n"]["sys.todo"]["表单"]["en"], "To-do Form")
        bad = load_config(str(self.pack))
        bad["metadata"]["apps"][APP]["i18n"] = {"sys.todo": {"sys.todo.nope": {"en": "x"}}}
        with self.assertRaisesRegex(PackError, "i18n"):
            write_config(str(self.pack), bad)
        bad["metadata"]["apps"][APP]["i18n"] = {"sys.todo": {"sys.todo.task": {"fr": "x"}}}
        with self.assertRaisesRegex(PackError, "language"):
            write_config(str(self.pack), bad)
        bad["metadata"]["apps"][APP]["i18n"] = {"sys.nope": {"sys.todo.task": {"en": "x"}}}
        with self.assertRaisesRegex(PackError, "i18n"):
            write_config(str(self.pack), bad)

    @requires_real_pack
    def test_option_i18n_round_trip_and_validation(self) -> None:
        config = load_config(str(self.pack))
        app = config["metadata"]["apps"][APP]
        app["option_i18n"] = {"sys.member.type": {"试用期": {"en": "Probation", "ja": "試用期間", "ko": ""}}}
        text = dump_config(config)
        self.assertNotIn('ko: ""', text)
        parsed = parse_config_text(text)
        self.assertEqual(parsed["metadata"]["apps"][APP]["option_i18n"],
                         {"sys.member.type": {"试用期": {"en": "Probation", "ja": "試用期間"}}})
        write_config(str(self.pack), config)
        saved = load_config(str(self.pack))
        self.assertEqual(saved["metadata"]["apps"][APP]["option_i18n"]["sys.member.type"]["试用期"]["ja"], "試用期間")
        bad = load_config(str(self.pack))
        bad["metadata"]["apps"][APP]["option_i18n"] = {"sys.member.type": {"不存在": {"en": "x"}}}
        with self.assertRaisesRegex(PackError, "option_i18n"):
            write_config(str(self.pack), bad)
        bad["metadata"]["apps"][APP]["option_i18n"] = {"sys.member.nope": {"试用期": {"en": "x"}}}
        with self.assertRaisesRegex(PackError, "option_i18n"):
            write_config(str(self.pack), bad)
        bad["metadata"]["apps"][APP]["option_i18n"] = {"sys.member.type": {"试用期": {"fr": "x"}}}
        with self.assertRaisesRegex(PackError, "language"):
            write_config(str(self.pack), bad)

    def test_init_required(self) -> None:
        text = self.pack.read_text(encoding="utf-8")
        self.pack.write_text(text.split("\ninit:", 1)[0] + "\n", encoding="utf-8")
        with self.assertRaisesRegex(PackError, "init"):
            load_pack(str(self.pack))


@requires_real_pack
class PageTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.dir = Path(self.temp.name)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def _page(self, command: str, *args: str) -> tuple[dict, str]:
        out = self.dir / "{}.html".format(command)
        proc = run("build_page.py", command, "--output", str(out), *args)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        page = out.read_text(encoding="utf-8")
        self.assertIn("async function apiPost(", page)
        self.assertNotIn("__API_JS__", page)
        return json.loads(proc.stdout), page

    def test_board(self) -> None:
        result, page = self._page("board")
        self.assertEqual(Path(result["output"]).name, "board.html")
        for token in ("sys.todo.status", "已验收", "sys.org", "sys.member", "timus-cred.js"):
            self.assertIn(token, page)
        data = json.loads(page.split("const DATA = ", 1)[1].split(";\n", 1)[0])
        self.assertEqual(data["board"]["statuses"], ["待处理", "进行中", "已完成", "已验收"])
        # Labels for the English UI come from the pack's option_i18n, not from the raw option value.
        self.assertEqual(data["board"]["status_i18n"]["待处理"]["en"], "Pending")
        self.assertEqual(data["board"]["unit_table"]["fields"]["unit_id"], "sys.org.unit_id")

    def test_master(self) -> None:
        _, page = self._page("master")
        data = json.loads(page.split("const DATA = ", 1)[1].split(";\n", 1)[0])
        self.assertEqual(data["master"]["types"], ["试用期", "正式", "外包"])
        self.assertEqual(data["master"]["unit"]["fields"]["unit"], "sys.org.unit")
        self.assertEqual(data["master"]["member"]["fields"]["unit_id"], "sys.member.unit_id")

    def test_channel(self):
        from build_page import customer_writes
        _, page = self._page("channel")
        cards = json.loads(page.split("const DATA = ", 1)[1].split(";\n", 1)[0])["cards"]
        self.assertTrue(cards["channelPage"])
        self.assertEqual(set(customer_writes(cards)), {
            (table, op) for table in ("sys.channel", "sys.customer") for op in ("add", "edit")
        })

    def test_customer(self) -> None:
        from build_page import customer_writes
        _, page = self._page("customer")
        cards = json.loads(page.split("const DATA = ", 1)[1].split(";\n", 1)[0])["cards"]
        self.assertEqual(cards["app_name"], "SPMP")
        self.assertEqual([cards[key]["table"] for key in ("channel", "customer", "project", "unit")],
                         ["sys.channel", "sys.customer", "sys.project", "sys.org"])
        self.assertEqual(cards["statuses"]["customer"], ["正常", "公海", "对接中"])
        pack = load_pack(str(PACK))["apps"][APP]
        self.assertEqual(cards["statuses"]["project"], pack["options"]["sys.project.status"])
        self.assertEqual(cards["defaults"]["project_status"], cards["statuses"]["project"][0])
        writes = customer_writes(cards)
        self.assertEqual(writes["sys.project", "add"], {"sys.project.customer_id", "sys.project.project", "sys.project.unit_id", "sys.project.status", "sys.project.note"})
        self.assertNotIn("sys.project.customer_id", writes["sys.project", "edit"])
        self.assertNotIn("sys.customer.channel", writes["sys.customer", "edit"])
        self.assertNotIn(("sys.channel", "edit"), writes)
        self.assertNotIn(("sys.channel", "add"), writes)
        self.assertNotIn(("sys.org", "add"), writes)

    def test_defect(self) -> None:
        _, page = self._page("defect")
        data = json.loads(page.split("const DATA = ", 1)[1].split(";\n", 1)[0])
        self.assertEqual(data["defect"]["table_name"], "sys.defect")
        self.assertEqual(data["defect"]["statuses"], ["待启动", "处理中", "已完成", "已验收"])
        self.assertEqual(data["defect"]["levels"], ["S", "A", "B+", "B", "C"])
        self.assertEqual(data["task"]["table_name"], "sys.task")
        self.assertEqual(data["task"]["fields"]["task"], "sys.task.task")
        script = page.split("<script>")[-1].split("</script>", 1)[0]
        checks = Path(__file__).with_name("defect_board_checks.js").read_text(encoding="utf-8")
        subprocess.run(["node", "-"], input=checks.replace("// BOARD_SCRIPT", script.rsplit("init();", 1)[0]),
                       text=True, check=True)

    def test_creator_render(self):
        _, page = self._page("board")
        for token in ("＋ Add todo", "paste multiple lines to split", "function submitDrafts", "#creator", "quickCreate"):
            self.assertIn(token, page)
        self.assertNotIn('id="openCreate"', page)
        self.assertNotIn("__CREATE_", page)
        self.assertNotIn("minutesTab", page)
        self.assertNotIn("manualTab", page)



@requires_real_pack
class PrepTaskTests(unittest.TestCase):
    def _run(self, payload: dict) -> subprocess.CompletedProcess[str]:
        return run("prep_task.py", "--input", "-", stdin=json.dumps(payload, ensure_ascii=False))

    def test_unit_and_members_injected(self) -> None:
        proc = self._run({"unit": "TIMUS", "units": ["TIMUS"],
                          "members": {"甲": "on_platform"}, "items": [{"task": "检查字幕", "assignee": "甲"}]})
        self.assertEqual(proc.returncode, 0, proc.stderr)
        field = {item["name"]: item["value"] for item in json.loads(proc.stdout)["payloads"][0]}
        self.assertEqual(field["S.组织单元"][0]["text"], "TIMUS")
        self.assertEqual(field["S.负责人"][0]["id"], "on_platform")

    def test_platform_members_replace_local_directory(self) -> None:
        for members in ({}, {"甲": "on_platform"}):
            proc = self._run({"unit": "TIMUS", "members": members,
                              "items": [{"task": "检查字幕", "assignee": BARRY_ID}]})
            self.assertEqual(proc.returncode, 2)
            self.assertIn("is not a member of that organization unit", proc.stderr)

    def test_invalid_item_keeps_valid_tasks(self) -> None:
        proc = self._run({"unit": "TIMUS", "items": [None, {"task": "检查字幕", "assignee": BARRY_ID}]})
        self.assertEqual(proc.returncode, 0, proc.stderr)
        result = json.loads(proc.stdout)
        self.assertEqual(len(result["payloads"]), 1)
        self.assertEqual(result["failed"], ["todo #1 must be an object"])

    def test_unknown_unit_exits_2(self) -> None:
        proc = self._run({"unit": "不存在", "units": ["TIMUS"],
                          "items": [{"task": "检查字幕", "assignee": BARRY_ID}]})
        self.assertEqual(proc.returncode, 2)
        self.assertIn("organization unit", proc.stderr)

    def test_missing_unit_exits_2(self) -> None:
        proc = self._run({"items": [{"task": "检查字幕", "assignee": BARRY_ID}]})
        self.assertEqual(proc.returncode, 2)
        self.assertIn("has no organization unit", proc.stderr)


class UtilTests(unittest.TestCase):
    def test_point_normalize(self) -> None:
        self.assertEqual(point_util.normalize("6.567")["text"], "6.57")

    def test_point_rejects_non_numeric(self) -> None:
        with self.assertRaises(point_util.PointError):
            point_util.normalize("abc")

    def test_date_batch(self) -> None:
        proc = run("date_util.py", "batch", "--start-date", "2026-01-01", "--task", "甲|1|2")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        item = json.loads(proc.stdout)["items"][0]
        self.assertEqual((item["start_date"], item["end_date"]), ("2026-01-01", "2026-01-02"))

    @requires_real_pack
    def test_resolve(self) -> None:
        proc = run("data_tool.py", "resolve", "table", "--app", APP, "--table", "组织单元")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(json.loads(proc.stdout)["fields"], ["S.组织单元ID", "S.组织单元", "S.负责人", "S.备注"])


class BuildHtmlTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.dir = Path(self.temp.name)
        self.payload = self.dir / "p.json"
        self.payload.write_text(json.dumps({"title": "</script><b>标题</b>", "rows": [{"a": 1}]},
                                           ensure_ascii=False), encoding="utf-8")

    def tearDown(self) -> None:
        self.temp.cleanup()

    def test_escapes_and_writes(self) -> None:
        out = self.dir / "page.html"
        proc = run("build_html.py", "--payload", str(self.payload), "--output", str(out))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        text = out.read_text(encoding="utf-8")
        self.assertIn("<\\/script", text)
        self.assertNotIn("__DATA_JSON__", text)

    def test_rejects_outside_output(self) -> None:
        proc = run("build_html.py", "--payload", str(self.payload),
                   "--output", "/etc/timus_review.html")
        self.assertEqual(proc.returncode, 2)
        self.assertIn("output path", proc.stderr)


if __name__ == "__main__":
    unittest.main()
