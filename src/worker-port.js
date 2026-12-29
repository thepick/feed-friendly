// Content scripts cannot reliably load moz-extension workers on a site origin.
// Each queue owns one private port. No expressions or post text enter page JS.
function patternPort(onDisconnect){
    const port=browser.runtime.connect({name:'patterns'});
    const proxy={
        postMessage:data=>port.postMessage(data),
        terminate:()=>port.disconnect()
    };
    port.onMessage.addListener(data=>proxy.onmessage({data}));
    port.onDisconnect.addListener(()=>onDisconnect(proxy));
    return proxy;
}