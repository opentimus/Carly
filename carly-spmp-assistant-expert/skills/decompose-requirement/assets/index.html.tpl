<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>__PAGE_TITLE__</title>
<style>
__STYLE_CSS__</style>
</head>
<body>
<!-- 由 decompose-requirement/scripts/build.py 生成于 __PAGE_STAMP__，勿手改；列定义改 references/config.yaml -->
<div class="top">
  <div class="brand"><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM8 8v8m4-8v5m4-5v3"/></svg>__PAGE_TITLE__</div>
  <div class="tools">
    <div class="filt">
      <button class="ghost filt-trigger" id="btnFilt" title="项目 / 需求筛选">
        <span class="fi"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18"/><path d="M6 12h12"/><path d="M10 19h4"/></svg></span>
        <span class="tx" id="filtTx">未选项目</span>
        <span class="dot" id="filtDot" hidden></span>
        <span class="caret">▾</span>
      </button>
      <div class="fpanel" id="filtPanel">
        <div class="fp-search fp-search-top"><input id="fpSearch" placeholder="搜索项目 / 需求 / 项目ID" autocomplete="off"></div>
        <div class="fp-sec">
          <div class="fp-hd"><b>项目</b><span class="rs-cnt" id="fpProjCnt"></span>
            <button class="fp-add" id="fpProjAdd" title="引入签约项目">+</button></div>
          <div class="fp-form" id="fpProjForm" hidden></div>
          <div class="fp-list" id="fpProjList"></div>
        </div>
        <div class="fp-sec">
          <div class="fp-hd"><b>需求</b><span class="rs-cnt" id="fpReqCnt"></span>
            <button class="fp-add" id="fpReqAdd" title="在当前项目下新增需求">+</button></div>
          <div class="fp-form" id="fpReqForm" hidden></div>
          <div class="fp-list" id="fpReqList"></div>
        </div>
        <div class="fp-foot">
          <button class="ghost" id="fpAll">全选需求</button>
          <button class="ghost" id="fpNone">清空需求</button>
          <button class="primary" id="fpDone">完成</button>
        </div>
      </div>
    </div>
  </div>
</div>
<div class="crumb" id="crumb"></div>
<div class="ro-banner" id="roBanner"></div>
<div class="board" id="board"></div>

<div class="mask" id="mask"><div class="modal" id="modal"></div></div>
<div class="menu" id="menu"></div>
<div class="toast" id="toast"></div>

<script src="timus-cred.js"></script>
<script>
__APP_JS__</script>
</body>
</html>
