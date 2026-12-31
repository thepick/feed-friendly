"""X Home regression. Run after build.py in an isolated browser on localhost."""
from sites import *
import re

def run_home():
    with fixtures() as (target,base), session(target):
        size(2245,1315)
        go(url+'options.html')
        wait("document.querySelector('textarea')")
        view('Layout');field('#site','x');click('.check input');field('main select','3');click('#save')
        wait("!document.querySelector('#save').inert");assert store()==1
        js("return browser.storage.local.set({'debug.x':true})")
        first=rpc('WebDriver:GetWindowHandle')['value']
        tab=open_fixture(base+'columns')
        home=next(h for h in rpc('WebDriver:GetWindowHandles') if h!=first)
        def switch(handle):rpc('WebDriver:SwitchToWindow',handle=handle)
        switch(home)
        wait('document.querySelector("[data-ffx-grid]")')
        js("""
            const input=document.querySelector('input'),rail=input.closest('aside');
            const wrap=document.createElement('div');
            rail.append(wrap);wrap.append(input.form);
            const panel=document.createElement('section');
            panel.innerHTML='<button>Today’s News</button><section>Who to follow</section>';
            wrap.append(panel);rail.append(panel.cloneNode(true));
            window.probe={input,rail,panel,rows:Array.from(document.querySelectorAll('li[data-ffx-cell]')),
                list:document.querySelector('ul'),drops:0,grid(){
                    const boxes=this.rows.slice(0,3).map(row=>row.firstElementChild.getBoundingClientRect());
                    return this.list.hasAttribute('data-ffx-grid') && boxes.every((b,i)=>
                        b.width>0 && Math.abs(b.y-boxes[0].y)<2 && (!i || boxes[i-1].right<b.x));
                }};
            new MutationObserver(changes=>probe.drops+=changes.filter(c=>c.oldValue!==null).length)
                .observe(probe.list,{attributes:true,attributeOldValue:true,attributeFilter:['data-ffx-grid']});
        """)
        time.sleep(.45)
        print('After sidebar loaded',js("return [probe.panel.offsetHeight,probe.input.offsetWidth,probe.grid()]"),flush=True)
        js("probe.rows[1].style.paddingTop='21px';probe.rows[1].className='loaded'")
        time.sleep(1.2)
        switch(first)
        status=js("return browser.tabs.sendMessage(arguments[0],{op:'status'})",tab)
        print(status['diagnostics'],flush=True)
        assert not status['retryColumns']
        switch(home)
        assert js("""return probe.grid() && !probe.panel.offsetHeight && !probe.rail.lastChild.offsetHeight &&
            probe.input.offsetWidth>110 && document.querySelector('nav').offsetWidth>0 &&
            document.querySelector('header button').getBoundingClientRect().right<probe.input.getBoundingClientRect().left""")
        shot('home-grid')
        # A filtered post must give up its slot, even in a padded native li.
        js("""probe.filter=indices=>probe.rows.forEach((r,i)=>{
                const a=r.firstElementChild;
                if(indices.includes(i)){
                    a.dataset.ffX='collapsed';a.setAttribute('inert','ff-x');
                }else{
                    delete a.dataset.ffX;a.removeAttribute('inert');
                }
            });
            probe.dense=()=>[0,8].every(start=>{
                const boxes=probe.rows.slice(start,start+8).filter(r=>!r.firstElementChild.inert)
                    .map(r=>r.firstElementChild.getBoundingClientRect());
                const lanes=new Map(),top=Math.min(...boxes.map(b=>b.top));
                for(const b of boxes){
                    const next=lanes.get(b.left)??top;
                    if(!b.width || Math.abs(b.top-next)>2)return false;
                    lanes.set(b.left,b.bottom+12);
                }
                return lanes.size===3;
            })""")
        for hidden in [[1,5,10],[0,1,3,4,8,14],[0,2,7,11],[]]:
            js('probe.filter(arguments[0])',hidden)
            time.sleep(.35)
            assert js('return probe.dense() && !probe.drops'),hidden
        print('Filtered runs packed across collapse and restore',flush=True)
        # Variable-height remounts, reversals and unrestricted scrolling
        # are exercised in x_masonry.py.
        wait('probe.grid()')
        js("""
            const {input,rail}=probe;
            input.focus();input.value='query sample';
            const results=document.createElement('div');
            results.innerHTML='<div role="listbox"><div id="result" role="option">Library</div></div>';
            results.style.cssText='position:absolute;top:56px;background:white';
            rail.append(results);
            input.onkeydown=e=>{if(e.key==='ArrowDown')input.setAttribute('aria-activedescendant','result')};
        """)
        rpc('WebDriver:PerformActions',actions=[dict(type='key',id='kbd',actions=[
            dict(type=kind,value='\ue015') for kind in ['keyDown','keyUp']])])
        wait("probe.input.getAttribute('aria-activedescendant')==='result'")
        assert js("""const r=document.querySelector('#result').getBoundingClientRect();
            return r.width>0 && document.elementFromPoint(r.x+3,r.y+3).id==='result'""")
        js("""
            probe.rail.lastChild.remove();
            probe.steps=0;
            const timer=setInterval(()=>{
                const i=probe.steps++,row=probe.rows[i%probe.rows.length],post=row.firstElementChild;
                const id=100+i,href='/Writer/status/'+id;
                row.dataset.key='tweet-'+id;post.dataset.href=href;
                post.querySelector('a[href*="status"]').setAttribute('href',href);
                post.querySelector('[lang]').textContent='New post '+id+' · Reading group'.repeat(i%20);
                row.style.paddingTop=(i%3===0?21:0)+'px';
                probe.list.parentElement.scrollTop=(i%16)*40;
                if(probe.steps===64)clearInterval(timer);
            },55);
        """)
        wait('probe.steps===64')
        time.sleep(1)
        assert js("""const boxes=probe.rows.map(r=>r.firstElementChild.getBoundingClientRect());
            return !probe.drops && probe.grid() && probe.list.parentElement.scrollTop>0 &&
                document.activeElement===probe.input && probe.input.value==='query sample' &&
                boxes.every((b,i)=>boxes.slice(i+1).every(c=>b.right<=c.left||c.right<=b.left||b.bottom<=c.top||c.bottom<=b.top))""")
        print('64 row changes with focus retained, no grid drops or overlap',flush=True)
        # The live tab briefly paused for 3 px of harmless drift after a long frame.
        js("""
            const post=probe.rows[1].firstElementChild;
            post.style.setProperty('top',parseFloat(getComputedStyle(post).top)+3+'px','important');
            probe.rows[1].className='drift';
        """)
        time.sleep(1.2)
        assert js("""const top=i=>probe.rows[i].firstElementChild.getBoundingClientRect().top;
            return !probe.drops && Math.abs(top(1)-top(0)-3)<.25""")
        js("probe.rows[1].firstElementChild.style.removeProperty('top');probe.rows[1].className=''")
        wait('probe.grid()')
        size(750,880)
        wait("!probe.list.hasAttribute('data-ffx-grid') && !document.querySelector('[data-ffx-dock]') && probe.panel.offsetHeight>0")
        assert js("""return probe.rows.every(row=>!row.hasAttribute('data-ffx-cell') &&
            !row.style.getPropertyValue('--ffx-height') && !row.style.getPropertyValue('--ffx-top') &&
            row.style.transform)""")
        size(1740,920)
        wait('probe.grid() && !probe.panel.offsetHeight')
        js("probe.input.blur();document.querySelector('[aria-selected=true]').setAttribute('aria-selected','false')")
        wait("!document.querySelector('[data-ffx-dock]') && probe.panel.offsetHeight>0")
        js("document.querySelector('[data-pinned-timeline]').setAttribute('aria-selected','true')")
        wait('probe.grid() && !probe.panel.offsetHeight')
        # A genuinely stalled native layout must still stop instead of covering other posts.
        js("""
            const frozen=document.createElement('style');
            frozen.textContent='.stuck{transform:translateY(0px)!important}';
            document.head.append(frozen);probe.rows[1].className='stuck';
        """)
        wait("!probe.list.hasAttribute('data-ffx-grid')")
        switch(first)
        status=js("return browser.tabs.sendMessage(arguments[0],{op:'status'})",tab)
        assert status['retryColumns'],status
        go(url+'popup.html')
        report=js("return browser.tabs.sendMessage(arguments[0],{op:'diagnosticLog',action:'export'}).then(r=>r.report)",tab)
        snaps=[e for e in report['events'] if e['event']=='snapshot']
        assert any(e.get('gridColumns')==3 and e['searchDocked'] for e in snaps)
        assert any(e.get('columnsPaused') and e['columnIssue'] for e in snaps),snaps[-1]
        assert 'query sample' not in json.dumps(report)
        assert any(e.get('gridMotion',{}).get('compared',0)>0 for e in snaps)
        assert not re.search(r'tweet-\d+',json.dumps(report))
        js("return browser.tabs.sendMessage(arguments[0],{op:'diagnosticLog',action:'clear'})",tab)
        report=js("return browser.tabs.sendMessage(arguments[0],{op:'diagnosticLog',action:'export'}).then(r=>r.report)",tab)
        assert not any(e.get('gridMotion',{}).get('compared',0) for e in report['events'])
        print('Fail-safe and diagnostic snapshot:',status['diagnostics'].splitlines()[-1],flush=True)
        switch(home)
        js("probe.rows[1].className='restored'")
        wait('probe.grid() && !probe.panel.offsetHeight')
        time.sleep(5.6)
        js("probe.rows[1].className='stuck'")
        wait("!probe.list.hasAttribute('data-ffx-grid')")
        js("probe.rows[1].className='restored'")
        wait('probe.grid() && !probe.panel.offsetHeight')
        time.sleep(1)
        assert js('return probe.grid()')
        print('Automatic recovery passed twice including after idle',flush=True)

if __name__=='__main__':run_home()
