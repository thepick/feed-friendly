const previousSections=['shared','reddit','bluesky','redditLayout','blueskyLayout'];
const v4Sections=previousSections.concat('inoreader','inoreaderLayout');
const v5Sections=v4Sections.concat('x');
const sections=v5Sections.concat('xLayout');
const labelFor={shared:'All sites'};
for(const name of siteNames){
    labelFor[name]=sites[name].label;
    labelFor[name+'Layout']=sites[name].label+' layout';
}
function ownBackup(file){return ['feed-friendly','feed-filter'].includes(file.format);}
const maxBackup = 64 * 1024 * 1024;
function copyValue(value) { return JSON.parse(JSON.stringify(value)); }
function sameValue(a,b) { return JSON.stringify(a) === JSON.stringify(b); }
function initialSettings() {
    const empty = {blocklist:[],allowlist:[],patterns:[]};
    const result={shared:copyValue(empty)};
    for(const name of siteNames){
        result[name]=cleanConfig(name,empty);
        result[name+'Layout']=layoutOptions({},sites[name].host);
    }
    return result;
}
function effectiveRules(state,site) {
    const config = state[site];
    const rules=cleanConfig(site,{
        blocklist:config.blocklist.concat(state.shared.blocklist),
        allowlist:config.allowlist.concat(state.shared.allowlist),
        identities:config.identities,patterns:config.patterns.concat(state.shared.patterns)
    });
    if(state.shared.keywordExceptions!==undefined)
        rules.keywordExceptions=normalizeFilterList(state.shared.keywordExceptions,'Keyword exceptions');
    return rules;
}
function validatedSettings(state, reading) {
    backupFields(state,sections,'Settings');
    const result = {};
    backupFields(state.shared,['blocklist','allowlist','patterns','keywordExceptions'],'Shared filters');
    result.shared = validateSharedFilters(state.shared.blocklist,state.shared.allowlist);
    result.shared.patterns=cleanPatterns(state.shared.patterns,'shared');
    if(state.shared.keywordExceptions!==undefined){
        const entries=normalizeFilterList(state.shared.keywordExceptions,'Keyword exceptions');
        compileKeywordExceptions(entries);
        if(entries.length)result.shared.keywordExceptions=entries;
    }
    for (const site of siteNames) {
        const config=state[site];
        backupObject(config,'Site settings');
        backupObject(config.identities,'Account rules');
        if(!Array.isArray(config.patterns) || sites[site].keys
            .some(k=>!Array.isArray(config.identities[k]))) throw Error('Incomplete '+labelFor[site]+' settings.');
        result[site] = cleanConfig(site,config,result.shared.blocklist);
        // Concurrent, individually valid revisions may exceed a combined limit.
        // Let users open the editor to reduce a list in that case.
        if(!reading)effectiveRules(result,site);
        const key = site+'Layout', raw = state[key];
        const formatted = layoutOptions(raw,sites[site].host);
        backupFields(raw,Object.keys(formatted),'Layout');
        for (const field of Object.keys(formatted)) {
            if (raw[field] !== formatted[field]) throw Error('Invalid layout value for '+labelFor[site]+'.');
        }
        result[key] = formatted;
    }
    if (!reading && new TextEncoder().encode(JSON.stringify(result)).length > maxBackup-1024)
        throw Error('Settings exceed the 64 MiB backup limit.');
    return result;
}
// Fold whole, ordered lists only. A different order can change the first match.
function shareMatching(input, includePatterns) {
    const state=validatedSettings(input), red=state.reddit, blue=state.bluesky;
    const moved=[], kept=[];
    let widened=0;
    for(const key of ['blocklist','allowlist','patterns']){
        if(key==='patterns' && includePatterns===false)continue;
        const a=red[key], b=blue[key];
        if(!a.length && !b.length)continue;
        const name={blocklist:'blocklist',allowlist:'whitelist',patterns:'regex'}[key];
        const patterns=key==='patterns';
        let count=0;
        const identical=a.length===b.length && a.every((rule,i)=>{
            if(!patterns)return rule===b[i];
            if(!Object.prototype.hasOwnProperty.call(patternFields('shared'),rule.field))return false;
            if(sameValue(rule,b[i]))return true;
            if(rule.action!=='block'||rule.field!=='any'||b[i].field!=='description' ||
                !sameValue(rule,Object.assign({},b[i],{field:'any'})))return false;
            count++;
            return true;
        });
        if(!identical || (patterns && new Set(a.map(r=>r.pattern)).size!==a.length)){
            kept.push(name);continue;
        }
        widened+=count;
        if(patterns){
            const added=new Set(a.map(rule=>JSON.stringify(rule)));
            state.shared.patterns=a.concat(state.shared.patterns.filter(rule=>!added.has(JSON.stringify(rule))));
        }else state.shared[key]=a.concat(state.shared[key]);
        red[key]=[];blue[key]=[];
        moved.push(a.length.toLocaleString()+' '+name);
    }
    const summary=(moved.length?'Reddit and Bluesky → All sites, including Inoreader and X · '+moved.join(', ')+'. ':'')+
        (widened?'Bluesky · '+widened+' regex rules change from Description to Any field. ':'')+
        (kept.length?'Kept site-specific for review · '+kept.join(', ')+'.':'');
    return {state:validatedSettings(state),summary,widened,changed:!!moved.length};
}
function upgradeV2(data){
    backupFields(data.shared,['blocklist','allowlist'],'Shared filters');
    return Object.assign({},data,{shared:Object.assign({patterns:[]},data.shared)});
}
function importDraft(text, site, original) {
    if (new TextEncoder().encode(text).length > maxBackup) throw Error('Backup exceeds 64 MiB.');
    const file = JSON.parse(text);
    backupObject(file,'Backup');
    if (ownBackup(file)) {
        backupFields(file,['format','version','settings','exportedAt'],'Backup');
        if(file.version===2 || file.version===3){
            backupFields(file.settings,previousSections,'Previous settings');
            const old=file.version===2?upgradeV2(file.settings):file.settings;
            const data=Object.assign({},old,{inoreader:original.inoreader,inoreaderLayout:original.inoreaderLayout,x:original.x,xLayout:original.xLayout});
            const result=file.version===2?shareMatching(data):{state:validatedSettings(data)};
            return Object.assign(result,{scope:'Version '+file.version+' · keeps Inoreader and X settings and replaces shared rules',assigned:previousSections});
        }
        if(file.version===4){
            backupFields(file.settings,v4Sections,'Version 4 settings');
            return {scope:'Version 4 · keeps X settings and replaces shared rules',assigned:v4Sections,
                state:validatedSettings(Object.assign({},file.settings,{x:original.x,xLayout:original.xLayout}))};
        }
        if(file.version===5){
            backupFields(file.settings,v5Sections,'Version 5 settings');
            return {scope:'Version 5 · keeps X layout and replaces all rules',assigned:v5Sections,
                state:validatedSettings(Object.assign({},file.settings,{xLayout:original.xLayout}))};
        }
        if (file.version !== 6) throw Error('Unsupported Feed Friendly version.');
        return {scope:'All sites, shared lists and layouts',assigned:sections,state:validatedSettings(file.settings)};
    }
    if(file.format==='inoreader-filter-backup')return importInoreader(file,original);
    if(site==='x')throw Error('Select a Feed Friendly backup. Choose the matching site for a standalone backup.');
    if(site==='inoreader')throw Error('Select an Inoreader or Feed Friendly backup.');
    const draft = Object.assign({},original);
    draft[site] = legacySection(text,file,site,original);
    return {scope:labelFor[site]+' lists only',assigned:[site],state:validatedSettings(draft)};
}

// A unified export can carry both sites. Its keyword list belongs to
// the site the user assigns. A partial overlap never changes scope.
function legacySection(text,file,site,original) {
    const other=site==='reddit'?'bluesky':'reddit';
    const has=name=>file[name+'Filters']!==undefined || (file.platforms && file.platforms[name]!==undefined);
    if ((site==='reddit' && file.format==='bluesky-content-manager-settings') ||
        (site==='bluesky' && /^reddit-advanced-content-filter/.test(file.format)) ||
        (file.format==='unified-content-filter-backup' && has(other) && !has(site)))
        throw Error('This looks like a '+labelFor[other]+' export. Check the selected site.');
    return previewBackup(site,text,original[site],original.shared.blocklist);
}
function importPair(redditText,blueskyText,original) {
    if(redditText===blueskyText)throw Error('The files are identical. Select separate exports or use Import JSON on each site.');
    const state=Object.assign({},original);
    let supplied=true;
    for(const site of ['reddit','bluesky']){
        const text=site==='reddit'?redditText:blueskyText;
        try{
            if(typeof text!=='string' || new TextEncoder().encode(text).length>BACKUP_FILE_BYTES)
                throw Error('Choose a JSON file up to 10 MiB.');
            const file=JSON.parse(text);
            backupObject(file,'Backup');
            if(ownBackup(file))throw Error('Use Import JSON for a Feed Friendly backup.');
            if(!file.shared || !Array.isArray(file.shared.regexRules))supplied=false;
            state[site]=legacySection(text,file,site,original);
        }catch(e){
            throw Error(labelFor[site]+' export. '+(e instanceof SyntaxError?'Invalid JSON.':e.message));
        }
    }
    const preview=shareMatching(state,supplied);
    return Object.assign(preview,{scope:'Reddit and Bluesky lists',assigned:['reddit','bluesky','shared']});
}
