"""Exercise the actual Reddit grid with live browser geometry, no site data."""
from zen import *
with session():
    size(1820,980)
    go('about:blank')
    data=js("""const redditCSS=arguments[0],siteFor=()=>'reddit';
    """+Path('src/chronology.js').read_text('utf8')+Path('src/reddit-columns.js').read_text('utf8')+"""
    return (async()=>{
      document.body.innerHTML='<style>body{margin:0}shreddit-app,shreddit-feed,article,shreddit-post{display:block}article{padding:7px;border:1px solid} .ff-filtered{display:none!important}</style><shreddit-app><shreddit-feed></shreddit-feed></shreddit-app>';
      const feed=document.querySelector('shreddit-feed'),cards=[];
      for(let i=0;i<90;i++){
        const el=document.createElement('article');
        el.innerHTML='<shreddit-post id="t3_'+i+'" style="height:'+(240+i%7*15)+'px"><button>Read</button></shreddit-post>';
        cards.push(el);feed.append(el);
      }
      cards[80].firstChild.append(document.createElement('video'));
      const last=cards.at(-1),rect=n=>n.getBoundingClientRect();
      const grid=redditColumns({maxNumOfColumns:3,minColumnWidth:450,maxColumnWidth:732,maxContWidth:732});
      const settle=async()=>{for(let i=0;i<9;i++)await new Promise(r=>requestAnimationFrame(r))};
      const bad=[],deferred=n=>getComputedStyle(n).contentVisibility==='auto';
      function geometry(name){
        const bottom=new Map();
        for(const el of cards){
          if(!el.isConnected||el.classList.contains('ff-filtered'))continue;
          const r=rect(el);
          if(Math.abs(r.top-(bottom.get(r.x)??rect(feed).top))>1)bad.push(name+' gap');
          if(r.bottom>0&&r.top<innerHeight&&deferred(el))bad.push(name+' visible');
          bottom.set(r.x,r.bottom);
        }
        if(bottom.size!==3||Math.abs(Math.max(...bottom.values())-rect(feed).bottom)>1)bad.push(name+' height');
      }
      await settle();geometry('start');
      const y=rect(last).top,h=rect(feed).height;
      const count=cards.filter(deferred).length;
      const skipped=cards.filter(n=>deferred(n)&&!n.firstChild.checkVisibility({contentVisibilityAuto:true})).length;
      if(!skipped)bad.push('no skipped rendering');
      if(!count||!deferred(last))bad.push('no offscreen deferral');
      if(deferred(cards[80]))bad.push('video');
      last.querySelector('button').focus({preventScroll:true});await settle();
      if(deferred(last))bad.push('focus');
      last.querySelector('button').blur();
      scrollTo(0,document.body.scrollHeight);await settle();geometry('down');
      if(Math.abs(rect(last).top+scrollY-y)>1||Math.abs(rect(feed).height-h)>1)bad.push('jump');
      // A late load above us must be accounted for before we scroll back
      // across the 1200px margin. Measure actual motion in the viewport.
      scrollTo(0,1800);await settle();
      cards[1].firstChild.style.height='470px';await settle();
      const anchor=cards.find(n=>rect(n).x===rect(cards[1]).x&&rect(n).top>=0&&rect(n).top<innerHeight);
      const before=rect(anchor).top;
      scrollBy(0,-400);await settle();
      if(Math.abs(rect(anchor).top-before-400)>1)bad.push('late growth jump on return');
      cards[2].classList.add('ff-filtered');grid.schedule(cards[2]);await settle();
      if(deferred(cards[2])||cards[2].offsetHeight)bad.push('hidden');
      scrollTo(0,0);await settle();geometry('back');
      if(rect(cards[1]).height!==486)bad.push('late resize');
      cards[2].classList.remove('ff-filtered');grid.schedule();await settle();geometry('show');
      last.remove();await settle();
      if(deferred(last))bad.push('detached');
      grid.close();await settle();
      if(cards.some(n=>deferred(n)||n.classList.contains('ffr-card')||n.style.cssText.includes('--ffr-')))bad.push('cleanup');
      return {count,skipped,bad:[...new Set(bad)]};
    })()""",Path('src/reddit-columns.css').read_text('utf8'))
    print(data)
    assert not data['bad']
