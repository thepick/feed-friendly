const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {arrivalOrder,rollTail}=Function(fs.readFileSync(__dirname+'/../src/chronology.js','utf8')+
    '\nreturn {arrivalOrder,rollTail}')();
function replay(limit,values,lock=0){
    const cards=[],stamp=k=>k;
    let visual=[];
    for(const wave of values){
        const n=cards.length;
        const protectedCards=visual.slice(0,lock);
        cards.push(...wave.map(time=>time===null?undefined:{time}));
        const from=rollTail(cards,n,cards.length,limit,stamp,k=>!protectedCards.includes(k),k=>{
            assert(!protectedCards.includes(k));
        });
        visual=arrivalOrder(cards,stamp,limit,visual,from);
        assert.deepEqual(visual,arrivalOrder(cards,stamp,limit));
        assert.deepEqual(visual.slice(0,protectedCards.length),protectedCards);
        assert.deepEqual(new Set(visual),new Set(cards));
    }
    return visual.map(k=>k?.time);
}
test('all release schedules for the six dated posts below the screen',()=>{
    const times=[-1200,-7200,-56,-900,-1320,-1320];
    for(let mask=0;mask<32;mask++){
        const waves=[[]];
        for(const [i,t] of times.entries()){
            if(i && mask & (1<<(i-1)))waves.push([]);
            waves.at(-1).push(t);
        }
        for(const limit of [6,30])assert.deepEqual(replay(limit,waves),[-56,-900,-1200,-1320,-1320,-7200]);
    }
});
test('anchor is the end of the visible projection, even in a different native slot',()=>{
    assert.deepEqual(replay(6,[[2,8,1,9],[15,4],[17]],2),[9,8,17,15,4,2,1]);
});
test('thread and date barriers stay in place and missing group members prevent a join',()=>{
    assert.deepEqual(replay(6,[[2,8,null,1],[15]]),[8,2,undefined,15,1]);
    const cards=[{time:2},{time:1}],key=x=>x;
    arrivalOrder(cards,key);
    cards.shift();cards.push({time:5});
    assert.equal(rollTail(cards,1,2,6,key,()=>true,()=>assert.fail()),1);
});
test('bounded timeline event keys and ties survive longer feeds',()=>{
    const waves=Array.from({length:70},(_,i)=>[2111111111111111111n+BigInt(i)]);
    assert.equal(replay(6,waves).length,70);
    const cards=[{time:1},{time:1},{time:2}],key=x=>x;
    arrivalOrder(cards.slice(0,2),key);
    rollTail(cards,2,3,6,key,()=>true,()=>{});
    const order=arrivalOrder(cards,key);
    assert.equal(order[1],cards[0]);
    assert.equal(order[2],cards[1]);
});

test('separately virtualized Reddit sections cannot exchange slots',()=>{
    const a={},b={},key=x=>x;
    const cards=[{time:2,parent:a},{time:1,parent:a}];
    arrivalOrder(cards,key);
    cards.push({time:4,parent:b},{time:3,parent:b});
    assert.equal(rollTail(cards,2,4,30,key,()=>true,()=>assert.fail()),2);
    assert.deepEqual(arrivalOrder(cards,key),cards);
});

test('focused cards and playing media protect the preceding projection',()=>{
    const safe=Function(fs.readFileSync(__dirname+'/../src/chronology.js','utf8')+'\nreturn canRepack')();
    const node=(focus,...paused)=>({matches:s=>s===':focus-within' && focus,
        querySelectorAll:()=>paused.map(paused=>({paused}))});
    assert(safe(node(false)));
    assert(safe(node(false,true)));
    assert(!safe(node(false,true,false)));
    assert(!safe(node(true)));
    const items=[{time:2},{time:4},{time:3},{time:1}],key=x=>x;
    const before=arrivalOrder(items,key);
    items.push({time:9});
    let released=[];
    const prefix=rollTail(items,4,5,30,key,v=>safe(node(v.time===2)),v=>released.push(v.time));
    assert.deepEqual(released,[1]);
    const result=arrivalOrder(items,key,30,before,prefix);
    assert.deepEqual(result.map(x=>x.time),[4,3,2,9,1]);
    assert.deepEqual(arrivalOrder(items,key),result);
});

test('first dated paint, first scroll, restored offsets and feed teardown',()=>{
    let now=0;
    const listeners=new Set();
    const context={innerHeight:900,scrollY:0,performance:{now:()=>now},window:{
        addEventListener(name,fn,options){
            assert.equal(name,'scroll');assert.equal(options.passive,true);listeners.add(fn);
        },
        removeEventListener(name,fn){listeners.delete(fn);}
    }};
    const feed={getBoundingClientRect:()=>({top:100})};
    const viewport=require('node:vm').runInNewContext(
        fs.readFileSync(__dirname+'/../src/chronology.js','utf8')+';feedViewport()',context);
    viewport.start();
    now=5000;viewport.dated();
    now=5999;viewport.dated();
    assert.equal(viewport.edge(feed),-Infinity);
    now=6000;assert.equal(viewport.edge(feed),800);
    assert.equal(listeners.size,0);
    viewport.start();viewport.dated();
    assert.equal(viewport.edge(feed),-Infinity);
    context.scrollY=10;
    for(const fn of listeners)fn();
    context.scrollY=0;
    assert.equal(viewport.edge(feed),800);
    assert.equal(listeners.size,0);
    context.scrollY=100;viewport.start();context.scrollY=0;
    assert.equal(viewport.edge(feed),800);
    viewport.start();assert.equal(listeners.size,1);
    viewport.stop();assert.equal(listeners.size,0);
});
test('extended Reddit lookback reaches older runs without splitting the 256 card budget',()=>{
    function merge(sizes){
        const cards=[],stamp=x=>x;
        for(const size of sizes){
            const start=cards.length;
            for(let i=0;i<size;i++)cards.push({time:500-cards.length});
            arrivalOrder(cards,stamp,128,cards,start);
        }
        const start=cards.length;
        cards.push({time:501});
        const from=rollTail(cards,start,cards.length,128,stamp,()=>true,()=>{},256);
        const result=arrivalOrder(cards,stamp,128,cards,from);
        assert.equal(result[from].time,501);
        assert.equal(cards.at(-1).batch.size,cards.length-from);
        assert.deepEqual(result,arrivalOrder(cards,stamp,128));
        return from;
    }
    assert.equal(merge([50,77,128]),0);
    assert.equal(merge([51,77,128]),51);
});

test('a partial group at the 256-card boundary leaves complete later pages eligible',()=>{
    const memory=Function(['chronology','reddit-columns'].map(name=>
        fs.readFileSync(__dirname+'/../src/'+name+'.js','utf8')).join('\n')+
        '\nreturn redditGridMemory({dated(){}})')();
    const parent={},native=[];
    let visual=[];
    for(let i=0;i<300;i++){
        const id=String(i),post={id,getAttribute:()=>new Date(1000*i).toISOString(),matches:()=>false};
        const node={localName:'article',classList:{contains:()=>false},querySelector:()=>post};
        native.push({id,node,parent});
        if(native.length%100===0)visual=memory.feedOrder(native,[],0);
    }
    const prefix=visual.slice(0,100);
    assert.equal(memory.reconcile(native,visual,44,300),true);
    assert.deepEqual(visual.slice(0,100),prefix);
    assert.deepEqual(visual.slice(100),native.slice(100).reverse());
    assert.deepEqual(memory.feedOrder(native,[],0),visual);
});
