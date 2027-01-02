# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""In-memory page generation and per-view access policy."""
from types import SimpleNamespace
from collections import OrderedDict
import hashlib
import json
from pathlib import Path
import secrets
import threading
from urllib.parse import quote, urlencode

from cache import QueryCache, TTL
from router import ROOT, registry

try:
    from vaultfs import activate as _vault_activate
    _vault_activate()
except ImportError:
    pass

SKILLS = Path(ROOT) / "skills"
DATA = SKILLS / "timus-app-data"
from ext import activate as _activate_modules
_activate_modules()
import build_page as build
import config_page
import page_i18n
import page_nav
import page_theme
import directory_policy
import finance_pages
import project_pages
from build_html import local_html, render_html
from skill_files import load_builder

DIRECTORY = ("organization", "members")
PROJECT = ("plan", "progress")
ACTIONS = {"page", "add", "edit", "delete"}


ROUTES = Path(ROOT, "config", "routes.yaml")


def stamp(path):
    info = path.stat()
    return info.st_mtime_ns, info.st_size, info.st_ino


def assets(skill, view):
    base = SKILLS / skill
    paths = [base / "assets", base / "references"]
    shared = [DATA / "assets/api.js"]
    if view in ("channel", "customer"):
        paths.append(DATA / "assets/customer")
    if view in DIRECTORY:
        shared.extend((DATA / "assets").glob("directory.*"))
    if view in PROJECT:
        shared.append(DATA / "assets/bootstrap.js")
    if view == "config":
        paths.append(DATA / "assets/config")
    if view in finance_pages.PAGES:
        paths.append(finance_pages.ASSETS)
    shared.extend(page_i18n.assets())
    for folder in paths:
        if folder.is_dir():
            shared.extend(p for p in folder.iterdir() if p.suffix in {".tpl", ".js", ".css", ".yaml"})
    return tuple((p, stamp(p)) for p in sorted(shared))


def inject_page(html, pack, view):
    """Shared page injection: theme first (data-theme), then i18n dictionary, then left navigation."""
    page = page_i18n.inject(page_theme.inject(html, pack), pack)
    return page_nav.inject(page, registry()[0], view, page_i18n.pack_lang(pack))


class Page:
    def __init__(self, view, skill, pack):
        self.view = view
        self.pack = pack
        self.team = pack["apps"][build.APP]["team_code"]
        self.writes = {}
        self.deletes = set()
        if view == "config":
            self.tables = set()
            self.html = inject_page(local_html(config_page.render(config_page.state())), pack, view)
            return
        if view in finance_pages.PAGES:
            self.writes = finance_pages.writes(view, pack["apps"][build.APP])
            self.tables = finance_pages.tables(view)
            self.html = inject_page(finance_pages.render(view, pack).encode(), pack, view)
            return
        if view in PROJECT:
            self.html = inject_page(local_html(project_pages.shell(view, self.team)), pack, view)
            return
        if view == "cascade":
            board = load_builder(skill)
            cfg, self.writes = board.load_board(pack=pack)
            self.deletes = {t for t, _ in self.writes}
            self.tables = self.deletes | {cfg["project"]["contract_table"]}
            self.html = inject_page(local_html(board.render_html(cfg, board.DEFAULT_TEMPLATE)), pack, view)
            return
        payload = build.BUILDERS[view](SimpleNamespace(title=build.TITLES[view]), pack)
        self.html = inject_page(local_html(render_html(payload, str(build.TEMPLATES[view]))), pack, view)
        if view in DIRECTORY:
            self.directory = payload["master"]
            self.tables = {build.UNIT, build.MEMBER}
        elif view == "project":
            self.tables = {build.CUSTOMER, build.PROJECT, build.UNIT, finance_pages.PRICE, finance_pages.DUE}
            finance_writes = finance_pages.writes("pricing", pack["apps"][build.APP])
            ledger_writes = finance_pages.writes("receivable", pack["apps"][build.APP])
            pfields = payload["cards"]["project"]["fields"]
            self.writes = {
                (build.PROJECT, "add"): {pfields[k] for k in ("customer_id", "project", "unit_id", "status", "note") if k in pfields},
                (build.PROJECT, "edit"): {pfields[k] for k in ("customer_id", "project", "unit_id", "status", "note") if k in pfields},
                (finance_pages.PRICE, "add"): finance_writes[finance_pages.PRICE, "add"],
                (finance_pages.PRICE, "edit"): finance_writes[finance_pages.PRICE, "edit"],
                (finance_pages.DUE, "add"): ledger_writes[finance_pages.DUE, "add"],
            }
        elif view in ("channel", "customer"):
            self.tables = {build.CHANNEL, build.CUSTOMER}
            self.channel_field = payload["cards"]["customer"]["fields"]["channel_id"]
            if view == "customer":
                self.tables.update({build.PROJECT, build.UNIT})
                self.deletes = {build.PROJECT}
            self.writes = build.customer_writes(payload["cards"])
            if view == "customer":
                key = (finance_pages.PRICE, "add")
                self.tables.add(finance_pages.PRICE)
                self.writes[key] = finance_pages.writes("pricing", pack["apps"][build.APP])[key]
                ledger_key = (finance_pages.DUE, "add")
                self.tables.add(finance_pages.DUE)
                self.writes[ledger_key] = finance_pages.writes("receivable", pack["apps"][build.APP])[ledger_key]
        elif view == "defect":
            self.tables = {build.DEFECT, build.TASK, build.PROJECT, build.MEMBER}
            fields = payload["defect"]["fields"]
            self.writes = {
                (build.DEFECT, "add"): {fields[k] for k in ("task_id", "level", "bug", "description")},
                (build.DEFECT, "edit"): {fields[k] for k in
                                         ("bug", "task_id", "project", "level", "status", "assignee", "description")
                                         if k in fields},
            }
        elif view == "board":
            self.tables = {build.TODO, build.UNIT, build.MEMBER}
        else:
            raise ValueError("unknown page")

    def allowed(self, op, data):
        if self.view == "config":
            return False
        if not isinstance(data, dict) or not isinstance(data.get("record"), dict) or op not in ACTIONS:
            return False
        if self.view in DIRECTORY:
            directory_policy.authorize(self.view, op, data, self.directory)
            return True
        if self.view in PROJECT:
            return project_pages.allowed(self.view, self.team, op, data)
        table = data.get("tableName")
        if data.get("appName") != self.team or table not in self.tables:
            return False
        if op == "page":
            return True
        if self.view == "board":
            return table == build.TODO
        record = data["record"]
        if op in ("edit", "delete") and not record.get("id"):
            return False
        if op == "delete":
            return table in self.deletes and set(record) == {"id"}
        names = self.writes.get((table, op), ())
        fields = record.get("payloadFieldList")
        if self.view in ("customer", "channel") and table == build.CUSTOMER and op == "add":
            if not isinstance(fields, list):
                return False
            links = [f.get("value") for f in fields if isinstance(f, dict) and f.get("name") == self.channel_field]
            if len(links) != 1 or not isinstance(links[0], list) or len(links[0]) != 1:
                return False
            link = links[0][0]
            if not isinstance(link, dict) or not isinstance(link.get("text"), str) or not link["text"].strip():
                return False
        return isinstance(fields, list) and bool(fields) and all(
            isinstance(f, dict) and f.get("name") in names and f.get("value") is not None for f in fields)


class Pages:
    def __init__(self):
        self.lock = threading.RLock()
        self.queries = QueryCache()
        self.pack_stamp = None
        self.cached = {}
        self.sessions = OrderedDict()
        self.tokens = {}
        self.hits = self.misses = 0

    def page(self, key, *, check_assets=True):
        with self.lock:
            spec = registry()[0][key]
            current = stamp(build.PACK)
            if self.pack_stamp != current:
                self.pack = build.load_pack(str(build.PACK), build.APP)
                self.pack_stamp = current
                self.cached.clear()
                self.queries.invalidate()
            pair = self.cached.get(key)
            if pair and not check_assets and pair[0][:2] == (spec["skill"], spec["view"]):
                return pair[1], True
            signature = (spec["skill"], spec["view"], stamp(ROUTES), assets(spec["skill"], spec["view"]))
            if pair and signature == pair[0]:
                self.hits += 1
                return pair[1], True
            page = Page(spec["view"], spec["skill"], self.pack)
            self.cached[key] = (signature, page)
            self.misses += 1
            return page, False

    def launch(self, request):
        key = request["route"]
        project = request.get("project", "")
        target_project = project
        raw = request.get("input")
        prefetch = not request.get("no_prefetch")
        if request.get("refresh"):
            self.queries.invalidate()
        shared = "task" if key in ("task", "plan") else key
        signature = (shared, project, prefetch,
                     hashlib.sha256(raw.encode()).digest() if raw is not None else None)
        with self.lock:
            page, hit = self.page(key)
            token = self.sessions.get(signature)
            if not token:
                data = {}
                if raw is not None:
                    if key != "plan":
                        raise ValueError("import is only supported for project plans")
                    builder = load_builder("manage-project-plan")
                    data = builder.parse_input(raw)
                    if isinstance(data, list):
                        data = {"rows": data}
                    if not isinstance(data, dict) or not isinstance(data.get("rows", []), list):
                        raise ValueError("project plan must contain a rows array")
                    selected = str(data.get("project_id") or data.get("sys.project.project_id") or "")
                    if selected and project and selected != project:
                        raise ValueError("input data does not match the specified project ID")
                    data = {"project_id": selected,
                            "rows": sorted(builder.normalize(data.get("rows", [])), key=lambda r:r["优先级"])}
                    if key == "plan" and selected:
                        target_project = selected
                token = secrets.token_urlsafe(24)
                self.sessions[signature] = token
                self.tokens[token] = (signature[0], project, prefetch, data)
                if len(self.sessions) > 128:
                    _, old = self.sessions.popitem(last=False)
                    self.tokens.pop(old, None)
            self.sessions.move_to_end(signature)
        query = {key: request[key] for key in ("unit", "create") if request.get(key)}
        url = f"/{token}/{page.view}/" + ("?"+urlencode(query) if query else "")
        if key == "plan" and target_project:
            url += "#project=" + quote(str(target_project), safe="")
        return url, hit

    def locate(self, path):
        parts = path.split("/", 3)
        if len(parts) != 4:
            return None
        _, token, view, rest = parts
        with self.lock:
            session = self.tokens.get(token)
            if not session:
                return None
            key = session[0]
            if key == "task" and view == "plan":
                key = "plan"
            page, _ = self.page(key, check_assets=not rest)
            if page.view != view:
                return None
            return page, rest, session

    def bootstrap(self, page, session):
        import timus_api

        def fetch(team, table, query, fields):
            key = (team, table, json.dumps([query, fields], sort_keys=True))
            return self.queries.get(key, TTL.get(table, 0),
                                    lambda: timus_api.fetch_all(team, table, query, fields),
                                    lambda result: len(result) <= 1000)
        _, project, prefetch, data = session
        _, payload = project_pages.bootstrap(page.view, project, data, prefetch, pack=page.pack, fetch=fetch)
        return payload
