(function(){
  "use strict";
  const native=QuietRiverNative;
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(message?.type!=="readNative" || sender.id!==chrome.runtime.id || sender.tab || !native.pages[message.kind])return;
    if(location.pathname.toLowerCase()!=="/friends/" || new URLSearchParams(location.search).get("page")!==native.pages[message.kind]){
      respond({pending:true,reason:"等待正確名單頁面"});return;
    }
    try{
      const page=native.snapshot(document,message.kind);
      respond(page);
      if(!page.pending&&!page.complete)native.scrollList(document,window);
    }catch(e){respond({pending:true,reason:"等待名單呈現"});}
  });
})();
