"use strict";
// 備份與轉移: export exclusions and custom rivers to a JSON file, import them back (merge, never wipe).
(() => {
  const $ = id => document.getElementById(id), MAX_FILE = 2 * 1024 * 1024;
  let pending = null;
  const status = text => { $("backup-status").textContent = text; };
  async function send(message) {
    const r = await chrome.runtime.sendMessage(message);
    if (!r || r.error) throw Error(r?.error || "插件沒有回應");
    return r;
  }
  function closeConfirm() { pending = null; $("import-confirm").hidden = true; $("import-file").value = ""; }

  $("export-settings").addEventListener("click", async () => {
    try {
      const {data} = await send({type: "exportSettings"});
      const rivers = Object.values(data.customRivers).reduce((n, list) => n + list.length, 0);
      const excluded = Object.values(data.excluded).reduce((n, map) => n + Object.keys(map).length, 0);
      const blob = new Blob([JSON.stringify(data, null, 2)], {type: "application/json"});
      const a = document.createElement("a"), now = new Date(), pad = n => String(n).padStart(2, "0");
      const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      a.href = URL.createObjectURL(blob);
      a.download = `plurk-quiet-river-${data.account || "settings"}-${day}.json`;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10e3);
      status(`已匯出：自訂河道 ${rivers} 條、排除 ${excluded} 人。檔案只存在你的電腦，不會上傳。`);
    } catch (e) { status("匯出失敗：" + e.message); }
  });

  $("import-settings").addEventListener("click", () => { closeConfirm(); $("import-file").click(); });
  $("import-file").addEventListener("change", async () => {
    const file = $("import-file").files[0];
    if (!file) return;
    try {
      if (file.size > MAX_FILE) throw Error("檔案太大，請確認是插件匯出的設定檔。");
      let data;
      try { data = JSON.parse(await file.text()); } catch { throw Error("檔案無法讀取，請確認是插件匯出的 .json 設定檔。"); }
      const {preview} = await send({type: "importSettings", data, apply: false});
      if (!preview.added && !preview.replaced && !preview.excluded)
        throw Error(preview.skipped.length ? "沒有可匯入的內容。" : "設定檔裡沒有新的設定，或內容都已存在。");
      pending = data;
      const parts = [];
      if (preview.added) parts.push(`新增自訂河道 ${preview.added} 條`);
      if (preview.replaced) parts.push(`更新同一條河道 ${preview.replaced} 條`);
      if (preview.excluded) parts.push(`加入排除名單 ${preview.excluded} 人`);
      $("import-summary").textContent = `帳號 ${preview.accounts.map(a => "@" + a).join("、")}：${parts.join("，")}。現有設定會保留。`;
      const list = $("import-skipped"); list.replaceChildren();
      for (const text of preview.skipped) { const li = document.createElement("li"); li.textContent = "略過 " + text; list.append(li); }
      list.hidden = !preview.skipped.length;
      $("import-confirm").hidden = false; status("");
      $("import-cancel").focus();
    } catch (e) { closeConfirm(); status("匯入失敗：" + e.message); }
  });
  $("import-cancel").addEventListener("click", () => { closeConfirm(); status("已取消匯入。"); });
  $("import-ok").addEventListener("click", async () => {
    if (!pending) return;
    try {
      const {imported} = await send({type: "importSettings", data: pending, apply: true});
      closeConfirm();
      status(`匯入完成：新增 ${imported.added} 條、更新 ${imported.replaced} 條河道，排除名單加入 ${imported.excluded} 人。` +
        (imported.skipped.length ? `略過 ${imported.skipped.length} 項。` : "") + "若帳號還沒設定，請在插件視窗輸入帳號並更新名單。");
    } catch (e) { closeConfirm(); status("匯入失敗：" + e.message); }
  });
})();
