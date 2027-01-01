// Deterministic version of the six ages in the reported two horizontal bands.
(()=>{
    const x=kind==='columns',red=kind==='reddit';
    const list=document.querySelector(x?'ul':red?'shreddit-feed':'[data-testid="home-feed-flatlist"]');
    if(x){
        list.querySelector('[data-key=recommend]').remove();
        list.parentElement.style.cssText='height:auto;overflow:visible;width:100%';
    }
    const seed=list.firstElementChild.cloneNode(true);
    const cells=[...list.children];
    function add(i,age){
        const row=cells[i]||seed.cloneNode(true);
        const when=new Date(Date.UTC(2027,0,1)-age*60000).toISOString();
        const card=x?row.firstElementChild:row;
        card.style.minHeight=(365+i*37%130)+'px';
        row.dataset.age=age;
        if(x){
            const key=String(2010000000000000000n-BigInt(age*100+i));
            row.dataset.key='tweet-'+key;
            row.dataset.index=i+1;
            card.dataset.href='/Writer/status/'+key;
            card.querySelectorAll('a')[1].href=card.dataset.href;
        }else if(red){
            row.id='p'+i;
            row.firstElementChild.id='t3_item'+i;
            row.firstElementChild.setAttribute('created-timestamp',when);
        }else{
            row.firstElementChild.id='p'+i;
            const a=row.querySelector('a');
            a.href=a.getAttribute('href').replace(/post\/.+$/,'post/'+i);
            a.dataset.tooltip=when;
        }
        if(!cells[i]){cells.push(row);list.append(row);if(x)watchRow(row);}
        if(x)rebase(0);
    }
    for(let i=0;i<16;i++)add(i,i+1);
    const tick=()=>new Promise(r=>requestAnimationFrame(r));
    const settle=async()=>{for(let i=0;i<9;i++)await tick();};
    const bounds=row=>(x?row.firstElementChild:row).getBoundingClientRect();
    const byY=()=>cells.slice(16).sort((a,b)=>bounds(a).top-bounds(b).top||bounds(a).left-bounds(b).left)
        .map(r=>Number(r.dataset.age));
    const sorted=a=>a.length===6 && a.every((v,i)=>!i||v>=a[i-1]);
    window.checkAnchor=async()=>{
        scrollTo(0,780);await settle();
        const start=scrollY;
        const visible=cells.filter(r=>bounds(r).bottom>0 && bounds(r).top<innerHeight);
        const active=visible[0].querySelector('a,button');
        active.focus({preventScroll:true});
        const old=visible.map(bounds);
        let drift=0;
        const check=()=>{
            visible.forEach((row,i)=>{
                const b=bounds(row);
                drift=Math.max(drift,Math.abs(b.x-old[i].x),Math.abs(b.y-old[i].y));
            });
        };
        for(const age of [5000,90,24]){
            add(cells.length,age);
            for(let j=0;j<10;j++){await tick();check();}
        }
        const tail=cells.at(-1);
        (x?tail.firstElementChild:tail).style.minHeight='740px';
        await settle();check();
        const focus=document.activeElement===active;
        if(x && list.querySelectorAll('[data-ffx-cell]').length!==cells.length)throw Error('X grid paused');
        // Hide and restore an offscreen post without moving a visible post.
        if(red){
            tail.hidden=true;await settle();check();
            tail.hidden=false;await settle();check();
        }
        return {drift,focus,visible:visible.length,start,end:scrollY};
    };
    window.runRolling=async()=>{
        await settle();
        const visible=cells.filter(r=>bounds(r).top<innerHeight).map(r=>[r,bounds(r)]);
        const changes=()=>Math.max(...visible.map(([r,b])=>Math.max(Math.abs(bounds(r).top-b.top),Math.abs(bounds(r).left-b.left))));
        let drift=0;
        for(const wave of [[1200],[7200,56,900],[1320,1320]]){
            for(const age of wave)add(cells.length,age);
            await settle();
            drift=Math.max(drift,changes());
        }
        const before=byY();
        const grow=x?cells[12].firstElementChild:cells[12];
        grow.style.minHeight='1100px';
        await settle();
        const after=byY();
        drift=Math.max(drift,changes());
        const frames=[];
        let overlap=0,transient=0,blanks=0,distance=0;
        const columns=new Set();
        let missing=0;
        let prev=await tick();
        for(let i=0;i<100;i++){
            scrollBy(0,i%50<25?92:-92);
            if(i%20===0)grow.style.minHeight=i%40?'900px':'1100px';
            const now=await tick();
            frames.push(now-prev);prev=now;
            distance=Math.max(distance,scrollY);
            const edges=new Map();
            let shown=false;
            for(const b of cells.map(bounds).sort((a,b)=>a.top-b.top)){
                if(b.top<innerHeight && b.bottom>0)shown=true;
                if(b.top+1<edges.get(b.x)){if(i%20<3)transient++;else overlap++;}
                edges.set(b.x,b.bottom);
                if(!i)columns.add(b.x);
            }
            if(!shown)blanks++;
            if(x && !cells.every(row=>row.hasAttribute('data-ffx-cell')))missing++;
        }
        frames.sort((a,b)=>a-b);
        return {count:cells.length,columns:columns.size,ordered:sorted(before),resized:sorted(after),
            before,after,drift,blanks,overlap,missing,transient,distance,p95:frames[94],max:frames.at(-1),gaps:frames.filter(v=>v>100).length};
    };
})();
