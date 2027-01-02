"""Real clicks, virtual row hit testing, post history and fullscreen in disposable Zen."""
from sites import *

pages['columns']=pages['columns'].replace('length:16','length:36').replace(
    'height:500px;overflow:auto','height:auto;overflow:visible')+(
    '<style>li>[role=article]{min-height:330px}li:nth-child(4n)>[role=article]{min-height:475px}</style>')

def press(expr):
    el=js("return "+expr)
    rpc("WebDriver:ElementClick",id=next(iter(el.values())))

with fixtures() as (target,base), session(target):
    size(2220,1100)
    go(url+'options.html')
    wait("document.querySelector('textarea')")
    view('Layout');field('#site','x');click('.check input');field('main select','3');click('#save')
    wait("!document.querySelector('#save').inert")
    go(base+'columns')
    wait("document.querySelectorAll('[data-ffx-cell]').length===36")
    js("""
    window.list=document.querySelector('ul');
    list.querySelector('[data-key=recommend]').remove();

    for(const r of list.children){
        const i=Number(r.dataset.index);
        r.dataset.key='tweet-'+(1900000000000000000n+BigInt(i));
    }
    list.style.minHeight='15000px';rebase(2200);scrollTo(0,2690);
    window.box=n=>n.getBoundingClientRect();
    window.rows=()=>[...list.querySelectorAll('li[data-ffx-cell]')].map(n=>n.firstElementChild);
    window.hit=n=>{
        const b=box(n);
        return document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
    };
    window.host=list.parentElement;
    window.link=n=>n.querySelector('a[href*="/status/"]');
    history.scrollRestoration="manual";
    host.onclick=e=>{
        const a=e.target.closest('a[href*="/status/"]');
        if(!a)return;
        e.preventDefault();history.pushState({},'',a.getAttribute('href'));list.remove();scrollTo(0,0);
    };
    addEventListener('popstate',()=>setTimeout(()=>{
        list.replaceChildren(...[...list.children].map(r=>r.cloneNode(true)));
        host.append(list);for(const r of list.children)watchRow(r);
        if(window.partial){
            const missing=[...list.children].slice(0,15);
            missing.forEach(n=>n.remove());rebase(5600);scrollTo(0,5800);
            const recover=()=>{
                if(Math.abs(scrollY-startY)>2)return;
                removeEventListener('scroll',recover);
                list.prepend(...missing);rebase(2380);
                setTimeout(()=>scrollTo(0,2310),310);
            };
            addEventListener('scroll',recover);
            return;
        }
        if(window.changed)document.querySelector('nav').innerHTML='<a data-testid="AppTabBar_Profile_Link" href="/new">Account</a>';
        rebase(2380);scrollTo(0,2200);
        setTimeout(()=>scrollTo(0,2450),310);
    },window.partial?4300:120));
    window.audit=()=>{
        let blocked=0;
        for(const n of rows()){
            const b=box(n);
            for(let y=Math.max(85,b.top+5);y<Math.min(b.bottom-5,innerHeight);y+=15){
                const target=document.elementFromPoint(b.left+b.width/2,y);
                if(target?.matches('li[data-ffx-cell]') && target!==n.parentElement)blocked++;
            }
        }
        return blocked;
    };
    """)
    time.sleep(.6)
    blocked=js('return audit()')
    print("Occluded card samples",blocked)
    drifts=[]
    for lane in (2,1,0):
        js("""window.selected=rows().find(n=>+n.parentElement.dataset.ffxCell===arguments[0] &&
            box(link(n)).top>85 && box(n).top<innerHeight-280 && hit(link(n))===link(n));
            if(selected){window.href=selected.dataset.href;window.start=[box(selected).x,box(selected).y]}""",lane)
        assert js('return !!selected'),lane
        press("link(selected)")
        wait("location.pathname===href && !list.hasAttribute('data-ffx-grid')")
        rpc("WebDriver:Back")
        wait("rows().length===36")
        time.sleep(.85)
        drift=js("""window.current=rows().find(n=>n.dataset.href===href);
            return [box(current).x-start[0],box(current).y-start[1]]""")
        print('Back',lane,drift)
        drifts.extend(map(abs,drift))
        js("scrollTo(0,2690)")
        time.sleep(.15)
    js("""
    window.startPlayer=n=>{
        window.player=document.createElement('div');
        player.style.cssText='height:150px;width:230px;position:absolute;top:100px;left:20px';
        player.innerHTML='<video muted style="width:100%;height:100%"></video><button style="position:absolute;top:35px;left:85px">Play</button><button style="position:absolute;top:80px;left:85px">Full</button>';
        n.append(player);window.v=player.firstChild;
        const canvas=document.createElement('canvas');canvas.width=230;canvas.height=150;
        const pen=canvas.getContext('2d');
        window.timer=setInterval(()=>pen.fillRect(0,0,100,100),50);
        v.srcObject=canvas.captureStream(15);v.muted=true;
        player.children[1].onclick=()=>v.paused?v.play():v.pause();
        player.lastChild.onclick=()=>player.requestFullscreen();
    };
    """)
    for lane in (0,1,2):
        js("""startPlayer(rows().find(n=>+n.parentElement.dataset.ffxCell===arguments[0] &&
            box(n).top>85 && box(n).top<innerHeight-280))""",lane)
        press("player.children[1]")
        wait("v.readyState>=2 && !v.paused")
        press("player.children[1]")
        wait("v.paused")
        print('Play/pause',lane)
        if lane!=2:js("clearInterval(timer);player.remove()")
    for scenario in ('normal','resize','slow','interrupt'):
        transient=scenario!='normal'
        js("""
            window.drops=0;
            rebase(2380);scrollTo(0,2690);
        """)
        time.sleep(.4)
        js("""
            window.initialWidth=box(player.parentElement).width;window.beforeFull=[box(player.parentElement).x,box(player.parentElement).y];
            window.gridWatcher=new MutationObserver(ms=>window.drops+=ms.filter(m=>m.oldValue!==null).length);
            gridWatcher.observe(list,{attributes:true,attributeOldValue:true,attributeFilter:['data-ffx-grid']});
            document.onfullscreenchange=()=>{
                const n=player.parentElement;
                n.style.minWidth=document.fullscreenElement?'3000px':'';
                document.body.append(document.createElement('span'));
            }""")
        press("player.lastChild")
        wait("document.fullscreenElement===player")
        time.sleep(.65 if transient else 4.5)
        js("""window.transient=arguments[0];document.exitFullscreen().then(()=>{
            if(transient)list.style.setProperty('max-width','85%','important');
        })""",transient)
        wait("!document.fullscreenElement")
        if transient:
            wait("box(player.parentElement).width<initialWidth")
            js("window.narrowWidth=box(player.parentElement).width;scrollTo(0,3150)")
            time.sleep(4 if scenario in ("slow","interrupt") else .35)
            assert js("return Math.abs(scrollY-3150)<2"), "Restored while still narrow"
            if scenario=='interrupt':
                rpc('WebDriver:PerformActions',actions=[dict(type='key',id='kbd',actions=[
                    dict(type='keyDown',value='\ue010'),dict(type='keyUp',value='\ue010')])])
                time.sleep(.45)
                js("list.style.removeProperty('max-width')")
                wait("box(player.parentElement).width===initialWidth")
                time.sleep(.55)
                print('Interrupted while narrow',js('return scrollY'))
                assert js("return scrollY>4200 && drops===0")
                js("gridWatcher.disconnect()")
                continue
            js("list.style.removeProperty('max-width')")
            wait("box(player.parentElement).width===initialWidth")
            print('Card widths',js("return [initialWidth,narrowWidth,box(player.parentElement).width]"))
        # A pop-out can trigger another update after fullscreen exits.
        js("setTimeout(()=>{rebase(2730);scrollTo(0,3790)},280)")
        time.sleep(1.2)
        print("Fullscreen drops, restored cards",js("return [drops,rows().length]"))
        assert js("return drops===0 && rows().length===36")
        drift=js("return [box(player.parentElement).x-beforeFull[0],box(player.parentElement).y-beforeFull[1]]")
        print("Fullscreen exit drift",drift)
        assert max(map(abs,drift))<=2
        rpc('WebDriver:PerformActions',actions=[dict(type='key',id='kbd',actions=[
            dict(type='keyDown',value='\ue010'),dict(type='keyUp',value='\ue010')])])
        time.sleep(.45)
        assert js("return scrollY>4200")
        js("gridWatcher.disconnect()")
    js("rebase(2380);scrollTo(0,2690)")
    time.sleep(.35)
    assert max(drifts)<=2 and not blocked, (drifts,blocked)

    for mode in ('partial','interrupt','changed'):
        js('''window[arguments[0]]=true;
            window.selected=rows().find(n=>box(link(n)).top>100 && box(n).top<innerHeight-200);
            window.href=selected.dataset.href;window.start=box(selected).top;window.startY=scrollY''',mode)
        press('link(selected)')
        wait("location.pathname===href && !list.hasAttribute('data-ffx-grid')")
        rpc('WebDriver:Back')
        time.sleep(.6)
        print(mode,js('return [rows().length,scrollY,startY,href]'))
        wait('rows().length===36')
        time.sleep(.75)
        if mode=='partial':
            assert js("return Math.abs(box(rows().find(n=>n.dataset.href===href)).top-start)<=2")
        elif mode=='interrupt':
            rpc('WebDriver:PerformActions',actions=[dict(type='key',id='kbd',actions=[
                dict(type='keyDown',value='\ue010'),dict(type='keyUp',value='\ue010')])])
            time.sleep(.55)
            assert js("return scrollY>3000")
        else:
            assert js("return scrollY===2450")
        print(mode,'passed',js("return scrollY"))
        js('window[arguments[0]]=false;scrollTo(0,2690)',mode)
        time.sleep(.3)
