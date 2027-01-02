# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""SQLite backend, relations/formulas metadata and xlsx import tests."""
from __future__ import annotations

import json
import os
import sqlite3
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "skills" / "timus-app-data" / "scripts"
sys.path.insert(0, str(SCRIPTS))
sys.path.insert(0, str(ROOT / "runtime"))

from support import requires, requires_capability, requires_real_pack  # noqa: E402

import data_backend  # noqa: E402
import import_sqlite  # noqa: E402
from pack_lib import (  # noqa: E402
    PackError, default_pack_path, dump_config, load_config, parse_config_text, validate_config,
)

PACK = default_pack_path()

APP = "03.SPMP.TIMUS"

# A queued revision only exists when a remote is configured: in local-only mode the
# backend writes the row and queues nothing, so the queue assertions below would read
# an empty list on a machine with no settings file or connector install.
REMOTE_ENV = {"API_BASE_URL": "https://example.invalid", "CLIENT_TOKEN": "test-token"}


def make_xlsx(path: Path, sheets: list[tuple[str, list[list[str]]]]) -> None:
    """Write a minimal xlsx workbook with inline strings."""
    def cell_ref(index: int, row: int) -> str:
        letters = ""
        n = index + 1
        while n:
            n, rem = divmod(n - 1, 26)
            letters = chr(ord("A") + rem) + letters
        return letters + str(row)

    sheet_xml = []
    for _, rows in sheets:
        body = []
        for r, row in enumerate(rows, 1):
            cells = "".join(
                '<c r="{}" t="inlineStr"><is><t>{}</t></is></c>'.format(cell_ref(c, r), value)
                if value != "" else '<c r="{}"/>'.format(cell_ref(c, r))
                for c, value in enumerate(row))
            body.append('<row r="{}">{}</row>'.format(r, cells))
        sheet_xml.append(
            '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            '<sheetData>' + "".join(body) + '</sheetData></worksheet>')
    workbook_sheets = "".join(
        '<sheet name="{}" sheetId="{}" r:id="rId{}"/>'.format(name, i + 1, i + 1)
        for i, (name, _) in enumerate(sheets))
    workbook = ('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                '<sheets>' + workbook_sheets + '</sheets></workbook>')
    rels = ('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join('<Relationship Id="rId{}" Target="worksheets/sheet{}.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"/>'.format(i + 1, i + 1)
                      for i in range(len(sheets)))
            + '</Relationships>')
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("xl/workbook.xml", workbook)
        archive.writestr("xl/_rels/workbook.xml.rels", rels)
        for i, xml in enumerate(sheet_xml):
            archive.writestr("xl/worksheets/sheet{}.xml".format(i + 1), xml)


class DataSourceConfigTests(unittest.TestCase):
    @requires_real_pack
    def test_default_and_validation(self):
        config = load_config(str(PACK))
        sync = config["init"]["sync"]
        # The shipped pack is configured; defaults apply only when init.sync is absent.
        self.assertFalse(data_backend.sync_settings({})["enabled"])
        self.assertEqual(sync["pull_interval"], "30")
        self.assertEqual(sync["local_prefix"], "L-")
        self.assertIn("sys.due.amount", config["metadata"]["apps"][APP]["formulas"])
        self.assertIn("sys.customer.channel", config["metadata"]["apps"][APP]["relations"])
        text = dump_config(config)
        self.assertEqual(parse_config_text(text), config)
        bad = json.loads(json.dumps(config))
        bad["init"]["sync"]["pull_interval"] = "2"
        with self.assertRaisesRegex(PackError, "pull_interval"):
            validate_config(bad)
        bad = json.loads(json.dumps(config))
        bad["metadata"]["apps"][APP]["relations"]["sys.customer.channel"]["table"] = "sys.nope"
        with self.assertRaisesRegex(PackError, "relations"):
            validate_config(bad)
        bad = json.loads(json.dumps(config))
        bad["metadata"]["apps"][APP]["formulas"]["sys.due.nope"] = "1"
        with self.assertRaisesRegex(PackError, "formulas"):
            validate_config(bad)

    def test_sqlite_path_override(self):
        config = load_config(str(PACK))
        with patch.dict(os.environ, TIMUS_SQLITE_PATH="/tmp/custom.sqlite"):
            self.assertEqual(str(data_backend.sqlite_path(config)), "/tmp/custom.sqlite")
        self.assertEqual(data_backend.sync_settings({"init": {"data_source": "timus-runtime"}})["enabled"], True)
        self.assertEqual(data_backend.sync_settings({"init": {"sync": {"enabled": "false"}}})["enabled"], False)


class SqliteBackendTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db = Path(self.temp.name) / "test.sqlite"
        self.config = load_config(str(PACK))
        self.config["init"]["sqlite_path"] = str(self.db)
        # Auto serials below assert the remote number segment, so local numbering must stay off.
        self.config["init"]["sync"]["enabled"] = "false"
        self.backend = data_backend.sqlite_backend(self.config, self.db)
        self.backend.replace_table("SPMP", "sys.channel", [
            {"sys.channel.channel_id": "TQD-001", "sys.channel.channel": "Emoo"},
            {"sys.channel.channel_id": "TQD-002", "sys.channel.channel": "AIO"},
        ])
        self.backend.replace_table("SPMP", "sys.org", [
            {"sys.org.unit_id": "TJF-001", "sys.org.unit": "TIMUS"},
        ])
        self.backend.replace_table("SPMP", "sys.pricing", [
            {"sys.pricing.price_id": "TDJ-001", "sys.pricing.item_id": "TJF-400",
             "sys.pricing.item": "产品开发-开发服务", "sys.pricing.project_id": "TPJ-053",
             "sys.pricing.unit": "项目管理", "sys.pricing.price": 420},
        ])
        self.backend.replace_table("SPMP", "sys.project", [
            {"sys.project.project_id": "TPJ-053", "sys.project.project": "珠宝放心买-V1",
             "sys.project.status": "进行中", "sys.project.unit_id": "TJF-001"},
        ])

    def tearDown(self):
        self.temp.cleanup()

    def request(self, op, table, record=None, query=""):
        return data_backend.sqlite_request(self.config, op, {
            "appName": "SPMP", "tableName": table, "record": record or {},
        }, query)

    @requires_real_pack
    def test_crud_filter_sort_pagination(self):
        added = self.request("add", "sys.customer", {"payloadFieldList": [
            {"name": "sys.customer.customer_id", "value": "TCLI-001"},
            {"name": "sys.customer.customer", "value": "Alpha"},
            {"name": "sys.customer.channel_id", "value": "TQD-001"},
            {"name": "sys.customer.status", "value": "正常"},
        ]})
        rid = added["data"]["id"]
        self.request("add", "sys.customer", {"payloadFieldList": [
            {"name": "sys.customer.customer_id", "value": "TCLI-002"},
            {"name": "sys.customer.customer", "value": "Beta"},
            {"name": "sys.customer.status", "value": "公海"},
        ]})
        page = self.request("page", "sys.customer", {"payloadFieldList": [
            {"name": "sys.customer.customer"},
            {"name": "sys.customer.channel"},
        ], "queryFieldList": [{"name": "sys.customer.status", "operator": "eq", "value": "正常"}],
            "sortFieldList": [{"name": "sys.customer.customer", "ascend": True}]}, query="pageNum=1&pageSize=10")
        self.assertEqual(page["data"]["total"], 1)
        row = page["data"]["rows"][0]
        values = {item["name"]: item["value"] for item in row["payloadFieldList"]}
        self.assertEqual(values["sys.customer.customer"], "Alpha")
        self.assertEqual(values["sys.customer.channel"][0]["text"], "Emoo")
        all_rows = self.request("page", "sys.customer", {"payloadFieldList": [
            {"name": "sys.customer.customer"}],
            "sortFieldList": [{"name": "sys.customer.customer", "ascend": False}]},
            query="pageNum=1&pageSize=1")
        self.assertEqual(all_rows["data"]["total"], 2)
        self.assertEqual(len(all_rows["data"]["rows"]), 1)
        self.assertEqual(all_rows["data"]["rows"][0]["payloadFieldList"][0]["value"], "Beta")
        # edit merges only provided fields
        self.request("edit", "sys.customer", {"id": rid, "payloadFieldList": [
            {"name": "sys.customer.note", "value": "updated"}]})
        info = self.request("info", "sys.customer", {"id": rid})
        values = {item["name"]: item["value"] for item in info["data"]["payloadFieldList"]}
        self.assertEqual(values["sys.customer.customer"], "Alpha")
        self.assertEqual(values["sys.customer.note"], "updated")
        # delete and missing record errors
        self.request("delete", "sys.customer", {"id": rid})
        with self.assertRaises(data_backend.BackendError):
            self.request("info", "sys.customer", {"id": rid})
        with self.assertRaises(data_backend.BackendError):
            self.request("add", "sys.customer", {"payloadFieldList": [{"name": "sys.customer.nope", "value": "x"}]})

    @requires_real_pack
    def test_auto_serial_lookup_formula(self):
        org = self.request("add", "sys.org", {"payloadFieldList": [
            {"name": "sys.org.unit", "value": [{"text": "RUNTIME", "type": "text"}]}]})
        self.assertTrue(org["data"]["id"])
        rows = self.backend.page("SPMP", "sys.org", {"payloadFieldList": [
            {"name": "sys.org.unit_id"}, {"name": "sys.org.unit"}]}, 1, 10)["data"]["rows"]
        ids = [next(f["value"] for f in r["payloadFieldList"] if f["name"] == "sys.org.unit_id") for r in rows]
        # A locally created row carries its own local id as the business key until the platform assigns one.
        self.assertIn(org["data"]["localId"], ids)
        self.assertTrue(org["data"]["localId"].startswith("L-"))
        due = self.request("add", "sys.due", {"payloadFieldList": [
            {"name": "sys.due.pricing_id", "value": "TDJ-001"},
            {"name": "sys.due.qty", "value": 6},
            {"name": "sys.due.kind", "value": "应收"},
        ]})
        self.assertTrue(due["data"]["id"])
        rows = self.backend.page("SPMP", "sys.due", {"payloadFieldList": [
            {"name": "sys.due.price"}, {"name": "sys.due.amount"},
            {"name": "sys.due.item"}, {"name": "sys.due.project"}]}, 1, 10)["data"]["rows"]
        values = {item["name"]: item["value"] for item in rows[0]["payloadFieldList"]}
        self.assertEqual(values["sys.due.amount"], {"type": "number", "value": [{"text": "2520"}]})
        self.assertEqual(values["sys.due.item"][0]["text"], "产品开发-开发服务")
        self.assertEqual(values["sys.due.project"][0]["text"], "珠宝放心买-V1")
        # Lookup chain through task -> project and risk formula on dates
        import datetime
        today = datetime.date.today()
        self.backend.replace_table("SPMP", "sys.task", [
            {"sys.task.task_id": "TSK-1", "sys.task.project_id": "TPJ-053", "sys.task.unit_id": "TJF-001",
             "sys.task.status": "开发",
             "sys.task.end": (today + datetime.timedelta(days=1)).isoformat() + " 08:00:00"},
            {"sys.task.task_id": "TSK-2", "sys.task.project_id": "TPJ-053", "sys.task.unit_id": "TJF-001",
             "sys.task.status": "开发",
             "sys.task.end": (today - datetime.timedelta(days=1)).isoformat() + " 00:00:00",
             "sys.task.task": "旧任务"},
        ])
        rows = self.backend.page("SPMP", "sys.task", {"payloadFieldList": [
            {"name": "sys.task.task_id"}, {"name": "sys.task.project"}, {"name": "sys.task.customer"},
            {"name": "sys.task.unit"}, {"name": "sys.task.risk"}],
            "queryFieldList": [{"name": "sys.task.task_id", "operator": "eq", "value": "TSK-1"}]}, 1, 10)["data"]["rows"]
        values = {item["name"]: item["value"] for item in rows[0]["payloadFieldList"]}
        self.assertEqual(values["sys.task.project"][0]["text"], "珠宝放心买-V1")
        self.assertEqual(values["sys.task.unit"][0]["text"], "TIMUS")
        self.assertEqual(values["sys.task.risk"]["value"][0]["text"], "中风险")
        old = self.backend.page("SPMP", "sys.task", {"payloadFieldList": [
            {"name": "sys.task.task_id"}, {"name": "sys.task.risk"}],
            "queryFieldList": [{"name": "sys.task.task_id", "operator": "eq", "value": "TSK-2"}]}, 1, 10)["data"]["rows"]
        self.assertEqual(old[0]["payloadFieldList"][1]["value"]["value"][0]["text"], "高风险")

    def test_formula_evaluator(self):
        import datetime
        today = datetime.date.today()
        tomorrow = (today + datetime.timedelta(days=1)).isoformat() + " 08:00:00"
        values = {"a": tomorrow, "n": 3, "s": "已完成"}
        resolve = values.get
        self.assertTrue(data_backend.evaluate_formula("a >= TODAY()", resolve))
        self.assertFalse(data_backend.evaluate_formula("a < TODAY()", resolve))
        self.assertEqual(data_backend.evaluate_formula('IFS(n > 2, "big", TRUE, "small")', resolve), "big")
        self.assertEqual(data_backend.evaluate_formula("n * 2 + 1", resolve), 7.0)
        self.assertEqual(data_backend.evaluate_formula("AND(n > 1, s = \"已完成\")", resolve), True)
        self.assertEqual(data_backend.evaluate_formula("TODAY() + 2", resolve),
                         today + datetime.timedelta(days=2))

    @requires_real_pack
    def test_database_readonly_browser(self):
        overview = data_backend.database_overview(self.config, self.db)
        self.assertTrue(overview["exists"])
        counts = {item["key"]: item["rows"] for item in overview["tables"]}
        self.assertEqual(counts["sys.channel"], 2)
        self.assertEqual(counts["sys.org"], 1)
        self.assertEqual(counts["sys.todo"], 0)
        rows = data_backend.database_rows(self.config, "sys.org", 1, 1, path=self.db)
        self.assertEqual(rows["total"], 1)
        self.assertEqual(len(rows["rows"]), 1)
        values = rows["rows"][0]["fields"]
        self.assertEqual(values["sys.org.unit_id"], "TJF-001")
        self.assertEqual(values["sys.org.unit"], "TIMUS")
        # Derived Lookup values are resolved in the read-only view as well.
        customer = self.request("add", "sys.customer", {"payloadFieldList": [
            {"name": "sys.customer.customer_id", "value": "TCLI-001"},
            {"name": "sys.customer.customer", "value": "Alpha"},
            {"name": "sys.customer.channel_id", "value": "TQD-001"},
        ]})
        self.assertTrue(customer["data"]["id"])
        rows = data_backend.database_rows(self.config, "sys.customer", 1, 50, path=self.db)
        self.assertEqual(rows["rows"][0]["fields"]["sys.customer.channel"][0]["text"], "Emoo")
        with self.assertRaises(data_backend.BackendError):
            data_backend.database_rows(self.config, "sys.nope", 1, 50, path=self.db)
        with self.assertRaises(data_backend.BackendError):
            data_backend.database_rows(self.config, "sys.org", 1, 999, path=self.db)
        missing = Path(self.temp.name) / "missing.sqlite"
        missing_view = data_backend.database_overview(self.config, missing)
        self.assertFalse(missing_view["exists"])
        self.assertTrue(all(item["rows"] == 0 for item in missing_view["tables"]))
        empty_rows = data_backend.database_rows(self.config, "sys.org", 1, 50, path=missing)
        self.assertEqual(empty_rows["total"], 0)
        self.assertEqual(empty_rows["rows"], [])
        self.assertFalse(missing.exists())


class ReinitializeTests(unittest.TestCase):
    """Local rows are dropped and rebuilt from the remote; metadata and settings survive."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = Path(self.temp.name) / "reinit.sqlite"
        self.config = load_config(str(PACK))
        self.config["init"]["sqlite_path"] = str(self.db)
        self.config["init"]["sync"] = dict(self.config["init"]["sync"], enabled="true")
        self.backend = data_backend.sqlite_backend(self.config)
        self.backend.add(APP, "sys.org", {"payloadFieldList": [
            {"name": "sys.org.unit", "value": "OLD"},
            {"name": "sys.org.unit_id", "value": "TJF-900"}]})
        self.backend.add(APP, "sys.channel", {"payloadFieldList": [
            {"name": "sys.channel.channel", "value": "Old channel"},
            {"name": "sys.channel.channel_id", "value": "TQD-900"}]})
        self.backend.set_sync_status("meta", "{}")

    def remote_rows(self):
        return {
            "sys.org": [("recaaa", {"sys.org.unit": [{"text": "NEW", "type": "text"}],
                                    "sys.org.unit_id": "TJF-001"})],
            "sys.channel": [("recbbb", {"sys.channel.channel": [{"text": "New channel", "type": "text"}],
                                        "sys.channel.channel_id": "TQD-001"})],
        }

    def units(self):
        rows = data_backend.sqlite_backend(self.config).fetch_all(APP, "sys.org", [], ["sys.org.unit"])
        values = []
        for row in rows:
            value = row["payloadFieldList"][0]["value"]
            if isinstance(value, list):
                value = "".join(str(item.get("text", "")) for item in value if isinstance(item, dict))
            values.append(value)
        return values

    @requires("sync_engine")
    def test_rebuilds_from_remote_and_resets_ids(self):
        import config_page
        import sync_engine
        with patch.object(config_page, "fetch_remote_data", return_value=(self.remote_rows(), 2)), \
                patch.object(sync_engine, "remote_ready", return_value=True):
            result = sync_engine.reinitialize(self.config)
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["before"]["total"], 2)
        self.assertEqual(result["removed"], 2)
        self.assertEqual(result["after"]["total"], 2)
        self.assertEqual(self.units(), ["NEW"])
        self.assertTrue(Path(result["backup"]).is_file())
        self.assertTrue(Path(result["backup"]).name.startswith("reinit.sqlite.pre-init-"))
        # Local ids restart at L-000001 and the queue/bookkeeping tables are empty again.
        conn = sqlite3.connect(str(self.db))
        conn.row_factory = sqlite3.Row
        try:
            self.assertEqual(conn.execute("SELECT MIN(local_id) AS m FROM local_ids").fetchone()["m"], "L-000001")
            self.assertEqual(conn.execute("SELECT COUNT(*) AS n FROM revisions").fetchone()["n"], 0)
            self.assertEqual(conn.execute("SELECT COUNT(*) AS n FROM sync_base").fetchone()["n"], 2)
        finally:
            conn.close()
        state = self.backend.sync_status()
        self.assertIn("meta", state)
        self.assertIn("init", state)

    @requires("sync_engine")
    def test_remote_failure_leaves_local_data_untouched(self):
        import config_page
        import sync_engine
        with patch.object(config_page, "fetch_remote_data", side_effect=RuntimeError("connector down")), \
                patch.object(sync_engine, "remote_ready", return_value=True):
            result = sync_engine.reinitialize(self.config)
        self.assertFalse(result["ok"])
        self.assertEqual(result["stage"], "remote")
        self.assertIn("connector down", result["error"])
        self.assertEqual(self.units(), ["OLD"])
        self.assertEqual(list(Path(self.temp.name).glob("reinit.sqlite.pre-init-*")), [])

    @requires("sync_engine")
    def test_merge_failure_restores_the_backup(self):
        import config_page
        import sync_engine
        calls = {"n": 0}
        original = data_backend.SqliteBackend.pull_merge

        def flaky(backend, team, table, records):
            calls["n"] += 1
            if calls["n"] == 2:
                raise RuntimeError("write failed")
            return original(backend, team, table, records)

        with patch.object(config_page, "fetch_remote_data", return_value=(self.remote_rows(), 2)), \
                patch.object(sync_engine, "remote_ready", return_value=True), \
                patch.object(data_backend.SqliteBackend, "pull_merge", flaky):
            result = sync_engine.reinitialize(self.config)
        self.assertFalse(result["ok"])
        self.assertTrue(result["restored"], result)
        self.assertIn("restored", result["error"])
        self.assertEqual(self.units(), ["OLD"])
        self.assertEqual(data_backend.database_overview(self.config)["total"], 2)

    @requires("sync_engine")
    def test_requires_a_remote(self):
        import sync_engine
        self.config["init"]["sync"] = dict(self.config["init"]["sync"], enabled="false")
        result = sync_engine.reinitialize(self.config)
        self.assertFalse(result["ok"])
        self.assertEqual(result["stage"], "local")
        self.assertIn("remote sync is off", result["error"])
        self.assertEqual(self.units(), ["OLD"])


@requires_real_pack
class ImportTests(unittest.TestCase):
    def test_import_xlsx_end_to_end(self):
        with tempfile.TemporaryDirectory() as temp:
            book = Path(temp) / "book.xlsx"
            make_xlsx(book, [
                ("组织单元", [["S.组织单元ID", "S.组织单元", "S.负责人", "S.备注"],
                              ["TJF-001", "TIMUS", "Barry", ""]]),
                ("客户关系", [["S.客户ID", "S.状态", "S.渠道ID", "S.渠道", "S.客户"],
                              ["TCLI-001", "正常", "TQD-001", "Emoo", "A2企划"]]),
                ("应收应付", [["S.记账ID", "S.定价ID", "S.项目", "S.收支类型", "S.单价", "S.数量", "S.截止日"],
                              ["TJZ-001", "TDJ-001", "珠宝放心买-V1", "应收", "420", "6", "46385.5"]]),
                ("未知表", [["S.x"], ["y"]]),
            ])
            config = load_config(str(PACK))
            config["init"]["sync"]["enabled"] = "false"
            db = Path(temp) / "import.sqlite"
            result = import_sqlite.import_workbook(book, config, db)
            self.assertEqual(result["skipped_sheets"], ["未知表"])
            self.assertEqual(result["tables"], {"sys.org": 1, "sys.customer": 1, "sys.due": 1})
            backend = data_backend.sqlite_backend(config, db)
            rows = backend.fetch_all("SPMP", "组织单元", [], ["S.组织单元ID", "S.负责人"])
            values = {f["name"]: f["value"] for f in rows[0]["payloadFieldList"]}
            self.assertEqual(values["sys.org.unit_id"], "TJF-001")
            self.assertEqual(values["sys.org.owner"][0]["id"], "on_9586d8c62af05dd143b0b1719fce0b35")
            due = backend.fetch_all("SPMP", "sys.due", [], ["sys.due.qty", "sys.due.deadline"])
            values = {f["name"]: f["value"] for f in due[0]["payloadFieldList"]}
            self.assertEqual(values["sys.due.qty"], 6)
            self.assertEqual(values["sys.due.deadline"], "2026-12-29 12:00:00")
            # A new row keeps the imported numbers untouched and uses its local id as its own key
            created = backend.add("SPMP", "sys.org", {"payloadFieldList": [{"name": "sys.org.unit", "value": "NEW"}]})
            rows = backend.fetch_all("SPMP", "sys.org", [], ["sys.org.unit_id"])
            values = [f["value"] for r in rows for f in r["payloadFieldList"]]
            self.assertIn("TJF-001", values)
            self.assertIn(created["data"]["localId"], values)


class SqliteServerTests(unittest.TestCase):
    @requires("sync_engine")
    def test_status_reports_a_pull_in_progress(self):
        import config_page
        import sync_engine
        seen = {}

        def fake_fetch(team, app, tables):
            seen["pulling"] = sync_engine.status(config)["pulling"]
            return {}, []

        with tempfile.TemporaryDirectory() as temp:
            config = load_config(str(PACK))
            config["init"]["sqlite_path"] = str(Path(temp) / "pull.sqlite")
            config["init"]["sync"] = dict(config["init"]["sync"], enabled="true")
            with patch.object(config_page, "fetch_remote_data", side_effect=fake_fetch), \
                    patch.object(sync_engine, "remote_ready", return_value=True):
                sync_engine.pull(config, force=True)
            self.assertTrue(seen["pulling"])
            self.assertFalse(sync_engine.status(config)["pulling"])

    @requires_real_pack
    def test_http_requests_use_sqlite_backend(self):
        import server
        import sync_engine
        from pages import Pages
        import threading

        class Service(server.LocalServer):
            pass

        with tempfile.TemporaryDirectory() as temp:
            db = Path(temp) / "server.sqlite"
            # Sync off: a write would otherwise spawn a background flush to the real gateway.
            with patch.dict(os.environ, TIMUS_SQLITE_PATH=str(db)), \
                    patch.object(sync_engine, "enabled", return_value=False):
                service = server.LocalServer(("127.0.0.1", 0), server.Handler)
                service.host = "127.0.0.1:" + str(service.server_port)
                service.token = ""
                service.settings = server.settings_stamp()
                service.pages = Pages()
                service.write_lock = threading.Lock()
                thread = threading.Thread(target=service.serve_forever, args=(.02,))
                thread.start()
                try:
                    url = service.pages.launch({"route": "todo"})[0]
                    service.pages.pack["init"]["data_source"] = "sqlite"
                    from http.client import HTTPConnection

                    def post(op, body):
                        conn = HTTPConnection(service.host, timeout=4)
                        try:
                            conn.request("POST", url + server.API_PREFIX + op, json.dumps(body),
                                         {"Content-Type": "application/json", "Origin": "http://" + service.host})
                            response = conn.getresponse()
                            return response.status, json.loads(response.read() or b"{}")
                        finally:
                            conn.close()

                    status, body = post("add", {"appName": "SPMP", "tableName": "sys.todo", "record": {
                        "payloadFieldList": [{"name": "sys.todo.task", "value": "本地任务"}]}})
                    self.assertEqual(status, 200, body)
                    status, body = post("page", {"appName": "SPMP", "tableName": "sys.todo",
                                                 "record": {"payloadFieldList": [{"name": "sys.todo.task"}]}})
                    self.assertEqual(status, 200, body)
                    self.assertEqual(body["data"]["total"], 1)
                    self.assertEqual(body["data"]["rows"][0]["payloadFieldList"][0]["value"], "本地任务")
                finally:
                    service.shutdown()
                    thread.join()
                    service.server_close()

    @requires_capability("database")
    def test_config_database_routes(self):
        import config_page
        import server
        from pages import Pages
        from pack_lib import write_config
        from http.client import HTTPConnection
        import threading

        with tempfile.TemporaryDirectory() as temp:
            pack = Path(temp) / "timus-team.yaml"
            db = Path(temp) / "browse.sqlite"
            config = load_config(str(PACK))
            config["init"]["sqlite_path"] = str(db)
            write_config(str(pack), config)
            backend = data_backend.sqlite_backend(config, db)
            backend.replace_table("SPMP", "sys.org", [
                {"sys.org.unit_id": "TJF-001", "sys.org.unit": "TIMUS"},
                {"sys.org.unit_id": "TJF-002", "sys.org.unit": "RUNTIME"},
            ])
            with patch.object(config_page, "PACK", pack):
                service = server.LocalServer(("127.0.0.1", 0), server.Handler)
                service.host = "127.0.0.1:" + str(service.server_port)
                service.token = ""
                service.settings = server.settings_stamp()
                service.pages = Pages()
                service.write_lock = threading.Lock()
                thread = threading.Thread(target=service.serve_forever, args=(.02,))
                thread.start()
                try:
                    url = service.pages.launch({"route": "config"})[0]
                    conn = HTTPConnection(service.host, timeout=4)
                    try:
                        conn.request("GET", url + "config/db/tables")
                        response = conn.getresponse()
                        body = json.loads(response.read())
                        self.assertEqual(response.status, 200, body)
                        self.assertTrue(body["exists"])
                        counts = {item["key"]: item["rows"] for item in body["tables"]}
                        self.assertEqual(counts["sys.org"], 2)
                        conn.request("GET", url + "config/db/rows?table=sys.org&pageNum=1&pageSize=1")
                        response = conn.getresponse()
                        body = json.loads(response.read())
                        self.assertEqual(response.status, 200, body)
                        self.assertEqual(body["total"], 2)
                        self.assertEqual(len(body["rows"]), 1)
                        self.assertEqual(body["rows"][0]["fields"]["sys.org.unit"], "TIMUS")
                        conn.request("GET", url + "config/db/rows?table=sys.nope&pageNum=1&pageSize=10")
                        response = conn.getresponse()
                        self.assertEqual(response.status, 400)
                        response.read()
                        conn.request("GET", url + "config/db/rows?pageNum=1&pageSize=10")
                        response = conn.getresponse()
                        self.assertEqual(response.status, 400)
                        response.read()
                        conn.request("GET", url + "config/db/rows?table=sys.org&pageNum=x&pageSize=10")
                        response = conn.getresponse()
                        self.assertEqual(response.status, 400)
                        response.read()
                    finally:
                        conn.close()
                finally:
                    service.shutdown()
                    thread.join()
                    service.server_close()

    @requires_real_pack
    def test_metadata_sync_leaves_data_rows_alone(self):
        import config_page
        from pack_lib import write_config

        with tempfile.TemporaryDirectory() as temp:
            pack = Path(temp) / "timus-team.yaml"
            db = Path(temp) / "sync.sqlite"
            config = load_config(str(PACK))
            config["init"]["sqlite_path"] = str(db)
            write_config(str(pack), config)
            app = config["metadata"]["apps"][APP]
            remote = []
            for table, fields in app["tables"].items():
                items = []
                for field in fields:
                    item = {"id": "fld-" + field, "name": app["sources"][field],
                            "type": app["field_types"][table][field]}
                    if item["type"] == "SingleSelect":
                        item["property"] = {"options": [
                            {"id": "opt-" + str(i), "name": name}
                            for i, name in enumerate(app["options"].get(field, []))]}
                    items.append(item)
                remote.append({"id": app["table_ids"][table], "name": app["sources"][table],
                               "fieldConfigList": items})
            connector = {"base": "https://remote.invalid", "token": "mock-token"}
            calls = []

            def fake_post(base, token, path, payload):
                calls.append(path)
                if path == config_page.REMOTE_SYNC_PATH:
                    return {"traceId": "-"}
                if path == config_page.REMOTE_INFO_PATH:
                    return {"data": {"tableConfigList": remote}}
                raise AssertionError(path)

            with patch.object(config_page, "read_connector", return_value=connector), \
                    patch.object(config_page, "_post_json", side_effect=fake_post):
                result = config_page.sync(config_page.file_version(pack), APP, path=pack)
            self.assertNotIn("rows", result["summary"])
            self.assertGreater(result["summary"]["tables"], 0)
            self.assertFalse([path for path in calls if path.startswith(config_page.REMOTE_PAGE_PATH)])

            saved = load_config(str(pack))
            counts = {item["key"]: item["rows"] for item in data_backend.database_overview(saved, db)["tables"]}
            self.assertEqual(counts["sys.org"], 0)
            self.assertEqual(counts["sys.channel"], 0)

            before = pack.read_text(encoding="utf-8")

            def failing_post(base, token, path, payload):
                raise config_page.RemoteError("remote info failed")

            with patch.object(config_page, "read_connector", return_value=connector), \
                    patch.object(config_page, "_post_json", side_effect=failing_post):
                with self.assertRaises(config_page.RemoteError):
                    config_page.sync(config_page.file_version(pack), APP, path=pack)
            self.assertEqual(pack.read_text(encoding="utf-8"), before)

    @requires("sync_engine")
    @patch.dict(os.environ, REMOTE_ENV)
    def test_revision_queue_merges_and_flushes(self):
        import config_page
        import sync_engine

        with tempfile.TemporaryDirectory() as temp:
            db = Path(temp) / "queue.sqlite"
            config = load_config(str(PACK))
            config["init"]["sqlite_path"] = str(db)
            config["init"]["sync"] = {"enabled": "true", "pull_interval": "30", "batch": "50",
                                      "local_prefix": "L-", "conflict": "field-lww"}
            backend = data_backend.sqlite_backend(config, db)

            def add_org(name):
                return backend.add("SPMP", "sys.org", {"payloadFieldList": [
                    {"name": "sys.org.unit", "value": [{"text": name, "type": "text"}]}]})["data"]["id"]

            rid = add_org("Queue A")
            self.assertEqual(backend.queue_rows()["counts"].get("pending"), 1)
            unit_id = backend.raw_table("SPMP", "sys.org")[0]["payload"]["sys.org.unit_id"]
            self.assertTrue(str(unit_id).startswith("L-"), unit_id)

            backend.edit("SPMP", "sys.org", {"id": rid, "payloadFieldList": [
                {"name": "sys.org.unit", "value": [{"text": "Queue A2", "type": "text"}]}]})
            queue = backend.queue_rows()
            self.assertEqual(queue["counts"].get("pending"), 1)
            self.assertEqual(queue["rows"][0]["op"], "add")

            pushed = []

            def fake_add(base, token, team, app, table, payload):
                pushed.append(payload)
                return "remote-1"

            with patch.object(config_page, "_connector_settings", return_value=("https://remote.invalid", "t")), \
                    patch.object(config_page, "_remote_add_record", side_effect=fake_add):
                result = sync_engine.flush(config)
            self.assertEqual(result["summary"]["created"], 1)
            self.assertEqual(len(pushed), 1)
            state = backend.sync_state("SPMP", "sys.org")
            self.assertEqual(state["local"][0]["remote_id"], "remote-1")
            self.assertEqual(backend.queue_rows()["counts"].get("pending", 0), 0)

            local_only = add_org("Queue B")
            backend.delete("SPMP", "sys.org", {"id": local_only})
            self.assertEqual(backend.queue_rows()["counts"].get("pending", 0), 0)

            add_org("Queue C")
            with patch.object(config_page, "_connector_settings", return_value=("https://remote.invalid", "t")), \
                    patch.object(config_page, "_remote_add_record",
                                 side_effect=config_page.RemoteError("boom")):
                result = sync_engine.flush(config)
            self.assertEqual(result["summary"]["failed"], 1)
            rows = backend.queue_rows()["rows"]
            self.assertTrue(any(row["status"] == "pending" and row["attempts"] == 1 for row in rows))

    @requires_real_pack
    def test_config_sync_derives_relations_and_formulas(self):
        import config_page
        config = load_config(str(PACK))
        app = config["metadata"]["apps"][APP]
        # Remove one relation and one formula, then sync metadata that declares them remotely.
        removed_relation = app["relations"].pop("sys.customer.channel")
        removed_formula = app["formulas"].pop("sys.due.amount")
        remote = []
        for table_key, fields in app["tables"].items():
            items = []
            for field_key in fields:
                item = {"id": "fld-" + field_key, "name": app["sources"][field_key],
                        "type": app["field_types"][table_key][field_key]}
                if field_key == "sys.customer.channel":
                    item["type"] = "Lookup"
                    item["property"] = {"filterInfo": {"targetTable": app["table_ids"]["sys.channel"]}}
                if field_key == "sys.due.amount":
                    item["type"] = "Formula"
                    item["property"] = {"formulaExpression":
                        "bitable::$table[tbl-due].$field[fld-sys.due.price]*bitable::$table[tbl-due].$field[fld-sys.due.qty]"}
                items.append(item)
            remote.append({"id": app["table_ids"][table_key], "name": app["sources"][table_key],
                           "fieldConfigList": items})
        config_page.merge_remote(config, APP, remote)
        merged = config["metadata"]["apps"][APP]
        self.assertEqual(merged["relations"]["sys.customer.channel"], removed_relation)
        self.assertEqual(merged["formulas"]["sys.due.amount"], "sys.due.price*sys.due.qty")
        validate_config(config, allow_pending=True)


class LocalIdentityTests(unittest.TestCase):
    """Local ids live in their own components, one global L- sequence for every table."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db = Path(self.temp.name) / "identity.sqlite"
        self.config = load_config(str(PACK))
        self.config["init"]["sqlite_path"] = str(self.db)
        # Queue assertions need sync on; the shipped pack leaves it off because no remote
        # is configured, so the tests that read the queue turn it on themselves.
        self.config["init"].setdefault("sync", {})["enabled"] = "true"
        self.backend = data_backend.sqlite_backend(self.config, self.db)

    def unit(self, name):
        return self.backend.add("SPMP", "sys.org", {"payloadFieldList": [
            {"name": "sys.org.unit", "value": [{"text": name, "type": "text"}]}]})

    def test_global_sequence_spans_tables_and_reaches_the_browser(self):
        first = self.unit("A")["data"]
        second = self.backend.add("SPMP", "sys.todo", {"payloadFieldList": [
            {"name": "sys.todo.task", "value": "t"}]})["data"]
        self.assertEqual(first["localId"], "L-000001")
        self.assertEqual(second["localId"], "L-000002")
        rows = self.backend.database_rows("SPMP", "sys.todo", 1, 10)["rows"]
        self.assertEqual([row["local_id"] for row in rows], ["L-000002"])

    @requires_real_pack
    def test_platform_table_id_is_kept_apart_from_the_local_component(self):
        self.unit("A")
        conn = self.backend._connect()
        try:
            row = conn.execute("SELECT id, code, platform_table_id FROM local_tables WHERE code='sys.todo'").fetchone()
        finally:
            conn.close()
        self.assertEqual(row["code"], "sys.todo")
        self.assertTrue(row["platform_table_id"].startswith("tbl"), row["platform_table_id"])
        self.assertNotEqual(row["platform_table_id"], row["code"])

    def test_rows_without_identity_are_backfilled_in_order(self):
        self.backend.replace_table("SPMP", "sys.org", [
            {"sys.org.unit_id": "TJF-001", "sys.org.unit": "A"},
            {"sys.org.unit_id": "TJF-002", "sys.org.unit": "B"}])
        conn = self.backend._connect()
        try:
            conn.execute("DELETE FROM local_ids")
            conn.commit()
        finally:
            conn.close()
        data_backend._IDENTITY_READY.discard(str(self.db))
        rows = self.backend.database_rows("SPMP", "sys.org", 1, 10)["rows"]
        self.assertEqual([row["local_id"] for row in rows], ["L-000001", "L-000002"])

    @requires_real_pack
    def test_lookup_resolves_a_link_that_holds_the_local_id(self):
        channel = self.backend.add("SPMP", "sys.channel", {"payloadFieldList": [
            {"name": "sys.channel.channel", "value": "Emoo"}]})["data"]
        self.backend.add("SPMP", "sys.customer", {"payloadFieldList": [
            {"name": "sys.customer.customer", "value": "A"},
            {"name": "sys.customer.channel_id", "value": [{"text": channel["localId"], "type": "text"}]}]})
        rows = self.backend.page("SPMP", "sys.customer", {"payloadFieldList": [
            {"name": "sys.customer.channel"}]}, 1, 10)["data"]["rows"]
        self.assertEqual(rows[0]["payloadFieldList"][0]["value"][0]["text"], "Emoo")

    @requires_real_pack
    @requires("sync_engine")
    def test_push_translates_the_local_link_and_defers_unknown_targets(self):
        import sync_engine
        app = self.config["metadata"]["apps"]["03.SPMP.TIMUS"]
        channel = self.backend.add("SPMP", "sys.channel", {"payloadFieldList": [
            {"name": "sys.channel.channel", "value": "Emoo"}]})["data"]
        conn = self.backend._connect()
        try:
            conn.execute("INSERT INTO remote_map(local_id, table_key, remote_id, platform_no, pushed_at) "
                         "VALUES(?,?,?,?,?)", (channel["localId"], "sys.channel", "rec-1", "TQD-001", "now"))
            conn.commit()
        finally:
            conn.close()
        payload = {"sys.customer.channel_id": [{"text": channel["localId"], "type": "text"}]}
        translated, unresolved = sync_engine._translate_links(self.backend, app, "sys.customer", payload)
        self.assertFalse(unresolved)
        self.assertEqual(translated["sys.customer.channel_id"][0]["text"], "TQD-001")
        unknown, unresolved = sync_engine._translate_links(
            self.backend, app, "sys.customer", {"sys.customer.channel_id": [{"text": "L-000999"}]})
        self.assertTrue(unresolved)
        self.assertEqual(unknown["sys.customer.channel_id"][0]["text"], "L-000999")

    def test_a_pushed_row_without_a_platform_number_maps_to_nothing(self):
        created = self.unit("A")["data"]
        self.backend.mark_local_remote_id("SPMP", "sys.org", created["id"], "rec-1", "hash")
        self.assertEqual(self.backend.platform_no("sys.org", created["localId"]), "")

    @requires("sync_engine")
    @patch.dict(os.environ, REMOTE_ENV)
    def test_drop_removes_one_stuck_revision(self):
        import sync_engine
        self.unit("A")
        revision_id = self.backend.queue_rows()["rows"][0]["revision_id"]
        self.assertEqual(sync_engine.drop(self.config, revision_id)["dropped"], 1)
        self.assertEqual(self.backend.queue_rows()["rows"], [])
        self.assertEqual(sync_engine.drop(self.config, revision_id)["dropped"], 0)
        self.assertEqual(len(self.backend.database_rows("SPMP", "sys.org", 1, 10)["rows"]), 1)

    @requires("sync_engine")
    @patch.dict(os.environ, REMOTE_ENV)
    def test_delete_revision_keeps_the_local_id_after_the_row_is_gone(self):
        created = self.unit("A")["data"]
        queued = self.backend.queue_rows()["rows"][0]
        self.backend.finish_revision(queued["revision_id"], "rec-7")
        self.backend.mark_local_remote_id("SPMP", "sys.org", created["id"], "rec-7", "hash")
        self.backend.delete("SPMP", "sys.org", {"id": created["id"]})
        row = self.backend.queue_rows()["rows"][0]
        self.assertEqual(row["op"], "delete")
        self.assertEqual(row["remote_id"], "rec-7")
        self.assertEqual(row["local_id"], created["localId"])

    @requires("sync_engine")
    @patch.dict(os.environ, REMOTE_ENV)
    def test_queue_rows_show_the_record_text_not_the_table_key(self):
        self.backend.add("SPMP", "sys.todo", {"payloadFieldList": [
            {"name": "sys.todo.task", "value": "把点数池配置同步给各组"}]})
        row = self.backend.queue_rows()["rows"][0]
        self.assertEqual(row["table_key"], "sys.todo")
        self.assertEqual(row["title"], "把点数池配置同步给各组")

    @requires("sync_engine")
    @patch.dict(os.environ, REMOTE_ENV)
    def test_queue_rows_carry_remote_and_local_ids(self):
        created = self.unit("A")["data"]
        row = self.backend.queue_rows()["rows"][0]
        self.assertEqual(row["local_id"], created["localId"])
        self.assertEqual(row["remote_id"], "")
        self.assertEqual(row["rid"], created["id"])

    def test_delete_drops_the_id_and_the_sequence_is_not_reused(self):
        created = self.unit("A")["data"]
        self.backend.delete("SPMP", "sys.org", {"id": created["id"]})
        self.assertEqual(self.backend.database_rows("SPMP", "sys.org", 1, 10)["rows"], [])
        self.assertEqual(self.unit("B")["data"]["localId"], "L-000002")


if __name__ == "__main__":
    unittest.main()
