"""Shared local preview, export and write-scope helpers for project plan and task progress."""
from __future__ import annotations

import math
import sys
from pathlib import Path

from build_cred import read_connector, write_cred
from skill_files import load_builder, read_template

SKILLS = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(SKILLS / "manage-task-progress/scripts"))


def _value_text(value) -> str:
    if isinstance(value, dict):
        value = value.get("value")
    if isinstance(value, list):
        if not value:
            return ""
        first = value[0]
        if isinstance(first, dict):
            return str(first.get("text") or first.get("name") or "")
        return "" if first is None else str(first)
    return "" if value is None else str(value)


def _value_float(value) -> float:
    try:
        number = float(_value_text(value).strip())
    except ValueError:
        return 0.0
    if not math.isfinite(number):
        return 0.0
    return round(number, 2)


def _value_int(value) -> int:
    try:
        number = float(_value_text(value).strip())
    except ValueError:
        return 0
    if not math.isfinite(number):
        return 0
    return int(round(number))


def _plan_day(value):
    number = _value_int(value)
    return number if number > 0 else None


def render_template(path: Path, dynamic=False) -> str:
    template = read_template(path)
    if dynamic:
        bootstrap = (SKILLS / "timus-app-data/assets/bootstrap.js").read_text(encoding="utf-8")
        head, body = template.split("<script>\n", 1)
        script, tail = body.split("</script>", 1)
        template = (head + "<script>\nfunction startPage(initialData){\n"
                    + script.replace("__PLAN_DATA__", "initialData") + "\n}\n"
                    + bootstrap + "</script>" + tail)
    api = (SKILLS / "timus-app-data/assets/api.js").read_text(encoding="utf-8")
    from build_html import source_map_script
    return template.replace("__API_JS__", source_map_script() + api)


def export_html(page: str, target: Path, relay_port: int) -> dict:
    config = read_connector()
    if any(v and v in page for v in (config["token"], config["base"])):
        raise ValueError("export content contains connector credentials or a gateway URL")
    target = target.expanduser().resolve()
    if target.name == "timus-cred.js":
        raise ValueError("output file cannot use the credential file name")
    target.parent.mkdir(parents=True, exist_ok=True)
    cred = write_cred(target.parent, relay_port, False)
    target.write_text(page, encoding="utf-8")
    return cred


def shell(kind, team):
    if kind == "progress":
        empty = {"projects": [], "rows": [], "plans": [], "status_options": []}
        return load_builder("manage-task-progress").render_html(empty, 0, team, dynamic=True)
    return load_builder("manage-project-plan").render_html({}, team, dynamic=True, relay_port=0)[0]


def bootstrap(kind, project, data, prefetch, *, pack=None, fetch=None):
    from prepare_progress import DEFAULT_APP, LOGICAL_FIELDS, PACK, lookup_text, prepare, resolve_fields
    from pack_lib import load_pack, resolve_app

    if kind == "progress":
        team, payload, _, _ = prepare(DEFAULT_APP, project, prefetch=prefetch, pack=pack, fetch=fetch)
        return team, payload
    import timus_api
    if fetch is None:
        fetch = timus_api.fetch_all
    input_id = str(data.get("project_id") or data.get("sys.project.project_id") or "")
    if project and input_id and project != input_id:
        raise ValueError("input data does not match the specified project ID")
    selected = project or input_id
    pack = pack or load_pack(str(PACK), target_app=DEFAULT_APP)
    app = resolve_app(pack, DEFAULT_APP)
    from pack_lib import Bridge
    fetch = Bridge(pack["apps"][app], fetch)
    team = str(pack["apps"][app]["team_code"])
    fproj = resolve_fields(pack, app, "sys.project", LOGICAL_FIELDS["project"])
    fields = resolve_fields(pack, app, "sys.plan", LOGICAL_FIELDS["plan"])
    raw_projects = fetch(team, "sys.project", [],
                         [fproj["id"], fproj["name"], fproj["status"], fproj["unit"]])
    projects = []
    seen = set()
    for raw in raw_projects:
        pid = _value_text(timus_api.get_field(raw, fproj["id"]))
        if not pid or pid in seen:
            continue
        seen.add(pid)
        projects.append({
            "id": pid,
            "name": _value_text(timus_api.get_field(raw, fproj["name"])),
            "status": _value_text(timus_api.get_field(raw, fproj["status"])),
            "unit": lookup_text(timus_api.get_field(raw, fproj["unit"])),
        })
    if not selected and len(projects) == 1:
        selected = projects[0]["id"]
    if selected and selected not in seen:
        raise ValueError("the given project is not in the signed project list")
    name = next((p["name"] for p in projects if p["id"] == selected), "")
    field_names = list(dict.fromkeys(fields.values()))
    raw_plans = fetch(team, "sys.plan", [], field_names)
    plans = {p["id"]: [] for p in projects}
    positions = {}
    for raw in raw_plans:
        pid = _value_text(timus_api.get_field(raw, fields["project_id"]))
        if pid not in plans:
            continue
        pos = positions.get(pid, 0) + 1
        positions[pid] = pos
        start = _plan_day(timus_api.get_field(raw, fields["day_start"]))
        end = _plan_day(timus_api.get_field(raw, fields["day_end"]))
        if start and end and end < start:
            end = start
        priority = _value_int(timus_api.get_field(raw, fields["priority"]))
        if priority <= 0:
            priority = pos
        plans[pid].append({
            "id": str(raw.get("id") or ""),
            "里程碑": _value_text(timus_api.get_field(raw, fields["milestone"])),
            "任务": _value_text(timus_api.get_field(raw, fields["task"])),
            "角色": _value_text(timus_api.get_field(raw, fields["role"])),
            "估点": _value_float(timus_api.get_field(raw, fields["point"])),
            "优先级": priority,
            "第几天开始": start,
            "第几天结束": end,
            "状态": _value_text(timus_api.get_field(raw, fields["status"])),
        })
    for items in plans.values():
        items.sort(key=lambda row: (0, row["优先级"]) if row["优先级"] > 0 else (1, 0))
    status_options = list((pack["apps"][app].get("options") or {}).get(fields["status"], []))
    return team, {
        "project_id": selected,
        "selected_project": selected,
        "project_name": name,
        "projects": projects,
        "plansByProject": plans,
        "planStatusOptions": status_options,
        "fields": {"project_id": fproj["id"], "plan": fields},
        "rows": data.get("rows", []),
        "draft_project_id": input_id if data.get("rows") else "",
    }


def preview(kind: str, project: str, data: dict, prefetch: bool) -> str:
    team, payload = bootstrap(kind, project, data, prefetch)
    if kind == "progress":
        return load_builder("manage-task-progress").render_html(payload, 0, team)
    return load_builder("manage-project-plan").render_html(payload, team, projects=payload["projects"], relay_port=0)[0]


def allowed(kind: str, team: str, operation: str, payload: dict) -> bool:
    """Allow only the operations each of plan, progress and process-step import needs."""
    app, table = payload.get("appName"), payload.get("tableName")
    record = payload.get("record")
    if not isinstance(record, dict):
        return False
    if kind == "plan" and (app, table) == (team, "sys.step"):
        if operation == "page":
            return True
        return (operation == "edit" and bool(record.get("id"))
                and record.get("payloadFieldList") == [{"name": "sys.step.status", "value": "已下发"}])
    if app != team:
        return False
    if kind == "progress" and table == "sys.member":
        return operation == "page"   # Plan import picks owners by delivery unit and role; read-only
    if kind == "progress" and table == "sys.defect":
        # Defect drawer: read defects; only status edits are allowed, cycling through the open defect statuses
        if operation == "page":
            return True
        fields = record.get("payloadFieldList")
        return (operation == "edit" and bool(record.get("id"))
                and isinstance(fields, list) and len(fields) == 1
                and isinstance(fields[0], dict)
                and fields[0].get("name") == "sys.defect.status"
                and fields[0].get("value") in ("待启动", "处理中", "已完成"))
    if kind == "plan":
        if operation == "page" and table in ("sys.need", "sys.structure", "sys.module", "sys.subcontract"):
            return True
        if table != "sys.plan" or operation not in ("page", "add", "edit", "delete"):
            return False
    elif table not in ("sys.task", "sys.plan"):
        return False
    if operation == "page":
        return True
    if operation == "delete":
        deletable = ("sys.task", "sys.plan") if kind == "progress" else ("sys.plan",)
        return table in deletable and bool(record.get("id"))
    if operation not in ("edit", "add") or (operation == "edit" and not record.get("id")):
        return False
    names = {"sys.plan.task", "sys.plan.milestone", "sys.plan.points"}
    if operation == "add":
        names.add("sys.plan.project_id")
    if table == "sys.plan":
        names.update(("sys.plan.start_day", "sys.plan.end_day", "sys.plan.role", "sys.plan.note", "sys.plan.status"))
    else:
        names.update(("sys.task.created", "sys.task.end", "sys.task.status", "sys.task.assignee", "sys.task.role"))
    fields = record.get("payloadFieldList")
    return isinstance(fields, list) and bool(fields) and all(
        isinstance(f, dict) and f.get("name") in names and f.get("value") is not None for f in fields)
