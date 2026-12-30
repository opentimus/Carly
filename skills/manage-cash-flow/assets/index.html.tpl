<!doctype html>
<!-- Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司) | SPDX-License-Identifier: Apache-2.0 -->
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
  <div class="top-title"><h1>__TITLE__</h1><div class="sub" id="subTitle"></div></div>
  <div class="top-actions">
    <div class="conn"><span class="dot" id="connDot"></span><span id="connText">Connecting…</span></div>
  </div>
</div></header>

<div class="wrap" id="galleryView">
  <div class="toolbar">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="7" cy="7" r="4.4"/><path d="M10.3 10.3 14 14"/></svg><input aria-label="Search project or cash entry" class="search" id="search" placeholder="Search project ID, account, sub item or entry ID">
  </div>
  <div id="errBar" class="hint err hidden"></div>
  <div id="skeleton"><div class="skel"></div><div class="skel"></div></div>
  <div class="cards" id="cards"></div>
  <div class="empty hidden" id="empty">No cash records yet.</div>

  <div class="block hidden" id="anomBlock">
    <div class="block-head"><h2>Unclaimed</h2><span class="n" id="anomCount"></span>
      <span class="sp">No matching receivable or payable</span></div>
    <div class="anom" id="anomList"></div>
  </div>
</div>

<div class="wrap hidden" id="detailView">
  <div class="viewhead">
    <div class="vh-top">
      <button class="back" id="btnBack">← Back to project list</button>
      <button class="btn primary pill" id="btnBatch">+ Cash entry</button>
    </div>
    <div class="vh-body">
      <span class="vh-cid" id="dpCid"></span>
      <div class="vsum" id="dpSum"></div>
    </div>
  </div>
  <div class="dbody">
    <div class="dleft" id="dpCal"></div>
    <div class="dmain-col">
      <div class="dtabs side-tabs" id="dpSideTabs" role="tablist" aria-label="Cash type">
        <button type="button" class="dtab" data-side="应收" role="tab" aria-selected="false">Receivable<span class="n">0</span></button>
        <button type="button" class="dtab" data-side="应付" role="tab" aria-selected="false">Payable<span class="n">0</span></button>
      </div>
      <div class="dlist" id="dpRows"></div>
    </div>
  </div>
</div>

<div class="cart hidden" id="cart">
  <div class="cart-in">
    <div class="cart-empty" id="cartEmpty">Check details above to add them one by one</div>
    <div class="cart-chips" id="cartChips"></div>
    <div class="cart-bar">
      <span class="cart-sum">Selected <span class="n" id="cartCount">0</span> entries · total<b id="cartTotal">¥0.00</b></span>
      <span class="cart-hint" id="cartHint"></span>
      <span class="cart-btns">
        <button class="btn" id="cartCancel">Cancel</button>
        <button class="btn primary" id="cartConfirm">Confirm</button>
      </span>
    </div>
  </div>
</div>

<div class="mask drawer-mask hidden" id="maskDrawer">
  <aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="dwTitle">
    <div class="drawer-head">
      <div class="dh-main">
        <span class="dh-kind" id="dwKind">Receivable</span>
        <div class="dh-title" id="dwTitle">—</div>
        <div class="dh-sub" id="dwSub"></div>
      </div>
      <button class="x" data-close="maskDrawer">×</button>
    </div>
    <div class="drawer-body">
      <div class="dstats" id="dwStats"></div>
      <div class="exp-h"><span class="t" id="dwListTitle">Receipt details</span><span class="s" id="dwListSum"></span></div>
      <div id="dwList"></div>
      <div class="exp-f"><span class="m" id="dwState"></span>
        <span class="sp" id="dwAction"></span></div>
    </div>
  </aside>
</div>

<div class="mask hidden" id="maskFill">
  <div class="dlg">
    <div class="dlg-head"><h2 id="fTitle">Record receipt</h2><span class="hint" id="fSub"></span>
      <button class="x" data-close="maskFill">×</button></div>
    <div class="dlg-body">
      <div class="fmeta" id="fMeta"></div>
      <div class="fbig"><span class="cur">¥</span><input id="fAmt" type="text" inputmode="decimal" placeholder="0.00" autocomplete="off"></div>
      <div class="fhint" id="fHint"></div>
      <label class="fld">Note (optional)<input id="fNote" maxlength="200" placeholder="e.g. 2026-12 first payment / bank reference"></label>
    </div>
    <div class="dlg-foot"><button class="btn" data-close="maskFill">Cancel</button><button class="btn primary" id="fSave">Confirm registration</button></div>
  </div>
</div>

<div class="mask hidden" id="maskConfirm">
  <div class="dlg">
    <div class="dlg-head"><h2 id="kTitle">Confirm action</h2><button class="x" data-close="maskConfirm">×</button></div>
    <div class="dlg-body"><div class="hint" id="kText" style="font-size:12.5px;color:var(--fg2);line-height:1.8;min-height:0"></div></div>
    <div class="dlg-foot"><button class="btn" data-close="maskConfirm">Cancel</button><button class="btn danger" id="kOk">Confirm</button></div>
  </div>
</div>

<div class="mask hidden" id="maskCreate">
  <div class="dlg">
    <div class="dlg-head"><h2>Create entry</h2><button class="x" data-close="maskCreate">×</button></div>
    <div class="dlg-body">
      <label class="fld">Linked pricing<select id="cPrice"></select></label>
      <label class="fld">Flow type<div class="kinds" id="cKinds">
        <button data-kind="应收" class="on">Receivable</button><button data-kind="应付">Payable</button></div></label>
      <div class="grid2">
        <label class="fld">Quantity<input id="cQty" type="number" min="0" step="1" value="1"></label>
        <label class="fld">Deadline<input id="cDeadline" type="date"></label>
      </div>
      <div class="hint" id="cHint"></div>
    </div>
    <div class="dlg-foot"><button class="btn" data-close="maskCreate">Cancel</button><button class="btn primary" id="cSubmit">Create</button></div>
  </div>
</div>

<div class="mask hidden" id="maskClaim">
  <div class="dlg">
    <div class="dlg-head"><h2>Claim receipts and payments</h2><button class="x" data-close="maskClaim">×</button></div>
    <div class="dlg-body">
      <div class="hint" id="kInfo"></div>
      <label class="fld">Link to a receivable or payable line<select id="kTarget"></select></label>
      <div class="hint" id="kHint"></div>
    </div>
    <div class="dlg-foot"><button class="btn" data-close="maskClaim">Cancel</button><button class="btn primary" id="kSave">Confirm claim</button></div>
  </div>
</div>

<div class="toast hidden" id="toast"></div>
<script>
__APP_JS__</script>
</body>
</html>
