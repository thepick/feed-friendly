// Derived from Reddit Multi-Column Robust 2026.11.2.2 (Pedro and thepick, MIT).
// Reddit substitutes one div for *each direct child*, including whole batches.
// Save the last painted geometry, never try to measure disconnected articles.
/** @param {Location|URL} route */
function redditChronology(route){
    const path=route.pathname;
    if(!/^\/(?:(?:news|r\/[\w+.-]+|(?:user|u)\/[\w-]+\/m\/[\w-]+)\/?)?$/i.test(path))return false;
    return !new URLSearchParams(route.search).has('sort');
}

// Two adjacent runs can merge within the existing repack budget.
const redditRunLimit=128;
/** @param {ReturnType<typeof feedViewport>} viewport */
function redditGridMemory(viewport){
    /** @type {WeakMap<HTMLElement,{id:string,parent:HTMLElement,width:number,route:string,y:number,height:number}>} */
    const detached=new WeakMap();
    /** @param {HTMLElement[]} cards @param {Map<HTMLElement,RedditGridSlot>} posts */
    function bulkReturn(cards,posts){
        // A placeholder swap can leave the total node count unchanged.
        let count=0;
        for(const card of cards)if(detached.has(card) && !posts.has(card) && ++count===40)return true;
        return false;
    }
    /** @param {RedditGridSlot} slot @param {number} width @param {string} route */
    function saveHeight(slot,width,route){
        const node=slot.node;
        detached.delete(node);
        if(node.isConnected || node.localName!=='article' || !slot.id || !slot.contentHeight || !width)return;
        const y=parseFloat(node.style.getPropertyValue('--ffr-y'));
        if(Number.isFinite(y))detached.set(node,{id:slot.id,parent:slot.parent,width,route,y,height:slot.contentHeight});
    }
    /** @param {HTMLElement} node @param {number} width @param {string} route @param {number} below */
    function priorHeight(node,width,route,below){
        const old=detached.get(node);
        if(!old)return 0;
        detached.delete(node);
        if(old.width!==width || old.route!==route || old.y<=below || old.parent!==node.parentElement ||
            node.matches('.ffr-card,.ff-filtered,.ffr-checking,[hidden],.virtualized-placeholder,:focus-within') ||
            node.parentElement.closest('article'))return 0;
        return (node.querySelector('shreddit-post')?.id || node.id)===old.id?old.height:0;
    }
    /** @type {WeakMap<Element,{id:string,column:number}>} */
    const columns=new WeakMap();
    /** @type {WeakMap<Element,number[]>} */
    const sizes=new WeakMap();
    /** @type {WeakMap<Element,number[]>} */
    const spaces=new WeakMap();
    // Remember a post's first placement group across Reddit's placeholder swaps.
    /** @type {WeakMap<Element,{id:string,parent:HTMLElement,batch?:{size?:number},time:number,fixed?:number}>} */
    const dates=new WeakMap();
    /** @param {RedditGridSlot[]} slots @param {RedditGridSlot[]} prior @param {number} prefix */
    function feedOrder(slots,prior,prefix){
        // A restored tail can belong near the start of an earlier group.
        for(let i=prefix;prefix && i<slots.length;i++){
            if(dates.has(slots[i].node)){prefix=0;break;}
        }
        /** @param {RedditGridSlot} slot */
        function stamp({node,id,parent}){
            let key=dates.get(node);
            const space=node.classList.contains('virtualized-placeholder');
            if(key && (key.parent!==parent || (!space && key.id!==id))){
                dates.delete(node);key=undefined;
            }
            if(!key && !space && id && node.localName==='article'){
                const post=node.querySelector('shreddit-post');
                const time=Date.parse(post?.getAttribute('created-timestamp')||'');
                if(post?.id===id && Number.isFinite(time) &&
                    !post.matches('[stickied],[pinned],[promoted],[is-promoted],[is-pinned],[is-stickied]')){
                    viewport.dated();
                    key={id,parent,time};
                    dates.set(node,key);
                }
            }
            return key;
        }
        if(prefix && prefix<slots.length){
            const edge=viewport.edge(slots[0].parent.closest('shreddit-feed'));
            prefix=rollTail(slots,prefix,slots.length,redditRunLimit,stamp,
                slot=>slot.node.localName==='article' && (slot.top??0)>edge &&
                    canRepack(slot.node),
                slot=>{slot.column=null;},repackLimit);
        }
        return arrivalOrder(slots,stamp,redditRunLimit,prior,prefix);
    }
    // A page loaded while reading can have no movable predecessor at all.
    // At the top again, join only whole groups sharing one contiguous section.
    /** @param {RedditGridSlot[]} native @param {RedditGridSlot[]} projection
     * @param {number} loose @param {number} end */
    function reconcile(native,projection,loose,end){
        if(end-loose<2)return false;
        const parent=projection[end-1].parent;
        /** @type {Map<{size?:number},number>} */
        const counts=new Map();
        let start=end,incomplete=0,previous=-Infinity,inverted=false;
        for(let i=end-1;i>=0 && end-i<=repackLimit;i--){
            const slot=projection[i],key=dates.get(slot.node);
            if(slot.parent!==parent || slot.node.localName!=='article' || !key?.batch?.size)break;
            const n=(counts.get(key.batch)||0)+1;
            counts.set(key.batch,n);
            if(n===1)incomplete++;
            if(n===key.batch.size)incomplete--;
            if(i>=loose){
                if(key.time<previous)inverted=true;
                previous=key.time;
            }
            // Never split the first group, even at the scan limit or a placeholder.
            if(!incomplete && inverted)start=i;
        }
        if(start===end)return false;
        const members=new Set(projection.slice(start,end));
        const windowSlots=native.slice(start,end);
        if(!windowSlots.every(slot=>members.has(slot)))return false;
        const batch={size:end-start};
        for(let i=start;i<end;i++){
            const key=dates.get(projection[i].node);
            if(!key)continue;
            key.batch=batch;
            key.fixed=i<loose?i-start+1:undefined;
        }
        // Break time ties in native order, as on a later remount.
        const sorted=arrivalOrder(windowSlots,slot=>dates.get(slot.node));
        projection.splice(start,sorted.length,...sorted);
        return true;
    }
    /** @param {Element} source @param {Element} target */
    function transfer(source,target){
        const placeholder=target.classList.contains('virtualized-placeholder');
        if(placeholder || target.localName==='article'){
            const key=dates.get(source);
            if(key)dates.set(target,key);
            else if(placeholder)dates.delete(target);
        }
        if(!placeholder)return;
        spaces.delete(target);
        if(source.classList.contains('ff-filtered')){spaces.set(target,[]);return;}
        const values=sizes.get(source);
        if(values)spaces.set(target,values);
        else if(source.localName==='hr')spaces.set(target,[]);
    }
    /** @param {MutationRecord[]} records @param {HTMLElement} list */
    function changes(records,list){
        // Some replacements arrive as removal + insertion at the same gap.
        /** @type {Map<Node|null,MutationRecord>} */
        const removed=new Map();
        for(const record of records){
            if(record.target!==list || record.type!=='childList')continue;
            const old=record.removedNodes,added=record.addedNodes;
            if(old.length===1 && !added.length){
                removed.set(record.nextSibling,record);continue;
            }
            const prior=removed.get(record.nextSibling);
            removed.delete(record.nextSibling);
            const from=old.length?old:prior?.previousSibling===record.previousSibling?prior?.removedNodes:null;
            if(!from || from.length!==added.length)continue;
            for(let i=0;i<added.length;i++){
                const a=from[i],b=added[i];
                if(a instanceof Element && b instanceof Element)transfer(a,b);
            }
        }
    }
    /** @param {HTMLElement} node @param {string} id @param {number} count */
    function column(node,id,count){
        const saved=columns.get(node);
        return saved && saved.id===id && saved.column<count?saved.column:null;
    }
    /** @param {HTMLElement} node @param {string} id @param {number} col @param {number} height @param {number} count @param {boolean} direct */
    function remember(node,id,col,height,count,direct){
        columns.set(node,{id,column:col});
        if(direct){
            const values=Array(count).fill(0);values[col]=height;sizes.set(node,values);
        }
    }
    /** @param {HTMLElement} node @param {number[]} heights */
    function reserve(node,heights){
        const values=spaces.get(node);
        if(!values)return null;
        const n=heights.length;
        const col=values.length===n && values.filter(v=>v>0).length===1?values.findIndex(v=>v>0):-1;
        const top=col<0?Math.min(...heights):heights[col];
        if(values.length===n){
            for(let i=0;i<n;i++)heights[i]+=values[i];
        }else if(values.length){
            // The batch is still unloaded after a column-count change.
            const estimate=Math.round(values.reduce((a,b)=>a+b,0)/n);
            for(let i=0;i<n;i++)heights[i]+=estimate;
        }
        return {top,column:col};
    }
    return {sizes,changes,column,remember,reserve,saveHeight,priorHeight,bulkReturn,feedOrder,reconcile};
}
/** @param {RedditGridSettings} settings @param {(spaces:number,ms:number,reused:number)=>void} [onPosition] @param {(list:HTMLElement)=>void} [beforeMeasure] */
function redditColumns(settings,onPosition,beforeMeasure) {
    const style = document.createElement('style');
    style.textContent = redditCSS;
    const root = document.documentElement;
    root.append(style);
    /** @type {Map<HTMLElement, RedditGridSlot>} */
    const posts = new Map();
    /** @type {Set<HTMLElement>} */
    const batches = new Set();
    /** @type {HTMLElement | null} */
    let feed = null;
    /** @type {HTMLElement | null} */
    let wrapper = null;
    let columns = 0;
    /** @type {number | null} */
    let frame = null;
    let closed = false;
    const viewport=feedViewport();
    let memory=redditGridMemory(viewport);
    root.style.setProperty('--ffr-max-column-width', settings.maxColumnWidth+'px');
    root.style.setProperty('--ffr-max-cont-width', settings.maxContWidth+'px');
    root.classList.toggle('ffr-auto-hide-r-sidebar',settings.autoHideRSidebar);
    root.classList.toggle('ffr-auto-hide-r-sidebar-feed-pages',settings.autoHideRSidebarFeedPages);
    /** @type {RedditGridSlot[]} */
    let ordered=[];
    // Keep prefix measurements in native order. Only placement uses chronological order.
    let placement=ordered;
    /** @type {HTMLElement | null} */
    let loader=null;
    let resized=false,dirty=true, measuredWidth=0, observedWidth=-1, navWidth='';
    /** @type {number | null} */
    let appendedFrom=null;
    let repackOnReturn=false,deep=false,returned=false,pendingMerge=false;
    function onScroll(){
        if(scrollY>=innerHeight)deep=true;
        if(scrollY>0)returned=pendingMerge=false;
    }
    // Growth while reading can freeze uneven columns. On a return to zero,
    // revisit only the suffix now below the viewport, once per return.
    function onScrollEnd(){
        if((deep || repackOnReturn) && scrollY===0 && feed && !closed && placement!==ordered && redditChronology(location)){
            returned=pendingMerge=true;
            deep=false;
            resized=resized || repackOnReturn;
            repackOnReturn=false;
            queueFrame();
        }
    }
    const cardSelector='article,in-feed-wiki-page-carousel,in-feed-community-recommendations,.virtualized-placeholder';
    /** @param {HTMLElement} node @param {string} key @param {string} value */
    function setStyle(node,key,value){
        if(node.style.getPropertyValue(key)!==value)node.style.setProperty(key,value);
    }
    /** @type {Set<HTMLElement>} */
    const hiddenCards=new Set();
    /** @param {HTMLElement | null} [hidden] */
    function schedule(hidden) {
        // A filter result only removes a known card. Keep the remaining
        // column assignments and sizes unless a structural update also arrived.
        if(hidden && posts.has(hidden))hiddenCards.add(hidden);
        else dirty=true;
        queueFrame();
    }
    function queueFrame() {
        if (closed || frame !== null) return;
        frame = requestAnimationFrame(() => {frame = null; if (!closed) layout();});
    }
    // A display-only change can bring back a feed without any DOM additions.
    const dormant=new ResizeObserver(entries=>{
        if(!closed && !feed && entries.some(e=>e.contentRect.width>0))schedule();
    });
    // Only defer measured posts ahead of the reader. Once near the viewport,
    // keep the real height live so late growth isn't revealed on scroll-back.
    const distance=CSS.supports('content-visibility','auto') &&
        CSS.supports('contain-intrinsic-block-size','auto 1px') ?
        new IntersectionObserver(entries=>{
            if(closed)return;
            for(const entry of entries){
                const node=/** @type {HTMLElement} */ (entry.target);
                const slot=posts.get(node);
                if(!slot)continue;
                if(!entry.isIntersecting && entry.boundingClientRect.top>0 && slot.contentHeight){
                    setStyle(node,'--ffr-reserve',slot.contentHeight+'px');
                }else{
                    node.style.removeProperty('--ffr-reserve');
                    distance?.unobserve(node);
                }
            }
        },{rootMargin:'1200px 0px'}) : null;
    const resize = new ResizeObserver(entries=>{
        if(closed)return;
        let changed=false;
        for (const entry of entries) {
            const node=/** @type {HTMLElement} */ (entry.target);
            if(node===feed){
                // Our own feed height updates don't change column widths.
                if(entry.contentRect.width!==observedWidth){
                    observedWidth=entry.contentRect.width;
                    if(node.clientWidth!==measuredWidth)remeasure();
                }
                continue;
            }
            const slot=posts.get(node);
            if(!slot)continue;
            if(distance && node.localName==='article' && entry.contentRect.height>0){
                if(!slot.contentHeight)distance.observe(node);
                slot.contentHeight=entry.contentRect.height;
            }
            const height=node.offsetHeight;
            if(slot.height===height)continue;
            if(!node.offsetWidth){if(!hiddenCards.has(node))schedule();continue;}
            slot.height=height;
            changed=true;
        }
        // An older card can grow between an append and this frame's first
        // size notification. Only the new cards may need a different column.
        if(changed){
            resized=true;
            if(appendedFrom!==null){
                for(let i=appendedFrom;i<ordered.length;i++)ordered[i].column=null;
            }
            queueFrame();
        }
        appendedFrom=null;
    });
    /** @param {HTMLElement} node */
    function release(node) {
        const slot=posts.get(node);
        if(distance && slot)memory.saveHeight(slot,measuredWidth/columns,location.href);
        memory.sizes.delete(node);
        node.classList.remove('ffr-card','ffr-group-space');
        node.style.removeProperty('--ffr-x');
        node.style.removeProperty('--ffr-y');
        node.style.removeProperty('--ffr-reserve');
        distance?.unobserve(node);
        resize.unobserve(node);
        posts.delete(node);
    }
    /** @param {HTMLElement} node */
    function unbatch(node) {
        memory.sizes.delete(node);
        node.classList.remove('ffr-batch');
        node.style.removeProperty('--ffr-min');
        batches.delete(node);
    }
    function reset() {
        for(const node of posts.keys()) release(node);
        viewport.stop();
        deep=returned=pendingMerge=repackOnReturn=false;
        memory=redditGridMemory(viewport);
        for(const node of batches) unbatch(node);
        navigation.disconnect();
        dormant.disconnect();
        observedWidth=-1;
        if (wrapper) wrapper.classList.remove('ffr-feed-container');
        if (feed) {
            resize.unobserve(feed);
            feed.classList.remove('ffr-list','ffr-has-batch');
            feed.style.removeProperty('--ffr-height');
        }
        root.classList.remove('ffr-feed-page');
        feed=wrapper=loader=null;
        ordered=[];placement=ordered;resized=false;hiddenCards.clear();measuredWidth=columns=0;appendedFrom=null;
    }
    /** @param {HTMLElement} list */
    function findLoader(list) {
        const native=list.querySelector(':scope > faceplate-partial[slot="load-after"]');
        if(native instanceof HTMLElement)return native;
        let node=list.lastElementChild;
        for(let i=0;node && i<5;i++,node=node.previousElementSibling){
            if(node.hasAttribute('method'))return /** @type {HTMLElement} */ (node);
        }
        return null;
    }
    let layoutStart=0,reused=0;
    function layout() {
        reused=0;
        layoutStart=performance.now();
        if(!dirty && feed?.isConnected){
            if(hiddenCards.size){
                for(const node of hiddenCards)if(node.classList.contains('ff-filtered'))release(node);
                hiddenCards.clear();
                const native=placement===ordered;
                ordered=ordered.filter(slot=>posts.has(slot.node));
                placement=native?ordered:placement.filter(slot=>posts.has(slot.node));
            }
            position(columns);
            return;
        }
        hiddenCards.clear();
        dirty=false;
        const onFeed=!!siteFor(location.hostname,location.pathname);
        // Keep the old grid in place until Reddit swaps it out for the post.
        root.classList.toggle('ffr-feed-page',onFeed && !!feed);
        const feeds=onFeed && !/^\/(?:r\/[^/]+\/)?s\//.test(location.pathname)
            ? Array.from(/** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('shreddit-app:not([routename^="profile"]):not([routename="explore-page"]) shreddit-feed')))
            : [];
        // Only the sole, already measured feed can skip the visibility probe.
        // A competing feed still needs the site's actual display order.
        const stable=feed && measuredWidth && feeds.length===1 && feeds[0]===feed &&
            !feed.closest('[hidden]') && feed.closest('.subgrid-container')===wrapper;
        const candidate=!onFeed ? (feed?.isConnected && feed.offsetWidth ? feed : null)
            : stable ? feed : feeds.find(el=>el.offsetWidth>0);
        const container=/** @type {HTMLElement | null} */ (candidate?.closest('.subgrid-container')||null);
        if (candidate!==feed || container!==wrapper) {
            reset();
            if (!candidate) {
                for(const el of feeds)dormant.observe(el);
                return;
            }
            feed=candidate;
            viewport.start();
            deep=scrollY>=innerHeight;
            root.classList.add('ffr-feed-page');
            wrapper=container;
            if (wrapper) {
                wrapper.classList.add('ffr-feed-container');
                for(let el=/** @type {HTMLElement | null} */ (wrapper);el;el=el.parentElement)
                    navigation.observe(el,{attributes:true,attributeFilter:['class','style']});
            }
            feed.classList.add('ffr-list');
            resize.observe(feed);
        }
        if(!feed) return;
        // The maximum width itself depends on the column count. Measure with the cap lifted first.
        let count=columns;
        const widthChanged=!measuredWidth || (!stable && measuredWidth!==feed.clientWidth);
        if(widthChanged){
            if(wrapper)setStyle(root,'--ffr-columns',String(settings.maxNumOfColumns));
            count=Math.max(1,Math.min(settings.maxNumOfColumns,Math.floor(feed.clientWidth/settings.minColumnWidth)));
            if(wrapper)setStyle(root,'--ffr-columns',String(count));
            measuredWidth=feed.clientWidth;
            if(wrapper && count<settings.maxNumOfColumns)navWidth=sidebar();
        }
        setStyle(root,'--ffr-post-width',measuredWidth/count+'px');
        // Reveal, measure and position the ready prefix in one synchronous frame.
        beforeMeasure?.(feed);
        const candidates=Array.from(/** @type {NodeListOf<HTMLElement>} */ (feed.querySelectorAll(cardSelector)));
        // On a jump back to the top, Reddit can remount the entire feed.
        // Reuse measured content sizes below the viewport before the first
        // width probe. Near cards always lay out at their actual size.
        /** @type {Map<HTMLElement,number>} */
        const restoring=new Map();
        if(distance && !widthChanged && count===columns && memory.bulkReturn(candidates,posts) && scrollY<innerHeight){
            const below=innerHeight*2+1200,route=location.href;
            for(const node of candidates){
                if(posts.has(node))continue;
                const height=memory.priorHeight(node,measuredWidth/count,route,below);
                if(!height)continue;
                restoring.set(node,height);
                setStyle(node,'--ffr-reserve',height+'px');
                node.classList.add('ffr-restoring');
            }
        }
        const cards=candidates.filter(node=>node.offsetWidth && getComputedStyle(node).visibility!=='hidden' && !/** @type {HTMLElement} */ (node.parentElement).closest('article'));
        const previousLoader=loader;
        loader=findLoader(feed);
        if (loader && !cards.includes(loader)) cards.push(loader);
        // Keep native placeholders in DOM order. Release detached cards immediately.
        const next=new Set(cards);
        for(const node of restoring.keys())if(!next.has(node)){
            node.classList.remove('ffr-restoring');
            node.style.removeProperty('--ffr-reserve');
        }
        for (const node of posts.keys()) if(!next.has(node))release(node);
        const previous=ordered;
        const prefix=previous.length-(previousLoader && previous.at(-1)?.node===previousLoader ? 1 : 0);
        const cardCount=cards.length-(loader?1:0);
        const sameWidth=!widthChanged && count===columns;
        let append=sameWidth && prefix>0 && cardCount>=prefix;
        /** @type {RedditGridSlot[]} */
        const measure=[];
        ordered=[];
        for (const node of cards) {
            const post=node.querySelector('shreddit-post');
            const id=(post && post.id)||node.id;
            const slot=posts.get(node)||/** @type {RedditGridSlot} */ ({});
            if(slot.contentHeight && (slot.id!==id || widthChanged)){
                distance?.unobserve(node);
                node.style.removeProperty('--ffr-reserve');
                slot.contentHeight=undefined;
                resize.unobserve(node);
                resize.observe(node,{box:'border-box'});
            }
            // Reordering two cards invalidates their slots, not the rest of the feed.
            // Keep reading the loader because its place in the grid can change.
            const retained=sameWidth && previous[ordered.length]===slot && slot.height!==undefined &&
                slot.id===id && slot.parent===node.parentElement && node.classList.contains('ffr-card');
            if(!retained || node===loader)measure.push(slot);
            if(ordered.length<prefix && !retained)append=false;
            if (slot.id!==id || columns!==count) slot.column=columns===count?memory.column(node,id,count):null;
            slot.id=id; slot.node=node; slot.parent=/** @type {HTMLElement} */ (node.parentElement);
            posts.set(node,slot);ordered.push(slot);
            if(!node.classList.contains('ffr-card'))node.classList.add('ffr-card');
            if(restoring.has(node)){
                node.classList.remove('ffr-restoring');
                slot.contentHeight=restoring.get(node);
                distance?.observe(node);
                reused++;
            }
            if(slot.height===undefined)resize.observe(node,{box:'border-box'});
        }
        // ResizeObserver tracks retained cards. Read new or invalidated cards
        // only after all width and visibility writes have landed.
        for(const slot of measure){
            slot.height=slot.node.offsetHeight;
        }
        appendedFrom=append && cardCount>prefix ? prefix : null;
        // Only an ordered projection is a separate array. Keep that projection
        // while a comments page is opening over the outgoing feed.
        const projected=placement!==previous;
        const chronological=onFeed?redditChronology(location):projected;
        placement=!settings.nativeOrder && chronological && count>1
            ?memory.feedOrder(ordered,placement,append && projected?prefix:0):ordered;
        // A prior trip through another route must not merge a new feed.
        if(placement===ordered)deep=returned=pendingMerge=repackOnReturn=false;
        columns=count;
        position(count);
        // A restored page has no usable tops until its first placement.
        if(returned && scrollY===0 && placement!==ordered && measure.some(slot=>slot.node!==loader)){
            pendingMerge=true;
            queueFrame();
        }
    }
    /** @param {number} count */
    function position(count){
        let reserved=0;
        /** @type {number[]} */
        const heights=Array(count).fill(0);
        /** @type {Map<HTMLElement, number[]>} */
        const groups=new Map();
        // A later slot can still be visible in a shorter column. Only repack
        // a contiguous suffix, never individual holes before that last anchor.
        let loose=placement.length;
        const reconcile=pendingMerge && scrollY===0;
        pendingMerge=false;
        const edge=(resized || reconcile) && placement!==ordered && feed && redditChronology(location)
            ? viewport.edge(feed) : Infinity;
        const growth=resized;
        resized=false;
        if(edge!==Infinity){
            if(loader && placement.at(-1)?.node===loader)loose--;
            const end=loose;
            while(loose>0 && loose>placement.length-repackLimit){
                const old=placement[loose-1];
                if(old.top===undefined || old.top<=edge || old.node.localName!=='article' || !canRepack(old.node))break;
                loose--;
            }
            if(reconcile && !memory.reconcile(ordered,placement,loose,end) && !growth)loose=placement.length;
        }
        // Avoid changing nearby cards on short excursions within the first screen.
        const watchGrowth=edge!==Infinity && scrollY>=innerHeight;
        let index=-1,lastTop=0,lastColumn=-1;
        for (const slot of placement) {
            index++;
            const node=slot.node;
            if(node.classList.contains('virtualized-placeholder')){
                const area=memory.reserve(node,heights);
                node.classList.toggle('ffr-group-space',!!area && area.column<0);
                if(area){
                    reserved++;
                    setStyle(node,'--ffr-x',100*Math.max(0,area.column)/count+'%');
                    setStyle(node,'--ffr-y',area.top+'px');
                    continue;
                }
            }
            // Keep Reddit's one-shot load-after target reachable at the true feed bottom.
            if(node===loader && node.matches('faceplate-partial[slot="load-after"]')){
                const bottom=Math.max(...heights);
                setStyle(node,'--ffr-x','0%');
                setStyle(node,'--ffr-y',bottom+'px');
                heights.fill(bottom+slot.height);
                continue;
            }
            if (slot.column==null || node===loader || (index>=loose && Math.min(...heights)>edge))
                slot.column=heights.indexOf(Math.min(...heights));
            const col=slot.column;
            slot.top=heights[col];
            if(watchGrowth && (slot.top<lastTop || (slot.top===lastTop && col<lastColumn)))repackOnReturn=true;
            lastTop=slot.top;lastColumn=col;
            setStyle(node,'--ffr-x',100*col/count+'%');
            setStyle(node,'--ffr-y',heights[col]+'px');
            heights[col]+=slot.height;
            const parent=slot.parent;
            if(node!==loader)memory.remember(node,slot.id,col,slot.height,count,parent===feed);
            if (parent!==feed) {
                if(!groups.has(parent)) groups.set(parent,Array(count).fill(0));
                /** @type {number[]} */ (groups.get(parent))[col]+=slot.height;
            }
        }
        for (const node of batches) if(!groups.has(node)) unbatch(node);
        for (const [node,values] of groups) {
            if(node.parentElement===feed)memory.sizes.set(node,values);
            if(!batches.has(node)){batches.add(node);node.classList.add('ffr-batch');}
            setStyle(node,'--ffr-min',Math.max(...values)+'px');
        }
        /** @type {HTMLElement} */ (feed).classList.toggle('ffr-has-batch',groups.size>0);
        setStyle(/** @type {HTMLElement} */ (feed),'--ffr-height',Math.max(...heights)+'px');
        onPosition?.(reserved,Math.round(performance.now()-layoutStart),reused);
    }
    // Structural changes need a fresh ordered list. ResizeObserver handles
    // late media and text reflow without another feed-wide geometry scan.
    /** @param {MutationRecord} record */
    function affectsGrid(record){
        const node=/** @type {HTMLElement} */ (record.target);
        if(!feed || !feed.isConnected || record.attributeName==='routename')return true;
        if(!feed.contains(node)){
            if(record.type==='attributes')return record.attributeName==='hidden' && node.contains(feed);
            for(const el of /** @type {NodeListOf<HTMLElement>} */ (record.addedNodes))
                if(el.nodeType===1 && (el.matches('shreddit-feed') || el.querySelector('shreddit-feed')))return true;
            return false;
        }
        if(record.type==='attributes')
            return record.attributeName==='hidden' || node.matches('article,shreddit-post') || node.parentElement===feed;
        if(node===feed){
            // Only skip inert feed bookkeeping. A trailing metadata element
            // can move the loader into or out of the last five children.
            let metadata=false;
            for(const list of [record.addedNodes,record.removedNodes]){
                for(const child of list){
                    if(child.nodeType===8 || (child.nodeType===3 && !child.textContent?.trim()))continue;
                    if(!(child instanceof Element) || child.localName!=='feed-serving-event' ||
                       child.hasAttribute('method') || child.matches(structure) || child.querySelector(structure))return true;
                    metadata=true;
                }
            }
            return metadata && findLoader(feed)!==loader;
        }
        if(batches.has(node))return true;
        for(const list of [/** @type {NodeListOf<HTMLElement>} */ (record.addedNodes),/** @type {NodeListOf<HTMLElement>} */ (record.removedNodes)])
            for(const el of list)
                if(el.nodeType===1 && (el.matches(structure) || el.querySelector(structure)))return true;
        return false;
    }
    const structure=cardSelector+',shreddit-post';
    const observer=new MutationObserver(records=>{
        if(feed)memory.changes(records,feed);
        if(!dirty && records.some(affectsGrid))schedule();
    });
    observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['routename','hidden','method','id','slot']});
    function remeasure(){measuredWidth=0;schedule();}
    // A collapsed sidebar can leave a narrow wrapper at its old maximum.
    const sidebar=()=>getComputedStyle(/** @type {HTMLElement} */ (wrapper)).getPropertyValue('--flex-nav-width');
    const navigation=new MutationObserver(()=>{
        if(wrapper && columns<settings.maxNumOfColumns && sidebar()!==navWidth)remeasure();
    });
    window.addEventListener('resize',remeasure);
    window.addEventListener('scroll',onScroll,{passive:true});
    window.addEventListener('scrollend',onScrollEnd);
    schedule();
    return {schedule,close(){
        closed=true;observer.disconnect();resize.disconnect();distance?.disconnect();window.removeEventListener('resize',remeasure);
        window.removeEventListener('scroll',onScroll);
        window.removeEventListener('scrollend',onScrollEnd);
        if(frame!==null)cancelAnimationFrame(frame);
        reset();
        for(const name of ['columns','post-width','max-cont-width','max-column-width']) root.style.removeProperty('--ffr-'+name);
        root.classList.remove('ffr-auto-hide-r-sidebar','ffr-auto-hide-r-sidebar-feed-pages');
        style.remove();
    }};
}
