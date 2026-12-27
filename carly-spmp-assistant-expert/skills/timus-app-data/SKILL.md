---
name: timus-app-data
description: Timus 本地数据层与全局配置：可视化配置页、语义包解析成平台参数、待办批量校验、点数与「第 N 天」换算。（EN：data layer & global config, semantic pack parsing, validation helpers）

---

全局配置唯一入口为 `references/timus-team.yaml`，分为 `metadata`（应用、表、字段、多语种 `i18n`、选项、选项多语种 `option_i18n`、角色和成员）与 `init`（初始化配置，如默认计费项）。需要查看或修改配置时运行 `python3 -S runtime/open.py config` 打开可视化配置页；写入仅允许来自本机配置页，结果以保存返回为准。

`init.language` 决定全部技能页面的界面语言：`zh`（默认）或 `en`。改语言只在配置页保存，保存后刷新页面生效；渲染期由 `scripts/page_i18n.py` 注入 `assets/i18n/zh-en.json` 字典，前端只翻译界面文案，业务数据不翻译。表名、字段名、枚举名复用 `metadata` 的 `i18n`/`option_i18n`。新增界面文案必须补字典条目，用 `python3 -S scripts/i18n_lint.py --strict` 检查覆盖率。

在 `skills/timus-app-data/scripts/` 运行以下 Python 脚本，按 JSON 结果操作。失败看 stderr，勿猜参数或重试。

- 表字段用 `data_tool.py resolve table --app 03.SPMP.TIMUS --table 表名`。查单个字段把 `table` 改为 `field`，加 `--name 字段名`。
- 待办校验与载荷生成用 `prep_task.py --input -`。
- 估点用 `point_util.py 值`，排期用 `date_util.py batch --start-date 日期 --task '任务名|开始天|结束天'`。
- 配置页读取与校验用 `config_page.py`，保存后其他页面下次打开生效。

平台参数以脚本解析结果为准。写入业务数据仅走授权页面或连接器。
