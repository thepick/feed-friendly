"""Private fault injection on real disposable Zen/Firefox instances, no real cloud or profile."""
import contextlib, hashlib, io, json, re, sys, tempfile, time, zipfile
from pathlib import Path
from dropbox_roundtrip import (ID,CLIENT,Dropbox,assemble,xpi,client,fixture,run_server,sync_tab,
    synced,prefs,click,expect,keyword,save,send,state,words,wait_for)
from dropbox_helpers import PACKAGE
SIGN='Sign in with Dropbox'

class Faults(Dropbox):
    def do_POST(self):
        db=self.server
        if self.path.startswith('/2/files/'):
            db.calls+=1
        if self.path=='/2/files/download' and db.mode=='unavailable':
            return self.respond({},503)
        if self.path=='/2/files/download' and db.mode=='throttled':
            return self.reply(b'{}',status=429,headers={'Retry-After':'3',
                'Access-Control-Allow-Origin':self.headers['Origin'],'Access-Control-Expose-Headers':'Retry-After'})
        super().do_POST()
    def respond(self,obj,status=200,meta=None):
        if self.command=='POST' and self.path=='/token' and status==200 and self.server.mode=='short':
            obj['expires_in']=37  # Production clock stops transfers 30 s early.
        if self.command=='POST' and self.path=='/2/files/upload' and status==200 and self.server.mode=='lost':
            self.server.mode='ok'  # Commit succeeded but the client cannot see the receipt.
            return super().respond({},503)
        super().respond(obj,status,meta)

def package(folder,db):
    # Compare uncompressed entries, since each build embeds fresh zip timestamps.
    with zipfile.ZipFile(PACKAGE) as z:
        raw={n:z.read(n) for n in z.namelist()}
        key=json.loads(re.search(rb'const DROPBOX_KEY=("[a-zA-Z0-9_-]+");',raw['background.js'])[1])
    buf=io.BytesIO()
    assemble(xpi,buf,dropbox=key)
    with zipfile.ZipFile(buf) as z:
        assert raw=={n:z.read(n) for n in z.namelist()}
    print('Verified package against sources:',hashlib.sha256(PACKAGE.read_bytes()).hexdigest(),flush=True)
    pkg=Path(folder)/'reliability.xpi'
    assemble(xpi,pkg,dropbox=CLIENT)
    fixture(pkg,db.origin)
    with zipfile.ZipFile(pkg) as z:
        s=z.read('background.js')+z.read('options.js')
        assert key==CLIENT or key.encode() not in s
        assert b'https://content.dropboxapi.com' not in s
        assert b'https://www.dropbox.com/oauth2/authorize' not in s and b'https://api.dropboxapi.com' not in s
        assert db.origin.encode() in s
    return pkg

def read_cloud(db):
    return json.loads(db.files['a'][1])

def remote(db):
    return json.loads(read_cloud(db)['text'])['rules']['shared']['blocklist']

def replace_blob(db,body):
    meta=dict(db.files['a'][0],size=len(body),rev='ee0000000000')
    db.files['a']=(meta,body)

def has_token(z):
    return z.js("return browser.storage.session.get('dropboxAccess').then(s=>!!s.dropboxAccess)")

def status(z,expected):
    wait_for(lambda:state(z).get('pilotSync',{}).get('status')==expected)
    assert send(z,'status')['status']==expected

def pause(z):
    status(z,'expired')
    expect(z,'Sync paused')
    assert not has_token(z) and 'SYNTHETIC-' not in json.dumps(state(z))

def healthy(z):
    status(z,'current')
    synced(z)
    assert has_token(z)

def sign(z):
    click(z,SIGN)
    healthy(z)

def verify_pair(a,b,db,expected):
    for z in (a,b):
        send(z,'refresh')
        healthy(z)
    assert words(a)==words(b)==remote(db)==expected,(words(a),words(b),remote(db),expected)

def check(a,b,db):
    for i,z in enumerate((a,b)):
        z.size(540 if i else 1080,850)
        sync_tab(z)
        url=z.js("return browser.identity.getRedirectURL()")
        assert url.startswith('https://') and (not i or db.redirect==url)
        db.redirect=url
        expect(z,SIGN)
        keyword(z,'sunflower')
        db.mode='short'
        click(z,SIGN)
        expect(z,'Review first sync')
        if i:
            click(z,'Use Dropbox copy')
            click(z,'Use Dropbox settings')
        else:click(z,'Save to Dropbox')
        healthy(z)
        baseline=(db.calls,db.writes,db.files['a'])
        # Poll storage only, so the extension's own timer must actually expire.
        wait_for(lambda:state(z)['pilotSync']['status']=='expired',timeout=18)
        pause(z)
        z.shot('reliability-expired-'+Path(z.exe).stem)
        assert baseline==(db.calls,db.writes,db.files['a'])
        print('PASS',Path(z.exe).stem,'timer paused without a sync request, cleared token and retained settings',flush=True)
    before=(db.calls,db.writes,db.files['a'])
    save(a,['sunflower','iris'])
    save(b,['sunflower','rose'])
    assert (db.calls,db.writes,db.files['a'])==before
    for z in (a,b):
        db.mode='wrong'
        click(z,SIGN)
        expect(z,'Different account')
        assert not has_token(z) and (db.calls,db.writes,db.files['a'])==before
        click(z,'Try again')
    db.mode='ok'
    for z in (a,b):sign(z)
    verify_pair(a,b,db,['sunflower','iris','rose'])
    assert 'b' not in db.files
    print('PASS offline saves, wrong-account refusal without file requests, correct reconnect, compatible edits',flush=True)
    db.mode='revoked'
    send(b,'refresh')
    pause(b)
    db.mode='ok'
    save(b,['bluebell'])
    save(a,['daffodil'])
    healthy(a)
    assert remote(db)==['daffodil']
    snapshot=db.files['a']
    click(b,SIGN)
    status(b,'review')
    expect(b,'Your settings conflict')
    assert words(b)==['bluebell'] and db.files['a']==snapshot
    click(b,'Review changes')
    expect(b,'Choose which copy')
    b.shot('reliability-conflict-firefox')
    click(b,'Cancel')
    expect(b,'Your settings conflict')
    assert db.files['a']==snapshot and words(b)==['bluebell']
    click(b,'Review changes')
    click(b,'Use this device')
    save(a,['daffodil','tulip'])
    healthy(a)
    snapshot=db.files['a']
    click(b,'Save to Dropbox')
    expect(b,'Settings changed. Review again.')
    assert db.files['a']==snapshot and words(b)==['bluebell']
    click(b,'Back to Sync')
    click(b,'Review changes')
    click(b,'Use Dropbox copy')
    click(b,'Use Dropbox settings')
    healthy(b)
    assert state(b)['pilotRecovery']['state']['shared']['blocklist']==['bluebell']
    verify_pair(a,b,db,['daffodil','tulip'])
    print('PASS 401, incompatible replacements, cancel, stale review refused, confirmed resolution and local recovery copy',flush=True)
    db.mode='lost'
    cnt=db.writes
    save(a,['daffodil','tulip','daisy'])
    status(a,'offline')
    assert db.writes==cnt+1 and remote(db)==words(a),(cnt,db.writes,remote(db),words(a))
    verify_pair(a,b,db,['daffodil','tulip','daisy'])
    assert db.writes==cnt+1
    print('PASS lost upload acknowledgment, readback recovered without duplicate upload',flush=True)
    db.mode='throttled'
    save(b,['marigold'])
    status(b,'pending')
    calls=db.calls
    send(b,'refresh')
    assert db.calls==calls and words(b)==['marigold'] and remote(db)!=words(b)
    db.mode='ok'
    wait_for(lambda:time.time()*1000>state(b)['pilotSync']['retryAt']+100)
    verify_pair(b,a,db,['marigold'])
    print('PASS throttled local edit, early retry blocked and eventual convergence',flush=True)
    hist=read_cloud(db)['history']
    assert len(hist)==1 and json.loads(hist[0]['text'])['rules']['shared']['blocklist']==['sunflower']
    original=db.files['a']
    click(a,'Backup history')
    click(a,'Review backup')
    expect(a,'Restore backup')
    a.shot('reliability-backup-zen')
    click(a,'Cancel')
    healthy(a)
    assert db.files['a']==original and words(a)==['marigold']
    click(a,'Backup history')
    click(a,'Review backup')
    click(a,'Restore backup')
    expect(a,'Backup restored')
    verify_pair(a,b,db,['sunflower'])
    assert state(a)['pilotRecovery']['state']['shared']['blocklist']==['marigold']
    assert len(read_cloud(db)['history'])==1
    print('PASS daily backup holds first pre-edit state, cancel, restore from Zen to Firefox, prior local state retained',flush=True)
    save(a,['lotus'])
    verify_pair(a,b,db,['lotus'])
    original=db.files.pop('a')
    count=db.writes
    send(a,'refresh')
    status(a,'missing')
    assert not db.files and db.writes==count and words(a)==['lotus']
    db.files['a']=original
    replace_blob(db,b'{')
    send(a,'refresh')
    status(a,'unreadable')
    expect(a,'Dropbox file could not be read')
    expect(a,'Review local copy')
    assert db.writes==count and words(a)==['lotus']
    reply=a.js("return browser.runtime.sendMessage({op:'syncLab',command:'history'})")
    assert reply.get('error')
    print('PASS missing and truncated files leave local settings intact; truncated file has no usable embedded history',flush=True)
    db.files['a']=original
    copy=read_cloud(db)
    copy['text']='{"version":999}'
    replace_blob(db,json.dumps(copy).encode())
    broken=db.files['a']
    send(b,'refresh')
    status(b,'damaged')
    click(b,'Backup history')
    click(b,'Review backup')
    click(b,'Restore here and stop sync')
    expect(b,'Backup restored on this device')
    assert not send(b,'status')['active'] and not has_token(b)
    assert words(b)==['sunflower'] and state(b)['pilotRecovery']['state']['shared']['blocklist']==['lotus']
    assert db.files['a']==broken and db.writes==count
    print('PASS damaged current settings with intact history, Firefox restored locally, disconnected, no cloud overwrite',flush=True)
    db.files['a']=original
    send(a,'refresh')
    healthy(a)
    assert words(a)==['lotus'] and db.files['a']==original
    assert not getattr(db,'rejected',False)

def run(zen,firefox):
    a,b=client(zen),client(firefox)
    a.ident=b.ident=ID
    with tempfile.TemporaryDirectory() as folder,contextlib.ExitStack() as stack:
        db=run_server(Faults)
        stack.callback(db.server_close);stack.callback(db.shutdown)
        db.extensions={z.url.rstrip('/') for z in (a,b)}
        db.files={};db.requests={};db.exchanges=db.writes=db.calls=0
        pkg=package(folder,db)
        with a.session(pkg),b.session(pkg,dark=True):check(a,b,db)
        print('PASS private reliability browser suite',flush=True)

if __name__=='__main__':run(*sys.argv[1:])
