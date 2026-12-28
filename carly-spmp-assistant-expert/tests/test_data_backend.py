"""SQLite backend, relations/formulas metadata and xlsx import tests."""
from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "skills" / "timus-app-data" / "scripts"
PACK = ROOT / "skills" / "timus-app-data" / "references" / "timus-team.yaml"
sys.path.insert(0, str(SCRIPTS))
sys.path.insert(0, str(ROOT / "runtime"))

import data_backend  # noqa: E402
import import_sqlite  # noqa: E402
from pack_lib import PackError, dump_config, load_config, parse_config_text, validate_config  # noqa: E402

APP = "03.SPMP.TIMUS"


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
    def test_default_and_validation(self):
        config = load_config(str(PACK))
        self.assertEqual(config["init"]["data_source"], "timus-runtime")
        self.assertIn("sys.due.amount", config["metadata"]["apps"][APP]["formulas"])
        self.assertIn("sys.customer.channel", config["metadata"]["apps"][APP]["relations"])
        text = dump_config(config)
        self.assertEqual(parse_config_text(text), config)
        bad = json.loads(json.dumps(config))
        bad["init"]["data_source"] = "mysql"
        with self.assertRaisesRegex(PackError, "data_source"):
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
        self.assertEqual(data_backend.data_source({"init": {"data_source": "sqlite"}}), "sqlite")


class SqliteBackendTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db = Path(self.temp.name) / "test.sqlite"
        self.config = load_config(str(PACK))
        self.config["init"]["sqlite_path"] = str(self.db)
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

    def test_auto_serial_lookup_formula(self):
        org = self.request("add", "sys.org", {"payloadFieldList": [
            {"name": "sys.org.unit", "value": [{"text": "RUNTIME", "type": "text"}]}]})
        self.assertTrue(org["data"]["id"])
        rows = self.backend.page("SPMP", "sys.org", {"payloadFieldList": [
            {"name": "sys.org.unit_id"}, {"name": "sys.org.unit"}]}, 1, 10)["data"]["rows"]
        ids = [next(f["value"] for f in r["payloadFieldList"] if f["name"] == "sys.org.unit_id") for r in rows]
        self.assertIn("TJF-002", ids)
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
        values = {"a": "2026-12-29 08:00:00", "n": 3, "s": "已完成"}
        resolve = values.get
        self.assertTrue(data_backend.evaluate_formula("a >= TODAY()", resolve))
        self.assertFalse(data_backend.evaluate_formula("a < TODAY()", resolve))
        self.assertEqual(data_backend.evaluate_formula('IFS(n > 2, "big", TRUE, "small")', resolve), "big")
        self.assertEqual(data_backend.evaluate_formula("n * 2 + 1", resolve), 7.0)
        self.assertEqual(data_backend.evaluate_formula("AND(n > 1, s = \"已完成\")", resolve), True)
        self.assertEqual(data_backend.evaluate_formula("TODAY() + 2", resolve),
                         __import__("datetime").date.today() + __import__("datetime").timedelta(days=2))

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
            # Next auto serial continues after imported values
            backend.add("SPMP", "sys.org", {"payloadFieldList": [{"name": "sys.org.unit", "value": "NEW"}]})
            rows = backend.fetch_all("SPMP", "sys.org", [], ["sys.org.unit_id"])
            self.assertIn("TJF-002", [f["value"] for r in rows for f in r["payloadFieldList"]])


class SqliteServerTests(unittest.TestCase):
    def test_http_requests_use_sqlite_backend(self):
        import server
        from pages import Pages
        import threading

        class Service(server.LocalServer):
            pass

        with tempfile.TemporaryDirectory() as temp:
            db = Path(temp) / "server.sqlite"
            with patch.dict(os.environ, TIMUS_SQLITE_PATH=str(db)):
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

    def test_sync_writes_remote_data_to_sqlite(self):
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
            pages = {
                "组织单元": [{"id": "r1", "payloadFieldList": [
                    {"name": "S.组织单元ID", "value": "TJF-001"},
                    {"name": "S.组织单元", "value": [{"text": "TIMUS", "type": "text"}]},
                    {"name": "S.负责人", "value": [{"id": "on_x", "name": "Barry"}]},
                ]}],
                "合作渠道": [{"id": "ch1", "payloadFieldList": [
                    {"name": "S.渠道ID", "value": "TQD-001"},
                    {"name": "S.合作渠道", "value": "Emoo"},
                ]}],
                "客户关系": [{"id": "c1", "payloadFieldList": [
                    {"name": "S.客户ID", "value": "TCLI-001"},
                    {"name": "S.状态", "value": "正常"},
                    {"name": "S.渠道ID", "value": "TQD-001"},
                    {"name": "S.渠道", "value": "Emoo"},
                    {"name": "S.客户", "value": "A2企划"},
                ]}],
            }
            connector = {"base": "https://remote.invalid", "token": "mock-token"}

            def fake_post(base, token, path, payload):
                if path == config_page.REMOTE_SYNC_PATH:
                    return {"traceId": "-"}
                if path == config_page.REMOTE_INFO_PATH:
                    return {"data": {"tableConfigList": remote}}
                if path.startswith(config_page.REMOTE_PAGE_PATH):
                    rows = pages.get(payload["tableName"], [])
                    return {"data": {"rows": rows, "total": len(rows)}}
                raise AssertionError(path)

            with patch.object(config_page, "read_connector", return_value=connector), \
                    patch.object(config_page, "_post_json", side_effect=fake_post):
                result = config_page.sync(config_page.file_version(pack), APP, path=pack)
            self.assertEqual(result["summary"]["rows"], 3)
            saved = load_config(str(pack))
            overview = data_backend.database_overview(saved, db)
            counts = {item["key"]: item["rows"] for item in overview["tables"]}
            self.assertEqual(counts["sys.org"], 1)
            self.assertEqual(counts["sys.customer"], 1)
            self.assertEqual(counts["sys.channel"], 1)
            backend = data_backend.sqlite_backend(saved, db)
            rows = backend.fetch_all("SPMP", "sys.customer", [], ["sys.customer.customer", "sys.customer.channel"])
            values = {f["name"]: f["value"] for f in rows[0]["payloadFieldList"]}
            self.assertEqual(values["sys.customer.channel"][0]["text"], "Emoo")

            # A remote page failure leaves both the config and the local SQLite data untouched.
            before = pack.read_text(encoding="utf-8")

            def failing_post(base, token, path, payload):
                if path == config_page.REMOTE_SYNC_PATH:
                    return {"traceId": "-"}
                if path == config_page.REMOTE_INFO_PATH:
                    return {"data": {"tableConfigList": remote}}
                if path.startswith(config_page.REMOTE_PAGE_PATH):
                    if payload["tableName"] == "客户关系":
                        raise config_page.RemoteError("remote page failed")
                    return {"data": {"rows": [], "total": 0}}
                raise AssertionError(path)

            with patch.object(config_page, "read_connector", return_value=connector), \
                    patch.object(config_page, "_post_json", side_effect=failing_post):
                with self.assertRaises(config_page.RemoteError):
                    config_page.sync(config_page.file_version(pack), APP, path=pack)
            self.assertEqual(pack.read_text(encoding="utf-8"), before)
            counts = {item["key"]: item["rows"] for item in data_backend.database_overview(saved, db)["tables"]}
            self.assertEqual(counts["sys.customer"], 1)

    def test_push_three_way_sync(self):
        import config_page
        from pack_lib import write_config

        with tempfile.TemporaryDirectory() as temp:
            pack = Path(temp) / "timus-team.yaml"
            db = Path(temp) / "push.sqlite"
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
            remote_rows = {
                "组织单元": [{"id": "r-org-1", "payloadFieldList": [
                    {"name": "S.组织单元ID", "value": "TJF-001"},
                    {"name": "S.组织单元", "value": [{"text": "TIMUS", "type": "text"}]},
                    {"name": "S.备注", "value": "初始"},
                ]}],
                "合作渠道": [{"id": "r-ch-1", "payloadFieldList": [
                    {"name": "S.渠道ID", "value": "TQD-001"},
                    {"name": "S.合作渠道", "value": "Emoo"},
                ]}],
            }
            calls = {"add": [], "edit": [], "delete": []}
            created = iter(["REMOTE-NEW-1"])
            connector = {"base": "https://remote.invalid", "token": "mock-token"}

            def fake_post(base, token, path, payload):
                if path == config_page.REMOTE_SYNC_PATH:
                    return {"traceId": "-"}
                if path == config_page.REMOTE_INFO_PATH:
                    return {"data": {"tableConfigList": remote}}
                if path.startswith(config_page.REMOTE_PAGE_PATH):
                    rows = remote_rows.get(payload["tableName"], [])
                    return {"data": {"rows": rows, "total": len(rows)}}
                if path == config_page.REMOTE_ADD_PATH:
                    calls["add"].append(payload)
                    return {"data": {"id": next(created)}}
                if path == config_page.REMOTE_EDIT_PATH:
                    calls["edit"].append(payload)
                    return {"success": True, "data": {}}
                if path == config_page.REMOTE_DELETE_PATH:
                    calls["delete"].append(payload)
                    return {"success": True, "data": {}}
                raise AssertionError(path)

            with patch.object(config_page, "read_connector", return_value=connector), \
                    patch.object(config_page, "_post_json", side_effect=fake_post):
                result = config_page.sync(config_page.file_version(pack), APP, path=pack)
                self.assertEqual(result["summary"]["rows"], 2)
                saved = load_config(str(pack))
                backend = data_backend.sqlite_backend(saved, db)
                state = backend.sync_state("SPMP", "sys.org")
                self.assertEqual(state["local"][0]["remote_id"], "r-org-1")
                self.assertEqual(state["base"][state["local"][0]["remote_id"]],
                                 data_backend.payload_hash(state["local"][0]["payload"]))
                org_rid = state["local"][0]["rid"]
                # 1. Local edit with unchanged remote -> push edit with only the changed field
                backend.edit("SPMP", "sys.org", {"id": org_rid, "payloadFieldList": [
                    {"name": "sys.org.note", "value": "本地修改"}]})
                result = config_page.push(config_page.file_version(pack), APP, path=pack)
                self.assertEqual(result["summary"]["pushed"], 1)
                self.assertEqual(result["summary"]["conflicts"], 0)
                self.assertEqual(len(calls["edit"]), 1)
                edit_body = calls["edit"][0]
                self.assertEqual(edit_body["tableName"], "组织单元")
                self.assertEqual(edit_body["record"]["id"], "r-org-1")
                self.assertEqual(edit_body["record"]["payloadFieldList"],
                                 [{"name": "S.备注", "value": "本地修改"}])

                # 2. Both sides changed -> remote wins, local overwritten, no remote write
                backend.edit("SPMP", "sys.org", {"id": org_rid, "payloadFieldList": [
                    {"name": "sys.org.note", "value": "本地再次修改"}]})
                remote_rows["组织单元"][0]["payloadFieldList"][2]["value"] = "远端修改"
                result = config_page.push(config_page.file_version(pack), APP, path=pack)
                self.assertEqual(result["summary"]["conflicts"], 1)
                self.assertEqual(result["summary"]["pushed"], 0)
                self.assertEqual(len(calls["edit"]), 1)
                info = backend.page("SPMP", "sys.org", {"payloadFieldList": [{"name": "sys.org.note"}]}, 1, 10)
                self.assertEqual(info["data"]["rows"][0]["payloadFieldList"][0]["value"], "远端修改")

                # 3. Locally created record -> pushed with remote add, remote id stored
                backend.add("SPMP", "sys.channel", {"payloadFieldList": [
                    {"name": "sys.channel.channel", "value": "LocalNew"}]})
                result = config_page.push(config_page.file_version(pack), APP, path=pack)
                self.assertEqual(result["summary"]["created"], 1)
                self.assertEqual(len(calls["add"]), 1)
                add_body = calls["add"][0]
                self.assertEqual(add_body["tableName"], "合作渠道")
                names = [item["name"] for item in add_body["record"]["payloadFieldList"]]
                self.assertNotIn("S.渠道ID", names)
                self.assertIn("S.合作渠道", names)
                state = backend.sync_state("SPMP", "sys.channel")
                remote_ids = {row["remote_id"] for row in state["local"] if row["remote_id"]}
                self.assertIn("REMOTE-NEW-1", remote_ids)

                # 4. Local delete of a synced row -> remote delete only when baseline unchanged
                backend.delete("SPMP", "sys.org", {"id": org_rid})
                self.assertEqual(list(backend.sync_state("SPMP", "sys.org")["tombstones"]), ["r-org-1"])
                result = config_page.push(config_page.file_version(pack), APP, path=pack)
                self.assertEqual(result["summary"]["deletedRemote"], 1)
                self.assertEqual(calls["delete"][0]["tableName"], "组织单元")
                self.assertEqual(calls["delete"][0]["record"]["id"], "r-org-1")
                self.assertEqual(backend.sync_state("SPMP", "sys.org")["tombstones"], {})

                # 5. Remote new record -> pulled locally
                remote_rows["合作渠道"].append({"id": "r-ch-new", "payloadFieldList": [
                    {"name": "S.渠道ID", "value": "TQD-009"},
                    {"name": "S.合作渠道", "value": "RemoteNew"},
                ]})
                result = config_page.push(config_page.file_version(pack), APP, path=pack)
                self.assertGreaterEqual(result["summary"]["pulled"], 1)
                state = backend.sync_state("SPMP", "sys.channel")
                self.assertIn("r-ch-new", {row["remote_id"] for row in state["local"]})

                # 6. Remote delete -> local row removed (remote wins)
                remote_rows["合作渠道"] = [row for row in remote_rows["合作渠道"] if row["id"] != "r-ch-1"]
                result = config_page.push(config_page.file_version(pack), APP, path=pack)
                self.assertEqual(result["summary"]["deletedLocal"], 1)
                state = backend.sync_state("SPMP", "sys.channel")
                self.assertNotIn("r-ch-1", {row["remote_id"] for row in state["local"]})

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


if __name__ == "__main__":
    unittest.main()
