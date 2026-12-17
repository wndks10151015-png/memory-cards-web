// Shared by the study site and the installed plugin. Only structured expression
// data crosses the frame boundary. Paths and Markdown are constructed locally.
import { buildNotes, validName, normalize, unique, sourceList, crc32, utf8 } from './sien-translation-notes.js?v=20261217-6';
export const folder = '일본어';
function check(ok) {
  if (!ok) throw Error('표현이나 예문 형식을 확인해 주세요.');
}
function field(value, max = 250, required = false) {
  check(typeof value === 'string' && value.length <= max && !/[\x00-\x1f\x7f\u2028\u2029]/.test(value));
  const text = value.trim().normalize('NFC');
  check(!required || text);
  return text;
}
function sentence(value) {
  check(
    typeof value === 'string' &&
      value.trim() &&
      value.length <= 48000 &&
      !/[\x00-\x08\x0b-\x1f\u2028\u2029]/.test(value),
  );
  return value;
}
function validateItem(item) {
  const word = field(item?.word, 100, true);
  check(validName(word) && !/[{}]/.test(word));
  const level = item.level ?? 0;
  check(Number.isInteger(level) && level >= 0 && level <= 5);
  const offsets = [0, 1, 2].map((j) => (Number.isSafeInteger(item.offsets?.[j]) ? item.offsets[j] : -1));
  return {
    i: 0,
    word,
    jp: field(item.jp, 250, true),
    pub: field(item.pub || ''),
    learn: field(item.learn, 250, true),
    reading: field(item.reading || ''),
    part: field(item.part || ''),
    level,
    offsets,
    created: new Date(Number.isFinite(Date.parse(item.created)) ? item.created : Date.now()).toISOString(),
  };
}
// A deletion before a repeated word must not move its mark to the first hit.
export function movedOffset(before, after, term, start) {
  if (!term) return -1;
  if (start >= 0 && before.startsWith(term, start)) {
    if (before.slice(0, start + term.length) === after.slice(0, start + term.length)) return start;
    if (after.endsWith(before.slice(start))) return after.length - (before.length - start);
    if (after.startsWith(term, start)) return start;
  }
  return after.indexOf(term);
}
function bounds(text, e, j) {
  const value = j === 0 ? e.jp : e.pub;
  if (!value) return null;
  let start = e.offsets[j];
  if (start < 0 || text.slice(start, start + value.length) !== value) start = text.indexOf(value);
  return start < 0 ? null : [start, start + value.length];
}
// A stable id and a checksum identify only this entry's generated callout.
// Never consume handwritten lines, even when the user edits a generated tip.
function annotation(input, comparison = false) {
  if (input == null) return null;
  check(typeof input.id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(input.id));
  check(typeof input.text === 'string' && input.text.length <= 12000);
  if (comparison) {
    const mine = field(input.mine || ''), pub = field(input.pub || ''), kind = field(input.kind || '', 30);
    const items = kind ? ['기록 유형 · ' + kind] : [];
    if (mine && pub && mine !== pub) items.push('내 표현 · ' + mine, '출판본 표현 · ' + pub);
    if (!items.length) return { id:input.id + '-compare', block:'' };
    input = { id:input.id + '-compare', text:['번역 비교', ...items].join('\n') };
  }
  const lines = input.text.split(/\r\n?|\n/).map(s => s.trim()).filter(Boolean);
  const bullet = /^(?:[-*+•]|\d+\.)\s+/u;
  const escape = s => field(s, 12000, true).replaceAll('&','&amp;').replaceAll('<','&lt;')
    .replaceAll('>','&gt;').replaceAll('%','&#37;').replaceAll('\x60','&#96;')
    .replace(/([\\[\]*_])/g,'\\$1');
  const title = lines.length > 1 && !bullet.test(lines[0]) ? escape(lines.shift().replace(/^#+\s+/u,'')) : '메모';
  const block = lines.length ? ['> [!tip] ' + title, ...lines.map(line => '> - ' + escape(line.replace(bullet,'')))].join('\n') : '';
  return { id:input.id, block };
}
function annotate(body, item, nl) {
  if (!item) return body;
  const stamp = text => '%%sien-memo:' + item.id + ':' + crc32(utf8.encode(text)).toString(16) + '%%';
  const parts = body.split(nl);
  const next = item.block ? [stamp(item.block), ...item.block.split('\n')] : [];
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i].startsWith('%%sien-memo:' + item.id + ':') || !parts[i+1]?.startsWith('> [!tip] ')) continue;
    let end = i + 2;
    while (parts[end]?.startsWith('> - ')) end++;
    if (parts[i] !== stamp(parts.slice(i+1,end).join('\n'))) continue;
    parts.splice(i,end-i,...next);
    return parts.join(nl);
  }
  return next.length ? append(body,next.join(nl),nl) : body;
}
// The original bridge calls its Korean sentence/selection slots published
// and pub. Project the chosen translation into those slots together with
// its own offsets. Do not change the stored publication or the user's draft.
export function exampleSelection(entry, saved, draft, published, source) {
  const mine = e => e.keep === 'mine';
  const index = saved.findIndex(e => e.id === entry.id);
  const old = saved[index];
  const current = saved.slice();
  if (index < 0) current.push(entry);
  else current[index] = entry;
  function side(group, choice) {
    const own = mine(choice);
    if (own && !draft?.trim()) throw Error('내 번역을 찾을 수 없어 저장을 멈췄습니다. 초안을 확인해 주세요.');
    return {
      published: own ? draft : published,
      items: group.filter(e => mine(e) === own).map(e => ({
        word:e.word, jp:e.jp, pub:own ? e.mine : e.pub, learn:e.learn,
        part:e.word === choice.word ? choice.part : e.part,
        reading:e.word === choice.word ? choice.reading : e.reading,
        level:e.word === choice.word ? choice.level : e.level,
        created:e.created, offsets:[e.offsets[0], -1, e.offsets[own ? 1 : 2]],
      })),
    };
  }
  const result = side(current, entry);
  function prior(choice) {
    const previous = side(saved, choice);
    if (source) {
      previous.original = (mine(choice) ? source.noteMine : source.notePub) ?? source.base;
      if (previous.original !== source.text) for (const item of previous.items)
        item.offsets[0] = movedOffset(source.text, previous.original, item.jp, item.offsets[0]);
    }
    return previous;
  }
  if (old && old.word === entry.word && mine(old) !== mine(entry)) result.previous = prior(old);
  if (source) {
    if (source.text !== source.base) result.baseOriginal = source.base;
    const owner = saved.find(e => mine(e) === mine(entry));
    if (owner) {
      const snapshot = prior(owner);
      if (snapshot.original !== source.text) result.priorSource = snapshot;
    }
  }
  return result;
}

function plansFor(input, all = false) {
  check(input && Array.isArray(input.items) && input.items.length > 0 && input.items.length <= 128);
  const ordinal = input.number;
  check(Number.isSafeInteger(ordinal) && ordinal > 0 && ordinal <= 10000000);
  check(input.id === 'sample' || /^[a-f0-9]{64}$/.test(input.id));
  const b = {
    category: field(input.category, 200, true),
    title: field(input.title, 300, true),
    id: input.id,
    start: 1 - ordinal,
  };
  const samples = [[sentence(input.original), sentence(input.published)]];
  const entries = input.items.map(validateItem);
  const target = field(input.target, 100, true);
  const owner = entries[0].word;
  const words = all ? entries.map(e => e.word) : [owner, target];
  const groups = unique(words).map((word) => entries.filter((e) => e.word === word));
  check(groups.every((g) => g.length > 0));
  check(!entries.some((e) => e.word !== owner && normalize(e.word) === normalize(owner)));
  // Use the immutable import for block IDs, even when the displayed text changes.
  const blockSamples = input.baseOriginal === undefined ? samples : [[sentence(input.baseOriginal)]];
  const notes = buildNotes({ entries, groups, book: () => b, samples, blockSamples, bounds, resolveMeta: (e) => e });
  return groups.map((group) => {
    const e = group[0],
      name = e.word + '.md',
      text = notes.get(name);
    const selected = e.word === target ? input.annotation : null;
    const memo = annotation(selected), comparison = annotation(selected, true);
    const example = text.split('\n---\n').slice(1).join('\n---\n').trimEnd();
    check(example.length > 0);
    return {
      name,
      path: folder + '/' + name,
      text: annotate(annotate(text, comparison, '\n'), memo, '\n'),
      memo, comparison,
      example,
      owner: e.word === owner,
      add: {
        뜻: unique(group.map((i) => i.learn)),
        출처: sourceList([b]),
        발음: e.reading
          .split(/[,，]/)
          .map((t) => t.trim())
          .filter(Boolean),
        tags: e.part
          .split(/[,，\s]+/)
          .map((t) => t.replace(/^#/, ''))
          .filter(Boolean),
      },
    };
  });
}

export function prepareSave(input) {
  const plans = plansFor(input);
  let priorSide;
  if (input.priorSource) {
    const { items, original, published } = input.priorSource;
    check(Array.isArray(items) && items[0]?.word);
    priorSide = { ...input, items, original, published, baseOriginal:input.baseOriginal ?? input.original,
      target:items[0].word, annotation:null };
    if (plans[0].name === items[0].word + '.md') plans[0].previous = plansFor(priorSide)[0].example;
  }
  if (!input.previous) return plans;
  // On a change of side, reconstruct the *old* generated block from
  // structured fields. Never treat caller-supplied Markdown as editable.
  const old = { ...input, items:input.previous.items, published:input.previous.published,
    original:input.previous.original ?? input.original, baseOriginal:input.baseOriginal ?? input.original, annotation:null };
  const before = plansFor(old, true);
  const target = plans.at(-1);
  const previous = before.find(p => p.name === target.name);
  check(previous && old.items.filter(e => e.word === input.target).length === 1);
  target.previous = previous.example;
  const remaining = old.items.filter(e => e.word !== input.target);
  // Moving the first expression can change who holds the example on
  // either side. Only update exact generated blocks and references.
  const changes = [];
  function relink(priorPlans, nextPlans) {
    for (const plan of nextPlans) {
      const prior = priorPlans.find(p => p.name === plan.name);
      check(prior && ![...plans,...changes].some(p => normalize(p.name) === normalize(plan.name)));
      if (prior.example === plan.example) continue;
      changes.push({ ...plan, previous:prior.example, existingOnly:true, add:{ 뜻:[], 출처:[] } });
    }
  }
  if (remaining.length) {
    relink(before, plansFor({ ...old, items:remaining, target:remaining[0].word }, true));
  }
  if (target.owner && input.items.length > 1) {
    const rest = input.items.slice(1);
    relink(plansFor(priorSide ?? { ...input, items:rest, target:rest[0].word, annotation:null }, true),
      plansFor(input,true).slice(1));
  }
  return [...changes, ...plans];
}
function protect() {
  throw Error('기존 노트의 속성이나 예문을 안전하게 합칠 수 없어 변경하지 않았습니다.');
}
function decode(value) {
  if (value.startsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      protect();
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replaceAll("''", "'");
  return value;
}
// Do not reserialize the user's entire YAML. Append only missing list entries,
// leaving dates, review fields, unknown keys, comments and line endings intact.
function extend(lines, key, values) {
  if (!values.length) return;
  const starts = lines.map((line, i) => (line.startsWith(key + ':') ? i : -1)).filter((i) => i >= 0);
  if (starts.length > 1) protect();
  if (!starts.length) {
    lines.push(key + ':', ...values.map((v) => '  - ' + JSON.stringify(v)));
    return;
  }
  const start = starts[0],
    raw = lines[start].slice(key.length + 1).trim();
  let end = start + 1,
    indent = '  ',
    existing = [];
  while (end < lines.length && /^\s*-\s+/.test(lines[end])) {
    const match = lines[end].match(/^(\s*)-\s+(.+?)\s*$/);
    if (!match) protect();
    indent = match[1];
    existing.push(decode(match[2]));
    end++;
  }
  if (raw && raw !== '[]') {
    if (end > start + 1) protect();
    if (raw.startsWith('[')) {
      if (!raw.endsWith(']')) protect();
      try {
        existing = JSON.parse(raw);
      } catch {
        if (/['"{}\[\]]/.test(raw.slice(1, -1))) protect();
        existing = raw
          .slice(1, -1)
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean);
      }
      if (!Array.isArray(existing) || existing.some((v) => typeof v !== 'string')) protect();
    } else {
      if (/^[|>{&*!]|(?:^|\s)#/.test(raw)) protect();
      existing = [decode(raw)];
    }
  }
  if ((key === 'tags' || key === '발음') && existing.length) return;
  const more = values.filter((v) => !existing.includes(v));
  if (!more.length) return;
  if (raw) {
    lines.splice(
      start,
      1,
      key + ':',
      ...[...existing, ...more].map((v) => indent + '- ' + JSON.stringify(v)),
    );
  } else {
    if (end < lines.length && /^\s+\S/.test(lines[end]) && !lines[end].trimStart().startsWith('#')) protect();
    const index = key === '출처' && existing.at(-1) === '번역' ? end - 1 : end;
    lines.splice(index, 0, ...more.map((v) => indent + '- ' + JSON.stringify(v)));
  }
}
export function mergeNote(prior, plan) {
  if (prior === null && plan.existingOnly) protect();
  if (prior === null) return plan.text;
  if (typeof prior !== 'string') protect();
  const match = prior.match(/^(\uFEFF?---)(\r?\n)([\s\S]*?)\r?\n---(\r?\n|$)([\s\S]*)$/);
  if (!match) protect();
  const [, head, nl, front, divider, body] = match;
  const lines = front.split(nl);
  if (!lines.some((l) => /^뜻:/.test(l))) protect();
  for (const [key, values] of Object.entries(plan.add)) extend(lines, key, values);
  const next = plan.example.replaceAll('\n', nl);
  let result = body;
  if (plan.previous) {
    const last = plan.previous.replaceAll('\n', nl);
    const framed = nl + body + nl;
    const oldLine = nl + last + nl, newLine = nl + next + nl;
    const at = framed.indexOf(oldLine);
    const blockId = (plan.owner ? next : last).split(nl).at(-1);
    if (blockId.startsWith('^')) {
      const ids = body.split(nl).filter(line => line.trimEnd().endsWith(blockId));
      const expected = at >= 0 ? last : next;
      if (ids.length !== Number(expected.endsWith(blockId))) protect();
    }
    if (at >= 0) {
      if (at !== framed.lastIndexOf(oldLine) || (last !== next && framed.includes(newLine))) protect();
      result = (framed.slice(0, at) + newLine + framed.slice(at + oldLine.length)).slice(nl.length, -nl.length);
    } else if (!framed.includes(newLine) || framed.indexOf(newLine) !== framed.lastIndexOf(newLine)) protect();
  } else if (plan.owner) {
    const id = next.split(nl).at(-1);
    const parts = body.split(nl),
      hits = parts.map((s, n) => (s === id ? n : -1)).filter((n) => n !== -1);
    if (hits.length) {
      if (hits.length !== 1) protect();
      const end = hits[0],
        start = end - next.split(nl).length + 1;
      const old = parts.slice(start, end + 1).join(nl);
      // Re-highlight only a previously generated example with identical prose.
      const plain = (s) =>
        s.replace(/\[\[([^\[\]]+?)\]\]/g, (_, x) => x.split('|').at(-1)).replaceAll('==', '');
      if (start < 0 || !old.startsWith('>[!example]- ') || plain(old) !== plain(next)) protect();
      if (old !== next) {
        const links = (s) => s.match(/\[\[.*?\]\]/g) || [];
        if (
          links(old).every((link) => links(next).includes(link)) &&
          (old.match(/==[^=]+==/g) || []).every((mark) => next.includes(mark))
        ) {
          parts.splice(start, end - start + 1, next);
          result = parts.join(nl);
        }
      }
    } else if (body.split(nl).some((s) => s.trimEnd().endsWith(id))) protect();
    else result = append(body, next, nl);
  } else if (!body.split(nl).some((s) => s.trim() === next)) result = append(body, next, nl);
  result = annotate(result, plan.comparison, nl);
  result = annotate(result, plan.memo, nl);
  return head + nl + lines.join(nl) + nl + '---' + (divider || nl) + result;
}
function append(body, text, nl) {
  return body + (body ? (body.endsWith(nl) ? nl : nl + nl) : '') + text + nl;
}
// Preflight both the example owner and target before the first write.
// Always create the referenced block before an embed. A retry is idempotent.
export async function writeExpression(input, adapter) {
  const changes = [];
  for (const plan of prepareSave(input)) {
    const prior = await adapter.read(plan);
    const next = mergeNote(prior, plan);
    if (prior !== next) {
      adapter.validate?.(prior, next, plan);
      changes.push({ plan, prior, next });
    }
  }
  changes.sort((a,b) => Number(b.plan.owner) - Number(a.plan.owner));
  for (const change of changes) await adapter.write(change);
  return { path: folder + '/' + input.target + '.md', changed: changes.length, ...(input.annotation && { annotated:true }) };
}
