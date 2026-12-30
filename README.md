# Carly

English · [简体中文](README.zh-CN.md)

A local page service for SPMP. Requires Python 3.9+. Every command prints a loopback URL only — open it in the built-in browser and reuse the tab.

```sh
python3 -S runtime/open.py --list
python3 -S runtime/open.py task
python3 -S runtime/open.py task --project TPJ-053
```

## Pages

Route keys and skills are in [AGENTS.md](AGENTS.md); `master` points to Organization and the old `open_page.py` arguments still work.

| Route key | Operating boundary |
| --- | --- |
| org | `--unit <ID or name>` opens one unit and its members inline. Organizations and their members are managed on one page; a unit with members cannot be deleted. |
| project, pricing | Contracted projects plus their pricing standard details; pricing rows link by pricing ID. |
| channel, customer | A customer belongs to a channel; signed projects are added from the customer detail. |
| requirement, plan, task, defect | Requirement breakdown, project plans, task progress and the quality board. Only plans still marked "Not issued" can be imported into task progress. |
| todo | Swimlane board; `todo --create manual` opens the creation page. |
| ar, cash, analysis | Receivables/payables, actual cash in/out and business analysis; entries match by ledger ID and direction, and financial pages never delete. |
| config | The global config editor for `skills/timus-app-data/references/timus-team.yaml`. |

## Business overview

The SPMP loop runs from channel acquisition to finance in six stages: **Channels & Customers** (partner channels, customer relations → signable customers) → **Signing & Pricing** (signed project, pricing standard: billing items, sub-items, unit prices → baseline quote) → **Requirement Breakdown** (customer requirement → business domain → subcontract → system module → module structure → step item → estimable work packages) → **Planning & Scheduling** (milestones and project plans: tasks, roles, points, start/end days) → **Delivery & Quality** (task progress Product → Design → Development → Test → Release, defects linked to tasks, todos for internal dispatch) → **Finance & Operations** (receivables/payables from pricing and due dates, cash in/out with reconciliation and reversal, business analysis: collection rate, aging, overdue, forecast).

One local service per workspace and connector identity serves the pages and the credentials; open tabs ping it every 4 minutes and it stops after a day without requests. Queries are cached per table for 5–300 seconds and cleared on write; `--refresh` clears them up front, so save drafts first. Every page reads and writes the local SQLite store (`data/timus.sqlite`); the connector is only a sync mirror.

Remote access is configured on the `config` page (base URL + token) and stored in `data/connection.json` with mode 600 — never in the semantic pack and never returned to a page. Resolution order: environment (`API_BASE_URL` / `CLIENT_TOKEN`) → that file → a Timus connector install (legacy, read-only fallback). With none of them the service still starts, every page works against SQLite alone, nothing is queued for push, and the revision widget reports "remote not configured · local only". The connector is therefore optional: it is only one of the ways to supply the same two values.

## Maintenance

- `config/routes.yaml` is the only route table: after editing, run `python3 runtime/router.py --write` to refresh the AGENTS.md block. Skill directories match their `SKILL.md` name and are registered in `.codebuddy-plugin/plugin.json`.
- `skills/timus-app-data/references/timus-team.yaml` holds `metadata` and `init`; a save from the `config` page reloads the semantic pack and clears caches. `init.sync` holds `enabled` (push queued changes and pull on page entry), `pull_interval` (seconds), `batch`, `local_prefix` (prefix of the local row id, `L-000001`) and `conflict`; `init.sqlite_path` overrides the database file; `metadata.apps.<app>.relations` and `formulas` describe Lookup targets and Formula expressions used by the SQLite store. Import a workbook with `python3 -S skills/timus-app-data/scripts/import_sqlite.py --file <book.xlsx>`.
- Identity is split from the platform: `local_tables` registers each local component and keeps its platform table id in its own column, `local_ids` is the single global `L-000001` sequence, and `remote_map` maps a local id to the platform record id and business number once the row is pushed. A new row uses its local id as the business key until the platform assigns one; Lookup links resolve whether they hold a local id or a platform number.
- A page is `assets/index.html.tpl` with `style.css` and `app.js` inlined; reopen it after touching assets or metadata. Python and connection changes apply at the next service start.
- `python3 runtime/doctor.py` checks registration, page builds, connection config, caches and timings without querying records.
- `python3 skills/decompose-requirement/scripts/build.py --check` validates the breakdown board config.
- `build_page.py --serve` returns the service URL without counting records. A standalone export needs `--cred` and a directory outside the repository; the plan and progress exports write credentials there — never commit or share them.

One command runs every check — Python tests, page tests and i18n coverage — and exits non-zero on the first failure:

```sh
python3 tests/gate.py
```

`python3 tests/gate.py --install-hook` installs it as the repository pre-commit hook; it only runs when this directory has staged files, and `git commit --no-verify` skips it. The individual suites use the Python standard library and Node.js 18+:

```sh
python3 -m unittest discover -s tests
node --test tests/*.test.js tests/*.test.cjs
python3 -S skills/timus-app-data/scripts/i18n_lint.py --strict
```

Packaging ships the description, plugin manifest, routes, skills and runtime, plus the licence files:

```sh
zip -r carly-expert.zip LICENSE NOTICE AGENTS.md README.md README.zh-CN.md .codebuddy-plugin agents avatars config runtime skills -x '*.DS_Store' '*/__pycache__/*' '*/timus-cred.js'
```

## License / 开源协议

Apache License 2.0 (SPDX: `Apache-2.0`). The full text is in [LICENSE](LICENSE); copyright and attribution are in [NOTICE](NOTICE).

- **Copyright** 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
- Use, modification and redistribution — including commercially — are permitted provided you ship the licence, keep the copyright and attribution notices, mark changed files and carry the [NOTICE](NOTICE) with any redistribution.
- Provided "AS IS", without warranties of any kind. Patent licences granted under Section 3 terminate if you sue over the Work.
- The names "Carly" and "Timus", the avatar and the logos are **not** licensed (Section 6). Refer to the project by name when describing its origin.
- Contributions are accepted under the same licence; see [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities per [SECURITY.md](SECURITY.md).

本项目采用 **Apache License 2.0** 开源协议，许可证全文见 [`LICENSE`](LICENSE)，版权与署名说明见 [`NOTICE`](NOTICE)。版权所有：武汉海辞科技有限公司。可自由使用、修改和再分发（含商业用途），但须随附许可证、保留版权与署名声明、标注修改过的文件，并在分发时携带 `NOTICE`。按"现状"提供，不含任何担保。"Carly"、"Timus" 名称与头像标识不在许可范围内。
