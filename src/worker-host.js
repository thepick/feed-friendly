// One private port per queue. Time only the work dispatched to our worker.
// Waiting for an overloaded feed's event loop must not consume the regex budget.
browser.runtime.onConnect.addListener(port=>{
    if(port.name!=='patterns'||port.sender.id!==browser.runtime.id)return;
    let worker,timer,started,id,closed=false,waiting=[];
    let bundle=false,flushTimer,results=[];
    function terminate(){
        clearTimeout(flushTimer);results=[];
        closed=true;waiting=[];clearTimeout(timer);worker?.terminate();
    }
    function stop(){
        terminate();port.disconnect();
    }
    function reply(data){
        try{port.postMessage(data);}catch{stop();}
    }
    function flush(){
        clearTimeout(flushTimer);flushTimer=undefined;
        if(!results.length || closed)return;
        const replies=results;
        results=[];
        reply({replies});
    }
    port.onDisconnect.addListener(terminate);
    try{
        worker=new Worker(browser.runtime.getURL('worker.js'));
        worker.onerror=worker.onmessageerror=stop;
        worker.onmessage=({data})=>{
            if(closed)return;
            clearTimeout(timer);
            if(data.ready)return reply(data);
            data.workerMs=Math.round(performance.now()-started);
            data.id=id;
            started=undefined;
            // Return one ordered window per message. A slow next job must
            // not hold completed answers until its own execution deadline.
            if(bundle){
                results.push(data);
                if(!waiting.length || data.error)flush();
                else if(flushTimer===undefined)flushTimer=setTimeout(flush,25);
            }else reply(data);
            if(!closed && !data.error && waiting.length)dispatch(waiting.shift());
        };
        function dispatch(data){
            if(closed||started!==undefined)return stop();
            id=data.id;
            started=performance.now();
            const budget=Math.min(1000,Math.max(1,data.budget||750));
            timer=setTimeout(()=>{
                const late=Math.max(0,performance.now()-started-budget);
                // Give an already delivered reply one turn if the host was busy.
                timer=setTimeout(()=>{
                    flush();
                    if(closed)return;
                    terminate();
                    reply({expired:true,id});
                },Math.min(50,late));
            },budget);
            try{worker.postMessage(data);}catch{stop();}
        }
        port.onMessage.addListener(message=>{
            // Older open tabs send one job. New tabs send up to eight at once.
            const batch=message.batch||[message];
            if(!Array.isArray(batch)||!batch.length||batch.length>8||waiting.length)return stop();
            bundle=message.bundle===true && batch.length>1;
            waiting=batch.slice(1);
            dispatch(batch[0]);
        });
    }catch{stop();}
});
