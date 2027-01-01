const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../src/chronology.js','utf8');
const order=Function(source+'\nreturn arrivalOrder')();
const stamp=x=>x||undefined;
test('unknown dates divide batches and later arrivals cannot displace earlier groups',()=>{
    const cards=Array.from({length:96},(_,time)=>time%3===2?null:{time});
    const visual=order(cards,stamp);
    for(let i=0;i<cards.length;i+=3)assert.deepEqual(visual.slice(i,i+3),[cards[i+1],cards[i],null]);
    assert.equal(new Set(cards.filter(Boolean).map(c=>c.batch)).size,32);
    const newer={time:200};
    assert.deepEqual(order([...cards,newer],stamp),[...visual,newer]);
});
test('cap batches at 30, keep ties stable and use exact large event keys',()=>{
    const cards=Array.from({length:61},(_,i)=>({time:2010000000000000000n+BigInt(i)}));
    cards[1].time=cards[0].time;
    const expected=[...cards.slice(2,30).reverse(),cards[0],cards[1],...cards.slice(30,60).reverse(),cards[60]];
    assert.deepEqual(order(cards,stamp),expected);
    assert.deepEqual(order(cards,stamp),expected);
    assert.equal(cards[0].time,2010000000000000000n);
});
