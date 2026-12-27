# 派待办

只新增；改删走 `apaas_*`。写 `S.待办 + S.负责人 + S.组织单元`（单元填名称），不写估点。顺序固定：先单元，再该单元成员，最后写入。

1. `apaas_page_records` 查 `组织单元`（返回 `S.组织单元ID` / `S.组织单元`，page_size 50）。按名称匹配；未命中就报可用单元、不猜；多条请用户选择；0 条让用户先建并停止。
2. 查该单元成员：查 `组织成员`，`query_fields: S.组织单元ID = <上一步 ID>`，由 `S.成员` 的 `value[0].id` / `name` 组 `{姓名: open_id}`。重名先请用户明确，不将重名成员压成同一键。负责人不在该单元 → 列成员让用户选，不跨单元借；0 成员 → 让用户补成员并停止。
3. 在项目根目录解析，每次只传一个组织的成员：

   ```sh
   printf '%s' '{"unit":"TIMUS","units":["TIMUS"],"members":{"Barry":"on_xxx"},"items":[{"task":"检查字幕","assignee":"Barry"}]}' | \
     python3 skills/timus-app-data/scripts/prep_task.py --input -
   ```

4. 每条 `payload` 作 `fields` 传 `apaas_add_record`，一条一次、并行；`failed` 逐条报用户，exit 2 全失败。
5. 回报记录 ID + 所属单元，不复述原文。
