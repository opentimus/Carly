# Carly

[English](README.md) · 简体中文

面向 SPMP 的本地页面服务，需要 Python 3.9+。每条命令只打印一个回环地址 —— 在内置浏览器中打开并复用同一个标签页。

```sh
python3 -S runtime/open.py --list
python3 -S runtime/open.py task
python3 -S runtime/open.py task --project TPJ-053
```

## 页面

路由键与对应 Skill 见 [AGENTS.md](AGENTS.md)；`master` 指向组织管理，旧的 `open_page.py` 参数仍然可用。

| 路由键 | 使用边界 |
| --- | --- |
| org | `--unit <ID 或名称>` 打开单个单位并内联展示其成员。组织与成员在同一页面管理；有成员的单位不能删除。 |
| project, pricing | 已签约项目及其定价标准明细；定价行按定价 ID 关联。 |
| channel, customer | 客户归属某个渠道；签约项目从客户详情中添加。 |
| requirement, plan, task, defect | 需求拆解、项目计划、任务进度与质量看板。只有仍标记为「未下达」的计划才能导入任务进度。 |
| todo | 泳道看板；`todo --create manual` 打开创建页。 |
| ar, cash, analysis | 应收应付、实收实付与经营分析；明细按台账 ID 与方向匹配，财务页面从不删除数据。 |
| config | `skills/timus-app-data/references/timus-team.yaml` 的全局配置编辑器。 |

## 业务概览

SPMP 闭环从获客走到财务，共六个阶段：**渠道与客户**（合作渠道、客户关系 → 可签约客户）→ **签约与定价**（签约项目、定价标准：计费项、子项、单价 → 基准报价）→ **需求拆解**（客户需求 → 业务域 → 分包 → 系统模块 → 模块结构 → 步骤项 → 可估算工作包）→ **计划与排期**（里程碑与项目计划：任务、角色、点数、起止天数）→ **交付与质量**（任务进度的 产品 → 设计 → 开发 → 测试 → 发布，缺陷关联任务，待办用于内部派发）→ **财务与运营**（依据定价与到期日生成应收应付，实收实付含核销与冲销，经营分析：回款率、账龄、逾期、预测）。

每个工作区与连接器身份对应一个本地服务，页面与凭据都由它提供；打开的标签页每 4 分钟心跳一次，连续一天无请求则服务停止。查询按表缓存 5–300 秒，写入时清空；`--refresh` 会提前清空缓存，所以请先保存草稿。所有页面读写本地 SQLite 库（`data/timus.sqlite`）；连接器只是同步镜像。

远程访问在 `config` 页面配置（base URL + token），以 600 权限存入 `data/connection.json` —— 从不写入语义包，也从不返回给页面。解析顺序：环境变量（`API_BASE_URL` / `CLIENT_TOKEN`）→ 该文件 → Timus 连接器安装（遗留的只读兜底）。三者都缺失时服务仍可启动，所有页面仅靠 SQLite 正常工作，不会排队推送，修订组件显示「远端未配置 · 仅本地」。因此连接器是可选的：它只是提供同样这两个值的方式之一。

## 维护

- `config/routes.yaml` 是唯一的路由表：修改后运行 `python3 runtime/router.py --write` 刷新 AGENTS.md 中的区块。Skill 目录名与其 `SKILL.md` 中的名称一致，并在 `.codebuddy-plugin/plugin.json` 中注册。
- `skills/timus-app-data/references/timus-team.yaml` 保存 `metadata` 与 `init`；在 `config` 页面保存会重新加载语义包并清空缓存。`init.sync` 包含 `enabled`（推送排队的变更并在进入页面时拉取）、`pull_interval`（秒）、`batch`、`local_prefix`（本地行 ID 前缀，`L-000001`）与 `conflict`；`init.sqlite_path` 可覆盖数据库文件路径；`metadata.apps.<app>.relations` 与 `formulas` 描述 SQLite 存储使用的 Lookup 目标与 Formula 表达式。用 `python3 -S skills/timus-app-data/scripts/import_sqlite.py --file <book.xlsx>` 导入工作簿。
- 身份与平台分离：`local_tables` 注册每个本地组件，并在自己的列中保存其平台表 ID；`local_ids` 是全局唯一的 `L-000001` 序列；`remote_map` 在行被推送后把本地 ID 映射到平台记录 ID 与业务编号。平台分配编号之前，新行以本地 ID 作为业务键；Lookup 关联无论存的是本地 ID 还是平台编号都能解析。
- 一个页面由 `assets/index.html.tpl` 内联 `style.css` 与 `app.js` 生成；改动资源或元数据后需重新打开页面。Python 与连接配置的改动在下次启动服务时生效。
- `python3 runtime/doctor.py` 检查注册、页面构建、连接配置、缓存与耗时，不查询任何记录。
- `python3 skills/decompose-requirement/scripts/build.py --check` 校验拆解看板配置。
- `build_page.py --serve` 返回服务地址且不统计记录。独立导出需要 `--cred` 和一个仓库之外的目录；计划与进度导出会把凭据写入其中 —— 永不提交、永不外传。

一条命令跑完所有检查 —— Python 测试、页面测试与 i18n 覆盖 —— 遇到第一个失败即以非零退出：

```sh
python3 tests/gate.py
```

`python3 tests/gate.py --install-hook` 会把它安装为仓库的 pre-commit 钩子；仅当本目录有暂存文件时运行，`git commit --no-verify` 可跳过。各套测试只依赖 Python 标准库与 Node.js 18+：

```sh
python3 -m unittest discover -s tests
node --test tests/*.test.js tests/*.test.cjs
python3 -S skills/timus-app-data/scripts/i18n_lint.py --strict
```

打包内容包含说明、插件清单、路由、Skill 与运行时，以及许可文件：

```sh
zip -r carly-expert.zip LICENSE NOTICE AGENTS.md README.md README.zh-CN.md .codebuddy-plugin agents avatars config runtime skills -x '*.DS_Store' '*/__pycache__/*' '*/timus-cred.js'
```

## 开源协议

本项目采用 **Apache License 2.0**（SPDX：`Apache-2.0`）。许可证全文见 [LICENSE](LICENSE)，版权与署名说明见 [NOTICE](NOTICE)。

- **版权所有** 2027 Wuhan Haici Technology Co., Ltd.（武汉海辞科技有限公司）
- 允许使用、修改与再分发（含商业用途），前提是随附许可证、保留版权与署名声明、标注修改过的文件，并在分发时携带 [NOTICE](NOTICE)。
- 按「现状」提供，不附带任何担保。依据第 3 节授予的专利许可，在你就本作品发起专利诉讼时终止。
- "Carly"、"Timus" 名称、头像与标识**不在**许可范围内（第 6 节）。说明作品来源时可正常提及项目名称。
- 贡献按同一协议接受，详见 [CONTRIBUTING.md](CONTRIBUTING.md)；安全问题请按 [SECURITY.md](SECURITY.md) 上报。
