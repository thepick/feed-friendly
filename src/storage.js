// One canonical record. Only the background script writes it.
// Keep v6 state readable when a temporary installation unloads. Older builds
// ignore the sibling list. New builds rejoin it before validation and export.
function storedRecord(record){
    const {keywordExceptions,...shared}=record.state.shared;
    if(!keywordExceptions)return record;
    return {revision:record.revision,state:{...record.state,shared},keywordExceptions};
}
function unpackRecord(record){
    if(record.keywordExceptions===undefined)return record;
    const shared={...record.state.shared,keywordExceptions:record.keywordExceptions};
    return {revision:record.revision,state:{...record.state,shared}};
}
async function readSettings(){
    const {preferences}=await browser.storage.local.get('preferences');
    if(preferences===undefined)return {revision:0,state:initialSettings()};
    if(!Number.isSafeInteger(preferences.revision) || preferences.revision<1)throw Error('Invalid saved revision. Export your settings before resetting.');
    return {revision:preferences.revision,state:validatedSettings(unpackRecord(preferences).state)};
}
async function saveSettings(base,state){
    const response=await browser.runtime.sendMessage({op:'save',revision:base.revision,state});
    if(!response || response.error)throw Error(response?.error||'No reply. Check the saved settings before retrying.');
    return response.saved;
}
function openOptions(site,view='Keywords',jump){
    return browser.runtime.sendMessage({op:'options',site,view,jump});
}