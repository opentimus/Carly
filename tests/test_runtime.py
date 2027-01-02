# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Offline tests for the shared runtime, without launching a real platform connection."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from unittest.mock import patch
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runtime"))
from router import guide, registry, resolve, index
from pages import Pages
from cache import QueryCache
from metrics import summarize, record
import build_page
from pack_lib import default_pack_path  # noqa: E402
from support import requires, requires_real_pack  # noqa: E402

with patch.dict(os.environ, API_BASE_URL="https://example.invalid", CLIENT_TOKEN="mock-token"):
    import server


class RuntimeTests(unittest.TestCase):
    def test_routes(self):
        rows, _ = registry()
        self.assertIn(guide(), (ROOT/"AGENTS.md").read_text())
        for key, row in rows.items():
            for name in [key, row["title"], *row["aliases"]]:
                self.assertEqual(resolve(name), key)
            shared = {k for k, item in rows.items() if item["skill"] == row["skill"]}
            if len(shared) == 1:
                self.assertEqual(resolve(row["skill"]), key)
            else:
                self.assertIn(resolve(row["skill"]), shared)
        for phrase, key in [("进入主数据管理页","org"), ("打开成员管理","org"),
                            ("打开任务管理","task"), ("查看进度甘特图","task"),
                            ("打开看板","todo"), ("打开缺陷看板","defect"),
                            ("打开配置","config"), ("进入全局配置","config")]:
            self.assertEqual(resolve(phrase), key)
        with self.assertRaises(ValueError):
            resolve("没有这个入口")
        shared = index({"a":{"title":"A","aliases":[],"skill":"x"},"b":{"title":"B","aliases":[],"skill":"x"}})
        self.assertEqual(shared["x"], "a")
        with self.assertRaises(ValueError):
            index({"a":{"title":"A","aliases":[],"skill":"x"},"b":{"title":"B","aliases":["A"],"skill":"x"}})

    @requires_real_pack
    def test_metadata_and_html(self):
        pages = Pages()
        with patch("pages.build.load_pack", wraps=build_page.load_pack) as load:
            for key, row in registry()[0].items():
                if "view" not in row:
                    continue
                url, hit = pages.launch({"route":key})
                self.assertFalse(hit)
                self.assertEqual(pages.launch({"route":key}), (url, True))
                page = pages.locate(url)[0]
                self.assertNotIn(b"mock-token",page.html)
                self.assertNotIn(b'<script src="timus-cred.js">',page.html)
                script = page.html.split(b"<script>")[-1].split(b"</script>")[0]
                subprocess.run(["node","--check","-"], input=script, check=True)
            self.assertEqual(load.call_count,1)
            pages.pack_stamp = None
            self.assertFalse(pages.page("org")[1])
            self.assertEqual(load.call_count,2)

    @requires_real_pack
    def test_asset_invalidation(self):
        pages = Pages()
        pages.page("org")
        pages.page("todo")
        import pages as module
        assets = module.assets
        with patch("pages.assets", side_effect=lambda skill, view: () if view=="board" else assets(skill,view)):
            self.assertFalse(pages.page("todo")[1])
            self.assertTrue(pages.page("org")[1])

    @requires_real_pack
    def test_data_requests_skip_static_file_scans(self):
        pages = Pages()
        path, _ = pages.launch({"route": "todo"})
        with patch("pages.assets", side_effect=AssertionError("static asset scan")):
            page, _, _ = pages.locate(path + server.API_PREFIX + "page")
            self.assertTrue(page.allowed("page", {"appName":"SPMP", "tableName":"sys.member", "record":{}}))

    @requires_real_pack
    def test_legacy_parameters_and_isolation(self):
        pages = Pages()
        url,_ = pages.launch({"route":"org","unit":"A +"})
        self.assertIn("/organization/?unit=A+%2B",url)
        self.assertIsNone(pages.locate(urlsplit(url).path.replace("/organization/","/board/")))
        self.assertIn("?create=manual",pages.launch({"route":"todo","create":"manual"})[0])
        with patch("timus_api.fetch_all", side_effect=AssertionError("pre-query")):
            a,_ = pages.launch({"route":"task","project":"P1"})
            b,_ = pages.launch({"route":"task","project":"P2"})
            self.assertNotEqual(a,b)
            self.assertNotIn("P1",a)
            self.assertIn(b"bootstrap",pages.locate(a)[0].html)
            draft,_ = pages.launch({"route":"plan","input":'{"project_id":"P1","rows":[]}'})
            self.assertEqual(pages.locate(draft)[2][3]["project_id"],"P1")
            self.assertNotIn(b"P1",pages.locate(draft)[0].html)
            with self.assertRaises(ValueError):
                pages.launch({"route":"plan","input":"[{}]"})

    def test_plan_and_progress_share_page_token(self):
        pages = Pages()
        url, _ = pages.launch({"route": "plan"})
        self.assertTrue(url.endswith("/plan/"))
        back = url.replace("/plan/", "/progress/")
        page, rest, _ = pages.locate(back)
        self.assertEqual((page.view, rest), ("progress", ""))
        task_url, _ = pages.launch({"route": "task"})
        self.assertEqual(task_url, back)
        self.assertEqual(pages.locate(task_url.replace("/progress/", "/plan/"))[0].view, "plan")
        self.assertIsNone(pages.locate(url.replace("/plan/", "/board/")))
        direct, _ = pages.launch({"route": "plan", "project": "P1"})
        self.assertTrue(direct.endswith("/plan/#project=P1"))
        task_project, _ = pages.launch({"route": "task", "project": "P1"})
        self.assertTrue(task_project.endswith("/progress/"))

    def test_query_cache(self):
        clock = [0]
        cache = QueryCache(lambda:clock[0])
        values = iter([1,2,3,4,5])
        read = lambda: cache.get("key",5,lambda:next(values),bool)
        self.assertEqual([read(),read()],[1,1])
        clock[0]=6
        self.assertEqual(read(),2)
        cache.invalidate()
        self.assertEqual(read(),3)
        cache.invalidate()
        def slow():
            cache.invalidate()
            return 11
        self.assertEqual(cache.get("key",5,slow,bool),11)
        self.assertEqual(read(),4)
        self.assertFalse(server.cacheable((200,b'{"data":{"rows":[],"pageToken":"cursor"}}')))
        self.assertFalse(server.cacheable((500,b'{}')))

    def test_config_remote_merge(self):
        import config_page
        config = {
            "metadata": {
                "chatbot": "OTER", "connector": "timus-runtime",
                "apps": {"A": {
                    "team_code": "SPMP",
                    "tables": {"sys.t": ["sys.t.id", "sys.t.del"]},
                    "table_ids": {"sys.t": "tbl1"},
                    "field_types": {"sys.t": {"sys.t.id": "Text", "sys.t.del": "Text"}},
                    "i18n": {"sys.t": {"sys.t.id": {"en": "ID"}, "sys.t.del": {"en": "Del"},
                                       "表单": {"en": "Form"}},
                             "sys.gone": {"x": {"en": "X"}}},
                    "options": {"sys.t.id": ["旧"], "sys.t.del": ["删"], "sys.gone.x": ["x"]},
                    "option_i18n": {"sys.t.id": {"旧": {"en": "old"}, "不存在": {"en": "x"}},
                                    "sys.t.del": {"删": {"en": "del"}}},
                    "roles": {"sys.t": {"id": "sys.t.id", "bad": "sys.t.del"}, "sys.gone": {"id": "x"}},
                    "members": {"张三": "ou_1"},
                    "sources": {"sys.t": "T", "sys.t.id": "S.ID", "sys.t.del": "S.Del", "sys.gone": "Gone"},
                    "pending": [],
                }},
            },
            "init": {"billing_item": {"id": "TJF-1", "name": "计费项"}},
        }
        config_page.merge_remote(config, "A", [{"id": "tbl1", "name": "T", "fieldConfigList": [
            {"name": "S.ID", "type": "SingleSelect",
             "property": {"options": [{"name": "新"}, {"name": "旧"}, {"name": "旧"}]}},
        ]}])
        app = config["metadata"]["apps"]["A"]
        self.assertEqual(app["tables"], {"sys.t": ["sys.t.id"]})
        self.assertEqual(app["field_types"], {"sys.t": {"sys.t.id": "SingleSelect"}})
        self.assertEqual(app["options"], {"sys.t.id": ["旧", "新"]})
        self.assertEqual(app["i18n"], {"sys.t": {"sys.t.id": {"en": "ID"}, "表单": {"en": "Form"}}})
        self.assertEqual(app["option_i18n"], {"sys.t.id": {"旧": {"en": "old"}}})
        self.assertEqual(app["roles"], {"sys.t": {"id": "sys.t.id"}})
        self.assertEqual(app["members"], {"张三": "ou_1"})
        self.assertEqual(app["sources"], {"sys.t.id": "S.ID", "sys.t": "T"})
        self.assertEqual(app["pending"], [])
        self.assertEqual(config["init"]["billing_item"]["id"], "TJF-1")
        # Unknown field added remotely: create an unknown_ placeholder and flag it pending
        config_page.merge_remote(config, "A", [{"id": "tbl1", "name": "T", "fieldConfigList": [
            {"name": "S.ID", "type": "Text"},
            {"name": "S.新增", "type": "Text"},
        ]}])
        app = config["metadata"]["apps"]["A"]
        new_key = next(k for k in app["tables"]["sys.t"] if k.startswith("sys.t.unknown_"))
        self.assertEqual(app["sources"][new_key], "S.新增")
        self.assertIn(new_key, app["pending"])

    def test_diagnostics(self):
        with tempfile.TemporaryDirectory() as tmp:
            record(tmp,"org",15,True,{"page_hit":True})
            record(tmp,"org",10,True,{"page_hit":True})
            self.assertEqual(summarize(tmp)["org"],{"samples":2,"avg_ms":12.5,"p95_ms":15})

    def test_upstream_requests_ignore_env_proxy(self):
        import urllib.request
        import config_page
        import timus_api
        with patch.dict(os.environ, HTTP_PROXY="http://127.0.0.1:9", HTTPS_PROXY="http://127.0.0.1:9"):
            default = [handler for handler in urllib.request.build_opener().handlers
                       if isinstance(handler, urllib.request.ProxyHandler)]
            self.assertTrue(default)
            for opener in (timus_api.OPENER, config_page.OPENER):
                proxies = [handler for handler in opener.handlers
                           if isinstance(handler, urllib.request.ProxyHandler)]
                self.assertEqual(proxies, [])


class MockServiceTests(unittest.TestCase):
    def setUp(self):
        self.service=server.LocalServer(("127.0.0.1",0),server.Handler)
        self.service.host="127.0.0.1:"+str(self.service.server_port)
        self.service.token="test-only"
        self.service.settings=server.settings_stamp()
        self.service.pages=Pages()
        self.service.write_lock=threading.Lock()
        self.thread=threading.Thread(target=self.service.serve_forever,args=(.02,))
        self.thread.start()

    def tearDown(self):
        self.service.shutdown()
        self.thread.join()
        self.service.server_close()

    def request(self,key,table,op="page",origin=None,record=None):
        url=self.service.pages.launch({"route":key})[0]
        conn=HTTPConnection(self.service.host,timeout=4)
        try:
            headers={"Content-Type":"application/json","Origin":origin or "http://"+self.service.host}
            body=json.dumps({"appName":"SPMP","tableName":table,"record":record if record is not None else {}})
            conn.request("POST",url+server.API_PREFIX+op,body,headers)
            response=conn.getresponse()
            response.read()
            return response.status
        finally:
            conn.close()

    def get(self, path):
        conn=HTTPConnection(self.service.host,timeout=4)
        try:
            conn.request("GET",path)
            response=conn.getresponse()
            response.read()
            return response.status,response.getheader("Location")
        finally:
            conn.close()

    @requires_real_pack
    def test_nav_redirect(self):
        status,location=self.get("/go?route=org")
        self.assertEqual(status,302)
        self.assertTrue(location.startswith("http://"+self.service.host+"/"))
        self.assertIn("/organization/",location)
        self.assertIn("/progress/",self.get("/go?route=task")[1])
        self.assertEqual(self.get("/go?route=nope")[0],404)
        self.assertEqual(self.get("/go?route=notify")[0],404)
        self.assertEqual(self.get("/go")[0],404)

    @requires_real_pack
    @patch("server.upstream_post", return_value=(200,b'{"data":{"rows":[]}}',{}))
    def test_policy_and_cache(self,upstream):
        self.assertEqual(self.request("todo","sys.todo",origin="https://example.invalid"),403)
        self.assertEqual(self.request("analysis","sys.due","add"),403)
        self.assertEqual(self.request("org","sys.member","add"),403)
        self.assertEqual(self.request("org","sys.member","delete"),403)
        self.assertEqual(self.request("task","sys.customer"),403)
        upstream.assert_not_called()
        for _ in range(2):
            self.assertEqual(self.request("todo","sys.todo"),200)
        self.assertEqual(self.request("todo","sys.todo","add",
                                      record={"payloadFieldList": [
                                          {"name": "sys.todo.task", "value": [{"text": "Queue task", "type": "text"}]}]}),200)
        self.assertEqual(self.request("analysis","sys.due"),200)
        # Every read and write stays in the local SQLite store; the platform is only a sync mirror.
        upstream.assert_not_called()

    def test_bootstrap_error_messages(self):
        url = self.service.pages.launch({"route": "task"})[0]

        def fetch(path):
            conn = HTTPConnection(self.service.host, timeout=4)
            try:
                conn.request("GET", path)
                response = conn.getresponse()
                return response.status, json.loads(response.read())
            finally:
                conn.close()

        with patch.object(self.service.pages, "bootstrap",
                          side_effect=RuntimeError("query failed 签约项目: cannot reach the platform (refused)")):
            status, body = fetch(url + "bootstrap")
        self.assertEqual(status, 502)
        self.assertIn("cannot reach the platform", body["errorMessage"])
        with tempfile.TemporaryDirectory() as tmp, \
                patch.object(server, "state_dir", return_value=tmp), \
                patch.object(self.service.pages, "bootstrap", side_effect=KeyError("boom")):
            status, body = fetch(url + "bootstrap")
            self.assertEqual(status, 500)
            self.assertIn("internal service error", body["errorMessage"])
            self.assertIn("KeyError", (Path(tmp) / "server.log").read_text(encoding="utf-8"))

    @requires_real_pack
    def test_config_page_read_write(self):
        import config_page
        with tempfile.TemporaryDirectory() as tmp:
            pack = Path(tmp) / "timus-team.yaml"
            pack.write_bytes(default_pack_path().read_bytes())
            with patch.object(config_page, "PACK", pack):
                url = self.service.pages.launch({"route": "config"})[0]
                conn = HTTPConnection(self.service.host, timeout=4)
                try:
                    conn.request("GET", url)
                    response = conn.getresponse()
                    html = response.read()
                    self.assertEqual(response.status, 200)
                    self.assertNotIn(b"__DATA_JSON__", html)
                    self.assertIn(b"window.__TIMUS_LOCAL__=true", html)
                    self.assertIn(b"config/sync", html)
                    self.assertIn("同步远端".encode("utf-8"), html)
                    conn.request("GET", url + "config/load")
                    response = conn.getresponse()
                    state = json.loads(response.read())
                    self.assertEqual(response.status, 200)
                    self.assertEqual(state["config"]["init"]["billing_item"]["id"], "TJF-400")
                    version = state["version"]
                    original = pack.read_text(encoding="utf-8")
                    bad = json.loads(json.dumps(state["config"]))
                    bad["init"]["billing_item"]["id"] = ""
                    status, _ = self._post(url + "config/save", {"config": bad, "version": version})
                    self.assertEqual(status, 400)
                    self.assertEqual(pack.read_text(encoding="utf-8"), original)
                    good = json.loads(json.dumps(state["config"]))
                    good["init"]["billing_item"]["name"] = "测试计费项"
                    status, _ = self._post(url + "config/save", {"config": good, "version": "stale"})
                    self.assertEqual(status, 409)
                    status, _ = self._post(url + "config/save", {"config": good, "version": version},
                                           origin="https://example.invalid")
                    self.assertEqual(status, 403)
                    status, body = self._post(url + "config/save", {"config": good, "version": version})
                    self.assertEqual(status, 200, body)
                    saved = json.loads(body)
                    self.assertNotEqual(saved["version"], version)
                    self.assertEqual(config_page.state()["config"]["init"]["billing_item"]["name"], "测试计费项")
                    status, _ = self._post(url + "config/save", {"config": good, "version": version})
                    self.assertEqual(status, 409)
                    status, _ = self._post(url + server.API_PREFIX + "add", {"appName": "SPMP", "tableName": "待办任务", "record": {}})
                    self.assertEqual(status, 404)
                finally:
                    conn.close()

    @requires_real_pack
    def test_config_page_sync(self):
        import config_page
        with tempfile.TemporaryDirectory() as tmp:
            pack = Path(tmp) / "timus-team.yaml"
            pack.write_bytes(default_pack_path().read_bytes())
            db = Path(tmp) / "sync.sqlite"
            with patch.object(config_page, "PACK", pack), \
                    patch.dict(os.environ, TIMUS_SQLITE_PATH=str(db)):
                url = self.service.pages.launch({"route": "config"})[0]
                state = config_page.state()
                version = state["version"]
                app = state["config"]["metadata"]["apps"]["03.SPMP.TIMUS"]
                remote = []
                for table, fields in app["tables"].items():
                    items = []
                    for field in fields:
                        item = {"id": "fld-" + field, "name": app["sources"][field],
                                "type": app["field_types"][table][field], "required": False}
                        if item["type"] == "SingleSelect":
                            item["property"] = {"options": [
                                {"id": "opt-" + str(i), "name": name}
                                for i, name in enumerate(app["options"].get(field, []))]}
                        items.append(item)
                    remote.append({"id": app["table_ids"][table], "name": app["sources"][table], "fieldConfigList": items})
                plan = next(item for item in remote if item["name"] == "项目计划")
                plan["fieldConfigList"].append({"id": "fld-new", "name": "S.同步测试", "type": "Text"})
                signed = next(item for item in remote if item["name"] == "签约项目")
                status_field = next(f for f in signed["fieldConfigList"] if f["name"] == "S.状态")
                status_field["property"]["options"].append({"id": "opt-new", "name": "待启动"})
                original = pack.read_text(encoding="utf-8")
                connector = {"base": "https://remote.invalid", "token": "mock-token"}
                def fake_post(base, token, path, payload):
                    if path == config_page.REMOTE_SYNC_PATH:
                        return {"traceId": "-"}
                    if path == config_page.REMOTE_INFO_PATH:
                        return {"data": {"tableConfigList": remote}}
                    if path.startswith(config_page.REMOTE_PAGE_PATH):
                        return {"data": {"rows": [], "total": 0}}
                    raise AssertionError(path)
                with patch.object(config_page, "read_connector", return_value=connector), \
                        patch.object(config_page, "_post_json", side_effect=fake_post) as post:
                    status, _ = self._post(url + "config/sync", {"version": "stale", "app": "03.SPMP.TIMUS"})
                    self.assertEqual(status, 409)
                    self.assertEqual(post.call_count, 0)
                    status, _ = self._post(url + "config/sync", {"version": version, "app": "03.SPMP.TIMUS"},
                                           origin="https://example.invalid")
                    self.assertEqual(status, 403)
                    status, body = self._post(url + "config/sync", {"version": version, "app": "03.SPMP.TIMUS"})
                    self.assertEqual(status, 200, body)
                    result = json.loads(body)
                    self.assertNotEqual(result["version"], version)
                    self.assertEqual(result["summary"]["tables"], len(remote))
                    self.assertEqual(result["summary"]["db"], str(db))
                    synced = result["config"]["metadata"]["apps"]["03.SPMP.TIMUS"]
                    new_key = next(k for k in synced["tables"]["sys.plan"] if k.startswith("sys.plan.unknown_"))
                    self.assertEqual(synced["sources"][new_key], "S.同步测试")
                    self.assertEqual(synced["field_types"]["sys.plan"][new_key], "Text")
                    self.assertIn(new_key, synced["pending"])
                    self.assertIn("待启动", synced["options"]["sys.project.status"])
                    self.assertEqual(synced["members"], app["members"])
                    self.assertEqual(result["config"]["init"], state["config"]["init"])
                    self.assertEqual(post.call_args_list[0].args[2], config_page.REMOTE_SYNC_PATH)
                    self.assertEqual(post.call_args_list[0].args[3], {"teamCode": "SPMP"})
                    self.assertEqual(post.call_args_list[1].args[2], config_page.REMOTE_INFO_PATH)
                    # Metadata sync never requests data pages.
                    self.assertEqual(len(post.call_args_list), 2)
                    self.assertNotEqual(pack.read_text(encoding="utf-8"), original)
                    status, _ = self._post(url + "config/sync", {"version": version, "app": "03.SPMP.TIMUS"})
                    self.assertEqual(status, 409)
                    post.side_effect = config_page.RemoteError("远端接口返回 HTTP 500")
                    changed = pack.read_text(encoding="utf-8")
                    status, body = self._post(url + "config/sync", {"version": result["version"], "app": "03.SPMP.TIMUS"})
                    self.assertEqual(status, 502)
                    self.assertIn("HTTP 500", json.loads(body)["errorMessage"])
                    self.assertEqual(pack.read_text(encoding="utf-8"), changed)

    def test_config_init_endpoint(self):
        import config_page
        with tempfile.TemporaryDirectory() as tmp:
            pack = Path(tmp) / "timus-team.yaml"
            pack.write_bytes(default_pack_path().read_bytes())
            db = Path(tmp) / "init.sqlite"
            with patch.object(config_page, "PACK", pack), \
                    patch.dict(os.environ, TIMUS_SQLITE_PATH=str(db)):
                url = self.service.pages.launch({"route": "config"})[0]
                version = config_page.state()["version"]
                with patch.object(config_page, "initialize", return_value={
                        "ok": True, "before": {"total": 3}, "after": {"total": 5},
                        "summary": {"tables": 18}, "backup": str(db) + ".pre-init-1"}) as initialize:
                    status, body = self._post(url + "config/init", {"version": version})
                    self.assertEqual(status, 200, body)
                    self.assertEqual(json.loads(body)["after"]["total"], 5)
                    initialize.assert_called_once_with(version)
                with patch.object(config_page, "initialize", return_value={
                        "ok": False, "stage": "local", "error": "remote sync is off"}):
                    status, body = self._post(url + "config/init", {"version": version})
                    self.assertEqual(status, 400)
                    self.assertIn("remote sync is off", json.loads(body)["errorMessage"])
                with patch.object(config_page, "initialize", return_value={
                        "ok": False, "stage": "remote", "error": "connector down"}):
                    status, body = self._post(url + "config/init", {"version": version})
                    self.assertEqual(status, 502)
                    self.assertIn("connector down", json.loads(body)["errorMessage"])
                status, _ = self._post(url + "config/init", {"version": version},
                                       origin="https://example.invalid")
                self.assertEqual(status, 403)
                # A stale config version never reaches the wipe.
                with patch.object(config_page, "initialize", wraps=config_page.initialize):
                    status, _ = self._post(url + "config/init", {"version": "stale"})
                    self.assertEqual(status, 409)
                # The endpoint belongs to the config page only.
                other = self.service.pages.launch({"route": "task"})[0]
                status, _ = self._post(other + "config/init", {"version": version})
                self.assertEqual(status, 404)

    @requires("remote_config")
    def test_config_token_mask_and_reveal(self):
        import config_page
        import remote_config
        self.assertEqual(remote_config.mask("abcdefghijklmnop"), "abc****mnop")
        self.assertEqual(remote_config.mask("short"), "****")
        self.assertEqual(remote_config.mask(""), "")
        with tempfile.TemporaryDirectory() as tmp:
            pack = Path(tmp) / "timus-team.yaml"
            pack.write_bytes(default_pack_path().read_bytes())
            conn = Path(tmp) / "connection.json"
            conn.write_text(json.dumps({"base_url": "https://remote.invalid", "token": "abcdefghijklmnop"}),
                            encoding="utf-8")
            with patch.object(config_page, "PACK", pack), \
                    patch.dict(os.environ, TIMUS_CONNECTION_FILE=str(conn)):
                # The page state only ever carries the mask.
                self.assertNotIn("abcdefghijklmnop", json.dumps(config_page.state()))
                self.assertEqual(config_page.state()["remote"]["token"], "abc****mnop")
                url = self.service.pages.launch({"route": "config"})[0]
                status, body = self._get(url + "config/remote/token")
                self.assertEqual(status, 200, body)
                self.assertEqual(json.loads(body)["token"], "abcdefghijklmnop")
                # The route belongs to the config page only.
                other = self.service.pages.launch({"route": "task"})[0]
                status, _ = self._get(other + "config/remote/token")
                self.assertEqual(status, 404)

    def _get(self, path):
        conn = HTTPConnection(self.service.host, timeout=4)
        try:
            conn.request("GET", path)
            response = conn.getresponse()
            return response.status, response.read()
        finally:
            conn.close()

    def _post(self, path, body, origin=None, content_type="application/json"):
        conn = HTTPConnection(self.service.host, timeout=4)
        try:
            headers = {"Content-Type": content_type, "Origin": origin or "http://" + self.service.host}
            conn.request("POST", path, json.dumps(body), headers)
            response = conn.getresponse()
            return response.status, response.read()
        finally:
            conn.close()


@requires_real_pack
class LaunchTests(unittest.TestCase):
    def test_concurrent_start_reuse_legacy_and_recovery(self):
        import concurrent.futures
        import client
        children = []
        spawn = subprocess.Popen

        def track(*a, **kw):
            proc = spawn(*a, **kw)
            children.append(proc)
            return proc

        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {
            "TMPDIR":folder, "API_BASE_URL":"https://example.invalid", "CLIENT_TOKEN":"test-only"
        }):
            state = client.state_dir()
            try:
                def launch(key):
                    result, reused = client.launch(state, {"route":key})
                    return result["url"], reused

                with patch.object(subprocess, "Popen", side_effect=track):
                    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
                        results = list(pool.map(launch, ["org","todo","todo","todo"]))
                self.assertEqual(len(children),1)
                self.assertEqual(sum(not reused for _,reused in results),1)
                self.assertEqual(len({urlsplit(url).port for url,_ in results}),1)
                self.assertEqual(results[2][0], results[3][0])
                legacy = subprocess.check_output(
                    [sys.executable, str(ROOT/"skills/timus-app-data/scripts/open_page.py"),"master"],
                    text=True, timeout=10).strip()
                self.assertEqual(legacy, results[0][0])
                children[0].terminate()
                children[0].wait(timeout=5)
                with patch.object(subprocess, "Popen", side_effect=track):
                    url, reused = launch("todo")
                    self.assertFalse(reused)
                    self.assertNotEqual(url,results[2][0])
                self.assertEqual(len(children),2)
            finally:
                for proc in children:
                    if proc.poll() is None:
                        proc.terminate()
                        proc.wait(timeout=5)
