// Exercise the shipped coordinator and Dropbox file format with a synthetic clock and atomic rev checks.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const src='lists matcher patterns backup reddit bluesky inoreader x x-rules sites engine layout settings sync-merge sync dropbox-store';
const {initialSettings,syncDocument,dropboxStore,makeSync}=Function(src.split(' ').map(n=>
    fs.readFileSync(__dirname+'/../src/'+n+'.js','utf8')).join('\n')+
    '\nreturn {initialSettings,syncDocument,dropboxStore,makeSync};')();
const id='dropbox:dbid:fixture';
const day=86400000;
const start=Date.UTC(2026,0,1);
const settings=word=>{
    const state=initialSettings();
    state.shared.blocklist=[word];
    return state;
};
const text=word=>JSON.stringify(syncDocument(settings(word)));
const word=doc=>JSON.parse(doc).rules.shared.blocklist[0];
function fixture(){
    const f={time:start,writes:0,reads:0,file:null,conflicts:0};
    const clock=()=>f.time;
    const link={async transfer(account,signal,upload){
        assert.equal(account,id);
        assert.ok(!signal?.aborted);
        if(!upload){f.reads++;return structuredClone(f.file);}
        if(upload.rev!==(f.file?.rev??'root')){
            f.conflicts++;
            throw Object.assign(Error('conflict'),{code:'stale'});
        }
        const rev=(++f.writes).toString(16).padStart(12,'0');
        f.file={rev,bytes:upload.bytes};
        return rev;
    }};
    f.store=dropboxStore(link,id,clock);
    f.raw=()=>JSON.parse(new TextDecoder().decode(f.file.bytes));
    f.set=term=>f.store.write(id,f.file?.rev??'root',text(term));
    f.policy=days=>f.store.retention(id,f.file.rev,days);
    f.device=term=>{
        const d={local:{state:settings(term),revision:1}};
        const io={now:clock,read:async()=>structuredClone(d.local),load:async()=>structuredClone(d.note),
            store:async n=>{d.note=structuredClone(n);},validate:async()=>{},
            recover:async r=>{d.recovery=structuredClone(r);},
            commit:async(r,state)=>{assert.equal(r.revision,d.local.revision);return d.local={state,revision:r.revision+1};}};
        d.restart=()=>d.sync=makeSync(io,f.store,id);
        d.restart();
        d.edit=word=>{d.local={revision:d.local.revision+1,state:settings(word)};};
        d.connect=async()=>d.sync.confirm((await d.sync.review()).id,'device');
        return d;
    };
    return f;
}
for(const days of [7,30,90])test('Daily snapshots: '+days+' days, two edits per day over 96 UTC dates',async()=>{
    const f=fixture();
    await f.set('original');
    if(days!==30)await f.policy(days);
    assert.equal(f.raw().days,days);
    for(let i=0;i<96;i++){
        f.time=start+i*day;
        await f.set('first'+i);
        f.time+=day-1;
        await f.set('last'+i);
        const raw=f.raw();
        assert.equal(word(raw.text),'last'+i);
        const expected=Array.from({length:Math.min(i+1,days)},(_,n)=>i-n);
        assert.deepEqual(raw.history.map(b=>b.time),expected.map(n=>start+n*day));
        assert.deepEqual(raw.history.map(b=>word(b.text)),expected.map(n=>n?'last'+(n-1):'original'));
    }
    const before=f.file.rev;
    f.time=start+(95+days)*day;
    assert.deepEqual(await f.store.history(id),[]);
    assert.equal(f.file.rev,before);
    assert.equal(f.raw().history.length,days); // hidden until the next successful rewrite
    await f.policy(90);
    assert.equal(f.raw().history.length,0);
    assert.equal(word(f.raw().text),'last95');
});
test('Shorten, disable, remove, reenable: never resurrect deleted/expired daily backups',async()=>{
    const f=fixture();
    await f.set('original');
    for(let n=0;n<10;n++){f.time=start+n*day;await f.set('item'+n);}
    await f.policy(7);
    assert.equal(f.raw().history.length,7);
    const [stamp]=await f.store.history(id);
    await f.store.remove(id,f.file.rev,stamp);
    await f.set('same-day');
    assert.equal(f.raw().history.length,6);
    await f.policy(0);
    f.time+=day;
    await f.set('disabled');
    assert.equal(f.raw().history.length,5);
    f.time+=7*day;
    await f.policy(30);
    assert.deepEqual(await f.store.history(id),[]);
    await f.set('new');
    assert.equal(word(f.raw().history[0].text),'disabled');
});
test('A 513-revision gap stops an offline client until explicit review, retaining both copies',async()=>{
    const f=fixture(),d=f.device('offline');
    await d.connect();
    d.edit('local');
    for(let i=1;i<=513;i++)await f.set('cloud'+i);
    assert.equal(f.raw().parents.length,512);
    const before=f.writes;
    d.restart();
    await d.sync.start();
    assert.equal(d.note.status,'missing');
    assert.equal(f.writes,before);
    const review=await d.sync.review();
    assert.equal(review.missingVersion,true);
    assert.equal(d.local.state.shared.blocklist[0],'local');
    assert.equal(word(f.raw().text),'cloud513');
    await d.sync.confirm(review.id,'remote');
    assert.equal(d.local.state.shared.blocklist[0],'cloud513');
    assert.equal(d.recovery.state.shared.blocklist[0],'local');
    assert.equal(f.writes,before);
});
test('Two writers racing on one revision never overwrite without review',async()=>{
    const f=fixture(),a=f.device('original'),b=f.device('original');
    await a.connect();await b.connect();
    a.edit('one');b.edit('two');
    await Promise.all([a.sync.saved(),b.sync.saved()]);
    assert.equal(f.conflicts,1);
    assert.equal(f.writes,2);
    assert.deepEqual([a.note.status,b.note.status].sort(),['current','review']);
    assert.equal(a.local.state.shared.blocklist[0],'one');
    assert.equal(b.local.state.shared.blocklist[0],'two');
    assert.equal(word(f.raw().text),a.note.status==='current'?'one':'two');
});
test('Restart while expired, removed backup after review and conflicting reconnect',async()=>{
    const f=fixture(),d=f.device('original');
    await d.connect();
    await d.sync.suspend('expired');
    d.edit('private');
    const count=f.reads;
    d.restart();
    await d.sync.start();
    assert.equal(f.reads,count);assert.equal(f.writes,1);
    await d.sync.resume();
    assert.equal(word(f.raw().text),'private');
    const [time]=await d.sync.history();
    const r=await d.sync.review({restore:time});
    await f.store.remove(id,f.file.rev,time);
    await assert.rejects(d.sync.confirm(r.id,'restore'),/changed/i);
    assert.equal(d.local.state.shared.blocklist[0],'private');
    assert.equal(word(f.raw().text),'private');
    await d.sync.suspend('expired');
    await f.set('other');
    d.edit('here');
    await d.sync.resume();
    assert.equal(d.note.status,'review');
    d.restart();
    await d.sync.start();
    assert.equal(d.note.status,'review');
    assert.equal(d.local.state.shared.blocklist[0],'here');
    assert.equal(word(f.raw().text),'other');
});

test('Bad backup is isolated. Expired damage no longer blocks valid current or other backups',async()=>{
    const f=fixture(),d=f.device('initial');
    await d.connect();
    await f.set('dayone');
    f.time+=day;
    await f.set('daytwo');
    const raw=f.raw();
    const goodTime=raw.history[0].time;
    const badTime=raw.history[1].time;
    raw.history[1].text='{';
    f.file={rev:'aabbccddee',bytes:new TextEncoder().encode(JSON.stringify(raw))};
    const writes=f.writes;
    assert.equal(word((await f.store.read(id)).text),'daytwo');
    assert.deepEqual(await f.store.history(id),[goodTime]);
    assert.equal(word(await f.store.backup(id,goodTime)),'dayone');
    await assert.rejects(f.store.backup(id,badTime));
    await d.sync.saved();
    assert.equal(d.note.status,'historyDamage');
    assert.equal(d.local.state.shared.blocklist[0],'initial');
    await assert.rejects(f.set('unreviewed'),{code:'historyDamage'});
    const r=await d.sync.review({restore:goodTime});
    assert.deepEqual(Object.keys(r.choices),['localRestore']);
    await d.sync.cancel();
    assert.equal(f.writes,writes);
    f.time=start+30*day;
    assert.deepEqual(await f.store.history(id),[goodTime]);
    assert.equal((await f.store.read(id)).invalid,0);
    assert.equal(f.writes,writes);
    f.time+=day;
    assert.deepEqual(await f.store.history(id),[]);
});
test('Cleanup needs confirmation of the same revision, never overwrites current or valid entries',async()=>{
    const f=fixture(),d=f.device('good');
    await d.connect();
    await f.set('changed');
    const raw=f.raw();
    raw.history.unshift(null);
    raw.history.push({time:'bad',until:123,text:'invalid'});
    f.file={rev:'aabbccdde1',bytes:new TextEncoder().encode(JSON.stringify(raw))};
    const good=raw.history[1];
    const info=await d.sync.historyDetails();
    assert.equal(info.invalid,2);
    assert.deepEqual(info.dates,[good.time]);
    f.file.rev='aabbccdde2';
    await assert.rejects(d.sync.repair(info.ticket),{code:'stale'});
    const next=await d.sync.historyDetails();
    await d.sync.cancel();
    await assert.rejects(d.sync.repair(next.ticket));
    assert.equal(f.writes,2);
    const last=await d.sync.historyDetails();
    await d.sync.repair(last.ticket);
    assert.equal(f.writes,3);
    assert.deepEqual(f.raw().history,[good]);
    assert.equal(f.raw().text,raw.text);
    assert.deepEqual(d.local.state,settings('good'));
    await assert.rejects(d.sync.repair(last.ticket));
});
test('Ambiguous daily entries are quarantined together without hiding another date',async()=>{
    const f=fixture();
    await f.set('initial');await f.set('first');
    f.time+=day;await f.set('second');
    const raw=f.raw();
    raw.history.push({...raw.history[0],text:text('duplicate')});
    f.file={rev:'aabbccdde3',bytes:new TextEncoder().encode(JSON.stringify(raw))};
    assert.deepEqual(await f.store.history(id),[start]);
    assert.equal((await f.store.read(id)).invalid,2);
    await assert.rejects(f.store.backup(id,start+day));
    const info=await f.device('empty').sync.historyDetails();
    assert.equal(info.ticket,undefined);
    assert.equal(info.ambiguous,2);
    await assert.rejects(f.store.repair(id,f.file.rev,2),{code:'historyDamage'});
    assert.deepEqual(f.raw(),raw);
});
