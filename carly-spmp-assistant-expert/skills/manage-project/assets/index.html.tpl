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
    <button class="ghost small hidden" id="btnBack" data-act="back">← Back to projects</button>
    <div class="masthead-top">
      <div class="masthead-lead">
        <h1 id="pageTitle">Project management</h1>
        <p class="sub hidden" id="pageSub"></p>
      </div>
      <div class="add-wrap">
        <button class="cta" id="btnPrimary" data-act="add-project" aria-expanded="false">+ Create project</button>
        <div class="add-pop hidden" id="projCreatePop" role="dialog" aria-label="New project">
          <div class="pop-head">
            <span class="pp-title">New project</span>
            <button type="button" class="pop-close" id="projCreateClose" aria-label="Close">×</button>
          </div>
          <label class="pop-fld">Project name<i class="req">*</i><input id="newProjName" placeholder="Enter the project name" autocomplete="off"></label>
          <label class="pop-fld">Customer<i class="req">*</i><select id="newProjCustomer"></select></label>
          <label class="pop-fld">Delivery unit<i class="req">*</i><select id="newProjUnit"></select></label>
          <label class="pop-fld" id="newProjNoteWrap">Note<input id="newProjNote" placeholder="Optional" autocomplete="off"></label>
          <div class="pop-foot">
            <span class="hint" id="newProjHint" role="status"></span>
            <button type="button" class="pop-cancel" id="projCreateCancel">Cancel</button>
            <button type="button" class="pop-submit" id="projCreateSubmit">Create</button>
          </div>
        </div>
      </div>
    </div>
    <div class="badges" id="badges">
      <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7q0-2 2-2h5l2 2h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2zM3 11h18"/></svg>Signed projects <b id="statProjects">—</b></span>
      <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9M12 3v9h9M16 4l1 1M20 8l-1-1"/></svg>In progress <b id="statActive">—</b></span>
      <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/></svg>Pricing details <b id="statPrices">—</b></span>
    </div>
    <nav class="tabs" id="tabs">
      <label class="search project-search"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 .01 0M15 15l6 6"/></svg><input type="search" id="filterCards" aria-label="Search" placeholder="Search project, customer or delivery unit"></label>
    </nav>
  </header>

  <div class="conn hidden" id="connBar"></div>

  <section id="viewProjects">
    <div class="cust-grid" id="projectGrid"></div>
  </section>

  <section id="viewSign" class="hidden"></section>

  <section id="viewDetail" class="hidden">
    <div class="detail-section">
      <div class="detail-head">
        <div>
          <h2>Pricing standard details</h2>
          <p class="hint" id="pricingHint"></p>
        </div>
      </div>
      <div class="pricing-list" id="pricingList"></div>
    </div>
  </section>
</div>
<div id="modalRoot"></div>
<div id="toast"></div>

<script src="timus-cred.js"></script>
<script>
__APP_JS__</script>
</body>
</html>
