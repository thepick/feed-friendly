// Only read the feed cards. Inoreader owns the reader, article controls and read state.
function inoreaderReader(){
    const selector='#reader_pane div.ar';
    const titleLinks='a.article_title_link,a.article_magazine_title_link,a.article_title,h2.article_title a,h3.article_title a';
    function card(node){
        const el=node && node.nodeType===1?node:node && node.parentElement;
        const row=el && el.closest(selector);
        return row && !row.closest('[data-ff-ui],#article_dialog,.article_full_contents,.article_reader,[role="dialog"]')?row:null;
    }
    function text(node,query){
        const el=node.querySelector(query);
        return el?el.textContent.trim():'';
    }
    // Never blindly insert a space in mixed-case brands. Recover known
    // publishers first, including joins such as "AP NewsNFL" and "TimesNASA".
    const publishers = new Set(['The New York Times', 'Raw Story', 'AP News', 'BBC News',
        'ABC News', 'NBC News', 'CBS News', 'Al Jazeera', 'The Guardian', 'The Times of Israel',
        'NewsNation', 'Bloomberg.com', 'Yahoo! News', 'Reuters', 'BBC', 'CNN', 'NPR', 'PBS', 'WSJ',
        'Fox News', 'New York Post', 'The Daily Beast', 'Kyiv Post', 'The Hill', 'USA Today', 'DW.com',
        'ABC News - Breaking News, Latest News and Videos', 'NDTV', 'PetaPixel', 'OpenSnow', 'SoraNews24']);
    function relatedHeadline(part, source) {
        let prefix = part.startsWith(source) ? source : '';
        publishers.forEach(p => {
            if (p.length > prefix.length && part.startsWith(p)) prefix = p;
        });
        if (prefix) return part.slice(prefix.length).trim();
        // The final fragment is often just a publisher. Require a visible join.
        const domain = part.match(/^(?:https?:\/\/)?[\w.-]+\.[a-z]{2,}\/?(?=[A-Z0-9])/);
        if (domain) return part.slice(domain[0].length);
        const join = part.match(/[a-z\u00df-\u017f](?=[\u0e00-\u0e7f\u3040-\u30ff\u4e00-\u9fffA-Z0-9“‘"]|'[A-Z])|[0-9](?=[A-Z][a-z]|\$)|[A-Z]{2,}(?=[A-Z][a-z])/);
        return join ? part.slice(join.index + join[0].length) : '';
    }
    function cleanGoogleNews(card) {
        const title = card.title, raw = card.description;
        const gap = '\u00a0\u00a0', parts = raw.split(gap);
        // The repeated headline disambiguates dashes in either name.
        const repeated = parts[0] && title.startsWith(parts[0] + ' - ');
        const pos = repeated ? parts[0].length : title.lastIndexOf(' - ');
        if (pos <= 0) return;
        const source = title.slice(pos + 3).trim();
        const joined = parts[1] && parts[1].startsWith(source);
        if (!source || (!publishers.has(source) && !(joined && repeated))) return;
        card.publisher = source;
        card.title = title.slice(0, pos).trim();
        if (joined) {
            const headlines = [parts[0], parts[1].slice(source.length).trim()];
            for (let i = 2; i < parts.length; i++) headlines.push(relatedHeadline(parts[i], source));
            // A related link can start with a second outlet label, e.g. "CNN: Headline".
            for(let i=1;i<headlines.length;i++){
                const colon=headlines[i].indexOf(': ');
                if(colon>0 && publishers.has(headlines[i].slice(0,colon)))headlines[i]=headlines[i].slice(colon+2);
            }
            card.description = headlines.filter(line => line && line !== 'See more headlines & perspectives on Google News').join('\n');
        } else if (raw === title) card.description = card.title;
        card.images = card.images.map(alt => {
            if (alt === title || alt === card.title + gap + source) return card.title;
            return alt === raw ? card.description : alt;
        });
    }
    function read(node){
        const link=node.querySelector(titleLinks);
        const title=link?link.textContent.trim():text(node,'h2.article_title,h3.article_title,.article_tile_title,.article_title');
        const feed=text(node,'a[title="Go to feed"],.article_feed_title,.article_feed_name,.article_tile_footer_feed_title,.article_subtitle a[href*="/feed/"]');
        const author=text(node,'.article_author,.article_author_name,[rel="author"]');
        const href=link && link.getAttribute('href');
        let url='';
        if(href && !href.startsWith('#')){
            try{
                const parsed=new URL(href,document.baseURI);
                if((parsed.protocol==='http:' || parsed.protocol==='https:') && !parsed.username && !parsed.password)url=parsed.href;
            }catch(e){}
        }
        const raw=text(node,'.article_magazine_content,.article_tile_content,.article_content,.article_summary,.snippet');
        const images=Array.from(node.querySelectorAll('.article_tile_picture img[alt],.article_content img[alt],.article_magazine_content img[alt],.article_tile_content img[alt]'),
            img=>img.alt.trim()).filter(Boolean);
        const result={id:node.dataset.aid||node.id,title,feed,author,images,urls:url?[url]:[],description:raw};
        if(/^https?:\/\/news\.google\.com\//i.test(url))cleanGoogleNews(result);
        return result;
    }
    return {selector,card,read};
}

function inspectInoreader(card,ids){
    const title=card.title||'',description=card.description||'',author=card.author||'',feed=card.feed||'';
    const key=feed.trim().toLowerCase(), url=card.urls||[];
    // Separate related headlines so phrases cannot straddle two different stories.
    const descriptions=card.publisher?description.split('\n'):[description];
    const alt=[];
    for(const value of card.images||[]){
        if(card.publisher && value===description)alt.push(...descriptions);
        else alt.push(value);
    }
    const ordered=[['title',title]];
    for(const line of descriptions)ordered.push(['description',line]);
    for(const value of url){
        ordered.push(['url',value]);
        try{
            const readable=decodeURIComponent(value).replace(/[-_+]+/g,' ');
            if(readable!==value)ordered.push(['url',readable]);
        }catch(e){}
    }
    for(const value of alt)ordered.push(['alt',value]);
    if(author)ordered.push(['author',author]);
    const any=[title].concat(descriptions,[author,feed],url,alt).filter(Boolean);
    return {
        allowed:!title || ids.exemptFeeds.has(key),
        identity:ids.blockedFeeds.has(key)?['Feed',feed]:null,
        allowFields:ordered.map(entry=>entry[1]),
        combined:ordered.map(entry=>entry[1]).join(' '),
        fields:{title:[title],description:descriptions,url,alt,author:[author],feed:[feed],any},ordered
    };
}

function validateInoreaderFilters(value){
    const keys=sites.inoreader.keys;
    backupFields(value,keys,'Inoreader feeds');
    const result={};
    for(const key of keys)result[key]=normalizeFilterList(value[key]===undefined?[]:value[key],key);
    return result;
}

// A standalone import may add local coverage. Never broaden the other sites.
function importInoreader(file,original){
    if(file.version!==1)throw Error('Unsupported Inoreader backup version.');
    backupFields(file,['format','version','shared','whitelist','exemptFeeds','sensitivity'],'Inoreader backup');
    backupFields(file.shared,['blocklist','regexRules'],'Inoreader lists');
    const raw=file.shared.regexRules;
    if(!Array.isArray(raw)||raw.length>500)throw Error('Invalid Inoreader regex list.');
    const fields={Title:'title',Description:'description',URL:'url','Any field':'any'};
    const patterns=raw.map(rule=>{
        backupFields(rule,['name','pattern','enabled','field'],'Inoreader pattern');
        if(typeof rule.field!=='string'||!Object.prototype.hasOwnProperty.call(fields,rule.field))throw Error('Unknown article field.');
        return {action:'block',field:fields[rule.field],pattern:rule.pattern,enabled:rule.enabled,name:rule.name,flags:'i'};
    });
    const state=copyValue(original), local=state.inoreader;
    const lists=validateSharedFilters(file.shared.blocklist,file.whitelist);
    for(const key of ['blocklist','allowlist']){
        const known=new Set(state.shared[key].concat(local[key]));
        local[key]=local[key].concat(lists[key].filter(t=>!known.has(t)));
    }
    const signature=r=>JSON.stringify([r.field,r.action,r.flags||'iu',r.enabled,r.pattern]);
    const existing=new Set(state.shared.patterns.concat(local.patterns).map(signature));
    for(const rule of cleanPatterns(patterns,'inoreader')){
        const key=signature(rule);
        if(!existing.has(key)){existing.add(key);local.patterns.push(rule);}
    }
    const exempt=normalizeFilterList(file.exemptFeeds,'Exempt feeds');
    local.identities.exemptFeeds=Array.from(new Set(local.identities.exemptFeeds.concat(exempt)));
    return {scope:'Inoreader only',assigned:['shared','inoreader'],state:validatedSettings(state),
        summary:'Adds missing rules and feed exemptions. Shared rules stay active. Duplicate sensitivity and reading history are not imported.'};
}
