---
name: manage-customer-project
description: Maintain customer relations and contracted projects, and create several projects in a row for the same customer.（ZH：维护客户关系及签约项目，支持为同一客户连续建项目。）

---

`python3 -S runtime/open.py customer`, open with the built-in browser (iab) only, reusing the page at the same address.

A new customer must select an existing channel; use Channel (渠道管理) for channel maintenance. Customers can be edited, and contracted projects can be added one after another in the customer detail. Channels and delivery units are written as IDs, and auto-numbered saves are read back. Only changed fields are submitted. Neither customers nor projects have a delete entry.
A contracted project has four steps: Basic Information → Pricing Standard → Receivables → Payables. The frontend collects data step by step and submits only once at the last step (it does not write to the database at every step): clicking 「确认签约」 (Confirm signing) creates the project and reads back the unique project ID, writes the pricing standards one by one (the billing item comes from `init.billing_item` in the global config `timus-team.yaml`, currently TJF-400 产品开发-开发服务 (product development - development service); sub-items are required and the unit price must be greater than zero), then matches the pricing ID by pricing sub-item and writes Receivables/Payables (receipt/payment type 应收/应付 (receivable/payable), due date written as DateTime). In steps 3/4 pick the billing sub-item from the dropdown, fill in quantity and due date; rows can be added/deleted and empty steps skipped, and every step has 「上一步」 (Previous step) at the bottom to go back and change what was filled in. A mid-way failure reports which step has been saved; check and complete it on the project Pricing page / Receivables-Payables page; when the result is unknown verify first, and never write automatically.
Only when a single record without a page is explicitly required, or the page is unavailable and authorization has been granted, use `apaas_add_record` and explain why.
