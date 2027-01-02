// X owns list heights and absolute row transforms. Compact only the inner post.
function watchX(reader,owned,engine,onGap,onDecision,onResult,badge) {
    const records=new Map(),recent=new Map(),blocked=hiddenPostCount();
    let timeline='';
    let scope=null,frame=null,closed=false,active=0,warnings=0;
    const style=document.createElement('style');
    style.textContent='[role="article"][data-ff-x="collapsed"]{box-sizing:border-box!important;height:1px!important;min-height:0!important;max-height:1px!important;padding-block:0!important;border-block-width:0!important;overflow:hidden!important;clip-path:inset(50%)!important;pointer-events:none!important}';
    document.documentElement.appendChild(style);

    function same(a,b) {
        return a && b && a.mode===b.mode && a.list===b.list && a.account===b.account && a.separate===b.separate;
    }
    function unmark(el) {
        if(el.getAttribute('data-ff-x')==='collapsed')el.removeAttribute('data-ff-x');
        if(el.getAttribute('inert')==='ff-x')el.removeAttribute('inert');
    }
    function clearCopies() {
        // A cloned node inherits attributes, but never the original row's decision.
        for(const el of document.querySelectorAll('[data-ff-x="collapsed"][inert="ff-x"]')){
            if(!owned.has(el))unmark(el);
        }
    }
    function release(record) {
        clearTimeout(record.timer);
        const el=record.article;
        if(owned.delete(el))unmark(el);
        records.delete(record.row);
        if(record.match)onDecision(record.row,{hidden:false});
    }
    function clear() {
        records.forEach(release);
        recent.clear();
        scope=null;
    }
    function current(record) {
        if(closed || records.get(record.row)!==record)return false;
        const ctx=reader.context();
        if(!same(scope,ctx) || record.article.parentElement!==record.row)return false;
        return JSON.stringify(reader.extract(record.row,ctx))===record.fingerprint;
    }
    function gap(row,next) {
        return next.getBoundingClientRect().top-row.getBoundingClientRect().bottom;
    }
    function compact(record) {
        const el=record.article,row=record.row;
        if(el.contains(document.activeElement)){record.focused=true;return;}
        if(el.hasAttribute('inert') || el.hasAttribute('data-ff-x'))return;
        const next=row.nextElementSibling;
        const neighbor=next && next.hasAttribute('data-index') && next.getBoundingClientRect().height ? next : null;
        const before=neighbor?gap(row,neighbor):0;
        owned.add(el);
        el.setAttribute('data-ff-x','collapsed');
        el.setAttribute('inert','ff-x');
        blocked.hide(record.post.statusId);
        onDecision(row,record.match,record.post);
        // Allow native measurement to settle. Do not leave an inert post or a hole on an incompatible layout.
        record.timer=setTimeout(()=>{
            if(!current(record)){record.dirty=true;return schedule();}
            const stale=neighbor && row.nextElementSibling===neighbor && neighbor.getBoundingClientRect().height &&
                gap(row,neighbor)>Math.max(24,before+24);
            if(el.getBoundingClientRect().height>2 || stale)onGap();
        },450);
    }
    function hide(record,post,result) {
        // X recreates posts on reverse scroll. Reuse a completed match only
        // for identical evidence within this list, account and rule set.
        recent.delete(post.rowKey);
        recent.set(post.rowKey,{fingerprint:record.fingerprint,result});
        if(recent.size>128)recent.delete(recent.keys().next().value);
        record.match=result;record.post=post;record.started=true;
        compact(record);
    }
    function decide(record,post) {
        active++;
        record.started=true;
        function done() {
            active--;
            if(!closed && active===0)schedule();
        }
        Promise.resolve().then(()=>engine.decide(post)).then(result=>{
            // A Search overlay can interrupt a pending decision without
            // replacing its row. Recheck it on the next valid Home scan.
            if(!current(record)){record.started=false;return;}
            onResult?.(result,post);
            if(result.warning){warnings++;onDecision(record.row,result,post);}
            if(result.hidden)hide(record,post,result);
        }).catch(()=>{warnings++;}).then(done);
    }
    function scan() {
        frame=null;
        if(closed)return;
        clearCopies();
        const ctx=reader.context();
        if(!ctx && (xSearchActive(scope) || reader.hold(scope)))return;
        if(!same(ctx,scope))clear();
        // A modal or a list replacement can temporarily remove the context.
        // Count by timeline and account, independent of mounted rows.
        let key=timeline;
        if(ctx)key=JSON.stringify([ctx.mode,ctx.account]);
        else if(timeline){
            const tabs=Array.from(document.querySelectorAll('main [role=tab][aria-selected=true]')).filter(t=>t.offsetWidth);
            if(tabs.length===1 && tabs[0].dataset.pinnedTimeline!=='following' &&
                tabs[0].id!=='cpftSeparatedTweetsTab')key='';
        }
        if(key!==timeline){
            timeline=key;blocked.reset();badge();
        }
        if(!ctx)return;
        scope=ctx;
        const live=new Set();
        for(const row of ctx.list.children){
            if(!row.matches(reader.selector))continue;
            let record=records.get(row);
            // X translates the whole mounted window as the user scrolls.
            // Unchanged posts already have a decision or a pending check.
            // Pending checks still verify their full evidence in current().
            if(record?.started && !record.dirty && !record.focused && record.article.parentElement===row){
                live.add(row);continue;
            }
            let post;
            try{post=reader.extract(row,ctx);}catch(e){warnings++;}
            if(!post)continue;
            const article=Array.from(row.children).find(n=>n.matches('[role="article"][data-href]'));
            const fingerprint=JSON.stringify(post);
            if(record)record.dirty=false;
            if(record && (record.fingerprint!==fingerprint || record.article!==article ||
                (owned.has(article) && (article.getAttribute('data-ff-x')!=='collapsed'||article.getAttribute('inert')!=='ff-x')))){
                release(record);record=null;
            }
            live.add(row);
            if(!record){
                record={row,article,fingerprint,started:false};
                records.set(row,record);
            }
            if(record.focused && !article.contains(document.activeElement)){
                record.focused=false;
                compact(record);
            }
            if(!record.started){
                const match=recent.get(post.rowKey);
                if(match?.fingerprint===fingerprint)hide(record,post,match.result);
                else if(active<16)decide(record,post);
            }
        }
        records.forEach(record=>{if(!live.has(record.row))release(record);});
    }
    function schedule() {
        if(!closed && frame===null)frame=requestAnimationFrame(scan);
    }
    function visibilityStyle(value) {
        return (value||'').split(';').filter(part=>/^\s*(?:opacity|visibility|display|content-visibility|height|width)\s*:/i.test(part)).join(';');
    }
    function refresh(){
        for(const record of records.values())record.dirty=true;
        schedule();
    }
    const changes=new MutationObserver(batch=>{
        // Process the entire batch before a synchronous remount scan.
        // A recycled node can change evidence without changing its key.
        let changed=false;
        for(const change of batch){
            const node=change.target.nodeType===1?change.target:change.target.parentElement;
            if(!node)continue;
            if(change.attributeName==='style' && node.matches('li[data-index],ul[data-virtualized]') &&
                visibilityStyle(change.oldValue)===visibilityStyle(node.getAttribute('style')))continue;
            // Reattaching the same list after an edit while detached
            // produces no evidence mutations on the document observer.
            if(scope && change.type==='childList' && node.contains(scope.list) && node!==scope.list &&
                Array.from(change.addedNodes).some(added=>added.contains(scope.list))){
                refresh();
            }else if(scope && change.target===scope.list && change.type==='childList'){
                for(const child of change.addedNodes){
                    const record=records.get(child);
                    if(record)record.dirty=true;
                }
            }else if(scope && scope.list.contains(node) && node!==scope.list){
                let row=node;
                while(row.parentElement!==scope.list)row=row.parentElement;
                const record=records.get(row);
                if(record)record.dirty=true;
            }else if(scope && node.contains(scope.list) && change.type==='attributes'){
                refresh();
            }else if(scope && !node.contains(scope.list) && !node.closest('main,nav,[data-app-frame-nav],[aria-modal],[role="dialog"],[role="alertdialog"]') &&
                change.type!=='childList' && change.attributeName!=='role' && !node.closest('[data-testid="SideNav_AccountSwitcher_Button"]'))continue;
            changed=true;
        }
        if(!changed)return;
        // A remount inside X's animation frame cannot wait another frame.
        // A key only triggers the scan. The full post must still match.
        if(scope && recent.size && batch.some(m=>m.target===scope.list &&
            m.type==='childList' && Array.from(m.addedNodes).some(n=>recent.has(n.dataset?.key)))){
            if(frame!==null)cancelAnimationFrame(frame);
            scan();return;
        }
        schedule();
    });
    window.addEventListener('resize',refresh);
    document.addEventListener('focusout',schedule,true);
    changes.observe(document.body,{subtree:true,childList:true,attributes:true,attributeOldValue:true,characterData:true,
        attributeFilter:['aria-selected','aria-hidden','aria-busy','aria-modal','role','class','hidden','style','inert','open',
            'data-href','data-key','data-index','data-virtualized','data-cpft-timeline','data-pinned-timeline','data-slot',
            'data-promoted','data-post-avatar','href','lang','dir','alt','src','data-ff-x','id','aria-label','data-testid']});
    scan();
    function showOnce(row,fingerprint){
        const record=records.get(row);
        if(!record || record.fingerprint!==fingerprint || !current(record) || !owned.has(record.article))return false;
        clearTimeout(record.timer);
        owned.delete(record.article);unmark(record.article);
        recent.delete(record.post.rowKey);
        const id=record.post.statusId;
        if(!Array.from(records.values()).some(other=>owned.has(other.article) && other.post.statusId===id))
            blocked.show(id);
        record.match=null;record.post=null;
        return true;
    }
    return {schedule:refresh,showOnce,count:blocked.count,stats:()=>({hidden:owned.size,warnings}),close(){
        closed=true;changes.disconnect();
        window.removeEventListener('resize',refresh);
        if(frame!==null)cancelAnimationFrame(frame);
        document.removeEventListener('focusout',schedule,true);
        clear();clearCopies();engine.close();style.remove();
    }};
}
