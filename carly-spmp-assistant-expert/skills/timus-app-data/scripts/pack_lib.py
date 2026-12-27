"""语义包解析与写回：metadata 元数据、init 初始化配置（schema 2）。

schema 2 约定：
- 表键 sys.<domain>，字段键 sys.<domain>.<field>；代码内只用系统键。
- source 字段登记平台中文表名 / 中文列名（S.xxx），只在边界翻译时使用。
- 中文标签由 source 推导（表取原值，字段去掉 S. 前缀），英文标签存在 en；ja/ko 预留，允许出现但不校验、不展示。
- pending 字段为同步时未知中文名生成的占位键，配置保存前必须人工确认改名。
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
UI_LANGS = ("en",)
LANGUAGE_OPTIONS = ("zh", "en")
DEFAULT_LANGUAGE = "zh"
THEME_OPTIONS = ("light", "dark")
DEFAULT_THEME = "dark"
FORM_KEY = "表单"
TABLE_KEY_RE = re.compile(r"^sys\.[a-z][a-z0-9_]*$")
FIELD_KEY_RE = re.compile(r"^sys\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$")
PLACEHOLDER_RE = re.compile(r"^sys\.[a-z][a-z0-9_]*\.unknown_[0-9a-f]{4}$")
DEFAULT_HEADER = "# 系统字段键为 sys.<域>.<字段>，source 登记平台中文表名/列名（S.xxx），仅用于边界翻译。"


class PackError(ToolError):
    """语义包格式不合法。"""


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
        raise PackError("列表不能含空项：{}".format(value))
    return items


def is_placeholder(value: str) -> bool:
    """示例 / 占位编码：空、TODO_*、tblDemo*、*_RECORD_*、<...>。"""
    text = str(value).strip()
    upper = text.upper()
    return (not text or upper.startswith("TODO_") or text.startswith("tblDemo")
            or "_RECORD_" in upper or (text.startswith("<") and text.endswith(">")))


def resolve_name(mapping: dict[str, str], token: str, kind: str) -> str:
    key = (token or "").strip().casefold()
    if not key:
        raise PackError("未指定{}".format(kind))
    if key in mapping:
        return mapping[key]
    hits = {name for alias, name in mapping.items() if key in alias}
    if len(hits) == 1:
        return hits.pop()
    if len(hits) > 1:
        raise PackError("{}「{}」匹配多个：{}。请明确指定".format(kind, token, "、".join(sorted(hits))))
    raise PackError("未知{}「{}」。可用：{}".format(kind, token, "、".join(sorted(set(mapping.values()))) or "(空)"))


def _entries(text: str) -> list[tuple[int, int, str]]:
    entries: list[tuple[int, int, str]] = []
    for lineno, raw in enumerate(text.splitlines(), 1):
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        if "\t" in raw[:len(raw) - len(raw.lstrip())]:
            raise PackError("第 {} 行缩进不能使用制表符".format(lineno))
        stripped = raw.lstrip(" ")
        indent = len(raw) - len(stripped)
        if indent % 2:
            raise PackError("第 {} 行缩进须为 2 的倍数".format(lineno))
        content = stripped.rstrip()
        if ":" not in content:
            raise PackError("第 {} 行缺少冒号：{}".format(lineno, content))
        entries.append((lineno, indent, content))
    return entries


def _parse_block(entries: list[tuple[int, int, str]], pos: int, indent: int) -> tuple[dict[str, Any], int]:
    result: dict[str, Any] = {}
    while pos < len(entries):
        lineno, current, content = entries[pos]
        if current < indent:
            break
        if current > indent:
            raise PackError("第 {} 行缩进不属于任何段：{}".format(lineno, content))
        raw_key, sep, raw_value = content.partition(":")
        if not sep:
            raise PackError("第 {} 行缺少冒号：{}".format(lineno, content))
        key = unquote(raw_key.strip())
        if not key:
            raise PackError("第 {} 行键为空".format(lineno))
        if key in result:
            raise PackError("第 {} 行重复键：{}".format(lineno, key))
        value = raw_value.strip()
        if value:
            result[key] = unquote(value)
            pos += 1
            continue
        child_pos = pos + 1
        if child_pos >= len(entries) or entries[child_pos][1] <= current:
            raise PackError("第 {} 行块 {} 不能为空".format(lineno, key))
        if entries[child_pos][1] != current + 2:
            raise PackError("第 {} 行缩进应为 {} 个空格".format(entries[child_pos][0], current + 2))
        child, pos = _parse_block(entries, child_pos, current + 2)
        result[key] = child
    return result, pos


def _scalar(value: Any, context: str) -> str:
    if isinstance(value, dict) or value is None:
        raise PackError("{} 须为字符串".format(context))
    return str(value)


def _mapping(value: Any, context: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise PackError("{} 须为映射".format(context))
    return value


def _string_map(value: Any, context: str) -> dict[str, str]:
    source = _mapping(value, context)
    result: dict[str, str] = {}
    for key, item in source.items():
        name = _scalar(key, context + " 的键")
        if not name.strip():
            raise PackError("{} 的键不能为空".format(context))
        result[name] = _scalar(item, "{}.{}".format(context, name))
    return result


def _lang_map(value: Any, context: str) -> dict[str, str]:
    source = _mapping(value, context)
    result: dict[str, str] = {}
    for lang, text in source.items():
        code = _scalar(lang, context + " 的语种")
        if code not in LANGUAGES:
            raise PackError("{} 不支持语种 {}，可用：{}".format(context, code, "/".join(LANGUAGES)))
        result[code] = _scalar(text, "{}.{}".format(context, code))
    return result


def _option_i18n_map(value: Any, context: str) -> dict[str, dict[str, dict[str, str]]]:
    source = _mapping(value, context)
    result: dict[str, dict[str, dict[str, str]]] = {}
    for key_name, raw_options in source.items():
        key = _scalar(key_name, context + " 的键")
        options_raw = _mapping(raw_options, "{}.{}".format(context, key))
        options: dict[str, dict[str, str]] = {}
        for option_name, raw_langs in options_raw.items():
            option = _scalar(option_name, "{}.{} 的选项".format(context, key))
            options[option] = _lang_map(raw_langs, "{}.{}.{}".format(context, key, option))
        result[key] = options
    return result


def _as_bool(value: Any, context: str) -> bool:
    text = _scalar(value, context).strip().lower()
    if text in ("true", "yes", "1"):
        return True
    if text in ("false", "no", "0", ""):
        return False
    raise PackError("{} 须为 true 或 false".format(context))


APP_KEYS = ("team_code", "tables", "option_i18n", "roles", "members")
TABLE_KEYS = ("source", "table_id", "en", "ja", "ko", "fields")
FIELD_KEYS = ("source", "type", "en", "ja", "ko", "options", "pending")


def _normalize_apps(value: Any) -> dict[str, dict[str, Any]]:
    source = _mapping(value, "metadata.apps")
    apps: dict[str, dict[str, Any]] = {}
    for app_name, raw_app in source.items():
        app_key = _scalar(app_name, "metadata.apps 的应用名")
        if not app_key.strip():
            raise PackError("metadata.apps 的应用名不能为空")
        if app_key in apps:
            raise PackError("重复应用：{}".format(app_key))
        app_raw = _mapping(raw_app, "应用 {}".format(app_key))
        unknown = set(app_raw) - set(APP_KEYS)
        if unknown:
            raise PackError("应用 {} 未知段 {}，可用：{}".format(
                app_key, "、".join(sorted(unknown)), "/".join(APP_KEYS)))
        app: dict[str, Any] = {
            "team_code": _scalar(app_raw.get("team_code", ""), "应用 {}.team_code".format(app_key)),
            "tables": {}, "table_ids": {}, "field_types": {}, "i18n": {},
            "options": {}, "option_i18n": {}, "roles": {}, "members": {},
            "sources": {}, "pending": [],
        }
        tables_raw = _mapping(app_raw.get("tables", {}), "应用 {}.tables".format(app_key))
        for table_key, raw_table in tables_raw.items():
            key = _scalar(table_key, "应用 {}.tables 的表键".format(app_key))
            if not TABLE_KEY_RE.match(key):
                raise PackError("应用 {} 的表键 {} 须形如 sys.<domain>".format(app_key, key))
            record = _mapping(raw_table, "应用 {}.tables.{}".format(app_key, key))
            extra = set(record) - set(TABLE_KEYS)
            if extra:
                raise PackError("应用 {} / {} 未知键 {}，可用：{}".format(
                    app_key, key, "、".join(sorted(extra)), "/".join(TABLE_KEYS)))
            table_source = _scalar(record.get("source", ""), "应用 {}.tables.{}.source".format(app_key, key)).strip()
            if not table_source:
                raise PackError("应用 {} / {} 缺少 source（平台表名）".format(app_key, key))
            if table_source in {app["sources"].get(x) for x in app["tables"]}:
                raise PackError("应用 {} 的表 source {} 重复".format(app_key, table_source))
            app["sources"][key] = table_source
            table_id = _scalar(record.get("table_id", ""), "应用 {}.tables.{}.table_id".format(app_key, key)).strip()
            if table_id:
                app["table_ids"][key] = table_id
            langs = {lang: _scalar(record[lang], "应用 {}.tables.{}.{}".format(app_key, key, lang))
                     for lang in LANGUAGES if lang in record}
            if langs:
                app["i18n"][key] = {FORM_KEY: langs}
            fields_raw = _mapping(record.get("fields", {}), "应用 {}.tables.{}.fields".format(app_key, key))
            if not fields_raw:
                raise PackError("应用 {} / {} 的字段列表不能为空".format(app_key, key))
            fields: list[str] = []
            types: dict[str, str] = {}
            for field_key, raw_field in fields_raw.items():
                fk = _scalar(field_key, "应用 {} / {} 的字段键".format(app_key, key))
                if not FIELD_KEY_RE.match(fk) or not fk.startswith(key + "."):
                    raise PackError("应用 {} / {} 的字段键 {} 须形如 {}.<field>".format(app_key, key, fk, key))
                if fk in fields:
                    raise PackError("应用 {} / {} 的字段不能重复".format(app_key, key))
                fld = _mapping(raw_field, "应用 {} / {}".format(app_key, fk))
                fx = set(fld) - set(FIELD_KEYS)
                if fx:
                    raise PackError("应用 {} / {} 未知键 {}，可用：{}".format(
                        app_key, fk, "、".join(sorted(fx)), "/".join(FIELD_KEYS)))
                fsource = _scalar(fld.get("source", ""), "应用 {}.{}.source".format(app_key, fk)).strip()
                if not fsource.startswith("S.") or len(fsource) <= 2:
                    raise PackError("应用 {} / {} 的 source 须形如 S.<平台列名>".format(app_key, fk))
                if fsource in {app["sources"].get(x) for x in fields}:
                    raise PackError("应用 {} / {} 的字段 source {} 重复".format(app_key, key, fsource))
                app["sources"][fk] = fsource
                ftype = _scalar(fld.get("type", ""), "应用 {}.{}.type".format(app_key, fk)).strip()
                if not ftype:
                    raise PackError("应用 {} / {} 缺少 type".format(app_key, fk))
                types[fk] = ftype
                if "options" in fld:
                    app["options"][fk] = split_list(_scalar(fld["options"], "应用 {}.{}.options".format(app_key, fk)))
                if "pending" in fld and _as_bool(fld["pending"], "应用 {}.{}.pending".format(app_key, fk)):
                    app["pending"].append(fk)
                flangs = {lang: _scalar(fld[lang], "应用 {}.{}.{}".format(app_key, fk, lang))
                          for lang in LANGUAGES if lang in fld}
                if flangs:
                    app["i18n"].setdefault(key, {})[fk] = flangs
                fields.append(fk)
            app["tables"][key] = fields
            app["field_types"][key] = types
        app["option_i18n"] = _option_i18n_map(app_raw.get("option_i18n", {}), "应用 {}.option_i18n".format(app_key))
        roles_raw = _mapping(app_raw.get("roles", {}), "应用 {}.roles".format(app_key))
        for table_key, raw_roles in roles_raw.items():
            if table_key not in app["tables"]:
                raise PackError("应用 {} 的 roles 表 {} 未在 tables 登记".format(app_key, table_key))
            app["roles"][table_key] = _string_map(raw_roles, "应用 {}.roles.{}".format(app_key, table_key))
        app["members"] = _string_map(app_raw.get("members", {}), "应用 {}.members".format(app_key))
        apps[app_key] = app
    return apps


def _normalize_init(value: Any) -> dict[str, Any]:
    source = _mapping(value, "init") if value is not None else {}

    def clean(item: Any, context: str) -> Any:
        if isinstance(item, dict):
            return {str(key): clean(val, "{}.{}".format(context, key)) for key, val in item.items()}
        if isinstance(item, list):
            raise PackError("{} 不支持列表值".format(context))
        if item is None:
            raise PackError("{} 不能为空值".format(context))
        return str(item)

    result = {str(key): clean(val, "init.{}".format(key)) for key, val in source.items()}
    language = str(result.get("language") or "").strip().lower()
    result["language"] = language if language in LANGUAGE_OPTIONS else DEFAULT_LANGUAGE
    theme = str(result.get("theme") or "").strip().lower()
    result["theme"] = theme if theme in THEME_OPTIONS else DEFAULT_THEME
    return result


def parse_config_text(text: str) -> dict[str, Any]:
    entries = _entries(text)
    if not entries:
        raise PackError("语义包为空")
    if entries[0][1] != 0:
        raise PackError("第 {} 行顶层缩进须为 0".format(entries[0][0]))
    root, pos = _parse_block(entries, 0, 0)
    if pos != len(entries):
        raise PackError("第 {} 行缩进异常".format(entries[pos][0]))
    unknown = set(root) - {"schema", "metadata", "init"}
    if unknown:
        raise PackError("未知顶层段 {}，仅支持 schema / metadata / init".format("、".join(sorted(unknown))))
    version = _scalar(root.get("schema", ""), "schema").strip()
    if version != SCHEMA:
        raise PackError("语义包 schema 须为 {}，实际为「{}」".format(SCHEMA, version or "(空)"))
    metadata_raw = _mapping(root.get("metadata"), "metadata")
    metadata_unknown = set(metadata_raw) - {"chatbot", "connector", "apps"}
    if metadata_unknown:
        raise PackError("metadata 未知键：{}".format("、".join(sorted(metadata_unknown))))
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
        raise PackError("配置须为对象")
    metadata = config.get("metadata")
    if not isinstance(metadata, dict):
        raise PackError("配置缺少 metadata 段")
    init = config.get("init")
    if not isinstance(init, dict):
        raise PackError("配置缺少 init 段")
    extra = set(config) - {"metadata", "init"}
    if extra:
        raise PackError("配置只能包含 metadata 与 init 段")
    for key in ("chatbot", "connector"):
        value = metadata.get(key)
        if not isinstance(value, str) or not value.strip():
            raise PackError("metadata 缺少顶层键：{}".format(key))
    apps = metadata.get("apps")
    if not isinstance(apps, dict) or not apps:
        raise PackError("语义包缺少 apps 块")

    check_apps = [resolve_name({name.casefold(): name for name in apps}, target_app, "应用")] if target_app else list(apps)
    for name in check_apps:
        item = apps[name]
        if not isinstance(item, dict):
            raise PackError("应用 {} 须为映射".format(name))
        unknown = set(item) - set(SECTIONS) - {"sources", "pending"}
        if unknown:
            raise PackError("应用 {} 未知段 {}，可用：{}".format(name, "、".join(sorted(unknown)), "/".join(SECTIONS)))
        missing = set(SECTIONS) - set(item)
        if missing:
            raise PackError("应用 {} 缺少段 {}".format(name, "、".join(sorted(missing))))
        team_code = item.get("team_code")
        if not isinstance(team_code, str) or not team_code.strip():
            raise PackError("应用 {} 缺少 team_code".format(name))
        tables = item["tables"]
        if not isinstance(tables, dict) or not tables:
            raise PackError("应用 {} 未登记 tables".format(name))
        sources = item.get("sources") or {}
        used_tables: set[str] = set()
        for table_key, fields in tables.items():
            if not TABLE_KEY_RE.match(table_key):
                raise PackError("应用 {} 的表键 {} 须形如 sys.<domain>".format(name, table_key))
            if not isinstance(fields, list) or not fields or not all(isinstance(f, str) and f.strip() for f in fields):
                raise PackError("应用 {} / {} 的字段列表不能为空且须为字符串".format(name, table_key))
            if len(set(fields)) != len(fields):
                raise PackError("应用 {} / {} 的字段不能重复".format(name, table_key))
            table_source = str(sources.get(table_key) or "")
            if not table_source.strip():
                raise PackError("应用 {} / {} 缺少 source（平台表名）".format(name, table_key))
            if table_source in used_tables:
                raise PackError("应用 {} 的表 source {} 重复".format(name, table_source))
            used_tables.add(table_source)
            used_fields: set[str] = set()
            for field_key in fields:
                if not FIELD_KEY_RE.match(field_key) or not field_key.startswith(table_key + "."):
                    raise PackError("应用 {} / {} 的字段键 {} 须形如 {}.<field>".format(name, table_key, field_key, table_key))
                field_source = str(sources.get(field_key) or "")
                if not field_source.startswith("S."):
                    raise PackError("应用 {} / {} 缺少 source（S.<平台列名>）".format(name, field_key))
                if field_source in used_fields:
                    raise PackError("应用 {} / {} 的字段 source {} 重复".format(name, table_key, field_source))
                used_fields.add(field_source)
        ids = item["table_ids"]
        if not isinstance(ids, dict):
            raise PackError("应用 {} 的 table_ids 须为映射".format(name))
        if ids and (set(ids) != set(tables) or not all(isinstance(v, str) and v.strip() for v in ids.values())
                    or len(set(ids.values())) != len(ids)):
            raise PackError("应用 {} 的 table_ids 须为每张表登记唯一的非空 ID".format(name))
        types = item["field_types"]
        if not isinstance(types, dict):
            raise PackError("应用 {} 的 field_types 须为映射".format(name))
        if types and set(types) != set(tables):
            raise PackError("应用 {} 的 field_types 与 tables 表名不一致".format(name))
        for table_key, fields in types.items():
            if not isinstance(fields, dict) or set(fields) != set(tables[table_key]) or not all(
                    isinstance(v, str) and v.strip() for v in fields.values()):
                raise PackError("应用 {} / {} 的 field_types 须与登记字段一一对应".format(name, table_key))
        i18n = item["i18n"]
        if not isinstance(i18n, dict):
            raise PackError("应用 {} 的 i18n 须为映射".format(name))
        for table_key, lang_fields in i18n.items():
            if table_key not in tables:
                raise PackError("应用 {} 的 i18n 表 {} 未在 tables 登记".format(name, table_key))
            if not isinstance(lang_fields, dict):
                raise PackError("应用 {} 的 i18n {} 须为映射".format(name, table_key))
            for field_key, langs in lang_fields.items():
                if field_key != FORM_KEY and field_key not in tables[table_key]:
                    raise PackError("应用 {} / {} 的 i18n 字段 {} 未在 tables 登记".format(name, table_key, field_key))
                if not isinstance(langs, dict):
                    raise PackError("应用 {} / {} 的 i18n {} 须为映射".format(name, table_key, field_key))
                for lang, text in langs.items():
                    if lang not in LANGUAGES:
                        raise PackError("应用 {} / {} / {} 的 i18n 语种 {} 不支持，可用：{}".format(
                            name, table_key, field_key, lang, "/".join(LANGUAGES)))
                    if not isinstance(text, str):
                        raise PackError("应用 {} / {} / {} / {} 的 i18n 名称须为字符串".format(
                            name, table_key, field_key, lang))
        options = item["options"]
        if not isinstance(options, dict):
            raise PackError("应用 {} 的 options 须为映射".format(name))
        all_fields = {field for fields in tables.values() for field in fields}
        for key, values in options.items():
            if key not in all_fields:
                raise PackError("应用 {} 的 options 键 {} 未对应已登记字段".format(name, key))
            if not isinstance(values, list) or not values or not all(isinstance(v, str) and v.strip() for v in values):
                raise PackError("应用 {} 的 options {} 须为非空字符串列表".format(name, key))
        option_i18n = item["option_i18n"]
        if not isinstance(option_i18n, dict):
            raise PackError("应用 {} 的 option_i18n 须为映射".format(name))
        for key, opts in option_i18n.items():
            if key not in item["options"]:
                raise PackError("应用 {} 的 option_i18n 键 {} 未在 options 登记".format(name, key))
            if not isinstance(opts, dict):
                raise PackError("应用 {} 的 option_i18n {} 须为映射".format(name, key))
            for option, langs in opts.items():
                if option not in item["options"][key]:
                    raise PackError("应用 {} / {} 的 option_i18n 选项 {} 未登记".format(name, key, option))
                if not isinstance(langs, dict):
                    raise PackError("应用 {} / {} / {} 的 option_i18n 须为映射".format(name, key, option))
                for lang, text in langs.items():
                    if lang not in LANGUAGES:
                        raise PackError("应用 {} / {} / {} 的 option_i18n 语种 {} 不支持，可用：{}".format(
                            name, key, option, lang, "/".join(LANGUAGES)))
                    if not isinstance(text, str):
                        raise PackError("应用 {} / {} / {} / {} 的 option_i18n 名称须为字符串".format(
                            name, key, option, lang))
        roles = item["roles"]
        if not isinstance(roles, dict):
            raise PackError("应用 {} 的 roles 须为映射".format(name))
        for table_key, role_map in roles.items():
            if table_key not in tables:
                raise PackError("应用 {} 的 roles 表 {} 未在 tables 登记".format(name, table_key))
            if not isinstance(role_map, dict):
                raise PackError("应用 {} 的 roles {} 须为映射".format(name, table_key))
            for role, field in role_map.items():
                if not isinstance(field, str) or field not in tables[table_key]:
                    raise PackError("应用 {} / {} 的角色 {} 字段 {} 未在 tables 登记".format(
                        name, table_key, role, field))
        members = item["members"]
        if not isinstance(members, dict):
            raise PackError("应用 {} 的 members 须为映射".format(name))
        for member, open_id in members.items():
            if not isinstance(member, str) or not member.strip() or not isinstance(open_id, str) or not open_id.strip():
                raise PackError("应用 {} 的 members 名称和 ID 不能为空".format(name))
        for table_key in (target_tables or ()):
            if table_key not in tables:
                raise PackError("应用 {} 未登记表 {}".format(name, table_key))
        pending = item.get("pending") or []
        if pending and not allow_pending:
            raise PackError("应用 {} 存在待确认字段键：{}。请先在配置页确认系统字段键".format(name, "、".join(pending)))

    language = init.get("language", DEFAULT_LANGUAGE)
    if not isinstance(language, str) or language.lower() not in LANGUAGE_OPTIONS:
        raise PackError("init.language 仅支持 {}".format(" / ".join(LANGUAGE_OPTIONS)))
    theme = init.get("theme", DEFAULT_THEME)
    if not isinstance(theme, str) or theme.lower() not in THEME_OPTIONS:
        raise PackError("init.theme 仅支持 {}".format(" / ".join(THEME_OPTIONS)))
    billing = init.get("billing_item")
    if not isinstance(billing, dict):
        raise PackError("init 缺少 billing_item 初始化配置")
    extra_billing = set(billing) - {"id", "name"}
    if extra_billing:
        raise PackError("init.billing_item 仅支持 id 与 name")
    for key in ("id", "name"):
        value = billing.get(key)
        if not isinstance(value, str) or not value.strip():
            raise PackError("init.billing_item.{} 不能为空".format(key))
        if is_placeholder(value):
            raise PackError("init.billing_item.{} 不能为占位值".format(key))
    for key, value in init.items():
        if key == "billing_item":
            continue

        def check_init(item: Any, context: str) -> None:
            if isinstance(item, dict):
                if not item:
                    raise PackError("{} 不能为空映射".format(context))
                for child, val in item.items():
                    check_init(val, "{}.{}".format(context, child))
            elif not isinstance(item, str) or not item.strip():
                raise PackError("{} 须为非空字符串或映射".format(context))

        check_init(value, "init.{}".format(key))


def load_config(path: str) -> dict[str, Any]:
    file = Path(path).expanduser().resolve()
    if not file.is_file():
        raise PackError("找不到语义包：{}".format(file))
    config = parse_config_text(file.read_text(encoding="utf-8"))
    validate_config(config, allow_pending=True)
    return config


def load_pack(path: str, target_app: str = "", target_tables: tuple[str, ...] = ()) -> dict[str, Any]:
    """读取并校验语义包；给出 target_app / target_tables 时只校验目标。"""
    file = Path(path).expanduser().resolve()
    if not file.is_file():
        raise PackError("找不到语义包：{}".format(file))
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
        raise PackError("语义包缺少 init.billing_item 初始化配置")
    return {"id": str(item["id"]), "name": str(item["name"])}


def _quote(value: Any) -> str:
    text = str(value)
    if "\n" in text or "\r" in text:
        raise PackError("配置值不能包含换行")
    return json.dumps(text, ensure_ascii=False)


def _key(value: str) -> str:
    text = str(value)
    if not text or text != text.strip() or any(ch in text for ch in ":#\"'\n\r"):
        return _quote(text)
    return text


def _list(items: Any, context: str) -> str:
    if not isinstance(items, list) or not items:
        raise PackError("{} 须为非空列表".format(context))
    parts: list[str] = []
    for item in items:
        text = str(item)
        if not text or text != text.strip() or "|" in text or "\n" in text or "\r" in text:
            raise PackError("{} 的列表项不合法：{}".format(context, text))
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
                    lines.append("              options: {}".format(_list(options, "应用 {}.options.{}".format(app_name, field_key))))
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
        raise PackError("配置目录不存在：{}".format(target.parent))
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
    return resolve_name({name.casefold(): name for name in pack["apps"]}, app, "应用")


def resolve_table(pack: dict[str, Any], app: str, table: str) -> str:
    tables = pack["apps"][app]["tables"]
    keys = {key.casefold(): key for key in tables}
    sources = pack["apps"][app].get("sources") or {}
    for key, src in sources.items():
        if key in tables:
            keys.setdefault(src.casefold(), key)
    return resolve_name(keys, table, "表")


def table_fields(pack: dict[str, Any], app: str, table: str) -> list[str]:
    return list(pack["apps"][app]["tables"][table])


def resolve_field(pack: dict[str, Any], app: str, table: str, token: str) -> str:
    return resolve_name({name.casefold(): name for name in table_fields(pack, app, table)}, token, "字段")


def role_field(pack: dict[str, Any], app: str, table: str, role: str, required: bool = True) -> str:
    field = pack["apps"][app]["roles"].get(table, {}).get(role, "")
    if not field and required:
        raise PackError("应用 {} / 表 {} 未声明角色 {}".format(app, table, role))
    return field


def table_options(pack: dict[str, Any], app: str, table: str, field: str) -> list[str]:
    return list(pack["apps"][app]["options"].get(field, []))


# ---- 中文标签 / 平台名翻译辅助 ----

def zh_label(app: dict[str, Any], key: str) -> str:
    """系统键对应的中文名：表取 source 原值，字段取 source 去掉 S. 前缀。"""
    source = str((app.get("sources") or {}).get(key) or "")
    if key in (app.get("tables") or {}):
        return source
    return source[2:] if source.startswith("S.") else source


def en_label(app: dict[str, Any], key: str) -> str:
    i18n = app.get("i18n") or {}
    if key in (app.get("tables") or {}):
        return str(((i18n.get(key) or {}).get(FORM_KEY) or {}).get("en") or "")
    table_key = key.rsplit(".", 1)[0]
    return str(((i18n.get(table_key) or {}).get(key) or {}).get("en") or "")


def source_of(app: dict[str, Any], key: str) -> str:
    return str((app.get("sources") or {}).get(key) or "")


def key_of_source(app: dict[str, Any], source: str, table_key: str = "") -> str:
    """按平台名反查系统键；给 table_key 时只在该表的字段内查找。"""
    sources = app.get("sources") or {}
    tables = app.get("tables") or {}
    if table_key:
        for field_key in tables.get(table_key, []):
            if sources.get(field_key) == source:
                return field_key
        return ""
    if source in tables.values():
        return ""
    for key, value in sources.items():
        if key in tables and value == source:
            return key
    return ""


class Bridge:
    """把 sys.* 语义键与平台中文名互译的取数适配器（出站翻译、入站还原）。"""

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
