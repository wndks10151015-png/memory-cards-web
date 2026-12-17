const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const bytes=fs.readFileSync(path.join(__dirname,'vendor/kuromoji-ipadic/ipadic.bin'));
const modulePromise=import('./sien-translation-japanese.js');
let loads=0;
const analyzer=modulePromise.then(m=>m.createJapaneseAnalyzer(()=>{ loads++; return bytes; }));
const cases=[
  ['陽は','翳り','始めていた。','翳る','かげる','verb'],
  ['顔に','翳り','が見えた。','翳り','かげり','noun'],
  ['雨が','降り','、駅で降りた。','降る','ふる','verb'],
  ['雨が降り、駅で','降り','た。','降りる','おりる','verb'],
  ['駅で','降りた','。','降りる','おりる','verb'],
  ['床に','転がっていた','。','転がる','ころがる','verb'],
  ['本を','読み','続けた。','読む','よむ','verb'],
  ['本を','読んでいる','。','読む','よむ','verb'],
  ['また','言われていた','。','言う','いう','verb'],
  ['ご飯を','食べさせられました','。','食べる','たべる','verb'],
  ['日本語を','勉強していた','。','勉強する','べんきょうする','verb'],
  ['風が','冷たかった','。','冷たい','つめたい','adjective'],
  ['町は','静かだった','。','静か','しずか','adjective'],
  ['外は','寒くなかった','。','寒い','さむい','adjective'],
  ['花が','美しく','咲いた。','美しい','うつくしい','adjective'],
  ['黒','一色','の服。','一色','いっしょく','noun'],
  ['本を読んだ。雨が','降った','。','降る','ふる','verb'],
  ['😀本を','読み','始めた。','読む','よむ','verb'],
  ['駅で','待っ','ていた。','待つ','まつ','verb']
];
test('POS, dictionary form and dictionary reading match the selected token in context',async()=>{
  const analyze=await analyzer;
  await Promise.all(cases.map(async ([left,word,right,lemma,reading,kind])=>{
    const m=await analyze(left+word+right,word,left.length);
    assert.deepEqual([m?.lemma,m?.reading,m?.kind],[lemma,reading,kind],left+'['+word+']'+right);
  }));
  assert.equal(loads,1);
});
test('ambiguous positions, partial tokens, names, unknown words and phrases stay intact',async()=>{
  const analyze=await analyzer;
  for(const [text,word,offset] of [
    ['雨が降り、駅で降りた。','降り'],['雨が降り、駅で降りた。','降り',3],
    ['帰ってからも','てからも'],['駅で降りた。','駅で降りた'],['本を読む。','本を読む'],
    ['一色さん','一色'],['一色先生','一色'],['しからずんば','しからずんば'],
    ['絵が美しい。','美し'],['日本語','語',2],['abc123','abc123']
  ]) assert.equal(await analyze(text,word,offset),null,word);
});
test('a failed dictionary download can be retried',async()=>{
  const {createJapaneseAnalyzer}=await modulePromise;
  let calls=0;
  const analyze=createJapaneseAnalyzer(()=>++calls===1?new Uint8Array(2):bytes);
  await assert.rejects(()=>analyze('花が咲いた。','咲いた'));
  assert.equal((await analyze('花が咲いた。','咲いた')).lemma,'咲く');
  assert.equal(calls,2);
});
test('offline verb tags require matching spelling and reading and reuse one data load',async()=>{
  const {createJapaneseAnalyzer}=await modulePromise;
  let calls=0;
  const analyze=createJapaneseAnalyzer(()=>bytes,async()=>{
    calls++;
    return require('./vendor/jmdict/verbs.json');
  });
  assert.equal((await analyze('顔に翳りが見えた。','翳り')).part,'명사');
  assert.equal(calls,0);
  assert.equal((await analyze('陽は翳り始めていた。','翳り')).part,'자동사');
  assert.equal((await analyze('本を読んだ。','読んだ')).part,'타동사');
  assert.equal((await analyze('彼女が笑いながら言った。','笑い')).part,'자동사, 타동사');
  assert.equal(calls,1);
  const missing=createJapaneseAnalyzer(()=>bytes,async()=>({'読む/ほか':1}));
  assert.equal((await missing('本を読んだ。','読んだ')).part,'');
});

test('whole dictionary expressions keep their prefix and normalize the final predicate only',async()=>{
  const {createJapaneseAnalyzer}=await modulePromise;
  let loads=0;
  const analyze=createJapaneseAnalyzer(()=>bytes,null,async()=>{loads++;return require('./vendor/jmdict/expressions.json')});
  for(const [left,surface,right,lemma,reading] of [
    ['人が','列をなして','歩く。','列をなす','れつをなす'],
    ['人が','列を成していた','。','列を成す','れつをなす'],
    ['皆が','列を作った','。','列を作る','れつをつくる'],
    ['彼は','首をかしげた','。','首をかしげる','くびをかしげる'],
    ['特に','気を付けていた','。','気を付ける','きをつける'],
    ['彼は','頭が痛かった','。','頭が痛い','あたまがいたい'],
    ['人が','列をなす','。','列をなす','れつをなす'],
  ]) assert.deepEqual(await analyze(left+surface+right,surface,left.length),
    {lemma,reading,kind:'expression',part:'관용구'},surface);
  for(const [text,surface] of [['本を読んだ。','本を読んだ'],['駅で降りた。','駅で降りた'],
    ['列をなして歩く。','列をなして歩く'],['気を付けて。','気を付'],['列をなした列をなした','列をなした']])
    assert.equal(await analyze(text,surface),null,surface);
  assert.equal(loads,1);
});
test('a missing expression file can recover and a mismatched reading is not substituted',async()=>{
  const {createJapaneseAnalyzer}=await modulePromise;
  let calls=0;
  const analyze=createJapaneseAnalyzer(()=>bytes,null,async()=>{
    if(!calls++)throw Error('still syncing');
    return {'列をなす':['れつをなす'],'列を作る':['ほか']};
  });
  assert.equal(await analyze('列をなした。','列をなした'),null);
  assert.equal((await analyze('列をなした。','列をなした')).reading,'れつをなす');
  assert.equal(await analyze('列を作って。','列を作って'),null);
});
