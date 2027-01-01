// Used only by the local benchmark. The two builds run the same scripted workload.
(async()=>{
    const feed=document.querySelector('shreddit-feed'),aside=document.querySelector('aside');
    const delay=ms=>new Promise(r=>setTimeout(r,ms));
    const next=()=>new Promise(r=>requestAnimationFrame(r));
    const times=[],late=[],hide=[],bad=[],added=new Map();
    const cards=[],filtered=mode.includes('filter'),grid=mode.includes('grid'),news=/^(news|popular)/.test(mode);
    let layout,reader,recycledHidden=false;
    const bulk=mode.endsWith('bulk'),passes=[];
    const expect=i=>i%4===0 || i%13===0;
    const loader=document.createElement('faceplate-partial');
    const age=i=>(i*17)%31;
    loader.setAttribute('method','get');loader.style.height='20px';feed.append(loader);
    function append(n){
        const group=document.createElement('div');
        let markup='';
        for(let k=0;k<n;k++){
            const i=cards.length+k;
            const title=i%4===0?'Rain warning':i%13===0?'Cold front':'Today in space';
            markup+='<article><shreddit-post id="t3_a'+i+'" author="Writer" subreddit-prefixed-name="r/Science" post-title="'+title+'"><a slot="title" href="/r/Science/comments/a'+i+'/story/">'+title+'</a><div slot="text-body">'+
              '<span>A <strong>sample</strong> story about a distant star.</span>'.repeat(5)+'</div><div style="height:'+(80+i%5*19)+'px"></div><button>Reply</button></shreddit-post></article>';
        }
        group.innerHTML=markup;
        for(const el of group.children){
            if(news)el.firstElementChild.setAttribute('created-timestamp',new Date(Date.UTC(2027,0,1)-age(cards.length)*3600000).toISOString());
            cards.push(el);added.set(el,performance.now());
        }
        if(news){loader.before(...group.children);return;}
        loader.before(group);
    }
    append(112);
    if(grid)layout=redditColumns({maxNumOfColumns:3,minColumnWidth:450,maxContWidth:732,maxColumnWidth:732},
        bulk?(reserved,ms,reused)=>passes.push({reserved,ms,reused}):undefined,
        news?list=>reader?.beforeMeasure(list):undefined);
    if(filtered){
        await loadCandidateWasm();
        const config=initialSettings().reddit;
        config.blocklist=['rain warning',...Array.from({length:3400},(_,i)=>'dummy item '+i)];
        config.patterns=[{action:'block',field:'title',enabled:true,pattern:'cold front'}];
        reader=attachFeed(document.body,'reddit',config,()=>location.href,(el,r)=>{
            if(r.warning)bad.push(r.warning);
            if(el===cards[3] && r.hidden)recycledHidden=true;
            if(r.hidden&&added.has(el)){hide.push(performance.now()-added.get(el));added.delete(el)}
        },hidden=>layout?.schedule(hidden),news?redditSession():null,null,()=>grid);
        await reader.refresh();
    }
    await delay(150);await next();
    for(const values of Object.values(perf))values.length=0;
    hide.length=0;added.clear();
    let active=true,previous=performance.now(),furthest=0;
    const start=previous;
    function sample(){
        if(!active)return;
        const t=performance.now(); times.push(t-previous); previous=t; requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
    const placeholder=document.createElement('div');placeholder.className='virtualized-placeholder';
    for(let i=0;i<32;i++){
        const due=start+50*i;
        await delay(Math.max(0,due-performance.now()));
        if(i%8===1)append(32);
        if(i===6)loader.before(placeholder);
        if(i===21)placeholder.remove();
        if(i===15){
            const post=cards[3].firstElementChild;
            post.id='t3_reused';post.setAttribute('post-title','Rain warning');
        }
        if(i===23)cards[3].firstElementChild.setAttribute('post-title','Clear day');
        if(i%4===0)cards[i+1].firstElementChild.lastElementChild.previousElementSibling.style.height='281px';
        aside.replaceChildren(document.createTextNode('Sidebar '+i));
        scrollBy(0,news?(i%16<8?970:-970):270);
        if(news)furthest=Math.max(furthest,scrollY);
        requestAnimationFrame(()=>late.push(performance.now()-due));
    }
    await delay(420);await next();active=false;
    const elapsed=performance.now()-start;
    const p95=a=>[...a].sort((a,b)=>a-b)[Math.ceil(a.length*.95)-1]||0;
    const summary=a=>[a.length,p95(a),Math.max(0,...a),a.reduce((x,y)=>x+y,0)];
    const out={ms:elapsed,gaps:times.filter(d=>d>100).length,frames:summary(times),p95:p95(late),max:Math.max(...late),
        grid:summary(perf.grid),sort:summary(perf.sort),mut:summary(perf.mut),read:summary(perf.read),hide:summary(hide),bad};
    for(const [i,card] of cards.entries()){
        if(card.classList.contains('ff-filtered')!==(filtered&&expect(i)))bad.push('unsettled '+i);
    }
    if(filtered && !recycledHidden)bad.push('recycled card was never blocked');
    if(reader)await reader.refresh();
    await delay(180);
    const columns=new Map(),lastAge=new Map();
    let prevAge;
    const rows=[...cards.entries()];
    if(news){
        if(furthest!==8*970)bad.push('failed to reach scroll target');
        out.reversals=0;out.crossColumn=0;
        rows.sort((a,b)=>{
            const ra=a[1].getBoundingClientRect(),rb=b[1].getBoundingClientRect();
            return ra.top-rb.top || ra.left-rb.left;
        });
    }
    for(const [i,card] of rows){
        const hidden=card.classList.contains('ff-filtered');
        if(hidden!==(filtered&&expect(i)))bad.push('decision '+i);
        if(hidden)continue;
        const rect=card.getBoundingClientRect(),x=Math.round(rect.left);
        if(news){
            if(lastAge.get(x)>age(i))out.reversals++;
            if(prevAge>age(i))out.crossColumn++;
            prevAge=age(i);
            lastAge.set(x,age(i));
        }
        if(!rect.width||Math.abs((columns.get(x)??feed.getBoundingClientRect().top)-rect.top)>1)bad.push('position '+i);
        columns.set(x,rect.bottom);
    }
    if(columns.size!==(grid?3:1))bad.push('columns '+columns.size);
    if(grid&&Math.abs(loader.getBoundingClientRect().top-Math.min(...columns.values()))>1)bad.push('loader');
    if((news?scrollY!==0:!scrollY)||cards.length!==240||late.length!==32)bad.push('incomplete');
    if(bulk){
        const settle=async()=>{for(let i=0;i<5;i++)await next()};
        const coords=n=>{const r=n.getBoundingClientRect();return [r.x,r.y+scrollY]};
        const initial=cards.map(coords);
        const unchanged=start=>cards.slice(start).every((n,i)=>
            coords(n).every((v,k)=>Math.abs(v-initial[i+start][k])<1));
        scrollTo(0,document.body.scrollHeight);await settle();
        const spaces=cards.slice(0,120).map(n=>{
            const p=placeholder.cloneNode();
            p.style.width=n.offsetWidth+'px';p.style.height=n.offsetHeight+'px';
            return p;
        });
        passes.length=0;
        spaces.forEach((p,i)=>cards[i].replaceWith(p));await settle();
        if(!unchanged(120)||!passes.some(p=>p.reserved===spaces.length))bad.push('bulk detach');
        passes.length=0;
        const home=performance.now();
        scrollTo(0,0);
        spaces.forEach((p,i)=>p.replaceWith(cards[i]));
        await next();await next();
        out.homeMs=performance.now()-home;
        await settle();
        out.reused=Math.max(0,...passes.map(p=>p.reused));
        out.restoreMs=Math.max(0,...passes.map(p=>p.ms));
        if(!out.reused || scrollY!==0 || !unchanged(0))bad.push('bulk restore');
    }
    if(grid){
        // A site render clears a card's inline styles, leaving our class in place.
        const reused=cards[1];
        reused.removeAttribute('style');layout.schedule();
        await next();await next();
        if(!reused.style.getPropertyValue('--ffr-y')||!reused.style.getPropertyValue('--ffr-x'))bad.push('lost styles');
        if(variant==='new'){
            layout.close();
            document.querySelector('main').classList.add('subgrid-container');
            document.documentElement.style.setProperty('--flex-nav-width',(innerWidth-700)+'px');
            layout=redditColumns({maxNumOfColumns:3,minColumnWidth:450,maxContWidth:732,maxColumnWidth:732});
            await delay(150);
            const count=()=>Number(document.documentElement.style.getPropertyValue('--ffr-columns'));
            if(count()!==1)bad.push('narrow');
            document.querySelector('main').style.setProperty('--flex-nav-width','32px');
            await delay(200);
            if(count()!==3)bad.push('sidebar');
            layout.close();
            if(feed.querySelector('.ffr-card')||feed.classList.contains('ffr-list'))bad.push('cleanup');
        }
    }
    document.body.dataset.result=JSON.stringify(out);
})().catch(err=>document.body.dataset.result=JSON.stringify({error:String(err),bad:[String(err)]}));
