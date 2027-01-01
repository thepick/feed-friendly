"""Real options pages, synthetic rules and one disposable profile across two launches."""
import types
from unittest.mock import patch
import zen
from ui import *

def choose(names):
    click('#chooseSites')
    for key in ['reddit','bluesky','inoreader','x']:
        selector='#siteChoices input[value='+key+']'
        if query("return q(arguments[0]).checked",selector)!=(key in names):
            click(selector)
    assert query("return q('#applySites').disabled")== (not names)
    if not names:
        assert query("return !!q('#menuError').textContent")
        click('#cancelSites')
    else:
        click('#applySites')
        wait("!document.querySelector('#sitePicker').open")

def sites():
    return query("return all('.site-tabs button').map(b=>b.dataset.site)")
def selected():
    return query("return q('.site-tabs [aria-pressed=true]').dataset.site")
def commit():
    before=store()
    click('#save')
    wait("!document.querySelector('#save').inert")
    assert store()==before+1

def run():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        fake=types.SimpleNamespace(TemporaryDirectory=lambda **kw:contextlib.nullcontext(folder))
        with patch.object(zen,'tempfile',fake), session():
            size(1554,870)
            go(url+'options.html')
            wait('document.querySelector(".site-tabs")')
            assert selected()=='shared' and len(sites())==5
            choose([])
            assert len(sites())==5 and store()==0
            field('.keywords textarea','launch')
            click('[data-site=inoreader]')
            field('.keywords textarea','weekly roundup')
            field('.keywords .list:last-child textarea','rocket launch')
            field('.trial input','A night rocket launch')
            click('.trial button')
            assert query("return q('.keyword-result').textContent.includes('Visible on Inoreader')")
            click('.keyword-result button')
            assert query("return document.activeElement.value")=='rocket launch'
            click('[data-site=x]')
            field('.keywords textarea','\n'.join('test '+str(i) for i in range(1010)))
            click('[data-site=reddit]')
            click('[data-site=x]')
            click('.page button:last-child')
            assert query("return q('.keywords textarea').value.startsWith('test 1000')")
            field('.keywords textarea','extra phrase')
            click('[data-site=shared]')
            click('[data-site=x]')
            assert query("return q('.keywords textarea').value")=='extra phrase'
            choose(['reddit'])
            assert sites()==['shared','reddit'] and store()==0
            assert query("return q('.trial select').value")=='reddit'
            click('[data-site=reddit]')
            field('.keywords textarea','ticket resale')
            commit()
            current=js("return browser.storage.local.get('preferences').then(r=>r.preferences.state)")
            assert current['x']['blocklist']==['test '+str(i) for i in range(1000)]+['extra phrase']
            assert current['inoreader']['allowlist']==['rocket launch']
            assert current['reddit']['blocklist']==['ticket resale'] and current['shared']['blocklist']==['launch']
            shot('reddit-only')
            for name in ['Sources','Layout']:
                view(name)
                assert query("return all('#site option').map(o=>o.value)")==['reddit']
            view('Regex')
            query("btn('Add pattern').click()")
            assert query("return Array.from(q('.rule select').options).map(o=>o.value)") == ['shared','reddit']
            # Do not save a new pattern.
            query("btn('Remove').click()")
            view('Keywords')
            handles=rpc('WebDriver:GetWindowHandles')
            js("return browser.runtime.sendMessage({op:'options',site:'x',view:'Keywords',jump:{name:'x',key:'blocklist',index:1000,revision:1}})")
            time.sleep(.5)
            new=next(h for h in rpc('WebDriver:GetWindowHandles') if h not in handles)
            rpc('WebDriver:SwitchToWindow',handle=new)
            wait("document.activeElement.tagName==='TEXTAREA'")
            assert selected()=='x' and query("return document.activeElement.value")=='extra phrase'
            click('[data-site=shared]')
            assert sites()==['shared','reddit']
            click('[data-site=reddit]')
            query("q('.keywords textarea').focus()")
            field('.keywords textarea','alpha\n')
            js("return browser.storage.local.set({hiddenSites:['reddit']})")
            time.sleep(.25)
            assert selected()=='reddit' and query("return document.activeElement.value")=='alpha\n'
            field('.keywords textarea','alpha\nbeta')
            commit()
            assert js("return browser.storage.local.get('preferences').then(r=>r.preferences.state.reddit.blocklist)")==['alpha','beta']
            choose(['reddit'])
            assert store()==2
        with patch.object(zen,'tempfile',fake), session(dark=True):
            size(1554,870)
            go(url+'options.html')
            wait('document.querySelector(".site-tabs")')
            assert sites()==['shared','reddit'] and store()==2
            click('[data-site=reddit]')
            shot('reddit-only-dark')
            assert query("return q('.keywords textarea').value")=='alpha\nbeta'
            choose(['reddit','bluesky','inoreader','x'])
            assert len(sites())==5 and store()==2
            click('[data-site=inoreader]')
            assert query("return q('.keywords .list:last-child textarea').value")=='rocket launch'
            size(590,825)
            measure()
            click('#chooseSites')
            assert query("return q('dialog').scrollWidth<=q('dialog').clientWidth")
            print('Site visibility, paging, drafts, tester, jumps, menu updates and restart passed.')

if __name__=='__main__':run()
