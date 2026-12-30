---
name: manage-task-progress
description: Task progress — gantt and card board per project, inline edits, add/delete tasks, import plans into tasks.

---

`python3 -S runtime/open.py task` (`--project <ID>` prefetches one project, `--no-prefetch` reads on demand)

Starts on the contracted project cards with counts and schedule range; "View progress" opens the gantt grouped by milestone, plus a card board per member role. Every edit writes immediately. Task, status, role, owner and estimate edit in place (status: Product / Design / Development / Test / Release; owner from the member table). Dragging a bar changes dates; reordering inside a group writes nothing, dropping on another milestone rewrites it; dragging a card changes status, owner and role. A card opens the task drawer, where milestone, the four hierarchy levels, start/end, role, owner and risk are read-only, the estimate is editable, the status pill cycles on click, and the task's open defects cycle To start → In progress → Completed (accepted defects excluded).

Delete removes task rows only: plans and defects stay, plan status is not rolled back, failed rows stay selected and are not retried. "+" at the end of a group appends a task with status Product and no owner.

Import plan: the plan table is read-only here except for dragging bars, which writes `sys.plan.start_day`/`end_day`. Only "Not issued" plans are listed (an empty status counts as not issued). Importing copies the plan role to `sys.task.role` and the first member of the same delivery unit and role (`sys.member.unit_id`, falling back to unit name) to `sys.task.assignee`; a failed member lookup does not block it and the owner stays empty. The plan then becomes Issued, duplicates are dropped by milestone + task name, and day N = start date + N−1.
