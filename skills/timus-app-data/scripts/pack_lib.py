# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Read and write the semantic pack: metadata, init config (schema 2).

Schema 2 rules:
- Table keys are sys.<domain>, field keys sys.<domain>.<field>; code uses system keys only.
- source registers the platform Chinese table/column name (S.xxx) and is used at the translation boundary only.
- The Chinese label derives from source (table as-is, field without the S. prefix); the English label lives in en.
  ja/ko are reserved: accepted if present, neither validated nor displayed.
- pending marks placeholder fields created for unknown Chinese names during sync; they must be renamed before saving.
"""
from __future__ import annotations

import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

from errors import ToolError

SCHEMA = "2"
SECTIONS = ("team_code", "tables", "table_ids", "field_types", "i18n", "options", "option_i18n", "roles", "members")
LANGUAGES = ("en", "ja", "ko")
LANGUAGE_OPTIONS = ("zh", "en")
DEFAULT_LANGUAGE = "zh"
THEME_OPTIONS = ("light", "dark")
DEFAULT_THEME = "dark"
DATA_SOURCES = ("timus-runtime", "sqlite")
DEFAULT_DATA_SOURCE = "sqlite"
SYNC_CONFLICTS = ("field-lww", "remote-wins")
SYNC_DEFAULTS = {"enabled": "false", "pull_interval": "30", "batch": "50",
                 "local_prefix": "L-", "conflict": "field-lww"}
DEFAULT_SQLITE_PATH = "data/timus.sqlite"
RELATION_KEYS = ("table", "field", "local", "key")
FORM_KEY = "表单"
TABLE_KEY_RE = re.compile(r"^sys\.[a-z][a-z0-9_]*$")
FIELD_KEY_RE = re.compile(r"^sys\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$")
DEFAULT_HEADER = "# System field keys use sys.<domain>.<field>; source registers the platform Chinese table/column name (S.xxx) for boundary translation only."
HERE = Path(__file__).resolve().parent
WORKSPACE = HERE.parents[2]
PACK_ENV = "CARLY_PACK"
DEMO_PACK = HERE.parent / "references" / "demo-team.yaml"


class PackError(ToolError):
    """Invalid semantic pack format."""


def pack_candidates() -> list[Path]:
    """Where the semantic pack may live, highest priority first.

    The pack describes one customer workspace (tables, platform names, business options), so the
    public tree only ships an anonymised demo: an install keeps its pack in data/, a commercial
    build ships one in the overlay, and CARLY_PACK overrides both.
    """
    found = []
    override = os.environ.get(PACK_ENV, "").strip()
    if override:
        found.append(Path(override).expanduser())
    for folder in (WORKSPACE / "private" / "packs", Path.home() / ".carly" / "packs"):
        if folder.is_dir():
            found.extend(sorted(folder.glob("*.yaml")) + sorted(folder.glob("*.yml")))
    found.append(WORKSPACE / "data" / "timus-team.yaml")
    found.append(DEMO_PACK)
    return found


def default_pack_path() -> Path:
    """First existing pack from pack_candidates(); raises PackError when the checkout has none."""
    for path in pack_candidates():
        if path.is_file():
            return path
    raise PackError("semantic pack not found; set {} or place it at data/timus-team.yaml".format(PACK_ENV))


def unquote(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in ("\"", "'"):
        inner = value[1:-1]
        if value[0] == '"':
            try:
                parsed = json.loads(value)
                if isinstance(parsed, str):
                    return parsed
            except ValueError:
                pass
        return inner
    return value


def split_list(value: str) -> list[str]:
    items = [unquote(part) for part in str(value).split("|")]
    if any(not item for item in items):
        raise PackError("list item cannot be empty: {}".format(value))
    return items


def is_placeholder(value: str) -> bool:
    """Sample / placeholder codes: empty, TODO_*, tblDemo*, *_RECORD_*, <...>."""
    text = str(value).strip()
    upper = text.upper()
    return (not text or upper.startswith("TODO_") or text.startswith("tblDemo")
            or "_RECORD_" in upper or (text.startswith("<") and text.endswith(">")))


def resolve_name(mapping: dict[str, str], token: str, kind: str) -> str:
    key = (token or "").strip().casefold()
    if not key:
        raise PackError("missing {}".format(kind))
    if key in mapping:
        return mapping[key]
    hits = {name for alias, name in mapping.items() if key in alias}
    if len(hits) == 1:
        return hits.pop()
    if len(hits) > 1:
        raise PackError("{} \"{}\" matches several: {}; be more specific".format(kind, token, ", ".join(sorted(hits))))
    raise PackError("unknown {} \"{}\". Available: {}".format(kind, token, ", ".join(sorted(set(mapping.values()))) or "(empty)"))


def _entries(text: str) -> list[tuple[int, int, str]]:
    entries: list[tuple[int, int, str]] = []
    for lineno, raw in enumerate(text.splitlines(), 1):
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        if "\t" in raw[:len(raw) - len(raw.lstrip())]:
            raise PackError("line {}: indentation must not use tabs".format(lineno))
        stripped = raw.lstrip(" ")
        indent = len(raw) - len(stripped)
        if indent % 2:
            raise PackError("line {}: indentation must be a multiple of 2".format(lineno))
        content = stripped.rstrip()
        if ":" not in content:
            raise PackError("line {}: missing colon: {}".format(lineno, content))
        entries.append((lineno, indent, content))
    return entries


def _parse_block(entries: list[tuple[int, int, str]], pos: int, indent: int) -> tuple[dict[str, Any], int]:
    result: dict[str, Any] = {}
    while pos < len(entries):
        lineno, current, content = entries[pos]
        if current < indent:
            break
        if current > indent:
            raise PackError("line {}: indentation does not belong to any block: {}".format(lineno, content))
        raw_key, sep, raw_value = content.partition(":")
        if not sep:
            raise PackError("line {}: missing colon: {}".format(lineno, content))
        key = unquote(raw_key.strip())
        if not key:
            raise PackError("line {}: empty key".format(lineno))
        if key in result:
            raise PackError("line {}: duplicate key: {}".format(lineno, key))
        value = raw_value.strip()
        if value:
            result[key] = unquote(value)
            pos += 1
            continue
        child_pos = pos + 1
        if child_pos >= len(entries) or entries[child_pos][1] <= current:
            raise PackError("line {}: block {} cannot be empty".format(lineno, key))
        if entries[child_pos][1] != current + 2:
            raise PackError("line {}: indentation must be {} spaces".format(entries[child_pos][0], current + 2))
        child, pos = _parse_block(entries, child_pos, current + 2)
        result[key] = child
    return result, pos


def _scalar(value: Any, context: str) -> str:
    if isinstance(value, dict) or value is None:
        raise PackError("{} must be a string".format(context))
    return str(value)


def _mapping(value: Any, context: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise PackError("{} must be a mapping".format(context))
    return value


def _string_map(value: Any, context: str) -> dict[str, str]:
    source = _mapping(value, context)
    result: dict[str, str] = {}
    for key, item in source.items():
        name = _scalar(key, context + " key")
        if not name.strip():
            raise PackError("{} has an empty key".format(context))
        result[name] = _scalar(item, "{}.{}".format(context, name))
    return result


def _lang_map(value: Any, context: str) -> dict[str, str]:
    source = _mapping(value, context)
    result: dict[str, str] = {}
    for lang, text in source.items():
        code = _scalar(lang, context + " language")
        if code not in LANGUAGES:
            raise PackError("{} does not support language {}, available: {}".format(context, code, "/".join(LANGUAGES)))
        result[code] = _scalar(text, "{}.{}".format(context, code))
    return result


def _option_i18n_map(value: Any, context: str) -> dict[str, dict[str, dict[str, str]]]:
    source = _mapping(value, context)
    result: dict[str, dict[str, dict[str, str]]] = {}
    for key_name, raw_options in source.items():
        key = _scalar(key_name, context + " key")
        options_raw = _mapping(raw_options, "{}.{}".format(context, key))
        options: dict[str, dict[str, str]] = {}
        for option_name, raw_langs in options_raw.items():
            option = _scalar(option_name, "{}.{} options".format(context, key))
            options[option] = _lang_map(raw_langs, "{}.{}.{}".format(context, key, option))
        result[key] = options
    return result


def _as_bool(value: Any, context: str) -> bool:
    text = _scalar(value, context).strip().lower()
    if text in ("true", "yes", "1"):
        return True
    if text in ("false", "no", "0", ""):
        return False
    raise PackError("{} must be true or false".format(context))


APP_KEYS = ("team_code", "tables", "option_i18n", "roles", "members")
TABLE_KEYS = ("source", "table_id", "en", "ja", "ko", "fields")
FIELD_KEYS = ("source", "type", "en", "ja", "ko", "options", "pending")


def _normalize_apps(value: Any) -> dict[str, dict[str, Any]]:
    source = _mapping(value, "metadata.apps")
    apps: dict[str, dict[str, Any]] = {}
    for app_name, raw_app in source.items():
        app_key = _scalar(app_name, "metadata.apps app name")
        if not app_key.strip():
            raise PackError("metadata.apps app name cannot be empty")
        if app_key in apps:
            raise PackError("duplicate app: {}".format(app_key))
        app_raw = _mapping(raw_app, "app {}".format(app_key))
        unknown = set(app_raw) - set(APP_KEYS) - {"relations", "formulas"}
        if unknown:
            raise PackError("app {} has unknown section {}, available: {}".format(
                app_key, "、".join(sorted(unknown)), "/".join(APP_KEYS)))
        app: dict[str, Any] = {
            "team_code": _scalar(app_raw.get("team_code", ""), "app {}.team_code".format(app_key)),
            "tables": {}, "table_ids": {}, "field_types": {}, "i18n": {},
            "options": {}, "option_i18n": {}, "roles": {}, "members": {},
            "sources": {}, "pending": [],
        }
        tables_raw = _mapping(app_raw.get("tables", {}), "app {}.tables".format(app_key))
        for table_key, raw_table in tables_raw.items():
            key = _scalar(table_key, "app {}.tables table key".format(app_key))
            if not TABLE_KEY_RE.match(key):
                raise PackError("app {} table key {} must look like sys.<domain>".format(app_key, key))
            record = _mapping(raw_table, "app {}.tables.{}".format(app_key, key))
            extra = set(record) - set(TABLE_KEYS)
            if extra:
                raise PackError("app {} / {} has unknown key {}, available: {}".format(
                    app_key, key, "、".join(sorted(extra)), "/".join(TABLE_KEYS)))
            table_source = _scalar(record.get("source", ""), "app {}.tables.{}.source".format(app_key, key)).strip()
            if not table_source:
                raise PackError("app {} / {} is missing source (platform table name)".format(app_key, key))
            if table_source in {app["sources"].get(x) for x in app["tables"]}:
                raise PackError("app {} has duplicate table source {}".format(app_key, table_source))
            app["sources"][key] = table_source
            table_id = _scalar(record.get("table_id", ""), "app {}.tables.{}.table_id".format(app_key, key)).strip()
            if table_id:
                app["table_ids"][key] = table_id
            langs = {lang: _scalar(record[lang], "app {}.tables.{}.{}".format(app_key, key, lang))
                     for lang in LANGUAGES if lang in record}
            if langs:
                app["i18n"][key] = {FORM_KEY: langs}
            fields_raw = _mapping(record.get("fields", {}), "app {}.tables.{}.fields".format(app_key, key))
            if not fields_raw:
                raise PackError("app {} / {} field list cannot be empty".format(app_key, key))
            fields: list[str] = []
            types: dict[str, str] = {}
            for field_key, raw_field in fields_raw.items():
                fk = _scalar(field_key, "app {} / {} field key".format(app_key, key))
                if not FIELD_KEY_RE.match(fk) or not fk.startswith(key + "."):
                    raise PackError("app {} / {} field key {} must look like {}.<field>".format(app_key, key, fk, key))
                if fk in fields:
                    raise PackError("app {} / {} has duplicate fields".format(app_key, key))
                fld = _mapping(raw_field, "app {} / {}".format(app_key, fk))
                fx = set(fld) - set(FIELD_KEYS)
                if fx:
                    raise PackError("app {} / {} has unknown key {}, available: {}".format(
                        app_key, fk, "、".join(sorted(fx)), "/".join(FIELD_KEYS)))
                fsource = _scalar(fld.get("source", ""), "app {}.{}.source".format(app_key, fk)).strip()
                if not fsource.startswith("S.") or len(fsource) <= 2:
                    raise PackError("app {} / {} source must look like S.<platform column>".format(app_key, fk))
                if fsource in {app["sources"].get(x) for x in fields}:
                    raise PackError("app {} / {} has duplicate field source {}".format(app_key, key, fsource))
                app["sources"][fk] = fsource
                ftype = _scalar(fld.get("type", ""), "app {}.{}.type".format(app_key, fk)).strip()
                if not ftype:
                    raise PackError("app {} / {} is missing type".format(app_key, fk))
                types[fk] = ftype
                if "options" in fld:
                    app["options"][fk] = split_list(_scalar(fld["options"], "app {}.{}.options".format(app_key, fk)))
                if "pending" in fld and _as_bool(fld["pending"], "app {}.{}.pending".format(app_key, fk)):
                    app["pending"].append(fk)
                flangs = {lang: _scalar(fld[lang], "app {}.{}.{}".format(app_key, fk, lang))
                          for lang in LANGUAGES if lang in fld}
                if flangs:
                    app["i18n"].setdefault(key, {})[fk] = flangs
                fields.append(fk)
            app["tables"][key] = fields
            app["field_types"][key] = types
        app["option_i18n"] = _option_i18n_map(app_raw.get("option_i18n", {}), "app {}.option_i18n".format(app_key))
        roles_raw = _mapping(app_raw.get("roles", {}), "app {}.roles".format(app_key))
        for table_key, raw_roles in roles_raw.items():
            if table_key not in app["tables"]:
                raise PackError("app {} roles table {} is not registered in tables".format(app_key, table_key))
            app["roles"][table_key] = _string_map(raw_roles, "app {}.roles.{}".format(app_key, table_key))
        app["members"] = _string_map(app_raw.get("members", {}), "app {}.members".format(app_key))
        relations_raw = _mapping(app_raw.get("relations", {}), "app {}.relations".format(app_key))
        relations: dict[str, dict[str, str]] = {}
        for field_key, raw_relation in relations_raw.items():
            fk = _scalar(field_key, "app {}.relations key".format(app_key))
            if not FIELD_KEY_RE.match(fk):
                raise PackError("app {} relations key {} must look like sys.<domain>.<field>".format(app_key, fk))
            relation_raw = _mapping(raw_relation, "app {}.relations.{}".format(app_key, fk))
            extra = set(relation_raw) - set(RELATION_KEYS)
            if extra:
                raise PackError("app {}.relations.{} has unknown key {}, available: {}".format(
                    app_key, fk, "、".join(sorted(extra)), "/".join(RELATION_KEYS)))
            relation: dict[str, str] = {}
            for part in RELATION_KEYS:
                if part in relation_raw:
                    value = _scalar(relation_raw[part], "app {}.relations.{}.{}".format(app_key, fk, part)).strip()
                    if value:
                        relation[part] = value
            if not relation.get("table") or not relation.get("field"):
                raise PackError("app {} relations {} needs table and field".format(app_key, fk))
            relations[fk] = relation
        app["relations"] = relations
        app["formulas"] = _string_map(app_raw.get("formulas", {}), "app {}.formulas".format(app_key))
        apps[app_key] = app
    return apps


def _normalize_init(value: Any) -> dict[str, Any]:
    source = _mapping(value, "init") if value is not None else {}

    def clean(item: Any, context: str) -> Any:
        if isinstance(item, dict):
            return {str(key): clean(val, "{}.{}".format(context, key)) for key, val in item.items()}
        if isinstance(item, list):
            raise PackError("{} does not accept list values".format(context))
        if item is None:
            raise PackError("{} cannot be empty".format(context))
        return str(item)

    result = {str(key): clean(val, "init.{}".format(key)) for key, val in source.items()}
    language = str(result.get("language") or "").strip().lower()
    result["language"] = language if language in LANGUAGE_OPTIONS else DEFAULT_LANGUAGE
    theme = str(result.get("theme") or "").strip().lower()
    result["theme"] = theme if theme in THEME_OPTIONS else DEFAULT_THEME
    legacy = str(result.pop("data_source", "") or "").strip().lower()
    raw_sync = result.get("sync")
    raw_sync = raw_sync if isinstance(raw_sync, dict) else {}
    result["sync"] = _normalize_sync(raw_sync, legacy)
    return result


def _normalize_sync(raw: dict[str, Any], legacy: str = "") -> dict[str, str]:
    """Remote sync block; the retired init.data_source key maps onto enabled."""
    def flag(value: Any, default: bool) -> str:
        if value is None or str(value).strip() == "":
            return "true" if default else "false"
        return "true" if str(value).strip().lower() in ("true", "1", "yes", "on") else "false"

    def number(value: Any, default: int, low: int, high: int) -> str:
        try:
            parsed = int(float(str(value).strip()))
        except (TypeError, ValueError):
            parsed = default
        return str(min(high, max(low, parsed)))

    enabled_default = legacy == "timus-runtime"
    conflict = str(raw.get("conflict") or SYNC_DEFAULTS["conflict"]).strip().lower()
    prefix = str(raw.get("local_prefix") or SYNC_DEFAULTS["local_prefix"]).strip() or SYNC_DEFAULTS["local_prefix"]
    return {
        "enabled": flag(raw.get("enabled"), enabled_default),
        "pull_interval": number(raw.get("pull_interval"), 30, 5, 3600),
        "batch": number(raw.get("batch"), 50, 1, 200),
        "local_prefix": prefix[:8],
        "conflict": conflict if conflict in SYNC_CONFLICTS else SYNC_DEFAULTS["conflict"],
    }


def parse_config_text(text: str) -> dict[str, Any]:
    entries = _entries(text)
    if not entries:
        raise PackError("semantic pack is empty")
    if entries[0][1] != 0:
        raise PackError("line {}: top-level indentation must be 0".format(entries[0][0]))
    root, pos = _parse_block(entries, 0, 0)
    if pos != len(entries):
        raise PackError("line {}: unexpected indentation".format(entries[pos][0]))
    unknown = set(root) - {"schema", "metadata", "init"}
    if unknown:
        raise PackError("unknown top-level section {}; only schema / metadata / init are supported".format(", ".join(sorted(unknown))))
    version = _scalar(root.get("schema", ""), "schema").strip()
    if version != SCHEMA:
        raise PackError("semantic pack schema must be {}, got \"{}\"".format(SCHEMA, version or "(empty)"))
    metadata_raw = _mapping(root.get("metadata"), "metadata")
    metadata_unknown = set(metadata_raw) - {"chatbot", "connector", "apps"}
    if metadata_unknown:
        raise PackError("metadata has unknown keys: {}".format(", ".join(sorted(metadata_unknown))))
    metadata = {
        "chatbot": _scalar(metadata_raw.get("chatbot", "OTER"), "metadata.chatbot"),
        "connector": _scalar(metadata_raw.get("connector", ""), "metadata.connector"),
        "apps": _normalize_apps(metadata_raw.get("apps", {})),
    }
    init = _normalize_init(root.get("init", {}))
    return {"metadata": metadata, "init": init}


def validate_config(config: Any, target_app: str = "", target_tables: tuple[str, ...] = (),
                    allow_pending: bool = False) -> None:
    if not isinstance(config, dict):
        raise PackError("configuration must be an object")
    metadata = config.get("metadata")
    if not isinstance(metadata, dict):
        raise PackError("configuration is missing the metadata section")
    init = config.get("init")
    if not isinstance(init, dict):
        raise PackError("configuration is missing the init section")
    extra = set(config) - {"metadata", "init"}
    if extra:
        raise PackError("configuration may only contain metadata and init sections")
    for key in ("chatbot", "connector"):
        value = metadata.get(key)
        if not isinstance(value, str) or not value.strip():
            raise PackError("metadata is missing top-level key: {}".format(key))
    apps = metadata.get("apps")
    if not isinstance(apps, dict) or not apps:
        raise PackError("semantic pack is missing the apps block")

    check_apps = [resolve_name({name.casefold(): name for name in apps}, target_app, "app")] if target_app else list(apps)
    for name in check_apps:
        item = apps[name]
        if not isinstance(item, dict):
            raise PackError("app {} must be a mapping".format(name))
        unknown = set(item) - set(SECTIONS) - {"sources", "pending", "relations", "formulas"}
        if unknown:
            raise PackError("app {} has unknown section {}, available: {}".format(name, ", ".join(sorted(unknown)), "/".join(SECTIONS)))
        missing = set(SECTIONS) - set(item)
        if missing:
            raise PackError("app {} is missing section {}".format(name, ", ".join(sorted(missing))))
        team_code = item.get("team_code")
        if not isinstance(team_code, str) or not team_code.strip():
            raise PackError("app {} is missing team_code".format(name))
        tables = item["tables"]
        if not isinstance(tables, dict) or not tables:
            raise PackError("app {} does not register tables".format(name))
        sources = item.get("sources") or {}
        used_tables: set[str] = set()
        for table_key, fields in tables.items():
            if not TABLE_KEY_RE.match(table_key):
                raise PackError("app {} table key {} must look like sys.<domain>".format(name, table_key))
            if not isinstance(fields, list) or not fields or not all(isinstance(f, str) and f.strip() for f in fields):
                raise PackError("app {} / {} field list cannot be empty and must be strings".format(name, table_key))
            if len(set(fields)) != len(fields):
                raise PackError("app {} / {} has duplicate fields".format(name, table_key))
            table_source = str(sources.get(table_key) or "")
            if not table_source.strip():
                raise PackError("app {} / {} is missing source (platform table name)".format(name, table_key))
            if table_source in used_tables:
                raise PackError("app {} has duplicate table source {}".format(name, table_source))
            used_tables.add(table_source)
            used_fields: set[str] = set()
            for field_key in fields:
                if not FIELD_KEY_RE.match(field_key) or not field_key.startswith(table_key + "."):
                    raise PackError("app {} / {} field key {} must look like {}.<field>".format(name, table_key, field_key, table_key))
                field_source = str(sources.get(field_key) or "")
                if not field_source.startswith("S."):
                    raise PackError("app {} / {} is missing source (S.<platform column>)".format(name, field_key))
                if field_source in used_fields:
                    raise PackError("app {} / {} has duplicate field source {}".format(name, table_key, field_source))
                used_fields.add(field_source)
        ids = item["table_ids"]
        if not isinstance(ids, dict):
            raise PackError("app {} table_ids must be a mapping".format(name))
        if ids and (set(ids) != set(tables) or not all(isinstance(v, str) and v.strip() for v in ids.values())
                    or len(set(ids.values())) != len(ids)):
            raise PackError("app {} table_ids must register a unique non-empty ID for each table".format(name))
        types = item["field_types"]
        if not isinstance(types, dict):
            raise PackError("app {} field_types must be a mapping".format(name))
        if types and set(types) != set(tables):
            raise PackError("app {} field_types does not match the tables".format(name))
        for table_key, fields in types.items():
            if not isinstance(fields, dict) or set(fields) != set(tables[table_key]) or not all(
                    isinstance(v, str) and v.strip() for v in fields.values()):
                raise PackError("app {} / {} field_types must match the registered fields one-to-one".format(name, table_key))
        i18n = item["i18n"]
        if not isinstance(i18n, dict):
            raise PackError("app {} i18n must be a mapping".format(name))
        for table_key, lang_fields in i18n.items():
            if table_key not in tables:
                raise PackError("app {} i18n table {} is not registered in tables".format(name, table_key))
            if not isinstance(lang_fields, dict):
                raise PackError("app {} i18n {} must be a mapping".format(name, table_key))
            for field_key, langs in lang_fields.items():
                if field_key != FORM_KEY and field_key not in tables[table_key]:
                    raise PackError("app {} / {} i18n field {} is not registered in tables".format(name, table_key, field_key))
                if not isinstance(langs, dict):
                    raise PackError("app {} / {} i18n {} must be a mapping".format(name, table_key, field_key))
                for lang, text in langs.items():
                    if lang not in LANGUAGES:
                        raise PackError("app {} / {} / {} i18n language {} is not supported, available: {}".format(
                            name, table_key, field_key, lang, "/".join(LANGUAGES)))
                    if not isinstance(text, str):
                        raise PackError("app {} / {} / {} / {} i18n name must be a string".format(
                            name, table_key, field_key, lang))
        options = item["options"]
        if not isinstance(options, dict):
            raise PackError("app {} options must be a mapping".format(name))
        all_fields = {field for fields in tables.values() for field in fields}
        for key, values in options.items():
            if key not in all_fields:
                raise PackError("app {} options key {} does not match a registered field".format(name, key))
            if not isinstance(values, list) or not values or not all(isinstance(v, str) and v.strip() for v in values):
                raise PackError("app {} options {} must be a non-empty list of strings".format(name, key))
        option_i18n = item["option_i18n"]
        if not isinstance(option_i18n, dict):
            raise PackError("app {} option_i18n must be a mapping".format(name))
        for key, opts in option_i18n.items():
            if key not in item["options"]:
                raise PackError("app {} option_i18n key {} is not registered in options".format(name, key))
            if not isinstance(opts, dict):
                raise PackError("app {} option_i18n {} must be a mapping".format(name, key))
            for option, langs in opts.items():
                if option not in item["options"][key]:
                    raise PackError("app {} / {} option_i18n option {} is not registered".format(name, key, option))
                if not isinstance(langs, dict):
                    raise PackError("app {} / {} / {} option_i18n must be a mapping".format(name, key, option))
                for lang, text in langs.items():
                    if lang not in LANGUAGES:
                        raise PackError("app {} / {} / {} option_i18n language {} is not supported, available: {}".format(
                            name, key, option, lang, "/".join(LANGUAGES)))
                    if not isinstance(text, str):
                        raise PackError("app {} / {} / {} / {} option_i18n name must be a string".format(
                            name, key, option, lang))
        roles = item["roles"]
        if not isinstance(roles, dict):
            raise PackError("app {} roles must be a mapping".format(name))
        for table_key, role_map in roles.items():
            if table_key not in tables:
                raise PackError("app {} roles table {} is not registered in tables".format(name, table_key))
            if not isinstance(role_map, dict):
                raise PackError("app {} roles {} must be a mapping".format(name, table_key))
            for role, field in role_map.items():
                if not isinstance(field, str) or field not in tables[table_key]:
                    raise PackError("app {} / {} role {} field {} is not registered in tables".format(
                        name, table_key, role, field))
        members = item["members"]
        if not isinstance(members, dict):
            raise PackError("app {} members must be a mapping".format(name))
        for member, open_id in members.items():
            if not isinstance(member, str) or not member.strip() or not isinstance(open_id, str) or not open_id.strip():
                raise PackError("app {} members name and ID cannot be empty".format(name))
        all_fields = {field for fields in tables.values() for field in fields}
        relations = item.get("relations", {})
        if not isinstance(relations, dict):
            raise PackError("app {} relations must be a mapping".format(name))
        for field_key, relation in relations.items():
            if field_key not in all_fields:
                raise PackError("app {} relations key {} does not match a registered field".format(name, field_key))
            if not isinstance(relation, dict):
                raise PackError("app {} relations {} must be a mapping".format(name, field_key))
            extra = set(relation) - set(RELATION_KEYS)
            if extra:
                raise PackError("app {} relations {} has unknown key {}".format(name, field_key, ", ".join(sorted(extra))))
            target_table = relation.get("table")
            target_field = relation.get("field")
            if target_table not in tables:
                raise PackError("app {} relations {} target table {} is not registered".format(name, field_key, target_table))
            if target_field not in tables[target_table]:
                raise PackError("app {} relations {} target field {} is not registered".format(name, field_key, target_field))
            local = relation.get("local")
            if local:
                owner_table = field_key.rsplit(".", 1)[0]
                if local not in tables[owner_table]:
                    raise PackError("app {} relations {} local field {} is not registered".format(name, field_key, local))
            target_key = relation.get("key")
            if target_key and target_key not in tables[target_table]:
                raise PackError("app {} relations {} key field {} is not registered".format(name, field_key, target_key))
        formulas = item.get("formulas", {})
        if not isinstance(formulas, dict):
            raise PackError("app {} formulas must be a mapping".format(name))
        for field_key, expression in formulas.items():
            if field_key not in all_fields:
                raise PackError("app {} formulas key {} does not match a registered field".format(name, field_key))
            if not isinstance(expression, str) or not expression.strip():
                raise PackError("app {} formulas {} must be a non-empty expression".format(name, field_key))
            if "\n" in expression or "\r" in expression:
                raise PackError("app {} formulas {} cannot contain newlines".format(name, field_key))
        for table_key in (target_tables or ()):
            if table_key not in tables:
                raise PackError("app {} does not register table {}".format(name, table_key))
        pending = item.get("pending") or []
        if pending and not allow_pending:
            raise PackError("app {} has pending field keys: {}; confirm system field keys on the config page first".format(name, ", ".join(pending)))

    language = init.get("language", DEFAULT_LANGUAGE)
    if not isinstance(language, str) or language.lower() not in LANGUAGE_OPTIONS:
        raise PackError("init.language only supports {}".format(" / ".join(LANGUAGE_OPTIONS)))
    theme = init.get("theme", DEFAULT_THEME)
    if not isinstance(theme, str) or theme.lower() not in THEME_OPTIONS:
        raise PackError("init.theme only supports {}".format(" / ".join(THEME_OPTIONS)))
    sync = init.get("sync", {})
    if not isinstance(sync, dict):
        raise PackError("init.sync must be a mapping")
    enabled = sync.get("enabled", SYNC_DEFAULTS["enabled"])
    if str(enabled).strip().lower() not in ("true", "false"):
        raise PackError("init.sync.enabled only supports true / false")
    for key, low, high in (("pull_interval", 5, 3600), ("batch", 1, 200)):
        try:
            value = int(str(sync.get(key, SYNC_DEFAULTS[key])).strip())
        except (TypeError, ValueError):
            raise PackError("init.sync.{} must be an integer".format(key))
        if not low <= value <= high:
            raise PackError("init.sync.{} must be between {} and {}".format(key, low, high))
    conflict = str(sync.get("conflict", SYNC_DEFAULTS["conflict"])).strip().lower()
    if conflict not in SYNC_CONFLICTS:
        raise PackError("init.sync.conflict only supports {}".format(" / ".join(SYNC_CONFLICTS)))
    prefix = str(sync.get("local_prefix", SYNC_DEFAULTS["local_prefix"]) or "").strip()
    if not prefix or len(prefix) > 8:
        raise PackError("init.sync.local_prefix must be 1-8 characters")
    if "sqlite_path" in init and (not isinstance(init["sqlite_path"], str) or not init["sqlite_path"].strip()):
        raise PackError("init.sqlite_path must be a non-empty path")
    billing = init.get("billing_item")
    if not isinstance(billing, dict):
        raise PackError("init is missing the billing_item setup")
    extra_billing = set(billing) - {"id", "name"}
    if extra_billing:
        raise PackError("init.billing_item only supports id and name")
    for key in ("id", "name"):
        value = billing.get(key)
        if not isinstance(value, str) or not value.strip():
            raise PackError("init.billing_item.{} cannot be empty".format(key))
        if is_placeholder(value):
            raise PackError("init.billing_item.{} cannot be a placeholder".format(key))
    for key, value in init.items():
        if key == "billing_item":
            continue

        def check_init(item: Any, context: str) -> None:
            if isinstance(item, dict):
                if not item:
                    raise PackError("{} cannot be an empty mapping".format(context))
                for child, val in item.items():
                    check_init(val, "{}.{}".format(context, child))
            elif not isinstance(item, str) or not item.strip():
                raise PackError("{} must be a non-empty string or mapping".format(context))

        check_init(value, "init.{}".format(key))


def load_config(path: str) -> dict[str, Any]:
    file = Path(path).expanduser().resolve()
    if not file.is_file():
        raise PackError("semantic pack not found: {}".format(file))
    config = parse_config_text(file.read_text(encoding="utf-8"))
    validate_config(config, allow_pending=True)
    return config


def load_pack(path: str, target_app: str = "", target_tables: tuple[str, ...] = ()) -> dict[str, Any]:
    """Load and validate the pack; with target_app / target_tables only the target scope is validated."""
    file = Path(path).expanduser().resolve()
    if not file.is_file():
        raise PackError("semantic pack not found: {}".format(file))
    config = parse_config_text(file.read_text(encoding="utf-8"))
    validate_config(config, target_app, target_tables, allow_pending=True)
    metadata = config["metadata"]
    apps = metadata["apps"]
    meta = {"chatbot": metadata["chatbot"], "connector": metadata["connector"]}
    return {"meta": meta, "metadata": metadata, "apps": apps, "init": config["init"], "config": config}


def billing_item(pack: dict[str, Any]) -> dict[str, str]:
    init = pack.get("init")
    item = init.get("billing_item") if isinstance(init, dict) else None
    if not isinstance(item, dict) or not item.get("id") or not item.get("name"):
        raise PackError("semantic pack is missing the init.billing_item setup")
    return {"id": str(item["id"]), "name": str(item["name"])}


def _quote(value: Any) -> str:
    text = str(value)
    if "\n" in text or "\r" in text:
        raise PackError("configuration values cannot contain newlines")
    return json.dumps(text, ensure_ascii=False)


def _key(value: str) -> str:
    text = str(value)
    if not text or text != text.strip() or any(ch in text for ch in ":#\"'\n\r"):
        return _quote(text)
    return text


def _list(items: Any, context: str) -> str:
    if not isinstance(items, list) or not items:
        raise PackError("{} must be a non-empty list".format(context))
    parts: list[str] = []
    for item in items:
        text = str(item)
        if not text or text != text.strip() or "|" in text or "\n" in text or "\r" in text:
            raise PackError("{} has an invalid list item: {}".format(context, text))
        parts.append(text)
    return "|".join(parts)


def dump_config(config: dict[str, Any], header: str | None = None) -> str:
    validate_config(config, allow_pending=True)
    metadata = config["metadata"]
    lines = (header or DEFAULT_HEADER).rstrip("\n").splitlines()
    lines.extend([
        "schema: {}".format(SCHEMA),
        "metadata:",
        "  chatbot: " + _quote(metadata["chatbot"]),
        "  connector: " + _quote(metadata["connector"]),
        "  apps:",
    ])
    for app_name, app in metadata["apps"].items():
        lines.append("    {}:".format(_key(app_name)))
        lines.append("      team_code: {}".format(_quote(app["team_code"])))
        lines.append("      tables:")
        sources = app.get("sources") or {}
        i18n = app.get("i18n") or {}
        pending = set(app.get("pending") or [])
        for table_key, fields in app["tables"].items():
            lines.append("        {}:".format(_key(table_key)))
            lines.append("          source: {}".format(_quote(sources.get(table_key, ""))))
            table_id = (app.get("table_ids") or {}).get(table_key, "")
            if table_id:
                lines.append("          table_id: {}".format(_quote(table_id)))
            table_langs = (i18n.get(table_key) or {}).get(FORM_KEY) or {}
            for lang in LANGUAGES:
                if table_langs.get(lang):
                    lines.append("          {}: {}".format(lang, _quote(table_langs[lang])))
            lines.append("          fields:")
            types = (app.get("field_types") or {}).get(table_key, {})
            for field_key in fields:
                lines.append("            {}:".format(_key(field_key)))
                lines.append("              source: {}".format(_quote(sources.get(field_key, ""))))
                lines.append("              type: {}".format(_quote(types.get(field_key, ""))))
                field_langs = (i18n.get(table_key) or {}).get(field_key) or {}
                for lang in LANGUAGES:
                    if field_langs.get(lang):
                        lines.append("              {}: {}".format(lang, _quote(field_langs[lang])))
                options = (app.get("options") or {}).get(field_key)
                if options:
                    lines.append("              options: {}".format(_list(options, "app {}.options.{}".format(app_name, field_key))))
                if field_key in pending:
                    lines.append("              pending: true")
        if app.get("option_i18n"):
            lines.append("      option_i18n:")
            for key, options in app["option_i18n"].items():
                rows = {option: {lang: langs[lang] for lang in LANGUAGES if langs.get(lang)}
                        for option, langs in options.items()}
                rows = {option: langs for option, langs in rows.items() if langs}
                if not rows:
                    continue
                lines.append("        {}:".format(_key(key)))
                for option, langs in rows.items():
                    lines.append("          {}:".format(_key(option)))
                    for lang, text in langs.items():
                        lines.append("            {}: {}".format(_key(lang), _quote(text)))
        if app.get("roles"):
            lines.append("      roles:")
            for table_key, role_map in app["roles"].items():
                if not role_map:
                    continue
                lines.append("        {}:".format(_key(table_key)))
                for role, field in role_map.items():
                    lines.append("          {}: {}".format(_key(role), _quote(field)))
        if app.get("members"):
            lines.append("      members:")
            for member, open_id in app["members"].items():
                lines.append("        {}: {}".format(_key(member), _quote(open_id)))
        if app.get("relations"):
            lines.append("      relations:")
            for field_key, relation in app["relations"].items():
                lines.append("        {}:".format(_key(field_key)))
                for part in RELATION_KEYS:
                    if relation.get(part):
                        lines.append("          {}: {}".format(part, _quote(relation[part])))
        if app.get("formulas"):
            lines.append("      formulas:")
            for field_key, expression in app["formulas"].items():
                lines.append("        {}: {}".format(_key(field_key), _quote(expression)))

    lines.append("init:")

    def dump_mapping(mapping: dict[str, Any], indent: int) -> None:
        for key, value in mapping.items():
            if isinstance(value, dict):
                if not value:
                    continue
                lines.append(" " * indent + "{}:".format(_key(key)))
                dump_mapping(value, indent + 2)
            else:
                lines.append(" " * indent + "{}: {}".format(_key(key), _quote(value)))

    dump_mapping(config["init"], 2)
    return "\n".join(lines) + "\n"


def _read_header(path: Path) -> str:
    if not path.is_file():
        return DEFAULT_HEADER
    header: list[str] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            header.append(line)
            continue
        break
    while header and not header[-1].strip():
        header.pop()
    return "\n".join(header) if header else DEFAULT_HEADER


def write_config(path: str, config: dict[str, Any], header: str | None = None) -> None:
    target = Path(path).expanduser().resolve()
    if not target.parent.is_dir():
        raise PackError("configuration directory does not exist: {}".format(target.parent))
    text = dump_config(config, header if header is not None else _read_header(target))
    mode = (target.stat().st_mode & 0o777) if target.exists() else 0o644
    fd, name = tempfile.mkstemp(prefix=".timus-team-", suffix=".tmp", dir=str(target.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(name, mode)
        os.replace(name, target)
    finally:
        Path(name).unlink(missing_ok=True)


def resolve_app(pack: dict[str, Any], app: str) -> str:
    return resolve_name({name.casefold(): name for name in pack["apps"]}, app, "app")


def resolve_table(pack: dict[str, Any], app: str, table: str) -> str:
    tables = pack["apps"][app]["tables"]
    keys = {key.casefold(): key for key in tables}
    sources = pack["apps"][app].get("sources") or {}
    for key, src in sources.items():
        if key in tables:
            keys.setdefault(src.casefold(), key)
    return resolve_name(keys, table, "table")


def table_fields(pack: dict[str, Any], app: str, table: str) -> list[str]:
    return list(pack["apps"][app]["tables"][table])


def resolve_field(pack: dict[str, Any], app: str, table: str, token: str) -> str:
    return resolve_name({name.casefold(): name for name in table_fields(pack, app, table)}, token, "field")


def role_field(pack: dict[str, Any], app: str, table: str, role: str, required: bool = True) -> str:
    field = pack["apps"][app]["roles"].get(table, {}).get(role, "")
    if not field and required:
        raise PackError("app {} / table {} does not declare role {}".format(app, table, role))
    return field


def table_options(pack: dict[str, Any], app: str, table: str, field: str) -> list[str]:
    return list(pack["apps"][app]["options"].get(field, []))


# ---- platform value helpers (one rule for every page and validator) ----

def number_text(number: float | int) -> str:
    value = float(number)
    if value.is_integer():
        return str(int(value))
    return ("%.6f" % value).rstrip("0").rstrip(".")


def value_text(value: Any, first: bool = False) -> str:
    """Flatten platform values (rich text list, user list, formula wrapper) into display text.

    first=True keeps only the leading item of a list, which is what Lookup and User fields need.
    """
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return number_text(value)
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        parts = value[:1] if first else value
        return "".join(value_text(part, first) for part in parts)
    if isinstance(value, dict):
        if "value" in value:
            return value_text(value["value"], first)
        for key in ("text", "name", "en_name", "id"):
            if key in value and value[key] is not None:
                return str(value[key])
    return str(value)


# ---- Chinese labels / platform-name translation helpers ----

def source_of(app: dict[str, Any], key: str) -> str:
    return str((app.get("sources") or {}).get(key) or "")


def key_of_source(app: dict[str, Any], source: str, table_key: str = "") -> str:
    """Look up a sys key by platform name; with table_key only that table's fields are searched."""
    sources = app.get("sources") or {}
    tables = app.get("tables") or {}
    if table_key:
        for field_key in tables.get(table_key, []):
            if sources.get(field_key) == source:
                return field_key
        return ""
    for key, value in sources.items():
        if key in tables and value == source:
            return key
    return ""


class Bridge:
    """Fetch adapter translating between sys.* keys and platform names (translate out, restore in)."""

    def __init__(self, app: dict[str, Any], fetch):
        self.app = app
        self.raw = fetch

    def __call__(self, team: str, table_key: str, query, fields):
        app = self.app
        platform_table = source_of(app, table_key) or table_key
        platform_fields = [source_of(app, f) or f for f in fields]
        platform_query = [{**item, "name": source_of(app, item.get("name", "")) or item.get("name", "")}
                          for item in (query or []) if isinstance(item, dict)]
        rows = self.raw(team, platform_table, platform_query, platform_fields)
        out = []
        for row in rows or []:
            if not isinstance(row, dict):
                continue
            copied = dict(row)
            copied["payloadFieldList"] = [
                {**f, "name": key_of_source(app, f.get("name", ""), table_key) or f.get("name", "")}
                for f in row.get("payloadFieldList", []) if isinstance(f, dict)]
            out.append(copied)
        return out
