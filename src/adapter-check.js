// Never retain text, identifiers, addresses, rules, exception messages or DOM nodes in reports.
function adapterCheck(site,reader=sites[site].reader()) {
    const probes={
        reddit:['shreddit-feed','article','shreddit-post','[slot="title"]','[slot="load-after"]','#end-of-feed-tracker','.virtualized-placeholder'],
        bluesky:['[data-testid^="feedItem-by-"]','[data-testid="postText"]','a[href*="/post/"]','[data-list-row]'],
        inoreader:['#reader_pane','div.ar','.article_title_link','.article_magazine_title_link','.article_tile_content'],
        x:['main [role="tab"][aria-selected="true"]','ul[data-virtualized]','li[data-index]','[role="article"]','article','div[lang]']
    };
    const rows=document.querySelectorAll(reader.selector);
    const result={selector:reader.selector,candidates:rows.length,selectors:{},tested:0,mapped:0,readable:0,errors:0,fields:{}};
    for(const selector of probes[site])result.selectors[selector]=document.querySelectorAll(selector).length;
    const seen=new Set();
    for(let i=rows.length-1;i>=Math.max(0,rows.length-32) && seen.size<8;i--){
        result.tested++;
        try{
            const node=reader.card(rows[i]);
            if(!node || seen.has(node))continue;
            seen.add(node);result.mapped++;
            const data=reader.read(node);
            if(!data)continue;
            result.readable++;
            for(const field of ['title','text','body','content','description','descriptions','author','subreddit','feed','images','urls','video']){
                if(!(field in data))continue;
                const v=data[field];
                result.fields[field]=(result.fields[field]||0)+Number(Array.isArray(v)?v.length>0:!!v);
            }
        }catch{result.errors++;}
    }
    return result;
}

function diagnosticFindings(view,check,totals){
    const out=[];
    if(view.statusFailed)out.push('Feed status check failed. Inspect the adapter sample.');
    else if(!view.ready)out.push('Settings unavailable.');
    if(!view.supported&&!view.statusFailed)out.push('Feed route or timeline not recognized.');
    else if(check.errors)out.push('Post reader failed. Check the adapter sample.');
    else if(!check.candidates)out.push('No post candidates. Check page loading and selector counts.');
    else if(!check.readable)out.push('No readable posts in the sample. Check mapping and field selectors.');
    else if(check.fields.title===0)out.push('Sampled posts lack titles. Check title selectors.');
    if(view.supported && view.feed && (view.end || view.bottomPx<=80)){
        if(!view.marker && view.continuation==='end')
            out.push('Reddit sent an end marker with no next-page loader.');
        else if(!view.marker && view.continuation==='after')
            out.push('Reddit sent a next-page token. No loader is on the page.');
        else if(view.end && !view.marker)out.push('Reddit shows an end marker. Response inconclusive.');
        else if(!view.marker)out.push('No next-page marker near the bottom.');
        else if(!view.markerHeight)out.push('Next-page marker has zero height.');
        else if(view.markerTop+view.markerHeight<0)out.push('Next-page marker is above the viewport.');
        else if(view.retryControl)out.push('Check the loader for a retry button.');
        else if(view.bottomIdleMs>=8000)out.push('No new cards or marker at the bottom for at least 8 seconds.');
    }
    if(totals.httpErrors)out.push('Reddit feed requests returned HTTP errors.');
    if(totals.timerGaps)out.push('Visible tab timer gaps detected.');
    if(view.timeouts)out.push('Regex timeouts reported by this feed.');
    if(totals.warnings)out.push('Filtering reported warnings.');
    return out;
}
