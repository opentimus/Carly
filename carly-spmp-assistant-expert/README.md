# Carly

Start in the project root with Python 3.9+. Page commands only return a local URL; open it with the Codex built-in browser and reuse an existing page when possible.

```sh
python3 -S runtime/open.py --list
python3 -S runtime/open.py task
python3 -S runtime/open.py task --project TPJ-053
```

## Pages

Route keys and skills are in [AGENTS.md](AGENTS.md). `open_page.py` and the old arguments still work, and `master` points to Organization.

| Route key | Operating boundary |
| --- | --- |
| org, member | `--unit <organization ID or name>` targets a unit. The two pages maintain organizations and member relations separately. A non-empty organization cannot be deleted. |
| project | Manage and maintain contracted projects and pricing standard details. |
| channel | Maintain channels and their customers. |
| customer | A new customer must be linked to a channel; maintain customers and contracted projects. The project list only offers editing. |
| requirement | Only operates on SPMP requirements and breakdown records; contracted projects are read-only. Confirm the scope before a cascading delete. |
| plan | `--input <file or ->` imports CSV, TSV, Markdown or JSON. Data is written to SPMP only when Save is clicked, and the corresponding DEV feature is updated only after success. |
| task | Edits save immediately. Defaults to the project with the most tasks; `--no-prefetch` loads tasks on demand. |
| todo, defect | `todo --create manual` opens the todo creation page. For defects, start from the project card page and click a project to enter the quality board; defects are linked to tasks and the owner is filled in by the platform. |
| pricing, ar, cash, analysis | Link unit prices by pricing ID and reconcile receipts/payments by ledger ID and direction. Financial pages never delete records; Business Analysis is read-only. |
| config | Visually manages the global config `skills/timus-app-data/references/timus-team.yaml`: metadata and initialization config. Only the local page can save; export is read-only. |
| overview | Read-only static Business Overview framework diagram, a coarse-grained pure business view that does not access platform data. |

Pages and credentials are managed by a local service in the same workspace, which exits after 60 minutes idle. Complete queries are cached per table for 5–300 seconds (longer for organizations and master data, 5 seconds for todos and task progress); Organization, Members and financial pages read the platform directly. Caches are cleared on write; verify first when the result is unknown. For the latest data append `--refresh` to the start command, and make sure drafts are saved before reloading.

## Maintenance

- Routes are configured in `config/routes.yaml`. After changes run `python3 runtime/router.py --write` to sync the route table. Skill directories match the `SKILL.md` names and are registered in `.codebuddy-plugin/plugin.json`.
- The single entry point for global config is `skills/timus-app-data/references/timus-team.yaml`, split into `metadata` and `init` (initialization config, including default billing items). Saving through the `config` page automatically reloads the semantic pack and clears the cache.
- Pages use `assets/index.html.tpl`, `style.css` and `app.js`. Reopen them after updating assets or metadata. Python source and connection config changes are detected at the next startup.
- All pages get the left "Page navigation" injected by `inject_page()` in `runtime/pages.py`: the sequence follows `config/routes.yaml` order, only routes with a `view` are listed, and every link goes through `/go?route=<route key>` to swap the session address; the navigation is collapsed by default, expands on hover or when "Pin" is clicked, and the collapsed state is kept in the local `localStorage`.
- The UI language is controlled by `init.language` (`zh` default / `en`), switched on the `config` page under "Initialization config → Language"; it takes effect after saving and refreshing the page, and only UI copy is translated while business data is displayed as-is.
- UI copy in source files is written in English. The zh rendering comes from `skills/timus-app-data/assets/i18n/en-zh.json` (`text` maps "English source → Chinese", `patterns` hold regex sentence patterns); en pages get `zh-en.json`, which translates Chinese platform data and metadata labels (status values, table names, enum names from the semantic pack's `i18n`/`option_i18n`) into English. Both dictionaries are injected by `scripts/page_i18n.py` and applied to the rendered DOM by `assets/i18n/i18n.js`.
- After adding English UI copy, add its Chinese rendering to `en-zh.json`; run `python3 -S skills/timus-app-data/scripts/i18n_lint.py --missing 20` to list what is missing; `--strict` returns non-zero when anything is missing.
- `python3 runtime/doctor.py` checks registration, page build, connection config, cache and script timings. Timings exclude interpreter startup and browser loading. Diagnostics do not query business records.
- `build_page.py --serve` returns the `url` of the unified service without pre-counting records. Standalone export requires credentials to be passed explicitly with `--cred` and a separate directory outside the repository. The plan and progress export scripts write credentials into that same directory; never share or commit them.

Tests use the Python standard library and Node.js 18+.

```sh
python3 -m unittest discover -s tests
node --test tests/*.test.js tests/*.test.cjs
```

Packaging includes only the project description, plugin manifest, routes, skills and runtime files.

```sh
zip -r carly-expert.zip AGENTS.md README.md .codebuddy-plugin agents avatars config runtime skills -x '*.DS_Store' '*/__pycache__/*' '*/timus-cred.js'
```

## Feishu messages

Send Feishu direct messages as the app bot through `lark-cli`; the skill directory is `skills/send-feishu-message`. Messages go to yourself by default (`contact +get-user` fetches the current user's open_id, cached in `~/.cache/carly-feishu/self.json` with permissions `600`); others can be targeted by open_id, name or email. The body defaults to Markdown rich text and can be switched to plain text; group chats are not supported yet.

```sh
printf '%s' '{"message":"**Title**\nBody","to":"","as":"bot","format":"markdown"}' \
  | python3 -S skills/send-feishu-message/scripts/send_feishu_message.py
```

`--check` only runs a health check (whether the CLI is installed, auth status, own open_id) and sends nothing. When the bot identity is rejected (230002/230013) it automatically resends once with `--as user` and marks the result `fallback: true`; other failures return only the error code with no automatic retry. Credentials are managed by `lark-cli` itself and are never written into this project.
