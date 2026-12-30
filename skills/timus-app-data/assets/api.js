// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
let apiBase = LOCAL_PAGE ? "./api" : CRED?.relay || CRED?.apiBase;

/* In non-local mode (static export page connecting directly to gateway), injected mapping translates sys.* system keys to platform Chinese names, and responses back. */
const SOURCES = (typeof window !== "undefined" && window.__TIMUS_SOURCES__) || null;
const SOURCE_REV_FIELD = {};
if(SOURCES){
  for(const [key, src] of Object.entries(SOURCES)){
    const parts = String(key).split(".");
    if(parts.length === 3){
      const tableKey = parts[0] + "." + parts[1];
      (SOURCE_REV_FIELD[tableKey] = SOURCE_REV_FIELD[tableKey] || {})[src] = key;
    }
  }
}
function encodePlatform(name){ return SOURCES && SOURCES[name] ? SOURCES[name] : name; }
function encodeBody(text){
  if(!SOURCES || LOCAL_PAGE) return text;
  let body;
  try{ body = JSON.parse(text); }catch(_){ return text; }
  if(!body || typeof body !== "object") return text;
  if(typeof body.tableName === "string" && SOURCES[body.tableName]) body.tableName = SOURCES[body.tableName];
  const rec = body.record;
  if(rec && typeof rec === "object"){
    for(const sec of ["payloadFieldList", "queryFieldList"]){
      if(Array.isArray(rec[sec])){
        rec[sec] = rec[sec].map(item => item && typeof item === "object" && typeof item.name === "string"
          ? Object.assign({}, item, {name: encodePlatform(item.name)}) : item);
      }
    }
  }
  return JSON.stringify(body);
}
function decodeBody(data, tableKey){
  if(!SOURCES || LOCAL_PAGE || !data || !tableKey) return data;
  const rev = SOURCE_REV_FIELD[tableKey];
  if(!rev) return data;
  const fix = rows => {
    if(!Array.isArray(rows)) return;
    for(const row of rows){
      if(row && Array.isArray(row.payloadFieldList)){
        row.payloadFieldList = row.payloadFieldList.map(f => f && rev[f.name] ? Object.assign({}, f, {name: rev[f.name]}) : f);
      }
    }
  };
  fix(data.rows);
  if(data.data) fix(data.data.rows);
  return data;
}

async function apiPost(path, payload){
  const headers = {"Content-Type": "application/json", "Accept": "application/json"};
  if(!LOCAL_PAGE) headers.Authorization = "Bearer " + CRED.token;
  const tableKey = payload && typeof payload.tableName === "string" ? payload.tableName : "";
  const options = {method: "POST", headers, body: encodeBody(JSON.stringify(payload))};
  const base = apiBase;
  const query = path.split("?")[0] === PAGE_PATH;
  let res;
  try{
    res = await fetch(base + path, options);
  }catch(err){
    if(LOCAL_PAGE){
      try{ if(typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof Event !== "undefined") window.dispatchEvent(new Event("timus:local-down")); }catch(_){}
      if(!query) throw new Error("Local service stopped or restarted — reopen with open.py to verify the save.");
      throw new Error("The local page service has stopped. Re-run python3 -S runtime/open.py to reopen the page.");
    }
    // Write may already have taken effect; only queries can retry via another route.
    if(!query) throw new Error("Network interrupted — write result unknown, refresh to verify");
    if(!CRED.relay) throw err;
    const fallback = base === CRED.relay ? CRED.apiBase : CRED.relay;
    res = await fetch(fallback + path, options);
    apiBase = fallback;
  }
  let data;
  try{ data = await res.json(); }
  catch{ throw new Error(query ? "Gateway returned non-JSON (HTTP " + res.status + ")" : "Write result unknown — refresh to verify"); }
  if(!query && res.status === 502) throw new Error("Gateway connection dropped — write result unknown, refresh to verify");
  if(!data || !res.ok || data.errorCode || data.success===false)
    throw new Error(data?.errorMessage || data?.errorCode || data?.message || ("HTTP " + res.status));
  // Tell the revision widget a local write just queued, so the badge reflects it without waiting for a poll.
  if(!query){ try{ window.dispatchEvent(new Event("timus:local-write")); }catch(_){} }
  return decodeBody(data.data || data, tableKey);
}

// Some tables return only total count, some also return cursor. When read is incomplete, do not treat partial results as full.
async function readRows(appName, tableName, names, pageSize=100, queryFieldList, cancelled){
  const record={payloadFieldList:names.filter(Boolean).map(name=>({name})),queryFieldList};
  const rows=[], seen=new Set();
  let token="", total=0;
  for(let page=1;page<=200;page++){
    const cursor=token?"&pageToken="+encodeURIComponent(token):"";
    const data=await apiPost(PAGE_PATH+"?pageNum="+page+"&pageSize="+pageSize+cursor,
                             {appName,tableName,record});
    if(cancelled?.())return [];
    if(!Array.isArray(data.rows))break;
    rows.push(...data.rows);
    total=Number(data.total||total);
    token=data.pageToken||"";
    if(total ? rows.length>=total : !token)return rows;
    if(!data.rows.length || (token&&seen.has(token)))break;
    if(token)seen.add(token);
  }
  throw new Error(tableName+" data did not load fully — refresh to verify");
}
