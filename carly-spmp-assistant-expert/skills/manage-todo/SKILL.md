---
name: manage-todo
description: 查看和管理待办、手动单条或批量创建、按对话派活、调整负责人及状态。（EN：todo board, create and assign todos, batch validation）

---

`python3 -S runtime/open.py todo`，仅用 iab 打开，复用同地址页。

手动创建追加 `--create manual`。看板列表不提供顶部创建按钮：先在右上角组织筛选选择具体组织单元，负责人行右侧才会出现小「+」图标，点击后在按钮下方浮层中只输入待办文本即可创建（负责人取该行、组织取当前筛选、默认待处理），取消或点击外部关闭；未选择组织（全部组织单元）时不显示「+」图标。保留草稿。先选组织再选该组织成员，未指定时沿用明确选择或询问。批量粘贴逐行校对。
明确要求直接派活才按[派活规则](references/todo-creation-rules.md)写入。勿重复提交草稿。改标题走 `apaas_*`，删除需二次确认，失败不补写。
