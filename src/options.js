async function startOptions(){
    const $=id=>document.getElementById(id);
    const siteMenu=$('site'),pane=document.querySelector('main'),nav=document.querySelector('nav');
    const reset=$('reset'),save=$('save'),undo=$('undo'),status=$('status');
    $('version').textContent='Private beta · '+browser.runtime.getManifest().version;
    for(const key of siteNames)element(siteMenu,'option',labelFor[key]).value=key;
    const hash=new URLSearchParams(location.hash.slice(1));
    const buttons=Array.from(nav.querySelectorAll('button'));
    let site=siteNames.includes(hash.get('site'))?hash.get('site'):'reddit';
    let deferredRecord;
    let selected='Keywords',busy=false,base,draft,editors=[],views={},previous,stale=false;
    const flush=()=>editors.forEach(fn=>fn());
    const dirty=()=>{flush();return base && !sameValue(draft,base.state);};
    function message(text,error=false){
        status.textContent=text;
        status.classList.toggle('error',error);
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
    function show(view,jump){
        if(!base || busy)return;
        flush();if(selected==='Keywords' && views.local && views.expanded)site=views.local;editors=[];selected=view;
        for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.view===view));
        $('extra').open=view==='Regex'||view==='Backups';
        siteMenu.value=site;
        $('siteRow').hidden=view!=='Sources'&&view!=='Layout';
        pane.replaceChildren();pane.scrollTop=0;
        change();
        if(view==='Keywords'){
            keywordEditor(pane,site,draft,views,editors,flush,jump,next=>show(view,next));
        }else if(view==='Sources'){
            sourcesEditor(pane,site,draft[site],editors,key=>jump?.key===key?jump.index:null);
        }else if(view==='Layout'){
            layoutEditor(pane,draft[site+'Layout'],site);
            const toggle=pane.querySelector('input[type=checkbox]');
            const options=Array.from(pane.children).slice(3);
            const reveal=()=>options.forEach(n=>n.hidden=!toggle.checked);
            toggle.addEventListener('change',reveal);reveal();
        }else if(view==='Regex'){
            patternEditor(pane,site,draft,()=>show(view),views,jump);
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
        base=record;draft=copyValue(record.state);stale=false;editors=[];if(!keepView)views={};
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
            if(jump && jump.name!=='shared' && view==='Keywords'){
                views.local=jump.name;show(view,jump);
            }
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
    siteMenu.onchange=()=>{site=siteMenu.value;views.local=site;views.testSite=site;show(selected);};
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
        const newer=changes.preferences?.newValue;
        if(area==='local' && newer)received(newer);
    });
    await reload(true);
}
startOptions();