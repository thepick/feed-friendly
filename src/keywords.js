// Only the active pair is mounted. listBox retains paging independently per scope.
function keywordEditor(pane,site,draft,view,editors,flush,jump,redraw,visible){
    const scope=view.keywordScope;
    element(pane,'h2','Keywords');
    const tabs=element(pane,'div',null,'site-tabs');
    tabs.setAttribute('role','group');
    tabs.setAttribute('aria-label','Edit keywords for');
    for(const name of ['shared',...visible]){
        const button=action(tabs,labelFor[name],()=>{
            if(scope===name)return;
            view.keywordScope=name;
            if(name!=='shared')view.testSite=name;
            redraw();
            pane.querySelector('.site-tabs [aria-pressed=true]').focus();
        });
        button.dataset.site=name;
        button.setAttribute('aria-pressed',String(scope===name));
    }
    const shared=scope==='shared';
    element(pane,'p',(shared?'These rules apply to all four sites.':'These rules apply only to '+labelFor[scope]+'.')+
        ' Enter one word or phrase per line.','hint scope');
    const grid=element(pane,'div',null,'columns keywords');
    const places=view[scope]||(view[scope]={blocklist:{},allowlist:{}});
    for(const key of ['blocklist','allowlist']){
        const block=key==='blocklist';
        editors.push(listBox(grid,block?'Block':'Always allow',draft[scope],key,
            block?'Words to hide…':'Always show the entire post…',places[key],jump?.key===key?jump.index:null));
    }
    grid.addEventListener('input',clear,true);

    if(shared){
        const details=element(pane,'details',null,'exceptions');
        details.open=!!view.exceptionsOpen;
        element(details,'summary','Keyword exceptions');
        element(details,'p','Skip one blocked word in a phrase on all sites. Other rules still apply. Enter one pair per line, like “crane | paper crane”.','hint');
        const box=element(element(details,'label','Word | phrase'),'textarea');
        box.rows=6;
        box.value=(draft.shared.keywordExceptions||[]).join('\n');
        box.oninput=clear;
        editors.push(()=>{
            view.exceptionsOpen=details.open;
            const lines=box.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
            if(lines.length)draft.shared.keywordExceptions=lines;
            else delete draft.shared.keywordExceptions;
        });
    }
    const test=element(pane,'details',null,'tester');
    test.open=view.open??true;
    element(test,'summary','Test a headline');
    const row=element(test,'div',null,'trial');
    let testSite=shared?(visible.includes(view.testSite)?view.testSite:site):scope;
    if(shared){
        selectField(row,'Test on',Object.fromEntries(visible.map(k=>[k,labelFor[k]])),
            testSite,next=>{view.testSite=testSite=next;clear();});
    }
    const input=element(row,'input');
    input.setAttribute('aria-label','Sample text');
    input.placeholder='Paste a headline or post';
    input.value=view.sample||'';
    input.oninput=clear;
    const run=action(row,'Test',check);
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)run.click();};
    const answer=element(test,'div',null,'keyword-result');
    answer.setAttribute('role','status');
    const links=element(test,'div',null,'pack keyword-result');
    function clear(){answer.textContent='';links.replaceChildren();}
    editors.push(()=>{view.sample=input.value;view.open=test.open;});
    function check(){
        flush();clear();
        if(!input.value.trim()){
            answer.textContent='Enter some text to test.';
            input.focus();
            test.scrollIntoView({block:'nearest'});
            return;
        }
        try {
            const lists=effectiveRules(draft,testSite);
            const allow=matchBlock(input.value,compileRules(lists.allowlist),testSite);
            const exceptions=compileKeywordExceptions(lists.keywordExceptions);
            const block=matchBlock(input.value,compileRules(lists.blocklist),testSite,null,exceptions);
            const key=allow?'allowlist':'blocklist',term=allow||block;
            const result=element(answer,'strong',(!allow&&block?'Hidden':'Visible')+' on '+labelFor[testSite]+' by keyword. ');
            if(!term)answer.append('No keyword matched.');
            else{
                answer.append(allow&&block?'“'+allow+'” is allowed, so the block on “'+block+'” doesn’t apply.':
                    '“'+term+'” is '+(allow?'allowed.':'blocked.'));
                for(const name of [testSite,'shared']){
                    const index=draft[name][key].findIndex(value=>value.trim().toLowerCase()===term);
                    if(index<0)continue;
                    action(links,'Show rule · '+labelFor[name],()=>redraw({name,key,index}));
                }
            }
            result.className=!allow&&block?'blocked':'allowed';
        }catch(e){answer.textContent=e.message;}
        test.scrollIntoView({block:'nearest'});
    }
}
