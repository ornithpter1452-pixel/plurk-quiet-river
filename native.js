(function(root){
  "use strict";
  const core=root.QuietRiverCore || (typeof require==="function"?require("./core.js"):null);
  const pages={friends:"individuals",fans:"fans",following:"following"};
  const labels={friends:"朋友",fans:"粉絲",following:"關注中"};
  function snapshot(doc,kind){
    const current=doc.querySelector("#pop-window-tabs li.current a[href]");
    const href=current?.getAttribute("href");
    if(!href || new URL(href,"https://www.plurk.com").searchParams.get("page")!==pages[kind])
      return {pending:true,reason:"等待名單分類"};
    const script=Array.from(doc.querySelectorAll("script:not([src])"),s=>s.textContent||"").find(t=>/new\s+Friends\s*\(/.test(t))||"";
    const ownId=script.match(/\buser_id\s*:\s*["']?(\d+)/)?.[1]||"";
    const totalMatch=script.match(/\bitem_count\s*:\s*["']?(\d+)/);
    const total=totalMatch?Number(totalMatch[1]):null;
    if(!ownId || total===null || !Number.isSafeInteger(total) || total>50000)
      return {pending:true,reason:"等待噗浪名單初始化"};
    // The correct category is determined by the loaded page, not a guessed CSS class.
    // No dependency on item_holder being inserted by the original Ajax script.
    const content=doc.querySelector("#pop-window-content") || doc;
    const records=[];
    for(const row of content.querySelectorAll(".user_item[data-uid]")){
      const a=row.querySelector("a.user_link[href], a.user_avatar[href]");
      const r=core.normalize({id:row.getAttribute("data-uid"),name:core.profileName(a?.getAttribute("href"))||core.nickname(row.querySelector(".nick_name")?.textContent),
        avatar:(img=>img?.getAttribute("data-src")||img?.getAttribute("src")||"")(row.querySelector("img.profile_pic, .user_avatar img")),
        display:row.querySelector(".user_info a.user_link, a.user_link")?.textContent||""});
      if(r.id)records.push(r);
    }
    const unique=core.merge({}, {[kind]:records},"")[kind];
    return {ownId,total,records:unique,complete:unique.length===total,pending:false};
  }
  function scrollList(doc,win){
    // Only scroll native list containers. No clicking follow/friend/edit actions.
    const nodes=new Set([doc.scrollingElement,doc.querySelector("#pop-window-content"),doc.querySelector("#pop-window-inner-content"),doc.querySelector(".content_inner"),doc.querySelector(".item_holder")]);
    for(const n of nodes){
      if(!n)continue;
      n.scrollTop=n.scrollHeight;
      n.dispatchEvent(new win.Event("scroll"));
    }
    win.scrollTo(0,doc.documentElement.scrollHeight);
    win.dispatchEvent(new win.Event("scroll"));
  }
  const api={pages,labels,snapshot,scrollList};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.QuietRiverNative=api;
})(globalThis);
