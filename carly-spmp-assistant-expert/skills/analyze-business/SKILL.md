---
name: analyze-business
description: Business analysis, receipts/payments overview, collection rate, aging, overdue, cash-flow forecast and billing structure.

---

`python3 -S runtime/open.py analysis`, open with the built-in browser (iab) only, reusing the page at the same address.

Read-only over SPMP project Pricing, receivables/payables and actual cash in/out. Amounts are grouped by due date and taken from platform formulas. Actual cash in/out is matched by ledger ID and the same direction, with reversals counted as negative. Unsettled amounts are calculated entry by entry, and overpayment is not offset across entries. Forecasts accumulate 7, 30 and 90 days from today, and overdue items are listed separately. Billing items are layered by horizontal separator lines.
