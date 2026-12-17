// node tools/build-verb-tags.cjs path/to/jmdict-eng-3.6.2.json [plugin/features]
// The derived data is separately licensed CC BY-SA 4.0. See vendor/jmdict/NOTICE.txt.
const fs=require('node:fs');
const path=require('node:path');
const dir=path.resolve(__dirname,'../vendor/jmdict');
const dict=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
if(dict.dictDate!=='2026-12-15')throw Error('Check source attribution before updating');
const accepts=(list,s)=>list.includes('*')||list.includes(s);
const records=new Map(), conflicts=new Set();
for(const entry of dict.words){
  const local=new Map();
  for(const sense of entry.sense){
    const pos=sense.partOfSpeech;
    const flags=Number(pos.includes('vi'))+2*Number(pos.includes('vt'));
    if(!flags)continue;
    for(const kana of entry.kana){
      if(!accepts(sense.appliesToKana,kana.text))continue;
      const forms=[kana.text,...entry.kanji.map(k=>k.text).filter(k=>
        accepts(kana.appliesToKanji,k)&&accepts(sense.appliesToKanji,k))];
      for(const word of forms){
        const suffix=pos.includes('vs')?'する':'';
        const key=word+suffix+'/'+kana.text+suffix;
        local.set(key,(local.get(key)||0)|flags);
      }
    }
  }
  // A single entry may explicitly include both vi and vt senses. Do not
  // combine conflicting homographs from separate dictionary entries.
  for(const [key,flags] of local){
    if(records.has(key)&&records.get(key)!==flags)conflicts.add(key);
    records.set(key,flags);
  }
}
const certain=[...records].filter(([k])=>!conflicts.has(k)).sort(([a],[b])=>a<b?-1:a>b?1:0);
fs.writeFileSync(path.join(dir,'verbs.json'),JSON.stringify(Object.fromEntries(certain))+'\n');
if(process.argv[3]){
  for (const file of ['verbs.json','NOTICE.txt','CC-BY-SA-4.0.txt'])
    fs.copyFileSync(path.join(dir,file),path.join(process.argv[3],'jmdict-'+file));
}
console.log('Unambiguous verb keys:',certain.length);
