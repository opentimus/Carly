---
name: send-feishu-message
description: 通过 lark-cli 给飞书用户发单聊消息，默认发给本人，也可按 open_id、姓名或邮箱指定他人，默认富文本。仅当用户明确要求发送时使用。
metadata:
  requires:
    bins: ["lark-cli"]
  cliHelp: "lark-cli im +messages-send --help"
---

# 发送飞书消息

只在用户明确要求「发飞书消息／通知某人」时使用；普通回复、页面操作、待办写入都不触发发送。

## 调用

在项目根目录，把参数用 JSON 从标准输入传给脚本（不要拼接 shell 字符串）：

```sh
printf '%s' '{"message":"这条消息用 **Markdown** 写","to":"","as":"bot","format":"markdown"}' \
  | python3 -S skills/send-feishu-message/scripts/send_feishu_message.py
```

字段：

- `message`（必填）：正文，按 Markdown 书写，引号与换行交由 JSON 转义。
- `to`（可空）：留空＝发给本人；`ou_xxx`＝直接指定 open_id；其他值＝姓名或邮箱关键词。
- `as`：`bot`（默认，显示为应用机器人）或 `user`（显示为你本人）。
- `format`：`markdown`（默认，富文本）或 `text`。
- `dry_run`：`true` 只预演请求，不发消息。

体检与预演：

```sh
python3 -S skills/send-feishu-message/scripts/send_feishu_message.py --check
```

## 规则

- 收件人非本人时，发送前先向用户确认「给谁 + 正文预览」，回执只报姓名与 `messageId`。
- 同名多人时脚本返回 `recipient_ambiguous` 与候选列表：列出候选让人选，禁止自行挑一个。
- 机器人身份被拒（如 230002／230013）时脚本会自动用 `--as user` 重发一次，结果里 `fallback: true`；其他失败只报错误码，不自动重试、不换收件人补发。
- `auth_not_ready`／`cli_missing` 直接如实报告，不改用其它通道代发。
- 不回显任何凭证、token 或完整接口错误文本；结果未知时先让用户核对，不重复发送。
