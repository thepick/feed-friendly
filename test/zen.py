"""Local Zen integration only. Never attaches to an existing profile."""
import json,sys,socket,tempfile,subprocess,os,time,base64,uuid,contextlib,zipfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
os.chdir(root)
exe=os.getenv('FEED_BROWSER',r'C:\Program Files\Zen Browser\zen.exe')
xpi=max(Path('dist').glob('*.xpi'),key=lambda p:p.stat().st_mtime).resolve()
uid=str(uuid.uuid4())
url='moz-extension://'+uid+'/'
ident='feed-friendly@private.local'
def rpc(method,**params):
    global seq
    seq+=1
    payload=json.dumps([0,seq,method,params]).encode()
    conn.sendall(str(len(payload)).encode()+b':'+payload)
    result=receive()
    if result[2]:raise RuntimeError(str(result[2])[:500])
    return result[3]
def receive():
    length=b''
    while True:
        char=stream.read(1)
        if not char:raise EOFError
        if char==b':':break
        length+=char
    return json.loads(stream.read(int(length)))
def js(script,*args,asyn=False):
    return rpc('WebDriver:Execute'+('Async' if asyn else '')+'Script',script=script,args=args,newSandbox=True,sandbox=None,line=1,filename='tests')['value']
def go(name):
    if name.startswith(url):
        rpc('Marionette:SetContext',value='chrome')
        try:
            js("const p=WebExtensionPolicy.getByID(arguments[0]); window.gBrowser.selectedBrowser.loadURI(Services.io.newURI(p.getURL(arguments[1])),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});",ident,name[len(url):])
        finally:rpc('Marionette:SetContext',value='content')
        time.sleep(.7)
    else:rpc('WebDriver:Navigate',url=name)
    time.sleep(.28)
def wait(expr):
    for i in range(70):
        if js('return !!('+expr+')'):return
        time.sleep(.08)
    raise AssertionError(expr+' '+js('return document.title+" "+document.body.innerText.slice(-140)'))
def shot(name):
    pic=rpc('WebDriver:TakeScreenshot',full=False)['value']
    (Path('dist')/(name+'.png')).write_bytes(base64.b64decode(pic))
def size(w,h):
    rpc('WebDriver:SetWindowRect',width=w,height=h)
    time.sleep(.16)
@contextlib.contextmanager
def session(addon=xpi,dark=False,downloads=None):
    global seq,conn,stream
    seq=0
    with tempfile.TemporaryDirectory(prefix='friendly-zen-',ignore_cleanup_errors=True) as temp:
        profile=Path(temp)
        with socket.socket() as s:
            s.bind(('127.0.0.1',0));port=s.getsockname()[1]
        prefs={'marionette.port':port,'browser.shell.checkDefaultBrowser':False,'browser.startup.page':0,
            'browser.startup.homepage':'about:blank','browser.aboutwelcome.enabled':False,'zen.welcome-screen.seen':True,
            'layout.css.devPixelsPerPx':'1.0','ui.systemUsesDarkTheme':int(dark),
            'extensions.webextensions.uuids':json.dumps({ident:uid})}
        if downloads:
            prefs.update({'browser.download.folderList':2,'browser.download.dir':str(downloads),
                'browser.download.useDownloadDir':True,'browser.helperApps.neverAsk.saveToDisk':'application/json,text/csv'})
        (profile/'user.js').write_text(''.join('user_pref('+json.dumps(k)+','+json.dumps(v)+');\n' for k,v in prefs.items()))
        with (Path('dist')/(Path(sys.argv[0]).stem+'-zen-run.log')).open('w') as log:
            proc=subprocess.Popen([exe,'--remote-allow-system-access','-headless','-no-remote','-profile',temp,'-marionette'],stdout=log,stderr=log,env={**os.environ,'MOZ_REMOTE_ALLOW_SYSTEM_ACCESS':'1','MOZ_HEADLESS':'1'})
            try:
                for i in range(125):
                    if proc.poll() is not None:raise RuntimeError('Zen stopped')
                    try:conn=socket.create_connection(('127.0.0.1',port),.35);break
                    except OSError:time.sleep(.12)
                else:raise TimeoutError('No test session')
                conn.settimeout(35);stream=conn.makefile('rb')
                receive()
                result=rpc('WebDriver:NewSession',capabilities={'alwaysMatch':{}})
                print(result['capabilities']['browserVersion'],rpc('Addon:Install',path=str(addon),temporary=True),flush=True)
                yield
            finally:
                try:rpc('Marionette:Quit',flags=['eForceQuit'])
                except Exception:pass
                try:proc.wait(timeout=8)
                except subprocess.TimeoutExpired:proc.terminate();proc.wait()
if __name__=='__main__':
    with session():
        size(1260,890)
        go(url+'options.html')
        print(js("return [document.body.innerText.slice(0,350),typeof browser,innerWidth,innerHeight]"))
        shot('first')
