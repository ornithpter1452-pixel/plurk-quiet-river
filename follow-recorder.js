(function(){
  "use strict";
  // MAIN world, all plurk.com pages. Reports the shape of follow-related POST requests
  // that Plurk's own pages send (path, field names and values, status). The extension
  // uses one of them only while the user is "teaching" it an unfollow; otherwise ignored.
  // No cookies, tokens or post content are read.
  if(window.__qrFollowRecorder)return;
  window.__qrFollowRecorder=true;
  const interesting=path=>/^\/[A-Za-z]+\/[A-Za-z_]+$/.test(path)&&
    (/follow|fan/i.test(path)||/^\/(Users|Friends|FriendsFans)\//.test(path))&&!/\/(get|fetch)/i.test(path);
  function fields(body){
    try{
      if(typeof body==="string"||body instanceof URLSearchParams)return [...new URLSearchParams(body)].slice(0,12);
      if(body instanceof FormData)return [...body.entries()].filter(([,v])=>typeof v==="string").slice(0,12);
    }catch{}
    return [];
  }
  function report(method,url,body,status,text){
    let path="";
    try{const u=new URL(url,location.href);if(u.origin!==location.origin)return;path=u.pathname;}catch{return;}
    if(String(method).toUpperCase()!=="POST"||!interesting(path))return;
    let ok=status>=200&&status<300;
    try{const j=JSON.parse(text);if(j&&typeof j==="object"&&(j.error_text||j.error))ok=false;}catch{}
    const params=fields(body).map(([k,v])=>[String(k).slice(0,40),String(v).slice(0,200)]);
    document.dispatchEvent(new CustomEvent("qr-follow-request",{detail:JSON.stringify({method:"POST",path,params,status,ok})}));
  }
  const X=window.XMLHttpRequest&&window.XMLHttpRequest.prototype;
  if(X){
    const open=X.open,send=X.send;
    X.open=function(method,url){this.__qrrM=method;this.__qrrU=url;return open.apply(this,arguments);};
    X.send=function(body){
      if(String(this.__qrrM||"").toUpperCase()==="POST"){
        const xhr=this;xhr.addEventListener("loadend",()=>{let t="";try{t=xhr.responseText;}catch{}report(xhr.__qrrM,xhr.__qrrU,body,xhr.status,t);});
      }
      return send.apply(this,arguments);
    };
  }
  const f=window.fetch;
  if(typeof f==="function")window.fetch=function(input,init){
    const p=f.apply(this,arguments);
    try{
      const method=(init&&init.method)||(input&&input.method)||"GET";
      if(String(method).toUpperCase()==="POST"){
        const url=String(input&&input.url||input),body=init&&init.body;
        p.then(r=>r.clone().text().then(t=>report(method,url,body,r.status,t))).catch(()=>{});
      }
    }catch{}
    return p;
  };
})();
