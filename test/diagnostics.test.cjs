const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=['adapter-check','diagnostics'].map(n=>fs.readFileSync(__dirname+'/../src/'+n+'.js','utf8')).join('\n');
function fixture(privateTab=false){
    const storage={},listeners={},timers=new Set(),io=new Set();
    let elapsed=0,res;
    const marker={matches:()=>true,getAttribute:()=>'programmatic',classList:{contains:()=>true},
        getBoundingClientRect:()=>({top:500,height:100}),querySelector:()=>null};
    const feed={offsetWidth:500,querySelector:q=>q.includes('load-after')?marker:null,querySelectorAll:()=>[]};
    const page={hidden:false,documentElement:{scrollHeight:740},querySelectorAll:()=>[feed],
        addEventListener:(n,f)=>listeners[n]=f,removeEventListener:n=>delete listeners[n]};
    const env={performance:{now:()=>elapsed},location:{pathname:'/r/popular/',origin:'https://www.reddit.com'},
        innerWidth:1500,innerHeight:740,scrollY:0,document:page,window:{addEventListener(){}},
        IntersectionObserver:class {observe(n){io.add(n)}disconnect(){io.clear()}},
        PerformanceObserver:class {constructor(f){res=f}observe(){}disconnect(){res=null}},
        setInterval:f=>{timers.add(f);return f},clearInterval:f=>timers.delete(f),
        browser:{extension:{inIncognitoContext:privateTab},storage:{onChanged:{addListener(){}},
          local:{get:async()=>storage,set:async v=>Object.assign(storage,v)}}}};
    const api=vm.runInNewContext(code+'\n;({feedDiagnostics,diagnosticFindings})',env);
    const debug=api.feedDiagnostics('reddit','test',()=>({ready:true,supported:true}),
        ()=>({candidates:8,readable:8,fields:{title:8}}));
    return {debug,storage,timers,listeners,io,marker,api,feed,
        tick(ms=1000){elapsed+=ms;for(const f of timers)f()},
        http(){res({getEntries:()=>[{name:env.location.origin+'/svc/shreddit/feeds/popular-feed?after=PRIVATE',duration:53,responseStatus:503,startTime:elapsed}]})}};
}
test('private tabs cannot record or persist switches',async()=>{
    const {debug,storage,timers}=fixture(true);
    assert.equal((await debug.command('start')).active,false);
    assert.equal(timers.size,0);assert.deepEqual(storage,{});
});
test('rebuilding marker state on clear, HTTP failures, no progress and end marker',async()=>{
    const {debug,marker,listeners,io,timers,tick,http,feed}=fixture();
    assert.equal(timers.size,0);
    await debug.command('start');
    assert.ok(io.has(marker));
    await debug.command('mark');await debug.command('clear');
    listeners['faceplate-load-start']({target:marker,type:'faceplate-load-start'});
    http();tick();tick(9000);
    const {report}=await debug.command('export');
    assert.equal(report.totals.markers,1);assert.equal(report.totals.requestsStarted,1);
    assert.equal(report.totals.httpErrors,1);assert.match(report.findings.join(' '),/8 seconds/);
    assert.equal(report.totals.timerGaps,1);
    assert.doesNotMatch(JSON.stringify(report),/PRIVATE|user-mark|https/);
    feed.querySelector=q=>q.includes('end-of-feed')?{}:null;tick();
    assert.match(debug.status().findings.join(' '),/end marker/);
    const off=await debug.command('stop');tick();
    assert.equal(debug.status().count,off.count);
    assert.equal(io.size+timers.size+Object.keys(listeners).length,0);
    await debug.command('clear');assert.equal(debug.status().count,0);
});
test('bounded recording and distinct missing reader signals',async()=>{
    const {debug,api}=fixture();await debug.command('start');
    for(let i=0;i<700;i++)debug.event('configuration-applied');
    const {report}=await debug.command('export');
    assert.equal(report.events.length,600);assert.ok(report.dropped>=100);
    const check=x=>api.diagnosticFindings({ready:true,supported:true},x,{}).join(' ');
    assert.match(check({candidates:0}),/No post candidates/);
    assert.match(check({candidates:20,readable:0}),/No readable/);
    assert.match(check({errors:2}),/reader failed/);
});
