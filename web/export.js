// Only extension pages can request a snapshot. No background history or storage.
async function readHidden(tab){
    if(tab.discarded)return null;
    let timer;
    try{
        return await Promise.race([
            browser.tabs.sendMessage(tab.id,{op:'hiddenRows'}),
            new Promise(resolve=>{timer=setTimeout(()=>resolve(null),4000);})
        ]);
    }catch{return null;}
    finally{clearTimeout(timer);}
}

async function collectHidden(current,all){
    const tabs=all?(await browser.tabs.query({url:browser.runtime.getManifest().host_permissions}))
        .filter(t=>t.incognito===current.incognito):[current];
    const report={exportedAt:new Date().toISOString(),scope:all?'all open feed tabs':'current tab',
        limitPerTab:300,feeds:0,skipped:0,posts:[]};
    for(let i=0;i<tabs.length;i+=6){
        const batch=await Promise.all(tabs.slice(i,i+6).map(readHidden));
        for(const result of batch){
            if(!result){report.skipped++;continue;}
            if(!result.active)continue;
            report.feeds++;
            for(const row of result.rows)report.posts.push({tab:report.feeds,...row});
        }
    }
    return report;
}

function hiddenCSV(posts){
    const keys=Object.keys(posts[0]);
    function cell(value){
        let s=String(value);
        // Spreadsheets may interpret a title, handle or rule as a formula.
        if(/^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u.test(s) || /^[\t\r\n]/.test(s))s="'"+s;
        return '"'+s.replace(/"/g,'""')+'"';
    }
    return '\uFEFF'+[keys.join(','),...posts.map(row=>keys.map(k=>cell(row[k])).join(','))].join('\r\n')+'\r\n';
}

function downloadHidden(report,format){
    const csv=format==='csv';
    const blob=new Blob([csv?hiddenCSV(report.posts):JSON.stringify(report,null,2)],
        {type:csv?'text/csv;charset=utf-8':'application/json'});
    downloadFile(blob,'Feed-Friendly-Hidden-'+report.exportedAt.replace(/[:.]/g,'-')+'.'+format);
}
function downloadFile(blob,name){
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download=name;
    document.body.append(link);
    try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),30000);}
}
