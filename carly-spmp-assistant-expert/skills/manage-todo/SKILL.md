---
name: manage-todo
description: View and manage todos, create single or batch todos manually, dispatch work from a conversation, and adjust owners and statuses.（ZH：查看和管理待办、手动单条或批量创建、按对话派活、调整负责人及状态。）

---

`python3 -S runtime/open.py todo`, open with the built-in browser (iab) only, reusing the page at the same address.

Manual creation appends `--create manual`. The board list offers no top create button: first choose a specific organization unit in the organization filter at the top right, and only then does a small 「+」 icon appear to the right of the owner row; clicking it opens a popover below the button where entering just the todo text creates the todo (owner taken from that row, organization from the current filter, 待处理 (Pending) by default), and cancel or clicking outside closes it; when no organization is selected (all organization units) the 「+」 icon is not shown. Drafts are kept. Choose the organization first, then a member of that organization; when unspecified, reuse an explicit choice or ask. Batch pastes are proofread line by line.
Only when directly dispatching work is explicitly requested, write according to the [dispatch rules](references/todo-creation-rules.md). Never submit a draft twice. Change the title through `apaas_*`, deletion needs a second confirmation, and never write again after a failure.
