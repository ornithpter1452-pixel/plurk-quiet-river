"use strict";
// Advanced management: river exclusion list and following management.
(() => {
  const el = id => document.getElementById(id);
  const FRESH = 30 * 60e3;
  let selected=new Set();
  let live={state:null,excluded:{},template:null}, saving=new Set(), excludeNote="";
  const key=r=>r.id?`id:${r.id}`:`name:${r.name}`;
  const ago=t=>{const m=Math.round((Date.now()-t)/60e3);return m<1?"剛剛":m<60?m+" 分鐘前":Math.round(m/60)+" 小時前";};

  async function refresh(){
    try{
      const r=await chrome.runtime.sendMessage({type:"state"});
      live={state:r?.state||null,excluded:r?.excluded||{},template:r?.template||null};
    }catch{live={state:null,excluded:{},template:null};}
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
  function liveFollowing(){
    const s=live.state,full=s?.followingFull;
    const fans=Array.isArray(s?.lists?.fans)?new Set(s.lists.fans.map(r=>String(r.id))):null;
    const friends=new Set((s?.lists?.friends||[]).map(r=>String(r.id)));
    if(!full?.complete)return {complete:false,fans,rows:[]};
    // The following page has avatars; fall back to the fan/friend record if one exists.
    const known=new Map([...(s?.lists?.friends||[]),...(s?.lists?.fans||[])].map(r=>[String(r.id),r]));
    const rows=full.rows.filter(r=>r.id).map(r=>({id:String(r.id),name:r.name,following:true,
      avatar:r.avatar||known.get(String(r.id))?.avatar,displayName:r.display||known.get(String(r.id))?.display,
      // Friends are listed separately from fans on Plurk; they count as mutual, never one-way.
      mutual:friends.has(String(r.id))||(fans?fans.has(String(r.id)):null),friend:friends.has(String(r.id))}));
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
    el("total-mutual").textContent=classified?data.rows.filter(r=>r.mutual).length:"—";
    el("total-oneway").textContent=classified?data.rows.filter(r=>!r.mutual).length:"—";
    // Source line and read button
    el("read-following").disabled=!!(s?.followingReading||s?.syncing||job?.running);
    el("following-source").textContent=s?.followingReading?"正在讀取完整關注名單…":
      data.complete?`完整關注名單 · ${ago(data.readAt)}讀取`+(data.fresh?"":"（請重新讀取）"):
      s?.followingPartial?`只讀到 ${s.followingPartial.read} / ${s.followingPartial.total} 人`:"尚未讀取完整關注名單";
    // List
    const filter=el("following-filter").value;
    const visible=data.rows.filter(r=>(filter==="all"||(classified&&(filter==="mutual"?r.mutual:!r.mutual)))&&matches(r,el("following-search").value));
    const parent=el("following-list");parent.replaceChildren();
    const locked=!!job?.running||!data.fresh;
    visible.forEach(r=>row(parent,r,selected.has(key(r)),r.friend||locked&&!selected.has(key(r)),v=>{v?selected.add(key(r)):selected.delete(key(r));updateBatch();},
      r.friend?"好友（請在噗浪手動管理）":filter==="all"&&classified?(r.mutual?"互相關注":"單向"):""));
    if(!visible.length)empty(parent,!s?"尚未設定帳號。":s.followingReading?"讀取中…":s.followingError?s.followingError:
      !data.complete?"需要完整關注名單才能區分互相關注與單向追蹤。按上方「讀取完整關注名單」。":
      !classified&&filter!=="all"?"缺少粉絲名單，請先在主畫面更新名單。":
      data.rows.length?"沒有符合條件的帳號。":"目前沒有關注任何人。");
    renderStatus(data,job);
    updateBatch();
  }
  function renderStatus(data,job){
    const learn=el("learn-unfollow"),action=el("job-action"),s=live.state;
    learn.hidden=true;action.hidden=true;
    if(job){
      const done=job.items.filter(i=>i.status==="ok").length,failed=job.items.filter(i=>i.status==="failed");
      const skipped=job.items.filter(i=>i.status==="skipped").length;
      if(job.running){
        el("following-status").textContent=`解除追蹤中 ${done+failed.length} / ${job.items.length}（成功 ${done}，失敗 ${failed.length}）…關閉視窗也會繼續。`;
        action.textContent=job.cancelRequested?"取消中…":"取消";action.disabled=!!job.cancelRequested;action.hidden=false;action.dataset.act="cancel";
      }else{
        const list=failed.slice(0,3).map(i=>`@${i.name||i.id}：${i.error}`).join("；");
        el("following-status").textContent=`完成：成功 ${done}，失敗 ${failed.length}`+(skipped?`，未處理 ${skipped}`:"")+"。"+(list?" "+list:"")+(job.message?" "+job.message:"");
        action.textContent="清除結果";action.disabled=false;action.hidden=false;action.dataset.act="dismiss";
      }
    }else el("following-status").textContent=data.complete&&!data.fresh?"名單超過 30 分鐘，解除追蹤前請重新讀取。":"";
    // Request in use: Plurk's own v2 unfollow. Learning is offered only if Plurk
    // answered 404/405 (endpoint changed), as a fallback.
    const gone=job&&job.items.some(i=>/HTTP 40[45]/.test(i.error||""));
    if(s?.learn?.armed){
      el("learn-status").textContent="學習中：請在噗浪上手動取消追蹤任一位帳號（10 分鐘內）。"+(s.learn.result||"");
      learn.textContent="停止學習";learn.hidden=false;learn.dataset.act="cancel";
    }else if(gone&&!live.template){
      el("learn-status").textContent=(s?.learn?.result?s.learn.result+" ":"")+"噗浪的解除追蹤請求似乎已變更，可讓插件重新學習。";
      learn.textContent="學習解除追蹤方式";learn.hidden=false;learn.dataset.act="start";learn.disabled=!data.complete||!data.fresh;
    }else el("learn-status").textContent="";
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
  el("advanced-open").addEventListener("click",()=>{el("home-view").hidden=true;el("home-footer").hidden=true;el("advanced-open").hidden=true;el("advanced-view").hidden=false;renderAll();el("advanced-back").focus();});
  el("advanced-back").addEventListener("click",()=>{el("advanced-view").hidden=true;el("home-view").hidden=false;el("home-footer").hidden=false;el("advanced-open").hidden=false;resetSelection();excludeNote="";el("advanced-open").focus();});
  for(const id of ["exclude-panel","following-panel"]){el(id).addEventListener("toggle",()=>{if(el(id).open){el(id==="exclude-panel"?"following-panel":"exclude-panel").open=false;}else if(id==="following-panel")resetSelection();});}
  el("exclude-search").addEventListener("input",renderExclude);
  el("following-search").addEventListener("input",()=>{resetSelection();renderFollowing();});
  el("following-filter").addEventListener("change",()=>{resetSelection();renderFollowing();});
  el("read-following").addEventListener("click",async()=>{
    try{await send({type:"readFollowing"});}catch(e){el("following-status").textContent=e.message;}
    resetSelection();renderAll();
  });
  el("learn-unfollow").addEventListener("click",async e=>{
    try{await send({type:e.target.dataset.act==="cancel"?"learnCancel":"learnStart"});}catch(err){el("learn-status").textContent=err.message;return;}
    renderAll();
  });
  el("job-action").addEventListener("click",async e=>{
    try{await send({type:e.target.dataset.act==="cancel"?"unfollowCancel":"unfollowDismiss"});}catch(err){el("following-status").textContent=err.message;}
    renderAll();
  });
  el("unfollow").addEventListener("click",()=>{
    if(!selected.size)return;
    el("confirm-text").textContent=`確定解除追蹤 ${selected.size} 人？`;
    el("confirm-hint").textContent="這會修改你的噗浪關注關係，插件無法自動復原。可隨時取消；好友關係不受影響。";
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
    if(changes.state||changes.excluded||changes.unfollowTemplate){
      const prev=live.state,next=changes.state?.newValue;
      // Progress updates of a running job keep the (disabled) selection; other changes reset it.
      if(changes.state&&!(prev?.unfollowJob&&next?.unfollowJob))resetSelection();
      renderAll();
    }
  });
})();
