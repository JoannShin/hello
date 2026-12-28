// PICKUT(피컷) 서버. 이 Mac에서만 열리고, 설치할 외부 프로그램이 없다.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { randomUUID } = require('node:crypto');
const { search } = require('./lib/shared/search.js');
const { describe } = require('./lib/shared/lexicon.js');
const { withoutPlayer } = require('./lib/overlay');
const cloud = require('./lib/cloud');
const createSync = require('./lib/sync');
const createPeek = require('./lib/peek');
const createFolders = require('./lib/folders');
const createShare = require('./lib/share');
const createLinks = require('./lib/links');
const { boardName, itemKey } = require('./lib/shared/boards.js');
const { parseLink, linkOf, fetchInfo } = require('./lib/shared/link.js');

const PORT = Number(process.env.PORT || 4777);
const ROOT = __dirname;
const DATA = process.env.ARCHIVE_DATA || path.join(ROOT, 'data');
const DB = path.join(DATA, 'library.json');
const MEDIA = path.join(DATA, 'media');
const THUMBS = path.join(DATA, 'thumbs');
const ANALYZER = path.join(ROOT, 'analyzer', 'analyzer');
for (const d of [MEDIA, THUMBS]) fs.mkdirSync(d, { recursive: true });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime' };
const VIDEO_EXT = ['.mp4', '.mov', '.m4v'];
const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.heic', '.webp', '.tiff'];

class Bad extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

// ---------- 저장 ----------
let db;
function save() {
  const tmp = DB + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  if (fs.existsSync(DB)) fs.copyFileSync(DB, DB + '.backup');
  fs.renameSync(tmp, DB);
}
function makeScene(s) {
  return { id: randomUUID(), no: db.nextNo++, start: 0, end: null, tags: [], mood: '', memo: '', text: [], labels: [], thumb: null, by: 'person', confirmed: false, ...s };
}
function makeRef(r) {
  return { id: randomUUID(), createdAt: new Date().toISOString(), why: '', boards: [], status: 'ready', error: null, file: null, poster: null, duration: null, ...r, scenes: [] };
}
function load() {
  if (fs.existsSync(DB)) {
    db = JSON.parse(fs.readFileSync(DB, 'utf8'));
    for (const r of db.refs) if (r.status === 'analyzing' && r.path) r.status = 'waiting'; else if (r.status === 'analyzing') { r.status = 'error'; r.error = '분석 중에 앱이 꺼졌어요. 다시 분석을 눌러 주세요.'; }
  } else {
    db = { version: 1, nextNo: 1, refs: [] };
    // 내려받는 앱에는 보기 자료가 들어 있지 않아 빈 서랍으로 시작한다
    for (const { scenes, ...r } of fs.existsSync(path.join(ROOT, 'lib', 'seed.js')) ? require('./lib/seed') : []) {
      const ref = makeRef(r);
      ref.scenes = scenes.map(makeScene);
      db.refs.push(ref);
    }
  }
  db.boards ??= []; db.folders ??= []; db.skipped ??= [];
  for (const b of db.boards) b.name = boardName(b.name) || '이름 없는 보드';
  for (const r of db.refs) r.boards ??= []; // 보드가 생기기 전 자료도 그대로 쓴다
  save();
}
const findRef = (id) => db.refs.find((r) => r.id === id) || (() => { throw new Bad('영상을 찾지 못했어요', 404); })();
function findScene(id) {
  for (const ref of db.refs) { const scene = ref.scenes.find((s) => s.id === id); if (scene) return { ref, scene }; }
  throw new Bad('장면을 찾지 못했어요', 404);
}
const removeThumbs = (scenes) => { for (const s of scenes) if (s.thumb) fs.rmSync(path.join(THUMBS, path.basename(s.thumb)), { force: true }); };
const sortScenes = (ref) => ref.scenes.sort((a, b) => a.start - b.start);

// ---------- AI 분석 ----------
const progress = new Map();
let queue = Promise.resolve();
// 분석기는 켜는 데 시간이 걸려서 한 번 켜 두고 계속 쓴다. 파일이 잘못돼 꺼지면 다음 분석 때 다시 켠다.
let worker = null;
let current = null;
function startWorker() {
  const p = spawn(ANALYZER, ['serve'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = [], message = '', err = '';
  p.stdin.on('error', () => {});
  p.stdout.on('data', (c) => {
    out.push(c);
    if (c[c.length - 1] !== 10) return; // 결과는 한 줄로 온다
    const body = Buffer.concat(out).toString(); out = [];
    const job = current; current = null;
    try { job?.resolve(JSON.parse(body)); } catch (e) { job?.reject(e); }
  });
  p.stderr.on('data', (c) => {
    const lines = (err + c).split('\n'); err = lines.pop();
    for (const line of lines) {
      if (line.startsWith('P ')) current?.onProgress?.(Number(line.slice(2)));
      else if (line.startsWith('E ')) message = line.slice(2);
    }
  });
  const gone = () => {
    if (worker !== p) return;
    worker = null;
    const job = current; current = null;
    job?.reject(new Bad(message || '분석하지 못했어요', 422));
  };
  p.on('error', gone);
  p.on('close', gone);
  worker = p;
}
function analyze(mode, file, prefix, onProgress) {
  const job = queue.then(() => new Promise((resolve, reject) => {
    if (!fs.existsSync(ANALYZER)) return reject(new Bad('영상 분석기가 아직 없어요. 앱을 다시 켜 주세요.', 500));
    if (!worker) startWorker();
    current = { resolve, reject, onProgress };
    worker.stdin.write([mode, file, THUMBS, prefix].join('\t') + '\n');
  }));
  queue = job.catch(() => {});
  return job;
}
const aiScene = (raw) => ({ ...describe(raw), start: raw.start || 0, end: raw.end ?? null, text: raw.text, labels: Object.keys(raw.labels), thumb: raw.thumb, by: 'ai', confirmed: false });

const fileOf = (ref) => ref.path || path.join(MEDIA, path.basename(ref.file));
async function analyzeRef(ref) {
  ref.status = 'analyzing'; ref.error = null; progress.set(ref.id, 0); save();
  try {
    const r = await analyze('video', fileOf(ref), randomUUID(), (p) => progress.set(ref.id, p));
    if (!db.refs.includes(ref)) { removeThumbs(r.scenes); return; }
    // 사람이 확인한 장면은 남기고, 확인 전인 AI 장면만 새 결과로 바꾼다
    const keep = ref.scenes.filter((s) => s.by !== 'ai' || s.confirmed);
    removeThumbs(ref.scenes.filter((s) => !keep.includes(s)));
    const fresh = r.scenes.filter((s) => {
      const dup = keep.some((k) => k.by === 'ai' && Math.abs(k.start - s.start) < 0.3);
      if (dup) removeThumbs([s]);
      return !dup;
    });
    const shot = [r.fps >= 90 && '고속 카메라', r.scenes.length === 1 && r.duration >= 15 && '원테이크'].filter(Boolean);
    ref.scenes = [...keep, ...fresh.map((s) => makeScene(aiScene({ ...s, shot })))];
    sortScenes(ref);
    ref.duration = r.duration; ref.status = 'ready';
  } catch (e) {
    ref.status = 'error'; ref.error = e instanceof Bad ? e.message : '분석하지 못했어요';
    if (!(e instanceof Bad)) console.error(e);
  }
  progress.delete(ref.id);
  save();
}

// 폴더에서 온 영상은 많을 수 있어 한 번에 하나씩 분석한다
let working = false;
const inLine = () => db.refs.filter((r) => r.status === 'waiting' && !r.missing);
async function workLine() {
  if (working) return;
  working = true;
  try { for (let r; (r = inLine()[0]);) { if (!fs.existsSync(r.path)) { r.missing = true; continue; } await analyzeRef(r); } } finally { working = false; }
  shareSoon();
}
// ---------- 이 Mac의 영상 정보를 웹에 보내기 ----------
const homeOf = (r) => (db.folders.some((f) => f.id === r.folder) ? r.folder : 'files'); // 'files'는 폴더 없이 직접 넣은 영상
const sharing = (r) => (homeOf(r) === 'files' ? db.filesWeb : db.folders.find((f) => f.id === r.folder).web) === true;
const shareSoon = () => { const s = sync.status(); if (s.on && s.signedIn && s.user && !s.error) share.run(s.user); };
const photoOf = (v) => new Promise((ok) => { const out = path.join(DATA, `share-${randomUUID()}.jpg`); execFile('/usr/bin/sips', ['-Z', '400', '-s', 'format', 'jpeg', '-s', 'formatOptions', '60', path.join(THUMBS, path.basename(v.thumb)), '--out', out], (e) => { let b = null; try { if (!e) b = fs.readFileSync(out).toString('base64'); } catch { /* 사진 없이 보낸다 */ } fs.rmSync(out, { force: true }); ok(b); }); });
const folders = createFolders({ db: () => db, save, exts: VIDEO_EXT, avoid: DATA, Bad,
  add: (f) => { db.refs.unshift(makeRef({ kind: 'file', link: '', missing: false, ...f, status: 'waiting' })); setImmediate(workLine); },
  again: (ref) => { ref.status = 'waiting'; ref.error = null; setImmediate(workLine); } });
/** Mac의 폴더 고르기 창을 띄운다. 취소하면 null */
let asking = null;
const askFolder = () => asking ??= new Promise((ok, no) => execFile('/usr/bin/osascript', ['-e', 'tell me to activate', '-e', 'POSIX path of (choose folder with prompt "PICKUT이 영상을 찾아 정리할 폴더를 골라 주세요. 원본은 그대로 둬요.")'], { timeout: 300e3 }, (e, out, err) => (!e ? ok(out.replace(/\n$/, '')) : /-128/.test(err) || e.killed ? ok(null) : no(new Bad('폴더 고르기 창을 열지 못했어요'))))).finally(() => { asking = null; });

/** 링크 영상: 재생하며 뽑은 컷 사진들을 분석한다. 직접 적었거나 확인한 장면은 남긴다 */
async function analyzeScan(ref, shots, duration) {
  ref.status = 'analyzing'; ref.error = null; progress.set(ref.id, 0); save();
  const fresh = [];
  try {
    for (const [i, s] of shots.entries()) {
      const full = path.join(DATA, randomUUID() + '.jpg');
      try {
        fs.writeFileSync(full, s.image);
        const r = await analyze('image', full, randomUUID());
        const scene = aiScene(r.scenes[0]);
        if (ref.kind === 'vimeo' || s.start < 4) {
          scene.text = ref.kind === 'vimeo' ? scene.text.filter((t) => !/^(unmute|음소거 해제)$/i.test(t.trim())) : withoutPlayer(scene.text, ref.title);
          if (!scene.text.length) scene.tags = scene.tags.filter((t) => t !== '글자');
        }
        fresh.push({ ...scene, start: s.start, end: s.end, scan: true });
      } finally { fs.rmSync(full, { force: true }); }
      progress.set(ref.id, (i + 1) / shots.length);
    }
    if (!db.refs.includes(ref)) { removeThumbs(fresh); return; }
    const keep = ref.scenes.filter((s) => !s.scan || s.confirmed);
    removeThumbs(ref.scenes.filter((s) => !keep.includes(s)));
    // 적어 둔 시간은 어림이라, 컷이 바뀌기 직전 0.5초 안이면 다음 컷으로 본다
    const home = (k) => fresh.findLast((f) => f.start <= k.start + 0.5 && k.start < f.end + 0.5);
    const homes = new Map(keep.map((k) => [k, home(k)]));
    const added = fresh.filter((f) => {
      const same = keep.filter((k) => homes.get(k) === f);
      if (!same.length) return true;
      // 이미 적어 둔 장면이면 글은 그대로 두고, 비어 있던 사진만 채운다
      const empty = same.find((k) => !k.thumb);
      if (empty) Object.assign(empty, { thumb: f.thumb, end: f.end, text: empty.text.length ? empty.text : f.text, labels: f.labels });
      else removeThumbs([f]);
      return false;
    });
    ref.scenes = [...keep, ...added.map(makeScene)];
    sortScenes(ref);
    if (duration) ref.duration = duration;
    ref.status = 'ready';
  } catch (e) {
    removeThumbs(fresh);
    ref.status = 'error'; ref.error = e instanceof Bad ? e.message : '분석하지 못했어요';
    if (!(e instanceof Bad)) console.error(e);
  }
  progress.delete(ref.id);
  save();
}

// ---------- 링크 영상 훑어보기 ----------
const peek = createPeek(DATA, { refs: () => db.refs, save, read: async (file, ref) => {
  const r = await analyze('image', file, randomUUID()), s = aiScene(r.scenes[0]);
  removeThumbs([s]);
  return { ...s, mood: [s.mood], text: ref.kind === 'youtube' ? withoutPlayer(s.text, ref.title) : s.text };
} });
const look = () => { if (fs.existsSync(ANALYZER) && !process.env.PICKUT_NO_PEEK) peek.start(); };

// ---------- 링크 ----------
async function linkInfo(l) {
  let info;
  try { info = await fetchInfo(l); } catch { throw new Bad('인터넷에 연결되지 않아 제목을 가져오지 못했어요. 잠시 뒤 다시 해 주세요.', 502); }
  if (!info) throw new Bad('이 영상의 정보를 가져오지 못했어요. 비공개이거나 지워진 영상일 수 있어요.', 422);
  return info;
}

// ---------- 입력 검사 ----------
async function readJson(req, max = 1e6) {
  let size = 0; const parts = [];
  for await (const c of req) { size += c.length; if (size > max) throw new Bad('내용이 너무 길어요', 413); parts.push(c); }
  try { return JSON.parse(Buffer.concat(parts).toString() || '{}'); } catch { throw new Bad('요청을 읽지 못했어요'); }
}
const text = (v, max = 2000) => String(v ?? '').trim().slice(0, max);
const seconds = (v) => { const n = Number(v); if (v === null || v === '' || !Number.isFinite(n) || n < 0 || n > 86400) throw new Bad('시간을 0:16처럼 적어 주세요'); return n; };
const tagList = (v) => { if (!Array.isArray(v)) throw new Bad('키워드를 읽지 못했어요'); return [...new Set(v.map((t) => text(t, 40).replace(/[,#]/g, '')).filter(Boolean))].slice(0, 30); };
function scenePatch(b) {
  const p = {};
  if ('tags' in b) p.tags = tagList(b.tags);
  if ('mood' in b) p.mood = text(b.mood, 40);
  if ('memo' in b) p.memo = text(b.memo);
  if ('start' in b) p.start = seconds(b.start);
  if ('confirmed' in b) p.confirmed = b.confirmed === true;
  return p;
}
async function receive(req, name, allowed, dir) {
  const ext = path.extname(name).toLowerCase();
  if (!allowed.includes(ext)) throw new Bad(`${allowed.map((e) => e.slice(1)).join(', ')} 파일만 넣을 수 있어요`);
  const file = randomUUID() + ext;
  const full = path.join(dir, file);
  try { await pipeline(req, fs.createWriteStream(full)); } catch (e) { fs.rmSync(full, { force: true }); throw e; }
  return file;
}

// ---------- 주소별 처리 ----------
const view = () => ({ boards: db.boards, refs: db.refs.map((r) => (progress.has(r.id) ? { ...r, progress: progress.get(r.id) } : r)) });

/** 함께 보기에서 담은 장면. 이미 있는 영상이면 그 영상에 넣고, 같은 장면이면 새로 만들지 않는다 */
function putScene(s, from) {
  let ref = db.refs.find((r) => r.kind === s.kind && r.videoId === s.videoId);
  if (!ref) {
    ref = makeRef({ kind: s.kind, videoId: s.videoId, link: s.link, title: s.title, source: s.source, poster: s.poster || null, duration: s.duration || null, why: from });
    db.refs.unshift(ref);
  }
  let scene = ref.scenes.find((x) => Math.abs(x.start - s.start) < 0.5);
  const existed = Boolean(scene);
  if (!scene) { scene = makeScene({ start: s.start, tags: [...s.tags], mood: s.mood, memo: s.memo, confirmed: true }); ref.scenes.push(scene); sortScenes(ref); }
  return { ref, scene, existed };
}
const online = cloud(DATA, { Bad, readJson });

// ---------- 링크 모음 넣기 ----------
const refFor = (l) => db.refs.find((r) => r.kind === l.kind && r.videoId === l.videoId);
const links = createLinks({ db: () => db, save, info: (l) => linkInfo(l), has: (l) => Boolean(refFor(l)), done: () => look(),
  put: (x, info) => {
    let ref = refFor(x);
    if (!ref) { ref = makeRef({ kind: x.kind, videoId: x.videoId, link: x.link, ...info, why: x.memo }); db.refs.unshift(ref); } else if (!ref.why) ref.why = x.memo; // 이미 적은 이유는 바꾸지 않는다
    if (x.board && !ref.boards.includes(x.board) && db.boards.some((b) => b.id === x.board)) ref.boards.push(x.board);
    for (const t of x.times) if (!ref.scenes.some((s) => Math.abs(s.start - t) < 0.5)) ref.scenes.push(makeScene({ start: t, memo: x.memo, confirmed: true })); // 링크에 적힌 시간은 장면으로 남긴다
    sortScenes(ref);
  } });

/** 맞출 것: 보드와, 보드에 든 링크 영상. 내 파일은 링크가 없어 이 Mac에만 남는다 */
/** 웹에 보낼 장면: [시작 시간, [키워드]]. 메모는 넣지 않는다 */
const timesOf = (r) => r.scenes.slice(0, 200).map((s) => [s.start, [...new Set([...s.tags, s.mood].filter(Boolean))].slice(0, 15)]);
function boardView() {
  const names = new Map(db.boards.map((b) => [b.id, b.name]));
  return { ids: db.boards.map((b) => [b.id, b.name]), boards: db.boards.map((b) => b.name), peeked: new Map(db.refs.filter((r) => r.kind !== 'file' && (r.peek?.parts || r.scenes.length)).map((r) => [`${r.kind}:${r.videoId}`, { tags: r.peek ? [...new Set([...r.peek.tags, ...r.peek.moods])] : [], text: r.peek ? r.peek.text.join(' ').slice(0, 200) : '', parts: r.peek?.parts || [], scenes: timesOf(r), length: r.duration || null }])),
    items: db.refs.filter((r) => r.kind !== 'file').flatMap((r) => r.boards.map((b) => ({ board: names.get(b), kind: r.kind, videoId: r.videoId, title: r.title, source: r.source, poster: r.poster }))) };
}
/** 웹에서 바뀐 점을 적용한다. 보드에서 빠져도 영상과 장면은 '모든 레퍼런스'에 남는다 */
function applyBoards({ addBoards, dropBoards, add, remove }) {
  if (remove.length >= 10 || dropBoards.length) fs.copyFileSync(DB, path.join(DATA, 'library.before-sync.json')); // 많이 빠질 때는 이전 모습을 남겨 둔다
  for (const name of addBoards) if (!db.boards.some((b) => b.name === name)) db.boards.push({ id: randomUUID(), name });
  const idOf = (name) => db.boards.find((b) => b.name === name)?.id;
  const gone = new Set(remove.map((x) => itemKey(idOf(x.board), x)));
  for (const r of db.refs) r.boards = r.boards.filter((b) => !gone.has(itemKey(b, r)));
  for (const x of add.toReversed()) {
    const board = idOf(x.board);
    if (!board) continue;
    let ref = db.refs.find((r) => r.kind === x.kind && r.videoId === x.videoId);
    if (!ref) { ref = makeRef({ kind: x.kind, videoId: x.videoId, link: x.link, title: x.title, source: x.source, poster: x.poster || null }); db.refs.unshift(ref); }
    if (!ref.boards.includes(board)) ref.boards.push(board);
  }
  for (const name of dropBoards) {
    const board = idOf(name);
    db.boards = db.boards.filter((b) => b.id !== board);
    for (const r of db.refs) r.boards = r.boards.filter((b) => b !== board);
  }
  save(); look();
}
const sync = createSync(DATA, { cloud: online, mine: boardView, apply: applyBoards, Bad, rename: (from, to) => { db.boards.find((b) => b.name === from).name = to; save(); }, keep: (scenes) => { for (const d of scenes.toReversed()) putScene(d.scene, d.origin); save(); look(); } });

const share = createShare(DATA, { cloud: online, photo: photoOf,
  list: () => db.refs.filter((r) => r.kind === 'file' && r.status === 'ready' && r.scenes.length && sharing(r)).slice(0, 3000).map((r) => ({ id: r.id, title: r.title, duration: r.duration, scenes: timesOf(r), boards: db.boards.filter((b) => r.boards.includes(b.id)).map((b) => b.name), thumb: r.scenes.find((s) => s.thumb)?.thumb || null })) });

async function api(req, url) {
  const [, , kind, id, sub] = url.pathname.split('/');
  if (kind === 'cloud') return online.ask(req, url);
  const route = `${req.method} ${kind}${id ? '/:id' : ''}${sub ? '/' + sub : ''}`;
  switch (route) {
    case 'GET library': return view();
    case 'GET search': return search(url.searchParams.get('q') || '', db.refs, url.searchParams.get('mode') === 'copy' ? 'copy' : 'scene');
    case 'POST keep': {
      const b = await readJson(req), l = linkOf(b.scene?.kind, b.scene?.videoId);
      if (!l) throw new Bad('담을 장면이 없어요');
      const info = db.refs.some((r) => r.kind === l.kind && r.videoId === l.videoId) ? {} : await linkInfo(l);
      const { ref, existed } = putScene({ ...l, ...info, start: seconds(b.scene.start), tags: tagList(b.scene.tags || []), mood: text(b.scene.mood, 40), memo: text(b.scene.memo) }, text(b.from));
      if (Array.isArray(b.boards)) ref.boards = db.boards.map((x) => x.id).filter((x) => ref.boards.includes(x) || b.boards.includes(x));
      save(); look();
      return { existed };
    }
    case 'GET peek': return { left: peek.left() };
    case 'GET sync': return sync.status();
    case 'POST sync': { const b = await readJson(req); if (b.on === false && sync.status().signedIn) await share.clear(); const r = 'on' in b ? await sync.set(b.on === true) : await sync.now(); shareSoon(); return r; }
    case 'POST boards': {
      const name = boardName((await readJson(req)).name);
      if (!name) throw new Bad('보드 이름을 적어 주세요');
      const same = db.boards.find((b) => b.name === name);
      if (same) return { board: same };
      const board = { id: randomUUID(), name };
      db.boards.push(board); save();
      return { board };
    }
    case 'PATCH boards/:id': {
      const name = boardName((await readJson(req)).name), board = db.boards.find((b) => b.id === id);
      if (!board) throw new Bad('보드를 찾지 못했어요', 404);
      if (!name) throw new Bad('보드 이름을 적어 주세요');
      if (db.boards.some((b) => b !== board && b.name === name)) throw new Bad('같은 이름의 보드가 이미 있어요');
      board.name = name; save(); return { board };
    }
    case 'PATCH boards/:id/items': {
      const b = await readJson(req), add = new Set(b.add), remove = new Set(b.remove);
      if (!db.boards.some((x) => x.id === id)) throw new Bad('보드를 찾지 못했어요', 404);
      for (const r of db.refs) { if (remove.has(r.id)) r.boards = r.boards.filter((x) => x !== id); if (add.has(r.id) && !r.boards.includes(id)) r.boards.push(id); }
      save(); return {};
    }
    case 'PATCH folders/:id': {
      const on = (await readJson(req)).web === true, f = db.folders.find((x) => x.id === id);
      if (!f && id !== 'files') throw new Bad('폴더를 찾지 못했어요', 404);
      if (on && !(sync.status().on && sync.status().signedIn)) throw new Bad('먼저 왼쪽의 ‘웹에서도 보드 보기’를 켜 주세요');
      if (f) f.web = on; else db.filesWeb = on;
      save(); shareSoon(); return {};
    }
    case 'GET folders': return { files: { count: db.refs.filter((r) => r.kind === 'file' && homeOf(r) === 'files').length, web: db.filesWeb === true }, share: share.status(), folders: folders.list(), left: inLine().length + db.refs.filter((r) => r.path && r.status === 'analyzing').length };
    case 'POST folders': { const b = await readJson(req), full = b.path ? text(b.path, 1000) : await askFolder(); if (!full) return { canceled: true }; return { folder: await folders.connect(full) }; }
    case 'DELETE folders/:id': folders.disconnect(id); return {};
    case 'POST refs/:id/reveal': { const ref = findRef(id); if (ref.kind !== 'file') throw new Bad('이 Mac에 있는 영상이 아니에요'); if (!fs.existsSync(fileOf(ref))) throw new Bad('파일을 찾지 못했어요'); execFile('/usr/bin/open', ['-R', fileOf(ref)]); return {}; }
    case 'DELETE boards/:id': {
      db.boards = db.boards.filter((b) => b.id !== id);
      for (const r of db.refs) r.boards = r.boards.filter((b) => b !== id);
      save(); return {};
    }
    case 'POST refs': {
      const b = await readJson(req);
      const l = parseLink(text(b.link));
      if (!l) throw new Bad('유튜브나 비메오의 영상 링크만 넣을 수 있어요.');
      const existing = () => db.refs.find((r) => r.kind === l.kind && r.videoId === l.videoId);
      if (existing()) return { ref: existing(), existed: true };
      const info = await linkInfo(l);
      if (existing()) return { ref: existing(), existed: true };
      const ref = makeRef({ ...l, ...info, why: text(b.why) });
      db.refs.unshift(ref); save(); look();
      return { ref };
    }
    case 'GET links': return { job: links.status() };
    case 'DELETE links': links.clear(); return {};
    case 'POST links': {
      const b = await readJson(req, 5e6);
      if (!Array.isArray(b.items) || !b.items.length) throw new Bad('넣을 링크가 없어요');
      if (b.items.length > 2000) throw new Bad('링크는 한 번에 2,000개까지 넣을 수 있어요. 파일을 나눠 주세요.');
      const items = b.items.map((x) => ({ ...linkOf(x?.kind, x?.videoId), memo: text(x?.memo, 300), times: Array.isArray(x?.times) ? x.times.slice(0, 50).map(seconds) : [] })).filter((x) => x.link);
      if (!items.length) throw new Bad('유튜브나 비메오의 영상 링크만 넣을 수 있어요.');
      let board = null;
      if (b.newBoard) { const name = boardName(b.newBoard); if (!name) throw new Bad('보드 이름을 적어 주세요'); board = db.boards.find((x) => x.name === name) || { id: randomUUID(), name }; if (!db.boards.includes(board)) db.boards.push(board); } else if (b.board) { board = db.boards.find((x) => x.id === b.board); if (!board) throw new Bad('보드를 찾지 못했어요', 404); }
      links.add(items, board?.id || null);
      return { job: links.status(), board };
    }
    case 'POST upload': {
      const name = path.basename(url.searchParams.get('name') || '');
      const file = await receive(req, name, VIDEO_EXT, MEDIA);
      const ref = makeRef({ kind: 'file', file, title: path.parse(name).name.normalize('NFC'), source: '내 파일', link: '' });
      db.refs.unshift(ref);
      analyzeRef(ref);
      return { ref };
    }
    case 'POST refs/:id/analyze': {
      const ref = findRef(id);
      if (ref.kind !== 'file') throw new Bad('링크 영상은 재생하며 분석을 눌러 주세요');
      if (ref.status !== 'analyzing') analyzeRef(ref);
      return { ref };
    }
    case 'POST refs/:id/scan': {
      const b = await readJson(req, 3e8); const ref = findRef(id);
      if (ref.kind === 'file') throw new Bad('내 파일은 다시 분석을 눌러 주세요');
      if (ref.status === 'analyzing') throw new Bad('이미 분석하고 있어요');
      if (!Array.isArray(b.scenes) || !b.scenes.length || b.scenes.length > 1000) throw new Bad('읽은 장면이 없어요');
      const shots = b.scenes.map((s) => {
        const image = Buffer.from(String(s.image || ''), 'base64');
        if (image[0] !== 0xff || image[1] !== 0xd8) throw new Bad('장면 사진을 읽지 못했어요');
        return { start: seconds(s.start), end: seconds(s.end), image };
      });
      analyzeScan(ref, shots, b.duration ? seconds(b.duration) : null);
      return {};
    }
    case 'POST refs/:id/captures': {
      const ref = findRef(id);
      const start = seconds(url.searchParams.get('t'));
      const file = await receive(req, url.searchParams.get('name') || '', IMAGE_EXT, DATA);
      const full = path.join(DATA, file);
      try {
        const r = await analyze('image', full, randomUUID());
        const scene = makeScene({ ...aiScene(r.scenes[0]), start });
        ref.scenes.push(scene); sortScenes(ref); save();
        return { ref, scene };
      } finally { fs.rmSync(full, { force: true }); }
    }
    case 'POST refs/:id/scenes': {
      const ref = findRef(id);
      const scene = makeScene({ ...scenePatch(await readJson(req)), by: 'person', confirmed: true });
      ref.scenes.push(scene); sortScenes(ref); save();
      return { ref, scene };
    }
    case 'PATCH refs/:id': {
      const b = await readJson(req); const ref = findRef(id);
      if ('why' in b) ref.why = text(b.why);
      if ('title' in b && text(b.title, 300)) ref.title = text(b.title, 300);
      if (Array.isArray(b.boards)) ref.boards = db.boards.map((x) => x.id).filter((x) => b.boards.includes(x));
      if ('source' in b) ref.source = text(b.source, 200);
      if (b.duration > 0 && ref.kind !== 'file' && !ref.duration) ref.duration = seconds(b.duration);
      save(); return { ref };
    }
    case 'DELETE refs/:id': {
      const ref = findRef(id);
      db.refs = db.refs.filter((r) => r !== ref);
      if (ref.path && !db.skipped.includes(ref.path)) db.skipped.push(ref.path); // 원본은 두고, 다시 훑어도 올리지 않는다
      removeThumbs(ref.scenes);
      if (ref.file) fs.rmSync(path.join(MEDIA, path.basename(ref.file)), { force: true });
      save(); return {};
    }
    case 'PATCH scenes/:id': {
      const b = await readJson(req); const { ref, scene } = findScene(id);
      Object.assign(scene, scenePatch(b)); sortScenes(ref);
      save(); return { ref, scene };
    }
    case 'DELETE scenes/:id': {
      const { ref, scene } = findScene(id);
      ref.scenes = ref.scenes.filter((s) => s !== scene); removeThumbs([scene]);
      save(); return { ref };
    }
    default: throw new Bad('없는 주소예요', 404);
  }
}

function sendFile(req, res, dir, name) {
  const full = dir ? path.join(dir, path.basename(name)) : name;
  let st;
  try { st = fs.statSync(full); } catch { res.writeHead(404).end(); return; }
  if (!st.isFile()) { res.writeHead(404).end(); return; }
  const head = { 'Content-Type': TYPES[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
  let start = 0, end = st.size - 1, code = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else start = Math.max(0, st.size - Number(m[2]));
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end(); return; }
    code = 206; head['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  head['Content-Length'] = st.size ? end - start + 1 : 0;
  res.writeHead(code, head);
  if (req.method === 'HEAD' || !st.size) { res.end(); return; }
  pipeline(fs.createReadStream(full, { start, end }), res).catch(() => {});
}

const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
// PICKUT 크롬 확장 프로그램. extension/manifest.json의 key가 이 번호를 정하므로 다른 확장은 들어오지 못한다
const EXTENSION = 'chrome-extension://cjbpbhgfpgcffihgmainecpofhillbpg';
const server = http.createServer(async (req, res) => {
  // 다른 웹사이트가 이 서버를 몰래 쓰지 못하게 막는다
  const origin = req.headers.origin;
  if (!HOSTS.has(req.headers.host) || (origin && origin !== EXTENSION && !HOSTS.has(origin.replace(/^http:\/\//, '')))) { res.writeHead(403).end(); return; }
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      const body = JSON.stringify(await api(req, url));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(body);
    } else if (req.method !== 'GET' && req.method !== 'HEAD') res.writeHead(405).end();
    else if (url.pathname.startsWith('/media/')) sendFile(req, res, MEDIA, url.pathname);
    else if (url.pathname.startsWith('/local/')) { const ref = db.refs.find((r) => r.path && r.id === url.pathname.slice(7)); if (ref) sendFile(req, res, null, ref.path); else res.writeHead(404).end(); }
    else if (url.pathname.startsWith('/thumbs/')) sendFile(req, res, THUMBS, url.pathname);
    else if (['/lexicon.js', '/search.js', '/link.js', '/links.js'].includes(url.pathname)) sendFile(req, res, path.join(ROOT, 'lib', 'shared'), url.pathname);
    else sendFile(req, res, path.join(ROOT, 'public'), url.pathname === '/' ? 'index.html' : url.pathname);
  } catch (e) {
    if (!(e instanceof Bad)) console.error(e);
    if (!res.headersSent) res.writeHead(e.status || 500, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: e instanceof Bad ? e.message : '앱 안에서 문제가 생겼어요' }));
  }
});
server.requestTimeout = 0; // 큰 영상도 끝까지 받는다

load();
if (fs.existsSync(ANALYZER)) startWorker(); // AI를 미리 깨워 둔다
look();
if (fs.existsSync(ANALYZER)) workLine();
folders.start();
links.start();
// PICKUT.app이 켠 경우, 앱이 꺼지면 함께 꺼진다
if (process.env.PICKUT_APP) process.stdin.on('end', () => process.exit(0)).resume();
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `${PORT}번 자리를 다른 프로그램이 쓰고 있어요.` : e); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => console.log(`PICKUT이 켜졌어요: http://127.0.0.1:${PORT}`));
