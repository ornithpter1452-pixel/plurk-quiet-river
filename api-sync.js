(function(root){
  "use strict";
  // Reads friends and fans through the same endpoints Plurk's own Friends page uses
  // (POST /Friends/getFriendsByOffset and /Friends/getFansByOffset, form data
  // offset / limit / user_id). Runs from a content script on www.plurk.com, so the
  // request is same-origin with the user's existing login; no API key or OAuth.
  //
  // Only id, nick_name and is_following are kept. Every other field in the response
  // (birthdays, location, settings…) is dropped immediately and never stored.
  // All three verified from Plurk's own Friends page (POST form: offset / limit / user_id).
  // The background still checks the following list against the known mutual list.
  const ENDPOINTS={friends:"/Friends/getFriendsByOffset",fans:"/Friends/getFansByOffset",following:"/Friends/getFollowingByOffset"};
  const LIMIT=30,MAX_PAGES=400,MAX_USERS=50000,PAUSE=350;
  const wait=ms=>new Promise(r=>setTimeout(r,ms));

  function pick(row){
    if(!row||typeof row!=="object")return null;
    const id=String(row.id??"");
    if(!/^\d+$/.test(id)||id==="99999")return null;
    const name=String(row.nick_name||"").trim().toLowerCase();
    const has=Number(row.has_profile_image)===1,v=row.avatar;
    const avatar=!has?"https://www.plurk.com/static/default_medium.gif":
      "https://avatars.plurk.com/"+id+"-medium"+(v!=null&&/^\d+$/.test(String(v))&&Number(v)>0?v:"")+".gif";
    const display=String(row.display_name||row.full_name||"").replace(/\s+/g," ").trim().slice(0,80);
    return {id,name:/^[a-z0-9_][a-z0-9_.-]{0,79}$/i.test(name)&&!/^\d+$/.test(name)?name:"",following:row.is_following===true,notFollowing:row.is_following===false,avatar,display};
  }
  async function page(fetchFn,origin,kind,userId,offset){
    const body=new URLSearchParams({offset:String(offset),limit:String(LIMIT),user_id:String(userId)});
    const res=await fetchFn(origin+ENDPOINTS[kind],{method:"POST",credentials:"same-origin",
      headers:{"Content-Type":"application/x-www-form-urlencoded; charset=UTF-8","X-Requested-With":"XMLHttpRequest"},body});
    if(!res.ok)throw Error(kind+" HTTP "+res.status);
    let data;
    try{data=await res.json();}catch{throw Error(kind+" 回應不是 JSON（可能未登入或格式改變）");}
    if(!Array.isArray(data))throw Error(kind+" 回應格式改變");
    return data;
  }
  async function readAll(kind,userId,{fetchFn=fetch,origin="https://www.plurk.com",delay=wait,cancelled=()=>false}={}){
    const seen=new Map();
    let offset=0;
    for(let n=0;n<MAX_PAGES;n++){
      if(cancelled())throw Error("已取消");
      const rows=await page(fetchFn,origin,kind,userId,offset);
      if(!rows.length)return [...seen.values()];
      let fresh=0;
      for(const raw of rows){const r=pick(raw);if(r&&!seen.has(r.id)){seen.set(r.id,r);fresh++;}}
      // A page with nothing new means the server ignored the offset: stop, don't loop.
      if(!fresh)return [...seen.values()];
      if(seen.size>MAX_USERS)throw Error(kind+" 名單超過上限");
      offset+=rows.length;
      await delay(PAUSE);
    }
    throw Error(kind+" 頁數超過上限");
  }
  async function sync(userId,options={}){
    if(!/^\d+$/.test(String(userId||"")))throw Error("缺少使用者 ID");
    const friends=await readAll("friends",userId,options);
    const fans=await readAll("fans",userId,options);
    const strip=r=>({id:r.id,name:r.name,avatar:r.avatar,display:r.display});
    return {
      ownId:String(userId),
      lists:{
        // is_following=false on a friend row = the user does not follow that friend.
        friends:friends.map(r=>r.notFollowing?{...strip(r),unfollowed:true}:strip(r)),
        fans:fans.map(strip),
        // Fans that the user follows back. Same shape as the old "following" list, so
        // core.allowed() (following ∩ fans) gives the same mutual set.
        following:fans.filter(r=>r.following).map(strip)
      }
    };
  }
  const api={ENDPOINTS,pick,readAll,sync};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.QuietRiverApi=api;
})(globalThis);
