"""Real alarm and lost response testing using the loopback server in a disposable profile."""
import contextlib, json, sys, tempfile, time
from pathlib import Path
from dropbox_reliability import (SIGN,ID,client,package,run_server,Faults,healthy,
    sync_tab,keyword,expect,click,save,send,words,state,remote,read_cloud,replace_blob,status,pause,sign,wait_for,prefs)

def run(exe):
    z=client(exe)
    z.ident=ID
    with tempfile.TemporaryDirectory() as folder,contextlib.ExitStack() as stack:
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
            keyword(z,'mint')
            click(z,SIGN)
            click(z,'Save to Dropbox')
            healthy(z)
            db.mode='throttled'
            save(z,['mint','sage'])
            status(z,'pending')
            wait=state(z)['pilotSync']['delay']
            assert wait==1 and remote(db)==['mint'] and db.writes==1
            db.mode='ok'
            start=time.monotonic()
            print('Waiting for actual deferred retry with no Sync now or further local saves',flush=True)
            # Leave the extension view entirely; poll only the independent mock server.
            z.go('about:blank')
            wait_for(lambda:db.writes>=2,timeout=100)
            elapsed=time.monotonic()-start
            assert db.writes==2 and remote(db)==['mint','sage']
            z.go(z.url+'options.html#view=Sync')
            healthy(z)
            assert words(z)==remote(db)
            print('PASS',Path(exe).stem,'automatic retry without options page after',round(elapsed,1),'seconds',flush=True)
            # Force a sign-in while edits are pending, lose the first upload reply and
            # restart the session once more. The receipt check must not duplicate it.
            db.mode='revoked'
            send(z,'refresh')
            pause(z)
            save(z,['mint','sage','thyme'])
            db.mode='lost'
            click(z,SIGN)
            status(z,'offline')
            assert db.writes==3 and remote(db)==words(z)
            send(z,'close')
            pause(z)
            sign(z)
            assert db.writes==3 and words(z)==remote(db)==['mint','sage','thyme']
            assert not getattr(db,'rejected',False)
            print('PASS reconnect after lost upload acknowledgment, no duplicate write',flush=True)
            original=db.files['a']
            before=db.writes
            data=read_cloud(db)
            assert len(data['history'])==1
            older=dict(data['history'][0])
            older.update(time=older['time']-40*86400000,until=older['until']-40,text='{')
            data['history'].append(older)
            # This synthetic write is a descendant of the last confirmed revision.
            data['parents'].insert(0,original[0]['rev'])
            replace_blob(db,json.dumps(data).encode())
            assert remote(db)==words(z)
            send(z,'refresh')
            healthy(z)
            prefs(z)
            click(z,'Backup history')
            expect(z,'Review backup')
            assert len(send(z,'history'))==1
            assert words(z)==['mint','sage','thyme'] and db.writes==before
            z.shot('reliability-history-valid-'+Path(exe).stem)
            db.files['a']=original
            click(z,'Back to Sync')
            send(z,'refresh')
            # Reverting to the old revision must trigger the independent rollback guard.
            status(z,'missing')
            assert len(send(z,'history'))==1 and db.writes==before and not getattr(db,'rejected',False)
            print('PASS malformed expired entry ignored, valid history available without cloud writes',flush=True)
if __name__=='__main__':run(sys.argv[1])
