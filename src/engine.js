// Adapters expose evidence. Only this module defines precedence.
function inspectReddit(card, ids) {
    const title = card.title || '', content = card.content || '';
    const sub = card.subreddit || '', author = card.author || '';
    const url=card.urls || [],alt=card.images || [];
    const any=[title,content].concat(url,author,sub,alt).filter(Boolean);
    let identity = null;
    if (sub && (ids.subreddits.has(sub) || ids.legacySubreddits.has(sub))) identity = ['subreddit', sub];
    else if (author && ids.users.has(author)) identity = ['user', author];
    return {
        allowed: ids.allowSubreddits.has(sub) || ids.allowUsers.has(author),
        combined: title + ' ' + content + (sub ? ' r/' + sub : ''), identity,
        // V5 keyword evidence includes the title. Body-only regexes must not see it.
        fields: {title:[title], description:[content], url,alt,any, content:[card.body === undefined ? content : card.body], subreddit:[sub], author:[author]},
        ordered: [['title',title],['content',content]]
    };
}

function inspectBluesky(card, ids) {
    const authors = card.authorIds || [card.author || ''];
    const account = authors.find(author => ids.blockedAccounts.has(author));
    const images = card.images || [], names = card.names || '', text = card.text || '';
    const labels = card.labels || '', general = card.general || '';
    const title=[text||general], description=[general,labels], url=card.urls || [], byline=authors.concat(names);
    const any=title.concat(description,url,byline,images).filter(Boolean);
    return {
        allowed: authors.some(author => ids.allowedAccounts.has(author)),
        combined: [general,text,names,labels].concat(images).join(' '),
        identity: account ? ['Blocked account',account] : null,
        fields: {title,description,url,byline,any,subreddit:[],text:[text], names:[names], alt:images, labels:[labels], general:[general], author:authors},
        ordered: images.map(value => ['Alt-text keyword',value]).concat([
            ['Author name',names], ['Post text',text], ['ARIA/TITLE attribute',labels], ['General content',general]
        ])
    };
}

function createEngine(site, options) {
    const {keywordExceptions,...rules}=options;
    return compileEngine(site,cleanConfig(site,rules),sites[site].inspect,compileKeywordExceptions(keywordExceptions));
}

function compileEngine(site, config, inspect, exceptions) {
    const block = compileRules(config.blocklist), allow = compileRules(config.allowlist);
    const ids = {};
    for (const key of Object.keys(config.identities)) ids[key] = new Set(config.identities[key]);

    const enabled = config.patterns.filter(rule => rule.enabled);
    // A broken block rule must not disable a valid whitelist or a literal block.
    const allowRules = enabled.filter(rule => rule.action === 'allow');
    const blockRules = enabled.filter(rule => rule.action === 'block');
    const stats={completed:0,timeouts:0};
    const bundle = typeof location!=='undefined' && ((site==='reddit' && location.hostname==='www.reddit.com') ||
        (site==='x' && location.hostname==='x.com'));
    const whitelist = patternQueue(allowRules, 750, stats, bundle), blacklist = patternQueue(blockRules, 750, stats, bundle);
    function warning(result) { return {hidden:false, warning:result.error, rule:result.rule}; }
    function decide(card) {
        const item = inspect(card, ids);
        if (item.allowed || (item.allowFields||[item.combined]).some(text=>matchBlock(text, allow, site))) return Promise.resolve({hidden:false});
        let reason = item.identity;
        const evidence={};
        if (!reason) {
            for (const [field, text] of item.ordered) {
                const hit = matchBlock(text, block, site, evidence, exceptions, /url$/i.test(field));
                if (hit) { reason = [field, hit]; break; }
            }
        }
        const literal = reason ? {hidden:true, reason,span:evidence.span} : {hidden:false};
        function checkBlocks() {
            if (reason || !blockRules.length) return Promise.resolve(literal);
            return blacklist.run(item.fields).then(result => {
                if (result.error) return warning(result);
                const match = result.match;
                if(!match)return literal;
                const text=item.fields[match.field][result.slot];
                const field=match.field==='any' ? Object.keys(item.fields).find(key=>key!=='any' && item.fields[key].includes(text)) : match.field;
                return {hidden:true,reason:[match.field,match.pattern],regex:true,rule:match,
                    field:field||match.field,span:{text,start:result.start,end:result.end}};
            });
        }
        if (!allowRules.length) return checkBlocks();
        return whitelist.run(item.fields).then(result => {
            if (result.error) return warning(result);
            return result.match ? {hidden:false} : checkBlocks();
        });
    }
    return {site, decide,
        regexStats() { return {...stats}; },
        retry() { whitelist.retry(); blacklist.retry(); },
        close() { whitelist.close(); blacklist.close(); }
    };
}
