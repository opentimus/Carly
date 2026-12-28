---
name: manage-organization
description: Master data — organization units, their owners and remarks, member counts, new/edit/delete of a unit.

---

`python3 -S runtime/open.py org` (`--unit <name or ID>` scopes one unit)

Name is required and unique, owner and remark are optional, the ID and the TJF-xxx number are platform-generated. A unit card opens its members inline on the same page (add, edit role/type, remove); code (name), owner and remark stay editable.

Deleting needs confirmation and an empty organization; owner relations are maintained in Member.
