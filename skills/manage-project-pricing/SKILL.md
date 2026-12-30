---
name: manage-project-pricing
description: Contract pricing and billing items with their sub-items and unit prices.

---

`python3 -S runtime/open.py pricing`

Pick a contracted project and billing item, or enter a new billing item ID and name, then add sub-items and unit prices. Existing rows only allow changing sub-item and unit price. A price change may affect linked ledger entries: verify first. Contracted projects are read-only and deletion is forbidden.
