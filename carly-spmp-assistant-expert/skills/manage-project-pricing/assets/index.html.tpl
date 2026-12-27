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
<div class="wrap" id="galleryView">
  <header class="masthead" id="topBar">
    <div class="masthead-top">
      <div class="masthead-lead">
        <h1>__TITLE__</h1>
        <p class="sub">按签约项目维护计费项、计费子项与单价</p>
      </div>
    </div>
    <div class="badges" id="stats"></div>
    <nav class="tabs">
      <label class="search project-search"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 .01 0M15 15l6 6"/></svg><input type="search" id="search" aria-label="搜索项目" placeholder="搜索项目 ID、计费项或计费子项"></label>
    </nav>
    <div class="conn"><span class="dot" id="connDot"></span><span id="connText">加载中…</span></div>
  </header>

  <div id="errBar" class="hint err hidden"></div>
  <div id="skeleton"><div class="skel"></div><div class="skel"></div></div>
  <div class="cust-grid" id="cards"></div>
  <p class="empty-state hidden" id="empty">还没有签约项目 · 先到项目管理签约</p>
</div>

<div class="wrap hidden" id="detailView">
  <header class="masthead">
    <button class="ghost small" id="btnBack">← 返回项目定价</button>
    <div class="masthead-top">
      <div class="masthead-lead">
        <h1 id="dpCid">项目</h1>
        <p class="sub" id="dpMeta"></p>
      </div>
      <div class="add-wrap">
        <button class="cta" id="btnAddLine" aria-expanded="false">+ 添加计价行</button>
        <div class="add-pop hidden" id="addPop" role="dialog" aria-label="添加计价行">
          <label class="pop-fld hidden" id="popBillWrap">计费项<select id="lineBill" aria-label="选择计费项"></select></label>
          <label class="pop-fld">计费子项<input id="lineUnit" placeholder="如：前端开发" autocomplete="off"></label>
          <label class="pop-fld">单价<input id="linePrice" type="number" min="0.01" step="0.01" placeholder="0.00"></label>
          <div class="pop-foot">
            <span class="hint err" id="lineHint"></span>
            <button type="button" class="btn primary" id="lineSubmit">添加</button>
          </div>
        </div>
      </div>
    </div>
  </header>
  <div class="detail-summary" id="detailSummary"></div>
  <section class="detail-section">
    <div class="detail-head">
      <div>
        <h2>定价标准明细</h2>
        <p class="hint">逐行核对计费子项与单价</p>
      </div>
    </div>
    <div id="dGroups"></div>
  </section>
</div>

<div id="toast" class="hidden"></div>
<script>
__APP_JS__</script>
</body>
</html>
