# Carly

查看页面直接在根目录执行 `python3 -S runtime/open.py <快捷码>`。不搜目录、不预查数据。只列 iab 标签，复用同地址页或新建可见标签打开返回的 URL。iab 不可用时只给链接。未经明确要求不用外部浏览器。

<!-- routes:start -->
- 组织管理 `org` → `manage-organization`
- 成员管理 `member` → `manage-organization-member`
- 渠道管理 `channel` → `manage-channel`
- 项目管理 `project` → `manage-project`
- 客户管理 `customer` → `manage-customer-project`
- 待办管理 `todo` → `manage-todo`
- 需求拆解 `requirement` → `decompose-requirement`
- 项目计划 `plan` → `manage-project-plan`
- 任务管理 `task` → `manage-task-progress`
- 缺陷管理 `defect` → `manage-defect`
- 项目定价 `pricing` → `manage-project-pricing`
- 应收应付 `ar` → `manage-receivable-payable`
- 实收实付 `cash` → `manage-cash-flow`
- 经营分析 `analysis` → `analyze-business`
- 全局配置 `config` → `timus-app-data`
- 经营全景 `overview` → `business-overview`
<!-- routes:end -->

“主数据”默认 org，“看板”默认 todo。签约项目用 customer，导入计划到进度用 task。
组织定位追加 `--unit 名称或ID`，项目定位追加 `--project ID`，新建待办用 `todo --create manual`。明确要求刷新才用 `--refresh` 并重载，保护草稿。

多语约定：回复语言跟随用户消息的语言；界面语言由「配置」页 init.language 控制（zh/en），仅影响页面文案；数据层保持单语，写入的枚举值始终为中文原文。路由描述为中文，任何语言的页面诉求映射到同一快捷码（EN: org / member / channel / project / customer / todo / requirement / plan / task / defect / pricing / ar / cash / analysis / config / overview）。

操作前只读对应 `skills/<技能>/SKILL.md`。查看不授权写入，删除先确认范围，结果未知先核对，禁止自动补写。数据解析用 `timus-app-data`。仅在用户明确要求时用 `send-feishu-message` 发飞书单聊消息，默认发给本人、可指定他人并支持 Markdown；普通回复不推送。
