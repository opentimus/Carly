---
name: manage-receivable-payable
description: Receivables and payables — due calendar, collection progress, batch creation from project pricing.

---

`python3 -S runtime/open.py ar`

Progress and due calendar by project, plus batch creation from pricing. A new record writes only the pricing ID, receivable/payable type, quantity and due date; unit price and project come from the platform and the amount from a formula. On an interrupted batch verify the successful and pending items first. Deletion is forbidden.
