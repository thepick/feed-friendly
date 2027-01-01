// Dropbox sync and account-bound recovery for this profile.
function pilotSync(connect,exchange,storeFactory){
    const get=async key=>(await browser.storage.local.get(key))[key];
    const alarm='pilot-check';
    async function permitted(){
        if(!SYNC_DATA.length)return true;
        const {data_collection:grants}=await browser.permissions.getAll();
        return !!grants && SYNC_DATA.every(k=>grants.includes(k));
    }
    let sync,bound,transfers=false;
    const link=connect(()=>{
        if(!link.account){
            transfers=false;
            sync?.suspend('expired').catch(()=>{});
        }
        browser.storage.local.set({pilotEvent:crypto.randomUUID()});
    });
    if(SYNC_DATA.length)browser.permissions.onRemoved.addListener(async delta=>{
        if(delta.data_collection?.some(k=>SYNC_DATA.includes(k)) || !await permitted())link.close();
    });
    // Keep one verified snapshot outside both the cloud file and the undo slot.
    // Do not copy layouts from another device when this browser opted out.
    const io={
        read:readSettings,validate:checkActivePatterns,
        recover:record=>browser.storage.local.set({pilotRecovery:record}),
        load:()=>get('pilotSync'),
        store:async data=>{
            const {active,paused,status}=data;
            const update={pilotSync:data,labNotice:{active,paused,status}};
            if(!active)update.dropboxCheckpoint=null;
            if(active&&status==='current'&&data.confirmed&&data.base){
                const {version,rules,layouts}=data.base;
                update.dropboxCheckpoint={account:data.account,time:data.confirmed,
                    text:JSON.stringify({version,rules,layouts:data.layouts?layouts:undefined})};
            }
            try{await browser.storage.local.set(update);}
            catch(error){
                if(!update.dropboxCheckpoint)throw error;
                // Retry the smaller write while leaving the previous copy intact.
                delete update.dropboxCheckpoint;
                await browser.storage.local.set(update);
            }
            if(data.delay && link.account)await browser.alarms.create(alarm,{delayInMinutes:data.delay});
            else await browser.alarms.clear(alarm);
        },
        commit(record,state){
            const job=tail.then(()=>persist({revision:record.revision,state}));
            tail=job.catch(()=>{});
            return job.then(answer=>answer.saved);
        }
    };
    io.checkpoint=()=>get('dropboxCheckpoint');
    io.restoreHere=(local,state,expected,checkpoint,binding=expected)=>{
        // Use the same queue as normal saves. The storage listener must
        // see sync disabled as soon as it sees the replacement settings.
        const job=tail.then(async()=>{
            const current=await readSettings(),n=await io.load();
            if(current.revision!==local.revision||!sameValue(expected,n??null)||
                (checkpoint&&!sameValue(checkpoint,await io.checkpoint())))
                throw Error('Settings or account changed. Review the copy again.');
            const update={
                pilotSync:{account:binding.account,active:false,known:true,layouts:!!binding.layouts},
                labNotice:{active:false},dropboxCheckpoint:null
            };
            if(!sameValue(current.state,state)){
                update.pilotRecovery=current;
                update.preferences=storedRecord({revision:current.revision+1,state:validatedSettings(state)});
            }
            try{await browser.storage.local.set(update);}
            catch{throw Error('Could not save the recovery copy. Check free space in this browser and try again.');}
            await browser.alarms.clear(alarm);
        });
        tail=job.catch(()=>{});
        return job;
    };
    const started=io.load().then(async data=>{
        if(await permitted())await link.restore(data?.active?data.account:null);
        else await link.close();
        transfers=!!link.account;
        if(data?.active && !transfers)return io.store({...data,status:'expired',delay:null});
    });
    async function coordinator(){
        await started;
        const data=await io.load();
        const account=data?.active?data.account:link.account;
        if(!account)return;
        if(bound!==account){
            bound=account;
            sync=makeSync(io,storeFactory(link,account),account);
        }
        return sync;
    }
    async function command(m){
        const c=await coordinator();
        switch(m.command){
        case 'status':{
            const state=c?await c.status():{active:false};
            return {...state,connected:!!link.account,
                status:state.active && !transfers?'expired':state.status};
        }
        case 'open':{
            const data=await io.load();
            if(!await permitted())throw Error('Grant optional data permissions to connect. Local settings are unchanged.');
            if(!m.grant)throw Error('Sign in to continue.');
            const grant=await exchange(m.grant);
            if(!await permitted())throw Error('Sync access was turned off.');
            await link.open(data?.active?data.account:null,grant);
            try{
                if(!await permitted()){await link.close();throw Error('Sync access was turned off.');}
                if(data?.active){
                    await c.resume();
                    transfers=link.account===bound;
                    if(!transfers)throw Error('Your sign-in expired. Sign in again.');
                    return;
                }
                const first=await coordinator();
                let r;
                try{r=await first.review();}
                catch(e){
                    if(['damaged','historyDamage'].includes(e.code))return {recoveryOnly:true};
                    throw e;
                }
                return r;
            }catch(e){
                await link.close();
                throw e;
            }
        }
        case 'reviewLocal':
        case 'restoreLocal':
        case 'cancelLocal':
            if(!c)throw Error('No recovery copy is available in this browser.');
            if(m.command==='reviewLocal')return c.reviewLocal();
            if(m.command==='cancelLocal')return c.cancel();
            await c.restoreLocal(m.id);
            await link.close();
            return;
        case 'close':return link.close();
        case 'disconnect':{
            if(!c)throw Error('Check the connection first.');
            if(m.choice==='sync' && (!transfers||!await permitted()))throw Error('Cancel and reconnect before syncing.');
            const done=await c.disconnect(m.choice);
            if(done && ['sync','keep'].includes(m.choice))await link.close();
            return done;
        }
        }
        if(!link.account || !c || link.account!==bound)throw Error('Your sign-in expired. Sign in again.');
        if(!await permitted()){link.close();throw Error('Sync permission removed. Sync stopped.');}
        switch(m.command){
        case 'history':return c.history();
        case 'historyDetails':
            try{return await c.historyDetails();}
            catch(e){
                if(!(await c.status()).active)await link.close();
                throw e;
            }
        case 'repair':{
            const active=await c.repair(m.ticket);
            if(!active)await link.close();
            return active;
        }
        case 'retention':return c.retention(m.days,m.expected);
        case 'removePreview':return c.removePreview(m.time);
        case 'remove':return c.remove(m.id);
        case 'review':
            try{return await c.review(m.options);}
            catch(e){
                if(!m.options&&['damaged','historyDamage'].includes(e.code)&&!(await c.status()).active)
                    return {recoveryOnly:true};
                if(!(await c.status()).active)await link.close();
                throw e;
            }
        case 'confirm':
            try{await c.confirm(m.id,m.key);}
            catch(e){
                if(!(await c.status()).active)await link.close();
                throw e;
            }
            if(!(await c.status()).active){link.close();return;}
            if(link.account===bound){
                transfers=true;
                await c.saved();
            }
            return;
        case 'cancel':
            await c.cancel();
            if(!(await c.status()).active)await link.close();
            return;
        case 'stopLayouts':return c.stopLayouts();
        case 'refresh':if(transfers)return c.saved();
        }
        throw Error('Action unavailable in the connection prototype.');
    }
    async function saved(){
        await started;
        if(!transfers||!link.account)return;
        if(!await permitted()){link.close();return;}
        const c=await coordinator();
        if(transfers&&link.account===bound)await c?.saved();
    }
    browser.storage.onChanged.addListener((changes,area)=>{
        if(area==='local' && changes.preferences?.newValue)saved();
    });
    browser.alarms.onAlarm.addListener(event=>{if(event.name===alarm)saved();if(event.name==='dropbox-expiry')started.then(()=>link.account);});
    browser.runtime.onMessage.addListener((m,sender)=>{
        // Zen omits frameId for the extension's own settings tab.
        if(sender.id!==browser.runtime.id || (sender.frameId!=null && sender.frameId!==0) || sender.url?.split('#')[0]!==browser.runtime.getURL('options.html') ||
            m?.op!=='syncLab')return;
        return command(m).then(value=>({value}),e=>({error:e.message}));
    });
}
