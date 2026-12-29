// X calculates vertical positions from each li's measured height. Give each
// member a share of the visual row, leaving all native transforms and IDs alone.
function xColumns(options,toast){
    const reader=xReader(),gap=12,style=document.createElement('style');
    const cell='data-ffx-cell',grid='data-ffx-grid';
    let scope=null,frame=null,closed=false,suspended=false,failed=false;
    let cells=new Set(),watched=new Set(),groups=[],width=0;
    let verifyTimer=null,invalidSince=0,widthChangedAt=0;
    const timeline=xTimelineWidth();
    const resize=new ResizeObserver(schedule);
    document.documentElement.appendChild(style);

    function schedule(){
        if(!closed && !suspended && !failed && frame===null)frame=requestAnimationFrame(render);
    }
    function observe(next){
        for(const el of watched)if(!next.has(el))resize.unobserve(el);
        for(const el of next)if(!watched.has(el))resize.observe(el);
        watched=next;
    }
    function clear(keepList){
        timeline.release();
        clearTimeout(verifyTimer);verifyTimer=null;invalidSince=0;
        if(scope)scope.list.removeAttribute(grid);
        for(const row of cells)row.removeAttribute(cell);
        cells.clear();groups=[];scope=null;
        if(style.textContent)style.textContent='';
        observe(keepList?new Set([keepList]):new Set());
    }
    let retryTimer=null,retried=false,reason='',pendingRetry=null;
    function resumeRetry(){
        if(!pendingRetry||closed||suspended||document.hidden||retryTimer!==null)return;
        retryTimer=setTimeout(()=>{
            retryTimer=null;
            if(closed||suspended||document.hidden||!pendingRetry)return;
            const expected=pendingRetry,current=reader.context();
            pendingRetry=null;
            if(location.href===expected.route && current && current.mode===expected.mode &&
                current.account===expected.account)retry();
            else toast('X columns paused. Retry when the timeline is ready.','Retry',retry);
        },1800);
    }
    function reject(detail){reason=detail;return false;}
    function retry(){
        if(closed||suspended||!failed)return;
        clearTimeout(retryTimer);retryTimer=null;pendingRetry=null;retried=true;
        failed=false;reason='';schedule();
    }
    function pause(){
        const before=scope;
        failed=true;clear();
        // X can replace or resize the initial timeline as media hydrates.
        // Keep the native layout throughout the delay. Never retry in a loop.
        if(!retried && before){
            retried=true;
            pendingRetry={route:location.href,mode:before.mode,account:before.account};
            resumeRetry();
        }else toast('X columns paused. The timeline did not fit.','Retry',retry);
    }
    function compatible(){
        if(!scope)return true;
        const listBox=scope.list.getBoundingClientRect();
        let bottom=-Infinity;
        for(const group of groups){
            const first=group[0].article.getBoundingClientRect();
            if(first.top<bottom-2)return reject('Row overlap '+Math.round(bottom-first.top)+' px');
            let right=listBox.left;
            for(const item of group){
                const box=item===group[0]?first:item.article.getBoundingClientRect();
                if(!box.height)return reject('Empty cell');
                if(Math.abs(box.top-first.top)>2)return reject('Row offset '+Math.round(box.top-first.top)+' px');
                if(box.left<right-2 || box.right>listBox.right+2 || Math.abs(box.width-width)>2)
                    return reject('Column bounds '+Math.round(box.width)+' / '+width+' px');
                const overflow=item.article.scrollWidth-item.article.clientWidth;
                if(overflow>2)return reject('Content overflow '+overflow+' px');
                right=box.right;
                bottom=Math.max(bottom,box.bottom);
            }
        }
        // Detect a frozen virtualizer even if only one partial group is mounted.
        let previous=null;
        for(const row of scope.list.children){
            const box=row.getBoundingClientRect();
            if(!box.height)continue;
            if(previous && (cells.has(row)||cells.has(previous.row))){
                const space=box.top-previous.bottom;
                if(space < -4 || space>24)return reject('Virtual row spacing '+Math.round(space)+' px');
            }
            previous={row,bottom:box.bottom};
        }
        return bottom<=listBox.bottom+3 || reject('List overflow '+Math.round(bottom-listBox.bottom)+' px');
    }
    function verify(){
        verifyTimer=null;
        if(closed||failed||suspended||!scope)return;
        const ctx=reader.context();
        if(!ctx && xSearchActive(scope)){invalidSince=0;return;}
        if(!ctx || ctx.list!==scope.list || ctx.mode!==scope.mode)return schedule();
        if(compatible()){invalidSince=0;return;}
        if(!invalidSince)invalidSince=performance.now();
        // A sidebar transition changes wrapping and native row heights. Give
        // the new width time to settle, but bound continuous oscillation.
        const now=performance.now();
        if(now-Math.max(invalidSince,widthChangedAt)>=340 || now-invalidSince>=1500){pause();return;}
        // X may finish positioning a row after our ResizeObserver runs.
        schedule();
        verifyTimer=setTimeout(verify,100);
    }
    function conversation(row,wrapper){
        if(!row.matches('li[data-index][data-key^="home-conversation"]') || !wrapper ||
            !wrapper.matches('div:only-child:not([role="article"])') || !wrapper.offsetHeight ||
            wrapper.closest('[aria-hidden=true],[hidden],[inert],[aria-busy=true]') ||
            row.querySelector('[data-ff-x],.HiddenTweet,.HiddenAd,[data-promoted="true"],[role=list],[role=region],nav'))return false;
        const posts=wrapper.querySelectorAll('[role="article"][data-href]');
        return posts.length>1 && Array.from(posts).every(post=>
            /^\/\w{1,15}\/status\/[1-9]\d*\/?$/.test(post.dataset.href) &&
            !post.parentElement.closest('[role=article]') && !post.closest('[aria-hidden=true],[hidden],[inert]'));
    }
    function render(){
        frame=null;
        if(closed||suspended||failed)return;
        const ctx=innerWidth>=800 && reader.context();
        if(!ctx && innerWidth>=800 && xSearchActive(scope))return;
        if(!ctx){clear();return;}
        const list=ctx.list;
        if(scope && (scope.list!==list || scope.mode!==ctx.mode || scope.account!==ctx.account))clear();
        if(otherColumns()){clear(list);return;}
        timeline.fit(list);
        const available=list.clientWidth;
        const count=Math.min(options.maxNumOfColumns,Math.floor((available+gap)/(options.minColumnWidth+gap)));
        if(count<2){clear(list);return;}
        // When X drops an offscreen prefix, keep the first remaining group in
        // its old slots. Otherwise each unmount swaps every visible column.
        let leading=0,priorShare=0;
        if(scope && scope.count===count && groups.length){
            const first=list.querySelector(':scope > li[data-index]');
            if(first){
                const offset=first.getBoundingClientRect().top-list.getBoundingClientRect().top;
                for(const group of groups){
                    const item=group.find(entry=>entry.key===first.dataset.key && entry.row===first);
                    if(item && item.column && offset>=item.column*item.share-2){
                        leading=item.column;priorShare=item.share;
                    }
                }
            }
        }
        scope=ctx;scope.count=count;
        const nextWidth=Math.floor((available-(count-1)*gap)/count);
        if(width!==nextWidth)widthChangedAt=performance.now();
        width=nextWidth;
        const next=new Set(),targets=new Set([list]),lines=[];
        let line=[],skipped=0,skippedRows=0,origin=leading;
        function endLine(){
            if(line.length)lines.push(line);
            line=[];skipped=0;skippedRows=0;origin=0;
        }
        for(const row of list.children){
            const article=row.firstElementChild;
            // X mounts a conversation as one virtual item. Measure its wrapper
            // as a unit, without treating the replies as standalone filter hits.
            const thread=conversation(row,article);
            if(thread || (row.matches(reader.selector) && article && article.matches('[role="article"][data-href]') &&
                !article.hasAttribute('data-ff-x') && reader.extract(row,ctx))){
                targets.add(article);next.add(row);
                line.push({row,article,thread,skipped,skippedRows,key:row.dataset.key,column:line.length+origin});
                if(line.length+origin===count)endLine();
            }else{
                const h=row.getBoundingClientRect().height;
                if(h>2)endLine();
                else if(line.length){skipped+=h;skippedRows++;}
                else if(row.hasAttribute('data-index'))origin=0;
            }
        }
        endLine();
        for(const row of cells)if(!next.has(row))row.removeAttribute(cell);
        for(const row of list.querySelectorAll('['+cell+']'))if(!next.has(row))row.removeAttribute(cell);
        cells=next;groups=lines;
        if(!cells.size){clear(list);return;}
        timeline.watch(targets);
        observe(targets);
        // Intrinsic media sizes can exceed a narrow column. Let site styles
        // keep any stricter limits, and leave the original attributes intact.
        const css=[':where(ul[data-ffx-grid] > li[data-ffx-cell] [role="article"]) :where(video,img,canvas){max-width:100%}'];
        const root='ul['+grid+'] > li['+cell;
        let id=0;
        for(const group of groups){
            const height=Math.ceil(Math.max(...group.map(item=>item.article.getBoundingClientRect().height)))+gap;
            const missing=group[0].column;
            const share=Math.max(missing?priorShare:0,Math.ceil(height/(group.length+missing)));
            const firstTop=group[0].row.getBoundingClientRect().top;
            const originY=firstTop-missing*share;
            group.forEach(item=>{
                item.share=share;
                const index=item.column;
                // Native separators and fractional virtual row heights can
                // accumulate. Use settled positions, bounded to the same row.
                const nominal=index*share+item.skipped;
                const actual=(item===group[0]?firstTop:item.row.getBoundingClientRect().top)-originY;
                const shift=Math.abs(actual-nominal)<=24*(index+item.skippedRows)?actual:nominal;
                const tag=String(++id);
                const child=item.thread?'div:only-child:not([role="article"])':'[role="article"][data-href]';
                const rule=root+'="'+tag+'"]:has(> '+child+':not([data-ff-x],.HiddenTweet,.HiddenAd,[hidden],[inert]))';
                css.push(rule+'{box-sizing:border-box!important;overflow:visible!important;width:'+width+'px!important;'+
                    'margin-left:'+index*(width+gap)+'px!important;height:'+share+'px!important;min-height:0!important}',
                    rule+' > '+child+'{position:relative!important;top:'+(-shift)+'px!important;'+
                    'box-sizing:border-box!important;width:100%!important;max-width:none!important}');
            });
        }
        // A recycled row can still match the previous stylesheet. Finish all
        // geometry reads before changing any selector that affects row height.
        id=0;
        for(const row of cells){
            const tag=String(++id);
            if(row.getAttribute(cell)!==tag)row.setAttribute(cell,tag);
        }
        const rules=css.join('\n');
        if(style.textContent!==rules)style.textContent=rules;
        if(!list.hasAttribute(grid))list.setAttribute(grid,'');
        if(verifyTimer===null)verifyTimer=setTimeout(verify,110);
    }
    function visibility(value){
        return (value||'').split(';').filter(s=>/^\s*(?:visibility|display|content-visibility|opacity)\s*:/i.test(s)).join(';');
    }
    const changes=new MutationObserver(batch=>{
        for(const mutation of batch){
            const node=mutation.target.nodeType===1?mutation.target:mutation.target.parentElement;
            if(!node)continue;
            if(mutation.attributeName==='style' && visibility(mutation.oldValue)===visibility(node.getAttribute('style'))){
                if(scope && node.parentElement===scope.list && verifyTimer===null)verifyTimer=setTimeout(verify,110);
                continue;
            }
            if(node.closest('button,[role="button"],[data-engagement-action]') && !node.closest('[role="tab"],[data-testid="SideNav_AccountSwitcher_Button"]'))continue;
            if(scope && !scope.list.contains(node) && !node.contains(scope.list) &&
                !node.closest('main,nav,[role="dialog"],[aria-modal],[data-app-frame-nav]') && mutation.type!=='childList')continue;
            schedule();return;
        }
    });
    changes.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeOldValue:true,
        attributeFilter:['style','role','class','hidden','aria-selected','aria-busy','aria-hidden','aria-modal','open','inert',
            'data-index','data-key','data-href','data-virtualized','data-cpft-timeline','data-pinned-timeline',
            'data-promoted','data-ff-x','href','id','lang','dir','data-slot']});
    function hide(){suspended=true;clearTimeout(retryTimer);retryTimer=null;clear();}
    function show(){suspended=false;resumeRetry();schedule();}
    document.addEventListener('visibilitychange',resumeRetry);
    window.addEventListener('pagehide',hide);
    window.addEventListener('pageshow',show);
    window.addEventListener('resize',schedule);
    document.addEventListener('focusout',schedule,true);
    schedule();
    return {schedule,retry,paused:()=>failed,report:()=>failed?'Columns paused · '+reason:'',
        close(){
        clearTimeout(retryTimer);closed=true;changes.disconnect();
        if(frame!==null)cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange',resumeRetry);
        window.removeEventListener('resize',schedule);
        document.removeEventListener('focusout',schedule,true);
        window.removeEventListener('pagehide',hide);
        window.removeEventListener('pageshow',show);
        clear();resize.disconnect();style.remove();
    }};
}
