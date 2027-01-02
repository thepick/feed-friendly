const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const read=name=>fs.readFileSync(__dirname+'/../src/'+name+'.js','utf8');
function startup(get,failApply=false){
    const timers=[],events=[],toasts=[],applied=[];
    const app=read('app');
    const context={saved:undefined,browser:{storage:{local:{get}}},validatedSettings:x=>x,initialSettings:()=>({}),
        debug:{event:e=>events.push(e)},toast:e=>toasts.push(e),
        setTimeout:(fn,ms)=>{assert.equal(ms,300);return timers.push(fn);},
        apply(s){context.saved=s;if(failApply)throw Error('layout');applied.push(s.revision);}};
    vm.runInNewContext(read('storage')+app.slice(app.indexOf('    let startupRetry;'),app.indexOf('    async function commit(')),context);
    return {sync:context.sync,timers,events,toasts,applied,context};
}
const record=revision=>({preferences:{revision,state:{}}});
test('concurrent startup failures share a single read retry without focus or writes',async()=>{
    let attempts=0;
    const a=startup(async()=>{if(++attempts<3)throw Error('temporary');return record(7);});
    await Promise.all([a.sync(),a.sync()]);
    assert.equal(a.timers.length,1);assert.deepEqual(a.toasts,[]);
    a.timers.shift()();await new Promise(setImmediate);
    assert.deepEqual(a.applied,[7]);assert.equal(attempts,3);assert.deepEqual(a.toasts,[]);
});
test('permanent failure stops after one retry, invalid records and layout errors never retry',async()=>{
    const a=startup(async()=>{throw Error('offline');});
    await a.sync();a.timers.shift()();await new Promise(setImmediate);
    assert.equal(a.timers.length,0);assert.equal(a.toasts.length,1);assert.deepEqual(a.applied,[]);
    for(const fail of [false,true]){
        const b=startup(async()=>record(fail?1:-1),fail);
        await b.sync();
        assert.equal(b.context.saved,undefined);assert.equal(b.timers.length,0);
        assert.deepEqual(b.events,[fail?'settings-apply-failed':'settings-invalid']);
    }
});
test('a successful settings change supersedes pending retry and delayed older reads',async()=>{
    let n=0,resolve;
    const a=startup(async()=>{
        if(++n===1)throw Error('temporary');
        return n===2?new Promise(done=>{resolve=done;}):record(9);
    });
    await a.sync();const delayed=a.sync();await a.sync();
    a.timers.shift()();resolve(record(8));await delayed;
    assert.equal(n,3);assert.deepEqual(a.applied,[9]);assert.deepEqual(a.toasts,[]);
});
