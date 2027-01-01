// Keep the file handles and pending reads local to this visit to Backups.
function backupPanel(pane,site,draft,message,save,change,load) {
    let revision=0;
    function reset(){
        revision++;
        pane.replaceChildren();
        pane.scrollTop=0;
        change();
    }
    function choose(parent){
        const input=element(parent,'input');
        input.type='file';
        input.accept='.json,application/json';
        return input;
    }
    function read(files,preview,paired){
        const ticket=++revision;
        const current=()=>ticket===revision && preview.isConnected;
        preview.replaceChildren();
        save.disabled=true;
        if(files.some(f=>!f)){message('Choose one export for each site.');return;}
        const limit=paired?BACKUP_FILE_BYTES:maxBackup;
        const large=files.findIndex(f=>f.size>limit);
        if(large!==-1){
            if(!paired)change();
            message(paired?(large?'Bluesky':'Reddit')+' export exceeds 10 MiB.':'File exceeds 64 MiB.',true);
            return;
        }
        message('Checking files…');
        Promise.all(files.map(f=>f.text())).then(texts=>{
            if(!current())return;
            const result=paired?importPair(texts[0],texts[1],draft):importDraft(texts[0],site,draft);
            renderImport(preview,draft,result,load,paired);
            message('Preview only. Nothing has been saved.');
        }).catch(e=>{
            if(current()){if(!paired)change();message(e instanceof SyntaxError?'Invalid JSON. Choose another file.':e.message,true);}
        });
    }
    function main(){
        reset();
        element(pane,'h2','Backups');
        element(pane,'p','Export your draft for all four sites, including regex and layout settings. Hidden posts stay in their original tab.','hint');
        const bar=element(pane,'div',null,'pack');
        action(bar,'Export draft',()=>{
            try {
                const file={format:'feed-friendly',version:6,exportedAt:new Date().toISOString(),settings:validatedSettings(draft)};
                const url=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json'}));
                const link=element(pane,'a');link.href=url;link.download='Feed-Friendly-'+file.exportedAt.replace(/[:.]/g,'-')+'.json';
                link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
                message('Export requested. Check your downloads.');
            } catch(e){message(e.message,true);}
        });
        const file=choose(pane);file.hidden=true;
        action(bar,'Import JSON',()=>file.click());
        const more=element(pane,'details');
        element(more,'summary','Older import tools');
        selectField(more,'Source for a standalone export',{reddit:'Reddit',bluesky:'Bluesky',inoreader:'Inoreader'},site==='x'?'reddit':site,next=>{
            site=next;revision++;preview.replaceChildren();change();
        });
        if(site==='x')site='reddit';
        const advanced=element(more,'div',null,'pack');
        const both=action(advanced,'Import Reddit and Bluesky',pair);
        element(more,'p','Choose the matching site for standalone exports. Paired import accepts the original Reddit and Bluesky exports.','hint');
        const preview=element(pane,'div',null,'stack');
        pane.append(more);
        action(advanced,'Review matching lists',()=>{
            try{
                revision++;change();
                const result=shareMatching(draft);
                preview.replaceChildren();
                if(!result.changed){
                    message(result.summary || 'There are no matching site lists to share.');return;
                }
                save.disabled=true;
                renderImport(preview,draft,Object.assign(result,{scope:'Share matching lists',assigned:['shared','reddit','bluesky']}),load,true);
                message('Preview only. Nothing has been saved.');
            }catch(e){message(e.message,true);}
        });
        file.onchange=()=>{
            const selected=file.files[0];
            if(!selected)return;
            file.value='';
            read([selected],preview,false);
        };
        return both;
    }
    function pair(){
        reset();
        save.disabled=true;
        const row=element(pane,'div',null,'row');
        element(row,'h2','Import Reddit and Bluesky');
        action(row,'Back to backups',()=>{main().focus();message('Changes apply after you save.');});
        element(pane,'p','Choose the original JSON export for each site. Some files contain both sets of accounts, so check the filenames. Identical lists can be shared across all four sites.','hint');
        const grid=element(pane,'div',null,'columns');
        const inputs=['Reddit','Bluesky'].map(name=>choose(element(grid,'label',name+' export','list')));
        element(pane,'p','Local keywords and any included account and regex lists will be replaced. Review matching lists before saving. Layouts stay as they are.','note');
        const preview=element(pane,'div',null,'stack');
        for(const input of inputs)input.onchange=()=>read(inputs.map(i=>i.files[0]),preview,true);
        message('Choose two JSON files, up to 10 MiB each.');
        inputs[0].focus();
    }
    main();
}

function renderImport(preview,before,incoming,load,paired) {
    const groups=state=>['blocklist','allowlist','patterns','keywordExceptions'].map(k=>state[k]||[]).concat(
        Object.keys(state.identities||{}).sort().map(k=>state.identities[k]));
    element(preview,'strong','Review import · '+incoming.scope);
    if(incoming.summary)element(preview,'p',incoming.summary,'note');
    const grid=element(preview,'div',null,paired?'columns':'stack');
    for(const key of paired?['reddit','bluesky','shared']:sections){
        const from=before[key],to=incoming.state[key];
        if(!to.blocklist){
            if(!sameValue(from,to))element(grid,'p',labelFor[key]+' will change.','hint');
            continue;
        }
        let added=0,removed=0;
        const old=groups(from);
        groups(to).forEach((list,i)=>{
            const was=new Set(old[i].map(v=>JSON.stringify(v))),will=new Set(list.map(v=>JSON.stringify(v)));
            for(const v of will)if(!was.has(v))added++;
            for(const v of was)if(!will.has(v))removed++;
        });
        const ids=to.identities||{};
        const names=Object.keys(ids).reduce((sum,k)=>sum+ids[k].length,0);
        const row=element(grid,'div');
        if(key==='shared' && (to.keywordExceptions || from.keywordExceptions))
            element(row,'p',(to.keywordExceptions?.length||0)+' keyword exceptions','hint');
        element(row,'strong',labelFor[key]+' · '+added+' added, '+removed+' removed');
        element(row,'p',to.blocklist.length+' blocked, '+to.allowlist.length+' allowed'+
            (key==='shared'?', ':', '+names+(key==='inoreader'?' feed rules, ':names===1?' identity, ':' identities, '))+to.patterns.length+(to.patterns.length===1?' pattern':' patterns'),'hint');
    }
    if(incoming.assigned.includes('x')){
        const ids=incoming.state.x.identities;
        element(preview,'p','X accounts · '+ids.blockedAccounts.length+' blocked, '+ids.allowedAccounts.length+' allowed','hint');
    }
    if(incoming.assigned.includes('inoreader')){
        const feeds=incoming.state.inoreader.identities;
        element(preview,'p',feeds.exemptFeeds.length+' exempt feeds · '+feeds.blockedFeeds.length+' blocked feeds','hint');
    }
    action(element(preview,'div',null,'pack'),'Load into draft',()=>load(incoming.state,incoming.assigned),'primary');
}
