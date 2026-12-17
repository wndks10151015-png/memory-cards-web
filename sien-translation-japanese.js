import {Tokenizer} from './vendor/kuromoji-ipadic/tokenizer.js';

// IPADIC is sorted by UTF-16 surface. Narrow a range one character at a
// time and pass all homographs to Kuromoji's original Viterbi search.
function unpack(data) {
  const view = new DataView(data);
  const size = view.getUint32(0,true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,size)));
  if (meta.version !== 1) throw Error('Unsupported IPADIC version');
  let p = 4 + size + size%2;
  const types = new Uint8Array(data,p,65536);
  p += types.length;
  const costs = new Int16Array(data,p,meta.costs);
  p += costs.byteLength;
  const rows = new Uint32Array(meta.count);
  for (let i=0; i<rows.length; i++) {
    rows[i]=p;
    p += 12 + 2*(view.getUint8(p+8)+view.getUint8(p+9)+view.getUint8(p+10));
  }
  if (p!==data.byteLength) throw Error('Damaged IPADIC data');
  function lower(lo,hi,j,c) {
    while (lo<hi) {
      const mid=(lo+hi)>>>1, r=rows[mid];
      const code=view.getUint8(r+8)<=j ? -1 : view.getUint16(r+12+j*2,true);
      if (code<c) lo=mid+1;
      else hi=mid;
    }
    return lo;
  }
  function commonPrefixSearch(tail) {
    const results=[];
    let lo=0, hi=rows.length;
    for (let j=0; lo<hi && j<tail.length; j++) {
      const c=tail.charCodeAt(j);
      lo=lower(lo,hi,j,c);
      hi=lower(lo,hi,j,c+1);
      const ids=[];
      while (lo<hi && view.getUint8(rows[lo]+8)===j+1) ids.push(rows[lo++]);
      if (ids.length) results.push({k:tail.slice(0,j+1),v:ids});
    }
    return results;
  }
  const known={
    dictionary:{getShort:i=>view.getInt16(i,true)},
    getFeatures(i) {
      const n=view.getUint8(i+8), m=view.getUint8(i+9), k=view.getUint8(i+10);
      const s=String.fromCharCode(...new Uint16Array(data,i+12,n+m+k));
      const word=s.slice(0,n), base=s.slice(n,n+m)||word, reading=s.slice(n+m);
      return [word,meta.tags[view.getUint16(i+6,true)],base,reading,reading].join(',');
    }
  };
  const entries=[], target_map={};
  for (const [cls,items] of meta.unk) target_map[cls]=items.map(row=>(entries.push(row)-1)*6);
  const unknown={
    lookup:c=>meta.classes[types[c.charCodeAt(0)]], target_map,
    dictionary:{getShort:i=>entries[Math.floor(i/6)][(i%6)/2]},
    getFeatures:i=>entries[i/6][3]
  };
  const tokenizer=new Tokenizer({
    trie:{commonPrefixSearch}, token_info_dictionary:known, unknown_dictionary:unknown,
    connection_costs:{get:(a,b)=>costs[a*costs[1]+b+2]}
  });
  return {tokenizer, forms:word=>(commonPrefixSearch(word).find(r=>r.k===word)?.v||[])
    .map(i=>known.getFeatures(i).split(','))};
}

function hiragana(s) {
  return (s||'').replace(/[ァ-ヶ]/gu,c=>String.fromCharCode(c.charCodeAt(0)-96));
}

function baseReading(t,forms) {
  if (t.surface_form===t.basic_form) return hiragana(t.reading);
  // A reading on an inflected token is not the reading of its headword.
  const candidates=forms(t.basic_form).filter(f=>f[1]===t.pos && f[7]===t.basic_form && f[5]===t.conjugated_type);
  const readings=[...new Set(candidates.map(f=>hiragana(f[8])))];
  if (readings.length<2) return readings[0]||'';
  const surface=hiragana(t.reading);
  let best=0, answer='';
  for (const reading of readings) {
    let n=0;
    while (n<surface.length && surface[n]===reading[n]) n++;
    if (n>best) { best=n; answer=reading; }
    else if (n===best) answer='';
  }
  return answer;
}

function auxiliary(t) {
  if (t.pos==='助動詞') return /^(た|だ|です|ます|う|よう|ぬ|ない|たい|れる|られる|せる|させる)$/.test(t.basic_form) && t.surface_form!=='ずん';
  if (t.pos==='助詞') return t.pos_detail_1==='接続助詞' && /^(て|で|ば)$/.test(t.surface_form);
  return (t.pos==='動詞' || t.pos==='形容詞') && /^(非自立|接尾)$/.test(t.pos_detail_1) &&
    /^(いる|おる|ある|しまう|おく|れる|られる|せる|させる|ない|たい)$/.test(t.basic_form);
}

function interpret(tokens,forms) {
  const [head,second]=tokens;
  if (!head || tokens.some(t=>t.word_type!=='KNOWN') || !head.basic_form || head.basic_form==='*') return null;
  let lemma=head.basic_form, reading=baseReading(head,forms), consumed=1, kind;
  if (head.pos==='動詞') kind='verb';
  else if (head.pos==='形容詞' || head.pos_detail_1==='形容動詞語幹') kind='adjective';
  else if (head.pos==='名詞' && head.pos_detail_1==='サ変接続' && second?.pos==='動詞' && second.basic_form==='する') {
    kind='verb';
    lemma+='する';
    if (reading) reading+='する';
    consumed=2;
  } else if (head.pos==='名詞' && /^(一般|サ変接続)$/.test(head.pos_detail_1) && tokens.length===1) kind='noun';
  else return null;
  if (!tokens.slice(consumed).every(auxiliary)) return null;
  if (!/^[\p{Script=Han}ぁ-ゖァ-ヺ々ーゝゞヽヾヶ・]{1,40}$/u.test(lemma)) return null;
  return {lemma,reading,kind,part:({verb:'동사',adjective:'형용사',noun:'명사'})[kind]};
}

// Do not promote arbitrary clauses to dictionary entries. Keep the entire
// prefix, including case particles, and only inflect the final predicate.
function expressionCandidate(tokens,forms) {
  if (tokens.length<2 || tokens.some(t=>t.word_type!=='KNOWN'||!t.reading||t.reading==='*')) return null;
  let last=tokens.length-1;
  while (last>0 && auxiliary(tokens[last])) last--;
  const predicate=tokens[last];
  if (!last || !['動詞','形容詞'].includes(predicate.pos) || !predicate.basic_form || predicate.basic_form==='*') return null;
  const reading=baseReading(predicate,forms);
  if (!reading) return null;
  const prefix=tokens.slice(0,last);
  return {
    lemma:prefix.map(t=>t.surface_form).join('')+predicate.basic_form,
    reading:hiragana(prefix.map(t=>t.reading).join(''))+reading,
  };
}

// Offsets come from the original selection, before Unicode normalization.
// Reject partial words even when the selected text occurs elsewhere.
function locate(text,word,offset) {
  if (typeof text!=='string' || !word || word.length>60) return null;
  if (!Number.isSafeInteger(offset) || offset<0) {
    offset=text.indexOf(word);
    if (offset<0 || text.lastIndexOf(word)!==offset) return null;
  }
  if (text.slice(offset,offset+word.length)!==word) return null;
  const left=text.slice(Math.max(0,offset-100),offset).normalize('NFKC');
  const right=text.slice(offset+word.length,offset+word.length+100).normalize('NFKC');
  const selected=word.normalize('NFKC');
  return {text:left+selected+right,start:left.length,end:left.length+selected.length};
}

export function createJapaneseAnalyzer(loadBytes,loadVerbTags,loadExpressions) {
  let pending, tags, expressions;
  async function load() {
    const bytes=await loadBytes();
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return unpack(await new Response(stream).arrayBuffer());
  }
  return async (original,word,offset)=>{
    const span=locate(original,word,offset);
    if (!span) return null;
    pending ??= load().catch(e=>{pending=undefined;throw e;});
    const {tokenizer,forms}=await pending;
    let pos=0;
    const selected=[];
    for (const token of tokenizer.tokenize(span.text)) {
      const next=pos+token.surface_form.length;
      if (span.text.slice(pos,next)!==token.surface_form) return null;
      if (next>span.start && pos<span.end) {
        if (pos<span.start || next>span.end) return null;
        selected.push(token);
      }
      pos=next;
      if (pos>=span.end) break;
    }
    if (pos!==span.end) return null;
    const result=interpret(selected,forms);
    if (!result && loadExpressions) {
      const candidate=expressionCandidate(selected,forms);
      if (!candidate) return null;
      try {
        expressions ??= Promise.resolve().then(loadExpressions).catch(e=>{expressions=undefined;throw e;});
        const readings=(await expressions)[candidate.lemma];
        if (Array.isArray(readings) && readings.includes(candidate.reading))
          return {...candidate,kind:'expression',part:'관용구'};
      } catch { /* Let the normal dictionary search handle incomplete installs. */ }
      return null;
    }
    // IPADIC sometimes labels surnames in front of an honorific as common nouns.
    if (result?.kind==='noun' && /^(さん|氏|様|さま|くん|君|先生)/.test(span.text.slice(span.end))) return null;
    if (result?.kind==='verb' && result.reading && loadVerbTags) {
      try {
        tags ??= Promise.resolve().then(loadVerbTags).catch(e=>{tags=undefined;throw e;});
        const code=(await tags)[result.lemma+'/'+result.reading];
        result.part=({1:'자동사',2:'타동사',3:'자동사, 타동사'})[code]||'';
      } catch { result.part=''; } // Optional data can arrive later via sync.
    }
    return result;
  };
}
