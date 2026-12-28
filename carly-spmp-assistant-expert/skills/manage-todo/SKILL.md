---
name: manage-todo
description: Todo board — view todos, create and batch-create manually, dispatch work from a conversation, adjust owners and statuses.

---

`python3 -S runtime/open.py todo` (`--create manual` opens the creation page)

A todo needs only its text: owner from the row, organization from the filter, Pending by default. Pick an organization unit first — the per-owner "+" exists only with a unit selected — then one of its members, never across units. Drafts are kept; batch pastes are proofread line by line.

Direct dispatch from a conversation follows the [dispatch rules](references/todo-creation-rules.md). Never submit a draft twice; change titles through `apaas_*`; deletion takes a second confirmation; never write again after a failure.
