// One versioned file. Dropbox rejects writes against a stale revision.
const dropboxLimit=16*1024*1024;
const validDropboxRev=v=>typeof v==='string'&&/^[0-9a-f]{9,128}$/.test(v);
function dropboxStore(link,account,clock=Date.now){
    const day=86400000;
    const allowed=d=>[0,7,30,90].includes(d);
    const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
    const check=ok=>{if(!ok)fail('unreadable','Dropbox file unreadable. Keep your local settings and check your recovery copy or Dropbox version history.');};
    const today=()=>Math.floor(clock()/day);
    const alive=b=>b.until>today();
    // A broken day must not prevent recovery of a different day. Never resolve
    // ambiguous dates by picking whichever entry happened to appear first.
    function inspectHistory(rows,lastDay){
        const valid=[],counts=new Map();
        let invalid=0;
        for(const b of rows){
            if(!Number.isSafeInteger(b?.time)||b.time<=0){invalid++;continue;}
            const date=Math.floor(b.time/day);
            if(date>lastDay||!Number.isSafeInteger(b.until)||![7,30,90].includes(b.until-date)){
                invalid++;continue;
            }
            if(!alive(b))continue;
            try{parseSync(b.text);}catch{invalid++;continue;}
            valid.push({time:b.time,until:b.until,text:b.text});
            counts.set(date,(counts.get(date)||0)+1);
        }
        const history=valid.filter(b=>counts.get(Math.floor(b.time/day))===1).sort((a,b)=>b.time-a.time);
        const ambiguous=valid.length-history.length;
        return {history,ambiguous,invalid:invalid+ambiguous};
    }
    async function load(id,signal){
        if(id!==account)fail('expired','Sign in again.');
        const file=await link.transfer(id,signal);
        if(!file)return {account,version:'root',text:null,days:30,lineage:[],history:[],invalid:0,lastDay:-1};
        try{
            const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(file.bytes));
            const {format,history,parents,days,lastDay,text}=data;
            check(format==='feed-friendly-dropbox-1'&&allowed(days)&&Number.isSafeInteger(lastDay)&&lastDay>=-1);
            check(Array.isArray(parents)&&parents.length<=512&&parents.every(validDropboxRev)&&
                new Set(parents).size===parents.length&&!parents.includes(file.rev));
            check(Array.isArray(history)&&history.length<=90);
            let damaged=false;
            try{parseSync(text);}catch{damaged=true;}
            return {account,version:file.rev,text,days,damaged,lineage:[file.rev,...parents],lastDay,
                ...inspectHistory(history,lastDay)};
        }catch{check(false);}
    }
    async function read(id,signal){
        const result=await load(id,signal);
        if(result.damaged)fail('damaged','Dropbox settings are damaged. Check Backup history for a usable copy.');
        return result;
    }
    async function change(id,rev,op,value,signal){
        const old=await read(id,signal);
        if(old.version!==rev)fail('stale','Dropbox changed. Review again.');
        if(op==='repair'){
            if(old.ambiguous)fail('historyDamage','Multiple copies share a date. Check Dropbox version history.');
            if(!old.invalid||old.invalid!==value)fail('stale','Backup history changed. Open it again.');
        }else if(old.invalid)fail('historyDamage','Review unreadable entries in Backup history before syncing.');
        const next={format:'feed-friendly-dropbox-1',text:old.text,parents:old.lineage.slice(0,512),
            days:old.days,lastDay:old.lastDay,history:old.history};
        if(op==='write'){
            parseSync(value);
            const time=clock(),date=Math.floor(time/day);
            if(old.text&&old.days&&old.lastDay<date){
                next.history.unshift({time,until:date+old.days,text:old.text});
                next.lastDay=date;
            }
            next.text=value;
        }else if(op==='retention'){
            check(old.text&&allowed(value));
            next.days=value;
            if(value)for(const b of next.history)b.until=Math.floor(b.time/day)+value;
        }else if(op==='remove'){
            const index=next.history.findIndex(b=>b.time===value);
            if(index<0)fail('stale','Check backup history again.');
            next.history.splice(index,1);
        }
        next.history=next.history.filter(alive);
        check(next.history.length<=90);
        const bytes=new TextEncoder().encode(JSON.stringify(next));
        if(bytes.length>dropboxLimit)fail('oversized','Sync file exceeds 16 MiB. Review backup history.');
        const created=await link.transfer(id,signal,{rev,bytes});
        const after=await read(id,signal);
        if(after.invalid||after.version!==created||after.text!==next.text||after.days!==next.days||
            !sameValue(after.history,next.history.filter(alive))||!sameValue(after.lineage.slice(1),next.parents))
            fail('branches','Dropbox changed during verification. Review again.');
        return created;
    }
    return {read,recovery:load,
        repair:(id,v,count,s)=>change(id,v,'repair',count,s),
        write:(id,v,text,s)=>change(id,v,'write',text,s),
        retention:(id,v,days,s)=>change(id,v,'retention',days,s),
        remove:(id,v,time,s)=>change(id,v,'remove',time,s),
        async history(id,s){return (await load(id,s)).history.map(b=>b.time);},
        async backup(id,time,s){
            const entry=(await load(id,s)).history.find(b=>b.time===time);
            if(!entry)fail('stale','Backup unavailable.');
            return entry.text;
        }
    };
}
