(function(root) {
  "use strict";
  const selectors = {
    friends: ".user_item.user_friends_item",
    fans: ".user_item.user_fans_item",
    following: ".user_item.user_following_item, .user_item.user_follow_item, .user_item.user_followings_item",
    mutual: ".user_item.user_mutual_item, .user_item.user_mutuals_item"
  };
  const kinds = Object.keys(selectors);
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
  // Plurk API rule: has_profile_image 0 → default; avatar null/0 → {id}-medium.gif; else {id}-medium{avatar}.gif
  function avatarFor(user) {
    const id = String(user?.id || "");
    if (!/^\d+$/.test(id)) return "";
    if (Number(user.has_profile_image) !== 1) return "https://www.plurk.com/static/default_medium.gif";
    const v = user.avatar;
    return "https://avatars.plurk.com/" + id + "-medium" + (v != null && /^\d+$/.test(String(v)) && Number(v) > 0 ? v : "") + ".gif";
  }
  function normalize(record) {
    const id = String(record?.id || "");
    const name = nickname(record?.name);
    const out = { id: /^\d+$/.test(id) && id !== "99999" ? id : "", name };
    const avatar = avatarUrl(record?.avatar);
    if (avatar) out.avatar = avatar;
    const display = String(record?.display || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (display) out.display = display;
    return out;
  }
  function extract(doc) {
    const output = {};
    for (const kind of kinds) {
      output[kind] = [];
      for (const row of doc.querySelectorAll(selectors[kind])) {
        const link = row.querySelector(".user_info a.user_link[href], a.user_link[href], a.user_avatar[href]");
        const record = normalize({
          id: row.getAttribute("data-uid"),
          name: profileName(link?.getAttribute("href")) || nickname(row.querySelector(".nick_name")?.textContent)
        });
        if (record.id || record.name) output[kind].push(record);
      }
    }
    return output;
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
  function author(card) {
    const id = String(card.getAttribute("data-uid") || card.getAttribute("data-user-id") || "");
    const links = card.querySelectorAll(".td_img a[href], .td_cnt .user a[href], .td_cnt a.name[href], .plurk_cnt .user a[href], a.user[href], a.user_link[href]");
    let name = "";
    for (const link of links) {
      const candidate = profileName(link.getAttribute("href"));
      if (candidate) { name = candidate; break; }
    }
    return normalize({id,name});
  }
  const core = {selectors,kinds,nickname,profileName,accountName,ownRiver,avatarUrl,avatarFor,normalize,extract,merge,allowed,has,author};
  if (typeof module !== "undefined" && module.exports) module.exports = core;
  else root.QuietRiverCore = core;
})(globalThis);
