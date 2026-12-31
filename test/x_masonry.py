"""Test X masonry in isolated Zen. Use --rows PATH_TO_XPI for a legacy comparison."""
import sites
from sites import *
baseline='--rows' in sys.argv
if baseline:sites.xpi=Path(sys.argv[sys.argv.index('--rows')+1]).resolve()
pages['columns']+='<style>'+''.join('li[data-index="'+str(i+1)+'"] > [role=article]{min-height:'+str(h)+'px}' for i,h in enumerate([720,175,325,215,500,192,415,185,170,355,690,175,245,175,405,200]))+'</style>'
with fixtures() as (target,base),session(target):
    size(2245,1315)
    go(url+'options.html')
    wait("document.querySelector('textarea')")
    view('Layout');field('#site','x');click('.check input');field('main select','3');click('#save')
    wait("!document.querySelector('#save').inert")
    first=rpc('WebDriver:GetWindowHandle')['value']
    tab=open_fixture(base+'columns')
    home=next(h for h in rpc('WebDriver:GetWindowHandles') if h!=first)
    rpc('WebDriver:SwitchToWindow',handle=home)
    wait('document.querySelectorAll("[data-ffx-cell]").length===16')
    js("""window.list=document.querySelector('ul');window.view=list.parentElement;
        window.cards=()=>[...list.querySelectorAll('li[data-ffx-cell]')];
        window.geom=()=>Object.fromEntries(cards().map(r=>{
            const b=r.firstElementChild.getBoundingClientRect();
            return [r.dataset.key,[b.x,b.y+view.scrollTop+scrollY,b.width,b.height]]
        }));
        window.measure=()=>{
            const boxes=Object.values(geom()),lane=new Map();
            let overlap=0,gap=0;
            for(const [x,y,w,h] of boxes){
                if(lane.has(x)){
                    const d=y-lane.get(x);
                    if(d< -1)overlap++;
                    gap+=Math.max(0,d-13);
                }
                lane.set(x,y+h);
            }
            return {posts:boxes.length,columns:lane.size,overlap,extraGap:Math.round(gap),
                height:Math.round(Math.max(...lane.values())-boxes[0][1])};
        };
        window.barrier=list.querySelector('[data-key=recommend]');
        view.style.height='1000px';""")
    time.sleep(.7)
    assert js('return cards().slice(0,8).every(r=>r.firstElementChild.getBoundingClientRect().bottom<=barrier.getBoundingClientRect().top+1) && cards().slice(8).every(r=>r.firstElementChild.getBoundingClientRect().top>=barrier.getBoundingClientRect().bottom-1)')
    js('barrier.hidden=true;rebase(0)')
    time.sleep(.5)
    data=js('return measure()')
    print('Geometry',data,flush=True)
    assert data['posts']==16 and data['columns']==3 and not data['overlap']
    if not baseline:assert data['extraGap']==0
    shot('masonry-' + ('baseline' if baseline else 'trial'))
    if not baseline:
        # X caps portrait media inside the post body, beside the avatar.
        js("""window.mediaTest=document.createElement('div');
            mediaTest.style.cssText='display:flex;flex-direction:column;margin-left:48px';
            const frame=(type,w)=>'<div style="aspect-ratio:0.5625;max-width:'+w+';width:100%;position:relative">'+
                '<div style="aspect-ratio:0.5625"><div><'+type+' style="width:100%;display:block"></'+type+'>'+
                '<button>Play</button></div></div></div>';
            mediaTest.innerHTML='<div style="display:flex;flex-direction:column">'+frame('video','185px')+'</div><div>'+frame('video','100%')+
                '</div><div>'+frame('img','125px')+'</div><div style="display:flex">'+frame('video','110px').repeat(2)+'</div>';
            cards()[1].firstElementChild.append(mediaTest);
            window.insets=()=>[...mediaTest.children].map(p=>{
                const a=p.getBoundingClientRect(),b=p.firstElementChild.getBoundingClientRect();
                return [b.left-a.left,a.right-b.right,b.width];
            })""")
        time.sleep(.45)
        portrait,wide,photo,pair=js("return insets()")
        print('Media left/right insets and width',portrait,wide,photo,pair,flush=True)
        assert portrait[0]>10 and abs(portrait[0]-portrait[1])<1 and portrait[2]==185
        assert wide[:2]==[0,0] and photo[0]==pair[0]==0
        assert js('return !measure().overlap')
        js("mediaTest.remove()")
        time.sleep(.35)
    js("""rebase(2100);view.scrollTop=2300;window.baseBoxes=geom();window.moves=[];
        window.step=(d,reuse)=>{slidePrefix(d,reuse);};""")
    time.sleep(.35)
    js('baseBoxes=geom()')
    for reuse in [False,True]:
        for down in [True]*5+[False]*5:
            js("step(arguments[0],arguments[1])",down,reuse)
            time.sleep(.14)
            d=js("""const b=geom();return [Math.max(...Object.entries(b).map(([k,v])=>Math.abs(v[1]-baseBoxes[k][1]))),
                Object.entries(b).filter(([k,v])=>Math.abs(v[0]-baseBoxes[k][0])>2).length,measure().overlap]""")
            js('moves.push(arguments[0])',d)
    print('Maximum remount drift, swaps, overlap',js('return [0,1,2].map(i=>Math.max(...moves.map(d=>d[i])))'),flush=True)
    assert js('return moves.every(([dy,dx,o])=>dy<=2 && !dx && !o)')
    # A returning preview can be shorter than its first rendering. Reserve
    # its prior size briefly, then release it even without another mutation.
    js("""window.neighbor=cards().find((row,i)=>i && row.dataset.ffxCell===cards()[0].dataset.ffxCell);
        window.spacing=()=>neighbor.firstElementChild.getBoundingClientRect().top-
            list.firstElementChild.firstElementChild.getBoundingClientRect().top;
        window.nextTop=spacing();
        step(true,false)""")
    time.sleep(.25)
    js("""step(false,false);list.firstElementChild.firstElementChild.style.minHeight='170px'""")
    wait('cards().length===16 && cards()[0].firstElementChild.offsetHeight<200')
    time.sleep(.35)
    assert js('return Math.abs(spacing()-nextTop)<2')
    wait('spacing()<nextTop-200')
    js("cards()[0].firstElementChild.style.minHeight=''")
    wait('Math.abs(spacing()-nextTop)<2')
    print('Returning preview reservation expired and recovered',flush=True)
    if not baseline:
        # Two separate commits can briefly leave the SAME virtual list empty.
        # Start partway down, where each column has a different running top.
        js("for(let i=0;i<4;i++)step(true,false)")
        time.sleep(.3)
        js("""window.retained=geom();window.savedNodes=[...list.children];
            window.rotated=savedNodes.map(n=>{
                const clone=n.cloneNode(true);
                clone.removeAttribute('data-ffx-cell');
                clone.style.removeProperty('--ffx-top');clone.style.removeProperty('--ffx-height');
                return clone;
            });list.replaceChildren()""")
        time.sleep(.2)
        kept=js('return list.hasAttribute("data-ffx-grid")')
        js("list.append(...rotated)")
        wait('cards().length===12')
        time.sleep(.25)
        drift=js("""const b=geom();return Math.max(...Object.keys(b).map(k=>
            Math.max(Math.abs(b[k][0]-retained[k][0]),Math.abs(b[k][1]-retained[k][1]))))""")
        print('Same-list replacement kept columns and maximum drift',kept,drift,flush=True)
        assert kept and drift<=2
        js("list.replaceChildren(...savedNodes);for(let i=0;i<4;i++)step(false,true)")
        time.sleep(.45)
    js("""view.scrollTop=0;rebase(0);window.original=cards();
        window.filter=on=>{for(const i of [1,4,9,12]){
          const a=original[i].firstElementChild;
          if(on){a.dataset.ffX='collapsed';a.setAttribute('inert','ff-x')}
          else{delete a.dataset.ffX;a.removeAttribute('inert')}
        }};filter(true)""")
    time.sleep(.55)
    data=js('return measure()')
    print('Filtered',data,flush=True)
    assert data['posts']==12 and data['columns']==3 and not data['overlap']
    if not baseline:assert data['extraGap']==0
    js("""filter(false);document.querySelector('input').focus();
        original[3].firstElementChild.style.minHeight='795px'""")
    time.sleep(.45)
    assert js("return measure().posts===16 && !measure().overlap && document.activeElement===document.querySelector('input')")
    js("""document.activeElement.blur();view.style.height='auto';view.style.overflow='visible';
        window.probe={rows:cards(),list}""")

    # X reserves a large scroll range beyond the handful of cards
    # actually mounted. Never cancel inputs to keep posts in view.
    js("""probe.list.style.minHeight='12000px';rebase(2200);window.scrollTo(0,2200);
        probe.keys=[];probe.wheels=[];
        window.addEventListener('keydown',e=>{
            if(e.key.startsWith('Page'))probe.keys.push(e.defaultPrevented);
        });
        window.addEventListener('wheel',e=>probe.wheels.push(e.defaultPrevented));""")
    time.sleep(.4)
    # The first post in this native window is tall. Removing it must
    # not reserve its entire height at the head of one column.
    js("""const a=original[0].firstElementChild;
        a.dataset.ffX='collapsed';a.setAttribute('inert','ff-x')""")
    time.sleep(.45)
    lead=js("""const starts=new Map();
        for (const [x,y] of Object.values(geom())) if(!starts.has(x))starts.set(x,y);
        return Math.max(...starts.values())-Math.min(...starts.values())""")
    print('Top spread after filtering first card',lead,flush=True)
    assert lead<3
    js("""const a=original[0].firstElementChild;
        delete a.dataset.ffX;a.removeAttribute('inert');rebase(3120);window.scrollTo(0,7400)""")
    time.sleep(.4)
    js("""requestAnimationFrame(()=>{
        const first=list.firstElementChild,old=first.style.transform;
        rebase(7200);
        const fixed=first.style.transform;
        first.style.transform=old;
        queueMicrotask(()=>{
            window.recovered=cards().some(r=>{
                const b=r.firstElementChild.getBoundingClientRect();
                return b.bottom>0 && b.top<innerHeight;
            });
            first.style.transform=fixed;
        });
    })""")
    wait('window.recovered!==undefined')
    print('Visible before stale leader settled',js('return recovered'),flush=True)
    assert js('return recovered')
    if not baseline:
        # A whole prefix can be stale at once. Even the first pair then
        # looks consistent. The native cards farther down already moved.
        js("""rebase(3120);window.scrollTo(0,7400)""")
        time.sleep(.4)
        js("""requestAnimationFrame(()=>{
            const prefix=cards().slice(0,4),prior=prefix.map(r=>r.style.transform);
            rebase(6660);
            const fixed=prefix.map(r=>r.style.transform);
            prefix.forEach((r,i)=>r.style.transform=prior[i]);
            queueMicrotask(()=>{
                const viewable=node=>{const b=node.getBoundingClientRect();return b.bottom>0&&b.top<innerHeight};
                window.batch=[cards().some(viewable),cards().some(r=>viewable(r.firstElementChild)),measure().overlap,scrollY];
                prefix.forEach((r,i)=>r.style.transform=fixed[i]);
            });
        })""")
        wait("window.batch!==undefined")
        batch=js("return window.batch")
        print('Delayed prefix native/painted, overlaps, y',batch,flush=True)
        assert batch==[True,True,0,7400],batch
    js('rebase(2200);window.scrollTo(0,2200)')
    time.sleep(.4)
    if not baseline:
        # Media above the viewport changes height twice while reading.
        js("window.scrollTo(0,3400)")
        time.sleep(.35)
        js("""window.readY=scrollY;window.visibleBefore=Object.entries(geom()).filter(
            ([k,[x,y,w,h]])=>y+h>scrollY && y<scrollY+innerHeight);
            window.media=cards()[0].firstElementChild""")
        assert js("return media.getBoundingClientRect().bottom < -180 && visibleBefore.length>2")
        for height in ['900px','']:
            js("media.style.minHeight=arguments[0]",height)
            time.sleep(.4)
            delta=js("""const b=geom();return [Math.max(...visibleBefore.map(([k,v])=>
                Math.abs(b[k][1]-v[1]))),scrollY-readY,measure().overlap,measure().extraGap]""")
            print('Offscreen resize, shift, scroll delta, overlap, gap',height,delta,flush=True)
            assert max(map(abs,delta))<=2
        js("""insertFresh(603);list.firstElementChild.firstElementChild.style.minHeight='600px';
            media.style.minHeight='900px'""")
        time.sleep(.4)
        delta=js("""const b=geom();return [Math.max(...visibleBefore.map(([k,v])=>
            Math.abs(b[k][1]-v[1]))),scrollY-readY,measure().overlap,measure().extraGap]""")
        print('Combined resize and prepend',delta,flush=True)
        assert max(map(abs,delta))<=2
        js("removeFresh();media.style.minHeight=''")
        time.sleep(.35)
        # A new card at the top of a truncated window must not push a
        # single column down while the other two stay put.
        js("window.scrollTo(0,2980)")
        time.sleep(.3)
        js("""window.reading=geom();window.readY=scrollY;
            insertFresh(600);insertFresh(601)""")
        time.sleep(.3)
        delta=js("""const b=geom();return [Math.max(...Object.keys(reading).map(k=>
            Math.abs(b[k][1]-reading[k][1]))),scrollY-readY,measure().overlap]""")
        print('Cold prepend max shift, scroll delta, overlap',delta,flush=True)
        assert max(map(abs,delta))<=2
        js('removeFresh();removeFresh();window.scrollTo(0,2540)')
        time.sleep(.35)
        js("""window.reading=geom();window.readY=scrollY;
            insertFresh(602);list.firstElementChild.firstElementChild.style.minHeight='600px'""")
        time.sleep(.35)
        delta=js("""const b=geom();return [Math.max(...Object.keys(reading).map(k=>
            Math.abs(b[k][1]-reading[k][1]))),scrollY-readY,measure().overlap]""")
        print('Tall prepend near visible edge',delta,flush=True)
        assert max(map(abs,delta))<=2
        js('removeFresh();window.scrollTo(0,2200)')
        time.sleep(.35)
    if not baseline:
        # Replace a prefix node every frame, reversing before the feed settles.
        js("""baseBoxes=geom();window.burst={frames:0,compared:0,drift:0};
            requestAnimationFrame(function tick(){
                for(const [key,[x,y]] of Object.entries(geom())){
                    const [left,top]=baseBoxes[key];
                    burst.drift=Math.max(burst.drift,Math.abs(x-left),Math.abs(y-top));
                    burst.compared++;
                }
                if(burst.frames===120){burst.done=true;return}
                const down=burst.frames++%12<6;
                window.scrollBy(0,down?35:-35);
                slidePrefix(down);
                requestAnimationFrame(tick);
            })""")
        wait('burst.done')
        burst=js('return burst')
        print('Rapid remounts and reversals',burst,flush=True)
        assert burst['compared']>1000 and burst['drift']<=2,burst
        # slidePrefix creates fresh elements on the way back. Track the
        # currently mounted posts for the edge and teardown checks.
        wait('cards().length===16')
        js('probe.rows=cards()')
    def pages(keys):
        rpc('WebDriver:PerformActions',actions=[dict(type='key',id='kbd',actions=[
            dict(type=kind,value=key) for key in keys for kind in ['keyDown','keyUp']])])
    pages('\ue00f'*5)
    time.sleep(.4)
    evidence=js("""return [probe.keys,scrollY,probe.rows.at(-1).firstElementChild.getBoundingClientRect().bottom]""")
    print('Repeated Page Down at mounted edge',evidence,flush=True)
    assert len(evidence[0])==5 and not any(evidence[0]) and evidence[1]>2200,evidence
    pages('\ue00e')
    assert js("return probe.keys.at(-1)===false")
    js('window.scrollTo(0,2200)')
    time.sleep(.6)
    def wheels(delta):
        rpc('WebDriver:PerformActions',actions=[dict(type='wheel',id='mouse',actions=[
            dict(type='scroll',x=900,y=600,deltaX=0,deltaY=d,duration=0) for d in delta])])
    wheels([400]*8+[-250])
    time.sleep(.4)
    wheel=js('return [probe.wheels,scrollY,probe.rows.at(-1).firstElementChild.getBoundingClientRect().bottom]')
    print('Wheel burst and immediate reversal at mounted edge',wheel,flush=True)
    assert len(wheel[0])>=2 and not any(wheel[0]),wheel
    # A short footer beyond the last post is a real document end.
    js("""probe.list.style.minHeight='';probe.list.style.marginBottom='90px';
        rebase(2200);probe.wheels=[]""")
    time.sleep(.3)
    js("window.scrollTo(0,document.documentElement.scrollHeight-innerHeight-120)")
    wait("Math.abs(document.documentElement.scrollHeight-innerHeight-scrollY-120)<=2")
    time.sleep(.4)
    wheels([60,60])
    wait("probe.wheels.length>=2")
    time.sleep(.6)
    end=js("return [probe.wheels,document.documentElement.scrollHeight-innerHeight-scrollY]")
    print('Wheel steps near true bottom and remaining distance',end,flush=True)
    assert len(end[0])==2 and not any(end[0]) and abs(end[1])<=2,end
    js("""probe.list.style.marginBottom='';probe.input=document.querySelector('input');probe.input.focus();probe.keys=[]""")
    pages('\ue00f'*3)
    assert js("return probe.keys.length===3 && !probe.keys.some(Boolean)")
    js("probe.input.blur()")
    size(750,880)
    wait("!list.hasAttribute('data-ffx-grid') && !document.querySelector('[data-ffx-dock]')")
    assert js("""return probe.rows.every(r=>!r.hasAttribute('data-ffx-cell') && !r.style.getPropertyValue('--ffx-top') &&
        !r.style.getPropertyValue('--ffx-height') && r.style.transform && r.parentElement===list)""")
    size(2245,1315)
    wait('cards().length===16')
    assert js('return measure().columns===3 && !measure().overlap')
    print('Search focus, late growth, unrestricted input, teardown and recovery passed',flush=True)
errors=[s[-220:] for s in Path('dist/x_masonry-zen-run.log').read_text(errors='replace').splitlines()
        if 'JavaScript error:' in s and 'moz-extension://' in s and 'content.js' in s]
assert not errors,errors[:2]
