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
