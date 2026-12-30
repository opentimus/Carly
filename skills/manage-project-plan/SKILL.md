---
name: manage-project-plan
description: Project plans — cards per project, milestone detail with gantt, add/edit/delete plans, import plans from step items.

---

`python3 -S runtime/open.py plan` (`--project <ID>` opens a detail, `--input <file or ->` imports)

Cards cover every contracted project, including those without plans, newest project ID first. A card opens the detail: plan rows grouped by milestone with a gantt of at least 15 days. Writes are immediate; rows with status "Issued" are greyed out and the status is read-only. New rows are unscheduled (no bar, Not issued) and a click on a date cell schedules them for that single day. Dragging a bar changes dates; dropping a row on another milestone or group rewrites its milestone.

Fields: milestone, task, status, role, points, start day, end day (`sys.plan.*`). The sort number ("Priority") has no platform field, so it is stored in the text field `sys.plan.note`; a record with an empty note takes its original position number. Status uses the project plan options (Not issued, Issued). Points keep two decimals, priority and days are integers, end ≥ start ≥ 1, empty means unscheduled.

`--input` accepts CSV, TSV, Markdown tables or JSON (row array or `{project_id, rows}`) with a priority column, written to `sys.plan.note` as well. "Import plan" is a two-step wizard: pick one customer requirement and tick its unissued step items (issued ones are greyed out and cannot be selected). Each step item writes one plan carrying the role of its professional subcontract, with `sys.plan.task` joined from requirement / subcontract / module / structure / step item / description by hyphens, and is marked Issued.
