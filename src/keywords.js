// Keep the universal lists visible. Each site's exceptions have independent paging.
function keywordEditor(pane,site,draft,view,editors,flush,jump,redraw){
    const local=view.local||site;
    const heading=element(pane,'div',null,'row');
    element(heading,'h2','Keyword rules');
    element(pane,'p','Shared across Reddit, Bluesky, Inoreader and X. Enter one word or phrase per line. A whitelist match keeps the post visible.','hint');
    function lists(parent,name){
        const grid=element(parent,'div',null,'columns');
        const places=view[name]||(view[name]={blocklist:{},allowlist:{}});
        for(const key of ['blocklist','allowlist']){
            const block=key==='blocklist';
            const label=(name==='shared'?'':labelFor[name]+' ')+(block?'Blocklist':'Whitelist');
            editors.push(listBox(grid,label,draft[name],key,block?'Add words or phrases…':'Add exceptions…',
                places[key],jump && jump.name===name && jump.key===key?jump.index:null));
        }
        grid.addEventListener('input',clear,true);
    }
    lists(pane,'shared');

    const extra=element(pane,'details',null,'exceptions');
    extra.open=!!view.expanded || !!(jump && jump.name!=='shared');
    element(extra,'summary','Site-specific rules');
    const area=element(extra,'div',null,'stack');
    const segment=element(area,'div',null,'segment');
    segment.setAttribute('role','group');segment.setAttribute('aria-label','Edit site-specific rules');
    for(const name of siteNames){
        const button=action(segment,labelFor[name],()=>{
            if(local===name)return;
            view.local=view.testSite=name;redraw();
            pane.querySelector('.segment [aria-pressed=true]').focus();
        });

        button.setAttribute('aria-pressed',String(local===name));
    }
    element(area,'p','To limit a shared rule, cut it from All sites and paste it below. Save both edits together.','hint');
    if(extra.open)lists(area,local);
    extra.ontoggle=()=>{
        if(extra.isConnected && extra.open && !area.querySelector('.columns'))lists(area,local);
    };
    const test=element(pane,'details',null,'tester');
    test.open=!!view.open;
    element(test,'summary','Test keywords');
    const sample=element(test,'div',null,'stack');
    let testSite=view.testSite||site;
    selectField(sample,'Test on',Object.fromEntries(siteNames.map(key=>[key,labelFor[key]])),testSite,next=>{view.testSite=testSite=next;clear();});
    const input=field(sample,'Sample text',view.sample||'',clear);
    const answer=element(sample,'div',null,'hint keyword-result');
    answer.setAttribute('role','status');
    const links=element(sample,'div',null,'pack keyword-result');
    function clear(){answer.textContent='';links.replaceChildren();}
    editors.push(()=>{view.expanded=extra.open;view.scroll=pane.scrollTop;view.sample=input.value;view.open=test.open;});
    if(!jump)pane.scrollTop=view.scroll||0;
    action(sample,'Check keywords',()=>{
        flush();clear();
        try {
            const lists=effectiveRules(draft,testSite);
            const yes=matchBlock(input.value,compileRules(lists.allowlist),testSite);
            const key=yes?'allowlist':'blocklist';
            const term=yes||matchBlock(input.value,compileRules(lists.blocklist),testSite);
            if(!term){answer.textContent='Visible · no keyword matches';return;}
            const title=yes?'whitelist':'blocklist';
            const origins=[];
            for(const name of [testSite,'shared']){
                const index=draft[name][key].findIndex(value=>value.trim().toLowerCase()===term);
                if(index<0)continue;
                const label=(name===testSite?labelFor[testSite]:'shared')+' '+title;
                origins.push(label);
                action(links,'Show '+label,()=>{if(name!=='shared')view.local=name;redraw({name,key,index});});
            }
            answer.textContent=(yes?'Visible':'Hidden')+' by '+origins.join(' and ')+' · “'+term+'”';
        }catch(e){answer.textContent=e.message;}
    });
}
