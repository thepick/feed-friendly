const BACKUP_FILE_BYTES = 10 * 1024 * 1024, FILTER_TEXT_BYTES = 8 * 1024 * 1024;
function normalizeFilterList(values, label) {
    if (!Array.isArray(values)) throw new Error(label + ' must be a list of text entries.');
    const result = [], seen = new Set();
    for (const value of values) {
        if (typeof value !== 'string') throw new Error(label + ' contains a non-text entry.');
        const term = value.trim().toLowerCase();
        if (/[\r\n]/.test(term)) throw new Error(label + ' entries must each fit on one line. Split multiline entries before importing.');
        if (term.length > 10000) throw new Error(label + ' entries must be at most 10,000 characters (UTF-16 units).');
        if (term && !seen.has(term)) {
            seen.add(term); result.push(term);
            if (result.length > 100000) throw new Error(label + ' must contain at most 100,000 unique entries.');
        }
    }
    return result;
}
function validateSharedFilters(blocklist, allowlist) {
    const shared = { blocklist: normalizeFilterList(blocklist, 'Blocklist'), allowlist: normalizeFilterList(allowlist, 'Allowlist') };
    const bytes = new TextEncoder().encode(shared.blocklist.join('\n')).length + new TextEncoder().encode(shared.allowlist.join('\n')).length;
    if (bytes > FILTER_TEXT_BYTES) throw new Error('Combined normalized filter text must be at most 8 MiB of UTF-8 text.');
    return shared;
}
function backupObject(value, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(label + ' must be an object.');
}
function backupFields(value, names, label) {
    backupObject(value, label);
    for (const key of Object.keys(value)) {
        if (names.indexOf(key) === -1) throw new Error(label + ' contains an unsupported field: ' + key + '. Remove unknown fields and credentials before importing.');
    }
}
const redditFilterKeys = ['subreddits', 'users', 'allowSubreddits', 'allowUsers', 'legacySubreddits'];
function redditName(value, user) {
    const name = String(value || '').trim().toLowerCase();
    return (user ? /^[a-z0-9_-]{1,20}$/ : /^[a-z0-9_]{1,21}$/).test(name) ? name : '';
}
function validateRedditFilters(value) {
    backupFields(value, redditFilterKeys, 'Reddit filters');
    const result = {};
    for (const key of redditFilterKeys) {
        const user = key === 'users' || key === 'allowUsers';
        result[key] = normalizeFilterList(Object.prototype.hasOwnProperty.call(value, key) ? value[key] : [], key);
        if (result[key].some(name => !redditName(name, user))) throw new Error('Invalid Reddit name in ' + key + '.');
    }
    return result;
}
const blueskyFilterKeys = ['blockedAccounts', 'allowedAccounts'];
function blueskyAccount(value, legacy) {
    const raw = value.trim().toLowerCase(), name = raw.replace(/^@/, '');
    const handle = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
    const valid = name.length <= 253 && (handle.test(name) || /^did:plc:[a-z2-7]{24}$/.test(name) ||
        (name.startsWith('did:web:') && handle.test(name.slice(8))));
    return valid || (legacy && /^@[a-z0-9._:-]+$/.test(raw)) ? '@' + name : '';
}
function validateBlueskyFilters(value) {
    backupFields(value, blueskyFilterKeys, 'Bluesky filters');
    const filters = {};
    for (const key of blueskyFilterKeys) {
        const entries = normalizeFilterList(Object.prototype.hasOwnProperty.call(value, key) ? value[key] : [], key);
        filters[key] = Array.from(new Set(entries.map(term => blueskyAccount(term, key === 'allowedAccounts'))));
        if (filters[key].includes('')) throw new Error('Use a Bluesky handle or DID in ' + key + '.');
    }
    return filters;
}
