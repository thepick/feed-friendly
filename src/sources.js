function sourcesEditor(pane,site,model,editors,at){
    if(site==='inoreader'){
            element(pane,'h2','Inoreader feeds');
            element(pane,'p','Enter one exact feed name per line. Exempt feeds bypass every filter. Allowed keywords also keep articles visible.','hint');
            const grid=element(pane,'div',null,'columns');
            editors.push(listBox(grid,'Blocked feeds',model.identities,'blockedFeeds','Feed name',null,at('blockedFeeds')));
            editors.push(listBox(grid,'Exempt feeds',model.identities,'exemptFeeds','Feed name',null,at('exemptFeeds')));
        } else{
            const reddit=site==='reddit';
            element(pane,'h2',reddit?'Authors and communities':labelFor[site]+' accounts');
            element(pane,'p',reddit?'Enter exact names without u/ or r/. One name per line.':
                site==='x'?'Enter one @handle per line. Rules apply to the original author, excluding people who repost or are quoted. Allow rules take priority.':'Enter a handle or DID on each line. Allow rules override blocks.','hint');
            const grid=element(pane,'div',null,'columns'+(reddit?' compact':''));
            const labels=reddit?{users:'Blocked authors',allowUsers:'Allowed authors',subreddits:'Blocked subreddits',allowSubreddits:'Allowed subreddits'}:
                {blockedAccounts:'Blocked accounts',allowedAccounts:'Allowed accounts'};
            for(const key of Object.keys(labels)) editors.push(listBox(grid,labels[key],model.identities,key,reddit?'Name only':site==='x'?'@handle':'@name.bsky.social',null,at(key)));
            if(reddit && model.identities.legacySubreddits.length){
                const box=element(pane,'details',null,'compact');
                box.open=at('legacySubreddits')!==null;
                element(box,'summary','Legacy subreddit matches');
                element(box,'p','These keywords also match subreddit names. Remove a name to keep only its keyword match.','hint');
                editors.push(listBox(box,'Legacy names',model.identities,'legacySubreddits','',null,at('legacySubreddits')));
            }
    }
}
