#!/usr/bin/env python3
"""Data backend: Timus Runtime gateway or a local SQLite database.

Both backends serve the lowcode record protocol with sys.* keys so pages and scripts stay unchanged.
Lookup fields are resolved through metadata relations and Formula fields through declared expressions.
"""
from __future__ import annotations

import datetime
import functools
import hashlib
import json
import os
import re
import sqlite3
import uuid
from pathlib import Path
from typing import Any, Callable
from urllib.parse import parse_qs, quote

from pack_lib import (
    DATA_SOURCES, DEFAULT_DATA_SOURCE, DEFAULT_SQLITE_PATH, PackError,
    key_of_source, load_config, source_of,
)

HERE = Path(__file__).resolve().parent
PACK = HERE.parent / "references" / "timus-team.yaml"
ROOT = HERE.parents[2]
APP = "03.SPMP.TIMUS"
DEFAULT_PAGE_SIZE = 20


class BackendError(Exception):
    """Backend request failure with an HTTP-like status for the local service."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


class FormulaError(ValueError):
    pass


# ---------------------------------------------------------------- config helpers

_CONFIG_CACHE: dict[str, tuple[tuple[int, int], dict[str, Any]]] = {}


def load_config_cached(path: str | Path | None = None) -> dict[str, Any]:
    target = Path(path or PACK).expanduser().resolve()
    info = target.stat()
    stamp = (info.st_mtime_ns, info.st_size)
    cached = _CONFIG_CACHE.get(str(target))
    if cached and cached[0] == stamp:
        return cached[1]
    config = load_config(str(target))
    _CONFIG_CACHE[str(target)] = (stamp, config)
    return config


def _as_config(obj: Any) -> dict[str, Any]:
    if isinstance(obj, dict) and isinstance(obj.get("metadata"), dict):
        return obj
    source = obj if isinstance(obj, dict) else {}
    return {"metadata": {"apps": source.get("apps") or {}}, "init": dict(source.get("init") or {})}


def data_source(config: Any) -> str:
    """Retired selector; every read/write now goes through the local SQLite store."""
    return "sqlite"


def sync_settings(config: Any) -> dict[str, Any]:
    """init.sync with legacy init.data_source mapping and safe defaults."""
    init = (_as_config(config).get("init") or {}) if isinstance(config, dict) else {}
    raw = init.get("sync")
    raw = raw if isinstance(raw, dict) else {}

    def flag(value: Any, default: bool) -> bool:
        if value is None or str(value).strip() == "":
            return default
        return str(value).strip().lower() in ("true", "1", "yes", "on")

    def number(value: Any, default: int, low: int, high: int) -> int:
        try:
            parsed = int(float(str(value).strip()))
        except (TypeError, ValueError):
            parsed = default
        return min(high, max(low, parsed))

    legacy = str(init.get("data_source") or "").strip().lower()
    conflict = str(raw.get("conflict") or "field-lww").strip().lower()
    prefix = str(raw.get("local_prefix") or "L-").strip() or "L-"
    return {
        "enabled": flag(raw.get("enabled"), legacy == "timus-runtime"),
        "pull_interval": number(raw.get("pull_interval"), 30, 5, 3600),
        "batch": number(raw.get("batch"), 50, 1, 200),
        "local_prefix": prefix[:8],
        "conflict": conflict if conflict in ("field-lww", "remote-wins") else "field-lww",
    }


def sync_enabled(config: Any) -> bool:
    return bool(sync_settings(config)["enabled"])


def sqlite_path(config: Any) -> Path:
    override = os.environ.get("TIMUS_SQLITE_PATH", "").strip()
    init = (_as_config(config).get("init") or {}) if isinstance(config, dict) else {}
    raw = override or str(init.get("sqlite_path") or "").strip() or DEFAULT_SQLITE_PATH
    path = Path(raw).expanduser()
    if not path.is_absolute():
        path = ROOT / path
    return path


def sqlite_backend(pack: Any, path: Path | None = None) -> "SqliteBackend":
    return SqliteBackend(_as_config(pack), path)


# ---------------------------------------------------------------- value helpers

def _number_text(number: float | int) -> str:
    value = float(number)
    if value.is_integer():
        return str(int(value))
    return ("%.6f" % value).rstrip("0").rstrip(".")


def value_text(value: Any) -> str:
    """Flatten platform values (rich text list, user list, formula wrapper) into display text."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return _number_text(value)
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return "".join(value_text(part) for part in value)
    if isinstance(value, dict):
        if "value" in value:
            return value_text(value["value"])
        for key in ("text", "name", "en_name", "id"):
            if key in value and value[key] is not None:
                return str(value[key])
    return str(value)


_DATE_RE = re.compile(r"^(\d{4})-(\d{1,2})-(\d{1,2})")


def _as_date(value: Any) -> datetime.date | None:
    if isinstance(value, datetime.datetime):
        return value.date()
    if isinstance(value, datetime.date):
        return value
    match = _DATE_RE.match(value_text(value).strip())
    if not match:
        return None
    try:
        return datetime.date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
    except ValueError:
        return None


def _as_number(value: Any) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = value_text(value).strip()
    if not text:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def _now() -> str:
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def payload_hash(payload: Any) -> str:
    """Stable hash of a stored record payload, used as the last-synced baseline."""
    data = payload if isinstance(payload, dict) else {}
    blob = json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------- revision queue

BACKOFF_SECONDS = (30, 60, 300, 900, 3600)


def merge_revision_op(previous: str, current: str) -> str | None:
    """Collapse two queued operations on the same record; None cancels the queue entry."""
    table = {
        ("add", "edit"): "add",
        ("add", "add"): "add",
        ("add", "delete"): None,
        ("edit", "edit"): "edit",
        ("edit", "add"): "edit",
        ("edit", "delete"): "delete",
        ("delete", "delete"): "delete",
        ("delete", "edit"): "delete",
        ("delete", "add"): "edit",
    }
    return table.get((previous, current), current)


def retry_delay(attempts: int) -> int:
    return BACKOFF_SECONDS[min(max(int(attempts), 0), len(BACKOFF_SECONDS) - 1)]


# ---------------------------------------------------------------- formula evaluator

_TOKEN_RE = re.compile(r"""
    \s*(?:
      (?P<number>\d+(?:\.\d+)?)
     |(?P<string>"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')
     |(?P<ident>[A-Za-z_][A-Za-z0-9_.]*)
     |(?P<op><=|>=|<>|!=|==|&&|\|\||[+\-*/%(),<>=!&])
    )
""", re.VERBOSE)


def _tokenize(expression: str) -> list[tuple[str, str]]:
    tokens: list[tuple[str, str]] = []
    index, size = 0, len(expression)
    while index < size:
        match = _TOKEN_RE.match(expression, index)
        if not match:
            if expression[index:].strip() == "":
                break
            raise FormulaError("unsupported token near: " + expression[index:index + 20])
        index = match.end()
        kind = match.lastgroup or ""
        tokens.append((kind, match.group(kind)))
    tokens.append(("eof", ""))
    return tokens


class _FormulaParser:
    def __init__(self, tokens: list[tuple[str, str]], resolve: Callable[[str], Any]):
        self.tokens = tokens
        self.pos = 0
        self.resolve = resolve

    def peek(self) -> tuple[str, str]:
        return self.tokens[self.pos]

    def take(self) -> tuple[str, str]:
        token = self.tokens[self.pos]
        self.pos += 1
        return token

    def accept(self, value: str) -> bool:
        if self.peek()[1] == value:
            self.pos += 1
            return True
        return False

    def expect(self, value: str) -> None:
        if not self.accept(value):
            raise FormulaError("expected '{}' but found '{}'".format(value, self.peek()[1]))

    def parse(self) -> Any:
        value = self.or_expr()
        if self.peek()[0] != "eof":
            raise FormulaError("unexpected token: " + self.peek()[1])
        return value

    def or_expr(self) -> Any:
        value = self.and_expr()
        while self.peek()[1] in ("||", "OR"):
            self.take()
            right = self.and_expr()
            value = _truthy(value) or _truthy(right)
        return value

    def and_expr(self) -> Any:
        value = self.comparison()
        while self.peek()[1] in ("&&", "AND"):
            self.take()
            right = self.comparison()
            value = _truthy(value) and _truthy(right)
        return value

    def comparison(self) -> Any:
        left = self.additive()
        op = self.peek()[1]
        if op in ("=", "==", "!=", "<>", ">", ">=", "<", "<="):
            self.take()
            right = self.additive()
            return _compare_values(left, right, op)
        return left

    def additive(self) -> Any:
        value = self.multiplicative()
        while self.peek()[1] in ("+", "-"):
            op = self.take()[1]
            right = self.multiplicative()
            value = _add_values(value, right, op)
        return value

    def multiplicative(self) -> Any:
        value = self.unary()
        while self.peek()[1] in ("*", "/", "%"):
            op = self.take()[1]
            right = self.unary()
            left_num, right_num = _as_number(value), _as_number(right)
            if left_num is None or right_num is None:
                raise FormulaError("arithmetic needs numeric operands")
            if op == "*":
                value = left_num * right_num
            elif op == "/":
                if right_num == 0:
                    raise FormulaError("division by zero")
                value = left_num / right_num
            else:
                value = left_num % right_num
        return value

    def unary(self) -> Any:
        op = self.peek()[1]
        if op in ("-", "!", "NOT"):
            self.take()
            operand = self.unary()
            if op == "-":
                number = _as_number(operand)
                if number is None:
                    raise FormulaError("unary minus needs a number")
                return -number
            return not _truthy(operand)
        return self.primary()

    def primary(self) -> Any:
        kind, text = self.take()
        if kind == "number":
            return float(text)
        if kind == "string":
            body = text[1:-1]
            if text[0] == '"':
                try:
                    return json.loads(text)
                except ValueError:
                    return body
            return body.replace("\\'", "'").replace("\\\\", "\\")
        if text == "(":
            value = self.or_expr()
            self.expect(")")
            return value
        if kind == "ident":
            upper = text.upper()
            if self.accept("("):
                args: list[Any] = []
                if not self.accept(")"):
                    while True:
                        args.append(self.or_expr())
                        if self.accept(")"):
                            break
                        self.expect(",")
                return _call_function(upper, args)
            if upper == "TRUE":
                return True
            if upper == "FALSE":
                return False
            if upper == "NULL":
                return None
            return self.resolve(text)
        raise FormulaError("unexpected token: " + text)


def _truthy(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return False
    if isinstance(value, (int, float)):
        return value != 0
    if isinstance(value, (datetime.date, datetime.datetime)):
        return True
    if isinstance(value, (list, dict)):
        return bool(value_text(value).strip())
    return bool(str(value).strip())


def _compare_values(left: Any, right: Any, op: str) -> bool:
    if op in ("=", "==", "!=", "<>"):
        if isinstance(left, (datetime.date, datetime.datetime)) or isinstance(right, (datetime.date, datetime.datetime)):
            ldate, rdate = _as_date(left), _as_date(right)
            equal = (ldate == rdate) if ldate and rdate else (value_text(left) == value_text(right))
        else:
            lnum, rnum = _as_number(left), _as_number(right)
            if lnum is not None and rnum is not None:
                equal = lnum == rnum
            else:
                equal = value_text(left) == value_text(right)
        return equal if op in ("=", "==") else not equal
    ldate, rdate = _as_date(left), _as_date(right)
    if ldate is not None and rdate is not None:
        a, b = ldate, rdate
    else:
        lnum, rnum = _as_number(left), _as_number(right)
        if lnum is not None and rnum is not None:
            a, b = lnum, rnum
        else:
            a, b = value_text(left).casefold(), value_text(right).casefold()
    if op == ">":
        return a > b
    if op == ">=":
        return a >= b
    if op == "<":
        return a < b
    return a <= b


def _add_values(left: Any, right: Any, op: str) -> Any:
    if op == "+" and isinstance(left, datetime.date):
        days = _as_number(right)
        if days is None:
            raise FormulaError("date arithmetic needs a number")
        value = left + datetime.timedelta(days=int(days))
        if isinstance(left, datetime.datetime):
            return datetime.datetime.combine(value, datetime.time())
        return value
    lnum, rnum = _as_number(left), _as_number(right)
    if lnum is not None and rnum is not None:
        return lnum + rnum if op == "+" else lnum - rnum
    if op == "+":
        return value_text(left) + value_text(right)
    raise FormulaError("arithmetic needs numeric operands")


def _call_function(name: str, args: list[Any]) -> Any:
    if name == "TODAY":
        if args:
            raise FormulaError("TODAY takes no arguments")
        return datetime.date.today()
    if name == "IF":
        if len(args) != 3:
            raise FormulaError("IF takes 3 arguments")
        return args[1] if _truthy(args[0]) else args[2]
    if name == "IFS":
        if not args or len(args) % 2:
            raise FormulaError("IFS takes condition/value pairs")
        for index in range(0, len(args) - 1, 2):
            if _truthy(args[index]):
                return args[index + 1]
        return ""
    if name == "AND":
        return all(_truthy(arg) for arg in args)
    if name == "OR":
        return any(_truthy(arg) for arg in args)
    if name == "NOT":
        if len(args) != 1:
            raise FormulaError("NOT takes 1 argument")
        return not _truthy(args[0])
    if name == "ISBLANK":
        if len(args) != 1:
            raise FormulaError("ISBLANK takes 1 argument")
        return value_text(args[0]).strip() == ""
    if name == "CONCAT":
        return "".join(value_text(arg) for arg in args)
    if name == "LEN":
        if len(args) != 1:
            raise FormulaError("LEN takes 1 argument")
        return float(len(value_text(args[0])))
    raise FormulaError("unknown function: " + name)


def evaluate_formula(expression: str, resolve: Callable[[str], Any]) -> Any:
    return _FormulaParser(_tokenize(expression), resolve).parse()


def formula_value_output(value: Any) -> dict[str, Any]:
    if isinstance(value, (datetime.date, datetime.datetime)):
        return {"type": "date", "value": [{"text": value.isoformat()[:10]}]}
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return {"type": "number", "value": [{"text": _number_text(value)}]}
    if isinstance(value, bool):
        return {"type": "text", "value": [{"text": "true" if value else "false"}]}
    return {"type": "text", "value": [{"text": value_text(value)}]}


# ---------------------------------------------------------------- value matching

def _matches_operator(cell: Any, operator: str, expected: Any) -> bool:
    op = (operator or "eq").lower()
    actual_text = value_text(cell).strip()
    expected_text = "" if expected is None else str(expected).strip()
    if expected_text.lower() == "today":
        expected_text = datetime.date.today().isoformat()
    if op in ("is", "isnot"):
        if expected_text == "":
            empty = actual_text == ""
            return empty if op == "is" else not empty
        return _compare_values(cell, expected_text, "=" if op == "is" else "!=")
    if op == "eq":
        return _compare_values(cell, expected_text, "=")
    if op == "neq":
        return _compare_values(cell, expected_text, "!=")
    if op in ("gt", "ge", "lt", "le"):
        return _compare_values(cell, expected_text, {"gt": ">", "ge": ">=", "lt": "<", "le": "<="}[op])
    if op == "like":
        return expected_text.casefold() in actual_text.casefold()
    if op == "nlike":
        return expected_text.casefold() not in actual_text.casefold()
    raise BackendError("unsupported query operator: " + operator)


# ---------------------------------------------------------------- SQLite backend

class _Resolver:
    """Compute derived views (lookups, formulas, user names) for one app within one request."""

    def __init__(self, backend: "SqliteBackend", conn: sqlite3.Connection, app: dict[str, Any]):
        self.backend = backend
        self.conn = conn
        self.app = app
        self.tables = app.get("tables") or {}
        self.types = app.get("field_types") or {}
        self.relations = app.get("relations") or {}
        self.formulas = app.get("formulas") or {}
        self.raw: dict[str, list[tuple[str, dict[str, Any]]]] = {}
        self.raw_by_rid: dict[str, dict[str, dict[str, Any]]] = {}
        self.views: dict[tuple[str, str], dict[str, Any]] = {}
        self.indexes: dict[tuple[str, str], dict[str, str]] = {}
        self.reverse_members = {str(v): str(k) for k, v in (app.get("members") or {}).items() if k and v}

    def raw_rows(self, table_key: str) -> list[tuple[str, dict[str, Any]]]:
        if table_key not in self.raw:
            rows = self.backend._load_rows(self.conn, table_key)
            self.raw[table_key] = rows
            self.raw_by_rid[table_key] = {rid: payload for rid, payload in rows}
        return self.raw[table_key]

    def _index(self, table_key: str, key_field: str) -> dict[str, str]:
        cache_key = (table_key, key_field)
        if cache_key not in self.indexes:
            index: dict[str, str] = {}
            for rid, payload in self.raw_rows(table_key):
                value = value_text(payload.get(key_field)).strip()
                if value and value not in index:
                    index[value] = rid
            self.indexes[cache_key] = index
        return self.indexes[cache_key]

    def view(self, table_key: str, rid: str, depth: int = 0) -> dict[str, Any]:
        cache_key = (table_key, rid)
        if cache_key in self.views:
            return self.views[cache_key]
        payload = self.raw_by_rid[table_key].get(rid) if table_key in self.raw_by_rid else None
        if payload is None:
            self.raw_rows(table_key)
            payload = self.raw_by_rid[table_key].get(rid)
        result = self._compute(table_key, rid, payload or {}, depth)
        self.views[cache_key] = result
        return result

    def _compute(self, table_key: str, rid: str, payload: dict[str, Any], depth: int) -> dict[str, Any]:
        result = dict(payload)
        if depth > 4:
            return result
        fields = self.tables.get(table_key) or []
        types = self.types.get(table_key) or {}
        # Enrich User fields with member names when only IDs were stored.
        for field_key in fields:
            if types.get(field_key) != "User":
                continue
            value = result.get(field_key)
            if isinstance(value, list):
                enriched = []
                changed = False
                for item in value:
                    if isinstance(item, dict) and item.get("id") and not (item.get("name") or item.get("text") or item.get("en_name")):
                        name = self.reverse_members.get(str(item["id"]))
                        if name:
                            item = {**item, "name": name}
                            changed = True
                    enriched.append(item)
                if changed:
                    result[field_key] = enriched
        # Resolve Lookup fields through metadata relations.
        prefix = table_key + "."
        for field_key, relation in self.relations.items():
            if not field_key.startswith(prefix):
                continue
            target_table = relation.get("table")
            target_field = relation.get("field")
            target_key = relation.get("key")
            local = relation.get("local")
            if not (target_table and target_field and target_key and local):
                continue
            if target_table not in self.tables or target_field not in (self.tables.get(target_table) or []):
                continue
            local_value = value_text(result.get(local)).strip()
            resolved = None
            if local_value:
                target_rid = self._index(target_table, target_key).get(local_value)
                if target_rid:
                    target_view = self.view(target_table, target_rid, depth + 1)
                    display = value_text(target_view.get(target_field)).strip()
                    resolved = [{"id": target_rid, "text": display}] if display else None
            if resolved is not None:
                result[field_key] = resolved
            elif local_value and value_text(result.get(field_key)).strip() == "":
                result[field_key] = [{"text": local_value}]
        # Evaluate Formula fields declared for this table.
        resolving: set[str] = set()

        def resolve_field(field_key: str) -> Any:
            if field_key in result:
                return result[field_key]
            expression = self.formulas.get(field_key)
            if expression and field_key.startswith(prefix):
                return compute_formula(field_key, expression)
            return payload.get(field_key)

        def compute_formula(field_key: str, expression: str) -> Any:
            if field_key in resolving:
                raise FormulaError("circular formula reference: " + field_key)
            resolving.add(field_key)
            try:
                value = evaluate_formula(expression, resolve_field)
            finally:
                resolving.discard(field_key)
            result[field_key] = formula_value_output(value)
            return result[field_key]

        for field_key, expression in self.formulas.items():
            if not field_key.startswith(prefix):
                continue
            try:
                compute_formula(field_key, expression)
            except FormulaError:
                continue
        return result


class SqliteBackend:
    def __init__(self, config: dict[str, Any], path: Path | None = None):
        self.config = _as_config(config)
        self.path = Path(path) if path is not None else sqlite_path(self.config)
        self.apps = self.config.get("metadata", {}).get("apps") or {}
        self.sync = sync_settings(self.config)

    # ---- storage helpers

    def _connect(self) -> sqlite3.Connection:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.path), timeout=5.0)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA busy_timeout=5000")
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS records (
                  seq INTEGER PRIMARY KEY AUTOINCREMENT,
                  rid TEXT NOT NULL UNIQUE,
                  table_key TEXT NOT NULL,
                  remote_id TEXT,
                  payload TEXT NOT NULL,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_records_table ON records(table_key, seq);
                CREATE TABLE IF NOT EXISTS counters (
                  name TEXT PRIMARY KEY,
                  value INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sync_base (
                  table_key TEXT NOT NULL,
                  remote_id TEXT NOT NULL,
                  hash TEXT NOT NULL,
                  synced_at TEXT NOT NULL,
                  PRIMARY KEY (table_key, remote_id)
                );
                CREATE TABLE IF NOT EXISTS sync_tombstone (
                  table_key TEXT NOT NULL,
                  remote_id TEXT NOT NULL,
                  deleted_at TEXT NOT NULL,
                  PRIMARY KEY (table_key, remote_id)
                );
                CREATE TABLE IF NOT EXISTS revisions (
                  revision_id TEXT PRIMARY KEY,
                  table_key TEXT NOT NULL,
                  rid TEXT NOT NULL,
                  op TEXT NOT NULL,
                  payload TEXT NOT NULL,
                  remote_id TEXT,
                  status TEXT NOT NULL,
                  attempts INTEGER NOT NULL DEFAULT 0,
                  next_at TEXT NOT NULL,
                  error TEXT,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_revisions_queue ON revisions(status, next_at);
                CREATE TABLE IF NOT EXISTS meta_snapshot (
                  name TEXT PRIMARY KEY,
                  value TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sync_status (
                  name TEXT PRIMARY KEY,
                  value TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
            """)
            columns = {row[1] for row in conn.execute("PRAGMA table_info(records)")}
            if "remote_id" not in columns:
                conn.execute("ALTER TABLE records ADD COLUMN remote_id TEXT")
        except Exception:
            conn.close()
            raise
        return conn

    def _run(self, work: Callable[[sqlite3.Connection], Any]) -> Any:
        conn = self._connect()
        try:
            result = work(conn)
            conn.commit()
            return result
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def raw_table(self, app_name: str, table_name: str) -> list[dict[str, Any]]:
        """Unresolved rows for validation: [{'id': rid, 'payload': {...}}]."""
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT rid, payload FROM records WHERE table_key=? ORDER BY seq", (table_key,)
            ).fetchall()
        finally:
            conn.close()
        out = []
        for row in rows:
            try:
                payload = json.loads(row["payload"])
            except (ValueError, TypeError):
                payload = {}
            out.append({"id": str(row["rid"]), "payload": payload if isinstance(payload, dict) else {}})
        return out

    def _enqueue_revision(self, conn: sqlite3.Connection, table_key: str, rid: str, op: str,
                          payload: dict[str, Any], remote_id: str = "") -> None:
        """Merge local changes per (table, rid) so repeated edits push once."""
        if not self.sync["enabled"]:
            return
        try:
            import remote_config
            configured = remote_config.available()
        except Exception:  # pragma: no cover - settings module always ships together
            configured = True
        if not configured:
            # No remote configured: pure local mode has nothing to push, so nothing is queued.
            return
        stamp = _now()
        body = json.dumps(payload or {}, ensure_ascii=False)
        row = conn.execute(
            "SELECT revision_id, op FROM revisions WHERE table_key=? AND rid=? AND status='pending'",
            (table_key, rid),
        ).fetchone()
        if row:
            merged = merge_revision_op(str(row["op"]), op)
            if merged is None:
                conn.execute("DELETE FROM revisions WHERE revision_id=?", (row["revision_id"],))
                return
            conn.execute(
                "UPDATE revisions SET op=?, payload=?, remote_id=?, updated_at=?, next_at=? WHERE revision_id=?",
                (merged, body, str(remote_id or ""), stamp, stamp, row["revision_id"]),
            )
            return
        conn.execute(
            "INSERT INTO revisions(revision_id, table_key, rid, op, payload, remote_id, status, attempts,"
            " next_at, error, created_at, updated_at) VALUES(?,?,?,?,?,?,'pending',0,?,NULL,?,?)",
            (uuid.uuid4().hex, table_key, rid, op, body, str(remote_id or ""), stamp, stamp, stamp),
        )

    def queue_rows(self, limit: int = 20) -> dict[str, Any]:
        conn = self._connect()
        try:
            counts = {str(row["status"]): int(row["n"]) for row in conn.execute(
                "SELECT status, count(*) n FROM revisions GROUP BY status")}
            rows = [dict(row) for row in conn.execute(
                "SELECT revision_id, table_key, rid, op, status, attempts, next_at, error, updated_at "
                "FROM revisions WHERE status<>'done' ORDER BY updated_at DESC LIMIT ?", (int(limit),))]
        finally:
            conn.close()
        return {"counts": counts, "rows": rows}

    def pending_revisions(self, limit: int = 50, now: str | None = None) -> list[dict[str, Any]]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT revision_id, table_key, rid, op, payload, remote_id, attempts FROM revisions "
                "WHERE status='pending' AND next_at<=? ORDER BY created_at LIMIT ?",
                (now or _now(), int(limit)),
            ).fetchall()
        finally:
            conn.close()
        out = []
        for row in rows:
            try:
                payload = json.loads(row["payload"])
            except (ValueError, TypeError):
                payload = {}
            out.append({"revision_id": str(row["revision_id"]), "table_key": str(row["table_key"]),
                        "rid": str(row["rid"]), "op": str(row["op"]),
                        "payload": payload if isinstance(payload, dict) else {},
                        "remote_id": str(row["remote_id"] or ""), "attempts": int(row["attempts"] or 0)})
        return out

    def finish_revision(self, revision_id: str, remote_id: str = "", status: str = "done") -> None:
        def work(conn: sqlite3.Connection) -> None:
            conn.execute(
                "UPDATE revisions SET status=?, remote_id=?, error=NULL, updated_at=? WHERE revision_id=?",
                (status, str(remote_id or ""), _now(), revision_id),
            )

        self._run(work)

    def fail_revision(self, revision_id: str, error: str, attempts: int, unknown: bool = False) -> None:
        delay = retry_delay(attempts + 1)
        stamp = _now()
        next_at = stamp if unknown else (
            datetime.datetime.now() + datetime.timedelta(seconds=delay)).strftime("%Y-%m-%d %H:%M:%S")

        def work(conn: sqlite3.Connection) -> None:
            conn.execute(
                "UPDATE revisions SET attempts=attempts+1, status=?, error=?, next_at=?, updated_at=? "
                "WHERE revision_id=?",
                ("unknown" if unknown else "pending", str(error)[:400], next_at, stamp, revision_id),
            )

        self._run(work)

    def set_sync_status(self, name: str, value: str) -> None:
        def work(conn: sqlite3.Connection) -> None:
            conn.execute(
                "INSERT INTO sync_status(name, value, updated_at) VALUES(?,?,?) "
                "ON CONFLICT(name) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
                (name, str(value), _now()),
            )

        self._run(work)

    def sync_status(self) -> dict[str, Any]:
        conn = self._connect()
        try:
            return {str(row["name"]): {"value": str(row["value"]), "updated_at": str(row["updated_at"])}
                    for row in conn.execute("SELECT name, value, updated_at FROM sync_status")}
        finally:
            conn.close()

    def _load_rows(self, conn: sqlite3.Connection, table_key: str) -> list[tuple[str, dict[str, Any]]]:
        rows = conn.execute(
            "SELECT rid, payload FROM records WHERE table_key=? ORDER BY seq", (table_key,)
        ).fetchall()
        out: list[tuple[str, dict[str, Any]]] = []
        for row in rows:
            try:
                payload = json.loads(row["payload"])
            except (ValueError, TypeError):
                payload = {}
            out.append((str(row["rid"]), payload if isinstance(payload, dict) else {}))
        return out

    # ---- metadata resolution

    def _app(self, app_name: str) -> tuple[str, dict[str, Any]]:
        for key, app in self.apps.items():
            if key == app_name or app.get("team_code") == app_name:
                return key, app
        raise BackendError("unknown app: {}".format(app_name))

    def _table_key(self, app: dict[str, Any], name: str) -> str:
        tables = app.get("tables") or {}
        if name in tables:
            return name
        key = key_of_source(app, name)
        if key in tables:
            return key
        raise BackendError("unknown table: {}".format(name))

    def _field_key(self, app: dict[str, Any], table_key: str, name: str) -> str:
        fields = (app.get("tables") or {}).get(table_key) or []
        if name in fields:
            return name
        key = key_of_source(app, name, table_key)
        if key in fields:
            return key
        raise BackendError("unknown field {} on table {}".format(name, table_key))

    def _payload_fields(self, app: dict[str, Any], table_key: str, record: Any,
                        require: bool = True) -> dict[str, Any]:
        if not isinstance(record, dict):
            raise BackendError("invalid record payload")
        items = record.get("payloadFieldList")
        if items is None:
            items = []
        if not isinstance(items, list):
            raise BackendError("payloadFieldList must be an array")
        if require and not items:
            raise BackendError("payloadFieldList cannot be empty")
        fields: dict[str, Any] = {}
        for item in items:
            if not isinstance(item, dict) or not isinstance(item.get("name"), str):
                raise BackendError("invalid payload field entry")
            key = self._field_key(app, table_key, item["name"])
            if "value" not in item:
                raise BackendError("payload field {} has no value".format(item["name"]))
            fields[key] = item["value"]
        return fields

    # ---- auto serial

    def _auto_serial(self, conn: sqlite3.Connection, app: dict[str, Any], table_key: str, field_key: str) -> str:
        rows = self._load_rows(conn, table_key)
        pattern = re.compile(r"^(.*?)(\d+)$")
        # Local rows keep their own number segment so they never collide with remote sequences.
        local_prefix = str(self.sync.get("local_prefix") or "") if self.sync.get("enabled") else ""
        prefix, width, highest = local_prefix, 3, 0
        for _, payload in rows:
            text = value_text(payload.get(field_key)).strip()
            match = pattern.match(text)
            if not match:
                continue
            current_prefix, digits = match.group(1), match.group(2)
            if not prefix:
                prefix, width = current_prefix, len(digits)
            if current_prefix == prefix:
                highest = max(highest, int(digits))
        if not prefix:
            prefix = "ID-"
        counter_name = table_key + ":" + field_key + ((":" + prefix) if local_prefix else "")
        row = conn.execute("SELECT value FROM counters WHERE name=?", (counter_name,)).fetchone()
        stored = int(row["value"]) if row else 0
        number = max(highest, stored) + 1
        conn.execute(
            "INSERT INTO counters(name, value) VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
            (counter_name, number),
        )
        return "{}{:0{}d}".format(prefix, number, width)

    def _fill_auto_serials(self, conn: sqlite3.Connection, app: dict[str, Any], table_key: str,
                           payload: dict[str, Any]) -> None:
        types = (app.get("field_types") or {}).get(table_key) or {}
        for field_key in (app.get("tables") or {}).get(table_key) or []:
            if types.get(field_key) != "AutoNumber":
                continue
            current = value_text(payload.get(field_key)).strip()
            if not current:
                payload[field_key] = self._auto_serial(conn, app, table_key, field_key)

    # ---- query helpers

    def _filtered_views(self, conn: sqlite3.Connection, app: dict[str, Any], table_key: str,
                        record: dict[str, Any]) -> tuple[_Resolver, list[tuple[str, dict[str, Any]]]]:
        resolver = _Resolver(self, conn, app)
        rows = resolver.raw_rows(table_key)
        views: list[tuple[str, dict[str, Any]]] = [(rid, resolver.view(table_key, rid)) for rid, _ in rows]
        query_fields = record.get("queryFieldList") or []
        composite = record.get("compositeQueryFieldList") or []
        if query_fields:
            conditions = self._conditions(app, table_key, query_fields)
            conjunction = str(record.get("conjunction") or "AND").upper()
            views = [(rid, view) for rid, view in views
                     if (all if conjunction != "OR" else any)(
                         _matches_operator(view.get(name), operator, value)
                         for name, operator, value in conditions)]
        if composite:
            groups = []
            for group in composite:
                if not isinstance(group, dict):
                    continue
                conditions = self._conditions(app, table_key, group.get("queryFieldList") or [])
                conjunction = str(group.get("conjunction") or "AND").upper()
                groups.append((conditions, conjunction))
            views = [(rid, view) for rid, view in views
                     if all((all if conjunction != "OR" else any)(
                         _matches_operator(view.get(name), operator, value)
                         for name, operator, value in conditions)
                         for conditions, conjunction in groups)]
        sort_fields = record.get("sortFieldList") or []
        if sort_fields:
            keys = []
            for item in sort_fields:
                if isinstance(item, dict) and item.get("name"):
                    keys.append((self._field_key(app, table_key, item["name"]),
                                 bool(item.get("ascend", True))))
            def comparator(left: tuple[str, dict[str, Any]], right: tuple[str, dict[str, Any]]) -> int:
                for field_key, ascend in keys:
                    ldate, rdate = _as_date(left[1].get(field_key)), _as_date(right[1].get(field_key))
                    if ldate is not None and rdate is not None:
                        a, b = ldate, rdate
                    else:
                        lnum, rnum = _as_number(left[1].get(field_key)), _as_number(right[1].get(field_key))
                        if lnum is not None and rnum is not None:
                            a, b = lnum, rnum
                        else:
                            a, b = value_text(left[1].get(field_key)).casefold(), value_text(right[1].get(field_key)).casefold()
                    if a != b:
                        order = -1 if a < b else 1
                        return order if ascend else -order
                return 0
            views.sort(key=functools.cmp_to_key(comparator))
        return resolver, views

    def _conditions(self, app: dict[str, Any], table_key: str,
                    items: Any) -> list[tuple[str, str, Any]]:
        conditions: list[tuple[str, str, Any]] = []
        if not isinstance(items, list):
            return conditions
        for item in items:
            if not isinstance(item, dict) or not isinstance(item.get("name"), str):
                continue
            name = self._field_key(app, table_key, item["name"])
            conditions.append((name, str(item.get("operator") or "eq"), item.get("value")))
        return conditions

    def _render_row(self, app: dict[str, Any], table_key: str, rid: str, view: dict[str, Any],
                    requested: list[str]) -> dict[str, Any]:
        fields = requested or list((app.get("tables") or {}).get(table_key) or [])
        payload = [{"name": name, "value": view.get(name)} for name in fields]
        return {"id": rid, "payloadFieldList": payload}

    # ---- public operations

    def page(self, app_name: str, table_name: str, record: Any, page_num: int = 1,
             page_size: int = DEFAULT_PAGE_SIZE) -> dict[str, Any]:
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)
        record = record if isinstance(record, dict) else {}
        requested = []
        for item in record.get("payloadFieldList") or []:
            if isinstance(item, dict) and isinstance(item.get("name"), str):
                requested.append(self._field_key(app, table_key, item["name"]))
        page_num = max(1, int(page_num or 1))
        page_size = int(page_size or DEFAULT_PAGE_SIZE)
        if page_size <= 0:
            raise BackendError("pageSize must be a positive integer")
        if page_num > 100000:
            raise BackendError("pageNum is too large")

        def work(conn: sqlite3.Connection) -> dict[str, Any]:
            _, views = self._filtered_views(conn, app, table_key, record)
            total = len(views)
            start = (page_num - 1) * page_size
            chunk = views[start:start + page_size]
            rows = [self._render_row(app, table_key, rid, view, requested) for rid, view in chunk]
            return {"success": True, "data": {"rows": rows, "total": total, "pageToken": ""}}

        return self._run(work)

    def add(self, app_name: str, table_name: str, record: Any) -> dict[str, Any]:
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)
        payload = self._payload_fields(app, table_key, record, require=True)
        rid = uuid.uuid4().hex[:16]

        def work(conn: sqlite3.Connection) -> dict[str, Any]:
            self._fill_auto_serials(conn, app, table_key, payload)
            stamp = _now()
            conn.execute(
                "INSERT INTO records(rid, table_key, payload, created_at, updated_at) VALUES(?,?,?,?,?)",
                (rid, table_key, json.dumps(payload, ensure_ascii=False), stamp, stamp),
            )
            self._enqueue_revision(conn, table_key, rid, "add", payload)
            return {"success": True, "data": {"id": rid, "recordId": rid}}

        return self._run(work)

    def edit(self, app_name: str, table_name: str, record: Any) -> dict[str, Any]:
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)
        if not isinstance(record, dict) or not str(record.get("id") or "").strip():
            raise BackendError("record id is required")
        rid = str(record["id"]).strip()
        patch = self._payload_fields(app, table_key, record, require=True)

        def work(conn: sqlite3.Connection) -> dict[str, Any]:
            row = conn.execute(
                "SELECT payload, remote_id FROM records WHERE rid=? AND table_key=?", (rid, table_key)
            ).fetchone()
            if not row:
                raise BackendError("record not found: " + rid, 404)
            try:
                payload = json.loads(row["payload"])
            except (ValueError, TypeError):
                payload = {}
            if not isinstance(payload, dict):
                payload = {}
            payload.update(patch)
            conn.execute(
                "UPDATE records SET payload=?, updated_at=? WHERE rid=? AND table_key=?",
                (json.dumps(payload, ensure_ascii=False), _now(), rid, table_key),
            )
            self._enqueue_revision(conn, table_key, rid, "edit", payload, str(row["remote_id"] or ""))
            return {"success": True, "data": {"id": rid, "recordId": rid}}

        return self._run(work)

    def delete(self, app_name: str, table_name: str, record: Any) -> dict[str, Any]:
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)
        if not isinstance(record, dict) or not str(record.get("id") or "").strip():
            raise BackendError("record id is required")
        rid = str(record["id"]).strip()

        def work(conn: sqlite3.Connection) -> dict[str, Any]:
            row = conn.execute(
                "SELECT remote_id, payload FROM records WHERE rid=? AND table_key=?", (rid, table_key)
            ).fetchone()
            if not row:
                raise BackendError("record not found: " + rid, 404)
            remote_id = str(row["remote_id"] or "").strip()
            try:
                payload = json.loads(row["payload"])
            except (ValueError, TypeError):
                payload = {}
            if remote_id:
                # Remember local deletions of synced rows so the queue removes them remotely.
                conn.execute(
                    "INSERT INTO sync_tombstone(table_key, remote_id, deleted_at) VALUES(?,?,?) "
                    "ON CONFLICT(table_key, remote_id) DO UPDATE SET deleted_at=excluded.deleted_at",
                    (table_key, remote_id, _now()),
                )
                self._enqueue_revision(conn, table_key, rid, "delete", payload or {}, remote_id)
            else:
                conn.execute(
                    "DELETE FROM revisions WHERE table_key=? AND rid=? AND status='pending'",
                    (table_key, rid),
                )
            conn.execute("DELETE FROM records WHERE rid=? AND table_key=?", (rid, table_key))
            return {"success": True, "data": {"id": rid}}

        return self._run(work)

    def info(self, app_name: str, table_name: str, record: Any) -> dict[str, Any]:
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)
        if not isinstance(record, dict) or not str(record.get("id") or "").strip():
            raise BackendError("record id is required")
        rid = str(record["id"]).strip()

        def work(conn: sqlite3.Connection) -> dict[str, Any]:
            resolver = _Resolver(self, conn, app)
            resolver.raw_rows(table_key)
            if rid not in resolver.raw_by_rid.get(table_key, {}):
                raise BackendError("record not found: " + rid, 404)
            view = resolver.view(table_key, rid)
            requested = [self._field_key(app, table_key, item["name"])
                         for item in (record.get("payloadFieldList") or [])
                         if isinstance(item, dict) and isinstance(item.get("name"), str)]
            row = self._render_row(app, table_key, rid, view, requested)
            return {"success": True, "data": row}

        return self._run(work)

    def fetch_all(self, app_name: str, table_name: str, query_fields: list[dict] | None = None,
                  return_fields: list[str] | None = None) -> list[dict[str, Any]]:
        """Return every matching row; field/table names may be sys keys or platform source names."""
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)
        requested = []
        for name in return_fields or []:
            if isinstance(name, str) and name.strip():
                requested.append(self._field_key(app, table_key, name.strip()))
        record = {
            "queryFieldList": [item for item in (query_fields or []) if isinstance(item, dict)],
        }
        # Translate query field names to sys keys up front.
        translated = []
        for item in record["queryFieldList"]:
            name = item.get("name")
            if not isinstance(name, str):
                continue
            translated.append({**item, "name": self._field_key(app, table_key, name)})
        record["queryFieldList"] = translated

        def work(conn: sqlite3.Connection) -> list[dict[str, Any]]:
            _, views = self._filtered_views(conn, app, table_key, record)
            return [self._render_row(app, table_key, rid, view, requested) for rid, view in views]

        return self._run(work)

    # ---- seeding helper (xlsx import / remote data sync)

    def _refresh_auto_counters(self, conn: sqlite3.Connection, app: dict[str, Any], table_key: str) -> None:
        pattern = re.compile(r"^(.*?)(\d+)$")
        for field_key in (app.get("tables") or {}).get(table_key) or []:
            if ((app.get("field_types") or {}).get(table_key) or {}).get(field_key) != "AutoNumber":
                continue
            highest = 0
            for _, payload in self._load_rows(conn, table_key):
                match = pattern.match(value_text(payload.get(field_key)).strip())
                if match:
                    highest = max(highest, int(match.group(2)))
            conn.execute(
                "INSERT INTO counters(name, value) VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
                (table_key + ":" + field_key, highest),
            )

    def _insert_table_rows(self, conn: sqlite3.Connection, app: dict[str, Any], table_key: str,
                           rows: list[dict[str, Any]], stamp: str) -> int:
        conn.execute("DELETE FROM records WHERE table_key=?", (table_key,))
        conn.execute("DELETE FROM sync_base WHERE table_key=?", (table_key,))
        conn.execute("DELETE FROM sync_tombstone WHERE table_key=?", (table_key,))
        count = 0
        for row in rows:
            if not isinstance(row, dict):
                continue
            payload = dict(row)
            self._fill_auto_serials(conn, app, table_key, payload)
            conn.execute(
                "INSERT INTO records(rid, table_key, payload, created_at, updated_at) VALUES(?,?,?,?,?)",
                (uuid.uuid4().hex[:16], table_key, json.dumps(payload, ensure_ascii=False), stamp, stamp),
            )
            count += 1
        self._refresh_auto_counters(conn, app, table_key)
        return count

    def replace_table(self, app_name: str, table_name: str, rows: list[dict[str, Any]]) -> int:
        """Replace all rows of one table; rows use sys field keys."""
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)

        def work(conn: sqlite3.Connection) -> int:
            return self._insert_table_rows(conn, app, table_key, rows, _now())

        return self._run(work)

    def replace_tables(self, app_name: str, tables: dict[str, list[dict[str, Any]]]) -> int:
        """Atomically replace the rows of multiple tables (used by import)."""
        _, app = self._app(app_name)
        normalized: dict[str, list[dict[str, Any]]] = {}
        for name, rows in tables.items():
            table_key = self._table_key(app, name)
            normalized[table_key] = list(rows or [])

        def work(conn: sqlite3.Connection) -> int:
            stamp = _now()
            total = 0
            for table_key, rows in normalized.items():
                total += self._insert_table_rows(conn, app, table_key, rows, stamp)
            return total

        return self._run(work)

    def pull_tables(self, app_name: str, tables: dict[str, list[tuple[str, dict[str, Any]]]]) -> int:
        """Atomically replace local rows with remote records, storing remote IDs and baseline hashes."""
        _, app = self._app(app_name)
        normalized: dict[str, list[tuple[str, dict[str, Any]]]] = {}
        for name, records in tables.items():
            table_key = self._table_key(app, name)
            normalized[table_key] = [(str(remote_id), dict(payload or {}))
                                     for remote_id, payload in (records or []) if str(remote_id).strip()]

        def work(conn: sqlite3.Connection) -> int:
            stamp = _now()
            total = 0
            for table_key, records in normalized.items():
                conn.execute("DELETE FROM records WHERE table_key=?", (table_key,))
                conn.execute("DELETE FROM sync_base WHERE table_key=?", (table_key,))
                conn.execute("DELETE FROM sync_tombstone WHERE table_key=?", (table_key,))
                for remote_id, payload in records:
                    self._fill_auto_serials(conn, app, table_key, payload)
                    conn.execute(
                        "INSERT INTO records(rid, table_key, remote_id, payload, created_at, updated_at) "
                        "VALUES(?,?,?,?,?,?)",
                        (uuid.uuid4().hex[:16], table_key, remote_id,
                         json.dumps(payload, ensure_ascii=False), stamp, stamp),
                    )
                    conn.execute(
                        "INSERT INTO sync_base(table_key, remote_id, hash, synced_at) VALUES(?,?,?,?) "
                        "ON CONFLICT(table_key, remote_id) DO UPDATE SET hash=excluded.hash, synced_at=excluded.synced_at",
                        (table_key, remote_id, payload_hash(payload), stamp),
                    )
                    total += 1
                self._refresh_auto_counters(conn, app, table_key)
            return total

        return self._run(work)

    # ---- bidirectional sync helpers (push: local -> remote)

    def pull_merge(self, app_name: str, table_name: str,
                   records: list[tuple[str, dict[str, Any]]]) -> dict[str, int]:
        """Incremental remote -> local merge; rows with queued local changes are left alone."""
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)
        remote = {str(remote_id): dict(payload or {}) for remote_id, payload in (records or [])
                  if str(remote_id).strip()}

        def work(conn: sqlite3.Connection) -> dict[str, int]:
            stamp = _now()
            summary = {"added": 0, "updated": 0, "removed": 0}
            pending = {str(row["rid"]) for row in conn.execute(
                "SELECT rid FROM revisions WHERE table_key=? AND status IN ('pending','unknown')", (table_key,))}
            local = {str(row["remote_id"]): dict(row) for row in conn.execute(
                "SELECT rid, remote_id, payload FROM records WHERE table_key=? "
                "AND remote_id IS NOT NULL AND remote_id<>''", (table_key,))}
            for remote_id, row in local.items():
                if remote_id in remote or str(row["rid"]) in pending:
                    continue
                conn.execute("DELETE FROM records WHERE rid=?", (row["rid"],))
                conn.execute("DELETE FROM sync_base WHERE table_key=? AND remote_id=?", (table_key, remote_id))
                summary["removed"] += 1
            for remote_id, payload in remote.items():
                row = local.get(remote_id)
                body = json.dumps(payload, ensure_ascii=False)
                if row:
                    if str(row["rid"]) in pending:
                        continue
                    try:
                        current = json.loads(row["payload"])
                    except (ValueError, TypeError):
                        current = {}
                    if payload_hash(current) == payload_hash(payload):
                        continue
                    conn.execute("UPDATE records SET payload=?, updated_at=? WHERE rid=?", (body, stamp, row["rid"]))
                    summary["updated"] += 1
                else:
                    rid = uuid.uuid4().hex[:16]
                    self._fill_auto_serials(conn, app, table_key, payload)
                    conn.execute(
                        "INSERT INTO records(rid, table_key, remote_id, payload, created_at, updated_at) "
                        "VALUES(?,?,?,?,?,?)",
                        (rid, table_key, remote_id, body, stamp, stamp),
                    )
                    summary["added"] += 1
                conn.execute(
                    "INSERT INTO sync_base(table_key, remote_id, hash, synced_at) VALUES(?,?,?,?) "
                    "ON CONFLICT(table_key, remote_id) DO UPDATE SET hash=excluded.hash, synced_at=excluded.synced_at",
                    (table_key, remote_id, payload_hash(payload), stamp),
                )
            if summary["added"]:
                self._refresh_auto_counters(conn, app, table_key)
            return summary

        return self._run(work)

    def sync_state(self, app_name: str, table_name: str) -> dict[str, Any]:
        """Local rows with remote IDs plus the last-synced hash baseline and local delete markers."""
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)
        conn = self._connect()
        try:
            local: list[dict[str, Any]] = []
            for row in conn.execute(
                    "SELECT rid, remote_id, payload FROM records WHERE table_key=? ORDER BY seq", (table_key,)).fetchall():
                try:
                    payload = json.loads(row["payload"])
                except (ValueError, TypeError):
                    payload = {}
                local.append({
                    "rid": str(row["rid"]),
                    "remote_id": str(row["remote_id"] or "").strip(),
                    "payload": payload if isinstance(payload, dict) else {},
                })
            base = {str(row["remote_id"]): str(row["hash"])
                    for row in conn.execute("SELECT remote_id, hash FROM sync_base WHERE table_key=?", (table_key,))}
            tombstones = {str(row["remote_id"]): str(row["deleted_at"])
                          for row in conn.execute(
                              "SELECT remote_id, deleted_at FROM sync_tombstone WHERE table_key=?", (table_key,))}
        finally:
            conn.close()
        return {"table": table_key, "local": local, "base": base, "tombstones": tombstones}

    def upsert_base(self, app_name: str, table_name: str, remote_id: str, hash_value: str) -> None:
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)

        def work(conn: sqlite3.Connection) -> None:
            conn.execute(
                "INSERT INTO sync_base(table_key, remote_id, hash, synced_at) VALUES(?,?,?,?) "
                "ON CONFLICT(table_key, remote_id) DO UPDATE SET hash=excluded.hash, synced_at=excluded.synced_at",
                (table_key, str(remote_id), str(hash_value), _now()),
            )

        self._run(work)

    def delete_base(self, app_name: str, table_name: str, remote_id: str) -> None:
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)

        def work(conn: sqlite3.Connection) -> None:
            conn.execute("DELETE FROM sync_base WHERE table_key=? AND remote_id=?", (table_key, str(remote_id)))

        self._run(work)

    def clear_tombstone(self, app_name: str, table_name: str, remote_id: str) -> None:
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)

        def work(conn: sqlite3.Connection) -> None:
            conn.execute("DELETE FROM sync_tombstone WHERE table_key=? AND remote_id=?", (table_key, str(remote_id)))

        self._run(work)

    def mark_local_remote_id(self, app_name: str, table_name: str, rid: str, remote_id: str,
                             hash_value: str) -> None:
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)

        def work(conn: sqlite3.Connection) -> None:
            stamp = _now()
            conn.execute("UPDATE records SET remote_id=?, updated_at=? WHERE rid=? AND table_key=?",
                         (str(remote_id), stamp, str(rid), table_key))
            conn.execute(
                "INSERT INTO sync_base(table_key, remote_id, hash, synced_at) VALUES(?,?,?,?) "
                "ON CONFLICT(table_key, remote_id) DO UPDATE SET hash=excluded.hash, synced_at=excluded.synced_at",
                (table_key, str(remote_id), str(hash_value), stamp),
            )
            conn.execute("DELETE FROM sync_tombstone WHERE table_key=? AND remote_id=?", (table_key, str(remote_id)))

        self._run(work)

    def apply_remote_record(self, app_name: str, table_name: str, remote_id: str,
                            payload: dict[str, Any]) -> None:
        """Write a remote record into local storage (remote wins) and update its baseline."""
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)
        clean = dict(payload or {})

        def work(conn: sqlite3.Connection) -> None:
            stamp = _now()
            encoded = json.dumps(clean, ensure_ascii=False)
            existing = conn.execute(
                "SELECT rid FROM records WHERE table_key=? AND remote_id=? ORDER BY seq LIMIT 1",
                (table_key, str(remote_id)),
            ).fetchone()
            if existing:
                conn.execute("UPDATE records SET payload=?, updated_at=? WHERE rid=?",
                             (encoded, stamp, existing["rid"]))
            else:
                conn.execute(
                    "INSERT INTO records(rid, table_key, remote_id, payload, created_at, updated_at) "
                    "VALUES(?,?,?,?,?,?)",
                    (uuid.uuid4().hex[:16], table_key, str(remote_id), encoded, stamp, stamp),
                )
            conn.execute(
                "INSERT INTO sync_base(table_key, remote_id, hash, synced_at) VALUES(?,?,?,?) "
                "ON CONFLICT(table_key, remote_id) DO UPDATE SET hash=excluded.hash, synced_at=excluded.synced_at",
                (table_key, str(remote_id), payload_hash(clean), stamp),
            )
            conn.execute("DELETE FROM sync_tombstone WHERE table_key=? AND remote_id=?", (table_key, str(remote_id)))

        self._run(work)

    def delete_local_by_remote(self, app_name: str, table_name: str, remote_id: str) -> None:
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)

        def work(conn: sqlite3.Connection) -> None:
            conn.execute("DELETE FROM records WHERE table_key=? AND remote_id=?", (table_key, str(remote_id)))
            conn.execute("DELETE FROM sync_base WHERE table_key=? AND remote_id=?", (table_key, str(remote_id)))
            conn.execute("DELETE FROM sync_tombstone WHERE table_key=? AND remote_id=?", (table_key, str(remote_id)))

        self._run(work)

    def delete_remote_mapping(self, app_name: str, table_name: str, remote_id: str) -> None:
        """Forget a remote record's baseline and delete marker after a successful remote delete."""
        self.delete_local_by_remote(app_name, table_name, remote_id)

    def refresh_auto_counters(self, app_name: str, table_name: str) -> None:
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)

        def work(conn: sqlite3.Connection) -> None:
            self._refresh_auto_counters(conn, app, table_key)

        self._run(work)

    # ---- read-only database browsing (config page Database tab)

    def _primary_app(self) -> tuple[str, dict[str, Any]]:
        if APP in self.apps:
            return APP, self.apps[APP]
        for key, app in self.apps.items():
            return key, app
        raise BackendError("no app is configured")

    @staticmethod
    def _readonly_connect(path: Path) -> sqlite3.Connection | None:
        if not path.is_file():
            return None
        uri = "file:{}?mode=ro".format(quote(str(path)))
        conn = sqlite3.connect(uri, uri=True, timeout=5.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA busy_timeout=5000")
        return conn

    @staticmethod
    def _has_records_table(conn: sqlite3.Connection) -> bool:
        row = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='records'"
        ).fetchone()
        return row is not None

    def database_overview(self) -> dict[str, Any]:
        _, app = self._primary_app()
        tables_meta = app.get("tables") or {}
        counts = {table_key: 0 for table_key in tables_meta}
        exists = self.path.is_file()
        conn = self._readonly_connect(self.path)
        if conn is not None:
            try:
                if self._has_records_table(conn):
                    for row in conn.execute("SELECT table_key, COUNT(*) AS n FROM records GROUP BY table_key"):
                        table_key = str(row["table_key"])
                        if table_key in counts:
                            counts[table_key] = int(row["n"])
            finally:
                conn.close()
        return {
            "exists": exists,
            "path": str(self.path),
            "tables": [{"key": table_key, "rows": counts[table_key]} for table_key in tables_meta],
        }

    def database_rows(self, app_name: str, table_name: str, page_num: int = 1,
                      page_size: int = 50) -> dict[str, Any]:
        _, app = self._app(app_name)
        table_key = self._table_key(app, table_name)
        try:
            page_num = int(page_num)
            page_size = int(page_size)
        except (TypeError, ValueError):
            raise BackendError("pageNum and pageSize must be integers")
        if page_num < 1:
            raise BackendError("pageNum must be a positive integer")
        if page_size < 1 or page_size > 500:
            raise BackendError("pageSize must be between 1 and 500")
        field_keys = list((app.get("tables") or {}).get(table_key) or [])
        conn = self._readonly_connect(self.path)
        if conn is None:
            return {"table": table_key, "total": 0, "pageNum": page_num, "pageSize": page_size,
                    "rows": []}
        try:
            if not self._has_records_table(conn):
                return {"table": table_key, "total": 0, "pageNum": page_num, "pageSize": page_size,
                        "rows": []}
            resolver = _Resolver(self, conn, app)
            raw_rows = resolver.raw_rows(table_key)
            total = len(raw_rows)
            start = (page_num - 1) * page_size
            chunk = raw_rows[start:start + page_size]
            rows = []
            for rid, _ in chunk:
                view = resolver.view(table_key, rid)
                rows.append({"id": rid, "fields": {field_key: view.get(field_key) for field_key in field_keys}})
            return {"table": table_key, "total": total, "pageNum": page_num, "pageSize": page_size,
                    "rows": rows}
        finally:
            conn.close()


# ---------------------------------------------------------------- dispatch helpers

def sqlite_request(pack: Any, op: str, data: dict[str, Any], query: str = "") -> dict[str, Any]:
    """Handle one lowcode record request against SQLite (op: page/add/edit/delete/info)."""
    backend = sqlite_backend(pack)
    if not isinstance(data, dict):
        raise BackendError("invalid request payload")
    app_name = str(data.get("appName") or "")
    table_name = str(data.get("tableName") or "")
    record = data.get("record") or {}
    if not app_name or not table_name:
        raise BackendError("appName and tableName are required")
    if op == "page":
        params = parse_qs(query or "")
        def first(name: str, default: str) -> str:
            values = params.get(name) or []
            return values[0] if values else default
        page_num = first("pageNum", "1")
        page_size = first("pageSize", str(DEFAULT_PAGE_SIZE))
        if not str(page_num).isdigit() or int(page_num) < 1:
            raise BackendError("pageNum must be a positive integer")
        if not str(page_size).isdigit() or int(page_size) < 1:
            raise BackendError("pageSize must be a positive integer")
        return backend.page(app_name, table_name, record, int(page_num), int(page_size))
    if op == "add":
        return backend.add(app_name, table_name, record)
    if op == "edit":
        return backend.edit(app_name, table_name, record)
    if op == "delete":
        return backend.delete(app_name, table_name, record)
    if op == "info":
        return backend.info(app_name, table_name, record)
    raise BackendError("unsupported operation: " + op, 404)


def sqlite_fetch_all(app_name: str, table_name: str, query_fields: list[dict] | None = None,
                     return_fields: list[str] | None = None, config: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    backend = sqlite_backend(config or load_config_cached())
    return backend.fetch_all(app_name, table_name, query_fields, return_fields)


def database_overview(config: Any, path: Path | None = None) -> dict[str, Any]:
    return sqlite_backend(config, path).database_overview()


def database_rows(config: Any, table_name: str, page_num: int = 1, page_size: int = 50,
                  app_name: str = APP, path: Path | None = None) -> dict[str, Any]:
    return sqlite_backend(config, path).database_rows(app_name, table_name, page_num, page_size)
