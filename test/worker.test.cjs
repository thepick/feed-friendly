const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../src/patterns.js','utf8');
const rules=Array.from({length:35},(_,i)=>({action:'block',field:'title',pattern:'term'+i+'!'}));
test('one completed result per post, no per-rule progress backlog',()=>{
    const messages=[],self={postMessage:m=>messages.push(m)};
    vm.runInNewContext(source+'\npatternWorker()', {self});
    messages.length=0;
    self.onmessage({data:{rules,fields:{title:['nothing']}}});
    self.onmessage({data:{fields:{title:['term34!']}}});
    assert.equal(messages.length,2);
    assert.equal(messages[1].match,rules[34]);
});
function harness(){
    let clock=0;
    const workers=[],timers=new Map();
    class Worker {
        constructor(){workers.push(this);}
        postMessage(data){this.sent=data;}
        terminate(){this.terminated=true;}
        reply(data){this.onmessage({data});}
    }
    const create=vm.runInNewContext(source+'\npatternQueue',{browser:{runtime:{getURL:n=>n}},Worker,
        performance:{now:()=>clock},setTimeout:(fn,ms)=>{timers.set(fn,ms);return fn},clearTimeout:id=>timers.delete(id)});
    const stats={completed:0,timeouts:0};
    const queue=create(rules,750,stats);
    const fire=(late=0)=>{
        assert.equal(timers.size,1);
        const [fn,ms]=timers.entries().next().value;
        timers.delete(fn);clock+=ms+late;fn();return ms;
    };
    return {queue,workers,timers,fire,stats,advance:ms=>clock+=ms};
}
test('startup, late delivery and close cancel all obsolete deadlines',async()=>{
    const {queue,workers,timers,fire}=harness();
    const a=queue.run({title:['a']}),b=queue.run({title:['b']});
    assert.equal(workers[0].sent,undefined);
    workers[0].reply({ready:true});
    assert.equal(fire(300),750);
    workers[0].reply({match:rules[1]});
    assert.equal((await a).match,rules[1]);
    assert.equal(workers[0].sent.fields.title[0],'b');
    queue.close();assert.equal((await b).error,'Retired revision');
    workers[0].reply({});queue.retry();
    assert.equal((await queue.run({})).error,'Retired revision');
    assert.equal(timers.size,0);
});
test('runaway jobs are terminated, repeated timeouts bounded and stale replies ignored',async()=>{
    const {queue,workers,fire,timers}=harness();
    const jobs=[queue.run({}),queue.run({}),queue.run({})];
    workers[0].reply({ready:true});assert.equal(fire(),750);assert.ok(fire()<=50);
    assert.equal(workers[0].terminated,true);
    assert.equal(workers.length,2);
    workers[0].reply({match:rules[0]});
    workers[1].reply({ready:true});fire();fire();
    for(const job of jobs){const result=await job;assert.equal(result.error,'Pattern timeout');assert.equal(result.rule,undefined);}
    assert.equal(workers.length,2);assert.equal(timers.size,0);
    queue.retry();const next=queue.run({});workers[2].reply({ready:true});workers[2].reply({});
    assert.equal((await next).error,undefined);queue.close();
});
test('late startup and a near-deadline reply get one chance to drain',async()=>{
    const {queue,workers,fire,timers,stats}=harness();
    const job=queue.run({});
    assert.equal(fire(1000),5000);
    workers[0].reply({ready:true});
    assert.equal(fire(10),750);
    workers[0].reply({});
    assert.equal((await job).error,undefined);
    assert.deepEqual(stats,{completed:1,timeouts:0});
    assert.equal(timers.size,0);
    queue.close();
});
test('startup and execution share a bounded cooldown and recover on a later post',async()=>{
    const {queue,workers,fire,advance,stats}=harness();
    const startup=queue.run({}),next=queue.run({});
    fire();fire();
    assert.equal((await startup).error,'Pattern worker startup timeout');
    workers[1].reply({ready:true});fire();fire();
    assert.equal((await next).error,'Pattern timeout');
    advance(29999);
    assert.equal((await queue.run({})).error,'Pattern timeout');
    advance(1);
    const after=queue.run({});workers[2].reply({ready:true});workers[2].reply({});
    assert.equal((await after).error,undefined);
    assert.deepEqual(stats,{completed:1,timeouts:2});
    queue.close();
});
