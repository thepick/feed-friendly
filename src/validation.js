function checkActivePatterns(state) {
    return Promise.all(siteNames.map(site=>{
        const rules=effectiveRules(state,site).patterns.filter(r=>r.enabled);
        if(!rules.length)return Promise.resolve();
        const worker=patternQueue(rules,1000);
        const fields={};
        for(const rule of rules)fields[rule.field]=[''];
        return worker.run(fields).then(answer=>{
            worker.close();
            if(answer.error)throw Error(labelFor[site]+' · '+answer.error+(answer.rule?' “'+answer.rule.pattern+'”':''));
        });
    }));
}
