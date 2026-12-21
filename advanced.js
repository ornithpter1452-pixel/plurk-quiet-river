"use strict";
// Advanced management: river exclusion list and following management.
(() => {
  const el = id => document.getElementById(id), core = QuietRiverCore;
  const FRESH = 30 * 60e3;
  let selected=new Set();
  let live={state:null,excluded:{}}, saving=new Set(), excludeNote="";
  const key=r=>r.id?`id:${r.id}`:`name:${r.name}`;
  const ago=t=>{const m=Math.round((Date.now()-t)/60e3);return m<1?"剛剛":m<60?m+" 分鐘前":Math.round(m/60)+" 小時前";};

  async function refresh(){
    try{
      const r=await chrome.runtime.sendMessage({type:"state"});
      live={state:r?.state||null,excluded:r?.excluded||{}};
    }catch{live={state:null,excluded:{}};}
  }
  async function send(message){
    const r=await chrome.runtime.sendMessage(message);
    if(!r||r.error)throw Error(r?.error||"插件沒有回應");
    return r;
  }

  // ---------- live adapters ----------
  function liveExclude(){
    const s=live.state,lists=s?.lists||{};
    const known=Array.isArray(lists.friends)||Array.isArray(lists.fans)&&Array.isArray(lists.following);
    const allowed=core.allowed(lists,s?.account,s?.ownId);
    const merged=core.merge({}, {friends:[...(lists.friends||[]),...(lists.following||[]).filter(r=>core.has(r,allowed))]},s?.account).friends;
    const rows=merged.filter(r=>r.id&&r.name!==s?.account&&r.id!==String(s?.ownId)).map(r=>({id:r.id,name:r.name,avatar:r.avatar,displayName:r.display}));
    // Excluded accounts that are no longer in the lists stay visible so they can be restored.
    for(const [id,name] of Object.entries(live.excluded))if(!rows.some(r=>r.id===id))rows.push({id,name,gone:true});
    return {known,rows};
  }
  // 全部名單 = all friends + everyone you follow (Plurk's following list has no friends).
  // The other three split it without overlap: 好友 / 互相關注 (= 額外互關: non-friends you
  // follow who follow you back) / 單向追蹤 (non-friends you follow who don't).
  function liveFollowing(){
    const s=live.state,full=s?.followingFull;
    const fans=Array.isArray(s?.lists?.fans)?new Set(s.lists.fans.map(r=>String(r.id))):null;
    const friendRows=(s?.lists?.friends||[]).filter(r=>r.id&&String(r.id)!==String(s?.ownId));
    const friendIds=new Set(friendRows.map(r=>String(r.id)));
    if(!full?.complete)return {complete:false,fans,rows:[]};
    const known=new Map([...friendRows,...(s?.lists?.fans||[])].map(r=>[String(r.id),r]));
    const rows=friendRows.map(r=>({id:String(r.id),name:r.name,avatar:r.avatar,displayName:r.display,friend:true,mutual:false}));
    for(const r of full.rows){
      const id=String(r.id||"");
      if(!id||friendIds.has(id))continue;
      rows.push({id,name:r.name,avatar:r.avatar||known.get(id)?.avatar,displayName:r.display||known.get(id)?.display,
        friend:false,followed:true,mutual:fans?fans.has(id):null});
    }
    return {complete:true,fresh:Date.now()-(full.readAt||0)<FRESH,readAt:full.readAt,fans,rows};
  }

  // ---------- rendering ----------
  function matches(r,q){return `${r.displayName||""} ${r.name||""}`.toLowerCase().includes(q.trim().toLowerCase());}
  function empty(parent,text){const p=document.createElement("p");p.className="empty-list";p.textContent=text;parent.append(p);}
  function row(parent,r,checked,disabled,onChange,note){
    const label=document.createElement("label");label.className="user-row";
    const avatar=document.createElement("span");avatar.className="avatar";
    const initial=()=>{avatar.replaceChildren();avatar.textContent=(r.displayName||r.name||"?").slice(0,1);};
    const src=r.avatar&&core.avatarUrl(r.avatar);
    if(src){
      // Plurk's own avatar server; no referrer, lazy, initial as fallback.
      const img=document.createElement("img");img.alt="";img.loading="lazy";img.decoding="async";img.referrerPolicy="no-referrer";
      img.src=src;img.addEventListener("error",initial,{once:true});avatar.append(img);
    }else initial();
    const identity=document.createElement("span");identity.className="identity";
    const name=document.createElement("strong");name.textContent=r.displayName||r.name||`ID ${r.id}`;
    const handle=document.createElement("small");handle.textContent=(r.name?`@${r.name}`:`ID ${r.id}`)+(note?` · ${note}`:"");
    identity.append(name,handle);
    const check=document.createElement("input");check.type="checkbox";check.checked=checked;check.disabled=disabled;check.addEventListener("change",()=>onChange(check.checked,check));
    label.append(avatar,identity,check);parent.append(label);
  }

  function renderExclude(){
    const parent=el("exclude-list");parent.replaceChildren();
    const q=el("exclude-search").value;
    const {known,rows}=liveExclude();
    const visible=rows.filter(r=>matches(r,q));
    visible.forEach(r=>row(parent,r,Object.hasOwn(live.excluded,r.id),saving.has(r.id),(v,check)=>toggleExclude(r,v,check),r.gone?"已不在名單":""));
    if(!visible.length)empty(parent,!live.state?"尚未設定帳號。":!known?"名單尚未同步，請先在主畫面更新名單。":rows.length?"沒有符合條件的帳號。":"沒有好友或互相關注的帳號。");
    const n=Object.keys(live.excluded).length;
    el("excluded-count").textContent=`${n} 人`;
    el("exclude-status").textContent=excludeNote||(n?`已排除 ${n} 人。只影響「互相關注」河道，不改變任何社交關係。`:"勾選後自動儲存在此瀏覽器。");
  }
  async function toggleExclude(r,value,check){
    saving.add(r.id);check.disabled=true;excludeNote="儲存中…";el("exclude-status").textContent=excludeNote;
    try{
      const res=await send({type:"setExcluded",id:r.id,name:r.name,value});
      live.excluded=res.excluded||{};excludeNote=value?`已排除 @${r.name||r.id}，已儲存。`:`已恢復 @${r.name||r.id}，已儲存。`;
    }catch(e){excludeNote="儲存失敗："+e.message;} // UI falls back to the stored value below
    saving.delete(r.id);renderExclude();
  }

  const followingRows=liveFollowing;
  function renderFollowing(){
    const data=followingRows(),s=live.state,job=s?.unfollowJob;
    const classified=data.complete&&!!data.fans;
    el("total-following").textContent=data.complete?data.rows.length:"—";
    el("total-friends").textContent=data.complete?data.rows.filter(r=>r.friend).length:"—";
    el("total-mutual").textContent=classified?data.rows.filter(r=>!r.friend&&r.mutual).length:"—";
    el("total-oneway").textContent=classified?data.rows.filter(r=>!r.friend&&!r.mutual).length:"—";
    // Source line and read button
    el("read-following").disabled=!!(s?.followingReading||s?.syncing||job?.running);el("read-following").setAttribute("aria-busy",String(!!s?.followingReading));
    el("following-source").textContent=s?.followingReading?"正在讀取完整關注名單…":
      data.complete?`完整關注名單 · ${ago(data.readAt)}讀取`+(data.fresh?"":"（請重新讀取）"):
      s?.followingPartial?`只讀到 ${s.followingPartial.read} / ${s.followingPartial.total} 人`:"尚未讀取完整關注名單";
    // List
    const filter=el("following-filter").value;
    const inFilter=r=>filter==="all"||filter==="friends"&&r.friend||
      classified&&!r.friend&&(filter==="mutual"?r.mutual:filter==="oneway"?!r.mutual:false);
    const visible=data.rows.filter(r=>inFilter(r)&&matches(r,el("following-search").value));
    const parent=el("following-list");parent.replaceChildren();
    const locked=!!job?.running||!data.fresh;
    const note=r=>filter!=="all"?"":r.friend?"好友":classified?(r.mutual?"額外互關":"單向追蹤"):"";
    visible.forEach(r=>row(parent,r,selected.has(key(r)),locked&&!selected.has(key(r)),v=>{v?selected.add(key(r)):selected.delete(key(r));updateBatch();},note(r)));
    if(!visible.length)empty(parent,!s?"尚未設定帳號。":s.followingReading?"讀取中…":s.followingError?s.followingError:
      !data.complete?"需要完整關注名單才能區分互相關注與單向追蹤。按上方「讀取完整關注名單」。":
      !classified&&(filter==="mutual"||filter==="oneway")?"缺少粉絲名單，請先在主畫面更新名單。":
      data.rows.length?"沒有符合條件的帳號。":"目前沒有好友，也沒有關注任何人。");
    renderStatus(data,job);
    updateBatch();
  }
  function renderStatus(data,job){
    const action=el("job-action");
    el("job-row").hidden=!job;
    if(job){
      const done=job.items.filter(i=>i.status==="ok").length,failed=job.items.filter(i=>i.status==="failed");
      const skipped=job.items.filter(i=>i.status==="skipped").length;
      if(job.running){
        el("following-status").textContent=`處理中 ${done+failed.length} / ${job.items.length}（成功 ${done}，失敗 ${failed.length}）…關閉分頁也會繼續。`;
        action.textContent=job.cancelRequested?"取消中…":"取消";action.disabled=!!job.cancelRequested;action.dataset.act="cancel";
      }else{
        const list=failed.slice(0,3).map(i=>`@${i.name||i.id}：${i.error}`).join("；");
        el("following-status").textContent=`完成：成功 ${done}，失敗 ${failed.length}`+(skipped?`，未處理 ${skipped}`:"")+"。"+(list?" "+list:"")+(job.message?" "+job.message:"");
        action.textContent="清除結果";action.disabled=false;action.dataset.act="dismiss";
      }
    }else el("following-status").textContent=data.complete&&!data.fresh?"名單超過 30 分鐘，解除關係前請重新讀取。":"";
  }
  function updateBatch(){
    el("selected-count").textContent=`已選取 ${selected.size} 人`;
    const job=live.state?.unfollowJob,data=liveFollowing();
    el("unfollow").disabled=!selected.size||!data.fresh||!!job?.running;
    el("confirm-box").hidden=true;
  }
  function resetSelection(){selected.clear();updateBatch();}
  async function renderAll(){await refresh();renderExclude();renderFollowing();}

  // ---------- events ----------

  let page="";
  const pages=["custom","exclude","following"];
  function navigate(next,fromHash){
    if(!pages.includes(next))next="";
    page=next;el("advanced-menu").hidden=!!next;el("advanced-back").hidden=!next;
    if(!fromHash&&location.hash.slice(1)!==next)history.pushState(null,"",next?"#"+next:location.pathname);
    document.title=(next?({custom:"自訂河道",exclude:"河道排除名單",following:"追蹤管理"})[next]+" · ":"進階管理 · ")+"Plurk Quiet River";el("advanced-title").textContent=({custom:"自訂河道",exclude:"河道排除名單",following:"追蹤管理"})[next]||"進階管理";for(const id of ["custom","exclude","following"])el(id+"-panel").hidden=id!==next;resetSelection();document.dispatchEvent(new CustomEvent("qr-page",{detail:next}));if(!fromHash)(next?el("advanced-back"):el("advanced-title")).focus();}
  document.querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.page)));
  el("advanced-back").addEventListener("click",()=>navigate(""));
  window.addEventListener("popstate",()=>navigate(location.hash.slice(1),true));
  renderAll();navigate(location.hash.slice(1),true);
  el("exclude-search").addEventListener("input",renderExclude);
  el("following-search").addEventListener("input",()=>{resetSelection();renderFollowing();});
  el("following-filter").addEventListener("change",()=>{resetSelection();renderFollowing();});
  el("read-following").addEventListener("click",async()=>{
    try{await send({type:"readFollowing"});}catch(e){el("following-status").textContent=e.message;}
    resetSelection();renderAll();
  });
  el("job-action").addEventListener("click",async e=>{
    try{await send({type:e.target.dataset.act==="cancel"?"unfollowCancel":"unfollowDismiss"});}catch(err){el("following-status").textContent=err.message;}
    renderAll();
  });
  el("unfollow").addEventListener("click",()=>{
    if(!selected.size)return;
    const rows=new Map(liveFollowing().rows.map(r=>[key(r),r]));
    const friends=[...selected].filter(k=>rows.get(k)?.friend).length,others=selected.size-friends;
    el("confirm-text").textContent=[others?`取消關注 ${others} 人`:"",friends?`解除好友 ${friends} 人`:""].filter(Boolean).join("、")+"？";
    el("confirm-hint").textContent=(friends?"解除好友會把對方從好友名單移除，要恢復需重新送出好友邀請。":"")+
      (others?"取消關注後，對方的噗不會再出現在你的河道。":"")+"插件無法自動復原，處理中可隨時取消。";
    el("confirm-box").hidden=false;
  });
  el("cancel-unfollow").addEventListener("click",()=>{el("confirm-box").hidden=true;});
  el("confirm-unfollow").addEventListener("click",async()=>{
    if(el("confirm-box").hidden||!selected.size)return;
    const btn=el("confirm-unfollow");btn.disabled=true; // no double submit
    try{
      await send({type:"unfollowStart",ids:[...selected].map(k=>k.replace(/^id:/,""))});
      resetSelection();
    }catch(e){el("following-status").textContent=e.message;el("confirm-box").hidden=true;}
    btn.disabled=false;renderAll();
  });
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=="local"||el("advanced-view").hidden)return;
    if(changes.state||changes.excluded){
      const prev=live.state,next=changes.state?.newValue;
      // Progress updates of a running job keep the (disabled) selection; other changes reset it.
      if(changes.state&&!(prev?.unfollowJob&&next?.unfollowJob))resetSelection();
      renderAll();
    }
  });
})();
