# Carly 卡利

在项目根目录用 Python 3.9+ 启动。页面命令只返回本机 URL，使用 Codex 内置浏览器打开，优先复用已有页面。

```sh
python3 -S runtime/open.py --list
python3 -S runtime/open.py 打开任务管理
python3 -S runtime/open.py task --project TPJ-053
```

## 页面

快捷码和技能见 [AGENTS.md](AGENTS.md)。`open_page.py` 和旧参数仍可用，`master` 指向组织管理。

| 快捷码 | 操作边界 |
| --- | --- |
| org、member | `--unit 组织ID或名称` 定位。两页分别维护组织和成员关系。非空组织不可删。 |
| project | 管理与维护签约项目及定价标准明细。 |
| channel | 维护渠道及其客户。 |
| customer | 新增客户须关联渠道，维护客户和签约项目，项目列表仅提供编辑操作。 |
| requirement | 只操作 SPMP 的需求与拆解记录，签约项目只读。级联删除前确认范围。 |
| plan | `--input 文件或-` 导入 CSV、TSV、Markdown 或 JSON。点击保存才写入 SPMP，成功后才更新对应 DEV 特性。 |
| task | 编辑即时保存。默认选任务最多的项目，`--no-prefetch` 按需读取任务。 |
| todo、defect | `todo --create manual` 打开待办创建页。缺陷先看项目卡片页，点项目进质量管理看板；缺陷关联任务，负责人由平台带出。 |
| pricing、ar、cash、analysis | 按定价 ID 关联单价，按记账 ID 和方向核对收付。财务页面不删除记录，经营分析只读。 |
| config | 可视化管理全局配置 `skills/timus-app-data/references/timus-team.yaml`：元数据与初始化配置。仅本机页面可保存，导出只读。 |
| overview | 只读静态经营全景框架图，纯业务粗颗粒视图，不访问平台数据。 |

页面和凭据由同一工作区的本机服务管理，空闲 60 分钟退出。完整查询按表缓存 5–300 秒（组织与主数据更长，待办与任务进度 5 秒），组织管理、成员管理和财务页面直接读平台。写入时清缓存，结果未知先核对。需要最新数据时在启动命令追加 `--refresh`，确认草稿已保存再重载。

## 维护

- 路由配置在 `config/routes.yaml`。改动后执行 `python3 runtime/router.py --write` 同步快捷表。技能目录与 `SKILL.md` 名称一致，在 `.codebuddy-plugin/plugin.json` 注册。
- 全局配置唯一入口为 `skills/timus-app-data/references/timus-team.yaml`，分为 `metadata` 与 `init`（初始化配置，含默认计费项）。通过 `config` 页面保存后自动重新加载语义包并清缓存。
- 页面使用 `assets/index.html.tpl`、`style.css` 和 `app.js`。更新资源或元数据后重新打开。Python 源码与连接配置变更在下次启动时检测。
- 所有页面在 `runtime/pages.py` 的 `inject_page()` 统一注入左侧「页面导航」：序号取 `config/routes.yaml` 顺序、只列有 `view` 的路由，链接统一走 `/go?route=<快捷码>` 换会话地址；导航默认收起，悬停或点「固定」展开，收起状态存本机 `localStorage`。
- 界面语言由 `init.language` 控制（`zh` 默认 / `en`），在 `config` 页面「初始化配置 → 语言」切换；保存后刷新页面生效，只翻界面文案，业务数据原样展示。
- 中英字典在 `skills/timus-app-data/assets/i18n/zh-en.json`（`text` 为「中文原文 → 英文」，`patterns` 为正则句式）。表名、字段名、枚举名的英文取自语义包 `i18n`/`option_i18n`，字典缺失时回落中文。
- 新增界面文案后运行 `python3 -S skills/timus-app-data/scripts/i18n_lint.py --missing 20` 查看缺失；`--strict` 可在缺失时返回非零。
- `python3 runtime/doctor.py` 检查注册、页面构建、连接配置、缓存和脚本耗时。耗时不含解释器启动和浏览器加载。诊断不查询业务记录。
- `build_page.py --serve` 返回统一服务的 `url`，不预查记录数。独立导出需凭据时显式指定 `--cred`，使用仓库外的独立目录。计划和进度的导出脚本会写同目录凭据，禁止分享或提交。

测试使用 Python 标准库和 Node.js 18+。

```sh
python3 -m unittest discover -s tests
node --test tests/*.test.js tests/*.test.cjs
```

打包时仅包含项目说明、插件清单、路由、技能和运行文件。

```sh
zip -r carly-expert.zip AGENTS.md README.md .codebuddy-plugin agents avatars config runtime skills -x '*.DS_Store' '*/__pycache__/*' '*/timus-cred.js'
```

## 飞书消息

通过 `lark-cli` 以应用机器人身份发飞书单聊消息，技能目录 `skills/send-feishu-message`。默认发给本人（`contact +get-user` 取当前用户 open_id，缓存在 `~/.cache/carly-feishu/self.json`，权限 `600`），也可按 open_id、姓名或邮箱指定他人；正文默认 Markdown 富文本，可改纯文本；暂不支持群聊。

```sh
printf '%s' '{"message":"**标题**\n正文","to":"","as":"bot","format":"markdown"}' \
  | python3 -S skills/send-feishu-message/scripts/send_feishu_message.py
```

`--check` 只做健康检查（CLI 是否安装、auth status、自身 open_id），不发消息。机器人身份被拒（230002／230013）时自动用 `--as user` 重发一次，结果标 `fallback: true`；其他失败只返回错误码，不自动重试。凭据由 `lark-cli` 自行管理，不写入本项目。
