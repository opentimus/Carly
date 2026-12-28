---
name: analyze-business
description: Business analysis — receipts/payments overview, collection rate, aging, overdue, cash-flow forecast and billing structure.

---

`python3 -S runtime/open.py analysis`

Read-only over pricing, receivables/payables and actual cash in/out. Amounts come from platform formulas and are grouped by due date; cash entries match by ledger ID and direction, reversals count as negative; unsettled amounts are computed per entry and overpayment is not offset across entries. Forecasts accumulate 7, 30 and 90 days; overdue items are listed apart.
