function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function foldText(value) {
    return value.normalize('NFKC').replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').toLowerCase();
}

const phraseSeparators = new RegExp('[\\s\\p{Pd}_]+', 'gu');

function phraseText(value) {
    return value.replace(phraseSeparators, ' ');
}

// A conservative candidate index; the existing matcher still decides every match.
function indexText(text) { return text.toUpperCase().toLowerCase().replace(/\u03c2/g, '\u03c3'); }
function variantsFor(entry) {
    const words = [entry];
    if (/^[a-z]+$/.test(entry)) {
        if (/[^aeiou]y$/.test(entry)) words.push(entry.slice(0, -1) + 'ies');
        else if (/(s|x|z|ch|sh)$/.test(entry)) words.push(entry + 'es');
        else words.push(entry + 's');
    }
    return words;
}
function buildMatchIndex(entries) {
    const index = new Map();
    index.needles = [];
    entries.forEach((term, position) => {
        let entry = foldText(term).trim();
        if (!entry) return;
        // The index can broaden separators. Final single-term checks must stay literal.
        index.needles[position] = variantsFor(entry).map(word => indexText(phraseText(word)));
        if (/^[a-z]+$/.test(entry) && /[^aeiou]y$/.test(entry)) entry = entry.slice(0, -1);
        const key = indexText(phraseText(entry)).slice(0, 3);
        if (!index.has(key)) index.set(key, []);
        index.get(key).push(position);
    });
    return index;
}
function matchCandidates(text, phrases, index) {
    const found = new Set(), visited = new Set();
    for (const value of [indexText(text), indexText(phrases)]) {
        for (let start = 0; start < value.length; start++) {
            for (let length = 1; length <= 3 && start + length <= value.length; length++) {
                const key = value.slice(start, start + length);
                if (visited.has(key)) continue;
                visited.add(key);
                const positions = index.get(key);
                if (positions) for (const position of positions) found.add(position);
            }
        }
    }
    const searchable = indexText(text), searchablePhrases = indexText(phrases);
    return Array.from(found).filter(position => index.needles[position].some(needle => searchable.indexOf(needle) !== -1 || searchablePhrases.indexOf(needle) !== -1)).sort((a, b) => a - b);
}
// WebAssembly candidate lookup. JavaScript verifies the final match.
let candidateWasmModule = null, wasmQueries = 0;
const candidateWasmIndexes = new WeakMap();
const candidateWasmPayload = "__WASM__";
// Very large imported lists remain supported by the original matcher.
const candidateWasmMaxIndexWords = 500000;
const candidateWasmMaxQueryWords = 1000000;

function loadCandidateWasm() {
    if (typeof WebAssembly === 'undefined' || typeof WebAssembly.compile !== 'function' ||
        typeof atob !== 'function') return Promise.resolve();
    return Promise.resolve().then(() => {
        const bytes = Uint8Array.from(atob(candidateWasmPayload), char => char.charCodeAt(0));
        return WebAssembly.compile(bytes);
    }).then(module => { candidateWasmModule = module; }, () => {});
}

function writeCandidateUnits(buffer, offset, text) {
    for (let i = 0; i < text.length; i++) buffer[offset + i] = text.charCodeAt(i);
    return offset + text.length;
}

function buildCandidateWasm(module, index) {
    const keys = new Array(index.needles.length);
    for (const [key, positions] of index) {
        for (const position of positions) keys[position] = key;
    }
    let length = 1;
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        length++;
        if (key !== undefined) {
            length += 1 + key.length;
            for (const needle of index.needles[i]) length += 1 + needle.length;
        }
        if (length > candidateWasmMaxIndexWords) throw new Error('Candidate index exceeds the Wasm memory budget');
    }
    const api = new WebAssembly.Instance(module).exports;
    const pointer = api.reserve_input(length);
    const buffer = new Uint32Array(api.memory.buffer, pointer, length);
    buffer[0] = keys.length;
    let offset = 1;
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i], needles = index.needles[i];
        if (key === undefined) {
            buffer[offset++] = 0;
            continue;
        }
        buffer[offset++] = key.length;
        offset = writeCandidateUnits(buffer, offset, key);
        buffer[offset++] = needles.length;
        for (const needle of needles) {
            buffer[offset++] = needle.length;
            offset = writeCandidateUnits(buffer, offset, needle);
        }
    }
    if (api.build(length) !== 1) throw new Error('Wasm candidate index could not be built');
    return api;
}

function prepareCandidateQuery(api, text, phrases) {
    const length = text.length + phrases.length;
    const pointer = api.reserve_input(length);
    const buffer = new Uint32Array(api.memory.buffer, pointer, length);
    writeCandidateUnits(buffer, writeCandidateUnits(buffer, 0, text), phrases);
}

function readCandidateResult(api, count) {
    if (count < 0) throw new Error('Wasm candidate lookup failed');
    if (count === 0) return [];
    return new Uint32Array(api.memory.buffer, api.result_ptr(), count).slice();
}

function matchWasmCandidates(text, phrases, index) {
    if (!candidateWasmModule || !index || !index.needles) return null;
    if (!index.needles.length || (!text.length && !phrases.length)) return [];
    if (text.length + phrases.length > candidateWasmMaxQueryWords) return null;
    try {
        let api = candidateWasmIndexes.get(index);
        if (api === null) return null;
        if (!api) {
            api = buildCandidateWasm(candidateWasmModule, index);
            candidateWasmIndexes.set(index, api);
        }
        const raw = indexText(text), normalized = indexText(phrases);
        const second = normalized === raw ? '' : normalized;
        if (raw.length + second.length > candidateWasmMaxQueryWords) return null;
        prepareCandidateQuery(api, raw, second);
        const answer = readCandidateResult(api, api.find(raw.length, second.length));
        wasmQueries++;
        return answer;
    } catch (e) {
        candidateWasmIndexes.set(index, null);
        return null;
    }
}

function compileRules(entries) {
    const normalized = [], rules = [];
    for (const original of entries) {
        const entry = foldText(original).trim();
        if (!entry) continue;
        normalized.push(entry);
        if (/\s/.test(entry)) {
            rules.push({ original, phrase: entry, normalizedPhrase: phraseText(entry) });
            continue;
        }
        rules.push({ original, source: '(^|[^\\p{L}\\p{N}_])(' + variantsFor(entry).map(escapeRegex).join('|') + ')(?=$|[^\\p{L}\\p{N}_])' });
    }
    rules.index = buildMatchIndex(normalized);
    return rules;
}

// Convert a span in the normalized search key back to its source text.
// Only winning entries need a mapping. Skip all work for ordinary ASCII.
function matchSpan(raw, folded, phrase, start, end) {
    if (phrase && phraseText(folded)!==folded) {
        let offset=0, gap=false, left=-1, right=0;
        const sep=new RegExp('[\\s\\p{Pd}_]','u');
        for(let i=0;i<folded.length;i++){
            const space=sep.test(folded[i]);
            if(!(space && gap)){
                if(offset===end)break;
                if(offset===start)left=i;
                offset++;
            }
            gap=space;right=i+1;
        }
        start=left;end=right;
    }
    if(raw.normalize('NFKC')!==raw || raw.length!==folded.length){
        // Prefix lengths handle compatibility forms and zero-width characters.
        function locate(target){
            let low=0,high=raw.length;
            while(low<high){
                const mid=Math.floor((low+high)/2);
                if(foldText(raw.slice(0,mid)).length<target)low=mid+1;
                else high=mid;
            }
            return low;
        }
        start=locate(start+1)-1;end=locate(end);
        if(start>0 && /[\uDC00-\uDFFF]/.test(raw[start]))start--;
        if(end<raw.length && /[\uDC00-\uDFFF]/.test(raw[end]))end++;
        while(end<raw.length && new RegExp('\\p{M}','u').test(raw[end]))end++;
    }
    return {text:raw,start,end};
}

// Only literal single words can be excepted. Store each word's offset so
// overlapping rules still see the original evidence, including its offsets.
function compileKeywordExceptions(entries) {
    if(entries===undefined)return null;
    entries=normalizeFilterList(entries,'Keyword exceptions');
    if(!entries.length)return null;
    if(entries.length>250)throw Error('Use at most 250 keyword exceptions.');
    const map=new Map();
    for(const entry of entries){
        const parts=foldText(entry).split('|').map(s=>s.trim());
        const [word,phrase]=parts;
        const words=phrase?.split(' ')||[];
        if(parts.length!==2 || entry.length>200 || !/^[\p{L}\p{N}]+$/u.test(word) ||
            words.length<2 || words.includes('') || words.filter(w=>w===word).length!==1){
            throw Error('Use one keyword exception per line, like “crane | paper crane”. Include the word once in a longer phrase.');
        }
        if(!map.has(word))map.set(word,[]);
        const offset=words.slice(0,words.indexOf(word)).reduce((n,w)=>n+w.length+1,0);
        map.get(word).push({phrase,offset});
    }
    return map;
}

function exceptedOccurrence(text,match,exceptions,url) {
    const choices=exceptions.get(match[2]);
    if(!choices)return false;
    let start=match.index+match[1].length;
    if(url){
        // Compare decoded slug separators without changing the match evidence.
        const slug=s=>s.replace(/(?:%20|[-_+])+/gi,' ');
        const left=slug(text.slice(Math.max(0,start-620),start));
        text=left+slug(text.slice(start,start+620));
        start=left.length;
    }
    return choices.some(({phrase,offset})=>{
        const left=start-offset, right=left+phrase.length;
        return left>=0 && text.startsWith(phrase,left) &&
            !/[\p{L}\p{M}\p{N}_]$/u.test(text.slice(Math.max(0,left-2),left)) &&
            !/^[\p{L}\p{M}\p{N}_]/u.test(text.slice(right,right+2));
    });
}

function matchBlock(raw, rules, site, evidence, exceptions, url=false) {
    if (!raw || !rules.length) return null;
    const text=foldText(raw), phrases=phraseText(text);
    const candidates=matchWasmCandidates(text,phrases,rules.index);
    for(const position of candidates===null ? matchCandidates(text,phrases,rules.index||new Map()) : candidates){
        const rule=rules[position], phrase=rule.phrase!==undefined;
        if(!rule.regex){
            const boundary='[^\\p{L}\\p{N}\\p{M}]';
            const source=phrase?'(^|'+boundary+')('+escapeRegex(rule.normalizedPhrase)+')(?=$|'+boundary+')':rule.source;
            rule.regex=new RegExp(source,'iu');
        }
        let match=rule.regex.exec(phrase?phrases:text);
        if(!match)continue;
        if(exceptions && !phrase && exceptions.has(foldText(rule.original))){
            const skip=()=>match[2]===foldText(rule.original) && exceptedOccurrence(text,match,exceptions,url);
            if(skip()){
                const next=new RegExp(rule.regex.source,'giu');
                next.lastIndex=match.index+match[0].length;
                do { match=next.exec(text); } while(match && skip());
                if(!match)continue;
            }
        }
        if(evidence){
            const start=match.index+match[1].length;
            evidence.span=matchSpan(raw,text,phrase,start,start+match[2].length);
        }
        return rule.original;
    }
    return null;
}
