// Each transaction advances the current location and its changed sentences together.
// A tiny, synchronous journal covers a tab closing before IndexedDB finishes a write.
const pendingPrefix = 'sien.translation.pending.';
const conflictMessage =
  '다른 창에서 번역 기록이 변경됐습니다. 이 창의 입력을 따로 복사한 뒤 새로고침해 주세요.';

export async function openProgress() {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('sien-translation-progress', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('progress');
      req.result.createObjectStore('sentences', { keyPath: 'i' });
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  db.onversionchange = () => db.close();
  const stores = ['progress', 'sentences'];
  let revision = null;
  function read() {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores);
      const position = tx.objectStore('progress').get('position');
      const sentences = tx.objectStore('sentences').getAll();
      tx.oncomplete = () => resolve({ position: position.result, sentences: sentences.result });
      tx.onabort = () => reject(tx.error);
    });
  }
  function commit({ base, position, sentences }) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      const head = tx.objectStore('progress');
      let conflict = false;
      const current = head.get('position');
      current.onsuccess = () => {
        if (current.result?.revision === position.revision) return;
        if ((current.result?.revision ?? null) !== base) {
          conflict = true;
          tx.abort();
          return;
        }
        const rows = tx.objectStore('sentences');
        for (const sentence of sentences) rows.put(sentence);
        head.put(position, 'position');
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(conflict ? new Error(conflictMessage) : tx.error);
    });
  }
  // Transactions are queued on the same stores, so the predecessor can be
  // checked even when the user moves through several sentences very quickly.
  function save(index, books, sentences, migrating = false) {
    const next = crypto.randomUUID();
    const change = structuredClone({ base: revision, position: { revision: next, index, books }, sentences });
    const key = pendingPrefix + next;
    let journaled = false;
    if (!migrating) {
      try {
        localStorage.setItem(key, JSON.stringify(change));
        journaled = true;
      } catch {
        /* The primary store can still have space. */
      }
    }
    revision = next;
    return commit(change).then(
      () => {
        if (journaled) localStorage.removeItem(key);
      },
      (err) => {
        if (journaled && err?.message === conflictMessage) localStorage.removeItem(key);
        throw err;
      },
    );
  }
  async function load() {
    let data = await read();
    revision = data.position?.revision ?? null;
    const pending = [];
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(pendingPrefix)) continue;
      const value = localStorage.getItem(key);
      if (!value) continue;
      const change = JSON.parse(value);
      if (change.position.revision === revision) localStorage.removeItem(key);
      else pending.push(change);
    }
    // Replay only a contiguous chain that starts at the persisted revision.
    // Never replace another tab's changes with an older recovery record.
    let recovered = false;
    while (pending.length) {
      const matches = pending.filter((p) => p.base === revision);
      if (!matches.length) break;
      if (matches.length > 1) throw new Error(conflictMessage);
      const change = matches[0];
      await commit(change);
      revision = change.position.revision;
      localStorage.removeItem(pendingPrefix + revision);
      pending.splice(pending.indexOf(change), 1);
      recovered = true;
    }
    if (recovered) data = await read();
    if (!data.position) return null;
    revision = data.position.revision;
    const { index, books } = data.position;
    const rows = {},
      entries = [];
    for (const record of data.sentences) {
      rows[record.i] = record.row;
      entries.push(...record.entries);
    }
    entries.sort((a, b) => a.order - b.order);
    return { index, books, rows, entries };
  }
  return { load, save };
}
