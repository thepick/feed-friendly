// A standalone layout may start after document-end or without a grid wrapper.
function otherColumns(){
    return !!document.documentElement.style.getPropertyValue('--rmc-max-column-width') ||
        !!document.querySelector(':root.rmc-feed-page,.rmc-feed-container,:root.bmc-active,.bmc-list');
}
// Settings are shared, positions are controlled by the active site.
function layoutOptions(values, hostname) {
    if(hostname==='x.com'){
        backupFields(values,['enabled','maxNumOfColumns','minColumnWidth','nativeOrder'],'X layout');
        if('nativeOrder' in values && values.nativeOrder!==true)throw Error('Invalid X ordering preference.');
        const result=Object.assign({enabled:false,maxNumOfColumns:2,minColumnWidth:280},values);
        if(typeof result.enabled!=='boolean')throw Error('Invalid X layout setting.');
        if(!Number.isInteger(result.maxNumOfColumns)||result.maxNumOfColumns<2||result.maxNumOfColumns>4)
            throw Error('Choose 2 to 4 columns for X.');
        if(!Number.isInteger(result.minColumnWidth)||result.minColumnWidth<240||result.minColumnWidth>700)
            throw Error('Enter a whole number from 240 to 700 for X column width.');
        return result;
    }
    const result = {maxNumOfColumns:5, minColumnWidth:450, maxColumnWidth:732, maxContWidth:732};
    if(siteHost(hostname)==='inoreader'){result.maxNumOfColumns=4;result.minColumnWidth=300;}
    for (const key of Object.keys(result)) {
        const columns = key === 'maxNumOfColumns';
        const n = typeof values[key] === 'string' ? Number(values[key]) : values[key];
        if (Number.isFinite(n) && n > 0)
            result[key] = Math.max(columns ? 1 : 100, Math.min(columns ? 20 : 10000, Math.floor(n)));
    }
    result.enabled = values.enabled === true && (hostname === 'www.reddit.com' || hostname === 'bsky.app' || siteHost(hostname)==='inoreader');
    result.autoHideRSidebar = values.autoHideRSidebar === true;
    result.autoHideRSidebarFeedPages = !result.autoHideRSidebar && values.autoHideRSidebarFeedPages === true;
    if(values.nativeOrder===true && (hostname==='www.reddit.com'||hostname==='bsky.app'))result.nativeOrder=true;
    return result;
}

// Only the magazine view changes. Keep tile, list and full article views native.
function inoreaderColumns(options){
    const style=document.createElement('style');
    const pane='.view_style_4 #reader_pane:has(.ar.article_magazine)';
    style.textContent=pane+'{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,max('+
        options.minColumnWidth+'px,calc((100% - '+((options.maxNumOfColumns-1)*16)+'px) / '+options.maxNumOfColumns+'))),1fr));gap:16px}'+
        pane+' > :not(.ar.article_magazine):not(.article-container){grid-column:1/-1}'+
        pane+' .ar.article_magazine,'+pane+' > .article-container{width:100%!important;max-width:none!important;margin:0!important;min-width:0;box-sizing:border-box}';
    document.documentElement.appendChild(style);
    return {schedule(){},close(){style.remove();}};
}
