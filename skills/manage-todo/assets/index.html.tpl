<!DOCTYPE html>
<!-- Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司) | SPDX-License-Identifier: Apache-2.0 -->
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
    <div class="tb-left">
      <h1><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="4"/><path d="M8 9v6m4-6v3m4-3v4"/></svg>Todo board<span id="total"></span></h1>
      <p class="tb-sub">Execution view of todo tasks across project groups</p>
    </div>
    <div class="tb-right">
      <span class="conn" id="connBar">Initializing…</span>
      <select class="unit-select" id="unitFilter" aria-label="Filter by organization unit"></select>
    </div>
  </div>
  <div id="toast" class="hidden"></div>
  <div class="board-scroll"><div class="board" id="board"></div></div>
  <section class="extra hidden" id="unknownBox">
    <div class="extra-head">
      <span>Unrecognized status (<b id="unknownCount">0</b>) — drag it into a status column to fix</span>
      <button class="small ghost" id="btnToggleUnknown">Collapse</button>
    </div>
    <div class="grid-unknown" id="unknownCells"></div>
  </section>
</div>
<dialog id="creator" aria-labelledby="createTitle">
  <header><h2 id="createTitle">Create todo</h2><button id="dismiss" aria-label="Close">×</button></header>
  <section id="editor">
    <label>Organization unit<select id="draftUnit"></select></label>
    <div id="draftRows"></div>
    <button id="appendDraft">＋ Add todo</button>
  </section>
  <footer><div role="status" id="feedback"></div>
    <div class="spread"><span id="selectedCount"></span><button id="cancelCreate">Cancel</button>
    <button id="submitDrafts" class="create-primary">Confirm create</button></div>
  </footer>
</dialog>
<div id="quickCreate" class="quick-create hidden" role="dialog" aria-label="New todo">
  <form id="quickForm">
    <div class="qc-head"><b>New todo</b><button type="button" id="qcClose" aria-label="Close">×</button></div>
    <div class="qc-who" id="qcWho"></div>
    <input id="qcTask" type="text" placeholder="Enter todo text" autocomplete="off">
    <div class="qc-prio" id="qcPrio" role="radiogroup" aria-label="Priority">
      <label><input type="radio" name="qcPriority" value="低"><span>Low</span></label>
      <label><input type="radio" name="qcPriority" value="中" checked><span>Medium</span></label>
      <label><input type="radio" name="qcPriority" value="高"><span>High</span></label>
    </div>
    <div id="qcError" role="alert"></div>
    <div class="qc-actions"><button type="button" id="qcCancel">Cancel</button><button type="submit" id="qcSubmit" class="create-primary">Create</button></div>
  </form>
</div>
<script src="timus-cred.js"></script>
<script>
__APP_JS__</script>
</body>
</html>
