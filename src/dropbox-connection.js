// Only the background sees access tokens. Never persist the session across restarts.
const dropboxFetch={method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'};
async function dropboxExchange({code,verifier}){
    if(typeof code!=='string'||!code||code.length>4096||typeof verifier!=='string'||!/^[\w-]{43}$/.test(verifier))
        throw Error('Start a new Dropbox sign-in.');
    let reply,auth;
    try{
        reply=await fetch('https://api.dropboxapi.com/oauth2/token',{
            ...dropboxFetch,signal:AbortSignal.timeout(30000),
            body:new URLSearchParams({client_id:DROPBOX_KEY,code,redirect_uri:browser.identity.getRedirectURL(),
                grant_type:'authorization_code',code_verifier:verifier})
        });
        auth=await reply.json();
    }catch{throw Error('Couldn’t reach Dropbox. Check your connection and try again.');}
    if(!reply.ok)throw Error('Dropbox rejected this sign-in. Try again.');
    // Dropbox enables these dependencies in the console. We never call profile or listing APIs.
    const scopes=new Set(typeof auth?.scope==='string'?auth.scope.split(/\s+/):[]);
    const needed=DROPBOX_SCOPE.split(' ');
    const allowed=new Set([...needed,'account_info.read','files.metadata.read']);
    if(typeof auth?.token_type!=='string'||auth.token_type.toLowerCase()!=='bearer'||auth.refresh_token||
       !needed.every(scope=>scopes.has(scope))||[...scopes].some(scope=>!allowed.has(scope))||
       typeof auth.account_id!=='string'||!/^dbid:[\w-]{1,123}$/.test(auth.account_id)||
       typeof auth.access_token!=='string'||!/^[A-Za-z0-9._~+\/-]{1,8192}=*$/.test(auth.access_token)||
       !Number.isInteger(auth.expires_in)||auth.expires_in<=30||auth.expires_in>86400)
        throw Error('Dropbox didn’t return the expected access. Check the app permissions.');
    return {account:'dropbox:'+auth.account_id,token:auth.access_token,deadline:Date.now()+(auth.expires_in-30)*1000};
}

function dropboxConnection(changed){
    let current;
    const path='/feed-friendly-private-v1.json';
    const fail=(code,message,extra)=>{throw Object.assign(Error(message),{code,...extra});};
    const expired=()=>fail('expired','Dropbox sign-in expired. Sign in again.');
    function close(){
        const previous=current;
        current=null;
        previous?.controller.abort();
        if(previous)changed();
        return browser.storage.session.remove('dropboxAccess');
    }
    function attach(record){
        const controller=new AbortController();
        current={record,controller};
        const timer=setTimeout(()=>{if(current?.record===record)close();},record.deadline-Date.now());
        controller.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
        browser.alarms.create('dropbox-expiry',{when:record.deadline});
    }
    function account(){
        if(current&&current.record.deadline<=Date.now())close();
        return current?.record.account;
    }
    async function restore(expected){
        const {dropboxAccess:r}=await browser.storage.session.get('dropboxAccess');
        if(!r)return;
        if(!expected||expected!==r.account||r.deadline<=Date.now())return close();
        attach(r);
    }
    async function open(expected,record){
        if(current)throw Error('Dropbox sign-in is already open. Check Sync.');
        if(expected&&record.account!==expected)throw Error('Different account. Sign in with the previous Dropbox account.');
        attach(record);
        try{await browser.storage.session.set({dropboxAccess:record});}
        catch{await close();throw Error('Couldn’t start a private session.');}
        if(current?.record!==record)expired();
    }
    async function transfer(id,signal,upload){
        if(!id||account()!==id)expired();
        const session=current;
        const headers={Authorization:'Bearer '+session.record.token};
        const args={path};
        if(upload){
            headers['Content-Type']='application/octet-stream';
            args.mode=upload.rev==='root'?'add':{'.tag':'update',update:upload.rev};
            args.autorename=false;
            args.strict_conflict=true;
            args.mute=true;
        }
        headers['Dropbox-API-Arg']=JSON.stringify(args);
        let res;
        try{
            res=await fetch('https://content.dropboxapi.com/2/files/'+(upload?'upload':'download'),{
                ...dropboxFetch,headers,body:upload?.bytes,
                signal:AbortSignal.any([signal,session.controller.signal,AbortSignal.timeout(20000)])
            });
        }catch{
            if(session!==current)expired();
            fail('offline','Couldn’t reach Dropbox. Your local settings are safe.');
        }
        if(current!==session||account()!==id)expired();
        if(res.status===401){await close();expired();}
        if(res.status===429)fail('rateLimit','Dropbox is busy. Try later.',{retryAfter:Number(res.headers.get('Retry-After'))});
        if(res.status===403)fail('forbidden','Dropbox denied access. Check permissions.');
        if(res.status===409){
            const error=(await res.json().catch(()=>null))?.error;
            if(error?.['.tag']==='path'){
                const detail=error.path?.reason??error.path;
                if(!upload&&detail?.['.tag']==='not_found')return null;
                if(upload&&detail?.['.tag']==='conflict')fail('stale','Dropbox changed. Review again.');
                if(detail?.['.tag']==='insufficient_space')fail('full','Dropbox is full.');
            }
            fail('forbidden','Dropbox could not access the sync file. Check your app folder.');
        }
        if(!res.ok)fail('offline','Dropbox is unavailable. Try again.');
        const damaged=()=>fail('unreadable','Dropbox returned an incomplete or oversized file. Check your recovery copy and retry.');
        let meta;
        try{meta=upload?await res.json():JSON.parse(res.headers.get('Dropbox-API-Result'));}
        catch{damaged();}
        if(meta?.path_lower!==path||!validDropboxRev(meta.rev)||!Number.isSafeInteger(meta.size)||meta.size<1||
            meta.size>dropboxLimit)damaged();
        if(upload){
            if(meta.size!==upload.bytes.byteLength)damaged();
            return meta.rev;
        }
        const reader=res.body.getReader(),bytes=new Uint8Array(meta.size);
        let offset=0;
        for(;;){
            const {value,done}=await reader.read();
            if(done)break;
            if(offset+value.length>bytes.length){await reader.cancel();damaged();}
            bytes.set(value,offset);offset+=value.length;
        }
        if(offset!==bytes.length)damaged();
        if(current!==session||account()!==id)expired();
        return {rev:meta.rev,bytes};
    }
    return {open,restore,close,transfer,get account(){return account();}};
}
