"""Offline regression tests for project plans and progress."""
import json
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/timus-app-data/scripts"))
from project_pages import allowed, bootstrap, preview
from skill_files import load_builder
from prepare_progress import prepare, DEFAULT_APP
import timus_api

plan = load_builder("manage-project-plan")
KEYS, normalize, parse_input = plan.KEYS, plan.normalize, plan.parse_input


def record(pid, status="进行中"):
    return {"id": "rec-" + pid, "payloadFieldList": [
        {"name": "S.项目ID", "value": [{"text": pid}]},
        {"name": "S.项目", "value": [{"text": "</script>项目"}]},
        {"name": "S.状态", "value": [{"text": status}]},
        {"name": "S.交付单元ID", "value": [{"text": "TJF-" + pid}]},
        {"name": "S.交付单元", "value": {"type": 1, "value": [{"text": "TIMUS"}]}}]}


def plan_record(rid, pid, milestone, task, point, priority, day_start, day_end):
    return {"id": rid, "payloadFieldList": [
        {"name": "S.项目ID", "value": [{"text": pid, "type": "text"}]},
        {"name": "S.里程碑", "value": [{"text": milestone, "type": "text"}]},
        {"name": "S.任务", "value": [{"text": task, "type": "text"}]},
        {"name": "S.角色", "value": [{"text": "开发", "type": "text"}]},
        {"name": "S.估点", "value": point},
        {"name": "S.备注", "value": [{"text": str(priority), "type": "text"}]},
        {"name": "S.第几天开始", "value": day_start},
        {"name": "S.第几天结束", "value": day_end},
        {"name": "S.状态", "value": "未下发" if rid == "r1" else "已下发"},
    ]}


def fetch(team, table, query, fields):
    assert team == "SPMP"
    if table == "签约项目":
        if query == []:
            return [record("B", "已结束"), record("A"), record("B", "已结束")]
        assert query == [{"name": "S.状态", "value": "进行中"}]
        return [record("B"), record("A")]
    if table == "项目计划":
        return [plan_record("r2", "A", "M2", "T2", 2, 2, 2, 5),
                plan_record("r1", "A", "M1", "T1", 1, 1, 1, 3)]
    if table == "缺陷问题":
        return [{"id": "bug-1", "payloadFieldList": [
            {"name": "S.缺陷ID", "value": "TIS-001"},
            {"name": "S.任务ID", "value": "TSK-1"},
            {"name": "S.项目", "value": {"type": 1, "value": [{"text": "</script>项目"}]}},
            {"name": "S.问题级别", "value": [{"text": "S", "type": "text"}]},
            {"name": "S.缺陷", "value": [{"text": "缺陷一", "type": "text"}]},
            {"name": "S.描述", "value": [{"text": "缺陷描述一", "type": "text"}]},
            {"name": "S.状态", "value": "待启动"},
        ]}]
    assert table == "任务进度"
    return [record("A"), record("A"), record("B")]


class ProjectPageTests(unittest.TestCase):
    def test_plan_import(self):
        for separator in [",", "\t", "|"]:
            raw = separator.join("S." + key for key in KEYS) + "\n"
            if separator == "|":
                raw += "|".join(["---"] * len(KEYS)) + "\n"
            raw += separator.join(["M", "T", "R", "1.125", "1", "1", "2"])
            self.assertEqual(normalize(parse_input(raw))[0]["估点"], 1.13)
        valid = dict.fromkeys(KEYS, "1")
        for key, value in [("第几天开始", "0"), ("第几天结束", "0"), ("优先级", "1.5"), ("估点", "NaN")]:
            with self.assertRaises(ValueError):
                normalize([{**valid, key: value}])

    @patch("timus_api.fetch_all", side_effect=fetch)
    def test_project_selection(self, mock):
        _, data, counts, _ = prepare(DEFAULT_APP, "", prefetch=True)
        self.assertEqual(counts, {"A": 2, "B": 1})
        self.assertEqual(data["fields"]["task"]["role"], "sys.task.role")
        self.assertEqual(data["member_table"]["table_name"], "sys.member")
        self.assertEqual(data["member_table"]["fields"]["role"], "sys.member.role")
        self.assertEqual(data["member_table"]["fields"]["member"], "sys.member.member")
        self.assertTrue(all(p["unit_id"].startswith("TJF-") for p in data["projects"]))
        self.assertEqual(data["bug_table"]["table_name"], "sys.defect")
        self.assertEqual(data["bug_table"]["fields"]["task_id"], "sys.defect.task_id")
        self.assertEqual(data["bug_status"], ["待启动", "处理中", "已完成"])
        self.assertEqual(data["bugs"][0]["id"], "bug-1")
        self.assertEqual(data["bugs"][0]["code"], "TIS-001")
        self.assertEqual(data["bugs"][0]["task_id"], "TSK-1")
        self.assertEqual(data["bugs"][0]["status"], "待启动")
        self.assertEqual(data["bugs"][0]["desc"], "缺陷描述一")
        self.assertEqual(data["fields"]["task"]["id"], "sys.task.task_id")
        self.assertEqual(data["selected_project"], "A")
        self.assertEqual(len(data["prefill"]["rows"]), 2)
        _, data, _, _ = prepare(DEFAULT_APP, "B", prefetch=False)
        self.assertEqual(data["selected_project"], "B")
        self.assertNotIn("prefill", data)
        with self.assertRaises(ValueError):
            preview("plan", "unknown", {}, False)
        with self.assertRaises(ValueError):
            preview("plan", "B", {"project_id": "A"}, False)
        mock.side_effect = None
        mock.return_value = []
        with self.assertRaisesRegex(ValueError, "no signed projects"):
            preview("progress", "", {}, False)

    @patch("timus_api.fetch_all", side_effect=fetch)
    def test_plan_bootstrap(self, mock):
        team, payload = bootstrap("plan", "", {}, False)
        self.assertEqual(team, "SPMP")
        self.assertEqual([p["id"] for p in payload["projects"]], ["B", "A"])
        self.assertEqual([p["status"] for p in payload["projects"]], ["已结束", "进行中"])
        self.assertEqual(payload["projects"][0]["unit"], "TIMUS")
        self.assertEqual(payload["plansByProject"]["B"], [])
        self.assertEqual([row["id"] for row in payload["plansByProject"]["A"]], ["r1", "r2"])
        self.assertEqual(payload["plansByProject"]["A"][0]["任务"], "T1")
        self.assertEqual(payload["fields"]["plan"]["role"], "sys.plan.role")
        self.assertEqual(payload["fields"]["plan"]["priority"], "sys.plan.note")
        self.assertEqual(payload["fields"]["plan"]["status"], "sys.plan.status")
        self.assertEqual(payload["plansByProject"]["A"][0]["状态"], "未下发")
        self.assertEqual(payload["planStatusOptions"], ["未下发", "已下发"])

    @patch("timus_api._page", side_effect=[{"rows": [1], "pageToken": "pt"}, {"rows": [2]}])
    def test_cursor(self, page):
        self.assertEqual(timus_api.fetch_all("SPMP", "任务进度"), [1, 2])
        self.assertEqual(page.call_args.args[-2:], (2, "pt"))

    def test_incomplete_pages_are_not_cached(self):
        for data in [[{"total":2,"rows":[1]}, {"rows":[]}],
                     [{"pageToken":"x","rows":[1]}, {"pageToken":"x","rows":[2]}]]:
            with patch("timus_api._page", side_effect=data), self.assertRaises(RuntimeError):
                timus_api.fetch_all("SPMP", "组织成员")

    def test_write_scope(self):
        def check(kind, op, table, name="", value="x", app="SPMP"):
            data = {"appName": app, "tableName": table,
                    "record": {"id": "rec-1", "payloadFieldList": [{"name": name, "value": value}]}}
            return allowed(kind, "SPMP", op, data)
        self.assertFalse(check("plan", "edit", "sys.step", "sys.step.status", "已下发", "DEV"))
        self.assertTrue(check("plan", "edit", "sys.step", "sys.step.status", "已下发"))
        self.assertFalse(check("plan", "edit", "sys.step", "sys.step.none", "x"))
        self.assertFalse(check("plan", "edit", "sys.step", "sys.step.none", "x", "DEV"))
        self.assertTrue(check("plan", "add", "sys.plan", "sys.plan.note", [{"text": "2", "type": "text"}]))
        self.assertTrue(check("plan", "edit", "sys.plan", "sys.plan.note", [{"text": "2", "type": "text"}]))
        self.assertFalse(check("plan", "edit", "sys.plan", "sys.plan.priority", 2))
        self.assertTrue(check("plan", "add", "sys.plan", "sys.plan.status", [{"text": "", "type": "text"}]))
        self.assertTrue(check("plan", "edit", "sys.plan", "sys.plan.status", [{"text": "已下发", "type": "text"}]))
        self.assertTrue(check("plan", "delete", "sys.plan"))
        self.assertTrue(check("progress", "delete", "sys.plan"))
        self.assertTrue(check("progress", "delete", "sys.task"))
        self.assertFalse(check("plan", "delete", "sys.task"))
        self.assertFalse(check("progress", "delete", "sys.task", app="DEV"))
        self.assertFalse(check("progress", "edit", "sys.task", "sys.task.risk"))
        self.assertFalse(check("progress", "edit", "sys.task", "sys.task.created", None))
        self.assertTrue(check("progress", "edit", "sys.task", "sys.task.assignee", [{"id": "user"}]))
        self.assertTrue(check("progress", "page", "sys.member"))
        self.assertFalse(check("progress", "add", "sys.member", "sys.member.member", [{"id": "user"}]))
        self.assertFalse(check("progress", "edit", "sys.member", "sys.member.role", [{"text": "开发"}]))
        self.assertTrue(check("progress", "page", "sys.defect"))
        self.assertTrue(check("progress", "edit", "sys.defect", "sys.defect.status", "处理中"))
        self.assertFalse(check("progress", "edit", "sys.defect", "sys.defect.status", "已验收"))
        self.assertFalse(check("progress", "edit", "sys.defect", "sys.defect.bug", [{"text": "x"}]))
        self.assertFalse(check("progress", "add", "sys.defect", "sys.defect.status", "处理中"))
        self.assertTrue(check("progress", "add", "sys.task", "sys.task.role", [{"text": "开发", "type": "text"}]))
        self.assertTrue(check("progress", "edit", "sys.task", "sys.task.role", [{"text": "开发", "type": "text"}]))
        for table in ["sys.need", "sys.structure", "sys.module", "sys.subcontract"]:
            self.assertTrue(check("plan", "page", table))
            self.assertFalse(check("plan", "edit", table, "sys.need.description", [{"text": "x", "type": "text"}]))
            self.assertFalse(check("plan", "add", table, "sys.need.description", [{"text": "x", "type": "text"}]))

    @patch("timus_api.fetch_all", side_effect=fetch)
    def test_template_behaviour(self, mock):
        for kind in ["plan", "progress"]:
            page = preview(kind, "", {}, True)
            self.assertNotIn("</script>项目", page)
            self.assertNotIn("__API_JS__", page)
            script = page.split("<script>")[-1].split("</script>")[0]
            subprocess.run(["node", "--check", "-"], input=script, text=True, check=True)
            if kind == "plan":
                self.assertNotIn("planProject", page)
                self.assertNotIn("<footer", page)
                self.assertNotIn("保存并写入", page)
                self.assertIn('id="addMilestone"', page)
                self.assertIn("group-add", page)
                self.assertNotIn('id="delMask"', page)
                self.assertIn('id="planMenu"', page)
                self.assertIn('id="planToast"', page)
                self.assertIn('id="planSelAll"', page)
                self.assertNotIn("confirm(\"确认删除", page)
                self.assertIn("#rows{width:max-content;min-width:100%}", page)
                self.assertIn('id="fea-next"', page)
                self.assertIn('id="fea-back"', page)
                self.assertIn("import-dialog", page)
                self.assertIn("composeTask", page)
                script = script.rsplit("\ninit();", 1)[0]
            else:
                script = script.split("/* ---------- init ---------- */")[0]
            checks = Path(__file__).with_name("project_page_checks.js").read_text()
            subprocess.run(["node", "-"], input=checks.replace("// PAGE_SCRIPT", script),
                           text=True, check=True)


if __name__ == "__main__":
    unittest.main()
