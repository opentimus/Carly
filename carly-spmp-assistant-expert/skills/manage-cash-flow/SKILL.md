---
name: manage-cash-flow
description: 付款管理、实收实付、收款登记、批量收付、对账、冲正和认领。（EN：actual receipts & payments, batch entries, reconciliation, reversal, claim）

---

`python3 -S runtime/open.py cash`，仅用 iab 打开，复用同地址页。

仅登记 SPMP 收付，不执行银行转账。按记账 ID 和同方向匹配。登记为正，冲正新增负数并备注原收支 ID，保留原记录。认领须由用户选择同方向记录，只改记账 ID。可按定价新增应收应付。禁止删除。
