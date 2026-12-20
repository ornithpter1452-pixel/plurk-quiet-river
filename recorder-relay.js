(function(){
  "use strict";
  // Isolated world: forwards follow-request shapes to the background, which ignores them
  // unless the user started "learn unfollow" in the extension within the last 10 minutes.
  document.addEventListener("qr-follow-request",e=>{
    let d;try{d=JSON.parse(e.detail);}catch{return;}
    chrome.runtime.sendMessage({type:"learnCandidate",method:d.method,path:d.path,params:d.params,status:d.status,ok:d.ok}).catch(()=>{});
  });
})();
