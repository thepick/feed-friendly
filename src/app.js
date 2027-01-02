function startFeedFriendly(version) {
    const host=location.hostname;
    const site=siteHost(host);
    if(!site || window.top!==window.self)return;
    if(document.querySelector('[data-ff-ui="host"]'))return;
    const outer=document.createElement('div');
    outer.dataset.ffUi='host';
    const shell=outer.attachShadow({mode:'closed'});
    document.documentElement.appendChild(outer);
    element(shell,'style',uiCSS);
    const bar=element(shell,'div',null,'toast');
    bar.setAttribute('role','status');bar.hidden=true;
    let toastTimer;
    function toast(text,label,fn){
        clearTimeout(toastTimer);bar.replaceChildren();bar.hidden=false;
        element(bar,'span',text);
        if(fn)action(bar,label,()=>{bar.hidden=true;fn();});
        action(bar,'×',()=>bar.hidden=true,'close').setAttribute('aria-label','Dismiss');
        toastTimer=setTimeout(()=>bar.hidden=true,9000);
    }

    let saved,feed,layout,previousLayout,previousRules,route='',lastWarning='',paused=false,writing=false;
    let endCheck;
    const isX=site==='x';
    const session=site==='reddit' && host==='www.reddit.com'?redditSession():null;
    const badgeCount=()=>isX?(feed?.count()||0):session?session.count():historyMap.size;
    const debug=feedDiagnostics(site,version,()=>{
        const stats=feed?.regexStats();
        return {ready:!!saved,supported:!!context()&&(!isX||!!feed?.timeline()),
            paused:paused||!!feed?.halted?.(),columnsRequested:!!previousLayout?.enabled,
            layoutAttached:!!layout,hiddenHistory:historyMap.size,badgeCount:badgeCount(),wasm:!!candidateWasmModule,
            ...(isX && layout?layout.diagnostics():{}),
            checks:stats?.completed||0,timeouts:stats?.timeouts||0,
            ...(session?{sentWindows:stats?.windows||0,replyBundles:stats?.bundles||0,bundledChecks:stats?.bundled||0}:{}),
            workerPeakMs:stats?.hostMax??null,roundTripPeakMs:stats?.portMax??null};
    },()=>isX?feed.checkAdapter():adapterCheck(site));
    function stopCheck(){if(endCheck){endCheck();endCheck=null;}}
    let shown=new WeakMap();
    const historyMap=new Map();
    let newsNotice;
    function updateNews(){
        if(site!=='reddit')return;
        const news=feed && !paused && historyMap.size && /^\/news\/?$/.test(location.pathname) &&
            context()===route && Array.from(document.querySelectorAll('shreddit-feed')).find(el=>el.offsetWidth);
        if(!news || news.querySelector('article:not(.ff-filtered):not(.ff-filtered *)') ||
            !news.querySelector('article.ff-filtered')){
            newsNotice?.remove();newsNotice=null;
            return;
        }
        const ended=!!news.querySelector('#end-of-feed-tracker') && !news.querySelector(':scope > [method]');
        const mode=ended?'end':'pending';
        if(newsNotice?.nextElementSibling===news && newsNotice.dataset.state===mode)return;
        newsNotice?.remove();
        newsNotice=document.createElement('div');
        newsNotice.dataset.ffUi='news';
        newsNotice.dataset.state=mode;
        const panel=newsNotice.attachShadow({mode:'closed'});
        element(panel,'style',uiCSS);
        const box=element(panel,'section',null,'news');
        element(box,'h2',ended?'Reddit sent no more posts':'All posts so far are hidden').setAttribute('role','status');
        element(box,'p',ended?
            'Your rules matched every article in this batch. Retry News or show the hidden posts once without changing your rules.':
            'Your rules matched every article loaded so far. More posts may still arrive.');
        const buttons=element(box,'div',null,'pack');
        action(buttons,'Review hidden posts',()=>{draw();dialog.showModal();close.focus();},'primary');
        action(buttons,'Show posts once',()=>{
            const current=newsNotice?.nextElementSibling;
            if(!feed || route!==context() || !current?.isConnected || !current.matches('shreddit-feed') ||
                !/^\/news\/?$/.test(location.pathname))return;
            for(const [node,item] of historyMap){
                if(!current.contains(node) || !feed.stillHidden(node,item.fingerprint))continue;
                session?.show(item.fingerprint);
                shown.set(node,item.fingerprint);historyMap.delete(node);
                node.classList.remove('ff-filtered');
            }
            schedule();badge();updateNews();
        });
        if(ended){
            action(buttons,'Retry News',()=>location.reload());
            const other=element(box,'div','See older posts in ','other');
            for(const name of ['news','worldnews']){
                if(name==='worldnews')other.append(' or ');
                element(other,'a','r/'+name).href='/r/'+name+'/new/';
            }
            other.append('. Both feeds show the newest posts first and keep your filters active.');
        }
        news.before(newsNotice);
    }
    // A synchronous batch shares an account lookup. Later tasks, including
    // worker replies, check the account again before changing visibility.
    let accountContext;
    function context(){
        if(!siteFor(host,location.pathname))return '';
        if(isX || site==='inoreader')return location.href;
        if(accountContext!==undefined)return location.href+'|'+accountContext;
        const account=site==='reddit'?document.querySelector('shreddit-app[username],#header-bottom-right .user a,[data-testid="user-drawer-button"]'):
            document.querySelector('nav a[href^="/profile/"],[data-testid="viewHeaderDrawerBtn"]');
        accountContext=account && (account.getAttribute('username')||account.getAttribute('href')||account.getAttribute('aria-label'))||'';
        Promise.resolve().then(()=>{accountContext=undefined;});
        return location.href+'|'+accountContext;
    }
    function schedule(hidden){ if(layout)layout.schedule(hidden); }
    let historyTimer;
    function onDecision(node,result,card,hit) {
        if(!isX)debug.decision(result,card,hit);
        if(result.warning && result.warning!==lastWarning && result.warning!=='Retired revision'){
            lastWarning=result.warning;
            toast('Feed Friendly · '+result.warning+(result.rule?' “'+result.rule.pattern+'”':''),'Retry',()=>{
                lastWarning='';if(feed)feed.retry();
            });
        }
        badge();
        if(!result.hidden || !card){historyMap.delete(node);return;}
        const fingerprint=JSON.stringify(card);
        if(!isX && shown.get(node)===fingerprint){
            node.classList.remove('ff-filtered');schedule();return;
        }
        session?.hide(card.id);
        if(hit && historyMap.get(node)?.fingerprint===fingerprint)return;
        historyMap.delete(node);
        historyMap.set(node,historyEntry(site,saved.state,card,result,fingerprint));
        if(isX && editor.isOpen()){
            clearTimeout(historyTimer);historyTimer=setTimeout(editor.fillHistory,60);
        }
        if(historyMap.size>300)historyMap.delete(historyMap.keys().next().value);
    }
    function history(parent,redraw,edit){
        const total=badgeCount();
        if(session || isX)element(parent,'p',(total>=300?'300+':total)+' unique '+(total===1?'post':'posts')+
            ' hidden in this feed. '+historyMap.size+' recent '+(historyMap.size===1?'match':'matches')+' listed here.','hint');
        const stats=feed && feed.regexStats();
        if(historyMap.size>=300)element(parent,'p','Showing up to 300 recent matches.','hint');
        if(stats && (stats.completed || stats.timeouts)){
            element(parent,'p','Regex checks since filters loaded · '+stats.completed.toLocaleString()+
                ' completed · '+stats.timeouts.toLocaleString()+' timed out','hint');
        }
        if(!historyMap.size)element(parent,'p','No hidden posts on this page.','note');
        for(const [node,item] of Array.from(historyMap).reverse()){
            const row=element(parent,'div',null,'story'),info=element(row,'div');
            drawExcerpt(info,item);
            const controls=element(row,'div',null,'pack');
            const btn=action(controls,'Show once',()=>{
                // A virtual list can reuse this element while the dialog is open.
                if(isX){
                    if(historyMap.get(node)===item){
                        feed.showOnce(node,item.fingerprint);
                        historyMap.delete(node);
                    }
                    redraw();return;
                }
                if(!feed || context()!==route || !feed.stillHidden(node,item.fingerprint)){
                    if(historyMap.get(node)===item)historyMap.delete(node);
                    redraw();return;
                }
                session?.show(item.fingerprint);
                shown.set(node,item.fingerprint);historyMap.delete(node);
                node.classList.remove('ff-filtered');schedule();redraw();
            });
            btn.className='show-once';
            btn.disabled=!node.isConnected;
            if(btn.disabled)element(info,'small','No longer on this page.');
            action(controls,'Edit rule',()=>{
                if(historyMap.get(node)!==item){redraw();return;}
                edit(item.target);
            });
        }
    }
    function apply(snapshot){
        stopCheck();
        const state=snapshot.state;
        const options=layoutOptions(state[site+'Layout'],host);
        const revision=JSON.stringify([paused,state.shared,state[site]]);
        if(!sameValue(options,previousLayout)){
            if(session)feed?.clearArrivals();
            if(layout)layout.close();
            layout=null;
            if(options.enabled){
                if(otherColumns())
                    toast('Another column layout is active. Disable it and reload.');
                else layout=isX?xColumns(options,toast,()=>debug.status().active):site==='inoreader'?inoreaderColumns(options):site==='reddit'?redditColumns(options,debug.layout,list=>feed?.beforeMeasure(list)):blueskyColumns(options);
            }
            previousLayout=options;
        }
        saved=snapshot;
        if(revision!==previousRules) {
            let config;
            try{config=effectiveRules(state,site);}catch(e){
                toast('Filtering paused. Reduce your lists. '+e.message,'Settings',()=>editor.open());
                config=initialSettings()[site];
            }
            shown=new WeakMap();historyMap.clear();session?.reset();lastWarning='';
            const ids=config.identities;
            const canHide=config.blocklist.length || config.patterns.some(p=>p.enabled && p.action==='block') ||
                (site==='reddit'?ids.users.length || ids.subreddits.length || ids.legacySubreddits.length:site==='inoreader'?ids.blockedFeeds.length:ids.blockedAccounts.length);
            if(isX){
                feed.configure(!paused && canHide?config:null,false);
            }else if(paused || !canHide){
                if(feed)feed.close();
                feed=null;
            }else if(!feed){
                route=context();
                feed=attachFeed(document.body,site,config,context,onDecision,schedule,session,debug,()=>!!layout);
                feed.refresh();
            } else feed.replace(config);
            previousRules=revision;
        }
        badge();
        debug.event('configuration-applied');
    }
    let badgeTimer;
    function badge(){
        if(badgeTimer)return;
        badgeTimer=setTimeout(()=>{
            badgeTimer=null;
            updateNews();
            browser.runtime.sendMessage({op:'badge',count:badgeCount(),paused:paused||!!feed?.halted?.()}).catch(()=>{});
        },160);
    }
    let startupRetry;
    async function sync(){
        let latest;
        const starting=!saved;
        try{latest=await readSettings();}
        catch(e){
            if(starting && saved)return;
            const failed=e instanceof SettingsReadError;
            debug.event(failed?'settings-read-failed':'settings-invalid');
            if(failed && starting && startupRetry!==null){
                // Initial sync, pageshow and focus can fail together. Share one retry.
                if(startupRetry===undefined)startupRetry=setTimeout(()=>{
                    startupRetry=null;
                    if(!saved)sync();
                },300);
                return;
            }
            toast('Settings unavailable. '+e.message);
            return;
        }
        const prior=saved;
        if(prior && latest.revision<=prior.revision)return;
        try{apply(latest);}
        catch(e){
            saved=prior;
            debug.event('settings-apply-failed');
            toast('Could not apply settings. '+e.message);
        }
    }
    async function commit(base,next,undoing=false){
        if(writing)return;
        writing=true;
        try{
            const result=await saveSettings(base,next);
            if(!saved || result.revision>=saved.revision)apply(result);
            if(undoing)toast('Change undone.');
            else toast('Feed Friendly saved.','Undo',()=>commit(result,base.state,true));
        }catch(e){toast(e.message,'Settings',()=>editor.open());}
        finally{writing=false;}
    }
    function edit(scope,key,term,identity,remove){
        if(!saved)throw Error('Reload settings first.');
        const section=saved.state[scope];
        if(term===null)return (identity?section.identities:section)[key];
        const next=copyValue(saved.state);
        const group=identity?next[scope].identities:next[scope];
        if(remove)group[key]=group[key].filter(v=>v!==term);
        else if(scope==='x' && identity)setXAccount(group,term,key);
        else group[key].push(term);
        commit(saved,next);
    }
    const dialog=element(shell,'dialog');
    dialog.setAttribute('aria-label','Feed Friendly hidden posts');
    const head=element(dialog,'header');
    element(head,'h1','Hidden on '+labelFor[site]);
    const close=action(head,'×',()=>dialog.close(),'close');
    close.setAttribute('aria-label','Close');
    const pane=element(dialog,'main',null,'stack');
    element(dialog,'footer','The first matching rule is shown. “Show once” leaves your rules unchanged.','hint');
    function draw(){
        pane.replaceChildren();
        history(pane,()=>{badge();draw();},target=>{
            const {name,key,value}=target;
            const model=saved.state[name];
            const rules=key==='patterns'||key==='blocklist'?model[key]:model.identities[key];
            const index=rules.findIndex(item=>sameValue(item,value));
            if(index<0){toast('Rule changed. Reopen hidden posts.');draw();return;}
            dialog.close();
            openOptions(site,key==='patterns'?'Regex':key==='blocklist'?'Keywords':'Sources',{name,key,index,revision:saved.revision});
        });
    }
    const editor={open:()=>openOptions(site),isOpen:()=>dialog.open,fillHistory:()=>{
        if(dialog.open && !pane.querySelector('.story'))draw();
    }};
    dialog.onclose=()=>pane.replaceChildren();
    if(isX)feed=xController(onDecision,toast,schedule,debug.decision,badge);
    route=context();
    sync();
    postActions(shell,site,editor,edit,toast,()=>!!saved&&!writing);
    browser.storage.onChanged.addListener((changes,area)=>{
        if(area==='local' && changes.preferences)sync();
    });
    browser.runtime.onMessage.addListener(({op,action},sender)=>{
        if(op==='diagnosticLog' && sender.id===browser.runtime.id && sender.url===browser.runtime.getURL('popup.html')){
            if(isX && action==='clear')layout?.resetMotion();
            return debug.command(action);
        }
        if(op==='hiddenRows' && sender.id===browser.runtime.id && sender.url===browser.runtime.getURL('popup.html')){
            if(!saved)return Promise.resolve(null);
            const current=context();
            if(!current || (isX && !feed.timeline()))return Promise.resolve({active:false});
            if(!isX && current!==route)return Promise.resolve(null);
            return Promise.resolve({active:true,rows:hiddenRows(site,historyMap)});
        }
        if(!['status','toggle','history','check','columns'].includes(op))return;
        if(op==='toggle' && saved){
            if(isX && feed.halted()){paused=false;feed.retry();}
            else paused=!paused;
            previousRules=null;apply(saved);
        }
        if(op==='columns' && isX && layout?.paused()){bar.hidden=true;layout.retry();}
        if(op==='history'){
            stopCheck();draw();if(!dialog.open)dialog.showModal();close.focus();
        }
        if(op==='check' && !isX && !feed && !dialog.open && saved && context()){
            stopCheck();endCheck=checkFeed(shell,site,version,context,previousLayout,!!layout);
        }
        try{return Promise.resolve(popupStatus());}
        catch{
            debug.event('popup-status-failed');
            return Promise.resolve({site,label:labelFor[site],debug:debug.status(),statusFailed:true});
        }
    });
    function popupStatus(){
        const active=!!context() && (!isX||feed.timeline());
        const stats=feed?.regexStats();
        const timing=stats?.portMax!=null?'Peak worker / round trip: '+stats.hostMax+' / '+stats.portMax+' ms':'';
        const report=isX?[feed.report(),layout?.report()].filter(Boolean).join('\n'):
            stats?'Regex checks: '+stats.completed+' · Timeouts: '+stats.timeouts:'';
        return {site,label:labelFor[site],ready:!!saved,active,paused:paused||!!feed?.halted?.(),
            count:badgeCount(),configured:!!feed && (!isX||!!stats),warning:lastWarning,
            retryColumns:isX && !!layout?.paused(),
            diagnostics:[report,timing].filter(Boolean).join('\n'),
            debug:debug.status(),wasm:!!candidateWasmModule};
    }
    window.addEventListener('focus',sync);
    window.addEventListener('pageshow',()=>{sync();badge();});
    setInterval(()=>{
        if(layout && otherColumns()){
            if(session)feed?.clearArrivals();
            layout.close();layout=null;
            toast('Separate column layout detected. Feed Friendly columns paused.');
        }
        const next=context();
        if(next===route){
            if(site==='reddit' && (newsNotice || location.pathname.startsWith('/news')))updateNews();
            return;
        }
        route=next;
        debug.event('feed-context-changed');
        // X releases rows when its own timeline changes, including virtualized rows.
        if(!isX){shown=new WeakMap();historyMap.clear();session?.enter(next);badge();}
        if(dialog.open)dialog.close();
        if(!isX && feed)feed.refresh();
        schedule();
    },600);
}
