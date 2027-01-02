from ui import *
import threading,http.server
origins={'reddit':'https://www.reddit.com/','bluesky':'https://bsky.app/','inoreader':'https://www.inoreader.com/all_articles','x':'https://x.com/home'}
pages={k:subprocess.check_output(['node','-e',"process.stdout.write(require('./test/"+('x' if k=='x' else 'feeds')+".cjs')("+("" if k=='x' else repr(k))+"))"]).decode() for k in origins}
pages['inoreader']=pages['inoreader'].replace('<div id="reader_pane"></div>','<div id="reader_pane">'+''.join('<div id="a'+str(i)+'" data-aid="'+str(i+1)+'" class="ar article_unreaded article_magazine"><a class="article_title_link" href="https://example.org/post">'+title+'</a><div class="article_tile_content">Local updates</div><a title="Go to feed">Journal</a></div>' for i,title in enumerate(['Weather report','Weather science','Local elections','Cycling']))+'</div>')
pages['columns']=pages['x']+'<script>'+Path('test/columns.js').read_text(encoding='utf8')+'</script>'
origins['columns']=origins['x']
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        page=pages.get(self.path[1:],'')
        self.send_response(200 if page else 404);self.send_header('Content-Type','text/html; charset=utf-8')
        data=page.encode()
        self.send_header('Content-Length',str(len(data)));self.send_header('Connection','close')
        self.end_headers();self.wfile.write(data)
def open_fixture(address):
    tab=js("return browser.tabs.create({url:arguments[0],active:true}).then(t=>t.id)",address)
    for attempt in range(3):
        for _ in range(25):
            time.sleep(.12)
            status=js("return browser.tabs.sendMessage(arguments[0],{op:'status'}).catch(()=>null)",tab)
            if status and status['ready']:
                time.sleep(.8)
                return tab
        if attempt<2:
            print('Retrying local fixture',address,flush=True)
            js("return browser.tabs.reload(arguments[0])",tab)
    raise AssertionError('Fixture did not connect: '+address)
def message(action):
    return js("return browser.tabs.query({active:true,currentWindow:true}).then(([tab])=>browser.tabs.sendMessage(tab.id,{op:arguments[0]}))",action)
def reddit_transition():
    # Reddit can commit the URL well before replacing the outgoing feed.
    js('''const link=document.querySelector('#p3 a');
        link.addEventListener('click',e=>{
            e.preventDefault();
            history.pushState(null,'',link.pathname);
            document.querySelector('shreddit-app').setAttribute('routename','post');
            document.querySelector('#p0 a').title='updated';
            window.samples=[];
            function sample(){
                const r=link.getBoundingClientRect();
                samples.push([document.querySelectorAll('article.ff-filtered').length,r.x,r.y,scrollY]);
                if(samples.length<120 && location.pathname.includes('comments'))requestAnimationFrame(sample);
            }
            sample();
        },{once:true})''')
    link=js("return document.querySelector('#p3 a')")
    rpc('WebDriver:ElementClick',id=next(iter(link.values())))
    time.sleep(.85)
    frames=js("return window.samples")
    print('Reddit transition',len(frames),'frames',frames[0],frames[-1],flush=True)
    assert len(frames)>2 and all(f==frames[0] and f[0]==2 for f in frames)
    js('''const card=document.querySelector('#p0');
        card.querySelector('shreddit-post').id='t3_abc';
        card.querySelector('a').textContent='Weather at the destination';''')
    wait("document.querySelector('#p0').offsetWidth>0")
    js("document.querySelector('main').append(document.querySelector('#p2'))")
    wait("document.querySelector('#p2').offsetWidth>0")
    js('''const card=document.querySelector('#p0');
        card.querySelector('shreddit-post').id='t3_item0';
        document.querySelector('shreddit-feed').append(document.querySelector('#p2'));
        history.back()''')
    wait("location.pathname==='/reddit' && document.querySelectorAll('.ff-filtered').length===2")
    time.sleep(.7)
@contextlib.contextmanager
def fixtures():
    with tempfile.TemporaryDirectory() as folder, http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        # A dedicated fixture build adds a localhost match and substitutes only the route.
        target=Path(folder)/'local.xpi'
        with zipfile.ZipFile(xpi) as z,zipfile.ZipFile(target,'w') as out:
            for name in z.namelist():
                data=z.read(name)
                if name=='manifest.json':
                    m=json.loads(data);m['host_permissions']=['http://127.0.0.1/*']
                    m['content_scripts'][0]['matches']=m['host_permissions']
                    data=json.dumps(m)
                if name=='background.js':
                    # Drop the first synthetic Retweets check on the host side.
                    marker='if(closed||started!==undefined)return stop();'
                    assert data.count(marker.encode())==1
                    data=data.decode().replace(marker,marker+"""
                        if(Object.values(data.fields).some(values=>values.includes('Snow leopard retry')) && !globalThis.dropped){
                            globalThis.dropped=true;
                            browser.storage.local.set({fixtureDrop:true});
                            return stop();
                        }""")
                if name=='content.js':
                    route="""const fixture=new URL((ORIGINS)[window.location.pathname.slice(1)]);
                    const location={hostname:fixture.hostname,origin:fixture.origin,reload:()=>window.location.reload(),
                        get pathname(){return (window.location.pathname.includes('/comments/') || window.location.pathname.includes('/status/'))?window.location.pathname:fixture.pathname},
                        get href(){return fixture.origin+this.pathname}};"""
                    data=data.decode().replace("'use strict';","'use strict';"+route.replace('ORIGINS',json.dumps(origins)),1)
                out.writestr(name,data)
        try:yield target,'http://127.0.0.1:'+str(server.server_port)+'/'
        finally:server.shutdown()
def run():
    with fixtures() as (target,base):
        with session(target):
            size(1450,890)
            go(url+'options.html')
            rules()
            first=rpc('WebDriver:GetWindowHandle')['value']
            for site in pages:
                if site=='columns':
                    view('Layout');field('#site','x');click('.check input');field('main select','3');click('#save')
                    wait("!document.querySelector('#save').inert");assert store()==3
                old=rpc('WebDriver:GetWindowHandles')
                tab_id=open_fixture(base+site)
                if site=='columns':
                    print(message('status'))
                    last=next(h for h in rpc('WebDriver:GetWindowHandles') if h not in old)
                    rpc('WebDriver:SwitchToWindow',handle=last)
                    shot('columns')
                    wait('document.querySelector("[data-ffx-dock]")')
                    data=js('''const rect=e=>e.getBoundingClientRect(),center=r=>r.y+r.height/2;
                        const cols=Array.from(document.querySelectorAll('[data-ffx-cell] [role=article]')).slice(0,3).map(rect);
                        return [innerWidth,cols.map(r=>[r.x,r.y,r.right]),...['header','header > button','header [role=tablist]'].map(s=>center(rect(document.querySelector(s)))-center(rect(document.querySelector('input'))))];''')
                    print('Search and post geometry',data)
                    width,cols,*deltas=data
                    assert len(cols)==3 and max(map(abs,deltas))<=1 and width-cols[-1][2]<30
                    assert abs(cols[0][1]-cols[2][1])<=2 and cols[0][2]<cols[1][0]<cols[1][2]<cols[2][0]
                    # Exercise the real filter pipeline with both literal and regex rules.
                    js("""window.cards=[...document.querySelectorAll('[data-ffx-cell]')];
                        cards[1].style.paddingTop='21px';
                        for(const i of [1,4,9,12])cards[i].querySelector('[lang]').textContent=i===1?'Weather':'Snow leopard';""")
                    wait("document.querySelectorAll('[data-ff-x=collapsed]').length===4")
                    time.sleep(.8)
                    assert js("""return [0,8].every(start=>{
                        const rows=cards.slice(start,start+8).filter(r=>!r.firstElementChild.inert);
                        const ends=new Map();
                        const packed=rows.every(r=>{
                            const b=r.firstElementChild.getBoundingClientRect();
                            const lane=arguments[0].findIndex(c=>Math.abs(b.left-c[0])<2);
                            const last=ends.get(lane);
                            ends.set(lane,b.bottom);
                            return lane>=0 && r.hasAttribute('data-ffx-cell') &&
                                (last===undefined || Math.abs(b.top-last-12)<2);
                        });
                        return rows.length===6 && packed && ends.size===3;
                    })""",cols)
                    print('Real literal and pattern matches packed in both sections',flush=True)
                    # An identical blocked remount should never be assigned a
                    # column, even if the next microtask would undo the shift.
                    js("""const copy=cards[1].cloneNode(true);
                        copy.firstElementChild.removeAttribute('data-ff-x');
                        copy.firstElementChild.removeAttribute('inert');
                        window.temporaryMoves=0;
                        const observer=new MutationObserver(ms=>temporaryMoves+=ms.length);
                        for(const row of [copy,cards[2]])observer.observe(row,
                            {attributes:true,attributeFilter:['data-ffx-cell']});
                        cards[1].replaceWith(copy);cards[1]=copy""")
                    wait("cards[1].firstElementChild.hasAttribute('data-ff-x')")
                    time.sleep(.4)
                    moves=js('return temporaryMoves')
                    print('Column changes while restoring a filtered post',moves,flush=True)
                    assert moves==0,moves
                    break
                expect=1 if site=='x' else 2
                status=message('status');print(site,status,flush=True)
                badge=js("return browser.tabs.query({active:true,currentWindow:true}).then(([t])=>browser.action.getBadgeText({tabId:t.id}))")
                assert badge==str(expect) and status['count']==expect and not status['warning'] and status['wasm']
                assert status['site']==site and status['active'] and status['ready']
                assert message('toggle')['count']==0;time.sleep(.2)
                assert not message('toggle')['paused'];time.sleep(.7)
                assert message('status')['count']==expect
                if site=='reddit':
                    js('''const f=document.createElement('iframe');f.style='position:fixed;inset:0;width:326px;height:580px;background:white;border:0';f.src=browser.runtime.getURL('popup.html');document.body.append(f)''')
                    time.sleep(.85)
                    assert js("return document.querySelector('iframe').contentDocument.getElementById('count').textContent")=='2'
                if site!='x':message('history')
                handles=rpc('WebDriver:GetWindowHandles')

                last=next(h for h in handles if h not in old);rpc('WebDriver:SwitchToWindow',handle=last)
                if site=='x':
                    def check_count(expected):
                        time.sleep(.4)
                        rpc('WebDriver:SwitchToWindow',handle=first)
                        counts=js("""const tabId=arguments[0];
                            return Promise.all([browser.action.getBadgeText({tabId}),
                                browser.tabs.sendMessage(tabId,{op:'status'}).then(s=>s.count)])""",tab_id)
                        assert counts==[str(expected) if expected else '',expected],counts
                        rpc('WebDriver:SwitchToWindow',handle=last)
                    js("window.post=document.querySelector('li[data-key^=tweet]');post.remove()")
                    wait("!document.querySelector('[data-ff-x]')")
                    check_count(1)
                    # An identical remount should already be compact at the
                    # first frame. A changed post with the same key must not.
                    js("""window.back=post.cloneNode(true);
                        back.firstChild.removeAttribute('inert');
                        back.firstChild.removeAttribute('data-ff-x');
                        requestAnimationFrame(()=>{
                            document.querySelector('ul').append(back);
                            queueMicrotask(()=>window.compactAgain=back.firstChild.hasAttribute('data-ff-x'));
                        })""")
                    wait("typeof window.compactAgain==='boolean'")
                    assert js("return window.compactAgain")
                    wait("document.querySelector('[data-ff-x]')")
                    check_count(1)
                    js("window.back.querySelector('img[alt=\"Snow leopard\"]').alt='Pine forest'")
                    wait("!document.querySelector('[data-ff-x]')")
                    check_count(1)
                    js("window.back.querySelector('img[alt=\"Pine forest\"]').alt='Snow leopard'")
                    wait("document.querySelector('[data-ff-x]')")
                    # Reattaching the same list can hide edits from the body
                    # observer once detached mutation records were delivered.
                    time.sleep(.6)
                    js("""const list=back.parentElement,parent=list.parentElement;
                        const img=back.querySelector('img[alt="Snow leopard"]');
                        list.remove();
                        queueMicrotask(()=>{img.alt='Fir tree';parent.append(list)})""")
                    wait("back.isConnected && !back.firstElementChild.hasAttribute('data-ff-x')")
                    js("back.querySelector('img[alt=\"Fir tree\"]').alt='Snow leopard'")
                    wait("back.firstElementChild.hasAttribute('data-ff-x')")
                    js("back.querySelector('img[alt=\"Snow leopard\"]').setAttribute('data-post-avatar','')")
                    wait("!back.firstElementChild.hasAttribute('data-ff-x')")
                    js("back.querySelector('img[alt=\"Snow leopard\"]').removeAttribute('data-post-avatar')")
                    wait("back.firstElementChild.hasAttribute('data-ff-x')")
                    check_count(1)
                    print('Detached list evidence and changed media role rechecked',flush=True)
                    js("""const next=post.cloneNode(true),id='9007199254740993124';
                        next.dataset.key='tweet-'+id;next.dataset.index='52';
                        const href='/Reporter/status/'+id;
                        next.firstChild.dataset.href=href;
                        for(const a of next.querySelectorAll('a[href^="/Reporter/status/"]'))a.setAttribute('href',href);
                        document.querySelector('ul').append(next)""")
                    wait("document.querySelectorAll('[data-ff-x]').length===2")
                    check_count(2)
                    js("document.querySelector('ul').lastChild.remove()")
                    check_count(2)
                    js("""const tab=document.querySelector('[data-pinned-timeline]');
                        tab.dataset.pinnedTimeline='for-you'""")
                    check_count(0)
                    js("document.querySelector('[data-pinned-timeline]').dataset.pinnedTimeline='following'")
                    check_count(1)
                    js("""const link=document.createElement('a');link.href='/user/test';link.setAttribute('aria-current','page');
                        const nav=document.createElement('nav');nav.dataset.appFrameNav='';nav.append(link);document.body.append(nav)""")
                    check_count(1)
                    rpc('WebDriver:SwitchToWindow',handle=first)
                    js("return browser.tabs.sendMessage(arguments[0],{op:'history'})",tab_id)
                    rpc('WebDriver:SwitchToWindow',handle=last)
                shot('history-'+site)
                assert js("return document.querySelectorAll('.ff-filtered,[data-ff-x=collapsed]').length")==expect
                if site=='inoreader':
                    js("document.querySelector('#reader_pane').setAttribute('role','dialog')")
                    wait("!document.querySelector('.ff-filtered')")
                    js("document.querySelector('#reader_pane').removeAttribute('role')")
                    wait("document.querySelectorAll('.ff-filtered').length===2")
                    js("document.querySelector('#reader_pane').id='article_dialog'")
                    wait("!document.querySelector('.ff-filtered')")
                    js("document.querySelector('#article_dialog').id='reader_pane'")
                    wait("document.querySelectorAll('.ff-filtered').length===2")
                    assert js("return document.querySelectorAll('.article_unreaded').length===4")
                    rpc('WebDriver:SwitchToWindow',handle=first)
                    js("return browser.tabs.sendMessage(arguments[0],{op:'history'})",tab_id)
                    rpc('WebDriver:SwitchToWindow',handle=last)
                # Two real keystrokes move from Close to Show once and activate it.
                rpc('WebDriver:PerformActions',actions=[dict(type='key',id='kbd',actions=[
                    dict(type=kind,value=v) for v in ['\ue004','\ue007'] for kind in ['keyDown','keyUp']])])
                time.sleep(.4)
                assert js("return document.querySelectorAll('.ff-filtered,[data-ff-x=collapsed]').length")==expect-1
                if site=='x':check_count(0)
                rpc('WebDriver:SwitchToWindow',handle=first)
                if site=='x':
                    rpc('WebDriver:SwitchToWindow',handle=last)
                    rpc('WebDriver:PerformActions',actions=[dict(type='key',id='kbd',actions=[
                        dict(type=kind,value='\ue00c') for kind in ['keyDown','keyUp']])])
                    js("""const item=document.querySelector('[data-key="tweet-42"]');
                        item.querySelector('.HiddenTweet').classList.remove('HiddenTweet');
                        item.querySelector('video').insertAdjacentHTML('beforebegin','<div dir="auto" lang="en">Snow leopard retry</div>');""")
                    for mode in ['Retweets','Following']:
                        js("""for(const tab of document.querySelectorAll('[role=tab]'))
                            tab.setAttribute('aria-selected',String(tab.textContent===arguments[0]));""",mode)
                        selector='[data-key="tweet-42"]' if mode=='Retweets' else '[data-key="tweet-9007199254740993123"]'
                        time.sleep(.9)
                        hidden=js("return !!document.querySelector(arguments[0]+' [data-ff-x=collapsed]')",selector)
                        rpc('WebDriver:SwitchToWindow',handle=first)
                        status=js("return browser.tabs.sendMessage(arguments[0],{op:'status'})",tab_id)
                        print('Switch',mode,status,flush=True)
                        assert js("return browser.storage.local.get('fixtureDrop').then(s=>s.fixtureDrop)")
                        assert hidden and not status['warning'] and status['count']==1
                        assert 'Checks skipped: 0' in status['diagnostics'] and 'Timeouts: 0' in status['diagnostics']
                        rpc('WebDriver:SwitchToWindow',handle=last)
                    rpc('WebDriver:SwitchToWindow',handle=first)
                if site=='reddit':
                    f=js("return document.querySelector('iframe')")
                    rpc('WebDriver:SwitchToFrame',element=f)
                    shot('active-popup')
                    rpc('WebDriver:SwitchToFrame',id=None)
                    js("document.querySelector('iframe').remove()")
                    rpc('WebDriver:SwitchToWindow',handle=last)
                    rpc('WebDriver:PerformActions',actions=[dict(type='key',id='kbd',actions=[
                        dict(type=kind,value='\ue00c') for kind in ['keyDown','keyUp']])])
                    js("""const feed=document.querySelector('shreddit-feed');
                        feed.replaceWith(feed.cloneNode(true))""")
                    # Show once survives a remount within the same Reddit feed.
                    # Start a fresh visit for the two-post navigation checks.
                    time.sleep(.8)
                    assert js("return document.querySelectorAll('.ff-filtered').length")==1
                    rpc('WebDriver:SwitchToWindow',handle=first)
                    assert js("return browser.tabs.sendMessage(arguments[0],{op:'status'}).then(s=>s.count)",tab_id)==1
                    rpc('WebDriver:SwitchToWindow',handle=last)
                    go(base+site)
                    wait("document.querySelectorAll('.ff-filtered').length===2")
                    time.sleep(.4)
                    reddit_transition()
                    rpc('WebDriver:SwitchToWindow',handle=first)
                    view('Layout');field('#site','reddit');click('.check input');click('#save')
                    wait("!document.querySelector('#save').inert");assert store()==2
                    rpc('WebDriver:SwitchToWindow',handle=last)
                    wait("document.querySelector('#p3.ffr-card')")
                    time.sleep(.5)
                    reddit_transition()
                    rpc('WebDriver:SwitchToWindow',handle=first)
if __name__=='__main__':run()

