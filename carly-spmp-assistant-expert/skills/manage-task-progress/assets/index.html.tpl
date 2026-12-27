<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>任务进度</title>
<style>
__STYLE_CSS__</style>
</head>
<body>
<header>
  <button id="backBtn" type="button" class="ghost hidden">← 返回项目列表</button>
  <h1 id="pageTitle">任务进度</h1>
  <span class="divider hidden" id="titleDivider" aria-hidden="true">/</span>
  <span id="pageSub" class="page-sub hidden"></span>
  <span class="spacer"></span>
  <button id="import" type="button" class="hidden"><svg viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>导入计划  </button>
</header>

<div id="warn" class="warn hidden"></div>

<section id="homeView">
  <div class="badges" id="homeBadges">
    <div class="badge"><span class="badge-label">签约项目</span><b id="badgeProjects">—</b></div>
    <div class="badge"><span class="badge-label">有进度项目</span><b id="badgeWithTasks">—</b></div>
    <div class="badge"><span class="badge-label">任务条数</span><b id="badgeTasks">—</b></div>
    <div class="badge"><span class="badge-label">总估点</span><b id="badgePoints">—</b></div>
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
<div class="subbar">
  <div class="seg" id="viewSeg">
    <button type="button" class="seg-btn active" data-view="gantt"><svg viewBox="0 0 24 24"><path d="M3 5h9M8 12h12M5 19h10" stroke-width="3"/></svg>甘特图</button>
    <button type="button" class="seg-btn" data-view="board"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="11" rx="2"/></svg>卡片</button>
  </div>
  <span class="spacer"></span>
  <span class="count" id="count"></span>
</div>

<div id="scroll">
  <div id="inner">
    <div class="head">
      <div class="h-idx" id="taskSelHead" title="全选 / 取消全选当前项目任务"><span class="idx-no">#</span><input type="checkbox" id="taskSelAll" class="sel-box" aria-label="全选当前项目任务"></div>
      <div class="h-task">任务</div>
      <div class="h-status">状态</div>
      <div class="h-role">角色</div>
      <div class="h-who">负责人</div>
      <div class="h-pt">估点</div>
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

<div class="key">  <div class="legend" id="legendStatus" title="主体颜色表示任务状态">
    <span class="lg-title">状态</span>
  </div>
  <div class="legend" title="左端色条表示风险等级">
    <span class="lg-title">风险</span>
    <span><i class="lg-cap risk-high"></i>高风险</span>
    <span><i class="lg-cap risk-mid"></i>中风险</span>
    <span><i class="lg-cap risk-normal"></i>正常</span>
  </div></div>

<div id="taskSelBar" class="sel-bar hidden" role="toolbar" aria-label="已选任务操作">
  <span id="taskSelCount" class="sel-count">已选 0 条</span>
  <button id="taskSelDelete" type="button" class="sel-danger">删除</button>
  <button id="taskSelClear" type="button" class="sel-ghost">取消选择</button>
</div>
<div id="taskToast" class="task-toast hidden" role="status" aria-live="polite"></div>
</section>

<div id="taskMenu" class="ctx-menu hidden" role="menu" aria-label="任务操作">
  <div class="ctx-head" id="taskMenuHead"></div>
  <button id="taskMenuDelete" type="button" class="ctx-danger" role="menuitem">删除记录…</button>
  <button id="taskMenuClear" type="button" role="menuitem">取消选择</button>
</div>

<!-- Delete task progress: compact dropdown popover, delete directly after confirm -->
<div id="delTasksPop" class="del-pop hidden" role="dialog" aria-labelledby="delTasksTitle">
  <div class="del-pop-main">
    <span id="delTasksTitle" class="del-pop-title"></span>
    <span class="del-pop-hint">仅删除任务进度，不可恢复</span>
  </div>
  <div class="del-pop-actions">
    <span id="delTasksStatus" class="del-pop-status" aria-live="polite"></span>
    <button id="delTasksCancel" type="button" class="del-pop-cancel">取消</button>
    <button id="delTasksOk" type="button" class="del-pop-ok">删除</button>
  </div>
</div>

<div id="taskTree" class="task-tree hidden" role="dialog" aria-label="任务分级"></div>

<!-- Click outside drawer to close -->
<div id="drawerScrim" class="drawer-scrim hidden"></div>

<!-- Task detail drawer: card info + defect list combined, slides out from right; click status to switch immediately -->
<aside id="bugDrawer" class="bug-drawer hidden" role="dialog" aria-label="任务详情">
  <div class="bug-head">
    <div class="bug-head-text">
      <b id="bugTitle">任务详情</b>
      <span id="editSub"></span>
    </div>
    <button id="bugClose" class="ghost" type="button" aria-label="关闭">×</button>
  </div>
  <div class="drawer-body">
    <section class="drawer-sec">
      <h3 class="drawer-sec-h">卡片信息</h3>
      <div class="card-form">
        <span class="form-label">里程碑</span><span class="form-value" id="eMile"></span>
        <div class="task-fields" id="taskFields"></div>
        <span class="form-label">任务状态</span><button id="eStatus" type="button" class="status-pill clickable"></button>
        <label for="ePoint">估点</label>
        <div class="point-row">
          <input id="ePoint" type="number" step="0.01" min="0">
          <div class="point-actions hidden" id="pointActions">
            <button id="editCancel" class="ghost" type="button">还原</button>
            <button id="editSave" type="button">保存</button>
          </div>
        </div>
        <span class="form-label">起止日期</span><span class="form-value" id="eDates"></span>
        <span class="form-label">角色</span><span class="form-value" id="eRole"></span>
        <span class="form-label">负责人</span><span class="form-value" id="eOwner"></span>
        <span class="form-label">风险</span><span class="form-value" id="eRisk"></span>
      </div>
    </section>
    <section class="drawer-sec">
      <h3 class="drawer-sec-h">缺陷 <span id="bugMeta" class="drawer-sec-meta"></span></h3>
      <div class="bug-list" id="bugList"></div>
      <p class="bug-tip">点击缺陷状态标签可循环切换状态：待启动 → 处理中 → 已完成。已验收的缺陷不在列表中。</p>
    </section>
  </div>
</aside>

<!-- Import plan: standalone full-screen page (not modal); list shows project plan read-only, import by checking only -->
<div id="importPage" class="page hidden">
  <header class="page-head">
    <button id="importBack" class="ghost" type="button">← 返回甘特</button>
    <div class="page-title">
      <h1>项目计划</h1>
      <span class="page-sub" id="importProj"></span>
    </div>
    <span class="spacer"></span>
    <button id="importConfirm" type="button">导入到任务进度</button>
  </header>

  <div class="page-bar">
    <span id="importSummary" class="muted"></span>
    <span id="importStatus" class="status"></span>
    <span class="spacer"></span>
    <button id="planClearSel" class="ghost" type="button" title="清空当前勾选">清空选择</button>
  </div>

  <div class="plan-table-wrap">
    <div class="plan-table" id="planTable">
      <div class="pt-head">
        <div class="pt-cb"></div>
        <div class="pt-idx">#</div>
        <div class="pt-task-cell">任务</div>
        <div class="pt-role">角色</div>
        <div class="pt-pt-cell">估点</div>
        <div class="pt-track" id="planTrackHead"></div>
      </div>
      <div id="planRows"></div>
    </div>
  </div>

  <div class="page-foot">
    <span class="muted">列表只读；仅时间轴上的时间条可左右拖动或拉伸两端调整起止天数，松手即保存。勾选里程碑与任务后点击右上角「导入到任务进度」；其他计划修改请到项目计划页操作。</span>
  </div>
</div>

<!-- Import to task progress: confirm dialog (pick date for day 1 then write) -->
<div id="importDateOverlay" class="overlay hidden">
  <div class="panel plan-panel" role="dialog" aria-modal="true" aria-labelledby="importDateTitle">
    <div class="pl-head">
      <h2 id="importDateTitle">导入到任务进度</h2>
    </div>
    <p class="import-date-tip">把勾选的计划写入任务进度，请指定这批计划「第 1 天」对应的实际日期；未排期的计划按第 1 天日期落库。</p>
    <div class="pl-form">
      <div class="fld">
        <label for="startDate">第 1 天对应日期</label>
        <input id="startDate" type="date" value="__START_DATE__">
      </div>
    </div>
    <div class="pl-actions">
      <button id="importDateCancel" class="pl-text" type="button">取消</button>
      <button id="importGo" class="pl-primary" type="button">确认导入</button>
    </div>
  </div>
</div>

<!-- Add task: inline card expanded below the matching "+ Add" row; only cancel collapses it -->
<div id="addTaskCard" class="add-task-card hidden" role="region" aria-label="添加任务">
  <div class="add-task-card-head"><b id="addTaskTitle">添加任务</b><span class="add-task-mile" id="addTaskMile"></span></div>
  <div class="add-task-fields">
    <label class="add-task-field add-task-field-task"><span>任务</span><input id="aTask" type="text" placeholder="必填，例如：手机号登录" autocomplete="off"></label>
    <label class="add-task-field"><span>角色</span><input id="aRole" type="text" placeholder="选填" autocomplete="off"></label>
    <label class="add-task-field add-task-field-num"><span>估点</span><input id="aPoint" type="number" step="0.01" min="0" placeholder="0"></label>
    <label class="add-task-field add-task-field-date"><span>开始</span><input id="aStart" type="date"></label>
    <label class="add-task-field add-task-field-date"><span>结束</span><input id="aEnd" type="date"></label>
  </div>
  <div class="add-task-card-foot">
    <span id="addTaskStatus" class="status" aria-live="polite"></span>
    <button id="addTaskCancel" class="add-task-cancel" type="button">取消</button>
    <button id="addTaskSave" class="add-task-save" type="button">添加</button>
  </div>
</div>

<!-- Plan item edit -->
<div id="planEditOverlay" class="overlay hidden">
  <div class="panel plan-panel" role="dialog" aria-modal="true" aria-labelledby="planEditTitle">
    <div class="pl-head">
      <h2 id="planEditTitle">编辑计划</h2>
    </div>
    <div class="pl-form">
      <div class="fld full">
        <label for="pMile">里程碑</label>
        <input id="pMile" type="text" placeholder="选填">
      </div>
      <div class="fld full">
        <label for="pTask">任务</label>
        <input id="pTask" type="text" placeholder="必填，例如：手机号登录">
      </div>
      <div class="fld">
        <label for="pRole">角色</label>
        <input id="pRole" type="text" placeholder="选填">
      </div>
      <div class="fld">
        <label for="pPoint">估点</label>
        <input id="pPoint" type="number" step="0.01" min="0" placeholder="0">
      </div>
      <div class="fld">
        <label for="pDayStart">第几天开始</label>
        <input id="pDayStart" type="number" step="1" min="1" placeholder="留空表示未排期">
      </div>
      <div class="fld">
        <label for="pDayEnd">第几天结束</label>
        <input id="pDayEnd" type="number" step="1" min="1" placeholder="留空表示未排期">
      </div>
    </div>
    <div class="pl-actions">
      <button id="planEditCancel" class="pl-text" type="button">取消</button>
      <button id="planEditSave" class="pl-primary" type="button">保存</button>
    </div>
  </div>
</div>

<!-- Batch import plan: upload CSV / TSV / JSON, preview and validate, then write to "Project Plan" table one by one -->
<div id="batchOverlay" class="overlay hidden">
  <div class="panel wide">
    <h2>批量导入计划</h2>
    <div class="batch-drop" id="batchDrop">
      <input id="batchFile" type="file" accept=".csv,.tsv,.txt,.json" hidden>
      <button id="batchPick" class="ghost" type="button">选择文件</button>
      <span class="name" id="batchFileName">未选择文件（也可拖入到这里）</span>
      <button id="batchTpl" class="ghost" type="button">下载模板</button>
    </div>
    <div class="batch-preview" id="batchPreview">
      <div class="bp-empty">拖入或选择 CSV / TSV / JSON 文件，在此预览与校验<br>列：里程碑、任务、角色、估点、第几天开始、第几天结束（角色和后三列可留空）</div>
    </div>
    <div class="batch-sum" id="batchSummary"></div>
    <div class="actions">
      <button id="batchCancel" class="ghost" type="button">取消</button>
      <button id="batchWrite" type="button" disabled>写入 0 条</button>
    </div>
  </div>
</div>

<script src="timus-cred.js"></script>
<script>
__APP_JS__</script>
</body>
</html>
