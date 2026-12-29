const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(__dirname+'/../src/reddit-arrivals.js','utf8');
function fixture(){
    const events=[],timers=new Map();
    let now=0,paint=0;
    const api=vm.runInNewContext(src+';redditArrivals',{
        performance:{now:()=>now},
        setTimeout(fn,ms){timers.set(fn,now+ms);return fn;},clearTimeout(fn){timers.delete(fn);}
    })(()=>paint++,{arrival:(...args)=>events.push(args)});
    const feed=()=>({localName:'shreddit-feed',contains:n=>n.isConnected});
    const list=feed();
    const measure=api.beforeMeasure;
    api.beforeMeasure=(target=list)=>measure(target);
    function card(parent=list){
        const flags=new Set();
        return {flags,isConnected:true,localName:'article',parentElement:parent,matches:()=>false,
            classList:{contains:c=>flags.has(c),add:c=>flags.add(c),remove:c=>flags.delete(c)}};
    }
    return {api,card,list,feed,events,timers,paints:()=>paint,tick(ms){
        now+=ms;for(const [fn,t] of [...timers])if(t<=now){timers.delete(fn);fn();}
    }};
}
const pending=node=>node.flags.has('ffr-checking');
test('prioritize new work during a bulk restore without losing or adding cards',()=>{
    const {api,card}=fixture(),a=card(),b=card(),active=card();
    const older=Array.from({length:50},()=>card()),waiting=new Set([...older,b,a]);
    [active,a,b].forEach(api.stage);
    assert.deepEqual([...api.prioritize(waiting)],[a,b,...older]);
    assert.deepEqual([...api.prioritize(new Set([active,...waiting]))],[active,a,b,...older]);
    assert.equal(waiting.size,52);api.clear();assert.equal(api.prioritize(waiting),waiting);
});
test('ready posts stay out of flow until the grid measures, including a mutation before paint',()=>{
    const {api,card,events,tick,timers,paints}=fixture(),a=card(),b=card();
    api.stage(a);api.stage(b);api.finish(a);api.finish(b);tick(100);
    assert.ok(pending(a)&&pending(b));assert.equal(paints(),1);
    api.stage(a);api.beforeMeasure();assert.ok(pending(a)&&pending(b));
    a.flags.add('ff-filtered');api.finish(a);assert.ok(!pending(a)&&pending(b));
    tick(50);api.beforeMeasure();api.beforeMeasure();tick(9000);
    assert.ok(!pending(b));assert.equal(paints(),2);assert.equal(timers.size,0);
    assert.deepEqual(events.filter(e=>e[0]==='ready'),[['ready',1,100],['ready',0,150]]);
});
test('a suspended grid frame cannot strand or release a ready card twice',()=>{
    const {api,card,events,tick,timers}=fixture(),a=card(),b=card();
    api.stage(a);tick(7500);api.finish(a);tick(499);assert.ok(pending(a));
    tick(2);assert.ok(!pending(a));api.beforeMeasure();
    api.stage(b);api.finish(b);api.clear();api.beforeMeasure();assert.ok(!pending(b));
    assert.deepEqual(events.map(e=>e[0]),['queued','ready','queued','reset']);
    assert.equal(timers.size,0);
});
test('out of order checks release a settled prefix across batches, never a pending hole',()=>{
    const {api,list,card,paints,timers}=fixture();
    const a=card(),b=card({localName:'faceplate-batch',parentElement:list}),c=card();
    [a,b,c,a].forEach(api.stage);
    assert.deepEqual([a,b,c].map(pending),[true,true,true]);
    api.finish(c);assert.equal(paints(),0);
    api.finish(a);assert.ok(pending(a));api.beforeMeasure();
    assert.deepEqual([a,b,c].map(pending),[false,true,true]);
    b.flags.add('ff-filtered');api.finish(b);
    assert.ok(pending(c));api.beforeMeasure();
    assert.deepEqual([a,b,c].map(pending),[false,false,false]);
    assert.ok(b.flags.has('ff-filtered'));assert.equal(paints(),2);assert.equal(timers.size,0);
    api.stage(a);assert.ok(!pending(a));
});
test('a later decision becomes stale on re-enqueue before an earlier result',()=>{
    const {api,card}=fixture(),a=card(),b=card();
    api.stage(a);api.stage(b);api.finish(b);api.stage(b);api.finish(a);
    api.beforeMeasure();assert.equal(pending(a),false);assert.ok(pending(b));api.finish(b);
    api.beforeMeasure();assert.equal(pending(b),false);
});
test('detaching an unresolved card releases its neighbors, restoring it checks again',()=>{
    const {api,card,timers}=fixture(),a=card(),b=card();
    api.stage(a);api.stage(b);api.finish(b);a.isConnected=false;api.prune();
    assert.ok(!pending(a)&&pending(b));api.beforeMeasure();assert.ok(!pending(b));assert.equal(timers.size,0);
    a.isConnected=true;api.stage(a);assert.ok(pending(a));api.clear();
    assert.ok(!pending(a));assert.equal(timers.size,0);
});
test('independent feeds, hung first worker, bounded queue and layout shutdown fail open',()=>{
    const {api,card,feed,timers,tick,events}=fixture(),a=card(),b=card(feed());
    api.stage(a);api.stage(b);api.finish(b);api.beforeMeasure();assert.ok(pending(a)&&pending(b));
    api.beforeMeasure(b.parentElement);assert.ok(pending(a)&&!pending(b));
    tick(20002);assert.ok(!pending(a));assert.equal(timers.size,0);
    assert.equal(events.filter(e=>e[0]==='expired').length,1);
    const cards=Array.from({length:257},()=>card());cards.forEach(api.stage);
    assert.equal(cards.filter(pending).length,256);assert.ok(!pending(cards[0]));
    assert.equal(events.filter(e=>e[0]==='overflow').length,1);
    api.finish(a);api.clear();assert.ok(!cards.some(pending));assert.equal(timers.size,0);
});
test('ongoing decisions cannot time out a productive backlog or extend a stuck head',()=>{
    const {api,card,tick,events}=fixture(),cards=Array.from({length:6},()=>card());
    cards.forEach(api.stage);
    for(let i=0;i<4;i++){tick(6000);api.finish(cards[i]);api.beforeMeasure();}
    assert.deepEqual(cards.map(pending),[false,false,false,false,true,true]);
    tick(5000);cards[4].isConnected=false;api.prune();cards[4].isConnected=true;
    api.stage(cards[4]);api.finish(cards[5]);api.beforeMeasure();tick(3002);
    assert.ok(!cards.some(pending));
    assert.equal(events.filter(e=>e[0]==='expired').length,1);
});
test('a stalled card cannot send the entire backlog through the fallback at once',()=>{
    const {api,card,tick,timers}=fixture(),cards=Array.from({length:10},()=>card());
    cards.forEach(api.stage);
    tick(8001);assert.equal(cards.filter(pending).length,9);
    tick(8001);assert.equal(cards.filter(pending).length,8);
    tick(8001);assert.equal(cards.filter(pending).length,7);
    tick(36000);assert.equal(cards.filter(pending).length,0);
    assert.equal(timers.size,0);
});
test('never stage existing, hidden, focused, detached, unrelated or non-article elements',()=>{
    const {api,card,timers}=fixture();
    const nodes=[card(),card(),card(),card(),card({localName:'aside'}),card()];
    nodes[0].flags.add('ffr-card');nodes[1].flags.add('ff-filtered');nodes[2].matches=()=>true;
    nodes[3].isConnected=false;nodes[5].localName='faceplate-partial';
    nodes.forEach(api.stage);assert.ok(!nodes.some(pending));assert.equal(timers.size,0);
});
