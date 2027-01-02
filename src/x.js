// X Home. Only this reader's own collapsed articles may be read through inert.
function xReader(owned) {
    const selector='li[data-index][data-key^="tweet-"]';
    const frame='[data-slot="embedded-tweet-frame"]';
    const ignore='button,[role="button"],[hidden],[aria-hidden="true"],[data-post-avatar],script,style,svg';
    const suppressed='[hidden],[aria-hidden="true"],.HiddenTweet,.HiddenAd,[data-promoted="true"]';

    function visible(el) {
        if (!el || !document.contains(el) || el.closest(suppressed)) return false;
        const box=el.getBoundingClientRect();
        return !!(box.width && box.height) && displayed(el,null);
    }
    // Many text, media and profile links share the same wrappers. Cache
    // only each node's own check for one synchronous extraction, never
    // the answer for a path (which depends on where the walk stops).
    let checked;
    function displayed(el,stop) {
        for (let p=el;p && p!==stop;p=p.parentElement) {
            if (checked?.has(p)) continue;
            if (p.matches(suppressed) || (p.hasAttribute('inert') && !(owned && owned.has(p) && p.getAttribute('inert')==='ff-x'))) return false;
            const style=getComputedStyle(p);
            if (style.display==='none' || style.visibility!=='visible' || style.opacity==='0' || style.contentVisibility==='hidden') return false;
            checked?.add(p);
        }
        return true;
    }
    const modal='dialog[open],[aria-modal="true"],[role="dialog"],[role="alertdialog"]';
    // X exposes the inline volume slider as a dialog. It leaves the timeline
    // interactive, so keep reading it while the player controls are open.
    function volumePanel(panel,list) {
        if (!panel.matches('[role="dialog"]') || panel.matches('dialog,[aria-modal="true"]') ||
            !panel.querySelector('[role="slider"],input[type="range"]') ||
            panel.querySelector('video,button,[role="button"],textarea,input:not([type="range"]),[contenteditable="true"]')) return false;
        const post=panel.closest('[role="article"]');
        return !!(post && list.contains(post) && post.querySelector('video'));
    }
    function context() {
        if (location.origin!=='https://x.com' || !/^\/home\/?$/.test(location.pathname) || window.top!==window.self) return null;
        const tabs=Array.from(document.querySelectorAll('main [role="tab"][aria-selected="true"]')).filter(visible);
        if (tabs.length!==1) return null;
        const tab=tabs[0];
        const following=tab.getAttribute('data-pinned-timeline')==='following';
        const retweets=tab.id==='cpftSeparatedTweetsTab';
        if (following===retweets) return null;
        const lists=Array.from(tab.closest('main').querySelectorAll('section ul[data-virtualized]'))
            .filter(list=>!list.closest('aside,form,article,[role="article"],[role="complementary"]') && visible(list));
        if (lists.length!==1) return null;
        const list=lists[0];
        for (const panel of document.querySelectorAll(modal)) {
            if (visible(panel) && !volumePanel(panel,list)) return null;
        }
        const hint=list.parentElement.getAttribute('data-cpft-timeline');
        if (hint && !/^urt:home:following(:|$)/.test(hint)) return null;
        if (list.closest('[aria-busy="true"]')) return null;
        const separate=Array.from(tab.closest('main').querySelectorAll('#cpftSeparatedTweetsTab')).some(visible);
        return {list,tab,separate,mode:retweets?'Retweets':'Following',account:accountKey()};
    }
    function accountKey(){
        const account=document.querySelector('nav a[data-testid="AppTabBar_Profile_Link"],[data-app-frame-nav] a[aria-current="page"][href^="/user/"],[data-testid="SideNav_AccountSwitcher_Button"],[data-composer] a[href^="/"]');
        return account && (account.getAttribute('href')||account.getAttribute('aria-label')||account.textContent);
    }
    // A confirmation can cover Home and temporarily make its background inert.
    // Retain existing geometry and decisions only. context() still forbids reads.
    function hold(scope){
        if(!scope || !scope.list.isConnected || !/^\/home\/?$/.test(location.pathname) ||
            !scope.tab.matches('[aria-selected=true]') || !scope.tab.closest('main')?.contains(scope.list) ||
            (scope.mode==='Following'?scope.tab.dataset.pinnedTimeline!=='following':scope.tab.id!=='cpftSeparatedTweetsTab') ||
            scope.account!==accountKey() || !scope.list.offsetWidth)return false;
        const panels=Array.from(document.querySelectorAll(modal)).filter(visible);
        return panels.length===1 && !panels[0].querySelector('textarea,input,[contenteditable=true]') &&
            !!panels[0].querySelector('[data-testid="confirmationSheetConfirm"]');
    }
    function status(path) {
        const m=/^\/([A-Za-z0-9_]{1,15})\/status\/([1-9]\d*)\/?$/.exec(path||'');
        return m ? {author:m[1].toLowerCase(),statusId:m[2]} : null;
    }
    function text(root) {
        const pieces=[];
        function visit(n) {
            if (n.nodeType===3) { pieces.push(n.nodeValue); return; }
            if (n.nodeType!==1 || n.matches(ignore) || n.matches(frame) || !displayed(n,n.parentElement)) return;
            if (n.tagName==='BR') pieces.push(' ');
            else if (n.tagName==='IMG' && /\/emoji\//.test(n.getAttribute('src')||'')) pieces.push(n.alt);
            else for (const child of n.childNodes) visit(child);
        }
        visit(root);
        return pieces.join('').replace(/\s+/g,' ').trim();
    }
    // The two scopes may contain unrelated authors, images and links.
    function content(root) {
        const owner=root.matches(frame)?root:null;
        const urls=new Set(), descriptions=new Set(), images=new Set(), blocks=[];

        let video=false;
        for (const n of root.querySelectorAll('div[dir="auto"][lang],img[alt],video,a[href]')) {
            if (n.closest(frame)!==owner || n.closest(ignore) || !displayed(n,root.parentElement)) continue;
            if (n.tagName==='DIV') {
                if (n.parentElement.closest('div[dir="auto"][lang]') || n.closest('a[href]')) continue;
                const value=text(n);
                if (value) blocks.push(value);
            } else if (n.tagName==='IMG') {
                const alt=n.alt.trim();
                if (/^https:\/\/pbs\.twimg\.com\/media\//i.test(n.getAttribute('src')||'') &&
                    alt && !/^(?:image|photo|picture|gif)$/i.test(alt)) images.add(alt);
            } else if (n.tagName==='VIDEO') video=true;
            else {
                const href=n.getAttribute('href');
                if (!/^https?:\/\//i.test(href)) continue;
                let url;
                try { url=new URL(href); } catch (e) { continue; }
                if (url.username || url.password || /(^|\.)(x\.com|twitter\.com|twimg\.com)$/i.test(url.hostname)) continue;
                urls.add(href);
                if (n.closest('div[dir="auto"][lang]')) continue;
                // A preview has adjacent image and title anchors pointing at the same URL.
                // The image overlay contains publisher attribution and is never a description.
                const image=n.previousElementSibling;
                if (image && image.tagName==='A' && image.getAttribute('href')===href && image.querySelector('img') &&
                    !n.querySelector('img') && n.querySelector('div') && displayed(image,root.parentElement)) {
                    const title=text(n);
                    if (title) descriptions.add(title);
                }
            }
        }
        if (blocks.length>1) return null;
        return {text:blocks[0]||'',descriptions:Array.from(descriptions),images:Array.from(images),urls:Array.from(urls),video};
    }
    function extract(row,ctx) {
        checked=new WeakSet();
        try{return readPost(row,ctx);}
        finally{checked=null;}
    }
    function readPost(row,ctx) {
        if (!ctx || !row || row.parentElement!==ctx.list || !row.matches(selector) ||
            !/^\d+$/.test(row.dataset.index) || !/^tweet-[1-9]\d*$/.test(row.dataset.key)) return null;
        const articles=Array.from(row.children).filter(n=>n.matches('[role="article"][data-href]'));
        if (articles.length!==1 || !visible(articles[0]) || articles[0].closest('[aria-busy="true"]')) return null;
        const outer=articles[0], post=status(outer.dataset.href);
        if (!post || outer.querySelector('[role="article"],[data-promoted="true"],.HiddenAd')) return null;
        // A retweet may wrap its attribution separately from the original.
        const bodies=Array.from(outer.querySelectorAll('article')).filter(n=>!n.closest(frame));
        const rt=row.dataset.key!=='tweet-'+post.statusId;
        if (bodies.length!==(rt?2:1) || (ctx.mode==='Retweets' && !rt) ||
            (ctx.mode==='Following' && ctx.separate && rt)) return null;
        const body=bodies[bodies.length-1];
        if (!displayed(body,outer)) return null;
        const links=Array.from(body.querySelectorAll('a[href]')).filter(n=>!n.closest(frame+','+ignore+',div[lang]') && displayed(n,body));
        const profile='/'+post.author;
        if (!links.some(a=>a.getAttribute('href').toLowerCase()===profile) ||
            !links.some(a=>a.getAttribute('href')===outer.dataset.href)) return null;
        let repostedBy=null;
        if (rt) {
            const attribution=Array.from(bodies[0].querySelectorAll('a[href]')).filter(a=>!body.contains(a) && displayed(a,outer));
            if (attribution.length!==1) return null;
            const m=/^\/([A-Za-z0-9_]{1,15})$/.exec(attribution[0].getAttribute('href'));
            if (!m) return null;
            repostedBy=m[1].toLowerCase();
        }
        const frames=body.querySelectorAll(frame);
        if (frames.length>1 || body.querySelectorAll('article').length!==frames.length) return null;
        let quote=null;
        if (frames.length && displayed(frames[0],body)) {
            const q=frames[0], identity=status(q.dataset.href);
            if (!identity || identity.statusId===post.statusId || q.getAttribute('role')!=='link' || !q.querySelector('article')) return null;
            const inner=content(q);
            if (!inner) return null;
            quote=Object.assign(identity,inner);
        }
        const data=content(body);
        if (!data || !(data.text || data.video || data.images.length || data.urls.length || quote || body.querySelector('img[src*="/media/"]'))) return null;
        return Object.assign(post,data,{rowKey:row.dataset.key,repostedBy,quote});
    }
    function card(node) {
        const row=node && node.closest && node.closest(selector);
        const ctx=context();
        return ctx && row && row.parentElement===ctx.list ? row : null;
    }
    function snapshot() {
        const ctx=context(), posts=[];
        if (ctx) for (const row of ctx.list.children) {
            const post=extract(row,ctx);
            if (post) posts.push(post);
        }
        return {mode:ctx?ctx.mode:null,posts};
    }
    return {selector,card,read:row=>extract(row,context()),snapshot,context,hold,extract};
}

