function feedDiagnostics(site,version,state,checkAdapter) {
    const limit=600, key='debug.'+site, privateTab=browser.extension.inIncognitoContext;
    let active=false,enabled=false,suspended=false,change=0,failed=false;
    let timer,resources,intersection,marker,previousTick,previousView,previousCheck,startedAt;
    let events=[],dropped=0,findings=[],nextMarker=0,totals,atBottom,probe,motion;
    const now=()=>Math.round(performance.now());
    function reset(){
        motion?.reset();
        intersection?.disconnect();marker=null;nextMarker=0;atBottom=null;
        events=[];dropped=0;findings=[];previousCheck=null;previousView=null;
        startedAt=now();
        totals={decisions:0,blocked:0,warnings:0,requestsStarted:0,responsesObserved:0,
            httpErrors:0,timerGaps:0,largestGapMs:0,markers:0,cacheHits:0,restored:0,
            restoredHidden:0,hiddenRemoved:0,layouts:0,shifts:0,anchorsLost:0,
            anchorComparisons:0,noAnchorSamples:0,peakReserved:0,returningHidden:0,
            staged:0,settled:0,stageTimeouts:0,stageOverflows:0,peakStaged:0,longestStageMs:0};
    }
    reset();
    function log(event,data={}){
        if(!active)return;
        if(events.length===limit){events.shift();dropped++;}
        events.push({ms:now()-startedAt,event,...data});
    }
    function watchMarker(node){
        if(marker===node)return;
        intersection?.disconnect();marker=node;
        if(!node){log('marker-removed');return;}
        totals.markers++;nextMarker++;
        log('marker-detected',{marker:nextMarker,programmatic:node.getAttribute('loading')==='programmatic'});
        // This measures actual viewport intersection, not Reddit's private preload threshold.
        intersection=new IntersectionObserver(entries=>{
            for(const e of entries)if(e.target===marker)log('marker-viewport',{marker:nextMarker,
                visible:e.isIntersecting,top:Math.round(e.boundingClientRect.top)});
        });
        intersection.observe(node);
    }
    function loadEvent(e){
        if(!e.target.matches?.('shreddit-feed > [slot="load-after"]'))return;
        const feed=[...document.querySelectorAll('shreddit-feed')].find(n=>n.offsetWidth);
        if(!feed || (e.target.parentElement && e.target.parentElement!==feed))return;
        if(probe && !siteFor(location.hostname,location.pathname)){probe.close();return;}
        probe?.attach(feed);
        watchMarker(e.target);
        if(e.type==='faceplate-load-start'){
            totals.requestsStarted++;
            probe?.start(nextMarker,e.target);
        }
        log(e.type,{marker:nextMarker});
    }
    const phases=['faceplate-load-start','faceplate-load','faceplate-load-error','faceplate-load-end'];
    function observeReddit(){
        if(location.hostname==='www.reddit.com' && document.elementFromPoint)
            motion=redditMotion((name,data)=>{
                if(name==='anchor-shift')totals.shifts++;
                if(name==='anchor-lost')totals.anchorsLost++;
                log(name,data);
            },()=>totals,now);
        if(browser.runtime?.sendMessage)probe=redditResponseLog(log);
        for(const type of phases)document.addEventListener(type,loadEvent,true);
        try{
            resources=new PerformanceObserver(list=>{
                if(!active)return;
                for(const item of list.getEntries()){
                    if(item.startTime<startedAt)continue;
                    const request=probe?.resource(item);
                    if(!request && (probe || !item.name.startsWith(location.origin+'/svc/shreddit/feeds/')))continue;
                    totals.responsesObserved++;
                    const status=item.responseStatus || null;
                    if(status>=400)totals.httpErrors++;
                    log('feed-resource',{request,status,durationMs:Math.round(item.duration),startMs:Math.round(item.startTime-startedAt)});
                }
            });
            resources.observe({entryTypes:['resource']});
        }catch{log('resource-timing-unavailable');}
    }
    function sample(force=false){
        if(!active)return;
        try{
            const t=now(),visible=!document.hidden;
            if(visible && previousTick && t-previousTick>1600){
                const gapMs=t-previousTick;
                totals.timerGaps++;totals.largestGapMs=Math.max(totals.largestGapMs,gapMs);
                log('timer-gap',{gapMs});
            }
            previousTick=visible?t:0;
            if(!visible&&!force)return;
            let status;
            try{status=state();}catch{status={statusFailed:true};}
            const view={...status,visible,width:innerWidth,height:innerHeight,y:Math.round(scrollY),
                decisions:totals.decisions,blocked:totals.blocked,
                bottomPx:Math.max(0,Math.round(document.documentElement.scrollHeight-innerHeight-scrollY))};
            if(site==='reddit'){
                const feed=[...document.querySelectorAll('shreddit-feed')].find(n=>n.offsetWidth);
                probe?.attach(status.supported?feed:null);
                const node=feed?.querySelector(':scope > [slot="load-after"]')||null;
                watchMarker(node);
                const rect=node?.getBoundingClientRect();
                Object.assign(view,probe?.view(node?undefined:nextMarker),{popular:/^\/r\/popular(?:\/|$)/i.test(location.pathname),feed:!!feed,
                    cards:feed?.querySelectorAll('article').length||0,
                    awaitingPlacement:feed?.querySelectorAll('article.ffr-checking').length||0,
                    cacheHits:totals.cacheHits,restored:totals.restored,restoredHidden:totals.restoredHidden,
                    hiddenRemoved:totals.hiddenRemoved,layouts:totals.layouts,shifts:totals.shifts,
                    filtered:feed?.querySelectorAll('article.ff-filtered').length||0,
                    end:!!feed?.querySelector('#end-of-feed-tracker'),marker:node?nextMarker:null,
                    markerTop:rect?Math.round(rect.top):null,markerHeight:rect?Math.round(rect.height):null,
                    gridMarker:!!node?.classList.contains('ffr-card'),retryControl:!!node?.querySelector('button')});
                if(!visible || !status.supported || !feed || view.bottomPx>80)atBottom=null;
                else if(atBottom===null || view.marker!==previousView?.marker ||
                        view.cards!==previousView?.cards || view.end!==previousView?.end)atBottom=t;
                view.bottomIdleMs=atBottom===null?0:t-atBottom;
            }
            if(force||JSON.stringify(previousView)!==JSON.stringify(view))log('snapshot',view);
            previousView=view;
            if(force || !previousCheck || t-previousCheck.time>=15000){
                const check=checkAdapter();
                if(force||JSON.stringify(check)!==JSON.stringify(previousCheck?.data))log('adapter-check',check);
                previousCheck={time:t,data:check};
            }
            const next=diagnosticFindings(view,previousCheck.data,totals);
            if(JSON.stringify(next)!==JSON.stringify(findings))log('findings',{messages:next});
            findings=next;
        }catch{findings=['Diagnostic snapshot failed.'];log('snapshot-failed');}
    }
    function visibility(){
        motion?.reset();
        previousTick=0;atBottom=null;
        if(!document.hidden)previousCheck=null;
        log(document.hidden?'background':'foreground');
    }
    function reconcile(){
        const run=enabled && !suspended && !privateTab;
        if(active===run)return;
        if(run){
            active=true;previousTick=0;atBottom=null;log('recording-on');
            if(site==='reddit')observeReddit();
            document.addEventListener('visibilitychange',visibility);
            sample(true);timer=setInterval(sample,1000);
        }else{
            sample(true);log('recording-off');active=false;
            probe?.close();probe=null;
            motion?.close();motion=null;
            clearInterval(timer);resources?.disconnect();intersection?.disconnect();marker=null;
            for(const type of phases)document.removeEventListener(type,loadEvent,true);
            document.removeEventListener('visibilitychange',visibility);
        }
    }
    async function sync(){
        const epoch=++change;
        try{
            const stored=await browser.storage.local.get(key);
            if(epoch!==change)return;
            enabled=stored[key]===true;failed=false;reconcile();
        }catch{if(epoch===change){enabled=false;failed=true;reconcile();}}
    }
    if(!privateTab){
        browser.storage.onChanged.addListener((changes,area)=>{
            if(area==='local' && key in changes){
                change++;enabled=changes[key].newValue===true;failed=false;reconcile();
            }
        });
        window.addEventListener('pagehide',()=>{suspended=true;reconcile();});
        window.addEventListener('pageshow',()=>{suspended=false;sync();});
        sync();
    }
    function status(){return {active,failed,privateTab,count:events.length,dropped,findings};}
    return {
        status,
        retired(){if(active)totals.hiddenRemoved++;},
        returning(){if(active)totals.returningHidden++;},
        readTime(ms){
            if(!active)return;
            totals.cardReads=(totals.cardReads||0)+1;
            totals.readMicros=(totals.readMicros||0)+Math.round(ms*1000);
            totals.peakReadMs=Math.max(totals.peakReadMs||0,Math.round(ms));
        },
        arrival(reason,count,ms){
            if(!active)return;
            if(reason==='queued')totals.staged++;
            if(reason==='ready')totals.settled++;
            if(reason==='overflow')totals.stageOverflows++;
            if(reason==='expired'){totals.stageTimeouts++;log('placement-timeout',{msWaiting:ms});}
            totals.peakStaged=Math.max(count,totals.peakStaged);
            totals.longestStageMs=Math.max(ms,totals.longestStageMs);
        },
        layout(spaces=0,ms=0,reused=0){
            if(!active)return;
            totals.layouts++;totals.peakReserved=Math.max(totals.peakReserved,spaces);
            totals.gridMs=(totals.gridMs||0)+ms;
            totals.peakGridMs=Math.max(totals.peakGridMs||0,ms);
            if(ms>=100 || reused)log(reused?'grid-restore':'slow-grid',{durationMs:ms,reserveHints:reused});
        },
        decision(result,card,hit){
            if(!active)return;
            if(hit){
                totals.cacheHits++;
                if(hit.restored){totals.restored++;if(result.hidden)totals.restoredHidden++;}
                return;
            }
            if(result.warning){totals.warnings++;log('filter-warning');}
            if(card){totals.decisions++;if(result.hidden)totals.blocked++;}
        },
        event(name){
            if(!active)return;
            if(name==='feed-context-changed'){previousCheck=null;atBottom=null;probe?.reset();motion?.reset();}
            log(name);
        },
        async command(action){
            if(privateTab)return status();
            if(action==='start'||action==='stop'){
                await browser.storage.local.set({[key]:action==='start'});await sync();
            }else if(action==='clear'){
                reset();probe?.reset();previousTick=0;if(active)sample(true);
            }else if(action==='mark' && active){log('user-mark');sample(true);}
            else if(action==='export' && events.length){
                if(active)sample(true);
                return {...status(),report:{format:'feed-friendly-diagnostics',schema:1,site,version,
                    scope:'Current tab since page load or last clear. Only recording intervals are included. Newest 600 events retained. Totals span all recorded events.',
                    notes:'Times are relative milliseconds. Timer gaps include scheduling delays. Missing resource data does not prove no request. Card counts can fall when sites recycle posts. Worker peaks are independent lifetime values.',
                    limit,dropped,totals,findings,events}};
            }
            return status();
        }
    };
}

