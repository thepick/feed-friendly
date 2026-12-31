// Keep the X virtualized timeline separate from ordinary display:none feeds.
function xController(onDecision,toast,scheduleLayout,onResult,badge){
    const owned=new Set(),reader=xReader(owned);
    let feed=null,engine=null,paused=false,gap=false,error=false,config=null,home=false;
    function details(){
        if(gap)return 'Paused because X left a spacing gap. Resume to retry.';
        if(paused)return 'Filtering paused in this tab.';
        if(error)return 'Filtering paused. Check shared settings and retry.';
        if(!feed)return 'No active block rules.';
        const stats=feed.stats(),regex=engine.regexStats();
        return ['Hidden on page: '+stats.hidden,'Regex checks: '+regex.completed,'Timeouts: '+regex.timeouts,
            'Checks skipped: '+stats.warnings].join('\n');
    }
    function stop(){
        if(feed){feed.close();badge();}
        feed=null;engine=null;
    }
    function restart(){
        stop();
        if(!home || paused || error || !config)return;
        engine=createEngine('x',config);
        feed=watchX(reader,owned,engine,()=>{
            gap=paused=true;stop();toast(details());
        },onDecision,onResult,badge);
    }
    function navigate(){
        scheduleLayout();
        const active=location.origin==='https://x.com' && siteFor(location.hostname,location.pathname)==='x';
        if(active!==home){home=active;restart();}
        else if(feed)feed.schedule();
    }
    window.addEventListener('popstate',navigate);
    window.addEventListener('pageshow',navigate);
    window.addEventListener('pagehide',()=>{home=false;stop();});
    let previous=location.href;
    setInterval(()=>{
        if(location.href!==previous){previous=location.href;navigate();}
    },350);
    navigate();
    return {
        checkAdapter:()=>adapterCheck('x',reader),
        configure(next,invalid){config=next;error=invalid;restart();},
        retry(){paused=gap=false;restart();},
        halted:()=>paused,
        count:()=>feed?feed.count():0,
        report(){
            const {posts,mode}=reader.snapshot();
            if(!mode)return details();
            return [mode+' · '+posts.length+' posts',posts.filter(p=>p.repostedBy).length+' reposts · '+
                posts.filter(p=>p.quote).length+' quotes · '+posts.filter(p=>p.video).length+' videos',
                details()+xLayoutReport(reader.context())].join('\n');
        },
        timeline:()=>!!reader.context(),
        regexStats:()=>engine && engine.regexStats(),
        showOnce:(node,fingerprint)=>feed && feed.showOnce(node,fingerprint)
    };
}

// Layout QA. Only dimensions and structural roles, never queries or content.
function xLayoutReport(ctx){
    if(!ctx || !ctx.list.hasAttribute('data-ffx-grid'))return '';
    const list=ctx.list,cell=list.querySelector('[data-ffx-cell]');
    return '\nTimeline width: '+list.clientWidth+' px'+(cell?'\nColumn width: '+cell.offsetWidth+' px':'')+
        '\nSearch: '+(document.querySelector('[data-ffx-dock="rail"]')?'in tab bar':'native position');
}
function setXAccount(ids,name,target){
    for(const key of sites.x.keys)ids[key]=ids[key].filter(item=>item!==name);
    if(target)ids[target].push(name);
}

