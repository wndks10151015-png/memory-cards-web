// node tools/build-japanese.cjs <path to @patdx/kuromoji@1.0.4>
// Repack IPADIC offline. The WebView only holds one flat buffer plus a row index.
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {gzipSync} = require('node:zlib');
const assert = require('node:assert/strict');
const pkg = path.resolve(process.argv[2]);
const dir = path.join(__dirname,'../vendor/kuromoji-ipadic');
const {version,exports:entry} = require(path.join(pkg,'package.json'));
assert.equal(version,'1.0.4');

async function build(){
  const src = fs.readFileSync(path.join(pkg,'build/index.mjs'),'utf8');
  const end = src.indexOf('var Tokenizer_default = Tokenizer;');
  const map = 'this.token_info_dictionary.target_map[trie_id]';
  assert(end>0 && src.slice(0,end).includes(map));
  const engine = '// Derived from @patdx/kuromoji 1.0.4 (Apache-2.0). Prefix search returns row IDs directly.\n'
    + src.slice(0,end).replace(map,'trie_id').replace(/[ \t]+$/gm,'')+'export {Tokenizer};\n';
  fs.writeFileSync(path.join(dir,'tokenizer.js'),engine);
  const {TokenizerBuilder} = await import(pathToFileURL(path.join(pkg,'build/index.mjs')));
  const {default:Loader} = await import(pathToFileURL(path.join(pkg,entry['./node'])));
  const t = await new TokenizerBuilder({loader:new Loader({dic_path:path.join(pkg,'dict')+path.sep})}).build();
  const unknown = t.unknown_dictionary, dic = t.token_info_dictionary;
  const costs = t.viterbi_searcher.connection_costs.buffer;
  const classes = [], chars = Buffer.alloc(65536);
  for(let i=0;i<chars.length;i++){
    const cls = unknown.lookup(String.fromCharCode(i));
    classes[cls.class_id]=cls;
    chars[i]=cls.class_id;
  }
  const stats=(d,id)=>[0,2,4].map(offset=>d.dictionary.getShort(id+offset));
  const unk = Object.entries(unknown.target_map).map(([cls,ids])=>
    [cls,ids.map(id=>[...stats(unknown,id),unknown.getFeatures(id)])]);
  const rows=Object.values(dic.target_map).flat().map(id=>[dic.getFeatures(id).split(',')[0],id]);
  rows.sort(([a],[b])=>a<b?-1:a>b?1:0);
  const tags=new Map(), records=Buffer.alloc(64*1024*1024);
  let p=0;
  for(const [word,id] of rows){
    const fields=dic.getFeatures(id).split(',');
    assert(word && fields.length===10,JSON.stringify(fields));
    const tag=fields.slice(1,7).join(',');
    if(!tags.has(tag))tags.set(tag,tags.size);
    const lemma=fields[7]===word?'':fields[7], reading=fields[8];
    for(const n of stats(dic,id)){records.writeInt16LE(n,p);p+=2;}
    records.writeUInt16LE(tags.get(tag),p);p+=2;
    for(const s of [word,lemma,reading])records.writeUInt8(s.length,p++);
    p++;
    const str=word+lemma+reading;
    assert.equal(records.write(str,p,'utf16le'),str.length*2);
    p+=str.length*2;
  }
  const meta=Buffer.from(JSON.stringify({version:1,classes,unk,tags:[...tags.keys()],count:rows.length,costs:costs.length}));
  const header=Buffer.alloc(4+meta.length+meta.length%2);
  header.writeUInt32LE(meta.length);
  meta.copy(header,4);
  const data=Buffer.concat([header,chars,Buffer.from(costs.buffer,costs.byteOffset,costs.byteLength),records.subarray(0,p)]);
  const gz=gzipSync(data,{level:9});
  fs.writeFileSync(path.join(dir,'ipadic.bin'),gz);
  console.log({rows:rows.length,bytes:data.byteLength,gzip:gz.length});
  // Optional output for the offline Obsidian plugin. No module loader or
  // network fetch is required at run time in the mobile WebView.
  if(process.argv[3]){
    const out=path.resolve(process.argv[3]);
    const adapter=fs.readFileSync(path.join(__dirname,'../sien-translation-japanese.js'),'utf8')
      .replace(/^import [^\n]+\n/,'').replace('export function createJapaneseAnalyzer','function createJapaneseAnalyzer');
    fs.writeFileSync(path.join(out,'japanese.js'),engine.replace('export {Tokenizer};','')+
      adapter+'\nmodule.exports = {createJapaneseAnalyzer};\n');
    for(const name of ['ipadic.bin','COPYING.txt','LICENSE-2.0.txt','NOTICE.txt'])
      fs.copyFileSync(path.join(dir,name),path.join(out,name));
  }
}
build().catch(e=>{console.error(e);process.exitCode=1;});
