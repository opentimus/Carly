# One-time page: submission, write-back and report

After the ten rounds, start the local gateway with the same complete input JSON (run in the project root, pass the JSON on standard input):

```sh
python3 skills/ai-diagnosis-report/scripts/serve_gateway.py < input.json
```

The command prints `http://127.0.0.1:<port>/` and keeps running; send that URL to the customer and do not generate an HTML file in `outputs/`. The gateway only listens on 127.0.0.1, and the page initially contains only the contact form (company name + contact details), with no report content; on submission `POST /submit` is forwarded to the low-code table configured in `data/crm.json`: the company name is written to `S.客户` (S.Customer) and the contact details to `contactField`. After a successful upload the server re-renders the report with the company name the customer entered and returns it with the response, switching the same page to the report view; on failure it shows the HTTP status and the original error and never falls back to a placeholder report. The report view has an “Export” (导出) button at the top right; clicking it downloads a single-file HTML on the customer's machine.

**No report before submission**: the report HTML can only come from the `report` field of a successful `/submit` response, and the page no longer embeds any version of the report. So between finishing the ten rounds and the submission you must not run `generate_report.py` to produce HTML, and must not screenshot or dictate scores, tiers, ROI or net benefit; `generate_report.py` keeps only `--check` for structural validation. Wait until the customer says the submission is done, then take the next step; when the customer clearly does not want to submit, follow the conversation agreement and do not block.

`data/crm.json` contains credentials, is stored locally only and is already gitignored—never send it to the customer or commit it to the repository; the gateway only reads it and injects `Authorization`, and neither the page nor the exported HTML contains credentials. Fields: `url`, `appName`, `tableName`, `channel` (channel ID), `contactField` (the field name holding the contact details, currently `S.联系人` (S.Contact), which must match the low-code table or the value is silently dropped), `token` (without the `Bearer ` prefix). When the file or a field is missing, stop with an error—do not switch to another channel and do not invent a company name or contact details for the customer.
