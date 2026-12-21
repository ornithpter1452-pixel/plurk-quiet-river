(function(){
  "use strict";
  const core=QuietRiverCore;
  const key="plurk-quiet-river-enabled",MODE="plurk-quiet-river-mode";
  let customRivers=[],picker=null,arrow=null;
  let state=null,host=null,button=null,note=null,text=null,more=null,archiveBtn=null,hookSeen=false,latest=globalThis.QRLastTimelineStatus||null,busy=false,seq=0;
  const mine=()=>core.ownRiver(location.pathname,state?.account);
  const path=()=>"/"+state?.account;
  function active(){try{return mine()&&sessionStorage.getItem(key)===path();}catch{return false;}}
  function status(value){if(!note)return;text.textContent=value;note.hidden=!value&&(!more||more.hidden)&&(!archiveBtn||archiveBtn.hidden);}
  // Reading mode for this tab: "mutual" or "custom:<id>"; a river that no longer exists
  // (deleted, or another account's) counts as mutual.
  function mode(){
    let m="mutual";try{m=sessionStorage.getItem(MODE)||"mutual";}catch{}
    return m.startsWith("custom:")&&customRivers.some(r=>"custom:"+r.id===m)?m:"mutual";
  }
  const modeName=m=>m==="mutual"?"互相關注":(customRivers.find(r=>"custom:"+r.id===m)?.name||"互相關注");
  const short=t=>[...t].length>10?[...t].slice(0,9).join("")+"…":t;
  function render(){
    if(!button)return;
    const on=active(),name=modeName(mode());
    button.textContent=short(name);
    button.setAttribute("aria-pressed",String(on));
    button.title=on?"點擊切回原本河道（目前："+name+"）":"點擊只顯示「"+name+"」";
    if(arrow){arrow.hidden=!customRivers.length;button.style.borderRadius=arrow.hidden?"6px":"6px 0 0 6px";arrow.setAttribute("aria-expanded",String(!picker.hidden));}
    if(more)more.hidden=!(on&&latest?.canLoadMore);
    if(archiveBtn){archiveBtn.hidden=!(on&&latest?.archiveLabel);archiveBtn.textContent=latest?.archiveLabel||"";}
    if(picker&&!picker.hidden){note.hidden=true;return;}
    if(!on)status("");
    else if(latest?.message)status(latest.message);
    else if(latest?.phase==="done"||latest?.phase==="ready")status("");
    else status("正在連接噗浪原生河道…");
  }
  function mount(){
    if(!mine()){
      host?.remove();host=button=note=text=more=archiveBtn=picker=arrow=null;return;
    }
    if(host?.isConnected)return;
    host=document.createElement("div");host.id="quiet-river-control";
    host.style.cssText="position:fixed;bottom:16px;right:16px;z-index:2147483000";
    const shadow=host.attachShadow({mode:"open"});
    const style=document.createElement("style");style.textContent=`
      :host{all:initial} button{font:600 13px/1.4 system-ui,sans-serif;border:1px solid #d6c7c0;border-radius:6px;background:#fffaf7;color:#a64332;padding:8px 14px;cursor:pointer;box-shadow:0 2px 8px #40221920}
      button:hover{border-color:#ef6956} button[aria-pressed=true]{background:#e75b49;color:#fff;border-color:#e75b49}
      button:focus-visible{outline:2px solid #e75b49;outline-offset:3px}
      p button{display:block;margin-top:8px;padding:4px 10px;font-weight:600}
      p button:disabled{opacity:.5;cursor:default}
      p{position:absolute;bottom:40px;right:0;width:245px;background:#fffaf7;color:#62483e;border:1px solid #e9d9d1;border-radius:8px;padding:10px;margin:0;font:13px/1.6 system-ui,sans-serif;box-shadow:0 2px 12px #40221920} [hidden]{display:none!important}`;
    style.textContent+=` .qr-split{display:flex;justify-content:flex-end}.qr-split>button:first-child:not(:last-child){border-radius:6px 0 0 6px}.qr-split>button:last-child{border-radius:0 6px 6px 0;padding:8px 9px}.qr-picker{position:absolute;bottom:44px;right:0;width:210px;background:#fffaf7;border:1px solid #e9d9d1;border-radius:8px;padding:8px;box-shadow:0 2px 12px #40221920;font:13px/1.5 system-ui;color:#62483e}.qr-picker button{display:block;width:100%;text-align:left;box-shadow:none;margin:4px 0;white-space:normal;overflow-wrap:anywhere}.qr-picker button[aria-current=true]{border-color:#e75b49;color:#a64332}.qr-picker small{display:block;color:#89766a}`;
    button=document.createElement("button");button.type="button";button.textContent="互相關注";
    note=document.createElement("p");note.hidden=true;note.setAttribute("role","status");
    text=document.createElement("span");
    more=document.createElement("button");more.type="button";more.textContent="載入更多";more.hidden=true;
    more.addEventListener("click",()=>{more.hidden=true;document.dispatchEvent(new Event("qr-timeline-more"));});
    archiveBtn=document.createElement("button");archiveBtn.type="button";archiveBtn.hidden=true;
    archiveBtn.addEventListener("click",()=>{
      // Brief lock so repeated clicks cannot queue requests; the hook has its own cool-down.
      archiveBtn.disabled=true;setTimeout(()=>{if(archiveBtn)archiveBtn.disabled=false;},5000);
      document.dispatchEvent(new Event("qr-archive-start"));
    });
    note.append(text,more,archiveBtn);
    button.addEventListener("click",()=>switchTo(mode(),!active()));
    const split=document.createElement("div");split.className="qr-split";
    arrow=document.createElement("button");arrow.type="button";arrow.textContent="⌃";arrow.setAttribute("aria-label","選擇閱讀河道");arrow.setAttribute("aria-expanded","false");
    picker=document.createElement("div");picker.className="qr-picker";picker.hidden=true;
    arrow.addEventListener("click",()=>{renderPicker();picker.hidden=!picker.hidden;note.hidden=true;arrow.setAttribute("aria-expanded",String(!picker.hidden));if(!picker.hidden)picker.querySelector("button")?.focus();else render();});
    shadow.addEventListener("keydown",e=>{if(e.key==="Escape"&&!picker.hidden){picker.hidden=true;arrow.focus();render();}});
    split.append(button,arrow);shadow.append(style,note,picker,split);document.body.append(host);renderPicker();render();
  }
  // Turn the filter on or off with a mode. While on, a new mode re-renders at once; turning
  // on sets the mode first (silently) so the toggle that follows renders the right set.
  function switchTo(m,on){
    try{
      const wasOn=active();
      if(on&&m==="mutual"&&(!state.ownId||!(Array.isArray(state.lists?.friends)||Array.isArray(state.lists?.fans)&&Array.isArray(state.lists?.following)))){
        status("請先在插件設定更新名單。");return;
      }
      sessionStorage.setItem(MODE,m);
      if(on&&wasOn){
        latest=null;render();
        document.dispatchEvent(new CustomEvent("qr-mode-changed",{detail:"rerender"}));
        return;
      }
      if(on)sessionStorage.setItem(key,path());else sessionStorage.removeItem(key);
      latest=null;render();
      document.dispatchEvent(new CustomEvent("qr-mode-changed",{detail:"silent"}));
      // Re-render through Plurk's own filter tab; reload only if the hook is missing.
      if(hookSeen)document.dispatchEvent(new Event("qr-timeline-toggle"));
      else location.reload();
    }catch{status("無法切換，請重新整理後再試。");}
  }
  function renderPicker(){
    if(!picker)return;
    picker.replaceChildren();
    const title=document.createElement("small");title.textContent="閱讀模式";picker.append(title);
    const current=mode(),on=active();
    for(const [m,label] of [["mutual","互相關注"],...customRivers.map(r=>["custom:"+r.id,r.name])]){
      const b=document.createElement("button");b.type="button";
      b.textContent=(on&&m===current?"✓ ":"")+label;
      const color=customRivers.find(r=>"custom:"+r.id===m)?.color;
      if(/^#[0-9a-f]{6}$/i.test(color||""))b.style.borderLeft="4px solid "+color;
      b.setAttribute("aria-current",String(on&&m===current));
      b.addEventListener("click",()=>{picker.hidden=true;arrow.setAttribute("aria-expanded","false");switchTo(m,true);button.focus();});
      picker.append(b);
    }
    if(on){
      const off=document.createElement("button");off.type="button";off.textContent="顯示完整河道";
      off.addEventListener("click",()=>{picker.hidden=true;arrow.setAttribute("aria-expanded","false");switchTo(current,false);button.focus();});
      picker.append(off);
    }
    if(!customRivers.length)picker.hidden=true;
  }
  document.addEventListener("qr-timeline-status",event=>{
    try{latest=JSON.parse(event.detail);hookSeen=true;render();}catch{}
  });
  // ---- list sync: Plurk's own friends/fans endpoints first, background tabs as fallback ----
  let session=null;
  document.addEventListener("qr-session",e=>{try{session=JSON.parse(e.detail);}catch{}});
  function getSession(){
    if(session)return Promise.resolve(session);
    return new Promise(resolve=>{
      const t=setTimeout(()=>resolve(session),2500);
      document.addEventListener("qr-session",()=>{clearTimeout(t);resolve(session);},{once:true});
      document.dispatchEvent(new Event("qr-session-request"));
    });
  }
  async function apiSync(){
    const s=await getSession();
    if(s&&s.nick&&s.nick!==state.account)throw Error("登入帳號與設定的帳號不同");
    const id=state.ownId||(s&&s.own?s.id:"");
    if(!id)throw Error("找不到使用者 ID");
    if(s&&s.id&&s.id!==id)throw Error("登入帳號與上次更新不同");
    const started=await chrome.runtime.sendMessage({type:"apiStart"});
    if(started?.error)throw Error(started.error);
    const result=await QuietRiverApi.sync(id);
    const saved=await chrome.runtime.sendMessage({type:"apiSave",ownId:result.ownId,lists:result.lists});
    if(saved?.error)throw Error(saved.error);
  }
  async function syncLists(){
    if(busy)return false;
    busy=true;
    try{await apiSync();return true;}
    catch(e){
      // Fall back to the original method (reading the Friends pages in a background tab).
      try{await chrome.runtime.sendMessage({type:"apiFail",reason:String(e.message||e)});}catch{}
      return false;
    }finally{busy=false;}
  }
  async function load(){
    const n=++seq;
    try{
      const response=await chrome.runtime.sendMessage({type:"state"});
      if(n!==seq)return;
      state=response?.state||null;
      customRivers=Array.isArray(response?.customRivers)?response.customRivers:[];
      mount();renderPicker();render();
      if(mine()&&!busy&&!state.cleared&&(state.requested||Date.now()-(state.attemptAt||0)>=1800000)&&!state.syncing){
        await syncLists();
      }
    }catch{}
  }
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(message?.type!=="readFollowingApi"||sender.id!==chrome.runtime.id||sender.tab||!/^\d+$/.test(String(message.ownId||"")))return;
    // Friends and fans are re-read too: who you follow among your friends, and who follows
    // you back, change as often as the following list, and the tracking page needs all three.
    (async()=>{
      const ownId=String(message.ownId);
      const rows=await QuietRiverApi.readAll("following",ownId);
      const {lists}=await QuietRiverApi.sync(ownId);
      return {ok:true,rows:rows.map(r=>({id:r.id,name:r.name,avatar:r.avatar,display:r.display})),lists};
    })().then(respond,e=>respond({ok:false,error:String(e.message||e)}));
    return true;
  });
  // Plurk's own unfollow (verified from the web UI): POST /v2/user/{id}/follow
  // with JSON {"scope":"none"}. Same-origin with the existing login, no token fields.
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(message?.type!=="unfollowV2"||sender.id!==chrome.runtime.id||sender.tab)return;
    const id=String(message.id||"");
    if(!/^\d+$/.test(id)){respond({ok:false,error:"帳號 ID 無效"});return;}
    fetch("/v2/user/"+id+"/follow",{method:"POST",credentials:"same-origin",
      headers:{"Content-Type":"application/json; charset=utf-8","X-Requested-With":"XMLHttpRequest","datatype":"json"},
      body:JSON.stringify({scope:"none"})})
      .then(async res=>{
        const text=await res.text();
        let json=null;try{json=JSON.parse(text);}catch{}
        const err=json&&typeof json==="object"&&(json.error_text||json.error);
        respond(res.ok&&!err?{ok:true,status:res.status}:{ok:false,status:res.status,error:err?String(err):"HTTP "+res.status});
      })
      .catch(()=>respond({ok:false,error:"網路錯誤"}));
    return true;
  });
  // Plurk's "remove friend" needs the page's own form token (GLOBAL.session_user.token),
  // which only the page world can read. Ask the page-world script for it at the moment
  // of the request; it is used once and never stored or sent anywhere but Plurk.
  function pageToken(){
    return new Promise(resolve=>{
      const done=e=>{clearTimeout(timer);resolve(typeof e?.detail==="string"&&/^[\x21-\x7e]{8,300}$/.test(e.detail)?e.detail:"");};
      const timer=setTimeout(()=>{document.removeEventListener("qr-token",done);resolve("");},1500);
      document.addEventListener("qr-token",done,{once:true});
      document.dispatchEvent(new CustomEvent("qr-token-request"));
    });
  }
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(message?.type!=="removeFriend"||sender.id!==chrome.runtime.id||sender.tab)return;
    const id=String(message.id||"");
    if(!/^\d+$/.test(id)){respond({ok:false,error:"帳號 ID 無效"});return;}
    (async()=>{
      const token=await pageToken();
      if(!token){respond({ok:false,noToken:true,error:"讀不到噗浪頁面的登入資訊"});return;}
      try{
        const res=await fetch("/Users/removeFriend",{method:"POST",credentials:"same-origin",
          headers:{"Content-Type":"application/x-www-form-urlencoded; charset=UTF-8","X-Requested-With":"XMLHttpRequest"},
          body:new URLSearchParams({friend_id:id,form_token:token})});
        const text=await res.text();
        let json=null;try{json=JSON.parse(text);}catch{}
        const err=json&&typeof json==="object"&&(json.error_text||json.error);
        respond(res.ok&&!err?{ok:true,status:res.status}:{ok:false,status:res.status,error:err?String(err):"HTTP "+res.status});
      }catch{respond({ok:false,error:"網路錯誤"});}
    })();
    return true;
  });
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(message?.type!=="apiSync"||sender.id!==chrome.runtime.id||sender.tab)return;
    (async()=>{
      if(!state){try{state=(await chrome.runtime.sendMessage({type:"state"}))?.state||null;}catch{}}
      if(!state||!mine()){respond({ok:false});return;}
      respond({ok:true});
      syncLists();
    })();
    return true;
  });
  chrome.runtime.onMessage.addListener(message=>{if(message.type==="stateChanged")load();});
  window.addEventListener("popstate",load);
  if(latest)hookSeen=true;
  document.dispatchEvent(new Event("qr-timeline-ping"));
  load();
})();
