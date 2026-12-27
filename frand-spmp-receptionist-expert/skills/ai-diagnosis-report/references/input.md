# Input JSON

UTF-8, all text is customer-facing. `actions` must contain exactly three items with distinct names, ordered by improvement sequence; `plan` must contain three items; `summary` must contain three entries and hold diagnostic summaries rather than restating customer answers. The example below follows the ten-round flow; the actual content must come from the current interview. `company` is not filled in by the interview: it is injected after the customer submits the contact-information page, and the local `--check` validates the structure with a placeholder name.

```json
{
 "industry": "软件开发与系统集成",
 "management": "瀑布为主，个别项目试敏捷",
 "ai": {"touch": "需求录入、周报汇总", "compare": "周报从半天压到十分钟，靠印象，没有系统对比"},
 "managers": 20,
 "cost": 30000,
 "margin": 20,
 "budget": 20,
 "expectRoi": 3,
 "reliability": {"describe": 0.6, "owner": 0.5, "proof": 0.4},
 "summary": [
  "管理方式停在瀑布为主、个别项目试敏捷，两套流程并存，流程本身没人专职维护。",
  "AI 只在需求录入和周报两个点上被个人使用，结果仍靠人汇总，拆解与排期还是人做。",
  "建议先把记录口径统一，再把需求与周报两个环节嵌进流程，最后才谈多环节串联。"
 ],
 "business": {"mix": [{"name": "软件开发", "share": 100}]},
 "priority": {"concern": "项目越做越累，AI 试了不少但说不清值不值", "advice": "先把记录口径统一，再把一个环节嵌进流程", "reason": "记录口径不统一，AI 的输入和结果都没法定人核对"},
 "diagnosis": {
  "q6": {"level": 2, "evidence": "瀑布为主，个别项目试敏捷，两套流程同时跑，没有专职流程负责人。", "headline": "两套流程并存，谁维护说不清"},
  "q7": {"level": 1, "evidence": "AI 只在个人手里写文档、查资料，拆解与排期仍是人做，流程没有变化。", "headline": "AI 停在个人单点"},
  "q8": {"level": 2, "evidence": "有多维表格在记，但字段与责任人不统一，改动靠问人对。", "headline": "有表但没有统一口径"},
  "q9": {"level": 3, "evidence": "结案后一周内财务能按实际成本算出单项目毛利，变更未计入。", "headline": "能算毛利，变更没进口径"},
  "q10": {"level": 2, "evidence": "问题有记录，但从发现到关闭的路径不固定，复发的没人统计。", "headline": "问题在记，闭环不稳"}
 },
 "actions": [
  {"name": "统一记录口径与人机分工", "flow": "定字段与责任人，写清人拍板、AI 记事的交接点。", "tasks": {"制度梳理": 6, "模板落地": 4}},
  {"name": "把需求与周报嵌进流程", "flow": "需求从唯一入口进，周报由智能体汇总，人只确认。", "tasks": {"流程定制": 5, "培训陪跑": 3}},
  {"name": "质量闭环与前后对比", "flow": "缺陷关闭周期与重复问题数进同一张看板。", "tasks": {"看板配置": 5, "系统对接": 5}}
 ],
 "plan": [
  {"phase": "0–2 周", "action": "拿两个项目统一字段与责任人，改动留痕", "owner": "一号位指定的项目总监", "leading": "字段完整率 ≥ 80%", "stop": "两周后仍各人各表即暂停"},
  {"phase": "3–6 周", "action": "需求入口与周报嵌进流程，AI 出结果人直接用", "owner": "项目经理 + 产品经理", "leading": "两个环节有人核对且有记录", "stop": "AI 出错无人核即停"},
  {"phase": "7–12 周", "action": "缺陷关闭周期与重复问题数上看板，做一次前后对比", "owner": "项目总监 + 质量负责人", "leading": "至少一个数字有前后对比", "stop": "对比取不到数不升级"}
 ],
 "decisions": ["是否先拿两个项目统一记录口径", "由谁出任项目总监并授权", "是否按首年投入确认范围与报价"],
 "gaps": ["流程责任人未定", "无系统化的 AI 触点", "无关闭验收人"]
}
```

Keep only the fields the report actually uses: `industry` (round 1 in the customer's own words, decides the target-state industry template), `management` (the customer's own words for the management approach, one line), `ai` (`touch` the steps already handed to AI, `compare` the before/after in their own words, both optional), `managers` (number of project managers running projects, positive integer), `cost` (fully loaded monthly cost per manager, CNY), `margin` (actual gross margin confirmed by finance, %, used only for the current state and business measurement and never in the value formula), `margin_quote` (quoted gross margin, optional; a difference of more than 5 points from `margin` makes rendering fail, so verify and pick one of the two), `budget` (the budget from the qualification check, ten-thousand CNY, used only for the two-week pilot coverage check), `expectRoi` (expected ROI from round 9, multiple, 0.5–20), `reliability` (the three realization-coefficient items: `describe` specificity, `owner` clarity of owners, `proof` verifiability of the first item, each 0–1), `summary` (three diagnostic summaries, not restating customer answers), `priority` (`concern`/`advice`/`reason`, two lines on the cover), `diagnosis` (q6–q10: `level`, `evidence`, `headline`; the after-use effect comes from `questions[].effect` in `data/scoring.json`), `actions` (three items, each with `name`, `flow`, `tasks`; the keys of `tasks` come from `data/customization.json` and are used only for internal validation and investment scope, never displayed), `plan` (three items for 90 days, required: `phase`/`action`/`owner`/`leading`/`stop`), `decisions` (1–5 items), `gaps` (array).

The `level` of q6 and q7 also decides the position on the two ladders on the cover and in the path, so no separate position field is written; `company` is not written and is injected after submission on the contact page. Change and training costs inside the cost floor are not written in the input; they are estimated automatically from the person-days of the first improvement + training person-days. `business.mix` is only used as a fallback match for the industry template and is no longer restated in the report. Never write credentials or the full raw interview. Target-state scenarios and ladders come only from `data/scoring.json` and are never generated from the interview.
