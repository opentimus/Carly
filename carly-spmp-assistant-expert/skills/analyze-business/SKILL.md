---
name: analyze-business
description: 经营分析、收付总览、回款率、账龄、逾期、收支预测与计费结构。（EN：business analytics, cash overview, collection rate, aging, overdue, forecast）

---

`python3 -S runtime/open.py analysis`，仅用 iab 打开，复用同地址页。

只读 SPMP 定价、应收应付和实收实付。按截止日归集，金额取平台公式。实收实付按记账 ID 和同方向匹配，冲正为负。逐笔算未结，超额不跨笔抵销。预测从今天起累计 7、30、90 天，逾期单列。计费项按横线分层。
