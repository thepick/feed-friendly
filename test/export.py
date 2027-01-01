from sites import *
import csv

def download(folder,kind,scope):
    before=set(folder.glob('*.'+kind.lower()))
    field('#scope',scope);field('#format',kind)
    js("document.querySelector('#download').focus()")
    rpc('WebDriver:PerformActions',actions=[dict(type='key',id='kbd',actions=[
        dict(type=kind,value='\ue007') for kind in ['keyDown','keyUp']])])
    wait("!document.querySelector('#download').disabled")
    print(query("return [q('#result').innerText,document.activeElement.id,document.body.scrollHeight,document.body.scrollWidth]"),flush=True)
    shot('export-'+scope)
    for _ in range(50):
        files=list(set(folder.glob('*.'+kind.lower()))-before)
        if files and files[0].stat().st_size and not list(folder.glob('*.part')):return files[0]
        time.sleep(.1)
    raise AssertionError('No download')

def run_export(dark=False):
    with fixtures() as (target,base),tempfile.TemporaryDirectory() as folder:
        folder=Path(folder)
        with session(target,dark,folder):
            go(url+'options.html');rules()
            for site in ['bluesky','inoreader','x','reddit']:
                open_fixture(base+site)
                print(site,message('status')['count'],flush=True)
            js("""const f=document.createElement('iframe');f.style='position:fixed;inset:0;width:326px;height:600px;border:0';
                f.src=browser.runtime.getURL('popup.html');document.body.append(f)""")
            time.sleep(.7)
            rpc('WebDriver:SwitchToFrame',element=js("return document.querySelector('iframe')"))
            wait("document.querySelector('#count').textContent==='2'")
            # The test embeds the popup in an extension tab. Activate it for real keyboard input.
            rpc('WebDriver:SwitchToFrame',id=None)
            rpc('WebDriver:SwitchToWindow',handle=rpc('WebDriver:GetWindowHandle')['value'])
            rpc('WebDriver:SwitchToFrame',element=js("return document.querySelector('iframe')"))
            time.sleep(.35)
            assert query("return q('#extras').hidden && !q('#history').hidden")
            click('#more')
            assert query("return !q('#extras').hidden")
            click('#export summary')
            assert query("return q('#scope').value==='current' && q('#format').value==='JSON'")
            file=download(folder,'JSON','current')
            report=json.loads(file.read_bytes())
            assert report['feeds']==1 and not report['skipped'] and len(report['posts'])==2
            assert all(r['site']=='Reddit' for r in report['posts'])
            assert next(r for r in report['posts'] if r['type']=='regex')['flags']=='iu'
            assert {r['rule'] for r in report['posts']}=={'weather','local elections|snow leopard'}
            assert query("return document.body.scrollWidth<=326 && document.body.scrollHeight<=600")
            file=download(folder,'CSV','all')
            with file.open(encoding='utf-8-sig',newline='') as f:rows=list(csv.DictReader(f))
            print([(r['tab'],r['site'],r['matched']) for r in rows],flush=True)
            assert len(rows)==7 and len({r['tab'] for r in rows})==4
            assert {r['site'] for r in rows}=={'Reddit','Bluesky','Inoreader','X'}
            assert all('fingerprint' not in r and r['matched'] for r in rows)
            combined=json.loads(download(folder,'JSON','all').read_bytes())
            assert combined['feeds']==4 and len(combined['posts'])==len(rows) and not combined['skipped']
            with download(folder,'CSV','current').open(encoding='utf-8-sig',newline='') as f:
                current=list(csv.DictReader(f))
            assert len(current)==2 and all(row['site']=='Reddit' for row in current)
            assert query("return q('#count').textContent==='2' && document.activeElement.id==='download'")
            assert store()==1
            click('#more')
            click('#toggle')
            wait("document.querySelector('#toggleLabel').textContent==='Resume filtering'")
            assert query("return !q('#toggle svg').getClientRects().length")
            click('#toggle')
            wait("document.querySelector('#toggleLabel').textContent==='Pause in this tab'")
            time.sleep(.7)
if __name__=='__main__':run_export('--dark' in sys.argv)
