const $=id=>document.getElementById(id);
let site='reddit',tab;
const renderLog=setupLogPanel();
function showMore(open){
    $('more').setAttribute('aria-expanded',String(open));
    $('extras').hidden=!open;
    if(!open)$('export').open=$('diagnostics').open=false;
}
$('more').onclick=()=>showMore($('extras').hidden);
function render(data){
    site=data.site;
    $('site').textContent=data.label;
    $('site').dataset.site=site;
    $('total').hidden=true;
    if(data.statusFailed){
        $('state').textContent='Feed check failed. Open More → Diagnostics to record the problem.';
        for(const id of ['tools','backups','columns','check'])$(id).hidden=true;
        $('report').textContent='Feed status unavailable.';
        $('diagnostics').hidden=false;
        renderLog(data.debug);return;
    }
    $('tools').hidden=!data.ready||!data.active;
    $('state').textContent=!data.ready?'Settings unavailable. Reload the page.':!data.active?
        (site==='x'?'Open Following or Retweets on X Home.':'Open a supported feed on this site.'):
        data.paused?'Filtering paused until you resume or reload.':data.warning||(!data.configured?'No active block rules. Add keywords or import a backup.':'Filtering is on.');
    $('toggle').querySelector('svg').toggleAttribute('hidden',!!data.paused);
    $('toggleLabel').textContent=data.paused?'Resume filtering':'Pause in this tab';
    $('toggle').hidden=!data.paused&&!data.configured;
    $('history').hidden=!data.count&&!data.configured;
    $('count').textContent=data.count>=300?'300+':data.count;
    $('unit').textContent=data.count===1?'post':'posts';
    $('total').hidden=$('tools').hidden || $('history').hidden;
    $('backups').hidden=!!(data.configured||data.paused);
    $('report').textContent=(data.diagnostics?data.diagnostics+'\n':'')+'Keyword engine: '+(data.wasm?'WebAssembly':'JavaScript');
    $('diagnostics').hidden=!data.active&&!data.debug;
    if(data.debug)renderLog(data.debug);
    $('columns').hidden=!data.active||!data.retryColumns;
    $('check').hidden=!data.ready||site==='x'||data.configured||data.paused;
}
async function send(op){
    try{
        const result=await browser.tabs.sendMessage(tab.id,{op});
        if(op==='history'||op==='check'||op==='columns')window.close();
        else render(result);
    }catch{
        $('recordNotice').hidden=true;
        delete $('site').dataset.site;
        $('total').hidden=true;
        $('site').textContent='No connected feed';
        $('state').textContent='Open or reload Reddit, Bluesky, Inoreader or X Home to use the controls here.';
        $('columns').hidden=true;$('tools').hidden=true;$('backups').hidden=false;
        $('diagnostics').hidden=true;
    }
}
for(const op of ['history','toggle','check','columns'])$(op).onclick=()=>send(op);
for(const key of ['options','backups'])$(key).onclick=async()=>{
    await browser.runtime.sendMessage({op:'options',site,view:key==='options'?'Keywords':'Backups'});
    window.close();
};
for(const id of ['export','diagnostics'])$(id).ontoggle=()=>{
    if($(id).open)$(id==='export'?'diagnostics':'export').open=false;
};
for(const id of ['scope','format'])$(id).onchange=()=>$('result').textContent='';
$('download').onclick=async()=>{
    const output=$('result');
    output.className='';output.textContent='Reading hidden lists…';
    for(const id of ['scope','format','download'])$(id).disabled=true;
    try{
        const all=$('scope').value==='all',format=$('format').value.toLowerCase();
        const report=await collectHidden(tab,all);
        if(report.posts.length)downloadHidden(report,format);
        const count=report.posts.length;
        output.textContent=(count?'Download requested for '+count+(count===1?' post.':' posts.'):
            report.skipped?'No posts exported.':'No hidden posts found.')+
            (report.skipped?' Unavailable tabs: '+report.skipped+'. Open them and retry.':'');
        if(report.skipped)output.className='error';
    }catch{
        output.className='error';output.textContent='Could not export. Reopen the popup and try again.';
    }finally{
        for(const id of ['scope','format','download'])$(id).disabled=false;
        $('download').focus();
    }
};
$('download').disabled=true;
browser.tabs.query({active:true,currentWindow:true}).then(tabs=>{
    tab=tabs[0];
    if(!tab)throw Error('No active tab');
    $('download').disabled=false;
    return send('status');
}).catch(()=>{
    $('site').textContent='No active tab';
    $('state').textContent='Open a feed and try again.';
    $('more').hidden=true;
});
