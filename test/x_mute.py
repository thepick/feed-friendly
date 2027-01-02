"""Exercise X post actions in a local fixture only. No account or network actions."""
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
        new MutationObserver(ms=>drops+=ms.filter(m=>m.oldValue!==null).length)
            .observe(list,{attributes:true,attributeOldValue:true,attributeFilter:['data-ffx-grid']});
        window.delta=()=>{const kept=before.filter(([n,x,y])=>n.isConnected && y<innerHeight &&
            y+box(n).height>0 && (n===victim || x!==lane || y<victimY));
            return [drops,scrollY,rows().length,kept.length,Math.round(Math.max(0,...kept.map(([n,x,y])=>
                Math.max(Math.abs(box(n).x-x),Math.abs(box(n).y-y)))))];};
        window.action=()=>{
            window.victim=rows().filter(n=>box(n).top>0 && box(n).bottom<innerHeight)
              .sort((a,b)=>box(a).top-box(b).top)[0];
            window.more=victim.querySelector('button');more.textContent='More';more.id='more';
            more.setAttribute('aria-haspopup','menu');
            more.onclick=()=>{
                window.menu=document.createElement('div');menu.setAttribute('role','menu');
                menu.style.cssText='position:fixed;z-index:99;top:90px;left:700px;background:white';
                menu.innerHTML='<button role="menuitem" id="mute">Mute @Writer</button>';
                document.body.append(menu);
                menu.firstChild.onclick=()=>{
                    menu.remove();
                    window.dialog=document.createElement('div');
                    dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');
                    dialog.style.cssText=menu.style.cssText;
                    dialog.innerHTML='<button data-testid="confirmationSheetConfirm" id="confirm">Mute</button><button id="cancel">Cancel</button>';
                    document.body.append(dialog);dialog.firstChild.focus();
                    dialog.onclick=e=>{
                        dialog.remove();
                        if(e.target.id==='confirm'){victim.parentNode.remove();rebase(2200)}
                    };
                };
            };
            window.before=snap();window.lane=box(victim).x;window.victimY=box(victim).y;
        };""")
    time.sleep(.7)
    def press(selector):
        el=js('return document.querySelector(arguments[0])',selector)
        rpc('WebDriver:ElementClick',id=next(iter(el.values())))
        time.sleep(.35)
        data=js('return [...delta(),collapsed()]')
        print(selector,data,flush=True)
        return data
    readings=[]
    for choice in ['#cancel','#confirm']:
        js("action()")
        print('start',js("return [delta(),victimY,lane]"),flush=True)
        for selector in ['#more','#mute',choice]:readings.append(press(selector))
    assert js("return !victim.isConnected && rows().length===34")
    # Some actions remove a row immediately without a confirmation.
    js("action()")
    readings.append(press('#more'))
    js("menu.firstChild.onclick=()=>{menu.remove();victim.parentNode.remove();rebase(2200)}")
    readings.append(press('#mute'))
    assert js("return !victim.isConnected && rows().length===33")
    assert all(d==0 and y==2690 and n>=33 and k and shift<=2 and hidden for d,y,n,k,shift,hidden in readings),readings
    assert js("""const bottoms=new Map();
        for(const b of rows().map(box).sort((a,b)=>a.y-b.y)){
            if(bottoms.has(b.x) && Math.abs(b.y-bottoms.get(b.x)-12)>1)return false;
            bottoms.set(b.x,b.bottom);
        }
        return bottoms.size===3""")
    # X may remove a post a frame before dismissing the dialog. A native
    # transform notification must not change the detached row or shift its neighbors.
    js("""action();document.body.append(dialog);window.detached=victim.parentNode;
        window.sibling=detached.nextSibling;window.styleWrites=0;
        window.monitor=new MutationObserver(ms=>styleWrites+=ms.length);
        monitor.observe(detached,{attributes:true,attributeFilter:['style']});
        detached.remove()""")
    time.sleep(.25)
    js("list.lastElementChild.previousElementSibling.style.transform+=' translateX(0px)'")
    time.sleep(.25)
    print('While detached',js("return [styleWrites,delta()]"))
    assert js("return !styleWrites && delta()[4]<=2 && collapsed()")
    js("monitor.disconnect();sibling.before(detached);dialog.remove();rebase(2200)")
    wait("rows().length===33 && delta()[4]<=2")
    # Filtering must pause under a confirmation, then reconsider recycled content.
    js("""dialog.setAttribute('role','alertdialog');dialog.removeAttribute('aria-modal');
        document.body.append(dialog);blocked.querySelector('[lang]').textContent='new safe text'""")
    time.sleep(.35)
    assert js("return collapsed() && rows().length===33")
    js("dialog.remove()")
    wait("!collapsed() && rows().length===34")
    # Unrelated dialogs, a composer and a route change must release the grid.
    for extra in ["dialog.firstChild.removeAttribute('data-testid')",
                  "dialog.firstChild.dataset.testid='confirmationSheetConfirm';dialog.append(document.createElement('textarea'))",
                  "dialog.querySelector('textarea').remove();history.pushState(null,'','/comments/1')"]:
        js("document.body.append(dialog);"+extra)
        wait("!list.hasAttribute('data-ffx-grid')")
        js("dialog.remove();history.replaceState(null,'','/columns')")
        wait("rows().length===34")
    print('Mute, cancel, direct removal, spacing, filters, dialogs and navigation passed')
