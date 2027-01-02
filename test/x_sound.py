"""Check the X inline video speaker on a synthetic Home timeline in disposable Zen."""
from sites import *

pages['columns']=pages['columns'].replace('length:16','length:36').replace(
    'height:500px;overflow:auto','height:auto;overflow:visible')+(
    '<style>li>[role=article]{min-height:330px}li[data-index="4"]>[role=article]{min-height:157px}</style>')
with fixtures() as (target,base), session(target):
    size(2220,1100)
    go(url+'options.html')
    wait("document.querySelector('textarea')")
    field('[aria-label=Block]','blocked test phrase')
    view('Layout');field('#site','x');click('.check input');field('main select','3');click('#save')
    wait("!document.querySelector('#save').inert")
    go(base+'columns')
    wait("document.querySelectorAll('[data-ffx-cell]').length===36")
    js("""window.list=document.querySelector('ul');
        for(const row of list.querySelectorAll('li[data-key^=tweet]')){
            const article=row.firstElementChild,link=article.querySelector('a[href*="/status/"]');
            const id=String(1900000000000000000n-BigInt(row.dataset.index));
            row.dataset.key='tweet-'+id;
            article.dataset.href='/Writer/status/'+id;
            link.setAttribute('href',article.dataset.href);
        }
        window.blocked=list.lastElementChild.firstElementChild;
        blocked.querySelector('[lang]').textContent='blocked test phrase';
        window.collapsed=()=>blocked.dataset.ffX==='collapsed' && blocked.getAttribute('inert')==='ff-x';""")
    wait("collapsed() && document.querySelectorAll('[data-ffx-cell]').length===35")
    js("""
        list.querySelector('[data-key=recommend]').remove();
        list.style.minHeight='15000px';rebase(2200);scrollTo(0,2690);
        window.box=n=>n.getBoundingClientRect();
        window.rows=()=>[...list.querySelectorAll('li[data-ffx-cell]')].map(n=>n.firstElementChild);
        window.snap=()=>rows().map(n=>[n,box(n).x,box(n).y]);
        window.drops=0;
        new MutationObserver(ms=>window.drops+=ms.filter(m=>m.oldValue!==null).length)
            .observe(list,{attributes:true,attributeOldValue:true,attributeFilter:['data-ffx-grid']});
        window.victim=rows().filter(n=>box(n).height>300 && box(n).top>0 && box(n).bottom<innerHeight)[0];
        window.player=document.createElement("div");
        player.style.cssText="position:relative;height:137px;width:245px";
        player.innerHTML='<video muted playsinline style="width:100%;height:100%"></video><button id="sound" aria-label="Unmute" style="position:absolute;bottom:6px;right:6px">Unmute</button>';
        victim.querySelector('article').append(player);
        window.v=player.firstChild;window.speaker=player.lastChild;
        const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
        const pen=canvas.getContext('2d');let tick=0;
        setInterval(()=>{pen.fillStyle='rgb('+((tick++)%255)+',20,90)';pen.fillRect(0,0,320,180)},65);
        v.srcObject=canvas.captureStream(15);v.muted=true;v.play();
        window.panel=document.createElement('div');
        panel.style.cssText='position:fixed;z-index:99999;top:35px;left:780px;background:white;height:64px;width:120px';
        window.vol=0;v.addEventListener("volumechange",()=>window.vol++);
        window.openVolume=()=>{
            panel.setAttribute('role','dialog');
            panel.innerHTML=window.sliderHTML;
            player.append(panel);
            // Force a timeline check even if nested player mutations are skipped.
            document.body.append(document.createElement('span'));
        };
        window.measure=()=>{
            const visible=before.map(([n])=>box(n)).filter(b=>b.height>0 && b.bottom>0 && b.top<innerHeight);
            const lanes=new Set(visible.map(b=>Math.round(b.x))).size;
            const shift=Math.max(...before.map(([n,x,y])=>Math.max(Math.abs(box(n).x-x),Math.abs(box(n).y-y))));
            return [lanes,scrollY,collapsed(),Math.round(shift),panel.isConnected];
        };
        speaker.onclick=()=>{
            v.muted=!v.muted;
            speaker.textContent=v.muted?"Unmute":"Mute";
            speaker.setAttribute('aria-label',speaker.textContent);
            openVolume();
        };
        window.sample=()=>{
            window.frames.push(measure());
            if(window.recording)requestAnimationFrame(sample);
        };""")
    wait("v.readyState>=2 && !v.paused && rows().length===35")
    time.sleep(.6)
    for slider in ['<input type="range" aria-label="Volume">','<div role="slider" tabindex="0" aria-label="Volume" aria-valuenow="50">Volume</div>']:
        for muted in (False,True):
            js("""window.sliderHTML=arguments[0];window.before=snap();window.frames=[];
                window.startVol=vol;window.startDrop=drops;window.recording=true;sample()""",slider)
            el=js("return speaker")
            rpc("WebDriver:ElementClick",id=next(iter(el.values())))
            time.sleep(.5)
            js("panel.remove();document.body.append(document.createElement('span'))")
            time.sleep(.35)
            frames,sound,events,removed=js("window.recording=false;return [frames,v.muted,vol-startVol,drops-startDrop]")
            peak=max(f[3] for f in frames)
            print(slider.split()[0],"mute" if muted else "unmute","frames",len(frames),"removed",removed,
                  "peak drift",peak,"lanes",sorted(set(f[0] for f in frames)),flush=True)
            assert sound==muted and events==1 and not removed and peak<=2
            assert any(f[4] for f in frames) and not frames[-1][4]
            assert all(f[:3]==[3,2690,True] for f in frames)
    # A slider must not freeze the reader or exempt unrelated overlays.
    js("openVolume();blocked.querySelector('[lang]').textContent='safe now'")
    wait("!collapsed() && rows().length===36")
    js("blocked.querySelector('[lang]').textContent='blocked test phrase'")
    wait("collapsed() && rows().length===35")
    for extra in ["document.body.append(panel)", "panel.append(document.createElement('textarea'))",
                  "panel.setAttribute('aria-modal','true')","panel.setAttribute('role','alertdialog')",
                  "panel.append(document.createElement('button'))", "panel.append(document.createElement('video'))",
                  "rows().find(n=>n!==victim).append(panel)",
                  "document.body.append(panel.cloneNode(true))",
                  "list.setAttribute('aria-busy','true')", "history.pushState(null,'','/comments/1')"]:
        js("openVolume();"+extra)
        wait("!list.hasAttribute('data-ffx-grid')")
        js("""panel.remove();panel.removeAttribute('aria-modal');
            document.querySelector('body > [role=dialog]')?.remove();
            list.removeAttribute('aria-busy');history.replaceState(null,'','/columns');
            document.body.append(document.createElement('span'))""")
        wait("rows().length===35 && collapsed()")
    print("Volume controls, filtering, modal boundaries and recovery passed")
