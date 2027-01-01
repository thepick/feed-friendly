const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const bundle=fs.readFileSync(__dirname+'/../dist/feed-friendly.core.js','utf8');
const input={blocklist:['crane','bowl','red crane','flood'],allowlist:['sparrow'],
    identities:{blockedAccounts:['@bad.test']},keywordExceptions:['crane | paper crane','bowl | rice bowl']};
for(const wasm of [false,true])test('Keyword exceptions skip individual keyword occurrences only, wasm='+wasm,async()=>{
    const api=vm.runInNewContext(bundle,{WebAssembly:wasm?WebAssembly:undefined,atob,TextEncoder,clearTimeout});
    await api.ready;
    const engine=api.createEngine('bluesky',input);
    for(const [card,want] of [
        [{text:'Paper crane'},null],[{text:'PAPER CRANE, rice bowl!'},null],
        [{text:'paper cra\u200bne.'},null],[{text:'wallpaper crane'},'crane'],
        [{text:'paper cranes'},'cranes'],[{text:'Paper crane, then CRANE'},'CRANE'],
        [{text:'CRANE and paper crane'},'CRANE'],[{text:'PAPER CRANE',labels:'flood'},'flood'],
        [{text:'paper crane',author:'@bad.test'},'@bad.test'],
        [{general:'paper crane and rice bowl',images:['a crane']},'crane'],
        [{text:'🧊 paper crane — ＣＲＡＮＥ'},'ＣＲＡＮＥ'],
        [{text:'sparrow and flood'},null]
    ]){
        const result=await engine.decide({...card});
        assert.equal(result.hidden,!!want,JSON.stringify(card));
        if(want)assert.equal(result.span?result.span.text.slice(result.span.start,result.span.end):result.reason[1],want);
    }
    assert.equal((await engine.decide({text:'paper crane'})).hidden,false);
    engine.close();
    const overlapping=api.createEngine('bluesky',{...input,blocklist:['crane','paper crane']});
    assert.equal((await overlapping.decide({text:'paper crane'})).reason[1],'paper crane');
    overlapping.close();
});
test('exceptions remain optional and shared across import, validation and effective rules',()=>{
    const api=vm.runInNewContext(bundle,{atob,TextEncoder,clearTimeout});
    const base=api.initialSettings();
    assert.equal(base.shared.keywordExceptions,undefined);
    for(const entry of ['cat','a | a','a | cat','a | a a','a b | a b c','|','a | x a | b','a | xa','.* | .* test']){
        assert.throws(()=>api.createEngine('bluesky',{...input,keywordExceptions:[entry]}),/exception/i);
    }

    const state=api.initialSettings();
    state.shared.keywordExceptions=input.keywordExceptions;
    state.shared.patterns=[{enabled:true,field:'any',action:'block',pattern:'crane'}];
    const next=api.importDraft(JSON.stringify({format:'feed-friendly',version:6,settings:state}),'bluesky',base).state;
    assert.equal(JSON.stringify(api.effectiveRules(next,'bluesky').keywordExceptions),JSON.stringify(input.keywordExceptions));
    assert.equal(next.shared.patterns[0].field,'any');
    assert.throws(()=>api.validatedSettings({...state,reddit:{...state.reddit,keywordExceptions:[]}}));
});

test('all adapters apply shared exceptions with no cross-field or identity override',async()=>{
    const api=vm.runInNewContext(bundle,{atob,TextEncoder,clearTimeout});
    const state=api.initialSettings();
    state.shared.blocklist=['crane','flood'];
    state.shared.keywordExceptions=['crane | paper crane'];
    for(const site of ['bluesky','reddit','inoreader','x']){
        const engine=api.createEngine(site,api.effectiveRules(state,site));
        const card=(text,more='')=>({text,title:text,content:more,general:more,description:more,
            descriptions:[more],author:'writer',images:[],urls:[]});
        assert.equal((await engine.decide(card('paper crane'))).hidden,false,site);
        assert.equal((await engine.decide(card('paper crane','flood'))).reason[1],'flood',site);
        assert.equal((await engine.decide(card('paper','crane'))).hidden,true,site);
        engine.close();
    }
});

test('X and Inoreader link slugs preserve other occurrences and the original span',async()=>{
    const api=vm.runInNewContext(bundle,{atob,TextEncoder,clearTimeout});
    for(const site of ['x','inoreader']){
        const engine=api.createEngine(site,{...input,identities:{}});
        const card=slug=>({title:'Paper crane',text:'Paper crane',author:'writer',images:[],descriptions:[],urls:['https://example.org/'+slug]});
        for(const slug of ['paper-crane','paper+crane','paper%20crane','paper_crane']){
            assert.equal((await engine.decide(card(slug))).hidden,false,site+' '+slug);
        }
        const twice=card('paper-crane-and-crane');
        const result=await engine.decide(twice);
        assert.equal(result.span.start,twice.urls[0].lastIndexOf('crane'));
        if(site==='x')assert.equal((await engine.decide({...card('local'),quote:card('paper-crane')})).hidden,false);
        engine.close();
    }
});
