"""Count X geometry reads in a disposable copy. No hooks in the shipped package."""
from sites import *

pages['columns']=pages['columns'].replace('length:16','length:48').replace(
    'height:500px;overflow:auto','height:auto;overflow:visible')+(
    '<style>li>[role=article]{min-height:330px}</style>')
with fixtures() as (fixture,base):
    target=fixture.with_name('counts.xpi')
    with zipfile.ZipFile(fixture) as source,zipfile.ZipFile(target,'w') as out:
        for name in source.namelist():
            data=source.read(name)
            if name=='content.js':
                marker=b'const box=item.article.getBoundingClientRect();'
                start=b'const listBox=scope.list.getBoundingClientRect(),listTop=listBox.top;'
                assert data.count(marker)==data.count(start)==1
                data=data.replace(start,b'window.dispatchEvent(new Event("grid-start"));'+start)
                data=data.replace(marker,b'window.dispatchEvent(new Event("grid-read"));'+marker)
            out.writestr(name,data)
    with session(target):
        size(2220,1100)
        go(url+'options.html')
        view('Layout');field('#site','x');click('.check input');field('main select','3');click('#save')
        wait("!document.querySelector('#save').inert")
        go(base+'columns')
        wait("document.querySelectorAll('[data-ffx-cell]').length===48")
        time.sleep(.6)
        result=js("""const done=arguments[0], list=document.querySelector('ul'),
          posts=[...list.querySelectorAll('li[data-ffx-cell]')].map(r=>r.firstElementChild),
          sep=list.querySelector('[data-key=recommend]');
          let reads=0,blank=0,drift=0;
          const batches=[];
          window.addEventListener('grid-start',()=>batches.push(0));
          window.addEventListener('grid-read',()=>{ reads++;batches[batches.length-1]++ });
          const next=()=>new Promise(r=>requestAnimationFrame(r));
          const coord=()=>posts.map(p=>p.getBoundingClientRect().top+scrollY);
          const initial=coord();
          (async()=>{
            for(let i=0;i<60;i++){
              scrollBy(0,48);await next();
              if(!posts.some(p=>{const b=p.getBoundingClientRect();return b.bottom>0 && b.top<innerHeight}))blank++;
              drift=Math.max(drift,...coord().map((v,j)=>Math.abs(v-initial[j])));
            }
            await next();await next();
            const scroll={reads,blank,drift,y:scrollY,end:sep.getBoundingClientRect().bottom};
            scrollTo(0,0);for(let i=0;i<5;i++)await next();
            reads=0;batches.length=0;
            posts[12].style.minHeight='745px';
            for(let i=0;i<8;i++)await next();
            const after=coord(),resizeReads=reads,resizeBatches=batches.slice();
            const bottom=new Map();let overlap=0;
            for(const post of posts){
              const b=post.getBoundingClientRect();
              if((bottom.get(b.left)??0)>b.top+1)overlap++;
              bottom.set(b.left,b.bottom);
            }
            window.dispatchEvent(new Event('resize'));
            for(let i=0;i<8;i++)await next();
            done({scroll,overlap,resizeReads,resizeBatches,columns:bottom.size,
              delta:Math.max(...coord().map((v,j)=>Math.abs(v-after[j]))),
              moved:after.some((v,j)=>Math.abs(v-initial[j])>100)});
          })()""",asyn=True)
        print(result,flush=True)
        a=result['scroll']
        assert a['y']==2880 and a['end']<0 and a['blank']==0 and a['drift']<=1
        assert a['reads']==0
        # Native transform notifications after the media resize still require full reads.
        assert result['resizeBatches'][0]==1
        assert not result['overlap'] and result['columns']==3 and result['moved'] and result['delta']<=1
