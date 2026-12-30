<!doctype html>
<!-- Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司) | SPDX-License-Identifier: Apache-2.0 -->
<html lang="zh-CN">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>__TITLE__</title>
<style>
__STYLE_CSS__</style>
</head>
<body><main>
<header id="pageHeader"><div><h1>Organization management</h1><div id="counts" class="tags">Delivery units of each project group</div></div><div class="buttons"><button class="primary" id="add" disabled aria-expanded="false" aria-controls="createPanel">＋ New organization</button></div></header>
<section id="createPanel" class="inline-panel hidden" aria-label="New organization">
<form id="createForm" novalidate>
<div class="inline-head"><h2 id="orgPanelTitle">New organization</h2><span class="sub" id="orgPanelSub">Fill in the following; the name is required and unique.</span></div>
<div class="fields" id="createFields">
<label><span id="orgNameLabel">Organization name</span><input id="cName" required placeholder="Enter organization name" autocomplete="off"></label>
<label>Owner<select id="cOwner"></select></label>
<label>Note<textarea id="cNote" rows="2" placeholder="Optional"></textarea></label>
</div>
<div id="createError" role="alert"></div>
<div class="buttons"><button id="createCancel" type="button">Cancel</button><button id="createSubmit" class="primary" type="submit">New organization</button></div>
</form>
</section>
<div id="message" role="status"></div>
<section id="workspace" inert>
<div id="orgsView">
<div class="bar"><input id="search" type="search" placeholder="Search organization name" aria-label="Search organizations"></div>
<div id="cards"></div>
</div>
<section id="membersView" class="hidden">
<div class="member-toolbar">
<button type="button" id="backOrg" class="back-link">← Back to organizations</button>
<button class="primary" id="addMember" disabled aria-expanded="false">＋ New member</button>
</div>
<div class="member-table-wrap"><table class="member-table"><thead><tr><th>Member</th><th>Role</th><th>Type</th><th class="col-actions">Actions</th></tr></thead><tbody id="rows"></tbody></table></div>
</section>
</section>
<dialog id="dialog" aria-labelledby="dialogTitle"><form id="form">
<h2 id="dialogTitle"></h2><div class="fields" id="fields"></div><div id="error" role="alert"></div>
<div class="buttons"><button id="cancel" type="button">Cancel</button><button id="submit" class="primary">Save</button></div>
</form></dialog>
</main>
<!-- directory-local -->
<script>
__APP_JS__</script></body></html>
