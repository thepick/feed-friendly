// Project newly available cards into visual positions without moving site nodes.
// Keep the group on the same identity record as the date, including on remount.
// A group owns only its own indices, so revealing a hidden card cannot split it.
/**
 * @template T
 * @param {T[]} items
 * @param {(item:T,index:number)=>FeedStamp|undefined} stamp
 * @param {number} [limit]
 * @param {T[]} [prior]
 * @param {number} [prefix]
 */
function arrivalOrder(items,stamp,limit=30,prior=[],prefix=0){
    const result=prior.slice(0,prefix);
    /** @type {Map<object,{index:number,key:FeedStamp}[]>} */
    const groups=new Map();
    let fresh=0,batch={size:0},parent;
    for(let i=prefix;i<items.length;i++){
        result.push(items[i]);
        const key=stamp(items[i],i);
        if(!key){fresh=0;continue;}
        if(key.batch)fresh=0;
        else{
            if(!fresh || fresh>=limit || parent!==key.parent){
                batch={size:0};parent=key.parent;fresh=0;
            }
            key.batch=batch;batch.size++;
            fresh++;
        }
        let group=groups.get(key.batch);
        if(!group){group=[];groups.set(key.batch,group);}
        group.push({index:i,key});
    }
    for(const group of groups.values()){
        // Already chronological feeds are common. Ties retain the site's order.
        if(!group.some((v,i)=>i>0 && compareFeed(v.key,group[i-1].key)<0))continue;
        const sorted=group.slice().sort((a,b)=>compareFeed(a.key,b.key));
        for(let i=0;i<group.length;i++)result[group[i].index]=items[sorted[i].index];
    }
    return result;
}

// Height changes can affect later groups even when no new posts arrive.
// Bound the work on long feeds independently of the smaller date window.
const repackLimit=256;

// A return to the top is still a reading position. Stop watching as soon
// as the reader leaves the top, even if no layout ran during the scroll.
function feedViewport(){
    let reading=false,until=0;
    function stop(){window.removeEventListener('scroll',onScroll);}
    function onScroll(){
        if(scrollY>0){reading=true;stop();}
    }
    function start(){
        until=0;
        reading=scrollY>0;
        if(!reading)window.addEventListener('scroll',onScroll,{passive:true});
    }
    // Allow a short burst of initial paints, never an unlimited reshuffle at zero.
    function dated(){
        if(!until)until=performance.now()+1000;
    }
    /** @param {Element|null} feed */
    function edge(feed){
        if(!reading && (scrollY>0 || (until && performance.now()>=until))){
            reading=true;stop();
        }
        return reading?innerHeight-(feed?.getBoundingClientRect().top??0):-Infinity;
    }
    return {start,stop,dated,edge};
}

// Extend only complete runs at the native tail. Stamps survive remounts, so a
// frozen visual prefix must sort before the moving window on every later pass.
/**
 * @typedef {{time:number|bigint,parent?:Element,batch?:{size?:number},fixed?:number}} FeedStamp
 */
/**
 * @template T
 * @param {T[]} items
 * @param {number} start
 * @param {number} end
 * @param {number} limit
 * @param {(item:T)=>FeedStamp|undefined} stamp
 * @param {(item:T)=>boolean} movable
 * @param {(item:T)=>void} release
 * @param {number} [lookback]
 */
function rollTail(items,start,end,limit,stamp,movable,release,lookback=limit){
    if(!start || end<=start)return start;
    const added=[];
    for(let i=start;i<end && added.length<limit;i++){
        const key=stamp(items[i]);
        if(!key || key.batch || (added.length && key.parent!==added[0].parent))break;
        added.push(key);
    }
    if(!added.length)return start;
    let from=start;
    let newest=added[0].time;
    for(const key of added)if(key.time>newest)newest=key.time;
    const groups=[];
    while(from>0){
        const batch=stamp(items[from-1])?.batch;
        if(!batch?.size || batch.size>from || start-from+batch.size>limit*2-added.length)break;
        const group=[];
        for(let j=from-batch.size;j<from;j++){
            const key=stamp(items[j]);
            if(!key || key.batch!==batch || key.parent!==added[0].parent)break;
            group.push({item:items[j],key});
        }
        if(group.length!==batch.size)break;
        // Keep naturally ordered pages separate. Otherwise an old append
        // consumes the lookahead before a newer burst actually arrives.
        if(!group.some(entry=>entry.key.time<newest))break;
        group.sort((a,b)=>compareFeed(a.key,b.key));
        let cut=group.length;
        while(cut && !group[cut-1].key.fixed && movable(group[cut-1].item))cut--;
        if(cut===group.length || group[group.length-1].key.time>=newest)break;
        for(const entry of group)if(entry.key.time>newest)newest=entry.key.time;
        groups.unshift({group,cut});
        from-=batch.size;
        // A burst can straddle several small prior batches. Reddit may
        // use the remaining budget, but never split an existing group.
        if(cut || start-from>=lookback)break;
    }
    if(from===start)return start;
    const batch={size:start-from+added.length};
    let fixed=0;
    for(const {group,cut} of groups){
        for(const [i,{item,key}] of group.entries()){
            key.batch=batch;
            key.fixed=i<cut?++fixed:undefined;
            if(i>=cut)release(item);
        }
    }
    for(const key of added)key.batch=batch;
    return from;
}
/** @param {FeedStamp} a @param {FeedStamp} b */
function compareFeed(a,b){
    if(a.fixed!==b.fixed)return (a.fixed??Infinity)-(b.fixed??Infinity);
    return a.time>b.time?-1:a.time<b.time?1:0;
}

/** @param {HTMLElement} node */
function canRepack(node){
    if(node.matches(':focus-within'))return false;
    for(const media of node.querySelectorAll('video,audio')){
        if(!/** @type {HTMLMediaElement} */ (media).paused)return false;
    }
    return true;
}
