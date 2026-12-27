---
name: timus-app-data
description: Timus local data layer and global config, covering the visual config page, semantic pack parsing into platform parameters, todo batch validation, and point/"day N" conversion.

---

The single entry point for global config is `references/timus-team.yaml`, split into `metadata` (app, tables, fields, multilingual `i18n`, options, multilingual `option_i18n`, roles and members) and `init` (initialization config, such as the default billing item). To view or change the config, run `python3 -S runtime/open.py config` to open the visual Global Config page; writes are only allowed from the local config page, and the result is whatever the save returns.

`init.language` decides the UI language of every skill page: `zh` (default) or `en`. The language is only changed on the config page and takes effect after saving and refreshing the page; UI copy in source files is English; at render time `scripts/page_i18n.py` injects `assets/i18n/en-zh.json` for zh pages (English source → Chinese) and `assets/i18n/zh-en.json` for en pages (Chinese platform data and metadata labels → English), and the frontend only translates UI copy, never rewrites business data. Table names, field names and enum names reuse `i18n`/`option_i18n` from `metadata`. New English UI copy must add a Chinese entry in `en-zh.json`; check coverage with `python3 -S scripts/i18n_lint.py --strict`.

Run the following Python scripts in `skills/timus-app-data/scripts/` and act on the JSON result. On failure read stderr; never guess parameters or retry.

- Resolve table fields with `data_tool.py resolve table --app 03.SPMP.TIMUS --table <table name>`. To query a single field change `table` to `field` and add `--name <field name>`.
- Validate todos and build payloads with `prep_task.py --input -`.
- Use `point_util.py <value>` for point estimates and `date_util.py batch --start-date <date> --task '<task name>|start day|end day'` for scheduling.
- Use `config_page.py` to read and validate the config page; after saving, other pages pick it up the next time they are opened.

Platform parameters are whatever the scripts resolve. Business data is only written through authorized pages or connectors.
