"""Exercise staged arrivals and delayed media on all three extension layouts.
Optional first argument is another locally built XPI for an alternating comparison.
"""
import sites
from sites import *
candidate=xpi
baseline=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else None
runs=int(sys.argv[2]) if len(sys.argv)>2 else 1
for name in ['reddit','bluesky','columns']:
    pages[name]+='<script>window.kind="'+name+'";'+Path('test/rolling.js').read_text('utf8')+'</script>'

def run(build,source):
    sites.xpi=source
    with fixtures() as (target,base),session(target):
        size(2170,980)
        go(url+'options.html');wait('document.querySelector("textarea")')
        opt=rpc('WebDriver:GetWindowHandle')['value']
        for name in ['columns','reddit','bluesky']:
            view('Layout');field('#site','x' if name=='columns' else name)
            if not query("return all('main .check input')[0].checked"):click('.check input')
            field('main select' if name=='columns' else 'main .columns input','3')
            click('#save');wait("!document.querySelector('#save').inert")
            old=rpc('WebDriver:GetWindowHandles')
            open_fixture(base+name)
            tab=next(h for h in rpc('WebDriver:GetWindowHandles') if h not in old)
            rpc('WebDriver:SwitchToWindow',handle=tab)
            wait("typeof runRolling==='function' && document.querySelectorAll('.ffr-card,.ffb-item,li[data-ffx-cell]').length>=16")
            result=js('return window.runRolling()')
            print(build,name,result,flush=True)
            print(json.dumps(dict(build=build,site=name,**result)),file=log,flush=True)
            assert not result['missing'] and result['count']==22 and result['columns']==3 and not result['overlap'] and not result['blanks'] and result['distance']>1000,result
            if build=='new':
                assert result['drift']<2 and result['ordered'] and result['resized'],result
                anchor=js('return window.checkAnchor()')
                print(name,'mid-scroll anchor',anchor,flush=True)
                assert anchor['focus'] and anchor['drift']<=2 and anchor['start']==anchor['end']>0,anchor
            rpc('WebDriver:CloseWindow');rpc('WebDriver:SwitchToWindow',handle=opt)
with Path('dist/rolling.jsonl' if baseline else 'dist/anchors.jsonl').open('w') as log:
    for i in range(runs):
        seq=[('new',candidate)]
        if baseline:seq.insert(0,('base',baseline))
        for args in (seq if i%2==0 else reversed(seq)):run(*args)
