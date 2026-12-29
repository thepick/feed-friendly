// Only the winning rule is retained. History stays in memory until an explicit export.
function historyText(text){
    // Mask inline URL suffixes without shifting the match offsets.
    return text.replace(/(?:https?:\/\/|www\.)[^\s?#]*[?#][^\s]*/gi,link=>{
        const cut=link.search(/[?#]/);
        return link.slice(0,cut)+'•'.repeat(link.length-cut);
    });
}
function historyEntry(site,state,card,result,fingerprint){
    const field=result.field||result.reason[0],term=result.reason[1];
    const ids=state[site].identities;
    let key='blocklist',name=site,value=term,duplicate=false;
    if(result.regex){
        key='patterns';value=result.rule;
        if(!state[site].patterns.some(rule=>sameValue(rule,value)))name='shared';
    }else if(field==='subreddit')key=ids.subreddits.includes(term)?'subreddits':'legacySubreddits';
    else if(field==='user')key='users';
    else if(field==='Feed')key='blockedFeeds';
    else if(field==='Blocked account')key='blockedAccounts';
    else if(!state[site].blocklist.includes(term))name='shared';
    else duplicate=state.shared.blocklist.includes(term);
    const scope=duplicate?labelFor[site]+' and all sites':labelFor[name];
    const text=historyText(card.title||card.text||card.general||card.author||'Post').slice(0,180);
    const rule=historyText(result.regex?'Regex · '+(value.name||term):term);
    const reason=field+' · '+(rule.length>88?rule.slice(0,87)+'…':rule)+' · '+scope;
    const span=result.span||{text:term,start:0,end:term.length};
    const source=span.text,start=span.start,end=span.end;
    const url=field==='url'||(card.urls||[]).includes(source)||(card.quote && card.quote.urls.includes(source));
    // Keep query strings and fragments out of the panel.
    const cut=url?source.search(/[?#]/):-1;
    const safe=historyText(cut<0?source:source.slice(0,cut));
    const excerpt=end>safe.length?{before:'URL parameters · ',hit:'Match hidden for privacy',after:''}:{
        before:(start>54?'…':'')+safe.slice(Math.max(0,start-54),start).replace(/^\s+/,''),
        hit:safe.slice(start,end),
        after:safe.slice(end,end+54).replace(/\s+$/,'')+(safe.length>end+54?'…':'')
    };
    const inline=safe===text && cut<0;
    if(inline){excerpt.before=text.slice(0,start);excerpt.after=text.slice(end);}
    const details={field,scope,author:historyText(card.author||''),source:historyText(card.subreddit||card.feed||''),
        link:postLink(site,card)};
    return {text,reason,excerpt,inline,target:{name,key,value},fingerprint,details};
}

function postLink(site,card){
    if(site==='reddit' && card.id)return 'https://www.reddit.com/comments/'+encodeURIComponent(card.id)+'/';
    if(site==='x' && card.statusId)return 'https://x.com/'+encodeURIComponent(card.author)+'/status/'+card.statusId;
    const link=site==='bluesky'?card.identity?.url:site==='inoreader'?card.urls?.[0]:'';
    if(!link)return '';
    try{
        const u=new URL(link);
        if(/^https?:$/.test(u.protocol) && !u.username && !u.password)return u.origin+u.pathname;
    }catch{}
    return '';
}

function hiddenRows(site,historyMap){
    // The internal fingerprint contains raw post data. Only send these fields.
    return Array.from(historyMap.values(),({text,excerpt,target,details})=>{
        const {key,value}=target,regex=key==='patterns';
        // A broad regex can match an entire article. Export only an excerpt.
        const truncated=excerpt.hit.length>512;
        const matched=truncated?excerpt.hit.slice(0,256)+'…'+excerpt.hit.slice(-256):excerpt.hit;
        return {site:labelFor[site],title:text,...details,
            type:regex?'regex':key==='blocklist'?'keyword':key,
            rule:historyText(regex?value.pattern:value),ruleName:regex?historyText(value.name||''):'',
            flags:regex?value.flags||'iu':'',ruleField:regex?value.field:'',matched,truncated,
            context:excerpt.before+matched+excerpt.after};
    }).reverse();
}

function drawExcerpt(parent,entry){
    const excerpt=entry.excerpt;
    if(!entry.inline)element(parent,'strong',entry.text);
    if(!entry.inline)element(parent,'small',entry.reason);
    const line=entry.inline?element(parent,'strong',null,'headline'):element(parent,'div',null,'excerpt');
    line.dir='auto';
    line.appendChild(document.createTextNode(excerpt.before));
    element(line,'mark',excerpt.hit);
    line.appendChild(document.createTextNode(excerpt.after));
    if(entry.inline)element(parent,'small',entry.reason);
}
