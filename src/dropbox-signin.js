// Options-page adapter for a direct sign-in. The settings page can wait for
// a passkey without relying on the background event page staying awake.
async function dropboxCode(identity,client){
    const redirect=identity.getRedirectURL();
    const encode=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
    const random=()=>encode(crypto.getRandomValues(new Uint8Array(32)));
    const state=random(),verifier=random();
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
    const url=new URL('https://www.dropbox.com/oauth2/authorize');
    url.search=new URLSearchParams({
        client_id:client,redirect_uri:redirect,response_type:'code',state,
        scope:DROPBOX_SCOPE,
        code_challenge:encode(new Uint8Array(hash)),code_challenge_method:'S256',
        token_access_type:'online'
    });
    let answer;
    try{answer=new URL(await identity.launchWebAuthFlow({url:url.href,interactive:true}));}
    catch{return {error:'Dropbox sign-in didn’t finish. Try again.'};}
    const q=answer.searchParams;
    if(answer.origin+answer.pathname!==redirect || answer.username || answer.password || answer.hash ||
       q.getAll('state').length!==1 || q.get('state')!==state)
        return {error:'Dropbox’s reply didn’t match this sign-in. Try again.'};
    if(q.has('error') || q.getAll('code').length!==1 || !q.get('code'))
        return {error:'Dropbox access wasn’t granted. Allow access to the Feed Friendly app folder.'};
    return {code:q.get('code'),verifier};
}

function dropboxSignIn(root,pilot,complete){
    const button=action(root,'Sign in with Dropbox',async()=>{
        if(button.disabled)return;
        button.disabled=true;
        button.textContent='Waiting for Dropbox…';
        status.hidden=true;
        const grant=await dropboxCode(browser.identity,pilot.client).catch(()=>({error:'Couldn’t start Dropbox sign-in.'}));
        if(!root.isConnected)return;
        if(grant.error){
            status.textContent=grant.error;
            status.hidden=false;
            button.disabled=false;
            button.textContent='Sign in with Dropbox';
            button.focus();
            return;
        }
        button.textContent='Connecting…';
        try{await complete(grant);}
        catch{
            status.textContent='Couldn’t complete sign-in. Try again.';
            status.hidden=false;
        }finally{
            if(root.isConnected){
                button.disabled=false;
                button.textContent='Sign in with Dropbox';
            }
        }
    },'primary');
    const status=element(root,'p','','error');
    status.setAttribute('role','alert');
    status.hidden=true;
}
