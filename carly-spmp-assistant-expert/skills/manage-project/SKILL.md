---
name: manage-project
description: Manage contracted projects, create projects linked to a customer and a delivery unit, edit projects and maintain project pricing standard details.（ZH：管理签约项目，创建关联客户和交付单元的项目，编辑项目并维护项目定价标准明细。）

---

`python3 -S runtime/open.py project`, open with the built-in browser (iab) only, reusing the page at the same address.

The top right of the project list signs a new project, which requires a customer, a delivery unit, a project name and a status. It is saved to the 「签约项目」 (Contracted project) table and the auto-generated project ID is read back. A project card can edit the project; clicking a card opens the detail to maintain pricing standard details.

New pricing details always write the billing item from `init.billing_item` in the global config `timus-team.yaml` (currently `TJF-400` 产品开发-开发服务 (product development - development service)) and the current project ID. Several billing sub-items and unit prices can be added at once; billing sub-items must be unique within a project and the unit price must be greater than 0. Existing pricing only allows changing billing sub-items and unit prices, never the billing item or the project it belongs to. Only changed fields are submitted and there is no delete entry. When a save partially fails the unsaved rows are kept; when the write result is unknown, refresh and verify first, and never write automatically.
