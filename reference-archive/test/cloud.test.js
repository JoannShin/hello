// 온라인 서비스: 신청 → 초대 → 가입 → 글과 검색 → 신고와 정지 → 탈퇴, 그리고 Mac 앱 연결
const test = require('node:test');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { openDb, serve } = require('../cloud/node.js');
const { createApp } = require('../cloud/core.js');
// CLOUD_TEST=worker 이면 Cloudflare의 저장소(D1)를 흉내 내고, 무료 제한을 넘으면 실패하게 한다
const D1 = process.env.CLOUD_TEST === 'worker';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-test-'));
const keyOf = (p) => createHash('sha256').update(p).digest('base64url'); // 화면이 만들어 보내는 열쇠와 같은 모양
const PASS = keyOf('one'), PASS2 = keyOf('two'), WRONG = keyOf('wrong');
let queries = 0, most = 0;
function likeD1(db) {
  const check = (sql, a) => { queries++; assert.ok(queries <= 50, '요청 하나에 50번까지'); assert.ok(a.length <= 100 && Buffer.byteLength(sql) < 1e5, sql); assert.ok(!/^\s*(BEGIN|COMMIT|PRAGMA|VACUUM)/i.test(sql)); for (const v of a) assert.ok(v !== undefined && typeof v !== 'boolean', sql); };
  const st = (sql, a = []) => ({ sql, a, bind: (...v) => st(sql, v), all: async () => { check(sql, a); return { results: await db.all(sql, ...a) }; }, first: async () => { check(sql, a); return db.get(sql, ...a); }, run: async () => { check(sql, a); return db.run(sql, ...a); } });
  return { prepare: (sql) => st(sql), batch: async (list) => { queries++; for (const x of list) { queries--; check(x.sql, x.a); } return db.batch(list.map((x) => [x.sql, ...x.a])); } };
}
/** 같은 시험을 일반 서버와 Cloudflare 흉내 양쪽에서 돌린다 */
function createCloud({ file, info, limits, send, ...o }) {
  const db = openDb(file);
  if (!D1) return { db, ...serve({ db, info, limits, send, ...o }) };
  const DB = likeD1(db), st = ([q, ...a]) => DB.prepare(q).bind(...a);
  const app = createApp({ origin: o.origin, contact: o.contact, operator: o.operator, info, limits, send, db: { all: async (...q) => (await st(q).all()).results, get: (...q) => st(q).first(), run: (...q) => st(q).run(), batch: (l) => DB.batch(l.map(st)) } });
  let line = Promise.resolve();
  const server = http.createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c);
    line = line.then(async () => { queries = 0; const r = await app.handle(new Request(new URL(req.url, 'http://x'), { method: req.method, headers: req.headers, body: parts.length ? Buffer.concat(parts) : undefined }), '1.1.1.1'); most = Math.max(most, queries); res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text()); });
  });
  return { ...app, db, server, close: () => { server.closeAllConnections(); server.close(); db.close(); } };
}
const info = async (l) => (l.videoId === 'zzzzzzzzzzz' ? null : { title: '시험 광고 ' + l.videoId, source: '시험 채널', poster: null });
const loose = { apply: [100, 60], login: [100, 60], join: [100, 60], write: [1000, 60], search: [1000, 60] };
let cloud, base, admin, a, b, c, mac;
const listen = (s) => new Promise((ok) => { s.listen(0, '127.0.0.1', () => ok(s.address().port)); });
/** 브라우저 한 개처럼 쿠키를 기억한다 */
function browser(at = () => base) {
  let cookie = '';
  const go = async (method, p, body, headers = {}) => {
    const r = await fetch(at() + '/api/' + p, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body && JSON.stringify(body) });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: r.status, set, ...(await r.json()) };
  };
  go.cookie = () => cookie;
  return go;
}
const ticketOf = (url) => url.split('#')[1];
async function join(url, name) { const x = browser(); const r = await x('POST', 'join', { ticket: ticketOf(url), name, key: PASS, agree: true }); assert.equal(r.status, 200, r.error); return x; }
const scene = (start = 12, more = {}) => ({ url: 'https://youtu.be/abcdefghijk', start, tags: ['택시', '비'], ...more });
let postId;

test.before(async () => {
  cloud = createCloud({ file: path.join(tmp, 'a.db'), origin: 'http://pickut.test', contact: 'help@pickut.test', operator: '시험', info, limits: loose, backups: path.join(tmp, 'backups') });
  base = 'http://127.0.0.1:' + await listen(cloud.server);
  admin = await join(await cloud.invite('admin@pickut.test', true), '피컷지기');
});
test.after(() => { mac?.kill(); cloud.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('신청하면 운영자만 보고 초대할 수 있다', async () => {
  const out = browser();
  assert.equal((await out('POST', 'apply', { email: 'a@pickut.test', name: '가', job: '연출' })).status, 400, '동의 없이는 안 된다');
  for (let i = 0; i < 2; i++) assert.equal((await out('POST', 'apply', { email: 'A@pickut.test', name: '가', job: '연출', reason: '못 찾겠어요', agree: true })).status, 200);
  assert.equal((await out('GET', 'admin')).status, 401);
  const list = (await admin('GET', 'admin')).applications;
  assert.equal(list.length, 1);
  const { url } = await admin('POST', 'admin/invite', { application: list[0].id });
  assert.equal((await out('POST', 'join', { ticket: ticketOf(url), name: '가나', key: 'short', agree: true })).status, 400);
  assert.match((await out('POST', 'join', { ticket: ticketOf(url), name: '운 영자', key: PASS, agree: true })).error, /운영자로 보이는/);
  a = await join(url, '가나');
  assert.equal((await out('POST', 'join', { ticket: ticketOf(url), name: '또', key: PASS, agree: true })).status, 410, '초대 링크는 한 번만');
  assert.equal((await a('GET', 'admin')).status, 404);
  assert.equal((await a('POST', 'admin/invite', { email: 'x@pickut.test' })).status, 404);
  b = await join((await admin('POST', 'admin/invite', { email: 'b@pickut.test' })).url, '다라');
  c = await join((await admin('POST', 'admin/invite', { email: 'c@pickut.test' })).url, '마바');
});
test('비밀번호와 열쇠를 그대로 저장하지 않는다', () => {
  const raw = Buffer.concat(fs.readdirSync(tmp).filter((f) => f.startsWith('a.db')).map((f) => fs.readFileSync(path.join(tmp, f)))).toString('latin1');
  assert.ok(!raw.includes(PASS)); assert.ok(!raw.includes(a.cookie().split('=')[1]));
});
test('로그인하지 않으면 글을 볼 수 없고, 다른 사이트의 요청은 막는다', async () => {
  for (const p of ['community', 'search?q=비', 'drawer', 'me']) assert.equal((await browser()('GET', p)).status, 401, p);
  assert.equal((await a('POST', 'posts', { kind: 'ask', body: '몰래' }, { Origin: 'https://evil.test' })).status, 403);
  assert.equal((await browser()('POST', 'login', { email: 'a@pickut.test', key: WRONG })).status, 401);
  const r = await browser()('POST', 'login', { email: 'a@pickut.test', key: PASS });
  assert.match(r.set, /HttpOnly; SameSite=Lax/);
});
test('올린 글을 다른 사람이 키워드로 찾는다', async () => {
  const r = await a('POST', 'posts', { kind: 'archive', body: '막차를 놓친 마음 같아서', scene: scene(12.34, { title: '<b>가짜 제목</b>' }), tags: ['#퇴근길'] });
  assert.equal(r.status, 200, r.error); postId = r.posts[0].id;
  assert.equal(r.posts[0].scene.title, '시험 광고 abcdefghijk', '제목은 보낸 값을 믿지 않는다');
  for (const q of ['막차', '택시', '퇴근길', '시험 광고']) assert.equal((await b('GET', 'search?q=' + encodeURIComponent(q))).found.results[0]?.postId, postId, q);
  assert.equal((await b('GET', 'search?kind=ask&q=' + encodeURIComponent('택시'))).posts.length, 0);
});
test('나쁜 장면은 받지 않는다', async () => {
  for (const s of [null, { url: 'https://evil.test/v' }, { kind: 'file', videoId: 'x', start: 1 }, scene(-1), scene('abc'), { url: 'https://youtu.be/zzzzzzzzzzz', start: 0 }]) assert.ok((await a('POST', 'posts', { kind: 'archive', body: 'x', scene: s })).status >= 400);
  assert.equal((await a('POST', 'posts', { kind: 'archive', body: ' ', scene: scene() })).status, 400);
  assert.equal((await a('POST', 'posts', { kind: 'ask', body: 'x'.repeat(2001) })).status, 400);
});
test('부탁 글에 붙은 장면도 검색되고, 남의 것은 바꾸지 못한다', async () => {
  const ask = (await a('POST', 'posts', { kind: 'ask', body: '달리는 레퍼 도와주세요' })).posts[0].id;
  const r = await b('POST', `posts/${ask}/comments`, { scene: scene(40, { tags: ['초원'] }) });
  assert.equal(r.posts[0].comments.length, 1);
  assert.equal((await c('GET', 'search?q=' + encodeURIComponent('초원'))).posts[0].id, ask);
  assert.equal((await b('PATCH', 'posts/' + ask, { solved: true })).status, 403);
  assert.equal((await a('PATCH', 'posts/' + ask, { solved: true })).posts[0].solved, true);
  assert.equal((await b('DELETE', 'posts/' + postId)).status, 403);
  assert.equal((await a('DELETE', 'comments/' + r.posts[0].comments[0].id)).status, 403);
  assert.equal((await b('DELETE', 'comments/' + r.posts[0].comments[0].id)).status, 200);
});
test('팔로우한 사람의 글만 모아 본다', async () => {
  const id = (await a('GET', 'me')).id;
  assert.equal((await c('GET', 'community?following=1')).posts.length, 0);
  await c('PATCH', 'people/' + id, { follow: true });
  assert.equal((await c('GET', 'community?following=1')).posts.length, 1);
  assert.equal((await c('GET', 'community?user=' + id)).total, 2);
});
test('담은 장면은 나만 보고, 같은 장면은 한 번만 담긴다', async () => {
  assert.equal((await b('POST', 'drawer', { scene: scene(), from: '가나: 막차' })).existed, false);
  assert.equal((await b('POST', 'drawer', { scene: scene(12.2) })).existed, true);
  const d = (await b('GET', 'drawer')).scenes[0];
  assert.equal((await a('GET', 'drawer')).scenes.length, 0);
  await a('DELETE', 'drawer/' + d.id); assert.equal((await b('GET', 'drawer')).scenes.length, 1);
});
test('보드는 나만 보고, 웹에서 넣고 뺄 수 있다', async () => {
  const { board } = await a('POST', 'boards', { name: ' 자동차  광고 ' });
  assert.equal(board.name, '자동차 광고');
  assert.equal((await a('POST', 'boards', { name: '자동차 광고' })).board.id, board.id, '같은 이름은 새로 만들지 않는다');
  assert.equal((await a('POST', 'boards', { name: ' ' })).status, 400);
  assert.equal((await a('POST', `boards/${board.id}/items`, { url: 'https://youtu.be/abcdefghijk' })).existed, false);
  assert.equal((await a('POST', `boards/${board.id}/items`, { url: 'https://youtu.be/abcdefghijk' })).existed, true);
  assert.equal((await a('POST', `boards/${board.id}/items`, { url: 'https://example.com/x' })).status, 400);
  const mine = await a('GET', 'boards');
  assert.equal(mine.boards[0].items[0].title, '시험 광고 abcdefghijk');
  assert.equal((await a('GET', 'boards?rev=' + mine.rev)).same, true, '바뀐 것이 없으면 다시 보내지 않는다');
  assert.deepEqual((await b('GET', 'boards')).boards, []);
  assert.equal((await b('POST', `boards/${board.id}/items`, { url: 'https://youtu.be/abcdefghijk' })).status, 404, '남의 보드에는 못 넣는다');
  assert.equal((await b('DELETE', `boards/${board.id}/items?kind=youtube&video=abcdefghijk`)).status, 404);
  assert.equal((await b('DELETE', 'boards/' + board.id)).status, 404);
  assert.equal((await b('PATCH', 'boards', { dropBoards: ['자동차 광고'], remove: [{ board: '자동차 광고', kind: 'youtube', videoId: 'abcdefghijk' }] })).status, 200);
  assert.equal((await a('GET', 'boards')).boards[0].items.length, 1, '남이 맞추기를 해도 내 보드는 그대로다');
  assert.equal((await browser()('GET', 'boards')).status, 401);
  assert.equal((await a('PATCH', 'boards', { add: [{ board: '자동차 광고', kind: 'youtube', videoId: '../../x' }] })).status, 400);
  assert.equal((await a('PATCH', 'boards', { add: Array(201).fill({}) })).status, 400);
  await a('DELETE', `boards/${board.id}/items?kind=youtube&video=abcdefghijk`);
  assert.equal((await a('GET', 'boards')).boards[0].items.length, 0);
  await a('DELETE', 'boards/' + board.id);
  assert.deepEqual((await a('GET', 'boards')).boards, []);
});
test('서랍은 전부, 보드는 그 안의 묶음이다', async () => {
  const x = await join(await cloud.invite('shelf@pickut.test'), '서랍이'), mine = () => x('GET', 'boards');
  const one = (await x('POST', 'boards', { name: '하나' })).board, theirs = (await a('POST', 'boards', { name: '남의 것' })).board;
  const kept = await x('POST', 'drawer', { scene: scene(), from: '가나: 이유', boards: [one.id, theirs.id] });
  let m = await mine();
  assert.equal(m.shelf.length, 1); assert.equal(m.boards[0].items.length, 1, '담으면서 보드에도 넣는다'); assert.equal(m.scenes[0].origin, '가나: 이유');
  assert.equal((await a('GET', 'boards')).boards[0].items.length, 0, '남의 보드에는 들어가지 않는다'); await a('DELETE', 'boards/' + theirs.id);
  await x('POST', `boards/${one.id}/items`, { url: 'https://vimeo.com/76979871' }); assert.equal((await mine()).shelf.length, 2, '보드에 넣으면 서랍에도 있다');
  await x('DELETE', `boards/${one.id}/items?kind=vimeo&video=76979871`); m = await mine(); assert.equal(m.shelf.length, 2, '보드에서 빼도 서랍에는 남는다'); assert.equal(m.boards[0].items.length, 1);
  await x('PATCH', 'boards', { add: [{ board: '하나', kind: 'youtube', videoId: 'syncsyncsyn', title: '맞춘 것', source: '' }] }); assert.equal((await mine()).shelf.length, 3, 'Mac에서 온 영상도 서랍에 있다');
  const rev = (await mine()).rev; await x('DELETE', 'drawer/' + kept.id); m = await mine(); assert.ok(m.rev > rev); assert.equal(m.scenes.length, 0); assert.equal(m.shelf.length, 3, '장면을 지워도 영상은 남는다');
  await x('POST', 'drawer', { scene: scene() }); await a('DELETE', 'shelf?kind=youtube&video=abcdefghijk'); assert.equal((await mine()).scenes.length, 1, '남이 지울 수 없다');
  await x('DELETE', 'shelf?kind=youtube&video=abcdefghijk'); m = await mine(); assert.deepEqual([m.shelf.length, m.scenes.length, m.boards[0].items.length], [2, 0, 1], '영상을 지우면 장면과 보드 자리도 지워진다');
  await x('DELETE', 'boards/' + one.id); assert.equal((await mine()).shelf.length, 2);
  assert.equal((await x('DELETE', 'me', { key: PASS })).status, 200);
});
test('예전 자료를 서랍으로 옮겨도 잃는 것이 없다', () => {
  const { DatabaseSync } = require('node:sqlite'), d = new DatabaseSync(':memory:'), dir = path.join(__dirname, '../cloud/migrations'), run = (n) => d.exec(fs.readFileSync(path.join(dir, n), 'utf8'));
  run('0001_start.sql'); run('0002_boards.sql');
  d.exec(`INSERT INTO users (id,email,name,password,created) VALUES ('u','e','n','p',1); INSERT INTO boards VALUES ('b1','u','가',1),('b2','u','나',2); INSERT INTO board_items VALUES ('b1','youtube','v1','제목1','채널',NULL,5),('b2','youtube','v1','제목1','채널',NULL,6),('b2','youtube','v2','제목2','채널',NULL,7); INSERT INTO drawer VALUES ('d','u','vimeo','v3',1,'{"title":"제목3","source":"채널","poster":null}','',9),('e','u','youtube','v1',2,'{"title":"제목1","source":"채널"}','',9);`);
  run('0003_shelf.sql');
  assert.deepEqual(d.prepare('SELECT video, title FROM shelf ORDER BY video').all().map((x) => x.video + x.title), ['v1제목1', 'v2제목2', 'v3제목3']);
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM board_items').get().n, 3); assert.equal(d.prepare('SELECT COUNT(*) AS n FROM drawer').get().n, 2);
});
test('Mac 두 대와 웹의 보드가 서로 맞춰진다', async () => {
  const createSync = require('../lib/sync.js'), { itemKey } = require('../lib/shared/boards.js');
  const vid = (n) => String(n).padStart(11, 'v');
  function macBook(name, who = c) {
    const dir = path.join(tmp, name); fs.mkdirSync(dir, { recursive: true });
    const has = { boards: [], items: [], kept: [] }, no = new Map(); let sent = 0;
    class Bad extends Error {}
    const cloudSide = { site: 'x', signedIn: () => true, send: async (m, p, body) => { if (m !== 'GET') { sent++; if (box.cut === sent) throw new Bad('끊김'); } const r = await who(m, p, body); if (r.status !== 200) throw new Bad(r.error); return r; } };
    const apply = (d) => {
      const gone = new Set(d.remove.map((x) => itemKey(x.board, x)));
      has.boards = [...new Set([...has.boards, ...d.addBoards])].filter((x) => !d.dropBoards.includes(x));
      has.items = [...d.add, ...has.items].filter((x) => !gone.has(itemKey(x.board, x)));
    };
    const box = { has, cut: 0, sync: createSync(dir, { cloud: cloudSide, mine: () => ({ ...structuredClone(has), ids: has.boards.map((b) => [no.get(b) ?? no.set(b, 'n' + no.size).get(b), b]) }), rename: (x, y) => box.rename(x, y), apply, keep: (l) => has.kept.push(...l), Bad }), put: (board, ...n) => { if (!has.boards.includes(board)) has.boards.push(board); has.items.push(...n.map((i) => ({ board, kind: 'youtube', videoId: vid(i), title: '광고 ' + i, source: '채널', poster: null }))); }, rename: (x, y) => { no.set(y, no.get(x)); no.delete(x); has.boards = has.boards.map((b) => (b === x ? y : b)); for (const i of has.items) if (i.board === x) i.board = y; }, list: (board) => has.items.filter((x) => x.board === board).map((x) => Number(x.videoId.replaceAll('v', ''))).sort((x, y) => x - y), sent: () => sent };
    return box;
  }
  const web = async () => (await c('GET', 'boards')).boards, onWeb = async (n) => (await web()).find((x) => x.name === n);
  const one = macBook('mac1'), two = macBook('mac2');
  one.put('명품', ...Array.from({ length: 250 }, (_, i) => i)); one.put('빈 보드');
  assert.equal((await one.sync.now()).changed, false); assert.deepEqual(await web(), [], '켜기 전에는 보내지 않는다');
  one.cut = 3; assert.equal((await one.sync.set(true)).error, '끊김'); one.cut = 0; // 중간에 끊겨도
  assert.equal((await one.sync.now()).error, ''); // 다시 하면 이어진다
  const lux = await onWeb('명품');
  assert.equal(lux.items.length, 250); assert.ok(await onWeb('빈 보드'));
  assert.deepEqual(lux.items.map((x) => x.videoId), one.has.items.map((x) => x.videoId), '순서도 같다');
  two.put('명품', 5, 900);
  await two.sync.set(true); await one.sync.now();
  assert.equal(two.list('명품').length, 251); assert.deepEqual(one.list('명품'), two.list('명품'), '처음 켤 때는 둘을 합친다');
  const quiet = one.sent(); await one.sync.now(); assert.equal(one.sent(), quiet, '바뀐 것이 없으면 보내지 않는다');
  // 웹에서 하나 빼고, Mac 1에서 다른 것을 빼면 모두에게 반영되고 되살아나지 않는다
  await c('DELETE', `boards/${lux.id}/items?kind=youtube&video=${vid(7)}`);
  one.has.items = one.has.items.filter((x) => x.videoId !== vid(8));
  for (const m of [one, two, one, two]) await m.sync.now();
  for (const m of [one, two]) { assert.equal(m.list('명품').length, 249); assert.ok(!m.list('명품').some((n) => n === 7 || n === 8)); }
  assert.equal((await onWeb('명품')).items.length, 249);
  // 웹에서 지운 보드에 Mac이 새 영상을 넣었다면 새 영상만 남는다
  await c('DELETE', 'boards/' + lux.id); one.put('명품', 777);
  await one.sync.now(); await two.sync.now();
  assert.deepEqual(one.list('명품'), [777]); assert.deepEqual(two.list('명품'), [777]); assert.equal((await onWeb('명품')).items.length, 1);
  // Mac에서 보드를 지우면 웹과 다른 Mac에서도 지워진다
  one.has.boards = one.has.boards.filter((x) => x !== '빈 보드'); await one.sync.now(); await two.sync.now();
  assert.ok(!await onWeb('빈 보드')); assert.deepEqual(two.has.boards, ['명품']);
  // 이름을 바꾸면 지우고 새로 만드는 것이 아니라 이름만 바뀐다
  const before = (await onWeb('명품')).id; await two.sync.now();
  one.rename('명품', '럭셔리'); await one.sync.now(); await two.sync.now();
  assert.equal((await onWeb('럭셔리')).id, before); assert.ok(!await onWeb('명품')); assert.deepEqual(two.has.boards, ['럭셔리']); assert.deepEqual(two.list('럭셔리'), [777]);
  assert.equal((await c('PATCH', 'boards/' + before, { name: '명품' })).status, 200); two.put('럭셔리', 779);
  await two.sync.now(); await one.sync.now(); assert.deepEqual(one.has.boards, ['명품']); assert.deepEqual(one.list('명품'), [777, 779]); assert.equal((await web()).length, 1);
  await c('DELETE', `boards/${before}/items?kind=youtube&video=${vid(779)}`); await one.sync.now(); await two.sync.now();
  // 여러 개를 한 번에 넣고 빼고, 보드를 지워도 서랍에는 남는다
  const extra = (await c('POST', 'boards', { name: '여럿' })).board.id, some = [1, 2, 3].map((n) => ({ kind: 'youtube', videoId: vid(n) })), size = (await c('GET', 'boards')).shelf.length;
  assert.equal((await c('PATCH', `boards/${extra}/items`, { add: some })).status, 200); assert.equal((await onWeb('여럿')).items.length, 3);
  await c('PATCH', `boards/${extra}/items`, { remove: some.slice(1) }); assert.deepEqual((await onWeb('여럿')).items.map((x) => x.videoId), [vid(1)]);
  assert.equal((await b('PATCH', `boards/${extra}/items`, { add: some })).status, 404); assert.equal((await b('PATCH', 'boards/' + extra, { name: '남의 것' })).status, 404); assert.equal((await c('PATCH', 'boards/' + extra, { name: '명품' })).status, 400);
  await c('DELETE', 'boards/' + extra); assert.equal((await c('GET', 'boards')).shelf.length, size); await one.sync.now(); await two.sync.now();
  // 이 Mac의 AI 키워드가 웹에도 가고, 한 번만 보낸다
  one.has.peeked = new Map([['youtube:' + vid(777), { tags: ['노을', '바다'], text: 'SALE', parts: [[null, ['노을']], [0.25, ['바다']]], scenes: [[12.5, ['바다']]], length: 60 }]]);
  await one.sync.now(); assert.deepEqual((await c('GET', 'boards')).shelf.find((x) => x.videoId === vid(777)).ai, { tags: ['노을', '바다'], text: 'SALE', parts: [[null, ['노을']], [0.25, ['바다']]], scenes: [[12.5, ['바다']]], length: 60 });
  const once = one.sent(); await one.sync.now(); await one.sync.now(); assert.equal(one.sent(), once);
  assert.equal((await c('PATCH', 'boards', { ai: [{ kind: 'youtube', videoId: vid(777) }] })).status, 400);
  // 끄면 전해지지 않고, 다른 계정으로 로그인하면 저절로 꺼진다
  await one.sync.set(false); one.put('명품', 778); await one.sync.now(); assert.equal((await onWeb('명품')).items.length, 1);
  await two.sync.now();
  const other = macBook('mac2', b); other.put('비밀', 1);
  assert.match((await other.sync.now()).error, /다른 계정/); assert.equal(other.sync.status().on, false); assert.deepEqual((await b('GET', 'boards')).boards, []);
});
test('Mac 영상은 정보만 받고 나만 본다', async () => {
  const id = randomUUID(), jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]).toString('base64'), v = { id, title: '우리 광고', duration: 30, scenes: [[12.345, ['노을', '바다']], [20, ['도시']]], boards: ['명품'], photo: jpeg, path: '/Users/x/비밀.mp4', memo: '비밀 메모' };
  assert.equal((await c('POST', 'mac', { add: [v] })).status, 200);
  const all = await c('GET', 'boards?web=1'), one = all.mac[0]; assert.equal(one.title, '우리 광고'); assert.deepEqual(JSON.parse(one.scenes), [[12.35, ['노을', '바다']], [20, ['도시']]]); assert.deepEqual(JSON.parse(one.boards), ['명품']); assert.ok(!JSON.stringify(all).includes('비밀'));
  assert.equal((await c('GET', 'boards')).mac, undefined); assert.deepEqual((await b('GET', 'boards?web=1')).mac, []); assert.equal((await b('GET', `mac/${id}/photo`)).status, 404);
  await c('POST', 'mac', { add: [{ ...v, title: '고침' }] }); assert.deepEqual((await c('GET', 'boards?web=1')).mac.map((x) => x.title), ['고침']);
  for (const bad of [{ id: '../x' }, { photo: 'PHN2Zz4=' }, { photo: jpeg + '"><script>' }, { boards: 'x' }]) assert.equal((await c('POST', 'mac', { add: [{ ...v, ...bad }] })).status, 400, JSON.stringify(bad));
  await b('POST', 'mac', { remove: [id] }); assert.equal((await c('GET', 'boards?web=1')).mac.length, 1, '남의 것은 지우지 못한다');
  await c('POST', 'mac', { remove: [id] }); assert.equal((await c('GET', 'boards?web=1')).mac.length, 0);
});
test('차단하면 서로 보이지 않는다', async () => {
  const id = (await a('GET', 'me')).id;
  await c('PATCH', 'people/' + id, { block: true });
  const cId = (await c('GET', 'me')).id, own = (await c('POST', 'posts', { kind: 'ask', body: '차단 시험 글' })).posts[0].id;
  assert.equal((await c('GET', 'community')).posts.length, 0);
  assert.equal((await a('GET', 'community?user=' + cId)).posts.length, 0);
  assert.equal((await a('POST', `posts/${own}/comments`, { body: 'x' })).status, 404);
  assert.equal((await a('GET', 'search?q=' + encodeURIComponent('차단'))).posts.length, 0);
  await c('PATCH', 'people/' + id, { block: false });
  assert.equal((await c('GET', 'community')).posts.length, 1);
});
test('글이 많아도 빠짐없이 이어서 본다', async () => {
  for (let i = 0; i < 25; i++) await b('POST', 'posts', { kind: 'ask', body: '글 ' + i });
  const one = await c('GET', 'community?kind=ask'), two = await c('GET', `community?kind=ask&before=${one.posts.at(-1).id}`);
  assert.equal(one.more, true); assert.equal(two.more, false);
  assert.equal(new Set([...one.posts, ...two.posts].map((p) => p.id)).size, 27);
});
test('신고하면 운영자가 지우고, 이용을 멈출 수 있다', async () => {
  const bad = (await c('POST', 'posts', { kind: 'ask', body: '나쁜 글' })).posts[0].id, cId = (await c('GET', 'me')).id;
  assert.equal((await b('POST', 'reports', { post: bad, reason: '욕설' })).status, 200);
  const r = (await admin('GET', 'admin')).reports[0];
  assert.deepEqual([r.body, r.writer_name, r.reason], ['나쁜 글', '마바', '욕설']);
  assert.equal((await admin('DELETE', 'posts/' + bad)).status, 200);
  assert.equal((await admin('GET', 'admin')).reports.length, 0);
  await admin('PATCH', 'admin/users/' + cId, { suspended: true });
  assert.equal((await c('GET', 'me')).status, 401);
  assert.equal((await browser()('POST', 'login', { email: 'c@pickut.test', key: PASS })).status, 403);
  assert.equal((await b('GET', 'community?user=' + cId)).posts.length, 0);
});
test('새 비밀번호를 정하면 예전 로그인은 모두 풀린다', async () => {
  const id = (await b('GET', 'me')).id, { url } = await admin('POST', 'admin/reset/' + id), x = browser();
  assert.equal((await x('POST', 'join', { ticket: ticketOf(url), key: PASS2 })).status, 200);
  assert.equal((await b('GET', 'me')).status, 401); b = x;
  assert.equal((await b('PATCH', 'me', { key: WRONG, newKey: PASS })).status, 403);
});
test('Mac 앱에서 로그인해 글을 올리고 담는다. 메모와 열쇠는 새지 않는다', async () => {
  const data = path.join(tmp, 'mac'), port = D1 ? 4783 : 4781, x = browser(() => `http://127.0.0.1:${port}`);
  mac = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: port, ARCHIVE_DATA: data, PICKUT_SITE: base, PICKUT_NO_PEEK: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${port}/`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  assert.equal((await x('GET', 'cloud/community')).status, 401);
  const login = await x('POST', 'cloud/login', { email: 'a@pickut.test', key: PASS });
  assert.equal(login.status, 200, login.error); assert.ok(!('token' in login));
  assert.equal(fs.statSync(path.join(data, 'account.json')).mode & 0o777, 0o600);
  assert.equal((await x('GET', 'cloud/site')).signedIn, true);
  const feed = await x('GET', 'cloud/community'); assert.equal(feed.posts[0].id, postId);
  assert.equal((await x('POST', 'keep', { scene: { ...feed.posts[0].scene, videoId: 'TvIBzS0KHGY' }, from: '가나: 막차' })).existed, false);
  // 보드 맞추기: 켤 때까지 보내지 않고, 켠 뒤에도 메모와 저장 이유는 보내지 않는다
  const kept = (await x('GET', 'library')).refs.find((r) => r.videoId === 'TvIBzS0KHGY'), { board } = await x('POST', 'boards', { name: '맞출 보드' });
  await x('PATCH', 'refs/' + kept.id, { boards: [board.id], why: '나만아는이유' });
  assert.equal((await x('POST', 'sync', {})).on, false); assert.deepEqual((await a('GET', 'boards')).boards, []);
  const on = await x('POST', 'sync', { on: true }); assert.equal(on.error, '');
  const web = (await a('GET', 'boards')).boards; assert.equal(web[0].items[0].videoId, 'TvIBzS0KHGY'); assert.ok(!JSON.stringify(web).includes('나만아는이유'));
  await a('POST', `boards/${web[0].id}/items`, { url: 'https://youtu.be/abcdefghijk' });
  await a('DELETE', `boards/${web[0].id}/items?kind=youtube&video=TvIBzS0KHGY`);
  assert.equal((await x('POST', 'sync', {})).changed, true);
  const after = (await x('GET', 'library')).refs;
  assert.deepEqual(after.find((r) => r.videoId === 'abcdefghijk').boards, [board.id]);
  assert.deepEqual(after.find((r) => r.id === kept.id).boards, []); assert.equal(after.find((r) => r.id === kept.id).scenes.length, kept.scenes.length, '보드에서 빠져도 장면은 남는다');
  // 웹 서랍에 담은 장면은 Mac으로 한 번만 온다
  await a('POST', 'drawer', { scene: scene(33, { memo: '웹에서 적음' }), from: '다라: 이유' });
  assert.equal((await x('POST', 'sync', {})).changed, true);
  const came = (await x('GET', 'library')).refs.find((r) => r.videoId === 'abcdefghijk').scenes.find((s) => s.start === 33); assert.equal(came.memo, '웹에서 적음');
  await x('DELETE', 'scenes/' + came.id); await a('POST', 'boards', { name: '바뀜' }); await x('POST', 'sync', {});
  assert.ok(!(await x('GET', 'library')).refs.some((r) => r.scenes.some((s) => s.start === 33)), 'Mac에서 지운 장면은 되살아나지 않는다');
  for (const w of (await a('GET', 'boards')).boards) await a('DELETE', 'boards/' + w.id);
  await x('POST', 'sync', {}); assert.deepEqual((await x('GET', 'library')).boards, []);
  for (const p of ['cloud/admin', 'cloud/../library', 'cloud/drawer']) assert.ok([404, 200].includes((await x('GET', p)).status));
  assert.equal((await x('GET', 'cloud/admin')).status, 404);
  assert.equal((await x('POST', 'cloud/logout', {})).status, 200);
  assert.ok(!fs.existsSync(path.join(data, 'account.json')));
  assert.equal((await x('GET', 'cloud/community')).status, 401);
});
test('탈퇴하면 이메일, 신청, 글이 모두 사라진다', async () => {
  assert.equal((await a('DELETE', 'me', { key: WRONG })).status, 403);
  assert.equal((await a('DELETE', 'me', { key: PASS })).status, 200);
  const d = await admin('GET', 'admin');
  assert.ok(!d.users.some((u) => u.email === 'a@pickut.test')); assert.equal(d.applications.length, 0);
  assert.equal((await b('GET', 'posts/' + postId)).status, 404);
  assert.equal((await admin('DELETE', 'me', { key: PASS })).status, 400, '마지막 운영자는 남는다');
});
test('비밀번호를 계속 틀리면 잠시 막고, 백업에서 다시 열 수 있다', async () => {
  const s = createCloud({ file: path.join(tmp, 'b.db'), origin: 'https://pickut.test', info }), at = 'http://127.0.0.1:' + await listen(s.server), x = browser(() => at);
  const seen = []; for (let i = 0; i < 12; i++) seen.push((await x('POST', 'login', { email: 'z@pickut.test', key: 'x' })).status);
  assert.equal(seen.at(-1), 429); assert.equal(seen[0], 401);
  const r = await x('POST', 'join', { ticket: ticketOf(await s.invite('z@pickut.test', true)), name: '지기', key: PASS, agree: true });
  assert.match(r.set, /^__Host-pickut=.*; Secure$/); s.close();
  if (D1) return;
  const copy = fs.readdirSync(path.join(tmp, 'backups')); assert.equal(copy.length, 1);
  const db = openDb(path.join(tmp, 'backups', copy[0])); assert.equal(await createApp({ db, origin: 'http://x.test' }).isEmpty(), true); db.close();
});
test('화면 파일만 내보낸다', { skip: D1 }, async () => {
  for (const p of ['/', '/app', '/join', '/admin', '/terms', '/privacy', '/app.js', '/ui.js', '/social.js', '/search.js', '/lexicon.js', '/style.css', '/site.css', '/logo.svg']) assert.equal((await fetch(base + p)).status, 200, p);
  for (const p of ['/server.js', '/node.js', '/core.js', '/../server.js', '/%2e%2e/core.js', '/data/pickut.db', '/scan.js', '/constructor', '/migrations/0001_start.sql']) assert.equal((await fetch(base + p)).status, 404, p);
  assert.match((await fetch(base + '/app')).headers.get('content-security-policy'), /script-src 'self'/);
});

test('찾을 말이 글과 함께 생기고 사라진다', async () => {
  const s = createCloud({ file: path.join(tmp, 'c.db'), origin: 'http://pickut.test', info, limits: loose }), at = 'http://127.0.0.1:' + await listen(s.server);
  const enter = async (mail, name, admin) => { const x = browser(() => at); await x('POST', 'join', { ticket: ticketOf(await s.invite(mail, admin)), name, key: PASS, agree: true }); return x; };
  const x = await enter('x@pickut.test', '엑스', true), y = await enter('y@pickut.test', '와이'), find = async (q) => (await x('GET', 'search?q=' + encodeURIComponent(q))).posts.length;
  const post = (await x('POST', 'posts', { kind: 'archive', body: '비 오는 밤에 혼자 걷는다', scene: scene(1, { tags: ['자동차추격', '강아지', '비 오는 밤'] }), tags: [] })).posts[0].id;
  for (const q of ['추격', '자동차', '개', '동물', '비 오는 밤', '혼자', '걷는', '밤에, 고래', "'; DROP TABLE posts; --추격", '%', '비']) assert.equal(await find(q), q === '%' ? 0 : 1, q);
  for (const q of ['고래', '늘다', '격', '_', '~강아지고래']) assert.equal(await find(q), 0, q);
  assert.deepEqual((await x('GET', 'search?q=' + encodeURIComponent('추격, 고래'))).found.missing, ['고래']);
  const c = (await y('POST', `posts/${post}/comments`, { body: '고래도 좋아요' })).posts[0].comments[0].id;
  assert.equal(await find('고래'), 1); await y('DELETE', 'comments/' + c); assert.equal(await find('고래'), 0);
  await y('POST', `posts/${post}/comments`, { body: '돌고래요' });
  assert.equal((await y('DELETE', 'me', { key: PASS })).status, 200);
  assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM terms WHERE src != post')).n, 0, '탈퇴한 사람의 말은 남지 않는다');
  await x('DELETE', 'posts/' + post); assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM terms')).n, 0);
  await s.clean(Date.now() + 864e5 * 400); assert.equal((await s.db.get('SELECT COUNT(*) AS n FROM hits')).n, 0);
  s.close();
});
test('검색 결과가 많으면 이어서 본다', async () => {
  const one = await admin('GET', 'search?q=' + encodeURIComponent('글')), two = await admin('GET', 'search?from=20&q=' + encodeURIComponent('글'));
  assert.equal(one.posts.length, 20); assert.equal(one.more, true); assert.equal(two.more, false);
  assert.equal(new Set([...one.posts, ...two.posts].map((p) => p.id)).size, one.found.total);
});
test('댓글이 많으면 목록에는 최근 것만, 글을 열면 모두 보인다', async () => {
  const p = (await admin('POST', 'posts', { kind: 'ask', body: '댓글 많은 글' })).posts[0].id;
  for (let i = 0; i < 23; i++) await admin('POST', `posts/${p}/comments`, { body: '댓글 ' + i });
  const one = (await admin('GET', 'community?kind=ask')).posts.find((x) => x.id === p);
  assert.deepEqual([one.comments.length, one.commentCount, one.comments.at(-1).body], [20, 23, '댓글 22']);
  assert.equal((await admin('GET', 'posts/' + p)).posts[0].comments[0].body, '댓글 0');
  if (D1) assert.ok(most <= 30, `요청 하나에 저장소를 ${most}번까지 물었다`);
});

/** Gmail처럼 답하는 가짜 메일 서버. 받은 말을 heard에 모은다 */
function fakeMail({ auth = '235 ok', rcpt = '250 ok', silent } = {}) {
  const heard = []; let out, data = '', body = false, closed = false;
  const reply = (s) => { for (const half of [s.slice(0, 5), s.slice(5) + '\r\n']) out.enqueue(new TextEncoder().encode(half)); }; // 답이 쪼개져 와도 되는지
  const connect = () => ({
    readable: new ReadableStream({ start(c) { out = c; if (!silent) reply('220 hi'); } }), close: async () => { closed = true; },
    writable: new WritableStream({ write(v) {
      data += new TextDecoder().decode(v);
      for (;;) {
        const end = data.indexOf(body ? '\r\n.\r\n' : '\r\n'); if (end < 0) return;
        const said = data.slice(0, end); data = data.slice(end + (body ? 5 : 2)); heard.push(said);
        if (body) { body = false; reply('250 queued'); } else if (said.startsWith('EHLO')) reply('250-hello\r\n250-SIZE 1\r\n250 AUTH PLAIN');
        else if (said.startsWith('AUTH')) reply(auth); else if (said.startsWith('RCPT')) reply(rcpt); else if (said === 'DATA') { body = true; reply('354 go'); } else if (said !== 'QUIT') reply('250 ok');
      }
    } }),
  });
  return { heard, connect, closed: () => closed };
}
const { mailer } = require('../cloud/mail.js');
const sendBy = (m, more) => mailer({ user: 'me@gmail.test', password: 'abcd efgh', connect: m.connect, ...more });

test('이메일만 넣으면 초대 메일이 나가고, 그 링크로 가입한다', async () => {
  let m = fakeMail(); const s = createCloud({ file: path.join(tmp, 'mail.db'), origin: 'http://pickut.test', info, limits: loose, send: (x) => sendBy(m)(x) }), at = 'http://127.0.0.1:' + await listen(s.server), x = browser(() => at);
  await x('POST', 'join', { ticket: ticketOf(await s.invite('boss@pickut.test', true)), name: '지기', key: PASS, agree: true });
  assert.equal((await x('GET', 'admin')).mail, true); assert.equal((await admin('GET', 'admin')).mail, false);
  const r = await x('POST', 'admin/invite', { email: 'New@pickut.test' }); assert.equal(r.sent, true, r.problem); assert.equal(r.url, undefined);
  assert.equal(m.heard[1], 'AUTH PLAIN ' + Buffer.from('\0me@gmail.test\0abcdefgh').toString('base64'));
  assert.deepEqual(m.heard.slice(2, 5), ['MAIL FROM:<me@gmail.test>', 'RCPT TO:<new@pickut.test>', 'DATA']); assert.ok(m.closed());
  const raw = m.heard[5], parts = [...raw.matchAll(/base64\r\n\r\n([\s\S]*?)\r\n--/g)].map((p) => Buffer.from(p[1], 'base64').toString());
  assert.equal(Buffer.from(raw.match(/Subject: =\?UTF-8\?B\?(.*)\?=/)[1], 'base64').toString(), 'PICKUT 체험에 초대합니다'); assert.ok(raw.split('\r\n').every((l) => l.length < 200)); assert.equal(parts.length, 2);
  const url = parts[0].match(/http\S+/)[0]; assert.ok(parts[1].includes(`href="${url}"`));
  const y = browser(() => at); assert.equal((await y('POST', 'join', { ticket: ticketOf(url), name: '새사람', key: PASS, agree: true })).status, 200);
  // 못 보내면 이유와 함께 직접 보낼 링크를 준다
  m = fakeMail({ auth: '535 no' }); let bad = await x('POST', 'admin/invite', { email: 'z@pickut.test' }); assert.match(bad.problem, /앱 비밀번호/); assert.match(bad.url, /join#/); assert.ok(m.closed()); assert.ok(!m.heard.some((l) => l.startsWith('MAIL')));
  m = fakeMail({ rcpt: '550 no' }); bad = await x('POST', 'admin/invite', { email: 'z@pickut.test' }); assert.match(bad.problem, /받을 수 없는/);
  m = fakeMail(); bad = await x('POST', 'admin/invite', { email: 'z>,<q@pickut.test' }); assert.match(bad.problem, /보낼 수 없는/); assert.equal(m.heard.length, 0);
  s.close();
});
test('메일 서버가 답하지 않으면 기다리다 그만둔다', async () => {
  const m = fakeMail({ silent: true }); await assert.rejects(sendBy(m, { wait: 50 })({ to: 'a@b.test', subject: 's', text: 't', html: 'h' }), /timeout/); assert.ok(m.closed());
});
