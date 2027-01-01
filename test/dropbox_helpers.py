"""Browser helpers and a loopback-only Dropbox simulator for synthetic tests."""
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import importlib.util,json,sys,threading,time,zipfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from sync_package import assemble
from zen import root

PACKAGE=root/'dist/dropbox/Feed-Friendly-Dropbox.xpi'
with zipfile.ZipFile(PACKAGE) as package:
    version=json.loads(package.read('manifest.json'))['version']
xpi=root/'dist'/('Feed-Friendly-'+version+'.xpi')

class Quiet(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    timeout=15
    def handle_one_request(self):
        # A browser may drop an idle HTTP/1.1 connection while we wait for its next request.
        self.raw_requestline=None
        try:super().handle_one_request()
        except ConnectionError:
            if self.raw_requestline:raise
            self.close_connection=True
    def log_message(self,*args):pass
    def reply(self,data=b'',kind='application/json',status=200,headers=None):
        self.send_response(status)
        self.send_header('Content-Type',kind)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Content-Type-Options','nosniff')
        for k,v in (headers or {}).items():self.send_header(k,v)
        self.end_headers()
        self.wfile.write(data)

def run_server(handler,port=0):
    class Local(ThreadingHTTPServer):
        request_queue_size=64
        def handle_error(self,request,client_address):
            # Never include a request, address or traceback in a persistent log.
            self.rejected=True
    server=Local(('127.0.0.1',port),handler)
    server.origin='http://127.0.0.1:'+str(server.server_port)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    return server

def client(executable):
    spec=importlib.util.spec_from_file_location('isolated',Path(__file__).with_name('zen.py'))
    z=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(z)
    z.exe=str(executable)
    return z

def state(z):
    return z.js("return browser.storage.local.get(null)")

def send(z,command,**fields):
    result=z.js("return browser.runtime.sendMessage(arguments[0])",dict(op='syncLab',command=command,**fields))
    assert result and 'error' not in result,(command,result)
    return result.get('value')

def save(z,terms):
    result=z.js("""return browser.storage.local.get('preferences').then(({preferences:p})=>{
        p.state.shared.blocklist=arguments[0];
        return browser.runtime.sendMessage({op:'save',...p});
    })""",terms)
    assert result.get('saved'),result
    send(z,'status')

def wait_for(fn,timeout=15):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        if fn():return
        time.sleep(.18)
    raise AssertionError('State did not converge')

def words(z):
    return state(z)['preferences']['state']['shared']['blocklist']

def click(z,label):
    expr="Array.from(document.querySelectorAll('button')).find(b=>b.innerText==="+json.dumps(label)+"&&!b.disabled&&b.getClientRects().length)"
    z.wait(expr)
    z.js(expr+'.click()')

def expect(z,text):z.wait('document.body.innerText.includes('+json.dumps(text)+')')

def switch(z,tab):z.rpc('WebDriver:SwitchToWindow',handle=tab)

def tabs(z):return z.rpc('WebDriver:GetWindowHandles')

def prefs(z):
    z.wait("document.querySelector('.sync-prefs')")
    z.js("document.querySelector('.sync-prefs').open=true")

def outcome(z,title):
    expect(z,title)
    z.wait("!document.querySelector('.sync').hasAttribute('aria-busy')")
    # Replay the storage notification that can arrive after the command response.
    z.js("document.querySelector('.sync').dispatchEvent(new CustomEvent('syncNotice'))")
    send(z,'status')
    assert z.js('''const box=document.querySelector('.sync-result'),main=document.querySelector('main');
        return !!box && box===document.activeElement && box.getAttribute('role')==='status' &&
            box.getBoundingClientRect().bottom<=main.getBoundingClientRect().bottom &&
            main.scrollTop===0 && main.scrollWidth<=main.clientWidth+1 && box.innerText.includes(arguments[0])''',title)

def keyword(z,word):
    click(z,'Keywords')
    z.js("""const t=document.querySelector('textarea');t.value=arguments[0];
        t.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#save').click()""",word)
    wait_for(lambda:state(z).get('preferences'))
    z.wait("!document.querySelector('main').inert")
    click(z,'Sync')

def sync_tab(z):
    wait_for(lambda:len(tabs(z))>1)
    z.rpc('WebDriver:SwitchToWindow',handle=tabs(z)[-1])
    z.wait("location.hash==='#view=Sync'")
