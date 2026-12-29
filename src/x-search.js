// Search can temporarily obscure Home with an overlay. Preserve the last
// valid arrangement until focus leaves, without weakening the modal guard.
function xSearchActive(scope){
    return scope && scope.list.isConnected && /^\/home\/?$/.test(location.pathname) &&
        !!document.querySelector('[data-ffx-dock="rail"] input:focus:is([role=combobox],[type=search],[role=searchbox])') &&
        !document.querySelector('dialog[open],[role=dialog] textarea,[role=dialog] [contenteditable=true]') &&
        !Array.from(document.querySelectorAll('[role=dialog],[aria-modal=true]')).some(panel=>
            panel.offsetHeight && !panel.closest('[data-ffx-dock="rail"]') &&
            panel.querySelector('button,[role=button]') && !panel.querySelector('[role=listbox],[role=option]'));
}

// Keep the live input in its original DOM tree so X still owns suggestions,
// focus, keyboard navigation and history. Only change its presentation.
function xHomeSearch(){
    const flag='data-ffx-dock',sheet=document.createElement('style');
    let state=null,declined=null;
    function release(){
        if(state)for(const el of state.nodes)el.removeAttribute(flag);
        sheet.remove();state=null;declined=null;
    }
    function extra(rail,input){
        // An actual second module in this rail must remain reachable.
        const form=input.closest('form[role=search],search');
        for(let el=form && rail.contains(form)?form:input;el!==rail;el=el.parentElement){
            for(const other of el.parentElement.children){
                if(el===other || !other.offsetHeight || other.matches('[role=listbox],[role=menu],[role=option]') ||
                    (document.activeElement===input && other.matches('[role=dialog]')))continue;
                const css=getComputedStyle(other);
                if(css.position!=='absolute' && css.position!=='fixed' && css.visibility==='visible' &&
                    (other.matches('article,section,nav,a,button,[role=link],[role=button]') ||
                    other.querySelector('article,a,button,h2,[role=link],[role=button]')))return true;
            }
        }
        return false;
    }
    function fits(s){
        const field=s.input.getBoundingClientRect(),head=s.head.getBoundingClientRect();
        const lane=s.main.getBoundingClientRect(),tabs=s.tabs.getBoundingClientRect();
        return field.width>=110 && field.right<=s.right+1 && Math.abs(field.top+field.height/2-head.top-head.height/2)<=3 &&
            Math.abs(lane.right-s.right)<3 && Math.abs(lane.left-s.left)<3 &&
            tabs.right<=field.left-4 && s.tabs.scrollWidth<=s.tabs.clientWidth+2 &&
            Array.from(s.head.querySelectorAll('button,[role=tab]')).every(el=>!el.offsetWidth ||
                (el.getBoundingClientRect().right<=field.left-3 && el.scrollWidth<=el.clientWidth+2));
    }
    function fit(list){
        const main=list.closest('main'),viewport=document.documentElement.clientWidth;
        if(state){
            if(state.main===main && state.viewport===viewport && state.nodes.every(n=>n.isConnected) &&
                state.rail.contains(state.input) && state.head.contains(state.tabs) &&
                !extra(state.rail,state.input) && fits(state))return;
            release();
        }
        const tabs=main.querySelector('[role=tablist]'),head=tabs && tabs.closest('header');
        if(!head || head.contains(list) || !tabs.offsetWidth ||
            (declined && declined.head===head && declined.viewport===viewport && performance.now()<declined.until))return;
        const area=main.getBoundingClientRect(),bar=head.getBoundingClientRect();
        if(area.width<540 || bar.height<40 || bar.height>88 || Math.abs(bar.top)>4 || bar.width<area.width-20)return;
        const candidates=Array.from(document.querySelectorAll('input')).filter(el=>{
            if(main.contains(el) || el.offsetWidth<110 || el.disabled ||
                !(el.closest('[role=search],search') || el.matches('input[type=search],[role=searchbox]')))return false;
            const rect=el.getBoundingClientRect();
            return rect.left>=area.right-2 && rect.top>=-1 && rect.bottom<=bar.bottom+12 && rect.height>10;
        });
        if(candidates.length!==1)return;
        const input=candidates[0];
        let rail=input;
        while(rail.parentElement && !rail.parentElement.contains(main))rail=rail.parentElement;
        const parent=rail.parentElement;
        if(!parent || parent===document.body || !parent.closest('[data-ffx-wide]') || extra(rail,input))return;
        const side=rail.getBoundingClientRect();
        if(side.width<180 || side.width>500 || Math.abs(side.left-area.right)>32 || side.right>viewport+1)return;
        let lane=main;
        while(lane.parentElement!==parent)lane=lane.parentElement;
        if(lane.contains(document.querySelector('[data-app-frame-nav]')))return;
        const width=Math.round(side.right-area.left),slot=Math.round(side.width);
        const nodes=[parent,lane,head,rail];
        state={nodes,rail,input,main,head,tabs,viewport,left:area.left,right:side.right};
        nodes.forEach((node,i)=>node.setAttribute(flag,['parent','lane','head','rail'][i]));
        const rule=kind=>'[data-ffx-wide] ['+flag+'="'+kind+'"]';
        const css=rule('parent')+'{--x-main-column-width:'+width+'px!important}'+
            rule('lane')+','+rule('lane')+' main{width:'+width+'px!important;max-width:none!important;box-sizing:border-box!important;flex-shrink:0!important}'+
            rule('head')+'{width:100%!important;box-sizing:border-box!important;padding-inline-end:'+slot+'px!important}'+
            rule('rail')+'{position:fixed!important;inset:auto!important;top:0!important;left:'+Math.round(side.left)+'px!important;'+
            'z-index:40!important;align-self:start!important;box-sizing:border-box!important;min-height:0!important;height:'+bar.height+'px!important;'+
            'width:'+slot+'px!important;max-width:none!important;overflow:visible!important}';
        sheet.textContent=css;document.documentElement.appendChild(sheet);
        const box=input.getBoundingClientRect(),dy=Math.round(bar.top+bar.height/2-box.top-box.height/2);
        if(dy && Math.abs(dy)<=16)sheet.textContent=css+rule('rail')+'{top:'+dy+'px!important}';
        if(!fits(state)){
            release();declined={head,viewport,until:performance.now()+1000};
        }
    }
    function watch(targets){
        if(state)for(const el of [state.input,state.head,state.tabs])targets.add(el);
    }
    return {fit,release,watch};
}
