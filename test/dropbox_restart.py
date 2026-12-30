"""Restart real browsers in disposable profiles. No connection to the user's session."""
import contextlib, sys, tempfile, types
from pathlib import Path
from dropbox_reliability import (status,SIGN,ID,client,package,run_server,Faults,healthy,
    sync_tab,keyword,expect,click,save,send,words,state,remote,has_token,sign)

def run(exe):
    z=client(exe)
    z.ident=ID
    name=Path(exe).stem
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder, contextlib.ExitStack() as stack:
        profile=Path(folder)/'ephemeral-profile'
        profile.mkdir()
        # Keep this one throwaway profile across two launches of the existing fixture.
        z.tempfile=types.SimpleNamespace(TemporaryDirectory=lambda **kwargs:contextlib.nullcontext(str(profile)))
        db=run_server(Faults)
        stack.callback(db.server_close);stack.callback(db.shutdown)
        db.extensions={z.url.rstrip('/')}
        db.files={};db.requests={};db.exchanges=db.writes=db.calls=0
        db.mode='ok'
        pkg=package(folder,db)
        with z.session(pkg):
            sync_tab(z)
            db.redirect=z.js("return browser.identity.getRedirectURL()")
            expect(z,SIGN)
            keyword(z,'basil')
            click(z,SIGN)
            click(z,'Save to Dropbox')
            healthy(z)
            previous=state(z)['dropboxCheckpoint']
            db.mode='unavailable'
            save(z,['basil','mint'])
            status(z,'offline')
            assert words(z)==['basil','mint'] and remote(db)==['basil']
            assert has_token(z)
        db.mode='ok'
        before=(db.writes,db.calls,db.exchanges)
        with z.session(pkg):
            from dropbox_helpers import tabs,switch
            from time import sleep
            for _ in range(15):
                for handle in reversed(tabs(z)):
                    switch(z,handle)
                    if z.js("return location.protocol==='moz-extension:' && location.hash==='#view=Sync'"):break
                else:
                    sleep(.25)
                    continue
                break
            else:
                z.go(z.url+'options.html#view=Sync')
            expect(z,SIGN)
            s=state(z)
            assert s['dropboxCheckpoint']==previous
            assert not has_token(z) and 'SYNTHETIC-' not in str(s)
            assert before==(db.writes,db.calls,db.exchanges)
            local=s.get('preferences',{}).get('state',{}).get('shared',{}).get('blocklist')
            active=bool(s.get('pilotSync',{}).get('active'))
            print(name,'reinstalled after quit: offline draft persisted',local==['basil','mint'],
                'binding retained',active,'token absent, no automatic transfers',flush=True)
            click(z,SIGN)
            if active:
                healthy(z)
                assert remote(db)==words(z)==['basil','mint']
            else:
                expect(z,'Review first sync')
                assert remote(db)==['basil'] and db.writes==before[0]
                click(z,'Use Dropbox copy')
                click(z,'Use Dropbox settings')
                healthy(z)
                assert words(z)==remote(db)==['basil']
            print(name,'reconnected; cloud and local rules:',words(z),flush=True)
            assert not getattr(db,'rejected',False)
        return local==['basil','mint'] and active
if __name__=='__main__':
    if len(sys.argv)!=3:sys.exit('Usage: dropbox_restart.py ZEN_EXE FIREFOX_EXE')
    results=[run(exe) for exe in sys.argv[1:]]
    if not all(results):sys.exit('Temporary extension restart did not retain every offline edit or account binding.')
