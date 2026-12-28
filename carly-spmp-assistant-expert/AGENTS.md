# Carly

Run `python3 -S runtime/open.py <route key>` from the repository root; it prints a loopback URL. Open that URL in an iab tab, reusing a tab already on it — do not scan directories, prefetch data or use an external browser unless asked. When iab is unavailable, return the link only.

<!-- routes:start -->
- Organization `org` → `manage-organization`
- Todo `todo` → `manage-todo`
- Channel `channel` → `manage-channel`
- Customer `customer` → `manage-customer-project`
- Project `project` → `manage-project`
- Requirement Breakdown `requirement` → `decompose-requirement`
- Pricing `pricing` → `manage-project-pricing`
- Project Plan `plan` → `manage-project-plan`
- Task `task` → `manage-task-progress`
- Defect `defect` → `manage-defect`
- Receivable / Payable `ar` → `manage-receivable-payable`
- Cash In / Out `cash` → `manage-cash-flow`
- Business Analysis `analysis` → `analyze-business`
- Global Config `config` → `timus-app-data`
<!-- routes:end -->

"master data" means `org`, "board" means `todo`; signed projects are `customer`, and a plan reaches progress through `task`. Scope with `--unit <name or ID>` or `--project <ID>`; add `--refresh` only when fresh data is explicitly requested, with drafts saved first.

Read the matching `skills/<skill>/SKILL.md` before acting. Viewing never authorizes a write; confirm the scope before deleting; verify first when the result is unknown; never backfill data. `timus-app-data` resolves fields and config; `send-feishu-message` runs only when the user asks for a Feishu message.
