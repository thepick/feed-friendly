// Emulates a virtual timeline with a separately constrained post track.
(()=>{
    const rect=n=>n.getBoundingClientRect();
    const list=document.querySelector('ul'),view=list.parentElement;
    const css=document.createElement('style');
    css.textContent='main{font:16px/1.45 system-ui;color:#17242d}ul{list-style:none;padding:0;margin:0;position:relative}li{width:100%;position:absolute;top:0;left:0}li>[role=article]{display:block;padding:14px;box-sizing:border-box;border:1px solid #bac9d0;border-radius:10px}li a{color:#176586;text-decoration:none;margin-right:8px}li [lang]{margin-top:9px;overflow-wrap:anywhere}li button{margin-top:10px}';
    document.head.appendChild(css);
    view.style.cssText='width:990px;height:500px;overflow:auto;overflow-anchor:none';
    const labels=['City library adds two evening reading groups','North coast trail reopens after the winter storms','Clouds over the river at dawn','A closer look at the insects visiting our garden'];
    function draw(row,id,rt){
        const href='/Writer/status/'+id;
        row.dataset.index=id;row.dataset.key='tweet-'+(rt?id+500:id);
        row.innerHTML='<div role="article" data-href="'+href+'">'+(rt?'<article><a href="/Other">Reposted</a></article>':'')+
            '<article role="none"><a href="/Writer">Writer</a><a href="'+href+'">'+id+'m</a><div lang="en" dir="auto">'+labels[id%4]+
            (id%3===0?'. More details will be available on Saturday morning.':'')+'</div><button>Reply</button></article></div>';
    }
    list.replaceChildren();
    const rows=Array.from({length:16},(_,i)=>{const row=document.createElement('li');draw(row,i+1,false);list.append(row);return row;});
    const barrier=document.createElement('li');barrier.dataset.index='9';barrier.dataset.key='recommend';barrier.textContent='Suggested accounts';rows[7].after(barrier);
    let measurements=0,offset=0,separators=false;
    function place(){
        let y=offset;measurements++;
        for(const row of list.children){
            if(separators)y+=row===rows[1]?14:row===rows[2]?(separators===2?14:3.67):0;
            row.style.transform='translateY('+y+'px)';y+=rect(row).height;
        }
        list.style.height=y+'px';
    }
    const observer=new ResizeObserver(place);for(const row of list.children)observer.observe(row);place();
    // X moves the mounted window one post at a time. Keep the native height
    // of each unmounted item, and create a fresh node on the way back up.
    const retired=[];
    window.watchRow=row=>observer.observe(row);
    window.rebase=y=>{offset=y;place();};
    window.insertFresh=id=>{
        const row=document.createElement('li');draw(row,id,false);
        list.prepend(row);observer.observe(row);place();
    };
    window.removeFresh=()=>{observer.unobserve(list.firstElementChild);list.firstElementChild.remove();place();};
    window.slidePrefix=(down,reuse=false)=>{
        if(down){
            const row=list.firstElementChild,h=rect(row).height;
            retired.push([row,h]);offset+=h;observer.unobserve(row);row.remove();
        }else{
            const [old,h]=retired.pop(),row=reuse?old:old.cloneNode(true);
            row.removeAttribute('data-ffx-cell');offset-=h;
            rows[rows.indexOf(old)]=row;list.prepend(row);observer.observe(row);
        }
        place();
    };
    const main=list.closest('main'),app=document.createElement('div');
    app.style.cssText='max-width:900px;margin:auto;--x-main-column-width:600px';
    app.innerHTML='<div style="display:grid;grid-template-columns:auto 1fr"><nav data-app-frame-nav style="width:120px">Home</nav><div style="display:grid;grid-template-columns:var(--x-main-column-width) 1fr"><aside>Search</aside></div></div>';
    const nav=app.querySelector('nav'),search=app.querySelector('aside');
    main.before(app);search.before(main);view.style.width='100%';
    const section=list.closest('section'),tabsBox=main.querySelector('[role=tablist]');
    const nativeSection=section.style.cssText;
    main.style.cssText='display:grid;grid-template-columns:minmax(0,1fr)';
    section.style.cssText='max-width:600px;margin-inline:auto';
    view.style.width='600px';view.style.marginInline='auto';
    list.style.maxWidth='600px';list.style.marginInline='auto';
    document.body.style.marginTop='0';
    const header=document.createElement('header'),add=document.createElement('button');
    header.style.cssText='display:flex;position:sticky;top:0;height:56px;align-items:center';
    tabsBox.before(header);header.append(tabsBox,add);tabsBox.style.flex='1 1 auto';add.textContent='+';
    search.style.cssText='position:sticky;top:0;height:64px;box-sizing:border-box;padding:12px 10px';
    search.innerHTML='<form role="search" style="margin:0"><input placeholder="Search" role="combobox" style="height:40px;box-sizing:border-box;width:100%"></form>';

})();
