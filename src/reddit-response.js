// Self-contained for scripting.executeScript. The page can see this code. No
// extension privileges, settings or post data cross the event boundary.
function observeRedditResponse(channel){
    if(location.origin!=='https://www.reddit.com'||window!==window.top)return false;
    const page=location.href;
    const original=window.fetch;
    let live=true,armed=null,expires=0,lease;
    const reading=new Set();
    function cancel(reader){
        try{reader.cancel().catch(()=>{});}catch{}
    }
    function stop(){
        live=false;clearTimeout(lease);
        document.removeEventListener(channel+'-arm',arm);
        document.removeEventListener(channel+'-stop',stop);
        document.removeEventListener(channel+'-ping',ping);
        window.removeEventListener('pagehide',stop);
        if(window.fetch===trace)window.fetch=original;
        for(const reader of reading)cancel(reader);
        reading.clear();
    }
    function ping(){clearTimeout(lease);lease=setTimeout(stop,45000);}
    function arm(e){
        if(typeof e.detail!=='string'|| !/^[1-9]\d{0,8}$/.test(e.detail))return;
        armed=null;
        if(!e.target.matches?.('shreddit-feed > [slot="load-after"]') ||
           e.target.parentElement!==[...document.querySelectorAll('shreddit-feed')].find(f=>f.offsetWidth))return;
        const src=e.target.getAttribute('src');
        if(!src)return;
        try{
            const url=new URL(src,location.href);
            if(!endpoint(url))return;
            url.hash='';
            armed={id:Number(e.detail),href:url.href};expires=performance.now()+4000;
        }catch{}
    }
    // Parse a detached, inert template. Only inspect structural attributes.
    function classify(html){
        // The service can return fragments with a non-HTML media type.
        // Recognize content by structure, never by an isolated token in post text.
        html=html.trimStart();
        if(!html.startsWith('<')){
            if(!html.startsWith('{')&&!html.startsWith('['))return 'format';
            let obj;
            try{obj=JSON.parse(html);}catch{return 'format';}
            const fragment=[obj?.html,obj?.data?.html,obj?.data,obj?.content].find(
                v=>typeof v==='string' && v.trimStart().startsWith('<'));
            const cursor=[obj?.after,obj?.data?.after,obj?.pagination?.after].some(
                v=>typeof v==='string' && !/^(?:null|undefined)?$/i.test(v.trim()));
            if(!fragment)return cursor?'after':'json-unknown';
            const kind=classify(fragment);
            return cursor && kind!=='after'?'mixed':kind;
        }
        const box=document.createElement('template');
        box.innerHTML=html;
        const root=box.content;
        const fragments=[root,...Array.from(root.querySelectorAll('template'),n=>n.content)];
        const loaders=fragments.flatMap(f=>Array.from(f.querySelectorAll('[slot="load-after"]')));
        const end=fragments.some(f=>f.querySelector('#end-of-feed-tracker'));
        if(loaders.length>1 || end && loaders.length)return 'mixed';
        if(!loaders.length)return end?'end':'unrecognized';
        const node=loaders[0], src=node.getAttribute('src');
        if(!src)return 'loader-only';
        const url=new URL(src,location.href);
        if(!endpoint(url))return 'loader-only';
        const after=url.searchParams.getAll('after');
        if(after.length!==1)return after.length?'mixed':'loader-only';
        return /^(?:null|undefined)?$/i.test(after[0].trim())?'empty-after':'after';
    }
    function endpoint(url){
        return url.origin===location.origin && url.protocol==='https:' && !url.username && !url.password;
    }
    async function inspect(response,href){
        if(!live||location.href!==page)return 'unavailable';
        if(response.status!==200 || response.redirected || response.url!==href)return 'http';
        if(/^(?:image|video|audio)\//i.test(response.headers.get('content-type')||''))return 'format';
        const limit=4*1024*1024;
        if(Number(response.headers.get('content-length'))>limit)return 'oversize';
        const reader=response.clone().body.getReader();
        reading.add(reader);
        let expired=false,complete=false;
        const deadline=setTimeout(()=>{expired=true;cancel(reader);},12000);
        try{
            const decoder=new TextDecoder('utf-8',{fatal:true});
            let size=0,html='';
            while(live){
                const {done,value}=await reader.read();
                if(expired||!live)return 'unavailable';
                if(done){complete=true;return classify(html+decoder.decode());}
                size+=value.byteLength;
                if(size>limit)return 'oversize';
                html+=decoder.decode(value,{stream:true});
            }
            return 'unavailable';
        }finally{
            if(!complete)cancel(reader);
            clearTimeout(deadline);reading.delete(reader);
        }
    }
    function emit(id,kind){
        if(live && location.href===page)document.dispatchEvent(new CustomEvent(channel,{detail:id+'|'+kind}));
    }
    function trace(...args){
        const result=Reflect.apply(original,this,args);
        try{
            if(!live||!armed||performance.now()>expires||location.href!==page)return result;
            const input=args[0];
            const src=typeof input==='string'?input:input instanceof URL?input.href:input?.url;
            const url=new URL(src,location.href);url.hash='';
            if(url.href!==armed.href)return result;
            const {id,href}=armed;armed=null;
            result.then(r=>inspect(r,href)).then(kind=>emit(id,kind),()=>emit(id,'unavailable')).catch(()=>{});
        }catch{}
        return result;
    }
    // The content script must be listening now. A late injection after stop
    // or navigation must never leave a page hook behind.
    document.addEventListener(channel+'-ping',ping);
    document.dispatchEvent(new CustomEvent(channel,{detail:'ready'}));
    if(!lease){document.removeEventListener(channel+'-ping',ping);return false;}
    document.addEventListener(channel+'-arm',arm);
    document.addEventListener(channel+'-stop',stop);
    window.addEventListener('pagehide',stop);
    window.fetch=trace;
    return window.fetch===trace;
}
