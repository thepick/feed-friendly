"""Supply a previous XPI to compare JS height reads using the current CSS."""
from zen import *

code=Path('src/chronology.js').read_text('utf8')+Path('src/reddit-columns.js').read_text('utf8')
css=Path('src/reddit-columns.css').read_text('utf8')
variants={'current':code}
if len(sys.argv)>1:
    with zipfile.ZipFile(sys.argv[1]) as z:
        source=z.read('content.js').decode()
        start='function redditGridMemory(' if 'function redditGridMemory(' in source else 'function redditColumns('
        variants['previous']=source[source.index(start):source.index('// bluesky-columns\n')]
with session():
    size(1820,980)
    for variant,layout in variants.items():
        go('about:blank')
        result=js("""const redditCSS=arguments[0],current=arguments[1],siteFor=()=>'reddit',read=[];
        function traceHeightRead(node){read.push(node.id);return node.offsetHeight}
        """+layout.replace('slot.node.offsetHeight','traceHeightRead(slot.node)')+"""
        return (async()=>{
            document.body.innerHTML='<style>body{margin:0}shreddit-app,main,shreddit-feed,article,faceplate-partial{display:block}article[hidden]{display:none}</style><shreddit-app><main><shreddit-feed><faceplate-partial id="more" method="get" style="height:20px"></faceplate-partial></shreddit-feed></main></shreddit-app>';
            const feed=document.querySelector('shreddit-feed'),loader=feed.lastElementChild;
            const cards=[],bad=[];
            function add(n){
                const group=document.createElement('section');
                for(let i=0;i<n;i++){
                    const node=document.createElement('article');
                    node.id='card'+cards.length;
                    node.style.height=(180+cards.length%5*63)+'px';
                    cards.push(node);group.append(node);
                }
                feed.insertBefore(group,feed.lastElementChild);
            }
            const frame=()=>new Promise(r=>requestAnimationFrame(r));
            async function settle(){for(let i=0;i<4;i++)await frame()}
            const coords=node=>{const r=node.getBoundingClientRect();return [r.left,r.top,r.bottom]};
            function check(stage){
                const bottom=new Map();
                for(const node of feed.querySelectorAll('article')){
                    const [x,y,b]=coords(node);
                    if(b===y)continue;
                    if(!node.classList.contains('ffr-card')||Math.abs((bottom.get(x)??feed.getBoundingClientRect().top)-y)>1)bad.push(stage+' '+node.id);
                    bottom.set(x,b);
                }
                if(bottom.size!==3 || Math.abs(coords(loader)[1]-Math.min(...bottom.values()))>1)bad.push(stage+' loader');
            }
            add(30);
            const grid=redditColumns({maxNumOfColumns:3,minColumnWidth:450,maxContWidth:732,maxColumnWidth:732});
            await settle();check('initial');
            // The grid owns these four values. Only the shared width should cascade.
            const child=document.createElement('span');
            cards[0].append(child);
            for(const [owner,key] of [[feed,'height'],[cards[0].parentNode,'min'],[cards[0],'x'],[cards[0],'y']]){
                const prop='--ffr-'+key;
                if(!getComputedStyle(owner).getPropertyValue(prop)||getComputedStyle(child).getPropertyValue(prop))bad.push('scope '+key);
            }
            if(!getComputedStyle(child).getPropertyValue('--ffr-post-width'))bad.push('width inheritance');
            child.remove();
            // Before the next grid frame, incoming cards should already wrap at column width.
            const probe=document.createElement('article');
            probe.innerHTML='<shreddit-post><article></article></shreddit-post>';
            const zero=probe.cloneNode(true),off=probe.cloneNode(true),invisible=probe.cloneNode(true);
            zero.style.width='0px';off.hidden=true;invisible.style.visibility='hidden';
            const capped=probe.cloneNode(true);
            capped.style.maxWidth='0px';
            loader.before(probe,zero,off,invisible,capped);
            const early=probe.offsetWidth;
            if(!early || early!==cards[0].offsetWidth || zero.offsetWidth || off.offsetWidth)bad.push('early width');
            if(getComputedStyle(probe.querySelector('article')).position!=='static')bad.push('nested sizing');
            if(getComputedStyle(probe).position!=='static')bad.push('positioned before placement');
            await settle();
            if(!probe.classList.contains('ffr-card') || probe.offsetWidth!==early ||
               zero.classList.contains('ffr-card') || off.classList.contains('ffr-card') ||
               probe.querySelector('.ffr-card'))bad.push('incoming visibility');
            if(invisible.classList.contains('ffr-card') || getComputedStyle(invisible).position!=='static')bad.push('invisible position');
            if(capped.offsetWidth || capped.classList.contains('ffr-card'))bad.push('collapsed maximum');
            capped.remove();probe.remove();zero.remove();off.remove();invisible.remove();await settle();check('probe removed');
            if(current){
                // Moving two posts or reusing one ID must not measure unrelated rows.
                const swap=(a,b)=>a.parentNode.insertBefore(a,b);
                read.length=0;swap(cards[6],cards[5]);await settle();check('swap');
                if(!read.includes('card5') || !read.includes('card6') || read.some(id=>!['card5','card6','more'].includes(id)))bad.push('swap reads '+read);
                swap(cards[5],cards[6]);await settle();
                read.length=0;cards[5].id='replacement';cards[5].style.height='341px';
                await settle();check('replacement');
                if(!read.includes('replacement') || read.some(id=>!['replacement','more'].includes(id)))bad.push('replacement reads '+read);
                cards[5].id='card5';cards[5].style.height='180px';await settle();
                // The loader is always measured by a structural pass.
                const event=()=>document.createElement('feed-serving-event');
                const meta=event(),space=document.createTextNode('  '),comment=document.createComment('marker');
                read.length=0;
                loader.before(space,meta,comment);await settle();
                space.remove();meta.remove();comment.remove();await settle();
                if(read.length)bad.push('unnecessary metadata scan');
                check('metadata');
                const slot=event();slot.className='virtualized-placeholder';
                slot.style.cssText='display:block;height:40px';loader.before(slot);await settle();
                if(!slot.classList.contains('ffr-card'))bad.push('metadata placeholder');
                slot.remove();await settle();
                if(slot.classList.contains('ffr-card'))bad.push('detached placeholder');
                const tail=Array.from({length:5},event);
                feed.append(...tail);await settle();
                if(loader.classList.contains('ffr-card'))bad.push('loader beyond search window');
                tail.pop().remove();await settle();
                if(!loader.classList.contains('ffr-card'))bad.push('loader re-entered search window');
                for(const element of tail)element.remove();
                const alt=event();alt.setAttribute('method','get');feed.append(alt);await settle();
                if(!alt.classList.contains('ffr-card'))bad.push('metadata with method');
                alt.remove();await settle();
                const wrapper=event(),extra=document.createElement('article');
                extra.style.height='123px';wrapper.append(extra);loader.before(wrapper);await settle();
                if(!extra.classList.contains('ffr-card'))bad.push('metadata with article');
                wrapper.remove();await settle();check('metadata recovery');
                loader.slot='load-after';
                const trailing=Array.from({length:8},event);
                feed.append(...trailing,alt);await settle();
                function footer(node){
                    const bottom=Math.max(...cards.filter(c=>c.isConnected&&c.offsetWidth).map(c=>coords(c)[2]));
                    if(!node.classList.contains('ffr-card')||alt.classList.contains('ffr-card')||
                       Math.abs(coords(node)[1]-bottom)>1||node.offsetWidth!==feed.clientWidth)bad.push('native footer');
                }
                footer(loader);
                const next=loader.cloneNode(false);
                next.className='';next.style.cssText='height:31px';
                loader.replaceWith(next);await settle();footer(next);
                next.replaceWith(loader);loader.removeAttribute('slot');alt.remove();
                for(const n of trailing)n.remove();
                await settle();check('fallback restored');
            }
            let feedReads=0;
            for(const [key,proto] of [['offsetWidth',HTMLElement.prototype],['clientWidth',Element.prototype]]){
                const get=Object.getOwnPropertyDescriptor(proto,key).get;
                Object.defineProperty(feed,key,{configurable:true,get(){feedReads++;return get.call(this)}});
            }
            const old=cards.map(coords);read.length=0;
            loader.before(document.createTextNode(' '));add(25);await settle();check('append');
            const widthReads=feedReads;
            if(current && widthReads)bad.push('remeasured stable feed '+widthReads);
            const moved=old.filter(([x,y],i)=>coords(cards[i])[0]!==x||coords(cards[i])[1]!==y).length;
            const oldReads=read.filter(id=>cards.slice(0,30).some(node=>node.id===id)).length;
            const newReads=read.filter(id=>cards.slice(30).some(node=>node.id===id)).length;
            const short=coords(loader)[0];
            const growing=cards.find(node=>coords(node)[0]===short);
            await new Promise(r=>setTimeout(r,2));read.length=0;growing.style.height='3000px';add(2);grid.schedule();await settle();check('media and append');
            const growth=[short,coords(cards[55])[0],read.length];if(coords(cards[55])[0]===short)bad.push('stale shortest column');
            cards[3].style.height='300px';await settle();check('late media');
            cards[1].classList.remove('ffr-card');cards[7].id='recycled';add(1);await settle();check('reuse');
            cards[9].hidden=true;grid.schedule();await settle();check('hidden');
            if(cards[9].classList.contains('ffr-card'))bad.push('retained hidden');
            cards[9].hidden=false;grid.schedule();await settle();check('reveal');
            feed.firstElementChild.prepend(cards[10]);await settle();check('moved');
            const next=loader.cloneNode(true);loader.replaceWith(next);await settle();
            if(!next.classList.contains('ffr-card')||loader.classList.contains('ffr-card'))bad.push('replacement loader');
            if(current){
                const other=document.createElement('shreddit-feed');
                other.innerHTML='<article style="height:200px"></article>';
                feed.after(other);feed.hidden=true;feed.style.display='none';await settle();
                if(feed.classList.contains('ffr-list')||!other.classList.contains('ffr-list'))bad.push('feed switch');
                feed.hidden=false;feed.style.display='';other.remove();await settle();
                feed.style.width='700px';await settle();
                if(cards[0].offsetWidth!==700)bad.push('resize without window event');
                feed.style.width='';await settle();
                if(new Set(cards.map(n=>coords(n)[0])).size!==3)bad.push('size recovery');
                feed.style.display='none';await settle();
                feed.style.display='';await settle();
                if(!feed.classList.contains('ffr-list')||!cards[0].classList.contains('ffr-card'))bad.push('display recovery');
            }
            add(1);grid.close();await settle();
            if(feed.querySelector('.ffr-card,.ffr-batch')||feed.classList.contains('ffr-list'))bad.push('teardown');
            return {moved,oldReads,newReads,widthReads,growth,bad};
        })()""",css,variant=='current')
        print(variant,result,flush=True)
        assert not result['bad'] and not result['moved'] and result['newReads']==25,result
        if variant=='current':assert result['oldReads']==0,result
        elif Path(sys.argv[1]).name=='Feed-Friendly-2026.12.29.1057.xpi':assert result['oldReads']==30,result
