// Only the active Home timeline owns these attributes. The app frame, Home
// track, and centered post list are separate constraints in X's desktop UI.
function xTimelineWidth(){
    const search=xHomeSearch();
    const sheet=document.createElement('style'),outer='data-ffx-wide',inner='data-ffx-track';
    let shell=null,space=0,tracks=new Set();
    function release(){
        search.release();
        for(const el of tracks)el.removeAttribute(inner);
        tracks.clear();
        if(shell)shell.removeAttribute(outer);
        shell=null;sheet.remove();
    }
    function expand(app,grid,list,available){
        release();
        const room=Math.max(0,available-app.offsetWidth);
        const native=getComputedStyle(grid).getPropertyValue('--x-main-column-width').trim();
        const track=/^\d+(?:\.\d+)?px$/.test(native)?parseFloat(native):list.offsetWidth;
        space=available;shell=app;
        const root='['+outer+']';
        sheet.textContent=(room>1?root+'{max-width:none!important;width:100%!important;box-sizing:border-box!important}'+
            root+' > *{--x-main-column-width:'+(track+room)+'px!important}':'')+
            root+' main ['+inner+'~="fill"]{box-sizing:border-box!important;width:100%!important;max-width:none!important}'+
            root+' main ['+inner+'~="grid"]:has(> :only-child){grid-template-columns:minmax(0,1fr)!important}';
        document.documentElement.appendChild(sheet);
        app.setAttribute(outer,'');
    }
    function fit(list){
        const nav=document.querySelector('[data-app-frame-nav]');
        const grid=nav && nav.parentElement;
        const app=grid && grid.contains(list) && grid.parentElement;
        if(!app || app===document.body || !app.parentElement || !app.offsetWidth || !list.offsetWidth){
            release();return;
        }
        const available=Math.min(document.documentElement.clientWidth,app.parentElement.clientWidth);
        if(app!==shell || space!==available)expand(app,grid,list,available);
        search.fit(list);
        const main=list.closest('main'),path=[];
        for(let el=list;el!==main;el=el.parentElement)path.push(el);
        for(const el of tracks)if(path.indexOf(el)<0){
            el.removeAttribute(inner);tracks.delete(el);
        }
        // Measure outside in. A second cap can be invisible until the first
        // is lifted. Never touch a sibling, the composer, or a virtual row.
        for(const el of path.reverse()){
            const parent=el.parentElement;
            if(!parent.clientWidth || parent.clientWidth-el.offsetWidth<=2)continue;
            const box=el.getBoundingClientRect(),bounds=parent.getBoundingClientRect();
            const center=bounds.left+parent.clientLeft+parent.clientWidth/2;
            if(!box.width || Math.abs((box.left+box.right)/2-center)>12)continue;
            const layout=getComputedStyle(parent);
            if(layout.display==='grid'){
                if(!/^\d+(?:\.\d+)?px$/.test(layout.gridTemplateColumns))continue;
                if(parseFloat(layout.gridTemplateColumns)<parent.clientWidth-2){
                    if(parent===main || parent.childElementCount!==1)continue;
                    mark(parent,'grid');
                }
            }else if(layout.display==='flex' && layout.flexDirection.indexOf('row')===0 &&
                parent.childElementCount>1)continue;
            if(parent.clientWidth-el.offsetWidth>2)mark(el,'fill');
        }
    }
    function mark(el,token){
        const old=el.getAttribute(inner);
        if(!old || old.split(' ').indexOf(token)<0)el.setAttribute(inner,old?old+' '+token:token);
        tracks.add(el);
    }
    function watch(targets){
        search.watch(targets);
        if(shell)targets.add(shell.parentElement);
    }
    return {fit,release,watch};
}
