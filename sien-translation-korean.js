// The Korean text, its selection and the restored dictionary form are separate.
// Only the dictionary form goes into learn. Do not change pub, mine or offsets.
function position(line, text, offset) {
  if (Number.isSafeInteger(offset) && offset >= 0)
    return line.slice(offset, offset + text.length) === text ? offset : -1;
  const first = line.indexOf(text);
  return first === line.lastIndexOf(text) ? first : -1;
}

// Garu offsets count code points; DOM offsets count UTF-16 units. Tokens share
// the span of their original Korean word, including attached punctuation.
function groupTokens(model, line) {
  const offsets = [0];
  for (const c of line) offsets.push(offsets.at(-1) + c.length);
  const groups = [];
  for (const token of model.analyze(line).tokens) {
    if (/^S/.test(token.pos)) continue;
    const start = offsets[token.start], end = offsets[token.end];
    if (start == null || end == null) continue;
    if (groups.at(-1)?.start !== start || groups.at(-1).end !== end)
      groups.push({ start, end, tokens:[] });
    groups.at(-1).tokens.push(token);
  }
  return groups;
}

// Some irregular ㄷ stems have the same surface spelling as an unrelated
// regular ㄹ verb. Prefer the selected Japanese sense over a statistical tie.
function disambiguate(stem, surface, jp, left) {
  if (stem === '날으' || (stem === '나' && surface === '나는' && jp.includes('飛'))) return '날';
  if (/^걸[어었으]/.test(surface) && /^(걷|걸)$/.test(stem)) {
    if (/[掛懸架賭]/u.test(jp)) return '걸';
    if (/歩/u.test(jp)) return '걷';
    if (/(?:그림|사진|액자|외투|옷|전화|말|목숨|돈|모자|벽에|옷걸이에)(?:을|를)?\s*$/.test(left)) return '걸';
    if (/(?:길|거리|걸음|걸음씩|한참|천천히)(?:을|를)?\s*$/.test(left)) return '걷';
  }
  if (/^들[어었으]/.test(surface) && /^(듣|들)$/.test(stem)) {
    if (/[聞聴訊]/u.test(jp)) return '듣';
    if (/[持挙掲]/u.test(jp) || /気に入/u.test(jp)) return '들';
    if (/(?:노래|음악|목소리|소리|소식|말|이야기|강의|설명|질문|대답)(?:을|를|이|가)?\s*$/.test(left)) return '듣';
    if (/(?:가방|손|고개|짐|우산|생각|마음에)(?:을|를|이|가)?\s*$/.test(left)) return '들';
  }
  if (/^물[어었으]/.test(surface) && /^(묻|물)$/.test(stem)) {
    if (/[問尋訊聞]/u.test(jp)) return '묻';
    if (/[噛咬銜]/u.test(jp)) return '물';
  }
  return stem;
}

const predicate = /^(VV|VA|VCN|XSV|XSA|VX)$/;
function stemOf(tokens, surface) {
  const i = tokens.findIndex(t => predicate.test(t.pos));
  // A noun homograph can win the stem tag even when the analyzer found
  // a connective ending. Require exact coverage and exclude copulas.
  if (i < 0 && tokens.length === 2 && tokens[0].pos === 'NNG' && tokens[1].pos === 'EC' &&
      /^(게|고|며|면서|지만|도록)$/.test(tokens[1].text) &&
      surface === tokens[0].text + tokens[1].text) return tokens[0].text;
  if (i < 0) return '';
  const head = tokens[i];
  // Nominal roots of 하다/되다/스럽다 and other derivational suffixes
  // are part of the lemma. Never promote an isolated noun to a verb.
  const roots = tokens.slice(0, i);
  if (!roots.every(t => /^(NNG|NNP|XR|XPN|MAG)$/.test(t.pos))) return '';
  const base = roots.map(t => t.text).join('');
  if (base && (!surface.startsWith(base) || surface === base)) return '';
  let stem = base + head.text;
  if (!/^[가-힣]+$/.test(stem)) return '';
  const rest = tokens.slice(i + 1);
  const aux = rest.find(t => t.pos === 'VX');
  if (aux && aux.text !== '있') {
    // Keep a joined compound's actual prefix (어두워진 → 어두워지다).
    // The last auxiliary can be contracted, e.g. 해, 졌, 봤, 줬.
    const first = aux.text[0];
    const initial = Math.floor((first.charCodeAt(0) - 0xac00) / 588);
    const start = Math.max(1, stem.length - 1);
    const at = [...surface].findIndex((c, j) =>
      j >= start && Math.floor((c.charCodeAt(0) - 0xac00) / 588) === initial);
    if (at < 1) return '';
    stem = surface.slice(0, at) + aux.text;
  }
  // Do not expand a short selection into an unselected compound.
  if (surface.length < stem.length) return '';
  return stem;
}

export function createMeaningResolver(model) {
  const cache = new Map();
  return (form, key, lines) => {
    const selected = form[key]?.trim() || '', jp = form.jp?.trim() || '';
    if (!jp || !selected || !/^[가-힣]+(?:[ \t]+[가-힣]+)*[.!?…]?$/u.test(selected)) return selected;
    const j = key === 'mine' ? 1 : 2, line = lines[j];
    const start = position(line, selected, form.offsets?.[j]);
    if (start < 0) return selected;
    const text = selected.replace(/[.!?…]$/u, '');
    const end = start + text.length;
    // Preserve a genuine noun like 기울기. The model also labels it a noun
    // in 기울기 시작했다, so check the aligned construction in both languages.
    if (text.endsWith('기') && text.length > 1 && /^\s+시작[하했한할해합함]/u.test(line.slice(end))) {
      const at = position(lines[0], jp, form.offsets?.[0]);
      if (at < 0) return selected;
      if (/^(?:始め|はじめ)/u.test(lines[0].slice(at + jp.length))) return text.slice(0,-1) + '다';
    }
    if (!model) return selected;
    // Bound work on pasted chapters. Keep surrounding words for disambiguation.
    const from = Math.max(0, start - 240), context = line.slice(from, end + 240);
    if (!cache.has(context)) {
      try { cache.set(context, groupTokens(model, context)); }
      catch { return selected; }
      if (cache.size > 4) cache.delete(cache.keys().next().value);
    }
    const groups = cache.get(context);
    const words = [...text.matchAll(/[가-힣]+/gu)];
    const wordAt = k => {
      const { index, 0: surface } = words[k], offset = start + index;
      if (/[가-힣]/u.test(line[offset - 1] || '')) return null;
      const group = groups.find(g => g.start <= offset - from && g.end >= offset - from + surface.length);
      if (!group || /[가-힣]/u.test(context.slice(group.start, offset - from))) return null;
      return { surface, tokens:group.tokens, index };
    };
    const k = words.length - 1;
    let word = wordAt(k);
    if (!word) return selected;
    // Progressive/resultative 있다 can cover the end of the selected span.
    // Retain negative or modal auxiliaries: 읽지 않다, 보고 싶다.
    if (k && word.tokens.some(t => t.pos === 'VX' && t.text === '있')) {
      const previous = wordAt(k - 1);
      if (previous?.tokens.some(t => t.pos === 'EC' && /^(아|어|고|여)$/.test(t.text))) word = previous;
    }
    const { surface, tokens, index } = word;
    const stem = stemOf(tokens, surface);
    if (!stem) return selected;
    const lemma = disambiguate(stem, surface, jp, line.slice(Math.max(0, start + index - 32), start + index));
    const result = text.slice(0, index) + lemma + '다';
    return result.length <= 250 ? result : selected;
  };
}

// No selected text is included in asset requests. Start loading only when
// the user enters translation practice, never on a background library sync.
export async function loadKorean() {
  const { Garu } = await import('./vendor/garu-ko-0.15.8/dist/browser.js');
  return createMeaningResolver(await Garu.load());
}
