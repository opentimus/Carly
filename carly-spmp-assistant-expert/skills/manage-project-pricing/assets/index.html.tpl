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
        <p class="sub">Maintain billing items, sub-items and unit prices per signed project</p>
      </div>
    </div>
    <div class="badges" id="stats"></div>
    <nav class="tabs">
      <label class="search project-search"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 .01 0M15 15l6 6"/></svg><input type="search" id="search" aria-label="Search project" placeholder="Search project ID, billing item or sub item"></label>
    </nav>
    <div class="conn"><span class="dot" id="connDot"></span><span id="connText">Loading…</span></div>
  </header>

  <div id="errBar" class="hint err hidden"></div>
  <div id="skeleton"><div class="skel"></div><div class="skel"></div></div>
  <div class="cust-grid" id="cards"></div>
  <p class="empty-state hidden" id="empty">No signed projects yet · sign projects in Project first</p>
</div>

<div class="wrap hidden" id="detailView">
  <header class="masthead">
    <button class="ghost small" id="btnBack">← Back to pricing</button>
    <div class="masthead-top">
      <div class="masthead-lead">
        <h1 id="dpCid">Project</h1>
        <p class="sub" id="dpMeta"></p>
      </div>
      <div class="add-wrap">
        <button class="cta" id="btnAddLine" aria-expanded="false">+ Pricing line</button>
        <div class="add-pop hidden" id="addPop" role="dialog" aria-label="Add pricing row">
          <label class="pop-fld hidden" id="popBillWrap">Billing item<select id="lineBill" aria-label="Billing item"></select></label>
          <label class="pop-fld">Sub item<input id="lineUnit" placeholder="e.g. Front-end development" autocomplete="off"></label>
          <label class="pop-fld">Unit price<input id="linePrice" type="number" min="0.01" step="0.01" placeholder="0.00"></label>
          <div class="pop-foot">
            <span class="hint err" id="lineHint"></span>
            <button type="button" class="btn primary" id="lineSubmit">Add</button>
          </div>
        </div>
      </div>
    </div>
  </header>
  <div class="detail-summary" id="detailSummary"></div>
  <section class="detail-section">
    <div class="detail-head">
      <div>
        <h2>Pricing standard details</h2>
        <p class="hint">Check billing sub-items and unit prices row by row</p>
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
