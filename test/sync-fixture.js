// Local-only storage double. Calls serialize on the coordinator in the lab.
// Production must provide real concurrency, identity and durability guarantees.
function labDrive(account,load,store,clock=Date.now){
    const day=86400000;
    async function current(id){
        if(id!==account)throw Error('Different account.');
        const state=await load();
        if(state.offline)throw Object.assign(Error('Offline'),{code:'offline'});
        return state;
    }
    let pending=Promise.resolve();
    function change(id,version,mutate){
        const result=pending.then(()=>commit(id,version,mutate));
        pending=result.catch(()=>{});
        return result;
    }
    function live(history){
        return history.filter(b=>Math.floor(clock()/day)<b.until);
    }
    async function commit(id,version,mutate){
        const state=await current(id);
        if(state.version!==version)throw Object.assign(Error('Remote copy changed.'),{code:'stale'});
        if(state.full)throw Object.assign(Error('Storage full'),{code:'full'});
        const now=clock(), today=Math.floor(now/day);
        state.history=live(state.history);
        mutate(state,today,now);
        state.version++;
        state.history=state.history.filter(b=>today<b.until);
        await store(state);
    }
    return {
        async read(id){
            const {version,text,days}=await current(id);
            return {account,version,text,days};
        },
        write(id,version,text){
            return change(id,version,(s,today,now)=>{
                if(s.days && s.text && !s.history.some(b=>b.day===today))
                    s.history.unshift({time:now,day:today,until:today+s.days,text:s.text});
                s.text=text;
            });
        },
        retention(id,version,days){
            return change(id,version,s=>{
                s.days=days;
                if(days)for(const b of s.history)b.until=b.day+days;
            });
        },
        remove(id,version,time){
            return change(id,version,s=>{
                if(!s.history.some(b=>b.time===time))throw Error('Backup no longer available.');
                s.history=s.history.filter(b=>b.time!==time);
            });
        },
        async history(id){
            return live((await current(id)).history).map(b=>b.time);
        },
        async backup(id,time){
            const item=live((await current(id)).history).find(b=>b.time===time);
            if(!item)throw Error('Backup no longer available.');
            return item.text;
        }
    };
}
