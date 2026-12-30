---
name: manage-defect
description: Quality board per project — view defects by owner and status, create defects linked to tasks, update status, edit defects.

---

`python3 -S runtime/open.py defect` (`--project <ID>` preselects a project)

Starts on the contracted project cards with defect statistics; a card opens that project's board, one row per owner and one column per status.

Creating defects: tick tasks on the left, one defect row per task, owner derived from the task; project and status are filled by the platform; severity and description are set per row and submitted once. A card opens a details drawer where every field except the auto-numbered defect ID is editable in place (owner from the member table).

Status cycles To start → In progress → Completed and is written immediately; accepted defects are not counted. Dragging a card changes status only, never the owner; a failed save rolls back.
