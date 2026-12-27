<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>__TITLE__</title>
<style>
__STYLE_CSS__</style>
</head>
<body>
<div class="wrap">
  <header class="masthead">
    <button class="ghost small hidden" id="btnBack" data-act="back">← 返回客户</button>
    <div class="masthead-top">
      <div class="masthead-lead">
        <h1 id="pageTitle"></h1>
        <p class="sub hidden" id="pageSub"></p>
      </div>
      <div class="add-wrap">
        <button class="cta" id="btnPrimary" data-act="new-customer" aria-expanded="false">+ 新建客户</button>
        <div class="add-pop xl hidden" id="projPop" role="dialog" aria-label="签约项目">
          <div class="pp-head"><span class="pp-title">签约项目</span><span class="pp-ctx" id="projCtx"></span></div>
          <div id="projSteps"></div>
          <div class="pp-body" id="projBody"></div>
          <div class="pop-foot">
            <span class="hint" id="projHint" role="status"></span>
            <button type="button" class="pop-cancel hidden" id="projBack">上一步</button>
            <button type="button" class="pop-cancel" id="projCancel">取消</button>
            <button type="button" class="pop-submit" id="projNext">下一步</button>
          </div>
        </div>
        <div class="add-pop wide hidden" id="custPop" role="dialog" aria-label="新建客户">
          <label class="pop-fld">客户名称<i class="req">*</i><input id="popCustName" placeholder="必填" autocomplete="off"></label>
          <label class="pop-fld" id="popCustChanWrap">渠道<i class="req">*</i><select id="popCustChannel"></select></label>
          <label class="pop-fld">联系人<i class="req">*</i><input id="popCustContact" placeholder="必填" autocomplete="off"></label>
          <label class="pop-fld" id="popCustNoteWrap">备注<input id="popCustNote" placeholder="选填" autocomplete="off"></label>
          <div class="pop-foot">
            <span class="hint" id="custHint" role="status"></span>
            <button type="button" class="pop-cancel" id="custCancel">取消</button>
            <button type="button" class="pop-submit" id="custSubmit">创建</button>
          </div>
        </div>
        <div class="add-pop hidden" id="chanPop" role="dialog" aria-label="新建渠道">
          <label class="pop-fld">渠道名称<i class="req">*</i><input id="chanName" placeholder="必填" autocomplete="off"></label>
          <label class="pop-fld">联系人<i class="req">*</i><input id="chanContact" placeholder="必填" autocomplete="off"></label>
          <label class="pop-fld">备注<input id="chanNote" placeholder="选填" autocomplete="off"></label>
          <div class="pop-foot">
            <span class="hint" id="chanHint" role="status"></span>
            <button type="button" class="pop-cancel" id="chanCancel">取消</button>
            <button type="button" class="pop-submit" id="chanSubmit">创建</button>
          </div>
        </div>
      </div>
    </div>
        <div class="badges" id="badges">
          <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4"/></svg>渠道 <b id="statChannels">—</b></span>
          <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 21v-2a6 5 0 0 0-12 0v2M9 4a4 4 0 1 0 .01 0M16 5a4 4 0 0 1 0 7M17 15q5 1 4 6"/></svg>客户 <b id="statCustomers">—</b></span>
          <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7q0-2 2-2h5l2 2h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2zM3 11h18"/></svg>签约项目 <b id="statProjects">—</b></span>
          <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9M12 3v9h9M16 4l1 1M20 8l-1-1"/></svg>进行中 <b id="statActive">—</b></span>
        </div>
    <nav class="tabs hidden" id="tabs">
      <div id="statusFilters" class="status-filters hidden" role="group" aria-label="客户状态">
        <button data-status="" aria-pressed="true">全部</button>
        <button data-status="公海" aria-pressed="false">公海</button>
        <button data-status="正常" aria-pressed="false">正常</button>
        <button data-status="对接中" aria-pressed="false">对接中</button>
      </div>
      <label class="search"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 .01 0M15 15l6 6"/></svg><input type="search" id="filterCards" aria-label="搜索" placeholder="搜索客户"></label>
    </nav>
    <p id="noMatch" class="hint hidden" role="status">没有匹配的结果</p>
  </header>

  <div class="conn hidden" id="connBar"></div>

  <section id="viewChannels" class="hidden">
    <div class="cust-grid" id="chanGrid"></div>
  </section>

  <section id="viewCustomers" class="hidden">
    <div class="cust-grid" id="custGrid"></div>
  </section>

  <section id="viewProjects" class="hidden">
    <div class="proj-head" id="projHead">
      <span class="h-id">项目ID</span>
      <span class="h-name">项目名称</span>
      <span class="h-unit">交付单元</span>
      <span class="h-status">状态</span>
      <span class="h-note">备注</span>
    </div>
    <div class="proj-list" id="projList"></div>
  </section>
</div>
<div id="modalRoot"></div>
<div id="toast"></div>

<script src="timus-cred.js"></script>
<script>
__APP_JS__</script>
</body>
</html>
