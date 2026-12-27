---
name: manage-organization
description: 主数据管理、组织管理、组织单元增删改查，维护负责人、备注，查看组织成员数量。（EN：organization units master data, owners, member counts）

---

`python3 -S runtime/open.py org`，仅用 iab 打开，复用同地址页。

可追加 `--unit 名称或ID`。点击「新建组织」在页面上方展开内联表单（非对话框），填写组织名称（必填且唯一）、负责人（可选）、备注后提交，取消收起；ID 自动生成。组织卡片不显示操作菜单，点击整张卡片进入对应组织的成员页查看与编辑成员；右下角「编辑组织」按钮打开悬浮表单，可修改组织代号（名称）、负责人和备注，编号 TJF-xxx 由平台自动生成不可修改。删除前确认组织且须无成员。“查看成员”跳到对应组织的成员页。
