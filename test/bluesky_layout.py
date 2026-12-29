"""Center single attachments without moving the post, its text or a gallery."""
from sites import *

with fixtures() as (target,base),session(target):
    size(1950,950)
    go(url+'options.html')
    rules()
    view('Layout');field('#site','bluesky');click('.check input');click('#save')
    wait("!document.querySelector('#save').inert");assert store()==2
    old=rpc('WebDriver:GetWindowHandles')
    open_fixture(base+'bluesky')
    rpc('WebDriver:SwitchToWindow',handle=next(h for h in rpc('WebDriver:GetWindowHandles') if h not in old))
    js(r"""
        const style=document.createElement('style');
        style.textContent='[data-list-row],.body{display:flex;flex-direction:column} .media{height:180px;display:flex} button,img{width:100%;height:100%;padding:0;border:none} img{object-fit:contain;background:#a8cee0}';
        document.head.append(style);
        const photo='<div style="height: 100%; aspect-ratio: 0.6"><button><img alt="" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\'/%3E"></button></div>';
        const player='<div style="height: 100%; aspect-ratio: 0.6"><div style="position:relative;height:100%"><figure style="position:absolute;inset:0;margin:0"><video style="width:100%;height:100%"></video></figure><button>Play</button></div></div>';
        for(const i of [1,3,4,5,6]){
            const post=document.querySelector('#p'+i);
            if(i===3)post.style.maxWidth='245px';
            const media=i===5?photo+photo:i===6?'<div style="width:100%"></div>':i===4?player:photo;
            post.insertAdjacentHTML('beforeend','<div class="body" data-testid="contentHider-post"><div class="media" style="flex-direction: row">'+media+'</div></div>');
        }
    """)
    def measure(n):
        wait("document.querySelectorAll('.ffb-item').length===10")
        time.sleep(.45)
        data=js("""
            const q=s=>document.querySelector(s),r=e=>e.getBoundingClientRect();
            const bounds=e=>{const a=r(e),p=r(e.parentElement);return [a.width,a.x-p.x,p.right-a.right]};
            return {cols:new Set([...document.querySelectorAll('.ffb-item:not(.ffb-empty)')].map(e=>r(e).x)).size,
             posts:[1,3,4].map(i=>bounds(q('#p'+i))), photos:[1,3,4,5,6].map(i=>bounds(q('#p'+i+' .media>div'))),
             text:getComputedStyle(q('#p3 [data-testid=postText]')).textAlign,
             hidden:document.querySelectorAll('.ffb-empty').length,fit:getComputedStyle(q('#p1 img')).objectFit};
        """)
        print(data,flush=True)
        assert data['cols']==n and data['hidden']==2
        assert data['text'] in ('start','left') and data['fit']=='contain'
        assert data['posts'][1][0]==245 and data['photos'][3][1]==0
        assert data['photos'][4][1:]==[0,0]
        assert all(abs(w-108)<1 for w,l,r in data['photos'][:4])
        assert all(abs(l-r)<1 for w,l,r in data['photos'][:3])
        assert data['posts'][1][1]==19 and data['posts'][1][2]>19
        assert data['posts'][0][1:]==[19,19]
    measure(3)
    # Each row's geometry stays local even when a long thread grows.
    js("""const post=document.querySelector('#p1'),row=post.closest('.ffb-item');
        for(const key of ['--ffb-x','--ffb-y','--ffb-width','--ffb-height']){
          if(!getComputedStyle(key==='--ffb-height'?row.parentElement:row).getPropertyValue(key)||
             getComputedStyle(post).getPropertyValue(key))throw Error('geometry leaked '+key);
        }
        post.insertAdjacentHTML('beforeend','<div id="late" style="height:360px"></div>');""")
    time.sleep(.6)
    assert js("""const bottoms=new Map();
        for(const row of document.querySelectorAll('.ffb-item:not(.ffb-empty)')){
          const b=row.getBoundingClientRect();
          if((bottoms.get(b.left)??-Infinity)>b.top+1)return false;
          bottoms.set(b.left,b.bottom);
        }
        return bottoms.size===3;""")
    js("document.querySelector('#late').remove()")
    size(950,900);wait('innerWidth<800 && !document.querySelector(".ffb-item")')
    assert js("return getComputedStyle(document.querySelector('#p1 .media>div')).marginLeft")=='0px'
    size(1950,950);measure(3)
