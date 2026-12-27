# Frand · Project Management and AI Division of Labor Assessment

This expert does one thing only: **assessment**. After entry it runs ten rounds of conversation, the customer fills in contact details, and a diagnostic report is produced. There is no second mode and no side branch.

The assessment looks at two things: which level the management approach has reached (Waterfall → Agile → coordinated scaling such as SAFe → AI-carried), and which level the AI transformation has reached (single-point trial → team-wide standardization → embedded in one step → several steps chained → end-to-end control), plus what gap remains between the two. It asks which layer governs this kind of work today and how far AI reaches, not how many times a single project changed or how many days late it ran. It does not promise organization design, performance or incentive schemes.

The [persona](agents/frand-timus-expert.md) only covers the role, the boundaries and the handling of out-of-scope questions; the whole flow lives in [SKILL.md](skills/ai-diagnosis-report/SKILL.md). Keep the internal identifier `frand-timus-expert` and the `avatars/expert.png` path.

## The single path

```
Entry (one-sentence intro + start confirmation + four qualification items, not counted as rounds)
  └─ fail → fixed script terminates, no form, no CRM write
Ten questions (one at a time, progress n/10, one follow-up allowed per question)
  └─ pausing can resume; a summary request gets only a stage summary
Close-out (scoring → build JSON → start gateway)
  └─ customer fills company name and contact details and submits → report on the same page → single-file HTML export
```

**No report before submission.** After the ten rounds only the gateway URL is sent to the customer, without scores, tiers or figures; the report is returned only with a successful submission and is rendered server-side with the company name the customer entered. `generate_report.py` keeps only `--check` for structural validation and produces no HTML.

The wording, order and outputs of the ten questions come only from `interview` in `data/scoring.json`; if a Q&A document disagrees with it, the data is wrong—fix the data, not the document. The scoring keys `q6–q10` and the interview rounds are not the same numbering (`q6` comes from rounds 2 and 4, `q7` from rounds 3 and 8), and that mapping also lives in `interview`—never map it from memory.

## Report

One page, five sections in a fixed order: ① Judgment (one-sentence conclusion + three diagnostic summaries + three numbers: releasable capacity, first-year investment, calculated ROI + the position on the management and AI ladders + gap explanation + what you care about most / what to do first + prerequisite gaps) ② Current state (industry and business in the customer's own words, management approach in their own words, AI touchpoints and before/after, annual payroll pool, gross margin, expected ROI, five dimensions in one table, evidence folded away, no restating of customer answers) ③ Target state (6 main scenarios + 7 more; clicking a scenario plays the dialogue beat by beat, including one failure branch with missing data; lines follow industry templates and are validated against banned words) ④ Path (two five-level ladders for management approach and AI depth, marking the current level, the entry to the next level and the stop conditions, plus three 90-day lines + three improvements) ⑤ The numbers merged into the cover (releasable capacity, first-year investment, calculated ROI, payback period + comparison with expectations).

The judgment only looks at whether a single question passes its threshold and never composes a total score; the total score is used only to give one tier label and is not a conclusion. When `q7` is below 2 points, “AI still stuck at individual single points” is pinned to the top; when `q6` is below 2 points, “still waterfall scheduling” is pinned to the top; neither is offset by high scores on other questions.

Position scores run opposite to value: **the lower the score, the larger the gap and the higher the releasable capacity; the higher the score, the less can be released**. Releasable capacity = annual payroll pool (headcount × monthly salary × 12) × bandwidth release 40% (`value.bandwidth`) × gap × realization coefficient; the realization coefficient weights how specific the description is, whether owners are clear and whether the first item is verifiable, with a floor of 0.3, and the customer is never required to open a ledger. First-year investment is 4% of the annual payroll pool (`payrollShare` in `pricing.json`) and not below the cost floor, as the programme investment variable covering product, implementation, change and training; the other fields of `pricing.json` are only used for the cost floor and the two-week pilot coverage check—the cost floor is estimated from the standard product annual fee + maintenance + person-days of the first improvement + training, not from the total budget. Calculated ROI = releasable capacity ÷ first-year investment, written exactly as calculated; 3–6× is only an internal reference and never enters the report, and if the first year does not pay back, write “not paid back”. The expected ROI the customer reports in round 9 is for comparison only and never enters the calculation.

The weights (AI depth 35%, management approach 20%, traceability and governance 20%, business measurement 15%, quality loop 10%), the tiers, the thresholds, the two ladders, the weights of bandwidth release and realization coefficient, the first-year investment share and validation reference band, the industry templates and banned words, and the investment and person-day ranges come only from `data/`; the report only shows the order of magnitude of investment and the fee structure, never the FDE day rate. The CRM address, channel and token live in `data/crm.json` (a local file, already gitignored, injected only by the gateway; neither the page nor the exported HTML contains credentials).

## Running and self-checks

The scripts use only the Python 3.9+ standard library:

```sh
python3 skills/ai-diagnosis-report/scripts/generate_report.py --check < tests/auto.json
python3 skills/ai-diagnosis-report/scripts/serve_gateway.py < tests/auto.json
python3 skills/ai-diagnosis-report/scripts/contact_form.py
python3 -m unittest discover -s tests -v
```

`--check` only validates the structure and reports the byte count, producing no HTML; a complete report can only be returned by the website after the customer submits, and is never written to disk. Conversation behaviour is accepted item by item against the single path in [tests/dialogue.md](tests/dialogue.md); the report structure and measurement are in [tests/diagnosis-report.md](tests/diagnosis-report.md); numeric and rendering regressions live in `tests/test_diagnosis.py` and must be re-run after any data change.
