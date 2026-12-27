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
  <header class="masthead">
    <div class="masthead-top">
      <div class="masthead-lead">
        <h1>全局配置</h1>
        <p class="sub">唯一配置入口：<code id="filePath">skills/timus-app-data/references/timus-team.yaml</code></p>
      </div>
      <div class="head-actions">
        <button type="button" class="primary" id="btnSave">保存配置</button>
      </div>
    </div>
    <nav class="tabs" id="tabs" role="tablist">
      <button type="button" class="tab active" data-tab="init" role="tab" aria-selected="true">初始化配置</button>
      <button type="button" class="tab" data-tab="metadata" role="tab" aria-selected="false">元数据</button>
    </nav>
    <div class="banner hidden" id="readonlyBar">当前页面为只读预览；请通过 <code>python3 -S runtime/open.py config</code> 在本机打开后保存配置。</div>
  </header>

  <p id="message" class="message hidden" role="status"></p>

  <main class="panels">
    <section id="panel-init" class="panel">
      <div class="settings-group">
        <div class="group-head"><h2>初始化配置</h2><span class="hint">init 段</span></div>
        <div class="setting-row">
          <div class="setting-copy">
            <label for="initLanguage">语言</label>
            <p>所有技能页面的界面文案语言（界面文案，不含业务数据）；保存后刷新页面生效。</p>
          </div>
          <div class="setting-control">
            <select id="initLanguage" translate="no">
              <option value="zh">中文</option>
              <option value="en">English</option>
            </select>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-copy">
            <label for="initTheme">主题风格</label>
            <p>所有技能页面的界面主题（浅色或深色）；保存后进入页面生效，当前页保存后刷新。</p>
          </div>
          <div class="setting-control">
            <select id="initTheme">
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-copy">
            <label for="initItemId">计费项 ID</label>
            <p>新项目、新定价使用的默认计费项 ID，会同步到客户项目卡片和项目管理页。</p>
          </div>
          <div class="setting-control"><input id="initItemId" type="text" autocomplete="off" placeholder="TJF-400"></div>
        </div>
        <div class="setting-row">
          <div class="setting-copy">
            <label for="initItemName">计费项名称</label>
            <p>默认计费项的展示名称。</p>
          </div>
          <div class="setting-control"><input id="initItemName" type="text" autocomplete="off" placeholder="产品开发-开发服务"></div>
        </div>
      </div>

      <div class="settings-group">
        <div class="group-head"><h2>基础信息</h2><span class="hint">metadata</span></div>
        <div class="setting-row">
          <div class="setting-copy">
            <label for="metaChatbot">chatbot</label>
            <p>Timus 消息接口的会话通道标识（agentCode），默认 OTER。</p>
          </div>
          <div class="setting-control"><input id="metaChatbot" type="text" autocomplete="off"></div>
        </div>
        <div class="setting-row">
          <div class="setting-copy">
            <label for="metaConnector">connector</label>
            <p>连接器标识。</p>
          </div>
          <div class="setting-control"><input id="metaConnector" type="text" autocomplete="off"></div>
        </div>
        <div class="setting-row">
          <div class="setting-copy">
            <label for="metaTeamCode">team_code</label>
            <p>平台团队编码。</p>
          </div>
          <div class="setting-control"><input id="metaTeamCode" type="text" autocomplete="off"></div>
        </div>
      </div>

      <div class="settings-group">
        <div class="group-head"><h2>成员</h2><span class="hint">members</span></div>
        <p class="group-desc">成员姓名与平台用户 open_id 的映射，用于待办派发和负责人选择。</p>
        <div class="member-table-wrap">
          <table class="member-table">
            <thead>
              <tr><th class="col-name">姓名</th><th>用户 open_id</th></tr>
            </thead>
            <tbody id="memberRows"></tbody>
            <tfoot>
              <tr>
                <td><input id="newMemberName" type="text" placeholder="姓名" aria-label="新成员姓名"></td>
                <td><div class="cell-add"><input id="newMemberId" type="text" placeholder="用户 open_id" aria-label="新成员 ID"><button type="button" id="btnAddMember">添加成员</button></div></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

    </section>

    <section id="panel-metadata" class="panel hidden">
      <p class="group-desc metadata-desc">元数据由远端本体同步生成，内容只读；点击右上角「同步远端」刷新。</p>
      <div class="table-layout">
        <aside class="table-side">
          <div class="group-head"><h2>数据表</h2></div>
          <input id="tableSearch" class="search" type="search" placeholder="搜索表名" aria-label="搜索表">
          <div id="tableList" class="table-list"></div>
        </aside>
        <section class="table-detail" id="tableDetail"></section>
      </div>
    </section>
  </main>
</div>
<div id="toast" class="toast"></div>
<!-- directory-local -->
<script>
__APP_JS__</script>
</body>
</html>
