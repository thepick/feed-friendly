// One visible feed at a time. Keep addresses in memory only for exact
// correlation. Never put page data, tokens or URLs in the exported log.
function redditResponseLog(log){
    let feed,page,channel,heartbeat,available=false,sequence=0,current;
    const pending=new Map();
    const results=new Set(['after','empty-after','loader-only','end','mixed',
        'unrecognized','json-unknown','http','format','oversize','unavailable']);
    function send(type){document.dispatchEvent(new CustomEvent(channel+'-'+type));}
    function finish(r){
        if(!r.matched || r.result==='pending' || r.reported)return;
        r.reported=true;
        log('feed-response',{request:r.request,marker:r.marker,result:r.result});
    }
    function receive(e){
        if(!channel || location.href!==page || e.type!==channel || typeof e.detail!=='string'||e.detail.length>36)return;
        if(e.detail==='ready'){send('ping');return;}
        const [id,kind,extra]=e.detail.split('|');
        const r=pending.get(Number(id));
        if(!r||r.result!=='pending'||extra!==undefined||id!==String(r.request)||!results.has(kind))return;
        r.result=kind;finish(r);
    }
    function close(){
        if(channel){
            document.removeEventListener(channel,receive);
            send('stop');clearInterval(heartbeat);
        }
        channel=null;current=null;available=false;feed=null;page=null;pending.clear();
    }
    function attach(node){
        if(node===feed && location.href===page)return;
        close();
        if(!node||location.origin!=='https://www.reddit.com')return;
        feed=node;page=location.href;
        const id=channel=crypto.randomUUID();
        document.addEventListener(channel,receive);
        heartbeat=setInterval(()=>send('ping'),15000);
        browser.runtime.sendMessage({op:'redditFeedProbe',channel}).catch(()=>false).then(ok=>{
            if(channel!==id)return;
            available=ok===true;
            log(available?'response-probe-ready':'response-probe-unavailable');
        });
    }
    function expire(){
        const t=performance.now();
        for(const [id,r] of pending){
            if(t-r.started<=16000 && pending.size<=8)continue;
            if(!r.reported){
                r.result='unavailable';
                log('feed-inconclusive',{request:id,marker:r.marker,timing:r.matched});
            }
            pending.delete(id);
        }
    }
    return {
        attach,close,
        reset(){const node=feed;close();attach(node);},
        start(marker,node){
            if(!channel||location.href!==page)return;
            let expected=null;
            try{
                const src=node.getAttribute('src');
                if(src){
                    const url=new URL(src,location.href);
                    url.hash='';
                    if(url.origin===location.origin && url.protocol==='https:' && !url.username && !url.password)
                        expected=url.href;
                }
            }catch{}
            const request=++sequence;
            current={request,marker,started:performance.now(),expected,matched:false,
                result:available && expected?'pending':'unavailable'};
            log('feed-request',{request,marker,result:current.result});
            pending.set(request,current);expire();
            if(current.result==='pending')
                node.dispatchEvent(new CustomEvent(channel+'-arm',{bubbles:true,detail:String(request)}));
        },
        resource(item){
            if(!channel||location.href!==page)return null;
            expire();
            // A previous response can finish after the next loader has started.
            const matches=[...pending.values()].filter(r=>r.expected===item.name &&
                item.startTime>=r.started-2 && item.startTime<=r.started+4000);
            if(!matches.length)return null;
            const waiting=matches.filter(r=>!r.matched);
            const r=waiting.at(-1)||matches.at(-1);
            if(waiting.length!==1){
                for(const m of waiting.length?waiting:[r])m.result='unmatched';
                log('feed-unmatched',{request:r.request});
            }else{
                r.matched=true;
                if(item.responseStatus>=400)r.result='http';
                finish(r);
            }
            return r.request;
        },
        view(marker){
            expire();
            if(!channel||location.href!==page)return {};
            let state=current?.result||'unobserved';
            if(current && !current.matched && !['unavailable','unmatched'].includes(state))state='pending';
            // A replacement loader was already offered. An old response
            // cannot explain its later disappearance without a new request.
            if(current && marker!==undefined && marker!==current.marker)state='unobserved';
            return {responseProbe:available,continuation:state,responseRequest:current?.request||null};
        }
    };
}
