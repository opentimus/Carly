#!/usr/bin/env python3
"""全局配置页：读取并写回唯一配置入口 timus-team.yaml。"""
from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from build_cred import read_connector
from build_html import BuildError, render_html
from pack_lib import FORM_KEY, LANGUAGES, PackError, load_config, validate_config, write_config

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PACK = HERE.parent / "references" / "timus-team.yaml"
ASSETS = HERE.parent / "assets" / "config"
TEMPLATE = ASSETS / "index.html.tpl"
TITLE = "配置"
DISPLAY_PATH = "skills/timus-app-data/references/timus-team.yaml"
REMOTE_SYNC_PATH = "/internal/lowcode/normal/app/remoteSync/systemName"
REMOTE_INFO_PATH = "/internal/lowcode/normal/app/info"
REMOTE_TIMEOUT = 60
REMOTE_LIMIT = 8 * 1024 * 1024
# 与 timus_api 一致：直连语义包配置的网关，不使用启动终端的临时代理。
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class ConflictError(Exception):
    """配置文件已被其他操作修改。"""


class RemoteError(Exception):
    """远端本体或元数据接口异常。"""


def file_version(path: Path | None = None) -> str:
    target = Path(path) if path is not None else PACK
    info = target.stat()
    return "{}:{}".format(info.st_mtime_ns, info.st_size)


def state(path: Path | None = None) -> dict[str, Any]:
    source = Path(path) if path is not None else PACK
    if not source.is_file():
        raise PackError("找不到配置文件：{}".format(source))
    return {
        "config": load_config(str(source)),
        "version": file_version(source),
        "file": DISPLAY_PATH,
    }


def render(data: dict[str, Any]) -> str:
    payload = {
        "title": TITLE,
        "config": data["config"],
        "version": data["version"],
        "file": data.get("file", DISPLAY_PATH),
    }
    return render_html(payload, str(TEMPLATE))


def save(config: Any, version: Any, path: Path | None = None) -> dict[str, Any]:
    source = Path(path) if path is not None else PACK
    validate_config(config)
    if not isinstance(version, str) or version != file_version(source):
        raise ConflictError("配置已被其他操作修改，请刷新页面后再保存")
    write_config(str(source), config)
    return {"ok": True, "version": file_version(source)}


def _post_json(base: str, token: str, path: str, payload: dict[str, Any]) -> dict[str, Any]:
    request = urllib.request.Request(
        base.rstrip("/") + path,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + token},
        method="POST",
    )
    try:
        with OPENER.open(request, timeout=REMOTE_TIMEOUT) as response:
            body = response.read(REMOTE_LIMIT + 1)
    except urllib.error.HTTPError as error:
        detail = ""
        try:
            parsed = json.loads(error.read(2048).decode("utf-8"))
            if isinstance(parsed, dict):
                detail = str(parsed.get("errorMessage") or parsed.get("message") or "")
        except (UnicodeDecodeError, ValueError, OSError):
            pass
        raise RemoteError("远端接口返回 HTTP {}{}".format(error.code, "：" + detail[:200] if detail else ""))
    except (urllib.error.URLError, OSError) as error:
        reason = getattr(error, "reason", error)
        raise RemoteError("无法连接远端接口：{}".format(reason))
    if len(body) > REMOTE_LIMIT:
        raise RemoteError("远端响应内容过大")
    try:
        data = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise RemoteError("远端接口返回了非 JSON 内容")
    if not isinstance(data, dict):
        raise RemoteError("远端接口返回格式异常")
    return data


def fetch_remote(team_code: str) -> list[Any]:
    try:
        connector = read_connector()
    except SystemExit as error:
        raise RemoteError(str(error))
    base = str(connector.get("base") or "").strip()
    token = str(connector.get("token") or "").strip()
    if not base or not token:
        raise RemoteError("未解析到连接器地址或令牌")
    _post_json(base, token, REMOTE_SYNC_PATH, {"teamCode": team_code})
    info = _post_json(base, token, REMOTE_INFO_PATH, {"teamCode": team_code})
    data = info.get("data")
    if not isinstance(data, dict):
        raise RemoteError("远端元数据响应缺少 data")
    tables = data.get("tableConfigList")
    if not isinstance(tables, list) or not tables:
        raise RemoteError("远端元数据未返回任何数据表")
    return tables


def _lang_map(value: Any) -> dict[str, str]:
    if not isinstance(value, dict):
        return {}
    return {lang: text for lang, text in value.items() if lang in LANGUAGES and isinstance(text, str)}


def merge_remote(config: dict[str, Any], app_name: str, remote_tables: list[Any]) -> dict[str, Any]:
    metadata = config.get("metadata")
    apps = metadata.get("apps") if isinstance(metadata, dict) else None
    if not isinstance(apps, dict) or app_name not in apps:
        raise PackError("未知应用：{}".format(app_name))
    app = apps[app_name]
    tables: dict[str, list[str]] = {}
    table_ids: dict[str, str] = {}
    field_types: dict[str, dict[str, str]] = {}
    options: dict[str, list[str]] = {}
    for item in remote_tables:
        if not isinstance(item, dict):
            raise RemoteError("远端数据表配置格式异常")
        table = str(item.get("name") or "").strip()
        table_id = str(item.get("id") or "").strip()
        if not table or not table_id:
            raise RemoteError("远端数据表缺少名称或 ID")
        if table in tables:
            raise RemoteError("远端数据表重复：{}".format(table))
        raw_fields = item.get("fieldConfigList")
        if not isinstance(raw_fields, list) or not raw_fields:
            raise RemoteError("远端数据表 {} 缺少字段".format(table))
        fields: list[str] = []
        types: dict[str, str] = {}
        for field in raw_fields:
            if not isinstance(field, dict) or field.get("deleted") is True:
                continue
            name = str(field.get("name") or "").strip()
            kind = str(field.get("type") or "").strip()
            if not name or not kind:
                raise RemoteError("远端数据表 {} 存在缺少名称或类型的字段".format(table))
            if name in types:
                raise RemoteError("远端数据表 {} 存在重复字段：{}".format(table, name))
            fields.append(name)
            types[name] = kind
            prop = field.get("property")
            raw_options = prop.get("options") if isinstance(prop, dict) else None
            if kind == "SingleSelect" and isinstance(raw_options, list):
                values: list[str] = []
                for option in raw_options:
                    value = str(option.get("name") or "").strip() if isinstance(option, dict) else str(option).strip()
                    if value and value not in values:
                        values.append(value)
                if values:
                    key = table + "." + name
                    old_values = app.get("options", {}).get(key) if isinstance(app.get("options"), dict) else None
                    if isinstance(old_values, list):
                        kept = [item for item in old_values if item in values]
                        values = kept + [item for item in values if item not in kept]
                    options[key] = values
        if not fields:
            raise RemoteError("远端数据表 {} 没有可用字段".format(table))
        tables[table] = fields
        table_ids[table] = table_id
        field_types[table] = types
    if not tables:
        raise RemoteError("远端元数据未返回任何数据表")

    old_i18n = app.get("i18n") if isinstance(app.get("i18n"), dict) else {}
    i18n: dict[str, dict[str, dict[str, str]]] = {}
    for table, field_map in old_i18n.items():
        if table not in tables or not isinstance(field_map, dict):
            continue
        kept_fields: dict[str, dict[str, str]] = {}
        for field, langs in field_map.items():
            if field != FORM_KEY and field not in tables[table]:
                continue
            names = _lang_map(langs)
            if names:
                kept_fields[field] = names
        if kept_fields:
            i18n[table] = kept_fields

    old_option_i18n = app.get("option_i18n") if isinstance(app.get("option_i18n"), dict) else {}
    option_i18n: dict[str, dict[str, dict[str, str]]] = {}
    for key, option_map in old_option_i18n.items():
        if key not in options or not isinstance(option_map, dict):
            continue
        kept_options: dict[str, dict[str, str]] = {}
        for option, langs in option_map.items():
            if option not in options[key]:
                continue
            names = _lang_map(langs)
            if names:
                kept_options[option] = names
        if kept_options:
            option_i18n[key] = kept_options

    old_roles = app.get("roles") if isinstance(app.get("roles"), dict) else {}
    roles: dict[str, dict[str, str]] = {}
    for table, role_map in old_roles.items():
        if table not in tables or not isinstance(role_map, dict):
            continue
        kept_roles = {role: field for role, field in role_map.items()
                      if isinstance(field, str) and field in tables[table]}
        if kept_roles:
            roles[table] = kept_roles

    app["tables"] = tables
    app["table_ids"] = table_ids
    app["field_types"] = field_types
    app["options"] = options
    app["i18n"] = i18n
    app["option_i18n"] = option_i18n
    app["roles"] = roles
    return config


def sync(version: Any, app_name: str = "", path: Path | None = None) -> dict[str, Any]:
    source = Path(path) if path is not None else PACK
    if not isinstance(version, str) or version != file_version(source):
        raise ConflictError("配置已被其他操作修改，请刷新页面后再同步")
    config = load_config(str(source))
    apps = config["metadata"]["apps"]
    target = app_name or next(iter(apps))
    if target not in apps:
        raise PackError("未知应用：{}".format(target))
    team_code = str(apps[target].get("team_code") or "").strip()
    if not team_code:
        raise PackError("应用 {} 缺少 team_code".format(target))
    remote_tables = fetch_remote(team_code)
    merge_remote(config, target, remote_tables)
    validate_config(config)
    if version != file_version(source):
        raise ConflictError("配置已被其他操作修改，请刷新页面后再同步")
    write_config(str(source), config)
    app = config["metadata"]["apps"][target]
    return {
        "ok": True,
        "version": file_version(source),
        "config": config,
        "summary": {
            "tables": len(app["tables"]),
            "fields": sum(len(fields) for fields in app["tables"].values()),
            "options": len(app["options"]),
        },
    }


def main() -> int:
    try:
        data = state()
        if len(sys.argv) > 1 and sys.argv[1] == "--output":
            target = Path(sys.argv[2]).expanduser().resolve()
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(render(data), encoding="utf-8")
            print(json.dumps({"output": str(target), "file": DISPLAY_PATH}, ensure_ascii=False))
        else:
            print(json.dumps(data, ensure_ascii=False, indent=2))
    except (BuildError, PackError, OSError) as err:
        print("配置失败：{}".format(err), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
