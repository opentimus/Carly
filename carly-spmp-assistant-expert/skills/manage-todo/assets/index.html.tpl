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
<div class="wrap">
  <div class="toolbar">
    <h1><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="4"/><path d="M8 9v6m4-6v3m4-3v4"/></svg>待办看板<span id="total"></span></h1>
    <div class="tb-right">
      <span class="conn" id="connBar">初始化…</span>
      <select class="unit-select" id="unitFilter" aria-label="按组织单元筛选"></select>
    </div>
  </div>
  <div id="toast" class="hidden"></div>
  <div class="board-scroll"><div class="board" id="board"></div></div>
  <section class="extra hidden" id="unknownBox">
    <div class="extra-head">
      <span>未识别状态（<b id="unknownCount">0</b>）— 拖到状态列即可修正</span>
      <button class="small ghost" id="btnToggleUnknown">收起</button>
    </div>
    <div class="grid-unknown" id="unknownCells"></div>
  </section>
</div>
<dialog id="creator" aria-labelledby="createTitle">
  <header><h2 id="createTitle">创建待办</h2><button id="dismiss" aria-label="关闭">×</button></header>
  <section id="editor">
    <label>组织单元<select id="draftUnit"></select></label>
    <div id="draftRows"></div>
    <button id="appendDraft">＋ 添加待办</button>
  </section>
  <footer><div role="status" id="feedback"></div>
    <div class="spread"><span id="selectedCount"></span><button id="cancelCreate">取消</button>
    <button id="submitDrafts" class="create-primary">确认创建</button></div>
  </footer>
</dialog>
<div id="quickCreate" class="quick-create hidden" role="dialog" aria-label="新增待办">
  <form id="quickForm">
    <div class="qc-head"><b>新增待办</b><button type="button" id="qcClose" aria-label="关闭">×</button></div>
    <div class="qc-who" id="qcWho"></div>
    <input id="qcTask" type="text" placeholder="输入待办内容" autocomplete="off">
    <div class="qc-prio" id="qcPrio" role="radiogroup" aria-label="优先级">
      <label><input type="radio" name="qcPriority" value="低"><span>低</span></label>
      <label><input type="radio" name="qcPriority" value="中" checked><span>中</span></label>
      <label><input type="radio" name="qcPriority" value="高"><span>高</span></label>
    </div>
    <div id="qcError" role="alert"></div>
    <div class="qc-actions"><button type="button" id="qcCancel">取消</button><button type="submit" id="qcSubmit" class="create-primary">创建</button></div>
  </form>
</div>
<script src="timus-cred.js"></script>
<script>
__APP_JS__</script>
</body>
</html>
