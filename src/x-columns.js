// Local X masonry trial. Position existing articles, leaving X in charge
// of the native list, post lifetime, controls, transforms and scrolling.
function xColumns(options,toast,recording=()=>false){
    const reader=xReader(),gap=12;
    const cell='data-ffx-cell',grid='data-ffx-grid';
    let scope=null,frame=null,closed=false,suspended=false,failed=false,held=false;
    let cells=new Set(),watched=new Set(),groups=[],width=0;
    // Cache only geometry and date keys across virtual window changes.
    const slots=new Map(),base=document.createElement('style');
    document.documentElement.appendChild(base);
    let sampleFrame=null,reserveTimer=null,previous=new Map();
    let anchors=new Map(),correction=0,priorY=0,leading=false,trailing=false;
    let firstEdge=0,lastEdge=0;
    const motion={compared:0,swaps:0,shifts:0,largestShift:0,screenFixed:0,stationaryShifts:0,largestStationary:0,uneven:0,holes:0,samples:0,blank:0,outside:0,overshootUp:0,overshootDown:0,displaced:0,clamped:0};
    // Compare the same visible post in document coordinates. No keys or
    // post data leave this layout. Never alter the user's scroll position.
    function sample(){
        sampleFrame=null;
        if(!scope || document.hidden || !recording()){previous.clear();return;}
        const current=new Map();
        motion.samples++;
        for(const group of groups){
            const bottoms=[];
            for(const {key,row,article,column} of group){
                if(row.dataset.key!==key || !article.isConnected)continue;
                const b=article.getBoundingClientRect();
                if(!b.height || b.bottom<=0 || b.top>=innerHeight)continue;
                if(bottoms[column]!==undefined){
                    const space=b.top-bottoms[column];
                    if(space>gap+2)motion.holes++;
                    if(space < -2)motion.uneven++;
                }
                bottoms[column]=b.bottom;
                const y=b.top+scrollY,old=previous.get(key);
                if(old){
                    motion.compared++;
                    if(Math.abs(b.left-old.x)>width/2)motion.swaps++;
                    const delta=Math.round(Math.abs(y-old.y));
                    if(delta>8){
                        motion.shifts++;
                        // X may change scrollY by the same amount as a
                        // document shift, keeping the post fixed on screen.
                        if(Math.abs(b.top-old.top)<=2)motion.screenFixed++;
                        if(Math.abs(scrollY-old.scroll)<=2){
                            motion.stationaryShifts++;
                            motion.largestStationary=Math.max(motion.largestStationary,delta);
                        }
                    }
                    motion.largestShift=Math.max(motion.largestShift,delta);
                }
                current.set(key,{x:b.left,y,top:b.top,scroll:scrollY});
            }
        }
        if(!current.size && scope.list.isConnected){
            const list=scope.list.getBoundingClientRect();
            if(list.top<=0 && list.bottom>=innerHeight){
                // No card intersects the viewport. Distinguish scrolling
                // past all mounted rows from a misplaced grid. A native
                // full-width section can legitimately occupy the viewport.
                let native=false,section=false,first=Infinity,last=-Infinity;
                for(const row of scope.list.children){
                    const b=row.getBoundingClientRect();
                    if(b.height<=2)continue;
                    first=Math.min(first,b.top);
                    last=Math.max(last,b.bottom);
                    if(b.bottom<=0 || b.top>=innerHeight)continue;
                    if(cells.has(row))native=true;
                    else section=true;
                }
                if(!section){
                    motion.blank++;
                    if(native)motion.displaced++;
                    else{
                        motion.outside++;
                        if(Number.isFinite(first)){
                            motion.overshootUp=Math.max(motion.overshootUp,Math.round(first-innerHeight));
                            motion.overshootDown=Math.max(motion.overshootDown,Math.round(-last));
                        }
                    }
                }
            }
        }
        previous=current;
    }
    let verifyTimer=null,invalidSince=0,widthChangedAt=0,stableSince=0,invalidPasses=0;
    const timeline=xTimelineWidth();
    const home=()=>/^\/home\/?$/.test(location.pathname);
    // X expands a player beyond its card in fullscreen. The resulting
    // measurements cannot describe the inline timeline.
    let settling=null;
    function expanded(){return scope && home() && document.fullscreenElement;}
    function mediaChange(event){
        if(event.type==='fullscreenchange' && visit?.media){
            if(document.fullscreenElement){
                const row=document.fullscreenElement.closest('li[data-ffx-cell]');
                if(row && row.dataset.key!==visit.key)forget();
                else{
                    visit.full=true;
                    clearTimeout(expiry);expiry=setTimeout(forget,600000);
                }
            }else if(visit.full && home())beginRestore(3000);
        }
        clearTimeout(verifyTimer);verifyTimer=null;invalidSince=invalidPasses=0;
        clearTimeout(settling);
        settling=setTimeout(()=>{settling=null;schedule();},500);
        schedule();
    }

    // Remember one same-tab post or fullscreen transition, never the post DOM or its contents.
    let visit=null,expiry=null;
    function forget(){
        clearTimeout(expiry);visit=null;
    }
    function cancelReturn(){
        if(visit?.until)forget();
    }
    function clicked(e){
        if(!scope || !home() || expanded() || !e.isTrusted || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)return;
        forget();
        const row=e.target.closest('li[data-ffx-cell]');
        if(!cells.has(row))return;
        const control=e.target.closest('button,[role=button],video,input,textarea,[role=slider],[contenteditable=true]');
        // Capture the inline coordinates before X enlarges or moves the video.
        // Only fullscreenchange can activate a media return.
        const media=!!control && !!row.querySelector('video');
        if(control && !media)return;
        const post=e.target.closest('[role=article][data-href]');
        const link=e.target.closest('a[href]');
        if(!post || (link && (link.target==='_blank' || link.pathname!==post.dataset.href)))return;
        visit={media,path:post.dataset.href,key:row.dataset.key,top:row.firstElementChild.getBoundingClientRect().top,
            y:scrollY,account:scope.account,mode:scope.mode,count:scope.count,width,slots:new Map(slots)};
        expiry=setTimeout(forget,1800);
    }
    function checkRoute(){
        if(!visit || home())return;
        if(visit.media || visit.until || location.pathname!==visit.path)return forget();
        if(!visit.open){
            visit.open=true;
            clearTimeout(expiry);expiry=setTimeout(forget,600000);
        }
    }
    function back(){
        if(visit?.media)return forget();
        if(!visit?.open || !home())return checkRoute();
        if(visit.until)return forget();
        // A distant virtual window may take several seconds to mount.
        // Give the card its own settling interval once it actually exists.
        beginRestore(12000);
    }
    function beginRestore(duration){
        clearTimeout(expiry);
        const now=performance.now();
        visit.until=now+duration;
        if(visit.media)visit.deadline=now+12000;
        schedule();
        expiry=setTimeout(restore,60);
    }
    function readyToRestore(){
        if(scope.mode!==visit.mode || scope.account!==visit.account || performance.now()>=visit.until){
            forget();return false;
        }
        if(scope.count===visit.count && width===visit.width){
            if(visit.waiting){
                visit.waiting=false;
                visit.until=Math.min(visit.deadline,performance.now()+3000);
            }
            return true;
        }
        // Zen may leave the timeline narrow while opening the pop-out.
        // Allow a slow resize without extending scroll correction at normal
        // width. Repeated resizes cannot move the original deadline.
        if(visit.media){
            visit.waiting=true;
            visit.until=visit.deadline;
        }else forget();
        return false;
    }
    function restore(){
        if(!visit || performance.now()>=visit.until || !home() || failed || suspended)return forget();
        if(scope && readyToRestore() && !held && !expanded()){
            const item=groups.flat().find(i=>i.key===visit.key && i.row.dataset.key===visit.key && i.article.isConnected);
            if(item){
                const delta=item.article.getBoundingClientRect().top-visit.top;
                if(Math.abs(delta)>1)window.scrollBy({top:delta,behavior:'instant'});
                if(!visit.found){
                    visit.found=true;
                    if(!visit.media)visit.until=performance.now()+4000;
                }
            }else if(!visit.found && !visit.tried && Math.abs(scrollY-visit.y)>2){
                // Request the old virtual window once if X restored a different section.
                visit.tried=true;
                window.scrollTo({top:visit.y,behavior:'instant'});
            }
        }
        if(visit)expiry=setTimeout(restore,90);
    }
    const inputs=['wheel','touchstart','pointerdown','keydown'];
    for(const type of inputs)window.addEventListener(type,cancelReturn,{capture:true,passive:true});
    window.addEventListener('click',clicked,true);
    window.addEventListener('popstate',back);
    const mediaEvents=['fullscreenchange','enterpictureinpicture','leavepictureinpicture'];
    for(const type of mediaEvents)document.addEventListener(type,mediaChange,true);
    const resize=new ResizeObserver(entries=>{
        // Native measurements, media loads and column widths can all change
        // after rAF. Correct member positions in the same rendering cycle.
        const card=e=>cells.has(e.target) || cells.has(e.target.parentElement);
        if(scope && entries.some(card)){
            // An article can grow without moving any native list rows. A row
            // movement, width change or pending rebuild needs fresh coordinates.
            const articlesOnly=frame===null && entries.every(e=>cells.has(e.target.parentElement));
            align(articlesOnly?new Set(entries.map(e=>e.target)):null);
        }
        // Our own height writes trigger ResizeObserver. Only changes to
        // the surrounding layout require another Home and Search scan.
        if(!scope || entries.some(e=>!card(e) && (e.target!==scope.list ||
            scope.list.clientWidth!==scope.trackWidth)))schedule();
    });

    function schedule(){
        if(!closed && !suspended && !failed && frame===null)frame=requestAnimationFrame(render);
    }
    function observe(next){
        for(const el of watched)if(!next.has(el))resize.unobserve(el);
        for(const el of next)if(!watched.has(el))resize.observe(el);
        watched=next;
    }
    function releaseCell(row){
        row.removeAttribute(cell);
        row.style.removeProperty('--ffx-height');
        row.style.removeProperty('--ffx-top');
    }
    function dimension(row,name,value){
        const px=Math.round(value*60)/60+'px';
        if(row.style.getPropertyValue(name)!==px)row.style.setProperty(name,px);
    }
    function clear(keepList){
        timeline.release();anchors.clear();correction=0;
        previous.clear();
        clearTimeout(reserveTimer);reserveTimer=null;
        if(sampleFrame!==null)cancelAnimationFrame(sampleFrame);
        sampleFrame=null;
        clearTimeout(verifyTimer);verifyTimer=null;invalidSince=stableSince=invalidPasses=0;
        if(scope)scope.list.removeAttribute(grid);
        for(const row of cells)releaseCell(row);
        cells.clear();groups=[];scope=null;slots.clear();
        if(base.textContent)base.textContent='';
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
            const bottoms=Array(scope.count).fill(bottom);
            for(const {article,column} of group){
                const box=article.getBoundingClientRect();
                if(!box.height)return reject('Empty cell');
                if(box.top<bottoms[column]-2)return reject('Column overlap');
                if(Math.abs(box.left-listBox.left-column*(width+gap))>2 ||
                    box.right>listBox.right+2 || Math.abs(box.width-width)>2)return reject('Column bounds');
                if(article.scrollWidth-article.clientWidth>2)return reject('Content overflow');
                bottoms[column]=box.bottom;
            }
            bottom=Math.max(...bottoms);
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
        if(closed||failed||suspended||!scope||expanded()||settling!==null)return;
        const ctx=reader.context();
        if(!ctx && (xSearchActive(scope) || reader.hold(scope))){invalidSince=invalidPasses=0;return;}
        if(!ctx || ctx.list!==scope.list || ctx.mode!==scope.mode)return schedule();
        // An idle feed may get no verification callbacks until the next fault.
        if(stableSince && performance.now()-stableSince>=5000)retried=false;
        if(compatible()){
            invalidSince=invalidPasses=0;reason='';
            if(!stableSince)stableSince=performance.now();
            return;
        }
        stableSince=0;
        if(!invalidSince)invalidSince=performance.now();
        // A sidebar transition changes wrapping and native row heights. Give
        // the new width time to settle, but bound continuous oscillation.
        const now=performance.now();
        // A busy tab can lose several seconds between frames. Only the next
        // completed render should arm another check of the repaired geometry.
        if(++invalidPasses>=4 && (now-Math.max(invalidSince,widthChangedAt)>=700 || now-invalidSince>=1500)){
            pause();return;
        }
        schedule();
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
        checkRoute();
        if(expanded())return;
        const ctx=innerWidth>=800 && reader.context();
        if(!ctx && innerWidth>=800 && xSearchActive(scope))return;
        held=!ctx && innerWidth>=800 && reader.hold(scope);
        if(held)return;
        if(!ctx){clear();return;}
        const list=ctx.list;
        if(scope && (scope.list!==list || scope.mode!==ctx.mode || scope.account!==ctx.account))clear();
        if(otherColumns()){clear(list);return;}
        timeline.fit(list);
        const available=list.clientWidth;
        const count=Math.min(options.maxNumOfColumns,Math.floor((available+gap)/(options.minColumnWidth+gap)));
        if(count<2){clear(list);return;}
        const nextWidth=Math.floor((available-(count-1)*gap)/count);
        if(width!==nextWidth || scope?.count!==count){
            widthChangedAt=performance.now();slots.clear();previous.clear();anchors.clear();correction=0;
        }
        scope=ctx;scope.count=count;scope.trackWidth=available;width=nextWidth;
        if(visit?.until && readyToRestore() && !slots.size){
            for(const [key,slot] of visit.slots)slots.set(key,slot);
        }
        const next=new Set(),targets=new Set([list]),lines=[];
        const mounted=new Map(groups.flat().map(item=>[item.key,item]));
        let run=[],vacated;
        leading=trailing=false;
        function endRun(){
            if(!run.length)return;
            // X recycles a small window. Join at most two groups of two
            // cards per column and keep its native measurement order intact.
            if(!options.nativeOrder && !lines.length && !leading){
                let start=run.length;
                while(start && run[start-1].stamp && !run[start-1].old)start--;
                const edge=scrollY+innerHeight-correction;
                rollTail(run,start,run.length,count*2,item=>item.stamp,
                    item=>anchors.get(item.key)>edge && mounted.has(item.key) && canRepack(item.article),
                    item=>{item.repack=true;});
            }
            const visual=options.nativeOrder?run:arrivalOrder(run,item=>item.stamp,count*2);
            if(visual!==run){
                visual.native=run;
                for(const {stamp,key} of run){
                    if(stamp && stamp.registered!==stamp.batch){
                        (stamp.batch.keys??=[]).push(key);
                        stamp.registered=stamp.batch;
                    }
                }
                // The virtualizer drops a native prefix, which can include
                // cards from the middle of the visual batch. Reserve only
                // those missing slots until its last card leaves the window.
                const head=run[0],keys=head.stamp?.batch.keys;
                const cut=keys?.indexOf(head.key);
                if(!lines.length && !leading && !head.vacated && cut>0){
                    const absent=[];
                    for(const key of keys.slice(0,cut)){
                        const old=slots.get(key);
                        if(!old || old.stamp?.batch!==head.stamp.batch || list.querySelector('[data-key="'+key+'"]'))break;
                        absent.push({key,old,stamp:old.stamp,box:{height:old.height},reserve:0});
                    }
                    if(absent.length===cut){
                        visual.padded=arrivalOrder([...absent,...run],item=>item.stamp,count*2);
                        visual.padding=absent.reduce((sum,item)=>sum+item.old.share,0);
                    }
                }
            }
            lines.push(visual);
            run=[];
        }
        for(const row of list.children){
            const article=row.firstElementChild;
            // Layout needs a post shell, not a second extraction of its full
            // text, quote and links. Those can disappear as media loads.
            if(article?.matches('[role="article"][data-ff-x="collapsed"][inert="ff-x"]')){
                // Only a newly hidden first card gives its column starts
                // back. A previously filtered remount has no space to give.
                if(!next.size && !leading && !vacated && mounted.has(row.dataset.key))
                    vacated=slots.get(row.dataset.key);
                continue;
            }
            const thread=conversation(row,article);
            if(!thread && !(row.matches(reader.selector) && article &&
                article.matches('[role="article"][data-href]:not([data-ff-x],[hidden],.HiddenTweet,.HiddenAd,[inert])') &&
                /^\/\w{1,15}\/status\/[1-9]\d*\/?$/.test(article.dataset.href) &&
                !row.closest('[hidden],[aria-hidden=true],[inert],.HiddenTweet,.HiddenAd') && article.offsetHeight)){
                if(row.getBoundingClientRect().height>2){
                    if(next.size)trailing=true;
                    else leading=true;
                    endRun();
                }
                continue;
            }
            const key=row.dataset.key;
            targets.add(row);targets.add(article);next.add(row);
            const old=slots.get(key);
            // Recreated media can briefly be much shorter than the copy X
            // measured on the way down. Keep its space until it loads.
            const prior=mounted.get(key);
            const returning=old && prior?.article!==article;
            const reserve=returning?old.height:prior?.reserve||0;
            const until=returning?performance.now()+2500:prior?.until||0;
            // The timeline event key represents the share on Retweets. The
            // linked status and embedded quotes may be considerably older.
            let stamp;
            if(!options.nativeOrder && !thread && /^tweet-[1-9]\d{17,19}$/.test(key) &&
                !article.matches('[data-promoted="true"],[data-pinned="true"]') &&
                !article.querySelector('[data-testid="pinIndicator"],[data-promoted="true"]')){
                stamp=old?.stamp || {time:BigInt(key.slice(6))};
            }
            run.push({row,article,key,stamp,old,column:old?.column??0,reserve,until,vacated:run.length?null:vacated});
        }
        endRun();
        for(const row of cells)if(!next.has(row))releaseCell(row);
        for(const row of list.querySelectorAll('['+cell+']'))if(!next.has(row))releaseCell(row);
        cells=next;groups=lines;
        if(!cells.size){
            // X can empty and refill a single list in separate commits.
            // Drop all detached nodes, but keep bounded numeric geometry
            // until the list, feed, account or column width changes.
            if(!list.hasAttribute(grid) || leading){clear(list);return;}
            clearTimeout(reserveTimer);reserveTimer=null;
            timeline.watch(targets);observe(targets);
            if(recording() && sampleFrame===null)sampleFrame=requestAnimationFrame(sample);
            return;
        }
        timeline.watch(targets);
        observe(targets);
        // Measure new nodes at the final width before assigning native heights.
        const root='ul['+grid+'] > li['+cell;
        const sizing='ul['+grid+'] > li:has(> [role="article"][data-ff-x="collapsed"][inert="ff-x"]){box-sizing:border-box!important;height:1px!important;min-height:0!important;max-height:1px!important;padding-block:0!important;border-block-width:0!important}'+
            // A virtual row can be painted over an unrelated card. Only
            // its positioned contents should receive clicks in that area.
            root+']{pointer-events:none!important;transition:none!important;box-sizing:border-box!important;overflow:visible!important;width:'+width+'px!important;min-height:0!important;height:var(--ffx-height,auto)!important}'+
            root+'] > :is([role=article][data-href],div:only-child){pointer-events:auto!important;transition:none!important;position:relative!important;top:var(--ffx-top,0px)!important;box-sizing:border-box!important;width:100%!important;max-width:none!important}'+
            Array.from({length:count},(_,i)=>root+'="'+i+'"]{margin-left:'+i*(width+gap)+'px!important}').join('')+
            ':where(ul[data-ffx-grid] > li[data-ffx-cell] [role="article"]) :where(video,img,canvas){max-width:100%}'+
            // Center X's capped single player and its controls as a unit.
            root+'] [role="article"] div[style*="aspect-ratio"]:only-child:has(> div[style*="aspect-ratio"]:only-child > div > video){margin-inline:auto!important}';
        if(base.textContent!==sizing)base.textContent=sizing;
        if(!list.hasAttribute(grid))list.setAttribute(grid,'');
        // A single fixed stylesheet sizes every column. Only the cards
        // that actually change column need their width context updated.
        for(const line of groups)for(const {row,column} of line){
            if(row.getAttribute(cell)!==String(column))row.setAttribute(cell,String(column));
        }
        align();
        if(verifyTimer===null)verifyTimer=setTimeout(verify,110);
    }
    function align(resized=null){
        if(!scope || !groups.length || expanded())return;
        // While confirmation is open X can remove its target and translate
        // the rest of the window. Keep surviving posts at their last painted
        // positions without measuring detached nodes or changing the anchors.
        if(held){
            const shifts=[];
            for(const {key,row,article} of groups[0]){
                const top=anchors.get(key);
                if(top===undefined || row.parentElement!==scope.list || article.parentElement!==row ||
                    row.dataset.key!==key)continue;
                const delta=top+correction-scrollY-article.getBoundingClientRect().top;
                if(Math.abs(delta)>1)shifts.push([row,(parseFloat(row.style.getPropertyValue('--ffx-top'))||0)+delta]);
            }
            for(const [row,shift] of shifts)dimension(row,'--ffx-top',shift);
            return;
        }
        const listBox=scope.list.getBoundingClientRect(),listTop=listBox.top;
        const positions=new Map(),updates=[],y=scrollY;
        let start,end,anchor,nearest,stationary=false,firstRun=true,paintEnd=-Infinity,laterEnd=-Infinity;
        const now=performance.now();
        const count=scope.count;
        let floor=listTop,expires=Infinity;
        for(const visible of groups){
            firstRun=visible===groups[0];
            const group=visible.padded||visible;
            const first=group[0],leader=(visible.native||visible)[0],native=leader.row.getBoundingClientRect();
            let origin=Math.max(floor,native.top-(visible.padding||0));
            const next=leader.row.nextElementSibling;
            if(first.old && next?.offsetHeight){
                const delta=next.getBoundingClientRect().top-native.bottom;
                if(delta < -4 || delta>24){
                    origin=Math.max(floor,listTop+first.old.origin);
                    // A stale leader can strand the entire window after a
                    // large page step. Verify two adjacent native positions.
                    const third=next.nextElementSibling;
                    if(firstRun && !leading && !trailing && cells.has(next) && cells.has(third)){
                        const b=next.getBoundingClientRect(),c=third.getBoundingClientRect();
                        if(b.height>2 && c.height>2 && Math.abs(c.top-b.bottom)<=4 &&
                            b.top<innerHeight && c.bottom>0 && !group.some(item=>{
                                const top=anchors.get(item.key)+correction-y;
                                return top<innerHeight && top+item.old?.height>0;
                            }))origin=Math.max(floor,b.top-leader.row.offsetHeight-(visible.padding||0));
                    }
                }
            }
            // On forward scroll the first remaining item may have had
            // neighbors above or below its own native top in other columns.
            const partial=firstRun && !leading && leader.row.dataset.index!=='0' && origin-listTop>2;
            const seed=leader.vacated || first.old;
            const heights=partial && seed
                ?seed.offsets.map(d=>Math.max(floor,origin+d)):Array(count).fill(origin);
            // A late image above the viewport must not push its column
            // down or cause the shared anchor to pull the others up.
            const index=partial && !trailing && !leader.vacated
                ?group.findIndex(item=>anchors.has(item.key)):-1;
            const growth=Array(count).fill(0);
            for(const item of group){
                if(!item.row)continue;
                // Keep the unshifted article origin relative to this list.
                // Native transform updates and remounts always take the full path.
                if(!resized || resized.has(item.article) || !item.box){
                    const box=item.article.getBoundingClientRect();
                    const shift=parseFloat(item.row.style.getPropertyValue('--ffx-top'))||0;
                    item.box={height:box.height,origin:box.top-listTop-shift};
                }
                const box=item.box;
                if(box.height>=item.reserve || now>=item.until)item.reserve=0;
                if(item.reserve)expires=Math.min(expires,item.until);
                if(index<0 || listTop>=0 || !item.old)continue;
                const old=item.old,prior=anchors.get(item.key);
                if(prior===undefined || prior+correction-y+old.height>0)continue;
                growth[old.column]+=Math.ceil(Math.max(box.height,item.reserve))-Math.ceil(old.height);
            }
            // Restore each column independently on reverse scroll. If X
            // prepends an unknown or changed card, its old column starts
            // can no longer describe where the surviving posts belong.
            if(index>0 && !visible.padded && group[index].old){
                const added=Array(count).fill(0);
                let span=0;
                for(let i=0;i<index;i++){
                    const item=group[i];
                    const height=Math.ceil(Math.max(item.reserve,item.box.height))+gap;
                    const column=item.old?.column??added.indexOf(Math.min(...added));
                    added[column]+=height;
                    span+=Math.ceil(height/count);
                    item.prepend=column;
                }
                const offsets=group[index].old.offsets;
                // The anchor correction below moves all columns
                // together. Adopting only the offscreen starts would
                // leave the columns on opposite sides of that shift.
                const starts=offsets.map((d,c)=>origin+span+d-added[c]);
                if(Math.min(...starts)>=floor)heights.splice(0,count,...starts);
            }
            // Apply after reconstructing starts. A single commit can
            // prepend posts and finish loading an earlier preview.
            for(let c=0;c<count;c++){
                const top=heights[c]-growth[c];
                if(top>=floor && top+correction<=0)heights[c]=top;
            }
            leader.vacated=null;
            let cursor=origin,loose=group.length;
            const edge=innerHeight-correction;
            if(resized && firstRun && !options.nativeOrder && !visible.padded){
                while(loose){
                    const item=group[loose-1];
                    if(!item.stamp || !(anchors.get(item.key)-y>edge) || !canRepack(item.article))break;
                    loose--;
                }
            }
            let placeIndex=-1;
            for(const item of group){
                placeIndex++;
                const {key,row,box}=item;
                const height=Math.max(box.height,item.reserve);
                const shortest=heights.indexOf(Math.min(...heights));
                // Keep a post in its lane when images load and when X
                // recreates its node. Fill an empty leading lane first.
                const repack=item.repack || (placeIndex>=loose && heights[shortest]>edge);
                const saved=item.prepend??(repack?undefined:item.old?.column);
                item.repack=false;
                item.prepend=undefined;
                const column=saved===undefined || (!partial && heights[shortest]===origin && heights[saved]>origin)
                    ?shortest:saved;
                const top=heights[column],docTop=top+y;
                const slot={column,height,stamp:item.stamp,origin:cursor-listTop,offsets:heights.map(h=>h-cursor)};
                item.column=column;
                item.old=slot;
                slots.delete(key);slots.set(key,slot);
                heights[column]=top+Math.ceil(height)+gap;
                // Interior native heights are independent of preceding
                // articles. The last item covers the tallest remaining tail.
                const share=item===group.at(-1)?Math.max(1,Math.ceil(Math.max(...heights)-cursor))
                    :Math.ceil((height+gap)/count);
                slot.share=share;
                cursor+=share;
                if(!row)continue;
                if(firstRun){
                    start=Math.min(start??Infinity,top);
                    paintEnd=Math.max(paintEnd,top+box.height);
                    positions.set(key,docTop);
                    const old=anchors.get(key);
                    if(old!==undefined){
                        const screen=old+correction-y;
                        const distance=Math.max(0,-screen-box.height,screen-innerHeight);
                        if(!distance){
                            if(Math.abs(docTop-old)<=1)stationary=true;
                            const score=Math.abs(screen-innerHeight*.3);
                            if(!anchor || score<anchor.score)anchor={delta:docTop-old,score,column,old};
                        }else if(distance<innerHeight && (!nearest || distance<nearest.distance))
                            nearest={delta:docTop-old,distance};
                    }
                }else laterEnd=Math.max(laterEnd,top+box.height);
                updates.push({row,column,share,shift:top-listTop-box.origin,firstRun});
            }
            floor=Math.max(...heights);
            if(firstRun)end=floor;
        }
        // Removing a visible post closes space in just its own column.
        // Do not propagate that local shift to unaffected columns.
        if(stationary && anchor && anchor.delta < -2 && y===priorY){
            for(const [key,top] of anchors){
                if(top>=anchor.old || positions.has(key))continue;
                const removed=slots.get(key);
                if(removed?.column===anchor.column && top+correction+removed.height>y){
                    anchor.delta=0;break;
                }
            }
        }
        // X can revise its estimate above the entire mounted window.
        // Offset the visible contents together, leaving the scroll position,
        // li measurements and native transforms alone. Never bridge a
        // full-width item or move content outside the virtual list.
        anchor=anchor||nearest;
        if(anchor && listTop<0 && listBox.bottom>innerHeight){
            // A single media row can exceed half a screen. The actual
            // mounted margins and list bounds below still take precedence.
            const limit=innerHeight;
            const scrolled=y-priorY;
            const compensated=Math.abs(scrolled)>2 && Math.abs(scrolled-anchor.delta)<=2;
            const desired=correction-(compensated?0:anchor.delta);
            const low=leading?0:Math.max(-limit,listTop-start,Math.min(0,innerHeight-end));
            const high=trailing?0:Math.min(limit,Math.max(0,listBox.bottom-end),Math.max(0,-start));
            correction=Math.max(low,Math.min(high,desired));
            if(recording() && Math.abs(correction-desired)>8)motion.clamped++;
        }else correction=0;
        // If X moved a batch in two commits, several stale leading rows
        // can agree with each other but strand the entire grid. Use an
        // adjacent pair inside the new window only when no card is visible.
        if(!leading && !trailing && (paintEnd+correction<=0 || start+correction>=innerHeight)){
            let prior;
            for(const item of groups[0].native||groups[0]){
                const b=item.row.getBoundingClientRect();
                if(prior && b.height>2 && prior.height>2 && Math.abs(b.top-prior.bottom)<=4 &&
                    b.bottom>0 && prior.top<innerHeight){
                    const delta=b.top-listTop-item.old.origin;
                    if(start+delta>=listTop && end+delta<=listBox.bottom+3 &&
                        start+delta<innerHeight && paintEnd+delta>0){
                        start+=delta;end+=delta;paintEnd+=delta;
                        for(const entry of groups[0]){
                            entry.old.origin+=delta;
                            positions.set(entry.key,positions.get(entry.key)+delta);
                        }
                        for(const update of updates)update.shift+=delta;
                        correction=0;
                        break;
                    }
                }
                prior=b;
            }
        }
        firstEdge=start+y+correction;
        // A full-width suggestion ends the first run, not the mounted feed.
        // Anchor correction belongs to the first run alone.
        lastEdge=Math.max(paintEnd+correction,laterEnd)+y;
        priorY=y;anchors=positions;
        // Batch writes after all reads. Never replace X's style attribute
        // or native row transforms. Each property is local to one card.
        for(const {row,column,share,shift,firstRun} of updates){
            if(row.getAttribute(cell)!==String(column))row.setAttribute(cell,String(column));
            dimension(row,'--ffx-height',share);
            dimension(row,'--ffx-top',shift+(firstRun?correction:0));
        }
        // Give failed or genuinely shorter previews their actual height.
        clearTimeout(reserveTimer);
        reserveTimer=expires<Infinity?setTimeout(schedule,Math.max(1,expires-now)):null;
        while(slots.size>1024)slots.delete(slots.keys().next().value);
        if(!recording())previous.clear();
        else if(sampleFrame===null)sampleFrame=requestAnimationFrame(sample);
    }
    function nativeStyle(value){
        return (value||'').replace(/--ffx-(height|top)\s*:[^;]*;?/g,'').trim();
    }
    function visibility(value){
        return (value||'').split(';').filter(s=>/^\s*(?:visibility|display|content-visibility|opacity)\s*:/i.test(s)).join(';');
    }
    const changes=new MutationObserver(batch=>{
        // A new leading li otherwise spends a frame at full width before
        // the next requestAnimationFrame. Reconcile a whole batch at once.
        let moved=false,dirty=false,structure=false;
        for(const mutation of batch){
            const node=mutation.target.nodeType===1?mutation.target:mutation.target.parentElement;
            if(!node)continue;
            if(scope && ((node===scope.list && mutation.type==='childList') ||
                (node.parentElement?.parentElement===scope.list &&
                    ['data-ff-x','inert','data-href','hidden','class'].includes(mutation.attributeName)) ||
                (node.parentElement===scope.list && (mutation.type==='childList' ||
                    mutation.attributeName==='data-key' || mutation.attributeName==='data-index')))){
                structure=true;break;
            }
            if(scope && node.parentElement===scope.list && mutation.attributeName==='style'){
                const current=node.getAttribute('style');
                if(node.style.getPropertyValue('--ffx-height') && node.style.getPropertyValue('--ffx-top') &&
                    nativeStyle(mutation.oldValue)===nativeStyle(current))continue;
                moved=true;
            }
            if(scope && node.parentElement===scope.list && mutation.attributeName==='class')moved=true;
            if(mutation.attributeName==='style' && visibility(mutation.oldValue)===visibility(node.getAttribute('style'))){
                continue;
            }
            // A normal post's contents cannot change its column.
            // ResizeObserver handles preview and text height changes.
            if(scope && scope.list.contains(node)){
                const parent=node.closest('li[data-ffx-cell]');
                if(parent && cells.has(parent) && parent!==node &&
                    node.parentElement!==parent && parent.firstElementChild?.matches('[role=article]'))continue;
            }
            if(node.closest('button,[role="button"],[data-engagement-action]') && !node.closest('[role="tab"],[data-testid="SideNav_AccountSwitcher_Button"]'))continue;
            if(!held && scope && !scope.list.contains(node) && !node.contains(scope.list) &&
                !node.closest('main,nav,[role="dialog"],[aria-modal],[data-app-frame-nav]') && mutation.type!=='childList')continue;
            dirty=true;
        }
        // X can apply transforms in its own animation frame after ours.
        // Correct only geometry before paint, without re-reading the feed.
        if(structure || (moved && dirty)){
            if(frame!==null)cancelAnimationFrame(frame);
            render();return;
        }
        if(moved){
            align();
            if(verifyTimer===null && !invalidPasses)verifyTimer=setTimeout(verify,110);
        }
        if(dirty)schedule();
    });
    changes.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeOldValue:true,
        attributeFilter:['style','role','class','hidden','aria-selected','aria-busy','aria-hidden','aria-modal','open','inert',
            'data-index','data-key','data-href','data-virtualized','data-cpft-timeline','data-pinned-timeline',
            'data-promoted','data-ff-x','href','id','lang','dir','data-slot']});
    function onScroll(){
        // Re-evaluate an exposed margin even if X has not moved its rows
        // yet. Most scrolls only compare cached document coordinates.
        if(scope && (lastEdge<=scrollY || firstEdge>=scrollY+innerHeight ||
            (correction<0 && lastEdge<scrollY+innerHeight) ||
            (correction>0 && firstEdge>scrollY)))align();
        // The compositor can scroll into an unmounted area without a
        // mutation. Sample that frame too, only during local diagnostics.
        if(scope && sampleFrame===null && recording())sampleFrame=requestAnimationFrame(sample);
    }
    function hide(){forget();suspended=true;clearTimeout(retryTimer);retryTimer=null;clear();}
    function show(){suspended=false;resumeRetry();schedule();}
    document.addEventListener('visibilitychange',resumeRetry);
    window.addEventListener('pagehide',hide);
    window.addEventListener('pageshow',show);
    window.addEventListener('scroll',onScroll,{passive:true});
    window.addEventListener('resize',schedule);
    document.addEventListener('focusout',schedule,true);
    schedule();
    return {schedule,retry,paused:()=>failed,report:()=>failed?'Columns paused · '+reason:'',
        resetMotion(){previous.clear();for(const key of Object.keys(motion))motion[key]=0;},
        diagnostics:()=>({gridColumns:scope?.count||1,columnsPaused:failed,columnIssue:reason,
            gridMotion:{...motion},searchDocked:!!document.querySelector('[data-ffx-dock="rail"]')}),
        close(){
        forget();clearTimeout(settling);
        for(const type of mediaEvents)document.removeEventListener(type,mediaChange,true);
        for(const type of inputs)window.removeEventListener(type,cancelReturn,true);
        window.removeEventListener('click',clicked,true);
        window.removeEventListener('popstate',back);
        clearTimeout(retryTimer);closed=true;changes.disconnect();
        if(frame!==null)cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange',resumeRetry);
        window.removeEventListener('scroll',onScroll);
        window.removeEventListener('resize',schedule);
        document.removeEventListener('focusout',schedule,true);
        window.removeEventListener('pagehide',hide);
        window.removeEventListener('pageshow',show);
        clear();resize.disconnect();base.remove();
    }};
}
