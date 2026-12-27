---
name: manage-receivable-payable
description: 应收应付、收付进度、到期日历、按项目定价批量创建应收应付。（EN：receivables/payables progress, due calendar, batch create）

---

`python3 -S runtime/open.py ar`，仅用 iab 打开，复用同地址页。

按项目查月历和进度。新增只写 SPMP 定价 ID、收支类型、数量、截止日。单价和项目由平台关联，金额取公式。批量中断先核对成功项和待核实项。禁止删除。
