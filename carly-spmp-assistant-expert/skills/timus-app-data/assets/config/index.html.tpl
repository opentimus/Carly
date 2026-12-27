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
        <h1>Global Config</h1>
        <p class="sub">Single config entry: <code id="filePath">skills/timus-app-data/references/timus-team.yaml</code></p>
      </div>
      <div class="head-actions">
        <button type="button" class="primary" id="btnSave">Save config</button>
      </div>
    </div>
    <nav class="tabs" id="tabs" role="tablist">
      <button type="button" class="tab active" data-tab="init" role="tab" aria-selected="true">Settings</button>
      <button type="button" class="tab" data-tab="metadata" role="tab" aria-selected="false">Metadata</button>
      <button type="button" class="tab" data-tab="members" role="tab" aria-selected="false">Members</button>
    </nav>
    <div class="banner hidden" id="readonlyBar">This page is a read-only preview; open it with <code>python3 -S runtime/open.py config</code> locally to save.</div>
  </header>

  <p id="message" class="message hidden" role="status"></p>

  <main class="panels">
    <section id="panel-init" class="panel">
      <div class="settings-group">
        <div class="group-head"><h2>Settings</h2><span class="hint">init section</span></div>
        <div class="setting-row">
          <div class="setting-copy">
            <label for="initLanguage">Language</label>
            <p>UI language for every skill page (interface text only, not business data); save and refresh to apply.</p>
          </div>
          <div class="setting-control">
            <select id="initLanguage">
              <option value="zh">Chinese</option>
              <option value="en">English</option>
            </select>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-copy">
            <label for="initTheme">Theme</label>
            <p>UI theme for every skill page (light or dark); takes effect when opening a page after saving, and this page refreshes on save.</p>
          </div>
          <div class="setting-control">
            <select id="initTheme">
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-copy">
            <label for="initItemId">Billing item ID</label>
            <p>Default billing item ID for new projects and pricing; also used on customer cards and the project page.</p>
          </div>
          <div class="setting-control"><input id="initItemId" type="text" autocomplete="off" placeholder="TJF-400"></div>
        </div>
        <div class="setting-row">
          <div class="setting-copy">
            <label for="initItemName">Billing item name</label>
            <p>Display name for the default billing item.</p>
          </div>
          <div class="setting-control"><input id="initItemName" type="text" autocomplete="off" placeholder="Product development - development service"></div>
        </div>
      </div>


    </section>

    <section id="panel-metadata" class="panel hidden">
      <p class="group-desc metadata-desc">Metadata is generated from the remote ontology and is read-only. Click "Sync remote" at top right to refresh.</p>
      <div class="table-layout">
        <aside class="table-side">
          <div class="group-head"><h2>Tables</h2></div>
          <input id="tableSearch" class="search" type="search" placeholder="Search table name" aria-label="Search tables">
          <div id="tableList" class="table-list"></div>
        </aside>
        <section class="table-detail" id="tableDetail"></section>
      </div>
    </section>

    <section id="panel-members" class="panel hidden">
      <div class="settings-group members-group">
        <div class="member-table-wrap">
          <table class="member-table">
            <thead>
              <tr><th class="col-name">Member name</th><th>User open_id</th><th class="col-act"></th></tr>
            </thead>
            <tbody id="memberRows"></tbody>
          </table>
        </div>
      </div>
    </section>
  </main>
</div>

<div id="memberPop" class="member-pop hidden" role="dialog" aria-label="Add member">
  <form id="memberForm">
    <label for="memberName">Member name</label>
    <input id="memberName" type="text" placeholder="Member name" autocomplete="off">
    <label for="memberId">open_id</label>
    <input id="memberId" type="text" placeholder="ou_xxxxxxxx" autocomplete="off" spellcheck="false">
    <p id="memberErr" class="member-err" role="alert"></p>
    <div class="member-pop-foot">
      <button type="button" id="memberCancel">Cancel</button>
      <button type="submit" class="primary" id="memberSubmit">Save</button>
    </div>
  </form>
</div>
<div id="toast" class="toast"></div>
<!-- directory-local -->
<script>
__APP_JS__</script>
</body>
</html>
