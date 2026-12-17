const {test}=require('node:test'),assert=require('node:assert/strict'),N=require('./sien-network');
function outbox(){
 const data=new Map([['cards_dirty_v1','1'],['cards_dirty_logs_v1','week']]);
 const storage={get length(){return data.size;},key:i=>Array.from(data.keys())[i],getItem:k=>data.get(k)??null};
 const monitor=N.saveIndicator(storage,'event:',600000);
 return {monitor,put:(id,at)=>data.set('event:'+id,JSON.stringify({id,at})),ack:id=>data.delete('event:'+id)};
}
test('idle time and old session/log flags never mark an empty journal unsaved',()=>{
 const {monitor,put,ack}=outbox();
 assert.equal(monitor.status(now),'saved');
 monitor.failed([]);assert.equal(monitor.status(now+3600000),'saved');
 put('x',now+3600000);
 assert.equal(monitor.status(now+3600001),'pending');
 assert.equal(monitor.status(now+4200001),'unsaved');
 ack('x');assert.equal(monitor.status(now+4200002),'saved');
});
test('a failed write warns only for records still awaiting confirmation',()=>{
 const {monitor,put,ack}=outbox();
 put('a',now);monitor.failed([{id:'a'}]);
 assert.equal(monitor.status(now+1000),'unsaved');
 put('b',now+1001);ack('a');
 assert.equal(monitor.status(now+1002),'pending');
 monitor.failed([{id:'a'}]);assert.equal(monitor.status(now+1003),'pending');
 ack('b');assert.equal(monitor.status(now+1004),'saved');
});
test('reopening retains overdue warnings, while migration and clock skew use local time',()=>{
 const {monitor,put,ack}=outbox();
 put('old',now-650000);
 assert.equal(monitor.status(now),'unsaved');ack('old');
 put('migration-1',1);put('skew',now+990000);
 assert.equal(monitor.status(now),'pending');
 assert.equal(monitor.status(now+600001),'unsaved');
});
test('unavailable storage cannot be reported as a successful save',()=>{
 const monitor=N.saveIndicator({get length(){throw Error('denied');}},'event:',600000);
 assert.equal(monitor.status(now),'unknown');
});
const req=(status,body='{}',headers={},stage='write')=>N.request('https://example.invalid',{},stage,{fetcher:async()=>new Response(body,{status,headers})});
test('409 is retriable with a controlled message',async()=>{await assert.rejects(req(409,'{"message":"private-content"}'),e=>e.status===409&&e.retryable&&e.stage==='write'&&!e.message.includes('private-content'));});
test('server and transport failures retry; auth and data fail visibly',async()=>{for(const s of [408,425,500,502,503])await assert.rejects(req(s),e=>e.retryable);for(const s of [401,403,404,422])await assert.rejects(req(s),e=>!e.retryable);await assert.rejects(req(404,'{}',{},'file'),e=>e.retryable);await assert.rejects(req(200,'invalid'),e=>e.code==='DATA'&&!e.retryable);});
test('request limit respects reset and retry-after',async()=>{await assert.rejects(req(429,'{}',{'retry-after':'120'}),e=>e.retryAt>Date.now()+119000);await assert.rejects(req(403,'{"message":"API rate limit exceeded"}'),e=>e.code==='RATE_LIMIT'&&e.retryAt>Date.now()+59000);});
test('timeout covers body download, not only response headers',async()=>{await assert.rejects(N.request('https://example.invalid',{},'file',{timeoutMs:10,fetcher:async(_,o)=>({ok:true,text:()=>new Promise((_,reject)=>o.signal.addEventListener('abort',()=>reject(Error('aborted'))))})}),e=>e.code==='TIMEOUT'&&e.retryable);});
test('backoff grows to a cap without shortening server cooldown',()=>{assert.deepEqual([1,2,3,4,5,6,7].map(i=>N.delay({},i,0)),[2000,5000,15000,60000,180000,300000,300000]);assert.equal(N.delay({retryAt:900000},2,1000),899000);});
test('diagnostics whitelist fields, cap history and survive unavailable storage',()=>{let data;const d=N.diagnostics({getItem:()=>data,setItem:(_,v)=>data=v});for(let i=0;i<45;i++)d.add({status:409,code:'HTTP',stage:'write',message:'private',token:'private',url:'private',pending:i});assert.equal(d.read().length,30);assert.equal(d.read()[0].pending,15);assert.equal(d.text().includes('private'),false);assert.doesNotThrow(()=>N.diagnostics({getItem(){throw Error();},setItem(){throw Error();}}).add({}));});


const now=1792213200000;
const request=(headers,message='API rate limit exceeded',status=403)=>N.request('https://example.invalid',{},'write',{now:()=>now,fetcher:async()=>new Response(JSON.stringify({message}),{status,headers})});
test('Primary deadline comes from server reset and accounts for device clock skew',async()=>{
 const server=now-120000,reset=server+2450000;
 await assert.rejects(request({'date':new Date(server).toUTCString(),'x-ratelimit-limit':'60','x-ratelimit-remaining':'0','x-ratelimit-used':'60','x-ratelimit-reset':String(reset/1000),'x-ratelimit-resource':'core'}),e=>e.retryAt===now+2450000&&e.rate.limit===60&&e.rate.kind==='primary'&&e.rate.resetAt===reset);
});
test('Secondary retry-after is respected even when main quota remains',async()=>{
 await assert.rejects(request({'retry-after':'2450','x-ratelimit-remaining':'4999'},'Secondary rate limit'),e=>e.retryAt===now+2450000&&e.rate.kind==='secondary'&&e.rate.remaining===4999);
});
test('A normal response reset is not a secondary cooldown with quota remaining',async()=>{
 await assert.rejects(request({'x-ratelimit-remaining':'4999','x-ratelimit-reset':String(now/1000+2450)},'Secondary rate limit'),e=>e.retryAt===now+60000);
});
test('Long waits use minutes and preserved server cooldown survives recreation and expiry',()=>{
 assert.match(N.waitMessage(now+2450000,5,now),/41분/);assert.match(N.waitMessage(now+2450000,5,now),/미전송 5건/);
 const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
 const until=Date.now()+2450000,c=N.cooldown(storage,'fixture');
 c.save({code:'RATE_LIMIT',retryAt:until,stage:'write',rate:{limit:60,remaining:0,token:'secret',url:'secret'}});
 const restored=N.cooldown(storage,'fixture').read();assert.equal(restored.until,until);assert.equal(c.read(until+1),null);
 assert.equal(N.cooldown(storage,'other').read(),null);assert.equal(JSON.stringify(restored).includes('secret'),false);
});
test('Rate diagnostics whitelist data without raw messages, URLs, or credentials',()=>{
 let value;const d=N.diagnostics({getItem:()=>value,setItem:(_,v)=>value=v});
 d.add({code:'RATE_LIMIT',stage:'write',rate:{limit:5000,remaining:0,resource:'core',kind:'primary',retryAfterSeconds:2450,retryAt:now+2450000,token:'secret',message:'secret',url:'secret'}});
 assert.equal(d.read()[0].rate.retryAfterSeconds,2450);assert.equal(d.text().includes('secret'),false);
});

test('conditional 304 reuses a previously validated document without parsing an empty body',async()=>{
 const cached={files:{fixture:{}}};const value=await N.request('https://example.invalid',{},'metadata',{cached,fetcher:async()=>new Response(null,{status:304})});
 assert.equal(value,cached);
 await assert.rejects(N.request('https://example.invalid',{},'metadata',{fetcher:async()=>new Response(null,{status:304})}),e=>e.code==='HTTP');
});
test('pacing survives a new instance and repeated limits back off progressively',()=>{
 const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)},p=N.pacing(storage,'fixture');
 const at=Date.now();p.markWrite();assert.ok(N.pacing(storage,'fixture').read().writeUntil>=at+10000);
 assert.equal(N.pacing(storage,'other').read().writeUntil,0);
 assert.deepEqual([1,2,3,4,5,6].map(n=>N.delay({code:'RATE_LIMIT'},n,0)),[60000,120000,240000,480000,900000,900000]);
});
