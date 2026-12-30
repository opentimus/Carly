# Contributing

Contributions are welcome. Carly is licensed under Apache-2.0, and every
contribution you submit is accepted under the same license (inbound = outbound).
You keep the copyright of your work; there is no CLA to sign.

## Developer Certificate of Origin

Every commit needs a `Signed-off-by` line certifying the
[Developer Certificate of Origin 1.1](https://developercertificate.org/). Commit
with `-s`:

```sh
git commit -s -m "fix(runtime): stop the cache from outliving a write"
```

That appends `Signed-off-by: Your Name <you@example.com>`, using your configured
`user.name` and `user.email`. Use a real name and an address you can be reached
at. PRs with unsigned commits are asked to amend them, not merged as-is.

## Before opening a PR

```sh
python3 tests/gate.py
```

It runs the Python suites, the page tests and the i18n lint, and stops at the
first failure. Python 3.9+ and Node.js 18+ are the only requirements — no
third-party packages.

Keep a PR to one topic. Describe the behaviour that changes, not the diff, and
say what you ran. PRs that add a dependency, call an external service at page
load, or touch licence files deserve a sentence of justification.

## Conventions worth knowing

- `config/routes.yaml` is the only route table. After editing it, run
  `python3 runtime/router.py --write` to refresh the `AGENTS.md` block.
- A skill directory name matches its `SKILL.md` name and is registered in
  `.codebuddy-plugin/plugin.json`.
- A page is `assets/index.html.tpl` with `style.css` and `app.js` inlined;
  reopen it after touching assets or metadata.
- User-visible strings go through the existing i18n path, in both `en` and `zh`;
  `python3 -S skills/timus-app-data/scripts/i18n_lint.py --strict` enforces it.
- New source files (`.py`, `.js`, `.cjs`, `.css`, `.html.tpl`) start with the
  two-line copyright and SPDX header; `tests/test_license.py` enforces it.
  Do not add headers to `SKILL.md`, YAML/JSON config or Markdown.
- Match the surrounding style. No formatter is enforced; keep diffs small.

## Never commit

`data/` (SQLite store), `data/connection.json` (holds the remote token), exported
workbooks or page exports, `__pycache__`, `*.DS_Store`. They are ignored — check
`git status` before committing rather than adding `-f`.

Report vulnerabilities to info@timus.chat per [SECURITY.md](SECURITY.md), not in
a public issue.

## 中文摘要

接受外部 PR，采用 Apache-2.0「进同出」：你的贡献以同一协议授权，版权仍归你，
无需签 CLA。每个提交必须用 `git commit -s` 附 `Signed-off-by`（DCO 1.1）。
提交前跑 `python3 tests/gate.py`；一个 PR 只做一件事；不要提交 `data/` 目录和
`data/connection.json`；用户可见文案需同时提供中英文；新增源码文件（`.py` `.js`
`.cjs` `.css` `.html.tpl`）需带版权与 SPDX 两行文件头，`SKILL.md`、YAML/JSON 与
Markdown 不加文件头。安全问题请发邮件到 info@timus.chat。
