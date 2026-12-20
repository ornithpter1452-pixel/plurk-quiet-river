(function(root){
  "use strict";
  const core=root.QuietRiverCore || (typeof require==="function"?require("./core.js"):null);
  const native=root.QuietRiverNative || (typeof require==="function"?require("./native.js"):null);
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  function address(kind){return "https://www.plurk.com/Friends/?page="+native.pages[kind];}
  async function readPage(tabId,kind,{tabs,delay=wait,attempts=45,cancelled=()=>false}){
    let merged=[],meta=null,reason="等待網頁載入";
    for(let i=0;i<attempts;i++){
      if(cancelled())throw Error("已取消更新");
      let page;
      try{page=await tabs.sendMessage(tabId,{type:"readNative",kind},{frameId:0});}
      catch(e){reason="等待噗浪頁面及讀取程式載入";}
      if(page?.pending)reason=page.reason||reason;
      if(page&&!page.pending&&Array.isArray(page.records)){
        if(meta&&(meta.ownId!==page.ownId||meta.total!==page.total))throw Error("名單在更新期間變更，請重試。");
        meta=page;
        merged=core.merge({}, {[kind]:[...merged,...page.records]},"")[kind];
        if(merged.length===page.total)return {...page,records:merged,complete:true};
        if(merged.length>page.total)throw Error("名單總數在更新期間變更，請重試。");
        reason="已讀取 "+merged.length+" / "+page.total+" 人";
      }
      await delay(650);
    }
    if(meta)return {...meta,records:merged,complete:false};
    throw Error(reason+"（逾時）");
  }
  async function sync({tabs,delay=wait,attempts=45,cancelled=()=>false,progress=()=>{},kinds=Object.keys(native.pages)}){
    const lists={},errors={},totals={},counts={};
    let tabId=null,owner="";
    try{
      for(const kind of kinds){
        if(cancelled())break;
        progress(kind);
        try{
          if(tabId===null){
            const tab=await tabs.create({url:address(kind),active:false});
            tabId=tab.id;
          }else await tabs.update(tabId,{url:address(kind),active:false});
          const p=await readPage(tabId,kind,{tabs,delay,attempts,cancelled});
          if(owner&&owner!==p.ownId)throw Error("三個名單的登入帳號不一致");
          owner=p.ownId;totals[kind]=p.total;counts[kind]=p.records.length;
          if(p.complete)lists[kind]=p.records;
          else errors[kind]=native.labels[kind]+"僅讀到 "+p.records.length+" / "+p.total+" 人";
        }catch(e){
          if(String(e.message).includes("登入帳號不一致"))return {ownId:"",lists:{},errors:{account:e.message},totals:{},counts:{}};
          errors[kind]=native.labels[kind]+"："+(e.message||"讀取失敗");
        }
      }
    }finally{
      if(tabId!==null){
        // Do not close a tab if the user has navigated it away from this temporary task.
        try{const t=await tabs.get(tabId);if(Object.keys(native.pages).some(k=>t.url===address(k)||t.pendingUrl===address(k)))await tabs.remove(tabId);}catch{}
      }
    }
    return {ownId:owner,lists,errors,totals,counts};
  }
  const api={address,readPage,sync};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.QuietRiverTabs=api;
})(globalThis);
