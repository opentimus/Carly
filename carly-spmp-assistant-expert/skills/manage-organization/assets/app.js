const DATA = __DATA_JSON__;
__DIRECTORY_JS__
__API_JS__

let activeUnitId = "";
let memberQuery = "";
let memberEditState = null;
let memberEditSaving = false;
let paramApplied = false;

function typeOptions(current){
  return M.types.map(t => option(t, t, current)).join("");
}
function duplicateName(name, rid){
  return units.some(u => u.rid !== rid && u.name.trim().toLowerCase() === name.trim().toLowerCase());
}
function syncOrgUrl(){
  if(typeof history === "undefined" || !history.replaceState || typeof location === "undefined") return;
  const query = activeUnitId ? "?unit=" + encodeURIComponent(activeUnitId) : "";
  history.replaceState(null, "", (location.pathname || "") + query);
}
function render(){
  if(!paramApplied){
    paramApplied = true;
    if(unitParam){
      const hit = units.find(u => u.id === unitParam || u.name === unitParam);
      if(hit) activeUnitId = hit.id;
    }
  }
  if(activeUnitId && !unitFor(activeUnitId)) activeUnitId = "";
  const detail = !!activeUnitId;
  $("add").disabled = busy;
  $("orgsView").classList.toggle("hidden", detail);
  $("membersView").classList.toggle("hidden", !detail);
  $("add").classList.toggle("hidden", detail);
  $("addMember").classList.toggle("hidden", !detail);
  $("addMember").disabled = busy || !unitFor(activeUnitId);
  if(detail){ renderMembers(); return; }
  badges([["Organization", units.length], ["Member", new Set(members.map(m => m.person).filter(Boolean)).size]]);
  const counts = new Map();
  for(const m of members) counts.set(m.unit, (counts.get(m.unit) || 0) + 1);
  const q = $("search").value.trim().toLowerCase();
  const list = units.filter(u => [u.name, u.id, displayName(u.owner)].join(" ").toLowerCase().includes(q));
  $("cards").innerHTML = list.map(u => {
    const count = counts.get(u.id) || 0;
    const editBtn = '<button type="button" class="edit-org" data-edit-org="' + esc(u.rid) + '" title="Edit organization" aria-label="Edit organization">' +
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.2 2.8l2 2L6 12H4v-2l7.2-7.2z"/></svg>Edit organization</button>';
    return '<article data-rid="' + esc(u.rid) + '" data-unit="' + esc(u.id || "") + '" tabindex="0" class="' + (activeUnitId && activeUnitId === u.id ? "selected" : "") + '">' +
      '<div class="head"><div class="person"><span class="avatar">' + esc(Array.from(u.name || "O")[0] || "O") + '</span>' +
      '<div><h2>' + esc(u.name || "Untitled organization") + '</h2><small>' + esc(u.id || "Generating ID") + '</small></div></div></div>' +
      '<dl><dt>Owner</dt><dd>' + esc(displayName(u.owner)) + '</dd><dt>Note</dt><dd>' + esc(u.note || "—") + '</dd></dl>' +
      '<div class="foot"><span class="sub">' + count + ' members</span>' + editBtn + '</div></article>';
  }).join("") || '<div class="empty">' + (q ? "No matching organization" : "No organizations yet; click \"New organization\" to start.") + '</div>';
}
function memberList(){ return members.filter(m => m.unit === activeUnitId); }
function filterMembers(list){
  const q = memberQuery.trim().toLowerCase();
  if(!q) return list;
  return list.filter(m => [displayName(m.person), m.id, m.role, m.type].join(" ").toLowerCase().includes(q));
}
function renderMembers(){
  const u = unitFor(activeUnitId) || {};
  const list = memberList();
  const filtered = filterMembers(list);
  badges([["Member", new Set(list.map(m => m.person).filter(Boolean)).size],
    ...M.types.map(t => [t, list.filter(m => m.type === t).length])]);
  $("unitDetail").innerHTML =
    '<div class="unit-hero">' +
      '<span class="avatar unit-avatar">' + esc(Array.from(u.name || "O")[0] || "O") + '</span>' +
      '<div class="unit-hero-main"><h2>' + esc(u.name || "Untitled organization") + '</h2>' +
        '<p class="unit-meta"><span translate="no">' + esc(u.id || "Generating ID") + '</span><span> · </span><span>Owner ' + esc(displayName(u.owner)) + '</span>' +
        (u.note ? '<span> · </span><span>' + esc(u.note) + '</span>' : '') + '</p></div>' +
      '<button type="button" class="edit-org" data-edit-org-detail="' + esc(u.rid) + '" title="Edit organization" aria-label="Edit organization">' +
        '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.2 2.8l2 2L6 12H4v-2l7.2-7.2z"/></svg>Edit organization</button>' +
    '</div>';
  $("rows").innerHTML = filtered.map(memberRowHtml).join("") || '<tr><td colspan="4" class="member-empty">' +
    (!list.length ? 'This organization has no members yet — click "+ New member" at top right' : 'No matching members') + '</td></tr>';
}
function memberRowHtml(m){
  const name = displayName(m.person);
  const editing = !!memberEditState && memberEditState.rid === m.rid;
  const roleCell = editing
    ? '<td><input class="inline-edit role-edit" data-edit-role value="' + esc(memberEditState.role) + '" placeholder="Role"' + (memberEditState.saving ? " disabled" : "") + '></td>'
    : '<td>' + esc(m.role || "—") + '</td>';
  const typeCell = editing
    ? '<td><select class="inline-edit type-edit" data-edit-type' + (memberEditState.saving ? " disabled" : "") + '>' + option("", "Not set", memberEditState.type || "") + typeOptions(memberEditState.type || "") + '</select></td>'
    : '<td><span class="chip ' + (m.type === "正式" ? "formal" : "") + '">' + esc(m.type || "Not set") + '</span></td>';
  const actions = editing
    ? '<td class="member-actions"><button type="button" class="link" data-action="save-edit"' + (memberEditState.saving ? " disabled" : "") + '>' + (memberEditState.saving ? "Saving…" : "Save") + '</button><button type="button" class="link" data-action="cancel-edit"' + (memberEditState.saving ? " disabled" : "") + '>Cancel</button></td>'
    : '<td class="member-actions"><button type="button" class="link" data-action="edit">Edit</button><button type="button" class="link danger" data-action="remove">Remove</button></td>';
  return '<tr data-rid="' + esc(m.rid) + '"><td><div class="person"><span class="avatar">' + esc(Array.from(name)[0] || "?") + '</span>' +
    '<div><b>' + esc(name) + '</b><small>' + esc(m.id || "—") + '</small></div></div></td>' + roleCell + typeCell + actions + '</tr>';
}
function editUnit(u){
  dialog(u ? "Edit organization" : "New organization",
    '<label>Organization name<input id="name" autofocus required value="' + esc(u?.name) + '" placeholder="Enter organization name"></label>' +
    '<label>Owner<select id="owner">' + option("", "Not set", u?.owner) + personOptions(u?.owner) + '</select></label>' +
    '<label>Note<textarea id="note" rows="3" placeholder="Optional">' + esc(u?.note) + '</textarea></label>',
    u ? "Save changes" : "New organization", async() => {
      const name = $("name").value.trim(), owner = $("owner").value, note = $("note").value.trim();
      if(!name) throw Error("Enter an organization name");
      if(duplicateName(name, u?.rid)) throw Error("That organization name already exists");
      const fields = [];
      if(name !== u?.name) fields.push(field(UF.unit, inputText(name)));
      if(owner !== (u?.owner || "")) fields.push(field(UF.owner, userValue(owner)));
      if(note !== (u?.note || "")) fields.push(field(UF.note, inputText(note)));
      if(!fields.length) return;
      await write(U, u ? "edit" : "add", u?.rid, fields);
      $("search").value = "";
      return {message: u ? "Organization updated" : "Organization created", check: () => units.some(x => (!u || x.rid === u.rid) && x.name === name && x.owner === owner && x.note === note)};
    });
}
function deleteUnit(u){
  if(members.some(m => m.unit === u.id)) return notify("This organization still has members — move or remove them first.", true);
  dialog("Delete organization", '<p>Delete "' + esc(u.name) + '" (' + esc(u.id) + ')? This cannot be undone.</p>', "Confirm delete", async() => {
    await write(U, "delete", u.rid);
    return {message: "Organization deleted", check: () => !units.some(x => x.rid === u.rid)};
  }, true);
}
function openUnitMembers(card){
  if(!card) return;
  const unitId = card.dataset.unit || "";
  if(!unitId || !unitFor(unitId)) return;
  activeUnitId = unitId;
  memberQuery = "";
  memberEditState = null;
  if($("memberSearch")) $("memberSearch").value = "";
  syncOrgUrl();
  render();
  if(typeof window !== "undefined" && window.scrollTo) try{ window.scrollTo({top:0}); }catch(e){}
}
function backToOrganizations(){
  activeUnitId = "";
  memberQuery = "";
  memberEditState = null;
  if($("memberSearch")) $("memberSearch").value = "";
  syncOrgUrl();
  render();
}
function memberDuplicate(uid, person, rid){
  return members.some(m => m.unit === uid && m.person === person && m.rid !== rid);
}
function memberIsOwner(m){ return !!m.person && unitFor(m.unit)?.owner === m.person; }
function memberFields(uid, person, role, type, current){
  const fields = [];
  if(!current) fields.push(field(MF.member, userValue(person)));
  if(uid !== current?.unit) fields.push(field(MF.unit_id, inputText(uid)));
  if(role !== (current?.role || "")) fields.push(field(MF.role, inputText(role)));
  if(type !== (current?.type || "")) fields.push(field(MF.type, type));
  return fields;
}
function openAddMemberDialog(){
  if(busy) return;
  const uid = activeUnitId, u = unitFor(uid);
  if(!u) return;
  dialog("New member",
    '<p class="member-target">Will join <b>' + esc(u.name) + '</b> · ' + esc(u.id) + '</p>' +
    '<label>Member<select id="mPerson" required><option value="">Select a member</option>' + personOptions() + '</select></label>' +
    '<label>Role<input id="mRole" type="text" placeholder="Optional" autocomplete="off"></label>' +
    '<label>Type<select id="mType">' + option("", "Not set", "") + typeOptions("") + '</select></label>',
    "Confirm add", async() => {
      const person = $("mPerson").value;
      const role = $("mRole").value.trim(), type = $("mType").value;
      if(!person) throw Error("Select a member");
      if(memberDuplicate(uid, person)) throw Error("This member is already in the organization");
      const fields = memberFields(uid, person, role, type, null);
      await write(MB, "add", null, fields);
      return {message: "Member added", check: () => memberDuplicate(uid, person)};
    });
}
function startMemberEdit(m){
  if(!m || busy || memberEditSaving) return;
  memberEditState = {rid: m.rid, role: m.role || "", type: m.type || "", saving: false};
  renderMembers();
  const inp = $("rows").querySelector("[data-edit-role]");
  if(inp){ try{ inp.focus(); if(inp.select) inp.select(); }catch(e){} }
}
function cancelMemberEdit(){
  if(memberEditSaving) return;
  memberEditState = null;
  renderMembers();
}
async function saveMemberEdit(m){
  if(!m || busy || memberEditSaving) return;
  const roleEl = $("rows").querySelector("[data-edit-role]");
  const typeEl = $("rows").querySelector("[data-edit-type]");
  const role = roleEl ? roleEl.value.trim() : "";
  const type = typeEl ? typeEl.value : "";
  const fields = [];
  if(role !== (m.role || "")) fields.push(field(MF.role, inputText(role)));
  if(type !== (m.type || "")) fields.push(field(MF.type, type));
  if(!fields.length){ memberEditState = null; renderMembers(); return; }
  memberEditSaving = true;
  if(memberEditState){ memberEditState.role = role; memberEditState.type = type; memberEditState.saving = true; }
  renderMembers();
  try{
    await write(MB, "edit", m.rid, fields);
    memberEditState = null;
    await refresh("Member updated", () => members.some(x => x.rid === m.rid && x.role === role && x.type === type));
  }catch(error){
    if(error.message.includes("result unknown")){
      memberEditState = null;
      memberEditSaving = false;
      await refresh(error.message, null, true);
      return;
    }
    if(memberEditState) memberEditState.saving = false;
    renderMembers();
    notify("Update failed: " + error.message, true);
    memberEditSaving = false;
    return;
  }
  memberEditSaving = false;
}
function removeMember(m){
  if(memberIsOwner(m)) return notify("This member owns the organization — change or clear the owner first.", true);
  dialog("Remove member", '<p>Remove "' + esc(displayName(m.person)) + '" from "' + esc(unitFor(m.unit)?.name || m.unit) + '"? Only the membership is removed; the account and history are kept.</p>',
    "Confirm removal", async() => {
      await write(MB, "delete", m.rid);
      return {message: "Member removed", check: () => !members.some(x => x.rid === m.rid)};
    }, true);
}
$("cards").onclick = e => {
  const editBtn = e.target.closest("[data-edit-org]");
  if(editBtn){
    const u = units.find(x => x.rid === editBtn.dataset.editOrg);
    if(u) openEditOrgPanel(u, editBtn);
    return;
  }
  if(e.target.closest("a,button")) return;
  openUnitMembers(e.target.closest("article[data-rid]"));
};
$("cards").onkeydown = e => {
  if(e.key !== "Enter" && e.key !== " ") return;
  if(e.target.closest("a,button")) return;
  const card = e.target.closest("article[data-rid]");
  if(!card) return;
  e.preventDefault();
  openUnitMembers(card);
};
if($("backOrg")) $("backOrg").onclick = backToOrganizations;
if($("addMember")) $("addMember").onclick = () => { if(!busy) openAddMemberDialog(); };
if($("memberSearch")) $("memberSearch").oninput = e => { memberQuery = e.target.value; renderMembers(); };
if($("unitDetail")) $("unitDetail").onclick = e => {
  const btn = e.target.closest ? e.target.closest("[data-edit-org-detail]") : null;
  if(!btn) return;
  const u = units.find(x => x.rid === btn.dataset.editOrgDetail);
  if(u) openEditOrgPanel(u, btn);
};
if($("rows")){
  $("rows").onclick = e => {
    const btn = e.target.closest ? e.target.closest("[data-action]") : null;
    if(!btn || busy || memberEditSaving) return;
    const row = btn.closest("tr");
    const m = row ? members.find(x => x.rid === row.dataset.rid) : null;
    if(!m) return;
    const action = btn.dataset.action;
    if(action === "edit") startMemberEdit(m);
    else if(action === "save-edit") saveMemberEdit(m);
    else if(action === "cancel-edit") cancelMemberEdit();
    else if(action === "remove") removeMember(m);
  };
  $("rows").onkeydown = e => {
    if(!memberEditState) return;
    const tr = e.target.closest("tr");
    if(!tr || tr.dataset.rid !== memberEditState.rid) return;
    if(e.key === "Escape"){ e.preventDefault(); cancelMemberEdit(); return; }
    if(e.key === "Enter" && e.target.matches && e.target.matches("[data-edit-role]")){
      e.preventDefault();
      const m = members.find(x => x.rid === memberEditState.rid);
      if(m) saveMemberEdit(m);
    }
  };
}
let orgPanelAnchor = null, editOrgTarget = null;
function positionCreatePanel(){
  const panel = $("createPanel"), btn = orgPanelAnchor || $("add");
  if(!panel || panel.classList.contains("hidden")) return;
  const vw = window.innerWidth || 1024, vh = window.innerHeight || 768;
  const w = Math.min(340, Math.max(260, vw - 24));
  const r = btn && btn.getBoundingClientRect ? btn.getBoundingClientRect() : {right: vw - 16, bottom: 64, left: vw - 16};
  const preferRight = r.right !== undefined ? r.right : vw - 16;
  const left = Math.max(12, Math.min(vw - w - 12, preferRight - w));
  panel.style.width = w + "px";
  panel.style.left = Math.round(left) + "px";
  const h = panel.offsetHeight || 320;
  let top = (r.bottom !== undefined ? r.bottom : 64) + 8;
  if(top + h > vh - 12) top = Math.max(12, vh - h - 12);
  panel.style.top = Math.round(top) + "px";
}
function openCreatePanel(){
  if(busy) return;
  const panel = $("createPanel");
  if(!panel) return;
  editOrgTarget = null; orgPanelAnchor = $("add");
  $("orgPanelTitle").textContent = "New organization";
  $("orgPanelSub").textContent = "Fill in the following; the name is required and unique.";
  $("orgNameLabel").textContent = "Organization name";
  $("createSubmit").textContent = "New organization";
  panel.setAttribute("aria-label", "New organization");
  panel.classList.remove("hidden");
  positionCreatePanel();
  $("add").setAttribute("aria-expanded", "true");
  $("cName").value = "";
  $("cNote").value = "";
  $("cOwner").innerHTML = option("", "Not set", "") + personOptions("");
  $("createError").textContent = "";
  const nameEl = $("cName");
  if(nameEl && nameEl.focus) try{ nameEl.focus(); }catch(e){}
}
function openEditOrgPanel(u, btn){
  if(!u || busy || saving) return;
  const panel = $("createPanel");
  if(!panel) return;
  editOrgTarget = u; orgPanelAnchor = btn || null;
  $("orgPanelTitle").textContent = "Edit organization";
  $("orgPanelSub").textContent = "ID: " + (u.id || "Generating") + " · name, owner and note are editable";
  $("orgNameLabel").textContent = "Organization code / name";
  $("createSubmit").textContent = "Save changes";
  panel.setAttribute("aria-label", "Edit organization");
  $("cName").value = u.name || "";
  $("cNote").value = u.note || "";
  $("cOwner").innerHTML = option("", "Not set", u.owner || "") + personOptions(u.owner || "");
  $("createError").textContent = "";
  panel.classList.remove("hidden");
  positionCreatePanel();
  const nameEl = $("cName");
  if(nameEl && nameEl.focus) try{ nameEl.focus(); if(nameEl.select) nameEl.select(); }catch(e){}
}
function closeCreatePanel(){
  const panel = $("createPanel");
  if(!panel) return;
  panel.classList.add("hidden");
  $("add").setAttribute("aria-expanded", "false");
  orgPanelAnchor = null; editOrgTarget = null;
}
if(typeof window !== "undefined" && window.addEventListener){
  window.addEventListener("resize", () => { const p = $("createPanel"); if(p && !p.classList.contains("hidden")) positionCreatePanel(); });
  window.addEventListener("scroll", () => { const p = $("createPanel"); if(p && !p.classList.contains("hidden")) positionCreatePanel(); }, {passive: true});
}
document.addEventListener("click", e => {
  const panel = $("createPanel");
  if(!panel || panel.classList.contains("hidden")) return;
  if(e.target.closest && (e.target.closest("#createPanel") || e.target.closest("#add") || e.target.closest("[data-edit-org]") || e.target.closest("[data-edit-org-detail]"))) return;
  closeCreatePanel();
});
document.addEventListener("keydown", e => {
  if(e.key !== "Escape" || saving) return;
  const panel = $("createPanel");
  if(panel && !panel.classList.contains("hidden")) closeCreatePanel();
});
async function submitCreatePanel(event){
  if(event) event.preventDefault();
  if(saving || busy) return;
  const edit = editOrgTarget;
  const nameEl = $("cName"), ownerEl = $("cOwner"), noteEl = $("cNote"), errEl = $("createError");
  const name = nameEl.value.trim(), owner = ownerEl.value, note = noteEl.value.trim();
  errEl.textContent = "";
  if(!name){ errEl.textContent = "Enter " + (edit ? "an organization code" : "an organization name"); try{ nameEl.focus(); }catch(e){} return; }
  const dup = duplicateName(name, edit ? edit.rid : undefined);
  if(dup){ errEl.textContent = "That organization " + (edit ? "code" : "name") + " already exists"; try{ nameEl.focus(); }catch(e){} return; }
  let fields = [];
  if(edit){
    if(name !== (edit.name || "")) fields.push(field(UF.unit, inputText(name)));
    if(owner !== (edit.owner || "")) fields.push(field(UF.owner, userValue(owner)));
    if(note !== (edit.note || "")) fields.push(field(UF.note, inputText(note)));
    if(!fields.length){ closeCreatePanel(); return; }
  }else{
    fields.push(field(UF.unit, inputText(name)));
    if(owner) fields.push(field(UF.owner, userValue(owner)));
    if(note) fields.push(field(UF.note, inputText(note)));
  }
  saving = true;
  $("createForm").inert = true;
  $("createCancel").disabled = $("createSubmit").disabled = true;
  $("createSubmit").textContent = edit ? "Saving…" : "Creating…";
  try{
    await write(U, edit ? "edit" : "add", edit ? edit.rid : undefined, fields);
    if(!edit) $("search").value = "";
    closeCreatePanel();
    if(edit){
      await refresh("Organization updated", () => units.some(x => x.rid === edit.rid && x.name === name && x.owner === owner && x.note === note));
    }else{
      await refresh("Organization created", () => units.some(x => x.name === name && x.owner === owner && x.note === note));
    }
  }catch(error){
    errEl.textContent = error.message;
    if(error.message.includes("result unknown")){
      closeCreatePanel();
      await refresh(error.message, null, true);
    }
  }finally{
    saving = false;
    $("createForm").inert = false;
    $("createCancel").disabled = $("createSubmit").disabled = false;
    $("createSubmit").textContent = "New organization";
    if(editOrgTarget) $("createSubmit").textContent = "Save changes";
  }
}
$("search").oninput = render;
$("add").onclick = () => { if(!busy) openCreatePanel(); };
$("createCancel").onclick = closeCreatePanel;
$("createForm").onsubmit = submitCreatePanel;
init();
