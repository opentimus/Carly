---
name: send-chatbot-notification
description: Carly 的会话通知通道（chatbot）。用户明确要求推送给本人，或已授权任务达到约定通知条件时使用。（EN：send chatbot notification when asked or authorized）

---

# 会话通知

普通聊天、创建待办和维护成员本身不触发推送。仅发送用户授权的内容，不支持指定他人、群聊或收消息。

在 Carly 项目根目录执行 `node skills/send-chatbot-notification/scripts/send_notification.js`，通过标准输入传入 JSON 对象，只允许一个非空字符串字段 `message`。使用 JSON 编码处理引号与换行，避免将正文拼接到 shell 命令。凭据和接收人由脚本读取，不向用户索取或回显。

通道与平台来自通知配置：`TIMUS_NOTIFY_AGENT`（会话通道，取配置页 metadata 的 `chatbot`，默认 `OTER`）与 `TIMUS_NOTIFY_PLATFORM`（默认 `FEISHU`）。

- `ok: true` 表示服务已接受推送。需要排查时使用返回的 `messageId` 或 `traceId`。
- `notification_unconfirmed` 表示结果未知，先让用户核对该会话通道。禁止自动重发或切换通道补发。
- 其他错误报告错误码和可用的 `traceId`，不要自动重试。
- 仅检查本机配置时在脚本名后追加 `--check`，不发消息、不联网。
