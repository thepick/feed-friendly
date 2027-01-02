// Derived from Bluesky Multi-Column 2026.11.5.1 (Pedro and thepick, MIT).
function blueskyColumns(settings) {
    const root = document.documentElement;
    const style = document.createElement('style');
    style.textContent = blueskyCSS;
    root.append(style);
    let closed = false;
    const viewport=feedViewport();
    let postsContainer = null;
    let rows = new Set();
    let columns = new WeakMap();
    let numOfColumns = 0;
    let framePending = false;
    // Only a new feed, a structural change or a new viewport needs discovery.
    let grid = null, full = true, membership = false;
    const dirty = new Set();
    const metrics = new WeakMap();
    const dates = new Map(), readDate = blueskyReader().chronology;
    let placement = [];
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
        full = true;
        queueFrame();
    }
    function queueFrame() {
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
            if (sizes.get(target) === size) continue;
            sizes.set(target, size);
            if (rows.has(target)) dirty.add(target);
            else if (target === postsContainer || target === grid?.left) full = true;
            else continue; // A detached observer can still have a queued delivery.
            changed = true;
        }
        if (changed) queueFrame();
    });
    function releaseRow(row) {
        resizeObserver.unobserve(row);
        sizes.delete(row);
        metrics.delete(row);
        row.classList.remove('ffb-item','ffb-empty');
        for (const name of ['--ffb-x', '--ffb-y', '--ffb-width']) row.style.removeProperty(name);
        ownStyles.set(row, row.getAttribute('style'));
        columns.delete(row);
    }
    function releaseFeed() {
        viewport.stop();
        dates.clear();placement=[];
        if (grid) {
            resizeObserver.unobserve(grid.left);
            sizes.delete(grid.left);
        }
        grid = null;
        dirty.clear();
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
    function syncRows(discover) {
        const next = new Set();
        for (const row of postsContainer.children) {
            if ((discover || !rows.has(row) || dirty.has(row)) && getComputedStyle(row).position === 'fixed') continue;
            next.add(row);
            if (!discover && !rows.has(row)) dirty.add(row);
        }
        for (const row of rows) if (!next.has(row)) {
            dirty.delete(row);
            releaseRow(row);
        }
        rows = next;
    }
    function layout() {
        const changedList = membership;
        membership = false;
        if (!full && grid && grid.path === location.pathname && postsContainer.isConnected) {
            if (changedList) syncRows(false);
            update(dirty, changedList);
            dirty.clear();
            return;
        }
        full = false;
        dirty.clear();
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
        if (feed !== postsContainer) {
            releaseFeed();
            postsContainer = feed;
            if (feed) { viewport.start(); resizeObserver.observe(feed); }
        }
        if (!feed) return;
        if (count !== numOfColumns) { numOfColumns = count; columns = new WeakMap(); }
        toggle(feed, 'ffb-list', true);
        syncRows(true);
        const width = feed.clientWidth;
        const columnWidth = Math.max(1, (width - gap * (count - 1)) / count);
        if (grid && grid.left !== left) {
            resizeObserver.unobserve(grid.left);
            sizes.delete(grid.left);
        }
        resizeObserver.observe(left, {box:'border-box'});
        grid = {left, path:location.pathname, count, gap, width, columnWidth};
        update(rows, true);
    }
    function update(changed, reposition) {
        const {width, columnWidth, count, gap} = grid;
        const chronological=count>1 && !settings.nativeOrder;
        let reorder=reposition,resized=false;
        // Separate width writes from height reads, including during a resize.
        const items = [];
        for (const row of changed) {
            const posts = [...row.querySelectorAll('[data-testid^="feedItem-by-"]')];
            const empty = posts.length && posts.every(post=>post.closest('.ff-filtered'));
            toggle(row,'ffb-empty',!!empty);
            const threadLink = !posts.length && row.querySelector(':scope > a[href*="/post/"]');
            const card = posts.length > 0 || Boolean(threadLink);
            toggle(row, 'ffb-item', true);
            setVariable(row, '--ffb-width', (card ? columnWidth : width)+'px');
            // Bluesky marks split thread continuations with a zero top border.
            const selector = '[style*="border-top-width"]';
            const border = posts[0]?.matches(selector) ? posts[0] : posts[0]?.querySelector(selector);
            const linked = Boolean(threadLink) || border?.style.borderTopWidth === '0px';
            let stamp;
            if(chronological && posts.length===1 && !linked){
                const date=readDate(posts[0]);
                if(date){
                    viewport.dated();
                    const cached=dates.get(date.id);
                    stamp=cached?.time===date.time?cached:date;
                    dates.set(date.id,stamp);
                    if(dates.size>1024)dates.delete(dates.keys().next().value);
                }
            }
            items.push({row, posts, card, linked,stamp});
        }
        for (const {row,posts,card,linked,stamp} of items) {
            const css = getComputedStyle(row);
            const marker = css.pointerEvents === 'none' && css.zIndex === '-1';
            const height = row.getBoundingClientRect().height;
            const skip = css.display === 'none' || css.visibility === 'hidden' ||
                (posts.length > 0 && posts.every(post => !post.offsetWidth || getComputedStyle(post).visibility === 'hidden'));
            const old = metrics.get(row);
            if (!old) resizeObserver.observe(row, {box:'border-box'});
            const stable=old && old.skip===skip && old.card===card && old.linked===linked &&
                old.marker===marker && old.stamp===stamp;
            if(!stable)reorder=true;
            if(old && old.height!==height)resized=true;
            if(old && old.stamp?.id!==stamp?.id)columns.delete(row);
            if (stable && old.height === height && (skip ||
                (row.style.getPropertyValue('--ffb-x') === old.x && row.style.getPropertyValue('--ffb-y') === old.y))) continue;
            metrics.set(row, {height, skip, card, linked, marker,stamp,top:old?.top});
            reposition = true;
        }
        if (!reposition) return;
        const edge=chronological && (resized || reorder)?viewport.edge(postsContainer):Infinity;
        if(reorder){
            const native=[...rows];
            // Freeze both ends of a continuation so that a reply can never
            // attach to a different parent when independent cards are sorted.
            for(let i=0;i<native.length;i++){
                const item=metrics.get(native[i]);
                item.date=!item.skip && !item.marker && !metrics.get(native[i+1])?.linked ? item.stamp : undefined;
            }
            const date=row=>metrics.get(row).date;
            if(chronological && placement.length){
                let end=native.length;
                while(end && metrics.get(native[end-1]).marker)end--;
                let start=end;
                while(start && date(native[start-1]) && !date(native[start-1]).batch)start--;
                rollTail(native,start,end,30,date,row=>metrics.get(row).top>edge && canRepack(row),
                    row=>columns.delete(row));
            }
            placement=chronological?arrivalOrder(native,date):native;
        }
        // Reuse measured sizes and stable column choices. Only write moved rows.
        const heights = Array(count).fill(0);
        let previousColumn = null;
        let loose=placement.length;
        if(chronological && resized){
            while(loose && metrics.get(placement[loose-1]).marker)loose--;
            while(loose && loose>placement.length-repackLimit){
                const row=placement[loose-1],item=metrics.get(row);
                if(!item.date || !(item.top>edge) || !canRepack(row))break;
                loose--;
            }
        }
        let index=-1;
        for (const row of placement) {
            index++;
            const item = metrics.get(row);
            const {card, linked, height, marker, skip} = item;
            if (skip) { columns.delete(row); previousColumn = null; continue; }
            const continuation = previousColumn !== null && linked;
            const column = card ? (continuation ? previousColumn : columns.has(row) && !(index>=loose && Math.min(...heights)>edge) ? columns.get(row) : heights.indexOf(Math.min(...heights))) : 0;
            const top = card ? heights[column] - (continuation ? gap : 0) : Math.max(...heights);
            item.top=top;
            const x = (card ? column * (columnWidth + gap) : 0)+'px', y = top+'px';
            if (item.x !== x) { setVariable(row, '--ffb-x', x); item.x = x; }
            if (item.y !== y) { setVariable(row, '--ffb-y', y); item.y = y; }
            // Absolute cards leave no flow space; move the native end detector below them to avoid runaway loading.
            if (marker) continue;
            if (!height) continue;
            if (card) { heights[column] = top + height + gap; columns.set(row, column); previousColumn = column; }
            else { heights.fill(top + height + gap); previousColumn = null; }
        }
        setVariable(postsContainer, '--ffb-height', `${Math.max(...heights)}px`);
    }
    const observer = new MutationObserver(records => {
        for (const {target,attributeName,addedNodes} of records) {
            if(['href','datetime','data-tooltip','aria-label'].includes(attributeName)){
                if(settings.nativeOrder || !target.closest('.ffb-item'))continue;
                if(attributeName!=='href' && !target.closest('a[href*="/post/"]'))continue;
            }
            if (attributeName === 'style') {
                if (ownStyles.get(target) === target.getAttribute('style')) continue;
                // Restoring the same style later is a page edit, not our own write.
                ownStyles.delete(target);
            }
            // The left rail only contributes its width, tracked by ResizeObserver.
            if (grid && grid.left.contains(target) && grid.left.classList.contains('ffb-left-nav')) continue;
            if (target === postsContainer && !attributeName) {
                // React can recycle a hidden row while detached between frames.
                for (const node of addedNodes) if (rows.has(node)) dirty.add(node);
                membership = true;
                continue;
            }
            const row = rows.has(target) ? target : target.closest('.ffb-item');
            if (!grid || !rows.has(row) || (target === row && getComputedStyle(row).position === 'fixed')) {
                scheduleLayout();
                return;
            }
            dirty.add(row);
        }
        if (dirty.size || membership) queueFrame();
    });
    observer.observe(root, {childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'aria-hidden','href','datetime','data-tooltip','aria-label']});
    window.addEventListener('popstate', scheduleLayout);
    window.addEventListener('pageshow', scheduleLayout);
    window.addEventListener('resize', scheduleLayout);
    scheduleLayout();
    return {schedule() {
        // Filter visibility is already observed on the post itself.
        if (!grid || grid.path !== location.pathname) scheduleLayout();
    }, close() {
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
