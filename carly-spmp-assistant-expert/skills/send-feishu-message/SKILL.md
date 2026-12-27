---
name: send-feishu-message
description: Send Feishu direct messages to users through lark-cli, to yourself by default or to someone else by open_id, name or email, as rich text by default. Use only when the user explicitly asks to send.（ZH：通过 lark-cli 给飞书用户发单聊消息，默认发给本人，也可按 open_id、姓名或邮箱指定他人，默认富文本。仅当用户明确要求发送时使用。）
metadata:
  requires:
    bins: ["lark-cli"]
  cliHelp: "lark-cli im +messages-send --help"
---

# Send Feishu messages

Use it only when the user explicitly asks to 「发飞书消息／通知某人」 (send a Feishu message / notify someone); ordinary replies, page operations and todo writes never trigger a send.

## Invocation

In the project root, pass the parameters to the script as JSON on standard input (do not build shell strings):

```sh
printf '%s' '{"message":"这条消息用 **Markdown** 写","to":"","as":"bot","format":"markdown"}' \
  | python3 -S skills/send-feishu-message/scripts/send_feishu_message.py
```

Fields:

- `message` (required): the body, written in Markdown; quotes and newlines are escaped by JSON.
- `to` (optional): empty = send to yourself; `ou_xxx` = a specific open_id; any other value = a name or email keyword.
- `as`: `bot` (default, shown as the app bot) or `user` (shown as yourself).
- `format`: `markdown` (default, rich text) or `text`.
- `dry_run`: `true` only rehearses the request and sends nothing.

Health check and rehearsal:

```sh
python3 -S skills/send-feishu-message/scripts/send_feishu_message.py --check
```

## Rules

- When the recipient is not yourself, first confirm 「给谁 + 正文预览」 (recipient + body preview) with the user, and report back only the name and `messageId`.
- When several people share a name the script returns `recipient_ambiguous` with a candidate list: list the candidates and let the user choose; never pick one on your own.
- When the bot identity is rejected (e.g. 230002/230013) the script automatically resends once with `--as user` and sets `fallback: true` in the result; other failures report only the error code, with no automatic retry and no resend to a different recipient.
- `auth_not_ready` / `cli_missing` are reported truthfully as they are; do not switch to another channel.
- Never echo any credential, token or full API error text; when the result is unknown, let the user verify first and do not send twice.
