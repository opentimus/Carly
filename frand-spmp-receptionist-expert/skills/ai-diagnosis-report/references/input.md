# Input JSON

UTF-8, all text is customer-facing. `actions` must contain exactly three items with distinct names, ordered by improvement sequence; `plan` must contain three items; `summary` must contain three entries and hold diagnostic summaries rather than restating customer answers. The example below follows the ten-round flow; the actual content must come from the current interview. `company` is not filled in by the interview: it is injected after the customer submits the contact-information page, and the local `--check` validates the structure with a placeholder name.

```json
{
 "industry": "Software development and system integration",
 "management": "Mostly waterfall, a few projects try agile",
 "ai": {"touch": "Requirement entry, weekly report summary", "compare": "Weekly reports went from half a day to ten minutes, based on impressions with no systematic comparison"},
 "managers": 20,
 "cost": 30000,
 "margin": 20,
 "budget": 20,
 "expectRoi": 3,
 "reliability": {"describe": 0.6, "owner": 0.5, "proof": 0.4},
 "summary": [
  "The management approach stays mostly waterfall with a few agile projects; two processes coexist and nobody maintains the process full time.",
  "AI is used by individuals only for requirement entry and weekly reports; results are still summarized by hand, and breakdown and scheduling are still manual.",
  "Recommend unifying the recording standard first, then embedding requirements and weekly reports into the process, and only then discussing multi-step integration."
 ],
 "business": {"mix": [{"name": "Software development", "share": 100}]},
 "priority": {"concern": "Projects get harder as they grow; AI has been tried a lot but it is unclear whether it pays off", "advice": "Unify the recording standard first, then embed one step into the process", "reason": "Recording standards are inconsistent, so nobody can verify AI inputs and results"},
 "diagnosis": {
  "q6": {"level": 2, "evidence": "Mostly waterfall with a few agile projects; two processes run in parallel and there is no dedicated process owner.", "headline": "Two processes coexist and nobody is clearly responsible for maintaining them"},
  "q7": {"level": 1, "evidence": "AI only writes documents and looks up information in individuals' hands; breakdown and scheduling are still manual and the process has not changed.", "headline": "AI stuck at individual single points"},
  "q8": {"level": 2, "evidence": "A multi-dimensional table records work, but fields and owners are inconsistent and changes rely on asking people.", "headline": "Tables exist but without a unified standard"},
  "q9": {"level": 3, "evidence": "Within a week after closing, finance can calculate single-project gross margin at actual cost, but changes are not included.", "headline": "Gross margin can be calculated, changes are out of the standard"},
  "q10": {"level": 2, "evidence": "Issues are recorded, but the path from discovery to closure is not fixed and recurrences are not counted.", "headline": "Issues are recorded but the loop is unstable"}
 },
 "actions": [
  {"name": "Unify recording standards and human-AI division of labor", "flow": "Define fields and owners, and make clear the handover point where humans decide and AI records.", "tasks": {"Policy review": 6, "Template rollout": 4}},
  {"name": "Embed requirements and weekly reports into the process", "flow": "Requirements enter through a single entry point; weekly reports are summarized by the agent and humans only confirm.", "tasks": {"Process customization": 5, "Training and coaching": 3}},
  {"name": "Quality loop and before/after comparison", "flow": "Defect closure cycle and recurring issue count go onto the same dashboard.", "tasks": {"Dashboard setup": 5, "System integration": 5}}
 ],
 "plan": [
  {"phase": "Weeks 0–2", "action": "Pick two projects to unify fields and owners, leaving an audit trail for changes", "owner": "Project director appointed by the top leader", "leading": "Field completeness ≥ 80%", "stop": "Pause if everyone is still on their own table after two weeks"},
  {"phase": "Weeks 3–6", "action": "Embed requirements entry and weekly reports into the process so AI output is used directly", "owner": "Project manager + product manager", "leading": "Both steps are checked by someone and recorded", "stop": "Stop if AI makes errors that nobody checks"},
  {"phase": "Weeks 7–12", "action": "Put defect closure cycle and recurring issue counts on the dashboard and run one before/after comparison", "owner": "Project director + quality lead", "leading": "At least one metric has a before/after comparison", "stop": "Do not scale up if the comparison cannot get numbers"}
 ],
 "decisions": ["Whether to unify recording standards on two projects first", "Who will serve as project director with authority", "Whether to confirm scope and quote based on first-year investment"],
 "gaps": ["Process owner not assigned", "No systematic AI touchpoints", "No closing acceptance owner"]
}
```

Keep only the fields the report actually uses: `industry` (round 1 in the customer's own words, decides the target-state industry template), `management` (the customer's own words for the management approach, one line), `ai` (`touch` the steps already handed to AI, `compare` the before/after in their own words, both optional), `managers` (number of project managers running projects, positive integer), `cost` (fully loaded monthly cost per manager, CNY), `margin` (actual gross margin confirmed by finance, %, used only for the current state and business measurement and never in the value formula), `margin_quote` (quoted gross margin, optional; a difference of more than 5 points from `margin` makes rendering fail, so verify and pick one of the two), `budget` (the budget from the qualification check, ten-thousand CNY, used only for the two-week pilot coverage check), `expectRoi` (expected ROI from round 9, multiple, 0.5–20), `reliability` (the three realization-coefficient items: `describe` specificity, `owner` clarity of owners, `proof` verifiability of the first item, each 0–1), `summary` (three diagnostic summaries, not restating customer answers), `priority` (`concern`/`advice`/`reason`, two lines on the cover), `diagnosis` (q6–q10: `level`, `evidence`, `headline`; the after-use effect comes from `questions[].effect` in `data/scoring.json`), `actions` (three items, each with `name`, `flow`, `tasks`; the keys of `tasks` come from `data/customization.json` and are used only for internal validation and investment scope, never displayed), `plan` (three items for 90 days, required: `phase`/`action`/`owner`/`leading`/`stop`), `decisions` (1–5 items), `gaps` (array).

The `level` of q6 and q7 also decides the position on the two ladders on the cover and in the path, so no separate position field is written; `company` is not written and is injected after submission on the contact page. Change and training costs inside the cost floor are not written in the input; they are estimated automatically from the person-days of the first improvement + training person-days. `business.mix` is only used as a fallback match for the industry template and is no longer restated in the report. Never write credentials or the full raw interview. Target-state scenarios and ladders come only from `data/scoring.json` and are never generated from the interview.
