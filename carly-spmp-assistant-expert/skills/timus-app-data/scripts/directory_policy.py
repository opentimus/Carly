"""组织和成员共用查询权限，写入按页面、操作及字段限定。"""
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
        raise DirectoryError("文本字段格式不正确")
    return "".join(str(part.get("text", "")) for part in value).strip()


def people(value):
    if not isinstance(value, list):
        raise DirectoryError("人员字段格式不正确")
    return [str(item["id"]) for item in value if item.get("id")]


def authorize(view, operation, data, config):
    unit, member = config["unit"], config["member"]
    table, record = data.get("tableName"), data.get("record")
    if data.get("appName") != config["app_name"] or not isinstance(record, dict):
        raise DirectoryError("请求不属于当前组织目录")
    if operation == "page" and table in (unit["table"], member["table"]):
        return
    target = {"organization": unit, "members": member}.get(view)
    if not target or table != target["table"] or operation not in ("add", "edit", "delete"):
        raise DirectoryError("当前页面不能修改这张表")
    if set(data) != {"appName", "tableName", "record"}:
        raise DirectoryError("仅允许按记录操作")
    keys = {"id"} if operation != "add" else set()
    if operation != "delete":
        keys.add("payloadFieldList")
    if set(record) != keys or ("id" in keys and not record.get("id")):
        raise DirectoryError("记录格式不正确")
    roles = ("unit", "owner", "note") if view == "organization" else ("unit_id", "role", "type")
    if view == "members" and operation == "add":
        roles += ("member",)
    allowed = {target["fields"][role] for role in roles}
    fields = record.get("payloadFieldList", [])
    if operation != "delete" and (not isinstance(fields, list) or not fields):
        raise DirectoryError("缺少写入字段")
    seen = set()
    for field in fields:
        name = field.get("name")
        if name not in allowed or name in seen or field.get("value") is None:
            raise DirectoryError("存在重复或不可写字段")
        seen.add(name)


def _app_meta():
    """目录配置里存的是系统键，取数前用语义包把 sys.* 翻成平台中文名。"""
    from pack_lib import load_pack
    pack = load_pack(str(PATH.parent / "references" / "timus-team.yaml"), target_app=APP)
    return pack["apps"][APP]


def snapshot(config, source):
    from pack_lib import Bridge
    fetch = Bridge(_app_meta(), timus_api.fetch_all)
    rows = fetch(config["app_name"], source["table"], [], list(source["fields"].values()))
    return {str(row["id"]): {f["name"]: f.get("value") for f in row["payloadFieldList"]}
            for row in rows}


def validate(view, operation, record, config):
    """写入前重新读取，避免根据过期页面删除、重复加入或调走负责人。"""
    uf, mf = config["unit"]["fields"], config["member"]["fields"]
    units = snapshot(config, config["unit"])
    members = snapshot(config, config["member"]) if view == "members" or operation == "delete" else {}
    rid = str(record.get("id", ""))
    rows = units if view == "organization" else members
    if operation != "add" and rid not in rows:
        raise DirectoryError("记录已不存在，请刷新")
    before = rows.get(rid, {})
    patch = {field["name"]: field["value"] for field in record.get("payloadFieldList", [])}
    after = {**before, **patch}
    if view == "organization":
        if operation == "delete":
            uid = text(before.get(uf["unit_id"], ""))
            if not uid or any(text(m.get(mf["unit_id"], "")) == uid for m in members.values()):
                raise DirectoryError("请先移除或调走组织内的成员")
            return
        name = text(after.get(uf["unit"], ""))
        if not name or any(k != rid and text(u.get(uf["unit"], "")).casefold() == name.casefold()
                           for k, u in units.items()):
            raise DirectoryError("组织名称为空或已存在")
        if uf["owner"] in patch:
            owners = patch[uf["owner"]]
            if len(owners) > 1 or len(people(owners)) != len(owners):
                raise DirectoryError("请选择一位负责人或清空负责人")
        return

    by_unit = {text(u.get(uf["unit_id"], "")): u for u in units.values()}
    old = text(before.get(mf["unit_id"], ""))
    uid = text(after.get(mf["unit_id"], ""))
    ids = people(after.get(mf["member"]) or [])
    if len(ids) != 1:
        raise DirectoryError("无法确认成员身份，请核对人员信息")
    if operation == "delete" or (old and old != uid):
        if ids[0] in people(by_unit.get(old, {}).get(uf["owner"]) or []):
            raise DirectoryError("请先在组织管理中更换或清空负责人")
    if operation == "delete":
        return
    if not uid or uid not in by_unit:
        raise DirectoryError("请选取有效的组织")
    if mf["type"] in patch and patch[mf["type"]] not in ["", *config["types"]]:
        raise DirectoryError("成员类型无效")
    # 原组织和成员未变时，其他分工不应阻止修改角色或类型。
    if operation == "edit" and old == uid and ids == people(before.get(mf["member"]) or []):
        return
    if any(k != rid and text(m.get(mf["unit_id"], "")) == uid and
           ids[0] in people(m.get(mf["member"]) or []) for k, m in members.items()):
        raise DirectoryError("成员已在该组织中")
