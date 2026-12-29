const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const source=['src/history.js','web/export.js'].map(n=>fs.readFileSync(__dirname+'/../'+n,'utf8')).join('\n');
function api(tabs){
    return vm.runInNewContext(source+'\n;({historyEntry,hiddenRows,collectHidden,hiddenCSV})',{
        URL,setTimeout,clearTimeout,labelFor:{reddit:'Reddit',shared:'All sites'},
        browser:{tabs,runtime:{getManifest:()=>({host_permissions:['https://www.reddit.com/*']})}}
    });
}
test('only explicit fields leave the tab, with the winning rule and masked URL match',()=>{
    const {historyEntry,hiddenRows}=api();
    const state={reddit:{identities:{},patterns:[]},shared:{blocklist:[]}};
    const url='https://news.example/story?ticket=private#fragment',start=url.indexOf('private');
    const record=historyEntry('reddit',state,{id:'abc',title:'Read '+url,urls:[url]},{
        reason:['url','tick.*'],regex:true,rule:{pattern:'tick.*',name:'Test',field:'url',flags:'i'},
        span:{text:url,start,end:start+7}
    },'raw-fingerprint');
    const rows=hiddenRows('reddit',new Map([[{},record]]));
    assert.doesNotMatch(JSON.stringify(rows),/ticket=|private|fragment|fingerprint|target/);
    assert.equal(rows[0].rule,'tick.*');assert.equal(rows[0].matched,'Match hidden for privacy');
    assert.equal(rows[0].link,'https://www.reddit.com/comments/abc/');
});
test('a broad expression exports a bounded excerpt and the effective rule settings',()=>{
    const {historyEntry,hiddenRows}=api(),text='First'+'x'.repeat(40000)+'Last';
    const record=historyEntry('reddit',{reddit:{identities:{},patterns:[]}},{title:'Weather'},{
        reason:['any','First.*'],field:'content',regex:true,rule:{pattern:'First.*',field:'any'},
        span:{text,start:0,end:text.length}
    },'raw');
    const [row]=hiddenRows('reddit',new Map([[{},record]]));
    assert.equal(row.flags,'iu');assert.equal(row.ruleField,'any');assert.equal(row.field,'content');
    assert.ok(row.truncated && row.context.length<600);assert.match(row.matched,/^Firstx+…x+Last$/);
});
test('CSV preserves Unicode, commas, quotes and line breaks and neutralizes formulas',()=>{
    const {hiddenCSV}=api();
    const row={title:'ไทย "test",\nline',rule:'  =1+1',author:'@user'};
    assert.equal(hiddenCSV([row]),'\uFEFFtitle,rule,author\r\n"ไทย ""test"",\nline","\'  =1+1","\'@user"\r\n');
    for(const prefix of ['\t','\r','\n','\u200b-','+','＝'])assert.ok(hiddenCSV([{title:prefix+'1'}]).includes('"\''));
});
test('multi-tab snapshot isolates private windows, handles absent receivers and excludes inactive pages',async()=>{
    const calls=[],tabs=Array.from({length:8},(_,id)=>({id,incognito:id===1,discarded:id===2}));
    const {collectHidden}=api({
        query:async q=>{assert.equal(q.url[0],'https://www.reddit.com/*');return tabs;},
        sendMessage:async id=>{
            calls.push(id);
            if(id===3)throw Error('closed');
            if(id===4)return {active:false};
            return {active:true,rows:id===5?[]:[{title:String(id)}]};
        }
    });
    const current=await collectHidden(tabs[5],false);
    assert.equal(current.posts.length,0);assert.deepEqual(calls,[5]);
    const all=await collectHidden(tabs[0],true);
    assert.deepEqual(calls,[5,0,3,4,5,6,7]);assert.equal(all.skipped,2);
    assert.equal(all.feeds,4);assert.equal(all.posts.map(r=>r.title).join(','),'0,6,7');
})
