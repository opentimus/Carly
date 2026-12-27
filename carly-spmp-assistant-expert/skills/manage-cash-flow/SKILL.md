---
name: manage-cash-flow
description: Payment management, actual cash in/out, receipt registration, batch receipts/payments, reconciliation, reversal and claim.（ZH：付款管理、实收实付、收款登记、批量收付、对账、冲正和认领。）

---

`python3 -S runtime/open.py cash`, open with the built-in browser (iab) only, reusing the page at the same address.

Only registers receipts/payments in SPMP; never executes bank transfers. Matching is by ledger ID and the same direction. Registrations are positive; a reversal adds a new negative entry that notes the original cash-in/out ID and keeps the original record. A claim must be chosen by the user from same-direction records and only changes the ledger ID. Receivables/payables can be added from pricing. Deletion is forbidden.
