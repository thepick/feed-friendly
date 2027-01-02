// One canonical record. Only the background script writes it.
// Keep v6 state readable when a temporary installation unloads. Older builds
// ignore sibling lists. New builds rejoin them before validation and export.
const orderingLayouts=['redditLayout','blueskyLayout','xLayout'];
function storedRecord(record){
    const state={...record.state},saved={revision:record.revision,state};
    const {keywordExceptions,...shared}=state.shared;
    if(keywordExceptions){state.shared=shared;saved.keywordExceptions=keywordExceptions;}
    for(const name of orderingLayouts){
        if(!state[name].nativeOrder)continue;
        (saved.nativeLayouts??=[]).push(name);
        const {nativeOrder,...layout}=state[name];
        state[name]=layout;
    }
    return saved;
}
function unpackRecord(record){
    const state={...record.state};
    if(record.keywordExceptions!==undefined)state.shared={...state.shared,keywordExceptions:record.keywordExceptions};
    for(const name of record.nativeLayouts??[]){
        if(!orderingLayouts.includes(name))throw Error('Unknown saved layout.');
        state[name]={...state[name],nativeOrder:true};
    }
    return {revision:record.revision,state};
}
class SettingsReadError extends Error {}
async function readSettings(){
    let preferences;
    try{({preferences}=await browser.storage.local.get('preferences'));}
    catch(error){throw new SettingsReadError(error?.message || "Storage read failed.",{cause:error});}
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
