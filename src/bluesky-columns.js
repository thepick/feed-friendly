// Derived from Bluesky Multi-Column 2026.11.5.1 (Pedro and thepick, MIT).
function blueskyColumns(settings) {
    const root = document.documentElement;
    const style = document.createElement('style');
    style.textContent = blueskyCSS;
    root.append(style);
    let closed = false;
    let postsContainer = null;
    let rows = new Set();
    let columns = new WeakMap();
    let numOfColumns = 0;
    let framePending = false;
    const ownStyles = new WeakMap();
    const sizes = new WeakMap();
    function setVariable(element, name, value) {
        if (element.style.getPropertyValue(name) === value) return;
        element.style.setProperty(name, value);
        ownStyles.set(element, element.getAttribute('style'));
    }
    function toggle(element, name, enabled) {
        if (element.classList.contains(name) !== enabled) element.classList.toggle(name, enabled);
    }
    function scheduleLayout() {
        if (closed || framePending) return;
        framePending = true;
        requestAnimationFrame(() => { framePending = false; if (!closed) layout(); });
    }
    const resizeObserver = new ResizeObserver(entries => {
        let changed = false;
        for (const {target,borderBoxSize,contentRect} of entries) {
            // Do not remeasure the whole feed in response to our own height.
            const box=borderBoxSize?.[0];
            const size=target===postsContainer ? contentRect.width :
                box ? `${box.inlineSize}:${box.blockSize}` : `${contentRect.width}:${contentRect.height}`;
            if (sizes.get(target) !== size) { sizes.set(target, size); changed = true; }
        }
        if (changed) scheduleLayout();
    });
    function releaseRow(row) {
        resizeObserver.unobserve(row);
        sizes.delete(row);
        row.classList.remove('ffb-item','ffb-empty');
        for (const name of ['--ffb-x', '--ffb-y', '--ffb-width']) row.style.removeProperty(name);
        ownStyles.set(row, row.getAttribute('style'));
        columns.delete(row);
    }
    function releaseFeed() {
        for (const row of rows) releaseRow(row);
        rows.clear();
        if (postsContainer) {
            resizeObserver.unobserve(postsContainer);
            sizes.delete(postsContainer);
            postsContainer.classList.remove('ffb-list');
            postsContainer.style.removeProperty('--ffb-height');
            ownStyles.set(postsContainer, postsContainer.getAttribute('style'));
        }
        postsContainer = null;
        columns = new WeakMap();
        numOfColumns = 0;
    }
    function findRightNav(main) {
        const anchors = document.querySelectorAll('[role="combobox"], a[href="https://bsky.social/about/support/privacy-policy"]');
        for (const anchor of anchors) {
            if (main.contains(anchor)) continue;
            for (let node = anchor.parentElement; node && node !== document.body; node = node.parentElement) {
                if (getComputedStyle(node).position === 'fixed' && node.offsetWidth > 0) return node;
            }
        }
        return null;
    }
    function findFeed(main) {
        if (location.pathname !== '/' && !/^\/profile\/[^/]+\/(?:feed|lists)\/[^/]+\/?$/.test(location.pathname)) return null;
        for (const post of main.querySelectorAll('[data-testid$="-feed-flatlist"] [data-testid^="feedItem-by-"]')) {
            if (!post.offsetWidth || getComputedStyle(post).visibility === 'hidden') continue;
            // Position native row wrappers so React keeps ownership of their posts and handlers.
            const row = post.closest('[data-list-row]');
            if (row) return row.parentElement;
        }
        return null;
    }
    function layout() {
        const main = document.querySelector('main, [role="main"]');
        const left = document.querySelector('nav[role="navigation"]');
        const active = innerWidth >= 800 && !/^\/messages(?:\/|$)/.test(location.pathname) && Boolean(main && left && left.offsetWidth);
        toggle(root, 'ffb-active', active);
        if (!active) { toggle(root, 'ffb-hide-right', false); releaseFeed(); return; }
        const right = findRightNav(main);
        for (const node of document.querySelectorAll('.ffb-left-nav')) if (node !== left) node.classList.remove('ffb-left-nav');
        for (const node of document.querySelectorAll('.ffb-right-nav')) if (node !== right) node.classList.remove('ffb-right-nav');
        toggle(left, 'ffb-left-nav', true);
        if (right) toggle(right, 'ffb-right-nav', true);
        const feed = findFeed(main);
        const hideRight = settings.autoHideRSidebar || (settings.autoHideRSidebarFeedPages && Boolean(feed));
        toggle(root, 'ffb-hide-right', hideRight);
        for (const node of main.querySelectorAll('[style*="max-width"]')) {
            if (node.style.maxWidth === '600px' && !node.parentElement.closest('.ffb-center')) toggle(node, 'ffb-center', true);
        }
        for (const node of main.querySelectorAll('[style*="602px"]')) {
            if (node.style.width === '602px' && getComputedStyle(node).position === 'fixed') toggle(node, 'ffb-center-border', true);
        }
        const leftWidth = left.offsetWidth;
        const rightWidth = right ? (hideRight ? 24 : right.offsetWidth) : 0;
        const available = Math.max(1, root.clientWidth - leftWidth - rightWidth - 24);
        const minimum = Math.min(settings.minColumnWidth, settings.maxColumnWidth);
        const count = feed ? Math.max(1, Math.min(settings.maxNumOfColumns, Math.floor((available + 12) / (minimum + 12)))) : 1;
        const gap = count > 1 ? 12 : 0;
        const contentWidth = Math.min(available, feed ? count * settings.maxColumnWidth + gap * (count - 1) : settings.maxContWidth);
        setVariable(root, '--ffb-content-width', `${contentWidth}px`);
        setVariable(root, '--ffb-content-left', `${leftWidth + 12 + (available - contentWidth) / 2}px`);
        const center = [...main.querySelectorAll('.ffb-center')].find(node => node.offsetWidth > 0);
        for (let node = center; node && node !== document.body; node = node.parentElement) {
            const color = getComputedStyle(node).backgroundColor;
            if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') {
                setVariable(root, '--ffb-background', color);
                break;
            }
        }
        if (feed !== postsContainer) { releaseFeed(); postsContainer = feed; if (feed) resizeObserver.observe(feed); }
        if (!feed) return;
        if (count !== numOfColumns) { numOfColumns = count; columns = new WeakMap(); }
        toggle(feed, 'ffb-list', true);
        const nextRows = new Set([...feed.children].filter(node => getComputedStyle(node).position !== 'fixed'));
        for (const row of rows) if (!nextRows.has(row)) releaseRow(row);
        rows = nextRows;
        const width = feed.clientWidth;
        const columnWidth = Math.max(1, (width - gap * (count - 1)) / count);
        // Apply all width changes first. Interleaving placement and
        // measurement forces the browser to reflow for every single row.
        const items = [];
        for (const row of rows) {
            const posts = [...row.querySelectorAll('[data-testid^="feedItem-by-"]')];
            const empty = posts.length && posts.every(post=>post.closest('.ff-filtered'));
            toggle(row,'ffb-empty',!!empty);
            const threadLink = !posts.length && row.querySelector(':scope > a[href*="/post/"]');
            const card = posts.length > 0 || Boolean(threadLink);
            toggle(row, 'ffb-item', true);
            setVariable(row, '--ffb-width', (card ? columnWidth : width)+'px');
            items.push({row,posts,card,threadLink});
        }
        for(const item of items){
            const row=item.row,css=getComputedStyle(row);
            item.marker = css.pointerEvents === 'none' && css.zIndex === '-1';
            item.height = row.getBoundingClientRect().height;
            item.skip = css.display === 'none' || css.visibility === 'hidden' ||
                (item.posts.length && item.posts.every(post => !post.offsetWidth || getComputedStyle(post).visibility === 'hidden'));
        }
        const heights = Array(count).fill(0);
        let previousColumn = null;
        for (const {row,posts,card,threadLink,marker,height,skip} of items) {
            if(skip){columns.delete(row);previousColumn=null;continue;}
            // shortcut: Bluesky marks split thread continuations with a zero top border; revisit if its feed markup changes.
            const border = posts[0] && posts[0].matches('[style*="border-top-width"]') ? posts[0] : posts[0] && posts[0].querySelector('[style*="border-top-width"]');
            const continuation = previousColumn !== null && (Boolean(threadLink) || border && border.style.borderTopWidth === '0px');
            const column = card ? (continuation ? previousColumn : columns.has(row) ? columns.get(row) : heights.indexOf(Math.min(...heights))) : 0;
            const top = card ? heights[column] - (continuation ? gap : 0) : Math.max(...heights);
            setVariable(row, '--ffb-x', `${card ? column * (columnWidth + gap) : 0}px`);
            setVariable(row, '--ffb-y', `${top}px`);
            // Absolute cards leave no flow space; move the native end detector below them to avoid runaway loading.
            if (marker) continue;
            resizeObserver.observe(row,{box:'border-box'});
            if (!height) continue;
            if (card) { heights[column] = top + height + gap; columns.set(row, column); previousColumn = column; }
            else { heights.fill(top + height + gap); previousColumn = null; }
        }
        setVariable(feed, '--ffb-height', `${Math.max(...heights)}px`);
    }
    const observer = new MutationObserver(records => {
        if (records.some(record => record.type === 'childList' || record.attributeName !== 'style' ||
            ownStyles.get(record.target) !== record.target.getAttribute('style'))) scheduleLayout();
    });
    observer.observe(root, {childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'aria-hidden']});
    window.addEventListener('popstate', scheduleLayout);
    window.addEventListener('pageshow', scheduleLayout);
    window.addEventListener('resize', scheduleLayout);
    scheduleLayout();
    return {schedule:scheduleLayout, close() {
        closed=true;
        observer.disconnect();
        resizeObserver.disconnect();
        for (const name of ['popstate','pageshow','resize']) window.removeEventListener(name,scheduleLayout);
        releaseFeed();
        for(const c of ['ffb-left-nav','ffb-right-nav','ffb-center','ffb-center-border'])
            for(const node of document.querySelectorAll('.'+c)) node.classList.remove(c);
        root.classList.remove('ffb-active','ffb-hide-right');
        for(const key of ['--ffb-content-width','--ffb-content-left','--ffb-background']) root.style.removeProperty(key);
        style.remove();
    }};
}
