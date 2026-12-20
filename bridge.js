(function(){
  "use strict";
  let latest=null,loaded=false;
  function deliver(){if(loaded)document.dispatchEvent(new CustomEvent("qr-timeline-config",{detail:JSON.stringify(latest)}));}
  async function read(){
    try{
      const {state,excluded}=await chrome.runtime.sendMessage({type:"state"});
      if(state&&QuietRiverCore.ownRiver(location.pathname,state.account)&&state.ownId&&
        (Array.isArray(state.lists?.friends)||Array.isArray(state.lists?.fans)&&Array.isArray(state.lists?.following))){
        const set=QuietRiverCore.allowed(state.lists,state.account,state.ownId);
        // Visible = Allowed − Excluded; your own posts are never excluded.
        for(const id of Array.isArray(excluded)?excluded:[])if(id!==String(state.ownId))set.ids.delete(String(id));
        latest={account:state.account,ownId:String(state.ownId),ids:[...set.ids]};
      }else latest=null;
    }catch{latest=null;}
    loaded=true;deliver();
  }
  document.addEventListener("qr-timeline-status",event=>{try{globalThis.QRLastTimelineStatus=JSON.parse(event.detail);}catch{}});
  document.addEventListener("qr-timeline-config-request",deliver);
  chrome.runtime.onMessage.addListener(message=>{if(message.type==="stateChanged")read();});
  read();
})();
