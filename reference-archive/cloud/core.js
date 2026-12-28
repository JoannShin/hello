// PICKUT 온라인 서비스의 본체. Cloudflare(worker.js)와 일반 서버(node.js)가 이 파일을 함께 쓴다.
// 영상 파일은 받지 않는다. 링크, 시간, 키워드, 글과, 사용자가 켠 폴더의 작은 대표 사진만 저장한다.
// db: { all, get, run, batch } 모두 약속(Promise)을 돌려준다. batch는 전부 되거나 전부 안 된다.
import { inviteMail } from './mail.js';
import { plan, search, termsOf } from '../lib/shared/search.js';
import { fetchInfo, linkOf, parseLink } from '../lib/shared/link.js';
import { boardName } from '../lib/shared/boards.js';

const BOARDS = 100, ITEMS = 3000, SHELF = 5000, STEP = 200, MACS = 3000; // 한 사람의 보드와 영상 수, 한 번에 맞출 수
const DAY = 864e5, PAGE = 20, FOUND = 20, COMMENTS = 20;
export const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://i.ytimg.com https://i.vimeocdn.com; connect-src 'self'; frame-src https://www.youtube.com https://player.vimeo.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Cross-Origin-Opener-Policy': 'same-origin',
};
class Bad extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
export const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('');
export const secret = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const id = () => crypto.randomUUID();
// 비밀번호는 화면(ui.js의 passwordKey)에서 60만 번 섞은 열쇠로 바뀌어 온다. 여기서는 그 열쇠를 한 번 더 바꿔 저장한다
const seal = async (key, salt = secret()) => `${salt}:${await sha(salt + key)}`;
const same = async (key, saved) => { const [salt, h] = saved.split(':'), mine = await sha(salt + key); let d = 0; for (let i = 0; i < mine.length; i++) d |= mine.charCodeAt(i) ^ h.charCodeAt(i); return d === 0; };
const NOBODY = `x:${'0'.repeat(64)}`;
const isKey = (v) => typeof v === 'string' && /^[\w-]{43}$/.test(v);
const goodKey = (v) => { if (!isKey(v)) throw new Bad('비밀번호를 다시 적어 주세요'); return v; };

const text = (v, max, empty) => { const t = (typeof v === 'string' ? v : '').normalize('NFC').replace(/[\u0000-\u0009\u000b-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim(); if (!t && empty) throw new Bad(empty); if (t.length > max) throw new Bad(`${max}자까지 적을 수 있어요`); return t; };
const line = (v, max, empty) => text(typeof v === 'string' ? v.replace(/\s+/g, ' ') : v, max, empty);
const words = (v) => (Array.isArray(v) ? [...new Set(v.slice(0, 50).map((t) => line(String(t).replace(/[,#]/g, ''), 40)).filter(Boolean))].slice(0, 15) : []);
export const mail = (v) => { const t = line(v, 200, '이메일을 적어 주세요').toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t)) throw new Bad('이메일을 다시 확인해 주세요'); return t; };
const iso = (n) => new Date(n).toISOString();
const INDEX = "INSERT OR IGNORE INTO terms (term, post, src, weight) SELECT json_extract(value, '$[0]'), ?, ?, json_extract(value, '$[1]') FROM json_each(?)";
const searchable = (tags, scene, body) => JSON.stringify(termsOf([...tags, ...(scene?.tags || [])], scene?.mood, [body, scene?.memo, scene?.title, scene?.source].filter(Boolean).join('\n')));

export function createApp({ db, origin, contact = '', operator = '', closed = false, info = fetchInfo, limits = {}, send = null }) {
  const secure = origin.startsWith('https://');
  const COOKIE = secure ? '__Host-pickut' : 'pickut';

  // ---------- 너무 많은 요청 막기 ----------
  const LIMIT = { apply: [5, 3600], login: [10, 900], join: [20, 900], write: [60, 600], mac: [500, 600], search: [60, 60], ...limits };
  const memory = new Map(); // 검색처럼 잦은 일은 저장하지 않고 이 컴퓨터의 기억으로만 센다
  let salt;
  async function limit(kind, who) {
    const [max, seconds] = LIMIT[kind], now = Date.now(), until = now + seconds * 1000, full = () => { throw new Bad('요청이 너무 많아요. 잠시 뒤 다시 해 주세요.', 429); };
    if (kind === 'search') {
      if (memory.size > 5000) memory.clear();
      const h = memory.get(who);
      if (!h || h.until < now) memory.set(who, { n: 1, until }); else if (++h.n > max) full();
      return;
    }
    salt ??= (await db.get("INSERT INTO settings VALUES ('salt', ?) ON CONFLICT (name) DO UPDATE SET value = value RETURNING value", secret())).value;
    const key = await sha(`${salt} ${kind} ${who}`); // 접속 주소를 그대로 남기지 않는다
    const old = await db.get('SELECT n, until FROM hits WHERE key = ?', key);
    if (old && old.until >= now && old.n >= max) full(); // 이미 막힌 요청은 더 적지 않는다
    const r = await db.get('INSERT INTO hits VALUES (?, 1, ?) ON CONFLICT (key) DO UPDATE SET n = CASE WHEN until < ? THEN 1 ELSE n + 1 END, until = CASE WHEN until < ? THEN excluded.until ELSE until END RETURNING n', key, until, now, now);
    if (r.n > max) full();
  }
  /** 하루 한 번: 기간이 지난 것을 지운다 */
  const clean = (now = Date.now()) => db.batch([
    ['DELETE FROM sessions WHERE expires < ?', now], ['DELETE FROM tickets WHERE expires < ?', now], ['DELETE FROM hits WHERE until < ?', now],
    ["DELETE FROM applications WHERE status != 'joined' AND created < ?", now - 180 * DAY]]);

  // ---------- 계정 ----------
  /** 한 번만 쓰는 링크. 저장할 때는 원래 글자를 남기지 않는다 */
  async function ticket(kind, email, admin = 0) {
    const t = secret();
    await db.batch([['DELETE FROM tickets WHERE email = ? AND kind = ?', email, kind], ['INSERT INTO tickets VALUES (?, ?, ?, ?, ?)', await sha(t), kind, email, admin, Date.now() + (kind === 'reset' ? 2 : 14) * DAY]]);
    return `${origin}/join#${t}`;
  }
  async function findTicket(t) {
    const row = await db.get('SELECT * FROM tickets WHERE hash = ? AND expires > ?', await sha(String(t || '')), Date.now());
    if (!row) throw new Bad('쓸 수 없는 링크예요. 이미 썼거나 기간이 지났어요. 운영자에게 새 링크를 받아 주세요.', 410);
    return row;
  }
  const cookie = (t, age) => `${COOKIE}=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
  /** Mac 앱에는 열쇠를 글로, 브라우저에는 스크립트가 읽지 못하는 쿠키로 준다 */
  async function enter(user, b, out) {
    const t = secret();
    await db.run('INSERT INTO sessions VALUES (?, ?, ?)', await sha(t), user, Date.now() + 60 * DAY);
    if (b.client === 'mac') return { token: t };
    out.cookie = cookie(t, 60 * 86400); return {};
  }
  async function sessionOf(req) {
    const bearer = /^Bearer ([\w-]{43})$/.exec(req.headers.get('authorization') || '');
    const c = bearer ? bearer[1] : (req.headers.get('cookie') || '').split(/;\s*/).find((x) => x.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
    if (!c) return null;
    return db.get('SELECT users.*, sessions.hash AS session FROM sessions JOIN users ON users.id = sessions.user WHERE sessions.hash = ? AND sessions.expires > ? AND users.suspended = 0', await sha(c), Date.now());
  }
  async function freeName(v, except = '', admin = 0) {
    const name = line(v, 20, '활동 이름을 적어 주세요');
    if (!admin && /운영자|관리자|pickut|피컷/i.test(name.replace(/\s/g, ''))) throw new Bad('운영자로 보이는 이름은 쓸 수 없어요');
    if (await db.get('SELECT 1 AS x FROM users WHERE name = ? AND id != ?', name, except)) throw new Bad('이미 쓰고 있는 이름이에요');
    return name;
  }
  /** 거의 동시에 같은 이름이나 링크를 쓴 경우를 저장소가 막아 준다 */
  const taken = (work) => work.catch((e) => { if (/UNIQUE/i.test(e.message + (e.cause?.message || ''))) throw new Bad('방금 다른 곳에서 먼저 썼어요. 다시 해 주세요.', 409); throw e; });

  // ---------- 장면과 글 ----------
  async function videoOf(l) {
    let v = await db.get('SELECT * FROM videos WHERE kind = ? AND video = ?', l.kind, l.videoId);
    if (!v) {
      let i; try { i = await info(l); } catch { throw new Bad('영상 정보를 가져오지 못했어요. 잠시 뒤 다시 해 주세요.', 502); }
      if (!i) throw new Bad('볼 수 없는 영상이에요. 비공개이거나 지워진 영상일 수 있어요.', 422);
      v = { title: i.title.slice(0, 300), source: i.source.slice(0, 200), poster: i.poster || null };
      await db.run('INSERT OR REPLACE INTO videos VALUES (?, ?, ?, ?, ?)', l.kind, l.videoId, v.title, v.source, v.poster);
    }
    return v;
  }
  async function sceneOf(s) {
    if (!s) return null;
    const l = s.url ? parseLink(String(s.url)) : linkOf(s.kind, s.videoId);
    if (!l) throw new Bad('유튜브나 비메오 링크의 장면만 나눌 수 있어요');
    const start = typeof s.start === 'number' ? s.start : NaN;
    if (!Number.isFinite(start) || start < 0 || start > 86400) throw new Bad('장면 시간을 0:16처럼 적어 주세요');
    const v = await videoOf(l);
    return { ...l, title: v.title, source: v.source, poster: v.poster, start: Math.round(start * 10) / 10, tags: words(s.tags), mood: line(s.mood, 40), memo: text(s.memo, 2000) };
  }
  // 차단은 양쪽 모두에게 적용된다. 물음표 두 개에는 보는 사람의 id를 넣는다
  const SEEN = (user) => `users.suspended = 0 AND ${user} NOT IN (SELECT target FROM blocks WHERE user = ? UNION SELECT user FROM blocks WHERE target = ?)`;
  /** 글에 댓글을 붙인다. 목록에서는 최근 댓글만, 글 하나를 볼 때는 모두 가져온다 */
  async function postOut(rows, me, max = COMMENTS) {
    if (!rows.length) return [];
    const list = await db.all(`SELECT * FROM (SELECT comments.*, ROW_NUMBER() OVER (PARTITION BY post ORDER BY comments.created DESC, comments.rowid DESC) AS nth, COUNT(*) OVER (PARTITION BY post) AS total FROM comments JOIN users ON users.id = comments.user WHERE post IN (SELECT value FROM json_each(?)) AND ${SEEN('comments.user')}) WHERE nth <= ? ORDER BY nth DESC`, JSON.stringify(rows.map((p) => p.id)), me.id, me.id, max);
    return rows.map((p) => {
      const own = list.filter((c) => c.post === p.id);
      return { id: p.id, user: p.user, kind: p.kind, body: p.body, tags: JSON.parse(p.tags), scene: p.scene && JSON.parse(p.scene), solved: Boolean(p.solved), createdAt: iso(p.created), commentCount: own[0]?.total || 0,
        comments: own.map((c) => ({ id: c.id, user: c.user, body: c.body, scene: c.scene && JSON.parse(c.scene), createdAt: iso(c.created) })) };
    });
  }
  async function envelope(posts, me, extra = {}, more = []) {
    const ids = [...new Set([me.id, ...more, ...posts.flatMap((p) => [p.user, ...p.comments.map((c) => c.user)])])];
    const [users, follows, blocked] = await Promise.all([
      db.all('SELECT id, name, bio FROM users WHERE id IN (SELECT value FROM json_each(?)) AND suspended = 0', JSON.stringify(ids)),
      db.all('SELECT target FROM follows WHERE user = ?', me.id),
      db.all('SELECT users.id, users.name FROM blocks JOIN users ON users.id = blocks.target WHERE blocks.user = ?', me.id)]);
    return { me: me.id, admin: Boolean(me.admin), users, following: follows.map((f) => f.target), blocked, posts, ...extra };
  }
  async function onePost(postId, me) {
    const row = await db.get(`SELECT posts.* FROM posts JOIN users ON users.id = posts.user WHERE posts.id = ? AND ${SEEN('posts.user')}`, postId, me.id, me.id);
    if (!row) throw new Bad('글을 찾지 못했어요', 404);
    return row;
  }
  const answer = async (postId, me) => envelope(await postOut([await onePost(postId, me)], me, 500), me);

  let popular = { until: 0, list: [] };
  async function popularTags() {
    if (popular.until > Date.now()) return popular.list;
    const n = new Map();
    for (const p of await db.all("SELECT posts.tags FROM posts JOIN users ON users.id = posts.user WHERE users.suspended = 0 AND posts.kind = 'archive' ORDER BY posts.created DESC LIMIT 200")) for (const t of JSON.parse(p.tags)) n.set(t, (n.get(t) || 0) + 1);
    popular = { until: Date.now() + 600e3, list: [...n].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t) };
    return popular.list;
  }
  async function feed(q, me) {
    const where = [], args = [me.id, me.id];
    const add = (sql, ...v) => { where.push('AND ' + sql); args.push(...v); };
    const person = q.get('user') === 'me' ? me.id : q.get('user');
    if (person) add('posts.user = ?', person); else add('posts.kind = ?', q.get('kind') === 'ask' ? 'ask' : 'archive');
    if (q.get('following') === '1') add('(posts.user = ? OR posts.user IN (SELECT target FROM follows WHERE user = ?))', me.id, me.id);
    const last = q.get('before') && await db.get('SELECT created, rowid AS n FROM posts WHERE id = ?', q.get('before'));
    if (last) add('(posts.created, posts.rowid) < (?, ?)', last.created, last.n); // 같은 순간에 올라온 글도 빠지지 않게
    const rows = await db.all(`SELECT posts.* FROM posts JOIN users ON users.id = posts.user WHERE ${SEEN('posts.user')} ${where.join(' ')} ORDER BY posts.created DESC, posts.rowid DESC LIMIT ${PAGE + 1}`, ...args);
    const extra = { more: rows.length > PAGE, popular: await popularTags() };
    if (person) extra.total = (await db.get('SELECT COUNT(*) AS n FROM posts WHERE user = ?', person)).n;
    return envelope(await postOut(rows.slice(0, PAGE), me), me, extra, person ? [person] : []);
  }
  const asRef = (p) => {
    const scenes = [p.scene, ...p.comments.map((c) => c.scene)].filter(Boolean), talk = [p.body, ...p.comments.map((c) => c.body)].join('\n');
    return { id: p.id, title: '', source: '', why: '', scenes: (scenes.length ? scenes : [null]).map((s, i) => ({ id: `${p.id}#${i}`, start: 0, mood: s?.mood || '', text: [], labels: [], tags: [...(i ? [] : p.tags), ...(s?.tags || [])], memo: [s?.memo, s?.title, s?.source, talk].filter(Boolean).join('\n') })) };
  };
  /** 키워드마다 저장소에서 맞는 글을 고르고, 위쪽 글만 가져와 어느 말이 맞았는지 살핀다 */
  async function findPosts(q, me) {
    const query = line(q.get('q') || '', 100), keywords = plan(query), ask = q.get('kind') === 'ask';
    // 가릴 사람(차단, 이용 멈춤)이 없으면 글쓴이를 확인하지 않아도 되어 훨씬 적게 읽는다
    const hidden = (await db.all('SELECT target AS id FROM blocks WHERE user = ? UNION SELECT user FROM blocks WHERE target = ? UNION SELECT id FROM users WHERE suspended = 1', me.id, me.id)).map((r) => r.id);
    const join = hidden.length || ask ? `JOIN posts ON posts.id = hit.post WHERE posts.user NOT IN (SELECT value FROM json_each(?))${ask ? " AND posts.kind = 'ask'" : ''} AND` : 'WHERE';
    const lists = await Promise.all(keywords.map(({ phrase, tokens }) => {
      const args = [], hits = tokens.map((t) => {
        if (join !== 'WHERE') args.push(JSON.stringify(hidden));
        const or = [...t.starts.map((s) => { args.push(s, s + '\u{10FFFF}'); return '(term >= ? AND term < ?)'; }), ...[...new Set([...t.exact, phrase])].map((s) => { args.push(s); return 'term = ?'; })];
        return `SELECT hit.post, MAX(weight) AS w FROM terms AS hit ${join} (${or.join(' OR ')}) GROUP BY hit.post`;
      });
      // 낱말이 하나면 한 번에, 여럿이면 가장 많은 낱말이 맞은 글을 위로
      return db.all(hits.length === 1 ? `${hits[0]} ORDER BY w DESC LIMIT 200` : `SELECT post, SUM(w) AS w, COUNT(*) AS n FROM (${hits.join(' UNION ALL ')}) GROUP BY post ORDER BY n DESC, w DESC LIMIT 200`, ...args).then((l) => l.filter((r) => r.n === l[0].n));
    }));
    const score = new Map();
    for (const l of lists) for (const r of l) { const m = score.get(r.post) || { n: 0, s: 0 }; m.n++; m.s += r.w; score.set(r.post, m); }
    const order = [...score].sort((a, b) => b[1].n - a[1].n || b[1].s - a[1].s).map(([p]) => p), skip = Math.max(0, Math.floor(Number(q.get('from'))) || 0), top = order.slice(skip, skip + FOUND);
    const rows = top.length ? await db.all('SELECT * FROM posts WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(top)) : [];
    const posts = (await postOut(top.map((x) => rows.find((r) => r.id === x)).filter(Boolean), me, 500));
    const results = posts.map((p) => ({ postId: p.id, via: [...new Set(search(query, [asRef(p)]).results.flatMap((r) => r.via))] })).filter((r) => r.via.length);
    const shown = posts.filter((p) => results.some((r) => r.postId === p.id));
    return envelope(shown, me, { popular: await popularTags(), more: order.length > skip + FOUND, found: { keywords: keywords.map((k) => k.keyword), missing: keywords.filter((_, i) => !lists[i].length).map((k) => k.keyword), total: order.length - (posts.length - shown.length), results } });
  }

  // ---------- 나만 보는 보드 ----------
  const bump = (me) => ['UPDATE users SET board_rev = board_rev + 1 WHERE id = ?', me.id];
  const drawerOut = async (me) => (await db.all('SELECT id, origin, scene, created FROM drawer WHERE user = ? ORDER BY created DESC, rowid DESC', me.id)).map((d) => ({ id: d.id, origin: d.origin, scene: JSON.parse(d.scene), createdAt: iso(d.created) }));
  const shelve = (me, l, v) => ['INSERT OR IGNORE INTO shelf (user, kind, video, title, source, poster, created) VALUES (?, ?, ?, ?, ?, ?, ?)', me.id, l.kind, l.videoId, v.title, v.source, v.poster || null, Date.now() * 1000];
  const intoBoards = (me, l, v, ids) => ['INSERT OR IGNORE INTO board_items SELECT id, ?, ?, ?, ?, ?, ? FROM boards WHERE user = ? AND id IN (SELECT value FROM json_each(?))', l.kind, l.videoId, v.title, v.source, v.poster || null, Date.now() * 1000, me.id, JSON.stringify(ids)];
  async function boardsOut(me, web) {
    const [boards, items, shelf, scenes, mac] = await Promise.all([
      db.all('SELECT id, name FROM boards WHERE user = ? ORDER BY created, rowid', me.id),
      db.all('SELECT board_items.* FROM boards JOIN board_items ON board_items.board = boards.id WHERE boards.user = ? ORDER BY board_items.created DESC', me.id),
      db.all('SELECT * FROM shelf WHERE user = ? ORDER BY created DESC', me.id), drawerOut(me),
      web ? db.all('SELECT id, title, duration, scenes, boards, created FROM mac_videos WHERE user = ? ORDER BY created DESC', me.id) : null]);
    const of = new Map(boards.map((b) => [b.id, []]));
    const video = (i) => ({ ...linkOf(i.kind, i.video), title: i.title, source: i.source, poster: i.poster });
    for (const i of items) of.get(i.board)?.push(video(i));
    return { me: me.id, rev: me.board_rev, shelf: shelf.map((i) => ({ ...video(i), at: i.created, ai: i.ai ? JSON.parse(i.ai) : null })), scenes, ...(mac ? { mac } : {}),  boards: boards.map((b) => ({ ...b, items: of.get(b.id) })) };
  }
  async function myBoard(key, me) { const b = await db.get('SELECT id, name FROM boards WHERE id = ? AND user = ?', key, me.id); if (!b) throw new Bad('보드를 찾지 못했어요', 404); return b; }
  async function room(me, boards, items) {
    const n = await db.get('SELECT (SELECT COUNT(*) FROM boards WHERE user = ?) AS boards, (SELECT COUNT(*) FROM boards JOIN board_items ON board_items.board = boards.id WHERE boards.user = ?) AS items, (SELECT COUNT(*) FROM shelf WHERE user = ?) AS shelf', me.id, me.id, me.id);
    if (boards && n.boards + boards > BOARDS) throw new Bad(`보드는 ${BOARDS}개까지 만들 수 있어요`);
    if (items && n.shelf + items > SHELF) throw new Bad(`서랍에는 영상을 ${SHELF.toLocaleString('ko')}개까지 모을 수 있어요`);
    if (items && n.items + items > ITEMS) throw new Bad(`보드에는 영상을 모두 ${ITEMS.toLocaleString('ko')}개까지 넣을 수 있어요`);
  }
  const ADD_BOARDS = "INSERT OR IGNORE INTO boards SELECT json_extract(value, '$[0]'), ?, json_extract(value, '$[1]'), ? + key FROM json_each(?)";
  const tagsIn = (v, max = 16) => (Array.isArray(v) ? [...new Set(v.slice(0, max).map((t) => line(String(t).slice(0, 40), 40)).filter(Boolean))] : []);
  /** [시간, [키워드]] 목록. 시간을 모르면 null */
  const moments = (v) => (Array.isArray(v) ? v.slice(0, 200).filter(Array.isArray).map(([t, tags]) => [typeof t === 'number' && t >= 0 && t < 1e6 ? Math.round(t * 100) / 100 : null, tagsIn(tags)]) : []);
  /** 사용자가 켠 폴더의 영상 정보. 영상은 받지 않는다 */
  async function putMac(b, me) {
    const wrong = () => { throw new Bad('요청을 읽지 못했어요'); }, uuid = (v) => (/^[\da-f-]{36}$/.test(v || '') ? v : wrong()), list = (v, max) => (v === undefined ? [] : Array.isArray(v) && v.length <= max ? v : wrong());
    const gone = list(b.remove, STEP).map(uuid), todo = [];
    const add = list(b.add, 10).map((x) => [uuid(x?.id), line(String(x.title || '제목 없음').slice(0, 300), 300), x.duration > 0 && x.duration < 1e6 ? Number(x.duration) : null, JSON.stringify(moments(x.scenes)), JSON.stringify(list(x.boards, BOARDS).map((n) => boardName(n)).filter(Boolean)), x.photo == null ? null : typeof x.photo === 'string' && x.photo.length < 1e5 && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(x.photo) ? x.photo : wrong()]);
    if (add.length && (await db.get('SELECT COUNT(*) AS n FROM mac_videos WHERE user = ?', me.id)).n + add.length > MACS + 10) throw new Bad(`Mac 영상은 ${MACS.toLocaleString('ko')}개까지 웹에서 볼 수 있어요`);
    if (b.all === true) todo.push(['DELETE FROM mac_videos WHERE user = ?', me.id]);
    if (gone.length) todo.push(['DELETE FROM mac_videos WHERE user = ? AND id IN (SELECT value FROM json_each(?))', me.id, JSON.stringify(gone)]);
    if (add.length) todo.push(["INSERT INTO mac_videos SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), ? - key FROM json_each(?) WHERE true ON CONFLICT (user, id) DO UPDATE SET title = excluded.title, duration = excluded.duration, scenes = excluded.scenes, boards = excluded.boards, photo = excluded.photo", me.id, Date.now() * 1000, JSON.stringify(add)]);
    if (todo.length) await db.batch([...todo, bump(me)]);
    return {};
  }
  /** Mac 앱이 보낸 달라진 점을 한꺼번에 적용한다. 같은 것을 두 번 보내도 결과가 같다 */
  async function syncBoards(b, me) {
    const list = (v) => { if (v === undefined) return []; if (!Array.isArray(v) || v.length > STEP) throw new Bad('요청을 읽지 못했어요'); return v; };
    const names = (v) => list(v).map((x) => boardName(x)).filter(Boolean);
    const videos = (v) => list(v).map((x) => { const l = linkOf(x?.kind, x?.videoId), name = boardName(x?.board); if (!l || !name) throw new Bad('요청을 읽지 못했어요'); return [name, l.kind, l.videoId, line(String(x.title || '제목 없음').slice(0, 300), 300), line(String(x.source || '').slice(0, 200), 200), l.kind === 'vimeo' && /^https:\/\/i\.vimeocdn\.com\/[^\s"']{1,300}$/.test(x.poster || '') ? x.poster : null]; });
    const renames = list(b.rename).map((x) => (Array.isArray(x) ? x.slice(0, 2).map(boardName) : [])).filter(([x, y]) => x && y && x !== y);
    const drop = names(b.dropBoards), make = names(b.addBoards), remove = videos(b.remove), add = videos(b.add), now = Date.now(), todo = [];
    await room(me, make.length, add.length);
    for (const [from, to] of renames) todo.push(['UPDATE OR IGNORE boards SET name = ? WHERE user = ? AND name = ?', to, me.id, from]);
    if (drop.length) todo.push(['DELETE FROM boards WHERE user = ? AND name IN (SELECT value FROM json_each(?))', me.id, JSON.stringify(drop)]);
    if (make.length) todo.push([ADD_BOARDS, me.id, now, JSON.stringify(make.map((n) => [id(), n]))]);
    if (remove.length) todo.push(["DELETE FROM board_items WHERE (board, kind, video) IN (SELECT boards.id, json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(?) JOIN boards ON boards.user = ? AND boards.name = json_extract(value, '$[0]'))", JSON.stringify(remove), me.id]);
    if (add.length) todo.push(["INSERT OR IGNORE INTO shelf (user, kind, video, title, source, poster, created) SELECT ?, json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), ? - key FROM json_each(?)", me.id, now * 1000, JSON.stringify(add)], ["INSERT OR IGNORE INTO board_items SELECT boards.id, json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), ? - key FROM json_each(?) JOIN boards ON boards.user = ? AND boards.name = json_extract(value, '$[0]')", now * 1000, JSON.stringify(add), me.id]);
    const ai = list(b.ai).map((x) => { const l = linkOf(x?.kind, x?.videoId); if (!l || !Array.isArray(x.tags)) throw new Bad('요청을 읽지 못했어요'); return [l.kind, l.videoId, JSON.stringify({ tags: tagsIn(x.tags, 50), scenes: moments(x.scenes), parts: moments(x.parts), length: x.length > 0 && x.length < 1e6 ? Number(x.length) : null, text: line(String(x.text || '').slice(0, 200), 200) })]; });
    if (ai.length) todo.push(["UPDATE shelf SET ai = json_extract(j.value, '$[2]') FROM json_each(?) AS j WHERE shelf.user = ? AND shelf.kind = json_extract(j.value, '$[0]') AND shelf.video = json_extract(j.value, '$[1]')", JSON.stringify(ai), me.id]);
    if (todo.length) await db.batch([...todo, bump(me)]);
    return { rev: (await db.get('SELECT board_rev FROM users WHERE id = ?', me.id)).board_rev };
  }

  // ---------- 요청 처리 ----------
  async function body(req, max = 1e5) {
    if (!/^application\/json/.test(req.headers.get('content-type') || '')) throw new Bad('요청을 읽지 못했어요', 415);
    if (Number(req.headers.get('content-length')) > max) throw new Bad('내용이 너무 길어요', 413);
    const raw = await req.text();
    if (raw.length > max) throw new Bad('내용이 너무 길어요', 413);
    try { const j = JSON.parse(raw); if (j && typeof j === 'object' && !Array.isArray(j)) return j; } catch { /* 아래에서 거절 */ }
    throw new Bad('요청을 읽지 못했어요');
  }
  const needAgree = (b) => { if (b.agree !== true) throw new Bad('동의해 주셔야 계속할 수 있어요'); };

  async function open(route, req, ip, out) {
    switch (route) {
      case 'GET service': return { contact, operator, closed };
      case 'POST apply': {
        if (closed) throw new Bad('아직 신청을 받지 않고 있어요', 503);
        await limit('apply', ip);
        const b = await body(req); needAgree(b);
        await db.run('INSERT INTO applications (id, email, name, job, reason, created) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING', id(), mail(b.email), line(b.name, 40, '이름을 적어 주세요'), line(b.job, 60, '하는 일을 적어 주세요'), text(b.reason, 1000), Date.now());
        return {}; // 이미 신청한 이메일인지는 알려 주지 않는다
      }
      case 'POST ticket': { await limit('join', ip); const t = await findTicket((await body(req)).ticket); return { email: t.email, kind: t.kind }; }
      case 'POST join': {
        await limit('join', ip);
        const b = await body(req), t = await findTicket(b.ticket), password = await seal(goodKey(b.key));
        if (t.kind === 'reset') {
          const u = await db.get('UPDATE users SET password = ? WHERE email = ? AND EXISTS (SELECT 1 FROM tickets WHERE hash = ?) RETURNING id', password, t.email, t.hash);
          if (!u) throw new Bad('계정을 찾지 못했어요', 404);
          await db.batch([['DELETE FROM sessions WHERE user = ?', u.id], ['DELETE FROM tickets WHERE hash = ?', t.hash]]);
          return enter(u.id, b, out);
        }
        needAgree(b);
        const name = await freeName(b.name, '', t.admin), user = id();
        if (await db.get('SELECT 1 AS x FROM users WHERE email = ?', t.email)) throw new Bad('이미 가입한 이메일이에요. 로그인해 주세요.', 409);
        await taken(db.batch([['INSERT INTO users (id, email, name, password, admin, created) VALUES (?, ?, ?, ?, ?, ?)', user, t.email, name, password, t.admin, Date.now()], ['DELETE FROM tickets WHERE hash = ?', t.hash], ["UPDATE applications SET status = 'joined' WHERE email = ?", t.email]]));
        return enter(user, b, out);
      }
      case 'POST login': {
        const b = await body(req), email = mail(b.email);
        await limit('login', ip); await limit('login', email);
        const u = await db.get('SELECT * FROM users WHERE email = ?', email), ok = await same(isKey(b.key) ? b.key : '', u ? u.password : NOBODY);
        if (!u || !ok) throw new Bad('이메일이나 비밀번호가 맞지 않아요', 401);
        if (u.suspended) throw new Bad('이용이 멈춘 계정이에요. 운영자에게 문의해 주세요.', 403);
        return enter(u.id, b, out);
      }
    }
    return undefined;
  }
  async function checkMine(b, me) { await limit('login', me.email); if (!isKey(b.key) || !(await same(b.key, me.password))) throw new Bad('지금 비밀번호가 맞지 않아요', 403); }

  async function member(route, q, req, me, part, out) {
    switch (route) {
      case 'POST logout': await db.run('DELETE FROM sessions WHERE hash = ?', me.session); out.cookie = cookie('', 0); return {};
      case 'GET me': return { id: me.id, email: me.email, name: me.name, bio: me.bio, admin: Boolean(me.admin), blocked: (await envelope([], me)).blocked };
      case 'PATCH me': {
        const b = await body(req);
        if ('newKey' in b) {
          await checkMine(b, me);
          await db.batch([['UPDATE users SET password = ? WHERE id = ?', await seal(goodKey(b.newKey)), me.id], ['DELETE FROM sessions WHERE user = ? AND hash != ?', me.id, me.session]]);
        }
        if ('name' in b) await taken(db.run('UPDATE users SET name = ? WHERE id = ?', await freeName(b.name, me.id, me.admin), me.id));
        if ('bio' in b) await db.run('UPDATE users SET bio = ? WHERE id = ?', line(b.bio, 100), me.id);
        return {};
      }
      case 'DELETE me': {
        await checkMine(await body(req), me);
        if (me.admin && (await db.get('SELECT COUNT(*) AS n FROM users WHERE admin = 1')).n < 2) throw new Bad('마지막 운영자는 탈퇴할 수 없어요');
        await db.batch([['DELETE FROM terms WHERE post IN (SELECT post FROM comments WHERE user = ?) AND src IN (SELECT id FROM comments WHERE user = ?)', me.id, me.id], ['DELETE FROM applications WHERE email = ?', me.email], ['DELETE FROM tickets WHERE email = ?', me.email], ['DELETE FROM users WHERE id = ?', me.id]]);
        out.cookie = cookie('', 0); return {};
      }
      case 'GET community': return feed(q, me);
      case 'GET search': await limit('search', me.id); return findPosts(q, me);
      case 'POST posts': {
        const b = await body(req), kind = b.kind === 'ask' ? 'ask' : 'archive', said = text(b.body, 2000, kind === 'ask' ? '어떤 레퍼를 찾는지 적어 주세요' : '왜 남기는지 적어 주세요'), tags = words(b.tags), scene = await sceneOf(b.scene), post = id();
        if (kind === 'archive' && !scene) throw new Bad('나눌 장면을 골라 주세요');
        await db.batch([['INSERT INTO posts (id, user, kind, body, tags, scene, created) VALUES (?, ?, ?, ?, ?, ?, ?)', post, me.id, kind, said, JSON.stringify(tags), scene && JSON.stringify(scene), Date.now()], [INDEX, post, post, searchable(tags, scene, said)]]);
        return answer(post, me);
      }
      case 'GET posts/:id': return answer(part, me);
      case 'PATCH posts/:id': {
        const b = await body(req);
        if (!await db.get("UPDATE posts SET solved = ? WHERE id = ? AND user = ? AND kind = 'ask' RETURNING id", b.solved === true ? 1 : 0, part, me.id)) throw new Bad('내가 올린 글만 바꿀 수 있어요', 403);
        return answer(part, me);
      }
      case 'DELETE posts/:id': if (!await db.get('DELETE FROM posts WHERE id = ? AND (user = ? OR ? = 1) RETURNING id', part, me.id, me.admin)) throw new Bad('내가 올린 글만 지울 수 있어요', 403); return {};
      case 'POST posts/:id/comments': {
        const b = await body(req); await onePost(part, me);
        if ((await db.get('SELECT COUNT(*) AS n FROM comments WHERE post = ?', part)).n >= 500) throw new Bad('이 글에는 댓글을 더 달 수 없어요');
        const scene = await sceneOf(b.scene), said = text(b.body, 1000, scene ? null : '댓글을 적거나 장면을 붙여 주세요'), key = id();
        await onePost(part, me); // 영상 정보를 가져오는 사이 글이 지워졌을 수 있다
        await db.batch([['INSERT INTO comments VALUES (?, ?, ?, ?, ?, ?)', key, part, me.id, said, scene && JSON.stringify(scene), Date.now()], [INDEX, part, key, searchable([], scene, said)]]);
        return answer(part, me);
      }
      case 'DELETE comments/:id': {
        const c = await db.get('DELETE FROM comments WHERE id = ? AND (user = ? OR ? = 1) RETURNING id, post', part, me.id, me.admin);
        if (!c) throw new Bad('내가 쓴 댓글만 지울 수 있어요', 403);
        await db.run('DELETE FROM terms WHERE post = ? AND src = ?', c.post, c.id); return {};
      }
      case 'PATCH people/:id': {
        const b = await body(req);
        if (part === me.id || !await db.get('SELECT 1 AS x FROM users WHERE id = ?', part)) throw new Bad('찾지 못한 사람이에요', 404);
        const set = (table, on) => [on ? `INSERT OR IGNORE INTO ${table} VALUES (?, ?)` : `DELETE FROM ${table} WHERE user = ? AND target = ?`, me.id, part], todo = [];
        if ('follow' in b) todo.push(set('follows', b.follow === true));
        if ('block' in b) { todo.push(set('blocks', b.block === true)); if (b.block === true) todo.push(set('follows', false)); }
        if (todo.length) await db.batch(todo);
        return {};
      }
      case 'POST reports': {
        const b = await body(req), reason = text(b.reason, 500, '무엇이 문제인지 적어 주세요');
        const comment = b.comment ? await db.get('SELECT id FROM comments WHERE id = ?', String(b.comment)) : null, post = !b.comment && b.post ? await db.get('SELECT id FROM posts WHERE id = ?', String(b.post)) : null;
        if (!post && !comment) throw new Bad('이미 지워진 글이에요', 404);
        await db.run('INSERT INTO reports VALUES (?, ?, ?, ?, ?, ?)', id(), me.id, post?.id || null, comment?.id || null, reason, Date.now());
        return {};
      }
      case 'GET boards': return q.get('rev') === String(me.board_rev) ? { me: me.id, rev: me.board_rev, same: true } : boardsOut(me, q.get('web') === '1');
      case 'POST mac': return putMac(await body(req, 25e4), me);
      case 'GET mac/:id/photo': { const p = await db.get('SELECT photo FROM mac_videos WHERE user = ? AND id = ?', me.id, part); if (!p?.photo) throw new Bad('사진이 없어요', 404); out.jpeg = Uint8Array.from(atob(p.photo), (c) => c.charCodeAt(0)); return {}; }
      case 'PATCH boards': return syncBoards(await body(req), me);
      case 'POST boards': {
        const name = boardName((await body(req)).name);
        if (!name) throw new Bad('보드 이름을 적어 주세요');
        const find = () => db.get('SELECT id, name FROM boards WHERE user = ? AND name = ?', me.id, name), old = await find();
        if (old) return { board: old };
        await room(me, 1, 0);
        await db.batch([[ADD_BOARDS, me.id, Date.now(), JSON.stringify([[id(), name]])], bump(me)]);
        return { board: await find() };
      }
      case 'PATCH boards/:id': {
        const name = boardName((await body(req)).name), old = await myBoard(part, me);
        if (!name) throw new Bad('보드 이름을 적어 주세요');
        if (name === old.name) return {};
        if (await db.get('SELECT 1 AS x FROM boards WHERE user = ? AND name = ?', me.id, name)) throw new Bad('같은 이름의 보드가 이미 있어요');
        await taken(db.batch([['UPDATE boards SET name = ? WHERE id = ?', name, old.id], bump(me)])); return {};
      }
      case 'PATCH boards/:id/items': { // 서랍의 영상을 여러 개 골라 넣거나 뺀다
        const b = await body(req), board = await myBoard(part, me), pick = (v) => { if (v === undefined) return []; if (!Array.isArray(v) || v.length > STEP) throw new Bad('요청을 읽지 못했어요'); return v.map((x) => { const l = linkOf(x?.kind, x?.videoId); if (!l) throw new Bad('요청을 읽지 못했어요'); return [l.kind, l.videoId]; }); };
        const add = pick(b.add), remove = pick(b.remove), todo = [], IN = "(kind, video) IN (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?))";
        if (add.length) { await room(me, 0, add.length); todo.push([`INSERT OR IGNORE INTO board_items SELECT ?, kind, video, title, source, poster, ? + ROW_NUMBER() OVER (ORDER BY created) FROM shelf WHERE user = ? AND ${IN}`, board.id, Date.now() * 1000, me.id, JSON.stringify(add)]); }
        if (remove.length) todo.push([`DELETE FROM board_items WHERE board = ? AND ${IN}`, board.id, JSON.stringify(remove)]);
        if (todo.length) await db.batch([...todo, bump(me)]);
        return {};
      }
      case 'DELETE boards/:id': { const old = await myBoard(part, me); await db.batch([['DELETE FROM boards WHERE id = ?', old.id], bump(me)]); return {}; }
      case 'POST boards/:id/items': {
        const l = parseLink(String((await body(req)).url || '')), board = await myBoard(part, me);
        if (!l) throw new Bad('유튜브나 비메오의 영상 링크만 넣을 수 있어요');
        if (await db.get('SELECT 1 AS x FROM board_items WHERE board = ? AND kind = ? AND video = ?', board.id, l.kind, l.videoId)) return { existed: true };
        await room(me, 0, 1);
        const v = await db.get('SELECT title, source, poster FROM shelf WHERE user = ? AND kind = ? AND video = ?', me.id, l.kind, l.videoId) || await videoOf(l);
        await db.batch([shelve(me, l, v), intoBoards(me, l, v, [board.id]), bump(me)]);
        return { existed: false };
      }
      case 'DELETE boards/:id/items': { const board = await myBoard(part, me); await db.batch([['DELETE FROM board_items WHERE board = ? AND kind = ? AND video = ?', board.id, q.get('kind') || '', q.get('video') || ''], bump(me)]); return {}; }
      case 'DELETE shelf': { // 서랍에서 영상을 지우면 그 영상의 장면과 보드 자리도 함께 지운다
        const at = [me.id, q.get('kind') || '', q.get('video') || ''];
        await db.batch([['DELETE FROM board_items WHERE board IN (SELECT id FROM boards WHERE user = ?) AND kind = ? AND video = ?', ...at], ['DELETE FROM drawer WHERE user = ? AND kind = ? AND video = ?', ...at], ['DELETE FROM shelf WHERE user = ? AND kind = ? AND video = ?', ...at], bump(me)]);
        return {};
      }
      case 'GET drawer': return { scenes: await drawerOut(me) };
      case 'POST drawer': {
        const b = await body(req), scene = await sceneOf(b.scene);
        if (!scene) throw new Bad('담을 장면이 없어요');
        const put = Array.isArray(b.boards) ? b.boards.slice(0, BOARDS).filter((x) => typeof x === 'string') : [], home = [shelve(me, scene, scene), ...(put.length ? [intoBoards(me, scene, scene, put)] : []), bump(me)];
        await room(me, 0, 1);
        const old = await db.get('SELECT id FROM drawer WHERE user = ? AND kind = ? AND video = ? AND ABS(start - ?) < 0.5', me.id, scene.kind, scene.videoId, scene.start);
        if (old) { await db.batch(home); return { id: old.id, existed: true }; }
        if ((await db.get('SELECT COUNT(*) AS n FROM drawer WHERE user = ?', me.id)).n >= 1000) throw new Bad('서랍에는 장면을 1,000개까지 담을 수 있어요');
        const key = id();
        await db.batch([['INSERT INTO drawer VALUES (?, ?, ?, ?, ?, ?, ?, ?)', key, me.id, scene.kind, scene.videoId, scene.start, JSON.stringify(scene), text(String(b.from || '').slice(0, 2100), 2100), Date.now()], ...home]);
        return { id: key, existed: false };
      }
      case 'DELETE drawer/:id': await db.batch([['DELETE FROM drawer WHERE id = ? AND user = ?', part, me.id], bump(me)]); return {};
    }
    return undefined;
  }
  async function admin(route, req, me, target) {
    if (!me.admin) throw new Bad('없는 주소예요', 404);
    switch (route) {
      case 'GET admin': {
        const [applications, users, reports] = await Promise.all([
          db.all("SELECT * FROM applications ORDER BY status = 'waiting' DESC, created DESC LIMIT 300"),
          db.all('SELECT id, email, name, admin, suspended, created, (SELECT COUNT(*) FROM posts WHERE user = users.id) AS posts FROM users ORDER BY created DESC LIMIT 300'),
          db.all('SELECT reports.id, reports.reason, reports.created, reports.post, reports.comment, COALESCE(posts.body, comments.body) AS body, writer.name AS writer_name FROM reports LEFT JOIN posts ON posts.id = reports.post LEFT JOIN comments ON comments.id = reports.comment LEFT JOIN users AS writer ON writer.id = COALESCE(posts.user, comments.user) ORDER BY reports.created DESC LIMIT 100')]);
        return { applications, users, reports, mail: Boolean(send) };
      }
      case 'POST admin/invite': {
        const b = await body(req), a = b.application ? await db.get('SELECT * FROM applications WHERE id = ?', String(b.application)) : null, email = a ? a.email : mail(b.email);
        if (await db.get('SELECT 1 AS x FROM users WHERE email = ?', email)) throw new Bad('이미 가입한 사람이에요');
        const url = await ticket('invite', email);
        if (a) await db.run("UPDATE applications SET status = 'invited' WHERE id = ?", a.id);
        if (!send) return { email, url };
        // 메일이 나갔으면 링크는 받는 사람만 안다. 못 보냈으면 직접 보낼 수 있게 링크를 돌려준다
        try { await send(inviteMail(email, url)); return { email, sent: true }; } catch (e) { console.error('초대 메일을 보내지 못했어요', e.message); return { email, url, problem: e.hint || '메일 서버가 답하지 않아요.' }; }
      }
      case 'DELETE admin/applications': await db.run('DELETE FROM applications WHERE id = ?', target); return {};
      case 'POST admin/reset': { const u = await db.get('SELECT email FROM users WHERE id = ?', target); if (!u) throw new Bad('계정을 찾지 못했어요', 404); return { email: u.email, url: await ticket('reset', u.email) }; }
      case 'PATCH admin/users': {
        const b = await body(req), stop = b.suspended === true;
        if (target === me.id) throw new Bad('내 계정은 멈출 수 없어요');
        await db.batch([['UPDATE users SET suspended = ? WHERE id = ?', stop ? 1 : 0, target], ...(stop ? [['DELETE FROM sessions WHERE user = ?', target]] : [])]); return {};
      }
      case 'DELETE admin/reports': await db.run('DELETE FROM reports WHERE id = ?', target); return {};
    }
    return undefined;
  }

  /** 주소가 /api/로 시작하는 요청을 처리한다 */
  async function handle(req, ip) {
    const out = {}, reply = (status, o) => new Response(JSON.stringify(o), { status, headers: { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(secure ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}), ...(out.cookie ? { 'Set-Cookie': out.cookie } : {}) } });
    try {
      const url = new URL(req.url);
      if (url.pathname === '/health') return reply(200, { ok: true });
      if (!url.pathname.startsWith('/api/')) return reply(404, { error: '없는 주소예요' });
      // 다른 웹사이트가 로그인한 사람 몰래 글을 올리지 못하게 막는다
      const from = req.headers.get('origin');
      if (req.method !== 'GET' && from && from !== origin) throw new Bad('허락되지 않은 요청이에요', 403);
      const [, , kind, part, sub, extra] = url.pathname.split('/');
      const route = `${req.method} ${kind}${part ? '/:id' : ''}${sub ? '/' + sub : ''}`;
      let r = extra ? undefined : await open(route, req, ip, out);
      if (r === undefined) {
        const me = await sessionOf(req);
        if (!me) throw new Bad('로그인해 주세요', 401);
        if (req.method !== 'GET') await limit(kind === 'mac' ? 'mac' : 'write', me.id);
        if (!extra) r = kind === 'admin' ? await admin(`${req.method} admin${part ? '/' + part : ''}`, req, me, sub || '') : await member(route, url.searchParams, req, me, part, out);
      }
      if (r === undefined) throw new Bad('없는 주소예요', 404);
      if (out.jpeg) return new Response(out.jpeg, { headers: { ...HEADERS, 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' } });
      return reply(200, r);
    } catch (e) {
      if (!(e instanceof Bad)) console.error(e);
      return reply(e instanceof Bad ? e.status : 500, { error: e instanceof Bad ? e.message : '서비스에 문제가 생겼어요. 잠시 뒤 다시 해 주세요.' });
    }
  }
  return { handle, clean, invite: (email, isAdmin) => ticket('invite', mail(email), isAdmin ? 1 : 0), isEmpty: async () => !(await db.get('SELECT 1 AS x FROM users LIMIT 1')) };
}
