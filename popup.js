"use strict";
const core=QuietRiverCore;
const $=id=>document.getElementById(id);
const input=$("account");
let state=null;
function notice(text){$("notice").textContent=text;$("notice").hidden=!text;}
async function send(message){
  const result=await chrome.runtime.sendMessage(message);
  if(!result||result.error)throw Error(result?.error||"插件沒有回應，請重新整理。");
  return result;
}
function render(next,updateField=false){
  state=next;$("status-card").hidden=!state;
  if(!state)return;
  if(updateField)input.value=state.account;
  const stats=core.allowed(state.lists,state.account,state.ownId);
  $("friends").textContent=Array.isArray(state.lists?.friends)?stats.friendsCount:"—";
  $("fans").textContent=Array.isArray(state.lists?.fans)?state.lists.fans.length:"—";
  $("mutual").textContent=Array.isArray(state.lists?.fans)&&Array.isArray(state.lists?.following)?stats.mutualCount:"—";
  const errors=Object.values(state.errors||{});
  const all=["friends","fans","following"].every(k=>Array.isArray(state.lists?.[k]));
  $("hint").textContent=state.syncing?"正在背景載入"+({friends:"朋友",fans:"粉絲",following:"關注中"}[state.stage]||"噗浪")+"名單…":state.cleared?"已清除本機名單。按「更新名單」可重新讀取。":state.requested?"開啟自己的河道或按更新名單即可讀取。":errors.length?errors.join(" ")+" 可按更新名單重試。已完成的名單仍可使用。":all?"名單已更新。回到河道點右下角「互相關注」即可套用。":"開啟自己的河道即可自動讀取。";
  if(state.apiError&&!state.syncing)$("hint").textContent+="（未使用 API：" +state.apiError+"）";
  else if(state.method==="api"&&!state.syncing&&!state.cleared)$("hint").textContent+="（透過 API 讀取）";
  else if(state.method==="tabs"&&!state.syncing&&!state.cleared)$("hint").textContent+="（透過名單頁分頁讀取）";
  $("retry").disabled=Boolean(state.syncing);$("retry").setAttribute("aria-busy",String(Boolean(state.syncing)));
  $("open-river").disabled=!state.account;
}
$("account-form").addEventListener("submit",async event=>{
  event.preventDefault();
  try{render((await send({type:"save",account:input.value})).state,true);notice("");}
  catch(e){notice(e.message);}
});
$("retry").addEventListener("click",async()=>{
  try{render((await send({type:"retry"})).state);notice("");}
  catch(e){notice(e.message);}
});
$("reset").addEventListener("click",async()=>{
  try{render((await send({type:"reset"})).state);notice("");}
  catch(e){notice(e.message);}
});
$("open-river").addEventListener("click",async()=>{
  if(!state?.account)return;
  try{
    const [active]=await chrome.tabs.query({active:true,currentWindow:true});
    const tabs=await chrome.tabs.query({url:["https://www.plurk.com/*","https://plurk.com/*"]});
    const own=tab=>{try{return core.ownRiver(new URL(tab.url).pathname,state.account);}catch{return false;}};
    const existing=own(active)?active:tabs.find(own);
    if(existing){
      await chrome.tabs.update(existing.id,{active:true});
      if(existing.windowId!==active?.windowId)await chrome.windows.update(existing.windowId,{focused:true});
      await chrome.tabs.reload(existing.id);
    }else await chrome.tabs.create({url:"https://www.plurk.com/"+encodeURIComponent(state.account),active:true});
    window.close();
  }catch(e){notice("無法前往河道，請自行開啟並按 F5。");}
});
chrome.storage.onChanged.addListener((changes,area)=>{if(area==="local"&&changes.state)render(changes.state.newValue);});
send({type:"state"}).then(r=>render(r.state,true)).catch(e=>notice(e.message));
// Open advanced management in a separate tab so closing the popup does not close the editor.
$("advanced-open").addEventListener("click",()=>{chrome.runtime.openOptionsPage().finally(()=>window.close());});
