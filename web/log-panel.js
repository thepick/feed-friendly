function setupLogPanel(){
    let currentLog,confirmClear=false,poll;
    function renderLog(data){
        currentLog=data;
        clearTimeout(poll);
        if(data.active && !confirmClear && $('diagnostics').open)poll=setTimeout(refresh,2500);
        $('log').hidden=data.privateTab;
        $('recordNotice').hidden=!data.active || data.privateTab || data.failed;
        $('recording').textContent=data.privateTab?'Private tab':data.failed?'Unavailable':data.active?'Recording':'Off';
        $('record').checked=data.active;
        $('recordLabel').textContent='Record on '+$('site').textContent;
        $('logCount').textContent='This tab · '+data.count+(data.count===1?' event':' events')+
            (data.dropped?' · '+data.dropped+' older events dropped':'');
        $('finding').textContent=data.failed?'Cannot read recording preferences. Try again.':data.findings[0]||'';
        $('mark').disabled=!data.active;
        $('saveLog').disabled=$('clearLog').disabled=!data.count;
        $('clearLog').textContent=confirmClear?'Confirm clear':'Clear this tab’s log';
    }
    async function logAction(action){
        clearTimeout(poll);
        const output=$('logResult');
        output.className='';output.textContent='';
        if(action==='clear'&&!confirmClear){
            confirmClear=true;renderLog(currentLog);return;
        }
        confirmClear=false;
        for(const id of ['record','mark','saveLog','clearLog'])$(id).disabled=true;
        let timer;
        try{
            const data=await Promise.race([
                browser.tabs.sendMessage(tab.id,{op:'diagnosticLog',action}),
                new Promise((_,reject)=>{timer=setTimeout(reject,6000);})
            ]);
            if(!data||data.failed||data.privateTab)throw Error();
            if(action==='export'){
                if(!data.report)throw Error();
                downloadFile(new Blob([JSON.stringify(data.report,null,2)],{type:'application/json'}),
                    'Feed-Friendly-Diagnostics-'+site+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json');
                delete data.report;
                output.textContent='Export requested. Check your downloads.';
            }else if(action==='mark')output.textContent=data.active?'Issue marked and page checked.':'Recording is off.';
            else if(action==='clear')output.textContent='Log cleared.'+(data.active?' Recording continues.':'');
            renderLog(data);
        }catch{
            renderLog(currentLog);output.className='error';
            output.textContent='Could not confirm. Reopen the popup to check this tab.';
        }finally{clearTimeout(timer);$('record').disabled=false;}
    }
    $('record').onchange=()=>logAction($('record').checked?'start':'stop');
    $('mark').onclick=()=>logAction('mark');
    $('saveLog').onclick=()=>logAction('export');
    $('clearLog').onclick=()=>logAction('clear');
    $('clearLog').onblur=()=>{if(confirmClear){confirmClear=false;renderLog(currentLog);}};
    
    async function refresh(){
        if(!tab||!currentLog||currentLog.privateTab||!$('diagnostics').open||$('record').disabled)return;
        const before=currentLog;
        try{
            const data=await browser.tabs.sendMessage(tab.id,{op:'diagnosticLog',action:'status'});
            if(before===currentLog&&!$('record').disabled&&!confirmClear&&data)renderLog(data);
        }catch{ $('logResult').textContent='Tab unavailable. Reopen the popup.'; }
    }
    $('diagnostics').addEventListener('toggle',()=>{
        if($('diagnostics').open)refresh();
        else {clearTimeout(poll);confirmClear=false;}
    });
    return renderLog;
}
