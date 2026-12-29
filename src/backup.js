function cleanConfig(site, value, sharedBlocks) {
    if (!siteNames.includes(site)) throw Error('Unknown platform');
    backupFields(value, ['blocklist','allowlist','identities','patterns'], 'Site settings');
    const lists = validateSharedFilters(value.blocklist, value.allowlist);
    const raw = value.identities === undefined ? {} : value.identities;
    const ids = site === 'reddit' ? validateRedditFilters(raw) : site==='inoreader'?validateInoreaderFilters(raw):
        site==='x'?validateXFilters(raw):validateBlueskyFilters(raw);
    if (site === 'reddit') {
        const terms = new Set(lists.blocklist.concat(sharedBlocks || []));
        ids.legacySubreddits = ids.legacySubreddits.filter(term => terms.has(term));
    }
    lists.identities = ids;
    lists.patterns = cleanPatterns(value.patterns === undefined ? [] : value.patterns, site);
    return lists;
}

// Older lists used explicit prefixes for accounts. Do not reinterpret a foreign backup.
function splitLegacy(site, lists) {
    const reddit = site === 'reddit';
    const ids = reddit ? validateRedditFilters({}) : validateBlueskyFilters({});
    for (const key of ['blocklist','allowlist']) {
        const allow = key === 'allowlist';
        lists[key] = lists[key].filter(term => {
            if (reddit) {
                const user = term.startsWith('u/');
                const name = (user || term.startsWith('r/')) && redditName(term.slice(2), user);
                if (!name) return true;
                const group = user ? (allow ? 'allowUsers':'users') : (allow ? 'allowSubreddits':'subreddits');
                ids[group].push(name);
            } else {
                const account = term.startsWith('@') && blueskyAccount(term, allow);
                if (!account) return true;
                ids[allow ? 'allowedAccounts':'blockedAccounts'].push(account);
            }
            return false;
        });
    }
    if (reddit) ids.legacySubreddits = lists.blocklist.filter(term => redditName(term, false));
    return ids;
}

// Returns a preview. A missing identity section is not permission to clear saved accounts.
function previewBackup(site, text, current, sharedBlocks) {
    if (typeof text !== 'string' || new TextEncoder().encode(text).length > BACKUP_FILE_BYTES) throw Error('Invalid backup size');
    const data = JSON.parse(text, (key,value) => {
        if (/^(?:__proto__|constructor|prototype)$|secret|token|password|api[_-]?key|authorization|credential/i.test(key))
            throw Error('Unsafe backup field');
        return value;
    });
    backupObject(data, 'Backup');
    if (data.version !== 1) throw Error('Unsupported backup version');
    const base = cleanConfig(site, current === undefined ? {blocklist:[],allowlist:[]} : current, sharedBlocks);
    let source, lists, typed, patterns;
    if (data.format === 'unified-content-filter-backup') {
        backupObject(data.shared, 'Shared rules');
        lists = validateSharedFilters(data.shared.blocklist, data.shared.allowlist);
        if (data.platforms !== undefined) {
            backupFields(data.platforms, ['reddit','bluesky'], 'Platforms');
            for (const name of Object.keys(data.platforms)) {
                backupObject(data.platforms[name], 'Platform');
                if (data.platforms[name].filters !== undefined) throw Error('Expected top-level identity lists');
            }
        }
        if (data.redditFilters !== undefined) validateRedditFilters(data.redditFilters);
        if (data.blueskyFilters !== undefined) validateBlueskyFilters(data.blueskyFilters);
        typed = data[site + 'Filters'];
        if(data.shared.regexRules!==undefined){
            const rules=data.shared.regexRules;
            if(!Array.isArray(rules)||rules.length>500)throw Error('Expected up to 500 legacy regex rules.');
            const fields={Title:'title',Description:'description',URL:'url','Any field':'any',
                Author:site==='reddit'?'author':'byline',Community:'subreddit','Alt text':'alt'};
            patterns=rules.map(rule=>{
                backupFields(rule,['name','pattern','field','enabled'],'Legacy regex');
                if(typeof rule.field!=='string'||!Object.prototype.hasOwnProperty.call(fields,rule.field))
                    throw Error('Unknown legacy regex field.');
                return {name:rule.name,action:'block',field:fields[rule.field],pattern:rule.pattern,enabled:rule.enabled,flags:'i'};
            });
        }
        if (typed === undefined && !data.redditFilters && !data.blueskyFilters) source = site;
    } else if (data.format === 'bluesky-content-manager-settings') {
        source = 'bluesky';
        backupObject(data.settings, 'Bluesky settings');
        lists = validateSharedFilters(data.settings.filteredTerms, data.settings.manualWhitelistTerms);
    } else if (['reddit-advanced-content-filter-settings','reddit-advanced-content-filter-ai-settings'].includes(data.format)) {
        source = 'reddit';
        lists = validateSharedFilters(data.blocklist, data.whitelist);
    } else throw Error('Unsupported format');
    // A supplied empty list clears that list. A missing list keeps its draft value.
    lists.identities = Object.assign({},base.identities,typed);
    if (source === site) {
        const old = splitLegacy(site, lists);
        for (const key of Object.keys(old)) lists.identities[key] = base.identities[key].concat(old[key]);
    }
    lists.patterns = patterns===undefined ? base.patterns : patterns;
    return cleanConfig(site, lists, sharedBlocks);
}
