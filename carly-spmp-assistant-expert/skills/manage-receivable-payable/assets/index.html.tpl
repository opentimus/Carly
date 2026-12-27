<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>__TITLE__</title>
<style>
__STYLE_CSS__</style>
</head>
<body>
<header class="top" id="topBar"><div class="top-in">
  <div class="top-title"><h1>__TITLE__</h1><div class="sub" id="summary">管理项目的应收应付款项</div></div>
  <div class="top-actions">
    <div class="conn"><span class="dot" id="connDot"></span><span id="connText">连接中…</span></div>
  </div>
</div></header>
<div class="wrap" id="galleryView">
  <div class="toolbar"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="7" cy="7" r="4.4"/><path d="M10.3 10.3 14 14"/></svg><input aria-label="搜索项目或科目" class="search" id="search" placeholder="搜索项目 ID、科目、计费子项或收支类型"></div>
  <div id="errBar" class="hint err hidden"></div>
  <div id="skeleton"><div class="skel"></div><div class="skel"></div></div>
  <div class="cards" id="cards"></div>
  <div class="empty hidden" id="empty">暂无应收应付明细。</div>
</div>

<div class="wrap hidden" id="detailView">
  <div class="viewhead">
    <button class="back" id="btnBack">← 返回项目列表</button>
    <div class="vh-top">
      <div class="vh-body">
        <div class="vh-head">
          <h1 class="vh-name" id="dpName"></h1>
          <span class="vh-cid" id="dpCid"></span>
        </div>
        <span class="vh-meta" id="dpMeta"></span>
      </div>
      <div class="add-wrap">
        <button class="btn primary" id="btnAddPay" aria-expanded="false">+ 添加收付</button>
        <div class="add-pop hidden" id="addPop" role="dialog" aria-label="添加收付">
          <div class="seg" id="cKind" aria-label="收支类型"><button type="button" data-kind="应收" class="on">应收</button><button type="button" data-kind="应付">应付</button></div>
          <div class="pop-fld">计费子项<div class="pop-lines" id="cLineList" role="listbox" aria-label="选择计费子项"></div></div>
          <div class="pop-row">
            <label class="pop-fld">数量<input id="cQty" type="number" min="0.01" step="any" inputmode="decimal" placeholder="0" autocomplete="off"></label>
            <label class="pop-fld">截止日<input id="cDue" type="date" required></label>
          </div>
          <div class="pop-sum"><span id="cCalc">—</span><b id="cAmount">¥0.00</b></div>
          <div class="pop-foot"><span id="cHint"></span><button type="button" class="btn primary" id="cSave" disabled>创建应收</button></div>
        </div>
      </div>
    </div>
  </div>
  <div id="dGroups"></div>
</div>

<div class="mask drawer-mask hidden" id="maskRecords">
  <aside class="drawer" role="dialog" aria-modal="true">
    <div class="drawer-head"><h2 id="rcTitle">收款记录</h2><button class="x" data-close="maskRecords">×</button></div>
    <div class="drawer-body">
      <div class="rc-summary" id="rcSummary"></div>
      <div class="rc-list" id="rcList"></div>
    </div>
  </aside>
</div>

<div class="toast hidden" id="toast"></div>
<script>
__APP_JS__</script>
</body>
</html>
