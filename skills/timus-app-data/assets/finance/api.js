// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
function textOf(value) {
  if (value == null) return "";
  if (Array.isArray(value)) return value.map(textOf).join("");
  if (typeof value === "object") return textOf(value.value ?? value.text ?? value.name ?? value.id);
  return String(value);
}

function mapOf(row) {
  const map = {};
  for (const field of row.payloadFieldList || []) map[field.name] = field.value;
  return map;
}

const PAGE_PATH = "/internal/lowcode/normal/app/table/record/page";

async function api(path, table, extra) {
  const body = {...extra, appName: table.app_name, tableName: table.table_name};
  if(body.appName!=="SPMP" || !body.tableName) throw new Error("Finance pages are limited to SPMP");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT);
  let res, data;
  try {
    res = await fetch("./api" + path, {
      method: "POST", signal: ctrl.signal, body: JSON.stringify(body),
      headers: {"Content-Type": "application/json", Accept: "application/json"}
    });
    data = await res.json();
  } catch (e) {
    const msg = e.name === "AbortError" ? "Request timed out" :
      res ? "Invalid gateway response (HTTP " + res.status + ")" : e.message;
    throw Object.assign(new Error(path.startsWith(PAGE_PATH) ? msg : "Write result unknown — refresh to verify"), {network: true});
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok || data?.errorCode || data?.success===false || !data) {
    const msg = data?.errorMessage || data?.errorCode || "HTTP " + res.status;
    const network = res.status >= 500 || !data;
    throw Object.assign(new Error(network && !path.startsWith(PAGE_PATH) ? "Write result unknown — refresh to verify" : msg), {network});
  }
  return data.data || data;
}

async function readRows(table) {
  const record = {payloadFieldList:Object.values(table.fields).map(name => ({name}))};
  const rows = [], seen = new Set();
  let cursor = "", total = 0;
  for(let page=1; page<=200; page++){
    const extra = cursor ? "&pageToken="+encodeURIComponent(cursor) : "";
    const data = await api(PAGE_PATH+"?pageNum="+page+"&pageSize=100"+extra, table, {record});
    if(!Array.isArray(data.rows)) throw new Error(table.table_name+" missing data rows");
    rows.push(...data.rows);
    total = Number(data.total || total);
    if(total && rows.length>=total) return rows;
    cursor = data.pageToken || "";
    if(!cursor && !total) return rows;
    if(!data.rows.length || (cursor && seen.has(cursor))) break;
    if(cursor) seen.add(cursor);
  }
  throw new Error(table.table_name+" pagination is incomplete — refresh to verify");
}

// Category path is display-only. Transactions link by pricing ID, not by billing item ID shared by multiple sub-items.
async function priceCatalog() {
  const rows = await readRows(D.prices);
  const nodes = new Map(), bills = new Map(), prices = new Map(), counts = new Map();
  const lines = [];
  for(const row of rows){
    const map = mapOf(row), value = key => textOf(map[D.prices.fields[key]]).trim();
    const pid = value("id"), cid = value("project"), bill = value("item");
    const parts = bill.split("-").map(s=>s.trim()).filter(Boolean);
    if(!parts.length) parts.push("Uncategorized");
    let code = "";
    for(const name of parts){
      const key = JSON.stringify([code,name]);
      if(!nodes.has(key)){
        const next = (counts.get(code)||0)+1;
        counts.set(code,next);
        const id = (code?code+"-":"")+String(next).padStart(2,"0");
        nodes.set(key,{id,code:id,name});
      }
      code = nodes.get(key).code;
    }
    const subject = parts.at(-1);
    const bid = D.view==="pricing" ? value("item_id") : pid;
    if(bid && !bills.has(bid)) bills.set(bid,{id:bid,fid:bid,code,name:bill,subject});
    const line = {id:row.id,pid,cid,bid,code,bill,subject,unit:value("unit"),
                  price:value("price")==="" ? NaN : Number(value("price"))};
    lines.push(line);
    if(!pid) continue;
    if(prices.has(pid)) throw new Error("Duplicate pricing IDs — check the pricing standard first");
    prices.set(pid,line);
  }
  return {lines,prices,subjects:[...nodes.values()],bills};
}

function ledgerFields(pricing,kind,qty,deadline){
  if(!pricing || !["应收","应付"].includes(kind) || !Number.isFinite(qty) || qty<=0 || !deadline)
    throw new Error("Check pricing ID, flow direction, quantity and due date");
  const f=D.ledger.fields;
  return [{name:f.pricing,value:[{text:pricing,type:"text"}]}, {name:f.kind,value:kind},
    {name:f.qty,value:qty}, {name:f.deadline,value:deadline}];
}
