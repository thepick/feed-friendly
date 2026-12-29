// Only this worker compiles user-entered expressions. Never run them on the page thread.
function patternWorker() {
    let rules;
    self.onmessage = function (event) {
        const data = event.data;
        let current;
        try {
            if (data.rules) {
                rules = data.rules.map(rule => {
                    current = rule;
                    const re = new RegExp(rule.pattern, rule.flags || 'iu');
                    if (re.test('')) throw Error('Pattern matches empty text');
                    return {rule, re};
                });
            }
            for (let i = 0; i < rules.length; i++) {
                const entry = rules[i];
                current = entry.rule;
                const values=data.fields[current.field];
                for(let slot=0;slot<values.length;slot++){
                    const text=values[slot];
                    const hit = entry.re.exec(text);
                    if (!hit) continue;
                    // A zero-width legacy block must not stop other imported rules.
                    if (!hit[0] && current.flags==='i' && current.action==='block')continue;
                    if (!hit[0]) throw Error('Empty match');
                    self.postMessage({match: current,slot,start:hit.index,end:hit.index+hit[0].length});
                    return;
                }
            }
            self.postMessage({});
        } catch (e) {
            self.postMessage({error: 'Invalid pattern', rule: current});
        }
    };
    // Start the match budget only once this worker can accept its first job.
    self.postMessage({ready:true});
}

function patternQueue(rules, timeout, stats, bundle=false) {
    let worker, pending, timer, failed, closed = false, lastTimeout = -Infinity, resumeAt = Infinity;
    const cooldown = 30000;
    const remote=typeof patternPort==='function';
    let sequence=0, ahead=0;
    const keys=remote?[...new Set(rules.map(rule=>rule.field).filter(Boolean))]:[];
    const queue = [];
    function retire(error) {
        clearTimeout(timer);
        const old=worker;
        worker = null;
        ahead=0;
        if (old) old.terminate();
        if (pending) pending.resolve(error);
        pending = null;
    }
    function stop(error) {
        failed = error;
        resumeAt = Infinity;
        retire(error);
        while (queue.length) queue.shift().resolve(error);
    }
    function expired(startup,delivery=false) {
        if(stats)stats.timeouts++;
        const error={error:startup?'Pattern worker startup timeout':delivery?'Pattern delivery timeout':'Pattern timeout'};
        // A multi-rule job cannot reliably identify the rule running at expiry.
        if(!startup && !delivery && rules.length===1)error.rule=rules[0];
        const now=performance.now();
        const repeated=now-lastTimeout<cooldown;
        lastTimeout=now;
        // Never replay the timed-out input. Bound restarts on repeated bad inputs.
        if(repeated){
            stop(error);
            resumeAt=now+cooldown;
            return;
        }
        retire(error);
        pump();
    }
    function arm(startup) {
        if(remote){
            // Charge only scheduled slices when the tab can't service timers.
            // Bound both a silent connection and a repeatedly throttled tab.
            const start=performance.now();
            let remaining=5000;
            function tick(){
                const wall=30000-(performance.now()-start);
                if(remaining<=0 || wall<=0){
                    timer=setTimeout(()=>expired(startup,true),0);
                    return;
                }
                const slice=Math.min(500,remaining,wall);
                remaining-=slice;
                timer=setTimeout(tick,slice);
            }
            tick();
            return;
        }
        const budget=startup?5000:timeout, deadline=performance.now()+budget;
        timer=setTimeout(()=>{
            // A blocked page may dispatch an overdue timer before a finished reply.
            // Yield once for the reply. Cap the extra delay, even after a long stall.
            const late=Math.max(0,performance.now()-deadline);
            timer=setTimeout(()=>expired(startup),Math.min(50,late));
        },budget);
    }
    function send(first) {
        arm(false);
        if(ahead){ahead--;return;}
        try {
            if(!remote)return worker.postMessage({rules:first?rules:undefined,fields:pending.fields});
            // Keep the original jobs queued until each individual reply arrives.
            // A new port always starts with the complete rules for this revision.
            // Retry only the interrupted window. Fresh jobs keep their own retry.
            const jobs=[pending];
            for(const job of queue){
                if(jobs.length===8 || job.retried!==pending.retried)break;
                jobs.push(job);
            }
            ahead=jobs.length-1;
            const sent=performance.now();
            const batch=jobs.map((job,i)=>{
                job.sent=sent;
                const fields=keys.length?Object.fromEntries(keys.map(k=>[k,job.fields[k]])):job.fields;
                return {id:job.id,budget:timeout,rules:first && i===0?rules:undefined,fields};
            });
            worker.postMessage(bundle && batch.length>1 ? {batch,bundle:true} : {batch});
            if(bundle && stats)stats.windows=(stats.windows||0)+1;
        } catch(e) {
            if(remote)disconnected(worker,true);
            else stop({error:'Pattern worker unavailable'});
        }
    }
    function disconnected(port,failedSend=false) {
        if(worker!==port)return;
        worker=null;
        const interrupted=ahead;
        ahead=0;
        clearTimeout(timer);
        if(failedSend)port.terminate();
        if(!pending)return;
        // The host may have finished any of these while replies were in transit.
        if(!pending.retried){
            pending.retried=true;
            for(let i=0;i<interrupted;i++)queue[i].retried=true;
            return connect();
        }
        const error={error:'Pattern worker disconnected'};
        retire(error);
        for(let i=0;i<interrupted;i++)queue.shift().resolve(error);
        pump();
    }
    function pump() {
        if (pending || !queue.length) return;
        pending = queue.shift();
        if(worker)return send(false);
        connect();
    }
    function connect() {
        try {
            const url=browser.runtime.getURL('worker.js');
            const active = worker = remote?patternPort(disconnected):new Worker(url);
            arm(true);
            active.onerror = active.onmessageerror = () => {
                if (worker === active) stop({error: 'Pattern worker failed'});
            };
            active.onmessage = event => {
                const replies=event.data.replies;
                if(!remote || !bundle || !replies)return receive(event);
                if(active!==worker || !pending)return;
                if(!Array.isArray(replies) || !replies.length || replies.length>ahead+1)
                    return stop({error:'Invalid pattern reply batch'});
                if(stats && replies.length>1){
                    stats.bundles=(stats.bundles||0)+1;
                    stats.bundled=(stats.bundled||0)+replies.length;
                }
                // Apply the same per-job ID checks and retry accounting in dispatch order.
                for(const data of replies)receive({data});
            };
            function receive(event) {
                if (active !== worker || !pending) return;
                clearTimeout(timer);
                if (event.data.ready) return send(true);
                if(remote && event.data.id!==pending.id)return stop({error:'Pattern reply out of order'});
                if (event.data.expired)return expired(false);
                if (event.data.error) return stop(event.data);
                if(stats && remote){
                    stats.portMax=Math.max(stats.portMax||0,Math.round(performance.now()-pending.sent));
                    stats.hostMax=Math.max(stats.hostMax||0,event.data.workerMs||0);
                }
                if(stats)stats.completed++;
                pending.resolve(event.data);
                pending = null;
                pump();
            };
        } catch (e) {
            stop({error: 'Pattern worker unavailable'});
        }
    }
    return {
        run(fields) {
            if(failed && resumeAt!==Infinity && performance.now()>=resumeAt)failed=null;
            if (failed) return Promise.resolve(failed);
            if (queue.length >= 256) return Promise.resolve({error:'Pattern queue full'});
            return new Promise(resolve => {
                queue.push({id:++sequence,fields,resolve});
                if(pending)return;
                // A warm Reddit port can collect other decisions from this same
                // read slice before dispatch. No timer or wait for a full batch.
                if(remote && bundle && worker){
                    if(queue.length===1)Promise.resolve().then(pump);
                }else pump();
            });
        },
        retry() { if (!closed) {failed=null;lastTimeout=-Infinity;} },
        close() { closed = true; stop({error:'Retired revision'}); }
    };
}

// Imported v5 rules use case-insensitive matching without Unicode mode.
function patternFields(site) {
    if(site==='inoreader')return Object.assign(patternFields('shared'),{title:'Title',feed:'Feed name'});
    if(site==='shared'||site==='x')return {any:'Any field',title:'Title / post text',description:'Description',url:'URL',alt:'Alt text',author:'Author'};
    const choices=site==='reddit'?{title:'Title',content:'Body',subreddit:'Subreddit',author:'Author'}:
        {text:'Post text',names:'Display name',author:'Account',labels:'Labels',general:'General text',
            title:'Title',byline:'Author and name',subreddit:'Community (unused)'};
    return Object.assign(choices,{description:'Description',alt:'Alt text',url:'URL',any:'Any field'});
}
function cleanPatterns(list, site) {
    if (!Array.isArray(list) || list.length > 500) throw Error('Expected at most 500 regex rules');
    const fields = Object.keys(patternFields(site));
    return list.map(rule => {
        backupFields(rule, ['action','field','pattern','enabled','name','flags'], 'Pattern');
        if (!['allow','block'].includes(rule.action) || !fields.includes(rule.field) ||
            typeof rule.enabled !== 'boolean' || typeof rule.pattern !== 'string' ||
            !rule.pattern.trim() || rule.pattern.length > 1000) throw Error('Invalid regex rule');
        const result={action:rule.action, field:rule.field, pattern:rule.pattern, enabled:rule.enabled};
        if(rule.name!==undefined){
            if(typeof rule.name!=='string' || rule.name.length>500)throw Error('Invalid pattern name');
            result.name=rule.name;
        }
        if(rule.flags!==undefined){
            if(rule.flags!=='i')throw Error('Invalid regex flags');
            result.flags='i';
        }
        return result;
    });
}
