---
name: manage-organization-member
description: Organization members — list, add (single or batch), edit role and type, transfer between organizations and remove relations.

---

`python3 -S runtime/open.py member` opens member management inside organization management (`--unit <name or ID>` opens that organization directly)

One person may sit in several organizations but not twice in one. Only role and type are editable. Batch adding shares one role and type and stops on the first failure — verify the successful items. A transfer keeps the member ID; removing deletes only that organization relation; replace or clear an owner before transferring it away or removing it. People outside the roster need a verified identity, then an entry in the semantic pack.
