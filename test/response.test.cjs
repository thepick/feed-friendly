const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=['reddit-response','response-log','adapter-check'].map(n=>fs.readFileSync(__dirname+'/../src/'+n+'.js','utf8')).join('\n');
const origin='https://www.reddit.com', service=origin+'/svc/shreddit/feeds/popular-feed?after=PRIVATE';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function fixture(path='/r/popular/',src=service,withFeed=true){
    const document=new EventTarget(),window=new EventTarget(),logs=[],location=new URL(origin+path);
    window.top=window;
    const feed={offsetWidth:600},node=new EventTarget();
    node.getAttribute=name=>name==='src'?src:null;
    node.matches=selector=>selector==='shreddit-feed > [slot="load-after"]';
    node.parentElement=feed;
    document.querySelectorAll=q=>q==='shreddit-feed' && withFeed?[feed]:[];
    // Model native event bubbling for the main-world arm handshake.
    const on=document.addEventListener.bind(document),off=document.removeEventListener.bind(document);
    document.addEventListener=(name,cb)=>name.endsWith('-arm')?node.addEventListener(name,cb):on(name,cb);
    document.removeEventListener=(name,cb)=>name.endsWith('-arm')?node.removeEventListener(name,cb):off(name,cb);
    let result,count=0,clones=0;
    const original=window.fetch=()=>{count++;return result};
    // Stand-in for the inert template DOM. Browser checks cover HTML parsing.
    document.createElement=name=>{
        assert.equal(name,'template');
        return {set innerHTML(html){
            this.content={querySelectorAll:q=>q==='[slot="load-after"]' && html.includes('slot="load-after"')?
                [{getAttribute:key=>key==='src'?html.match(/src="([^"]+)"/)?.[1]?.replaceAll('&amp;','&'):null}]:[],
                querySelector:q=>q==='#end-of-feed-tracker' && html.includes('id="end-of-feed-tracker"')};
        }};
    };
    let time=1000;
    const ctx={location,document,window,crypto,CustomEvent,performance:{now:()=>time},URL,TextDecoder,clearInterval,clearTimeout,
        setInterval:(...args)=>setInterval(...args).unref(),setTimeout:(...args)=>setTimeout(...args).unref(),
        browser:{runtime:{sendMessage:async m=>api.observeRedditResponse(m.channel)}}};
    const api=vm.runInNewContext(code+'\n;({observeRedditResponse,redditResponseLog,diagnosticFindings})',ctx);
    const probe=api.redditResponseLog((name,data)=>logs.push({name,...data}));
    probe.attach(withFeed?feed:null);
    await tick();
    return {probe,window,logs,original,api,location,feed,node,
        get clones(){return clones},get count(){return count},
        advance(){time+=17000;},
        request(html,{url=src,type='text/html',status=200,error=false,arm=true,resource=true}={}){
            if(arm)probe.start(1,node);
            const body=error?new ReadableStream({start(c){c.error(Error('aborted'))}}):html;
            result=Promise.resolve({headers:new Headers({'content-type':type}),status,url,
                clone(){clones++;return new Response(body)}});
            assert.equal(window.fetch(url),result);
            if(resource)probe.resource({name:url,startTime:time});
        }};
}
const loader=(query)=>'<faceplate-partial slot="load-after" src="/svc/shreddit/feeds/popular-feed?sort=best&amp;'+query+'"></faceplate-partial>';
const end='<div id="end-of-feed-tracker"></div>';
test('classifies only checked successful HTML and never exports payloads',async()=>{
    const f=await fixture();
    for(const [html,expected,opts] of [
        [loader('after=PRIVATE'),'after'],[loader('after='),'empty-after'],[loader('after=null'),'empty-after'],
        [loader('foo=PRIVATE'),'loader-only'],[end,'end'],[end+loader('after=PRIVATE'),'mixed'],
        ['<p>PRIVATE</p>','unrecognized'],[end,'http',{status:503}],[end,'format',{type:'image/png'}],
        [end,'end',{type:'text/plain'}],[JSON.stringify({data:{html:loader('after=PRIVATE')}}),'after',{type:'application/json'}],
        ['{"after":"PRIVATE"}','after'],['{"title":"PRIVATE"}','json-unknown'],['{','format'],
        [end+' '.repeat(4194304),'oversize'],[end,'unavailable',{error:true}]
    ]){
        f.request(html,opts);await tick();assert.equal(f.probe.view().continuation,expected);
    }
    assert.doesNotMatch(JSON.stringify(f.logs),/PRIVATE|https:|<div|partial|aborted/);
    assert.equal(f.count,16);
    f.probe.close();assert.equal(f.window.fetch,f.original);
});
test('unmatched or missed requests cannot reuse an earlier result',async()=>{
    const f=await fixture();
    f.request(end,{url:service+'2'});await tick();assert.equal(f.clones,0);
    assert.equal(f.probe.view().continuation,'pending');
    f.request(end,{arm:false});await tick();assert.equal(f.probe.view().continuation,'end');
    f.request(end,{resource:false});await tick();f.advance();assert.equal(f.probe.view().continuation,'unavailable');
    f.request(end);await tick();assert.equal(f.probe.view().continuation,'end');
    f.probe.resource({name:service,startTime:18001});assert.equal(f.probe.view().continuation,'unmatched');
    f.probe.close();
});
test('no cloning outside scope, unarmed, after stop or on another route',async()=>{
    const f=await fixture();
    f.request(end,{arm:false});f.request(end,{url:origin+'/other'});f.request(end,{url:service.replace('www','old')});
    f.probe.close();f.request(end,{arm:false});await tick();assert.equal(f.clones,0);
    const other=await fixture('/settings/',service,false);assert.equal(other.window.fetch,other.original);
});
test('out of order, reset and late completion cannot overwrite a newer result',async()=>{
    const f=await fixture();
    f.request(loader('after=PRIVATE'));f.request(end);await tick();assert.equal(f.probe.view().continuation,'end');
    assert.deepEqual(f.logs.filter(x=>x.name==='feed-response').map(x=>x.request).sort(),[1,2]);
    f.request(end);f.probe.reset();await tick();assert.equal(f.probe.view().continuation,'unobserved');
    f.request(end);f.probe.close();await tick();assert.equal(f.logs.filter(x=>x.name==='feed-response').length,2);
});
test('page end alone is inconclusive, explicit server signs stay distinct',async()=>{
    const f=await fixture(), check=continuation=>f.api.diagnosticFindings({ready:true,supported:true,feed:true,popular:false,bottomPx:0,end:true,continuation},
        {candidates:1,readable:1,fields:{title:1}},{}).join(' ');
    assert.match(check('pending'),/inconclusive/);assert.match(check('end'),/sent an end/);
    assert.match(check('after'),/next-page token/);f.probe.close();
});
test('native loader source determines scope across Reddit feeds without leaking routes or cursors',async()=>{
    for(const [path,endpoint] of [['/r/news/','/svc/shreddit/community-more-posts/news/'],
        ['/','/svc/shreddit/feeds/home-feed'],['/news/','/svc/shreddit/feeds/news-feed'],
        ['/r/all/','/svc/shreddit/feeds/all-feed'],['/user/PRIVATE/m/PRIVATE/','/svc/shreddit/more/PRIVATE'],
        ['/r/PRIVATE/new/','/svc/shreddit/other-feed']]){
        const f=await fixture(path,origin+endpoint+'?after=PRIVATE');
        f.request(loader('after=PRIVATE').replace('/svc/shreddit/feeds/popular-feed',endpoint));await tick();
        assert.equal(f.probe.view().continuation,'after');
        f.request(end);await tick();assert.equal(f.probe.view().continuation,'end');
        assert.equal(f.clones,2);assert.doesNotMatch(JSON.stringify(f.logs),/PRIVATE|https:|shreddit|news\//);
        f.probe.attach(null);assert.equal(f.window.fetch,f.original);
    }
});
test('foreign and missing loader addresses are never inspected',async()=>{
    for(const src of ['https://other.example/feed?after=PRIVATE','',null]){
        const f=await fixture('/r/news/',src);
        f.request(end);await tick();assert.equal(f.clones,0);
        assert.equal(f.probe.view().continuation,'unavailable');f.probe.close();
    }
});
test('ambiguous timings, recycled markers and route changes do not claim a terminal response',async()=>{
    const f=await fixture('/r/news/');
    f.request(end,{resource:false});f.request(end);await tick();
    assert.equal(f.probe.view().continuation,'unmatched');
    assert.equal(f.logs.some(l=>l.name==='feed-response'),false);
    f.probe.reset();await tick();
    f.request(end);await tick();assert.equal(f.probe.view(2).continuation,'unobserved');
    f.location.pathname='/other/';
    const before=f.clones;f.request(end);await tick();assert.equal(f.clones,before);
    assert.equal(f.probe.view().continuation,undefined);
    f.probe.attach(f.feed);await tick();
    assert.equal(f.probe.view().continuation,'unobserved');
    assert.doesNotMatch(f.api.diagnosticFindings({ready:true,supported:false,feed:true,end:true,
        continuation:'end',bottomPx:0},{},{}).join(' '),/sent an end/);
    f.probe.close();
});
