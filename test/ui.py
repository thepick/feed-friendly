from zen import *
def query(code,*args):
    return js("const q=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s)),btn=t=>all('button').find(b=>b.innerText===t);"+code,*args)
def click(selector):query("q(arguments[0]).click()",selector)
def view(name):
    if name in ['Regex','Backups']:query("q('#extra').open=true")
    click('[data-view="'+name+'"]')
def field(selector,value):
    query("const el=q(arguments[0]);el.value=arguments[1];for(const type of ['input','change'])el.dispatchEvent(new Event(type,{bubbles:true}));",selector,value)
def store():
    return js('return browser.storage.local.get("preferences").then(r=>r.preferences?.revision||0)')
def upload(text):
    query("""const dt=new DataTransfer();dt.items.add(new File([arguments[0]],'rules.json',{type:'application/json'}));
        const f=q('input[type=file]');f.files=dt.files;f.dispatchEvent(new Event('change',{bubbles:true}));""",text)
def measure():
    data=query("""const rect=e=>e.getBoundingClientRect(),a=all('main>.columns .list textarea');
    const d=a.map(e=>[rect(e).x,rect(e).y,rect(e).width,rect(e).height]);
    const overflow=all('main,nav,footer,body,.columns,.list,.rule,.pack,button').filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+1).map(e=>e.tagName+'.'+e.className);
    return {w:innerWidth,overflow,d};""")
    print(data,flush=True)
    assert not data['overflow']
    if len(data['d'])>=2:
        a,b=data['d'][:2]
        if data['w']>650:assert a[1:]==b[1:] and a[0]<b[0]
        else:assert a[0]==b[0] and b[1]>=a[1]+a[3]
def rules():
    field('[aria-label=Block]','weather\nflash sale\ntransfer rumors\nweekend roundup\nticket giveaway\ncoupon code\nmovie spoilers\nseason finale')
    field('[aria-label^=Always]','science\nlocal library\ncommunity garden')
    view('Regex');query("btn('Add pattern').click()")
    field('.rule textarea','(');click('.rule input');click('#save')
    wait("document.querySelector('#status').classList.contains('error')")
    print(query("return q('#status').innerText"))
    assert store()==0
    field('.rule textarea','local elections|snow leopard')
    click('#save');wait("!document.querySelector('#save').inert")
    print(query("return q('#status').innerText"))
    assert store()==1
    view('Keywords');measure()
def smoke(dark=False):
    with session(dark=dark):
        size(1410,865);go(url+'options.html');wait('document.querySelector("textarea")')
        print('theme',js("return matchMedia('(prefers-color-scheme:dark)').matches"))
        rules()
        go(url+'options.html');wait('document.querySelector("textarea")?.value.includes("weather")')
        if not dark:shot('keywords')
        if dark:shot('dark');return
        for name in ['Sources','Layout','Regex','Backups']:
            view(name)
            if name in ['Layout','Sources']:
                for site in ['bluesky','inoreader','x','reddit']:
                    field('#site',site)
                    if name=='Layout':click('.check input')
                    measure()
            shot(name);measure()
        upload('{')
        wait('document.querySelector("#status").classList.contains("error")')
        assert store()==1
        view('Keywords')
        click('.site-tabs [data-site=x]')
        field('.keywords textarea','draft for x')
        click('.site-tabs [data-site=shared]')
        assert query("return q('.keywords textarea').value.startsWith('weather')")
        click('.site-tabs [data-site=x]')
        click('#save');wait("!document.querySelector('#save').inert")
        assert store()==2
        assert query("return q('.keywords textarea')?.value")=='draft for x'
        click('#undo');wait("!document.querySelector('#save').inert")
        assert store()==3
        view('Backups')
        assert query("return q('#save').disabled")
        size(590,825)
        for name in ['Keywords','Sources','Layout','Regex','Backups']:
            view(name);measure();shot('small-'+name)
        size(1410,865)
        if len(sys.argv)>1:
            data=Path(sys.argv[1]).read_text(encoding='utf8')
            upload(data);wait('document.body.innerText.includes("Load into draft")')
            assert store()==3
            query("btn('Load into draft').click()");measure()
            assert store()==3
            click('#save');wait("!document.querySelector('#save').inert")
            assert store()==4
            go(url+'options.html')
            assert js("return browser.storage.local.get('preferences').then(({preferences:p})=>{if(p.keywordExceptions)p.state.shared.keywordExceptions=p.keywordExceptions;return p.state})")==json.loads(data)['settings']
            print('Saved backup identical after reload')
        # One winning revision and a competing writer, while a tab has an unsaved edit.
        view('Keywords')
        click('.site-tabs [data-site=shared]')
        field('[aria-label^=Always]','unsaved draft')
        before=store()
        pair=js("""return browser.storage.local.get('preferences').then(({preferences:p})=>Promise.all(['one','two'].map(v=>{
            const state=structuredClone(p.state);if(p.keywordExceptions)state.shared.keywordExceptions=p.keywordExceptions;state.shared.allowlist=[v];
            return browser.runtime.sendMessage({op:'save',revision:p.revision,state}).then(r=>r.error?'conflict':'saved');
        })))""")
        wait("document.querySelector('#save').disabled")
        assert sorted(pair)==['conflict','saved'] and store()==before+1
        assert query("return q('[aria-label^=Always]').value")=='unsaved draft'
        assert query("return q('#reset').innerText")=='Reload'
        print('Racing saves reject one writer and retain local draft.')
        # Use a separate temporary tab so we never discard the pending draft.
        old=rpc('WebDriver:GetWindowHandles')
        js("return browser.tabs.create({url:browser.runtime.getURL('popup.html')}).then(t=>t.id)")
        time.sleep(.5)
        rpc('WebDriver:SwitchToWindow',handle=next(h for h in rpc('WebDriver:GetWindowHandles') if h not in old))
        shot('popup')
        print(js('return document.body.innerText'))
if __name__=='__main__':smoke('--dark' in sys.argv)
