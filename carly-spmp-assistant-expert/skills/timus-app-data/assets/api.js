let apiBase = LOCAL_PAGE ? "./api" : CRED?.relay || CRED?.apiBase;

async function apiPost(path, payload){
  const headers = {"Content-Type": "application/json", "Accept": "application/json"};
  if(!LOCAL_PAGE) headers.Authorization = "Bearer " + CRED.token;
  const options = {method: "POST", headers, body: JSON.stringify(payload)};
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
  return data.data || data;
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
