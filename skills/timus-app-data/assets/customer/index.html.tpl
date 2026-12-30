<!DOCTYPE html>
<!-- Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司) | SPDX-License-Identifier: Apache-2.0 -->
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
    <button class="ghost small hidden" id="btnBack" data-act="back">← Back to customers</button>
    <div class="masthead-top">
      <div class="masthead-lead">
        <h1 id="pageTitle"></h1>
        <p class="sub hidden" id="pageSub"></p>
      </div>
      <div class="add-wrap">
        <button class="cta" id="btnPrimary" data-act="new-customer" aria-expanded="false">+ New customer</button>
        <div class="add-pop xl hidden" id="projPop" role="dialog" aria-label="Signed project">
          <div class="pp-head"><span class="pp-title">Signed project</span><span class="pp-ctx" id="projCtx"></span></div>
          <div id="projSteps"></div>
          <div class="pp-body" id="projBody"></div>
          <div class="pop-foot">
            <span class="hint" id="projHint" role="status"></span>
            <button type="button" class="pop-cancel hidden" id="projBack">Back</button>
            <button type="button" class="pop-cancel" id="projCancel">Cancel</button>
            <button type="button" class="pop-submit" id="projNext">Next</button>
          </div>
        </div>
        <div class="add-pop wide hidden" id="custPop" role="dialog" aria-label="New customer">
          <div class="pop-head">
            <span class="pp-title">New customer</span>
            <button type="button" class="pop-close" id="custClose" aria-label="Close">×</button>
          </div>
          <label class="pop-fld">Customer name<i class="req">*</i><input id="popCustName" placeholder="Required" autocomplete="off"></label>
          <label class="pop-fld" id="popCustChanWrap">Channel<i class="req">*</i><select id="popCustChannel"></select></label>
          <label class="pop-fld">Contact<i class="req">*</i><input id="popCustContact" placeholder="Required" autocomplete="off"></label>
          <label class="pop-fld" id="popCustNoteWrap">Note<input id="popCustNote" placeholder="Optional" autocomplete="off"></label>
          <div class="pop-foot">
            <span class="hint" id="custHint" role="status"></span>
            <button type="button" class="pop-cancel" id="custCancel">Cancel</button>
            <button type="button" class="pop-submit" id="custSubmit">Create</button>
          </div>
        </div>
        <div class="add-pop hidden" id="chanPop" role="dialog" aria-label="New channel">
          <div class="pop-head">
            <span class="pp-title">New channel</span>
            <button type="button" class="pop-close" id="chanClose" aria-label="Close">×</button>
          </div>
          <label class="pop-fld">Channel name<i class="req">*</i><input id="chanName" placeholder="Required" autocomplete="off"></label>
          <label class="pop-fld">Contact<i class="req">*</i><input id="chanContact" placeholder="Required" autocomplete="off"></label>
          <label class="pop-fld">Note<input id="chanNote" placeholder="Optional" autocomplete="off"></label>
          <div class="pop-foot">
            <span class="hint" id="chanHint" role="status"></span>
            <button type="button" class="pop-cancel" id="chanCancel">Cancel</button>
            <button type="button" class="pop-submit" id="chanSubmit">Create</button>
          </div>
        </div>
      </div>
    </div>
    <nav class="tabs hidden" id="tabs">
      <label class="search"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 .01 0M15 15l6 6"/></svg><input type="search" id="filterCards" aria-label="Search" placeholder="Search customers"></label>
    </nav>
    <p id="noMatch" class="hint hidden" role="status">No matching results</p>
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
      <span class="h-id">Project ID</span>
      <span class="h-name">Project name</span>
      <span class="h-unit">Delivery unit</span>
      <span class="h-status">Status</span>
      <span class="h-note">Note</span>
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
