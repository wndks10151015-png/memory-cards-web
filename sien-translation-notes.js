const normalize = (s) => s.trim().normalize('NFC').toLowerCase();

const unique = (arr) => [...new Set(arr)];

// pub/mine and offsets always point to the literal text used for highlighting.
// Only suggest a different meaning when BOTH sentences support the verb reading.
export function selectedMeaning(form, key, lines) {
  const selected = form[key]?.trim() || '';
  if (!/^[가-힣]+(?: +[가-힣]+)*기$/u.test(selected) || !form.jp?.trim()) return selected;
  function after(j, span) {
    const line = lines[j];
    let start = form.offsets?.[j];
    if (!Number.isSafeInteger(start) || start < 0) {
      start = line.indexOf(span);
      if (start < 0 || start !== line.lastIndexOf(span)) return '';
    }
    if (line.slice(start, start + span.length) !== span) return '';
    return line.slice(start + span.length);
  }
  if (!/^(?:始め|はじめ)/u.test(after(0, form.jp.trim())) ||
      !/^\s+시작[하했한할해합함]/u.test(after(key === 'mine' ? 1 : 2, selected))) return selected;
  return selected.slice(0, -1) + '다';
}

function validName(name) {
  const n = name.trim().normalize('NFC');
  if (new TextEncoder().encode(n + '.md').length > 255) return false;
  if (
    !n ||
    n.length > 100 ||
    /[\x00-\x1f<>:"/\\|?*#^[\]]/.test(n) ||
    /^[.]|[. ]$|\.md$/i.test(n) ||
    /^(aux|prn|con|nul|com[0-9]|lpt[0-9])($|\.)/i.test(n)
  )
    return false;
  return true;
}

function cleanLine(s) {
  return s
    .replace(/[\u200B-\u200F\uFEFF]/g, '')
    .replace(/\[\[([^\[\]]+?)\]\]/g, (_, x) => x.split('|').at(-1).split('/').at(-1))
    .replaceAll('==', '')
    .replaceAll('**', '')
    .trim();
}
function parseBook(raw) {
  const body = raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/^---\n[\s\S]*?\n---(?:\n|$)/, '');
  const lines = body.split('\n'),
    out = [];
  const re = /^\s*>\s*\[!example\][+-]?\s*(.+)/i;
  for (let i = 0; i < lines.length; i++) {
    const found = lines[i].match(re);
    if (!found) continue;
    const jp = cleanLine(found[1]),
      ko = [];
    while (i + 1 < lines.length && /^\s*>/.test(lines[i + 1]) && !re.test(lines[i + 1])) {
      const t = cleanLine(lines[++i].replace(/^\s*>\s*(?:-\s+)?/, ''));
      if (t) ko.push(t);
    }
    if (jp && ko.length) out.push([jp, ko.join('\n')]);
  }
  if (!out.length && !lines.some((l) => re.test(l))) {
    const plain = lines.map(cleanLine).filter(Boolean);
    for (let i = 0; i < plain.length - 1; i++) {
      if (/[ぁ-ヿ一-龯]/.test(plain[i]) && /[가-힣]/.test(plain[i + 1])) {
        out.push([plain[i], plain[i + 1]]);
        i++;
      }
    }
  }
  return out;
}
function sourceFrom(file, raw) {
  const path = (file.webkitRelativePath || '').normalize('NFC').split('/').filter(Boolean);
  const top = path.lastIndexOf('자료');
  let category = top >= 0 ? (path.length > top + 2 ? path[top + 1] : '') : path.length >= 2 ? path[0] : '';
  const fm =
    raw
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .match(/^---\n([\s\S]*?)\n---(?:\n|$)/)?.[1] || '';
  const props = (fm.match(/^출처:\s*((?:[ \t]*-[ \t]+[^\n]+(?:\n|$))+)/m)?.[1] || '')
    .split('\n')
    .map((x) =>
      x
        .trim()
        .replace(/^-\s+/, '')
        .replace(/^["']|["']$/g, ''),
    )
    .filter((x) => x && x !== '번역');
  return { category: category || props[0] || '', title: file.name.replace(/\.md$/i, '') };
}

const safeMd = (t) =>
  String(t)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/([\\*\x60_~[\]#|=])/g, '\\$1')
    .replace(/\r?\n/g, '<br>');
const yaml = (t) =>
  /^[가-힣ぁ-ヿ一-龯][가-힣ぁ-ヿ一-龯A-Za-z0-9 ·-]*$/u.test(t) ? t : JSON.stringify(String(t));
function yamlList(label, strings) {
  const values = unique(strings.filter(Boolean));
  return label + ':' + (values.length ? values.map((t) => '\n  - ' + yaml(t)).join('') : ' []');
}
function dateText(s) {
  const d = new Date(s),
    pad = (n) => String(n).padStart(2, '0');
  return (
    String(d.getFullYear()).slice(-2) +
    '-' +
    pad(d.getMonth() + 1) +
    '-' +
    pad(d.getDate()) +
    ' ' +
    pad(d.getHours()) +
    ':' +
    pad(d.getMinutes())
  );
}

function sourceList(books) {
  return [...unique(books.flatMap((b) => [b.category, b.title]).filter((s) => s && s !== '번역')), '번역'];
}

function exampleId(i, book, samples) {
  const b = book(i);
  return crc32(utf8.encode(b.id + '|' + (i - b.start + 1) + '|' + samples[i][0]))
    .toString(16)
    .padStart(8, '0')
    .slice(-6);
}

function buildNotes({ entries, groups, book, samples, bounds, resolveMeta }) {
  const indexed = new Map();
  for (const e of entries) {
    if (!indexed.has(e.i)) indexed.set(e.i, []);
    indexed.get(e.i).push(e);
  }
  const entriesFor = (i) => indexed.get(i);
  const files = new Map(),
    owners = new Map(),
    usedIds = new Set();
  for (const e of entries) if (!owners.has(e.i)) owners.set(e.i, e.word);
  const blocks = new Map();
  for (const i of owners.keys()) {
    let id = exampleId(i, book, samples);
    while (usedIds.has(id)) id = (parseInt(id, 16) + 1).toString(16).padStart(6, '0').slice(-6);
    usedIds.add(id);
    blocks.set(i, id);
  }
  for (const g of groups) {
    const word = g[0].word;
    if (!validName(word)) throw Error('사용할 수 없는 파일명입니다.');
    const meta = resolveMeta(g[0]);
    const lines = [
      '---',
      '암기상태: false',
      'JLPT급수: ' + Number(meta.level || 0),
      yamlList(
        'tags',
        meta.part
          .split(/[,，\s]+/)
          .map((t) => t.replace(/^#/, ''))
          .filter(Boolean),
      ),
      yamlList(
        '발음',
        meta.reading.split(/[,，]/).map((t) => t.trim()),
      ),
      yamlList(
        '뜻',
        g.map((e) => e.learn),
      ),
      yamlList('작성시간', [dateText(g[0].created)]),
      yamlList('출처', sourceList(g.map((e) => book(e.i)))),
      '---',
    ];
    for (const i of unique(g.map((e) => e.i))) {
      const owner = owners.get(i),
        id = blocks.get(i);
      if (lines.at(-1) !== '---') lines.push('');
      if (owner === word) {
        lines.push(
          '>[!example]- ' + mdText(i, 0, entriesFor, samples, bounds),
          '>' + mdText(i, 2, entriesFor, samples, bounds).replaceAll('<br>', '\n>'),
          '^' + id,
        );
      } else lines.push('![[' + owner + '#^' + id + ']]');
    }
    files.set(word + '.md', lines.join('\n') + '\n');
  }
  return files;
}

const utf8 = new TextEncoder();
function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function mdText(i, j, entriesFor, samples, bounds) {
  const text = samples[i][j === 0 ? 0 : 1],
    spans = [];
  for (const e of entriesFor(i)) {
    const b = bounds(text, e, j);
    if (b) spans.push([...b, e.word]);
  }
  spans.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
  let last = 0,
    out = '';
  for (const [start, end, word] of spans) {
    if (start < last) continue;
    const phrase = text.slice(start, end);
    out += safeMd(text.slice(last, start));
    out +=
      j === 0
        ? '[[' + word + (word === phrase ? '' : '|' + safeMd(phrase)) + ']]'
        : '==' + safeMd(phrase) + '==';
    last = end;
  }
  return out + safeMd(text.slice(last));
}

export { normalize, unique, validName, parseBook, sourceFrom, sourceList, utf8, crc32, buildNotes, exampleId };
