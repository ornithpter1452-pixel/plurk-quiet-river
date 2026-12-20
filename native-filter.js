(function(root){
  "use strict";
  function select(rows, ids){
    if(!Array.isArray(rows))throw new TypeError("噗文集合不是陣列");
    const selected=rows.filter(row=>{
      if(!row || typeof row!=="object")return false;
      const id=String(row.owner_id??"");
      return ids.has(id)&&id!=="99999"&&!row.anonymous&&row.replurker_id==null&&!row.is_ad;
    });
    // Pinned metadata may refer to a post not in the array; only keep a verified
    // matching post, so the native renderer cannot insert an excluded author.
    if(rows.pinned_plurk!=null&&selected.some(row=>String(row.plurk_id)===String(rows.pinned_plurk))){
      selected.pinned_plurk=rows.pinned_plurk;
    }
    return selected;
  }
  const api={select};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.QuietRiverNativeFilter=api;
})(globalThis);
