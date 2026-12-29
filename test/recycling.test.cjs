const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=n=>fs.readFileSync(__dirname+'/../src/'+n+'.js','utf8');
const session=vm.runInNewContext(source('reddit-session')+';redditSession');
test('return size hints require the same detached post, width, route, parent and offscreen location',()=>{
    const m=vm.runInNewContext(source('reddit-columns')+';redditGridMemory()');
    const parent={closest:()=>null},post={id:'a'};
    const node={localName:'article',parentElement:parent,isConnected:false,querySelector:()=>post,
        matches:()=>false,style:{getPropertyValue:()=> '4000px'}};
    const save=()=>m.saveHeight({node,id:'a',contentHeight:185,parent},512,'news');
    const load=(width=512,route='news',limit=3000)=>m.priorHeight(node,width,route,limit);
    save();assert.equal(load(),185);assert.equal(load(),0);
    save();assert.equal(load(501),0);save();assert.equal(load(512,'other'),0);
    save();assert.equal(load(512,'news',4100),0);
    save();post.id='b';assert.equal(load(),0);post.id='a';
    save();node.parentElement={};assert.equal(load(),0);node.parentElement=parent;
    save();node.matches=()=>true;assert.equal(load(),0);
    node.matches=()=>false;node.isConnected=true;save();assert.equal(load(),0);
    const returning=Array.from({length:50},()=>({...node,isConnected:false}));
    const previous=new Map(returning.map(()=>[{},{}]));
    for(const item of returning)m.saveHeight({node:item,id:'a',contentHeight:185,parent},512,'news');
    assert.equal(previous.size,returning.length);
    assert.ok(m.bulkReturn(returning,previous));
    assert.ok(!m.bulkReturn(returning.slice(0,39),previous));
    assert.ok(!m.bulkReturn(returning,new Map(returning.map(item=>[item,{}]))));
});
test('count survives cache eviction, duplicates and detach, resets for new route and ignores missing IDs',()=>{
    const s=session(),node={},a={id:'abc',title:'original'};
    s.lookup(node,a,'news');s.hide('abc');s.hide('abc');s.hide('');
    assert.equal(s.count(),1);
    const save=card=>s.remember(node,card,JSON.stringify(card),{hidden:true},'news');
    save(a);
    s.enter('news');assert.equal(s.count(),1);assert.ok(s.lookup(node,a,'news'));
    for(let i=0;i<1023;i++)save({id:String(i)});
    assert.ok(s.lookup(node,a,'news'));
    save({id:'next'});
    assert.equal(s.lookup(node,{id:'0'},'news'),null);
    assert.equal(s.lookup({},a,'news').restored,true);
    assert.equal(s.lookup({},a,'other'),null);assert.equal(s.count(),0);
    s.hide('foo');s.reset();assert.equal(s.count(),0);
});
test('suppress Show once only for matching evidence, never cache warnings or oversized posts',()=>{
    const s=session(),node={},card={id:'abc',author:'me',urls:['first']},key=JSON.stringify(card);
    s.lookup(node,card,'r');s.remember(node,card,key,{hidden:true},'r');s.hide(card.id);
    s.show(key);assert.equal(s.count(),0);assert.equal(s.lookup({},card,'r').result.hidden,false);
    assert.equal(s.lookup({},{...card,urls:['other']},'r'),null);
    s.remember(node,card,key,{warning:'timeout',hidden:false},'r');
    assert.equal(s.lookup(node,card,'r'),null);
    card.body='x'.repeat(4194304);s.remember(node,card,JSON.stringify(card),{hidden:true},'r');
    assert.equal(s.lookup(node,card,'r'),null);
});
function fixture(decision,options={}){
    let observe,route='news',calls=0,retired=0,rule='hide';
    let interrupt;
    const s=session(),nodes=new Set(),history=new Set();
    const root={contains:n=>nodes.has(n),querySelectorAll:()=>nodes,addEventListener(){},removeEventListener(){}};
    const reader={selector:'article',card:n=>n.card?n:null,read:n=>({...n.card}),
        remember(n,c){n.remembered=c.id;},outgoing:n=>n.card.id===n.remembered};
    const attach=vm.runInNewContext(source('feed')+';attachFeed',{
        sites:{reddit:{reader:()=>reader}},performance,setTimeout,...options.env,
        redditArrivals:()=>({clear(){},prioritize:set=>set,has:()=>options.fresh!==false,stage(){},finish(){},prune(){}}),
        document:{createElement:()=>({remove(){}}),documentElement:{appendChild(){}}},
        MutationObserver:class{constructor(fn){observe=fn} observe(){}disconnect(){}},
        createEngine:()=>({decide(card){calls++;if(interrupt){const fn=interrupt;interrupt=null;fn();}
            return decision?decision(card):{hidden:card.title===rule}},retry(){},close(){}})
    });
    const f=attach(root,'reddit',{},()=>route,(n,r,card)=>{
        if(r.hidden){history.add(n);s.hide(card.id)}else history.delete(n);
    },()=>{},s,{retired:()=>retired++},decision?()=>true:undefined);
    return {s,f,history,calls:()=>calls,retired:()=>retired,change(fn){interrupt=fn},
        add(id,title='hide'){
            const n={card:{id,title},hidden:false,querySelectorAll:()=>[],
                classList:{contains:()=>n.hidden,toggle:(_,v)=>n.hidden=v}};
            nodes.add(n);return n;
        },
        remove(n){nodes.delete(n);observe([{target:root,addedNodes:[],removedNodes:[n]}]);},
        restore(n){nodes.add(n);observe([{target:root,addedNodes:[n],removedNodes:[]}]);},
        route(){route='other'},replace(){rule='other';s.reset();return f.replace({})}};
}
test('ordinary tasks run between cache checks on return while new posts keep their fast path',async()=>{
    for(const fresh of [true,false]){
        let fast=0,ordinary=0,clock=0;
        const x=fixture(()=>({hidden:false}),{fresh,env:{
            scheduler:{yield:async()=>{fast++;}},
            setTimeout(fn){ordinary++;setTimeout(fn,0);},
            performance:{now:()=>clock+=2}
        }});
        for(let i=0;i<40;i++)x.add(String(i));
        await x.f.refresh();
        assert.equal(fast>0,fresh);assert.equal(ordinary>0,!fresh);
        fast=ordinary=0;
        await x.f.refresh();
        assert.equal(x.calls(),40);
        assert.equal(fast,0);assert.ok(ordinary>0);
        x.f.close();
    }
});
test('grid reuses slots, limits concurrent jobs and serializes mutations of a pending card',async()=>{
    let release,active=0,peak=0,first=true;
    const hold=new Promise(r=>release=r);
    const x=fixture(async card=>{
        peak=Math.max(peak,++active);
        if(card.id==='slow' && first){first=false;await hold;}
        active--;
        return {hidden:card.title==='hide'};
    });
    const slow=x.add('slow');
    for(let i=0;i<80;i++)x.add(String(i));
    const run=x.f.refresh();
    const turn=()=>new Promise(r=>setTimeout(r,2));
    for(let i=0;i<50 && x.calls()<81;i++)await turn();
    assert.equal(x.calls(),81);assert.ok(peak<=32);
    slow.card.title='allow';x.restore(slow);
    const extra=x.add('extra');x.restore(extra);
    await turn();assert.equal(x.calls(),82);assert.ok(extra.hidden);
    release();await run;
    assert.equal(x.calls(),83);assert.equal(slow.hidden,false);
    x.f.close();
});
test('a saturated grid starts exactly one more check when one of 32 slots is freed',async()=>{
    const releases=[];
    const x=fixture(()=>new Promise(resolve=>releases.push(resolve)));
    for(let i=0;i<40;i++)x.add(String(i));
    const run=x.f.refresh(),turn=()=>new Promise(r=>setTimeout(r,2));
    for(let i=0;i<60 && releases.length<32;i++)await turn();
    await turn();assert.equal(releases.length,32);
    releases[12]({hidden:false});
    for(let i=0;i<60 && releases.length<33;i++)await turn();
    await turn();assert.equal(releases.length,33);
    x.f.close();await run;
    for(const resolve of releases)resolve({hidden:false});
    assert.equal(x.calls(),33);
});
test('closing a grid while a reply is pending wakes the drain and ignores the late decision',async()=>{
    let release;
    const x=fixture(()=>new Promise(r=>release=r)),a=x.add('late');
    const run=x.f.refresh();await new Promise(r=>setTimeout(r,1));
    x.f.close();await run;release({hidden:true});await new Promise(r=>setTimeout(r,1));
    assert.equal(a.hidden,false);
});
test('real feed pipeline restores blocked and allowed posts without repeating engine calls',async()=>{
    const x=fixture(),a=x.add('a'),b=x.add('b','allow');
    await x.f.refresh();assert.equal(x.calls(),2);
    x.remove(a);x.remove(b);assert.equal(x.retired(),1);assert.equal(x.history.size,0);
    assert.equal(x.s.count(),1);
    const copy=x.add('a');x.add('b','allow');await x.f.refresh();
    assert.equal(copy.hidden,true);assert.equal(x.calls(),2);assert.equal(x.s.count(),1);
    copy.card.title='edited';await x.f.refresh();assert.equal(copy.hidden,false);assert.equal(x.calls(),3);
    copy.card.title='hide';await x.f.refresh();assert.equal(x.calls(),4);
    await x.replace();assert.equal(x.calls(),6);assert.equal(copy.hidden,false);assert.equal(x.s.count(),0);
    await x.f.retry();assert.equal(x.calls(),8);x.route();await x.f.refresh();assert.equal(x.calls(),10);
});
test('stale async result after an edit is discarded before history or caching',async()=>{
    const x=fixture(),a=x.add('a');
    x.change(()=>a.card.title='ok');await x.f.refresh();
    assert.equal(x.s.count(),0);assert.equal(x.calls(),2);assert.equal(a.hidden,false);
    a.card.title='hide';await x.f.refresh();assert.equal(x.calls(),3);assert.equal(a.hidden,true);
});
test('returning hidden nodes stay out of the grid while waiting, changed content is still checked',async()=>{
    const x=fixture(),a=x.add('a');await x.f.refresh();
    x.remove(a);a.card.title='edited';x.restore(a);
    assert.equal(a.hidden,true);
    await x.f.refresh();assert.equal(a.hidden,false);
    a.card.title='hide';await x.f.refresh();x.remove(a);a.card={id:'new',title:'visible'};
    x.restore(a);assert.equal(a.hidden,false);await x.f.refresh();assert.equal(a.hidden,false);
});
test('replaced groups advance both columns and keep the next loader at the tallest bottom',()=>{
    class Element{
        constructor(name){this.localName=name;this.classList={contains:c=>c===this.cls};}
    }
    const memory=vm.runInNewContext(source('reddit-columns')+';redditGridMemory()', {Element});
    const feed=new Element('shreddit-feed'),group=new Element('faceplate-batch');
    const marker=new Element('div');marker.cls='virtualized-placeholder';
    const swap=(old,added)=>({type:'childList',target:feed,removedNodes:old,addedNodes:added,nextSibling:null,previousSibling:null});
    memory.sizes.set(group,[900,1420]);
    memory.changes([swap([group],[marker])],feed);
    memory.sizes.delete(group);
    const heights=[450,170];assert.equal(memory.reserve(marker,heights).top,170);
    assert.deepEqual(heights,[1350,1590]);assert.equal(Math.max(...heights),1590);
    const resized=[0,0,0];memory.reserve(marker,resized);assert.deepEqual(resized,[773,773,773]);
    const a=new Element('article');
    memory.remember(a,'t3_a',1,123,2,true);
    assert.equal(memory.column(a,'t3_a',2),1);assert.equal(memory.column(a,'t3_b',2),null);
    memory.changes([swap([a],[]),swap([],[marker])],feed);
    assert.equal(memory.reserve(marker,heights).column,1);assert.deepEqual(heights,[1350,1713]);
    a.cls='ff-filtered';memory.changes([swap([a],[marker])],feed);
    memory.reserve(marker,heights);assert.deepEqual(heights,[1350,1713]);
    memory.changes([swap([new Element('hr')],[marker])],feed);
    memory.reserve(marker,heights);assert.deepEqual(heights,[1350,1713]);
    memory.changes([swap([group],[marker])],feed);assert.equal(memory.reserve(marker,heights),null);
    // Two simultaneous gaps can be filled in reverse order.
    const second=new Element('div');second.cls='virtualized-placeholder';
    const gap1=new Element('span'),gap2=new Element('span');
    a.cls='';memory.sizes.set(group,[700,300]);
    memory.changes([{...swap([group],[]),nextSibling:gap1},{...swap([a],[]),nextSibling:gap2},
        {...swap([],[second]),nextSibling:gap2},{...swap([],[marker]),nextSibling:gap1}],feed);
    const h=[0,0];memory.reserve(second,h);assert.deepEqual(h,[0,123]);
    memory.reserve(marker,h);assert.deepEqual(h,[700,423]);
});
test('motion distinguishes scroll, displacement, input and recycled anchors without exporting IDs',()=>{
    const events=[],listeners=new Map();let tick,t=0,top=200;
    let placed=false;
    const node={id:'secret',classList:{contains:key=>key==='ffr-card' && placed},isConnected:true,querySelector:()=>null,closest:()=>node,querySelectorAll:()=>[],
        getBoundingClientRect:()=>({top,left:80,width:400})};
    const env={document:{elementFromPoint:()=>node,documentElement:{scrollHeight:5000},
        addEventListener:(n,f)=>listeners.set(n,f),removeEventListener:n=>listeners.delete(n)},
        location:{href:'private-url'},siteFor:()=>true,scrollY:0,innerWidth:900,innerHeight:800,
        setInterval:fn=>{tick=fn;return 1},clearInterval:()=>tick=null};
    const counts={layouts:0,hiddenRemoved:0,restored:0,blocked:0,anchorComparisons:0,noAnchorSamples:0};
    const motion=vm.runInNewContext(source('reddit-motion')+';redditMotion',env)(
        (name,data)=>events.push({name,...data}),()=>counts,()=>t);
    tick();listeners.get('wheel')({type:'wheel',isTrusted:true});top-=100;env.scrollY+=100;t+=150;tick();
    assert.equal(events.length,0);placed=true;top+=50;t+=150;tick();assert.equal(events[0].dy,50);
    assert.equal(events[0].placedBefore,false);assert.equal(events[0].placedAfter,true);
    assert.equal(events[0].inputAgeMs,300);node.id='different';tick();assert.equal(events[1].name,'anchor-lost');
    motion.reset();top+=90;tick();assert.equal(events.length,2);
    assert.equal(counts.anchorComparisons,2);env.document.elementFromPoint=()=>null;tick();
    assert.equal(counts.noAnchorSamples,1);
    assert.doesNotMatch(JSON.stringify(events),/secret|private-url|different/);
    motion.close();assert.equal(tick,null);assert.equal(listeners.size,0);
});
test('trusted Home times frame delivery separately from timers and cancels on reset or close',()=>{
    const events=[],listeners=new Map(),frames=new Set();let t=0;
    const env={document:{addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:k=>listeners.delete(k)},
        location:{},siteFor:()=>true,scrollY:22000,innerHeight:800,
        setInterval:()=>1,clearInterval(){},requestAnimationFrame(fn){frames.add(fn);return fn;},
        cancelAnimationFrame:fn=>frames.delete(fn)};
    const counts={cacheHits:0,layouts:0};
    const motion=vm.runInNewContext(source('reddit-motion')+';redditMotion',env)(
        (name,data)=>events.push({name,...data}),()=>counts,()=>t);
    function frame(ms){t+=ms;const [fn]=frames;frames.delete(fn);fn();}
    const key=(isTrusted=true)=>listeners.get('keydown')({type:'keydown',key:'Home',isTrusted});
    key(false);assert.equal(frames.size,0);
    key();frame(12);env.scrollY=0;frame(104);counts.layouts++;counts.gridMs=300;frame(5400);
    assert.equal(events.length,1);assert.equal(events[0].firstFrameMs,12);
    assert.equal(events[0].atTopMs,116);assert.equal(events[0].maxFrameGapMs,5400);
    assert.equal(events[0].gridMs,300);assert.equal(frames.size,0);
    env.scrollY=9000;key();motion.reset();assert.equal(frames.size,0);
    key();motion.close();assert.equal(frames.size,0);
});
