"""Build the optional Dropbox variant from a local-only Feed Friendly package."""
from pathlib import Path
import json,os,re,subprocess,sys,zipfile
from datetime import datetime,timezone,timedelta

def assemble(xpi,target,*,dropbox):
    if not re.fullmatch('[a-zA-Z0-9_-]{8,64}',dropbox or ''):
        raise ValueError('Set FEED_FRIENDLY_DROPBOX_APP_KEY to a public Dropbox app key.')
    with zipfile.ZipFile(xpi) as release:
        files={n:release.read(n).decode() for n in release.namelist()}
    def add(name,paths,entry=''):
        code=files[name]
        assert code.endswith('\n})();\n')
        files[name]=code[:-len('\n})();\n')]+'\n'+'\n'.join(Path(p+'.js').read_text(encoding='utf8') for p in paths)+'\n'+entry+'\n})();\n'
    manifest=json.loads(files['manifest.json'])
    assert "connect-src 'none'" in manifest['content_security_policy']['extension_pages']
    assert manifest['permissions']==['storage','scripting']
    manifest['permissions'].append('alarms')
    core=['src/validation','src/sync-merge','src/sync']
    manifest['name']='Feed Friendly · Dropbox'
    data=['authenticationInfo','personallyIdentifyingInfo','websiteContent']
    gecko=manifest['browser_specific_settings']['gecko']
    gecko['id']='feed-friendly-dropbox-v1@private.local'
    gecko['data_collection_permissions']['optional']=data
    manifest['permissions'].append('identity')
    origins=['https://api.dropboxapi.com','https://content.dropboxapi.com']
    manifest['host_permissions'].extend(host+'/*' for host in origins)
    csp=manifest['content_security_policy']
    csp['extension_pages']=csp['extension_pages'].replace("connect-src 'none'",
        "connect-src "+' '.join(origins)+"; frame-src 'none'")
    config=dict(dropbox=True,simulated=False,data=data,client=dropbox)
    signin=['src/dropbox-signin']
    scope="const DROPBOX_SCOPE='files.content.read files.content.write';\n"
    files['options.js']=scope+files['options.js']
    files['background.js']=scope+'const DROPBOX_KEY='+json.dumps(dropbox)+';\nconst SYNC_DATA='+json.dumps(data)+';\n'+files['background.js']
    add('background.js',core+['src/dropbox-store','src/dropbox-connection','src/sync-background'],
        "pilotSync(dropboxConnection,dropboxExchange,dropboxStore);\n"+
        "browser.runtime.onInstalled.addListener(({reason})=>{if(reason==='install')browser.tabs.create({url:browser.runtime.getURL('options.html')+'#view=Sync'});});")
    files['manifest.json']=json.dumps(manifest)
    add('options.js',signin+['src/sync-panel'])
    def insert(name,marker,code):
        assert files[name].count(marker)==1,marker
        files[name]=files[name].replace(marker,code+marker)
    insert('options.html','<details id="extra">','<button data-view="Sync"><svg viewBox="0 0 24 24"><path d="M4 10a8 8 0 0 1 14-4l2 3m0-5v5h-5M20 14a8 8 0 0 1-14 4l-2-3m0 5v-5h5"/></svg>Sync</button>')
    insert('options.js',"if(view==='Keywords'){","""if(view==='Sync'){
        return syncPanel(pane,async(command,params)=>{
            const reply=await browser.runtime.sendMessage({op:'syncLab',command,...params});
            if(!reply)throw Error('Feed Friendly did not respond. Reopen Settings and try again.');
            if(reply.error)throw Error(reply.error);
            return reply.value;
        },dirty,!!nav.querySelector('[data-view="Sync"]').dataset.history);
    }
    """)
    insert('options.js','const newer=changes.preferences?.newValue;',"""if(area==='local' && changes.labNotice && selected==='Sync'){
        pane.querySelector('.sync')?.dispatchEvent(new CustomEvent('syncNotice',{detail:changes.labNotice.newValue}));
    }
    """)
    insert('options.js',"element(pane,'h2','Backups');","""const jump=action(pane,'Sync backup history',()=>{
        const target=document.querySelector('[data-view="Sync"]');
        target.dataset.history='yes';
        target.click();
        delete target.dataset.history;
    });
    jump.hidden=true;
    browser.storage.local.get('labNotice').then(({labNotice:n})=>{jump.hidden=!n?.active || n.paused || n.status==='expired';});
    """)
    insert('options.js',"action(bar,'Export draft',", """const previous=action(bar,'Export before last sync',async()=>{
        try{
            const {pilotRecovery:r}=await browser.storage.local.get('pilotRecovery');
            if(!r)throw Error('No earlier settings on this device.');
            const file={format:'feed-friendly',version:6,exportedAt:new Date().toISOString(),settings:validatedSettings(r.state)};
            const url=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json'}));
            const link=element(pane,'a');link.href=url;link.download='Feed-Friendly-before-sync.json';
            link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
            message('Recovery export requested. Use Import JSON to review it.');
        }catch(e){message(e.message,true);}
    });
    previous.hidden=true;
    browser.storage.local.get('pilotRecovery').then(({pilotRecovery:r})=>{previous.hidden=!r;});
    """)
    insert('popup.html','</main>','<button hidden id="syncAlert"></button>')
    files['popup.css']+='\n#syncAlert{margin-top:12px}'
    files['popup.js']+='\n'+Path('src/sync-popup.js').read_text(encoding='utf8')
    for kind in ['input','change']:
        marker="pane.addEventListener('"+kind+"',e=>{"
        assert files['options.js'].count(marker)==1
        files['options.js']=files['options.js'].replace(marker,marker+"if(selected==='Sync')return;")
    files['options.css']+="""
.sync{overflow-wrap:anywhere;max-width:740px}
.sync .row{border-top:1px solid var(--line);padding-top:16px}
.sync .row label{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.sync select{width:auto}
.sync [aria-pressed=true],.sync-state{background:var(--wash);color:var(--accent);border-color:var(--accent)}
.sync-state{padding:12px 16px;border-radius:7px}
.sync-result{display:grid;grid-template-columns:auto 1fr;column-gap:12px;align-items:center}
.sync-result:before,.sync-choices [aria-pressed=true]:before{content:"";display:inline-block;width:10px;height:5px;border:solid currentColor;border-width:0 0 2px 2px;transform:translateY(-1px) rotate(-45deg)}
.sync-result:before{grid-row:1/-1}
.sync-result strong{font-size:17px}
.sync-result span{grid-column:2;font-size:14px}
.sync-result:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.sync-choices button{min-height:40px}
.sync-choices [aria-pressed=true]{box-shadow:inset 0 0 0 1px var(--accent)}
.sync details p{padding:4px 10px;white-space:pre-wrap}
.sync h2:focus{outline:0}
.sync .sync-state.error{color:var(--error);background:var(--soft)}
.sync-entry{display:flex;align-items:center;flex-wrap:wrap;gap:14px}
.sync-prefs{border-bottom:1px solid var(--line)}
.sync-prefs[open]{padding-bottom:16px}
"""
    insert('options.js','if(!dirty()){previous=null;adopt(newer);}',"""if(selected==='Sync' && !dirty() && pane.querySelector('.sync-entry,.sync[aria-busy]')){
        previous=null;undo.hidden=true;
        base=newer;draft=copyValue(newer.state);
        return;
    }
    """)
    files['options.css']+="\nmain:has(.sync)~footer:has(#save:disabled):has(#reset[hidden]){display:none}"
    files['options.js']=files['options.js'].replace('dataset.history);','dataset.history,'+json.dumps(config)+');')
    files['options.js']=files['options.js'].replace("changes.labNotice && selected", "(changes.labNotice || changes.pilotEvent) && selected").replace("detail:changes.labNotice.newValue","detail:changes.labNotice?.newValue")

    with zipfile.ZipFile(target,'w') as z:
        for name,value in files.items():
            if name.endswith('.js') and name!='background.js':
                assert not any(x in value for x in ['fetch(', 'XMLHttpRequest', 'sendBeacon(', 'WebSocket('])
            if name.endswith('.js'):
                subprocess.run(['node','--check'],input=value.encode(),check=True)
            z.writestr(zipfile.ZipInfo(name,(2026,1,1,0,0,0)),value,compress_type=zipfile.ZIP_DEFLATED)

if __name__=='__main__':
    os.chdir(Path(__file__).resolve().parent)
    key=os.getenv('FEED_FRIENDLY_DROPBOX_APP_KEY')
    if not re.fullmatch('[a-zA-Z0-9_-]{8,64}',key or ''):
        sys.exit('Set FEED_FRIENDLY_DROPBOX_APP_KEY to a public Dropbox app key.')
    version=sys.argv[1] if len(sys.argv)>1 else datetime.now(timezone(timedelta(hours=7))).strftime('%Y.%m.%d.%H%M')
    subprocess.run([sys.executable,'build.py',version],check=True)
    folder=Path('dist/dropbox')
    folder.mkdir(exist_ok=True)
    target=folder/'Feed-Friendly-Dropbox.xpi'
    assemble(Path('dist')/('Feed-Friendly-'+version+'.xpi'),target,dropbox=key)
    print(target)
