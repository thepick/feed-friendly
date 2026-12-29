const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
function session(rules=[{pattern:'sample'}],bundle=false){
    let connect,now=0;
    const workers=[],timers=new Map(),responses=[];
    const clock={performance:{now:()=>now},setTimeout:(fn,ms)=>{timers.set(fn,now+ms);return fn;},clearTimeout:fn=>timers.delete(fn)};
    class Worker{
        constructor(){workers.push(this);}
        postMessage(data){this.last=data;}
        terminate(){this.dead=true;}
        reply(data){this.onmessage({data});}
    }
    const runtime={getURL:n=>n,id:'test',onConnect:{addListener:f=>connect=f}};
    const source=name=>fs.readFileSync(__dirname+'/../src/'+name+'.js','utf8');
    vm.runInNewContext(source('worker-host'),{browser:{runtime},Worker,...clock});
    function patternPort(onDisconnect){
        let send,disconnect;
        const proxy={postMessage:data=>send(data),terminate:()=>disconnect()};
        connect({name:'patterns',sender:{id:'test'},onMessage:{addListener:f=>send=f},
            onDisconnect:{addListener:f=>disconnect=f},disconnect:()=>onDisconnect(proxy),
            postMessage:data=>responses.push(()=>proxy.onmessage({data}))});
        const w=workers.at(-1);
        w.drop=()=>{disconnect();onDisconnect(proxy);};
        w.breakSend=()=>{send=()=>{throw Error('port disconnected');};};
        return proxy;
    }
    const make=vm.runInNewContext(source('patterns')+'\npatternQueue',{browser:{runtime},patternPort,...clock});
    const stats={completed:0,timeouts:0};
    const q=make(rules,750,stats,bundle);
    function stall(ms){
        now+=ms;
        while(true){
            const ready=[...timers].find(([fn,due])=>due<=now);
            if(!ready)return;
            timers.delete(ready[0]);ready[0]();
        }
    }
    function advance(ms){
        while(ms>500){stall(500);ms-=500;}
        stall(ms);
    }
    return {workers,q,stats,advance,stall,deliver:()=>responses.shift()(),timers,responses};
}
test('bundled replies preserve legacy dispatch order across windows, including a final single',async()=>{
    for(const bundle of [false,true]){
        const {workers,q,stats,deliver,advance,responses,timers}=session(undefined,bundle);
        const jobs=Array.from({length:17},(_,id)=>q.run({id}));
        const w=workers[0];w.reply({ready:true});deliver();
        for(let i=0;i<17;i++){
            assert.equal(w.last.fields.id,i);
            advance(i%3);w.reply({slot:i});
            if(!bundle || i%8===7 || i===16)deliver();
            assert.equal(responses.length,0);
        }
        assert.deepEqual((await Promise.all(jobs)).map(x=>x.slot),jobs.map((_,i)=>i));
        assert.equal(stats.bundled||0,bundle?16:0);assert.equal(stats.completed,17);
        assert.equal(timers.size,0);q.close();
    }
});
test('warm Reddit port groups same-turn jobs, keeps window size and cancels before dispatch',async()=>{
    const {workers,q,deliver,stats,timers}=session(undefined,true);
    const first=q.run({id:0}),w=workers[0];
    w.reply({ready:true});deliver();w.reply({});deliver();await first;
    const jobs=Array.from({length:10},(_,i)=>q.run({id:i+1}));
    assert.equal(stats.windows,1);await Promise.resolve();
    for(let i=1;i<=10;i++){
        assert.equal(w.last.fields.id,i);w.reply({slot:i});
        if(i===8 || i===10)deliver();
    }
    assert.equal(stats.windows,3);
    assert.deepEqual((await Promise.all(jobs)).map(x=>x.slot),jobs.map((_,i)=>i+1));
    const extra=q.run({id:11});q.close();
    assert.equal((await extra).error,'Retired revision');assert.equal(stats.windows,3);
    assert.equal(timers.size,0);
});
test('partial flush preserves the slow job deadline and retries only unacknowledged jobs',async()=>{
    for(const expire of [true,false]){
        const {workers,q,deliver,advance,responses,timers}=session(undefined,true);
        const jobs=[1,2,3,4].map(id=>q.run({id}));
        const w=workers[0];w.reply({ready:true});deliver();
        w.reply({slot:1});w.reply({slot:2});advance(24);assert.equal(responses.length,0);
        advance(1);deliver();
        assert.equal((await jobs[1]).slot,2);
        if(expire){
            advance(724);assert.ok(!w.dead);advance(1);assert.ok(w.dead);deliver();
            assert.equal((await jobs[2]).error,'Pattern timeout');
        }else{w.reply({slot:3});w.drop();}
        const next=workers[1];next.reply({ready:true});deliver();assert.ok(next.last.rules);
        if(!expire){assert.equal(next.last.fields.id,3);next.reply({slot:3});}
        assert.equal(next.last.fields.id,4);next.reply({slot:4});deliver();
        assert.equal((await jobs[3]).slot,4);assert.equal(timers.size,0);q.close();
    }
});
test('bundle returns earlier successes before invalid rule failure',async()=>{
    const {workers,q,deliver,timers}=session(undefined,true);
    const jobs=[1,2,3].map(id=>q.run({id}));
    const w=workers[0];w.reply({ready:true});deliver();
    w.reply({slot:1});w.reply({error:'Invalid pattern'});deliver();
    assert.equal((await jobs[0]).slot,1);
    for(const job of jobs.slice(1))assert.equal((await job).error,'Invalid pattern');
    assert.equal(timers.size,0);q.close();
});
test('a busy page can collect queued results after a long stall, in order and at most eight ahead',async()=>{
    const {workers,q,stats,stall,deliver,timers}=session();
    const jobs=Array.from({length:120},(_,id)=>q.run({id}));
    const w=workers[0];
    w.reply({ready:true});deliver();
    for(let base=0;base<120;base+=8){
        for(let id=base;id<base+8;id++){
            assert.equal(w.last.fields.id,id);
            assert.equal(!!w.last.rules,id===0);
            w.reply({slot:id});
        }
        assert.equal(w.last.fields.id,base+7);
        if(!base){stall(7000);stall(100);}
        for(let id=base;id<base+8;id++){
            deliver();assert.equal((await jobs[id]).slot,id);
        }
    }
    assert.equal(stats.completed,120);assert.equal(stats.timeouts,0);
    assert.equal(timers.size,0);q.close();
});
test('a startup reply survives a long page stall and a silent port still has a wall limit',async()=>{
    const {workers,q,stats,stall,deliver,timers}=session();
    const job=q.run({});
    workers[0].reply({ready:true});stall(6100);stall(200);deliver();
    assert.equal(stats.timeouts,0);
    workers[0].reply({});stall(30000);stall(50);
    assert.equal((await job).error,'Pattern delivery timeout');
    deliver();assert.equal(stats.completed,0);
    assert.equal(timers.size,0);q.close();
});
test('expiry in the middle of a window discards only that input and reloads rules',async()=>{
    const {workers,q,stats,advance,deliver,timers}=session();
    const jobs=[1,2,3,4].map(id=>q.run({id}));
    const w=workers[0];w.reply({ready:true});deliver();
    w.reply({slot:1});assert.equal(w.last.fields.id,2);
    advance(750);assert.ok(w.dead);
    deliver();deliver();
    assert.equal((await jobs[0]).slot,1);assert.equal((await jobs[1]).error,'Pattern timeout');
    const next=workers[1];next.reply({ready:true});deliver();
    assert.ok(next.last.rules);
    for(const id of [3,4]){
        assert.equal(next.last.fields.id,id);next.reply({slot:id});deliver();
        assert.equal((await jobs[id-1]).slot,id);
    }
    assert.equal(stats.timeouts,1);assert.equal(timers.size,0);q.close();
});
test('dropped timeline check retries first with full rules and ignores the stale reply',async()=>{
    const {workers,q,stats,deliver,timers}=session();
    const first=q.run({title:['sample']});
    workers[0].reply({ready:true});deliver();
    workers[0].reply({}); // reply still in transit when the port drops
    workers[0].drop();
    const second=q.run({title:['next']});
    assert.equal(workers.length,2);
    workers[0].drop();deliver();
    assert.equal(stats.completed,0);
    workers[1].reply({ready:true});deliver();
    assert.deepEqual(workers[1].last,workers[0].last);
    assert.equal(workers[1].last.rules[0].pattern,'sample');
    workers[1].reply({match:true});deliver();
    assert.equal((await first).match,true);
    assert.equal(workers[1].last.fields.title[0],'next');
    workers[1].reply({});deliver();
    assert.equal((await second).error,undefined);
    assert.equal(stats.completed,2);assert.equal(stats.timeouts,0);
    q.close();assert.equal(timers.size,0);
});
test('a second disconnect warns once, and the next job gets its own retry',async()=>{
    const {workers,q,deliver,timers}=session();
    const first=q.run({id:1});
    let second;
    for(let i=0;i<2;i++){
        workers[i].reply({ready:true});deliver();
        if(!i)second=q.run({id:2}); // outside the interrupted window
        assert.equal(workers[i].last.fields.id,1);
        workers[i].drop();
    }
    assert.equal((await first).error,'Pattern worker disconnected');
    workers[2].drop();
    assert.equal(workers.length,4);
    workers[3].reply({ready:true});deliver();
    assert.equal(workers[3].last.fields.id,2);
    workers[3].reply({});deliver();
    assert.equal((await second).error,undefined);
    q.close();assert.equal(timers.size,0);
});
test('lost replies retry each submitted job only once and send only the active fields',async()=>{
    const rules=[{pattern:'a',field:'title'},{pattern:'b',field:'any'}];
    const {workers,q,stats,deliver,timers}=session(rules);
    const jobs=Array.from({length:8},(_,i)=>q.run({title:[String(i)],any:['b'],alt:['omit']}));
    for(let round=0;round<2;round++){
        const w=workers[round];w.reply({ready:true});deliver();
        assert.deepEqual(w.last.rules,rules);
        for(let i=0;i<8;i++){
            assert.deepEqual(Object.keys(w.last.fields),['title','any']);
            assert.equal(w.last.fields.title[0],String(i));
            assert.equal(w.last.fields.any[0],'b');
            w.reply({match:rules[1]});
        }
        w.drop();
        for(let i=0;i<8;i++)deliver();
    }
    assert.equal(workers.length,2);assert.equal(stats.completed,0);
    for(const job of jobs)assert.equal((await job).error,'Pattern worker disconnected');
    assert.equal(timers.size,0);q.close();
});
test('stale idle send reconnects and closing stops a pending retry',async()=>{
    const {workers,q,deliver,timers}=session();
    const first=q.run({});
    workers[0].reply({ready:true});deliver();workers[0].reply({});deliver();await first;
    workers[0].breakSend();
    const second=q.run({id:2});
    assert.equal(workers.length,2);assert.ok(workers[0].dead);
    workers[0].drop();workers[1].reply({ready:true});deliver();
    assert.equal(workers[1].last.fields.id,2);
    assert.ok(workers[1].last.rules);
    q.close();workers[1].drop();
    assert.equal((await second).error,'Retired revision');
    q.retry();
    assert.equal((await q.run({})).error,'Retired revision');
    assert.equal(workers.length,2);assert.equal(timers.size,0);
});
test('startup timeout after exhausted retries never replays either retired job',async()=>{
    const {workers,q,advance,deliver,timers}=session();
    const a=q.run({id:1}),b=q.run({id:2}),c=q.run({id:3});
    workers[0].drop();workers[1].drop();
    assert.equal((await a).error,'Pattern worker disconnected');
    advance(5000);
    assert.equal((await b).error,'Pattern worker startup timeout');
    assert.equal(workers.length,4);
    workers[3].reply({ready:true});deliver();
    assert.equal(workers[3].last.fields.id,3);
    workers[3].reply({});deliver();
    assert.equal((await c).error,undefined);
    q.close();assert.equal(timers.size,0);
});
test('slow feed delivery does not timeout a fast worker',async()=>{
    const {workers,q,stats,advance,deliver,timers}=session();
    const job=q.run({});
    workers[0].reply({ready:true});deliver();
    advance(12);workers[0].reply({});
    advance(1100);deliver();
    assert.equal((await job).error,undefined);
    assert.equal(stats.timeouts,0);assert.equal(stats.completed,1);
    assert.equal(stats.hostMax,12);assert.equal(stats.portMax,1112);
    q.close();assert.equal(timers.size,0);
});
test('runaway regex terminated at worker deadline, late reply ignored, second job recovers',async()=>{
    const {workers,q,advance,deliver,stats,timers}=session();
    const blocked=q.run({}),next=q.run({});
    workers[0].reply({ready:true});deliver();
    advance(749);assert.ok(!workers[0].dead);
    advance(1);assert.ok(workers[0].dead);
    workers[0].reply({match:true});deliver();
    assert.equal((await blocked).error,'Pattern timeout');
    workers[1].reply({ready:true});deliver();workers[1].reply({});deliver();
    assert.equal((await next).error,undefined);assert.equal(stats.timeouts,1);
    q.close();assert.equal(timers.size,0);
});
test('unresponsive port remains bounded and does not replay the expired post',async()=>{
    const {q,advance,workers,deliver,stats}=session();
    const job=q.run({});
    workers[0].reply({ready:true});deliver();workers[0].reply({});
    advance(5000);deliver();
    assert.equal((await job).error,'Pattern delivery timeout');
    assert.equal(stats.timeouts,1);assert.equal(workers.length,1);q.close();
});
test('a reply waiting when the host timer runs late is allowed to drain',async()=>{
    const {workers,q,advance,deliver,stats,timers}=session();
    const job=q.run({});
    workers[0].reply({ready:true});deliver();
    advance(760);
    workers[0].reply({});deliver();advance(50);
    assert.equal((await job).error,undefined);assert.equal(stats.timeouts,0);
    assert.equal(timers.size,0);q.close();
});
