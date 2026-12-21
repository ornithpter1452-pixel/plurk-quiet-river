(function(root) {
  "use strict";
  const kinds = ["friends","fans","following","mutual"];
  function nickname(value) {
    const name = String(value || "").trim().replace(/^@/, "").toLowerCase();
    return /^[a-z0-9_][a-z0-9_.-]{0,79}$/i.test(name) && !/^\d+$/.test(name) ? name : "";
  }
  function profileName(link) {
    if (!link) return "";
    try {
      const url = new URL(link, "https://www.plurk.com/");
      if (url.protocol !== "https:" || !["www.plurk.com","plurk.com"].includes(url.hostname)) return "";
      const parts = url.pathname.split("/").filter(Boolean);
      return parts.length === 1 ? nickname(decodeURIComponent(parts[0])) : "";
    } catch { return ""; }
  }
  function accountName(value) { return nickname(value) || (/^https:\/\//i.test(String(value)) ? profileName(value) : ""); }
  function ownRiver(path, account) {
    try { return Boolean(account && decodeURIComponent(path).replace(/\/+$/, "").toLowerCase() === "/" + account); }
    catch { return false; }
  }
  // Only Plurk's own avatar hosts are accepted.
  function avatarUrl(value) {
    try {
      const u = new URL(String(value || ""), "https://www.plurk.com/");
      if (u.protocol !== "https:") return "";
      if (u.hostname === "avatars.plurk.com" || (u.hostname === "www.plurk.com" && u.pathname.startsWith("/static/"))) return u.href.slice(0, 200);
    } catch {}
    return "";
  }
  function normalize(record) {
    const id = String(record?.id || "");
    const name = nickname(record?.name);
    const out = { id: /^\d+$/.test(id) && id !== "99999" ? id : "", name };
    const avatar = avatarUrl(record?.avatar);
    if (avatar) out.avatar = avatar;
    const display = String(record?.display || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (display) out.display = display;
    // Explicitly unfollowed friend; used only for mutual-mode historical requests.
    if (record?.unfollowed === true) out.unfollowed = true;
    return out;
  }
  function merge(previous, incoming, account) {
    const output = {};
    for (const kind of kinds) {
      const records = new Map();
      for (const raw of [...(previous?.[kind] || []), ...(incoming?.[kind] || [])]) {
        const r = normalize(raw);
        if ((!r.id && !r.name) || r.name === account) continue;
        // Prefer stable numeric identity; coalesce a name-only row when its ID arrives.
        const nameKey = "name:" + r.name;
        const key = r.id ? "id:" + r.id : nameKey;
        const old = records.get(key);
        if (r.id && r.name) records.delete(nameKey);
        if (!r.id && r.name && [...records.values()].some(x => x.name === r.name && x.id)) continue;
        const next = {id:r.id || old?.id || "", name:r.name || old?.name || ""};
        const avatar = r.avatar || old?.avatar, display = r.display || old?.display;
        if (avatar) next.avatar = avatar;
        if (display) next.display = display;
        if (r.unfollowed) next.unfollowed = true; // a fresh record without this flag clears it
        records.set(key, next);
      }
      output[kind] = [...records.values()];
    }
    return output;
  }
  function identitySet(records) {
    const ids = new Set(), names = new Set();
    for (const r of records || []) { if (r.id) ids.add(r.id); if (r.name) names.add(r.name); }
    return {ids,names};
  }
  function has(record, set) {
    return Boolean(record.id && set.ids.has(record.id) || record.name && set.names.has(record.name));
  }
  function allowed(lists, account, ownId) {
    const fans = identitySet(lists?.fans);
    const friends = lists?.friends || [];
    const mutual = merge({}, {mutual:[...(lists?.mutual || []), ...(lists?.following || []).filter(r => has(r,fans))]}, account).mutual;
    const extra = mutual.filter(r => !has(r, identitySet(friends)));
    const set = identitySet([...friends,...extra]);
    set.names.add(account);
    if (/^\d+$/.test(String(ownId||""))) set.ids.add(String(ownId));
    return {...set, friendsCount:friends.length, mutualCount:extra.length};
  }
  const core = {kinds,nickname,profileName,accountName,ownRiver,avatarUrl,normalize,merge,allowed,has};
  if (typeof module !== "undefined" && module.exports) module.exports = core;
  else root.QuietRiverCore = core;
})(globalThis);
