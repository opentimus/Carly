"""语义包解析与写回：metadata 元数据、init 初始化配置。

受限格式（2 空格缩进，列表用 `|` 分隔，不支持锚点与嵌套列表）；表名与字段名即平台标识。
"""
from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any

from errors import ToolError

SECTIONS = ("team_code", "tables", "table_ids", "field_types", "i18n", "options", "option_i18n", "roles", "members")
LANGUAGES = ("en", "ja", "ko")
LANGUAGE_OPTIONS = ("zh", "en")
DEFAULT_LANGUAGE = "zh"
THEME_OPTIONS = ("light", "dark")
DEFAULT_THEME = "dark"
FORM_KEY = "表单"
DEFAULT_HEADER = "# 表名即平台表名，系统字段名与自定义字段名相同，统一使用 tables 中的名称。"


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


def _list_map(value: Any, context: str) -> dict[str, list[str]]:
    source = _mapping(value, context)
    result: dict[str, list[str]] = {}
    for key, item in source.items():
        name = _scalar(key, context + " 的键")
        if not name.strip():
            raise PackError("{} 的键不能为空".format(context))
        if isinstance(item, list):
            parts = [str(part) for part in item]
            if any(not part for part in parts):
                raise PackError("列表不能含空项：{}".format(name))
            result[name] = parts
        else:
            result[name] = split_list(_scalar(item, "{}.{}".format(context, name)))
    return result


def _nested_scalar_map(value: Any, context: str) -> dict[str, dict[str, str]]:
    source = _mapping(value, context)
    result: dict[str, dict[str, str]] = {}
    for key, item in source.items():
        name = _scalar(key, context + " 的键")
        result[name] = _string_map(item, "{}.{}".format(context, name))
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


def _i18n_map(value: Any, context: str) -> dict[str, dict[str, dict[str, str]]]:
    source = _mapping(value, context)
    result: dict[str, dict[str, dict[str, str]]] = {}
    for table_name, raw_fields in source.items():
        table = _scalar(table_name, context + " 的表名")
        fields_raw = _mapping(raw_fields, "{}.{}".format(context, table))
        fields: dict[str, dict[str, str]] = {}
        for field_name, raw_langs in fields_raw.items():
            field = _scalar(field_name, "{}.{} 的字段名".format(context, table))
            fields[field] = _lang_map(raw_langs, "{}.{}.{}".format(context, table, field))
        result[table] = fields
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
        unknown = set(app_raw) - set(SECTIONS)
        if unknown:
            raise PackError("应用 {} 未知段 {}，可用：{}".format(
                app_key, "、".join(sorted(unknown)), "/".join(SECTIONS)))
        app: dict[str, Any] = {key: {} for key in SECTIONS if key != "team_code"}
        app["team_code"] = _scalar(app_raw.get("team_code", ""), "应用 {}.team_code".format(app_key))
        app["tables"] = _list_map(app_raw.get("tables", {}), "应用 {}.tables".format(app_key))
        app["table_ids"] = _string_map(app_raw.get("table_ids", {}), "应用 {}.table_ids".format(app_key))
        app["field_types"] = _nested_scalar_map(app_raw.get("field_types", {}), "应用 {}.field_types".format(app_key))
        app["i18n"] = _i18n_map(app_raw.get("i18n", {}), "应用 {}.i18n".format(app_key))
        app["options"] = _list_map(app_raw.get("options", {}), "应用 {}.options".format(app_key))
        app["option_i18n"] = _option_i18n_map(app_raw.get("option_i18n", {}), "应用 {}.option_i18n".format(app_key))
        app["roles"] = _nested_scalar_map(app_raw.get("roles", {}), "应用 {}.roles".format(app_key))
        app["members"] = _string_map(app_raw.get("members", {}), "应用 {}.members".format(app_key))
        apps[app_key] = app
    return apps


def _normalize_init(value: Any) -> dict[str, Any]:
    source = _mapping(value, "init")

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
    unknown = set(root) - {"metadata", "init"}
    if unknown:
        raise PackError("未知顶层段 {}，仅支持 metadata / init".format("、".join(sorted(unknown))))
    metadata_raw = _mapping(root.get("metadata"), "metadata")
    metadata_unknown = set(metadata_raw) - {"chatbot", "connector", "apps"}
    if metadata_unknown:
        raise PackError("metadata 未知键：{}".format("、".join(sorted(metadata_unknown))))
    metadata = {
        "chatbot": _scalar(metadata_raw.get("chatbot", "OTER"), "metadata.chatbot"),
        "connector": _scalar(metadata_raw.get("connector", ""), "metadata.connector"),
        "apps": _normalize_apps(metadata_raw.get("apps", {})),
    }
    init = _normalize_init(root.get("init", {})) if isinstance(root.get("init"), dict) else _normalize_init(root.get("init"))
    return {"metadata": metadata, "init": init}


def validate_config(config: Any, target_app: str = "", target_tables: tuple[str, ...] = ()) -> None:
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
        unknown = set(item) - set(SECTIONS)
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
        for table_name, fields in tables.items():
            if not isinstance(table_name, str) or not table_name.strip():
                raise PackError("应用 {} 的 table 名称不能为空".format(name))
            if not isinstance(fields, list) or not fields or not all(isinstance(f, str) and f.strip() for f in fields):
                raise PackError("应用 {} / {} 的字段列表不能为空且须为字符串".format(name, table_name))
            if len(set(fields)) != len(fields):
                raise PackError("应用 {} / {} 的字段不能重复".format(name, table_name))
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
        for table_name, fields in types.items():
            if not isinstance(fields, dict) or set(fields) != set(tables[table_name]) or not all(
                    isinstance(v, str) and v.strip() for v in fields.values()):
                raise PackError("应用 {} / {} 的 field_types 须与登记字段一一对应".format(name, table_name))
        i18n = item["i18n"]
        if not isinstance(i18n, dict):
            raise PackError("应用 {} 的 i18n 须为映射".format(name))
        for table_name, lang_fields in i18n.items():
            if table_name not in tables:
                raise PackError("应用 {} 的 i18n 表 {} 未在 tables 登记".format(name, table_name))
            if not isinstance(lang_fields, dict):
                raise PackError("应用 {} 的 i18n {} 须为映射".format(name, table_name))
            for field, langs in lang_fields.items():
                if field != FORM_KEY and field not in tables[table_name]:
                    raise PackError("应用 {} / {} 的 i18n 字段 {} 未在 tables 登记".format(name, table_name, field))
                if not isinstance(langs, dict):
                    raise PackError("应用 {} / {} 的 i18n {} 须为映射".format(name, table_name, field))
                for lang, text in langs.items():
                    if lang not in LANGUAGES:
                        raise PackError("应用 {} / {} / {} 的 i18n 语种 {} 不支持，可用：{}".format(
                            name, table_name, field, lang, "/".join(LANGUAGES)))
                    if not isinstance(text, str):
                        raise PackError("应用 {} / {} / {} / {} 的 i18n 名称须为字符串".format(
                            name, table_name, field, lang))
        options = item["options"]
        if not isinstance(options, dict):
            raise PackError("应用 {} 的 options 须为映射".format(name))
        for key, values in options.items():
            if not isinstance(key, str):
                raise PackError("应用 {} 的 options 键须为字符串".format(name))
            table_name, _, field = key.partition(".")
            if field not in tables.get(table_name, []):
                raise PackError("应用 {} 的 options 键 {} 未对应已登记字段".format(name, key))
            if not isinstance(values, list) or not values or not all(isinstance(v, str) and v.strip() for v in values):
                raise PackError("应用 {} 的 options {} 须为非空字符串列表".format(name, key))
        option_i18n = item["option_i18n"]
        if not isinstance(option_i18n, dict):
            raise PackError("应用 {} 的 option_i18n 须为映射".format(name))
        for key, options in option_i18n.items():
            if key not in item["options"]:
                raise PackError("应用 {} 的 option_i18n 键 {} 未在 options 登记".format(name, key))
            if not isinstance(options, dict):
                raise PackError("应用 {} 的 option_i18n {} 须为映射".format(name, key))
            for option, langs in options.items():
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
        for table_name, role_map in roles.items():
            if table_name not in tables:
                raise PackError("应用 {} 的 roles 表 {} 未在 tables 登记".format(name, table_name))
            if not isinstance(role_map, dict):
                raise PackError("应用 {} 的 roles {} 须为映射".format(name, table_name))
            for role, field in role_map.items():
                if not isinstance(field, str) or field not in tables[table_name]:
                    raise PackError("应用 {} / {} 的角色 {} 字段 {} 未在 tables 登记".format(
                        name, table_name, role, field))
        members = item["members"]
        if not isinstance(members, dict):
            raise PackError("应用 {} 的 members 须为映射".format(name))
        for member, open_id in members.items():
            if not isinstance(member, str) or not member.strip() or not isinstance(open_id, str) or not open_id.strip():
                raise PackError("应用 {} 的 members 名称和 ID 不能为空".format(name))
        for table_name in (target_tables or ()):
            if table_name not in tables:
                raise PackError("应用 {} 未登记表 {}".format(name, table_name))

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
    validate_config(config)
    return config


def load_pack(path: str, target_app: str = "", target_tables: tuple[str, ...] = ()) -> dict[str, Any]:
    """读取并校验语义包；给出 target_app / target_tables 时只校验目标。"""
    file = Path(path).expanduser().resolve()
    if not file.is_file():
        raise PackError("找不到语义包：{}".format(file))
    config = parse_config_text(file.read_text(encoding="utf-8"))
    validate_config(config, target_app, target_tables)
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
    validate_config(config)
    metadata = config["metadata"]
    lines = (header or DEFAULT_HEADER).rstrip("\n").splitlines()
    lines.extend([
        "metadata:",
        "  chatbot: " + _quote(metadata["chatbot"]),
        "  connector: " + _quote(metadata["connector"]),
        "  apps:",
    ])
    for app_name, app in metadata["apps"].items():
        lines.append("    {}:".format(_key(app_name)))
        lines.append("      team_code: {}".format(_quote(app["team_code"])))
        lines.append("      tables:")
        for table_name, fields in app["tables"].items():
            lines.append("        {}: {}".format(_key(table_name), _list(fields, "应用 {}.tables.{}".format(app_name, table_name))))
        if app["table_ids"]:
            lines.append("      table_ids:")
            for table_name, table_id in app["table_ids"].items():
                lines.append("        {}: {}".format(_key(table_name), _quote(table_id)))
        if app["field_types"]:
            lines.append("      field_types:")
            for table_name, fields in app["field_types"].items():
                if not fields:
                    continue
                lines.append("        {}:".format(_key(table_name)))
                for field, field_type in fields.items():
                    lines.append("          {}: {}".format(_key(field), _quote(field_type)))
        if app["i18n"]:
            lines.append("      i18n:")
            for table_name, lang_fields in app["i18n"].items():
                rows = {field: {lang: langs[lang] for lang in LANGUAGES if langs.get(lang)}
                        for field, langs in lang_fields.items()}
                rows = {field: langs for field, langs in rows.items() if langs}
                if not rows:
                    continue
                lines.append("        {}:".format(_key(table_name)))
                for field, langs in rows.items():
                    lines.append("          {}:".format(_key(field)))
                    for lang, text in langs.items():
                        lines.append("            {}: {}".format(_key(lang), _quote(text)))
        if app["options"]:
            lines.append("      options:")
            for key, values in app["options"].items():
                lines.append("        {}: {}".format(_key(key), _list(values, "应用 {}.options.{}".format(app_name, key))))
        if app["option_i18n"]:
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
        if app["roles"]:
            lines.append("      roles:")
            for table_name, role_map in app["roles"].items():
                if not role_map:
                    continue
                lines.append("        {}:".format(_key(table_name)))
                for role, field in role_map.items():
                    lines.append("          {}: {}".format(_key(role), _quote(field)))
        if app["members"]:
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
    return resolve_name({name.casefold(): name for name in pack["apps"][app]["tables"]}, table, "表")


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
    return list(pack["apps"][app]["options"].get("{}.{}".format(table, field), []))
