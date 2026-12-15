const test = require('node:test');
const assert = require('node:assert/strict');
const helpers = import('./sien-translation-notes.js');

test('reads Japanese and Korean pairs, preserving multiline callouts and wiki link aliases', async () => {
  const { parseBook } = await helpers;
  const raw =
    '---\r\nkey: value\r\n---\r\n> [!example]- [[語彙/道|みち]]を歩く。\r\n> ==길을== 걷는다.\r\n> 천천히.\r\n^abc123';
  assert.deepEqual(parseBook(raw), [['みちを歩く。', '길을 걷는다.\n천천히.']]);
  assert.deepEqual(parseBook('雨だ。\n비가 온다.'), [['雨だ。', '비가 온다.']]);
  assert.deepEqual(parseBook('> [!example]- 原文だけ'), []);
});

test('sources come from the chosen material and end with a single translation marker', async () => {
  const { sourceFrom, sourceList } = await helpers;
  const first = sourceFrom({ webkitRelativePath: '자료/영화/첫 장면.md', name: '첫 장면.md' }, '');
  const second = sourceFrom({ name: '다음 장면.md' }, '---\n출처:\n  - 단편\n  - 번역\n---\n');
  assert.deepEqual(sourceList([first]), ['영화', '첫 장면', '번역']);
  assert.deepEqual(sourceList([second, first, first]), ['단편', '다음 장면', '영화', '첫 장면', '번역']);
  assert.equal(sourceFrom({ name: '분류 없음.md' }, '').category, '');
});

test('one file per expression, exactly seven properties, one shared example per sentence', async () => {
  const { buildNotes, validName } = await helpers;
  const samples = [['雨の日', '비 오는 날']];
  const entries = ['雨', '日'].map((word, i) => ({
    word,
    i: 0,
    learn: ['비', '날'][i],
    created: '2026-01-02T10:00:00Z',
    memo: 'private',
  }));
  const files = buildNotes({
    entries,
    groups: entries.map((e) => [e]),
    samples,
    book: () => ({ id: 'demo', start: 0, category: '예문', title: '날씨' }),
    resolveMeta: () => ({ level: 0, part: '명사', reading: '' }),
    bounds: (text, e, j) => {
      const at = text.indexOf(j === 0 ? e.word : e.learn);
      return [at, at + 1];
    },
  });
  assert.deepEqual([...files.keys()], ['雨.md', '日.md']);
  for (const md of files.values()) {
    const keys = [...md.split('---')[1].matchAll(/^(\S+):/gm)].map((m) => m[1]);
    assert.deepEqual(keys, ['암기상태', 'JLPT급수', 'tags', '발음', '뜻', '작성시간', '출처']);
    assert.match(md, /출처:\n  - 예문\n  - 날씨\n  - 번역\n---/);
    assert(!md.includes('private'));
  }
  const main = files.get('雨.md');
  assert(main.includes('>[!example]- [[雨]]の[[日]]\n>==비== 오는 ==날=='));
  const id = main.match(/\^([a-f0-9]{6})\n$/)[1];
  assert(files.get('日.md').endsWith('![[雨#^' + id + ']]\n'));
  for (const invalid of ['../外', 'CON', '.', 'a#b', '雨'.repeat(99)])
    assert.equal(validName(invalid), false);
});
