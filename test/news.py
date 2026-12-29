"""When every loaded News article matches, offer a reversible way to read it."""
from sites import *
origins['reddit']='https://www.reddit.com/news/'
notice="document.querySelector('[data-ff-ui=news]')"
def keys(*values):
    rpc('WebDriver:PerformActions',actions=[dict(type='key',id='kbd',actions=[
        dict(type=kind,value=v) for v in values for kind in ['keyDown','keyUp']])])
    time.sleep(.4)
tab,enter,esc='\ue004','\ue007','\ue00c'
with fixtures() as (target,base),session(target):
    size(1600,880);go(url+'options.html');rules()
    view('Layout');field('#site','reddit');click('.check input');click('#save')
    wait("!document.querySelector('#save').inert");assert store()==2
    first=rpc('WebDriver:GetWindowHandle')['value']
    old=rpc('WebDriver:GetWindowHandles');tid=open_fixture(base+'reddit')
    last=next(h for h in rpc('WebDriver:GetWindowHandles') if h not in old)
    def message_news(op):
        rpc('WebDriver:SwitchToWindow',handle=first)
        status=js("return browser.tabs.sendMessage(arguments[0],{op:arguments[1]})",tid,op)
        rpc('WebDriver:SwitchToWindow',handle=last)
        return status
    assert message_news('status')['count']==2
    assert not js('return !!'+notice)
    js("""const feed=document.querySelector('shreddit-feed');
       window.allowed=document.querySelector('#p3').cloneNode(true);
       for(const card of feed.querySelectorAll('article:not(.ff-filtered)'))card.remove();
       feed.querySelector('article.ff-filtered').insertAdjacentHTML('beforeend','<form method=get></form>');
       feed.insertAdjacentHTML('beforeend','<span id="end-of-feed-tracker"></span>')""")
    wait(notice+"?.dataset.state==='end'");shot('news-empty')
    js("document.querySelector('shreddit-feed').insertAdjacentHTML('beforeend','<faceplate-partial method=get></faceplate-partial>')")
    wait(notice+"?.dataset.state==='pending'");shot('news-loading')
    js("document.querySelector('faceplate-partial').remove()")
    wait(notice+"?.dataset.state==='end'")
    js("document.querySelector('shreddit-feed').append(allowed)")
    wait('!'+notice);js('allowed.remove()');wait(notice)
    assert message_news('toggle')['paused'];wait('!'+notice)
    assert not message_news('toggle')['paused'];wait(notice)
    js("history.pushState(null,'','/comments/abc/title/')")
    wait('!'+notice)
    js('history.back()');wait(notice)
    js("document.querySelector('shreddit-feed').replaceWith(document.querySelector('shreddit-feed').cloneNode(true))")
    wait(notice+"?.nextElementSibling===document.querySelector('shreddit-feed')")
    time.sleep(.6)
    keys(tab,tab,enter)
    wait("!document.querySelector('.ff-filtered') && !"+notice)
    assert message_news('status')['count']==0
    message_news('toggle');message_news('toggle');wait(notice)
    js("document.activeElement.blur();window.getSelection().removeAllRanges()")
    keys(tab,enter);shot('news-review')
    keys(tab,enter,esc)
    wait("document.querySelectorAll('.ff-filtered').length===1 && !"+notice)
    assert message_news('status')['count']==1
    message_news('toggle');message_news('toggle');wait(notice)
    js("document.activeElement.blur();window.getSelection().removeAllRanges()")
    keys(tab,tab,enter)
    wait("!document.querySelector('.ff-filtered') && !"+notice)
    assert message_news('status')['count']==0
    message_news('toggle');message_news('toggle');wait(notice)
    js("document.activeElement.blur();window.getSelection().removeAllRanges()")
    keys(tab,tab,tab,enter)
    time.sleep(1.5)
    wait("performance.getEntriesByType('navigation')[0]?.type==='reload' && document.querySelector('#p3') && document.querySelectorAll('.ff-filtered').length===2")
    assert not js('return !!'+notice)
    rpc('WebDriver:SwitchToWindow',handle=first)
    assert store()==2
    print('News empty, new arrivals, pause/resume, navigation, replacement, review and one-time display passed')
