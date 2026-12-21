(function(){
  "use strict";
  // Plurk Quiet River 0.9 — MAIN world timeline hook.
  //
  // Verified native behaviour (Plurk desktop, Dec 2026):
  //  * Every render goes through PlurkTimeline.prototype._addPlurks(rows, cb, deferred):
  //    first load, scroll-loaded batches, and filter-tab re-renders.
  //  * Clicking the currently selected filter tab (e.g. #all_plurks) calls clear() and
  //    re-renders the whole cached pool synchronously, without a network request.
  //  * timelineHolder.onScrollEnd(2) is the native "load older batch" entry point. The page
  //    controller owns the offset cursor (taken from the raw batch, not from what is shown),
  //    ignores calls while a request is in flight, and handles an empty rendered batch.
  //  * Horizontal layout width / position live on holder.blockCnt.style.width / .left.
  if(window.__qrNativeTimelineInstalled)return;
  window.__qrNativeTimelineInstalled=true;
  const filter=window.QuietRiverNativeFilter;
  const KEY="plurk-quiet-river-enabled";
  const CONFIG_WAIT=8000;   // ms to hold the first batch while the list arrives
  const AUTO_CAP=12;        // max automatic batches per round (12 × ~20 posts)
  const FILL_RATIO=0.6;     // keep loading while less than 0.6 screen is left to the right
  const SETTLE=250;         // ms after native layout before measuring
  const WATCHDOG=15000;     // ms before an automatic request is considered lost
  const ownPath=()=>{try{return decodeURIComponent(location.pathname).replace(/\/+$/,"").toLowerCase();}catch{return "";}};
  function enabled(){try{return sessionStorage.getItem(KEY)===ownPath();}catch{return false;}}
  function onAllTab(){
    const all=document.getElementById("all_plurks");
    return !all||all.classList.contains("filter_selected");
  }
  const active=()=>enabled()&&onAllTab();

  let config=null,received=false,configKey="",lastOldest="";
  // Hands the page's form token to the extension's content script for one "remove friend"
  // request (the content script cannot read page variables). Only the token string is sent.
  document.addEventListener("qr-token-request",()=>{
    let token="";
    try{const t=window.GLOBAL&&window.GLOBAL.session_user&&window.GLOBAL.session_user.token;if(typeof t==="string")token=t;}catch{}
    document.dispatchEvent(new CustomEvent("qr-token",{detail:token}));
  });
  let timeline=null,holder=null,patched=false,failed=false,seenBatch=false;
  const stats={batches:0,scanned:0,matched:0};
  const round={auto:0,ended:false,limit:false};
  let autoInFlight=false,userLoad=false,pendingClear=false,watchdog=null,expectRender=null;
  const waiting=[];

  function emit(phase,message=""){
    try{
      document.dispatchEvent(new CustomEvent("qr-timeline-status",{detail:JSON.stringify({
        phase,message,enabled:enabled(),batches:stats.batches,scanned:stats.scanned,matched:stats.matched,
        auto:round.auto,ended:round.ended,canLoadMore:phase==="limit",
        archiveLabel:phase==="boundary"?archiveButtonLabel():""
      })}));
    }catch{}
  }

  // ---- list from the isolated world -------------------------------------------------
  function accept(e){
    let next=null;
    try{
      const c=JSON.parse(e.detail);
      next=c&&typeof c.account==="string"&&ownPath()==="/"+c.account&&/^\d+$/.test(c.ownId)&&Array.isArray(c.ids)
        ? {ownId:String(c.ownId),mode:c.mode==="custom"?"custom":"mutual",river:String(c.river||""),label:String(c.label||"").slice(0,40),
           ids:new Set(c.ids.filter(id=>typeof id==="string"&&/^\d+$/.test(id))),silent:c.silent===true,
           skip:new Set((Array.isArray(c.skip)?c.skip:[]).filter(id=>typeof id==="string"&&/^\d+$/.test(id)))}:null;
    }catch{next=null;}
    const key=next?next.mode+":"+next.river+":"+[...next.ids].sort().join(",")+"|"+[...next.skip].sort().join(","):"";
    const changed=key!==configKey;
    config=next;configKey=key;
    const first=!received;received=true;
    // Another mode or other members: nothing read for the old set may be shown or reused.
    if(changed)resetArchive();
    for(const run of waiting.splice(0))run();
    // Re-render the existing pool, unless a toggle that follows will do it.
    if(changed&&!first&&!(next&&next.silent)&&active()&&timeline)rerender();
  }
  document.addEventListener("qr-timeline-config",accept);
  const requestConfig=()=>document.dispatchEvent(new Event("qr-timeline-config-request"));
  requestConfig();

  // ---- measuring and automatic loading -------------------------------------------------
  function space(){
    const bc=holder&&holder.blockCnt,box=holder&&holder.holder;
    if(!bc||!box)return null;
    const width=parseFloat(bc.style.width)||bc.scrollWidth||0;
    const left=-(parseFloat(bc.style.left)||0);
    const view=box.clientWidth||window.innerWidth||0;
    if(!view)return null;
    return {remaining:width-left-view,view};
  }
  function clearWatchdog(){if(watchdog){clearTimeout(watchdog);watchdog=null;}}
  function loadOlder(){
    if(!holder||typeof holder.onScrollEnd!=="function"||!active())return false;
    if(holder.loading)return false; // native request already running; its batch will re-check
    round.auto++;autoInFlight=true;
    emit("reading","已讀 "+stats.scanned+" 則，符合 "+stats.matched+" 則，繼續載入較舊的噗…");
    clearWatchdog();
    watchdog=setTimeout(()=>{
      watchdog=null;
      if(!autoInFlight)return;
      autoInFlight=false;
      emit("limit","載入逾時。可點「載入更多」重試，或往右捲動河道。");
    },WATCHDOG);
    try{holder.onScrollEnd(2);}
    catch{autoInFlight=false;clearWatchdog();emit("error","無法觸發原生載入，請往右捲動河道。");return false;}
    return true;
  }
  function afterRender(tries=0){
    if(!active())return;
    if(holder&&holder.loading&&tries<10){setTimeout(()=>afterRender(tries+1),400);return;}
    if(round.ended){emit("done","已到河道底端。共篩選 "+stats.scanned+" 則，符合 "+stats.matched+" 則。");return;}
    if(atBoundary()){emitBoundary();return;}
    if(river.verifying){emit("reading","正在確認噗浪河道是否開始漏噗…");return;} // resumes when the check ends
    const s=space();
    const short=s?s.remaining<s.view*FILL_RATIO:false;
    if(!short){round.limit=false;emit("done","已篩選 "+stats.scanned+" 則，符合 "+stats.matched+" 則。");return;}
    if(round.auto>=AUTO_CAP){
      round.limit=true;
      emit("limit","已讀到 "+lastOldest+"，符合 "+stats.matched+" 則。在河道上捲動或點「載入更多」可繼續往前讀。");
      return;
    }
    if(!loadOlder())emit("done","已篩選 "+stats.scanned+" 則，符合 "+stats.matched+" 則。");
  }
  function whenRendered(deferred,fn){
    const later=()=>setTimeout(fn,SETTLE);
    if(deferred&&typeof deferred.always==="function")deferred.always(later);else later();
  }

  // ---- server boundary + archive mode -------------------------------------------------
  // Verified: Plurk's combined river is complete only for a recent stretch whose length differs
  // per account (measured: ~480 posts / ~10 days on a busy account, ~240 posts / ~8 months on
  // a quiet one); past it only scattered posts remain. Each person's own timeline (same
  // endpoint, user_id = that person, offset = any time) is not limited that way.
  //
  // Boundary = a 20-post batch whose time span is suddenly far longer than the batches before
  // it (relative, so quiet accounts are not cut at the first page). A candidate is confirmed
  // by checking the most active authors seen so far, one at a time, for posts in that span
  // that the combined river left out; a quiet period with nothing missing is not a boundary.
  //
  // Archive mode answers the native "load older" request with the next 20 posts merged
  // from the allowed people's own timelines, so Plurk itself still parses, resolves users
  // and lays them out. Limits: one 20-day window per click, per-window and per-page request
  // caps, 3 requests in flight, a gap between requests, a cool-down on the button, and an
  // in-memory cache so nothing is fetched twice.
  const SPAN_RATIO=5;          // candidate: span ≥ 5 × the median span of the batches before it
  const SPAN_MIN_BATCHES=2;    // ...and at least 2 earlier batches to compare with
  const CHECK_AUTHORS=3, CHECK_CANDIDATES=3; // up to 3 authors per candidate, 3 candidates per page
  const WINDOW=20*24*3600e3, WINDOW_CAP=120, PAGE_CAP=400, PARALLEL=2, GAP=500, COOLDOWN=5000;
  // Pauses (Plurk publishes no rate limit for these pages, so these are conservative):
  const PAUSE_WINDOW=30e3;         // after 120 requests in one 20-day read
  const PAUSE_PAGE=30*60e3;        // after 400 requests; survives reload (sessionStorage)
  const PAUSE_ERROR=60e3;          // network / format error
  const PAUSE_429_MIN=60e3,PAUSE_429_MAX=10*60e3; // server asked to slow down: 1, 2, 4, 8, 10 min
  const PAUSE_KEY="plurk-quiet-river-archive-pause";
  const nativeFetch=typeof window.fetch==="function"?window.fetch.bind(window):null;
  const shownIds=new Set();
  const archive={active:false,boundary:null,cursor:null,windowEnd:null,windowStart:null,users:null,
    windowRequests:0,pageRequests:0,windowDone:false,allDone:false,servedPending:false,lastStart:0,
    busy:false,error:"",gen:0,riverBoundary:null,pauseUntil:0,pauseReason:"",backoff:0,pauseTimer:null,parked:null,extra:[]};
  // What the combined river has shown so far, for finding and checking the boundary.
  const river={spans:[],ids:new Set(),authors:new Map(),checks:0,verifying:false};
  try{const t=Number(sessionStorage.getItem(PAUSE_KEY));if(t>Date.now()){archive.pauseUntil=t;archive.pauseReason="這段時間已讀取較多資料，先暫停一下。";}}catch{}
  const paused=()=>Date.now()<archive.pauseUntil;
  function waitText(){
    const sec=Math.max(1,Math.ceil((archive.pauseUntil-Date.now())/1000));
    return sec>=120?"約 "+Math.ceil(sec/60)+" 分鐘後可繼續。":"約 "+sec+" 秒後可繼續。";
  }
  function pause(ms,reason,persist){
    archive.pauseUntil=Date.now()+ms;archive.pauseReason=reason;
    if(persist){try{sessionStorage.setItem(PAUSE_KEY,String(archive.pauseUntil));}catch{}}
    clearTimeout(archive.pauseTimer);
    // Countdown in the status box, then offer the button again.
    const tick=()=>{
      if(!active()||!atBoundary())return;
      emitBoundary();
      if(paused())archive.pauseTimer=setTimeout(tick,Math.min(30e3,Math.max(1000,archive.pauseUntil-Date.now()>120e3?30e3:5e3)));
    };
    archive.pauseTimer=setTimeout(tick,50);
  }
  let lastRiverOldest=null;
  const ms=v=>{const t=v instanceof Date?v.getTime():Date.parse(v);return isNaN(t)?null:t;};
  const day=t=>{const d=new Date(t);return (d.getMonth()+1)+"/"+d.getDate();};
  const customMode=()=>!!config&&config.mode==="custom";
  const median=list=>{const s=[...list].sort((x,y)=>x-y);return s[Math.floor(s.length/2)];};
  // Called for each native "load older" batch before it is shown. Returns null to show it
  // now, or a promise for a candidate boundary: the batch is held until the check ends, and
  // resolves to how many of its (newest-first) rows to show — the complete part only, so
  // scattered older posts past the cut never land on screen ahead of the archive.
  function noteRiverBatch(rows){
    if(customMode()||!Array.isArray(rows)||!rows.length)return null;
    const newest=ms(rows[0].posted),oldest=ms(rows[rows.length-1].posted);
    if(newest==null||oldest==null)return null;
    for(const r of rows){
      river.ids.add(String(r.plurk_id));
      const a=String(r.owner_id);
      if(config&&a!==config.ownId&&r.replurker_id==null)river.authors.set(a,(river.authors.get(a)||0)+1);
    }
    const top=lastRiverOldest!=null?lastRiverOldest:newest;
    lastRiverOldest=oldest;
    if(archive.riverBoundary!=null||river.verifying||rows.length<10)return null;
    const span=newest-oldest;
    const base=river.spans.length?median(river.spans):0;
    const candidate=river.spans.length>=SPAN_MIN_BATCHES&&span>=SPAN_RATIO*Math.max(base,60e3);
    if(!candidate){river.spans.push(span);if(river.spans.length>8)river.spans.shift();return null;}
    if(river.checks>=CHECK_CANDIDATES)return null; // checked enough quiet stretches on this page
    river.checks++;
    return checkCandidate(top,newest,oldest,span).then(confirmed=>{
      if(!confirmed)return rows.length;
      // Cut = the first gap, counted from the previous batch, far wider than a normal gap.
      const times=[top,...rows.map(r=>ms(r.posted))],gapLimit=SPAN_RATIO*Math.max(base/19,60e3);
      let keep=rows.length;
      for(let i=0;i<rows.length;i++)if(times[i]!=null&&times[i+1]!=null&&times[i]-times[i+1]>gapLimit){keep=i;break;}
      const cut=keep?ms(rows[keep-1].posted):top;
      archive.riverBoundary=cut;
      if(!archive.active&&!customMode())archive.boundary=cut;
      lastRiverOldest=cut;
      return keep;
    });
  }
  // Ask the most active authors, one at a time, whether they posted inside [oldest, newest]
  // something the combined river did not include. First loss found = boundary confirmed.
  // Resolves true when confirmed, or when the check could not run (span rule decides).
  async function checkCandidate(top,newest,oldest,span){
    river.verifying=true;
    const authors=[...river.authors.entries()].sort((x,y)=>y[1]-x[1]).slice(0,CHECK_AUTHORS).map(([a])=>a);
    let missing=false,failed=false;
    for(const [i,a] of authors.entries()){
      if(paused()||!nativeFetch){failed=true;break;}
      if(i)await wait(GAP);
      try{
        archive.pageRequests++;
        const res=await nativeFetch("/TimeLine/getPlurks",{method:"POST",credentials:"same-origin",
          headers:{"Content-Type":"application/x-www-form-urlencoded; charset=UTF-8","X-Requested-With":"XMLHttpRequest"},
          body:new URLSearchParams({user_id:a,offset:new Date(newest+1000).toISOString()}).toString()});
        if(res.status===429||res.status>=500){failed=true;break;}
        const data=await res.json();
        const own=(Array.isArray(data&&data.plurks)?data.plurks:[]).filter(r=>String(r.owner_id)===a&&r.replurker_id==null);
        if(own.some(r=>{const t=ms(r.posted);return t!=null&&t>=oldest&&t<=newest&&!river.ids.has(String(r.plurk_id));})){missing=true;break;}
      }catch{failed=true;break;}
    }
    river.verifying=false;
    // A quiet stretch with nothing left out: learn its density and keep going.
    if(!missing&&!failed){river.spans.push(span);if(river.spans.length>8)river.spans.shift();}
    return missing||failed;
  }
  // Drop every read for the previous mode; requests still in flight see a new generation.
  function resetArchive(){
    releaseParked();
    archive.gen++;
    Object.assign(archive,{active:false,users:null,cursor:null,windowStart:null,windowEnd:null,windowDone:false,
      allDone:false,error:"",partial:[],busy:false,servedPending:false,windowRequests:0});
    round.auto=0;round.limit=false;round.ended=false;
    if(customMode()){
      // A custom river reads its members' own timelines from now on: the combined river
      // only holds people you follow, and is complete only for a recent stretch.
      const now=Date.now();
      Object.assign(archive,{boundary:now,active:true,cursor:now,windowStart:now,windowEnd:now-WINDOW,
        users:[...config.ids].map(id=>({id,next:now,buf:[],seen:new Set(),done:false}))});
    }else archive.boundary=archive.riverBoundary;
  }
  function atBoundary(){
    if(archive.boundary==null)return false;
    return !archive.active||archive.windowDone||archive.allDone||!!archive.error||paused();
  }
  function archiveButtonLabel(){
    if(archive.allDone||paused())return "";
    return archive.active?"再讀取 20 天":"讀取更早的互關噗（20 天）";
  }
  function riverName(){return "「"+(config&&config.label||"自訂河道")+"」";
  }
  function emitBoundary(){
    if(customMode()){
      if(paused())emit("boundary",archive.pauseReason+waitText());
      else if(archive.error)emit("boundary",archive.error);
      else if(archive.allDone)emit("boundary","已讀完"+riverName()+"所有成員的噗。");
      else emit("boundary","已讀完 "+day(archive.windowStart)+"～"+day(archive.windowEnd)+" "+riverName()+"的噗。");
      return;
    }
    const limit=day(archive.boundary)+" 以前的噗受到噗浪伺服器限制，河道只會顯示零星幾則。";
    if(paused())emit("boundary",archive.pauseReason+waitText());
    else if(archive.error)emit("boundary",archive.error);
    else if(archive.allDone)emit("boundary",limit+"已讀完所有互關朋友在這之前的噗。");
    else if(archive.active)emit("boundary",limit+"已讀完 "+day(archive.windowStart)+"～"+day(archive.windowEnd)+" 的互關噗。");
    else emit("boundary",limit+"可從互關朋友的個人河道讀取更早的噗。");
  }
  const wait=t=>new Promise(r=>setTimeout(r,t));
  async function fetchPage(u){
    if(archive.windowRequests>=WINDOW_CAP)throw Error("window-cap");
    if(archive.pageRequests>=PAGE_CAP)throw Error("page-cap");
    if(!nativeFetch)throw Error("fetch");
    archive.windowRequests++;archive.pageRequests++;
    const res=await nativeFetch("/TimeLine/getPlurks",{method:"POST",credentials:"same-origin",
      headers:{"Content-Type":"application/x-www-form-urlencoded; charset=UTF-8","X-Requested-With":"XMLHttpRequest"},
      // user_id = yourself returns the combined river, so your own posts use the native
      // "my plurks" flag (only_user=1) instead.
      body:new URLSearchParams(Object.assign({user_id:u.id,offset:new Date(u.next).toISOString()},
        u.id===config.ownId?{only_user:"1"}:{})).toString()});
    if(res.status===429||res.status>=500)throw Error("http-"+res.status);
    let data;try{data=await res.json();}catch{throw Error("json");}
    const raw=Array.isArray(data&&data.plurks)?data.plurks:[];
    if(!raw.length){u.done=true;return;}
    for(const r of raw){
      // Only this person's own original, non-anonymous posts.
      if(String(r.owner_id)===u.id&&r.replurker_id==null&&!r.anonymous&&ms(r.posted)!=null&&!u.seen.has(String(r.plurk_id))){
        u.seen.add(String(r.plurk_id));u.buf.push(r);
      }
    }
    const last=ms(raw[raw.length-1].posted);
    if(last==null||last>=u.next){u.done=true;return;} // offset ignored: stop, never loop
    u.next=last;
  }
  // Users whose buffer is empty and who may still have posts inside the window.
  const needy=()=>archive.users.filter(u=>!u.done&&!u.buf.length&&u.next>archive.windowEnd&&config.ids.has(u.id));
  async function refill(){
    let list=needy(),done=0;
    const total=list.length;
    while(list.length){
      const batch=list.splice(0,PARALLEL);
      await Promise.all(batch.map(u=>fetchPage(u)));
      done+=batch.length;
      if(total>PARALLEL)emit("reading","正在讀取互關朋友的個人河道（"+Math.min(done,total)+"/"+total+"）…");
      if(list.length)await wait(GAP);
      if(!list.length){list=needy();} // a page of only replurks leaves the buffer empty
    }
  }
  async function nextArchiveBatch(){
    const out=[],gen=archive.gen;
    archive.lastError=null;
    let empty=0;
    for(;;){
    while(out.length<20){
      // A failed request keeps what was already merged: those posts are still served,
      // and the remaining buffers resume from the same cursor after the pause.
      try{await refill();}catch(e){archive.lastError=e;break;}
      if(gen!==archive.gen)throw Error("stale"); // mode changed while reading
      let best=null;
      for(const u of archive.users){
        if(!config.ids.has(u.id)){u.buf.length=0;u.done=true;continue;} // excluded meanwhile
        while(u.buf.length&&ms(u.buf[0].posted)>=archive.cursor)u.buf.shift(); // already served
        if(!u.buf.length)continue;
        const t=ms(u.buf[0].posted);
        if(t<archive.windowEnd)continue;
        if(!best||t>ms(best.buf[0].posted))best=u;
      }
      if(!best)break;
      out.push(best.buf.shift());
    }
    // A 20-day window with nothing in it: go on to the next one rather than hand the
    // request back to the native river (whose older part is incomplete and out of order).
    if(!out.length&&!archive.lastError&&empty<12&&!archive.users.every(u=>u.done&&!u.buf.length)){
      empty++;archive.windowEnd-=WINDOW;continue;
    }
    break;
    }
    if(out.length)archive.cursor=ms(out[out.length-1].posted);
    archive.partial=out;
    if(out.length<20){
      archive.windowDone=true;
      if(archive.users.every(u=>u.done&&!u.buf.length))archive.allDone=true;
    }
    return out;
  }
  function startArchive(){
    if(!active()||archive.boundary==null||archive.busy||archive.allDone||!config)return;
    const now=Date.now();
    if(paused()){emitBoundary();return;}
    if(now-archive.lastStart<COOLDOWN){emit("boundary","請稍候幾秒再讀取。");return;}
    archive.lastStart=now;archive.error="";
    if(!archive.active){
      archive.active=true;archive.cursor=archive.boundary;
      const skip=customMode()?new Set():config.skip;
      archive.users=[...config.ids].filter(id=>!skip.has(id)).map(id=>({id,next:archive.boundary,buf:[],seen:new Set(),done:false}));
    }
    archive.windowStart=archive.cursor;archive.windowEnd=archive.cursor-WINDOW;
    archive.windowDone=false;archive.windowRequests=0;
    round.auto=0;round.limit=false;round.ended=false;
    emit("reading",customMode()?"正在讀取"+riverName()+"成員的個人河道…":"正在讀取互關朋友的個人河道…");
    if(archive.parked){
      const p=archive.parked,extra=archive.extra;archive.parked=null;archive.extra=[];
      for(const e of extra)serveRows(e.xhr,e.args,[]); // duplicates: nothing more to add
      serveArchive(p.xhr,p.args);return;
    }
    if(!loadOlder()){setTimeout(()=>{if(!loadOlder())emit("boundary","原生河道忙碌中，請稍後再按一次。");},800);}
  }
  // The native "load older" request of the user's own combined river.
  function ownRiverRequest(xhr,body){
    if(!active()||!config)return false;
    if(String(xhr.__qrMethod||"").toUpperCase()!=="POST"||!/\/TimeLine\/getPlurks(\?|$)/.test(xhr.__qrUrl||""))return false;
    let p;try{p=new URLSearchParams(typeof body==="string"?body:body instanceof URLSearchParams?body.toString():"");}catch{return false;}
    const keys=[...p.keys()].sort().join(",");
    return (keys==="offset,user_id"||keys==="user_id")&&p.get("user_id")===config.ownId;
  }
  function archiveWants(xhr,body){
    if(!archive.active||archive.windowDone||archive.allDone||archive.error)return false;
    return ownRiverRequest(xhr,body);
  }
  const XHR=window.XMLHttpRequest&&window.XMLHttpRequest.prototype;
  const xhrOpen=XHR&&XHR.open,xhrSend=XHR&&XHR.send;
  if(XHR){
  XHR.open=function(method,url){
    this.__qrMethod=method;this.__qrUrl=String(url);
    return xhrOpen.apply(this,arguments);
  };
  // Plurk's scrolling sends "load older" itself (from its own module, not a method we can
  // wrap), so the decision is made here, where every such request passes:
  //  - archive reading a window  → answer with the next 20 posts from personal timelines
  //  - waiting at a boundary     → hold the request; the button answers it later
  //  - everything already read   → answer with an empty batch ("no older posts")
  // Nothing from the combined river past the boundary is ever shown.
  XHR.send=function(body){
    if(archiveWants(this,body))return serveArchive(this,arguments);
    if(ownRiverRequest(this,body)&&atBoundary()){
      if(archive.allDone)return serveRows(this,arguments,[]);
      // One held request answers the next read; any extra one (should Plurk send it) waits too.
      if(archive.parked&&archive.parked.xhr!==this){archive.extra.push({xhr:this,args:arguments});emitBoundary();return;}
      archive.parked={xhr:this,args:arguments};
      emitBoundary();
      return;
    }
    return xhrSend.apply(this,arguments);
  };
  }
  function serveRows(xhr,args,rows){
    const text=JSON.stringify({replurkers:{},plurks:rows});
    Object.defineProperty(xhr,"responseText",{configurable:true,get:()=>text});
    Object.defineProperty(xhr,"response",{configurable:true,get:()=>text});
    archive.servedPending=true;
    xhrSend.apply(xhr,args); // the native request still goes out; its answer is replaced
  }
  // A held request goes out unchanged (mode change, filter off, river cleared).
  function releaseParked(){
    const all=[archive.parked,...archive.extra].filter(Boolean);archive.parked=null;archive.extra=[];
    for(const p of all)try{xhrSend.apply(p.xhr,p.args);}catch{}
  }
  function serveArchive(xhr,args){
    const gen=archive.gen;let held=false;
    archive.busy=true;
    nextArchiveBatch().then(rows=>{
      if(archive.lastError)throw archive.lastError;
      return rows;
    }).catch(error=>{
      const m=String(error&&error.message||error);
      if(m==="stale"||gen!==archive.gen)return []; // mode changed: let the native answer through
      archive.windowDone=true; // stop answering native requests until the user continues
      if(m==="window-cap")pause(PAUSE_WINDOW,"這次已送出 "+WINDOW_CAP+" 個請求，先暫停一下。");
      else if(m==="page-cap"){archive.pageRequests=0;pause(PAUSE_PAGE,"這段時間已讀取較多資料（"+PAGE_CAP+" 個請求），先暫停一下。",true);}
      else if(m==="http-429"){
        archive.backoff=Math.min(PAUSE_429_MAX,Math.max(PAUSE_429_MIN,archive.backoff*2));
        pause(archive.backoff,"噗浪伺服器要求放慢速度。",archive.backoff>=PAUSE_429_MAX);
      }else pause(PAUSE_ERROR,"讀取個人河道時發生錯誤（"+m+"）。");
      return archive.partial||[];
    }).then(rows=>{
      if(gen!==archive.gen)return; // never serve posts read for a previous mode
      if(!rows.length&&!archive.allDone){
        // Nothing yet (paused or an error): hold the request until the user continues, so
        // Plurk never reads an empty answer as "no older posts".
        held=true;archive.parked={xhr,args};emitBoundary();return;
      }
      {
        const text=JSON.stringify({replurkers:{},plurks:rows});
        Object.defineProperty(xhr,"responseText",{configurable:true,get:()=>text});
        Object.defineProperty(xhr,"response",{configurable:true,get:()=>text});
        archive.servedPending=true;
      }
      if(!archive.lastError&&archive.windowDone&&!archive.allDone)archive.backoff=0; // a clean finish resets the 429 back-off
    }).finally(()=>{
      archive.busy=false;
      if(!held)xhrSend.apply(xhr,args); // the native request still goes out; its answer is replaced when we served rows
    });
  }
  document.addEventListener("qr-archive-start",startArchive);

  // ---- method wrappers ---------------------------------------------------------------
  const marker=Symbol("quiet-river");
  function wrapAddPlurks(original){
    function wrapped(rows,callback,deferred){
      const self=this,args=Array.from(arguments);
      if(self&&self.timelineHolder){timeline=self;holder=self.timelineHolder;}
      const first=!seenBatch;seenBatch=true;
      if(expectRender){clearTimeout(expectRender);expectRender=null;}
      // Classify this batch, then reset the one-shot flags.
      const fromAuto=autoInFlight,fresh=pendingClear||first,fromUser=userLoad||fresh;
      autoInFlight=userLoad=pendingClear=false;
      if(fromAuto)clearWatchdog();
      if(!active())return original.apply(self,args);
      if(fresh||(fromUser&&!fromAuto)){round.auto=0;round.ended=false;round.limit=false;}
      const loadBatch=fromAuto||fromUser;
      const served=archive.servedPending;archive.servedPending=false;
      let checked=false;

      function render(){
        if(deferred&&typeof deferred.state==="function"&&deferred.state()!=="pending")return;
        // A possible boundary batch waits for its check before anything of it is shown.
        if(active()&&config&&Array.isArray(rows)&&loadBatch&&!fresh&&!served&&!checked){
          checked=true;
          const plan=noteRiverBatch(rows);
          if(plan){
            emit("reading","正在確認噗浪河道是否開始漏噗…");
            const gen=archive.gen;
            plan.then(keep=>{
              if(keep<rows.length&&gen===archive.gen){
                const kept=rows.slice(0,keep);
                if(rows.pinned_plurk!=null)kept.pinned_plurk=rows.pinned_plurk;
                rows=kept;args[0]=rows;
              }
            },()=>{}).then(()=>{try{render();}catch(error){
              failed=true;emit("error","原生河道載入失敗，請切回所有訊息後重試。");
              if(deferred&&typeof deferred.reject==="function")deferred.reject(error);}});
            return;
          }
        }
        if(!active())return original.apply(self,args);
        if(!config){
          failed=true;emit("error","名單尚未載入，保留原生河道。請到插件設定更新名單後再試。");
          return original.apply(self,args);
        }
        if(!Array.isArray(rows)){
          failed=true;emit("error","噗文集合格式不同，保留原生河道。");
          return original.apply(self,args);
        }
        let selected;
        try{
          selected=filter.select(rows,config.ids);
          // Archive batches can overlap posts the sparse river already showed.
          if(!fresh){const before=selected.length;selected=selected.filter(r=>!shownIds.has(String(r.plurk_id)));
            if(selected.length!==before&&rows.pinned_plurk!=null)selected.pinned_plurk=rows.pinned_plurk;}
          for(const r of selected)shownIds.add(String(r.plurk_id));
        }
        catch{failed=true;emit("error","篩選失敗，保留原生河道。");return original.apply(self,args);}
        args[0]=selected;
        stats.batches++;stats.scanned+=rows.length;stats.matched+=selected.length;
        if(rows.length){const d=new Date(rows[rows.length-1].posted);if(!isNaN(d))lastOldest=(d.getMonth()+1)+"/"+d.getDate();}
        // Only a network batch with zero raw posts means "no older posts".
        if(loadBatch&&!fresh&&rows.length===0&&!archive.active)round.ended=true;
        const result=original.apply(self,args);
        if(loadBatch)whenRendered(deferred,afterRender);
        else emit("done","已篩選 "+stats.scanned+" 則，符合 "+stats.matched+" 則。");
        return result;
      }
      if(received)return render();
      // Hold this batch until the isolated world answers, with a strict deadline.
      let finished=false,timer;
      emit("waiting","正在讀取本機名單…");
      function ready(){
        if(finished)return;
        finished=true;clearTimeout(timer);
        const i=waiting.indexOf(ready);if(i>=0)waiting.splice(i,1);
        try{render();}catch(error){
          failed=true;emit("error","原生河道載入失敗，請切回所有訊息後重試。");
          if(deferred&&typeof deferred.reject==="function")deferred.reject(error);
          else console.error("Quiet River: native render failed",error);
        }
      }
      waiting.push(ready);
      timer=setTimeout(ready,CONFIG_WAIT);
      requestConfig();
      return undefined; // native _addPlurks returns undefined; the caller owns the Deferred.
    }
    Object.defineProperty(wrapped,marker,{value:true});
    return wrapped;
  }
  function wrapClear(original){
    function wrapped(){
      if(this&&this.timelineHolder){timeline=this;holder=this.timelineHolder;}
      releaseParked();
      pendingClear=true;stats.batches=stats.scanned=stats.matched=0;shownIds.clear();
      clearWatchdog();autoInFlight=false;
      return original.apply(this,arguments);
    }
    Object.defineProperty(wrapped,marker,{value:true});
    return wrapped;
  }
  function wrapSetLoading(original){
    function wrapped(on){
      if(on&&!autoInFlight)userLoad=true; // native scroll / tab load, not ours
      if(!holder&&this&&this.blockCnt)holder=this;
      return original.apply(this,arguments);
    }
    Object.defineProperty(wrapped,marker,{value:true});
    return wrapped;
  }
  function patchMethod(C,name,factory){
    const proto=C&&C.prototype;
    if(!proto)return false;
    const desc=Object.getOwnPropertyDescriptor(proto,name);
    if(!desc||typeof desc.value!=="function")return false;
    if(!desc.value[marker]){
      try{Object.defineProperty(proto,name,{...desc,value:factory(desc.value)});}catch{return false;}
    }
    return true;
  }
  function patchAll(){
    const a=patchMethod(window.PlurkTimeline,"_addPlurks",wrapAddPlurks);
    if(a)patchMethod(window.PlurkTimeline,"clear",wrapClear);
    patchMethod(window.PlurkTimelineHolder,"setLoading",wrapSetLoading);
    if(a&&!patched){patched=true;emit("ready","");afterPatch();}
    return a;
  }

  // ---- re-render from the native pool (toggle without reload) -------------------------
  function selectedTab(){
    return document.querySelector("#filter_tab a.filter_selected")||document.getElementById("all_plurks");
  }
  function rerender(){
    let tab=null;
    if(enabled()){
      const all=document.getElementById("all_plurks");
      tab=all||selectedTab();
    }else tab=selectedTab();
    if(!patched||!tab){location.reload();return;}
    if(expectRender)clearTimeout(expectRender);
    // If the native handler does not re-render within a moment, fall back to reload.
    expectRender=setTimeout(()=>{expectRender=null;location.reload();},3000);
    tab.click();
  }
  document.addEventListener("qr-timeline-toggle",()=>{
    clearWatchdog();autoInFlight=false;round.auto=0;round.ended=false;round.limit=false;
    if(enabled()){emit("reading","正在套用篩選…");if(!received)requestConfig();}
    else emit("off","");
    rerender();
  });
  // Scrolling over a river that is too short to move never reaches native scroll-end,
  // so treat the wheel / arrow keys / drag there as the user's request to load older posts.
  // One round per gesture, throttled; still bounded by AUTO_CAP per round.
  let lastGesture=0;
  function gesture(e){
    if(!active()||!holder||autoInFlight||holder.loading||atBoundary()||river.verifying)return;
    const box=document.getElementById("timeline_holder");
    if(e.type!=="keydown"&&box&&!box.contains(e.target))return;
    if(e.type==="keydown"&&!["ArrowRight","ArrowDown","PageDown","End"].includes(e.key))return;
    const s=space();
    if(!s||s.remaining>=s.view*FILL_RATIO)return; // river can scroll: native handles it
    const now=Date.now();
    if(now-lastGesture<1200)return;
    lastGesture=now;
    round.auto=0;round.limit=false;round.ended=false;
    loadOlder();
  }
  document.addEventListener("wheel",gesture,{passive:true,capture:true});
  document.addEventListener("mouseup",gesture,{passive:true,capture:true});
  document.addEventListener("keydown",gesture,{passive:true,capture:true});

  document.addEventListener("qr-timeline-more",()=>{
    if(!active())return;
    if(atBoundary()){emitBoundary();return;}
    round.auto=0;round.limit=false;
    if(!loadOlder())emit("done","目前正在載入，請稍候。");
  });
  document.addEventListener("qr-timeline-ping",()=>emit(patched?"ready":"waiting",patched?"":"正在連接噗浪原生河道…"));

  // Logged-in user's numeric ID for the friends/fans endpoints. Only id and nick name
  // are passed on; nothing else from GLOBAL is read.
  function session(){
    try{
      const s=window.GLOBAL&&window.GLOBAL.session_user,p=window.GLOBAL&&window.GLOBAL.page_user;
      if(!s||!/^\d+$/.test(String(s.id)))return;
      document.dispatchEvent(new CustomEvent("qr-session",{detail:JSON.stringify({
        id:String(s.id),nick:String(s.nick_name||"").toLowerCase(),own:!!(p&&String(p.id)===String(s.id))
      })}));
    }catch{}
  }
  document.addEventListener("qr-session-request",session);
  document.addEventListener("DOMContentLoaded",session);

  // If the first render happened before we patched, re-render once through the hook.
  function afterPatch(){
    setTimeout(()=>{
      if(seenBatch||!enabled())return;
      const rendered=document.querySelector("#timeline_cnt .plurk, #timeline_holder .plurk");
      if(rendered)rerender();
    },1500);
  }

  // ---- install as early as possible -------------------------------------------------
  let watchSetter=null;
  try{
    if(!Object.getOwnPropertyDescriptor(window,"PlurkTimeline")&&!window.PlurkTimeline){
      watchSetter=function(value){
        Object.defineProperty(window,"PlurkTimeline",{value,writable:true,enumerable:true,configurable:true});
        patchAll();
      };
      Object.defineProperty(window,"PlurkTimeline",{get:()=>undefined,set:watchSetter,configurable:true,enumerable:false});
    }
  }catch{}
  patchAll();
  let ticks=0;
  const poll=setInterval(()=>{
    const ok=patchAll();
    // Keep polling briefly after success so PlurkTimelineHolder.setLoading is caught too.
    if((ok&&window.PlurkTimelineHolder&&ticks>20)||++ticks>=300){
      clearInterval(poll);
      const d=Object.getOwnPropertyDescriptor(window,"PlurkTimeline");
      if(watchSetter&&d&&d.set===watchSetter)delete window.PlurkTimeline;
      if(!patched&&!failed&&enabled())emit("error","找不到原生河道方法，未套用篩選。點擊開關可恢復原生模式。");
    }
  },50);
})();
