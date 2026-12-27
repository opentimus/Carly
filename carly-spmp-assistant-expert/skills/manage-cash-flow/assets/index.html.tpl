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
  <div class="top-title"><h1>__TITLE__</h1><div class="sub" id="subTitle"></div></div>
  <div class="top-actions">
    <div class="conn"><span class="dot" id="connDot"></span><span id="connText">连接中…</span></div>
  </div>
</div></header>

<div class="wrap" id="galleryView">
  <div class="toolbar">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="7" cy="7" r="4.4"/><path d="M10.3 10.3 14 14"/></svg><input aria-label="搜索项目或流水" class="search" id="search" placeholder="搜索项目 ID、科目、计费子项或流水 ID">
  </div>
  <div id="errBar" class="hint err hidden"></div>
  <div id="skeleton"><div class="skel"></div><div class="skel"></div></div>
  <div class="cards" id="cards"></div>
  <div class="empty hidden" id="empty">暂无收付记录。</div>

  <div class="block hidden" id="anomBlock">
    <div class="block-head"><h2>待认领</h2><span class="n" id="anomCount"></span>
      <span class="sp">找不到对应收付款项</span></div>
    <div class="anom" id="anomList"></div>
  </div>
</div>

<div class="wrap hidden" id="detailView">
  <div class="viewhead">
    <div class="vh-top">
      <button class="back" id="btnBack">← 返回项目列表</button>
      <button class="btn primary pill" id="btnBatch">+ 收付款项</button>
    </div>
    <div class="vh-body">
      <span class="vh-cid" id="dpCid"></span>
      <div class="vsum" id="dpSum"></div>
    </div>
  </div>
  <div class="dbody">
    <div class="dleft" id="dpCal"></div>
    <div class="dmain-col">
      <div class="dtabs side-tabs" id="dpSideTabs" role="tablist" aria-label="收付类型">
        <button type="button" class="dtab" data-side="应收" role="tab" aria-selected="false">应收<span class="n">0</span></button>
        <button type="button" class="dtab" data-side="应付" role="tab" aria-selected="false">应付<span class="n">0</span></button>
      </div>
      <div class="dlist" id="dpRows"></div>
    </div>
  </div>
</div>

<div class="cart hidden" id="cart">
  <div class="cart-in">
    <div class="cart-empty" id="cartEmpty">勾选上方明细，逐条加入收付款项</div>
    <div class="cart-chips" id="cartChips"></div>
    <div class="cart-bar">
      <span class="cart-sum">已选 <span class="n" id="cartCount">0</span> 笔 · 合计<b id="cartTotal">¥0.00</b></span>
      <span class="cart-hint" id="cartHint"></span>
      <span class="cart-btns">
        <button class="btn" id="cartCancel">取消</button>
        <button class="btn primary" id="cartConfirm">确认</button>
      </span>
    </div>
  </div>
</div>

<div class="mask drawer-mask hidden" id="maskDrawer">
  <aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="dwTitle">
    <div class="drawer-head">
      <div class="dh-main">
        <span class="dh-kind" id="dwKind">应收</span>
        <div class="dh-title" id="dwTitle">—</div>
        <div class="dh-sub" id="dwSub"></div>
      </div>
      <button class="x" data-close="maskDrawer">×</button>
    </div>
    <div class="drawer-body">
      <div class="dstats" id="dwStats"></div>
      <div class="exp-h"><span class="t" id="dwListTitle">到账明细</span><span class="s" id="dwListSum"></span></div>
      <div id="dwList"></div>
      <div class="exp-f"><span class="m" id="dwState"></span>
        <span class="sp" id="dwAction"></span></div>
    </div>
  </aside>
</div>

<div class="mask hidden" id="maskFill">
  <div class="dlg">
    <div class="dlg-head"><h2 id="fTitle">登记实收</h2><span class="hint" id="fSub"></span>
      <button class="x" data-close="maskFill">×</button></div>
    <div class="dlg-body">
      <div class="fmeta" id="fMeta"></div>
      <div class="fbig"><span class="cur">¥</span><input id="fAmt" type="text" inputmode="decimal" placeholder="0.00" autocomplete="off"></div>
      <div class="fhint" id="fHint"></div>
      <label class="fld">备注（选填）<input id="fNote" maxlength="200" placeholder="如 2026-12 首期款 / 银行流水号"></label>
    </div>
    <div class="dlg-foot"><button class="btn" data-close="maskFill">取消</button><button class="btn primary" id="fSave">确认登记</button></div>
  </div>
</div>

<div class="mask hidden" id="maskConfirm">
  <div class="dlg">
    <div class="dlg-head"><h2 id="kTitle">确认操作</h2><button class="x" data-close="maskConfirm">×</button></div>
    <div class="dlg-body"><div class="hint" id="kText" style="font-size:12.5px;color:var(--fg2);line-height:1.8;min-height:0"></div></div>
    <div class="dlg-foot"><button class="btn" data-close="maskConfirm">取消</button><button class="btn danger" id="kOk">确认</button></div>
  </div>
</div>

<div class="mask hidden" id="maskCreate">
  <div class="dlg">
    <div class="dlg-head"><h2>创建收付</h2><button class="x" data-close="maskCreate">×</button></div>
    <div class="dlg-body">
      <label class="fld">关联定价<select id="cPrice"></select></label>
      <label class="fld">收支类型<div class="kinds" id="cKinds">
        <button data-kind="应收" class="on">应收</button><button data-kind="应付">应付</button></div></label>
      <div class="grid2">
        <label class="fld">数量<input id="cQty" type="number" min="0" step="1" value="1"></label>
        <label class="fld">到期日<input id="cDeadline" type="date"></label>
      </div>
      <div class="hint" id="cHint"></div>
    </div>
    <div class="dlg-foot"><button class="btn" data-close="maskCreate">取消</button><button class="btn primary" id="cSubmit">创建</button></div>
  </div>
</div>

<div class="mask hidden" id="maskClaim">
  <div class="dlg">
    <div class="dlg-head"><h2>认领实收实付</h2><button class="x" data-close="maskClaim">×</button></div>
    <div class="dlg-body">
      <div class="hint" id="kInfo"></div>
      <label class="fld">挂到应收应付行<select id="kTarget"></select></label>
      <div class="hint" id="kHint"></div>
    </div>
    <div class="dlg-foot"><button class="btn" data-close="maskClaim">取消</button><button class="btn primary" id="kSave">确认认领</button></div>
  </div>
</div>

<div class="toast hidden" id="toast"></div>
<script>
__APP_JS__</script>
</body>
</html>
