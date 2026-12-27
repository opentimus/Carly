<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Project Plan</title>
<style>
__STYLE_CSS__</style>
</head>
<body>
<div class="wrap">
  <header class="masthead">
    <button class="ghost small hidden" id="backBtn" type="button">← Back to project list</button>
    <div class="masthead-top">
      <div class="masthead-lead">
        <h1 id="pageTitle">Project Plan</h1>
        <p class="sub hidden" id="pageSub"></p>
      </div>
      <div class="masthead-actions">
        <span id="status" class="status"></span>
        <button id="import" type="button" class="cta hidden">Import plan</button>
      </div>
    </div>
    <div class="badges plan-badges" id="planBadges">
      <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7q0-2 2-2h5l2 2h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2zM3 11h18"/></svg>Signed projects <b id="badgeProjects" translate="no">—</b></span>
      <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/></svg>Existing plans <b id="badgeWithPlans" translate="no">—</b></span>
      <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>Plan count <b id="badgePlans" translate="no">—</b></span>
      <span class="badge"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M5 8l7-5 7 5M5 16l7 5 7-5"/></svg>Total points <b id="badgePoints" translate="no">—</b></span>
    </div>
    <nav class="tabs" id="homeTabs">
      <div id="projectStatusFilters" class="status-filters" role="group" aria-label="Project status">
        <button type="button" data-status="" aria-pressed="true">All</button>
        <button type="button" data-status="待启动" aria-pressed="false">Not started</button>
        <button type="button" data-status="进行中" aria-pressed="false">In progress</button>
        <button type="button" data-status="已结束" aria-pressed="false">Closed</button>
      </div>
      <label class="search project-search">
        <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 .01 0M15 15l6 6"/></svg>
        <input type="search" id="projectSearch" aria-label="Search projects" placeholder="Search project, ID or delivery unit" autocomplete="off">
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
        <div class="c idx" id="planSelHead" title="Select all / clear plan selection"><span class="idx-no">#</span><input type="checkbox" id="planSelAll" class="sel-box" aria-label="Select all plans in this project"></div>
        <div class="c grab"></div>
        <div class="c del"></div>
        <div class="c task">Task</div>
        <div class="c status">Status</div>
        <div class="c role">Role</div>
        <div class="c point">Points</div>
        <div class="c day">Start</div>
        <div class="c day">End</div>
        <div class="c trackhead" id="timeline"></div>
      </div>
      <div id="rows"></div>
      <div id="empty" class="empty hidden">No plan for this project yet — click "+ Add milestone" below to add milestones and tasks, or use "Import plan" to bring in step items.</div>
      <div class="grid-foot">
        <button id="addMilestone" type="button" class="grid-add hidden" title="Add milestone and tasks">+ Add milestone</button>
      </div>
    </div>
  </section>
</div>
<div id="taskTree" class="task-tree hidden" role="dialog" aria-label="Task levels"></div>
<div id="mask" class="mask hidden" role="dialog" aria-modal="true" aria-labelledby="importTitle">
  <div class="dialog import-dialog">
    <div class="dlg-head import-head">
      <div class="import-title">
        <h2 id="importTitle">Import plan</h2>
        <ol class="import-steps" id="feaSteps" aria-label="Import steps">
          <li data-step="1" class="active"><span class="step-no">1</span>Choose features</li>
          <li data-step="2"><span class="step-no">2</span>Enter milestone</li>
        </ol>
      </div>
      <button id="fea-close" class="icon-close" type="button" aria-label="Close import plan" title="Close">✕</button>
    </div>
    <p id="fea-msg" class="import-msg hidden" role="status"></p>
    <div class="dlg-body" id="fea-body"></div>
    <div class="dlg-foot import-foot">
      <div class="import-foot-right">
        <button id="fea-back" class="ghost sm hidden" type="button">Back</button>
        <button id="fea-next" type="button">Next</button>
        <button id="fea-add" type="button" class="hidden">Confirm import</button>
      </div>
    </div>
  </div>
</div>
<div id="planToast" class="plan-toast hidden" role="status" aria-live="polite"></div>
<div id="planMenu" class="ctx-menu hidden" role="menu" aria-label="Plan actions">
  <div class="ctx-head" id="planMenuHead"></div>
  <button id="planMenuDelete" type="button" class="ctx-danger" role="menuitem">Delete this plan</button>
  <button id="planMenuClear" type="button" role="menuitem">Clear selection</button>
</div>
<!-- Credentials separated from page: gateway address and personal token only live in timus-cred.js (600) in the same directory; this HTML holds no token -->
<script src="timus-cred.js"></script>
<script>
__APP_JS__</script>
</body>
</html>
