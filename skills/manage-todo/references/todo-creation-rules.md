# Dispatching todos

Add only; edits and deletions go through `apaas_*`. Write `sys.todo.task` + `sys.todo.assignee` + `sys.todo.unit` (fill the unit with its name) and do not write an estimate. The order is fixed: unit first, then the members of that unit, then the write.

1. `apaas_page_records` queries the organization unit table `sys.org` (returning `sys.org.unit_id` / `sys.org.unit`, page_size 50). Match by name; on a miss report the available units instead of guessing; for several matches ask the user to choose; on 0 results ask the user to create one first and stop.
2. Query the members of that unit: query the member table `sys.member` with `query_fields: sys.member.unit_id = <ID from the previous step>`, and build `{name: open_id}` from `sys.member.member`'s `value[0].id` / `name`. Ask the user to disambiguate duplicate names first, and never collapse duplicate names into one key. If the owner is not in that unit → list the members and let the user choose, never borrow across units; 0 members → ask the user to add members and stop.
3. Resolve in the project root, passing the members of only one organization at a time:

   ```sh
   printf '%s' '{"unit":"TIMUS","units":["TIMUS"],"members":{"Barry":"on_xxx"},"items":[{"task":"Check subtitles","assignee":"Barry"}]}' | \
     python3 skills/timus-app-data/scripts/prep_task.py --input -
   ```

4. Pass each `payload` as `fields` to `apaas_add_record`, one call per record, in parallel; report `failed` items to the user one by one, and exit 2 means every item failed.
5. Report back the record ID + owning unit, without restating the original text.
