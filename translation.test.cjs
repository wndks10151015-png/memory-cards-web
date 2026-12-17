const test = require('node:test');
const assert = require('node:assert/strict');
const helpers = import('./sien-translation-notes.js');
const meaning = import('./sien-translation-korean.js').then(m => m.createMeaningResolver(null));

test('a selected Korean verb before 시작 keeps its exact span but suggests the dictionary form', async () => {
  const selectedMeaning = await meaning;
  const f = { jp:'翳り', pub:'기울기', mine:'저물기', offsets:[2,3,3] };
  const lines = ['陽は翳り始めていた。','해는 저물기 시작했다.','해가 기울기 시작했다.'];
  assert.equal(selectedMeaning(f, 'pub', lines), '기울다');
  assert.equal(selectedMeaning(f, 'mine', lines), '저물다');
  assert.equal(f.pub, '기울기');
  assert.deepEqual(f.offsets, [2,3,3]);
  assert.equal(selectedMeaning({jp:'読み',pub:'읽기',offsets:[-1,-1,-1]},'pub',
    ['読みはじめた。','','읽기 시작했어요.']), '읽다');
});

test('form suggestions leave nouns and ambiguous locations untouched', async () => {
  const selectedMeaning = await meaning;
  const form = {jp:'傾き', pub:'기울기',offsets:[-1,-1,-1]};
  assert.equal(selectedMeaning(form, 'pub', ['傾きが大きい。','','기울기가 크다.']), '기울기');
  assert.equal(selectedMeaning({...form,jp:'試合',pub:'경기'}, 'pub', ['試合開始。','','경기 시작.']), '경기');
  const lines = ['翳り、再び翳り始めた。','','기울기, 다시 기울기 시작했다.'];
  const each = (jp,ko) => selectedMeaning({...form,jp:'翳り',offsets:[jp,-1,ko]}, 'pub', lines);
  assert.equal(each(-1,-1), '기울기');
  assert.equal(each(0,lines[2].lastIndexOf('기울기')), '기울기');
  assert.equal(each(lines[0].lastIndexOf('翳り'),0), '기울기');
  assert.equal(each(lines[0].lastIndexOf('翳り'),lines[2].lastIndexOf('기울기')), '기울다');
});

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
