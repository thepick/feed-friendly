async function startOptions(){
    const $=id=>document.getElementById(id);
    const siteMenu=$('site'),pane=document.querySelector('main'),nav=document.querySelector('nav');
    const reset=$('reset'),save=$('save'),undo=$('undo'),status=$('status');
    $('version').textContent='Private beta · '+browser.runtime.getManifest().version;
    const picker=$('sitePicker'),choose=$('chooseSites');
    let visible=siteNames,temporarySite=null;
    function readMenu(hidden){
        const names=siteNames.filter(k=>!Array.isArray(hidden)||!hidden.includes(k));
        return names.length?names:siteNames;
    }
    choose.onclick=()=>{
        const group=$('siteChoices');
        group.replaceChildren();
        $('menuError').textContent='';
        for(const key of siteNames){
            const box=checkbox(group,labelFor[key],visible.includes(key),validateMenu);
            box.value=key;
            box.parentNode.dataset.site=key;
        }
        validateMenu();
        picker.showModal();
    };
    function validateMenu(){
        $('applySites').disabled=!picker.querySelector('input:checked');
        $('menuError').textContent=$('applySites').disabled?'Keep at least one site visible.':'';
    }
    $('cancelSites').onclick=()=>picker.close();
    picker.oncancel=e=>{if(picker.inert)e.preventDefault();};
    $('applySites').onclick=async()=>{
        const hidden=Array.from(picker.querySelectorAll('input:not(:checked)'),box=>box.value);
        if(hidden.length===siteNames.length)return;
        picker.inert=true;
        try{
            if(readMenu(hidden).join()!==visible.join())await browser.storage.local.set({hiddenSites:hidden});
            updateMenu(hidden,true);
            picker.close();
        }catch{
            $('menuError').textContent='Could not save the menu. Try again.';
        }finally{picker.inert=false;}
    };
    const hash=new URLSearchParams(location.hash.slice(1));
    const buttons=Array.from(nav.querySelectorAll('[data-view]'));
    let site=siteNames.includes(hash.get('site'))?hash.get('site'):'reddit';
    let deferredRecord;
    let selected='Keywords',busy=false,base,draft,editors=[],views={},previous,stale=false;
    const flush=()=>editors.forEach(fn=>fn());
    const dirty=()=>{flush();return base && !sameValue(draft,base.state);};
    function message(text,error=false){
        status.textContent=text;
        status.classList.toggle('error',error);
        status.classList.toggle('dirty',text==='Unsaved changes');
    }
    function change(){
        if(busy || !base)return;
        const changed=dirty();
        reset.hidden=!changed&&!stale;
        reset.textContent=stale?'Reload':'Discard';
        undo.hidden=!previous||changed||stale;
        save.disabled=!changed||stale;
        message(stale?'Newer settings available. Export your draft before reloading.':changed?'Unsaved changes':'Saved on this device',stale);
    }
    function updateMenu(hidden,explicit=false){
        const names=readMenu(hidden);
        if(!explicit && names.join()===visible.join())return;
        visible=names;
        if(explicit)temporarySite=null;
        if(!base || busy || !['Keywords','Sources','Layout','Regex'].includes(selected))return;
        // A menu change from another window must not redraw an in-progress edit.
        // The next navigation will use the new choices.
        if(!explicit && (picker.open || pane.contains(document.activeElement) || !save.disabled || stale)){
            if(!visible.includes(site))temporarySite=site;
            return;
        }
        const scroll=pane.scrollTop;
        show(selected);
        pane.scrollTop=scroll;
    }
    function show(view,jump){
        if(!base || busy)return;
        flush();editors=[];
        if(view!==selected || (view==='Keywords' && views.keywordScope!==temporarySite) ||
            (view!=='Keywords' && site!==temporarySite))temporarySite=null;
        selected=view;
        if(jump && siteNames.includes(jump.name)){
            site=jump.name;
            if(!visible.includes(site))temporarySite=site;
        }
        const menu=temporarySite&&!visible.includes(temporarySite)?[...visible,temporarySite]:visible;
        if(view==='Keywords'){
            const scope=jump?.name||views.keywordScope;
            views.keywordScope=menu.includes(scope)?scope:'shared';
            if(views.keywordScope!=='shared')site=views.keywordScope;
        }
        if(!menu.includes(site))site=menu[0];
        for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.view===view));
        $('extra').open=view==='Regex'||view==='Backups';
        siteMenu.replaceChildren();
        for(const key of menu)element(siteMenu,'option',labelFor[key]).value=key;
        siteMenu.value=site;
        $('siteRow').hidden=view!=='Sources'&&view!=='Layout';
        pane.replaceChildren();pane.scrollTop=0;
        change();
        // Optional sync view
        if(view==='Keywords'){
            keywordEditor(pane,site,draft,views,editors,flush,jump,next=>show(view,next),menu);
        }else if(view==='Sources'){
            sourcesEditor(pane,site,draft[site],editors,key=>jump?.key===key?jump.index:null);
        }else if(view==='Layout'){
            layoutEditor(pane,draft[site+'Layout'],site);
            const toggle=pane.querySelector('input[type=checkbox]');
            const options=Array.from(pane.children).slice(3);
            const reveal=()=>options.forEach(n=>n.hidden=!toggle.checked);
            toggle.addEventListener('change',reveal);reveal();
        }else if(view==='Regex'){
            patternEditor(pane,site,draft,()=>show(view),views,jump,menu);
        }else{
            backupPanel(pane,site,draft,message,save,change,next=>{
                if(stale){message('Reload before importing. Export your unsaved draft first.',true);return;}
                if(dirty()&&!confirm('Replace the affected parts of this draft?'))return;
                editors=[];views={};draft=next;show('Keywords');
                buttons[0].focus();
                message(dirty()?'Review the import, then save to apply it.':'These settings already match.');
            });
        }
    }
    function adopt(record,view=selected,jump,keepView=false){
        base=record;draft=copyValue(record.state);stale=false;editors=[];if(!keepView)views={keywordScope:views.keywordScope};
        show(view,jump);
    }
    function received(newer){
        if(busy){deferredRecord=newer;return;}
        if(!base || newer.revision<=base.revision)return;
        if(!dirty()){previous=null;adopt(newer);}
        else{stale=true;change();}
    }
    function lock(value){
        busy=value;
        for(const n of [nav,pane,siteMenu,reset,undo,save])n.inert=value;
        if(!value && deferredRecord){
            const pending=deferredRecord;deferredRecord=null;
            queueMicrotask(()=>received(pending));
        }
    }
    async function reload(first=false){
        if(busy || (!first && dirty()&&!confirm('Discard unsaved changes and reload?')))return;
        lock(true);
        try{
            const latest=await readSettings();
            visible=readMenu((await browser.storage.local.get('hiddenSites')).hiddenSites);
            lock(false);previous=null;
            let jump,view=first && buttons.some(b=>b.dataset.view===hash.get('view'))?hash.get('view'):selected;
            if(first && hash.has('index') && Number(hash.get('revision'))===latest.revision){
                const name=hash.get('name'),key=hash.get('key'),index=Number(hash.get('index'));
                const values=latest.state[name]?.[key]||latest.state[name]?.identities?.[key];
                if(Array.isArray(values)&&Number.isInteger(index)&&index>=0&&index<values.length){
                    jump={name,key,index};
                    if(siteNames.includes(name))site=name;
                }
            }
            adopt(latest,view,jump);
            if(first && hash.has('index') && !jump)message('The rule changed. Check your current settings.',true);
        }catch(e){
            message(e.message,true);reset.hidden=false;reset.textContent='Retry';
        }finally{lock(false);}
    }
    async function commit(restore){
        if(busy||!base||stale)return;
        if(!restore&&!dirty()){change();return;}
        lock(true);message('Checking rules…');
        try{
            flush();
            const next=validatedSettings(restore?previous:draft);
            await checkActivePatterns(next);
            const result=await saveSettings(base,next);
            previous=restore?null:base.state;
            lock(false);
            const scroll=pane.scrollTop;
            adopt(result,selected,null,true);pane.scrollTop=scroll;
            message(restore?'Save undone.':'Saved on this device');
            (undo.hidden?pane:undo).focus({preventScroll:true});
        }catch(e){message(e.message,true);}
        finally{lock(false);}
    }
    for(const btn of buttons)btn.onclick=()=>show(btn.dataset.view);
    siteMenu.onchange=()=>{
        site=siteMenu.value;
        if(views.keywordScope!=='shared')views.keywordScope=site;
        views.testSite=site;show(selected);
    };
    save.onclick=()=>commit(false);
    undo.onclick=()=>commit(true);
    reset.onclick=()=>reload();
    // Let listBox retain its own pagination until a navigation or save.
    pane.addEventListener('input',e=>{
        if(busy||stale||e.target.type==='file'||selected==='Backups')return;
        if(e.target.closest('.tester,.note'))return;
        message('Unsaved changes');save.disabled=false;reset.hidden=false;undo.hidden=true;
    });
    pane.addEventListener('change',e=>{if(selected!=='Backups' && e.target.type!=='file' && !e.target.closest('.tester,.note'))change();});
    window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue=true;}});
    browser.storage.onChanged.addListener((changes,area)=>{
        if(area==='local' && changes.hiddenSites && !picker.inert)updateMenu(changes.hiddenSites.newValue);
        const newer=changes.preferences?.newValue;
        if(area==='local' && newer)received(unpackRecord(newer));
    });
    await reload(true);
}
startOptions();
