"""Org and member pages share read access; writes are whitelisted per page, operation and field."""
from __future__ import annotations

from pathlib import Path

import timus_api

PATH = Path(__file__).resolve()
APP = "03.SPMP.TIMUS"


class DirectoryError(ValueError):
    pass


def text(value):
    if isinstance(value, str):
        return value.strip()
    if not isinstance(value, list):
        raise DirectoryError("invalid text field format")
    return "".join(str(part.get("text", "")) for part in value).strip()


def people(value):
    if not isinstance(value, list):
        raise DirectoryError("invalid person field format")
    return [str(item["id"]) for item in value if item.get("id")]


def authorize(view, operation, data, config):
    unit, member = config["unit"], config["member"]
    table, record = data.get("tableName"), data.get("record")
    if data.get("appName") != config["app_name"] or not isinstance(record, dict):
        raise DirectoryError("request is outside the current organization directory")
    if operation == "page" and table in (unit["table"], member["table"]):
        return
    if view not in ("organization", "members") or operation not in ("add", "edit", "delete"):
        raise DirectoryError("the current page cannot modify this table")
    if view == "members":
        if table != member["table"]:
            raise DirectoryError("the current page cannot modify this table")
        target = member
        roles = ("unit_id", "role", "type") + (("member",) if operation == "add" else ())
    elif table == unit["table"]:
        target = unit
        roles = ("unit", "owner", "note")
    elif table == member["table"]:
        target = member
        roles = ("unit_id", "role", "type") + (("member",) if operation == "add" else ())
    else:
        raise DirectoryError("the current page cannot modify this table")
    if set(data) != {"appName", "tableName", "record"}:
        raise DirectoryError("only per-record operations are allowed")
    keys = {"id"} if operation != "add" else set()
    if operation != "delete":
        keys.add("payloadFieldList")
    if set(record) != keys or ("id" in keys and not record.get("id")):
        raise DirectoryError("invalid record format")
    allowed = {target["fields"][role] for role in roles}
    fields = record.get("payloadFieldList", [])
    if operation != "delete" and (not isinstance(fields, list) or not fields):
        raise DirectoryError("missing write fields")
    seen = set()
    for field in fields:
        name = field.get("name")
        if name not in allowed or name in seen or field.get("value") is None:
            raise DirectoryError("duplicate or non-writable fields present")
        seen.add(name)


def _app_meta():
    """Kept for scripts that still map sys keys through the pack; directory reads use SQLite now."""
    from pack_lib import load_pack
    pack = load_pack(str(PATH.parent.parent / "references" / "timus-team.yaml"), target_app=APP)
    return pack["apps"][APP]


PACK_PATH = PATH.parent.parent / "references" / "timus-team.yaml"


def snapshot(config, source):
    """Local rows only: directory writes never depend on the platform being reachable."""
    import data_backend
    pack = data_backend.load_config_cached(PACK_PATH)
    backend = data_backend.sqlite_backend(pack)
    rows = backend.raw_table(config["app_name"], source["table"])
    return {str(row["id"]): dict(row["payload"]) for row in rows}


def validate(view, operation, record, config):
    """Re-read before writing to prevent stale-page deletes, duplicate joins or removing owners."""
    uf, mf = config["unit"]["fields"], config["member"]["fields"]
    member_fields = {str(value) for value in mf.values() if value}
    payload = record.get("payloadFieldList", []) if isinstance(record, dict) else []
    names = [item.get("name") for item in payload if isinstance(item, dict)]
    rid = str(record.get("id", "")) if isinstance(record, dict) else ""
    units = snapshot(config, config["unit"])
    members = None
    if view == "members":
        is_member = True
    elif view == "organization":
        if operation == "delete":
            members = snapshot(config, config["member"])
            is_member = rid in members and rid not in units
        else:
            is_member = any(name in member_fields for name in names)
    else:
        raise DirectoryError("the current page cannot modify this table")
    if is_member:
        if members is None:
            members = snapshot(config, config["member"])
        rows = members
    else:
        if operation == "delete" and members is None:
            members = snapshot(config, config["member"])
        rows = units
    if operation != "add" and rid not in rows:
        raise DirectoryError("record no longer exists; refresh")
    before = rows.get(rid, {})
    patch = {field["name"]: field["value"] for field in payload if isinstance(field, dict)}
    after = {**before, **patch}
    if not is_member:
        if operation == "delete":
            uid = text(before.get(uf["unit_id"], ""))
            if not uid or any(text(m.get(mf["unit_id"], "")) == uid for m in members.values()):
                raise DirectoryError("remove or move the organization members first")
            return
        name = text(after.get(uf["unit"], ""))
        if not name or any(k != rid and text(u.get(uf["unit"], "")).casefold() == name.casefold()
                           for k, u in units.items()):
            raise DirectoryError("organization name is empty or already exists")
        if uf["owner"] in patch:
            owners = patch[uf["owner"]]
            if len(owners) > 1 or len(people(owners)) != len(owners):
                raise DirectoryError("pick a responsible person or clear the field")
        return

    by_unit = {text(u.get(uf["unit_id"], "")): u for u in units.values()}
    old = text(before.get(mf["unit_id"], ""))
    uid = text(after.get(mf["unit_id"], ""))
    ids = people(after.get(mf["member"]) or [])
    if len(ids) != 1:
        raise DirectoryError("cannot confirm the member identity; verify the person details")
    if operation == "delete" or (old and old != uid):
        if ids[0] in people(by_unit.get(old, {}).get(uf["owner"]) or []):
            raise DirectoryError("change or clear the responsible person in Organization first")
    if operation == "delete":
        return
    if not uid or uid not in by_unit:
        raise DirectoryError("select a valid organization")
    if mf["type"] in patch and patch[mf["type"]] not in ["", *config["types"]]:
        raise DirectoryError("invalid member type")
    # When unit and member are unchanged, other assignments must not block editing role or type.
    if operation == "edit" and old == uid and ids == people(before.get(mf["member"]) or []):
        return
    if any(k != rid and text(m.get(mf["unit_id"], "")) == uid and
           ids[0] in people(m.get(mf["member"]) or []) for k, m in members.items()):
        raise DirectoryError("member is already in this organization")
