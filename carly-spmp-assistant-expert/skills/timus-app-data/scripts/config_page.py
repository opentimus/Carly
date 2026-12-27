#!/usr/bin/env python3
"""Config page: read and write the single entry point timus-team.yaml."""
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
TITLE = "Config"
DISPLAY_PATH = "skills/timus-app-data/references/timus-team.yaml"
REMOTE_SYNC_PATH = "/internal/lowcode/normal/app/remoteSync/systemName"
REMOTE_INFO_PATH = "/internal/lowcode/normal/app/info"
REMOTE_TIMEOUT = 60
REMOTE_LIMIT = 8 * 1024 * 1024
# Same as timus_api: call the gateway from the pack config directly, ignoring shell proxy env vars.
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class ConflictError(Exception):
    """The config file was modified by another operation."""


class RemoteError(Exception):
    """Remote ontology or metadata API failure."""


def file_version(path: Path | None = None) -> str:
    target = Path(path) if path is not None else PACK
    info = target.stat()
    return "{}:{}".format(info.st_mtime_ns, info.st_size)


def state(path: Path | None = None) -> dict[str, Any]:
    source = Path(path) if path is not None else PACK
    if not source.is_file():
        raise PackError("configuration file not found: {}".format(source))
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
        raise ConflictError("configuration was changed by another operation; refresh the page before saving")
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
        raise RemoteError("remote API returned HTTP {}{}".format(error.code, ": " + detail[:200] if detail else ""))
    except (urllib.error.URLError, OSError) as error:
        reason = getattr(error, "reason", error)
        raise RemoteError("cannot reach the remote API: {}".format(reason))
    if len(body) > REMOTE_LIMIT:
        raise RemoteError("remote response too large")
    try:
        data = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise RemoteError("remote API returned non-JSON content")
    if not isinstance(data, dict):
        raise RemoteError("unexpected remote API response format")
    return data


def fetch_remote(team_code: str) -> list[Any]:
    try:
        connector = read_connector()
    except SystemExit as error:
        raise RemoteError(str(error))
    base = str(connector.get("base") or "").strip()
    token = str(connector.get("token") or "").strip()
    if not base or not token:
        raise RemoteError("connector URL or token not resolved")
    _post_json(base, token, REMOTE_SYNC_PATH, {"teamCode": team_code})
    info = _post_json(base, token, REMOTE_INFO_PATH, {"teamCode": team_code})
    data = info.get("data")
    if not isinstance(data, dict):
        raise RemoteError("remote metadata response has no data")
    tables = data.get("tableConfigList")
    if not isinstance(tables, list) or not tables:
        raise RemoteError("remote metadata returned no tables")
    return tables


def _lang_map(value: Any) -> dict[str, str]:
    if not isinstance(value, dict):
        return {}
    return {lang: text for lang, text in value.items() if lang in LANGUAGES and isinstance(text, str)}


def _hash4(text: str) -> str:
    import hashlib
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:4]


def merge_remote(config: dict[str, Any], app_name: str, remote_tables: list[Any]) -> dict[str, Any]:
    """Merge remote Chinese schema into schema 2 config: keep the sys key when source matches, otherwise create an unknown_ placeholder marked pending."""
    metadata = config.get("metadata")
    apps = metadata.get("apps") if isinstance(metadata, dict) else None
    if not isinstance(apps, dict) or app_name not in apps:
        raise PackError("unknown app: {}".format(app_name))
    app = apps[app_name]
    old_sources = app.get("sources") if isinstance(app.get("sources"), dict) else {}
    old_tables = app.get("tables") if isinstance(app.get("tables"), dict) else {}
    old_types = app.get("field_types") if isinstance(app.get("field_types"), dict) else {}
    old_options = app.get("options") if isinstance(app.get("options"), dict) else {}
    old_i18n = app.get("i18n") if isinstance(app.get("i18n"), dict) else {}
    old_option_i18n = app.get("option_i18n") if isinstance(app.get("option_i18n"), dict) else {}
    old_roles = app.get("roles") if isinstance(app.get("roles"), dict) else {}
    old_pending = set(app.get("pending") or [])
    old_table_by_source = {old_sources.get(key): key for key in old_tables if old_sources.get(key)}
    old_field_by_source: dict[str, dict[str, str]] = {}
    for table_key, fields in old_tables.items():
        old_field_by_source[table_key] = {old_sources.get(fk): fk for fk in fields if old_sources.get(fk)}

    tables: dict[str, list[str]] = {}
    table_ids: dict[str, str] = {}
    field_types: dict[str, dict[str, str]] = {}
    options: dict[str, list[str]] = {}
    sources: dict[str, str] = {}
    pending: list[str] = []
    for item in remote_tables:
        if not isinstance(item, dict):
            raise RemoteError("remote table metadata has an unexpected format")
        table_source = str(item.get("name") or "").strip()
        table_id = str(item.get("id") or "").strip()
        if not table_source or not table_id:
            raise RemoteError("remote table is missing its name or ID")
        if table_source in sources.values():
            raise RemoteError("duplicate remote table: {}".format(table_source))
        table_key = old_table_by_source.get(table_source)
        if not table_key:
            table_key = "sys.unknown_" + _hash4(table_source)
            if table_key in tables:
                raise RemoteError("remote table key conflict: {}".format(table_source))
        raw_fields = item.get("fieldConfigList")
        if not isinstance(raw_fields, list) or not raw_fields:
            raise RemoteError("remote table {} has no fields".format(table_source))
        fields: list[str] = []
        types: dict[str, str] = {}
        for field in raw_fields:
            if not isinstance(field, dict) or field.get("deleted") is True:
                continue
            name = str(field.get("name") or "").strip()
            kind = str(field.get("type") or "").strip()
            if not name or not kind:
                raise RemoteError("remote table {} has a field without name or type".format(table_source))
            if name in {sources.get(fk) for fk in fields}:
                raise RemoteError("remote table {} has a duplicate field: {}".format(table_source, name))
            field_key = old_field_by_source.get(table_key, {}).get(name)
            is_new = False
            if not field_key:
                field_key = table_key + ".unknown_" + _hash4(name)
                is_new = True
            fields.append(field_key)
            types[field_key] = kind
            sources[field_key] = name
            if is_new or field_key in old_pending:
                pending.append(field_key)
            prop = field.get("property")
            raw_options = prop.get("options") if isinstance(prop, dict) else None
            if kind == "SingleSelect" and isinstance(raw_options, list):
                values: list[str] = []
                for option in raw_options:
                    value = str(option.get("name") or "").strip() if isinstance(option, dict) else str(option).strip()
                    if value and value not in values:
                        values.append(value)
                if values:
                    kept = [item for item in old_options.get(field_key, []) if item in values]
                    options[field_key] = kept + [item for item in values if item not in kept]
        if not fields:
            raise RemoteError("remote table {} has no usable fields".format(table_source))
        tables[table_key] = fields
        table_ids[table_key] = table_id
        field_types[table_key] = types
        sources[table_key] = table_source
    if not tables:
        raise RemoteError("remote metadata returned no tables")

    i18n: dict[str, dict[str, dict[str, str]]] = {}
    for table_key, field_map in old_i18n.items():
        if table_key not in tables or not isinstance(field_map, dict):
            continue
        kept_fields: dict[str, dict[str, str]] = {}
        for field_key, langs in field_map.items():
            if field_key != FORM_KEY and field_key not in tables[table_key]:
                continue
            names = _lang_map(langs)
            if names:
                kept_fields[field_key] = names
        if kept_fields:
            i18n[table_key] = kept_fields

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

    roles: dict[str, dict[str, str]] = {}
    for table_key, role_map in old_roles.items():
        if table_key not in tables or not isinstance(role_map, dict):
            continue
        kept_roles = {role: field for role, field in role_map.items()
                      if isinstance(field, str) and field in tables[table_key]}
        if kept_roles:
            roles[table_key] = kept_roles

    app["tables"] = tables
    app["table_ids"] = table_ids
    app["field_types"] = field_types
    app["options"] = options
    app["i18n"] = i18n
    app["option_i18n"] = option_i18n
    app["roles"] = roles
    app["sources"] = sources
    app["pending"] = pending
    return config


def sync(version: Any, app_name: str = "", path: Path | None = None) -> dict[str, Any]:
    source = Path(path) if path is not None else PACK
    if not isinstance(version, str) or version != file_version(source):
        raise ConflictError("configuration was changed by another operation; refresh the page before syncing")
    config = load_config(str(source))
    apps = config["metadata"]["apps"]
    target = app_name or next(iter(apps))
    if target not in apps:
        raise PackError("unknown app: {}".format(target))
    team_code = str(apps[target].get("team_code") or "").strip()
    if not team_code:
        raise PackError("app {} is missing team_code".format(target))
    remote_tables = fetch_remote(team_code)
    merge_remote(config, target, remote_tables)
    validate_config(config, allow_pending=True)
    if version != file_version(source):
        raise ConflictError("configuration was changed by another operation; refresh the page before syncing")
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
        print("configuration failed: {}".format(err), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
