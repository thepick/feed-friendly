// One canonical record. Only the background script writes it.
async function readSettings(){
    const {preferences}=await browser.storage.local.get('preferences');
    if(preferences===undefined)return {revision:0,state:initialSettings()};
    if(!Number.isSafeInteger(preferences.revision) || preferences.revision<1)throw Error('Invalid saved revision. Export your settings before resetting.');
    return {revision:preferences.revision,state:validatedSettings(preferences.state)};
}
async function saveSettings(base,state){
    const response=await browser.runtime.sendMessage({op:'save',revision:base.revision,state});
    if(!response || response.error)throw Error(response?.error||'No reply. Check the saved settings before retrying.');
    return response.saved;
}
function openOptions(site,view='Keywords',jump){
    return browser.runtime.sendMessage({op:'options',site,view,jump});
}