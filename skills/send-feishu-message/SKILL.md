---
name: send-feishu-message
description: Send a Feishu direct message through lark-cli, to yourself by default or to others by open_id, name or email. Only when the user explicitly asks.
metadata:
  requires:
    bins: ["lark-cli"]
  cliHelp: "lark-cli im +messages-send --help"
---

Send only when the user explicitly asks to "send a Feishu message / notify someone"; replies, page operations and todo writes never trigger it.

## Invocation

From the project root, pass JSON on stdin (never build shell strings):

```sh
printf '%s' '{"message":"**Title**\nBody","to":"","as":"bot","format":"markdown"}' \
  | python3 -S skills/send-feishu-message/scripts/send_feishu_message.py
```

- `message` (required): body in Markdown.
- `to`: empty = yourself; `ou_xxx` = an open_id; anything else = name or email keyword.
- `as`: `bot` (default) or `user`. `format`: `markdown` (default) or `text`. `dry_run`: `true` rehearses only.

`--check` runs a health check (CLI installed, auth, own open_id) and sends nothing.

## Rules

- For another recipient, confirm "recipient + preview" first; report back only the name and `messageId`.
- `recipient_ambiguous` returns candidates: let the user choose, never pick one.
- A rejected bot identity (230002/230013) is retried once as `user` with `fallback: true`; other failures report the code only — no retry, no other recipient.
- Report `auth_not_ready` / `cli_missing` as they are; do not switch channel.
- Never echo credentials, tokens or full API errors; when unsure, let the user verify instead of sending twice.
