let apiBase = LOCAL_PAGE ? "./api" : CRED?.relay || CRED?.apiBase;

/* 非本机模式（静态导出页直连网关）时，用注入的映射把 sys.* 系统键翻译成平台中文名，响应再翻回。 */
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
    // 写入可能已经生效，只有查询可以换路重试。
    if(!query) throw new Error("网络中断，写入结果未知，请刷新核对");
    if(LOCAL_PAGE) throw new Error("本机页面服务已退出，请重新运行 python3 -S runtime/open.py 打开页面");
    if(!CRED.relay) throw err;
    const fallback = base === CRED.relay ? CRED.apiBase : CRED.relay;
    res = await fetch(fallback + path, options);
    apiBase = fallback;
  }
  let data;
  try{ data = await res.json(); }
  catch{ throw new Error(query ? "网关返回非 JSON（HTTP " + res.status + "）" : "写入结果未知，请刷新核对"); }
  if(!query && res.status === 502) throw new Error("网关连接中断，写入结果未知，请刷新核对");
  if(!data || !res.ok || data.errorCode || data.success===false)
    throw new Error(data?.errorMessage || data?.errorCode || data?.message || ("HTTP " + res.status));
  return decodeBody(data.data || data, tableKey);
}

// 有些表只返回总数，有些同时返回游标。读取不完整时不要把部分结果当成全量。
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
  throw new Error(tableName+" 数据未加载完整，请刷新核对");
}
