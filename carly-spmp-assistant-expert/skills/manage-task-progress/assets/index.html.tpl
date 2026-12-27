<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Task progress</title>
<style>
__STYLE_CSS__</style>
</head>
<body>
<header>
  <button id="backBtn" type="button" class="ghost hidden">← Back to project list</button>
  <h1 id="pageTitle">Task progress</h1>
  <span class="divider hidden" id="titleDivider" aria-hidden="true">/</span>
  <span id="pageSub" class="page-sub hidden"></span>
  <span class="spacer"></span>
  <button id="import" type="button" class="hidden"><svg viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>Import plan  </button>
</header>

<div id="warn" class="warn hidden"></div>

<section id="homeView">
  <div class="badges" id="homeBadges">
    <div class="badge"><span class="badge-label">Signed projects</span><b id="badgeProjects" translate="no">—</b></div>
    <div class="badge"><span class="badge-label">Projects with progress</span><b id="badgeWithTasks" translate="no">—</b></div>
    <div class="badge"><span class="badge-label">Task count</span><b id="badgeTasks" translate="no">—</b></div>
    <div class="badge"><span class="badge-label">Total points</span><b id="badgePoints" translate="no">—</b></div>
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
<div class="subbar">
  <div class="seg" id="viewSeg">
    <button type="button" class="seg-btn active" data-view="gantt"><svg viewBox="0 0 24 24"><path d="M3 5h9M8 12h12M5 19h10" stroke-width="3"/></svg>Gantt</button>
    <button type="button" class="seg-btn" data-view="board"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="11" rx="2"/></svg>Cards</button>
  </div>
  <span class="spacer"></span>
  <span class="count" id="count"></span>
</div>

<div id="scroll">
  <div id="inner">
    <div class="head">
      <div class="h-idx" id="taskSelHead" title="Select all / clear task selection"><span class="idx-no">#</span><input type="checkbox" id="taskSelAll" class="sel-box" aria-label="Select all tasks in this project"></div>
      <div class="h-task">Task</div>
      <div class="h-status">Status</div>
      <div class="h-role">Role</div>
      <div class="h-who">Owner</div>
      <div class="h-pt">Points</div>
      <div class="h-time">
        <div class="months" id="months"></div>
        <div class="days" id="days"></div>
      </div>
    </div>
    <div class="grid-bg" id="gridBg"></div>
    <div class="rows" id="gantt-rows"></div>
  </div>
</div>

<div id="board"></div>

<div class="key">  <div class="legend" id="legendStatus" title="Bar color shows task status">
    <span class="lg-title">Status</span>
  </div>
  <div class="legend" title="Left stripe shows risk level">
    <span class="lg-title">Risk</span>
    <span><i class="lg-cap risk-high"></i>High risk</span>
    <span><i class="lg-cap risk-mid"></i>Medium risk</span>
    <span><i class="lg-cap risk-normal"></i>Normal</span>
  </div></div>

<div id="taskSelBar" class="sel-bar hidden" role="toolbar" aria-label="Selected task actions">
  <span id="taskSelCount" class="sel-count">0 selected</span>
  <button id="taskSelDelete" type="button" class="sel-danger">Delete</button>
  <button id="taskSelClear" type="button" class="sel-ghost">Clear selection</button>
</div>
<div id="taskToast" class="task-toast hidden" role="status" aria-live="polite"></div>
</section>

<div id="taskMenu" class="ctx-menu hidden" role="menu" aria-label="Task actions">
  <div class="ctx-head" id="taskMenuHead"></div>
  <button id="taskMenuDelete" type="button" class="ctx-danger" role="menuitem">Delete record…</button>
  <button id="taskMenuClear" type="button" role="menuitem">Clear selection</button>
</div>

<!-- Delete task progress: compact dropdown popover, delete directly after confirm -->
<div id="delTasksPop" class="del-pop hidden" role="dialog" aria-labelledby="delTasksTitle">
  <div class="del-pop-main">
    <span id="delTasksTitle" class="del-pop-title"></span>
    <span class="del-pop-hint">Only task progress is deleted. This cannot be undone.</span>
  </div>
  <div class="del-pop-actions">
    <span id="delTasksStatus" class="del-pop-status" aria-live="polite"></span>
    <button id="delTasksCancel" type="button" class="del-pop-cancel">Cancel</button>
    <button id="delTasksOk" type="button" class="del-pop-ok">Delete</button>
  </div>
</div>

<div id="taskTree" class="task-tree hidden" role="dialog" aria-label="Task levels"></div>

<!-- Click outside drawer to close -->
<div id="drawerScrim" class="drawer-scrim hidden"></div>

<!-- Task detail drawer: card info + defect list combined, slides out from right; click status to switch immediately -->
<aside id="bugDrawer" class="bug-drawer hidden" role="dialog" aria-label="Task details">
  <div class="bug-head">
    <div class="bug-head-text">
      <b id="bugTitle">Task details</b>
      <span id="editSub"></span>
    </div>
    <button id="bugClose" class="ghost" type="button" aria-label="Close">×</button>
  </div>
  <div class="drawer-body">
    <section class="drawer-sec">
      <h3 class="drawer-sec-h">Card info</h3>
      <div class="card-form">
        <span class="form-label">Milestone</span><span class="form-value" id="eMile"></span>
        <div class="task-fields" id="taskFields"></div>
        <span class="form-label">Task status</span><button id="eStatus" type="button" class="status-pill clickable"></button>
        <label for="ePoint">Points</label>
        <div class="point-row">
          <input id="ePoint" type="number" step="0.01" min="0">
          <div class="point-actions hidden" id="pointActions">
            <button id="editCancel" class="ghost" type="button">Revert</button>
            <button id="editSave" type="button">Save</button>
          </div>
        </div>
        <span class="form-label">Dates</span><span class="form-value" id="eDates"></span>
        <span class="form-label">Role</span><span class="form-value" id="eRole"></span>
        <span class="form-label">Owner</span><span class="form-value" id="eOwner"></span>
        <span class="form-label">Risk</span><span class="form-value" id="eRisk"></span>
      </div>
    </section>
    <section class="drawer-sec">
      <h3 class="drawer-sec-h">Defects <span id="bugMeta" class="drawer-sec-meta"></span></h3>
      <div class="bug-list" id="bugList"></div>
      <p class="bug-tip">Click a defect status tag to cycle it: Not started → In progress → Done. Accepted defects are not listed.</p>
    </section>
  </div>
</aside>

<!-- Import plan: standalone full-screen page (not modal); list shows project plan read-only, import by checking only -->
<div id="importPage" class="page hidden">
  <header class="page-head">
    <button id="importBack" class="ghost" type="button">← Back to Gantt</button>
    <div class="page-title">
      <h1>Project Plan</h1>
      <span class="page-sub" id="importProj"></span>
    </div>
    <span class="spacer"></span>
    <button id="importConfirm" type="button">Import to task progress</button>
  </header>

  <div class="page-bar">
    <span id="importSummary" class="muted"></span>
    <span id="importStatus" class="status"></span>
    <span class="spacer"></span>
    <button id="planClearSel" class="ghost" type="button" title="Clear current selection">Clear selection</button>
  </div>

  <div class="plan-table-wrap">
    <div class="plan-table" id="planTable">
      <div class="pt-head">
        <div class="pt-cb"></div>
        <div class="pt-idx">#</div>
        <div class="pt-task-cell">Task</div>
        <div class="pt-role">Role</div>
        <div class="pt-pt-cell">Points</div>
        <div class="pt-track" id="planTrackHead"></div>
      </div>
      <div id="planRows"></div>
    </div>
  </div>

  <div class="page-foot">
    <span class="muted">The list is read-only; only timeline bars can be dragged left/right or stretched at both ends to change start/end days, and releasing saves. Check milestones and tasks, then click "Import to task progress" at top right; make other plan changes on the Project plan page.</span>
  </div>
</div>

<!-- Import to task progress: confirm dialog (pick date for day 1 then write) -->
<div id="importDateOverlay" class="overlay hidden">
  <div class="panel plan-panel" role="dialog" aria-modal="true" aria-labelledby="importDateTitle">
    <div class="pl-head">
      <h2 id="importDateTitle">Import to task progress</h2>
    </div>
    <p class="import-date-tip">Selected plans will be written to task progress. Pick the real date for "day 1"; unscheduled plans are saved with that date.</p>
    <div class="pl-form">
      <div class="fld">
        <label for="startDate">Date for day 1</label>
        <input id="startDate" type="date" value="__START_DATE__">
      </div>
    </div>
    <div class="pl-actions">
      <button id="importDateCancel" class="pl-text" type="button">Cancel</button>
      <button id="importGo" class="pl-primary" type="button">Confirm import</button>
    </div>
  </div>
</div>

<!-- Add task: inline card expanded below the matching "+ Add" row; only cancel collapses it -->
<div id="addTaskCard" class="add-task-card hidden" role="region" aria-label="Add task">
  <div class="add-task-card-head"><b id="addTaskTitle">Add task</b><span class="add-task-mile" id="addTaskMile"></span></div>
  <div class="add-task-fields">
    <label class="add-task-field add-task-field-task"><span>Task</span><input id="aTask" type="text" placeholder="Required, e.g. mobile login" autocomplete="off"></label>
    <label class="add-task-field"><span>Role</span><input id="aRole" type="text" placeholder="Optional" autocomplete="off"></label>
    <label class="add-task-field add-task-field-num"><span>Points</span><input id="aPoint" type="number" step="0.01" min="0" placeholder="0"></label>
    <label class="add-task-field add-task-field-date"><span>Start</span><input id="aStart" type="date"></label>
    <label class="add-task-field add-task-field-date"><span>End</span><input id="aEnd" type="date"></label>
  </div>
  <div class="add-task-card-foot">
    <span id="addTaskStatus" class="status" aria-live="polite"></span>
    <button id="addTaskCancel" class="add-task-cancel" type="button">Cancel</button>
    <button id="addTaskSave" class="add-task-save" type="button">Add</button>
  </div>
</div>

<!-- Plan item edit -->
<div id="planEditOverlay" class="overlay hidden">
  <div class="panel plan-panel" role="dialog" aria-modal="true" aria-labelledby="planEditTitle">
    <div class="pl-head">
      <h2 id="planEditTitle">Edit plan</h2>
    </div>
    <div class="pl-form">
      <div class="fld full">
        <label for="pMile">Milestone</label>
        <input id="pMile" type="text" placeholder="Optional">
      </div>
      <div class="fld full">
        <label for="pTask">Task</label>
        <input id="pTask" type="text" placeholder="Required, e.g. mobile login">
      </div>
      <div class="fld">
        <label for="pRole">Role</label>
        <input id="pRole" type="text" placeholder="Optional">
      </div>
      <div class="fld">
        <label for="pPoint">Points</label>
        <input id="pPoint" type="number" step="0.01" min="0" placeholder="0">
      </div>
      <div class="fld">
        <label for="pDayStart">Start day</label>
        <input id="pDayStart" type="number" step="1" min="1" placeholder="Leave blank for unscheduled">
      </div>
      <div class="fld">
        <label for="pDayEnd">End day</label>
        <input id="pDayEnd" type="number" step="1" min="1" placeholder="Leave blank for unscheduled">
      </div>
    </div>
    <div class="pl-actions">
      <button id="planEditCancel" class="pl-text" type="button">Cancel</button>
      <button id="planEditSave" class="pl-primary" type="button">Save</button>
    </div>
  </div>
</div>

<!-- Batch import plan: upload CSV / TSV / JSON, preview and validate, then write to "Project Plan" table one by one -->
<div id="batchOverlay" class="overlay hidden">
  <div class="panel wide">
    <h2>Bulk import plans</h2>
    <div class="batch-drop" id="batchDrop">
      <input id="batchFile" type="file" accept=".csv,.tsv,.txt,.json" hidden>
      <button id="batchPick" class="ghost" type="button">Choose file</button>
      <span class="name" id="batchFileName">No file selected (you can also drop one here)</span>
      <button id="batchTpl" class="ghost" type="button">Download template</button>
    </div>
    <div class="batch-preview" id="batchPreview">
      <div class="bp-empty">Drop or choose a CSV / TSV / JSON file to preview and validate<br>Columns: milestone, task, role, points, start day, end day (role and last three optional)</div>
    </div>
    <div class="batch-sum" id="batchSummary"></div>
    <div class="actions">
      <button id="batchCancel" class="ghost" type="button">Cancel</button>
      <button id="batchWrite" type="button" disabled>Write 0 rows</button>
    </div>
  </div>
</div>

<script src="timus-cred.js"></script>
<script>
__APP_JS__</script>
</body>
</html>
