function postActions(shell,site,editor,modify,toast,ready) {
    const reader=sites[site].reader();
    const menu=element(shell,'div',null,'quick');
    menu.hidden=true;menu.setAttribute('role','group');menu.setAttribute('aria-label','Post filters');
    let focused;
    function close(restore){
        menu.hidden=true;
        if(restore && focused && focused.isConnected)focused.focus({preventScroll:true});
        menu.replaceChildren();
    }
    function show(event,keyboard){
        if(!event.isTrusted || !ready() || editor.isOpen() || !siteFor(location.hostname,location.pathname))return;
        const target=event.target;
        if(!target.closest || target.closest('input,textarea,select,button,[contenteditable=true],video,audio,[data-ff-ui]'))return;
        if(!keyboard && (event.shiftKey||event.ctrlKey||event.altKey || target.closest('[role="button"]:not(a),[slot="text-body"] a,.usertext-body a,[data-testid="postText"] a')))return;
        const node=reader.card(target);
        if(!node)return;
        const card=reader.read(node), selection=window.getSelection();
        if(!card)return;
        if(site==='x' && target.closest('a,[role="link"],[role="button"],[data-engagement-action]'))return;
        const term=selection && node.contains(selection.anchorNode) && node.contains(selection.focusNode) ?
            selection.toString().trim().toLowerCase().replace(/\s+/g,' '):'';
        if(site==='inoreader' && !term && !keyboard && target.closest('a'))return;
        event.preventDefault();event.stopPropagation();
        focused=document.activeElement;
        close(false);
        element(menu,'strong','Feed Friendly');
        function choice(title,scope,key,value,identity) {
            const values=modify(scope,key,null,identity);
            const remove=values.includes(value);
            const label=(remove?'Remove from '+title:title)+' · '+value;
            const button=action(menu,label,()=>{
                close(true);
                try{modify(scope,key,value,identity,remove);}catch(e){toast(e.message);}
            });
            button.title=label;
        }
        if(term){
            element(menu,'small','Selected text');
            choice('Block on all sites','shared','blocklist',term,false);
            choice('Allow on all sites','shared','allowlist',term,false);
            choice('Block on '+labelFor[site]+' only',site,'blocklist',term,false);
            choice('Allow on '+labelFor[site]+' only',site,'allowlist',term,false);
        }
        if(site==='inoreader' && card.feed){
            const name=card.feed.trim().toLowerCase();
            element(menu,'small','Inoreader feed');
            choice('Exempt feed',site,'exemptFeeds',name,true);
            choice('Block feed',site,'blockedFeeds',name,true);
        }
        if(site!=='inoreader' && card.author){
            const account=site==='x'?xHandle(card.author):card.author;
            element(menu,'small',site==='reddit'?'Author':site==='x'?'Original author':'Account');
            choice('Block',site,site==='reddit'?'users':'blockedAccounts',account,true);
            choice('Allow',site,site==='reddit'?'allowUsers':'allowedAccounts',account,true);
        }
        if(card.subreddit){
            element(menu,'small','Subreddit');
            choice('Block',site,'subreddits',card.subreddit,true);
            choice('Allow',site,'allowSubreddits',card.subreddit,true);
        }
        action(menu,'Open settings',()=>{ close(true);editor.open(); });
        menu.hidden=false;
        const bounds=target.getBoundingClientRect();
        menu.style.left=Math.max(8,Math.min(keyboard?bounds.left:event.clientX,innerWidth-menu.offsetWidth-10))+'px';
        menu.style.top=Math.max(8,Math.min(keyboard?bounds.bottom:event.clientY,innerHeight-menu.offsetHeight-10))+'px';
        menu.querySelector('button').focus({preventScroll:true});
    }
    window.addEventListener('contextmenu',event=>show(event,false),true);
    window.addEventListener('pointerdown',event=>{if(!menu.hidden && event.target!==shell.host)close(false);},true);
    window.addEventListener('keydown',event=>{
        if(!menu.hidden && event.key==='Escape'){event.preventDefault();close(true);return;}
        if(!event.isTrusted || !event.altKey||!event.shiftKey||event.ctrlKey||event.metaKey)return;
        if(event.key==='F10')show(event,true);
        else if(event.code==='KeyF'&&!editor.isOpen()){
            event.preventDefault();close(false);editor.open();
        }
    },true);
    menu.onkeydown=event=>{
        const buttons=Array.from(menu.querySelectorAll('button'));
        if(['ArrowDown','ArrowUp'].includes(event.key)){
            event.preventDefault();
            buttons[(buttons.indexOf(shell.activeElement)+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus();
        }
    };
    menu.onfocusout=()=>setTimeout(()=>{if(!menu.hidden&&!menu.contains(shell.activeElement))close(false);},0);
}
