"""Private recovery UI and storage tests on the packaged Dropbox variant in disposable profiles."""
import contextlib,json,sys,tempfile
from pathlib import Path
from dropbox_reliability import (SIGN,ID,client,package,run_server,Faults,healthy,
    sync_tab,keyword,expect,click,save,send,words,state,remote,read_cloud,replace_blob,
    has_token,status,pause,wait_for,prefs)

class RecoveryFaults(Faults):
    def do_POST(self):
        if self.server.mode=='full' and self.path=='/2/files/upload':
            self.rfile.read(int(self.headers['Content-Length']))
            return self.respond({'error':{'.tag':'path','path':{'reason':{'.tag':'insufficient_space'}}}},409)
        super().do_POST()

def error(z,command,**args):
    result=z.js("return browser.runtime.sendMessage(arguments[0])",dict(op='syncLab',command=command,**args))
    assert result.get('error'),command
    return result['error']

def fit(z):
    z.wait("!document.querySelector('.sync').hasAttribute('aria-busy')")
    assert z.js("return ['main','body','.sync'].every(s=>{const e=document.querySelector(s);return e.scrollWidth<=e.clientWidth+1})")

def copy_of(z):
    c=state(z)['dropboxCheckpoint']
    assert c['account']=='dropbox:dbid:a' and c['time']>0
    data=json.loads(c['text'])
    assert 'layouts' not in data and 'SYNTHETIC-' not in str(c)
    return data['rules']['shared']['blocklist']

def open_test(z,db):
    sync_tab(z)
    db.redirect=z.js("return browser.identity.getRedirectURL()")
    assert db.redirect.startswith('https://')
    expect(z,SIGN)
    keyword(z,'basil')
    click(z,SIGN)
    click(z,'Save to Dropbox')
    healthy(z)
    assert copy_of(z)==['basil']

def exercise(z,db,name):
    open_test(z,db)
    db.mode='full'
    save(z,['mint'])
    status(z,'full')
    expect(z,'Dropbox is full')
    assert copy_of(z)==['basil'] and remote(db)==['basil'] and words(z)==['mint']
    db.mode='ok'
    send(z,'refresh')
    healthy(z)
    assert copy_of(z)==['mint'] and remote(db)==['mint']
    good=read_cloud(db)
    assert len(good['history'])==1
    ts=good['history'][0]['time']
    # Unreadable today, expired nonsense in a prior week, valid current settings.
    # The valid daily snapshot remains a separate, reviewable date.
    damaged=read_cloud(db)
    entry=damaged['history'][0]
    damaged['history'].extend([dict(time=ts-86400000,until=entry['until']-1,text='{'),
        dict(time=ts-86400000*50,until=entry['until']-50,text='{')])
    replace_blob(db,json.dumps(damaged).encode())
    old=db.files['a']
    before=db.writes
    send(z,'refresh')
    status(z,'historyDamage')
    expect(z,'A daily backup is unreadable')
    save(z,['local'])
    status(z,'historyDamage')
    assert words(z)==['local'] and copy_of(z)==['mint'] and db.files['a']==old
    click(z,'Backup history')
    expect(z,'1 unreadable backup was skipped.')
    fit(z)
    z.shot('recovery-mixed-'+name)
    assert send(z,'history')==[ts]
    click(z,'Review backup')
    expect(z,'Restore here and stop sync')
    expect(z,'basil')
    click(z,'Cancel')
    click(z,'Backup history')
    click(z,'Review repair')
    expect(z,'Remove unreadable entries')
    fit(z)
    assert z.js('return document.activeElement.innerText')=='Cancel'
    click(z,'Cancel')
    assert db.files['a']==old and db.writes==before
    click(z,'Review repair')
    expect(z,'Remove unreadable entries')
    db.files['a']=(dict(old[0],rev='aa0000000001'),old[1])
    click(z,'Remove unreadable entries')
    expect(z,'Dropbox changed')
    assert db.writes==before and words(z)==['local']
    click(z,'Back to Sync')
    click(z,'Backup history')
    click(z,'Review repair')
    click(z,'Remove unreadable entries')
    expect(z,'Backup history repaired')
    assert db.writes==before+1 and remote(db)==['mint'] and words(z)==['local']
    assert read_cloud(db)['history']==good['history']
    # Rolling back the cloud externally may require review of missing ancestry.
    send(z,'refresh')
    status(z,'missing')
    click(z,'Review changes')
    click(z,'Use Dropbox copy')
    click(z,'Use Dropbox settings')
    healthy(z)
    assert words(z)==['mint'] and copy_of(z)==['mint']
    print('PASS',name,'quarantine, preview, cancel, stale repair blocked, confirmed repair retained current and valid backup',flush=True)
    saved=state(z)['dropboxCheckpoint']
    db.files.pop('a')
    send(z,'refresh')
    status(z,'missing')
    prefs(z)
    expect(z,'Review local copy')
    db.files['a']=old
    replace_blob(db,b'{')
    broken=db.files['a']
    count=db.writes
    send(z,'refresh')
    status(z,'unreadable')
    expect(z,'Dropbox file could not be read')
    assert words(z)==['mint'] and state(z)['dropboxCheckpoint']==saved
    z.shot('recovery-truncated-'+name)
    # An account mismatch, a malformed copy, and a changed local revision all fail closed.
    def setcopy(value):
        z.js("return browser.storage.local.set({dropboxCheckpoint:arguments[0]})",value)
    setcopy(None)
    assert 'No recovery copy' in error(z,'reviewLocal')
    setcopy(dict(saved,account='dropbox:dbid:b'))
    assert 'No recovery copy' in error(z,'reviewLocal')
    setcopy(dict(saved,text='{'))
    assert 'unreadable' in error(z,'reviewLocal')
    setcopy(saved)
    p=send(z,'reviewLocal')
    save(z,['local'])
    status(z,'unreadable')
    assert 'changed' in error(z,'restoreLocal',id=p['id'])
    p=send(z,'reviewLocal')
    setcopy(dict(saved,time=saved['time']+100))
    assert 'changed' in error(z,'restoreLocal',id=p['id'])
    setcopy(saved)
    assert db.files['a']==broken and db.writes==count and words(z)==['local']
    click(z,'Review local copy')
    expect(z,'Review local recovery copy')
    fit(z)
    z.shot('recovery-preview-'+name)
    click(z,'Cancel')
    assert words(z)==['local'] and db.writes==count
    send(z,'close')
    pause(z)
    calls=db.calls
    click(z,'Review local copy')
    expect(z,'Review local recovery copy')
    click(z,'Restore here and stop sync')
    expect(z,'Local copy restored. Sync is off.')
    fit(z)
    assert not send(z,'status')['active'] and not has_token(z)
    assert words(z)==['mint'] and state(z)['pilotRecovery']['state']['shared']['blocklist']==['local']
    assert not state(z).get('dropboxCheckpoint')
    assert db.calls==calls and db.writes==count and db.files['a']==broken
    print('PASS',name,'missing/truncated file, stale previews, wrong owner, corrupt local copy, expired offline restore with no cloud calls, undo saved',flush=True)
    # A disconnected browser can still reach intact backups when the cloud's latest settings are damaged.
    bad=json.loads(good['text'])
    bad['rules']['shared']['patterns']=[dict(action='block',field='any',pattern='[',enabled=True)]
    good['text']=json.dumps(bad)
    replace_blob(db,json.dumps(good).encode())
    broken=db.files['a']
    click(z,SIGN)
    expect(z,'The current Dropbox settings are damaged')
    z.rpc('WebDriver:Refresh')
    expect(z,'The current Dropbox settings are damaged')
    click(z,'Review backup')
    click(z,'Restore here and stop sync')
    expect(z,'Backup restored on this device')
    assert words(z)==['basil'] and not has_token(z)
    assert state(z)['pilotRecovery']['state']['shared']['blocklist']==['mint']
    assert db.files['a']==broken and db.writes==count and not getattr(db,'rejected',False)
    print('PASS',name,'cloud-only recovery after disconnect, no overwrite',flush=True)

def run(exe):
    z=client(exe)
    z.ident=ID
    name=Path(exe).stem
    with tempfile.TemporaryDirectory() as folder,contextlib.ExitStack() as stack:
        db=run_server(RecoveryFaults)
        stack.callback(db.server_close);stack.callback(db.shutdown)
        db.extensions={z.url.rstrip('/')}
        db.files={};db.requests={};db.exchanges=db.writes=db.calls=0
        db.mode='ok'
        pkg=package(folder,db)
        with z.session(pkg,dark=name=='firefox'):
            z.size(540 if name=='firefox' else 1080,850)
            exercise(z,db,name)
if __name__=='__main__':
    if len(sys.argv)!=3:sys.exit('Usage: dropbox_recovery.py ZEN_EXE FIREFOX_EXE')
    for exe in sys.argv[1:]:run(exe)
