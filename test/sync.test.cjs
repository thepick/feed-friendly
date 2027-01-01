const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=name=>fs.readFileSync(__dirname+'/../'+name+'.js','utf8');
const api=Function(['lists','matcher','patterns','backup','reddit','bluesky','inoreader','x','x-rules','sites','engine','layout','settings','sync-merge','sync']
    .map(name=>source('src/'+name)).join('\n')+'\n'+source('src/storage')+'\n'+source('test/sync-fixture')+
    '\nreturn {initialSettings,syncDocument,syncSettings,parseSync,mergeSync,makeSync,labDrive,storedRecord,unpackRecord,validatedSettings};')();
const {initialSettings:empty,syncDocument:doc,parseSync,mergeSync:merge}=api;
const clone=structuredClone;
const rules=(...words)=>{const s=empty();s.shared.blocklist=words;return s;};
const text=s=>JSON.stringify(doc(s,true));
test('site order opt-outs round trip locally and stay out of shared sync documents',()=>{
    const original=empty(),state=clone(original);
    for(const name of ['reddit','bluesky','x']){
        const key=name+'Layout';
        assert.equal(original[key].nativeOrder,undefined);
        state[key].nativeOrder=true;
        const record={revision:1,state},stored=api.storedRecord(record);
        assert.deepEqual(stored.state,original);
        assert.deepEqual(api.unpackRecord(stored),record);
        assert.deepEqual(api.validatedSettings(clone(state)),state);
        assert.equal(text(state),text(original));
        assert.deepEqual(api.syncSettings(parseSync(text(original)),state,true),state);
        assert.deepEqual(merge(doc(original,true),state,doc(original,true),true).state,state);
        assert.deepEqual(api.syncSettings(doc(original),state,false),state);
        for(const bad of ['yes',0,false,null]){
            const invalid=clone(state);invalid[key].nativeOrder=bad;
            assert.throws(()=>doc(invalid,true));
        }
    }
    state.inoreaderLayout.nativeOrder=true;
    assert.throws(()=>doc(state,true));
});
function fixture(seed=empty()){
    const f={now:0,writes:0,cloud:{version:1,text:seed?text(seed):null,days:30,history:[]}};
    const drive=f.drive=api.labDrive('a',async()=>clone(f.cloud),async s=>{f.writes++; f.cloud=s;},()=>f.now);
    f.device=(state=empty())=>{
        const d={record:{revision:0,state}};
        const io=d.io={
            read:async()=>clone(d.record),load:async()=>clone(d.note),store:async n=>{d.note=clone(n);},
            validate:async()=>{},recover:async r=>{d.recovery=clone(r);},
            commit:async (r,s)=>{assert.equal(r.revision,d.record.revision);return d.record={state:clone(s),revision:r.revision+1};}
        };
        d.restart=()=>{d.sync=api.makeSync(io,drive,'a');return d.sync.start();};
        d.sync=api.makeSync(io,drive,'a');
        d.accept=async(key='remote',opts)=>d.sync.confirm((await d.sync.review(opts)).id,key);
        d.save=async s=>{await io.commit(d.record,s);return d.sync.saved();};
        return d;
    };
    return f;
}
test('portable fields, layouts, Thai and site-specific filters round trip',()=>{
    const state=rules('ทดสอบ','example');
    state.bluesky.identities.allowedAccounts=['@example.com'];
    state.x.identities.blockedAccounts=['@demo'];
    state.inoreader.identities.exemptFeeds=['science'];
    state.reddit.identities.subreddits=['games'];
    state.xLayout.enabled=true;
    const remote=parseSync(text(state));
    assert.deepEqual(api.syncSettings(remote,empty(),true),state);
    assert.equal(doc(state).layouts,undefined);
    assert.deepEqual(doc(empty(),false,remote).layouts,remote.layouts);
    assert.equal(api.syncSettings(remote,empty()).xLayout.enabled,false);
    for(const extra of [{version:2},{token:'private'},{layouts:null},{rules:{}},{rules:{...remote.rules,history:[]}}])
        assert.throws(()=>parseSync(JSON.stringify({...remote,...extra})));
    assert.throws(()=>parseSync('x'.repeat(64*1024*1024+1)));
});
test('parallel appends converge and compatible removals survive',()=>{
    const base=doc(rules('a','b'));
    const a=rules('a','b','z','c'), b=rules('a','b','d');
    const result=merge(base,a,doc(b));
    assert.deepEqual(result,merge(base,b,doc(a)));
    assert.deepEqual(result.state.shared.blocklist,['a','b','d','z','c']);
    assert.deepEqual(merge(base,rules('a'),doc(b)).state,rules('a','d'));
    assert.deepEqual(merge(base,rules('b'),doc(rules('a'))).state,empty());
});
test('opposing rules, uncertain order, replacements and regex edits pause',()=>{
    const base=doc(rules('a','b')), a=rules('a','b','c'), b=rules('a','b');
    b.reddit.allowlist=['c'];
    for(const other of [b,rules('b','a'),rules('a','d')])assert.ok(merge(base,a,doc(other)).conflicts.length);
    assert.ok(merge(base,rules('a'),doc(rules('a','edited'))).conflicts.length);
    const p={field:'any',action:'block',enabled:true,pattern:'foo'};
    a.shared.patterns=[p];b.shared.patterns=[{...p,pattern:'bar'}];
    assert.ok(merge(base,a,doc(b)).conflicts.includes('shared.patterns'));
    assert.ok(merge(null,a,doc(b)).conflicts.length);
});
test('first review, cancel, stale copies and explicit initial upload',async()=>{
    const f=fixture(null), a=f.device(rules('local'));
    await a.sync.start();
    const r=await a.sync.review();
    assert.deepEqual(Object.keys(r.choices),['device']);
    await a.sync.cancel();
    await assert.rejects(a.sync.confirm(r.id,'device'));
    const old=await a.sync.review();
    await a.save(rules('new'));
    await assert.rejects(a.sync.confirm(old.id,'device'));
    assert.equal(f.writes,0);
    await a.accept('device');
    assert.equal(f.cloud.text,JSON.stringify(doc(rules('new'))));
    const b=f.device(), preview=await b.sync.review();
    await a.save(rules('last'));
    await assert.rejects(b.sync.confirm(preview.id,'remote'));
    assert.equal(b.record.revision,0);
});
test('two offline edits converge after restart without echo writes',async()=>{
    const f=fixture(rules('spoilers')), a=f.device(), b=f.device();
    await a.accept();await b.accept();
    await a.save(empty());
    f.cloud.offline=true;
    await b.save(rules('spoilers','giveaways'));
    assert.equal(b.note.status,'offline');
    f.cloud.offline=false;
    await b.restart();await a.sync.start();
    assert.deepEqual(a.record.state,rules('giveaways'));
    assert.deepEqual(a.record,b.record);
    const count=f.writes;
    await a.sync.start();await b.sync.start();
    assert.equal(f.writes,count);
});
test('in-flight burst queues only newest save and handles a lost reply',async()=>{
    const f=fixture(),a=f.device();
    await a.accept();
    const write=f.drive.write;
    let release,entered;
    const start=new Promise(r=>{entered=r;});
    f.drive.write=async(...args)=>{
        f.drive.write=write;
        await new Promise(r=>{release=r;entered();});
        return write(...args);
    };
    const pending=a.save(rules('one'));
    await start;
    const second=a.save(rules('two')),third=a.save(rules('three'));
    release();await Promise.all([pending,second,third]);
    assert.equal(f.writes,2);assert.equal(f.cloud.text,text(rules('three')));
    f.drive.write=async(...args)=>{await write(...args);throw Error('lost');};
    await a.save(rules('four'));
    assert.equal(a.note.status,'pending');
    await a.restart();
    assert.equal(f.writes,3);assert.equal(a.note.status,'current');
});
test('lost deletion receipt cannot erase a subsequent re-addition',async()=>{
    const f=fixture(rules('keep')), a=f.device();await a.accept();
    const write=f.drive.write;
    f.drive.write=async(...args)=>{await write(...args);throw Error('lost');};
    await a.save(empty());
    f.drive.write=write;
    await a.save(rules('keep'));
    assert.deepEqual(a.record.state,rules('keep'));
    assert.equal(f.cloud.text,text(rules('keep')));
});
test('a transient failure recording a confirmed deletion preserves the next edit',async()=>{
    const f=fixture(rules('keep')),a=f.device();await a.accept();
    const store=a.io.store;
    a.io.store=async n=>{
        if(n.status==='current'){a.io.store=store;throw Error('interrupted');}
        await store(n);
    };
    await a.save(empty());
    await a.save(rules('keep'));
    assert.deepEqual(a.record.state,rules('keep'));
    assert.equal(f.cloud.text,text(rules('keep')));
});
test('a peer deletion during an automatic merge is not resurrected',async()=>{
    const f=fixture(),a=f.device(),b=f.device();await a.accept();await b.accept();
    await b.save(rules('remote'));
    const write=f.drive.write;
    f.drive.write=async(...args)=>{
        f.drive.write=write;
        await b.save(empty());
        return write(...args);
    };
    await a.save(rules('local'));
    assert.deepEqual(a.record.state,rules('local'));
    assert.equal(f.cloud.text,text(rules('local')));
});
test('disconnect during review stops new writes and further reads',async()=>{
    const f=fixture(rules('a')),a=f.device(rules('b'));await a.accept('device');
    await a.io.commit(a.record,rules('b','d'));
    f.cloud.text=text(rules('b','c'));
    const r=await a.sync.review();
    let stop;
    a.io.recover=async()=>{stop=a.sync.disconnect('ask');};
    const count=f.writes;
    await assert.rejects(a.sync.confirm(r.id,'merge'));
    await stop;
    assert.equal(f.writes,count);
    let reads=0;f.drive.read=()=>{reads++;};
    await assert.rejects(a.sync.review());
    assert.equal(reads,0);
});
test('disconnect during a retention check prevents policy changes',async()=>{
    const f=fixture(),a=f.device();await a.accept();
    const read=f.drive.read;
    let stopped;
    f.drive.read=async id=>{stopped=a.sync.disconnect('ask');return read(id);};
    await assert.rejects(a.sync.retention(7));
    await stopped;
    assert.equal(f.cloud.days,30);
});
test('a longer window cannot revive expired backups',async()=>{
    const f=fixture(),a=f.device();await a.accept();await a.save(rules('today'));
    f.now=35*86400000;
    assert.deepEqual(await a.sync.history(),[]);
    await a.sync.retention(90);
    assert.deepEqual(await a.sync.history(),[]);
    await assert.rejects(a.sync.review({restore:0}));
});
test('backup days, restore, local recovery, retention and stale devices',async()=>{
    const f=fixture(rules('original')),a=f.device(),b=f.device();
    await a.accept();await b.accept();
    assert.equal(a.note.days,30);
    await a.save(rules('next'));await a.save(rules('last'));
    assert.deepEqual(await a.sync.history(),[0]);
    await a.sync.retention(90);
    await assert.rejects(b.sync.retention(7));
    f.now=86400000;
    await a.accept('restore',{restore:0});
    assert.deepEqual(a.record.state,rules('original'));
    assert.deepEqual(a.recovery.state,rules('last'));
    f.now=7*86400000;
    await a.sync.retention(7);
    assert.deepEqual(await a.sync.history(),[86400000]);
    await a.sync.retention(0);
    await a.save(rules('off'));
    assert.deepEqual(await a.sync.history(),[86400000]);
    f.now*=2;
    await a.save(rules('off again'));
    assert.deepEqual(await a.sync.history(),[]);
});
test('disconnect survives restart and unsuccessful sync, keep never sends',async()=>{
    const f=fixture(),a=f.device();await a.accept();
    f.cloud.offline=true;await a.save(rules('local'));
    await a.sync.disconnect('ask');await a.restart();
    assert.equal(await a.sync.disconnect('sync'),false);
    assert.equal(a.note.paused,true);
    f.cloud.offline=false;await a.restart();
    assert.equal(f.writes,0);
    await a.sync.disconnect('keep');await a.restart();
    assert.deepEqual(a.record.state,rules('local'));
    assert.equal(f.writes,0);
    await a.accept('device');await a.sync.disconnect('ask');await a.sync.disconnect('cancel');
    assert.equal(a.note.active,true);
    await a.sync.disconnect('ask');await a.sync.disconnect('sync');
    assert.equal(a.note.active,false);
});
test('competing writes against one snapshot cannot silently overwrite a peer',async()=>{
    const f=fixture(),a=f.device(),b=f.device();
    await a.accept();await b.accept();
    await Promise.all([a.save(rules('left')),b.save(rules('right'))]);
    assert.equal(f.writes,2);
    assert.deepEqual(parseSync(f.cloud.text).rules.shared.blocklist,['left','right']);
    await a.restart();await b.restart();
    assert.deepEqual(a.record.state,rules('left','right'));
    assert.deepEqual(b.record.state,a.record.state);
});
test('two writers with incompatible edits pause without losing a branch',async()=>{
    const f=fixture(rules('base')),a=f.device(),b=f.device();
    await a.accept();await b.accept();
    await Promise.all([a.save(rules('left')),b.save(rules('right'))]);
    assert.equal(f.writes,1);
    assert.ok([a.note.status,b.note.status].includes('review'));
    assert.deepEqual(a.record.state,rules('left'));
    assert.deepEqual(b.record.state,rules('right'));
});
test('the first layout comparison and subsequent layout opt-out preserve both copies',async()=>{
    const f=fixture(),a=f.device();
    await a.accept();
    const state=empty();state.xLayout.enabled=true;
    await a.save(state);
    assert.equal(parseSync(f.cloud.text).layouts.xLayout.enabled,false);
    await a.accept('device',{layouts:true});
    assert.equal(parseSync(f.cloud.text).layouts.xLayout.enabled,true);
    await a.accept('device',{layouts:false});
    await a.save(rules('layout off'));
    assert.equal(parseSync(f.cloud.text).layouts.xLayout.enabled,true);
    assert.equal(a.record.state.xLayout.enabled,false);
});
test('missing current file can be restored only after manual confirmation',async()=>{
    const f=fixture(rules('original')),a=f.device();await a.accept();
    await a.save(rules('new'));
    f.cloud.text=null;f.cloud.version++;
    await a.restart();
    const r=await a.sync.review({restore:0});
    assert.ok(r.missing);assert.equal(f.cloud.text,null);
    await a.sync.confirm(r.id,'restore');
    assert.deepEqual(a.record.state,rules('original'));
    assert.equal(f.cloud.text,text(rules('original')));
});
test('missing, damaged, invalid pattern, full and wrong-account copies never replace local rules',async()=>{
    const f=fixture(),a=f.device();await a.accept();
    f.cloud.full=true;await a.save(rules('safe'));
    assert.equal(a.note.status,'full');
    f.cloud.full=false;f.cloud.text=null;await a.restart();
    assert.equal(a.note.status,'missing');
    f.cloud.text='{';await a.restart();await assert.rejects(a.sync.review());
    f.cloud.text=text(rules('unsafe'));a.io.validate=async()=>{throw Error('pattern');};
    await a.restart();await assert.rejects(a.sync.review());
    await assert.rejects(api.makeSync(a.io,f.drive,'b').review());
    assert.deepEqual(a.record.state,rules('safe'));assert.equal(f.writes,0);
});

test('corrupt or newer remote stays intact through reviewed local-only recovery',async()=>{
    for(const broken of ['{','{"version":2}']){
        const f=fixture(rules('backup')),a=f.device();await a.accept();
        await a.save(rules('mine'));
        f.cloud.text=broken;f.cloud.version++;
        await a.restart();
        assert.equal(a.note.status,'damaged');
        const r=await a.sync.review({restore:0});
        assert.deepEqual(Object.keys(r.choices),['localRestore']);
        await a.sync.cancel();
        assert.deepEqual(a.record.state,rules('mine'));
        await a.accept('localRestore',{restore:0});
        assert.equal(a.note.active,false);
        assert.deepEqual(a.record.state,rules('backup'));
        assert.deepEqual(a.recovery.state,rules('mine'));
        assert.equal(f.cloud.text,broken);
    }
});
test('backup removal must match its reviewed snapshot, separate from disconnect',async()=>{
    const f=fixture(rules('old')),a=f.device();await a.accept();await a.save(rules('now'));
    const preview=await a.sync.removePreview(0);
    await assert.rejects(a.sync.remove('stale'));
    assert.deepEqual(await a.sync.history(),[0]);
    const again=await a.sync.removePreview(0);
    await a.sync.remove(again.id);
    assert.deepEqual(await a.sync.history(),[]);
    assert.equal(a.note.active,true);
    assert.equal(f.cloud.text,text(rules('now')));
    await assert.rejects(a.sync.remove(preview.id));
});
test('an expired session cannot send until explicitly reconnected, even after restart',async()=>{
    const f=fixture(),a=f.device();await a.accept();
    const old=await a.sync.review();
    await a.sync.suspend('expired');
    const read=f.drive.read;let reads=0;
    f.drive.read=async id=>{reads++;return read(id);};
    await a.save(rules('offline edit'));await a.restart();
    await assert.rejects(a.sync.confirm(old.id,'device'));
    assert.equal(reads,0);assert.equal(f.writes,0);
    assert.equal(a.note.status,'expired');
    await a.accept('device',{reconnect:true});
    assert.equal(f.cloud.text,text(rules('offline edit')));
    await a.sync.suspend('revoked');
    assert.equal(a.note.active,false);assert.equal(a.note.base,undefined);
    await a.restart();assert.equal(f.writes,1);
});
test('withdrawing consent during validation stops all new transfers',async()=>{
    const f=fixture(),a=f.device();await a.accept();
    let end;
    a.io.validate=async()=>{end??=a.sync.suspend('revoked');};
    await a.save(rules('pending'));await end;
    assert.equal(f.writes,0);assert.equal(a.note.active,false);
});
test('a full store, damage and a pending decision never cause a tight retry loop',async()=>{
    const f=fixture(),a=f.device();await a.accept();
    assert.equal(a.note.delay,15);
    f.cloud.offline=true;
    for(const delay of [1,2,4,8,16,32,60,60]){
        await a.restart();
        assert.equal(a.note.delay,delay);
    }
    f.cloud.offline=false;await a.restart();assert.equal(a.note.delay,15);
    f.cloud.full=true;await a.save(rules('kept'));
    assert.equal(a.note.delay,null);
    await a.sync.disconnect('ask');assert.equal(a.note.delay,null);
});
test('retention cannot be shortened using an obsolete on-screen selection',async()=>{
    const f=fixture(),a=f.device(),b=f.device();await a.accept();await b.accept();
    await b.sync.retention(90);await a.restart();
    await assert.rejects(a.sync.retention(7,30));
    assert.equal(f.cloud.days,90);
});
test('large shared lists merge at the limit and reject combined overflow',()=>{
    const list=Array.from({length:99998},(_,i)=>'item-'+i);
    const base=rules();base.shared.blocklist=list;
    const a=clone(base),b=clone(base);a.shared.blocklist.push('a');b.shared.blocklist.push('b');
    assert.equal(merge(doc(base),a,doc(b)).state.shared.blocklist.length,100000);
    a.shared.blocklist.push('c');
    assert.ok(merge(doc(base),a,doc(b)).conflicts.length);
});

test('a lost receipt while disabling layouts cannot leak later layout edits',async()=>{
    const f=fixture(),a=f.device();await a.accept('remote',{layouts:true});
    await a.io.commit(a.record,rules('pending'));
    const write=f.drive.write;
    f.drive.write=async(...args)=>{await write(...args);throw Error('lost');};
    await assert.rejects(a.accept('device',{layouts:false}));
    f.drive.write=write;await a.restart();
    assert.equal(a.note.layouts,false);
    const local=rules('pending');local.xLayout.enabled=true;
    await a.save(local);
    assert.equal(parseSync(f.cloud.text).layouts.xLayout.enabled,false);
});
test('revoking a paused profile clears the pause and requires fresh review',async()=>{
    const f=fixture(),a=f.device();await a.accept();
    await a.sync.disconnect('ask');await a.sync.suspend('revoked');
    assert.equal((await a.sync.review()).first,true);
    await a.sync.cancel();await a.save(rules('keep'));
    assert.equal(f.writes,0);
});
test('a late provider response can neither revive a revoked account nor schedule another send',async()=>{
    for(const stale of [true,false]){
        const f=fixture(),a=f.device();await a.accept();
        let end,calls=0;
        const write=f.drive.write;
        f.drive.write=async(...args)=>{
            calls++;
            end=a.sync.suspend('revoked');
            if(stale)throw Object.assign(Error('stale'),{code:'stale'});
            await write(...args);
        };
        await a.save(rules('in flight'));await end;
        await a.restart();await a.save(rules('never sent'));
        assert.equal(calls,1);
        assert.equal(a.note.status,'revoked');assert.equal(a.note.delay,null);
    }
});
test('a review interrupted by suspension cannot reconnect without fresh consent',async()=>{
    for(const reason of ['revoked','expired']){
        const f=fixture(),a=f.device();await a.accept();
        await a.io.commit(a.record,rules('pending'));
        let end;
        a.io.validate=async()=>{end??=a.sync.suspend(reason);};
        const result=await a.sync.review().catch(()=>null);
        await end;
        await assert.rejects(a.sync.confirm(result?.id,'device'));
        assert.equal(f.writes,0);
        assert.equal(a.note.status,reason);
    }
});

test('restore preview discloses a same-day change only present on Drive',async()=>{
    const f=fixture(rules('old')),a=f.device(),b=f.device();await a.accept();await b.accept();
    await b.save(rules('new'));
    const r=await a.sync.review({restore:0});
    assert.deepEqual(r.local,rules('old'));assert.deepEqual(r.current,rules('new'));
    await a.sync.cancel();assert.equal(f.cloud.text,text(rules('new')));
});
test('a stalled provider is canceled without losing local saves or blocking disconnect',async()=>{
    const f=fixture(),a=f.device();await a.accept();
    a.io.timeout=20;
    let canceled=false;
    f.drive.read=async(id,signal)=>{
        if(!signal)throw Error('Missing cancellation signal');
        signal.addEventListener('abort',()=>{canceled=true;});
        return new Promise(()=>{});
    };
    await a.save(rules('kept'));
    assert.ok(canceled);
    assert.equal(a.note.status,'pending');
    await a.sync.disconnect('ask');await a.sync.disconnect('keep');
    assert.deepEqual(a.record.state,rules('kept'));
});
test('a throttled provider defers automatic saves until the wait expires',async()=>{
    const f=fixture(),a=f.device();await a.accept();
    let now=1000,calls=0;
    a.io.now=()=>now;
    const read=f.drive.read;
    f.drive.read=async id=>{
        if(++calls===1)throw Object.assign(Error('slow down'),{code:'rateLimit',retryAfter:90});
        return read(id);
    };
    await a.save(rules('one'));await a.save(rules('latest'));await a.restart();
    assert.equal(calls,1);
    assert.equal(a.note.delay,2);
    now+=91000;await a.sync.start();
    assert.equal(f.cloud.text,text(rules('latest')));
    assert.equal(a.note.status,'current');
});
test('repeated stale uploads stop after one retry and retain pending state',async()=>{
    const f=fixture(),a=f.device();await a.accept();
    let calls=0;
    f.drive.write=async()=>{calls++;throw Object.assign(Error('race'),{code:'stale'});};
    await a.save(rules('mine'));
    assert.equal(calls,2);assert.equal(a.note.status,'pending');assert.ok(a.note.delay>0);
});
test('withdrawal during review rejects pending work and leaves status usable',async()=>{
    const f=fixture(),a=f.device();await a.accept();
    const r=a.sync.review();
    const stop=a.sync.suspend('revoked');
    await assert.rejects(r);await stop;
    assert.equal((await a.sync.status()).status,'revoked');
    const next=await a.sync.review();assert.ok(next.first);
});
test('an invalid active expression is rejected before offering restore',async()=>{
    const f=fixture(),a=f.device();await a.accept();await a.save(rules('ok'));
    const bad=empty();bad.shared.patterns=[{pattern:'(',action:'block',enabled:true,field:'any'}];
    f.cloud.history[0].text=text(bad);
    a.io.validate=async state=>{if(state.shared.patterns.length)throw Error('Bad expression');};
    await assert.rejects(a.sync.review({restore:0}),/Bad expression/);
    assert.deepEqual(a.record.state,rules('ok'));
});
test('an unchanged reviewed copy needs no extra read to finish opting out',async()=>{
    const f=fixture(),a=f.device();await a.accept('remote',{layouts:true});
    const r=await a.sync.review({layouts:false});
    const read=f.drive.read;let calls=0;
    f.drive.read=async id=>{if(++calls>1)throw Error('offline');return read(id);};
    await a.sync.confirm(r.id,'device');
    assert.equal(a.note.layouts,false);
});
test('layout opt-out works offline and invalidates a stale opt-in preview',async()=>{
    const f=fixture(),a=f.device();await a.accept('remote',{layouts:true});
    const r=await a.sync.review({layouts:true});
    f.cloud.offline=true;
    await a.sync.stopLayouts();
    assert.equal(a.note.layouts,false);
    f.cloud.offline=false;
    await assert.rejects(a.sync.confirm(r.id,'device'));
    const state=rules('local');state.xLayout.enabled=true;
    await a.save(state);
    assert.equal(parseSync(f.cloud.text).layouts.xLayout.enabled,false);
});

test('keyword exceptions survive concurrent, unrelated edits and removals',()=>{
    const base=rules('crane'), left=clone(base),right=clone(base);
    left.shared.keywordExceptions=['crane | paper crane'];
    right.shared.blocklist.push('storm');
    const combined=merge(doc(base),left,doc(right));
    assert.deepEqual(combined.conflicts,[]);
    assert.deepEqual(combined.state.shared.keywordExceptions,left.shared.keywordExceptions);
    assert.deepEqual(combined.state.shared.blocklist,right.shared.blocklist);
    const removed=merge(doc(left),base,doc(combined.state));
    assert.deepEqual(removed.state,right);
});
