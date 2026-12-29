// Keep a new card out of the measured grid until all earlier arrivals in
// this feed have a decision. No DOM reordering, forced scrolling or fetches.
function redditArrivals(schedule,debug){
    const queues=new Map(),pending=new Map(),seen=new WeakSet(),deadlines=new WeakMap();
    const cls='ffr-checking';
    function release(row,reason){
        pending.delete(row.node);
        row.queue.delete(row.node);
        if(reason!=='detach')seen.add(row.node);
        row.node.classList.remove(cls);
        debug?.arrival?.(reason,pending.size,Math.round(performance.now()-row.start));
    }
    function flush(list,mode='check'){
        const queue=queues.get(list);
        if(!queue)return;
        clearTimeout(queue.timer);
        let changed=false;
        for(const row of queue.values()){
            if(!row.node.isConnected){release(row,'detach');continue;}
            // Time spent behind other productive checks is not a stall.
            // Keep the same deadline through pruning and detach/reattach.
            const now=performance.now();
            if(!deadlines.has(row.node))deadlines.set(row.node,now+8000);
            const left=Math.min(deadlines.get(row.node),row.start+60000)-now;
            const visible=!row.node.classList.contains('ff-filtered');
            // Don't expose an approved article in normal flow between a worker
            // reply and the grid frame. Hidden cards need no geometry.
            if(mode!=='reset' && left>0 && (!row.done || (visible && mode!=='measure'))){
                if(row.done)changed=true;
                // Keep a deadline even when animation frames are suspended.
                queue.timer=setTimeout(()=>flush(list),left+1);
                break;
            }
            release(row,mode==='reset'?'reset':row.done?'ready':'expired');
            if(visible)changed=true;
        }
        if(!queue.size)queues.delete(list);
        if(changed && mode!=='measure')schedule();
    }
    function stage(node){
        if(node.localName!=='article' || seen.has(node) || !node.isConnected)return;
        // A completed card can still change while an earlier card is waiting.
        const current=pending.get(node);
        if(current){current.done=false;return;}
        const parent=node.parentElement;
        const list=parent?.localName==='faceplate-batch'?parent.parentElement:parent;
        if(list?.localName!=='shreddit-feed' || node.classList.contains('ffr-card') ||
           node.classList.contains('ff-filtered') || node.matches(':focus-within'))return;
        const queue=queues.get(list)||new Map();
        if(queue.size>=256){
            // Bound the backlog without exposing the entire unchecked batch.
            release(queue.values().next().value,'overflow');
            flush(list);schedule();
        }
        queues.set(list,queue);
        const row={node,list,queue,start:performance.now(),done:false};
        queue.set(node,row);pending.set(node,row);
        node.classList.add(cls);
        debug?.arrival?.('queued',pending.size,0);
        if(queue.size===1)flush(list);
    }
    function finish(node){
        const row=pending.get(node);
        if(!row)return;
        row.done=true;
        if(row.queue.keys().next().value===node)flush(row.list);
    }
    function prune(){
        if(!pending.size)return;
        const dirty=new Set();
        for(const row of pending.values()){
            if(row.node.isConnected && row.list.contains(row.node))continue;
            release(row,'detach');dirty.add(row.list);
        }
        for(const list of dirty)flush(list);
    }
    function beforeMeasure(list){flush(list,'measure');}
    // One feed can be restoring hundreds of old posts when a new page arrives.
    // Promote only checks that are still waiting, never in-flight decisions.
    function prioritize(waiting){
        if(!pending.size || waiting.size<=32)return waiting;
        const first=new Set();
        for(const node of pending.keys())if(waiting.has(node))first.add(node);
        if(!first.size)return waiting;
        for(const node of waiting)first.add(node);
        return first;
    }
    function clear(){for(const list of queues.keys())flush(list,'reset');}
    return {stage,finish,prune,beforeMeasure,prioritize,clear,has:node=>pending.has(node)};
}
