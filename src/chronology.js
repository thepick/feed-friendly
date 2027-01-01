// Project newly available cards into visual positions without moving site nodes.
// Keep the group on the same identity record as the date, including on remount.
// A group owns only its own indices, so revealing a hidden card cannot split it.
/**
 * @template T
 * @param {T[]} items
 * @param {(item:T,index:number)=>{time:number|bigint,batch?:object,parent?:Element}|undefined} stamp
 * @param {number} [limit]
 * @param {T[]} [prior]
 * @param {number} [prefix]
 */
function arrivalOrder(items,stamp,limit=30,prior=[],prefix=0){
    const result=prior.slice(0,prefix);
    /** @type {Map<object,{index:number,time:number|bigint}[]>} */
    const groups=new Map();
    let fresh=0,batch={},parent;
    for(let i=prefix;i<items.length;i++){
        result.push(items[i]);
        const key=stamp(items[i],i);
        if(!key){fresh=0;continue;}
        if(key.batch)fresh=0;
        else{
            if(!fresh || fresh>=limit || parent!==key.parent){
                batch={};parent=key.parent;fresh=0;
            }
            key.batch=batch;
            fresh++;
        }
        let group=groups.get(key.batch);
        if(!group){group=[];groups.set(key.batch,group);}
        group.push({index:i,time:key.time});
    }
    for(const group of groups.values()){
        // Already chronological feeds are common. Ties retain the site's order.
        if(!group.some((v,i)=>i>0 && v.time>group[i-1].time))continue;
        const sorted=group.slice().sort((a,b)=>a.time>b.time?-1:a.time<b.time?1:0);
        for(let i=0;i<group.length;i++)result[group[i].index]=items[sorted[i].index];
    }
    return result;
}
