"""Compare two own XPIs in one disposable Zen session on a local synthetic feed.
Usage: python test/scroll.py path-to-baseline.xpi [pairs] [modes...]
Results: dist/scroll.jsonl. Each row records one run. No browsing data is used.
"""
from pathlib import Path
import sys
baseline=Path(sys.argv[1]).resolve()
from sites import *
pairs=int(sys.argv[2]) if len(sys.argv)>2 else 5
modes=sys.argv[3:] or ['gridfilter','grid','filter','plain']
origins['reddit']='https://www.reddit.com/r/popular/'
pages['reddit']='''<!doctype html><meta charset="utf-8"><style>body{margin:0;font:16px sans-serif}
shreddit-app,shreddit-feed,shreddit-post,faceplate-partial,article{display:block}
article{box-sizing:border-box;padding:6px}aside{position:fixed;right:1px}
.virtualized-placeholder{height:170px}</style><aside></aside>
<shreddit-app><main><shreddit-feed></shreddit-feed></main></shreddit-app>'''
def instrument(source,key):
    with zipfile.ZipFile(source) as z: code=z.read('content.js').decode()
    def edit(old,new):
        nonlocal code
        assert code.count(old)==1,old
        code=code.replace(old,new)
    edit("'use strict';","""'use strict';
    const [variant,mode]=window.location.hash.slice(1).split('-');
    if(variant!=='"""+key+"""')return;
    const location=new URL(mode.startsWith('news')?'https://www.reddit.com/news/':'https://www.reddit.com/r/popular/');
    const perf={grid:[],mut:[],read:[],sort:[]};
    function timed(name,fn){const start=performance.now();try{return fn()}finally{perf[name].push(performance.now()-start)}}""")
    edit('frame = null; if (!closed) layout();',"frame = null; if (!closed) timed('grid',layout);")
    edit('const observer = new MutationObserver(records => {\n        if(arrivals && records.some',"const observer = new MutationObserver(records => timed('mut',()=>{\n        if(arrivals && records.some")
    edit('    });\n    function imageChanged(event)', '    }));\n    function imageChanged(event)')
    edit('card: findPost, read, remember, outgoing','card: findPost, read:n=>timed(\'read\',()=>read(n)), remember, outgoing')
    if 'function feedOrder(' in code:
        edit('function feedOrder(slots,prior,prefix){',"""function feedOrder(slots,prior,prefix){
            return timed('sort',()=>computeOrder(slots,prior,prefix));
        }
        function computeOrder(slots,prior,prefix){""")
    start=code.rindex('loadCandidateWasm();')
    return code[:start]+Path('test/scroll.js').read_text(encoding='utf8')+'\n})();\n'
with fixtures() as (fixture,base):
    target=fixture.with_name('scroll.xpi')
    with zipfile.ZipFile(fixture) as z, zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED) as dest:
        for n in z.namelist():
            data=z.read(n)
            if n=='content.js':
                data=instrument(baseline,'base')+instrument(xpi,'new')
                subprocess.run(['node','--check'],input=data.encode(),check=True)
            dest.writestr(n,data)
    with session(target),Path('dist/scroll.jsonl').open('w') as log:
        size(1820,980)
        def run(key,mode,i):
            for attempt in range(3):
                try:
                    go(base+'reddit#'+key+'-'+mode)
                    break
                except RuntimeError as err:
                    if attempt==2 or 'netReset' not in str(err):raise
                    go('about:blank')
            for j in range(150):
                result=js('return document.body?.dataset.result')
                if result:break
                time.sleep(.08)
            assert result,(key,mode,js('return document.title'))
            row=dict(build=key,mode=mode,pair=i,**json.loads(result))
            print(json.dumps(row),file=log,flush=True)
            print(key,mode,i,row['bad'],row['gaps'],row['p95'],row['grid'],row['mut'],row['hide'],flush=True)
            assert not row['bad'],row
            go('about:blank')
            return row
        totals={mode:dict(base=0,new=0) for mode in modes if mode.startswith(('news','popular')) and 'rolling' in mode}
        for i in range(pairs):
            for mode in modes:
                order=['base','new'] if i%2==0 else ['new','base']
                rows={key:run(key,mode,i) for key in order}
                # The legacy comparison assumes an unsorted baseline. With two
                # chronological builds compare the measurements across runs.
                if mode in totals:
                    for key,row in rows.items():totals[mode][key]+=row['crossColumn']
                elif mode.startswith(('news','popular')):
                    assert rows['new']['reversals']<rows['base']['reversals'],rows
        for mode,counts in totals.items():
            assert counts['new']<counts['base'],(mode,counts)
