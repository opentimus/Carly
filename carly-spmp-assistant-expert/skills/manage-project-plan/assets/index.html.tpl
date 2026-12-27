<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>项目计划</title>
<style>
__STYLE_CSS__</style>
</head>
<body>
<div class="wrap">
  <header class="masthead">
    <button class="ghost small hidden" id="backBtn" type="button">← 返回项目列表</button>
    <div class="masthead-top">
      <div class="masthead-lead">
        <h1 id="pageTitle">项目计划</h1>
        <p class="sub hidden" id="pageSub"></p>
      </div>
      <div class="masthead-actions">
        <span id="status" class="status"></span>
        <button id="import" type="button" class="cta hidden">导入计划</button>
      </div>
    </div>
    <div class="badges plan-badges" id="planBadges">
      <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7q0-2 2-2h5l2 2h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2zM3 11h18"/></svg>签约项目 <b id="badgeProjects">—</b></span>
      <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/></svg>已有计划 <b id="badgeWithPlans">—</b></span>
      <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>计划条数 <b id="badgePlans">—</b></span>
      <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M5 8l7-5 7 5M5 16l7 5 7-5"/></svg>总估点 <b id="badgePoints">—</b></span>
    </div>
    <nav class="tabs" id="homeTabs">
      <div id="projectStatusFilters" class="status-filters" role="group" aria-label="项目状态">
        <button type="button" data-status="" aria-pressed="true">全部</button>
        <button type="button" data-status="待启动" aria-pressed="false">待启动</button>
        <button type="button" data-status="进行中" aria-pressed="false">进行中</button>
        <button type="button" data-status="已结束" aria-pressed="false">已结束</button>
      </div>
      <label class="search project-search">
        <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 .01 0M15 15l6 6"/></svg>
        <input type="search" id="projectSearch" aria-label="搜索项目" placeholder="搜索项目、编号、交付单元" autocomplete="off">
      </label>
    </nav>
  </header>
  <div id="warn" class="warn hidden"></div>
  <section id="homeView">
    <div id="projectCards" class="cust-grid"></div>
  </section>
  <section id="detailView" class="hidden">
    <div id="grid">
      <div class="head">
        <div class="c idx" id="planSelHead" title="全选 / 取消全选当前项目计划"><span class="idx-no">#</span><input type="checkbox" id="planSelAll" class="sel-box" aria-label="全选当前项目计划"></div>
        <div class="c grab"></div>
        <div class="c del"></div>
        <div class="c task">任务</div>
        <div class="c status">状态</div>
        <div class="c role">角色</div>
        <div class="c point">估点</div>
        <div class="c day">起</div>
        <div class="c day">止</div>
        <div class="c trackhead" id="timeline"></div>
      </div>
      <div id="rows"></div>
      <div id="empty" class="empty hidden">该项目暂无计划 —— 点击下方「+ 添加里程碑」新增里程碑和任务，或「导入计划」从工序细项带入。</div>
      <div class="grid-foot">
        <button id="addMilestone" type="button" class="grid-add hidden" title="新增里程碑及其任务">+ 添加里程碑</button>
      </div>
    </div>
  </section>
</div>
<div id="taskTree" class="task-tree hidden" role="dialog" aria-label="任务分级"></div>
<div id="mask" class="mask hidden" role="dialog" aria-modal="true" aria-labelledby="importTitle">
  <div class="dialog import-dialog">
    <div class="dlg-head import-head">
      <div class="import-title">
        <h2 id="importTitle">导入计划</h2>
        <ol class="import-steps" id="feaSteps" aria-label="导入步骤">
          <li data-step="1" class="active"><span class="step-no">1</span>选择特性</li>
          <li data-step="2"><span class="step-no">2</span>输入里程碑</li>
        </ol>
      </div>
      <button id="fea-close" class="icon-close" type="button" aria-label="关闭导入计划" title="关闭">✕</button>
    </div>
    <p id="fea-msg" class="import-msg hidden" role="status"></p>
    <div class="dlg-body" id="fea-body"></div>
    <div class="dlg-foot import-foot">
      <div class="import-foot-right">
        <button id="fea-back" class="ghost sm hidden" type="button">上一步</button>
        <button id="fea-next" type="button">下一步</button>
        <button id="fea-add" type="button" class="hidden">确认导入</button>
      </div>
    </div>
  </div>
</div>
<div id="planToast" class="plan-toast hidden" role="status" aria-live="polite"></div>
<div id="planMenu" class="ctx-menu hidden" role="menu" aria-label="计划操作">
  <div class="ctx-head" id="planMenuHead"></div>
  <button id="planMenuDelete" type="button" class="ctx-danger" role="menuitem">删除这条计划</button>
  <button id="planMenuClear" type="button" role="menuitem">取消选择</button>
</div>
<!-- Credentials separated from page: gateway address and personal token only live in timus-cred.js (600) in the same directory; this HTML holds no token -->
<script src="timus-cred.js"></script>
<script>
__APP_JS__</script>
</body>
</html>
