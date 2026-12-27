<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>__TITLE__</title>
<style>
__STYLE_CSS__</style>
</head>
<body><main>
<header><div><h1>组织管理</h1><div id="counts" class="tags"></div></div><div class="buttons"><button class="primary" id="add" disabled aria-expanded="false" aria-controls="createPanel">＋ 新建组织</button></div></header>
<section id="createPanel" class="inline-panel hidden" aria-label="新建组织">
<form id="createForm" novalidate>
<div class="inline-head"><h2 id="orgPanelTitle">新建组织</h2><span class="sub" id="orgPanelSub">填写以下信息，名称必填且唯一。</span></div>
<div class="fields" id="createFields">
<label><span id="orgNameLabel">组织名称</span><input id="cName" required placeholder="填写组织名称" autocomplete="off"></label>
<label>负责人<select id="cOwner"></select></label>
<label>备注<textarea id="cNote" rows="2" placeholder="选填"></textarea></label>
</div>
<div id="createError" role="alert"></div>
<div class="buttons"><button id="createCancel" type="button">取消</button><button id="createSubmit" class="primary" type="submit">新建组织</button></div>
</form>
</section>
<div id="message" role="status"></div>
<section id="workspace" inert>
<div class="bar"><input id="search" type="search" placeholder="搜索组织名称、编号或负责人" aria-label="搜索组织"></div>
<div id="cards"></div></section>
<dialog id="dialog" aria-labelledby="dialogTitle"><form id="form">
<h2 id="dialogTitle"></h2><div class="fields" id="fields"></div><div id="error" role="alert"></div>
<div class="buttons"><button id="cancel" type="button">取消</button><button id="submit" class="primary">保存</button></div>
</form></dialog>
</main>
<!-- directory-local -->
<script>
__APP_JS__</script></body></html>
