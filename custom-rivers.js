"use strict";
// Custom rivers: local reading lists, saved through the background (one serialized writer),
// isolated per "account:userId". No social relationship is changed here.
(() => {
  const $ = id => document.getElementById(id), core = QuietRiverCore;
  const MAX_NAME = 20, MAX_RIVERS = 10, MAX_MEMBERS = 100, FOLLOWING_FRESH = 6 * 3600e3;
  const colors = ["#5479A8", "#43856B", "#9465A8", "#B77B35", "#C45E70"];
  let state = null, owner = "", rivers = [], draft = null, pendingDelete = null, busy = false, seq = 0, note = "";
  const make = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const ownerOf = s => s?.account && /^\d+$/.test(String(s?.ownId || "")) ? `${s.account}:${s.ownId}` : "";
  const validColor = c => /^#[0-9a-f]{6}$/i.test(c || "") ? c : colors[0];
  function button(text, fn) { const b = make("button", text, "link"); b.type = "button"; b.addEventListener("click", fn); return b; }
  function setStatus(text) { note = text; $("custom-status").textContent = text; }
  async function send(message) {
    const r = await chrome.runtime.sendMessage(message);
    if (!r || r.error) throw Error(r?.error || "插件沒有回應");
    return r;
  }

  async function load() {
    const n = ++seq;
    try {
      const r = await chrome.runtime.sendMessage({type: "state"});
      if (n !== seq) return;
      const next = ownerOf(r?.state);
      if (next !== owner) { draft = null; pendingDelete = null; note = ""; } // never edit another account's list
      state = r?.state || null; owner = next;
      rivers = Array.isArray(r?.customRivers) ? r.customRivers : [];
      render();
    } catch (e) { setStatus("讀取失敗：" + e.message); }
  }

  // The full following list is the main source of members: read it once when the editor
  // opens (API in the own-river tab, Friends page as fallback) unless a recent one exists.
  function followingReady() { return !!state?.followingFull?.complete; }
  function ensureFollowing() {
    if (!state || state.followingReading || state.syncing) return;
    const full = state.followingFull;
    if (full?.complete && Date.now() - (full.readAt || 0) < FOLLOWING_FRESH) return;
    chrome.runtime.sendMessage({type: "readFollowing"}).then(r => { if (r?.error) setStatus("關注名單：" + r.error); }).catch(() => {});
  }
  function followingNote() {
    if (!draft || !state) return "";
    if (state.followingReading) return "正在讀取完整關注名單…";
    if (state.followingError) return "關注名單：" + state.followingError;
    if (!followingReady()) return "尚未讀取完整關注名單，目前只列出好友與互相關注。";
    return "";
  }

  function render() {
    const list = $("custom-list");
    list.replaceChildren();
    $("custom-count").textContent = `${rivers.length} 個`;
    $("custom-add").disabled = !owner || busy || rivers.length >= MAX_RIVERS;
    $("custom-add").hidden = !!draft || !!pendingDelete;
    $("custom-editor").hidden = !draft;
    $("custom-delete-confirm").hidden = !pendingDelete;
    $("custom-sync").disabled = !!(state?.followingReading || state?.syncing);
    $("custom-sync").setAttribute("aria-busy", String(!!state?.followingReading));
    if (!rivers.length) list.append(make("p", owner ? "尚未建立自訂河道。" : "請先設定帳號並同步名單。", "empty-list"));
    for (const r of rivers) {
      const line = make("div", undefined, "custom-item"), identity = make("span", undefined, "identity");
      const dot = make("span", undefined, "river-dot"); dot.style.background = validColor(r.color);
      identity.append(make("strong", r.name), make("small", `${r.members.length} 位噗友`));
      line.append(dot, identity, button("編輯", () => edit(r)), button("刪除", () => {
        if (busy) return;
        draft = null; pendingDelete = r.id;
        $("custom-delete-text").textContent = `刪除「${r.name}」？不會改變任何追蹤關係。`;
        render();
        $("custom-delete-cancel").focus();
      }));
      list.append(line);
    }
    $("custom-status").textContent = followingNote() || note;
    if (draft) renderMembers();
  }
  function edit(r) {
    if (busy || !owner || (!r && rivers.length >= MAX_RIVERS)) return;
    pendingDelete = null; note = "";
    draft = {id: r?.id || crypto.randomUUID(), members: new Map((r?.members || []).map(m => [m.id, m]))};
    $("custom-name").value = r?.name || "";
    $("custom-color").value = validColor(r?.color || colors[rivers.length % colors.length]);
    $("custom-search").value = "";
    $("custom-filter").value = "lists";
    fieldError("custom-name-error", ""); fieldError("custom-form-error", "");
    render();
    ensureFollowing();
    $("custom-name").focus();
  }
  // 全部名單: everything synced plus current members / 關注中: followed, not friends / 朋友.
  function candidates(filter) {
    const lists = state?.lists || {}, friends = lists.friends || [];
    const followed = [...friends, ...(lists.following || []), ...(followingReady() ? state.followingFull.rows : [])];
    if (filter === "friends") return friends;
    if (filter === "following") { const f = new Set(friends.map(r => String(r.id))); return followed.filter(r => !f.has(String(r.id))); }
    return [...followed, ...(lists.fans || []), ...draft.members.values()];
  }
  function renderMembers() {
    if (!draft) return;
    const q = $("custom-search").value.trim().toLowerCase();
    const rows = core.merge({}, {friends: candidates($("custom-filter").value)}, state?.account).friends
      .filter(r => r.id && r.id !== String(state?.ownId) && `${r.display || ""} ${r.name}`.toLowerCase().includes(q));
    const box = $("custom-members");
    box.replaceChildren();
    for (const r of rows) {
      const line = make("label", undefined, "user-row"), avatar = make("span", (r.display || r.name || "?")[0], "avatar");
      const identity = make("span", undefined, "identity"), check = make("input");
      const src = core.avatarUrl(r.avatar);
      if (src) {
        const img = make("img"); img.alt = ""; img.loading = "lazy"; img.referrerPolicy = "no-referrer"; img.src = src;
        // Append right away: a lazy image that is not in the page never starts loading.
        avatar.replaceChildren(img);
        img.addEventListener("error", () => { avatar.replaceChildren(); avatar.textContent = (r.display || r.name || "?")[0]; }, {once: true});
      }
      identity.append(make("strong", r.display || r.name), make("small", "@" + r.name));
      const tags = make("span", undefined, "river-tags");
      for (const river of rivers.filter(x => x.members.some(m => m.id === r.id))) {
        const tag = make("span", river.name, "river-tag"); tag.style.borderColor = tag.style.color = validColor(river.color); tags.append(tag);
      }
      if (tags.childNodes.length) identity.append(tags);
      check.type = "checkbox"; check.checked = draft.members.has(r.id);
      check.addEventListener("change", () => {
        if (check.checked && draft.members.size >= MAX_MEMBERS) { check.checked = false; fieldError("custom-form-error", `每條河道最多 ${MAX_MEMBERS} 人。`); return; }
        fieldError("custom-form-error", "");
        if (check.checked) draft.members.set(r.id, r); else draft.members.delete(r.id);
        count();
      });
      line.append(avatar, identity, check);
      box.append(line);
    }
    if (!rows.length) box.append(make("p", state?.followingReading ? "讀取中…" : "沒有符合條件的帳號。", "empty-list"));
    count();
  }
  function count() { $("custom-selected").textContent = `已選取 ${draft.members.size} / ${MAX_MEMBERS} 人`; }

  async function persist(message, done) {
    if (busy || !owner) return;
    busy = true; render();
    const target = owner;
    try {
      const {state: s} = await chrome.runtime.sendMessage({type: "state"});
      if (ownerOf(s) !== target) throw Error("帳號已變更，請重新開啟設定。");
      rivers = (await send(message)).customRivers || [];
      draft = null; pendingDelete = null;
      setStatus(done);
    } catch (e) {
      if (draft) { const name = /同名|名稱/.test(e.message); fieldError(name ? "custom-name-error" : "custom-form-error", e.message); }
      else setStatus(e.message);
    }
    finally { busy = false; render(); }
  }

  $("custom-add").addEventListener("click", () => edit());
  $("custom-cancel").addEventListener("click", () => { draft = null; note = ""; fieldError("custom-name-error", ""); fieldError("custom-form-error", ""); render(); });
  $("custom-search").addEventListener("input", renderMembers);
  $("custom-filter").addEventListener("change", renderMembers);
  function fieldError(id, text) {
    const e = $(id); e.textContent = text; e.hidden = !text;
    if (id === "custom-name-error") $("custom-name").setAttribute("aria-invalid", String(!!text));
  }
  function nameProblem(name) {
    if (!name) return "請輸入河道名稱。";
    const length = [...name].length;
    if (length > MAX_NAME) return `名稱最多 ${MAX_NAME} 字，目前 ${length} 字。`;
    if (rivers.some(r => r.id !== draft.id && r.name.toLowerCase() === name.toLowerCase())) return `已經有「${name}」這條河道，請換個名稱。`;
    return "";
  }
  $("custom-name").addEventListener("input", () => {
    if (!draft) return;
    const name = $("custom-name").value.trim();
    fieldError("custom-name-error", name ? nameProblem(name) : "");
  });
  $("custom-editor").addEventListener("submit", e => {
    e.preventDefault();
    if (!draft) return;
    const name = $("custom-name").value.trim(), problem = nameProblem(name);
    fieldError("custom-name-error", problem);
    fieldError("custom-form-error", !draft.members.size ? "請至少選擇一位噗友。" : "");
    if (problem) { $("custom-name").focus(); return; }
    if (!draft.members.size) return;
    if (!draft.id || (!rivers.some(r => r.id === draft.id) && rivers.length >= MAX_RIVERS)) { fieldError("custom-form-error", `最多 ${MAX_RIVERS} 條河道。`); return; }
    const record = {id: draft.id, name, color: validColor($("custom-color").value), members: [...draft.members.values()].map(core.normalize)};
    persist({type: "customSave", river: record}, `已儲存「${name}」。在河道右下角的選單即可切換。`);
  });
  $("custom-delete-cancel").addEventListener("click", () => { pendingDelete = null; render(); });
  $("custom-delete-ok").addEventListener("click", () => {
    const id = pendingDelete;
    if (id) persist({type: "customDelete", id}, "已刪除。");
  });
  document.addEventListener("qr-page", e => { if (e.detail !== "custom") { draft = null; pendingDelete = null; render(); } });
  $("custom-sync").addEventListener("click", () => chrome.runtime.sendMessage({type: "readFollowing"}).catch(() => {}));
  load();
  $("advanced-back").addEventListener("click", () => { draft = null; pendingDelete = null; note = ""; render(); });
  chrome.storage.onChanged.addListener((c, a) => { if (a === "local" && (c.state || c.customRivers)) load(); });
})();
