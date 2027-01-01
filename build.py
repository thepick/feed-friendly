"""Build from an explicit allowlist, using Python and Node only."""
import sys,os,hashlib,zipfile,json,subprocess,re
from datetime import datetime,timezone,timedelta
from pathlib import Path
from base64 import b64decode
os.chdir(Path(__file__).resolve().parent)
src,web,out=map(Path,['src','web','dist'])
out.mkdir(exist_ok=True)
version=sys.argv[1] if len(sys.argv)>1 else datetime.now(timezone(timedelta(hours=7))).strftime('%Y.%m.%d.%H%M')
datetime.strptime(version,'%Y.%m.%d.%H%M')
hosts=['https://'+s+'/*' for s in ['www.reddit.com','old.reddit.com','bsky.app','inoreader.com','www.inoreader.com','x.com']]
icons={'32':'mark.svg','64':'mark.svg'}
manifest=dict(manifest_version=3,name='Feed Friendly',version=version,
 description='Filter posts on Reddit, Bluesky, Inoreader and X with local keywords, accounts and regex. Choose a layout for each feed.',
 icons=icons,permissions=['storage','scripting'],host_permissions=hosts,
 browser_specific_settings={'gecko':{'id':'feed-friendly@private.local','strict_min_version':'140.0','data_collection_permissions':{'required':['none']}}},
 background={'scripts':['background.js']},
 action={'default_popup':'popup.html','default_title':'Feed Friendly','default_icon':icons},
 options_ui={'page':'options.html','open_in_tab':True},
 content_scripts=[dict(matches=hosts,js=['content.js'],run_at='document_end')],
 content_security_policy={'extension_pages':"script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; worker-src 'self'; connect-src 'none'"})
def read(file):return file.read_text(encoding='utf-8')
payload=read(Path('rust/candidates.base64')).strip()
assert hashlib.sha256(b64decode(payload)).hexdigest()=='b5a4fb18fa367ca51399bc94b3ec0cdb9b9f5c5ada85a935c68cc99af52e82b4'
def modules(names):
 return '\n'.join('// '+n+'\n'+read(src/(n+'.js')).replace('__WASM__',payload) for n in names.split())
def bundle(code):return "(()=>{\n'use strict';\n"+code+'\n})();\n'
common=modules('lists matcher patterns backup reddit bluesky inoreader x x-rules sites engine layout settings storage')
css=''.join('const '+n+'CSS='+json.dumps(read(src/(file+'.css')))+';\n' for n,file in [('ui','ui'),('reddit','reddit-columns'),('bluesky','bluesky-columns')])
files={p:read(web/p) for p in 'popup.html popup.css popup.js log-panel.js export.js base.css options.html options.css mark.svg lake.svg shared.svg reddit.svg bluesky.svg inoreader.svg x.svg'.split()}
files['manifest.json']=json.dumps(manifest,indent=2)
files['LICENSE.txt']=read(Path('LICENSE.txt'))
files['worker.js']=read(src/'patterns.js').split('function patternQueue')[0]+'\npatternWorker();'
files['background.js']=bundle(common+modules('worker-host reddit-response background'))
files['options.js']=bundle(common+modules('controls keywords sources backup-panel validation options'))
files['content.js']=bundle(css+common+modules('chronology worker-port reddit-session reddit-arrivals feed x-feed x-search x-width x-columns x-app reddit-columns bluesky-columns controls history actions check adapter-check response-log reddit-motion diagnostics app')+"\nloadCandidateWasm();\nstartFeedFriendly('"+version+"');")
(out/'feed-friendly.core.js').write_text(bundle(common+'\nreturn {ready:loadCandidateWasm(),createEngine,importDraft,initialSettings,validatedSettings,effectiveRules};'),encoding='utf-8')
for n,s in files.items():
 assert not re.search(r'Feed[ -]?Filter|GM_\w+|apiKey|XMLHttpRequest|sendBeacon|\bfetch\s*\(|\bunsafeWindow|127\.0\.0\.1',s.replace(payload,'')),n
 if n.endswith('.js'):subprocess.run(['node','--check'],input=s.encode(),check=True)
for n in ['manifest.json','options.html','popup.html','content.js','options.js','LICENSE.txt']:assert 'Feed Friendly' in files[n],n
xpi=out/('Feed-Friendly-'+version+'.xpi')
with zipfile.ZipFile(xpi,'w') as z:
 for file,data in files.items():
  z.writestr(zipfile.ZipInfo(file,(2026,1,1,0,0,0)),data,compress_type=zipfile.ZIP_DEFLATED)
print(xpi,xpi.stat().st_size,'bytes',hashlib.sha256(xpi.read_bytes()).hexdigest())
