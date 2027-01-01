function siteFor(hostname,path) {
    const site=siteHost(hostname);
    if(site==='reddit' && /^\/(?:(?:r|user|u)\/[^/]+\/)?comments\/[a-z0-9]+(?:\/|$)/i.test(path))return null;
    if(site==='bluesky' && path.startsWith('/notifications'))return null;
    if(site==='inoreader' && /^\/(?:preferences|settings|account|login|signup|article)(?:\/|$)/i.test(path))return null;
    if(site==='x' && !/^\/home\/?$/.test(path))return null;
    return site;
}

// The caller owns route/account detection and calls refresh on a context change.
// Read the context again before painting, even if navigation events arrive late.
function attachFeed(root, site, config, context, onDecision, onLayout, session, debug, columnsActive) {
    const reader = sites[site].reader();
    let engine = createEngine(site, config);
    const marks = new WeakMap(), cls = 'ff-filtered';
    const style = document.createElement('style');
    style.textContent = '.' + cls + '{display:none!important}';
    if(site==='inoreader')style.textContent+='#reader_pane .article-container:has(> .ar.ff-filtered:only-child){display:none!important}';
    document.documentElement.appendChild(style);
    let frame = null, closed = false, running = null;
    const waiting = new Set();
    // Remember only detached, previously hidden cards. Same ID and same feed
    // are required to avoid briefly revealing them ahead of the filter queue.
    let returning=new WeakMap();
    const arrivals=session && columnsActive?redditArrivals(onLayout,debug):null;
    function readCard(node){
        if(!arrivals || !debug?.readTime)return reader.read(node);
        const start=performance.now();
        try{return reader.read(node);}
        finally{debug.readTime(performance.now()-start);}
    }
    const candidates=site==='inoreader'?reader.selector+',.'+cls:reader.selector;
    function visibleState(node, hidden) {
        if (node.classList.contains(cls) === hidden) return;
        node.classList.toggle(cls, hidden);
        // A staged card has no grid slot yet. Its release schedules placement.
        if(arrivals?.has(node))return;
        // Reddit's grid already coalesces notifications into the next frame.
        if (site==='reddit' && onLayout) { onLayout(hidden ? node : null); return; }
        if (frame === null && onLayout) {
            frame = requestAnimationFrame(() => { frame = null; onLayout(); });
        }
    }
    function report(node, result, card, hit) {
        if(result.hidden && reader.remember)reader.remember(node,card);
        visibleState(node, result.hidden);
        arrivals?.finish(node);
        if (onDecision) onDecision(node, result, card, hit);
    }
    function leaveRoute(node) {
        arrivals?.finish(node);
        if (node.classList.contains(cls) && !reader.outgoing?.(node)) visibleState(node,false);
    }
    function check(node,onCached) {
        if (closed || !node || !root.contains(node)) return Promise.resolve();
        if (reader.card(node) !== node) { arrivals?.finish(node);visibleState(node,false); return Promise.resolve(); }
        const token = {}, revision = engine, route = context();
        marks.set(node, token);
        if (!route) { leaveRoute(node); return Promise.resolve(); }
        let card;
        try { card = readCard(node); }
        catch (e) { report(node,{hidden:false,warning:'Unreadable card'}); return Promise.resolve(); }
        const hit=session?.lookup(node,card,route);
        if(hit){
            onCached?.();
            report(node,hit.result,card,hit);
            return Promise.resolve();
        }
        return Promise.resolve().then(() => revision.decide(card)).then(result => {
            if (closed || engine !== revision || marks.get(node) !== token || !root.contains(node)) return;
            const current=context();
            if (!current) { leaveRoute(node); return; }
            if (route !== current || reader.card(node) !== node) { arrivals?.finish(node);visibleState(node,false); return; }
            const key=JSON.stringify(card);
            if (JSON.stringify(readCard(node)) !== key) { waiting.add(node); return; }
            session?.remember(node,card,key,result,route);
            report(node, result, card);
        }).catch(() => {
            if (!closed && marks.get(node) === token && engine === revision) {
                if (!context()) { leaveRoute(node); return; }
                report(node,{hidden:false,warning:'Decision unavailable'});
            }
        });
    }
    function retire(node) {
        if(session)debug?.retired();
        if(session && !root.contains(node) && node.classList.contains(cls))
            returning.set(node,context());
        marks.delete(node);waiting.delete(node);
        report(node,{hidden:false});
    }
    function enqueue(card,set){
        if(session && returning.has(card)){
            const prior=returning.get(card);
            returning.delete(card);
            if(prior && prior===context() && root.contains(card) && reader.outgoing?.(card)){
                visibleState(card,true);
                debug?.returning?.();
            }
        }
        // Always check the current evidence, even on the same DOM node.
        if(arrivals && columnsActive() && context())arrivals.stage(card);
        set.add(card);
    }
    function collect(node, set, descendants) {
        if (node.classList && node.classList.contains(cls) && reader.card(node) !== node) {
            retire(node);
        }
        const parent = reader.card(node);
        if (parent) {
            enqueue(parent,set);
            // Reddit maps all nested matches to the same outer article.
            if(site==='reddit')return;
        }
        if (descendants && node.querySelectorAll) {
            // Inoreader can move a hidden item into its full reader. Find
            // stale marks and current cards in one traversal of the subtree.
            for (const el of node.querySelectorAll(candidates)) {
                const card = reader.card(el);
                if(site==='inoreader' && el.classList.contains(cls) && card!==el)retire(el);
                if (card) enqueue(card,set);
            }
        }
    }
    // Allow queued Reddit cards to use free slots while earlier checks are in
    // flight. Only the placement queue needs to wait for the oldest decision.
    let wake;
    async function drainGrid(){
        const busy=new Set();
        function finished(node){busy.delete(node);wake?.();}
        let start=performance.now(),revisits=0;
        try{
            while(!closed && (waiting.size || busy.size)){
                let yielded=false;
                for(const node of arrivals.prioritize(waiting)){
                    if(busy.size===32)break;
                    if(busy.has(node))continue;
                    waiting.delete(node);
                    busy.add(node);
                    // A new DOM node can represent an already checked post.
                    let fresh=arrivals.has(node);
                    check(node,()=>{fresh=false;}).then(()=>finished(node),()=>finished(node));
                    if(!fresh)revisits++;
                    if(waiting.size && (revisits>=8 || performance.now()-start>=(fresh?14:8))){
                        // Boost only new arrivals. A long chain of boosted cache
                        // checks can starve ordinary tasks on the way back up.
                        if(!revisits && globalThis.scheduler?.yield)await globalThis.scheduler.yield();
                        else await new Promise(resolve=>setTimeout(resolve,0));
                        start=performance.now();revisits=0;
                        yielded=true;
                        break;
                    }
                }
                if(!yielded && busy.size){
                    // A completion or a new mutation can make work available.
                    await new Promise(resolve=>{wake=resolve;});
                    wake=null;
                }
            }
        }finally{wake=null;running=null;}
    }
    // Bound simultaneous reads and worker messages. Repeated mutations share one pending slot.
    function drain() {
        if (running) {wake?.();return running;}
        if(arrivals && columnsActive()){
            running=Promise.resolve().then(drainGrid);
            return running;
        }
        async function next() {
            const batch = [];
            let start=site==='reddit'?performance.now():0;
            for (const node of waiting) {
                waiting.delete(node);
                batch.push(check(node));
                if (batch.length === 32) break;
                // Inoreader's literal matches run in microtasks after the reads.
                // Limit each burst without waiting for the regex workers to finish.
                if(waiting.size && ((site==='inoreader' && batch.length%4===0) ||
                    (site==='reddit' && performance.now()-start>=8))){
                    await new Promise(resolve=>setTimeout(resolve,0));
                    if(closed)break;
                    start=performance.now();
                }
            }
            return Promise.all(batch).then(() => {
                if (!closed && waiting.size) return new Promise(resolve => setTimeout(resolve,0)).then(next);
                running = null;
            }, error => { running = null; throw error; });
        }
        running = next();
        return running;
    }
    function refresh() {
        if (closed) return Promise.resolve();
        arrivals?.clear();
        if (!context()) {
            waiting.clear();
            for (const node of root.querySelectorAll('.' + cls)) leaveRoute(node);
            return Promise.resolve();
        }
        collect(root,waiting,true);
        return drain();
    }
    function relevantClasses(value){
        return (value||'').split(/\s+/).filter(c=>/^(ar|article_(?:reader|full_contents|author_name|.*(?:title|content|author|feed_name|picture|title_link|summary))|snippet)$/.test(c)).sort().join(' ');
    }
    const observer = new MutationObserver(records => {
        if(arrivals && records.some(record=>record.removedNodes.length))arrivals.prune();
        for (const record of records) {
            if(site==='inoreader' && record.attributeName==='class'){
                // Ignore our own class change and unrelated animation/read-state changes.
                if(relevantClasses(record.oldValue)===relevantClasses(record.target.getAttribute("class")))continue;
            }
            // A changing item ID still needs checking, but only pane/dialog
            // boundaries can change whether its descendants belong to the feed.
            const boundary=site==='inoreader' && (record.attributeName==='class' ||
                (record.attributeName==='id' && [record.oldValue,record.target.id].some(id=>id==='reader_pane'||id==='article_dialog')) ||
                (record.attributeName==='role' && (record.oldValue==='dialog'||record.target.getAttribute('role')==='dialog')));
            collect(record.target,waiting,boundary);
            for (const child of record.addedNodes) collect(child,waiting,true);
            for (const removed of record.removedNodes) {
                if (!removed.classList || root.contains(removed)) continue;
                if (removed.classList.contains(cls)) retire(removed);
                for (const hidden of removed.querySelectorAll('.' + cls)) retire(hidden);
            }
        }
        if (waiting.size) drain();
    });
    function imageChanged(event) {
        if (event.target.tagName !== 'IMG') return;
        collect(event.target,waiting,false);
        if (waiting.size) drain();
    }
    // Inoreader reads image alt text only. Its byline can appear via rel="author".
    if(site!=='inoreader'){
        root.addEventListener('load',imageChanged,true);
        root.addEventListener('error',imageChanged,true);
    }
    observer.observe(root,{attributeOldValue:site==='inoreader',subtree:true, childList:true, characterData:true, attributes:true,
        attributeFilter:['href','title','post-title','content-href','alt','aria-label','data-testid',
            'aria-hidden','role','permalink','slot','name','subreddit-type','data-subreddit-type',
            'data-aid','data-author','author','data-subreddit','data-subreddit-prefixed','subreddit-name','subreddit-prefixed-name','data-fullname','id'].concat(site==='inoreader'?['class','rel']:['src','srcset'])});
    return {
        refresh,
        clearArrivals(){arrivals?.clear();},
        beforeMeasure(list){arrivals?.beforeMeasure(list);},
        regexStats() { return engine.regexStats(); },
        stillHidden(node, fingerprint) {
            try {
                return !closed && root.contains(node) && node.classList.contains(cls) &&
                    reader.card(node)===node && JSON.stringify(reader.read(node))===fingerprint;
            } catch(e) {return false;}
        },
        replace(next) {
            if (closed) throw Error('Feed is closed');
            const replacement = createEngine(site,next);
            returning=new WeakMap();
            engine.close();
            engine = replacement;
            return refresh();
        },
        retry() { returning=new WeakMap();session?.clearCache();engine.retry(); return refresh(); },
        close() {
            closed = true;
            wake?.();
            arrivals?.clear();
            waiting.clear();
            root.removeEventListener('load',imageChanged,true);
            root.removeEventListener('error',imageChanged,true);
            observer.disconnect();
            engine.close();
            for (const node of root.querySelectorAll('.' + cls)) visibleState(node, false);
            style.remove();
            if (frame !== null) cancelAnimationFrame(frame);
            if (onLayout) onLayout();
        }
    };
}
