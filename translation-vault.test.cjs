const test = require('node:test');
const assert = require('node:assert/strict');
const lib = import('./sien-translation-vault.js');
const entry = (word, keep, mine, pub, offsets) => ({
  id:crypto.randomUUID(), word, jp:word, keep, mine, pub, learn:mine, offsets, created:'2026-12-17',
});
test('own sentence and its selected occurrence stay together, even with a different gloss',async()=>{
  const {exampleSelection,writeExpression}=await lib,db=storage();
  const e=entry('数','mine','수많은','무수한',[2,4,0]);
  e.learn='수많다';
  const packet=saved=>({...row(),target:e.word,original:'数と数',...exampleSelection(e,saved,'수많은 수많은 건물.\n좋은 날.','무수한 건물.')});
  await writeExpression(packet([]),db);
  const text=db.files.get('일본어/数.md');
  assert.match(text,/数と\[\[数\]\]\n>수많은 ==수많은== 건물\.\n>좋은 날\./);
  assert.match(text,/  - 수많다/);
  assert(!text.includes('무수한'));
  assert.equal((await writeExpression(packet([e]),db)).changed,0);
  assert.throws(()=>exampleSelection(e,[e],'','무수한 건물.'));
  assert.equal(e.pub,'무수한');
  assert.deepEqual(e.offsets,[2,4,0]);
});
test('same Korean phrase preserves the chosen source and permits an exact, reversible switch',async()=>{
  const {exampleSelection,writeExpression}=await lib,db=storage();
  const pub=entry('雨','pub','비','비',[0,3,0]),mine={...pub,keep:'mine'};
  const packet=(e,old)=>({...row(),...exampleSelection(e,old,'아침에 비가 왔다.','비 오는 날')});
  await writeExpression(packet(pub,[]),db);
  const path='일본어/雨.md',first=db.files.get(path);
  assert(first.includes('>==비== 오는 날'));
  assert(!JSON.stringify(packet(pub,[])).includes('아침에'));
  db.files.set(path,first.replace('오는 날','오는 저녁'));
  await assert.rejects(writeExpression(packet(mine,[pub]),db));
  assert(db.files.get(path).includes('오는 저녁'));
  db.files.set(path,first.replaceAll('\n','\r\n'));
  await writeExpression(packet(mine,[pub]),db);
  assert(db.files.get(path).includes('>아침에 ==비==가 왔다.\r\n'));
  assert.equal((await writeExpression(packet(mine,[pub]),db)).changed,0);
  await writeExpression(packet(pub,[mine]),db);
  assert.equal(db.files.get(path),first.replaceAll('\n','\r\n'));
});
test('different sources do not overwrite one another, including switches of a shared owner',async()=>{
  const {exampleSelection,writeExpression}=await lib,db=storage();
  const a=entry('雨','mine','빗속','비',[0,0,0]);
  const b=entry('日','mine','하루','날',[2,4,5]);
  const c=entry('星','pub','별빛','별',[4,7,7]);
  const save=(e,old)=>writeExpression({...row(),original:'雨の日に星',target:e.word,
    ...exampleSelection(e,old,'빗속의 하루. 별빛.','비 오는 날. 별.')},db);
  const text=e=>db.files.get('일본어/'+e.word+'.md');
  await save(a,[]); await save(b,[a]); await save(c,[a,b]);
  assert(text(a).includes('>==빗속==의 ==하루==. 별빛.'));
  assert(text(b).includes('![[雨#^'));
  assert(text(c).includes('>비 오는 날. ==별==.'));
  const switched={...a,keep:'pub'};
  await save(switched,[a,b,c]);
  assert(text(a).includes('>==비== 오는 날. ==별==.'));
  assert(text(b).includes('>빗속의 ==하루==. 별빛.'));
  assert(!text(b).includes('![[雨#^'));
  assert(!text(c).includes('빗속'));
  assert(text(c).includes('![[雨#^'));
  assert.equal((await save(switched,[switched,b,c])).changed,0);
});
const row = () => ({
  id: 'sample',
  number: 2,
  category: '예문',
  title: '날씨',
  target: '雨',
  original: '雨の日',
  published: '비 오는 날',
  items: [{ word: '雨', jp: '雨', pub: '비', learn: '비', part: '명사', reading: 'あめ', level: 3 }],
});
function storage() {
  const files = new Map();
  return {
    files,
    read: async (plan) => files.get(plan.path) ?? null,
    write: async ({ plan, next }) => files.set(plan.path, next),
  };
}
test('one save creates a Japanese note; subsequent words share the first block without a duplicate', async () => {
  const { writeExpression } = await lib,
    db = storage(),
    r = row();
  assert.deepEqual(await writeExpression(r, db), { path: '일본어/雨.md', changed: 1 });
  r.target = '日';
  r.items.push({ word: '日', jp: '日', learn: '날', pub: '날' });
  await writeExpression(r, db);
  assert.deepEqual([...db.files.keys()], ['일본어/雨.md', '일본어/日.md']);
  const first = db.files.get('일본어/雨.md'),
    block = first.match(/\^([a-f0-9]{6})\n$/)[1];
  assert.match(first, /\[\[雨\]\]の\[\[日\]\]/);
  assert(db.files.get('일본어/日.md').endsWith('![[雨#^' + block + ']]\n'));
  assert.equal((await writeExpression(r, db)).changed, 0);
});
test('existing properties and body survive adding a meaning and source', async () => {
  const { writeExpression } = await lib,
    db = storage(),
    r = row();
  const note =
    '---\r\n암기상태: true\r\n복습날짜:\r\n  - "251001"\r\nJLPT급수: 4\r\n발음: あめ\r\n뜻:\r\n  - 빗물\r\n출처:\r\n  - 교재\r\n---\r\n개인 기록\r\n';
  db.files.set('일본어/雨.md', note);
  await writeExpression(r, db);
  const actual = db.files.get('일본어/雨.md');
  for (const line of note.trim().split('\r\n')) assert(actual.split('\r\n').includes(line));
  assert(actual.includes('  - "번역"\r\n'));
  assert.equal((await writeExpression(r, db)).changed, 0);
});
test('cannot select a path, overwrite changed prose or partially update on failed preflight', async () => {
  const { writeExpression } = await lib,
    db = storage(),
    r = row();
  for (const word of ['../x', 'foo/bar', 'a\\b', 'file.md', 'NUL', 'a\nb', 'a#b']) {
    const invalid = row();
    invalid.target = invalid.items[0].word = word;
    await assert.rejects(writeExpression(invalid, db));
  }
  assert.equal(db.files.size, 0);
  await writeExpression(r, db);
  const edited = db.files.get('일본어/雨.md').replace('오는', '내리는');
  db.files.set('일본어/雨.md', edited);
  await assert.rejects(writeExpression(r, db));
  assert.equal(db.files.get('일본어/雨.md'), edited);
  const clean = storage();
  clean.files.set('일본어/日.md', '사용자 파일');
  r.target = '日';
  r.items.push({ word: '日', jp: '日', learn: '날', pub: '날' });
  await assert.rejects(writeExpression(r, clean));
  assert.equal(clean.files.size, 1);
});
test('memo belongs to the selected note, is editable and idempotent, and preserves manually written text',async()=>{
  const {writeExpression}=await lib,db=storage(),r=row();
  const owner='일본어/雨.md',destination='일본어/日.md';
  r.items.push({word:'日',jp:'日',learn:'날',pub:'날'});
  r.target='日';
  r.annotation={id:crypto.randomUUID(),text:'유사문법 정리\r\n\r\n- 次第に: 점점, 서서히\n- 동사ます형+次第: ~하자마자 바로\n- ～次第で: ~하기에 따라서'};
  await writeExpression(r,db);
  const body=db.files.get(destination);
  assert(!db.files.get(owner).includes('유사문법'));
  assert.match(body,/!\[\[雨#\^[0-9a-f]+\]\][\s\S]*> \[!tip\] 유사문법 정리\n> - 次第に: 점점, 서서히\n> - 동사ます형\+次第: ~하자마자 바로\n> - ～次第で: ~하기에 따라서\n$/);
  assert.equal((await writeExpression(r,db)).changed,0);
  r.annotation.text='수정한 내용';
  await writeExpression(r,db);
  assert(!db.files.get(destination).includes('次第'));
  assert.match(db.files.get(destination),/> \[!tip\] 메모\n> - 수정한 내용/);
  db.files.set(destination,db.files.get(destination).replace('수정한 내용','직접 쓴 기록'));
  r.annotation.text='새 메모';
  await writeExpression(r,db);
  assert.match(db.files.get(destination),/직접 쓴 기록[\s\S]*새 메모/);
  r.annotation.text='';
  await writeExpression(r,db);
  assert.match(db.files.get(destination),/직접 쓴 기록/);
  assert(!db.files.get(destination).includes('새 메모'));
});
test('arbitrary memo lines cannot escape into a new block or template',async()=>{
  const {writeExpression}=await lib,db=storage(),r=row();
  r.annotation={id:crypto.randomUUID(),text:'안전한 기록\n<% test %>\n---\n![[다른 파일]]'};
  await writeExpression(r,db);
  const note=db.files.get('일본어/雨.md');
  assert(!note.includes('<%') && !note.includes('![['));
  assert.match(note,/\n> - ---\n/);
});
test('short comparison uses a separate tip only when chosen, without accumulating duplicates',async()=>{
  const {writeExpression}=await lib,db=storage(),r=row();
  r.annotation={id:crypto.randomUUID(),text:'한 줄 메모',mine:'거의',pub:'대략',kind:'표현 다듬기'};
  await writeExpression(r,db);
  const note=db.files.get('일본어/雨.md');
  assert.match(note,/> \[!tip\] 번역 비교\n> - 기록 유형 · 표현 다듬기\n> - 내 표현 · 거의\n> - 출판본 표현 · 대략/);
  assert.match(note,/> \[!tip\] 메모\n> - 한 줄 메모/);
  assert.equal((await writeExpression(r,db)).changed,0);
});
