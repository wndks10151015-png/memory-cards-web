const assert = require('node:assert/strict');
const test = require('node:test');
const crypto = require('node:crypto');
const { createLibrary } = require('./sien-translation-library.js');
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
    const library = createLibrary({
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
    return { add, sync, books, items, points };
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
