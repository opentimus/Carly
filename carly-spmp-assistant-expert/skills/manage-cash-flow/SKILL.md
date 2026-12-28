---
name: manage-cash-flow
description: Payment management — actual cash in/out, receipt and payment registration, batch entry, reconciliation, reversal and claim.

---

`python3 -S runtime/open.py cash`

Only registers receipts/payments in SPMP; never moves money. Matching is by ledger ID and direction. New entries are positive; a reversal adds a negative entry referencing the original and keeps it. A claim is picked by the user from same-direction records and only changes the ledger ID. Receivables/payables can be added from pricing. Deletion is forbidden.
