"""News chronology, native-order fallbacks and scroll stability in disposable Zen."""
from zen import *
with session():
    size(1860,990)
    go('about:blank')
    result=js("""const redditCSS=arguments[0],location=new URL('https://www.reddit.com/news/'),
        siteFor=(_,path)=>path.startsWith('/comments/')?null:'reddit';
    """+Path('src/chronology.js').read_text('utf8')+Path('src/reddit-columns.js').read_text('utf8')+"""
    return (async()=>{
        document.body.innerHTML='<style>body{margin:0}shreddit-app,shreddit-feed,article,shreddit-post,faceplate-partial{display:block}article.ff-filtered{display:none!important}</style><shreddit-app><shreddit-feed><faceplate-partial method="get" slot="load-after" style="height:20px"></faceplate-partial></shreddit-feed></shreddit-app>';
        const feed=document.querySelector('shreddit-feed'),loader=feed.lastChild,bad=[];
        const settle=async()=>{for(let i=0;i<6;i++)await new Promise(r=>requestAnimationFrame(r))};
        const rect=n=>n.getBoundingClientRect(),pos=n=>[rect(n).x,rect(n).top+scrollY];
        const positions=a=>JSON.stringify(a.map(pos));
        let serial=0;
        function make(age,flag=''){
            const n=document.createElement('article');
            n.id='card'+serial++;
            n.style.height=(146+serial%6*26)+'px';
            n.innerHTML='<shreddit-post id="t3_'+n.id+'" '+flag+'><button>'+n.id+'</button></shreddit-post>';
            if(age!=null)n.firstChild.setAttribute('created-timestamp',age==='bad'?'bad':new Date(Date.UTC(2027,0,1)-age*3600000).toISOString());
            return n;
        }
        const add=a=>{loader.before(...a);return a};
        const ages=[9,6,7,19,14,3,8,9,8,5,16,1,7,9,1,23,13,12,4];
        const first=add(ages.map(a=>make(a)));
        const sorted=first.slice().sort((a,b)=>ages[first.indexOf(a)]-ages[first.indexOf(b)]);
        const grid=redditColumns({maxNumOfColumns:3,minColumnWidth:450,maxContWidth:732,maxColumnWidth:732});
        function check(label,sequence,count=3,pack=true){
            const xs=[...new Set(sequence.map(n=>rect(n).left))].sort((a,b)=>a-b);
            const bottom=xs.map(()=>rect(feed).top);
            if(xs.length!==count)bad.push(label+' column count '+xs.length);
            for(const n of sequence){
                const r=rect(n),k=xs.indexOf(r.x);
                if(!r.width || Math.abs(r.top-bottom[k])>1 || (pack && k!==bottom.indexOf(Math.min(...bottom)))){
                    bad.push(label+' misplaced '+n.id);break;
                }
                bottom[k]=r.bottom;
            }
            if(Math.abs(rect(loader).top-Math.max(...bottom))>1 || Math.abs(rect(loader).bottom-rect(feed).bottom)>1)bad.push(label+' loader');
        }
        await settle();check('first',sorted);
        if(!first.every((v,i)=>feed.children[i]===v))bad.push('DOM order');
        if(bad.length)return bad;
        const anchor=first[6].querySelector('button');
        anchor.focus({preventScroll:true});scrollTo(0,260);await settle();
        const old=positions(first),y=scrollY;
        const second=add([4,2,0,3,1].map(a=>make(a)));
        const next=[2,4,1,3,0].map(i=>second[i]);
        await settle();check('append',[...sorted,...next]);
        if(positions(first)!==old || scrollY!==y || document.activeElement!==anchor)bad.push('append moved anchor');
        const appended=positions(second);
        second.at(-1).remove();await settle();loader.before(second.at(-1));await settle();
        if(positions(second)!==appended)bad.push('tail remount');
        const pinned=make(99,'stickied'),promo=make(88,'promoted'),invalid=make('bad'),unknown=make(null);
        const special=add([make(4),pinned,make(1),promo,make(5),invalid,make(2),unknown,make(1)]);
        const all=[...first,...second,...special],order=[...sorted,...next,...special];
        await settle();check('barriers',order);
        const before=positions(all);
        const spaces=first.slice(0,8).map(n=>{const p=document.createElement('div');p.className='virtualized-placeholder';p.style.width=n.offsetWidth+'px';p.style.height=n.offsetHeight+'px';n.replaceWith(p);return p});
        await settle();
        if(positions(all.slice(8))!==JSON.stringify(JSON.parse(before).slice(8)))bad.push('placeholder shift');
        spaces.forEach((p,i)=>p.replaceWith(first[i]));await settle();
        if(positions(all)!==before)bad.push('restore shift');
        anchor.focus({preventScroll:true});
        first[3].classList.add('ff-filtered');grid.schedule(first[3]);await settle();
        check('hide',order.filter(n=>n!==first[3]),3,false);
        first[3].classList.remove('ff-filtered');grid.schedule();await settle();
        if(positions(all)!==before)bad.push('restore filtered');
        // A previously hidden post can appear between members of a sorted group.
        // It must not change the relative order of any retained cards.
        const shown=make(42);
        first[7].before(shown);await settle();
        const withShown=order.slice();withShown.splice(7,0,shown);
        check('show once',withShown,3,false);
        shown.remove();await settle();
        if(positions(all)!==before)bad.push('removed restored post');
        first[0].style.height='480px';await settle();check('growth',order,3,false);
        const ref=positions(all);
        for(let i=0;i<32;i++){
            scrollBy(0,i%8<4?420:-420);await new Promise(r=>requestAnimationFrame(r));
            if(!all.some(n=>rect(n).bottom>0&&rect(n).top<innerHeight))bad.push('blank');
        }
        await settle();
        if(positions(all)!==ref||document.activeElement!==anchor)bad.push('movement');
        location.pathname='/comments/abc/';grid.schedule();await settle();
        if(positions(all)!==ref)bad.push('outgoing feed moved');
        location.pathname='/news';grid.schedule();await settle();
        feed.style.width='720px';await settle();check('one column',all,1);
        feed.style.width='';await settle();check('wide',order);
        for(const path of ['/r/news/','/r/popular/','/r/worldnews','/r/all/','/user/me/m/latest/','/']){
            location.pathname=path;grid.schedule();await settle();check(path,order,3,false);
        }
        for(const path of ['/r/news/new/','/r/pics/top/','/search/','/r/news/search/','/user/abc/','/best/','/hot/','/new/']){
            location.pathname=path;grid.schedule();await settle();check(path,all,3,false);
        }
        location.href='https://www.reddit.com/r/news/?sort=top';grid.schedule();await settle();
        check('query sort',all,3,false);location.search='';
        location.pathname='/news/';
        const more=Array.from({length:132},(_,i)=>make(132-i));
        feed.replaceChildren(...more,loader);grid.schedule();await settle();
        check('bounded groups',[...more.slice(0,128).reverse(),...more.slice(128).reverse()]);
        const group=more.slice(0,128);
        const replacement=group[9];
        replacement.firstChild.id='t3_other';replacement.firstChild.setAttribute('stickied','');
        await settle();
        const expected=group.filter(n=>n!==replacement).reverse();
        expected.splice(9,0,replacement);
        check('recycled ID',[...expected,...more.slice(128).reverse()],3,false);
        // Replace the feed, then restore an offscreen post as a new DOM node
        // while appending another page in the same frame.
        const fresh=feed.cloneNode(false);
        fresh.removeAttribute('style');fresh.className='';
        const page=ages.map(a=>make(a));
        fresh.append(...page,loader);feed.replaceWith(fresh);await settle();
        const initial=positions(page),oldNode=page[0],space=document.createElement('div');
        space.className='virtualized-placeholder';space.style.width=oldNode.offsetWidth+'px';
        space.style.height=oldNode.offsetHeight+'px';
        oldNode.replaceWith(space);await settle();
        const copy=oldNode.cloneNode(true);
        copy.removeAttribute('class');copy.style.cssText=oldNode.style.cssText;
        space.replaceWith(copy);page[0]=copy;
        loader.before(make(8),make(1),make(5));await settle();
        if(positions(page)!==initial || oldNode.classList.contains('ffr-card'))bad.push('new node on restore');
        const stable=positions(page);
        page[0].firstChild.setAttribute('created-timestamp',new Date(0).toISOString());
        grid.schedule();await settle();
        if(positions(page)!==stable)bad.push('late timestamp moved a placed card');
        location.pathname='/r/popular/';grid.schedule();await settle();
        location.pathname='/news/';grid.schedule();await settle();
        if(positions(page)!==stable)bad.push('route roundtrip');
        grid.close();await settle();
        if(fresh.querySelector('.ffr-card')||fresh.classList.contains('ffr-list'))bad.push('cleanup');
        // The first paint is provisional. After scrolling back, the same
        // append must preserve every visible card, including its column.
        scrollTo(0,0);await settle();
        const stream=document.createElement('shreddit-feed');
        const wave=[360,2880,2,600,400,500].map(age=>make(age));
        stream.append(...wave);fresh.replaceWith(stream);
        const again=redditColumns({maxNumOfColumns:3,minColumnWidth:450,maxContWidth:732,maxColumnWidth:732});
        await settle();
        const extras=[1,7,5,100,70,900,200,300,800,520,620,720].map(age=>make(age));
        stream.append(...extras);await settle();
        const cards=[...wave,...extras];
        const time=n=>Date.parse(n.firstChild.getAttribute('created-timestamp'));
        const visual=cards.slice().sort((a,b)=>rect(a).top-rect(b).top||rect(a).x-rect(b).x);
        if(visual.some((n,i)=>i && time(n)>time(visual[i-1])))bad.push('initial waves');
        scrollTo(0,220);await settle();
        if(!scrollY)bad.push('return test did not scroll');
        scrollTo(0,0);await settle();
        const visible=cards.filter(n=>rect(n).top<innerHeight),prior=positions(visible);
        stream.append(make(0));await settle();
        if(scrollY || prior!==positions(visible))bad.push('late arrival after return');
        // Later pages can arrive entirely above the reader's current position.
        // Returning to the top should reconcile their dates below the first screen.
        const burst=offset=>Array.from({length:32},(_,i)=>make(offset+i));
        stream.replaceChildren(...burst(160),...burst(192));await settle();
        scrollTo(0,document.body.scrollHeight);await settle();
        if(scrollY<innerHeight)bad.push('deep return did not scroll');
        for(const age of [96,64,32]){
            stream.append(...burst(age));await settle();
            scrollTo(0,document.body.scrollHeight);await settle();
        }
        const native=[...stream.children],headers=()=>[...stream.children].sort((a,b)=>rect(a).top-rect(b).top||rect(a).x-rect(b).x);
        const top=headers().filter(n=>rect(n).top+scrollY<innerHeight);
        const button=top[0].querySelector('button');
        button.focus({preventScroll:true});
        const fixed=positions(top);
        scrollTo(0,0);await settle();
        function verifyTail(label){
            const tail=headers().filter(n=>!top.includes(n));
            if(tail.some((n,i)=>i && time(n)>time(tail[i-1])))bad.push(label+' tail dates');
            if(positions(top)!==fixed || document.activeElement!==button || scrollY)bad.push(label+' anchors');
            if(!native.every((n,i)=>stream.children[i]===n))bad.push(label+' DOM order');
        }
        verifyTail('deep return');
        const restored=positions(native);
        again.schedule();await settle();
        if(positions(native)!==restored)bad.push('deep return persisted');
        stream.append(...burst(0));await settle();
        verifyTail('late page');
        again.close();
        return bad;
    })()""",Path('src/reddit-columns.css').read_text('utf8'))
    assert not result,result
    print('News packing, ties, barriers, stable append, placeholder swaps, filters, resize, navigation and cleanup passed')
