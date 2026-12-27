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
  <button id="backBtn" type="button" class="ghost hidden">← Back to project list</button>
  <h1 id="pageTitle">Quality management</h1>
  <span class="divider hidden" id="titleDivider" aria-hidden="true">/</span>
  <span id="pageSub" class="page-sub hidden"></span>
  <span class="spacer"></span>
</header>

<div class="wrap">
  <div id="toast" class="hidden"></div>

  <section id="homeView">
    <div class="badges" id="homeBadges">
      <div class="badge"><span class="badge-label">Signed project</span><b id="badgeProjects">—</b></div>
      <div class="badge"><span class="badge-label">With defects</span><b id="badgeWithDefects">—</b></div>
      <div class="badge"><span class="badge-label">Total defects</span><b id="badgeDefects">—</b></div>
      <div class="badge"><span class="badge-label">Open defects</span><b id="badgeOpen">—</b></div>
    </div>
    <div class="tabs">
      <div class="status-filters" id="statusFilters" role="group" aria-label="Project status">
        <button type="button" data-status="" aria-pressed="true">All</button>
        <button type="button" data-status="待启动" aria-pressed="false">Not started</button>
        <button type="button" data-status="进行中" aria-pressed="false">In progress</button>
        <button type="button" data-status="已结束" aria-pressed="false">Closed</button>
      </div>
      <label class="search project-search">
        <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 .01 0M15 15l6 6"/></svg>
        <input type="search" id="projectSearch" aria-label="Search projects" placeholder="Search project, ID or delivery unit" autocomplete="off">
      </label>
    </div>
    <div id="projectCards" class="card-grid"></div>
  </section>

  <section id="detailView" class="hidden">
    <div class="detail-bar">
      <span class="conn" id="connBar" role="status">Initializing…</span>
      <div class="legend" id="legend"></div>
      <span class="spacer"></span>
      <button class="primary small" id="btnCreateDefect"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>New defect</button>
    </div>
    <div class="board-scroll"><div class="board" id="board"></div></div>
    <section class="extra hidden" id="unknownBox">
      <div class="extra-head">
        <span>Unrecognized status (<b id="unknownCount">0</b>) — drag it into a status column to fix</span>
        <button class="small ghost" id="btnToggleUnknown">Collapse</button>
      </div>
      <div class="grid-unknown" id="unknownCells"></div>
    </section>
  </section>

  <section id="createView" class="create-page hidden">
    <div class="create-head">
      <button class="ghost small" id="btnBackCreate" type="button">← Back to defect board</button>
      <h2 id="createTitle" tabindex="-1">New defect</h2>
      <span class="page-sub" id="createSub"></span>
    </div>

    <div class="create-split">
      <section class="create-pane tasks-pane" aria-label="All tasks">
        <div class="ct-bar">
          <b>All tasks</b>
          <span class="ct-sum" id="createTaskCount"></span>
          <span class="spacer"></span>
          <label class="search task-search">
            <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 .01 0M15 15l6 6"/></svg>
            <input type="search" id="createSearch" aria-label="Search tasks" placeholder="Search tasks, modules, structures" autocomplete="off">
          </label>
        </div>
        <div class="task-list" id="createTaskList" role="group" aria-label="Task list"></div>
      </section>

      <section class="create-pane draft-pane" aria-label="Defect drafts">
        <div class="ct-bar">
          <b id="createTaskTitle">Defect drafts</b>
          <span class="ct-sum" id="createSummary">0 tasks selected · 0 to create</span>
          <span class="spacer"></span>
          <button class="ghost small" id="btnClearRows" type="button">Clear</button>
        </div>
        <div class="draft-cols" aria-hidden="true"><span>Task</span><span>Severity</span><span>Defect</span><span></span></div>
        <div class="defect-rows" id="defectRows"></div>
        <div class="draft-foot">
          <span class="hint" id="createHint"></span>
          <span class="spacer"></span>
          <button class="ghost" id="btnCloseCreate">Cancel</button>
          <button class="primary" id="btnSubmitCreate">Create</button>
        </div>
      </section>
    </div>
  </section>
</div>

<div class="detail-mask hidden" id="detailMask">
  <aside class="detail-drawer" role="dialog" aria-modal="true" aria-labelledby="detailTitle">
    <div class="detail-head">
      <div class="detail-head-text">
        <b id="detailTitle">Defect details</b>
        <span class="detail-sub" id="detailSub"></span>
      </div>
      <button class="drawer-close" id="btnCloseDetail" aria-label="Close">×</button>
    </div>
    <div class="detail-body" id="detailBody"></div>
    <div class="detail-foot">
      <button class="ghost" id="btnCancelDetail">Cancel</button>
      <button class="primary" id="btnSaveDetail">Save</button>
    </div>
  </aside>
</div>

<script src="timus-cred.js"></script>
<script>
__APP_JS__</script>
</body>
</html>
