<!doctype html>
<!-- Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司) | SPDX-License-Identifier: Apache-2.0 -->
<html lang="zh-CN">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>__TITLE__</title>
<style>
__STYLE_CSS__</style></head>
<body><main>
<a id="unitLink" href="../organization/">← Back</a>
<header><div><h1>Members</h1><div id="counts" class="tags"></div></div>
<div class="buttons"><button id="add" class="primary" disabled aria-expanded="false" aria-controls="addMemberPanel">＋ New member</button></div></header>
<section id="addMemberPanel" class="member-pop hidden" aria-label="New member">
<form id="addMemberForm" novalidate>
<h2>New member</h2>
<div id="amTarget" class="member-pop-target hidden"></div>
<div class="fields">
<label id="amOrgField"><span>Organization</span><select id="amOrg"></select></label>
<label><span>Member</span><select id="amPerson" required></select></label>
<label><span>Role</span><input id="amRole" type="text" placeholder="Optional" autocomplete="off"></label>
</div>
<div id="addMemberError" role="alert"></div>
<div class="buttons"><button id="amCancel" type="button">Cancel</button><button id="amSubmit" class="primary" type="submit">Confirm add</button></div>
</form>
</section>
<div id="message" role="status"></div>
<section id="workspace" inert>
<div class="table"><table><thead><tr><th>Member</th><th>Organization</th><th>Role</th><th>Type</th><th>Actions</th></tr></thead><tbody id="rows"></tbody></table></div>
</section>
<dialog id="dialog" aria-labelledby="dialogTitle"><form id="form">
<h2 id="dialogTitle"></h2><div class="fields" id="fields"></div><div id="error" role="alert"></div>
<div class="buttons"><button id="cancel" type="button">Cancel</button><button id="submit" class="primary">Save</button></div>
</form></dialog>
</main>
<!-- directory-local -->
<script>
__APP_JS__</script></body></html>
