// Link by ledger ID. Actual cash in/out without ledger ID or with mismatched direction awaits claim.
function matchCash(records, cashes) {
  const byNo = new Map();
  for (const r of records) {
    r.paid = 0;
    r.cash = [];
    if (r.no && !byNo.has(r.no)) byNo.set(r.no, r);
  }
  for (const c of cashes) {
    const r = byNo.get(c.ledger);
    c.matched = null;
    if (!r || !((r.kind === "应付" && c.kind === "实付") || (r.kind === "应收" && c.kind === "实收"))) continue;
    r.paid += c.amount;
    r.cash.push(c);
    c.matched = r;
  }
  return byNo;
}

// Three ledger views share the same parse pass and same matching rules.
async function loadAccounts(){
  const [catalog, ledger, cash] = await Promise.all([priceCatalog(),readRows(D.ledger),readRows(D.cash)]);
  const records = ledger.map(row=>{
    const map=mapOf(row), value=key=>textOf(map[D.ledger.fields[key]]).trim();
    const amount=value("amount"), kind=value("kind"), bid=value("pricing");
    if(!["应收","应付"].includes(kind)) throw new Error("收支类型缺失或无效，请先核对应收应付");
    if(!amount || !Number.isFinite(Number(amount))) throw new Error("金额公式暂未返回有效数值，请刷新核对");
    const line=catalog.prices.get(bid);
    return {id:row.id, no:value("id"), bid, kind, amount:Number(amount),
      cid:value("contract")||line?.cid||"", bill:value("item")||line?.bill||"",
      code:line?.code||"", subject:line?.subject||"", item:line?.unit||"",
      price:Number(value("price"))||0, qty:Number(value("qty"))||0,
      deadline:value("deadline").slice(0,10)};
  });
  const payments = cash.map(row=>{
    const map=mapOf(row), value=key=>textOf(map[D.cash.fields[key]]).trim();
    return {id:row.id, no:value("id"), ledger:value("ledger"), kind:value("kind"),
            amount:Number(value("amount"))||0, note:value("note")};
  });
  matchCash(records,payments);
  return {catalog,records,payments};
}
