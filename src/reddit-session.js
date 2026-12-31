// Virtualized feeds can discard every visible row without changing feeds.
function hiddenPostCount(){
    const ids=new Set();
    let overflow=false;
    function hide(id){
        if(!id || overflow || ids.has(id))return;
        // The existing display saturates at 300+. Bound even very long sessions.
        if(ids.size>=4096){overflow=true;return;}
        ids.add(id);
    }
    return {hide,show:id=>ids.delete(id),count:()=>overflow?4096:ids.size,
        reset(){ids.clear();overflow=false;}};
}

// One modern Reddit feed, in memory. No DOM references survive removal.
function redditSession(){
    const blocked=hiddenPostCount(), cache=new Map();
    let route='',chars=0;
    const maxChars=4*1024*1024;
    function clearCache(){cache.clear();chars=0;}
    function reset(next=''){
        route=next;clearCache();blocked.reset();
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
    function show(key){
        const {id}=JSON.parse(key);
        const entry=cache.get(id);
        if(entry?.key===key)entry.shown=true;
        blocked.show(id);
    }
    return {lookup,remember,clearCache,enter,reset,hide:blocked.hide,show,count:blocked.count};
}
