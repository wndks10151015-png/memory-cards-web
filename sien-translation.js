import { folder, writeExpression, exampleSelection, movedOffset } from './sien-translation-vault.js?v=20261217-6';
import { installSuggestions } from './sien-translation-suggestions.js?v=20261216-7';
import { createMeaningResolver, loadKorean } from './sien-translation-korean.js?v=20261217-3';
import { openProgress } from './sien-translation-progress.js?v=20261216-2';
import { createLibrary, studyDevice } from './sien-translation-library.js?v=20261217-11';
import { captureSentence, choices, chooseVersion, collectPages, collectVaultPages, expandVaultPages, materialize, mergeRecords, validOriginal } from './sien-translation-records.js?v=20261217-9';
import {
  normalize,
  unique,
  validName,
  parseBook,
  sourceFrom,
  sourceList,
  utf8,
  exampleId,
} from './sien-translation-notes.js?v=20261217-6';
// Loaded once by the existing study menu. Documents and drafts stay out of the card sync payload.
const host = document.getElementById('translationRoot');
const root = host.attachShadow({ mode: 'open' });
// A shadow-root stylesheet does not block paint. Keep the host's loading
// message in place until both the sheet and the restored exercise are ready.
root.innerHTML = `<slot></slot>
<main hidden>
 <header class="row">
  <div class="title"><button id="home" class="ghost" aria-label="홈으로"><i data-i="left"></i></button><h1 id="heading">번역 연습</h1></div>
  <div class="align">
   <button id="practice"><i data-i="pen"></i>번역 연습</button>
   <button id="dictionary"><i data-i="note"></i>표현 사전 <span class="count" id="count"></span></button>
  </div>
 </header>
 <div class="row" id="tools">
  <button class="ghost" id="choose"><i data-i="book"></i><span id="sub"></span><i data-i="more"></i><span class="load">자료 선택</span></button>
  <div class="row" id="arrows">
   <button id="openSentences" class="ghost" title="문장 목록에서 이동"><span id="position"></span><i data-i="more"></i></button>
   <button class="square" id="prev" aria-label="이전 문장"><i data-i="left"></i></button>
   <button class="square" id="next" aria-label="다음 문장"><i data-i="right"></i></button>
  </div>
 </div>
 <div id="alert" role="alert" hidden></div>
 <details id="recordConflicts" hidden></details>
 <div id="stage"></div>
 <div class="storage"></div>
</main>
<dialog id="originalDialog" aria-labelledby="originalTitle">
 <form id="originalForm">
  <h2 id="originalTitle">원문 수정</h2>
  <p id="originalHelp">연습 기록과 앞으로 저장할 예문에 반영됩니다. 자료 파일은 그대로 유지됩니다.</p>
  <textarea id="originalText" lang="ja" aria-label="일본어 원문" aria-describedby="originalHelp" maxlength="48000" required rows="4" spellcheck="false"></textarea>
  <div class="row">
   <button type="button" class="ghost" id="restoreOriginal">원본 복원</button>
   <button type="button" id="cancelOriginal">취소</button>
   <button type="submit" id="saveOriginal" class="primary">저장</button>
  </div>
 </form>
</dialog>
<dialog id="sentences" aria-labelledby="bookTitle">
 <div class="row"><h2 id="bookTitle"></h2><button class="square" aria-label="닫기" id="closeSentences"><i data-i="close"></i></button></div>
 <div id="progress" class="muted"></div><progress aria-label="출판본과 비교한 문장 수"></progress>
 <form id="jump" hidden><input aria-label="문장 번호" type="number" id="number" min="1" required><button>이동</button></form>
 <div id="items"></div>
</dialog>

<dialog id="confirm" aria-labelledby="question"><p id="question"></p><form method="dialog" class="align"><button value="cancel">취소</button><button value="ok" class="primary">확인</button></form></dialog>
<div id="toast" role="status" hidden></div>
<dialog id="library" aria-labelledby="libraryTitle">
 <div class="row"><h2 id="libraryTitle">자료 선택</h2><button class="square" aria-label="닫기" id="libraryClose"><i data-i="close"></i></button></div>
 <div id="libraryList"></div>
 <div class="option">
  <h3>자료 불러오기</h3>
  <p>옵시디언의 ‘자료’ 폴더나 원문과 번역이 담긴 .md 파일을 선택하세요. 같은 GitHub 학습 계정에서 자료, 내 번역, 메모, 표현 사전과 문장 위치를 공유합니다.</p>
  <p id="syncInfo" role="status"></p>
  <div class="align"><button id="selectFolder"><i data-i="folder"></i>폴더 열기</button><button id="selectOne">파일 열기</button></div>
  <input type="file" webkitdirectory multiple hidden id="folderFiles"><input id="oneFile" type="file" hidden accept=".md">
  <div id="filesInFolder" hidden><select aria-label="폴더의 파일" id="docSelect"></select></div>
  <div id="importReview" hidden>
   <div class="bookFields"><label>자료 종류<input id="category" list="categories" placeholder="예) 소설"></label><label>작품명<input id="workTitle"></label></div>
   <datalist id="categories"><option>소설</option><option>드라마</option><option>영화</option><option>유튜브</option><option>애니</option><option>노래 번역</option><option>다큐멘터리</option><option>예능</option><option>칼럼</option></datalist>
   <p>출처　<strong id="sourcePreview"></strong></p>
   <div class="row"><small id="importCount"></small><button id="useBook" class="primary">이 자료로 연습</button></div>
  </div><div id="importError" role="alert"></div>
 </div>
</dialog>
`;
const stylesReady = new Promise((resolve) => {
  const sheet = document.createElement('link');
  sheet.rel = 'stylesheet';
  sheet.href = './sien-translation.css?v=20261217-6';
  sheet.onload = () => resolve(true);
  sheet.onerror = () => resolve(false);
  root.prepend(sheet);
});
root.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || root.querySelector('dialog[open]')) e.stopPropagation();
});
root.getElementById('home').onclick = () => goHome();
function goHome() {
  document.querySelector('#hSide [data-go="scrHome"]').click();
}
const $ = (id) => root.getElementById(id);
const icons = {
  book: '<path d="M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5q-6-2-10 1v15"/>',
  pen: '<path d="M12 20h9M4 15 16.5 2.5a1.6 1.6 0 0 1 2.3 0l2.7 2.7a1.6 1.6 0 0 1 0 2.3L9 20l-6 1 1-6Zm10-10 5 5"/>',
  note: '<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M3 7h4m-4 5h4m-4 5h4m4-9h5m-5 4h4"/>',
  down: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  more: '<path d="m6 9 6 6 6-6"/>',
  less: '<path d="m6 15 6-6 6 6"/>',
  check: '<path d="m4 12 5 5 11-11"/>',
  eye: '<path d="M2 12Q12-3 22 12 12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  folder:
    '<path d="M3 5a2 2 0 0 1 2-2h5l3 4h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M12 11v6m-3-3h6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  add: '<path d="M5 12h14M12 5v14"/>',
};
const icon = (name) => '<svg aria-hidden="true" viewBox="0 0 24 24">' + icons[name] + '</svg>';
root.querySelectorAll('[data-i]').forEach((el) => (el.outerHTML = icon(el.dataset.i)));

const samples = [
  ['駅に着くと、雨はもうやんでいた。', '역에 도착하니 비는 이미 그쳐 있었다.'],
  ['傘を閉じて、ゆっくり歩き出した。', '우산을 접고 천천히 걷기 시작했다.'],
];
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const kinds = ['어휘 선택', '문형·구문', '잘한 번역', '표현 다듬기', '오역·누락', '기타'];
const names = ['jp', 'mine', 'pub'];
const dataKey = 'sien.translation.practice.v1';

const blank = () => ({
  jp: '',
  mine: '',
  pub: '',
  word: '',
  kind: 0,
  keep: 'pub',
  learn: '',
  memo: '',
  offsets: [-1, -1, -1],
  edit: '',
});
const newRow = () => ({ draft: '', shown: false, form: blank() });
const initial = () => ({ index: 0, rows: samples.map(newRow), entries: [] });
let state = initial(),
  inDictionary = false,
  storageWarning = '',
  fileWarning = '',
  removeWarning = '',
  timer,
  dir = null;
let device, hasRecords = false, deferredMerge = false;
let progressStore,
  lastChange,
  saving = 0,
  nextOrder = 0;
const bySentence = new Map(),
  byWord = new Map();
const row = () => state.rows[state.index];
const entriesFor = (i) => bySentence.get(i) ?? [];
const originalAt = (i) => state.rows[i]?.original ?? samples[i][0];
const values = (i) => [originalAt(i), state.rows[i].draft, samples[i][1]];
const groups = () => [...byWord.values()];
function indexEntries() {
  bySentence.clear();
  byWord.clear();
  for (const e of state.entries) {
    if (e.order === undefined) e.order = nextOrder;
    nextOrder = Math.max(nextOrder, e.order + 1);
    const key = normalize(e.word);
    if (!byWord.has(key)) byWord.set(key, []);
    if (!bySentence.has(e.i)) bySentence.set(e.i, []);
    byWord.get(key).push(e);
    bySentence.get(e.i).push(e);
  }
}
const record = (i) => ({ i, row: state.rows[i], entries: entriesFor(i) });
function signature() {
  return JSON.stringify([state.index, state.books, record(state.index)]);
}
function save(also = [], fromCloud = false) {
  if (storageWarning || !progressStore) return;
  const indexes = unique([state.index, ...also]);
  if (!fromCloud) {
    let dirty = false;
    for (const i of indexes) {
      if (captureSentence(state.rows[i], entriesFor(i), device)) dirty = true;
    }
    if (dirty) {
      hasRecords = true;
      book().stamp = Date.now();
      queueLibrary(1200);
    }
  }
  const next = signature();
  if (!also.length && lastChange === next) return;
  lastChange = next;
  const changes = indexes.map(record);
  saving++;
  warn();
  return progressStore
    .save(state.index, state.books, changes)
    .catch((err) => {
      storageWarning ||= err?.message?.includes('다른 창')
        ? err.message
        : '진행도 저장을 마치지 못했습니다. 새 입력은 따로 복사하고 브라우저 저장 공간을 확인해 주세요.';
    })
    .finally(() => {
      saving--;
      warn();
    });
}

function warn() {
  $('alert').textContent = [storageWarning, fileWarning, removeWarning].filter(Boolean).join(' ');
  $('alert').hidden = !$('alert').textContent;
  const status = storageWarning ? '브라우저 저장 중단' : saving ? '진행도 저장 중…' : '진행도 자동 저장';
  const destination = removing ? '표현 삭제 확인 중…' : writing
    ? '노트 저장 중…'
    : lastFile
      ? lastFile + ' 저장됨'
      : window.SienTranslationHost || dir
        ? '옵시디언 · 일본어'
        : embedded
          ? '옵시디언 연결 대기'
          : '첫 저장 시 일본어 폴더 선택';
  root.querySelector('.storage').textContent = [status, destination, libraryStatus].filter(Boolean).join('　·　');
  $('syncInfo').textContent = libraryStatus || 'GitHub 학습 계정에 연결하면 자료와 번역 기록을 함께 동기화합니다.';
}
// Browser confirm dialogs are suppressed in cross-origin Obsidian frames.
function ask(message) {
  const dialog = $('confirm');
  $('question').textContent = message;
  dialog.returnValue = '';
  return new Promise((resolve) => {
    dialog.onclose = () => resolve(dialog.returnValue === 'ok');
    dialog.showModal();
  });
}
function toast(s) {
  clearTimeout(timer);
  $('toast').textContent = s;
  $('toast').hidden = false;
  timer = setTimeout(() => ($('toast').hidden = true), 2600);
}
// A failed deletion belongs to the current expression, not to the next
// sentence. Never clear a storage or export failure while navigating.
function clearRemoveWarning() {
  if (!removeWarning) return;
  if ($('toast').textContent === removeWarning) {
    clearTimeout(timer);
    $('toast').hidden = true;
  }
  removeWarning = '';
  warn();
}
function go(i, dict = false, fromSync = false) {
  if (!samples[i]) return;
  if (i !== state.index || dict !== inDictionary) clearRemoveWarning();
  if ($('sentences').open) $('sentences').close();
  touchRow(i);
  book(i).at = i - book(i).start;
  if (!fromSync && (state.index !== i || $('library').open)) {
    book(i).stamp = Date.now();
    queueLibrary($('library').open ? 0 : 1600);
  }
  state.index = i;
  inDictionary = dict;
  render();
  host.scrollTo(0, 0);
}
$('prev').onclick = () => go(state.index - 1);
$('next').onclick = () => go(state.index + 1);
$('practice').onclick = () => go(state.index);
$('dictionary').onclick = () => go(state.index, true);
function render() {
  sourceHeader();
  $('stage').classList.toggle('active', !inDictionary && row().shown);
  if (inDictionary) renderDictionary();
  else renderExercise();
  save();
}
function bounds(text, entry, j) {
  const str = entry[names[j]];
  if (!str) return null;
  let off = entry.offsets[j];
  if (off < 0 || text.slice(off, off + str.length) !== str) off = text.indexOf(str);
  return off < 0 ? null : [off, off + str.length];
}
function highlight(text, j, f, saved = []) {
  const selected = bounds(text, f, j),
    ranges = saved.map((r) => bounds(text, r, j)).filter(Boolean);
  const pts = unique([0, text.length, ...(selected || []), ...ranges.flat()]).sort((a, b) => a - b);
  return pts
    .slice(1)
    .map((end, k) => {
      const start = pts[k],
        t = esc(text.slice(start, end));
      if (selected && start >= selected[0] && end <= selected[1]) return '<mark>' + t + '</mark>';
      return ranges.some(([a, b]) => start >= a && end <= b) ? '<u>' + t + '</u>' : t;
    })
    .join('');
}

const sampleSource = {
  start: 0,
  count: samples.length,
  title: '예시 문장',
  category: '연습',
  id: 'sample',
  at: 0,
};
state.books ??= [{ ...sampleSource }];
state.rows = { ...state.rows };
const book = (i = state.index) =>
  state.books.find((b) => i >= b.start && i < b.start + b.count) || state.books[0];
const ordinal = (i) => i - book(i).start + 1;
const numberText = (i) => ordinal(i).toLocaleString('ko-KR');
const atEnd = (i) => ordinal(i) === book(i).count;

function touchRow(i) {
  return (state.rows[i] ??= newRow());
}
function gotoBook(b) {
  go(b.start + (b.at || 0));
  $('library').close();
}
function jumpTo() {
  const input = $('number'),
    n = Number(input.value);
  if (Number.isInteger(n) && n > 0 && n <= book().count) go(book().start + n - 1);
  else {
    input.value = ordinal(state.index);
    input.select();
  }
}
function sourceHeader() {
  const i = state.index,
    b = book(),
    n = Object.keys(state.rows).filter((k) => book(+k) === b && state.rows[k].shown).length,
    total = byWord.size;
  $('heading').textContent = inDictionary ? '표현 사전' : '번역 연습';
  $('sub').textContent =
    b.id === 'sample' && matchMedia('(max-width:1090px)').matches ? '자료 선택' : b.title;
  $('sub').title = b.category + ' / ' + b.title;
  $('position').textContent = numberText(i) + ' / ' + b.count.toLocaleString('ko-KR') + ' 문장';
  $('practice').hidden = !inDictionary;
  $('dictionary').hidden = inDictionary;
  $('tools').hidden = inDictionary;
  $('arrows').hidden = inDictionary;
  $('prev').disabled = i === b.start;
  $('next').disabled = atEnd(i);
  $('bookTitle').textContent = b.title;
  $('bookTitle').title = b.title;
  $('progress').textContent =
    '비교 완료 ' + n.toLocaleString('ko-KR') + ' / ' + b.count.toLocaleString('ko-KR') + '문장';
  $('count').textContent = total;
  const progress = root.querySelector('progress');
  progress.max = b.count;
  progress.value = n;
  $('jump').hidden = b.count <= 12;
  $('number').max = b.count;
  $('number').value = ordinal(i);
  const start = Math.max(b.start, Math.min(i - 4, b.start + b.count - 11));
  $('items').innerHTML = samples
    .slice(start, Math.min(b.start + b.count, start + 11))
    .map((_, k) => {
      const j = start + k,
        num = entriesFor(j).length;
      return (
        '<button aria-current="' +
        (!inDictionary && i === j) +
        '"><span class="num">' +
        String(ordinal(j)).padStart(2, '0') +
        '</span><span class="truncate" lang="ja">' +
        esc(originalAt(j)) +
        '</span>' +
        (num
          ? '<span class="done" aria-label="표현 ' + num + '개">' + num + '</span>'
          : state.rows[j]?.shown
            ? '<span class="done">' + icon('check') + '</span>'
            : '') +
        '</button>'
      );
    })
    .join('');
  [...$('items').children].forEach((el, j) => (el.onclick = () => go(start + j)));
}
function cacheBook(id, items) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('sien-translation-local-books', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('texts');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result,
        tx = db.transaction('texts', items ? 'readwrite' : 'readonly');
      const store = tx.objectStore('texts'),
        r = items ? store.put(items, id) : store.get(id);
      tx.oncomplete = () => {
        db.close();
        resolve(r.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
async function boot() {
  root.querySelector('main').inert = true;
  $('stage').textContent = '진행도를 불러오는 중입니다.';
  try {
    if (!embedded) dir = await savedFolder().catch(() => null);
    device = studyDevice(localStorage);
    progressStore = await openProgress();
    const restored = await progressStore.load();
    const previous = restored ? null : localStorage.getItem(dataKey);
    if (restored || previous) {
      const data = restored ?? JSON.parse(previous);
      if (
        !Array.isArray(data.entries) ||
        !Array.isArray(data.books) ||
        !data.books.length ||
        !data.rows?.[data.index]
      )
        throw Error('Invalid progress');
      state = data;
    }
    for (const b of state.books.slice(1)) {
      const stored = await cacheBook(b.id);
      if (stored?.length !== b.count) throw Error('Missing material');
      stored.forEach((item, i) => (samples[b.start + i] = item));
    }
    indexEntries();
    // Old local rows have no clocks. Seed them once without making them look
    // newer than work on another device. Merge keeps both on a conflict.
    const migrated = [];
    for (const [key,r] of Object.entries(state.rows)) {
      if (captureSentence(r, entriesFor(+key), device, 1)) migrated.push(record(+key));
      if (r.versions) hasRecords = true;
    }
    if (!previous && migrated.length) await progressStore.save(state.index, state.books, migrated, true);
    if (previous) {
      // Keep the legacy snapshot until the new transaction has succeeded.
      await progressStore.save(
        state.index,
        state.books,
        Object.keys(state.rows).map((k) => record(+k)),
        true,
      );
      if (localStorage.getItem(dataKey) === previous) localStorage.removeItem(dataKey);
    }
    lastChange = signature();
  } catch (err) {
    storageWarning = err?.message?.includes('다른 창')
      ? err.message
      : '이전 진행도나 자료를 읽을 수 없어 자동 저장을 중단했습니다. 사이트 데이터와 저장 공간을 확인해 주세요.';
    if (!samples[state.index] || !state.rows[state.index]) {
      state = initial();
      state.books = [{ ...sampleSource }];
      indexEntries();
    }
  }
  root.querySelector('main').inert = false;
  warn();
  touchRow(state.index);
  render();
  showConflicts();
}

let selection = [],
  pendingBook = null,
  ticket = 0;
function openLibrary() {
  queueLibrary(0, true);
  ticket++;
  pendingBook = null;
  selection = [];
  $('filesInFolder').hidden = $('importReview').hidden = true;
  $('importError').textContent = '';
  renderLibraryList();
  $('library').showModal();
}
function renderLibraryList() {
  $('libraryList').replaceChildren();
  for (const b of state.books) {
    const btn = document.createElement('button');
    btn.innerHTML =
      '<span>' +
      esc(b.title) +
      '</span><small>' +
      esc(b.category) +
      ' · ' +
      b.count.toLocaleString('ko-KR') +
      '문장 · ' +
      ((b.at || 0) + 1).toLocaleString('ko-KR') +
      '번째에서 이어서</small>' +
      (book() === b ? icon('check') : '');
    btn.onclick = () => gotoBook(b);
    $('libraryList').append(btn);
  }
}
async function chooseFile(file) {
  if (!file) return;
  const stamp = ++ticket;
  pendingBook = null;
  $('importReview').hidden = true;
  $('importError').textContent = '';
  try {
    const raw = await file.text();
    if (ticket !== stamp) return;
    const pairs = parseBook(raw);
    if (!pairs.length)
      throw Error(
        '원문과 번역을 찾지 못했습니다. 예문 콜아웃이나 일본어와 한국어가 한 줄씩 짝을 이룬 자료를 선택해 주세요.',
      );
    const source = sourceFrom(file, raw);
    $('category').value = source.category;
    $('workTitle').value = source.title;
    pendingBook = { pairs };
    $('importReview').hidden = false;
    $('importCount').textContent = pairs.length.toLocaleString('ko-KR') + '문장';
    updateSource();
  } catch (err) {
    $('importError').textContent = err.message;
  }
}
function updateSource() {
  const cat = $('category').value.trim(),
    title = $('workTitle').value.trim();
  $('sourcePreview').textContent = [cat || '자료 종류', title || '작품명', '번역'].join('  ·  ');
  $('useBook').disabled = !cat || !title || !pendingBook;
}
async function importBook() {
  if (!pendingBook || $('useBook').disabled) return;
  const category = $('category').value.trim(),
    title = $('workTitle').value.trim(),
    { pairs } = pendingBook;
  const stamp = ++ticket;
  $('useBook').disabled = true;
  try {
    const id = await digest(JSON.stringify([category, title, pairs]));
    const existing = state.books.find((b) => b.id === id);
    if (ticket !== stamp) return;
    if (existing) {
      gotoBook(existing);
      return;
    }
    await cacheBook(id, pairs);
    if (ticket !== stamp) return;
    const concurrent = state.books.find((b) => b.id === id);
    if (concurrent) return gotoBook(concurrent);
    const b = { start: samples.length, count: pairs.length, id, category, title, at: 0 };
    pairs.forEach((pair) => samples.push(pair));
    state.books.push(b);
    gotoBook(b);
  } catch {
    $('importError').textContent = '자료를 저장하지 못했습니다. 브라우저의 로컬 저장소를 확인해 주세요.';
  } finally {
    updateSource();
  }
}
$('libraryClose').onclick = () => $('library').close();
$('library').onclose = () => {
  ticket++;
  selection = [];
  pendingBook = null;
  $('docSelect').replaceChildren();
};
$('choose').onclick = openLibrary;
$('openSentences').onclick = () => $('sentences').showModal();
$('closeSentences').onclick = () => $('sentences').close();
$('jump').onsubmit = (e) => {
  e.preventDefault();
  jumpTo();
};
$('selectOne').onclick = () => $('oneFile').click();
$('selectFolder').onclick = () => $('folderFiles').click();
$('oneFile').onchange = (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) {
    $('filesInFolder').hidden = true;
    chooseFile(file);
  }
};
$('folderFiles').onchange = (e) => {
  selection = [...e.target.files]
    .filter((f) => /\.md$/i.test(f.name) && !f.webkitRelativePath.split('/').some((s) => s.startsWith('.')))
    .sort((a, b) => a.webkitRelativePath.localeCompare(b.webkitRelativePath, 'ko'));
  e.target.value = '';
  ticket++;
  pendingBook = null;
  $('importReview').hidden = true;
  $('importError').textContent = selection.length ? '' : '폴더에 마크다운 파일이 없습니다.';
  $('docSelect').replaceChildren(new Option('자료를 선택해 주세요', ''));
  selection.forEach((file, i) => $('docSelect').add(new Option(file.webkitRelativePath, String(i))));
  $('filesInFolder').hidden = !selection.length;
  if (selection.length === 1) {
    $('docSelect').value = '0';
    chooseFile(selection[0]);
  }
};
$('docSelect').onchange = (e) => {
  if (e.target.value === '') {
    ticket++;
    pendingBook = null;
    $('importReview').hidden = true;
  } else chooseFile(selection[+e.target.value]);
};
$('category').oninput = $('workTitle').oninput = updateSource;
$('useBook').onclick = importBook;

// Keep the imported pairs immutable. Their contents identify the book and
// existing Obsidian blocks across reloads, re-imports and devices.
function editOriginal() {
  if (storageWarning || !progressStore) return toast(storageWarning || '저장소를 확인해 주세요.');
  closeSuggestions();
  const i = state.index, before = originalAt(i), base = samples[i][0];
  const dialog = $('originalDialog'), input = $('originalText'), submit = $('saveOriginal');
  const validate = () => { submit.disabled = !validOriginal(input.value) || input.value === before; };
  input.value = before;
  input.oninput = validate;
  input.onkeydown = event => {
    if (!event.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit.click();
    }
  };
  $('restoreOriginal').hidden = before === base;
  $('restoreOriginal').onclick = () => {
    input.value = base;
    validate();
    input.focus();
  };
  $('cancelOriginal').onclick = () => dialog.close();
  $('originalForm').onsubmit = event => {
    event.preventDefault();
    validate();
    if (submit.disabled || i !== state.index || before !== originalAt(i) || storageWarning) return;
    const after = input.value;
    if (after === base) delete row().original;
    else row().original = after;
    for (const item of [row().form, ...entriesFor(i)]) {
      if (item.jp) item.offsets[0] = movedOffset(before, after, item.jp, item.offsets[0]);
    }
    save();
    dialog.close();
    sourceHeader();
    if (row().shown) paint();
    else $('text0').textContent = after;
    toast(after === base ? '처음 불러온 원문으로 복원했습니다.' : '연습용 원문을 수정했습니다.');
  };
  validate();
  dialog.showModal();
  input.focus();
  input.setSelectionRange(0, 0);
  input.scrollTop = 0;
}
function renderExercise() {
  closeSuggestions();
  const i = state.index,
    a = row(),
    stage = $('stage');

  const prev = i > book().start ? originalAt(i - 1) : '';
  const next = atEnd(i) ? '' : originalAt(i + 1);
  stage.innerHTML =
    '<article class="source"><div class="row"><h2 class="label blue">일본어 원문</h2>' +
    '<div class="align sourceActions"><button class="ghost" id="editOriginal">' + icon('pen') + '원문 수정</button>' +
    '<button class="ghost" aria-expanded="false" id="context">앞뒤 문맥 ' +
    icon('more') +
    '</button></div></div><p class="context" lang="ja" hidden>' +
    esc(prev) +
    '</p><p id="text0" lang="ja" class="jp">' +
    esc(originalAt(i)) +
    '</p><p class="context" lang="ja" hidden>' +
    esc(next) +
    '</p></article>';
  $('editOriginal').onclick = editOriginal;
  $('context').hidden = !prev && !next;
  $('context').onclick = () => {
    const open = $('context').getAttribute('aria-expanded') !== 'true';
    $('context').setAttribute('aria-expanded', String(open));
    $('context').innerHTML = (open ? '문맥 접기 ' : '앞뒤 문맥 ') + icon(open ? 'less' : 'more');
    root.querySelectorAll('.context').forEach((p) => (p.hidden = !open));
  };
  if (!a.shown) {
    stage.insertAdjacentHTML(
      'beforeend',
      '<section><div class="row"><label class="label" for="draft">' +
        icon('pen') +
        '내 번역</label><small id="len"></small></div><textarea id="draft" placeholder="한국어로 직접 옮겨 보세요." rows="4"></textarea><div class="row foot"><button id="show" class="primary">' +
        icon('eye') +
        '출판본 보기</button></div></section>',
    );
    const t = $('draft');
    t.value = a.draft;
    const sync = () => {
      a.draft = t.value;
      $('len').textContent = Array.from(t.value).length + '자';
      $('show').setAttribute('aria-disabled', String(!a.draft.trim()));
      save();
    };
    t.oninput = sync;
    sync();
    $('show').onclick = () => {
      if (!t.value.trim()) {
        t.focus();
        return;
      }
      const open = $('context').getAttribute('aria-expanded') === 'true';
      a.shown = true;
      render();
      if (!matchMedia('(any-pointer: coarse)').matches && !/Android/i.test(navigator.userAgent))
        $('jp').focus({ preventScroll: true });
      if (open) $('context').click();
      host.scrollTo(0, 0);
    };
    $('show').onkeydown = (e) => {
      if (e.key === 'Tab' && e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        t.focus();
      }
    };
    t.onkeydown = (e) => {
      if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        $('show').focus();
        return;
      }
      if (!e.isComposing && e.ctrlKey && e.key === 'Enter') {
        e.preventDefault();
        $('show').click();
      }
    };

    return;
  }
  $('text0').classList.add('pick');
  stage.insertAdjacentHTML(
    'beforeend',
    '<section class="pair"><div><div class="label purple">내 번역</div><p id="text1" class="pick answer mine"></p></div><div><div class="label green">출판본 번역</div><p id="text2" class="pick answer pub"></p></div></section>' +
      '<section id="composer"></section><div id="current" class="notesHere"></div><div class="moreline"><button id="toDict" class="outline">표현 사전 보기</button>' +
      (!atEnd(i) ? '<button id="continue">다음 문장 ' + icon('right') + '</button>' : '') +
      '</div>',
  );
  $('toDict').onclick = () => go(i, true);
  if (!entriesFor(i).length) {
    const label = stage.querySelector('.pair .label');
    label.style.justifyContent = 'space-between';
    label.insertAdjacentHTML('beforeend', '<button id="fixDraft" class="ghost">초안 수정</button>');
    $('fixDraft').onclick = async () => {
      if (
        (a.form.jp || a.form.memo || a.form.mine || a.form.pub || a.form.learn) &&
        !(await ask('입력 중인 표현을 비우고 초안을 수정할까요?'))
      )
        return;
      a.form = blank();
      a.shown = false;
      render();
      $('draft').focus();
    };
  }
  if ($('continue')) $('continue').onclick = () => go(i + 1);
  composer();
  savedList();
}
function paint(skip = -1) {
  const entries = entriesFor(state.index);
  values(state.index).forEach((t, j) => {
    if (j !== skip) $('text' + j).innerHTML = highlight(t, j, row().form, entries);
  });
}
let pendingSelection;
function readSelection(touch = false) {
  if (!host.closest('.scr.on') || inDictionary || !row()?.shown || !$('composer') || root.querySelector('dialog[open]'))
    return;
  const sel = root.getSelection?.() || window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return;
  let r = sel.getRangeAt(0);
  if (!root.contains(r.startContainer) && sel.getComposedRanges) {
    const part = sel.getComposedRanges({ shadowRoots: [root] })[0];
    if (!part) return;
    r = document.createRange();
    r.setStart(part.startContainer, part.startOffset);
    r.setEnd(part.endContainer, part.endOffset);
  }
  const j = names.findIndex((_, k) => {
    const p = $('text' + k);
    return p.contains(r.startContainer) && p.contains(r.endContainer);
  });
  if (j < 0) return;
  const raw = r.toString(),
    s = raw.trim();
  if (!s || s.length > 250) return;
  const pre = r.cloneRange();
  pre.selectNodeContents($('text' + j));
  pre.setEnd(r.startContainer, r.startOffset);
  const off = pre.toString().length + raw.indexOf(s);
  if (values(state.index)[j].slice(off, off + s.length) !== s) return;
  if (touch && row().form[names[j]] === s && row().form.offsets[j] === off) return;
  $(names[j]).value = s;
  updateField(j, s, off, touch ? j : -1);
  if (!touch) sel.removeAllRanges();
}
root.addEventListener('pointerup', (e) => {
  if (!e.target.closest('.pick')) return;
  clearTimeout(pendingSelection);
  pendingSelection = setTimeout(() => readSelection(e.pointerType === 'touch'), 0);
});
document.addEventListener('selectionchange', () => {
  if (!matchMedia('(any-pointer: coarse)').matches) return;
  clearTimeout(pendingSelection);
  pendingSelection = setTimeout(() => readSelection(true), 160);
});
root.addEventListener('keyup', (e) => {
  if (e.key === 'Shift') readSelection();
});
function hints(term) {
  const word = normalize(term);
  const saved = byWord.get(word)?.[0];
  return {
    reading:
      saved?.reading ??
      (/^[ぁ-ゖァ-ヺー]+$/u.test(word)
        ? word.replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
        : ''),
    part: saved?.part ?? '',
    level: saved?.level ?? 0,
  };
}
function resolveMeta(f) {
  return {
    ...hints(f.word || f.jp),
    ...Object.fromEntries(
      ['reading', 'part', 'level'].filter((k) => f[k] !== undefined).map((k) => [k, f[k]]),
    ),
  };
}
let selectedMeaning = createMeaningResolver(null);
let koreanStatus = 'idle';
const typedMeaning = new WeakSet(), autoMeaning = new WeakSet();
function useSelection(f) {
  autoMeaning.add(f);
  typedMeaning.delete(f);
  f.learn = selectedMeaning(f, f.keep, values(state.index));
}
function followsSelection(f) {
  return !typedMeaning.has(f) && (!f.learn || autoMeaning.has(f) ||
    f.learn === selectedMeaning(f, f.keep, values(state.index)));
}
function needsAnalysis(f) {
  return autoMeaning.has(f) && f.jp.trim() && /[가-힣]/.test(f[f.keep]);
}
async function prepareKorean() {
  if (koreanStatus === 'loading' || koreanStatus === 'ready') return;
  koreanStatus = 'loading';
  let timer;
  try {
    selectedMeaning = await Promise.race([
      loadKorean(),
      new Promise((_, reject) => { timer = setTimeout(reject, 12000); }),
    ]);
    koreanStatus = 'ready';
  } catch {
    koreanStatus = 'failed';
  } finally { clearTimeout(timer); }
  // Only update the form still on screen. A late asset must not overwrite
  // an IME composition, a typed meaning or an existing dictionary record.
  if (!inDictionary && $('learn') && needsAnalysis(row().form)) {
    const f = row().form;
    useSelection(f);
    $('learn').value = f.learn;
    refresh();
  }
}
function pickTranslation(key, val, offset = -1, skip = -1, choose = false) {
  const f = row().form;
  const auto = choose || followsSelection(f);
  f[key] = val;
  f.offsets[names.indexOf(key)] = offset;
  if (val.trim()) {
    f.keep = key;
    if (auto) useSelection(f);
  } else if (f.keep === key) {
    f.keep = key === 'pub' ? 'mine' : 'pub';
    if (auto) useSelection(f);
  }
  $(key).value = val;
  $('learn').value = f.learn;
  refresh(skip);
}
function setMeta() {
  const meta = resolveMeta(row().form);
  for (const k of ['reading', 'part', 'level']) $(k).value = meta[k];
  if (!meta.level && !row().form.keepLevel && $('level').querySelector('[value="auto"]'))
    $('level').value = 'auto';
}
function updateField(j, value, offset = -1, skip = -1) {
  const f = row().form;
  if (j !== 0) {
    pickTranslation(names[j], value, offset, skip);
    return;
  }
  const previous = f.jp;
  const auto = followsSelection(f);
  if (!f.word || f.word === previous) {
    f.word = value;
    delete f.customTitle;
  }
  f.jp = value;
  f.offsets[0] = offset;
  if (auto && f[f.keep]) {
    useSelection(f);
    $('learn').value = f.learn;
  }
  if (previous !== value) {
    delete f.part;
    delete f.level;
    delete f.keepLevel;
    delete f.reading;
    delete f.readings;
  }
  $('word').value = f.word;
  setMeta();
  refresh(skip);
}
const closeSuggestions = installSuggestions(root, () => groups().map(g => g[0].word));
function termField(id, title, placeholder, max) {
  return '<div class="termField"><label for="' + id + '">' + title + '</label><div class="termInput">' +
    '<input autocomplete="off" id="' + id + '" lang="ja" maxlength="' + max + '" placeholder="' + placeholder + '">' +
    (byWord.size ? '<button type="button" id="' + id + 'Toggle" data-suggest="' + id + '" aria-label="' +
      title + ' 후보" aria-expanded="false" aria-controls="' + id + 'Options">' + icon('more') + '</button>' : '') +
    '</div></div>';
}
function termOptions(id) {
  return '<div class="termOptions" id="' + id + 'Options" role="group" aria-label="저장한 표현" hidden></div>';
}
function composer() {
  closeSuggestions();
  const f = row().form;
  if (autoMeaning.has(f)) useSelection(f);
  $('composer').innerHTML =
    '<form id="entry" autocomplete="off">' +
    '<div class="row simpleTitle"><h2>' +
    (f.edit ? '표현 수정' : '표현 추가') +
    '</h2><div class="align">' +
    (f.edit ? '<button type="button" id="removeExpression" class="ghost delete">삭제</button>' : '') +
    '<button type="button" id="reset" class="ghost">' +
    (f.edit ? '취소' : '초기화') +
    '</button></div></div>' +
    '<div class="capture">' + termField('jp', '일본어', '원문 선택', 250) +
    '<span class="flow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 12h17m-7-7 7 7-7 7"/></svg></span>' +
    '<label>뜻<input id="learn" placeholder="번역에서 선택" maxlength="250"></label>' +
    '<button type="submit" class="primary" id="register">저장</button>' + termOptions('jp') + '</div>' +
    '<div class="selectionBar"><div id="choices"><button type="button" id="own"></button><button type="button" id="theirs"></button></div><span id="preview" aria-live="polite"></span>' +
    '<button class="ghost" type="button" id="more" aria-controls="detail" aria-expanded="false">메모 및 속성 ' +
    icon('more') +
    '</button></div>' +
    '<div id="detail" hidden><div class="metaGrid">' + termField('word','노트 이름','일본어 표현',100) +
    '<label>발음<input id="reading" placeholder="히라가나"></label><label>tags<input id="part" placeholder="품사"></label>' +
    '<label>JLPT급수<select id="level">' +
    [0, 1, 2, 3, 4, 5]
      .map((n) => '<option value="' + n + '">' + (n ? 'N' + n : '미지정') + '</option>')
      .join('') +
    '</select></label>' + termOptions('word') + '</div>' +
    '<p class="sourceLine">출처　<span>' +
    esc(sourceList([book()]).join(' · ')) +
    '</span></p>' +
    '<details class="sourceLine"><summary>사전 정보</summary>Kuromoji · IPADIC · ' +
    '<a target="_blank" rel="noopener" href="https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project">JMdict</a> © EDRDG ' +
    '<a target="_blank" rel="noopener" href="./vendor/jmdict/NOTICE.txt">동사 정보 및 이용 조건 (CC BY-SA 4.0)</a></details>' +
    '<div class="metaGrid appFields"><label>내 번역에서 선택<input id="mine" maxlength="250"></label><label>출판본에서 선택<input id="pub" maxlength="250"></label>' +
    '<label>기록 유형<select id="kind">' +
    kinds.map((k, i) => '<option value="' + i + '">' + k + '</option>').join('') +
    '</select></label></div>' +
    '<label class="memoField">메모<textarea id="memo" rows="3" maxlength="12000" placeholder="첫 줄에 제목을 쓰고 다음 줄부터 목록을 적어 보세요."></textarea></label></div></form>';
  for (const key of [...names, 'word', 'learn', 'memo', 'kind']) $(key).value = f[key];
  showAutoHints();
  setMeta();
  names.forEach((key, j) => ($(key).oninput = () => updateField(j, $(key).value)));
  $('learn').oncompositionstart = () => { typedMeaning.add(f); autoMeaning.delete(f); };
  $('learn').oninput = () => {
    autoMeaning.delete(f);
    if ($('learn').value) typedMeaning.add(f);
    else typedMeaning.delete(f);
    f.learn = $('learn').value;
    const t = f.learn.trim(),
      texts = values(state.index);
    // Editing the dictionary gloss must not silently change a chosen example.
    if (!f.mine && !f.pub && t) {
      if (texts[2].includes(t)) f.keep = 'pub';
      else if (texts[1].includes(t)) f.keep = 'mine';
    }
    refresh();
  };
  $('word').oninput = () => {
    f.word = $('word').value;
    f.customTitle = !!f.word.trim();
    setMeta();
    refresh();
  };
  for (const key of ['reading', 'part', 'level', 'memo', 'kind'])
    $(key).oninput = () => {
      f[key] = ['level', 'kind'].includes(key) ? Number($(key).value) || 0 : $(key).value;
      if (key === 'level') f.keepLevel = $('level').value !== 'auto';
      refresh();
    };
  function showDetails(open) {
    closeSuggestions();
    $('detail').hidden = !open;
    $('more').setAttribute('aria-expanded', String(!$('detail').hidden));
    $('more').innerHTML = '메모 및 속성 ' + icon($('detail').hidden ? 'more' : 'less');
  }
  showDetails(f.expanded ?? !!(!f.edit && f.memo));
  $('more').onclick = () => {
    f.expanded = $('detail').hidden;
    showDetails(f.expanded);
    save();
  };
  for (const [id, k] of [
    ['own', 'mine'],
    ['theirs', 'pub'],
  ])
    $(id).onclick = () => pickTranslation(k, f[k], f.offsets[names.indexOf(k)], -1, true);
  if (f.edit) $('removeExpression').onclick = () => removeEntry(f.edit);
  $('reset').onclick = () => {
    clearRemoveWarning();
    row().form = blank();
    composer();
  };
  $('entry').onsubmit = (e) => {
    e.preventDefault();
    register();
  };
  refresh();
}
function candidate() {
  const f = row().form;
  const e = {
    ...f,
    i: state.index,
    word: (f.word.trim() || f.jp.trim()).normalize('NFC'),
    memo: f.memo.trim(),
    learn: f.learn.trim(),
  };
  for (const key of names) e[key] = e[key].trim();
  const same = (byWord.get(normalize(e.word)) ?? []).filter((g) => g.id !== e.edit);
  if (same.length) e.word = same[0].word;
  // The stored word can already be the lemma while the new selection is
  // still the surface form. Catch this before sending another vault write.
  const duplicate = entriesFor(e.i).some((g) => {
    if (g.id === e.edit || g.jp !== e.jp || g.learn !== e.learn) return false;
    if (g.word === e.word) return true;
    if (e.customTitle || e.word !== e.jp) return false;
    const line = originalAt(e.i), start = line.indexOf(e.jp);
    return (e.offsets[0] >= 0 && g.offsets[0] === e.offsets[0]) ||
      (start >= 0 && start === line.lastIndexOf(e.jp));
  });
  let error = '',
    info = '';
  if (!e.jp) info = '원문과 번역에서 표현을 드래그하거나 직접 입력하세요.';
  else if (!validName(e.word)) error = '메모 및 속성에서 노트 이름을 바꿔 주세요.';
  else if (!e.learn) info = '저장할 뜻을 선택하거나 입력하세요.';
  else if (needsAnalysis(f) && koreanStatus === 'loading') info = '한국어 기본형을 확인하고 있습니다.';
  else if (duplicate) error = '이미 저장한 표현입니다. 아래 목록에서 수정할 수 있습니다.';
  return { e, same, error, info };
}
function refresh(skip = -1) {
  const { e, same, error, info } = candidate();
  const both = e.mine && e.pub;
  $('choices').hidden = !both;
  for (const [id, k] of [
    ['own', 'mine'],
    ['theirs', 'pub'],
  ]) {
    const chosen = e.keep === k;
    $(id).setAttribute('aria-pressed', String(chosen));
    $(id).innerHTML =
      '<small>' +
      (k === 'mine' ? '내 번역' : '출판본') +
      '</small> ' +
      esc(e[k]) +
      (chosen ? icon('check') : '');
  }
  $('preview').className = error ? 'error' : '';
  $('preview').textContent =
    error || info || (needsAnalysis(row().form) && koreanStatus === 'failed'
      ? '기본형 분석을 불러오지 못했습니다. 저장할 뜻을 확인해 주세요.'
      : !both && same.length && !e.edit ? '같은 노트에 예문을 추가합니다.' : '');
  $('preview').hidden = !$('preview').textContent;
  $('register').disabled = !!(error || info);
  $('register').textContent = e.edit ? '수정 저장' : same.length ? '추가' : '저장';
  $('reset').hidden = !(e.jp || e.word || e.learn || e.mine || e.pub || e.memo || e.edit);
  paint(skip);
  save();
}

async function register() {
  const { e, same, error, info } = candidate();
  if (error || info) return;
  const id = e.edit,
    old = state.entries.find((x) => x.id === id);
  if (id && !old) return;
  const data = { ...e, id: id || crypto.randomUUID(), created: old?.created || new Date().toISOString() };
  data.titleChecked = true;
  delete data.edit;
  delete data.expanded;
  Object.assign(data, resolveMeta(data));
  if (!data.pub && samples[data.i][1].includes(data.learn)) data.pub = data.learn;
  if (!data.mine && state.rows[data.i].draft.includes(data.learn)) data.mine = data.learn;
  const autoLemma = !id && !e.customTitle && e.jp === e.word;
  if (!(await writeEntry(data, {
    autoLemma, newEntry: !id, onlyStem: same.length > 0, autoReading: !e.reading?.trim(), autoPart: e.part === undefined,
  }))) return;
  const meta = resolveMeta(data);
  const touched = [];
  // A homographic noun can already have its own notes and examples.
  for (const other of data.word === e.word ? same : []) {
    if (other.reading !== meta.reading || other.part !== meta.part || other.level !== meta.level) {
      Object.assign(other, meta);
      touched.push(other.i);
    }
  }
  if (old) state.entries.splice(state.entries.indexOf(old), 1, data);
  else state.entries.push(data);
  indexEntries();
  row().form = blank();
  save(touched);
  sourceHeader();
  composer();
  savedList();
  $('fixDraft')?.remove();
  if ($('text0').getBoundingClientRect().top < 0)
    root.querySelector('.source').scrollIntoView({ block: 'start' });
}
function savedList() {
  const list = entriesFor(state.index);
  $('current').innerHTML = list.length
    ? '<div class="row"><h2 class="label">이 문장에서 등록한 표현 ' +
      list.length +
      '개</h2><small>눌러서 수정</small></div>' +
      list
        .map(
          (e) =>
            '<button class="noteLine" data-record="' +
            esc(e.id) +
            '"><span class="blue" lang="ja">' +
            esc(e.word) +
            '</span><span>' +
            esc(e.learn) +
            '</span><small>' +
            kinds[e.kind] +
            '</small>' +
            icon('pen') +
            '</button>',
        )
        .join('')
    : '';
  root.querySelectorAll('[data-record]').forEach((b, index) => {
    b.onclick = () => editEntry(b.dataset.record);
    const entry = list[index];
    if (entry.reading || !Array.isArray(entry.readings) || !entry.readings.length || !window.SienTranslationHost) return;
    const choices = document.createElement('div');
    choices.className = 'align';
    choices.innerHTML = '<small>발음 선택</small>';
    for (const reading of entry.readings) {
      const button = document.createElement('button');
      button.className = 'ghost blue';
      button.lang = 'ja';
      button.textContent = reading;
      button.onclick = async () => {
        const updated = { ...entry, reading };
        if (!(await writeEntry(updated))) return;
        Object.assign(entry, updated);
        const group = byWord.get(normalize(entry.word)) ?? [];
        for (const item of group) {
          if (!item.reading) item.reading = reading;
          delete item.readings;
        }
        save(group.map((item) => item.i));
        savedList();
      };
      choices.append(button);
    }
    b.after(choices);
  });
}

async function editEntry(id) {
  const e = state.entries.find((x) => x.id === id);
  if (!e) return;
  const r = state.rows[e.i],
    pending = r.form;
  if (
    (pending.jp || pending.memo || pending.mine || pending.pub || pending.word || pending.learn) &&
    pending.edit !== id &&
    !(await ask('입력 중인 표현을 비우고 이 기록을 수정할까요?'))
  )
    return;
  clearRemoveWarning();
  r.form = { ...blank(), ...e, offsets: [...e.offsets], edit: id };
  if (inDictionary || state.index !== e.i) go(e.i);
  else composer();
  $('composer').scrollIntoView({ block: 'nearest' });
}
async function removeEntry(id) {
  const e = state.entries.find(x => x.id === id);
  if (!e || writing || storageWarning || !progressStore) return;
  const main = root.querySelector('main'), r = state.rows[e.i];
  if (choices(r.versions?.['entry/'+id] || []).length > 1)
    return toast('다른 기기의 수정 기록을 먼저 확인해 주세요.');
  writing = removing = main.inert = true;
  clearRemoveWarning();
  warn();
  try {
    let message = '표현 사전에서 삭제했습니다.';
    if (embedded) {
      const remove = window.SienTranslationHost?.remove;
      if (!remove) throw Error('일본어 카드 동기화 2.3.1 이상으로 업데이트한 뒤 학습 탭을 다시 열어 주세요.');
      const packet = expressionPacket(e);
      // Use the last exported original, even if the exercise was corrected later.
      if (packet.priorSource) {
        Object.assign(packet, packet.priorSource);
        packet.baseOriginal = samples[e.i][0];
        delete packet.priorSource;
      }
      packet.selected = entriesFor(e.i).filter(x => (x.keep === 'mine') === (e.keep === 'mine')).indexOf(e);
      packet.shared = (byWord.get(normalize(e.word)) || []).length > 1;
      const result = await remove(packet);
      if (result.cancelled) return;
      message = result.mode === 'trash' ? '표현을 삭제하고 노트를 휴지통으로 옮겼습니다.'
        : result.mode === 'missing' ? '이미 휴지통에 있는 노트의 표현 기록을 삭제했습니다.'
        : result.mode === 'unchanged' ? '표현 기록만 삭제했습니다. 기존 노트는 유지했습니다.'
        : result.mode === 'restore' ? '표현을 삭제하고 기존 노트를 복원했습니다.'
        : '표현을 삭제했습니다. 기존 노트의 속성은 유지했습니다.';
    } else if (!await ask('‘' + e.word + '’을 표현 사전에서만 삭제할까요? 노트도 함께 정리하려면 옵시디언 학습 탭에서 삭제하세요.')) return;
    const idx = state.entries.indexOf(e);
    if (idx < 0) throw Error('표현이 변경되었습니다. 동기화 상태를 확인해 주세요.');
    state.entries.splice(idx, 1);
    indexEntries();
    if (r.form.edit === id) r.form = blank();
    lastFile = '';
    sourceHeader();
    await save([e.i]);
    if (embedded) void window.SienApp?.sync();
    if (inDictionary) listResults();
    else { composer(); savedList(); }
    toast(storageWarning || message);
  } catch (err) {
    removeWarning = err.message || '삭제하지 못했습니다. 노트를 확인해 주세요.';
    toast(removeWarning);
  } finally {
    writing = removing = main.inert = false;
    resumeMerge();
    warn();
  }
}
function renderDictionary() {
  closeSuggestions();
  $('stage').innerHTML =
    '<div class="toolbar"><input id="query" type="search" placeholder="일본어, 한국어, 메모 검색" aria-label="표현 검색"><select id="filter" aria-label="기록 유형 필터"><option value="">모든 유형</option>' +
    kinds.map((x, j) => '<option value="' + j + '">' + x + '</option>').join('') +
    '</select></div><div id="results"></div><div class="moreline"><button id="back">번역 연습으로</button></div>';
  $('query').oninput = listResults;
  $('filter').onchange = listResults;
  $('back').onclick = () => go(state.index);
  listResults();
}
function listResults(pageNumber = 0) {
  if (typeof pageNumber !== 'number') pageNumber = 0;
  const pageSize = 40;
  const q = normalize($('query').value),
    kind = $('filter').value;
  const list = groups()
    .map((g) =>
      g.filter(
        (e) =>
          (!kind || e.kind === +kind) &&
          normalize(
            [
              e.word,
              e.jp,
              e.mine,
              e.pub,
              e.learn,
              e.memo,
              kinds[e.kind],
              book(e.i).title,
              book(e.i).category,
            ].join(' '),
          ).includes(q),
      ),
    )
    .filter((g) => g.length);
  pageNumber = Math.min(pageNumber, Math.max(0, Math.ceil(list.length / pageSize) - 1));
  $('results').innerHTML = list.length
    ? list
        .slice(pageNumber * pageSize, (pageNumber + 1) * pageSize)
        .map(
          (g) =>
            '<details class="lex" ' +
            (list.length === 1 ? 'open' : '') +
            '><summary><b lang="ja">' +
            esc(g[0].word) +
            '</b><strong class="blue">' +
            esc(unique(g.map((e) => e.learn)).join(' · ')) +
            '</strong><small>' +
            unique(g.map((e) => e.i)).length +
            '개 예문</small>' +
            icon('more') +
            '</summary>' +
            g.map(useCase).join('') +
            '</details>',
        )
        .join('')
    : '<section class="empty"><h2>' +
      (state.entries.length ? '일치하는 표현이 없어요.' : '아직 등록한 표현이 없어요.') +
      '</h2><p>' +
      (state.entries.length
        ? '검색어나 기록 유형을 바꿔 보세요.'
        : '번역을 비교하고 마음에 남은 표현을 등록해 보세요.') +
      '</p></section>';
  if (list.length > pageSize) {
    $('results').insertAdjacentHTML(
      'beforeend',
      '<div class="row"><button id="previousResults">이전</button><span>' +
        (pageNumber + 1) +
        ' / ' +
        Math.ceil(list.length / pageSize) +
        '</span><button id="nextResults">다음</button></div>',
    );
    $('previousResults').disabled = pageNumber === 0;
    $('nextResults').disabled = (pageNumber + 1) * pageSize >= list.length;
    $('previousResults').onclick = () => {
      listResults(pageNumber - 1);
      host.scrollTo(0, 0);
    };
    $('nextResults').onclick = () => {
      listResults(pageNumber + 1);
      host.scrollTo(0, 0);
    };
  }
  root
    .querySelectorAll('[data-vault-save]')
    .forEach((b) => (b.onclick = () => writeEntry(state.entries.find((e) => e.id === b.dataset.vaultSave))));
  root.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => editEntry(b.dataset.edit)));
  root.querySelectorAll('[data-remove]').forEach((b) => (b.onclick = () => removeEntry(b.dataset.remove)));
}
function useCase(e) {
  const text = values(e.i);
  return (
    '<div class="use"><div class="row"><div class="align"><b>' +
    kinds[e.kind] +
    '</b><small>' +
    esc(book(e.i).category) +
    ' · ' +
    esc(book(e.i).title) +
    ' · ' +
    ordinal(e.i) +
    '번째 문장</small></div><div class="align"><button class="ghost blue" data-vault-save="' +
    esc(e.id) +
    '">옵시디언에 저장</button><button class="ghost" data-edit="' +
    esc(e.id) +
    '">수정</button><button class="ghost delete" data-remove="' +
    esc(e.id) +
    '">삭제</button></div></div>' +
    '<div class="compareText"><div><b class="purple">내 표현</b>' +
    esc(e.mine || '—') +
    '</div><div><b class="green">출판본</b>' +
    esc(e.pub || '—') +
    '</div><div><b class="blue">기억할 표현</b>' +
    esc(e.learn) +
    ' <small>· ' +
    (e.keep === 'mine' ? '내 표현' : '출판본') +
    '에서</small></div></div>' +
    (e.memo ? '<p class="memo">' + esc(e.memo) + '</p>' : '') +
    '<div class="example"><p lang="ja" class="jp">' +
    highlight(text[0], 0, e) +
    '</p><div class="mine"><small>내 번역</small><p>' +
    highlight(text[1], 1, e) +
    '</p></div><div class="pub"><small>출판본</small><p>' +
    highlight(text[2], 2, e) +
    '</p></div></div></div>'
  );
}

async function digest(text) {
  const bytes = await crypto.subtle.digest('SHA-256', utf8.encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
// A separate browser may only write to a directory authorized by its user.
// Keep just that handle in IndexedDB. Obsidian tabs need no picker at all.
const embedded = window.parent !== window;
function savedFolder(handle) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('sien-translation-folder', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('handles');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      try {
        const tx = db.transaction('handles', handle === undefined ? 'readonly' : 'readwrite');
        const store = tx.objectStore('handles'),
          r = handle === undefined ? store.get('jp') : handle ? store.put(handle, 'jp') : store.delete('jp');
        tx.oncomplete = () => {
          db.close();
          resolve(r.result);
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      } catch (e) {
        db.close();
        reject(e);
      }
    };
  });
}
async function connectFolder() {
  if (embedded) throw Error('일본어 학습 탭을 다시 열어 옵시디언에 연결해 주세요.');
  if (!window.showDirectoryPicker)
    throw Error('이 브라우저에서는 폴더를 연결할 수 없습니다. 옵시디언의 일본어 학습 탭에서 저장해 주세요.');
  if (dir) {
    const access = { mode: 'readwrite' };
    if (
      !dir.queryPermission ||
      (await dir.queryPermission(access)) === 'granted' ||
      (await dir.requestPermission(access)) === 'granted'
    )
      return dir;
    dir = null;
    await savedFolder(null).catch(() => {});
  }
  const picked = await window.showDirectoryPicker({ mode: 'readwrite', id: 'sien-japanese-notes' });
  let sub = picked;
  if (picked.name.normalize('NFC') !== folder) {
    try {
      sub = await picked.getDirectoryHandle(folder);
    } catch {
      throw Error('옵시디언 보관함의 일본어 폴더를 선택해 주세요.');
    }
  }
  dir = sub;
  await savedFolder(dir).catch(() => {});
  warn();
  return dir;
}

// Standalone folder saves use the same tokenizer. The embedded view
// delegates to Alt+W's dictionary and never downloads a second copy.
let analyzeJapanese;
async function folderSelection(expression) {
  const item = expression.items.at(-1);
  if (!expression.autoLemma || item.word !== item.jp || item.word !== expression.target) return {};
  let match;
  try {
    if (!analyzeJapanese) {
      const { createJapaneseAnalyzer } = await import('./sien-translation-japanese.js?v=2');
      analyzeJapanese = createJapaneseAnalyzer(async () => {
        const response = await fetch(new URL('./vendor/kuromoji-ipadic/ipadic.bin', import.meta.url));
        if (!response.ok) throw Error('IPADIC');
        return response.arrayBuffer();
      }, async () => {
        const response = await fetch(new URL('./vendor/jmdict/verbs.json', import.meta.url));
        if (!response.ok) throw Error('JMdict');
        return response.json();
      }, async () => {
        const response = await fetch(new URL('./vendor/jmdict/expressions.json', import.meta.url));
        if (!response.ok) throw Error('JMdict expressions');
        return response.json();
      });
    }
    match = await analyzeJapanese(expression.original, item.jp, item.offsets?.[0]);
  } catch {
    throw Error('일본어 사전을 불러오지 못했습니다. 다시 시도하거나 노트 이름을 직접 지정해 주세요.');
  }
  if (!match || !validName(match.lemma)) return {};
  const redirected = match.lemma !== item.word;
  const prior = hints(match.lemma);
  const metadata = {};
  if (expression.autoReading) metadata.reading = prior.reading || match.reading;
  if (expression.autoPart) metadata.part = prior.part || (match.part === '동사' ? '' : match.part);
  if (redirected && !expression.keepLevel) metadata.level = prior.level;
  Object.assign(item, metadata, { word: match.lemma });
  expression.target = match.lemma;
  return { lemma: redirected ? match.lemma : undefined, metadata, missing: item.part ? [] : ['품사'] };
}
async function writeFolder(expression) {
  const sub = await connectFolder();
  const selection = await folderSelection(expression);
  const written = await writeExpression(expression, {
    async read(plan) {
      try {
        return await (await (await sub.getFileHandle(plan.name)).getFile()).text();
      } catch (err) {
        if (err.name === 'NotFoundError') return null;
        throw err;
      }
    },
    async write({ plan, prior, next }) {
      const file = await sub.getFileHandle(plan.name, { create: prior === null });
      const out = await file.createWritable({ mode: 'exclusive' });
      try {
        if ((await (await file.getFile()).text()) !== (prior ?? ''))
          throw Error('다른 곳에서 변경한 노트가 있어 저장을 멈췄습니다.');
        await out.write(next);
        await out.close();
      } catch (e) {
        try {
          await out.abort();
        } catch {}
        throw e;
      }
      if ((await (await file.getFile()).text()) !== next) throw Error('파일 내용을 확인하지 못했습니다.');
    },
  });
  return { ...written, ...selection };
}
function expressionPacket(entry) {
  const i = entry.i,
    b = book(i);
  const { draft, noteMine, notePub } = state.rows[i];
  const original = originalAt(i);
  const selection = exampleSelection(entry, entriesFor(i), draft, samples[i][1],
    { base:samples[i][0], text:original, noteMine, notePub });
  return {
    id: b.id,
    number: ordinal(i),
    category: b.category,
    title: b.title,
    original,
    ...selection,
    target: entry.word,
    annotation: {
      id: entry.id, text: entry.memo || '', kind: entry.kind ? kinds[entry.kind] : '',
      ...(entry.mine && entry.pub && entry.mine !== entry.pub ? { mine:entry.mine, pub:entry.pub } : {}),
    },
    keepLevel: entry.keepLevel === true,
  };
}
let writing = false, removing = false,
  lastFile = '';
function showAutoHints() {
  if (!window.SienTranslationHost?.dictionary || !$('reading')) return;
  $('reading').placeholder = '저장 시 자동 입력';
  $('part').placeholder = '저장 시 자동 입력';
  const select = $('level');
  if (!select.querySelector('[value="auto"]')) {
    select.add(new Option('자동 조회', 'auto'), 0);
    if (select.value === '0' && !row().form.keepLevel) select.value = 'auto';
  }
}
function applyDictionaryResult(entry, result) {
  if (entry.reading || result.metadata?.reading) delete entry.readings;
  else if (Array.isArray(result.readings)) {
    entry.readings = result.readings.filter((r) => typeof r === 'string' && r.length <= 200).slice(0, 12);
  }
  const fields = {};
  for (const key of ['reading', 'part']) {
    const value = result.metadata?.[key];
    if (!entry[key]?.trim() && typeof value === 'string' && value.trim() && value.length <= 250)
      fields[key] = value;
  }
  const level = result.metadata?.level;
  if (!entry.level && !entry.keepLevel && Number.isInteger(level) && level >= 1 && level <= 5)
    fields.level = level;
  if (!Object.keys(fields).length && !entry.readings?.length) return '';
  Object.assign(entry, fields);
  // The dictionary's re-save button works on existing records. The editor
  // commits a new copy only after writeEntry succeeds in register().
  const group = byWord.get(normalize(entry.word)) ?? [];
  if (group.includes(entry)) {
    const touched = [entry.i];
    for (const other of group) {
      for (const [key, value] of Object.entries(fields)) {
        if (other[key] || (key === 'level' && other.keepLevel)) continue;
        other[key] = value;
        touched.push(other.i);
      }
    }
    save(touched);
  }
  return [fields.reading, fields.part, fields.level && 'N' + fields.level].filter(Boolean).join(' · ');
}
async function writeEntry(entry, options = {}) {
  if (!entry || writing) return false;
  clearRemoveWarning();
  const main = root.querySelector('main');
  writing = true;
  main.inert = true;
  fileWarning = '';
  lastFile = '';
  warn();
  try {
    const packet = { ...expressionPacket(entry), ...options };
    const result = await (window.SienTranslationHost
      ? window.SienTranslationHost.save(packet)
      : writeFolder(packet));
    const r = state.rows[entry.i], key = entry.keep === 'mine' ? 'noteMine' : 'notePub';
    if (r.original !== r[key]) {
      if (r.original) r[key] = r.original;
      else delete r[key];
      if (inDictionary) save([entry.i]);
    }
    lastFile = result.path;
    if ((entry.memo || packet.annotation.mine || packet.annotation.kind) && !result.annotated)
      fileWarning = '추가 기록은 표현 사전에 저장했습니다. 이 기기의 일본어 학습 플러그인을 업데이트한 뒤 노트에 다시 저장해 주세요.';
    if (options.autoLemma && result.lemma && validName(result.lemma)) {
      entry.word = result.lemma;
      const inferred = hints(entry.word);
      if (options.autoReading) entry.reading = inferred.reading;
      if (options.autoPart) entry.part = inferred.part;
      if (!entry.keepLevel) entry.level = inferred.level;
    }
    const added = applyDictionaryResult(entry, result);
    let missing = '';
    if (entry.readings?.length)
      missing = (inDictionary ? '번역 연습에서 ' : '저장한 표현 아래에서 ') + '발음을 선택하세요';
    else if (result.missing?.length)
      missing = (result.unavailable ? '사전 연결 실패 · ' : '') + result.missing.join('·') + ' 미확인';
    toast([result.path, result.changed ? '저장했습니다' : '이미 저장돼 있습니다', added, missing]
      .filter(Boolean).join(' · '));
    return true;
  } catch (err) {
    fileWarning =
      err.name === 'AbortError'
        ? '폴더 선택을 취소했습니다. 입력한 표현은 남아 있습니다.'
        : err.name === 'Error'
          ? err.message
          : '노트 저장에 실패했습니다. 일본어 폴더 권한을 확인해 주세요.';
    toast(fileWarning);
    return false;
  } finally {
    writing = false;
    main.inert = false;
    resumeMerge();
    warn();
  }
}
window.addEventListener('sien-translation-connected', () => {
  warn();
  showAutoHints();
});

let libraryStatus = '', libraryTimer, libraryBusy = false, libraryPending = false;
let libraryFresh = false, nextWrite = 0, initialLoad = true, opened = false, lastLibraryRead = 0;
const libraryAccount = () => window.SienApp?.translationAccount?.();

const practicePace = cfg => window.SienNetwork.pacing(localStorage, cfg.gistId);
const makeLibrary = (account, external = false) => createLibrary({
  keyStore: external ? undefined : { get: k => window.idbGet(k), set: (k, v) => window.idbSet(k, v) },
  writeAfter: cfg => practicePace(cfg).read().writeUntil,
  onWrite: response => {
    const cfg = libraryAccount();
    if (cfg) practicePace(cfg).deferWrite(window.SienNetwork.writeWindow(response.headers));
  },
  account,
  request: (...args) => window.SienNetwork.request(...args),
  headers: (token) => window.gistHeaders(token),
  storage: localStorage,
  cooldown: (...args) => window.SienNetwork.cooldown(...args),
});
const library = makeLibrary(libraryAccount);
async function acceptBook(descriptor, rows) {
  if (storageWarning || state.books.some(b => b.id === descriptor.id)) return;
  await cacheBook(descriptor.id, rows);
  if (state.books.some(b => b.id === descriptor.id)) return;
  state.books.push({ ...descriptor, start: samples.length, count: rows.length, at: 0 });
  for (const pair of rows) samples.push(pair);
  save();
  if ($('library').open) renderLibraryList();
}
function receivePosition(point) {
  const target = state.books.find(b => b.id === point.id);
  if (!target || point.at >= target.count || point.stamp <= (book().stamp || 0)) return;
  if (!initialLoad || writing || inDictionary || root.querySelector('dialog[open]') ||
      root.activeElement?.matches('input,textarea,select') || storageWarning) return;
  target.stamp = point.stamp;
  go(target.start + point.at, false, true);
}
function adopt(touched) {
  if (!touched.length) return;
  hasRecords = true;
  state.entries = materialize(state.rows, state.entries, touched, blank);
  indexEntries();
  save(touched, true);
  if (inDictionary) {
    sourceHeader();
    listResults();
  } else if (touched.includes(state.index)) render();
  else {
    sourceHeader();
    const [prev, next] = root.querySelectorAll('.source .context');
    if (prev && state.index > book().start) prev.textContent = originalAt(state.index - 1);
    if (next && !atEnd(state.index)) next.textContent = originalAt(state.index + 1);
  }
  showConflicts();
}
function showConflicts() {
  const area = $('recordConflicts');
  const summary = document.createElement('summary');
  area.replaceChildren(summary);
  let count = 0;
  for (const [key, r] of Object.entries(state.rows)) {
    const i = Number(key);
    for (const [field, heads] of Object.entries(r.versions || {})) {
      if (heads.length === 1 && !heads[0].copies) continue;
      const options = choices(heads);
      if (options.length < 2) continue;
      count++;
      const box = document.createElement('div');
      const source = field === 'original' || field === 'noteMine' || field === 'notePub';
      const label = source ? (field === 'original' ? '일본어 원문' : '노트에 저장한 원문') : field === 'draft' ? '내 번역' : field === 'form' ? '작성 중인 표현' : '표현 사전';
      box.textContent = book(i).title + ' · ' + numberText(i) + '번째 문장 · ' + label;
      options.forEach((v,n) => {
        const desc = document.createElement('p');
        desc.textContent = source ? (v ?? samples[i][0]) : !v ? '비운 기록' : field === 'draft' ?
          v.draft + (v.shown ? ' (비교 완료)' : ' (작성 중)') :
          [v.jp, v.learn, v.mine, v.pub, v.word, v.reading, v.part, v.level && 'N' + v.level,
            kinds[v.kind], v.memo].filter(Boolean).join(' · ');
        const button = document.createElement('button');
        button.textContent = v || source ? '이 기록 사용' : '비운 상태 유지';
        button.onclick = () => {
          if (r.versions[field] !== heads) { showConflicts(); return; }
          chooseVersion(r, field, n, device);
          adopt([i]);
          queueLibrary();
        };
        box.append(desc,button);
      });
      area.append(box);
    }
  }
  area.hidden = count === 0;
  summary.textContent = '기기별로 다르게 작성한 기록 ' + count + '건 · 사용할 기록 선택';
}
function mergeStudy(pages, writer, vault = false) {
  if (writer !== device || storageWarning) throw Error('번역 기록 저장을 확인해 주세요.');
  deferredMerge = false;
  const expanded = vault ? expandVaultPages(pages) : pages;
  const touched = mergeRecords(state.books, state.rows, expanded, blank, i => {
    // A render during typing would replace the active input and break Korean IME.
    if (writing || root.querySelector('dialog[open]') ||
        (!inDictionary && state.index === i && document.hasFocus() &&
          root.activeElement?.matches('input,textarea,select'))) {
      deferredMerge = true;
      return true;
    }
    return false;
  });
  adopt(touched);
  return vault ? collectVaultPages(state.books, state.rows, device, pages, expanded)
    : collectPages(state.books, state.rows, device, pages);
}
function resumeMerge() {
  if (deferredMerge && !writing && !root.querySelector('dialog[open]')) queueLibrary(200);
}
root.addEventListener('focusout', resumeMerge);
root.addEventListener('close', resumeMerge, true);
function queueLibrary(delay = 0, fresh = false) {
  if (!libraryAccount() || storageWarning) return;
  libraryFresh ||= fresh;
  libraryStatus = '연습 기록 동기화 대기';
  warn();
  clearTimeout(libraryTimer);
  if (libraryBusy) { libraryPending = true; return; }
  libraryTimer = setTimeout(syncLibrary, Math.max(delay, nextWrite - Date.now()));
}
function practiceOptions(vault = true, fresh = false) {
    const b = book();
    return {
      books: state.books.slice(1).map(({ id, category, title, count, start }) => ({ id, category, title, count, start })),
      position: b.id === 'sample' && !b.stamp ? null : { id: b.id, at: b.at || 0, stamp: b.stamp || 1 },
      study: { hasData: hasRecords, merge: (pages, writer) => mergeStudy(pages, writer, vault) },
      pairs: item => samples.slice(item.start, item.start + item.count),
      accept: acceptBook, receive: receivePosition, fresh,
    };
  }
// Called exclusively by an explicit Obsidian browser-exchange request.
// Use a separate client so a browser key never replaces the vault key.
export async function exchangeBrowser(connection) {
  await ready;
  const sameAccount = () => {
    const current = libraryAccount();
    if (!connection?.token || !current || current.gistId !== connection.gistId ||
        current.username.toLowerCase() !== connection.username.toLowerCase()) throw Error('학습 계정 확인 대기');
    return connection;
  };
  const exchange = window.SienTranslationHost?.exchange;
  if (!exchange?.localOnly || storageWarning) throw Error('볼트 연결 대기');
  await navigator.locks.request('sien-translation-library-v1', async () => {
    const transfer = async () => {
      sameAccount();
      if (writing || storageWarning || await library.local(practiceOptions(true,true), exchange) === null || deferredMerge)
        throw Error('입력을 마친 뒤 다시 시도하세요.');
    };
    await transfer();
    await makeLibrary(sameAccount,true).sync(practiceOptions(false,true));
    await transfer();
  });
}
async function syncLibrary() {
  if (libraryBusy || !libraryAccount() || storageWarning) return;
  libraryBusy = true;
  libraryStatus = '연습 기록 동기화 중…';
  warn();
  const fresh = libraryFresh;
  libraryFresh = false;
  let retry = 0;
  try {
    await navigator.locks.request('sien-translation-library-v1', async () => {
      if (storageWarning || !libraryAccount()) return;
      const exchange = window.SienTranslationHost?.exchange;
      if (exchange || window.SienHostConnection) {
        if (!exchange || await library.local(practiceOptions(true,fresh), exchange) === null)
          throw Error('볼트 연결 대기');
        nextWrite = 0;
        libraryStatus = '볼트 저장 완료';
        return;
      }
      const uploaded = await library.sync(practiceOptions(false,fresh));
      if (uploaded) nextWrite = Date.now() + 4500;
      libraryStatus = '연습 기록 동기화 완료';
    });
    initialLoad = false;
    lastLibraryRead = Date.now();
    if (!libraryAccount()) libraryStatus = '';
    else if (deferredMerge) libraryStatus = '입력을 마치면 다른 기기의 기록을 불러옵니다.';
    else if (libraryPending) libraryStatus = '연습 기록 동기화 대기';
  } catch (error) {
    libraryStatus = error.message?.includes('연결 계정이 달라') ? error.message : '연습 기록 동기화 대기 · 이 기기에 보관 중';
    retry = Math.max(window.SienTranslationHost?.exchange ? 8000 : 60000, (error.retryAt || 0) - Date.now());
  } finally {
    libraryBusy = false;
    warn();
    if (retry) {
      libraryPending = false;
      clearTimeout(libraryTimer);
      libraryTimer = setTimeout(syncLibrary, retry);
    } else if (libraryPending) {
      libraryPending = false;
      queueLibrary(1200);
    }
  }
}
const ready = boot();
Promise.all([stylesReady, ready]).then(([styled]) => {
  if (!styled) {
    host.textContent = '번역 화면 스타일을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.';
    return;
  }
  root.querySelector('slot').remove();
  root.querySelector('main').hidden = false;
}, () => {
  host.textContent = '번역 화면을 열 수 없습니다. 새로고침 후 다시 시도해 주세요.';
});
let checkedTitles = false;
async function checkLegacyTitles() {
  await ready;
  const host = window.SienTranslationHost;
  if (checkedTitles || !host?.dictionary || !host.checkTitles || storageWarning) return;
  checkedTitles = true;
  const items = state.entries.filter(e => !e.titleChecked && e.word === e.jp && !e.customTitle)
    .slice(-4096).map(e => ({ word: e.word, block: exampleId(e.i, book, samples) }));
  if (items.length) host.checkTitles(items);
}
window.addEventListener('sien-translation-connected', checkLegacyTitles);
window.addEventListener('sien-translation-titles', ({ detail }) => {
  if (storageWarning || writing) return;
  const touched = [];
  for (const match of detail) {
    if (!match?.lemma || !validName(match.lemma)) continue;
    for (const e of byWord.get(normalize(match.word)) ?? []) {
      if (e.titleChecked || e.word !== e.jp || e.customTitle || match.block !== exampleId(e.i, book, samples)) continue;
      e.word = match.lemma;
      e.reading = match.reading;
      e.titleChecked = true;
      touched.push(e.i);
    }
  }
  if (!touched.length) return;
  indexEntries();
  save(touched);
  sourceHeader();
  if (!inDictionary && $('current')) savedList();
});
void checkLegacyTitles();
export async function syncExisting() {
  await ready;
  if (!opened && (state.books.length > 1 || hasRecords)) queueLibrary(0, true);
}
export async function practiceOpened() {
  void prepareKorean();
  await ready;
  if (opened || lastLibraryRead) initialLoad = true;
  opened = true;
  queueLibrary(0, true);
}
window.addEventListener('sien-library-connected', () => ready.then(() => queueLibrary(0, true)));
window.addEventListener('online', () => ready.then(() => queueLibrary(0, true)));
window.addEventListener('online', () => {
  if (opened && koreanStatus === 'failed') void prepareKorean();
});
setInterval(() => {
  if (document.visibilityState === 'visible' && !libraryBusy && !storageWarning && !libraryPending &&
      (host.closest('.scr')?.classList.contains('on') &&
        Date.now() - lastLibraryRead > (window.SienTranslationHost?.exchange ? 12000 : 40000))) queueLibrary();
}, 15000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && libraryStatus.includes('대기') && libraryAccount() && !libraryBusy) {
    clearTimeout(libraryTimer);
    void syncLibrary();
  }
  if (document.visibilityState === 'visible' && host.closest('.scr')?.classList.contains('on')) {
    initialLoad = true;
    ready.then(() => queueLibrary(0, true));
  }
});
window.addEventListener('focus', () => {
  if (opened && Date.now() - lastLibraryRead > 30000 && host.closest('.scr')?.classList.contains('on')) {
    initialLoad = true;
    queueLibrary(0, true);
  }
});
