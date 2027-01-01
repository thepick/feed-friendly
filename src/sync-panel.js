// Settings view. A preview ID refers to a snapshot held in the background.
function syncPanel(pane,send,dirty,showHistory=false,pilot=null) {
    const root=element(pane,'div',null,'stack sync');
    const hint=message=>element(root,'p',message,'hint');
    const group=()=>element(root,'div',null,'pack');
    let busy=false,escape,atHome=false,shown;
    root.addEventListener('syncNotice',event=>{
        if(!root.isConnected || busy)return;
        if(!atHome){
            if(pilot && event.detail?.status==='expired')run(home);
            return;
        }
        const next=event.detail;
        if(next && next.status==='pending' && !next.paused){
            shown=null;
            const status=root.querySelector('.sync-state');
            if(status){
                status.classList.remove('error','sync-result');
                status.setAttribute('role','status');
                status.textContent=pilot?'Changes saved here. Waiting for Dropbox.':'Upload pending';
            }
            return;
        }
        // A delayed storage notification can describe the very action we just
        // acknowledged. Replacing the same view loses its result, focus and draft.
        if(pilot && shown){
            const before=shown;
            send('status').then(latest=>{
                if(atHome && !busy && before===shown && !sameValue(before,latest))run(home);
            }).catch(()=>{if(atHome && before===shown)run(home);});
        }else run(home);
    });
    root.addEventListener('keydown',event=>{
        if(!busy && event.key==='Escape' && escape){event.preventDefault();escape.click();}
    });
    function screen(title){
        atHome=false;
        escape=null;
        root.replaceChildren();
        const h=element(root,'h2',title);
        h.tabIndex=-1;
        if(!pilot)hint('Offline test · Sample Dropbox data stays in this browser.');
        pane.scrollTop=0;
        h.focus({preventScroll:true});
    }
    function button(row,label,fn,primary=false){
        const b=action(row,label,()=>run(fn,b.textContent,b),primary?'primary':'');
        return b;
    }
    async function run(fn,label,trigger){
        // The coordinator serializes status reads behind in-flight transfers.
        // Keep the panel visible while a slow network request completes.
        if(busy || !root.isConnected)return;
        busy=true;
        root.setAttribute('aria-busy','true');
        if(!root.firstChild)element(root,'h2','Sync');
        const waiting=element(root,'p',label==='Dropbox'?'Syncing…':label==='Confirm changes'?'Applying your changes…':
            fn===history?'Loading backup history…':'Checking sync status…','hint sync-progress');
        waiting.setAttribute('role','status');
        waiting.hidden=!!pilot;
        if(pilot && trigger)trigger.disabled=true;
        const delay=setTimeout(()=>{
            if(pilot && trigger?.isConnected){
                trigger.textContent=label==='Sync now'?'Syncing…':label==='Apply'?'Saving…':
                    label==='Delete backup'?'Deleting…':'Working…';
                const previous=root.querySelector('.sync-result');
                if(previous)previous.hidden=true;
            }else waiting.hidden=false;
        },350);
        root.querySelector('h2')?.after(waiting);
        try{await fn();}
        catch(e){
            if(!root.isConnected)return;
            screen(pilot?'Sync':'Sync needs attention');
            element(root,'p',e.message,'error').setAttribute('role','alert');
            escape=button(group(),pilot && label==='Dropbox'?'Try again':'Back to Sync',home,true);
        }finally{
            clearTimeout(delay);
            waiting.remove();
            if(pilot && trigger?.isConnected){
                trigger.textContent=label;
                trigger.disabled=false;
                const previous=root.querySelector('.sync-result');
                if(previous)previous.hidden=false;
                trigger.focus({preventScroll:true});
            }
            busy=false;
            root.removeAttribute('aria-busy');
        }
    }
    // Keep the outcome in the pane until the next action. Never toast over a preview.
    function result(title,detail){
        const box=element(root,'div',null,'sync-state sync-result');
        box.setAttribute('role','status');
        box.setAttribute('aria-atomic','true');
        box.tabIndex=-1;
        element(box,'strong',title);
        if(detail)element(box,'span',detail);
        box.focus({preventScroll:true});
        pane.scrollTop=0;
    }
    async function refresh(command,options,notice){
        if(pilot && command==='confirm'){
            screen('Sync');
            element(root,'p',options.key==='merge'?'Merging settings…':options.key==='restore'?'Restoring backup…':'Applying changes…','sync-progress')
                .setAttribute('role','status');
        }
        const done=await send(command,options);
        if(!root.isConnected)return;
        if(!pilot || done===false)return home();
        const stopped=command==='disconnect' || command==='restoreLocal' || options?.key==='localRestore';
        return home(notice,stopped,command==='confirm');
    }
    const labels={keywords:'Keywords',accounts:'Accounts',feeds:'Feeds',communities:'Communities',regex:'Regex rules',
        keywordExceptions:'Keyword exceptions',blocklist:'Blocklist',allowlist:'Whitelist',patterns:'Regex rules',
        exemptFeeds:'Exempt feeds',blockedFeeds:'Blocked feeds',allowedAccounts:'Allowed accounts',
        blockedAccounts:'Blocked accounts',users:'Blocked authors',allowUsers:'Allowed authors',
        subreddits:'Blocked subreddits',allowSubreddits:'Allowed subreddits',legacySubreddits:'Legacy subreddit matches',
        enabled:'Enabled',nativeOrder:'Keep original feed order',maxNumOfColumns:'Maximum columns',minColumnWidth:'Minimum column width',
        maxColumnWidth:'Maximum column width',maxContWidth:'Maximum content width',
        autoHideRSidebar:'Hide right sidebar',autoHideRSidebarFeedPages:'Hide sidebar on feed pages'};
    function conflictName(path){
        const [site,...parts]=path.split('.');
        if(!labelFor[site] || !parts.length)return path;
        return [labelFor[site],...parts.filter(key=>key!=='identities').map(key=>labels[key]||key)].join(' · ');
    }
    function differences(parent,from,to,empty='No changes'){
        let count=0;
        function compare(a,b,path){
            if(sameValue(a,b))return;
            if(a && typeof a==='object' && !Array.isArray(a)){
                for(const key of new Set([...Object.keys(a),...Object.keys(b)])){
                    const name=key==='identities'?path:path?path+' · '+(labels[key]||key):labelFor[key];
                    if(key==='keywordExceptions')compare(a[key]||[],b[key]||[],name);
                    else if(key==='nativeOrder')compare(!!a[key],!!b[key],name);
                    else compare(a[key],b[key],name);
                }
                return;
            }
            const box=element(parent,'details');
            box.open=count++<3;
            element(box,'summary',path);
            const format=x=>typeof x==='string'?x:JSON.stringify(x);
            if(!Array.isArray(a)){
                element(box,'p',format(a)+' → '+format(b));
                return;
            }
            const before=a.map(format),after=b.map(format);
            const old=new Set(before), next=new Set(after);
            const changes=before.filter(v=>!next.has(v)).map(v=>'− '+v)
                .concat(after.filter(v=>!old.has(v)).map(v=>'+ '+v));
            if(!sameValue(before.filter(v=>next.has(v)),after.filter(v=>old.has(v))) ||
                before.length!==old.size || after.length!==next.size){
                changes.push('New order');
                after.forEach((v,i)=>changes.push((i+1)+'. '+v));
            }
            let position=0;
            const more=action(box,'Show more',page);
            function page(){
                for(const line of changes.slice(position,position+30))element(box,'p',line);
                position+=30;box.append(more);more.hidden=position>=changes.length;
            }
            page();
        }
        compare(from,to,'');
        if(!count)element(parent,'p',empty,'hint');
    }
    async function review(options,preview){
        if(dirty())throw Error('Save or discard your draft before reviewing sync changes.');
        const r=preview||await send('review',{options});
        if(!root.isConnected)return;
        screen(r.checkpoint?'Review local recovery copy':options?.restore!==undefined?'Review backup':r.first?'Review first sync':'Review changes');
        if(r.checkpoint)hint('Last confirmed on this browser '+new Date(r.checkpoint).toLocaleString()+'. Restoring replaces saved settings here and disconnects this browser. Dropbox stays unchanged.');
        if(r.checkpoint||r.damaged)hint('If your settings change, you can export the previous settings from Advanced → Backups.');
        if(pilot && !r.first && options?.compareOnly &&
           r.other && sameValue(r.other,r.local) && !r.conflicts.length && !r.missingVersion &&
           !r.choices.branch && !r.missing && r.policy===undefined){
            element(root,'p','Your saved settings already match Dropbox.').setAttribute('role','status');
            escape=button(group(),'Back to Sync',()=>refresh('cancel'),true);
            return;
        }
        if(r.switching)element(root,'p','This is a different account. Rules saved here may belong to your previous account. Confirm only if you want to use these settings with the new account.','error');
        if(r.policy!==undefined)hint('The two backup settings differ. Confirming uses the shorter retention setting for both devices ('+(r.policy?r.policy+' days':'Off')+').');
        if(r.missingVersion)hint('Your last confirmed copy is missing. Automatic sync has stopped. Check both copies before choosing one.');
        if(r.choices.branch)hint('Compare Dropbox A and Dropbox B. Confirming replaces both with the selected rules.');
        if(r.missing)hint('The previous copy is missing. Confirm only if you want to recreate it.');
        if(pilot?.dropbox && r.first && !r.other)hint('Confirm to create a copy in this Dropbox account. Cancel keeps your settings here.');
        if(pilot && r.first && r.other && !sameValue(r.local,r.other))hint('This browser and Dropbox have different settings. Review the changes before syncing.');
        if(r.unsaved)hint('This browser has never saved settings.');
        if(r.conflicts.length)element(root,'p','Choose which copy to keep. Check '+r.conflicts.map(conflictName).join(', ')+'.','error');
        if(!pilot || !r.first)hint(r.layouts?'Includes rules and layouts.':'Layouts stay separate on each device.');
        if(r.current)hint('Restoring replaces the Dropbox copy too. A daily backup may not include changes made earlier today.');
        if(r.damaged)element(root,'p',(r.historyDamage?'Backup history has unreadable entries. ':'The current settings in Dropbox are unreadable. ')+
            'Restoring replaces settings here and stops sync. Dropbox stays unchanged.','error');
        const names={merge:'Merge',remote:r.choices.branch?'Use Dropbox A':'Use Dropbox copy',branch:'Use Dropbox B',device:'Use this device',restore:'Restore backup',localRestore:'Restore here and stop sync'};
        const row=group(), diff=element(root,'div',null,'stack'), controls=group();
        // Each choice describes the destination before any change is committed.
        const actions={
            merge:['Merge and sync','Settings merged'],
            remote:['Use Dropbox settings','Dropbox settings applied'],
            device:['Save to Dropbox','Device settings saved to Dropbox'],
            branch:['Use Dropbox B','Dropbox B settings applied'],
            restore:['Restore backup','Backup restored'],
            localRestore:['Restore here and stop sync','Backup restored on this device. Sync is off.']
        };
        if(r.choices.branch)actions.remote=['Use Dropbox A','Dropbox A settings applied'];
        if(pilot)row.classList.add('sync-choices');
        const layout=options?.layouts===true;
        let selected;
        const accept=button(controls,r.damaged?'Restore here and stop sync':'Confirm changes',()=>{
            if(dirty())throw Error('Save or discard your draft before applying changes.');
            if(r.checkpoint)return refresh('restoreLocal',{id:r.id},'Local copy restored. Sync is off.');
            return refresh('confirm',{id:r.id,key:selected},layout?'Layout sync enabled':actions[selected][1]);
        },true);
        accept.disabled=true;
        escape=button(controls,'Cancel',()=>refresh(r.checkpoint?'cancelLocal':'cancel'));
        function choose(key){
            selected=key;
            if(pilot)accept.textContent=layout?'Sync layouts':actions[key][0];
            accept.disabled=false;
            for(const b of row.children)b.setAttribute('aria-pressed',String(b.dataset.choice===key));
            diff.replaceChildren();
            element(diff,'strong','Changes on this device');
            differences(diff,r.local,r.choices[key]);
            if(r.damaged||r.checkpoint)return;
            if(r.current || (r.other && key!=='restore')){
                element(diff,'strong',r.choices.branch?'Changes to Dropbox A':'Changes to the Dropbox copy');
                differences(diff,r.current||r.other,r.choices[key],r.firstLayouts?'No changes to rules':'No changes');
                if(r.choices.branch){
                    element(diff,'strong','Changes to Dropbox B');
                    differences(diff,r.choices.branch,r.choices[key]);
                }
                if(r.firstLayouts){
                    element(diff,'strong','First layout upload');
                    for(const site of siteNames){
                        const box=element(diff,'details');
                        element(box,'summary',labelFor[site]);
                        for(const [name,value] of Object.entries(r.choices[key][site+'Layout'])){
                            if(name==='nativeOrder')continue;
                            element(box,'p',(labels[name]||name)+' · '+(typeof value==='boolean'?(value?'On':'Off'):String(value)));
                        }
                    }
                }
            }else hintForCopy();
        }
        function hintForCopy(){
            element(diff,'p',r.other?'The restored settings will sync as a new save.':'Creates a new copy of saved rules.','hint');
            if(pilot && !r.other){
                element(diff,'strong','Saved rules to send');
                const rules=state=>Object.fromEntries(Object.entries(state)
                    .filter(([key])=>r.layouts || !key.endsWith('Layout'))
                    .map(([key,value])=>{
                        if(!key.endsWith('Layout'))return [key,value];
                        const {nativeOrder,...portable}=value;
                        return [key,portable];
                    }));
                differences(diff,rules(initialSettings()),rules(r.choices.device));
            }
        }
        for(const key of ['merge','remote','branch','device','restore','localRestore'])if(Object.hasOwn(r.choices,key))
            button(row,names[key],()=>choose(key)).dataset.choice=key;
        if(row.children.length===1){choose(row.firstChild.dataset.choice);row.hidden=true;}
        else if(r.choices.merge)choose('merge');
        else{
            element(diff,'strong','Differences from this device to Dropbox');
            differences(diff,r.local,r.other||r.local);
            if(r.choices.branch){
                element(diff,'strong','Differences from this device to Dropbox B');
                differences(diff,r.local,r.choices.branch);
            }
        }
    }
    function recovery(n,parent){
        if(!pilot?.dropbox||!n.active)return;
        const box=element(parent,'div',null,'stack');
        if(!n.checkpoint){
            element(box,'p','No local recovery copy yet. A successful sync saves one here. If it is still missing, check available browser storage.','hint');
            return;
        }
        if(n.confirmed&&n.checkpoint!==n.confirmed)
            element(box,'p','The local copy is older than your last sync. Check browser storage and sync again.','error');
        element(box,'p','Local recovery copy · '+new Date(n.checkpoint).toLocaleString(),'hint');
        button(element(box,'div',null,'pack'),'Review local copy',async()=>{
            if(dirty())throw Error('Save or discard your draft first.');
            await review({},await send('reviewLocal'));
        });
    }
    async function repair(info){
        screen('Repair backup history?');
        hint('Unreadable entries to remove from Dropbox · '+info.invalid);
        hint('This keeps the current settings and all readable, unexpired backups. It does not change settings in this browser. Other devices will see the repaired history.');
        const row=group();
        escape=button(row,'Cancel',()=>history());
        button(row,'Remove unreadable entries',async()=>{
            const active=await send('repair',{ticket:info.ticket});
            if(active)return home();
            await home('History repaired. Sign in again to review your settings.',true);
        },true);
        escape.focus();
    }
    async function history(notice){
        const info=pilot?.dropbox?await send('historyDetails'):null;
        const dates=info?info.dates:await send('history');
        if(!root.isConnected)return;
        screen('Backup history');
        if(pilot && notice)result(notice);
        hint('Each copy holds the settings before the first change of that UTC day. Times below are local.');
        if(info?.damaged)element(root,'p','The current Dropbox settings are damaged. You can restore a readable backup on this browser only.','error');
        if(info?.invalid){
            const skipped=info.invalid-(info.ambiguous||0);
            if(skipped)element(root,'p',(skipped===1?'1 unreadable backup was skipped.':skipped+' unreadable backups were skipped.')+' Sync is paused.','error');
            if(info.ambiguous)element(root,'p','Multiple backups share a date. These copies are hidden. Repair is disabled to protect them. Check Dropbox version history.','error');
            if(info.ticket)button(group(),'Review repair',()=>repair(info));
        }
        if(!dates.length)hint(info?.damaged||info?.invalid?'No readable daily backups. Check a local recovery copy or Dropbox version history.':'No backups yet.');
        for(const time of dates){
            const row=element(root,'div',null,'row');
            element(row,'span',new Date(time).toLocaleString(undefined,{timeZoneName:'short'}));
            button(row,'Review backup',()=>review({restore:time}));
            if(info?.damaged||info?.invalid)continue;
            button(row,'Delete',async()=>{
                const item=await send('removePreview',{time});
                screen('Delete this backup?');
                hint('This removes the backup from history for all devices. Backup date '+new Date(time).toLocaleString(undefined,{timeZoneName:'short'})+'. Your saved rules and other backups stay in place.');
                const controls=group();
                escape=button(controls,'Cancel',async()=>{await send('cancel');await history();});
                button(controls,'Delete backup',async()=>{await send('remove',{id:item.id});await history('Backup deleted');});
                escape.focus();
            });
        }
        escape=button(group(),'Back to Sync',info?.first?()=>refresh('close'):home);
    }
    async function home(notice,stopped=false,confirmed=false){
        const n=await send('status');
        if(!root.isConnected)return;
        shown=n;
        if(n.paused){
            screen('Stop syncing this browser?');
            atHome=true;
            hint('Transfers are paused. Keeping edits here leaves the other copy unchanged. A transfer already sent may finish.');
            if(pilot?.dropbox)hint("Disconnecting clears this browser’s local recovery copy. Your current rules stay here.");
            if(n.status!=='current')element(root,'p','Latest changes unconfirmed. Try again online or keep them here.','error');
            if(n.offline)button(group(),'Go online in test',()=>refresh('offline'));
            const row=group();
            for(const [choice,label] of [['cancel','Cancel'],['sync','Sync first'],['keep','Keep changes on this device']]){
                const b=button(row,label,()=>refresh('disconnect',{choice},choice==='cancel'?undefined:'Disconnected from Dropbox'),choice==='cancel');
                if(choice==='cancel'){escape=b;b.focus();}
            }
            return;
        }
        const expanded=root.querySelector('.sync-prefs')?.open;
        screen('Sync');
        atHome=true;
        if(pilot && (!n.active || n.status==='expired')){
            if(!n.active && stopped && notice)result(notice);
            if(dirty()){
                hint('Save or discard your changes before signing in.');
                return;
            }
            if(n.connected){
                if(!n.active){
                    const r=await send('review');
                    return r.recoveryOnly?history():review({},r);
                }
                hint('Syncing…');
                return;
            }
            if(n.active)element(root,'p',(confirmed?'Settings applied on this device. ':'')+
                'Sync paused. Sign in again to sync changes saved here.','error').setAttribute('role','alert');
            else element(root,'p','Sync your settings and blocklists across devices with Dropbox.');
            if(pilot.dropbox){
                hint('Private test · Use sample rules only. Dropbox stores your saved rules and daily backups in a visible app folder. Layouts are optional.');
                const disclosure=element(root,'details');
                element(disclosure,'summary','Privacy and access');
                element(disclosure,'p','Feed Friendly connects directly to Dropbox. The publisher receives no rules, account identifiers or tokens. Dropbox processes your files and provides app usage statistics. Sign in again after a restart or when access expires.');
                element(disclosure,'p','Dropbox includes basic account and file information permissions. Feed Friendly uses the account ID to prevent account mix-ups and does not request your profile. This browser saves a separate copy after a successful sync, even if daily backups are off. Disconnect clears that copy. Your saved settings and the pre-sync export remain here. Access lasts for this session only. Disconnect stops syncing here. It leaves local settings, Dropbox files and the Dropbox authorization in place. You can revoke access in Dropbox and manage files there. Expired backups disappear from history and leave the file on its next update. Dropbox may keep previous versions.');
                element(disclosure,'p','By enabling sync and signing in you agree to send the selected settings to Dropbox after confirmation. Saves sync automatically. Backups default to 30 days. The Feed Friendly developer is responsible for how the extension handles your data.');
            }
            const granted=pilot.data.length ? (await browser.permissions.getAll()).data_collection : [];
            if(!root.isConnected)return;
            if(!pilot.data.every(key=>granted?.includes(key))){
                button(group(),'Enable Dropbox sync',async()=>{
                    if(!await browser.permissions.request({data_collection:pilot.data}))
                        throw Error('Sync is off. Allow access to sync saved rules with Dropbox.');
                    await home();
                },true);
            }else{
                const login=element(root,'div',null,'sync-entry');
                dropboxSignIn(login,pilot,grant=>run(async()=>{
                    if(dirty())throw Error('Save or discard your changes before signing in.');
                    const preview=await send('open',{grant});
                    if(!root.isConnected)return;
                    if(preview?.recoveryOnly)return history();
                    if(preview)return review({},preview);
                    await home();
                },'Dropbox'),()=>run(home));
            }
            recovery(n,root);
            if(n.active)button(group(),'Disconnect',()=>refresh('disconnect',{choice:'ask'}));
            return;
        }else{
            const states={current:'Saved to the sample Dropbox',offline:'Offline · Upload pending',full:'Storage full · Upload pending',
                damaged:'Unreadable copy · Check backup history',pending:'Upload pending',missing:'Dropbox copy unavailable',review:'Review changes'};
            if(pilot)Object.assign(states,{current:pilot.simulated?'Synced with simulated Dropbox':'Synced with Dropbox',
                forbidden:'Dropbox refused access. Check your Dropbox permissions.',
                damaged:'Sync paused. The Dropbox copy couldn’t be verified. Check backup history.',
                full:'Dropbox is full. Free up space to sync your changes.',
                oversized:'The sync file exceeds 16 MiB. Reduce backup history or the size of your rules.',
                review:'Your settings conflict. Review the changes to continue.',
                missing:'Sync paused. The last Dropbox copy is missing.',
                offline:'Can’t reach Dropbox. Changes are saved here and will retry automatically.',
                pending:'Changes are saved here. Waiting for Dropbox.'});
            if(pilot?.dropbox)Object.assign(states,{
                damaged:'Sync paused. Dropbox settings are damaged. Open Backup history or review your local copy.',
                historyDamage:'Sync paused. A daily backup is unreadable or has a duplicate date. Open Backup history.',
                unreadable:'Sync paused. The Dropbox file could not be read. Your local settings are safe. Check your local copy or Dropbox version history.',
                missing:'Sync paused. The last confirmed Dropbox version is missing. Compare settings before saving a new copy.',
                repaired:'Backup history repaired. Select Sync now to check the current settings.'
            });
            const problem=pilot && !['current','pending','repaired'].includes(n.status);
            if(confirmed && n.status!=='current'){
                const message='Settings applied on this device. '+(states[n.status]||'Check your connection.');
                element(root,'strong',message,'sync-state error').setAttribute('role','alert');
            }else if(pilot && notice && n.connected && n.status==='current' && n.confirmed){
                result(notice,states.current+' · '+new Date(n.confirmed).toLocaleTimeString());
            }else element(root,'strong',states[n.status]||'Saved on this device',problem?'sync-state error':'sync-state')
                .setAttribute('role',problem?'alert':'status');
            const damage=pilot?.dropbox&&['damaged','historyDamage','unreadable'].includes(n.status);
            if(damage){
                if(n.status!=='unreadable')button(group(),'Backup history',history,true);
                recovery(n,root);
                const row=group();
                button(row,'Sync now',()=>refresh('refresh',undefined,'Sync complete'));
                button(row,'Disconnect',()=>refresh('disconnect',{choice:'ask'}));
                return;
            }
            if(n.status==='repaired')button(group(),'Sync now',()=>refresh('refresh',undefined,'Sync complete'),true);
            const needsReview=pilot && ['review','missing'].includes(n.status);
            if(needsReview)button(group(),'Review changes',()=>review(),true);
            else if(problem && n.status!=='damaged')button(group(),'Try again',()=>refresh('refresh',undefined,'Sync complete'),true);
            let options=root;
            if(pilot){
                const details=element(root,'details',null,'sync-prefs');
                details.open=!!expanded;
                element(details,'summary','Sync preferences');
                options=element(details,'div',null,'stack');
            }
            if(n.confirmed)element(options,'p','Last confirmed '+new Date(n.confirmed).toLocaleString(),'hint');
            recovery(n,options);
            const row=element(options,'div',null,'pack');
            if(!needsReview)button(row,'Review changes',()=>review({compareOnly:pilot && n.status==='current'}));
            if(n.status!=='repaired')button(row,'Sync now',()=>refresh('refresh',undefined,'Sync complete'));
            const layout=element(options,'div',null,'row');
            element(layout,'strong','Sync layouts · '+(n.layouts?'On':'Off'));
            if(n.layouts)button(layout,'Stop syncing layouts',()=>refresh('stopLayouts',undefined,'Layout sync turned off'));
            else button(layout,'Compare layouts',()=>review({layouts:true}));
            if(pilot && n.cleanupPending)element(options,'p','Older backups will be checked again on the next sync.','hint');
            const backup=element(options,'div',null,'row');
            const menu=selectField(backup,'Daily backups',{0:'Off',7:'7 days',30:'30 days',90:'90 days'},n.days,
                value=>{if(pilot)apply.disabled=Number(value)===n.days;});
            const apply=button(backup,'Apply',async()=>{
                const days=Number(menu.value);
                if(days<n.days && !confirm(days?'Older backups may be permanently deleted. Continue?':'Stop new backups and let existing copies expire?'))return;
                await refresh('retention',{days,expected:n.days},days?'Daily backups kept for '+days+' days':'Daily backups turned off');
            });
            if(pilot)apply.disabled=true;
            const actions=pilot?group():backup;
            button(actions,'Backup history',history);
            button(pilot?actions:group(),'Disconnect',()=>refresh('disconnect',{choice:'ask'}));
        }
    }
    run(showHistory?history:home);
}
