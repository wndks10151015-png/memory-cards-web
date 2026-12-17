const assert = require('node:assert/strict');
const test = require('node:test');
const crypto = require('node:crypto');
const { createLibrary, syncVaultReviews } = require('./sien-translation-library.js');
function fixture() {
  const gists = new Map(), calls = [];
  const cfg = { username: 'reader', gistId: 'a'.repeat(32), token: 'fixture' };
  let serial = 1, rawReads = 0;
  async function request(url, opts) {
    const u = new URL(url);
    if (u.hostname === 'gist.githubusercontent.com') {
      assert(!opts.headers);
      rawReads++;
      return JSON.parse(gists.get(u.pathname.split('/')[2]).files[u.pathname.split('/').pop()].content);
    }
    assert.equal(u.hostname, 'api.github.com');
    assert.equal(opts.headers.Authorization, 'test '+cfg.token);
    assert(!u.pathname.includes('a'.repeat(32)));
    calls.push(opts.method);
    if (u.pathname === '/user') return { login: cfg.username };
    if (opts.method === 'GET' && u.pathname === '/gists') return structuredClone([...gists.values()]);
    if (opts.method === 'GET') return structuredClone(gists.get(u.pathname.split('/').pop()));
    const body = JSON.parse(opts.body);
    const create = opts.method === 'POST';
    if (create) assert.equal(body.public, false);
    const id = create ? String(serial++).padStart(32,'0') : u.pathname.split('/').pop();
    const g = gists.get(id) ?? { id, owner: { login: 'reader' }, public: false, files: {} };
    for (const [name, f] of Object.entries(body.files)) {
      g.files[name] = { ...f, raw_url: 'https://gist.githubusercontent.com/reader/'+id+'/raw/v/'+name };
    }
    gists.set(id, g);
    return structuredClone(g);
  }
  function device() {
    const mem = new Map();
    const keyStore={get:async k=>mem.get(k),set:async(k,v)=>{mem.set(k,structuredClone(v));return true;}};
    const library = createLibrary({
      keyStore,
      request, account: () => cfg, headers: t => ({Authorization:'test '+t}),
      storage:{getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)},
      cooldown:()=>({read:()=>null,save:()=>{}}),
    });
    const books = [], items = new Map(), points = [];
    function add(title, count=2) {
      const pairs = Array.from({length:count},(_,n)=>['原文の続き'+n, '개인 번역 자료'+n]);
      const id = crypto.createHash('sha256').update(JSON.stringify(['소설',title,pairs])).digest('hex');
      books.push({id,title,category:'소설',draft:'private draft',memo:'private memo'});
      items.set(id,pairs);
      return id;
    }
    function sync(position=null,study) {
      return library.sync({books:[...books], pairs:b=>items.get(b.id),position,study,
        accept: async (b,rows)=>{books.push(b);items.set(b.id,rows);},
        receive:p=>points.push(p),fresh:true});
    }
    function replica(exchange,position,study){
      return library.local({books:[...books],pairs:b=>items.get(b.id),position,study,
        accept:async(b,rows)=>{books.push(b);items.set(b.id,rows);},receive:p=>points.push(p)},exchange);
    }
    function reviews(exchange,id,pending){
      return syncVaultReviews({exchange,account:()=>cfg,storage:{getItem:k=>mem.get(k)},keyStore},
        require('./sien-study.js'),id,pending);
    }
    return { add, sync, books, items, points, replica, reviews };
  }
  return { gists, calls, cfg, device, rawReads:()=>rawReads };
}
test('no empty accounts, split secret storage, 10k-row restoration, no drafts or card writes',async()=>{
  const f=fixture(),a=f.device(),b=f.device();
  await a.sync();assert.equal(f.gists.size,0);
  const id=a.add('첫 자료',10127);
  await a.sync({id,at:5054,stamp:3,memo:'private memo'});
  assert.equal(f.gists.size,2);
  const [keys,data]=[...f.gists.values()];
  assert(!JSON.stringify(data).includes(keys.id));
  assert(!JSON.stringify(keys).includes(data.id));
  assert(!JSON.stringify([...f.gists.values()]).match(/private draft|private memo|개인 번역 자료|原文の続き|첫 자료/));
  data.files['book-'+id+'.json'].truncated=true;
  await b.sync();assert.equal(f.rawReads(),1);
  assert.deepEqual(b.items.get(id),a.items.get(id));assert.deepEqual(b.points.at(-1),{id,at:5054,stamp:3});
  await b.sync({id,at:5055,stamp:5});
  const writes=f.calls.filter(v=>v!=='GET').length;
  await a.sync({id,at:5054,stamp:3});
  assert.equal(a.points.at(-1).at,5055);
  assert.equal(f.calls.filter(v=>v!=='GET').length,writes);
});
test('merges different local libraries and does not depend on the same token across devices',async()=>{
  const f=fixture(),a=f.device(),b=f.device();
  const first=a.add('첫 자료'),second=b.add('둘째 자료');
  await a.sync({id:first,at:1,stamp:8});
  f.cfg.token='other-device';
  await b.sync({id:second,at:0,stamp:10});await a.sync();
  assert.equal(a.books.length,2);assert.equal(b.books.length,2);
  assert.equal(a.points.at(-1).id,second);assert.deepEqual(a.items.get(second),b.items.get(second));
  assert.equal(f.gists.size,2);
});
test('refuses account switching, missing keys, public storage and corrupt ciphertext',async()=>{
  const f=fixture(),a=f.device();
  const id=a.add('첫 자료');await a.sync();
  f.cfg.gistId='b'.repeat(32);await assert.rejects(a.sync(),/연결 계정/);f.cfg.gistId='a'.repeat(32);
  const [keys,data]=[...f.gists.values()];
  keys.public=true;await assert.rejects(f.device().sync());keys.public=false;
  const file=data.files['book-'+id+'.json'];
  const broken=JSON.parse(file.content);broken.data='AAAA';file.content=JSON.stringify(broken);
  const b=f.device();await assert.rejects(b.sync());assert.equal(b.books.length,0);
  assert.equal(f.gists.size,2);
});
test('only encrypted practice pages reach the library and other devices cannot overwrite them', async()=>{
  const f=fixture(),a=f.device(),b=f.device();
  const book=a.add('소설');
  const secret='테스트 메모, 번역과 의미';
  const study={hasData:true, merge:(pages,device)=>[{device,v:1,book,page:0,items:[[0,'draft',{draft:secret}]]}]};
  await a.sync(null,study);
  assert(!JSON.stringify([...f.gists.values()]).includes(secret));
  let copy;
  await b.sync(null,{merge:pages=>{copy=pages[0];return [];}});
  assert.equal(copy.items[0][2].draft,secret);
  await assert.rejects(b.sync(null,{merge:()=>[copy]}));
  assert.equal(f.calls.filter(c=>c==='PATCH').length,0);
});

test('encrypted corrections round-trip independently without changing the book',async()=>{
  const f=fixture(),a=f.device(),b=f.device(),book=a.add('소설');
  const text='仮の訂正テキスト';
  await a.sync(null,{hasData:true,merge:(_,device)=>[
    {device,v:1,book,page:0,items:[]},
    {device,v:1,book,page:0,corrections:true,items:[[0,'original',{value:text}]]},
  ]});
  const serialized=JSON.stringify([...f.gists.values()]);
  assert(!serialized.includes(text));
  assert(serialized.includes('corrections-'));
  let copies;
  await b.sync(null,{merge:pages=>{copies=pages;return [];}});
  assert.equal(copies.length,2);
  assert.equal(copies.find(p=>p.corrections).items[0][2].value,text);
});

test('two devices exchange 13,579 rows, position, drafts and review IDs while cloud is unavailable',async()=>{
  const f=fixture(),a=f.device(),b=f.device(),vault=new Map();
  const exchange=async q=>{
    assert(!q.token);
    if(q.op==='list')return [...vault.keys()];
    if(q.op==='read')return vault.get(q.name);
    assert.equal(q.op,'put');assert.equal(q.previous,vault.get(q.name));vault.set(q.name,q.content);return true;
  };
  assert.equal(await a.replica(exchange),null);
  a.add('부트스트랩');await a.sync();await b.sync();
  const before=f.calls.length,id=a.add('검증',13579);
  const draft='작업 중인 원고',memo='내 메모';
  for(let n=1;n<=150;n++){
    await a.replica(exchange,{id,at:n,stamp:n},{merge:(docs,device)=>[
      {device,book:id,page:0,items:[[n,'draft',draft],[n,'form',{memo}],[n,'entry:one',{jp:'列をなす'}]]},
      {device,book:id,page:0,corrections:true,items:[[n,'original','교정']]}
    ]});
  }
  let docs;
  await b.replica(exchange,null,{merge:pages=>{docs=pages;return [];}});
  assert.equal(b.items.get(id).length,13579);assert.equal(b.points.at(-1).at,150);
  assert.equal(docs.length,2);assert.equal(docs.find(p=>!p.corrections).items[1][2].memo,memo);
  const event={id:'e1',at:1,change:{states:{test:{u:12}}}};
  const writer=crypto.randomUUID();
  await a.reviews(exchange,writer,[event]); await a.reviews(exchange,writer,[event]);
  const grades=await b.reviews(exchange,crypto.randomUUID(),[]);
  assert.deepEqual(grades.flatMap(d=>d.events),[event]);
  assert.equal(f.calls.length,before);
  assert(!JSON.stringify([...vault]).match(/원고|메모|列をなす|검증|fixture|개인 번역 자료/));
  const name=[...vault.keys()].find(n=>n.startsWith('practice-'));
  vault.set(name,vault.get('book-'+id+'.json'));await assert.rejects(b.replica(exchange,null,{merge:()=>[]}));
  f.cfg.gistId='b'.repeat(32);assert.equal(await b.replica(exchange),null);
});
test('Gist budget preserves a reserve and respects the server clock until the reset',()=>{
  const {writeWindow}=require('./sien-network.js');
  const limits=left=>new Headers({'x-ratelimit-resource':'gist_update','x-ratelimit-remaining':String(left),
    'x-ratelimit-limit':'100','x-ratelimit-reset':'3601','date':new Date(1000).toUTCString()});
  assert.equal(writeWindow(limits(0),100),3601100);
  assert.equal(writeWindow(limits(10),100),3601100);
  assert(writeWindow(limits(80),100)<writeWindow(limits(40),100));
  assert.equal(writeWindow(new Headers(),100),0);
});

test('Syncthing material and practice use only the vault key, including a fresh tokenless peer',async()=>{
  const f=fixture(),a=f.device(),b=f.device(),vault=new Map();
  const key=crypto.randomBytes(32).toString('base64');
  const tag=crypto.createHash('sha256').update(key).digest('hex');
  const exchange=async q=>{
    assert(!q.token);
    if(q.op==='practiceKey')return {key,tag};
    if(q.op==='list')return [...vault.keys()];
    if(q.op==='read')return vault.get(q.name);
    assert.equal(q.op,'put');assert.equal(q.previous,vault.get(q.name));vault.set(q.name,q.content);return true;
  };
  exchange.localOnly=true;
  f.cfg.token='';
  const id=a.add('개인 소설',13579);
  const study={merge:(pages,device)=>[{book:id,device,page:0,items:[[3,'draft','초안'],[3,'form',{memo:'메모'}]]}]};
  await a.replica(exchange,{id,at:7,stamp:8},study);
  let docs;
  await b.replica(exchange,null,{merge:pages=>{docs=pages;return [];}});
  assert.equal(b.items.get(id).length,13579);
  assert.equal(b.points.at(-1).at,7);assert.equal(docs[0].items[1][2].memo,'메모');
  assert.equal(f.calls.length,0);
  assert(!JSON.stringify([...vault]).includes('초안'));
  const previous=JSON.stringify([...vault]);
  f.cfg.gistId='b'.repeat(32);
  await assert.rejects(a.replica(exchange));assert.equal(JSON.stringify([...vault]),previous);
  f.cfg.gistId='a'.repeat(32);
  const noKey=Object.assign(async()=>null,{localOnly:true});
  await assert.rejects(a.replica(noKey));assert.equal(f.calls.length,0);
  f.cfg.token='fixture';await a.sync();
  assert(f.calls.length>0);const count=f.calls.length;
  await a.replica(exchange);assert.equal(f.calls.length,count);
});
