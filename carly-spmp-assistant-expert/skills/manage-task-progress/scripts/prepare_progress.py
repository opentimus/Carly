#!/usr/bin/env python3
"""生成任务进度页输入。默认展示签约项目表全部项目，任务和计划由页面按需读取。"""
from __future__ import annotations

import argparse
import json
import pathlib
import sys
from concurrent.futures import ThreadPoolExecutor

SCRIPTS = pathlib.Path(__file__).resolve().parents[2] / "timus-app-data" / "scripts"
sys.path.insert(0, str(SCRIPTS))

import timus_api  # noqa: E402
from pack_lib import load_pack, resolve_field, resolve_app, resolve_table  # noqa: E402

DEFAULT_APP = "03.SPMP.TIMUS"
STATUS_FALLBACK = ["产品", "设计", "开发", "测试", "上线"]
# 缺陷状态：抽屉只展示未验收的，点击在待启动→处理中→已完成之间循环。
BUG_FALLBACK = ["待启动", "处理中", "已完成", "已验收"]
BUG_DONE = "已验收"
PACK = SCRIPTS.parent / "references" / "timus-team.yaml"

# 逻辑键 → 语义包字段名；平台标识统一由语义包解析，不在脚本里写死。
LOGICAL_FIELDS = {
    "project": {"id": "project_id", "name": "project", "status": "status",
                "unit_id": "unit_id", "unit": "unit"},
    "member": {
        "member_id": "member_id", "unit_id": "unit_id", "unit": "unit",
        "role": "role", "member": "member",
    },
    "task": {
        "id": "task_id", "project_id": "project_id", "milestone": "milestone", "status": "status",
        "task": "task", "role": "role", "point": "points",
        "start": "created", "end": "end",
        "owner": "assignee", "risk": "risk",
    },
    "bug": {
        "id": "bug_id", "task_id": "task_id", "project": "project", "level": "level",
        "title": "bug", "desc": "description", "status": "status",
    },
    "plan": {
        "project_id": "project_id", "milestone": "milestone", "task": "task",
        "point": "points", "day_start": "start_day", "day_end": "end_day",
        # 项目计划表用 note 承载排序序号（远端无独立优先级字段）。
        "role": "role", "priority": "note", "status": "status",
    },
}


def resolve_fields(pack: dict, app: str, table: str, logical: dict[str, str]) -> dict[str, str]:
    """逻辑键 → 语义包字段键（sys.<域>.<字段>），校验字段已在语义包登记。"""
    resolved = resolve_table(pack, app, table)
    available = set(pack["apps"][app]["tables"][resolved])
    out: dict[str, str] = {}
    for key, short in logical.items():
        full = short if short in available else resolved + "." + short
        if full not in available:
            raise ValueError("{} 缺少字段 {}".format(resolved, short))
        out[key] = full
    return out


def lookup_text(value) -> str:
    """Lookup / Formula 字段是 {"type":..,"value":[{text}]}，比纯 Text 多一层。"""
    if isinstance(value, dict):
        return timus_api.text(value.get("value"))
    return timus_api.text(value)


def prepare(app: str, project: str, *, prefetch: bool, pack=None, fetch=None):
    warnings: list[str] = []
    pack = pack or load_pack(str(PACK), target_app=app)
    fetch = fetch or timus_api.fetch_all
    app = resolve_app(pack, app)
    app_name = str(pack["apps"][app]["team_code"])
    from pack_lib import Bridge
    fetch = Bridge(pack["apps"][app], fetch)
    fproj = resolve_fields(pack, app, "sys.project", LOGICAL_FIELDS["project"])
    ftask = resolve_fields(pack, app, "sys.task", LOGICAL_FIELDS["task"])
    fplan = resolve_fields(pack, app, "sys.plan", LOGICAL_FIELDS["plan"])
    fmember = resolve_fields(pack, app, "sys.member", LOGICAL_FIELDS["member"])
    fbug = resolve_fields(pack, app, "sys.defect", LOGICAL_FIELDS["bug"])

    task_fields = list(ftask.values())
    project_fields = [fproj["id"], fproj["name"], fproj["unit_id"], fproj["unit"], fproj["status"]]

    def fetch_projects():
        return fetch(app_name, "sys.project", [], project_fields)

    if prefetch:
        with ThreadPoolExecutor(max_workers=1) as pool:
            query = [{"name": ftask["project_id"], "value": project.strip()}] if project.strip() else []
            tasks = pool.submit(fetch, app_name, "sys.task", query, task_fields)
            project_rows = fetch_projects()
            task_rows = tasks.result()
    else:
        project_rows = fetch_projects()
        task_rows = []

    # 卡片右下的缺陷角标与抽屉：缺陷表按任务ID 关联，量小，整表读取后前端按项目名过滤。
    bug_rows = fetch(app_name, "sys.defect", [], list(fbug.values()))
    bugs = []
    for row in bug_rows:
        rid = str(row.get("id") or "")
        bid = timus_api.text(timus_api.get_field(row, fbug["id"]))
        task_id = timus_api.text(timus_api.get_field(row, fbug["task_id"]))
        # 写状态要用平台记录 id（rid），业务编号（bid）只用于展示
        if not rid or not task_id:
            continue
        bugs.append({
            "id": rid,
            "code": bid,
            "task_id": task_id,
            "project": lookup_text(timus_api.get_field(row, fbug["project"])),
            "level": lookup_text(timus_api.get_field(row, fbug["level"])),
            "title": timus_api.text(timus_api.get_field(row, fbug["title"])),
            "desc": timus_api.text(timus_api.get_field(row, fbug["desc"])),
            "status": lookup_text(timus_api.get_field(row, fbug["status"])),
        })
    bug_options = list(pack["apps"][app]["options"].get(fbug["status"], BUG_FALLBACK))
    bug_flow = [s for s in (bug_options or BUG_FALLBACK) if s != BUG_DONE]

    projects = []
    seen = set()
    for r in project_rows:
        pid = timus_api.text(timus_api.get_field(r, fproj["id"]))
        if not pid or pid in seen:
            continue
        seen.add(pid)
        projects.append({
            "id": pid,
            "name": timus_api.text(timus_api.get_field(r, fproj["name"])),
            "unit_id": timus_api.text(timus_api.get_field(r, fproj["unit_id"])),
            "unit": lookup_text(timus_api.get_field(r, fproj["unit"])),
            "status": lookup_text(timus_api.get_field(r, fproj["status"])),
        })
    if not projects:
        raise ValueError("没有签约项目")

    by_project = {}
    for row in task_rows:
        pid = timus_api.text(timus_api.get_field(row, ftask["project_id"]))
        by_project.setdefault(pid, []).append(row)
    counts = {p["id"]: len(by_project.get(p["id"], ())) for p in projects}

    # 首页卡片/徽章统计：任务数、估点合计、里程碑数、排期起止（YYYY-MM-DD）。
    stats = {}
    for p in projects:
        items = by_project.get(p["id"], ())
        points = 0.0
        milestones = set()
        starts, ends = [], []
        for row in items:
            try:
                points += float(timus_api.text(timus_api.get_field(row, ftask["point"])) or 0)
            except (TypeError, ValueError):
                pass
            mile = timus_api.text(timus_api.get_field(row, ftask["milestone"]))
            if mile:
                milestones.add(mile)
            start = timus_api.text(timus_api.get_field(row, ftask["start"]))[:10]
            end = timus_api.text(timus_api.get_field(row, ftask["end"]))[:10]
            if start:
                starts.append(start)
            if end:
                ends.append(end)
        stats[p["id"]] = {
            "count": len(items),
            "points": round(points, 2),
            "milestones": len(milestones),
            "minStart": min(starts) if starts else "",
            "maxEnd": max(ends) if ends else "",
        }

    selected = project.strip()
    if selected and selected not in counts:
        raise ValueError("指定的项目不在签约项目列表")
    if not selected:
        selected = min(counts, key=lambda pid: (-counts[pid], pid)) if prefetch else projects[0]["id"]
        if prefetch and not counts[selected]:
            warnings.append("所有项目都还没有任务进度，先「导入计划」建条")

    payload = {
        "projects": projects,
        "rows": [],
        "plans": [],
        "status_options": pack["apps"][app]["options"].get(ftask["status"], STATUS_FALLBACK),
        "selected_project": selected,
        "start_date": "",
        "member_table": {
            "app_name": app_name, "table_name": "sys.member", "fields": fmember, "page_size": 200,
        },
        "bug_table": {
            "app_name": app_name, "table_name": "sys.defect", "fields": fbug, "page_size": 200,
        },
        "bugs": bugs,
        "bug_status": bug_flow,
        "fields": {"project_id": fproj["id"], "task": ftask, "plan": fplan},
        "stats": stats,
    }
    if prefetch:
        payload["prefill"] = {"project": selected, "rows": by_project.get(selected, [])}
    return app_name, payload, counts, warnings


def main() -> None:
    parser = argparse.ArgumentParser(description="组装任务进度页面输入 JSON")
    parser.add_argument("--output", required=True, help="输入 JSON 输出路径")
    parser.add_argument("--project", default="", help="预选项目 ID；默认选任务最多的项目")
    parser.add_argument("--app", default=DEFAULT_APP)
    args = parser.parse_args()

    _, payload, _, warnings = prepare(args.app, args.project, prefetch=False)
    projects = payload["projects"]
    selected = payload["selected_project"]
    target = pathlib.Path(args.output)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")

    selected_name = next((p["name"] for p in projects if p["id"] == selected), "")
    print(json.dumps({
        "input": str(target),
        "selected_project": selected,
        "selected_name": selected_name,
        "projects": len(projects),
        "rows": 0,
        "plans": 0,
        "plans_skipped": 0,
        "warnings": warnings,
    }, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # 不打印令牌，只给通用错误
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
