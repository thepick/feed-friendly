// Private beta check. A temporary feed runs on one mounted card only.
// Never add the probe's term to the real rule store, history or output.
function checkFeed(shell,site,version,context,options,usesColumns) {
    const route=context(),red=site==='reddit',reader=sites[site].reader();
    const box=element(shell,'section',null,'toast probe');
    box.setAttribute('aria-label','Feed check');
    element(box,'strong','Feed Friendly · '+labelFor[site]);
    element(box,'small','Private check · '+version);
    const result=element(box,'div','Checking a visible post…');
    result.setAttribute('role','status');
    const geometry=element(box,'div',null,'hint');
    const buttons=element(box,'div',null,'pack');
    let test,card,preview,finished=false,timed,watch;
    function clearTest(){
        if(test){test.close();test=null;}
        // attachFeed normally owns a container. Here the container is the post.
        if(card){card.classList.remove('ff-filtered');card=null;}
    }
    function restore(){
        if(preview){preview.close();preview=null;}
        clearTimeout(timed);
        toggle.textContent='Preview columns';
        geometry.textContent='Previous layout restored.';
    }
    function close(){
        if(finished)return;
        finished=true;clearInterval(watch);clearTest();restore();box.remove();
        window.removeEventListener('pagehide',close);
    }
    function measure(){
        const cards=document.querySelectorAll(site==='inoreader'?'#reader_pane .ar.article_magazine':red?'.ffr-card':'.ffb-item');
        const rects=[];
        for(const el of cards){
            if(site!=='inoreader' && !el.querySelector(red?'shreddit-post':'[data-testid^="feedItem-by-"]'))continue;
            const r=el.getBoundingClientRect();
            if(r.width && r.height && r.top<innerHeight && r.bottom>0)rects.push(r);
            if(rects.length===60)break;
        }
        if(!rects.length){geometry.textContent=site==='inoreader'?'Open a magazine feed to measure columns.':'No positioned posts in view. Scroll to a feed.';return;}
        let collisions=0;
        rects.forEach((a,i)=>{
            for(let j=0;j<i;j++){
                const b=rects[j];
                if(Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2 &&
                    Math.min(a.right,b.right)-Math.max(a.left,b.left)>2)collisions++;
            }
        });
        const columns=new Set(rects.map(r=>Math.round(r.left))).size;
        geometry.textContent=rects.length+' in view · '+columns+(columns===1?' column':' columns')+' · '+collisions+' overlaps';
    }
    function canPreview(){
        if(site==='inoreader')return false;
        return red?location.hostname==='www.reddit.com' && !!document.querySelector('shreddit-feed'):
            innerWidth>=800 && (location.pathname==='/' || /^\/profile\/[^/]+\/(?:feed|lists)\/[^/]+\/?$/.test(location.pathname));
    }
    const toggle=action(buttons,'Preview columns',()=>{
        if(preview){restore();return;}
        if(otherColumns() || usesColumns || !canPreview())return;
        preview=red?redditColumns(options):blueskyColumns(options);
        toggle.textContent='Restore layout';
        geometry.textContent='Previewing for 30 seconds…';
        timed=setTimeout(restore,30000);
    },'primary');
    toggle.hidden=true;
    action(buttons,'Close',close);
    function layoutStatus(){
        if(otherColumns()){
            if(preview)restore();
            toggle.hidden=true;
            geometry.textContent='Separate layout detected. Preview skipped.';
        }else if(preview || usesColumns)measure();
    }
    watch=setInterval(()=>{
        if(context()!==route || !box.isConnected){close();return;}
        layoutStatus();
    },600);
    window.addEventListener('pagehide',close);
    function finish(text){
        clearTest();
        if(finished)return;
        result.textContent=text;
        toggle.hidden=usesColumns||!canPreview()||otherColumns();
        if(!canPreview()&&!usesColumns)geometry.textContent='Layout preview is unavailable on this page.';
        layoutStatus();
    }
    function choose(){
        const wordPattern=new RegExp('[\\p{L}\\p{N}_]{4,}','gu');
        for(const el of document.querySelectorAll(reader.selector)){
            const node=reader.card(el);
            if(!node || node!==el || node.closest('.ff-filtered') || node.querySelector('.ff-filtered'))continue;
            const r=node.getBoundingClientRect();
            if(!r.width || !r.height || r.top>=innerHeight || r.bottom<=0 || getComputedStyle(node).visibility!=='visible')continue;
            const data=reader.read(node);
            const text=site==='bluesky'?data.text:data.title;
            if(!text || text==='(Untitled)')continue;
            const term=(foldText(text).match(wordPattern)||[]).find(w=>w.length<=60 && matchBlock(text,compileRules([w]),site));
            if(term)return {node,term,fingerprint:JSON.stringify(data)};
        }
        return null;
    }
    Promise.resolve().then(()=>{
        if(finished)return;
        const pick=choose();
        if(!pick){finish('No suitable post in view. Scroll and try again.');return;}
        card=pick.node;
        const stable=()=>!finished && route===context() && card && card.isConnected &&
            reader.card(card)===card && JSON.stringify(reader.read(card))===pick.fingerprint;
        test=attachFeed(card,site,{blocklist:[pick.term],allowlist:[]},context);
        return test.refresh().then(()=>{
            if(!stable()){finish('Post changed. Run the check again.');return;}
            if(!test.stillHidden(card,pick.fingerprint) || card.getClientRects().length){
                finish('Could not verify hiding this post.');return;
            }
            return test.replace({blocklist:[pick.term],allowlist:[pick.term]}).then(()=>{
                const passed=stable() && !card.classList.contains('ff-filtered') && card.getBoundingClientRect().width>0;
                finish(passed?'Blocked one post. Whitelist restored it.':'Could not verify restoration.');
            });
        });
    }).catch(()=>finish('Check interrupted. Try again on a feed.'));
    return close;
}
