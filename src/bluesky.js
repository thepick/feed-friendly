function blueskyReader() {
    const THREAD_POST_SELECTOR = '[data-testid^="postThreadItem-by-"]';
    const KNOWN_POST_SELECTOR = '[data-testid="post"], [data-testid^="feedItem-by-"], [data-testid="postThreadItem"], ' + THREAD_POST_SELECTOR;
    const POST_SELECTOR = KNOWN_POST_SELECTOR + ', article';
    const QUOTE_SELECTOR = '[data-testid="quotePost"], [data-testid="quotePostEmbed"], [data-testid="quotedPost"], a[href*="/post/"][title^="Post by "], a[href*="/post/"][aria-label^="Post by "], [role="link"][aria-label^="Post by "]';
    const POST_CANDIDATES = `${POST_SELECTOR}, div[role="link"]`;
    function normalizeUsername(value) { return value.toLowerCase().replace(/[\u200B-\u200F\u202A-\u202F]/g, '').trim(); }
    function parsePostURL(href) {
        try {
            const url = new URL(href, 'https://bsky.app'), match = url.pathname.match(/^\/profile\/([^/]+)\/post\/([^/]+)\/?$/);
            if (url.origin !== 'https://bsky.app' || !match)
                return null;
            const author = decodeURIComponent(match[1]), record = decodeURIComponent(match[2]);
            if (!/^[a-zA-Z0-9._:~-]+$/.test(author) || !/^[a-zA-Z0-9._:~-]+$/.test(record))
                return null;
            return { url: `https://bsky.app/profile/${encodeURIComponent(author)}/post/${encodeURIComponent(record)}`, author: normalizeUsername('@' + author) };
        }
        catch (e) {
            return null;
        }
    }
    function isPostContainer(node) {
        var _a;
        if (!(node === null || node === void 0 ? void 0 : node.matches) || node.closest('[data-ff-ui]') || node.closest(QUOTE_SELECTOR))
            return false;
        if (node.matches(POST_SELECTOR))
            return true;
        return node.matches('div[role="link"]') && !((_a = node.parentElement) === null || _a === void 0 ? void 0 : _a.closest(POST_SELECTOR)) && !!node.querySelector('[data-testid="postText"],a[href*="/post/"]');
    }
    function getPostContainer(node) {
        let current = (node === null || node === void 0 ? void 0 : node.nodeType) === 1 ? node : node === null || node === void 0 ? void 0 : node.parentElement;
        const quote = current === null || current === void 0 ? void 0 : current.closest(QUOTE_SELECTOR);
        if (quote)
            current = quote.parentElement;
        const explicit = current === null || current === void 0 ? void 0 : current.closest(POST_SELECTOR);
        if (explicit && isPostContainer(explicit))
            return explicit;
        while (current && current !== document.body) {
            if (isPostContainer(current))
                return current;
            current = current.parentElement;
        }
        return null;
    }
    function postTextSurface(element, post) {
        if (!element || element.closest(QUOTE_SELECTOR)) return null;
        const named = element.closest('[data-testid="postText"]');
        if (named || !post.matches(THREAD_POST_SELECTOR)) return named;
        let surface = null;
        for (let node = element; node && node !== post; node = node.parentElement)
            if (node.hasAttribute('data-word-wrap')) surface = node;
        return surface;
    }
    function ownElement(element, post) {
        return !element.closest(QUOTE_SELECTOR) && !postTextSurface(element, post) && element.closest(POST_SELECTOR) === (post.matches(POST_SELECTOR) ? post : null);
    }
    function declaredPostAuthor(post) {
        const match = (post.getAttribute('data-testid') || '').match(/^(?:feedItem|postThreadItem)-by-(.+)$/);
        return match && match[1] !== 'handle.invalid' ? blueskyAccount(match[1]) : '';
    }
    function getPostIdentity(post) {
        const own = post.matches('a[href]') && parsePostURL(post.getAttribute('href'));
        if (own) return own;
        const declared = declaredPostAuthor(post);
        for (const link of post.querySelectorAll('a[href*="/post/"]')) {
            if (!ownElement(link, post))
                continue;
            const parsed = parsePostURL(link.getAttribute('href'));
            if (parsed && (!declared || parsed.author === declared))
                return parsed;
        }
        return null;
    }
    function extractAuthorHandle(post) {
        const identity = getPostIdentity(post);
        if (identity)
            return identity.author;
        const declared = declaredPostAuthor(post);
        if (declared) return declared;
        const authors = new Set();
        for (const link of post.querySelectorAll('a[href*="/profile/"]')) {
            if (!ownElement(link, post) || link.closest('[data-testid="postText"]'))
                continue;
            try {
                const url = new URL(link.getAttribute('href'), 'https://bsky.app'), match = url.origin === 'https://bsky.app' && url.pathname.match(/^\/profile\/([^/]+)\/?$/);
                if (match)
                    authors.add(normalizeUsername('@' + decodeURIComponent(match[1])));
            }
            catch (e) { }
        }
        return authors.size === 1 ? [...authors][0] : '';
    }
    function getAuthorIdentities(post, identity) {
        const ids = new Set(identity ? [identity.author] : []);
        if (!identity) {
            const author = extractAuthorHandle(post);
            return author ? [author] : [];
        }
        const declared = declaredPostAuthor(post);
        if (declared) ids.add(declared);
        const permalink = Array.from(post.querySelectorAll('a[href*="/post/"]')).find(link => {
            const candidate = ownElement(link, post) && parsePostURL(link.getAttribute('href'));
            return candidate && candidate.url === identity.url;
        });
        let scope = (permalink === null || permalink === void 0 ? void 0 : permalink.parentElement) || post;
        while (scope) {
            const links = [...scope.querySelectorAll('a[href*="/profile/"]')].filter(link => ownElement(link, post) && !link.closest('[data-testid="postText"]') && !parsePostURL(link.getAttribute('href')));
            if (links.length) {
                // Use a single opposite-form alias in the permalink's own profile row.
                const profiles = new Set();
                for (const link of links) {
                    try {
                        const url = new URL(link.getAttribute('href'), 'https://bsky.app'), match = url.origin === 'https://bsky.app' && url.pathname.match(/^\/profile\/([^/]+)\/?$/);
                        if (match)
                            profiles.add(normalizeUsername('@' + decodeURIComponent(match[1])));
                    }
                    catch (e) { }
                }
                const aliases = Array.from(profiles).filter(profile => profile !== identity.author);
                if (aliases.length === 1 && aliases[0].startsWith('@did:') !== identity.author.startsWith('@did:') &&
                    (scope !== post || profiles.size === 1)) ids.add(aliases[0]);
                break;
            }
            if (scope === post)
                break;
            scope = scope.parentElement;
        }
        return [...ids];
    }
    function isControl(element) { return !!element.closest('button,[role="button"],time,[data-ff-ui]'); }
    function getPostEvidence(post,urls) {
        const parts = [];
        for (const node of post.querySelectorAll('img[alt],img[aria-label],a[title],a[aria-label],video[title],[role="link"][aria-label]')) {
            if (node.tagName === 'IMG') {
                if (!isPostImage(node))
                    continue;
                parts.push(node.alt || node.getAttribute('aria-label') || '');
                continue;
            }
            if (isControl(node) || node.closest('[data-testid="avatar"],[data-ff-ui]'))
                continue;
            const href = node.getAttribute('href');
            if (href) {
                try {
                    const url = new URL(href, 'https://bsky.app');
                    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.origin === 'https://bsky.app')
                        continue;
                }
                catch (e) {
                    continue;
                }
            }
            parts.push(node.getAttribute('title') || '', node.getAttribute('aria-label') || '');
        }
        for (const link of post.querySelectorAll('a[href]')) {
            if (isControl(link) || link.closest('[data-testid="avatar"],[data-ff-ui]'))
                continue;
            try {
                const url = new URL(link.getAttribute('href'), 'https://bsky.app');
                if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.origin === 'https://bsky.app')
                    continue;
                urls.add(url.href);
                parts.push(decodeURIComponent(url.pathname).replace(/[-_/]+/g, ' '));
            }
            catch (e) { }
        }
        return parts.filter(text => text.trim());
    }
    function getPostData(post) {
        const identity = getPostIdentity(post), author = (identity === null || identity === void 0 ? void 0 : identity.author) || extractAuthorHandle(post), authorIds = getAuthorIdentities(post, identity);
        const texts = [...post.querySelectorAll('[data-testid="postText"]')].map(element => element.textContent || '');
        const images = Array.from(post.querySelectorAll('img')).filter(isPostImage).map(img => img.alt || img.getAttribute('aria-label') || '');
        const names = [...post.querySelectorAll('a[href*="/profile/"]')].filter(element => !parsePostURL(element.getAttribute('href'))).map(element => element.textContent || '').join(' ');

        const urls=new Set(identity?[identity.url]:[]);
        const labels = getPostEvidence(post,urls).concat(Array.from(post.querySelectorAll('[aria-label],[title]'))
            .filter(node => node.tagName !== 'IMG' && !isControl(node) && !node.closest('[data-testid="avatar"]') && !(node.matches('a') && parsePostURL(node.getAttribute('href'))))
            .map(node => (node.getAttribute('aria-label') || '') + ' ' + (node.getAttribute('title') || ''))).join(' ');
        const parts = [], walker = document.createTreeWalker(post, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
            const parent = node.parentElement;
            if (!parent || isControl(parent))
                continue;
            const link = parent.closest('a');
            if (link && parsePostURL(link.getAttribute('href')) && !link.querySelector('[data-testid="postText"]'))
                continue;
            parts.push(node.nodeValue);
        }
        return { identity, author, authorIds, urls:Array.from(urls), text: texts.join(' '), images, names, labels, general: parts.join(' ').replace(/\s+/g, ' ').trim() };
    }
    function isPostImage(img) {
        const source = img.getAttribute('src') || '';
        if (img.closest('[data-ff-ui],[data-testid="avatar"]') || img.classList.contains('avatar') || /\/(?:avatars?|banners?|icons?)(?:[_/.-]|$)/i.test(source) || img.getAttribute('aria-hidden') === 'true' || img.getAttribute('role') === 'presentation')
            return false;
        const width = img.naturalWidth || 0, height = img.naturalHeight || 0;
        if (width > 0 && height > 0 && (width < 60 || height < 40))
            return false;
        const link = img.closest('a[href]');
        if (link) {
            try {
                const url = new URL(link.getAttribute('href'), 'https://bsky.app');
                if (/\/(?:profile|avatars?)(?:\/|$)/i.test(url.pathname) && !(url.origin === 'https://bsky.app' && !url.username && !url.password && /^\/profile\/[^/]+\/post\/[^/]+\/?$/.test(url.pathname)))
                    return false;
            }
            catch (e) {
                return false;
            }
        }
        return true;
    }
    // Only the author's own timestamp link can date a card. Relative labels
    // and dates inside text or quote embeds are not reliable ordering keys.
    function chronology(post){
        if(post.querySelector('[data-testid="repostReason"],[data-testid="postContext"],[data-testid="pinnedPost"],[aria-label^="Reposted by "]'))return;
        const author=declaredPostAuthor(post);
        for(const link of post.querySelectorAll('a[href*="/post/"]')){
            if(!ownElement(link,post))continue;
            const raw=(link.querySelector('time[datetime]')?.dateTime || link.dataset.tooltip || link.getAttribute('aria-label') || '').trim().replace(/\s+/g,' ');
            if(!/^(?:\d{4}-\d\d-\d\dT|[a-z]+ \d{1,2}, \d{4} at \d{1,2}:\d\d(?: [AP]M)?$)/i.test(raw))continue;
            const identity=parsePostURL(link.getAttribute('href'));
            if(!identity || (author && author!==identity.author))continue;
            const time=Date.parse(raw.replace(' at ',' '));
            if(Number.isFinite(time))return {id:identity.url,time};
        }
    }
    return {selector: POST_CANDIDATES, card: getPostContainer, read: getPostData,chronology};
}
