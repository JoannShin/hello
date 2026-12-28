// 이 Mac의 보드와 웹의 보드를 서로 맞춘다. 사람이 켰을 때만 움직인다.
// 보내는 것은 보드 이름과 유튜브·비메오 링크, 제목, 채널, 장면 시간과 키워드다. 영상 파일, 메모, 저장 이유는 보내지 않는다.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { merge, itemKey } = require('./shared/boards.js');
const STEP = 120; // 한 번에 보낼 영상 수

/** mine(): { boards: [이름], items: [{ board, kind, videoId, title, source, poster }] }, apply(바뀐 점): 이 Mac에 적용한다, keep(장면들): 웹 서랍의 새 장면을 담는다 */
module.exports = function createSync(dir, { cloud, mine, apply, keep, rename = () => {}, Bad }) {
  const file = path.join(dir, 'sync.json');
  const fresh = { on: false, user: null, rev: null, at: null, boards: [], items: [], scenes: null, web: null, sentAi: {}, names: null }; // scenes: 이미 가져온 웹 장면의 id. 한 번 가져온 장면은 이 Mac에서 지워도 다시 오지 않는다. web: 웹 서랍에 있는 유튜브·비메오 영상, sentAi: 보낸 키워드의 지문, names: 지난번 보드 이름(이름을 바꾼 것인지 알아보려고)
  let saved = { ...fresh }, last = null, error = '';
  try { const s = JSON.parse(fs.readFileSync(file, 'utf8')); if (s.site === cloud.site) saved = { ...fresh, ...s }; } catch { /* 아직 켜지 않음 */ }
  const save = () => { fs.writeFileSync(file + '.tmp', JSON.stringify({ site: cloud.site, ...saved })); fs.renameSync(file + '.tmp', file); };
  const status = () => ({ on: saved.on, at: saved.at, error, signedIn: cloud.signedIn(), user: saved.user });

  async function once() {
    const r = await cloud.send('GET', 'boards' + (saved.rev === null || !saved.scenes || !saved.web || !saved.names ? '' : '?rev=' + saved.rev));
    if (saved.user && saved.user !== r.me) { saved = { ...fresh }; save(); throw new Bad('다른 계정으로 로그인해서 맞추기를 껐어요. 이 계정과 맞추려면 다시 켜 주세요.', 409); }
    const set = (s) => ({ boards: new Set(s.boards), items: new Set(s.items) });
    const base = set(saved), renamed = (s, from, to) => { if (s.boards.delete(from)) s.boards.add(to); for (const k of [...s.items]) { const [b, ...rest] = JSON.parse(k); if (b === from) { s.items.delete(k); s.items.add(JSON.stringify([to, ...rest])); } } };
    const names = { mine: { ...saved.names?.mine }, web: { ...saved.names?.web } }, atWeb = r.same ? Object.values(names.web) : r.boards.map((b) => b.name), renames = [];
    let here = mine(), moved = false;
    for (const b of r.same ? [] : r.boards) { // 웹에서 바꾼 이름
      const old = names.web[b.id];
      if (old && old !== b.name && base.boards.has(old) && here.boards.includes(old) && !here.boards.includes(b.name)) { rename(old, b.name); renamed(base, old, b.name); here = mine(); moved = true; }
    }
    for (const [id, name] of here.ids || []) { // 이 Mac에서 바꾼 이름
      const old = names.mine[id];
      if (old && old !== name && base.boards.has(old) && atWeb.includes(old) && !atWeb.includes(name)) { renames.push([old, name]); renamed(base, old, name); atWeb[atWeb.indexOf(old)] = name; for (const b of r.boards || []) if (b.name === old) b.name = name; }
    }
    const info = new Map(here.items.map((x) => [itemKey(x.board, x), x]));
    const web = r.same ? null : new Map(r.boards.flatMap((b) => b.items.map((x) => [itemKey(b.name, x), { ...x, board: b.name }])));
    const theirs = r.same ? base : { boards: new Set(r.boards.map((b) => b.name)), items: new Set(web.keys()) };
    const { up, down, next } = merge(base, { boards: new Set(here.boards), items: new Set(info.keys()) }, theirs);
    let rev = r.rev;
    const send = async (part) => { const now = (await cloud.send('PATCH', 'boards', part)).rev; rev = rev !== null && now === rev + 1 ? now : null; }; // 그사이 웹에서도 바뀌었으면 다음에 모두 다시 받는다
    const bare = (key) => { const [board, kind, videoId] = JSON.parse(key); return { board, kind, videoId }; };
    if (renames.length) await send({ rename: renames });
    if (up.addBoards.length || up.dropBoards.length) await send({ addBoards: up.addBoards, dropBoards: up.dropBoards });
    if (up.addBoards.length) names.fresh = true;
    for (let i = 0; i < up.remove.length; i += STEP) await send({ remove: up.remove.slice(i, i + STEP).map(bare) });
    // 새로 넣은 순서가 웹에서도 그대로 보이게 뒤쪽부터 보낸다
    for (let end = up.add.length; end > 0; end -= STEP) await send({ add: up.add.slice(Math.max(0, end - STEP), end).map((k) => info.get(k)) });
    // 이 Mac의 AI가 붙인 키워드를 웹에도 보내, 웹의 서랍에서도 찾히게 한다
    const name = (x) => `${x.kind}:${x.videoId}`, onWeb = new Set(r.same ? saved.web : r.shelf.map(name)), sentAi = { ...saved.sentAi }, print = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 12);
    for (const k of up.add) onWeb.add(name(info.get(k)));
    // 다른 Mac이 정확한 시간까지 보내 둔 영상은, 대략의 키워드만 아는 이 Mac이 덮지 않는다
    for (const x of r.same ? [] : r.shelf) if (x.ai?.scenes?.length && !here.peeked?.get(name(x))?.scenes?.length && here.peeked?.has(name(x))) sentAi[name(x)] = print(here.peeked.get(name(x)));
    const ready = [...onWeb].filter((k) => here.peeked?.has(k) && sentAi[k] !== print(here.peeked.get(k)));
    for (let pack = [], size = 0, i = 0; i < ready.length; i++) {
      const [kind, videoId] = ready[i].split(':'), v = { kind, videoId, ...here.peeked.get(ready[i]) };
      pack.push(v); size += JSON.stringify(v).length;
      if (size > 6e4 || pack.length === 100 || i === ready.length - 1) { await send({ ai: pack }); for (const p of pack) sentAi[name(p)] = print(here.peeked.get(name(p))); pack = []; size = 0; }
    }
    if (!r.same) names.web = Object.fromEntries(r.boards.map((b) => [b.id, b.name])); else for (const [from, to] of renames) for (const id in names.web) if (names.web[id] === from) names.web[id] = to;
    const changed = moved || Boolean(down.add.length || down.remove.length || down.addBoards.length || down.dropBoards.length);
    if (changed && (down.add.length || down.remove.length || down.addBoards.length || down.dropBoards.length)) apply({ ...down, add: down.add.map((k) => web.get(k)), remove: down.remove.map(bare) });
    const got = new Set(saved.scenes), arrived = r.same ? [] : r.scenes.filter((d) => !got.has(d.id));
    if (arrived.length) keep(arrived);
    names.mine = Object.fromEntries(mine().ids || []);
    if (names.fresh) { delete names.fresh; rev = null; } // 웹이 새 보드에 붙인 번호를 다음에 받아 온다
    saved = { ...saved, names, web: [...onWeb], sentAi, scenes: r.same ? saved.scenes : r.scenes.map((d) => d.id), user: r.me, rev, at: new Date().toISOString(), boards: [...next.boards], items: [...next.items] };
    save();
    return changed || arrived.length > 0;
  }
  /** 여러 화면이 동시에 불러도 한 번에 하나씩만 맞춘다 */
  function run() {
    last ??= (async () => {
      try { const changed = await once(); error = ''; return changed; } catch (e) { error = e instanceof Bad ? e.message : '보드를 맞추지 못했어요'; if (!(e instanceof Bad)) console.error(e); return false; } finally { last = null; }
    })();
    return last;
  }
  return {
    status,
    async set(on) { saved.on = on; error = ''; save(); return on ? this.now() : { changed: false, ...status() }; },
    async now() { const changed = saved.on && cloud.signedIn() ? await run() : false; return { changed, ...status() }; },
  };
};
