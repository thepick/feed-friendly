"""Private, disposable browser profiles. No real authorization, tokens or cloud traffic."""
import base64, contextlib, hashlib, json, sys, tempfile, zipfile
from pathlib import Path
from urllib.parse import parse_qs,urlsplit,urlencode
from dropbox_helpers import click,expect,keyword,prefs,outcome,client,save,send,state,words,wait_for,tabs
from dropbox_helpers import xpi,assemble,sync_tab,Quiet,run_server

ID='feed-friendly-dropbox-v1@private.local'
CLIENT='fixture-client'
SCOPE='files.content.read files.content.write'
FILE='/feed-friendly-private-v1.json'
DATA=['authenticationInfo','personallyIdentifyingInfo','websiteContent']

class Dropbox(Quiet):
    def respond(self,obj,status=200,meta=None):
        headers={'Access-Control-Allow-Origin':self.headers.get('Origin','*'),
            'Access-Control-Allow-Headers':'Authorization, Content-Type, Dropbox-API-Arg',
            'Access-Control-Expose-Headers':'Dropbox-API-Result','Access-Control-Allow-Methods':'POST, OPTIONS'}
        if meta:headers['Dropbox-API-Result']=json.dumps(meta)
        self.reply(obj if isinstance(obj,bytes) else json.dumps(obj).encode(),status=status,headers=headers)
    def do_OPTIONS(self):self.respond(b'')
    def do_GET(self):
        u=urlsplit(self.path)
        assert u.path=='/authorize'
        q=parse_qs(u.query)
        assert q['client_id']==[CLIENT] and q['redirect_uri']==[self.server.redirect]
        assert q['scope']==[SCOPE] and q['code_challenge_method']==['S256']
        assert q['response_type']==['code'] and q['token_access_type']==['online']
        assert 'client_secret' not in q and 'code_verifier' not in q
        state=q['state'][0]
        code='fixture-'+state
        self.server.requests[code]=q['code_challenge'][0]
        mode=self.server.mode
        response={'state':'mismatch' if mode=='state' else state,'code':code}
        if mode=='deny':response=dict(state=state,error='access_denied')
        if mode=='duplicate':response['state']=[state,state]
        return self.reply(status=302,headers={'Location':self.server.redirect+'?'+urlencode(response,doseq=True)})
    def do_POST(self):
        db=self.server
        body=self.rfile.read(int(self.headers.get('Content-Length',0)))
        assert self.headers.get('Origin') in db.extensions and 'Referer' not in self.headers
        if self.path=='/token':
            q=parse_qs(body.decode())
            assert q['client_id']==[CLIENT] and 'client_secret' not in q and q['redirect_uri']==[db.redirect]
            assert q['grant_type']==['authorization_code']
            digest=hashlib.sha256(q['code_verifier'][0].encode()).digest()
            assert base64.urlsafe_b64encode(digest).decode().rstrip('=')==db.requests.pop(q['code'][0])
            db.exchanges+=1
            if db.mode=='reject':return self.respond({'error':'invalid_client'},400)
            key='b' if db.mode=='wrong' else 'a'
            return self.respond(dict(token_type='bearer',expires_in=3600,scope='wrong' if db.mode=='scope' else 'files.metadata.read '+SCOPE+' account_info.read',
                account_id=None if db.mode=='unknown' else 'dbid:'+key,access_token='SYNTHETIC-'+key))
        assert self.headers['Authorization'] in ('Bearer SYNTHETIC-a','Bearer SYNTHETIC-b')
        key=self.headers['Authorization'][-1]
        args=json.loads(self.headers['Dropbox-API-Arg'])
        assert args['path']==FILE
        current=db.files.get(key)
        if db.mode=='revoked':return self.respond({},401)
        if self.path=='/2/files/download':
            assert not body
            if not current:return self.respond({'error':{'.tag':'path','path':{'.tag':'not_found'}}},409)
            return self.respond(current[1],meta=current[0])
        assert self.path=='/2/files/upload' and args['strict_conflict'] and not args['autorename']
        assert self.headers['Content-Type']=='application/octet-stream'
        assert args['mode']==({'.tag':'update','update':current[0]['rev']} if current else 'add')
        if db.mode=='conflict':
            return self.respond({'error':{'.tag':'path','path':{'reason':{'.tag':'conflict'}}}},409)
        assert b'SYNTHETIC-' not in body and b'dbid:' not in body
        assert 'layouts' not in json.loads(json.loads(body)['text'])
        db.writes+=1
        meta=dict(path_lower=FILE,rev=f'{db.writes:012x}',size=len(body))
        db.files[key]=(meta,body)
        self.respond(meta)

def fixture(pkg,origin):
    with zipfile.ZipFile(pkg) as z:files={k:z.read(k).decode() for k in z.namelist()}
    manifest=json.loads(files['manifest.json'])
    assert manifest['browser_specific_settings']['gecko']['id']==ID
    assert 'identity' in manifest['permissions'] and '127.0.0.1' not in files['manifest.json']
    assert 'launchWebAuthFlow' in files['options.js'] and 'fetch(' not in files['options.js']
    assert all(k not in ''.join(files.values()) for k in ['client_secret','googleapis.com','accounts.google.com','googleExchange('])
    manifest['browser_specific_settings']['gecko']['data_collection_permissions'].pop('optional')
    csp=manifest['content_security_policy']
    csp['extension_pages']=csp['extension_pages'].replace('https://api.dropboxapi.com https://content.dropboxapi.com',origin)
    files['manifest.json']=json.dumps(manifest)
    files['background.js']=files['background.js'].replace('https://api.dropboxapi.com/oauth2/token',origin+'/token').replace(
        'https://content.dropboxapi.com',origin).replace('const SYNC_DATA='+json.dumps(DATA)+';','const SYNC_DATA=[];')
    files['options.js']=files['options.js'].replace('https://www.dropbox.com/oauth2/authorize',origin+'/authorize').replace(
        json.dumps(dict(dropbox=True,simulated=False,data=DATA,client=CLIENT)),json.dumps(dict(dropbox=True,simulated=True,data=[],client=CLIENT)))
    with zipfile.ZipFile(pkg,'w') as z:
        for k,v in files.items():z.writestr(k,v)

def synced(z):
    expect(z,'Synced with simulated Dropbox')
    z.wait("!document.querySelector('.sync').hasAttribute('aria-busy')")
    assert 'SYNTHETIC-' not in json.dumps(state(z))
    assert z.js("return document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth+1")

def check(a,b,db):
    sign='Sign in with Dropbox'
    for i,z in enumerate((a,b)):
        z.size(540 if i else 1080,850)
        sync_tab(z)
        expect(z,sign)
        keyword(z,'orchid' if i else 'sunflower')
        expect(z,sign)
        z.shot('dropbox-login-'+Path(z.exe).stem)
        old=tabs(z)
        for mode,reason in [('state','didn’t match'),('deny','wasn’t granted'),('duplicate','didn’t match'),
                            ('scope','expected access'),('unknown','expected access'),('reject','rejected this sign-in')]:
            before=db.exchanges
            db.mode=mode
            click(z,sign)
            expect(z,reason)
            assert db.exchanges==before+int(mode in ('scope','unknown','reject')) and db.writes==i
            if mode in ('scope','unknown','reject'):click(z,'Try again')
        db.mode='ok'
        click(z,sign)
        expect(z,'Review first sync')
        assert db.writes==i
        z.shot('dropbox-review-'+Path(z.exe).stem)
        if i:
            click(z,'Merge')
            click(z,'Merge and sync')
            outcome(z,'Settings merged')
        else:
            db.mode='conflict'
            click(z,'Save to Dropbox')
            expect(z,'Dropbox changed')
            assert not db.files
            click(z,'Back to Sync')
            db.mode='ok'
            click(z,sign)
            click(z,'Save to Dropbox')
        synced(z)
        assert old==tabs(z)
        z.shot('dropbox-synced-'+Path(z.exe).stem)
        print(Path(z.exe).stem,'sign-in, state, PKCE, first review and readback passed',flush=True)
    send(a,'refresh')
    assert set(words(a))==set(words(b))=={'orchid','sunflower'}
    for z,peer,word in ((a,b,'iris'),(b,a,'rose')):
        total=db.writes
        save(z,words(z)+[word])
        wait_for(lambda:db.writes>total)
        send(peer,'refresh')
        wait_for(lambda:word in words(peer))
        assert set(words(z))==set(words(peer))
        assert len(send(z,'history'))==1
        db.mode='revoked'
        send(z,'refresh')
        expect(z,'Sync paused')
        db.mode='wrong'
        click(z,sign)
        expect(z,'Different account')
        assert not z.js("return browser.storage.session.get('dropboxAccess').then(d=>!!d.dropboxAccess)")
        click(z,'Try again')
        db.mode='ok'
        click(z,sign)
        synced(z)
    for z in (a,b):
        prefs(z)
        click(z,'Disconnect')
        click(z,'Keep changes on this device')
        expect(z,'Disconnected from Dropbox')
        assert not send(z,'status')['connected']
        assert not state(z).get('dropboxCheckpoint')
        old=state(z)['pilotSync']
        db.mode='wrong'
        for _ in range(2):
            click(z,sign)
            expect(z,'This is a different account')
            assert 'b' not in db.files
            z.shot('dropbox-switch-'+Path(z.exe).stem)
            click(z,'Cancel')
            expect(z,sign)
            assert 'b' not in db.files and state(z)['pilotSync']==old
    original=db.files['a']
    click(b,sign)
    expect(b,'This is a different account')
    assert 'b' not in db.files
    click(b,'Save to Dropbox')
    synced(b)
    assert db.files['a']==original
    assert state(b)['dropboxCheckpoint']['account']=='dropbox:dbid:b'
    snapshot=json.loads(db.files['b'][1])
    assert snapshot['history']==[] and json.loads(snapshot['text'])['rules']['shared']['blocklist']==words(b)
    assert not getattr(db,'rejected',False)
    print('Two-way saves, merge, daily backup, revoked access, wrong account, disconnect, cancel and retry passed.')

def run(zen,firefox):
    a,b=client(zen),client(firefox)
    a.ident=b.ident=ID
    with tempfile.TemporaryDirectory() as folder,contextlib.ExitStack() as stack:
        db=run_server(Dropbox)
        stack.callback(db.server_close);stack.callback(db.shutdown)
        db.extensions={z.url.rstrip('/') for z in (a,b)}
        db.files={};db.requests={};db.exchanges=0;db.writes=0
        pkg=Path(folder)/'private.xpi'
        assemble(xpi,pkg,dropbox=CLIENT)
        urls=[]
        for z in (a,b):
            with z.session(pkg):
                sync_tab(z)
                expect(z,'Enable Dropbox sync')
                urls.append(z.js("return browser.identity.getRedirectURL()"))
                print(Path(z.exe).stem,urls[-1],flush=True)
                reply=z.js("return browser.runtime.sendMessage({op:'syncLab',command:'open',grant:{}})")
                assert 'Grant optional' in reply['error']
        assert urls[0]==urls[1] and urls[0].startswith('https://')
        db.redirect=urls[0]
        print('Unmodified manifest requires consent on both browsers.',flush=True)
        fixture(pkg,db.origin)
        with a.session(pkg),b.session(pkg,dark=True):check(a,b,db)

if __name__=='__main__':run(*sys.argv[1:])
