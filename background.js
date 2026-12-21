"use strict";
importScripts("core.js","native.js","native-tabs.js");
const core=QuietRiverCore;
const ready=chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"});
let queue=Promise.resolve(),task=null;
const fresh=account=>({schema:5,account,lists:{},epoch:Date.now(),requested:true});
// The popup and the settings tab (options.html, possibly with a #page hash) are the extension's own pages.
function localSender(sender){
  const url=String(sender?.url||"").split("#")[0];
  return sender?.id===chrome.runtime.id&&(url===chrome.runtime.getURL("popup.html")||url===chrome.runtime.getURL("options.html"));
}
function ownSender(sender,account){
  try{const u=new URL(sender.url);return u.protocol==="https:"&&["www.plurk.com","plurk.com"].includes(u.hostname)&&core.ownRiver(u.pathname,account);}
  catch{return false;}
}
function serial(fn){const run=queue.catch(()=>{}).then(fn);queue=run;return run;}
async function save(state){await chrome.storage.local.set({state});return {state};}
function cancel(){if(task)task.cancelled=true;}
async function start(state){
  if(task&&!task.cancelled&&task.epoch===state.epoch)return {state};
  cancel();
  const token={epoch:state.epoch,job:Date.now(),cancelled:false};
  task=token;
  const next={...state,syncing:true,requested:false,cleared:false,attemptAt:Date.now(),job:token.job,stage:"friends",errors:{}};
  await save(next);
  // Start asynchronously; the serialized message handler must remain free.
  QuietRiverTabs.sync({tabs:chrome.tabs,cancelled:()=>token.cancelled,
    progress:kind=>{serial(async()=>{
      const {state:s}=await chrome.storage.local.get("state");
      if(s?.epoch===token.epoch&&s.job===token.job&&!token.cancelled)await save({...s,stage:kind});
    }).catch(()=>{});}
  }).then(result=>finish(token,result),error=>finish(token,{lists:{},errors:{account:error.message||"名單讀取失敗"}})).catch(()=>{});
  return {state:next};
}
function finish(token,result){
  return serial(async()=>{
    const {state}=await chrome.storage.local.get("state");
    if(token.cancelled||state?.epoch!==token.epoch||state.job!==token.job)return;
    const ownId=/^\d+$/.test(String(result.ownId||""))?String(result.ownId):"";
    const errors={...result.errors};
    let lists={...state.lists},owner=state.ownId||"";
    if(owner&&ownId&&owner!==ownId){
      lists={};errors.account="登入帳號與上次更新不同，請清除名單並確認帳號。";
    }else if(ownId){
      owner=ownId;
      for(const kind of ["friends","fans","following"]){
        const rows=result.lists?.[kind];
        if(!Array.isArray(rows)||rows.length!==result.totals?.[kind]||rows.length>50000)continue;
        lists[kind]=core.merge({}, {[kind]:rows},state.account)[kind];
      }
    }
    const next={...state,lists,ownId:owner,syncing:false,stage:null,errors,totals:result.totals||{},counts:result.counts||{},completedAt:Date.now(),method:"tabs"};
    const f=result.lists?.following;
    if(owner&&(!ownId||owner===ownId)&&Array.isArray(f)&&f.length===result.totals?.following)
      next.followingFull={rows:core.merge({}, {following:f},state.account).following,total:f.length,complete:true,readAt:Date.now(),source:"tabs"};
    await save(next);
  }).finally(()=>{if(task===token)task=null;});
}
chrome.runtime.onInstalled.addListener(()=>{
  serial(async()=>{
    await ready;
    const {config,state}=await chrome.storage.local.get(["config","state"]);
    const account=core.accountName(state?.account||config?.account);
    if(account&&state?.schema!==5)await save(fresh(account));
    // After an update, read the lists again on the next visit to the river, so data saved by an
    // older version picks up newly introduced relationship fields.
    else if(account&&state&&!state.cleared&&!state.syncing)await save({...state,requested:true});
    await chrome.storage.local.remove(["config","credentials","unfollowTemplate"]);
  }).catch(()=>{});
});
// Sync entry for the popup: prefer the API inside an open own-river tab, otherwise
// read the Friends pages in a background tab. The tab is not awaited, because it
// reports back through this same serialized handler.
async function trigger(state){
  const tabs=await chrome.tabs.query({url:["https://www.plurk.com/*","https://plurk.com/*"]});
  const tab=tabs.find(t=>{try{return core.ownRiver(new URL(t.url).pathname,state.account);}catch{return false;}});
  if(!tab)return start({...state,apiError:"沒有開著自己的河道分頁（網址需為 plurk.com/"+state.account+"）"});
  const requested={...state,requested:true,cleared:false,apiError:null};
  await save(requested);
  chrome.tabs.sendMessage(tab.id,{type:"apiSync"}).then(r=>{if(!r?.ok)throw Error();})
    .catch(()=>serial(async()=>{
      const {state:s}=await chrome.storage.local.get("state");
      if(s&&!s.syncing&&s.epoch===requested.epoch)await start({...s,apiError:"河道分頁還在跑舊版程式，請先重新整理河道（F5）"});
    }).catch(()=>{}));
  return {state:requested};
}
async function handle(message,sender){
  await ready;
  const {state}=await chrome.storage.local.get("state");
  const popup=localSender(sender),own=ownSender(sender,state?.account);
  if(message.type==="state"){
    if(!(popup||own)||!state)return {state:null};
    await resumeJob(state);
    const excluded=await getExcluded(state.account);
    const customRivers=await getRivers(state);
    if(own)return {state,excluded:Object.keys(excluded),customRivers:customRivers.map(r=>({id:r.id,name:r.name,color:r.color||RIVER_COLOR,ids:r.members.map(m=>m.id)}))};
    return {state,excluded,customRivers};
  }
  if(popup&&message.type==="exportSettings")return exportSettings();
  if(popup&&message.type==="importSettings")return importSettings(message.data,message.apply===true);
  if(popup&&state){
    const r=await advanced(state,message);
    if(r)return r;
  }
  if(popup&&message.type==="save"){
    const account=core.accountName(message.account);
    if(!account)throw Error("請輸入噗浪英文帳號或個人頁面網址。");
    if(state?.account!==account&&state?.unfollowJob?.running)throw Error("解除追蹤進行中，完成或取消後才能切換帳號。");
    return trigger(state?.account===account&&state.schema===5?state:fresh(account));
  }
  if(popup&&message.type==="retry"&&state)return trigger(state);
  if(own&&message.type==="apiStart"){
    if(task&&!task.cancelled)return {error:"背景名單更新進行中"};
    return save({...state,syncing:true,requested:false,cleared:false,attemptAt:Date.now(),stage:"api",errors:{}});
  }
  if(own&&message.type==="apiSave"){
    const ownId=/^\d+$/.test(String(message.ownId||""))?String(message.ownId):"";
    if(!ownId)return {error:"缺少使用者 ID"};
    if(state.ownId&&state.ownId!==ownId){
      return save({...state,syncing:false,stage:null,errors:{account:"登入帳號與上次更新不同，請清除名單並確認帳號。"}});
    }
    const lists={},totals={};
    for(const kind of ["friends","fans","following"]){
      const rows=message.lists?.[kind];
      if(!Array.isArray(rows)||rows.length>50000)return {error:"名單格式錯誤"};
      lists[kind]=core.merge({}, {[kind]:rows},state.account)[kind];
      totals[kind]=lists[kind].length;
    }
    return save({...state,lists,ownId,syncing:false,stage:null,errors:{},totals,counts:totals,completedAt:Date.now(),method:"api",apiError:null});
  }
  if(own&&message.type==="apiFail"){
    return start({...state,syncing:false,apiError:String(message.reason||"未知原因").slice(0,200)});
  }
  if(popup&&message.type==="reset"&&state){
    if(state.unfollowJob?.running)throw Error("解除追蹤進行中，完成或取消後才能清除。");
    // Clears the synced lists only; the exclusion list stays.
    cancel();return save({...fresh(state.account),epoch:Math.max(Date.now(),state.epoch+1),requested:false,cleared:true});
  }
  return {error:"此操作僅限擴充功能設定或自己的噗浪河道。"};
}
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  serial(()=>handle(message,sender)).then(respond,error=>respond({error:error.message||"操作失敗"}));return true;
});
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=="local"||!changes.state&&!changes.excluded&&!changes.customRivers)return;
  chrome.tabs.query({url:["https://www.plurk.com/*","https://plurk.com/*"]}).then(tabs=>
    Promise.allSettled(tabs.map(tab=>chrome.tabs.sendMessage(tab.id,{type:"stateChanged"})))
  ).catch(()=>{});
});

// ===== 0.12 進階管理：河道排除名單、完整關注名單、解除追蹤 =====
const FOLLOW_FRESH=30*60e3,PARALLEL=3,MAX_FAILS=3,STALE=20e3;
let followTask=null,runner=null;
async function getExcluded(account){
  const {excluded}=await chrome.storage.local.get("excluded");
  return (account&&excluded&&excluded[account])||{};
}
// Exclusions are stored per account, keyed by stable user ID, separate from "state",
// so updating or clearing the synced lists never touches them.
async function putExcluded(account,map){
  const {excluded}=await chrome.storage.local.get("excluded");
  const all={...(excluded||{})};
  if(Object.keys(map).length)all[account]=map;else delete all[account];
  await chrome.storage.local.set({excluded:all});
  return map;
}
const freshFollowing=s=>!!(s.followingFull?.complete&&Date.now()-(s.followingFull.readAt||0)<FOLLOW_FRESH);
function withoutIds(state,ids){
  const drop=r=>!ids.has(String(r.id));
  const next={...state,lists:{...state.lists}};
  if(Array.isArray(next.lists.following))next.lists.following=next.lists.following.filter(drop);
  if(next.followingFull){const rows=next.followingFull.rows.filter(drop);next.followingFull={...next.followingFull,rows,total:rows.length};}
  return next;
}
async function advanced(state,message){
  switch(message.type){
    case "setExcluded":{
      const id=String(message.id||"");
      if(!/^\d+$/.test(id))return {error:"帳號 ID 無效"};
      if(id===String(state.ownId))return {error:"無法排除自己"};
      const map={...await getExcluded(state.account)};
      if(message.value)map[id]=String(message.name||"").slice(0,80);else delete map[id];
      return {excluded:await putExcluded(state.account,map)};
    }
    case "customSave":return saveRiver(state,message.river);
    case "customDelete":{
      const owner=riverOwner(state);
      if(!owner)return {error:"請先設定帳號並同步名單。"};
      const list=(await getRivers(state)).filter(r=>r.id!==String(message.id||""));
      return {customRivers:await putRivers(owner,list)};
    }
    case "readFollowing":{
      if(state.syncing||task&&!task.cancelled)return {error:"名單更新中，請稍後再讀取。"};
      if(followTask)return {state};
      if(state.unfollowJob?.running)return {error:"解除追蹤進行中，完成後會自動更新。"};
      const token={account:state.account,epoch:state.epoch};followTask=token;
      const next={...state,followingReading:true,followingError:null};
      await save(next);
      readFollowingApi(next).then(api=>api?storeFollowing(token,{source:"api",ownId:next.ownId,rows:api.rows,total:api.rows.length,lists:api.lists}):
        QuietRiverTabs.sync({tabs:chrome.tabs,kinds:["following"]}).then(result=>storeFollowing(token,{source:"tabs",ownId:String(result.ownId||""),
          rows:result.lists?.following,total:result.totals?.following,read:result.counts?.following,error:result.errors?.following})))
      .catch(e=>serial(async()=>{
        const {state:s}=await chrome.storage.local.get("state");
        if(s?.account===token.account)await save({...s,followingReading:false,followingError:e.message||"關注名單讀取失敗"});
      })).finally(()=>{if(followTask===token)followTask=null;});
      return {state:next};
    }
    case "unfollowStart":{
      if(state.unfollowJob?.running)return {error:"已有解除追蹤工作進行中。"};
      if(state.syncing||followTask)return {error:"名單更新中，請稍後再試。"};
      if(!freshFollowing(state))return {error:"關注名單已超過 30 分鐘，請重新讀取後再操作。"};
      if(!Array.isArray(state.lists?.fans))return {error:"缺少粉絲名單，無法區分互關與單向。"};
      // Friends are removed with Plurk's own "remove friend" request; everyone else is unfollowed.
      const following=new Map(state.followingFull.rows.map(r=>[String(r.id),r]));
      const friends=new Map((state.lists.friends||[]).map(r=>[String(r.id),r]));
      const ids=[...new Set((message.ids||[]).map(String))];
      if(!ids.length||ids.length>200)return {error:"請選取 1～200 個帳號。"};
      for(const id of ids){
        if(id===String(state.ownId))return {error:"無法對自己操作。"};
        if(!friends.has(id)&&!following.has(id))return {error:"選取的帳號不在目前的名單中，請重新讀取。"};
      }
      const job={id:Date.now(),account:state.account,ownId:state.ownId,running:true,cancelRequested:false,startedAt:Date.now(),heartbeat:Date.now(),
        fails:0,message:"",items:ids.map(id=>{const f=friends.get(id);
          return {id,name:(f||following.get(id)).name||"",action:f?"unfriend":"unfollow",status:"pending",error:""};})};
      const next={...state,unfollowJob:job};
      await save(next);
      runJob(job.id);
      return {state:next};
    }
    case "unfollowCancel":{
      if(!state.unfollowJob?.running)return {state};
      return save({...state,unfollowJob:{...state.unfollowJob,cancelRequested:true}});
    }
    case "unfollowDismiss":{
      if(state.unfollowJob?.running)return {state};
      const next={...state};delete next.unfollowJob;return save(next);
    }
  }
  return null;
}
// Complete following list through the (inferred) API in the user's own river tab.
// Trusted only if it is an array and contains every account already known to be
// followed (the mutual list from the fans API); otherwise the Friends page is read.
async function readFollowingApi(state){
  if(!/^\d+$/.test(String(state.ownId||"")))return null;
  const tabs=await chrome.tabs.query({url:["https://www.plurk.com/*","https://plurk.com/*"]});
  const tab=tabs.find(t=>{try{return core.ownRiver(new URL(t.url).pathname,state.account);}catch{return false;}});
  if(!tab)return null;
  let r;
  try{r=await chrome.tabs.sendMessage(tab.id,{type:"readFollowingApi",ownId:state.ownId});}catch{return null;}
  if(!r?.ok||!Array.isArray(r.rows))return null;
  const ids=new Set(r.rows.map(x=>String(x.id)));
  const fresh=["friends","fans","following"].every(k=>Array.isArray(r.lists?.[k])&&r.lists[k].length<=50000)?r.lists:null;
  const known=((fresh||state.lists)?.following||[]).map(x=>String(x.id)).filter(Boolean);
  if(known.some(id=>!ids.has(id)))return null;
  if(!r.rows.length&&known.length)return null;
  return {rows:core.merge({}, {following:r.rows},state.account).following,lists:fresh};
}
function storeFollowing(token,{source,ownId,rows,total,read,error,lists}){
  return serial(async()=>{
    const {state:s}=await chrome.storage.local.get("state");
    if(!s||s.account!==token.account||s.epoch!==token.epoch)return;
    const patch={followingReading:false,followingError:null,followingPartial:null};
    if(s.ownId&&ownId&&s.ownId!==ownId)patch.followingError="登入帳號與設定的帳號不同，未儲存。";
    else if(Array.isArray(rows)&&rows.length===total){
      patch.followingFull={rows:core.merge({}, {following:rows},s.account).following,total:rows.length,complete:true,readAt:Date.now(),source};
      if(!s.ownId&&ownId)patch.ownId=ownId;
      if(lists){
        const merged=core.merge({}, lists,s.account),totals={};
        for(const k of ["friends","fans","following"])totals[k]=merged[k].length;
        patch.lists={...s.lists,friends:merged.friends,fans:merged.fans,following:merged.following};
        Object.assign(patch,{totals,counts:totals,completedAt:Date.now(),method:"api",errors:{}});
      }
    }else{
      patch.followingError=error||"關注名單讀取不完整。";
      if(Number.isFinite(total))patch.followingPartial={read:read||0,total};
    }
    await save({...s,...patch});
  });
}
async function pickTab(account){
  const tabs=await chrome.tabs.query({url:["https://www.plurk.com/*","https://plurk.com/*"]});
  const usable=tabs.filter(t=>{try{const p=new URL(t.url).pathname;return !/^\/(Friends|m)\//i.test(p);}catch{return false;}});
  return usable.find(t=>{try{return core.ownRiver(new URL(t.url).pathname,account);}catch{return false;}})||usable[0]||null;
}
function updateJob(jobId,fn){
  return serial(async()=>{
    const {state}=await chrome.storage.local.get("state");
    const j=state?.unfollowJob;
    if(!j||j.id!==jobId)return null;
    const next=fn(state,{...j,heartbeat:Date.now()});
    if(next)await save(next);
    return next;
  });
}
const endJob=(jobId,message)=>updateJob(jobId,(s,j)=>({...s,unfollowJob:{...j,running:false,finishedAt:Date.now(),
  message,items:j.items.map(i=>i.status==="pending"&&message?{...i,status:"skipped"}:i)}}));
// Process up to 3 accounts concurrently; stop on cancellation, account change, missing tab,
// HTTP 429/404/405, missing form token or consecutive failure limit.
// Persist progress in local storage independently of the management page.
async function runJob(jobId){
  if(runner===jobId)return;
  runner=jobId;
  try{
    for(;;){
      const {state}=await chrome.storage.local.get("state");
      const j=state?.unfollowJob;
      if(!j||j.id!==jobId||!j.running)return;
      if(state.account!==j.account||String(state.ownId)!==String(j.ownId)){await endJob(jobId,"帳號已變更，其餘帳號未處理。");return;}
      if(j.cancelRequested){await endJob(jobId,"已取消，其餘帳號未處理。");return;}
      const batch=j.items.filter(i=>i.status==="pending").slice(0,PARALLEL);
      if(!batch.length){await endJob(jobId,"");return;}
      const tab=await pickTab(state.account);
      if(!tab){await endJob(jobId,"找不到噗浪分頁，已暫停。開啟噗浪後可對剩下的帳號重新操作。");return;}
      const results=await Promise.all(batch.map(async item=>{
        let r;
        try{r=await chrome.tabs.sendMessage(tab.id,{type:item.action==="unfriend"?"removeFriend":"unfollowV2",id:item.id});}
        catch{r={ok:false,error:"噗浪分頁沒有回應，請重新整理後再試"};}
        return [item.id,r||{ok:false,error:"噗浪分頁沒有回應"}];
      }));
      const stop=results.some(([,r])=>r.status===429)?"噗浪伺服器要求放慢速度，已暫停，其餘帳號未處理。":
        results.some(([,r])=>r.status===404||r.status===405)?"噗浪的解除追蹤或解除好友方式已變更，請更新插件。其餘帳號未處理。":
        results.some(([,r])=>r.noToken)?"讀不到噗浪頁面的登入資訊，請重新整理噗浪分頁後再試。其餘帳號未處理。":null;
      const after=await updateJob(jobId,(s,cur)=>{
        const res=new Map(results);
        const items=cur.items.map(i=>res.has(i.id)?{...i,status:res.get(i.id).ok?"ok":"failed",error:res.get(i.id).ok?"":String(res.get(i.id).error||"失敗").slice(0,120)}:i);
        let fails=cur.fails;for(const [,r] of results)fails=r.ok?0:fails+1;
        const okIds=new Set(results.filter(([,r])=>r.ok).map(([id])=>id));
        const unfriended=new Set(cur.items.filter(i=>okIds.has(i.id)&&i.action==="unfriend").map(i=>i.id));
        let next=okIds.size?withoutIds(s,okIds):s;
        if(unfriended.size)next={...next,lists:{...next.lists,friends:(next.lists.friends||[]).filter(r=>!unfriended.has(String(r.id)))}};
        return {...next,unfollowJob:{...cur,items,fails}};
      });
      if(!after)return;
      if(stop){await endJob(jobId,stop);return;}
      if(after.unfollowJob.fails>=MAX_FAILS){await endJob(jobId,"連續 "+MAX_FAILS+" 筆失敗，已停止，其餘帳號未處理。");return;}
    }
  }catch(e){await endJob(jobId,"處理中斷："+(e.message||e)).catch(()=>{});}
  finally{if(runner===jobId)runner=null;}
}
// Resume an unfinished job on a later message once its heartbeat is stale.
async function resumeJob(state){
  const j=state?.unfollowJob;
  if(j?.running&&runner!==j.id&&Date.now()-(j.heartbeat||0)>STALE)runJob(j.id);
}

// ===== Custom rivers: local lists scoped by account and user ID =====
// Saved separately from "state", so clearing or re-syncing the lists keeps them.
const RIVER_NAME=20,RIVER_MAX=10,RIVER_MEMBERS=100,RIVER_COLOR="#5479A8";
const riverOwner=s=>s?.account&&/^\d+$/.test(String(s?.ownId||""))?s.account+":"+s.ownId:"";
async function getRivers(state){
  const owner=riverOwner(state);
  if(!owner)return [];
  const {customRivers}=await chrome.storage.local.get("customRivers");
  return Array.isArray(customRivers?.[owner])?customRivers[owner]:[];
}
async function putRivers(owner,list){
  const {customRivers}=await chrome.storage.local.get("customRivers");
  const all={...(customRivers||{})};
  if(list.length)all[owner]=list;else delete all[owner];
  await chrome.storage.local.set({customRivers:all});
  return list;
}
async function saveRiver(state,river){
  const owner=riverOwner(state);
  if(!owner)return {error:"請先設定帳號並同步名單。"};
  const id=String(river?.id||"");
  if(!/^[\w-]{8,64}$/.test(id))return {error:"河道 ID 無效"};
  const name=String(river?.name||"").replace(/\s+/g," ").trim();
  if(!name||[...name].length>RIVER_NAME)return {error:"河道名稱需為 1～"+RIVER_NAME+" 字。"};
  const members=core.merge({}, {friends:Array.isArray(river?.members)?river.members:[]},state.account).friends
    .filter(m=>m.id&&m.id!==String(state.ownId));
  if(!members.length)return {error:"請至少選擇一位噗友。"};
  if(members.length>RIVER_MEMBERS)return {error:"每個河道最多 "+RIVER_MEMBERS+" 位噗友。"};
  const list=await getRivers(state);
  if(list.some(r=>r.id!==id&&r.name.toLowerCase()===name.toLowerCase()))return {error:"已有同名河道。"};
  const color=/^#[0-9a-f]{6}$/i.test(String(river?.color||""))?String(river.color):RIVER_COLOR;
  const record={id,name,color,members,updatedAt:Date.now()};
  const exists=list.some(r=>r.id===id);
  if(!exists&&list.length>=RIVER_MAX)return {error:"最多 "+RIVER_MAX+" 個自訂河道。"};
  return {customRivers:await putRivers(owner,exists?list.map(r=>r.id===id?record:r):[...list,record])};
}

// ===== Backup and transfer: exclusions and custom rivers =====
// Only settings the user made are exported; synced lists are re-read on the new computer.
const EXPORT_APP="plurk-quiet-river",EXPORT_FORMAT=1;
async function exportSettings(){
  const {excluded,customRivers,state}=await chrome.storage.local.get(["excluded","customRivers","state"]);
  return {data:{app:EXPORT_APP,format:EXPORT_FORMAT,version:chrome.runtime.getManifest().version,exportedAt:new Date().toISOString(),
    account:state?.account||"",excluded:excluded||{},customRivers:customRivers||{}}};
}
function cleanRiver(river,ownId,account){
  const id=String(river?.id||"");
  if(!/^[\w-]{8,64}$/.test(id))return null;
  const name=String(river?.name||"").replace(/\s+/g," ").trim();
  if(!name||[...name].length>RIVER_NAME)return null;
  const members=core.merge({}, {friends:Array.isArray(river?.members)?river.members.slice(0,RIVER_MEMBERS*2):[]},account).friends
    .filter(m=>m.id&&m.id!==String(ownId)).slice(0,RIVER_MEMBERS);
  if(!members.length)return null;
  const color=/^#[0-9a-f]{6}$/i.test(String(river?.color||""))?String(river.color):RIVER_COLOR;
  return {id,name,color,members,updatedAt:Number(river?.updatedAt)||Date.now()};
}
// Merge, never wipe: exclusions are added; rivers are added or replaced by ID. Rivers whose name is
// taken by a different river, or beyond the 10-river limit, are skipped and reported.
async function importSettings(data,apply){
  if(!data||typeof data!=="object"||data.app!==EXPORT_APP)return {error:"這不是 Plurk Quiet River 的設定檔。"};
  if(data.format!==EXPORT_FORMAT)return {error:"設定檔版本不支援，請更新插件後再匯入。"};
  const {excluded:oldEx,customRivers:oldRiv}=await chrome.storage.local.get(["excluded","customRivers"]);
  const excluded={...(oldEx||{})},rivers={...(oldRiv||{})};
  const report={accounts:new Set(),excluded:0,added:0,replaced:0,skipped:[]};
  for(const [account,map] of Object.entries(data.excluded&&typeof data.excluded==="object"?data.excluded:{})){
    const name=core.nickname(account);
    if(!name||!map||typeof map!=="object")continue;
    const next={...(excluded[name]||{})};
    for(const [id,label] of Object.entries(map).slice(0,5000)){
      if(!/^\d+$/.test(id)||next[id]!==undefined)continue;
      next[id]=String(label||"").slice(0,80);report.excluded++;
    }
    if(Object.keys(next).length){excluded[name]=next;report.accounts.add(name);}
  }
  for(const [owner,list] of Object.entries(data.customRivers&&typeof data.customRivers==="object"?data.customRivers:{})){
    const m=/^(.+):(\d+)$/.exec(owner),account=m&&core.nickname(m[1]);
    if(!account||!Array.isArray(list))continue;
    const key=account+":"+m[2],next=[...(rivers[key]||[])];
    for(const raw of list.slice(0,50)){
      const r=cleanRiver(raw,m[2],account);
      if(!r){report.skipped.push((raw?.name?String(raw.name).slice(0,20):"（無名稱）")+"：資料不完整");continue;}
      const at=next.findIndex(x=>x.id===r.id);
      if(next.some(x=>x.id!==r.id&&x.name.toLowerCase()===r.name.toLowerCase())){report.skipped.push(r.name+"：已有同名河道");continue;}
      if(at>=0){next[at]=r;report.replaced++;}
      else if(next.length>=RIVER_MAX){report.skipped.push(r.name+"：超過 "+RIVER_MAX+" 條上限");continue;}
      else{next.push(r);report.added++;}
      report.accounts.add(account);
    }
    if(next.length)rivers[key]=next;
  }
  const summary={accounts:[...report.accounts],excluded:report.excluded,added:report.added,replaced:report.replaced,skipped:report.skipped.slice(0,20)};
  if(!apply)return {preview:summary};
  await chrome.storage.local.set({excluded,customRivers:rivers});
  return {imported:summary};
}

