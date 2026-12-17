// Practice uses book-relative offsets. Neither local sentence indexes nor
// Obsidian file handles are portable. A clock is scoped to a single field.
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const material = /^(sample|[a-f0-9]{64})$/;
const pageSize = 400;
const entryPrefix = 'entry/';
const properties = ['jp','mine','pub','word','kind','keep','learn','memo','offsets','edit',
  'customTitle','keepLevel','part','reading','level','readings','id','created','order','titleChecked','expanded'];
const serialized = JSON.stringify;
const distinct = list => [...new Map(list.map(item => [serialized(item), item])).values()];
function verify(ok) {
  if (!ok) throw Error('번역 기록의 형식을 확인할 수 없습니다.');
}
function clean(item) {
  return Object.fromEntries(properties.filter(k => item[k] !== undefined).map(k => [k, item[k]]));
}
// Keep corrections separate from the immutable, content-addressed book.
// The last exported text lets the note writer protect hand-edited examples.
const correctionFields = ['original', 'noteMine', 'notePub'];
export function validOriginal(text) {
  return typeof text === 'string' && !!text.trim() && text.length <= 48000 &&
    !/[\x00-\x08\x0b-\x1f\u2028\u2029]/.test(text);
}
function checkValue(field, value) {
  if (value === null) return;
  if (correctionFields.includes(field)) return verify(validOriginal(value));
  if (field === 'draft') {
    verify(typeof value.draft === 'string' && typeof value.shown === 'boolean');
    return;
  }
  verify(value && typeof value === 'object' && !Array.isArray(value));
  for (const [key, val] of Object.entries(value)) {
    verify(properties.includes(key));
    if (key === 'offsets') verify(Array.isArray(val) && val.length === 3 && val.every(Number.isSafeInteger));
    else if (key === 'readings') verify(Array.isArray(val) && val.every(v => typeof v === 'string'));
    else if (['level','kind','order'].includes(key)) verify(Number.isSafeInteger(val) && val >= 0);
    else if (['customTitle','keepLevel','titleChecked','expanded'].includes(key)) verify(typeof val === 'boolean');
    else verify(typeof val === 'string');
  }
  for (const k of ['jp','word','mine','pub','learn','memo']) verify(typeof value[k] === 'string');
  verify(value.offsets && Number.isInteger(value.kind) && value.kind <= 5);
  if (field !== 'form') verify(value.word && value.jp && value.learn && field === entryPrefix + value.id);
}
function checkVersion(by, field, v) {
  verify(correctionFields.includes(field) || field === 'draft' || field === 'form' || (field.startsWith(entryPrefix) && uuid.test(field.slice(entryPrefix.length))));
  verify(v?.by === by && uuid.test(by) && Number.isSafeInteger(v.at) && v.at >= 0);
  verify(v.clock?.[by] && Object.entries(v.clock).every(([k,n])=>uuid.test(k) && Number.isSafeInteger(n) && n > 0));
  checkValue(field, v.value);
  if (v.copies) {
    verify(Array.isArray(v.copies));
    v.copies.forEach(c => checkValue(field, c));
  }
}
function dominates(a,b) {
  return Object.entries(b.clock).every(([k,n]) => (a.clock[k] || 0) >= n);
}
function join(heads, incoming) {
  if (heads.some(h => dominates(h, incoming))) return heads;
  return [...heads.filter(h => !dominates(incoming, h)), incoming]
    .sort((a,b) => b.at - a.at || b.by.localeCompare(a.by));
}
export function choices(heads) {
  return distinct(heads.flatMap(h => [h.value, ...(h.copies || [])]));
}
function change(heads, value, writer, at, resolved = false) {
  const clock = {};
  for (const h of heads) {
    for (const [key,n] of Object.entries(h.clock)) clock[key] = Math.max(clock[key] || 0, n);
  }
  clock[writer] = (clock[writer] || 0) + 1;
  const next = { by:writer, clock, at, value:structuredClone(value) };
  // Continued typing must not implicitly discard another device's version.
  const copies = resolved ? [] : choices(heads).slice(1).filter(v => serialized(v) !== serialized(value));
  if (copies.length) next.copies = copies;
  return [next];
}
export function captureSentence(row, entries, writer, at = Date.now()) {
  const fields = {
    draft: row.draft || row.shown ? { draft:row.draft, shown:row.shown } : null,
    form: Object.entries(row.form).some(([k,v]) =>
      !['offsets','keep','i','expanded'].includes(k) && v && (!Array.isArray(v) || v.length)) ? clean(row.form) : null,
  };
  for (const key of correctionFields) if (row[key]) fields[key] = row[key];
  for (const entry of entries) fields[entryPrefix+entry.id] = clean(entry);
  const versions = row.versions || {};
  let dirty = false;
  for (const field of new Set([...Object.keys(fields), ...Object.keys(versions)])) {
    const value = fields[field] ?? null, heads = versions[field] || [];
    if (serialized(heads[0]?.value ?? null) === serialized(value)) continue;
    versions[field] = change(heads,value,writer,at);
    dirty = true;
  }
  if (dirty) row.versions = versions;
  return dirty;
}
export function chooseVersion(row, field, index, writer) {
  const heads = row.versions[field], options = choices(heads);
  verify(index >= 0 && index < options.length);
  row.versions[field] = change(heads, options[index], writer, Date.now(), true);
}

// Validate the complete incoming batch before mutating any local sentence.
export function mergeRecords(books, rows, pages, blank, skip = () => false) {
  const sources = new Map(books.map(b => [b.id,b]));
  const changes = new Map();
  for (const page of pages) {
    const b = sources.get(page.book);
    verify(b && material.test(page.book) && page.v === 1 && uuid.test(page.device) &&
      Number.isSafeInteger(page.page) && page.page >= 0 && Array.isArray(page.items));
    for (const [offset, field, version] of page.items) {
      verify(Number.isSafeInteger(offset) && offset >= 0 && offset < b.count && Math.floor(offset / pageSize) === page.page);
      verify(correctionFields.includes(field) === (page.corrections === true));
      checkVersion(page.device, field, version);
      const i = b.start + offset;
      const fields = changes.get(i) || rows[i]?.versions || {};
      const current = fields[field] || [], heads = join(current, version);
      if (heads === current || skip(i)) continue;
      if (!changes.has(i)) changes.set(i, {...fields});
      changes.get(i)[field] = heads;
    }
  }
  for (const [i, fields] of changes) {
    rows[i] ??= { draft:'', shown:false, form:blank() };
    rows[i].versions = fields;
  }
  return [...changes.keys()];
}

export function materialize(rows, entries, touched, blank) {
  const updated = new Set(touched);
  const result = entries.filter(e => !updated.has(e.i));
  for (const i of touched) {
    const row = rows[i];
    for (const [field, heads] of Object.entries(row.versions)) {
      const value = structuredClone(heads[0].value);
      if (field === 'draft') {
        row.draft = value?.draft ?? '';
        row.shown = value?.shown ?? false;
      } else if (correctionFields.includes(field)) {
        if (value === null) delete row[field];
        else row[field] = value;
      } else if (field === 'form') row.form = value ? { ...blank(), ...value } : blank();
      else if (value) result.push({ ...value, i });
    }
    if (row.form.edit && !row.versions[entryPrefix+row.form.edit]?.[0]?.value) row.form.edit = '';
  }
  return result.sort((a,b) => a.order-b.order || String(a.created).localeCompare(String(b.created)) || a.id.localeCompare(b.id));
}

// Upload only this device's changed pages, preserving older versions of
// untouched fields. Other devices' files are never overwritten or removed.
export function collectPages(books, rows, device, remote) {
  const old = new Map(), pending = new Map();
  // Older clients can keep syncing practice pages without seeing new fields.
  const key = (book, page, corrections) => book + ':' + page + (corrections ? ':jp' : '');
  for (const p of remote) {
    if (p.device !== device) continue;
    const id = key(p.book,p.page,p.corrections);
    if (!old.has(id)) old.set(id, new Map());
    for (const item of p.items) {
      const k = item[0] + ':' + item[1], saved = old.get(id).get(k);
      if (!saved || dominates(item[2],saved[2])) old.get(id).set(k,item);
    }
  }
  for (const [index,row] of Object.entries(rows)) {
    if (!row.versions) continue;
    const i = Number(index), b = books.find(b => i>=b.start && i<b.start+b.count);
    verify(b && material.test(b.id));
    const offset = i-b.start, page = Math.floor(offset/pageSize);
    for (const [field, heads] of Object.entries(row.versions)) {
      const corrections = correctionFields.includes(field), id = key(b.id,page,corrections);
      const v = heads.find(h => h.by === device);
      if (!v) continue;
      const k = offset+':'+field, saved = old.get(id)?.get(k);
      if (saved && dominates(saved[2],v)) continue;
      checkVersion(device,field,v);
      if (!pending.has(id)) pending.set(id,{v:1,device,book:b.id,page,...(corrections ? {corrections:true} : {}),items:new Map(old.get(id))});
      pending.get(id).items.set(k,[offset,field,v]);
    }
  }
  return [...pending.values()].map(p=>({...p,items:[...p.items.values()]}));
}

// An existing profile can already hold changes from retired devices. Include
// missing versions in this writer's own encrypted vault pages. Never forge a
// peer's version clock, change its file or upload these copies to the Gist.
const pageKey = p => p.book + ':' + p.page + (p.corrections ? ':jp' : '');
export function expandVaultPages(pages) {
  return pages.flatMap(page => {
    const { carried = [], ...own } = page;
    verify(Array.isArray(carried) && carried.every(copy =>
      !copy.carried && copy.device !== own.device && pageKey(copy) === pageKey(own)));
    return [own, ...carried];
  });
}
export function collectVaultPages(books, rows, writer, pages, expanded) {
  const ours = new Map(pages.filter(p => p.device === writer).map(p => [pageKey(p), p]));
  const changes = new Map();
  for (const page of collectPages(books, rows, writer, expanded)) {
    const k = pageKey(page);
    changes.set(k, { ...page, carried: [...(ours.get(k)?.carried || [])] });
  }
  const peers = new Set();
  for (const row of Object.values(rows))
    for (const heads of Object.values(row.versions || {}))
      for (const v of heads) if (v.by !== writer) peers.add(v.by);
  for (const peer of peers) {
    for (const page of collectPages(books, rows, peer, expanded)) {
      const k = pageKey(page);
      const parent = changes.get(k) || ours.get(k) || { ...page, device: writer, items: [] };
      const carried = (parent.carried || []).filter(copy => copy.device !== peer);
      changes.set(k, { ...parent, carried: [...carried, page] });
    }
  }
  return [...changes.values()];
}
