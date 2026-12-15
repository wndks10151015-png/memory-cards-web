const test = require('node:test');
const assert = require('node:assert/strict');
const lib = import('./sien-translation-vault.js');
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
