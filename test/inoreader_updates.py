"""Exercise the Inoreader observer in a disposable Zen profile."""
from sites import *

pages['inoreader']='''<!doctype html><div id="reader_pane">
<div class="ar article_magazine" data-aid="1">
<a class="article_title_link" href="https://example.org/story">Clouds</a>
<div class="article_magazine_content"><img alt=""><span>Valley</span></div>
<a id="by">Weather</a><a id="other" class="article_author">Journal</a></div>
<div class="ar article_magazine" data-aid="2"><a class="article_title_link">Weather</a></div></div>'''

def measured(target):
    path=target.with_name('counted.xpi')
    with zipfile.ZipFile(target) as src,zipfile.ZipFile(path,'w') as out:
        for name in src.namelist():
            data=src.read(name)
            if name=='content.js':
                code=data.decode()
                marker='function readCard(node){'
                assert code.count(marker)==1
                data=code.replace(marker,"""let reads=0;
                    document.addEventListener('read-count',()=>document.documentElement.dataset.reads=reads);
                    function readCard(node){reads++;""").encode()
            out.writestr(name,data)
    return path

def count():
    return js("document.dispatchEvent(new Event('read-count'));return Number(document.documentElement.dataset.reads)")

def change(code,hidden):
    js("""const row=document.querySelector('.ar'),img=row.querySelector('img'),
        by=document.querySelector('#by'),other=document.querySelector('#other');"""+code)
    wait("document.querySelector('.ar').offsetHeight"+("===0" if hidden else ">0"))

with fixtures() as (target,base),session(measured(target)):
    go(url+'options.html')
    rules()
    go(base+'inoreader')
    wait("document.querySelectorAll('.ar.ff-filtered').length===1 && document.querySelector('.ar').offsetHeight>0")
    time.sleep(.3)
    before=count()
    assert before>=4
    change("""row.classList.add('article_unreaded');
        img.src='data:image/png;base64,broken';
        img.setAttribute('srcset','');
        for(const type of ['load','error'])img.dispatchEvent(new Event(type));""",False)
    wait("document.querySelector('.ar img').complete")
    time.sleep(.35)
    assert count()==before, (before,count())
    for marker in ["by.rel='author'","by.className='article_author_name'","by.className='article_author'"]:
        change(marker,True)
        change("by.removeAttribute('rel');by.className=''",False)
    change("by.className='article_author_name';other.className=''",True)
    change("by.textContent='Journal'",False)
    change("by.textContent='Weather';img.removeAttribute('src')",True)
    change("row.setAttribute('role','dialog')",False)
    change("row.removeAttribute('role')",True)
    change("row.dataset.aid='3';by.className=''",False)
    change("img.alt='Weather';img.src='data:image/png;base64,broken'",True)
    change("img.removeAttribute('alt');img.removeAttribute('srcset')",False)
    change("row.querySelector('span').textContent='Weather'",True)
    change("row.querySelector('span').textContent='Valley'",False)
    assert js("return document.querySelectorAll('.ar.ff-filtered').length===1 && document.querySelector('.ar').classList.contains('article_unreaded')")
    print('PASS Inoreader image-only updates, author markers, text, alt, dialog, row reuse and read state')
    # Schedule a page task before the observer runs. It must get a turn before
    # all 32 worker slots fill, even when literal decisions take microtasks.
    first=js("""const done=arguments[0],pane=document.querySelector('#reader_pane');
        function reads(){
            document.dispatchEvent(new Event('read-count'));
            return Number(document.documentElement.dataset.reads);
        }
        const before=reads();
        const rows=Array.from({length:73},(_,i)=>{
            const row=document.createElement('div');
            row.className='ar article_magazine';
            row.dataset.aid=String(i+100);
            row.innerHTML='<a class="article_title_link">'+(i%2?'Weather':'Valley')+'</a>';
            return row;
        });
        for(const i of [4,32,64])rows[i].firstChild.textContent='Snow leopard';
        for(const i of [5,33,65])rows[i].firstChild.textContent='Weather science';
        setTimeout(()=>{
            const delta=reads()-before;
            rows[0].firstChild.textContent='Weather';
            rows[1].firstChild.textContent='Valley';
            rows[39].remove();
            rows[41].setAttribute('role','dialog');
            rows[55].firstChild.textContent='Valley';
            rows[56].firstChild.textContent='Weather';
            pane.prepend(rows[71]);
            done(delta);
        },0);
        pane.append(...rows);""",asyn=True)
    print('Inoreader card reads before page timer',first,flush=True)
    assert 0 < first <= 8,first
    expected=[100+i for i in range(73) if (i%2 and i not in (1,5,33,39,41,55,65)) or i in (0,4,32,56,64)]
    actual="""Array.from(document.querySelectorAll('.ar.ff-filtered'),r=>Number(r.dataset.aid))
        .filter(id=>id>=100).sort((a,b)=>a-b)"""
    wait("JSON.stringify("+actual+")==='"+json.dumps(expected,separators=(',',':'))+"'")
    time.sleep(.25)
    assert js('return '+actual)==expected
    assert js("return document.querySelectorAll('.ar').length")==74
    print('PASS Inoreader yields, completes across batch boundaries and handles concurrent changes')
