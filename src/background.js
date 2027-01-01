// Serialize concurrent tabs, including the read/check/write across awaits.
let tail=Promise.resolve();
async function persist(message){
    const current=await readSettings();
    if(current.revision!==message.revision)
        throw Error('Another tab saved changes. Export your draft from Backups before reloading.');
    const saved={revision:current.revision+1,state:validatedSettings(message.state)};
    await browser.storage.local.set({preferences:storedRecord(saved)});
    return {saved};
}
browser.runtime.onMessage.addListener((message,sender)=>{
    if(sender.id!==browser.runtime.id)return;
    if(message.op==='redditFeedProbe' && sender.tab && !sender.tab.incognito && sender.frameId===0 &&
       /^https:\/\/www\.reddit\.com\//i.test(sender.url) &&
       /^[a-f0-9-]{36}$/.test(message.channel)){
        return browser.storage.local.get('debug.reddit').then(async flags=>{
            if(flags['debug.reddit']!==true)return false;
            const target={tabId:sender.tab.id};
            if(sender.documentId)target.documentIds=[sender.documentId];
            const result=await browser.scripting.executeScript({target,world:'MAIN',injectImmediately:true,
                func:observeRedditResponse,args:[message.channel]});
            return result[0]?.result===true;
        }).catch(()=>false);
    }
    if(message.op==='save'){
        const result=tail.then(()=>persist(message)).catch(e=>({error:e.message}));
        tail=result.then(()=>{});
        return result;
    }
    if(message.op==='options'){
        const {site,view,jump}=message;
        const hash=new URLSearchParams({site,view});
        // Pass only a location in saved settings. No terms or post content in URLs.
        if(jump)for(const key of ['name','key','index','revision'])hash.set(key,jump[key]);
        return browser.tabs.create({url:browser.runtime.getURL('options.html')+'#'+hash}).then(()=>true);
    }
    if(message.op==='badge' && sender.tab){
        const tabId=sender.tab.id;
        const text=message.paused?'Ⅱ':message.count>=300?'300+':message.count?String(message.count):'';
        return Promise.all([browser.action.setBadgeBackgroundColor({tabId,color:message.paused?'#86631c':'#11675c'}),
            browser.action.setBadgeText({tabId,text})]).then(()=>true);
    }
});
