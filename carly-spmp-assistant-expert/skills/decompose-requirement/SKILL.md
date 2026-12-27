---
name: decompose-requirement
description: Break customer requirements down into business domains, professional subcontracts, system modules, module structures and step items.（ZH：按客户需求拆解业务领域、专业分包、系统模块、模块结构与工序细项。）

---

`python3 -S runtime/open.py requirement`, open with the built-in browser (iab) only, reusing the page at the same address.

Only accesses SPMP. Use the `+` at the top right of the panel to bring the current browser list in from the contracted project table; the trash icon only removes entries from the list (not rendered in the frontend, does not delete platform data); the project is single-select, while customer requirements are multi-select and only filter step items. The plus sign next to a requirement adds a requirement under the current project.
The column order is Business Domain → Professional Subcontract → System Module → Module Structure → Step Item, and each level inherits the ID of its parent (system modules use `S.<subcontract ID>` to store the parent `S.<professional ID>`). The role of a step item is read-only and taken from the professional subcontract; dragging within the same column only reorders. Deleting a requirement or breakdown record also deletes the associated step items/child records. Confirm the scope first, delete from the lowest level upward, and stop on the first failure.
After editing `references/config.yaml`, validate with `python3 skills/decompose-requirement/scripts/build.py --check`.
