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
<header class="top"><div class="top-in">
  <h1>__TITLE__</h1>
</div></header>

<div class="wrap">
  <div class="toolbar">
    <div class="seg" id="sideSeg">
      <button data-side="" class="on">经营总览</button>
      <button data-side="应收">应收回款</button>
      <button data-side="应付">应付付款</button>
    </div>
    <div class="years" id="years"></div>
  </div>
  <div id="errBar" class="hint hidden" style="font-size:11.5px;color:var(--red);margin-bottom:14px"></div>
  <div id="skeleton"><div class="skel"></div><div class="skel"></div></div>

  <div id="board" class="hidden">
    <div class="kpis" id="kpis"></div>

    <div id="alertBar"></div>

    <section id="riskSection" class="sec"><div class="sec-head"><h2>逾期明细</h2></div><div class="risk" id="riskList"></div></section>
    <section class="sec"><div class="sec-head"><h2 id="mTitle"></h2></div>
      <div class="panel"><svg class="chart" id="chart" viewBox="0 0 760 214" role="img" aria-label="月度收支"></svg><div class="legend" id="legend"></div></div>
    </section>
    <section class="sec"><div class="sec-head"><h2 id="forecastTitle"></h2></div><div id="forecast"></div></section>
    <section class="sec" id="ageSection"><div class="sec-head"><h2>账龄分布</h2><span class="sp" id="aSp"></span></div><div class="aging" id="aging"></div></section>
    <section class="sec"><div class="sec-head"><h2 id="topTitle"></h2></div><div class="matrix" id="topRows"></div></section>
  </div>
</div>

<div class="dr-mask" id="drMask"></div>
<div class="drawer" id="drawer" role="dialog" aria-modal="true" aria-labelledby="drTitle">
  <div class="dr-head">
    <div><div class="dr-t" id="drTitle"></div><div class="dr-s" id="drSub"></div></div>
    <button class="dr-x" id="drClose" aria-label="关闭">×</button>
  </div>
  <div class="dr-sum hidden" id="drSum"></div>
  <div class="dr-filter hidden" id="drFilter"><button type="button" class="dr-chip" id="drOpenOnly" aria-pressed="false">只看未结</button></div>
  <div class="dr-body" id="drBody"></div>
</div>

<script>
__APP_JS__</script>
</body>
</html>
