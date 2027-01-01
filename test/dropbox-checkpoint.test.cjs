const {test}=require('node:test');
const fs=require('node:fs'),assert=require('node:assert/strict');
const src='lists matcher patterns backup reddit bluesky inoreader x x-rules sites engine layout settings storage sync-merge sync dropbox-store sync-background'
    .split(' ').map(n=>fs.readFileSync(__dirname+'/../src/'+n+'.js','utf8')).join('\n');

test('Storage pressure retains the previous confirmed copy and failed restore leaves settings and sync intact',async()=>{
    let recv,file,failCopy=false,failRestore=false,attempts=0,link;
    const data={},on={addListener(){}};
    const browser={
        storage:{onChanged:on,local:{
            get:async k=>({[k]:structuredClone(data[k])}),
            set:async obj=>{
                if(failCopy&&obj.dropboxCheckpoint){attempts++;throw Error('quota');}
                if(failRestore&&obj.preferences)throw Error('quota');
                Object.assign(data,structuredClone(obj));
            }
        }},
        runtime:{id:'demo',getURL:s=>'moz-extension://test/'+s,onMessage:{addListener(f){recv=f;}}},
        alarms:{onAlarm:on,async create(){},async clear(){}}
    };
    const {pilotSync,initialSettings,dropboxStore}=Function('browser','SYNC_DATA','checkActivePatterns',
        'let tail=Promise.resolve();\n'+src+'\nreturn {pilotSync,initialSettings,dropboxStore}')(browser,[],async()=>{});
    const local=word=>{const state=initialSettings();state.shared.blocklist=[word];data.preferences={revision:(data.preferences?.revision||0)+1,state};};
    local('basil');
    let writes=0;
    pilotSync(changed=>link={
        account:null,async restore(){},async open(){this.account='A';},async close(){this.account=null;changed();},
        async transfer(id,signal,upload){
            if(!upload)return file;
            const rev=String(++writes).padStart(12,'0');
            file={rev,bytes:upload.bytes};
            return rev;
        }
    },async grant=>grant,dropboxStore);
    async function call(command,m={}){
        const r=await recv({op:'syncLab',command,...m},{id:'demo',url:browser.runtime.getURL('options.html'),frameId:0});
        if(r.error)throw Error(r.error);
        return r.value;
    }
    const review=await call('open',{grant:{}});
    await call('confirm',{id:review.id,key:'device'});
    const first=structuredClone(data.dropboxCheckpoint);
    assert.equal(first.account,'A');
    assert.deepEqual(JSON.parse(first.text).rules.shared.blocklist,['basil']);
    await new Promise(r=>setTimeout(r,10));
    failCopy=true;
    local('mint');
    await call('refresh');
    assert.ok(attempts>0);
    const s=await call('status');
    assert.equal(s.status,'current');
    assert.ok(s.confirmed>s.checkpoint);
    assert.deepEqual(data.dropboxCheckpoint,first);
    const before=structuredClone(data),count=writes;
    const {id}=await call('reviewLocal');
    failRestore=true;
    await assert.rejects(call('restoreLocal',{id}),/free space/);
    assert.deepEqual(data,before);
    assert.equal(writes,count);
    assert.equal(link.account,'A');
    failCopy=failRestore=false;
    await call('refresh');
    assert.deepEqual(JSON.parse(data.dropboxCheckpoint.text).rules.shared.blocklist,['mint']);
    assert.equal(data.dropboxCheckpoint.time,data.pilotSync.confirmed);
});
