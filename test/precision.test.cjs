const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const bundle=fs.readFileSync(__dirname+'/../dist/feed-friendly.core.js','utf8');
for (const wasm of [false,true]) for(const site of ['reddit','bluesky','inoreader']){
 test(site+' whole phrases and match spans, wasm='+wasm,async()=>{
  const api=vm.runInNewContext(bundle,{WebAssembly:wasm?WebAssembly:undefined,atob,TextEncoder,clearTimeout});
  await api.ready;
  const engine=api.createEngine(site,{blocklist:['man city','ice officer','ice officers','cold front','citywide','café society','monday','storm'],allowlist:['weather service']});
  for(const [title,hit] of [
   ['At least one dead after block of flats collapses in German city',null],
   ['Two police officers seriously injured in M40 crash',null],
   ['ICE officers respond','ICE officers'],['Man City’s lead','Man City'],['Man_City','Man_City'],
   ['Man citywide','citywide'],['Cold frontiers',null],['German-City',null],['หมอman city',null],
   ['CAFÉ   SOCIETY','CAFÉ   SOCIETY'],['The Cafe\u0301—Society','Cafe\u0301—Society'],
   ['Fresh  Ｍａｎ—\u200bCity!','Ｍａｎ—\u200bCity'],['Storms near a weather service',null],
   ['Storms near a weather serviceman','Storms'],['Early Monday','Monday'],
   ['News cold  —  front','cold  —  front'],['Man city\u0301',null]
  ]){
   const result=await engine.decide({title,text:title});
   assert.equal(result.hidden,!!hit,title);
   if(hit)assert.equal(result.span.text.slice(result.span.start,result.span.end),hit,title);
  }
  engine.close();
 });
}
test('worker supplies match offsets for the winning slot without echoing the field',()=>{
 const replies=[],self={postMessage:m=>replies.push(m)};
 vm.runInNewContext(fs.readFileSync(__dirname+'/../src/patterns.js','utf8')+'\npatternWorker()', {self});
 const rules=[{pattern:'ice officers?',field:'any',action:'block'}];
 self.onmessage({data:{rules,fields:{any:['One','An ICE officer arrived']}}});
 const reply=replies.pop();
 assert.equal(reply.slot,1);assert.equal(reply.start,3);assert.equal(reply.end,14);
 assert.ok(!JSON.stringify(reply).includes('arrived'));
});
