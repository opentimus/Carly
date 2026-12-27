const CONF=__CONF__;
const LOCAL_PAGE = window.__TIMUS_LOCAL__ === true;
const CRED = window.__TIMUS_CRED__ || null;
const CRED_MISSING = !LOCAL_PAGE && !(CRED?.token && CRED?.apiBase);
const DATA=__PLAN_DATA__;
const dayWidth = 28;
const FP = (DATA.fields && DATA.fields.plan) || {};
const F = {
  project_id: FP.project_id || "sys.plan.project_id",
  milestone: FP.milestone || "sys.plan.milestone",
  task: FP.task || "sys.plan.task",
  role: FP.role || "sys.plan.role",
  point: FP.point || "sys.plan.points",
  priority: FP.priority || "sys.plan.note",
  day_start: FP.day_start || "sys.plan.start_day",
  day_end: FP.day_end || "sys.plan.end_day",
  status: FP.status || "sys.plan.status"
};
const STATUS_OPTIONS = ((DATA.planStatusOptions && DATA.planStatusOptions.length)
  ? DATA.planStatusOptions : ["未下发", "已下发"]).map(String);
let PLANS = {};
let currentProject = "";
let rows = [];
let dragIndex = null;
let dropHover = null;
let rowOrderSeq = 0;
let adding = false;
let selectedPlanKeys = new Set();
let planSelAnchor = "";
let planDeleting = false;
let planToastTimer = null;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, function (c) {
    return {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c];
  });
}
function taskParts(value) {
  const raw = String(value == null ? "" : value).trim();
  return raw ? raw.split("-").map(function (part) { return part.trim(); }).filter(Boolean) : [];
}
function taskView(value) {
  const raw = String(value == null ? "" : value).trim();
  const parts = taskParts(raw);
  if (parts.length >= 5) {
    const tree = [
      ["Customer requirement", parts[0]], ["Subcontract", parts[1]], ["System module", parts[2]],
      ["Module structure", parts[3]], ["Process detail", parts[4]]
    ];
    if (parts.length > 5) tree.push(["Description", parts.slice(5).join("-")]);
    return {
      title: parts[1] + ": " + parts[4],
      tags: [parts[0], parts[2], parts[3]].filter(Boolean),
      tree: tree,
      raw: raw
    };
  }
  return {title: raw || "Untitled task", tags: [], tree: [["Task", raw || "Untitled task"]], raw: raw};
}
function paintTaskView(view, value) {
  const vm = taskView(value);
  view.textContent = "";
  const title = document.createElement("span");
  title.className = "task-title";
  title.textContent = vm.title;
  view.appendChild(title);
  const tags = document.createElement("span");
  tags.className = "task-tags";
  vm.tags.forEach(function (tag) {
    const chip = document.createElement("span");
    chip.className = "task-chip";
    chip.textContent = tag;
    tags.appendChild(chip);
  });
  view.appendChild(tags);
  view.classList.toggle("has-tags", vm.tags.length > 0);
  view.title = vm.raw || "View task levels";
}
function closeTaskTree() {
  const box = document.getElementById("taskTree");
  if (!box) return;
  box.classList.add("hidden");
  box.textContent = "";
}
function openTaskTree(anchor, value) {
  const box = document.getElementById("taskTree");
  if (!box) return;
  const vm = taskView(value);
  const head = document.createElement("div");
  head.className = "tree-head";
  const heading = document.createElement("strong");
  heading.textContent = "Task levels";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "tree-close";
  close.setAttribute("aria-label", "Close levels");
  close.textContent = "✕";
  close.addEventListener("click", closeTaskTree);
  head.appendChild(heading);
  head.appendChild(close);
  const list = document.createElement("ol");
  list.className = "tree-list";
  vm.tree.forEach(function (item, index) {
    const node = document.createElement("li");
    node.className = "tree-node" + (index === vm.tree.length - 1 && vm.tree.length > 1 ? " current" : "");
    const label = document.createElement("span");
    label.className = "tree-label";
    label.textContent = item[0];
    const value = document.createElement("span");
    value.className = "tree-value";
    value.textContent = item[1] || "—";
    node.appendChild(label);
    node.appendChild(value);
    list.appendChild(node);
  });
  const raw = document.createElement("div");
  raw.className = "tree-raw";
  raw.textContent = "Source: " + (vm.raw || "—");
  box.textContent = "";
  box.appendChild(head);
  box.appendChild(list);
  box.appendChild(raw);
  box.classList.remove("hidden");
  const rect = anchor.getBoundingClientRect();
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - box.offsetWidth - 8));
  const top = Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - box.offsetHeight - 8));
  box.style.left = left + "px";
  box.style.top = top + "px";
}
function showTaskEditor(input, view) {
  closeTaskTree();
  view.classList.add("hidden");
  input.classList.remove("hidden");
  input.focus();
  if (input.select) input.select();
}
function hideTaskEditor(input, view) {
  paintTaskView(view, input.value);
  input.classList.add("hidden");
  view.classList.remove("hidden");
}
function fmt(value) { return Number(value || 0).toFixed(2); }
function textVal(value) { return [{text: String(value == null ? "" : value), type: "text"}]; }
function extractId(res) {
  if (typeof res === "string") return res;
  if (!res || typeof res !== "object") return "";
  if (res.recordId) return res.recordId;
  if (res.id) return res.id;
  if (res.data) return typeof res.data === "string" ? res.data : (res.data.recordId || res.data.id || "");
  return "";
}
function positiveDay(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : null;
}
function positiveInt(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}
function roundPoint(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Number(n.toFixed(2));
}
function snapshot(row) {
  return {
    里程碑: row.里程碑, 任务: row.任务, 角色: row.角色,
    估点: row.估点, 优先级: row.优先级,
    第几天开始: row.第几天开始, 第几天结束: row.第几天结束, 状态: row.状态
  };
}
function normalizeRow(raw) {
  const start = positiveDay(raw.第几天开始);
  let end = positiveDay(raw.第几天结束);
  if (start != null && end != null && end < start) end = start;
  const row = {
    id: raw.id ? String(raw.id) : "",
    _ord: rowOrderSeq++,
    里程碑: raw.里程碑 == null ? "" : String(raw.里程碑),
    任务: raw.任务 == null ? "" : String(raw.任务),
    角色: raw.角色 == null ? "" : String(raw.角色),
    估点: roundPoint(raw.估点),
    优先级: positiveInt(raw.优先级),
    第几天开始: start,
    第几天结束: end,
    状态: raw.状态 == null ? "" : String(raw.状态)
  };
  row._base = snapshot(row);
  return row;
}
function sortRows(list) {
  const order = list.map(function (row, index) { return {row: row, index: index}; });
  order.sort(function (a, b) {
    const pa = a.row.优先级 > 0 ? a.row.优先级 : Infinity;
    const pb = b.row.优先级 > 0 ? b.row.优先级 : Infinity;
    if (pa !== pb) return pa - pb;
    return a.index - b.index;
  });
  list.splice.apply(list, [0, list.length].concat(order.map(function (item) { return item.row; })));
}
function loadPlansFromData() {
  PLANS = {};
  const map = DATA.plansByProject || {};
  Object.keys(map).forEach(function (pid) {
    PLANS[pid] = (map[pid] || []).map(normalizeRow);
    sortRows(PLANS[pid]);
  });
  (DATA.projects || []).forEach(function (project) {
    if (!PLANS[project.id]) PLANS[project.id] = [];
  });
  if (Array.isArray(DATA.rows) && DATA.rows.length) {
    const pid = DATA.draft_project_id || DATA.project_id || DATA.selected_project || "";
    if (pid) {
      if (!PLANS[pid]) PLANS[pid] = [];
      DATA.rows.forEach(function (raw) {
        const row = normalizeRow(raw);
        row.id = "";
        row._draft = true;
        PLANS[pid].push(row);
      });
      sortRows(PLANS[pid]);
    }
  }
}
function setStatus(text, isError) {
  const el = document.getElementById("status");
  if (!el) return;
  el.textContent = text || "";
  el.className = "status" + (isError ? " err" : "");
}
function syncControls() {
  document.querySelectorAll("#rows .addrow").forEach(function (btn) {
    btn.disabled = adding;
  });
  const addBtn = document.getElementById("addMilestone");
  if (addBtn) addBtn.disabled = adding;
  const importBtn = document.getElementById("import");
  if (importBtn) importBtn.disabled = adding || CRED_MISSING;
}
function statsFor(pid) {
  const list = PLANS[pid] || [];
  const milestones = new Set();
  let totalPoints = 0;
  let minDay = null, maxDay = null;
  list.forEach(function (row) {
    const ms = String(row.里程碑 || "").trim();
    if (ms) milestones.add(ms);
    totalPoints += Number(row.估点) || 0;
    const s = positiveDay(row.第几天开始);
    const e = positiveDay(row.第几天结束);
    if (s != null) {
      minDay = minDay == null ? s : Math.min(minDay, s);
      maxDay = maxDay == null ? s : Math.max(maxDay, s);
    }
    if (e != null) maxDay = maxDay == null ? e : Math.max(maxDay, e);
  });
  return {
    planCount: list.length,
    milestoneCount: milestones.size,
    totalPoints: Number(totalPoints.toFixed(2)),
    minDay: minDay,
    maxDay: maxDay
  };
}
function hashProject() {
  try { return new URLSearchParams(location.hash.slice(1)).get("project") || ""; } catch (e) { return ""; }
}
function findProject(id) {
  return (DATA.projects || []).find(function (p) { return p.id === id; }) || null;
}

/* ---------- Home: project cards ---------- */
function cardHtml(project) {
  const stats = statsFor(project.id);
  const scope = stats.planCount
    ? (stats.minDay != null ? "Planned days " + stats.minDay + "–" + stats.maxDay : "Schedule TBD")
    : "Schedule TBD";
  const summary = stats.planCount
    ? (stats.planCount + " plans · " + stats.milestoneCount + " milestones · " + fmt(stats.totalPoints) + " pts")
    : "No plans";
  const status = project.status || "Not set";
  return '<article class="cust-card plan-card" tabindex="0" role="button" data-pid="' + escapeHtml(project.id) +
    '" aria-label="View plans of ' + escapeHtml(project.name || project.id) + '">' +
    '<div class="cust-head"><h3>' + escapeHtml(project.name || "Untitled project") + '</h3>' +
    '<span class="chip" data-v="' + escapeHtml(project.status || "") + '">' + escapeHtml(status) + '</span></div>' +
    '<p class="cust-meta">' + escapeHtml(project.id || "No ID") + ' · ' + escapeHtml(project.unit || "No delivery unit assigned") + '</p>' +
    '<p class="cust-meta">' + escapeHtml(summary) + '</p>' +
    '<p class="cust-names">' + escapeHtml(scope) + '</p>' +
    '<div class="cust-foot"><span class="cust-ops"><span class="icon-btn">View details' +
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4"/></svg></span></span></div>' +
    '</article>';
}
function renderBadges() {
  const projects = DATA.projects || [];
  let withPlans = 0, totalPlans = 0, totalPoints = 0;
  projects.forEach(function (project) {
    const stats = statsFor(project.id);
    if (stats.planCount) withPlans++;
    totalPlans += stats.planCount;
    totalPoints += stats.totalPoints;
  });
  const set = function (id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  set("badgeProjects", String(projects.length));
  set("badgeWithPlans", String(withPlans));
  set("badgePlans", String(totalPlans));
  set("badgePoints", String(Number(totalPoints.toFixed(2))));
}
let selectedStatus = "";
function compareProjectNoDesc(a, b) {
  const no = function (p) {
    const parts = String((p && p.id) || "").match(/\d+/g);
    return parts ? Number(parts[parts.length - 1]) : NaN;
  };
  const na = no(a), nb = no(b);
  if (!isNaN(na) && !isNaN(nb) && na !== nb) return nb - na;
  return String((b && b.id) || "").localeCompare(String((a && a.id) || ""), "zh-Hans-CN", {numeric: true, sensitivity: "base"});
}
function renderCards() {
  const box = document.getElementById("projectCards");
  if (!box) return;
  renderBadges();
  const projects = DATA.projects || [];
  const input = document.getElementById("projectSearch");
  const query = String((input && input.value) || "").trim().toLowerCase();
  const list = projects.filter(function (p) {
    if (selectedStatus && String(p.status || "") !== selectedStatus) return false;
    if (!query) return true;
    return [p.name, p.id, p.unit, p.status].some(function (v) {
      return String(v || "").toLowerCase().indexOf(query) >= 0;
    });
  }).sort(compareProjectNoDesc);
  if (!list.length) {
    box.innerHTML = '<p class="empty-state">' + (projects.length ? "No matching projects" : "No signed projects yet") + '</p>';
    return;
  }
  box.innerHTML = list.map(cardHtml).join("");
}
function openProject(pid) {
  if (!pid) return;
  location.hash = "project=" + encodeURIComponent(pid);
}
function showHome() {
  currentProject = "";
  rows = [];
  dragIndex = null;
  selectedPlanKeys.clear(); planSelAnchor = ""; closePlanMenu();
  document.getElementById("homeView").classList.remove("hidden");
  document.getElementById("detailView").classList.add("hidden");
  document.getElementById("mask").classList.add("hidden");
  document.getElementById("pageTitle").textContent = "Project Plan";
  const sub = document.getElementById("pageSub");
  sub.textContent = "";
  sub.classList.add("hidden");
  document.getElementById("planBadges").classList.remove("hidden");
  document.getElementById("homeTabs").classList.remove("hidden");
  document.getElementById("import").classList.add("hidden");
  document.getElementById("addMilestone").classList.add("hidden");
  const back = document.getElementById("backBtn");
  back.classList.add("hidden");
  setStatus("");
  renderCards();
}
function showDetail(project) {
  currentProject = project.id;
  if (!PLANS[currentProject]) PLANS[currentProject] = [];
  rows = PLANS[currentProject];
  dragIndex = null;
  selectedPlanKeys.clear(); planSelAnchor = ""; closePlanMenu();
  document.getElementById("homeView").classList.add("hidden");
  document.getElementById("detailView").classList.remove("hidden");
  document.getElementById("pageTitle").textContent = project.name || "Project Plan";
  const sub = document.getElementById("pageSub");
  sub.textContent = [project.id, project.status, project.unit].filter(Boolean).join(" · ");
  sub.classList.remove("hidden");
  document.getElementById("planBadges").classList.add("hidden");
  document.getElementById("homeTabs").classList.add("hidden");
  document.getElementById("import").classList.remove("hidden");
  document.getElementById("addMilestone").classList.remove("hidden");
  const back = document.getElementById("backBtn");
  back.classList.remove("hidden");
  setStatus("");
  renderAll();
}
function route() {
  const pid = hashProject();
  const project = pid ? findProject(pid) : null;
  if (project) {
    showDetail(project);
    return;
  }
  if (pid) {
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  }
  showHome();
}

/* ---------- Details: Gantt table ---------- */
function startDay(row) {
  const n = positiveDay(row.第几天开始);
  return n || 1;
}
function endDay(row) {
  const start = startDay(row);
  const n = positiveDay(row.第几天结束);
  return n && n >= start ? n : start;
}
function isUnscheduled(row) {
  return positiveDay(row.第几天开始) == null && positiveDay(row.第几天结束) == null;
}
function maxEnd() {
  return rows.reduce(function (m, r) { return Math.max(m, endDay(r)); }, 15);
}
function dayIndexAt(clientX, left, totalDays) {
  const day = Math.floor((clientX - left) / dayWidth) + 1;
  return Math.max(1, Math.min(Math.max(1, totalDays), day));
}
function byIndex(index) { return document.querySelector('.row[data-i="' + index + '"]'); }
function clearDropMarks() {
  if (!dropHover) return;
  dropHover.classList.remove("drop-before", "drop-after", "drop-target");
  dropHover = null;
}
function markDrop(el, cls) {
  if (dropHover && dropHover !== el) clearDropMarks();
  dropHover = el;
  if (el.classList.contains(cls)) return;
  el.classList.remove("drop-before", "drop-after", "drop-target");
  el.classList.add(cls);
}
function dropPos(event, line) {
  const rect = line.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
}
function milestoneOf(row) { return String((row && row.里程碑) || "").trim(); }
function needPriorityAfter(prev, ord) {
  if (!prev) return 1;
  const pp = Number(prev.优先级) || 0;
  const po = Number(prev._ord) || 0;
  return Math.max(1, pp + (ord > po ? 0 : 1));
}
function groupsInOrder() {
  const order = [];
  const map = new Map();
  rows.forEach(function (row) {
    const key = milestoneOf(row);
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
      order.push(key);
    }
    list.push(row);
  });
  return {order: order, map: map};
}
function raisePriority(row, priority, changed) {
  const next = Math.max(1, Math.round(Number(priority) || 0));
  if (next > (Number(row.优先级) || 0)) {
    row.优先级 = next;
    changed.add(row);
  }
}
function repairGroupOrder(changed) {
  const groups = groupsInOrder();
  let prevFirst = null;
  groups.order.forEach(function (key) {
    const items = groups.map.get(key);
    const first = items[0];
    if (prevFirst) {
      const need = needPriorityAfter(prevFirst, Number(first._ord));
      if (need > (Number(first.优先级) || 0)) {
        raisePriority(first, need, changed);
        for (let i = 1; i < items.length; i++) {
          const prev = items[i - 1], cur = items[i];
          const next = needPriorityAfter(prev, Number(cur._ord));
          if (next > (Number(cur.优先级) || 0)) raisePriority(cur, next, changed);
          else break;
        }
      }
    }
    prevFirst = first;
  });
}
function moveRowToGroup(fromIndex, targetMs, refRow, position) {
  if (fromIndex == null || fromIndex < 0 || fromIndex >= rows.length) return;
  const row = rows[fromIndex];
  if (refRow === row) return;
  const beforeOrder = rows.slice();
  const ms = String(targetMs == null ? "" : targetMs).trim();
  const oldMs = milestoneOf(row);
  rows.splice(fromIndex, 1);
  row.里程碑 = ms;
  const refAt = refRow ? rows.indexOf(refRow) : -1;
  let at;
  if (refAt >= 0) {
    at = position === "after" ? refAt + 1 : refAt;
  } else {
    let last = -1;
    rows.forEach(function (item, i) {
      if (milestoneOf(item) === ms) last = i;
    });
    at = last >= 0 ? last + 1 : rows.length;
  }
  rows.splice(at, 0, row);
  const orderChanged = beforeOrder.some(function (item, i) { return item !== rows[i]; });
  if (!orderChanged && ms === oldMs) return;
  const changed = new Set();
  const targetItems = groupsInOrder().map.get(ms) || [];
  const movedAt = targetItems.indexOf(row);
  const prevItem = movedAt > 0 ? targetItems[movedAt - 1] : null;
  const nextPriority = needPriorityAfter(prevItem, Number(row._ord));
  if (nextPriority !== (Number(row.优先级) || 0)) {
    row.优先级 = nextPriority;
    changed.add(row);
  }
  for (let i = movedAt + 1; i < targetItems.length; i++) {
    const prev = targetItems[i - 1], cur = targetItems[i];
    const need = needPriorityAfter(prev, Number(cur._ord));
    if (need > (Number(cur.优先级) || 0)) raisePriority(cur, need, changed);
    else break;
  }
  repairGroupOrder(changed);
  const movedChanged = ms !== oldMs || orderChanged;
  renderAll();
  const movedLine = byIndex(rows.indexOf(row));
  if (movedLine && movedLine.scrollIntoView) {
    try { movedLine.scrollIntoView({block: "nearest"}); } catch (err) {}
  }
  if (movedChanged) saveChangedFields(row, ["里程碑", "优先级"], true);
  else if (changed.has(row)) saveChangedFields(row, ["优先级"]);
  changed.forEach(function (item) {
    if (item !== row) saveChangedFields(item, ["优先级"]);
  });
}

function renderTimeline() {
  const days = maxEnd();
  const box = document.getElementById("timeline");
  if (box.childElementCount === days) return;
  document.getElementById("grid").style.setProperty("--days", String(days));
  while (box.childElementCount > days) box.lastElementChild.remove();
  for (let day = box.childElementCount + 1; day <= days; day++) {
    const cell = document.createElement("div");
    cell.className = "daycell";
    cell.textContent = day;
    cell.setAttribute("translate", "no");
    box.appendChild(cell);
  }
}
function updateBar(index) {
  const line = byIndex(index);
  if (!line) return;
  const bar = line.querySelector(".bar");
  const row = rows[index];
  if (!bar || !row) return;
  const start = startDay(row), end = endDay(row);
  const hidden = isUnscheduled(row);
  bar.style.display = hidden ? "none" : "";
  const track = line.querySelector(".track");
  if (track) {
    track.classList.toggle("unscheduled", hidden);
    if (hidden) track.title = "Click a timeline cell to set start/end dates";
    else track.removeAttribute("title");
  }
  bar.style.left = ((start - 1) * dayWidth) + "px";
  bar.style.width = ((end - start + 1) * dayWidth) + "px";
  const label = bar.querySelector(".barlabel");
  if (label) label.textContent = hidden ? "" : (start + "–" + end);
}
function syncDayInputs(index) {
  const line = byIndex(index);
  if (!line) return;
  const s = line.querySelector('[data-k="第几天开始"]');
  const e = line.querySelector('[data-k="第几天结束"]');
  if (s) s.value = rows[index].第几天开始 == null ? "" : String(rows[index].第几天开始);
  if (e) e.value = rows[index].第几天结束 == null ? "" : String(rows[index].第几天结束);
}
function sameValue(a, b) {
  return String(a == null ? "" : a) === String(b == null ? "" : b);
}
function fieldNameFor(key) {
  return {
    里程碑: F.milestone, 任务: F.task, 角色: F.role,
    估点: F.point, 优先级: F.priority, 状态: F.status,
    第几天开始: F.day_start, 第几天结束: F.day_end
  }[key];
}
function priorityValue(value) {
  const n = positiveInt(value) || 0;
  return F.priority === "sys.plan.note" ? textVal(String(n)) : n;
}
function fieldValueFor(key, value) {
  if (key === "里程碑" || key === "任务" || key === "角色") return textVal(value);
  if (key === "优先级") return priorityValue(value);
  if (key === "第几天开始" || key === "第几天结束") return value == null ? 0 : Number(value);
  return Number(value || 0);
}
function defaultStatus() {
  return STATUS_OPTIONS.length ? STATUS_OPTIONS[0] : "未下发";
}
function addPayload(row) {
  let start = positiveDay(row.第几天开始);
  let end = positiveDay(row.第几天结束);
  if (start == null) start = end != null ? 1 : 0;
  end = start === 0 ? 0 : Math.max(start, end || start);
  const list = [
    {name: F.project_id, value: textVal(currentProject)},
    {name: F.milestone, value: textVal(row.里程碑 || "")},
    {name: F.task, value: textVal(row.任务 || "")},
    {name: F.role, value: textVal(row.角色 || "")},
    {name: F.point, value: roundPoint(row.估点)},
    {name: F.priority, value: priorityValue(positiveInt(row.优先级) || 1)},
    {name: F.day_start, value: start},
    {name: F.day_end, value: end}
  ];
  if (row.状态) list.push({name: F.status, value: String(row.状态)});
  return list;
}
async function postNewRow(row) {
  const result = await apiPost(CONF.addPath, {
    appName: CONF.app,
    tableName: CONF.table,
    record: {payloadFieldList: addPayload(row)}
  });
  const id = extractId(result);
  if (!id) throw new Error("The platform did not return a record ID");
  row.id = id;
  row._draft = false;
  row._base = snapshot(row);
  return row;
}
async function createRowRecord(row) {
  if (CRED_MISSING) {
    row.id = "local-" + Date.now();
    row._base = snapshot(row);
    setStatus("Credentials not loaded — changes stay on this page", true);
    return;
  }
  setStatus("Saving…");
  try {
    await postNewRow(row);
    setStatus("Saved");
  } catch (err) {
    const base = row._base || snapshot(row);
    Object.keys(base).forEach(function (key) { row[key] = base[key]; });
    renderAll();
    setStatus("Add failed: " + err.message, true);
  }
}
function saveChangedFields(row, keys, force) {
  if (!row) return Promise.resolve();
  const changed = force ? keys.slice() : keys.filter(function (key) { return !sameValue(row[key], row._base[key]); });
  if (!changed.length) return Promise.resolve();
  if (!row.id) {
    if (!row._creating) {
      row._creating = createRowRecord(row).finally(function () { row._creating = null; });
    }
    return row._creating;
  }
  if (CRED_MISSING) {
    changed.forEach(function (key) { row._base[key] = row[key]; });
    setStatus("Credentials not loaded — changes stay on this page", true);
    return Promise.resolve();
  }
  const payload = changed.map(function (key) {
    return {name: fieldNameFor(key), value: fieldValueFor(key, row[key])};
  });
  const captured = {};
  changed.forEach(function (key) { captured[key] = row[key]; });
  const previous = row._saving || Promise.resolve();
  row._saving = previous.then(async function () {
    setStatus("Saving…");
    try {
      await apiPost(CONF.editPath, {
        appName: CONF.app,
        tableName: CONF.table,
        record: {id: row.id, payloadFieldList: payload}
      });
      changed.forEach(function (key) { row._base[key] = captured[key]; });
      setStatus("Saved");
    } catch (err) {
      changed.forEach(function (key) { row[key] = row._base[key]; });
      renderAll();
      setStatus("Save failed: " + err.message, true);
    }
  });
  return row._saving;
}
function onInput(index, key, input) {
  const row = rows[index];
  if (!row) return;
  if (key === "第几天开始" || key === "第几天结束") {
    const raw = input.value.trim();
    if (raw === "") row[key] = null;
    else {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 1) row[key] = Math.round(n);
    }
    updateBar(index);
    renderTimeline();
  } else if (key === "估点") {
    const raw = input.value.trim();
    if (raw !== "") {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0) row.估点 = n;
    }
  } else {
    row[key] = input.value;
  }
}
function onBlurCell(index, key, input) {
  const row = rows[index];
  if (!row) return;
  if (key === "估点") {
    const raw = input.value.trim();
    const n = raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(n) || n < 0) {
      input.value = fmt(row._base.估点);
      row.估点 = row._base.估点;
      setStatus("Points must be a non-negative number", true);
      return;
    }
    row.估点 = Number(n.toFixed(2));
    input.value = fmt(row.估点);
    saveChangedFields(row, ["估点"]);
  } else if (key === "第几天开始" || key === "第几天结束") {
    const raw = input.value.trim();
    let value = null;
    if (raw !== "") {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 1 || Math.round(n) !== n) {
        input.value = row._base[key] == null ? "" : String(row._base[key]);
        row[key] = row._base[key];
        setStatus("Integer ≥ 1, or blank for unscheduled", true);
        return;
      }
      value = n;
    }
    row[key] = value;
    const keys = [key];
    if (key === "第几天结束" && row.第几天开始 != null && row.第几天结束 != null && row.第几天结束 < row.第几天开始) {
      input.value = row._base[key] == null ? "" : String(row._base[key]);
      row[key] = row._base[key];
      syncDayInputs(index);
      updateBar(index);
      renderTimeline();
      setStatus("End day cannot be earlier than start day", true);
      return;
    }
    if (key === "第几天开始" && row.第几天开始 != null && row.第几天结束 != null && row.第几天结束 < row.第几天开始) {
      row.第几天结束 = row.第几天开始;
      keys.push("第几天结束");
    }
    syncDayInputs(index);
    updateBar(index);
    renderTimeline();
    saveChangedFields(row, keys);
  } else {
    row[key] = input.value;
    saveChangedFields(row, [key]);
  }
}
function startDrag(event, index, mode) {
  event.preventDefault();
  event.stopPropagation();
  const row = rows[index];
  const line = byIndex(index);
  if (!row || !line) return;
  let lastDelta = 0;
  let moved = false;
  const originX = event.clientX;
  const start0 = startDay(row);
  const end0 = endDay(row);
  function move(evt) {
    const delta = Math.round((evt.clientX - originX) / dayWidth);
    if (delta === lastDelta) return;
    lastDelta = delta;
    moved = true;
    if (mode === "move") {
      const start = Math.max(1, start0 + delta);
      row.第几天开始 = start;
      row.第几天结束 = Math.max(start, end0 + delta);
    } else if (mode === "left") {
      row.第几天开始 = Math.min(end0, Math.max(1, start0 + delta));
    } else {
      row.第几天结束 = Math.max(start0, end0 + delta);
    }
    updateBar(index);
    syncDayInputs(index);
    renderTimeline();
  }
  function up() {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    if (!moved) return;
    updateBar(index);
    syncDayInputs(index);
    renderTimeline();
    saveChangedFields(row, ["第几天开始", "第几天结束"]);
  }
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

function makeGroupRow(name, items) {
  const el = document.createElement("div");
  el.className = "group-row";
  const input = document.createElement("input");
  input.type = "text";
  input.className = "group-name";
  input.value = name;
  input.placeholder = "No milestone set";
  input.setAttribute("aria-label", "Milestone name");
  input.title = "Change milestone name";
  const firstIndex = items[0].index;
  const fresh = items.find(function (item) { return item.row._new; }) || null;
  function editFreshTask() {
    if (!fresh || !fresh.row._new) return;
    fresh.row._new = false;
    focusTask(fresh.index);
  }
  input.addEventListener("change", function () {
    const next = input.value.trim();
    const old = String(rows[firstIndex].里程碑 || "").trim();
    if (next === old) { input.value = old; return; }
    if (!next && old) {
      input.value = old;
      setStatus("Milestone name cannot be empty", true);
      return;
    }
    items.forEach(function (item) {
      item.row.里程碑 = next;
      saveChangedFields(item.row, ["里程碑"]);
    });
    renderRows();
  });
  input.addEventListener("keydown", function (event) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    input.blur();
    editFreshTask();
  });
  el.appendChild(input);
  const meta = document.createElement("span");
  meta.className = "group-meta";
  meta.textContent = items.length + " items";
  el.appendChild(meta);
  el.addEventListener("dragover", function (event) {
    if (dragIndex === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    markDrop(el, "drop-target");
  });
  el.addEventListener("dragleave", function (event) {
    if (event.relatedTarget && el.contains(event.relatedTarget)) return;
    if (dropHover === el) clearDropMarks();
  });
  el.addEventListener("drop", function (event) {
    event.preventDefault();
    if (dragIndex === null) { clearDropMarks(); return; }
    const from = dragIndex;
    dragIndex = null;
    clearDropMarks();
    moveRowToGroup(from, name, null, "end");
  });
  return el;
}
function makeRow(row, index, displayIndex) {
  const line = document.createElement("div");
  const status = String(row.状态 == null ? "" : row.状态).trim();
  line.className = "row" + (status === "已下发" ? " issued" : "");
  line.setAttribute("data-i", index);
  line.setAttribute("data-key", planRowKey(row));

  const idx = document.createElement("div");
  idx.className = "c idx";
  const idxNo = document.createElement("span");
  idxNo.className = "idx-no";
  idxNo.textContent = displayIndex == null ? index + 1 : displayIndex;
  idxNo.setAttribute("translate", "no");
  const selBox = document.createElement("input");
  selBox.type = "checkbox";
  selBox.className = "sel-box";
  selBox.setAttribute("aria-label", "Select plan: " + (row.任务 || "Untitled task"));
  selBox.title = "Select (Shift for range; right-click to delete)";
  selBox.checked = selectedPlanKeys.has(planRowKey(row));
  idx.appendChild(idxNo); idx.appendChild(selBox);
  line.appendChild(idx);

  const grab = document.createElement("div");
  grab.className = "c grab";
  grab.textContent = "⠿";
  grab.draggable = true;
  grab.title = "Drag to reorder or move to another milestone";
  line.appendChild(grab);

  const del = document.createElement("div");
  del.className = "c del";
  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.textContent = "✕";
  delBtn.title = "Delete this row";
  delBtn.addEventListener("click", function () { deletePlanRows([planRowKey(row)]); });
  del.appendChild(delBtn);
  line.appendChild(del);

  const specs = [
    ["任务", "task", "text"],
    ["状态", "status", "tag"],
    ["角色", "role", "text"],
    ["估点", "point", "number"],
    ["第几天开始", "day", "number"],
    ["第几天结束", "day", "number"]
  ];
  specs.forEach(function (spec) {
    const key = spec[0], cls = spec[1], kind = spec[2];
    if (kind === "tag") {
      const cell = document.createElement("div");
      cell.className = "c " + cls;
      const tag = document.createElement("span");
      const value = String(row[key] == null ? "" : row[key]).trim();
      tag.className = "status-tag" + (value ? "" : " empty");
      tag.textContent = value || "—";
      if (value) tag.setAttribute("data-v", value);
      cell.appendChild(tag);
      line.appendChild(cell);
      return;
    }
    if (key === "任务") {
      const cell = document.createElement("div");
      cell.className = "c task task-cell";
      const input = document.createElement("input");
      input.className = "task-input hidden";
      input.setAttribute("data-k", key);
      input.placeholder = "Task name";
      input.value = row[key] == null ? "" : String(row[key]);
      const view = document.createElement("button");
      view.type = "button";
      view.className = "task-view";
      paintTaskView(view, input.value);
      view.addEventListener("click", function () { openTaskTree(view, input.value); });
      view.addEventListener("dblclick", function (event) {
        event.preventDefault();
        showTaskEditor(input, view);
      });
      input.addEventListener("input", function () { onInput(index, key, input); });
      input.addEventListener("blur", function () {
        onBlurCell(index, key, input);
        hideTaskEditor(input, view);
      });
      input.addEventListener("keydown", function (event) {
        if (event.key === "Enter") input.blur();
      });
      cell.appendChild(view);
      cell.appendChild(input);
      line.appendChild(cell);
      return;
    }
    const input = document.createElement("input");
    input.className = "c " + cls;
    input.setAttribute("data-k", key);
    input.readOnly = true;
    if (kind === "number") {
      input.type = "number";
      input.step = key === "估点" ? "0.5" : "1";
      if (key !== "估点") input.min = "1";
      if (key === "估点") input.value = fmt(row[key]);
      else {
        input.placeholder = "Unscheduled";
        input.value = row[key] == null ? "" : String(row[key]);
      }
    } else {
      input.value = row[key] == null ? "" : String(row[key]);
    }
    input.title = "Double-click to edit" + (key === "第几天开始" || key === "第几天结束" ? "; leave blank for unscheduled" : "");
    input.addEventListener("dblclick", function (event) {
      event.stopPropagation();
      input.readOnly = false;
      try { input.focus(); if (input.select) input.select(); } catch (err) {}
    });
    input.addEventListener("input", function () { onInput(index, key, input); });
    input.addEventListener("blur", function () {
      onBlurCell(index, key, input);
      input.readOnly = true;
    });
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") input.blur();
    });
    line.appendChild(input);
  });

  const track = document.createElement("div");
  const start = startDay(row), end = endDay(row);
  const hidden = isUnscheduled(row);
  track.className = "c track" + (hidden ? " unscheduled" : "");
  if (hidden) track.title = "Double-click a timeline cell to set start/end dates";
  const bar = document.createElement("div");
  bar.className = "bar";
  bar.style.display = hidden ? "none" : "";
  bar.style.left = ((start - 1) * dayWidth) + "px";
  bar.style.width = ((end - start + 1) * dayWidth) + "px";
  bar.innerHTML = '<span class="barlabel">' + (hidden ? "" : (start + "–" + end))
    + '</span><span class="handle l"></span><span class="handle r"></span>';
  const left = bar.querySelector(".handle.l");
  const right = bar.querySelector(".handle.r");
  left.addEventListener("mousedown", function (event) { startDrag(event, index, "left"); });
  right.addEventListener("mousedown", function (event) { startDrag(event, index, "right"); });
  bar.addEventListener("mousedown", function (event) {
    if (event.target === left || event.target === right) return;
    startDrag(event, index, "move");
  });
  track.appendChild(bar);
  track.addEventListener("dblclick", function (event) {
    const current = rows[index];
    if (!current || !isUnscheduled(current)) return;
    const totalDays = Math.max(15, maxEnd());
    const day = dayIndexAt(event.clientX, track.getBoundingClientRect().left, totalDays);
    current.第几天开始 = day;
    current.第几天结束 = day;
    updateBar(index);
    syncDayInputs(index);
    renderTimeline();
    saveChangedFields(current, ["第几天开始", "第几天结束"]);
  });
  line.appendChild(track);

  grab.addEventListener("dragstart", function (event) {
    dragIndex = index;
    line.classList.add("dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(index));
    if (event.dataTransfer.setDragImage) {
      try { event.dataTransfer.setDragImage(line, 24, 16); } catch (err) {}
    }
  });
  grab.addEventListener("dragend", function () {
    line.classList.remove("dragging");
    dragIndex = null;
    clearDropMarks();
  });
  line.addEventListener("dragover", function (event) {
    if (dragIndex === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragIndex === index) { clearDropMarks(); return; }
    const pos = dropPos(event, line);
    markDrop(line, pos === "before" ? "drop-before" : "drop-after");
  });
  line.addEventListener("dragleave", function (event) {
    if (event.relatedTarget && line.contains(event.relatedTarget)) return;
    if (dropHover === line) clearDropMarks();
  });
  line.addEventListener("drop", function (event) {
    event.preventDefault();
    if (dragIndex === null || dragIndex === index) { dragIndex = null; clearDropMarks(); return; }
    const from = dragIndex;
    const pos = dropPos(event, line);
    const target = rows[index];
    dragIndex = null;
    clearDropMarks();
    moveRowToGroup(from, target.里程碑, target, pos);
  });
  return line;
}

function nextMilestoneName() {
  const base = "新里程碑";
  const names = new Set(rows.map(function (row) { return String(row.里程碑 || "").trim(); }));
  if (!names.has(base)) return base;
  let n = 2;
  while (names.has(base + " " + n)) n += 1;
  return base + " " + n;
}
function makeGroupAddRow(name) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "addrow group-add";
  el.setAttribute("data-ms", name);
  el.title = 'Add a task under "' + (name || "No milestone set") + '"';
  el.setAttribute("aria-label", 'Add a task under "' + (name || "No milestone set") + '"');
  el.innerHTML = '<span class="plus">+</span><span class="add-text">Add</span>';
  el.disabled = adding;
  el.addEventListener("click", function () { insertRow(name); });
  el.addEventListener("dragover", function (event) {
    if (dragIndex === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    markDrop(el, "drop-target");
  });
  el.addEventListener("dragleave", function (event) {
    if (event.relatedTarget && el.contains(event.relatedTarget)) return;
    if (dropHover === el) clearDropMarks();
  });
  el.addEventListener("drop", function (event) {
    event.preventDefault();
    if (dragIndex === null) { clearDropMarks(); return; }
    const from = dragIndex;
    dragIndex = null;
    clearDropMarks();
    moveRowToGroup(from, name, null, "end");
  });
  return el;
}
async function insertRow(milestone, opts) {
  if (adding || !currentProject) return;
  const list = PLANS[currentProject] || (PLANS[currentProject] = []);
  rows = list;
  const maxPriority = list.reduce(function (m, row) { return Math.max(m, Number(row.优先级) || 0); }, 0);
  const focus = (opts && opts.focus) || "task";
  const row = {
    id: "", _ord: rowOrderSeq++, 里程碑: typeof milestone === "string" ? milestone : "", 任务: "", 角色: "", 估点: 0, 状态: defaultStatus(),
    优先级: maxPriority + 1, 第几天开始: null, 第几天结束: null, _new: focus === "group"
  };
  if (CRED_MISSING) {
    row.id = "local-" + Date.now();
    row._base = snapshot(row);
    list.push(row);
    renderAll();
    focusNewRow(list.length - 1, focus);
    setStatus("Credentials not loaded — new rows stay on this page", true);
    return;
  }
  adding = true;
  syncControls();
  setStatus("Adding…");
  try {
    await postNewRow(row);
    list.push(row);
    renderAll();
    focusNewRow(list.length - 1, focus);
    setStatus("Added and saved");
  } catch (err) {
    setStatus("Add failed: " + err.message, true);
  } finally {
    adding = false;
    syncControls();
  }
}
function focusNewRow(index, mode) {
  const line = byIndex(index);
  if (mode === "group" && line) {
    const group = line.previousElementSibling;
    const input = group && group.querySelector ? group.querySelector(".group-name") : null;
    if (input) {
      const anchor = group || line;
      if (anchor.scrollIntoView) anchor.scrollIntoView({block: "nearest", inline: "nearest"});
      if (line.scrollIntoView) line.scrollIntoView({block: "nearest"});
      if (input.focus) input.focus();
      if (input.select) input.select();
      return;
    }
  }
  focusTask(index);
}
function focusTask(index) {
  const row = rows[index];
  if (row) row._new = false;
  const line = byIndex(index);
  if (!line) return;
  const view = line.querySelector(".task-view");
  const input = line.querySelector(".task-input") || line.querySelector('[data-k="任务"]');
  if (input) {
    if (view) {
      showTaskEditor(input, view);
      if (input.scrollIntoView) input.scrollIntoView({block: "nearest", inline: "nearest"});
      return;
    }
    if (input.scrollIntoView) input.scrollIntoView({block: "nearest", inline: "nearest"});
    if (input.focus) input.focus();
    if (input.select) input.select();
  }
}
function planRowKey(row) {
  if (!row) return "";
  if (row.id) return "id:" + row.id;
  if (row._ord == null) row._ord = rowOrderSeq++;
  return "ord:" + row._ord;
}
function planRowIndexByKey(key) {
  if (!key) return -1;
  for (let i = 0; i < rows.length; i++) if (planRowKey(rows[i]) === key) return i;
  return -1;
}
function selectedPlanRows() {
  return rows.filter(function (row) { return selectedPlanKeys.has(planRowKey(row)); });
}
function prunePlanSelection() {
  const valid = new Set(rows.map(planRowKey));
  selectedPlanKeys.forEach(function (key) { if (!valid.has(key)) selectedPlanKeys.delete(key); });
  if (planSelAnchor && !valid.has(planSelAnchor)) planSelAnchor = "";
  if (!selectedPlanKeys.size) planSelAnchor = "";
}
function syncPlanSelectionUi() {
  prunePlanSelection();
  const detail = document.getElementById("detailView");
  const detailShown = !!detail && !(detail.classList && typeof detail.classList.contains === "function" && detail.classList.contains("hidden"));
  document.querySelectorAll("#rows .row").forEach(function (line) {
    const key = line.dataset ? line.dataset.key || "" : "";
    const on = !!key && selectedPlanKeys.has(key);
    line.classList.toggle("selected", on);
    if (line.setAttribute) line.setAttribute("aria-selected", on ? "true" : "false");
    const cb = line.querySelector(".idx .sel-box");
    if (cb) cb.checked = on;
  });
  const count = selectedPlanKeys.size;
  const head = document.querySelector("#detailView .head");
  if (head && head.classList) head.classList.toggle("has-sel", count > 0);
  const all = document.getElementById("planSelAll");
  const total = rows.length;
  if (all) {
    all.disabled = !total;
    all.checked = !!total && count >= total;
    all.indeterminate = count > 0 && count < total;
  }
}
function closePlanMenu() {
  const menu = document.getElementById("planMenu");
  if (menu) menu.classList.add("hidden");
}
function clearPlanSelection() {
  selectedPlanKeys.clear();
  planSelAnchor = "";
  closePlanMenu();
  syncPlanSelectionUi();
}
function selectOnlyPlanRow(key) {
  selectedPlanKeys.clear();
  if (key) selectedPlanKeys.add(key);
  planSelAnchor = key || "";
  syncPlanSelectionUi();
}
function togglePlanSelection(key) {
  if (!key) return;
  if (selectedPlanKeys.has(key)) selectedPlanKeys.delete(key); else selectedPlanKeys.add(key);
  planSelAnchor = key;
  syncPlanSelectionUi();
}
function selectPlanRange(anchorKey, key) {
  const a = planRowIndexByKey(anchorKey), b = planRowIndexByKey(key);
  if (a < 0 || b < 0) { selectOnlyPlanRow(key); return; }
  selectedPlanKeys.clear();
  const from = Math.min(a, b), to = Math.max(a, b);
  for (let i = from; i <= to; i++) selectedPlanKeys.add(planRowKey(rows[i]));
  syncPlanSelectionUi();
}
function openPlanMenu(x, y, key) {
  if (!key) return;
  closePlanMenu();
  if (!selectedPlanKeys.has(key)) selectOnlyPlanRow(key);
  const picked = selectedPlanRows();
  if (!picked.length) return;
  const menu = document.getElementById("planMenu");
  const head = document.getElementById("planMenuHead");
  if (head) {
    head.textContent = picked.length > 1
      ? (picked.length + " selected")
      : ((picked[0].里程碑 || "No milestone") + " / " + (picked[0].任务 || "Untitled task"));
    head.title = head.textContent;
  }
  const delBtn = document.getElementById("planMenuDelete");
  if (delBtn) {
    delBtn.textContent = picked.length > 1 ? ("Delete " + picked.length + " plans") : "Delete this plan";
    delBtn.disabled = planDeleting;
  }
  const clearBtn = document.getElementById("planMenuClear");
  if (clearBtn) clearBtn.classList.toggle("hidden", picked.length <= 1);
  if (!menu) return;
  menu.classList.remove("hidden");
  menu.style.left = "0px"; menu.style.top = "0px";
  const rect = menu.getBoundingClientRect ? menu.getBoundingClientRect() : { width: 196, height: 88 };
  const w = rect.width || 196, h = rect.height || 88;
  const vw = window.innerWidth || 1024, vh = window.innerHeight || 768;
  const left = Math.max(8, Math.min(x, vw - w - 8));
  const top = Math.max(8, Math.min(y, vh - h - 8));
  menu.style.left = left + "px"; menu.style.top = top + "px";
}
function showPlanToast(text, isErr) {
  const el = document.getElementById("planToast");
  if (!el) return;
  el.textContent = text || "";
  el.className = "plan-toast" + (text ? "" : " hidden") + (isErr ? " err" : "");
  if (planToastTimer) { clearTimeout(planToastTimer); planToastTimer = null; }
  if (text && !isErr) {
    planToastTimer = setTimeout(function () {
      const cur = document.getElementById("planToast");
      if (cur) cur.classList.add("hidden");
    }, 3200);
    if (planToastTimer && planToastTimer.unref) planToastTimer.unref();
  }
}
/* Direct delete (no confirm dialog): write record by record, toast result at bottom-right; failed rows kept */
async function deletePlanRows(keys) {
  if (planDeleting) return;
  closePlanMenu();
  const targets = [];
  const seen = new Set();
  (keys || []).forEach(function (k) {
    if (seen.has(k)) return;
    const row = rows.find(function (r) { return planRowKey(r) === k; });
    if (!row) return;
    seen.add(k); targets.push(row);
  });
  if (!targets.length) return;
  const waits = [];
  targets.forEach(function (r) {
    ["_saving", "_creating"].forEach(function (f) {
      if (r[f] && typeof r[f].then === "function") waits.push(r[f]);
    });
  });
  if (waits.length) await Promise.all(waits.map(function (p) { return p.catch(function () {}); }));
  planDeleting = true;
  syncPlanSelectionUi();
  const projectAtStart = currentProject;
  const deleted = [], failed = [];
  for (let i = 0; i < targets.length; i++) {
    const row = targets[i];
    if (!row.id || CRED_MISSING) { deleted.push(row); continue; }
    try {
      await apiPost(CONF.removePath || "/internal/lowcode/normal/app/table/record/delete", {
        appName: CONF.app, tableName: CONF.table, record: { id: row.id }
      });
      deleted.push(row);
    } catch (err) {
      failed.push({ row: row, err: err });
    }
  }
  planDeleting = false;
  if (deleted.length) {
    const gone = new Set(deleted);
    const projectList = PLANS[projectAtStart] || rows;
    const next = projectList.filter(function (r) { return !gone.has(r); });
    PLANS[projectAtStart] = next;
    if (projectAtStart === currentProject) rows = next;
    deleted.forEach(function (r) { selectedPlanKeys.delete(planRowKey(r)); });
  }
  if (projectAtStart === currentProject) renderAll();
  else syncPlanSelectionUi();
  if (failed.length) {
    const first = failed[0].err && failed[0].err.message ? failed[0].err.message : String(failed[0].err || "");
    const msg = deleted.length
      ? ("Deleted " + deleted.length + " plans, failed to delete " + failed.length + ": " + first)
      : ("Failed to delete " + failed.length + ": " + first);
    showPlanToast(msg, true);
    setStatus(msg, true);
  } else {
    const msg = "Deleted " + deleted.length + " plans" + (CRED_MISSING ? " (this page only)" : "");
    showPlanToast(msg, false);
    setStatus(msg);
  }
}
function groupRows() {
  const groups = [];
  const byMilestone = new Map();
  rows.forEach(function (row, index) {
    const key = String(row.里程碑 || "").trim();
    let group = byMilestone.get(key);
    if (!group) {
      group = { name: key, items: [] };
      byMilestone.set(key, group);
      groups.push(group);
    }
    group.items.push({ row: row, index: index });
  });
  return groups;
}
function renderRows() {
  const box = document.getElementById("rows");
  box.innerHTML = "";
  let display = 0;
  groupRows().forEach(function (group) {
    box.appendChild(makeGroupRow(group.name, group.items));
    group.items.forEach(function (item) {
      display += 1;
      box.appendChild(makeRow(item.row, item.index, display));
    });
    box.appendChild(makeGroupAddRow(group.name));
  });
  document.getElementById("empty").classList.toggle("hidden", rows.length > 0);
  syncPlanSelectionUi();
}
function renderAll() {
  renderTimeline();
  renderRows();
  syncControls();
}

__API_JS__

/* ---------- Import plan: choose customer requirement and process details (two-step wizard) ---------- */
const FEATURE = {app: CONF.featureApp || CONF.app, table: CONF.featureTable || "sys.step"};
const PAGE_PATH = CONF.pagePath || "/internal/lowcode/normal/app/table/record/page";
const REQUIREMENT_TABLE = "sys.need";
const STRUCTURE_TABLE = "sys.structure";
const BLOCK_TABLE = "sys.module";
const LAYER_TABLE = "sys.subcontract";
const REQUIREMENT_FIELDS = ["sys.need.need_id", "sys.need.project_id", "sys.need.requirement"];
const FEATURE_FIELDS = ["sys.step.step_id", "sys.step.need_id", "sys.step.requirement", "sys.step.structure_id", "sys.step.structure", "sys.step.step", "sys.step.description", "sys.step.points", "sys.step.status"];
const STRUCTURE_FIELDS = ["sys.structure.structure_id", "sys.structure.module_id", "sys.structure.structure", "sys.structure.module"];
const BLOCK_FIELDS = ["sys.module.module_id", "sys.module.subcontract_id", "sys.module.module", "sys.module.subcontract"];
const LAYER_FIELDS = ["sys.subcontract.subcontract_id", "sys.subcontract.subcontract", "sys.subcontract.role"];
const importedKeys = new Set();
let importState = createImportState();
let importSeq = 0;

function pick(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    if (!value.length) return "";
    const first = value[0];
    return (typeof first === "object" && first !== null) ? String(first.text || "") : String(first);
  }
  if (typeof value === "object") {
    if (value.text !== undefined) return String(value.text);
    if (value.value !== undefined) return pick(value.value);
  }
  return "";
}
function pickNum(value) {
  const n = Number(pick(value));
  return isFinite(n) && n > 0 ? n : 0;
}
function getRowField(row, name) {
  const items = (row && row.payloadFieldList) || [];
  for (let i = 0; i < items.length; i++) if (items[i].name === name) return items[i].value;
  return null;
}
function createImportState() {
  return {
    step: 1, reqId: "", requirements: [], features: [],
    selected: new Set(), milestone: "", loading: false,
    error: "", notice: "", noticeError: false, busy: false
  };
}
function composeTask(item) {
  const parts = [item.客户需求, item.专业分包, item.系统模块, item.模块结构, item.工序细项, item.描述]
    .map(function (part) { return String(part == null ? "" : part).trim(); })
    .filter(Boolean);
  return parts.join("-") || String(item.feaId || item.key || "").trim();
}
function mapRowsBy(rows, idField) {
  const map = new Map();
  (rows || []).forEach(function (row) {
    const id = String(pick(getRowField(row, idField)) || "").trim();
    if (id && !map.has(id)) map.set(id, row);
  });
  return map;
}
function isIssuedFeature(f) {
  return !f || f.状态 === "已下发" || importedKeys.has(f.key);
}
function sortImportFeatures(list) {
  return (list || [])
    .map(function (f, i) { return {f: f, i: i}; })
    .sort(function (a, b) {
      const da = isIssuedFeature(a.f) ? 1 : 0;
      const db = isIssuedFeature(b.f) ? 1 : 0;
      return da - db || a.i - b.i;
    })
    .map(function (x) { return x.f; });
}
function selectedImportFeatures(st) {
  return st.features.filter(function (f) { return st.selected.has(f.key) && !isIssuedFeature(f); });
}
async function fetchImportData(projectId) {
  const results = await Promise.all([
    readRows(FEATURE.app, REQUIREMENT_TABLE, REQUIREMENT_FIELDS, 200),
    readRows(FEATURE.app, FEATURE.table, FEATURE_FIELDS, 200),
    readRows(FEATURE.app, STRUCTURE_TABLE, STRUCTURE_FIELDS, 200),
    readRows(FEATURE.app, BLOCK_TABLE, BLOCK_FIELDS, 200),
    readRows(FEATURE.app, LAYER_TABLE, LAYER_FIELDS, 200)
  ]);
  const structures = mapRowsBy(results[2], "sys.structure.structure_id");
  const blocks = mapRowsBy(results[3], "sys.module.module_id");
  const layers = mapRowsBy(results[4], "sys.subcontract.subcontract_id");
  const requirements = [];
  const reqById = new Map();
  (results[0] || []).forEach(function (row) {
    const id = String(pick(getRowField(row, "sys.need.need_id")) || "").trim();
    const pid = String(pick(getRowField(row, "sys.need.project_id")) || "").trim();
    if (!id || pid !== projectId || reqById.has(id)) return;
    const item = {id: id, name: String(pick(getRowField(row, "sys.need.requirement")) || "").trim()};
    reqById.set(id, item);
    requirements.push(item);
  });
  const features = [];
  (results[1] || []).forEach(function (row, index) {
    const status = String(pick(getRowField(row, "sys.step.status")) || "").trim();
    const reqId = String(pick(getRowField(row, "sys.step.need_id")) || "").trim();
    const req = reqById.get(reqId);
    if (!req) return;
    const structId = String(pick(getRowField(row, "sys.step.structure_id")) || "").trim();
    const structRow = structId ? (structures.get(structId) || null) : null;
    const blockId = structRow ? String(pick(getRowField(structRow, "sys.structure.module_id")) || "").trim() : "";
    const blockRow = blockId ? (blocks.get(blockId) || null) : null;
    const layerId = blockRow ? String(pick(getRowField(blockRow, "sys.module.subcontract_id")) || "").trim() : "";
    const layerRow = layerId ? (layers.get(layerId) || null) : null;
    const item = {
      key: String(row.id || ""),
      feaId: String(pick(getRowField(row, "sys.step.step_id")) || "").trim(),
      reqId: reqId,
      客户需求: req.name || String(pick(getRowField(row, "sys.step.requirement")) || "").trim(),
      专业分包: String((layerRow && pick(getRowField(layerRow, "sys.subcontract.subcontract"))) || (blockRow && pick(getRowField(blockRow, "sys.module.subcontract"))) || "").trim(),
      角色: String((layerRow && pick(getRowField(layerRow, "sys.subcontract.role"))) || "").trim(),
      系统模块: String((blockRow && pick(getRowField(blockRow, "sys.module.module"))) || (structRow && pick(getRowField(structRow, "sys.structure.module"))) || "").trim(),
      模块结构: String(pick(getRowField(row, "sys.step.structure")) || (structRow && pick(getRowField(structRow, "sys.structure.structure"))) || "").trim(),
      工序细项: String(pick(getRowField(row, "sys.step.step")) || "").trim(),
      描述: String(pick(getRowField(row, "sys.step.description")) || "").trim(),
      估点: pickNum(getRowField(row, "sys.step.points")),
      状态: status
    };
    if (!item.key) item.key = item.feaId || ("row-" + index);
    item.任务 = composeTask(item);
    features.push(item);
  });
  return {requirements: requirements, features: features};
}
function renderImportSteps() {
  const steps = document.getElementById("feaSteps");
  if (steps) {
    Array.prototype.forEach.call(steps.querySelectorAll("li"), function (li) {
      const n = Number(li.getAttribute("data-step"));
      li.className = n === importState.step ? "active" : (n < importState.step ? "done" : "");
    });
  }
}
function updateImportControls() {
  const st = importState;
  const step1 = st.step === 1;
  const all = document.getElementById("fea-all");
  const none = document.getElementById("fea-none");
  const back = document.getElementById("fea-back");
  const next = document.getElementById("fea-next");
  const add = document.getElementById("fea-add");
  if (back) back.classList.toggle("hidden", step1);
  if (next) next.classList.toggle("hidden", !step1);
  if (add) add.classList.toggle("hidden", step1);
  const picks = selectedImportFeatures(st);
  if (all) all.disabled = st.loading || !!st.error || !st.reqId;
  if (none) none.disabled = st.loading || !st.selected.size;
  if (back) back.disabled = st.busy;
  if (next) {
    next.disabled = st.loading || !!st.error || !picks.length;
    next.textContent = picks.length ? ("Next · " + picks.length + " chosen") : "Next";
  }
  if (add) {
    add.disabled = st.busy || !picks.length || !String(st.milestone || "").trim();
    add.textContent = st.busy ? "Importing…" : (picks.length ? ("Confirm import " + picks.length + " rows") : "Confirm import");
  }
  const meta = document.getElementById("fea-meta");
  if (meta) {
    if (st.loading || st.error) meta.textContent = "";
    else if (step1) {
      const visibleCount = st.features.filter(function (f) { return f.reqId === st.reqId; }).length;
      meta.textContent = visibleCount + " items in this requirement · " + picks.length + " chosen";
    } else meta.textContent = picks.length + " to import";
  }
  const msg = document.getElementById("fea-msg");
  if (msg) {
    msg.textContent = st.notice || "";
    msg.className = "import-msg" + (st.notice ? "" : " hidden") + (st.noticeError ? " err" : "");
  }
}
function renderImportStep1(body) {
  const st = importState;
  if (!st.reqId || !st.requirements.some(function (r) { return r.id === st.reqId; })) {
    const withFeatures = st.requirements.find(function (r) { return st.features.some(function (f) { return f.reqId === r.id; }); });
    st.reqId = (withFeatures || st.requirements[0]).id;
  }
  const counts = {};
  const pickedByReq = {};
  st.features.forEach(function (f) {
    counts[f.reqId] = (counts[f.reqId] || 0) + 1;
    if (st.selected.has(f.key) && !isIssuedFeature(f)) {
      pickedByReq[f.reqId] = (pickedByReq[f.reqId] || 0) + 1;
    }
  });
  const reqItems = st.requirements.map(function (r) {
    const active = r.id === st.reqId;
    const picked = pickedByReq[r.id] || 0;
    return '<button type="button" class="req-item' + (active ? " active" : "") + '" data-req="' + escapeHtml(r.id) + '" aria-pressed="' + (active ? "true" : "false") + '">'
      + '<span class="req-name">' + escapeHtml(r.name || r.id) + "</span>"
      + '<span class="req-meta">' + (counts[r.id] || 0) + " items"
      + (picked ? '<em class="req-picked">' + picked + " selected</em>" : "") + "</span></button>";
  }).join("");
  const visible = sortImportFeatures(st.features.filter(function (f) { return f.reqId === st.reqId; }));
  const cards = visible.map(function (f) {
    const done = isIssuedFeature(f);
    const checked = !done && st.selected.has(f.key);
    const path = [f.专业分包, f.系统模块, f.模块结构].filter(Boolean).join(" · ");
    return '<div class="fea-card' + (done ? " done" : "") + (checked ? " picked" : "") + '" data-key="' + escapeHtml(f.key)
      + '" role="checkbox" aria-checked="' + (checked ? "true" : "false") + '" aria-disabled="' + (done ? "true" : "false") + '" tabindex="' + (done ? "-1" : "0") + '">'
      + '<span class="fea-check" aria-hidden="true"></span>'
      + '<div class="fea-main"><div class="fea-title">' + escapeHtml(f.工序细项 || "—") + "</div>"
      + (path ? '<div class="fea-path">' + escapeHtml(path) + "</div>" : "")
      + (f.描述 ? '<div class="fea-desc">' + escapeHtml(f.描述) + "</div>" : "")
      + "</div>"
      + (done ? '<span class="fea-tag">已下发</span>' : "")
      + '<span class="fea-point">' + fmt(f.估点) + "</span></div>";
  }).join("");
  body.innerHTML = '<div class="import-swimlane">'
    + '<aside class="import-lane req-lane"><div class="lane-head"><span>Customer requirement</span><span class="lane-count">' + st.requirements.length + " requirements</span></div>"
    + '<div class="lane-list" id="fea-reqs">' + reqItems + "</div></aside>"
    + '<section class="import-lane fea-lane"><div class="lane-head fea-head"><span>Process detail</span>'
    + '<div class="lane-actions">'
    + '<button id="fea-all" class="ghost sm" type="button">Select all in this requirement</button>'
    + '<button id="fea-none" class="ghost sm" type="button">Clear selected</button>'
    + '</div><span id="fea-meta" class="import-meta"></span></div>'
    + '<div class="lane-list" id="fea-list">' + (cards || '<div class="empty">No process details linked to this requirement.</div>') + "</div></section></div>";
  const allBtn = body.querySelector("#fea-all");
  if (allBtn) allBtn.addEventListener("click", selectCurrentRequirementFeatures);
  const noneBtn = body.querySelector("#fea-none");
  if (noneBtn) noneBtn.addEventListener("click", clearImportSelection);
  Array.prototype.forEach.call(body.querySelectorAll("#fea-reqs .req-item"), function (btn) {
    btn.addEventListener("click", function () {
      const reqId = btn.getAttribute("data-req");
      if (!reqId || reqId === st.reqId) return;
      st.reqId = reqId;
      st.notice = "";
      st.noticeError = false;
      renderImport();
    });
  });
  Array.prototype.forEach.call(body.querySelectorAll("#fea-list .fea-card"), function (card) {
    const toggle = function () {
      const key = card.getAttribute("data-key");
      const feature = st.features.find(function (f) { return f.key === key; });
      if (!key || !feature || isIssuedFeature(feature)) return;
      if (st.selected.has(key)) st.selected.delete(key); else st.selected.add(key);
      st.notice = "";
      st.noticeError = false;
      renderImport();
    };
    card.addEventListener("click", toggle);
    card.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") return;
      event.preventDefault();
      toggle();
    });
  });
}
function renderImportStep2(body) {
  const st = importState;
  body.innerHTML = '<div class="import-milestone-step">'
    + '<input id="fea-milestone" class="milestone-input" type="text" value="' + escapeHtml(st.milestone)
    + '" placeholder="Enter milestone name" aria-label="Milestone" autocomplete="off"></div>';
  const input = document.getElementById("fea-milestone");
  if (input) {
    input.addEventListener("input", function () {
      st.milestone = input.value;
      st.notice = "";
      st.noticeError = false;
      updateImportControls();
    });
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") { event.preventDefault(); addSelected(); }
    });
    try { input.focus(); } catch (err) {}
  }
}
function renderImport() {
  const st = importState;
  renderImportSteps();
  const body = document.getElementById("fea-body");
  if (!body) { updateImportControls(); return; }
  if (st.loading) {
    body.innerHTML = '<div class="empty">Loading requirements and process items…</div>';
    updateImportControls();
    return;
  }
  if (st.error) {
    body.innerHTML = '<div class="empty">Failed to load: ' + escapeHtml(st.error) + "</div>";
    updateImportControls();
    return;
  }
  if (!st.requirements.length) {
    body.innerHTML = '<div class="empty">This project has no customer requirements — nothing to import.</div>';
    updateImportControls();
    return;
  }
  if (st.step === 2 && !selectedImportFeatures(st).length) st.step = 1;
  if (st.step === 2) renderImportStep2(body);
  else renderImportStep1(body);
  updateImportControls();
}
function importNext() {
  const st = importState;
  if (st.step !== 1 || st.loading || st.error) return;
  if (!selectedImportFeatures(st).length) {
    st.notice = "Select at least one process detail first";
    st.noticeError = true;
    updateImportControls();
    return;
  }
  st.step = 2;
  st.notice = "";
  st.noticeError = false;
  renderImport();
}
function importBack() {
  const st = importState;
  if (st.step !== 2 || st.busy) return;
  st.step = 1;
  st.notice = "";
  st.noticeError = false;
  renderImport();
}
function selectCurrentRequirementFeatures() {
  const st = importState;
  if (st.loading || st.error || !st.reqId) return;
  st.features.forEach(function (f) {
    if (f.reqId === st.reqId && !isIssuedFeature(f)) st.selected.add(f.key);
  });
  st.notice = "";
  st.noticeError = false;
  renderImport();
}
function clearImportSelection() {
  const st = importState;
  if (st.loading || st.busy) return;
  st.selected.clear();
  if (st.step === 2) st.step = 1;
  st.notice = "";
  st.noticeError = false;
  renderImport();
}
async function openImport() {
  if (!currentProject) return;
  if (CRED_MISSING) {
    setStatus("Credentials not loaded — cannot load process details", true);
    return;
  }
  const projectId = currentProject;
  const seq = ++importSeq;
  importState = createImportState();
  importState.loading = true;
  document.getElementById("mask").classList.remove("hidden");
  renderImport();
  try {
    const data = await fetchImportData(projectId);
    if (seq !== importSeq || projectId !== currentProject) return;
    importState.requirements = data.requirements;
    importState.features = data.features;
    importState.loading = false;
    if (data.requirements.length) {
      const first = data.requirements.find(function (r) {
        return data.features.some(function (f) { return f.reqId === r.id; });
      }) || data.requirements[0];
      importState.reqId = first.id;
    }
  } catch (err) {
    if (seq !== importSeq) return;
    importState.loading = false;
    importState.error = err.message || String(err);
  }
  renderImport();
}
function closeImport() {
  importSeq++;
  document.getElementById("mask").classList.add("hidden");
  importState = createImportState();
}
async function addSelected() {
  const st = importState;
  if (!currentProject || st.busy) return;
  if (st.loading || st.error) return;
  const picks = selectedImportFeatures(st);
  if (!picks.length) {
    st.notice = "No process details selected to add";
    st.noticeError = true;
    updateImportControls();
    return;
  }
  const milestone = String(st.milestone || "").trim();
  if (!milestone) {
    st.notice = "Enter milestone name";
    st.noticeError = true;
    updateImportControls();
    const input = document.getElementById("fea-milestone");
    if (input) input.focus();
    return;
  }
  st.busy = true;
  st.notice = "";
  st.noticeError = false;
  updateImportControls();
  const list = PLANS[currentProject] || (PLANS[currentProject] = []);
  rows = list;
  const basePriority = list.reduce(function (m, row) { return Math.max(m, Number(row.优先级) || 0); }, 0);
  let added = 0;
  const failed = [], featureFailed = [];
  for (let i = 0; i < picks.length; i++) {
    const f = picks[i];
    const row = normalizeRow({
      id: "", 里程碑: milestone, 任务: f.任务 || f.工序细项 || f.feaId || "", 角色: f.角色 || "", 状态: defaultStatus(),
      估点: f.估点, 优先级: basePriority + i + 1, 第几天开始: null, 第几天结束: null
    });
    try {
      if (CRED_MISSING) {
        row.id = "local-" + Date.now() + "-" + i;
        row._base = snapshot(row);
      } else {
        await postNewRow(row);
      }
      list.push(row);
      importedKeys.add(f.key);
      f.状态 = "已下发";
      st.selected.delete(f.key);
      added++;
      if (row.id && !CRED_MISSING) {
        try {
          await apiPost(CONF.editPath, {
            appName: FEATURE.app,
            tableName: FEATURE.table,
            record: {id: f.key, payloadFieldList: [{name: "sys.plan.status", value: "已下发"}]}
          });
        } catch (err) {
          featureFailed.push((f.工序细项 || f.feaId || f.key) + ": " + err.message);
        }
      }
    } catch (err) {
      failed.push((f.工序细项 || f.feaId || f.key) + ": " + err.message);
    }
  }
  st.busy = false;
  renderAll();
  const parts = [];
  if (added) parts.push("Added " + added + " rows");
  if (failed.length) parts.push("Add failed " + failed.length + " rows: " + failed.join("; "));
  if (featureFailed.length) parts.push("Process detail status update failed: " + featureFailed.join("; "));
  if (parts.length) setStatus(parts.join(" · "), failed.length > 0 || featureFailed.length > 0);
  if (failed.length) {
    st.notice = parts.join(" · ");
    st.noticeError = true;
    renderImport();
  } else {
    closeImport();
  }
}

function init() {
  document.addEventListener("click", function (event) {
    const box = document.getElementById("taskTree");
    if (!box || box.classList.contains("hidden")) return;
    if (box.contains(event.target) || (event.target.closest && event.target.closest(".task-view"))) return;
    closeTaskTree();
  }, true);
  document.getElementById("backBtn").addEventListener("click", function (event) {
    event.preventDefault();
    if (currentProject) {
      if (location.hash) location.hash = "";
      else showHome();
    }
  });
  document.getElementById("projectSearch").addEventListener("input", renderCards);
  const statusFilters = document.getElementById("projectStatusFilters");
  statusFilters.addEventListener("click", function (event) {
    const button = event.target.closest && event.target.closest("button[data-status]");
    if (!button) return;
    selectedStatus = button.getAttribute("data-status") || "";
    statusFilters.querySelectorAll("button[data-status]").forEach(function (item) {
      item.setAttribute("aria-pressed", String((item.getAttribute("data-status") || "") === selectedStatus));
    });
    renderCards();
  });
  document.getElementById("projectCards").addEventListener("click", function (event) {
    const card = event.target.closest && event.target.closest(".plan-card");
    if (!card) return;
    openProject(card.getAttribute("data-pid"));
  });
  document.getElementById("projectCards").addEventListener("keydown", function (event) {
    if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") return;
    const card = event.target.closest && event.target.closest(".plan-card");
    if (!card) return;
    event.preventDefault();
    openProject(card.getAttribute("data-pid"));
  });
  document.getElementById("import").addEventListener("click", openImport);
  document.getElementById("addMilestone").addEventListener("click", function () {
    insertRow(nextMilestoneName(), {focus: "group"});
  });
  document.getElementById("fea-close").addEventListener("click", closeImport);
  document.getElementById("fea-add").addEventListener("click", addSelected);
  document.getElementById("fea-next").addEventListener("click", importNext);
  document.getElementById("fea-back").addEventListener("click", importBack);
  document.getElementById("mask").addEventListener("click", function (event) {
    if (event.target === this) closeImport();
  });
  /* Detail table row selection (Shift range / Ctrl·Cmd toggle), right-click direct delete and bottom-right toast */
  const planRowsBox = document.getElementById("rows");
  document.addEventListener("pointerdown", function (event) {
    const menu = document.getElementById("planMenu");
    if (menu && menu.contains(event.target)) return;
    closePlanMenu();
  }, true);
  window.addEventListener("scroll", function () { closePlanMenu(); }, true);
  planRowsBox.addEventListener("mousedown", function (event) {
    if (event.button !== 0 || !event.shiftKey) return;
    const line = event.target.closest && event.target.closest(".row");
    if (!line) return;
    if (event.target.closest && event.target.closest("input:not([readonly]):not(.sel-box),textarea,select")) return;
    event.preventDefault(); event.stopPropagation();
  }, true);
  planRowsBox.addEventListener("click", function (event) {
    const line = event.target.closest && event.target.closest(".row");
    if (!line) return;
    const key = line.dataset.key || "";
    if (!key) return;
    const editing = event.target.closest && event.target.closest("input:not([readonly]):not(.sel-box),textarea,select");
    if (event.shiftKey) {
      if (editing) return;
      event.preventDefault(); event.stopPropagation();
      const base = planSelAnchor && planRowIndexByKey(planSelAnchor) >= 0 ? planSelAnchor : key;
      selectPlanRange(base, key);
      closeTaskTree();
      return;
    }
    if (event.metaKey || event.ctrlKey) {
      if (editing) return;
      event.preventDefault(); event.stopPropagation();
      togglePlanSelection(key);
      closeTaskTree();
      return;
    }
    const box = event.target.closest && event.target.closest(".sel-box");
    if (box) return;
    if (event.target.closest && event.target.closest(".del button")) return;
    selectOnlyPlanRow(key);
  }, true);
  planRowsBox.addEventListener("change", function (event) {
    const box = event.target.closest && event.target.closest(".sel-box");
    if (!box) return;
    const line = box.closest(".row");
    const key = line && line.dataset.key || "";
    if (!key) { syncPlanSelectionUi(); return; }
    if (box.checked) selectedPlanKeys.add(key); else selectedPlanKeys.delete(key);
    planSelAnchor = key;
    syncPlanSelectionUi();
  });
  planRowsBox.addEventListener("contextmenu", function (event) {
    const line = event.target.closest && event.target.closest(".row");
    if (!line) return;
    if (event.target.closest && event.target.closest("input:not([readonly]):not(.sel-box),textarea,select")) return;
    event.preventDefault();
    closeTaskTree();
    const key = line.dataset.key || "";
    if (!key) return;
    openPlanMenu(event.clientX, event.clientY, key);
  });
  const planSelAll = document.getElementById("planSelAll");
  const selectAllPlanRows = function () {
    selectedPlanKeys = new Set(rows.map(planRowKey));
    const first = rows[0];
    planSelAnchor = first ? planRowKey(first) : "";
    syncPlanSelectionUi();
  };
  if (planSelAll) planSelAll.addEventListener("change", function () {
    if (planSelAll.checked) selectAllPlanRows(); else clearPlanSelection();
  });
  const planSelHead = document.getElementById("planSelHead");
  if (planSelHead) planSelHead.addEventListener("click", function (event) {
    if (event.target === planSelAll) return;
    const total = rows.length;
    if (!total) return;
    if (selectedPlanKeys.size >= total) clearPlanSelection();
    else selectAllPlanRows();
  });
  const planMenuDelete = document.getElementById("planMenuDelete");
  if (planMenuDelete) planMenuDelete.addEventListener("click", function () {
    const keys = Array.from(selectedPlanKeys);
    closePlanMenu();
    deletePlanRows(keys);
  });
  const planMenuClear = document.getElementById("planMenuClear");
  if (planMenuClear) planMenuClear.addEventListener("click", function () {
    closePlanMenu(); clearPlanSelection();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    const menu = document.getElementById("planMenu");
    if (menu && !menu.classList.contains("hidden")) { closePlanMenu(); return; }
    const tree = document.getElementById("taskTree");
    if (tree && !tree.classList.contains("hidden")) { closeTaskTree(); return; }
    if (selectedPlanKeys.size) { clearPlanSelection(); return; }
    if (!document.getElementById("mask").classList.contains("hidden")) closeImport();
  });
  window.addEventListener("hashchange", route);
  loadPlansFromData();
  if (CRED_MISSING) {
    const warn = document.getElementById("warn");
    warn.textContent = "timus-cred.js not found next to this file — read-only preview (editable and draggable; changes are not written to the platform).";
    warn.classList.remove("hidden");
  }
  route();
}

init();
