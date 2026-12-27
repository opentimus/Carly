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
<header class="topbar">
  <button id="backBtn" type="button" class="ghost hidden">← 返回项目列表</button>
  <h1 id="pageTitle">质量管理</h1>
  <span class="divider hidden" id="titleDivider" aria-hidden="true">/</span>
  <span id="pageSub" class="page-sub hidden"></span>
  <span class="spacer"></span>
</header>

<div class="wrap">
  <div id="toast" class="hidden"></div>

  <section id="homeView">
    <div class="badges" id="homeBadges">
      <div class="badge"><span class="badge-label">签约项目</span><b id="badgeProjects">—</b></div>
      <div class="badge"><span class="badge-label">有缺陷项目</span><b id="badgeWithDefects">—</b></div>
      <div class="badge"><span class="badge-label">缺陷总数</span><b id="badgeDefects">—</b></div>
      <div class="badge"><span class="badge-label">未关闭缺陷</span><b id="badgeOpen">—</b></div>
    </div>
    <div class="tabs">
      <div class="status-filters" id="statusFilters" role="group" aria-label="项目状态">
        <button type="button" data-status="" aria-pressed="true">全部</button>
        <button type="button" data-status="待启动" aria-pressed="false">待启动</button>
        <button type="button" data-status="进行中" aria-pressed="false">进行中</button>
        <button type="button" data-status="已结束" aria-pressed="false">已结束</button>
      </div>
      <label class="search project-search">
        <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 .01 0M15 15l6 6"/></svg>
        <input type="search" id="projectSearch" aria-label="搜索项目" placeholder="搜索项目、编号、交付单元" autocomplete="off">
      </label>
    </div>
    <div id="projectCards" class="card-grid"></div>
  </section>

  <section id="detailView" class="hidden">
    <div class="detail-bar">
      <span class="conn" id="connBar" role="status">初始化…</span>
      <div class="legend" id="legend"></div>
      <span class="spacer"></span>
      <button class="primary small" id="btnCreateDefect"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>创建缺陷</button>
    </div>
    <div class="board-scroll"><div class="board" id="board"></div></div>
    <section class="extra hidden" id="unknownBox">
      <div class="extra-head">
        <span>未识别状态（<b id="unknownCount">0</b>）— 拖到状态列即可修正</span>
        <button class="small ghost" id="btnToggleUnknown">收起</button>
      </div>
      <div class="grid-unknown" id="unknownCells"></div>
    </section>
  </section>

  <section id="createView" class="create-page hidden">
    <div class="create-head">
      <button class="ghost small" id="btnBackCreate" type="button">← 返回缺陷看板</button>
      <h2 id="createTitle" tabindex="-1">创建缺陷</h2>
      <span class="page-sub" id="createSub"></span>
    </div>

    <div class="create-split">
      <section class="create-pane tasks-pane" aria-label="全部任务">
        <div class="ct-bar">
          <b>全部任务</b>
          <span class="ct-sum" id="createTaskCount"></span>
          <span class="spacer"></span>
          <label class="search task-search">
            <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 .01 0M15 15l6 6"/></svg>
            <input type="search" id="createSearch" aria-label="搜索任务" placeholder="搜索任务、模块、结构" autocomplete="off">
          </label>
        </div>
        <div class="task-list" id="createTaskList" role="group" aria-label="任务列表"></div>
      </section>

      <section class="create-pane draft-pane" aria-label="缺陷明细">
        <div class="ct-bar">
          <b id="createTaskTitle">缺陷明细</b>
          <span class="ct-sum" id="createSummary">已选 0 个任务 · 待创建 0 条</span>
          <span class="spacer"></span>
          <button class="ghost small" id="btnClearRows" type="button">清空</button>
        </div>
        <div class="draft-cols" aria-hidden="true"><span>任务</span><span>级别</span><span>缺陷</span><span></span></div>
        <div class="defect-rows" id="defectRows"></div>
        <div class="draft-foot">
          <span class="hint" id="createHint"></span>
          <span class="spacer"></span>
          <button class="ghost" id="btnCloseCreate">取消</button>
          <button class="primary" id="btnSubmitCreate">创建</button>
        </div>
      </section>
    </div>
  </section>
</div>

<div class="detail-mask hidden" id="detailMask">
  <aside class="detail-drawer" role="dialog" aria-modal="true" aria-labelledby="detailTitle">
    <div class="detail-head">
      <div class="detail-head-text">
        <b id="detailTitle">缺陷详情</b>
        <span class="detail-sub" id="detailSub"></span>
      </div>
      <button class="drawer-close" id="btnCloseDetail" aria-label="关闭">×</button>
    </div>
    <div class="detail-body" id="detailBody"></div>
    <div class="detail-foot">
      <button class="ghost" id="btnCancelDetail">取消</button>
      <button class="primary" id="btnSaveDetail">保存</button>
    </div>
  </aside>
</div>

<script src="timus-cred.js"></script>
<script>
__APP_JS__</script>
</body>
</html>
