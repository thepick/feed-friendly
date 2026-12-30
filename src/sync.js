// One coordinator per profile. Call saved() only AFTER a successful local commit.
// All cloud writes require a conditional commit against the reviewed snapshot.
// The lab emulates this guarantee. A live provider must prove it separately.
function makeSync(io, drive, account) {
    let tail=Promise.resolve(), queued, preview, paused=false;
    let blocked=false, removal, repairTicket, activeRequest;
    const now=()=>io.now?.()??Date.now();
    async function request(method,...args){
        if(blocked)throw Error('Connection stopped.');
        const controller=new AbortController();
        activeRequest=controller;
        const timeout=setTimeout(()=>controller.abort(),io.timeout??30000);
        const canceled=new Promise((_,reject)=>{
            controller.signal.addEventListener('abort',()=>reject(Error('Transfer interrupted.')),{once:true});
        });
        try{
            return await Promise.race([drive[method](account,...args,controller.signal),canceled]);
        }finally{
            clearTimeout(timeout);
            activeRequest=null;
        }
    }
    // Persist the retry policy beside the account and current snapshot.
    // An idle background page can be unloaded between any two saves.
    function store(data){
        const delay=!data.active || data.paused?null:data.status==='current'?15:
            data.retryAt>now()?Math.ceil((data.retryAt-now())/60000):
            ['pending','offline'].includes(data.status)?Math.min(60,2**(data.failures||0)):null;
        return io.store({...data,delay});
    }
    const serial=fn=>{
        const result=tail.then(fn);
        tail=result.catch(()=>{});
        return result;
    };
    async function note(){
        const data=await io.load();
        if(data && data.account!==account){
            if(data.active)throw Error('Reconnect the original account.');
            // Preview in isolation. Only a confirmed connection replaces the binding.
            return {account,active:false,layouts:false,switching:true};
        }
        return data || {account,active:false,layouts:false};
    }
    async function read(allowDamage=false){
        if(blocked)throw Error('Connection stopped.');
        const remote=await request(allowDamage&&drive.recovery?'recovery':'read');
        if(remote.account!==account)throw Error('Wrong account.');
        if(blocked)throw Error('Connection stopped.');
        if(![0,7,30,90].includes(remote.days))throw Error('Unknown backup policy.');
        if(remote.invalid){
            if(!allowDamage)throw Object.assign(Error('A daily backup is unreadable or has a duplicate date. Open Backup history.'),{code:'historyDamage'});
            return {...remote,damaged:true,doc:null};
        }
        if(remote.damaged && allowDamage)return {...remote,doc:null};
        try{
            const doc=remote.text===null?null:parseSync(remote.text);
            if(doc)await io.validate(syncSettings(doc,initialSettings(),true));
            return {...remote,doc};
        }catch{
            if(allowDamage)return {...remote,damaged:true,doc:null};
            throw Object.assign(Error('Cannot read this copy. Check backup history.'),{code:'damaged'});
        }
    }
    // Only versioned providers supply lineage. An old or incomplete listing must
    // never be interpreted as a deliberate edit by another device.
    function missingHead(n,remote){
        return !!(n.head && !n.head.split('.').every(id=>remote.lineage?.includes(id)));
    }
    async function maintain(remote){
        if(!drive.cleanup||!remote.lineage||remote.join||paused||blocked)return;
        try{await request('cleanup',remote.version);}catch{
            // The save itself was verified. Cleanup is retried on the next poll.
            return true;
        }
        return false;
    }
    async function inspect(){
        const n=await note();
        const copy=n.active&&io.checkpoint?await io.checkpoint():null;
        const checkpoint=copy&&copy.account===account&&Number.isSafeInteger(copy.time)?copy.time:undefined;
        return {active:n.active,layouts:n.layouts,paused:!!n.paused,status:n.status,checkpoint,
            confirmed:n.confirmed,days:n.days??30,cleanupPending:!!n.cleanupPending};
    }
    async function localCopy(){
        const n=await note();
        const copy=await io.checkpoint();
        if(!n.active||blocked||paused||n.paused||copy?.account!==account||!Number.isSafeInteger(copy.time))
            throw Error('No recovery copy for this account in this browser. Check Backup history after signing in.');
        const local=await io.read();
        let state;
        try{
            state=syncSettings(parseSync(copy.text),local.state,n.layouts);
            await io.validate(state);
        }catch{throw Error('The local recovery copy is unreadable. Keep your settings and check Backup history.');}
        if(blocked||paused)throw Error('Connection changed. Review again.');
        return {n,local,copy,state};
    }
    async function review({layouts,restore,reconnect=false}={}){
        const n=await note();
        if(n.paused || paused || blocked)throw Error('Finish disconnecting first.');
        if(n.status==='expired' && !reconnect)throw Error('Reconnect to continue.');
        if(layouts!==undefined && typeof layouts!=='boolean')throw Error('Invalid layout preference.');
        const local=await io.read(), remote=await read(restore!==undefined);
        if(paused || blocked)throw Error('Connection stopped.');
        if(layouts===undefined || restore!==undefined)layouts=n.layouts;
        const original=remote.doc;
        let doc=original;
        if(restore!==undefined){
            if(!n.active && !(drive.repair && remote.damaged))throw Error('Connect before restoring.');
            doc=parseSync(await request('backup',restore));
        }
        const other=doc && syncSettings(doc,local.state,layouts);
        const missingVersion=missingHead(n,remote);
        const branch=remote.alternative?parseSync(remote.alternative):null;
        if(branch && !layouts && original?.layouts && branch.layouts && !sameValue(original.layouts,branch.layouts))
            throw Error('Cloud layouts conflict. Use Compare layouts to review both versions.');
        if(!remote.damaged && (branch||missingVersion) && restore!==undefined)throw Error('Review the current cloud copies before restoring.');
        if(restore!==undefined)await io.validate(other);
        const empty=syncDocument(initialSettings(),layouts);
        const base=n.active?(n.attempt && sameValue(n.attempt.target,original)?original:n.base):empty;
        const result=doc && restore===undefined?mergeSync(base,local.state,doc,layouts):{conflicts:[]};
        const choices=remote.damaged?{localRestore:other}:restore!==undefined?{restore:other}:{device:local.state};
        if(other && restore===undefined){
            choices.remote=other;
            if(result.state)choices.merge=result.state;
        }
        if(!remote.damaged && (branch||missingVersion)){
            delete choices.merge;
            if(branch)choices.branch=syncSettings(branch,local.state,layouts);
            result.conflicts=[missingVersion?'Last confirmed version missing':'Two devices saved conflicting copies'];
        }
        if(paused || blocked)throw Error('Connection stopped.');
        const id=crypto.randomUUID();
        preview={id,local,remote,layouts,choices,restore};
        return {id,choices,switching:!!n.switching,local:local.state,other,layouts,conflicts:result.conflicts,
            firstLayouts:!!(layouts && original && !original.layouts),missingVersion,policy:remote.policyConflict?remote.days:undefined,
            current:restore!==undefined && original?syncSettings(original,local.state,layouts):null,
            historyDamage:!!remote.invalid,damaged:!!remote.damaged,missing:!remote.damaged && !original && !!(n.active||n.known),first:!n.active,unsaved:!local.revision};
    }
    async function apply(local,state){
        if(sameValue(local.state,state))return local;
        await io.recover(local);
        return io.commit(local,state); // same revision check as a regular save
    }
    async function confirm(id,choice){
        const item=preview;
        preview=null;
        const n=await note();
        if(blocked || paused || n.paused || !item?.choices || item.id!==id || !Object.hasOwn(item.choices,choice))
            throw Error('Review changes again.');
        const {local,remote,layouts,choices}=item;
        const state=choices[choice];
        await io.validate(state);
        const alternate=remote.alternative?parseSync(remote.alternative):null;
        const source=!layouts && alternate?.layouts?alternate:choice==='branch'?alternate:remote.doc;
        const target=syncDocument(state,layouts,source || n.base);
        parseSync(JSON.stringify(target));
        const fresh=await read(remote.damaged);
        if(!!fresh.damaged!==!!remote.damaged || fresh.version!==remote.version || fresh.text!==remote.text || fresh.alternative!==remote.alternative ||
            (await io.read()).revision!==local.revision)throw Error('Settings changed. Review again.');
        if(paused || blocked)throw Error('Disconnect pending.');
        if(item.restore!==undefined){
            if(blocked || !sameValue(syncSettings(parseSync(await request('backup',item.restore)),local.state,layouts),state))
                throw Error('Backup changed. Review again.');
        }
        if(blocked || paused)throw Error('Connection stopped.');
        if(choice==='localRestore'){
            if(io.restoreHere){
                // For a first connection the existing binding may still belong to
                // another account. The browser checks the exact prior record.
                const expected=await io.load();
                if(expected?.active&&expected.account!==account)throw Error('Review this account again.');
                return io.restoreHere(local,state,expected||null,null,{account,layouts});
            }
            // Suspend BEFORE saving so the storage event cannot upload this recovery.
            await store({account,active:false,known:true,layouts});
            await apply(local,state);
            return;
        }
        const saved=await apply(local,state);
        try{
            // A failed first upload must not silently opt the profile in.
            if(paused || blocked)throw Error('Disconnect pending.');
            const writing=remote.join || !sameValue(target,remote.doc);
            let created;
            if(writing){
                if(n.active)await store({...n,layouts,base:remote.doc,status:'pending',attempt:{target,version:remote.version}});
                if(paused || blocked)throw Error('Disconnect pending.');
                created=await request('write',remote.version,JSON.stringify(target));
            }
            if(paused || blocked)throw Error('Disconnect pending.');
            const updated=writing?await read():fresh;
            if(updated.join || (updated.lineage && writing && updated.version!==created) || !sameValue(updated.doc,target))throw Error('Review the newer copy.');
            const newer=(await io.read()).revision!==saved.revision;
            if(paused || blocked)throw Error('Connection stopped.');
            await store({account,active:true,known:true,layouts,base:target,days:updated.days,head:updated.lineage?updated.version:undefined,
                status:newer?'pending':'current',confirmed:Date.now()});
            if(newer)notify();
        }catch(error){
            // Only report a local change if this confirmation actually committed it.
            if(saved.revision!==local.revision){
                const message='Settings changed on this device. Cloud sync couldn’t be confirmed. '+error.message;
                throw Object.assign(Error(message),{code:error.code});
            }
            throw error;
        }
    }
    async function reconcile(finishing=false,retry=true){
        const n=await note();
        if(!n.active || blocked || n.status==='expired' || (!finishing && (n.paused || paused)))return;
        if(n.retryAt>now()){await store(n);return false;}
        delete n.retryAt;
        const stopped=()=>blocked || (!finishing && paused);
        try{
            const local=await io.read(), remote=await read();
            if(missingHead(n,remote)||remote.alternative){
                await store({...n,status:remote.alternative?'review':'missing'});
                return false;
            }
            // Distinguish our own unacknowledged write from a peer deletion.
            if(n.attempt){
                if(sameValue(remote.doc,n.attempt.target))n.base=remote.doc;
                else if(remote.siblings?.some(doc=>sameValue(doc,n.attempt.target)) && remote.lineage.includes(n.attempt.version)){
                    // A sibling merger already combined our pending save with a peer.
                    // Only adopt it automatically if no additional local edit intervened.
                    if(!sameValue(syncDocument(local.state,n.layouts,n.attempt.target),n.attempt.target)){
                        await store({...n,status:'review'});return false;
                    }
                    n.base=n.attempt.target;
                }
                else if(remote.lineage && remote.version!==n.attempt.version && n.attempt.version.includes('.') &&
                        n.attempt.version.split('.').every(id=>remote.lineage.includes(id)) &&
                        sameValue(n.base,n.attempt.target)){
                    // Another client completed the same join before this one.
                    n.base=n.attempt.target;
                }
                else if(remote.version!==n.attempt.version){
                    await store({...n,status:remote.doc?'review':'missing'});
                    return false;
                }
                delete n.attempt;
            }
            const result=remote.doc && mergeSync(n.base,local.state,remote.doc,n.layouts);
            if(!result?.state){
                await store({...n,status:remote.doc?'review':'missing'});
                return false;
            }
            const state=result.state;
            await io.validate(state);
            const target=syncDocument(state,n.layouts,remote.doc);
            parseSync(JSON.stringify(target));
            if(stopped())return false;
            if((await io.read()).revision!==local.revision){if(!finishing)notify();return false;}
            const saved=await apply(local,state);
            let verified=remote;
            if(remote.lineage&&!remote.join)n.head=remote.version;
            // The local state now incorporates this snapshot. A retry must
            // recognize a subsequent deletion of an item we just imported.
            n.base=remote.doc;
            if(stopped()){
                await store({...n,status:'pending'});
                return false;
            }
            if(remote.join || !sameValue(target,remote.doc)){
                n.attempt={target,version:remote.version};
                await store({...n,status:'pending'});
                if(stopped())return false;
                const created=await request('write',remote.version,JSON.stringify(target));
                if(stopped())return false;
                verified=await read();
                if(verified.join || (verified.lineage && verified.version!==created) || !sameValue(verified.doc,target))
                    throw Error('Newer version available.');
                if(verified.lineage)n.head=verified.version;
                n.base=target;
                delete n.attempt;
            }
            if(!finishing&&!stopped())n.cleanupPending=await maintain(verified);
            const newer=(await io.read()).revision!==saved.revision;
            await store({...n,failures:0,base:target,days:remote.days,status:newer?'pending':'current',confirmed:Date.now()});
            if(newer && !finishing)notify();
            return !newer;
        }catch(e){
            // Retry only a definitive rejection. A lost reply must retain the attempt.
            if(e.code==='stale' && n.attempt){
                delete n.attempt;
                await store({...n,status:'pending'});
                if(retry && !stopped())return reconcile(finishing,false);
            }
            if(e.code==='rateLimit' && Number.isFinite(e.retryAfter) && e.retryAfter>0)
                n.retryAt=now()+e.retryAfter*1000;
            const status=e.code==='branches'&&n.attempt?'pending':e.code==='branches'?'review':['offline','full','oversized','damaged','historyDamage','unreadable','expired','forbidden'].includes(e.code)?e.code:'pending';
            const failures=['offline','pending'].includes(n.status)?Math.min(6,(n.failures||0)+1):0;
            await store({...n,status,failures});
            return false;
        }
    }
    function notify(){
        if(!queued){
            queued=serial(()=>{queued=null;return reconcile();});
            queued.catch(()=>{}); // startup compares actual local state, even if storage failed
        }
        return queued;
    }
    async function disconnect(choice){
        const n=await note();
        if(!n.active){paused=false;return;}
        if(choice==='ask'){
            preview=removal=repairTicket=null;
            return store({...n,paused:true});
        }
        if(!n.paused || !['keep','sync','cancel'].includes(choice))throw Error('Review disconnect first.');
        if(choice==='cancel'){
            await store({...n,paused:false});
            paused=false;
            return reconcile();
        }
        if(choice==='sync' && !await reconcile(true))return false;
        await store({account,active:false,known:true,layouts:n.layouts});
        paused=false;
        return true;
    }
    async function retention(days,expected){
        const n=await note();
        if(!n.active || n.status==='expired' || n.paused || paused || ![0,7,30,90].includes(days))throw Error('Check backup settings.');
        const remote=await read();
        if(paused || blocked)throw Error('Disconnect pending.');
        if(missingHead(n,remote)||remote.join)throw Error('Review the changed cloud copy first.');
        if(n.days!==remote.days || (expected!==undefined && expected!==remote.days))throw Error('Backup preferences changed. Refresh before saving.');
        const head=await request('retention',remote.version,days);
        await store({...n,days,head:remote.lineage?head:undefined});
    }
    function suspend(reason){
        if(!['expired','revoked'].includes(reason))throw Error('Unknown access state.');
        blocked=true;
        activeRequest?.abort();
        preview=removal=repairTicket=null;
        return serial(async()=>{
            const n=await note();
            // Also invalidate any preview finishing after suspend was requested.
            preview=removal=repairTicket=null;
            if(n.switching){blocked=false;return;}
            await store(reason==='expired' && n.active?{...n,status:reason}:
                {account,active:false,known:true,layouts:n.layouts,status:'revoked'});
            if(reason==='revoked')paused=false;
            blocked=false;
        });
    }
    async function requireAccess(){
        const n=await note();
        if(!n.active || n.status==='expired' || blocked || n.paused || paused)throw Error('Sync is stopped.');
        return n;
    }
    return {
        suspend,
        // A verified sign-in resumes normal three-way sync, including conflict checks.
        resume:()=>serial(async()=>{
            const n=await note();
            if(!n.active || paused || n.paused || blocked)throw Error('Finish disconnecting first.');
            if(n.status==='expired')await store({...n,status:'pending'});
            return reconcile();
        }),
        stopLayouts:()=>serial(async()=>{
            const n=await note();
            if(!n.active || n.paused || paused || blocked)throw Error('Check the connection first.');
            preview=null;
            await store({...n,layouts:false});
        }),
        reviewLocal:()=>serial(async()=>{
            const {n,local,copy,state}=await localCopy();
            const id=crypto.randomUUID();
            preview={id,copy,revision:local.revision,state};
            return {id,checkpoint:copy.time,conflicts:[],local:local.state,layouts:n.layouts,choices:{localRestore:state}};
        }),
        restoreLocal:id=>serial(async()=>{
            const item=preview;
            preview=null;
            const {n,local,copy,state}=await localCopy();
            if(!item?.copy||item.id!==id||item.revision!==local.revision||!sameValue(copy,item.copy)||!sameValue(state,item.state))
                throw Error('Settings or recovery copy changed. Review the copy again.');
            await io.restoreHere(local,state,n,copy);
        }),
        historyDetails:()=>serial(async()=>{
            repairTicket=null;
            const n=await note();
            if(!drive.repair || blocked || paused || n.paused || n.status==='expired')throw Error('Sign in again to view backups.');
            const data=await request('recovery');
            if(data.account!==account||blocked||paused)throw Error('The connection changed. Reopen Backup history.');
            let damaged=!!data.damaged;
            if(!damaged&&data.text!==null){
                try{await io.validate(syncSettings(parseSync(data.text),initialSettings(),true));}
                catch{damaged=true;}
            }
            if(!n.active&&!damaged&&!data.invalid)throw Error('Sign in again to review this Dropbox copy.');
            let ticket;
            if(data.invalid&&!damaged&&!data.ambiguous){
                ticket=crypto.randomUUID();
                repairTicket={ticket,version:data.version,count:data.invalid};
            }
            return {dates:data.history.map(b=>b.time),invalid:data.invalid,ambiguous:data.ambiguous,damaged,ticket,first:!n.active};
        }),
        repair:ticket=>serial(async()=>{
            const item=repairTicket;
            repairTicket=null;
            const n=await note();
            if(!item||ticket!==item.ticket||blocked||paused||n.paused||n.status==='expired')
                throw Error('Reopen Backup history and review the repair again.');
            await request('repair',item.version,item.count);
            // Keep the previous checkpoint. A missing ancestor still needs review.
            if(n.active&&!blocked)await store({...n,status:'repaired'});
            return n.active;
        }),
        removePreview:time=>serial(async()=>{
            const n=await requireAccess();
            const remote=await read();
            if(missingHead(n,remote)||remote.join)throw Error('Review the changed cloud copy first.');
            if(paused || blocked)throw Error('Backup unavailable.');
            const history=await request('history');
            if(paused || blocked || !history.includes(time))throw Error('Backup unavailable.');
            removal={id:crypto.randomUUID(),version:remote.version,time};
            return {...removal};
        }),
        remove:id=>serial(async()=>{
            await requireAccess();
            const item=removal;
            removal=null;
            if(!item || item.id!==id || paused || blocked)throw Error('Review backup removal again.');
            const head=await request('remove',item.version,item.time);
            if(head)await store({...await note(),head});
        }),
        saved:notify,start:notify,status:()=>serial(inspect),
        review:opts=>serial(()=>review(opts)),confirm:(id,key)=>serial(()=>confirm(id,key)),
        cancel:()=>serial(()=>{preview=removal=repairTicket=null;}),
        disconnect:choice=>{if(choice==='ask'){paused=true;activeRequest?.abort();}return serial(()=>disconnect(choice));},
        retention:(days,expected)=>serial(()=>retention(days,expected)),
        history:()=>serial(async()=>{
            await requireAccess();
            return request('history');
        })
    };
}
