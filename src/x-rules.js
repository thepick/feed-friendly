// Keep every segment independent. Account rules and Author see only the original author.
function inspectX(card,ids) {
    const author='@'+card.author;
    const fields={title:[],description:[],alt:[],url:[],author:[author],any:[]};
    const ordered=[],allowFields=[];
    function add(field,name,value) {
        if (!value) return;
        fields[field].push(value);
        fields.any.push(value);
        ordered.push([name,value]);
        allowFields.push(value);
    }
    function collect(part,prefix) {
        add('title',prefix+'Post text',part.text);
        for(const title of part.descriptions)add('description',prefix+'Description',title);
        for(const alt of part.images)add('alt',prefix+'Alt text',alt);
        for(const url of part.urls)add('url',prefix+'URL',url);
    }
    collect(card,'');
    if(card.quote)collect(card.quote,'Quote · ');
    fields.any.push(author);
    return {fields,ordered,allowFields,allowed:ids.allowedAccounts.has(author),
        identity:ids.blockedAccounts.has(author)?['Blocked account',author]:null};
}

function xHandle(value) {
    return /^@?[a-z0-9_]{1,15}$/i.test(value)?'@'+value.toLowerCase().replace(/^@/,''):'';
}
function validateXFilters(raw) {
    backupFields(raw,sites.x.keys,'X accounts');
    const ids={};
    for(const key of sites.x.keys){
        const names=normalizeFilterList(raw[key]===undefined?[]:raw[key],key).map(xHandle);
        if(names.includes(''))throw Error('Enter one X handle per line. Use up to 15 letters, digits or underscores.');
        ids[key]=Array.from(new Set(names));
    }
    return ids;
}
