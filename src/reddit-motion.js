// Follow the same article between samples. Never log its ID, text or URL.
function redditMotion(log,counts,now){
    let previous=null,input=null;
    let homeFrame=null;
    function stopHome(){
        if(homeFrame!==null)cancelAnimationFrame(homeFrame);
        homeFrame=null;
    }
    // Timers may wait behind other tasks. Measure animation callbacks separately.
    function measureHome(start){
        stopHome();
        const {cacheHits,layouts,gridMs=0,readMicros=0}=counts();
        let last=start,first=null,top=null,gap=0;
        function frame(){
            homeFrame=null;
            if(document.hidden || !siteFor(location.hostname,location.pathname))return;
            const t=now(),elapsed=t-start;
            first??=elapsed;
            gap=Math.max(gap,t-last);last=t;
            if(scrollY<=1)top??=elapsed;
            if(elapsed<30000 && (top===null || elapsed-top<2000)){
                homeFrame=requestAnimationFrame(frame);
                return;
            }
            const current=counts();
            log('home-frames',{firstFrameMs:first,atTopMs:top,maxFrameGapMs:gap,elapsedMs:elapsed,
                layouts:current.layouts-layouts,cacheHits:current.cacheHits-cacheHits,
                gridMs:(current.gridMs||0)-gridMs,readMs:Math.round(((current.readMicros||0)-readMicros)/1000)});
        }
        homeFrame=requestAnimationFrame(frame);
    }
    const types=['wheel','touchmove','pointerdown','keydown'];
    function note(e){
        if(e.isTrusted && (e.type!=='keydown' || ['PageDown','PageUp','Home','End','ArrowUp','ArrowDown',' '].includes(e.key))){
            input=now();
            if(e.type==='keydown' && e.key==='Home' && !e.repeat && scrollY>innerHeight &&
                !e.target?.closest?.('input,textarea,[contenteditable]'))measureHome(input);
        }
    }
    function reset(){previous=null;input=null;stopHome();}
    function identity(node){return node.querySelector('shreddit-post')?.id || node.id;}
    function sample(){
        if(document.hidden || !siteFor(location.hostname,location.pathname)){reset();return;}
        const time=now(),y=scrollY,height=document.documentElement.scrollHeight;
        const totals=counts(),old=previous;
        previous=null;
        if(old && old.page===location.href && old.width===innerWidth && old.height===innerHeight){
            const node=old.node,rect=node.getBoundingClientRect();
            const lost=!node.isConnected || !rect.width || identity(node)!==old.id;
            const scrollPx=Math.round(y-old.y);
            const dy=lost?null:Math.round(rect.top-old.top+y-old.y);
            const dx=lost?null:Math.round(rect.left-old.left);
            const moved=!lost && (Math.abs(dy)>=8 || Math.abs(dx)>=8);
            if(!lost)totals.anchorComparisons++;
            if(moved || lost || (Math.abs(scrollPx)>=32 && (input===null || time-input>500))){
                const feed=old.feed;
                log(lost?'anchor-lost':moved?'anchor-shift':'scroll-without-recent-input',{
                    elapsedMs:time-old.time,inputAgeMs:input===null?null:time-input,
                    scrollPx,dy,dx,heightDelta:height-old.docHeight,
                    placedBefore:old.placed,placedAfter:!lost && node.classList.contains('ffr-card'),
                    placeholders:feed.isConnected?feed.querySelectorAll('.virtualized-placeholder').length:null,
                    layouts:totals.layouts-old.layouts,hiddenRemoved:totals.hiddenRemoved-old.hiddenRemoved,
                    restored:totals.restored-old.restored,blocked:totals.blocked-old.blocked});
            }
        }
        for(const x of [0.42,0.62,0.25]){
            const node=document.elementFromPoint(innerWidth*x,innerHeight*0.4)?.closest('article');
            const feed=node?.closest('shreddit-feed');
            if(!feed)continue;
            const rect=node.getBoundingClientRect(),id=identity(node);
            if(!id || !rect.width)continue;
            previous={node,feed,id,time,y,top:rect.top,left:rect.left,docHeight:height,placed:node.classList.contains('ffr-card'),
                width:innerWidth,height:innerHeight,page:location.href,layouts:totals.layouts,
                hiddenRemoved:totals.hiddenRemoved,restored:totals.restored,blocked:totals.blocked};
            break;
        }
        if(!previous)totals.noAnchorSamples++;
    }
    for(const type of types)document.addEventListener(type,note,{capture:true,passive:true});
    const timer=setInterval(sample,150);
    return {reset,close(){
        clearInterval(timer);reset();
        for(const type of types)document.removeEventListener(type,note,true);
    }};
}
