// Portable settings only. A remote document may have no layout at all.
const syncRules = ['shared', ...siteNames];
const syncLayouts = siteNames.map(site=>site+'Layout');

function syncFields(state, keys) {
    return Object.fromEntries(keys.map(key=>{
        // Keep the ordering switch local so older devices can still read
        // layout sync documents and continue syncing their filter rules.
        if(keys===syncLayouts && state[key].nativeOrder){
            const {nativeOrder,...portable}=state[key];
            return [key,portable];
        }
        return [key,state[key]];
    }));
}
function syncDocument(local, layouts=false, previous=null) {
    const state=validatedSettings(local);
    const doc={version:1, rules:syncFields(state,syncRules)};
    if(layouts)doc.layouts=syncFields(state,syncLayouts);
    else if(previous?.layouts)doc.layouts=copyValue(previous.layouts);
    return doc;
}
function syncSettings(doc, local, layouts=false) {
    const state={...doc.rules,...(layouts && doc.layouts || syncFields(local,syncLayouts))};
    for(const key of syncLayouts)if(local[key].nativeOrder)state[key]={...state[key],nativeOrder:true};
    return validatedSettings(state);
}
function parseSync(text) {
    if(typeof text!=='string' || text.length>maxBackup || new TextEncoder().encode(text).length>maxBackup)
        throw Error('Invalid or oversized sync file.');
    const doc=JSON.parse(text);
    backupFields(doc,['version','rules','layouts'],'Sync file');
    if(doc.version!==1)throw Error('Unsupported sync version.');
    backupFields(doc.rules,syncRules,'Rules');
    if('layouts' in doc)backupFields(doc.layouts,syncLayouts,'Layouts');
    // Reject truncated data and anything validation would silently discard.
    const clean=syncDocument(syncSettings(doc,initialSettings(),true),'layouts' in doc);
    if(!sameValue(doc.rules,clean.rules) || !sameValue(doc.layouts,clean.layouts))
        throw Error('Sync file is incomplete or not in canonical order.');
    return clean;
}

// There are no persistent rule IDs. Never guess whether a replaced rule
// was edited or deleted. A single changed side retains its exact order.
function syncList(base,a,b) {
    const original=new Set(base), left=new Set(a), right=new Set(b);
    const kept=base.filter(x=>left.has(x)&&right.has(x));
    const additions=[];
    for(const [side,own,other] of [[a,left,right],[b,right,left]]){
        const old=side.filter(x=>original.has(x));
        const added=side.filter(x=>!original.has(x));
        if(!sameValue(old,base.filter(x=>own.has(x))))return null;
        if(added.length && old.length!==base.length)return null;
        if(added.some(x=>other.has(x)))return null;
        if(added.length)additions.push({side,other,added});
    }
    // A pure removal on the other side does not compete for an insertion slot.
    if(additions.length===1){
        const {side,other}=additions[0];
        return side.filter(x=>!original.has(x)||other.has(x));
    }
    if(additions.some(({side,added})=>!sameValue(side.slice(base.length),added)))return null;
    // Stable peer-independent order, preserving each appended group.
    additions.sort((x,y)=>x.added[0]<y.added[0]?-1:1);
    return kept.concat(...additions.map(entry=>entry.added));
}

function opposingSyncRules(state) {
    const found=new Set();
    function check(site,field,blocks,allows){
        const allowed=new Set(allows);
        for(const term of blocks)if(allowed.has(term))found.add(JSON.stringify([site,field,term]));
    }
    for(const site of siteNames){
        const r=state[site], ids=r.identities;
        check(site,'keywords',r.blocklist.concat(state.shared.blocklist),r.allowlist.concat(state.shared.allowlist));
        if(site==='reddit'){
            check(site,'users',ids.users,ids.allowUsers);
            check(site,'communities',ids.subreddits.concat(ids.legacySubreddits),ids.allowSubreddits);
        }else if(site==='inoreader')check(site,'feeds',ids.blockedFeeds,ids.exemptFeeds);
        else check(site,'accounts',ids.blockedAccounts,ids.allowedAccounts);
        const patterns=r.patterns.concat(state.shared.patterns).filter(p=>p.enabled);
        const terms=action=>patterns.filter(p=>p.action===action).map(p=>JSON.stringify([p.field,p.pattern,p.flags]));
        check(site,'regex',terms('block'),terms('allow'));
    }
    return found;
}

function mergeSync(base,local,remote,layouts=false) {
    const conflicts=[];
    if(!base)return {conflicts:['Missing shared version']};
    function mergeValue(old,a,b,path){
        if(sameValue(a,b)||sameValue(old,b))return a;
        if(sameValue(old,a))return b;
        if(Array.isArray(old) && a && b){
            if(!path.endsWith('.patterns')){
                const combined=syncList(old,a,b);
                if(combined)return combined;
            }
        }else if(old && !Array.isArray(old) && typeof old==='object'){
            const keys=new Set([...Object.keys(old),...Object.keys(a),...Object.keys(b)]);
            return Object.fromEntries([...keys].map(k=>[k,mergeValue(old[k],a[k],b[k],path?path+'.'+k:k)])
                .filter(([,v])=>v!==undefined));
        }
        conflicts.push(path);
        return a;
    }
    const other=syncSettings(remote,local,layouts);
    const prior=syncSettings(base,local,layouts);
    if(layouts && !base.layouts && remote.layouts && !sameValue(remote.layouts,syncFields(local,syncLayouts)))
        conflicts.push('Layouts need review');
    if(layouts && base.layouts && !remote.layouts)conflicts.push('Missing layouts');
    const merged=mergeValue(prior,local,other,'');
    const left=opposingSyncRules(local), right=opposingSyncRules(other);
    for(const key of opposingSyncRules(merged)){
        if(!left.has(key)&&!right.has(key)){
            const [site,field]=JSON.parse(key);
            conflicts.push(site+'.'+field);
        }
    }
    if(conflicts.length)return {conflicts:[...new Set(conflicts)]};
    try{
        const state=validatedSettings(merged);
        if(sameValue(state,merged))return {state,conflicts:[]};
    }catch{} // Valid copies may together exceed the existing limits.
    return {conflicts:['Combined rules require review']};
}
