// The popup never needs a copy of the user's rules or backups.
const syncAlert=document.getElementById('syncAlert');
function updateSyncAlert(n){
    const notice=n?.paused?'Finish disconnecting':({
        expired:'Reconnect to resume sync',full:'Storage full · Check sync',oversized:'Sync file too large',
        branches:'Review Dropbox copies',forbidden:'Check Dropbox permissions',historyDamage:'Review backup repair',unreadable:'Review your local copy',damaged:'Check backup history',review:'Review sync changes',missing:'Dropbox copy unavailable'
    })[n?.status];
    syncAlert.hidden=!(n?.active && notice);
    syncAlert.textContent=notice || '';
}
syncAlert.onclick=()=>browser.runtime.sendMessage({op:'options',site,view:'Sync'});
browser.storage.local.get('labNotice').then(data=>updateSyncAlert(data.labNotice));
browser.storage.onChanged.addListener((changes,area)=>{
    if(area==='local' && changes.labNotice)updateSyncAlert(changes.labNotice.newValue);
});
