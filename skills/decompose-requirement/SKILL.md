---
name: decompose-requirement
description: Break customer requirements into business domains, professional subcontracts, system modules, module structures and step items.

---

`python3 -S runtime/open.py requirement`

SPMP only. Five columns: Business Domain → Professional Subcontract → System Module → Module Structure → Step Item. Each level stores its parent's ID (`S.<subcontract ID>` for system modules); the step item role is inherited read-only from the subcontract; a drag inside one column only reorders.

Deleting a requirement or breakdown record also deletes its step items and child records: confirm the scope, delete from the lowest level upward, stop on the first failure.
