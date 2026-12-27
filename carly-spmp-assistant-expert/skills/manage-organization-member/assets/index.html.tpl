<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>__TITLE__</title>
<style>
__STYLE_CSS__</style></head>
<body><main>
<a id="unitLink" href="../organization/">← 返回</a>
<header><div><h1>成员管理</h1><div id="counts" class="tags"></div></div>
<div class="buttons"><button id="add" class="primary" disabled aria-expanded="false" aria-controls="addMemberPanel">＋ 新增成员</button></div></header>
<section id="addMemberPanel" class="member-pop hidden" aria-label="新增成员">
<form id="addMemberForm" novalidate>
<h2>新增成员</h2>
<div id="amTarget" class="member-pop-target hidden"></div>
<div class="fields">
<label id="amOrgField"><span>所属组织</span><select id="amOrg"></select></label>
<label><span>成员</span><select id="amPerson" required></select></label>
<label><span>角色</span><input id="amRole" type="text" placeholder="选填" autocomplete="off"></label>
</div>
<div id="addMemberError" role="alert"></div>
<div class="buttons"><button id="amCancel" type="button">取消</button><button id="amSubmit" class="primary" type="submit">确认添加</button></div>
</form>
</section>
<div id="message" role="status"></div>
<section id="workspace" inert>
<div class="table"><table><thead><tr><th>成员</th><th>所属组织</th><th>角色</th><th>类型</th><th>操作</th></tr></thead><tbody id="rows"></tbody></table></div>
</section>
<dialog id="dialog" aria-labelledby="dialogTitle"><form id="form">
<h2 id="dialogTitle"></h2><div class="fields" id="fields"></div><div id="error" role="alert"></div>
<div class="buttons"><button id="cancel" type="button">取消</button><button id="submit" class="primary">保存</button></div>
</form></dialog>
</main>
<!-- directory-local -->
<script>
__APP_JS__</script></body></html>
