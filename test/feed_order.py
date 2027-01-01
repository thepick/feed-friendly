"""Exercise real layout settings and deliberately nonchronological feeds in Zen."""
from sites import *
ages=[7,3,6,1,5,2,8,4,10,9]
for i,h in enumerate(ages):
    link=f'<a href="/profile/writer{i}.test/post/{i}" data-tooltip="January 1, 2027 at {h}:00 PM">time</a>'
    marker=f'<a href="/profile/writer{i}.test/post/{i}">now</a>'
    assert marker in pages['bluesky']
    pages['bluesky']=pages['bluesky'].replace(marker,link)
    pages['reddit']=pages['reddit'].replace(f'id="t3_item{i}"',f'id="t3_item{i}" created-timestamp="2027-01-01T{h:02}:00:00Z"')
origins['reddit']='https://www.reddit.com/r/popular/'
# The timeline key is newer than the embedded original on reposts. Use large
# neighboring IDs to catch numeric truncation and accidental lexicographic order.
pages['columns']+='''<script>
const nativeRows=[...document.querySelectorAll('li[data-key^=tweet-]')];
for(const [i,r] of nativeRows.entries()){
 const id='20100000000000000'+String(i+1).padStart(2,'0');
 r.dataset.key='tweet-'+id;
 const n=r.firstElementChild;
 n.style.minHeight=[720,175,325,215,500,192,415,185][i%8]+'px';
 n.dataset.href='/Writer/status/'+(i===5?'1990000000000000000':id);
 n.querySelectorAll('a')[1].href=n.dataset.href;
 if(i===5)n.insertAdjacentHTML('afterbegin','<article><a href="/Other">Reposted</a></article>');
}
</script>'''
def observe():
    return js("""const q=document.querySelectorAll('article.ffr-card,.ffb-item,li[data-ffx-cell]');
        return [...q].map((n,i)=>{let el=n.tagName==='LI'?n.firstElementChild:n;
            const b=el.getBoundingClientRect();return [b.left,b.top+scrollY,b.bottom+scrollY]})""")
def check(first,n):
    wait("document.querySelectorAll('article.ffr-card,.ffb-item,li[data-ffx-cell]').length==="+str(n))
    time.sleep(.4)
    boxes=observe()
    assert len(set(b[0] for b in boxes))>=2
    assert min(range(n),key=lambda i:(boxes[i][1],boxes[i][0]))==first,boxes
    for col in set(b[0] for b in boxes):
        sequence=sorted(b for b in boxes if b[0]==col)
        assert all(a[2]<=b[1]+1 for a,b in zip(sequence,sequence[1:])),boxes
    return boxes
with fixtures() as (target,base),session(target):
    size(2170,1050)
    go(url+'options.html');wait('document.querySelector("textarea")')
    opt=rpc('WebDriver:GetWindowHandle')['value']
    def switch(handle):rpc('WebDriver:SwitchToWindow',handle=handle)
    def save():
        click('#save');wait("!document.querySelector('#save').inert");time.sleep(.35)
    for site,path,n,first in [('reddit','reddit',10,8),('bluesky','bluesky',10,8),('x','columns',16,5)]:
        view('Layout');field('#site',site);click('.check input')
        assert query("return all('main .check input').length===2 && all('main .check input')[1].checked")
        if site=='x':field('main select','3')
        save()
        shot('order-'+site)
        old=rpc('WebDriver:GetWindowHandles')
        open_fixture(base+path)
        tab=next(h for h in rpc('WebDriver:GetWindowHandles') if h not in old)
        switch(tab)
        boxes=check(first,n)
        if site=='bluesky':
            # Verify the identity and date guards independently of column heights.
            assert js(Path('src/lists.js').read_text('utf8')+'\n'+Path('src/bluesky.js').read_text('utf8')+"""
                const read=blueskyReader().chronology,post=document.getElementById('p0').cloneNode(true);
                const a=post.querySelector('a');
                if(!read(post))return false;
                a.dataset.tooltip='September 03, 2026 at 04:05 am';
                if(read(post)?.time!==new Date(2026,8,3,4,5).getTime())return false;
                a.dataset.tooltip='4m';if(read(post))return false;
                a.innerHTML='<time datetime="2026-10-04T03:00:00Z"></time>';
                if(read(post)?.time!==Date.UTC(2026,9,4,3))return false;
                a.href='/profile/someone.test/post/0';if(read(post))return false;
                a.href='/profile/writer0.test/post/0';
                const context=document.createElement('div');post.append(context);
                for(const marker of ['repostReason','pinnedPost','postContext']){
                    context.dataset.testid=marker;if(read(post))return false;
                }
                context.dataset.testid='quotePost';context.append(a);
                return !read(post);
            """)
            js("""let rows=document.querySelectorAll('.ffb-item');
                let copy=rows[0].cloneNode(true);copy.className='';copy.removeAttribute('style');
                copy.querySelector('[data-tooltip]').href='/profile/writer0.test/post/zzz';
                rows[0].parentNode.append(copy);""")
            time.sleep(.6)
            assert observe()[:n]==boxes
            js("document.querySelectorAll('.ffb-item')[10].remove()")
        if site=='x':
            js("""document.querySelector('[data-key=recommend]').hidden=true;
                const ul=document.querySelector('ul');
                ul.parentElement.style.height='auto';ul.parentElement.style.overflow='visible';
                ul.style.minHeight='12000px';rebase(2100);scrollTo(0,2100)""")
            time.sleep(.6)
            js("""window.boxes=()=>Object.fromEntries([...document.querySelectorAll('li[data-ffx-cell]')].map(r=>{
                const b=r.firstElementChild.getBoundingClientRect();return [r.dataset.key,[b.x,b.y+scrollY]]}));
                window.before=boxes();window.burst={frames:0,compared:0,drift:0};
                requestAnimationFrame(function tick(){
                    for(const [k,[x,y]] of Object.entries(boxes())){
                        burst.drift=Math.max(burst.drift,Math.abs(before[k][0]-x),Math.abs(before[k][1]-y));
                        burst.compared++;
                    }
                    if(burst.frames===120){burst.done=true;return}
                    const down=burst.frames++%12<6;
                    window.scrollBy(0,down?35:-35);slidePrefix(down);
                    requestAnimationFrame(tick);
                })""")
            wait('burst.done')
            burst=js('return burst')
            print('Sorted X remounts',burst,flush=True)
            assert burst['compared']>1000 and burst['drift']<=2,burst
            assert js('return Math.abs(scrollY-2100)<=1')
            js('slidePrefix(true);scrollTo(0,2850)')
            time.sleep(.5)
            js("""window.reading=boxes();window.growing=document.querySelector('li[data-index="4"]');
                growing.firstElementChild.style.minHeight='340px'""")
            time.sleep(.5)
            change=js("""const after=boxes();return Math.max(...Object.keys(reading)
                .filter(k=>reading[k][1]>=scrollY && reading[k][1]<scrollY+innerHeight)
                .map(k=>Math.abs(after[k][1]-reading[k][1])))""")
            print('Sorted partial window, visible drift after offscreen growth',change,flush=True)
            assert change is not None and change<=2,change
            js("growing.firstElementChild.style.minHeight='215px';slidePrefix(false)")
            js('rebase(0);scrollTo(0,0)');time.sleep(.5)
            check(first,n)
        switch(opt)
        query("all('main .check input')[1].click()");save()
        switch(tab);check(0,n)
        switch(opt);go(url+'options.html');wait('document.querySelector("textarea")')
        view('Layout');field('#site',site)
        assert not query("return all('main .check input')[1].checked")
        query("all('main .check input')[1].click()");save()
        switch(tab);check(first,n)
        rpc('WebDriver:CloseWindow');switch(opt)
        print(site,'chronology, bounds, original order, persistence and re-enable passed',flush=True)
    field('#site','inoreader')
    assert query("return all('main .check input').length===1 && q('main').innerText.includes('Oldest first')")
