function element(parent, tag, text, cls) {
    const node=document.createElement(tag);
    if (cls) node.className=cls;
    if (text!=null) node.textContent=text;
    parent.appendChild(node);
    return node;
}
function action(parent,label,fn,cls) {
    const btn=element(parent,'button',label,cls);
    btn.type='button';
    btn.addEventListener('click',fn);
    return btn;
}
function field(parent,label,value,fn,type) {
    const wrap=element(parent,'label',label), input=element(wrap,'input');
    input.type=type||'text'; input.value=value;
    input.oninput=()=>fn(input.value);
    return input;
}
function checkbox(parent,label,checked,fn) {
    const wrap=element(parent,'label',null,'check'), box=element(wrap,'input');
    box.type='checkbox'; box.checked=checked; box.onchange=()=>fn(box.checked);
    element(wrap,'span',label);
    return box;
}
function selectField(parent,label,choices,value,fn) {
    const wrap=element(parent,'label',label), menu=element(wrap,'select');
    for (const key of Object.keys(choices)) element(menu,'option',choices[key]).value=key;
    menu.value=value;
    menu.onchange=()=>fn(menu.value);
    return menu;
}
function listBox(parent,title,model,key,example,position,target) {
    const wrap=element(parent,'div',null,'list');
    const heading=element(wrap,'div',null,'row');
    element(heading,'span',title,'strong');
    const count=element(heading,'span',null,'hint count');
    const input=element(wrap,'textarea');
    input.spellcheck=false; input.setAttribute('aria-label',title);input.placeholder=example;
    const page=element(wrap,'div',null,'row page');
    const prev=action(page,'Previous',()=>move(-1));
    const number=element(page,'span');
    const next=action(page,'Next',()=>move(1));
    prev.setAttribute('aria-label','Previous page of '+title);
    next.setAttribute('aria-label','Next page of '+title);
    const size=1000;
    const jump=Number.isInteger(target) && target>=0;
    let start=jump?Math.floor(target/size)*size:(position && position.start)||0,end=0,modified=false;
    function lines() { return input.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean); }
    function flush() {
        if(position){position.start=start;position.scroll=input.scrollTop;}
        if (!modified) return;
        const items=lines();
        model[key]=model[key].slice(0,start).concat(items,model[key].slice(end));
        modified=false;
        end=start+items.length;
    }
    function move(dir) {
        flush();
        start=dir<0?Math.max(0,start-size):end;
        draw();
        input.focus();
    }
    function draw() {
        const items=model[key];
        if (start>=items.length) start=Math.max(0,items.length-size);
        end=Math.min(items.length,start+size);
        input.value=items.slice(start,end).join('\n');
        input.scrollTop=0;
        count.textContent=items.length.toLocaleString();
        page.hidden=start===0 && end===items.length;
        number.textContent=(start+1).toLocaleString()+'–'+end.toLocaleString();
        prev.disabled=!start;next.disabled=end===items.length;
    }
    input.oninput=()=>{
        modified=true;
        count.textContent=(model[key].length-end+start+lines().length).toLocaleString();
    };
    input.onblur=()=>{
        if(!modified)return;
        const scroll=input.scrollTop;
        flush();draw();input.scrollTop=scroll;
    };
    draw();
    if(jump){
        const before=model[key].slice(start,target).join('\n');
        const offset=before.length+(target>start?1:0);
        // Measure the wrapped prefix so a deep match is visible even in a narrow field.
        const pageText=input.value;
        input.value=pageText.slice(0,offset+1);
        const scroll=input.scrollHeight-input.clientHeight/2;
        input.value=pageText;
        input.focus({preventScroll:true});
        input.setSelectionRange(offset,offset+model[key][target].length);
        input.scrollTop=offset && scroll>input.clientHeight/2?scroll:0;
        input.scrollIntoView({block:'nearest'});
    }else if(position)input.scrollTop=position.scroll||0;
    return flush;
}
function patternEditor(parent,site,draft,redraw,view,jump,visible) {
    const scopes={shared:'All sites'};
    for(const key of siteNames)scopes[key]=labelFor[key]+' only';
    const rows=[];
    for(const scope of Object.keys(scopes)){
        draft[scope].patterns.forEach((rule,index)=>rows.push({scope,rule,index}));
    }
    const top=element(parent,'div',null,'row');
    element(top,'h2','Regular expressions');
    action(top,'Add pattern',()=>{
        draft.shared.patterns.push({action:'block',field:'any',pattern:'',enabled:false});
        refresh(draft.shared.patterns.length-1);
    });
    function refresh(index){
        const scroll=parent.scrollTop;
        redraw();
        parent.scrollTop=scroll;
        const fields=parent.querySelectorAll('.rule textarea');
        const next=fields[Math.min(index,fields.length-1)]||parent.querySelector('.row button');
        next.focus({preventScroll:true});
        next.scrollIntoView({block:'nearest'});
    }
    element(parent,'p','New patterns start disabled on all sites. Enter the expression without slashes. Allow rules take priority.','hint');
    const warning=element(parent,'p','','hint error');
    warning.hidden=true;
    rows.forEach(({scope,rule,index},position)=>{
        const line=element(parent,'div',null,'rule');
        element(line,'strong','#'+(position+1)+(rule.name?' · '+rule.name:''),'rule-name');
        // An existing hidden-site rule keeps its target and remains editable.
        const choices={shared:scopes.shared};
        for(const key of siteNames)if(visible.includes(key)||scope===key)choices[key]=scopes[key];
        const menu=selectField(line,'Applies to',choices,scope,next=>{
            if(!Object.prototype.hasOwnProperty.call(patternFields(next),rule.field) || (next==='bluesky' && rule.field==='subreddit')){
                menu.value=scope;
                warning.hidden=false;
                warning.textContent='Choose a field supported by '+scopes[next]+' first.';
                warning.scrollIntoView({block:'nearest'});return;
            }
            draft[scope].patterns.splice(index,1);
            draft[next].patterns.push(rule);
            let offset=0;
            for(const key of Object.keys(scopes)){
                offset+=draft[key].patterns.length;
                if(key===next)break;
            }
            refresh(offset-1);
        });
        selectField(line,'Action',{block:'Block',allow:'Allow'},rule.action,v=>rule.action=v);
        selectField(line,'Field',patternFields(scope),rule.field,v=>rule.field=v);
        const pattern=element(element(line,'label','Pattern','pattern-text'),'textarea');
        pattern.rows=rule.pattern.length>30?3:1;pattern.spellcheck=false;pattern.value=rule.pattern;
        pattern.onfocus=()=>pattern.classList.add('expanded');
        pattern.placeholder='e.g. \\bcit(?:y|ies)\\b';
        pattern.onbeforeinput=e=>{if(e.inputType==='insertLineBreak' && !e.isComposing)e.preventDefault();};
        pattern.oninput=()=>{
            const value=pattern.value.replace(/[\r\n]/g,'');
            if(value!==pattern.value)pattern.value=value;
            rule.pattern=value;
        };
        action(line,'Remove',()=>{if(rule.pattern && !confirm('Remove this pattern from the draft?'))return;draft[scope].patterns.splice(index,1);refresh(position);})
            .setAttribute('aria-label','Remove pattern '+(position+1));
        checkbox(line,'Enabled',rule.enabled,v=>rule.enabled=v);
        if(jump && jump.name===scope && jump.index===index){
            pattern.focus({preventScroll:true});
            pattern.select();
            line.scrollIntoView({block:'center'});
        }
    });
    const fold=element(parent,'details');
    element(fold,'summary','Test patterns');
    const demo=element(fold,'div',null,'stack note');
    selectField(demo,'Test on',Object.fromEntries(visible.map(k=>[k,labelFor[k]])),site,k=>{
        site=k;status.textContent=description();
    });
    const sample=field(demo,'Sample text',view.regexSample||'',text=>{view.regexSample=text;});
    const description=()=>'Test '+labelFor[site]+' and all-site patterns, including disabled patterns.';
    const status=element(demo,'p',description(),'hint');
    const run=action(demo,'Test patterns',()=>{
        const active=rows.filter(item=>item.scope===site || item.scope==='shared');
        if(!active.length) {status.textContent='Add a pattern first.';return;}
        let rules;
        try {rules=cleanPatterns(active.map(item=>item.rule),site);} catch(e) {status.textContent=e.message;return;}
        const text=sample.value, answers=[];
        run.disabled=true;demo.querySelector('select').disabled=true;
        function step() {
            if (!run.isConnected || answers.length===rules.length) {
                run.disabled=false;demo.querySelector('select').disabled=false;status.textContent=answers.join(' · ');return;
            }
            const rule=rules[answers.length], worker=patternQueue([rule],750);
            worker.run({[rule.field]:[text]}).then(r=>{
                worker.close();
                answers.push('#'+(rows.indexOf(active[answers.length])+1)+' '+(r.error||(r.match?'match':'no match')));
                step();
            });
        }
        step();
    });
}
function layoutEditor(parent,model,site) {
    element(parent,'h2',labelFor[site]+' layout');
    function ordering(){
        checkbox(parent,'Show newer posts first',!model.nativeOrder,on=>{
            if(on)delete model.nativeOrder;
            else model.nativeOrder=true;
        });
        const detail=site==='reddit'?'Works on Home, News, Popular, communities and custom feeds. Your sort choices take priority.':
            site==='x'?'Uses timeline order for repost dates. Conversations stay together.':
            'Threads stay together. Posts without a reliable date keep their place.';
        element(parent,'p',detail+' New posts can move ahead of posts below the screen. This applies to multiple columns on this device.','hint');
    }
    if(site==='x'){
        element(parent,'p','On Following and Retweets, Search moves beside the tabs when it fits. Narrow screens keep one column.','hint');
        checkbox(parent,'Use multi-column layout',model.enabled,v=>model.enabled=v);
        ordering();
        const grid=element(parent,'div',null,'columns');
        selectField(grid,'Maximum columns',{2:'2 columns',3:'3 columns',4:'4 columns'},String(model.maxNumOfColumns),v=>model.maxNumOfColumns=Number(v));
        const width=field(grid,'Minimum column width (px)',model.minColumnWidth,v=>model.minColumnWidth=Number(v),'number');
        width.min=240;width.max=700;
        element(parent,'p','Choose a width from 240 to 700 pixels. Two columns at the default width need 572 pixels of timeline space.','hint');
        return;
    }
    if(site==='inoreader'){
        element(parent,'p','Columns apply to magazine view. Choose Newest first or Oldest first in Inoreader. Feed Friendly keeps that order.','hint');
        checkbox(parent,'Use multi-column magazine layout',model.enabled,v=>model.enabled=v);
        const grid=element(parent,'div',null,'columns');
        const count=field(grid,'Maximum columns',model.maxNumOfColumns,v=>model.maxNumOfColumns=Number(v),'number');
        const width=field(grid,'Minimum column width (px)',model.minColumnWidth,v=>model.minColumnWidth=Number(v),'number');
        count.min=1;count.max=20;width.min=100;width.max=10000;
        return;
    }
    element(parent,'p',site==='reddit'?'Columns apply to modern Reddit. Old Reddit keeps its native layout.':'Columns adapt to the feed width. Narrow screens keep the native layout.','hint');
    checkbox(parent,'Use multi-column layout',model.enabled,v=>model.enabled=v);
    ordering();
    const grid=element(parent,'div',null,'columns');
    const labels={maxNumOfColumns:'Maximum columns',minColumnWidth:'Minimum column width (px)',maxColumnWidth:'Maximum column width (px)',maxContWidth:'Non-feed width (px)'};
    for(const key of Object.keys(labels)){
        const n=field(grid,labels[key],model[key],v=>model[key]=Number(v),'number');
        n.min=key==='maxNumOfColumns'?1:100; n.max=key==='maxNumOfColumns'?20:10000;
    }
    selectField(parent,'Right sidebar',{show:'Keep visible',feed:'Auto-hide on feeds',hide:'Auto-hide everywhere'},
        model.autoHideRSidebar?'hide':model.autoHideRSidebarFeedPages?'feed':'show',v=>{
            model.autoHideRSidebar=v==='hide';model.autoHideRSidebarFeedPages=v==='feed';
        });
    element(parent,'p','Turn off the separate column script on this site before enabling columns here.','hint');
}
