// One modern Reddit feed, in memory. No DOM references survive removal.
function redditSession(){
    const blocked=new Set(), cache=new Map();
    let route='',chars=0,overflow=false;
    const maxChars=4*1024*1024;
    function clearCache(){cache.clear();chars=0;}
    function reset(next=''){
        route=next;clearCache();blocked.clear();overflow=false;
    }
    function remove(id){
        const entry=cache.get(id);
        if(entry){chars-=entry.key.length;cache.delete(id);}
    }
    function enter(current){
        if(route!==current)reset(current);
    }
    function lookup(node,card,current){
        enter(current);
        if(!card.id)return null;
        const key=JSON.stringify(card),entry=cache.get(card.id);
        if(!entry || entry.key!==key)return null;
        cache.delete(card.id);cache.set(card.id,entry);
        const restored=entry.last.deref()!==node;
        entry.last=new WeakRef(node);
        return {result:entry.shown?{hidden:false}:entry.result,restored};
    }
    function remember(node,card,key,result,current){
        if(!card.id || current!==route)return;
        remove(card.id);
        if(result.warning || key.length>maxChars)return;
        while(cache.size>=1024 || chars+key.length>maxChars)remove(cache.keys().next().value);
        cache.set(card.id,{key,result,last:new WeakRef(node),shown:false});
        chars+=key.length;
    }
    function hide(id){
        if(!id || overflow || blocked.has(id))return;
        // The existing display saturates at 300+. Bound even very long sessions.
        if(blocked.size>=4096){overflow=true;return;}
        blocked.add(id);
    }
    function show(key){
        const {id}=JSON.parse(key);
        const entry=cache.get(id);
        if(entry?.key===key)entry.shown=true;
        blocked.delete(id);
    }
    return {lookup,remember,clearCache,enter,reset,hide,show,count:()=>overflow?4096:blocked.size};
}
