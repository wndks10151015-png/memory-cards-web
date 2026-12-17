const test = require('node:test');
const assert = require('node:assert/strict');
const korean = import('./sien-translation-korean.js');
let meaning;
test.before(async () => {
  const { Garu } = await import('./vendor/garu-ko-0.15.8/dist/node.js');
  const { createMeaningResolver } = await korean;
  meaning = createMeaningResolver(await Garu.load());
});
function check(line, pub, expected, jp = '表現', start = line.indexOf(pub)) {
  const form = { jp, pub, mine:pub, offsets:[0,start,start] };
  const before = structuredClone(form);
  for (const key of ['mine','pub'])
    assert.equal(meaning(form, key, [jp,line,line]), expected, line + ' ' + key + ' ' + pub);
  assert.deepEqual(form, before);
}
test('verbal endings, tense, contractions, relatives, honorifics and connective forms', () => {
  check('남자가 책을 읽었다.', '읽었다', '읽다');
  check('달리다가 넘어졌다.', '달리다가', '달리다');
  check('아무것도 몰랐던 날', '몰랐던', '모르다');
  check('창밖을 내다봤다.', '내다봤다', '내다보다');
  check('호텔로 돌아온 뒤로도', '돌아온', '돌아오다');
  check('그는 친구를 도왔다.', '도왔다', '돕다');
  check('집을 지었다.', '지었다', '짓다');
  check('이미 떠났을 것이다.', '떠났을', '떠나다');
  check('어머니가 오셨습니다.', '오셨습니다', '오다');
  check('그는 웃으며 말했다.', '웃으며', '웃다');
  check('새가 하늘을 날았다.', '날았다', '날다', '飛んだ');
  check('새가 날고 있었다.', '날고 있었다', '날다', '飛んでいた');
  check('눈이 내리는 밤', '내리는', '내리다');
  check('창문을 열었다.', '열었', '열다');
});
test('inflected adjectives and irregular stems', () => {
  check('날씨가 추웠다.', '추웠다', '춥다');
  check('부드러운 바람', '부드러운', '부드럽다');
  check('아름다웠던 풍경', '아름다웠던', '아름답다');
  check('하늘이 파랗고 맑았다.', '파랗고', '파랗다');
  check('빨간 우산을 들었다.', '빨간', '빨갛다');
  check('그녀는 예뻐서 유명했다.', '예뻐서', '예쁘다');
  check('낯선 사람이 왔다.', '낯선', '낯설다');
  check('🪟 창이 하얗게 변했다.', '하얗게', '하얗다');
  check('조용했던 골목', '조용했던', '조용하다');
  check('걸음이 빨랐다.', '빨랐다', '빠르다');
  check('바람이 세차게 불었다.', '세차게', '세차다');
});
test('derived words, idiomatic selections and auxiliary predicates', () => {
  check('그가 말했다.', '말했다', '말하다');
  check('조심스럽게 다가왔다.', '조심스럽게', '조심스럽다');
  check('오래된 책', '오래된', '오래되다');
  check('어두워진 거리', '어두워진', '어두워지다');
  check('널브러져 있던 교수를 찾았다.', '널브러져 있던', '널브러지다');
  check('그는 웃고 있었다.', '웃고 있었다', '웃다');
  check('문이 열려 있었다.', '열려', '열리다');
  check('그는 미소를 지었다.', '미소를 지었다', '미소를 짓다');
  check('그 말을 이해할 수 없었다.', '이해할 수 없었다', '이해할 수 없다');
  check('보이지 않는 손', '보이지 않는', '보이지 않다');
  check('친구가 보고 싶었다.', '보고 싶었다', '보고 싶다');
  check('공부하던 학생', '공부하던', '공부하다');
});
test('homographs, repeated words, nouns, adverbs, grammar fragments and free text', () => {
  check('길을 걸었다.', '걸었다', '걷다','歩いた');
  check('그림을 벽에 걸었다.', '걸었다', '걸다','掛けた');
  check('벽에 사진을 걸었다.', '걸었다', '걸다');
  check('노래를 들었다.', '들었다', '듣다','聞いた');
  check('가방을 들었다.', '들었다', '들다','持った');
  check('길을 물었다.', '물었다', '묻다','尋ねた');
  check('개가 물었다.', '물었다', '물다','噛んだ');
  const repeated = '음악을 들었다. 다시 가방을 들었다.';
  check(repeated,'들었다','듣다','聴いた');
  check(repeated,'들었다','들다','持った',repeated.lastIndexOf('들었다'));
  check(repeated,'들었다','들었다','聞いた',-1);
  check('기울기가 크다.', '기울기', '기울기','傾き');
  check('달리기 대회', '달리기', '달리기','競走');
  check('친구가 학생이고 나는 교사다.', '학생이고', '학생이고','学生');
  check('저녁밥을 먹었다.', '먹었다', '먹었다','食べた',0);
  check('친구와 이야기했다.', '이야기', '이야기','話');
  check('바다 근처에서 살았다.', '바다', '바다','海');
  check('절반 가까이 읽었다.', '절반 가까이', '절반 가까이','半分');
  check('천천히 걸었다.', '천천히', '천천히','ゆっくり');
  check('호텔로 돌아온 뒤로도 읽었다.', '뒤로도', '뒤로도','てからも');
  check('찾지 못했다.', '따로 쓴 뜻', '따로 쓴 뜻','探す');
});
