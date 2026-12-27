# Carly

Open a page directly from the repository root with `python3 -S runtime/open.py <route key>`. Do not scan directories or prefetch data. List only iab tabs, reuse a tab on the same URL, or open the returned URL in a new visible tab. When iab is unavailable, return the link only. Do not use an external browser unless explicitly requested.

<!-- routes:start -->
- Organization `org` → `manage-organization`
- Members `member` → `manage-organization-member`
- Channel `channel` → `manage-channel`
- Project `project` → `manage-project`
- Customer `customer` → `manage-customer-project`
- Todo `todo` → `manage-todo`
- Requirement Breakdown `requirement` → `decompose-requirement`
- Project Plan `plan` → `manage-project-plan`
- Task `task` → `manage-task-progress`
- Defect `defect` → `manage-defect`
- Pricing `pricing` → `manage-project-pricing`
- Receivable / Payable `ar` → `manage-receivable-payable`
- Cash In / Out `cash` → `manage-cash-flow`
- Business Analysis `analysis` → `analyze-business`
- Global Config `config` → `timus-app-data`
- Business Overview `overview` → `business-overview`
<!-- routes:end -->

"master data" defaults to `org`; "board" defaults to `todo`. Use `customer` for signed projects and `task` when importing a plan into progress.
Add `--unit <name or ID>` to scope an organization, `--project <ID>` to scope a project, and `todo --create manual` to create a todo. Use `--refresh` only when fresh data is explicitly requested, and reload while protecting drafts.

Language rules: reply in the language of the user's message; the UI language is controlled by `init.language` on the Config page (zh/en) and only affects page copy; the data layer stays single-language and enum values are always written in the original Chinese text. Route entry names exist in both Chinese and English; a page request in any language maps to the same route key (org / member / channel / project / customer / todo / requirement / plan / task / defect / pricing / ar / cash / analysis / config / overview).

Before acting, read the matching `skills/<skill>/SKILL.md`. Viewing does not authorize writes; confirm the scope before deleting; verify the outcome when unknown; never backfill data automatically. Use `timus-app-data` for data parsing. Use `send-feishu-message` to send a Feishu direct message only when the user explicitly asks; it defaults to the current user, can target other people and supports Markdown. Regular replies are not pushed.
