(function(){
  "use strict";
  // Isolated world: turns the stored lists into the set of authors the MAIN-world hook may
  // show, for the current reading mode.
  //   sessionStorage "plurk-quiet-river-mode" = "mutual" | "custom:<river id>" (per tab)
  //   mutual → Friends ∪ mutual follows ∪ self − exclusion list
  //   custom → selected members only (self is not added automatically; exclusions do not apply)
  const MODE="plurk-quiet-river-mode";
  let cache=null,latest=null,loaded=false;
  const getMode=()=>{try{return sessionStorage.getItem(MODE)||"mutual";}catch{return "mutual";}};
  const setMode=m=>{try{sessionStorage.setItem(MODE,m);}catch{}};
  function compute(){
    const {state,excluded,customRivers}=cache||{};
    if(!state||!QuietRiverCore.ownRiver(location.pathname,state.account)||!state.ownId)return null;
    const base={account:state.account,ownId:String(state.ownId)};
    const mode=getMode();
    if(mode.startsWith("custom:")){
      const river=(customRivers||[]).find(r=>"custom:"+r.id===mode);
      if(river)return {...base,mode:"custom",river:river.id,label:river.name,ids:river.ids.map(String).filter(id=>/^\d+$/.test(id))};
      setMode("mutual"); // deleted, or another account's river: fall back
    }
    if(!(Array.isArray(state.lists?.friends)||Array.isArray(state.lists?.fans)&&Array.isArray(state.lists?.following)))return null;
    const set=QuietRiverCore.allowed(state.lists,state.account,state.ownId);
    // Visible = Allowed − Excluded; your own posts are never excluded.
    for(const id of Array.isArray(excluded)?excluded:[])if(id!==String(state.ownId))set.ids.delete(String(id));
    // Keep unfollowed friends in the live allowed set, but skip their individual timelines
    // when loading older posts in mutual mode. Custom rivers use their own member list.
    const skip=(state.lists.friends||[]).filter(r=>r.unfollowed&&/^\d+$/.test(String(r.id))).map(r=>String(r.id));
    return {...base,mode:"mutual",label:"互相關注",ids:[...set.ids],skip};
  }
  function deliver(silent){
    if(!loaded)return;
    latest=compute();
    document.dispatchEvent(new CustomEvent("qr-timeline-config",{detail:JSON.stringify(latest&&silent?{...latest,silent:true}:latest)}));
  }
  async function read(){
    try{cache=await chrome.runtime.sendMessage({type:"state"});}catch{cache=null;}
    loaded=true;deliver();
  }
  document.addEventListener("qr-timeline-status",event=>{try{globalThis.QRLastTimelineStatus=JSON.parse(event.detail);}catch{}});
  document.addEventListener("qr-timeline-config-request",()=>deliver());
  // content.js changed the mode in sessionStorage; recompute from the cached lists at once.
  document.addEventListener("qr-mode-changed",e=>deliver(e.detail==="silent"));
  chrome.runtime.onMessage.addListener(message=>{if(message.type==="stateChanged")read();});
  read();
})();
