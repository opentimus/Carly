---
name: manage-receivable-payable
description: Receivables/payables, receipt and payment progress, due calendar, and batch creation of receivables/payables from project pricing.

---

`python3 -S runtime/open.py ar`, open with the built-in browser (iab) only, reusing the page at the same address.

Query the monthly calendar and progress by project. Creating a record only writes the SPMP pricing ID, receipt/payment type, quantity and due date. The unit price and project are linked by the platform and the amount comes from a formula. When a batch is interrupted, verify the successful items and the pending items first. Deletion is forbidden.
