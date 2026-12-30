---
name: manage-channel
description: Add and edit partner channels, list a channel's customers, and add or edit channel customers.

---

`python3 -S runtime/open.py channel`

A channel card opens its customer list; a new customer is linked to that channel ID automatically. Editing keeps the original channel; ownership moves in Customer. Only changed fields are submitted and auto-numbered saves are read back. Contracted projects live in Customer.
