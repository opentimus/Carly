---
name: manage-organization-member
description: Members page, organization member CRUD, batch adding members, changing member roles and types, moving members between organizations, and viewing the members of a given organization.（ZH：成员管理、组织成员增删改查、批量添加成员、修改成员角色和类型、调整所属组织、查看指定组织成员。）

---

`python3 -S runtime/open.py member`, open with the built-in browser (iab) only, reusing the page at the same address.

`--unit <name or ID>` can be appended; the Members page no longer offers an organization filter dropdown, and entering with `?unit=` shows only that organization's members while otherwise showing all members. The roster comes from the semantic pack, owners and existing members; people outside the roster must have their identity verified and then be added to the semantic pack.
Clicking 「编辑」 (Edit) in the member list switches to inline editing: only 「角色」 (Role) and 「类型」 (Type) can be changed (other columns are read-only), then save or cancel; the type label itself cannot be clicked to toggle. The same person can belong to several organizations but cannot be duplicated inside one organization. Batch adding shares one role and type, stops on the first failure and asks to verify the successful items. Transfers keep the member ID. Before transferring away or removing an owner, the owner must be replaced or cleared. Removal only deletes the current organization relation.
