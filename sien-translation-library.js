// Books are immutable, addressed by the existing hash of [category,title,pairs].
// Each device writes its own position and encrypted practice pages.
// The card Gist is only an account scope. Vault paths never leave the device.
const utf8 = new TextEncoder();
const idPattern = /^[a-f0-9]{64}$/;
const gistPattern = /^[a-f0-9]{32}$/;
const API = 'https://api.github.com';
function check(ok) {
  if (!ok) throw Error('자료의 소유자나 내용을 확인할 수 없습니다.');
}
async function hash(text) {
  const bytes = await crypto.subtle.digest('SHA-256', utf8.encode(text));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
function base64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}
const unbase = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function transform(bytes, codec) {
  const stream = new Blob([bytes]).stream().pipeThrough(codec).getReader();
  let size = 0;
  const chunks = [];
  for (;;) {
    const { done, value } = await stream.read();
    if (done) break;
    size += value.byteLength;
    if (size > 64 * 1024 * 1024) {
      await stream.cancel();
      throw Error('자료 크기를 확인해 주세요.');
    }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}
async function seal(key, name, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = utf8.encode(JSON.stringify(data));
  const gzip = raw.length > 4096 && typeof CompressionStream !== 'undefined';
  const payload = gzip ? await transform(raw, new CompressionStream('gzip')) : raw;
  const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(name) }, key, payload);
  return { v: 1, iv: base64(iv), gzip, data: base64(new Uint8Array(bytes)) };
}
async function open(key, name, file) {
  check(file?.v === 1 && typeof file.data === 'string' && file.data.length < 80 * 1024 * 1024);
  const bytes = await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: unbase(file.iv), additionalData: utf8.encode(name),
  }, key, unbase(file.data));
  const raw = file.gzip ? await transform(bytes, new DecompressionStream('gzip')) : bytes;
  return JSON.parse(new TextDecoder().decode(raw));
}
const wrap = data => ({ content: JSON.stringify(data) });
const materialName = id => 'book-' + id + '.json';
const bookmark = /^position-[a-f0-9-]{36}\.json$/;

const recordName = p => (p.corrections ? 'corrections-' : 'practice-') + p.device + '-' + p.book + '-' + p.page + '.json';
const recordFile = /^(?:practice|corrections)-[a-f0-9-]{36}-(sample|[a-f0-9]{64})-\d+\.json$/;
export function studyDevice(storage) {
  const name = 'sien-translation-device-v1';
  let device = storage.getItem(name);
  if (!device || !bookmark.test('position-' + device + '.json')) {
    device = crypto.randomUUID();
    storage.setItem(name, device);
  }
  return device;
}

// Reuse the owner's verified, non-extractable AES keys. Neither a key nor
// a credential is written to the vault. Cold devices bootstrap via GitHub.
export async function vaultReplica({ account, storage, exchange, keyStore }) {
  const cfg = account();
  check((exchange.localOnly || cfg?.token) && cfg?.username && gistPattern.test(cfg.gistId));
  const owner = cfg.username.toLowerCase(), gistId = cfg.gistId;
  const scope = await hash('translation-library-v1/' + owner + '/' + gistId);
  function connected() {
    const active = account();
    check(active?.token === cfg.token && active.gistId === gistId && active.username.toLowerCase() === owner &&
      storage.getItem('sien-translation-owner-v1') === scope);
  }
  let keys;
  if (exchange.localOnly) {
    const ownerKey = 'sien-translation-owner-v1';
    if (storage.getItem(ownerKey) && storage.getItem(ownerKey) !== scope)
      throw Error('기존 자료와 연결 계정이 달라 동기화를 보류했습니다.');
    const info = await exchange({ op: 'practiceKey', owner, gistId });
    check(info && unbase(info.key).length === 32 && await hash(info.key) === info.tag);
    const key = await crypto.subtle.importKey('raw', unbase(info.key), 'AES-GCM', false, ['encrypt', 'decrypt']);
    check(!storage.getItem(ownerKey) || storage.getItem(ownerKey) === scope);
    storage.setItem(ownerKey, scope);
    keys = new Map([[info.tag, key]]);
  } else keys = await keyStore.get('sien-vault-keys-v1:' + scope);
  if (!keys?.size) return null;
  connected();
  const [tag, key] = keys.entries().next().value;
  const send = async q => {
    connected();
    const result = await exchange({ ...q, owner, gistId });
    connected();
    return result;
  };
  const names = await send({ op: 'list' });
  check(Array.isArray(names));
  const previous = new Map();
  return {
    names, connected, vault: true,
    async read(name) {
      const content = await send({ op: 'read', name });
      const blob = JSON.parse(content);
      check(keys.has(blob.tag));
      const value = await open(keys.get(blob.tag), scope + '/' + name, blob);
      previous.set(name, content);
      return value;
    },
    async write(name, device, value) {
      const blob = await seal(key, scope + '/' + name, value);
      return send({ op: 'put', name, device, previous: previous.get(name),
        content: JSON.stringify({ ...blob, tag }) });
    }
  };
}

export async function syncVaultReviews(options, study, device, pending) {
  const vault = await vaultReplica(options);
  if (!vault) return null;
  const docs = [];
  for (const name of vault.names) {
    if (!name.startsWith(study.PREFIX)) continue;
    const doc = study.validateDoc(await vault.read(name));
    check(doc.kind === 'journal' && name === study.PREFIX + doc.deviceId + '-' +
      String(doc.sequence).padStart(5, '0') + '.json');
    docs.push(doc);
  }
  const changes = study.append(docs, device, pending);
  for (const [name, doc] of Object.entries(changes)) {
    await vault.write(name, device, doc);
    docs.push(doc);
  }
  vault.connected();
  return docs;
}

export function createLibrary({ account, request, headers, storage, cooldown, keyStore, onWrite, writeAfter }) {
  let savedKeys;
  async function reconcile({ books, position, pairs, accept, receive, study }, device, sources, connected) {
    const local = new Set(books.map(b => b.id));
    const remote = new Set(), documents = [];
    let latest, own;
    for (const { names, read } of sources) {
      for (const name of names) {
        if (study && recordFile.test(name)) {
          const page = await read(name);
          check(name === recordName(page));
          documents.push(page);
          continue;
        }
        if (bookmark.test(name)) {
          const point = await read(name);
          check((point.id === 'sample' || idPattern.test(point.id)) && Number.isSafeInteger(point.at) && point.at >= 0 &&
            Number.isSafeInteger(point.stamp) && point.stamp >= 0);
          if (!latest || point.stamp > latest.stamp) latest = point;
          if (name === 'position-' + device + '.json') own = point;
          continue;
        }
        const match = /^book-([a-f0-9]{64})\.json$/.exec(name);
        if (!match) continue;
        const bookId = match[1];
        if (!local.has(bookId) && !remote.has(bookId)) {
          const content = await read(name);
          check(Array.isArray(content) && content.length === 3 && await hash(JSON.stringify(content)) === bookId);
          const [category, title, rows] = content;
          check(typeof title === 'string' && typeof category === 'string' && Array.isArray(rows) && rows.length &&
            rows.every(row => Array.isArray(row) && row.length === 2 && row.every(s => typeof s === 'string' && s.trim())));
          connected();
          await accept({ id: bookId, title, category }, rows);
        }
        remote.add(bookId);
      }
    }
    connected();
    // An encrypted page may arrive before its much larger book via Syncthing.
    // Leave that page untouched and import it on the next pass.
    const available = sources[0]?.vault ? documents.filter(p => p.book === 'sample' ||
      local.has(p.book) || remote.has(p.book)) : documents;
    const updates = study ? await study.merge(available, device) : [];
    if (latest && (latest.id === 'sample' || remote.has(latest.id))) {
      connected();
      receive(latest);
    }
    const files = {};
    for (const b of books) {
      if (remote.has(b.id)) continue;
      const content = [b.category, b.title, pairs(b)];
      check(idPattern.test(b.id) && await hash(JSON.stringify(content)) === b.id);
      const name = materialName(b.id);
      files[name] = content;
    }
    for (const page of updates) {
      check(page.device === device && recordFile.test(recordName(page)));
      if (page.book !== 'sample' && !local.has(page.book) && !remote.has(page.book)) continue;
      const name = recordName(page);
      files[name] = page;
    }
    if (position && (position.id === 'sample' || local.has(position.id)) && (!latest || position.stamp > latest.stamp) &&
        (!own || position.stamp > own.stamp)) {
      const name = 'position-' + device + '.json';
      files[name] = {
        id: position.id, at: position.at, stamp: position.stamp,
      };
    }
    return files;
  }
  async function local(options, exchange) {
    const vault = await vaultReplica({ account, storage, exchange, keyStore });
    if (!vault) return null;
    const device = studyDevice(storage);
    const changes = await reconcile(options, device, [vault], vault.connected);
    for (const [name, value] of Object.entries(changes)) await vault.write(name, device, value);
    return Object.keys(changes).length > 0;
  }

  let connection, verifiedToken, catalog;
  const cache = new Map();
  async function sync({ books, position, pairs, accept, receive, study, fresh = false }) {
    const cfg = account();
    check(cfg?.token && gistPattern.test(cfg.gistId) && cfg.username);
    const owner = cfg.username.toLowerCase();
    const scope = await hash('translation-library-v1/' + owner + '/' + cfg.gistId);
    // A browser profile can change card accounts. Never copy the previous
    // account's imported novels into the newly connected account.
    const binding = 'sien-translation-owner-v1';
    if (storage.getItem(binding) && storage.getItem(binding) !== scope)
      throw Error('기존 자료와 연결 계정이 달라 동기화를 보류했습니다.');
    function connected() {
      const active = account();
      check(active?.token === cfg.token && active.gistId === cfg.gistId &&
        active.username.toLowerCase() === owner && (!storage.getItem(binding) || storage.getItem(binding) === scope));
    }
    const gate = cooldown(storage, cfg.gistId);
    async function api(path, method = 'GET', body) {
      connected();
      const delay = gate.read();
      const until = writeAfter?.(cfg) || 0;
      if (method === 'PATCH' && until > Date.now())
        throw Object.assign(Error('외부 브라우저 연결 대기'), { retryAt: until, deferred: true });
      if (delay && !(method === 'GET' && delay.rate?.resource === 'gist_update' && delay.rate.kind === 'primary')) throw Object.assign(Error('요청 제한'), { retryAt: delay.until });
      try {
        const options = { method, cache: 'no-store', redirect: 'error', headers: headers(cfg.token) };
        if (body) {
          options.headers['Content-Type'] = 'application/json';
          options.body = JSON.stringify(body);
        }
        const result = await request(API + path, options, method === 'GET' ? 'metadata' : 'write', method === 'GET' ? {} : { onResponse: onWrite });
        connected();
        return result;
      } catch (err) {
        gate.save(err);
        throw err;
      }
    }
    function owned(g, expected) {
      check(g?.public === false && g.owner?.login?.toLowerCase() === owner &&
        gistPattern.test(g.id) && (!expected || expected === g.id) && !g.truncated && g.files);
      return g;
    }
    async function create(files) {
      return owned(await api('/gists', 'POST', { public: false, files }));
    }
    async function get(id) {
      check(gistPattern.test(id));
      return owned(await api('/gists/' + id), id);
    }
    async function file(g, name) {
      const f = g.files[name];
      check(f);
      if (!f.truncated) return JSON.parse(f.content);
      const url = new URL(f.raw_url);
      check(url.origin === 'https://gist.githubusercontent.com' && url.pathname.split('/')[2] === g.id);
      // Never attach the GitHub token to a raw file URL.
      const value = await request(url.href, { cache: 'no-store' }, 'file');
      connected();
      return value;
    }
    const keyName = 'sien-keys-' + (await hash('keys/' + scope)) + '.json';
    const libraryName = 'sien-library-' + (await hash('books/' + scope)) + '.json';
    async function discover() {
      const keys = [], libraries = [];
      for (let page = 1; ; page++) {
        const list = await api('/gists?per_page=100&page=' + page);
        check(Array.isArray(list));
        for (const g of list) {
          if (g.public !== false || g.owner?.login?.toLowerCase() !== owner) continue;
          if (g.files?.[keyName]) keys.push(owned(g).id);
          if (g.files?.[libraryName]) libraries.push(owned(g).id);
        }
        if (list.length < 100) break;
      }
      return { keys: keys.sort(), libraries: libraries.sort() };
    }
    if (connection !== scope || verifiedToken !== cfg.token) {
      const user = await api('/user');
      check(user.login?.toLowerCase() === owner);
      if (books.length || study?.hasData) storage.setItem(binding, scope);
      connection = scope;
      verifiedToken = cfg.token;
      cache.clear();
      catalog = null;
    }
    if (!catalog || fresh || !catalog.libraries.length) catalog = await discover();
    if (!catalog.libraries.length && !books.length && !study?.hasData) return;
    storage.setItem(binding, scope);
    const device = studyDevice(storage);
    // Secret Gists are readable by URL. Keep random keys and ciphertext at
    // unrelated addresses. Discover both from the authenticated owner's list.
    if (!catalog.keys.length) {
      check(!catalog.libraries.length);
      const key = base64(crypto.getRandomValues(new Uint8Array(32)));
      const created = await create({ [keyName]: wrap({ v: 1, key }) });
      catalog.keys.push(created.id);
    }
    const keys = new Map();
    for (const id of catalog.keys) {
      if (!cache.has(id)) {
        const record = await file(await get(id), keyName);
        check(record.v === 1 && unbase(record.key).length === 32);
        const key = await crypto.subtle.importKey('raw', unbase(record.key), 'AES-GCM', false, ['encrypt', 'decrypt']);
        cache.set(id, { key, tag: await hash(record.key) });
      }
      const { key, tag } = cache.get(id);
      keys.set(tag, key);
    }
    if (keyStore && catalog.keys.length) {
      const keyId = 'sien-vault-keys-v1:' + scope;
      if (savedKeys !== scope + catalog.keys.join()) {
        connected();
        try {
          if (await keyStore.set(keyId, keys)) savedKeys = scope + catalog.keys.join();
        } catch { /* Some webviews cannot store CryptoKey. Keep cloud sync. */ }
      }
    }
    const sources = [];
    let destination, encryption;
    // If two devices initialized at once, read the union of both libraries.
    for (const id of catalog.libraries) {
      const g = await get(id);
      const header = await file(g, libraryName);
      check(header.v === 1 && keys.has(header.tag) && !g.files[keyName]);
      const key = keys.get(header.tag);
      if (!destination) { destination = id; encryption = key; }
      sources.push({ names: Object.keys(g.files), read: async name => open(key, name, await file(g, name)) });
    }
    const changes = await reconcile({ books, position, pairs, accept, receive, study }, device, sources, connected);
    const files = {};
    if (!destination) {
      const [tag, key] = keys.entries().next().value;
      encryption = key;
      files[libraryName] = wrap({ v: 1, tag });
    }
    for (const [name, value] of Object.entries(changes)) files[name] = wrap(await seal(encryption, name, value));
    if (!Object.keys(files).length) return;
    try {
      const g = destination
        ? owned(await api('/gists/' + destination, 'PATCH', { files }), destination)
        : await create(files);
      if (!destination) catalog.libraries.push(g.id);
      for (const name of Object.keys(files)) {
        const saved = g.files[name];
        check(saved && (saved.truncated ? saved.size === utf8.encode(files[name].content).length
          : saved.content === files[name].content));
      }
      return true;
    } catch (err) {
      catalog = null;
      throw err;
    }
  }
  return { sync, local };
}
