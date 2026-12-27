---
name: decompose-requirement
description: 按客户需求拆解业务领域、专业分包、系统模块、模块结构与工序细项。（EN：decompose requirements into domains, subcontracts, modules, module structures, process items）

---

`python3 -S runtime/open.py requirement`，仅用 iab 打开，复用同地址页。

仅访问 SPMP。项目通过面板右上角 `+` 从签约项目表引入当前浏览器列表，垃圾箱仅从列表移除（前端不展示，不删平台数据）；项目单选，客户需求多选且只过滤工序细项。需求旁加号在当前项目下新增需求。
列顺序为 业务领域 → 专业分包 → 系统模块 → 模块结构 → 工序细项，下级继承上级 ID（系统模块用 `S.分包ID` 存上级 `S.专业ID`）。工序细项的角色只读并取自专业分包，同列拖动仅排序。删除需求和拆解记录会连带删除关联工序细项/下级记录。先确认范围，从下级向上删除，失败即停。
修改 `references/config.yaml` 后用 `python3 skills/decompose-requirement/scripts/build.py --check` 校验。
