"""Run in an isolated Zen profile against local HTTP fixtures only."""
from sites import *

def button(sel):
    query("q(arguments[0]).focus()",sel)
    rpc('WebDriver:PerformActions',actions=[dict(type='key',id='kbd',actions=[
        dict(type=kind,value='\ue007') for kind in ['keyDown','keyUp']])])

def run_debug(dark=False):
    with fixtures() as (target,base),tempfile.TemporaryDirectory() as folder:
        folder=Path(folder)
        with session(target,dark,folder):
            size(900,810)
            go(url+'options.html');rules()
            original=js("return browser.storage.local.get('preferences')")
            other=open_fixture(base+'bluesky')
            second=open_fixture(base+'reddit')
            tab=open_fixture(base+'reddit')
            assert not message('status')['debug']['active']
            js("""const f=document.createElement('iframe');f.style='position:fixed;inset:0;width:326px;height:600px;border:0;z-index:10';
                  f.src=browser.runtime.getURL('popup.html');document.body.append(f)""")
            time.sleep(.8)
            def inside():rpc('WebDriver:SwitchToFrame',element=js("return document.querySelector('iframe')"))
            def outside():rpc('WebDriver:SwitchToFrame',id=None)
            inside()
            wait("document.querySelector('#recordLabel').textContent.includes('Reddit')")
            assert query("return q('#extras').hidden && !q('#history').hidden")
            click('#more')
            assert query("return !q('#extras').hidden")
            click('#diagnostics summary')
            assert query("return q('#saveLog').disabled && !q('#record').checked")
            click('#record')
            wait("document.querySelector('#recording').textContent==='Recording'")
            click('#mark');wait("document.querySelector('#logResult').textContent.includes('marked')")
            print(query("return [q('#logCount').innerText,q('#finding').innerText,document.body.scrollWidth,document.body.scrollHeight]"))
            assert query("return document.body.scrollWidth<=326 && document.body.scrollHeight<=600")
            shot('diagnostics-'+('dark' if dark else 'light'))
            outside()
            def active(t):
                return js("return browser.tabs.sendMessage(arguments[0],{op:'status'}).then(x=>x.debug.active)",t)
            assert active(second) and not active(other)
            inside()
            click('#more')
            assert query("return !q('#recordNotice').hidden && q('#extras').hidden")
            click('#more');click('#diagnostics summary')
            outside()
            assert js("return browser.storage.local.get('preferences')")==original
            rpc('WebDriver:SwitchToWindow',handle=rpc('WebDriver:GetWindowHandle')['value'])
            inside()
            time.sleep(.4)
            click('#record')
            wait("document.querySelector('#recording').textContent==='Off'")
            assert query("return q('#recordNotice').hidden && q('#mark').disabled && !q('#saveLog').disabled")
            button('#saveLog')
            time.sleep(.6)
            print(query("return [q('#logResult').textContent,document.activeElement.id,document.hasFocus()]"))
            for i in range(50):
                time.sleep(.12)
                files=list(folder.glob('*Diagnostics*.json'))
                if files and files[0].stat().st_size and not list(folder.glob('*.part')):break
            assert files,query("return q('#logResult').textContent")
            body=files[0].read_text('utf8')
            assert not any(w in body.lower() for w in ['weather','snow leopard','writer0','r/books','https://','localhost','127.0.0.1','t3_item'])
            report=json.loads(body)
            assert report['site']=='reddit' and any(e['event']=='user-mark' for e in report['events'])
            assert report['events'][-1]['event']=='recording-off'
            checks=[e for e in report['events'] if e['event']=='adapter-check']
            assert checks and checks[-1]['readable'] and checks[-1]['fields']['title']
            click('#clearLog');click('#clearLog')
            wait("document.querySelector('#saveLog').disabled")
            assert query("return q('#logCount').innerText.includes('0 events')")
            outside()
            assert not active(second) and not active(other)
            js("return browser.storage.local.set({'debug.reddit':true})")
            js("return browser.tabs.reload(arguments[0])",tab)
            time.sleep(1.5)
            assert active(tab) and active(second) and not active(other)
            js("return browser.storage.local.set({'debug.reddit':false})")
            time.sleep(.35)
            assert not active(tab) and not active(second)
            assert js("return browser.storage.local.get('preferences')")==original
            print('PASS',dark,len(report['events']),checks[-1]['readable'])
            if dark:return
            for name in ['bluesky','inoreader','x']:
                js("return browser.storage.local.set({['debug.'+arguments[0]]:true})",name)
                current=open_fixture(base+name)
                assert active(current) and not active(tab)
                inside()
                # Extension pages must request the log through the real popup URL.
                report=js("return browser.tabs.sendMessage(arguments[0],{op:'diagnosticLog',action:'export'}).then(x=>x.report)",current)
                outside()
                assert report['site']==name
                check=[e for e in report['events'] if e['event']=='adapter-check'][-1]
                print(name,check['readable'],report['totals']['blocked'],report['findings'])
                assert check['readable'] and not check['errors']
                assert not any(k in json.dumps(report).lower() for k in ['weather','snow leopard','writer0','r/books','https://','127.0.0.1','private draft','reporter/status'])
                if name=='x':
                    assert report['totals']['blocked']==1 and check['fields']['descriptions']>=1
                js("return browser.storage.local.set({['debug.'+arguments[0]]:false})",name)
if __name__=='__main__':
    run_debug()
    run_debug(True)
