// 이 Mac에 있는 영상의 정보만 웹에 보내, 웹의 서랍에서도 찾히게 한다. 사람이 폴더마다 켰을 때만 보낸다.
// 보내는 것: 제목, 길이, 장면 시간과 키워드, 넣은 보드 이름, 작게 줄인 대표 사진 한 장. 영상, 파일 위치, 메모, 저장 이유는 보내지 않는다.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const MANY = 8, BIG = 15e4; // 한 번에 보낼 영상 수와 크기

/** list(): 보내도 되는 영상 [{ id, title, duration, scenes, boards, thumb }], photo(영상): 대표 사진의 base64 또는 null */
module.exports = function createShare(dir, { cloud, list, photo }) {
  const file = path.join(dir, 'share.json');
  let saved = { user: null, sent: {} }, running = null, error = '', left = 0;
  try { const s = JSON.parse(fs.readFileSync(file, 'utf8')); if (s.site === cloud.site) saved = s; } catch { /* 아직 보낸 적 없음 */ }
  const save = () => { fs.writeFileSync(file + '.tmp', JSON.stringify({ site: cloud.site, user: saved.user, sent: saved.sent })); fs.renameSync(file + '.tmp', file); };
  const mark = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);

  async function work(user) {
    if (saved.user !== user) saved = { user, sent: {} };
    const want = new Map(list().map((v) => [v.id, v])), gone = Object.keys(saved.sent).filter((id) => !want.has(id));
    for (let i = 0; i < gone.length; i += 200) { const some = gone.slice(i, i + 200); await cloud.send('POST', 'mac', { remove: some }); for (const id of some) delete saved.sent[id]; save(); }
    const todo = [...want.values()].filter((v) => saved.sent[v.id] !== mark(v));
    left = todo.length;
    let pack = [], size = 0;
    const flush = async () => { if (!pack.length) return; await cloud.send('POST', 'mac', { add: pack.map((p) => p.body) }); for (const p of pack) saved.sent[p.v.id] = mark(p.v); left -= pack.length; pack = []; size = 0; save(); };
    for (const v of todo) {
      const { thumb, ...rest } = v, body = { ...rest, photo: thumb ? await photo(v) : null }, n = JSON.stringify(body).length;
      if (pack.length >= MANY || size + n > BIG) await flush();
      pack.push({ v, body }); size += n;
    }
    await flush();
  }
  return {
    /** 달라진 것만 보낸다. 끊기면 다음에 남은 것부터 이어 간다 */
    run(user) { return running ??= work(user).then(() => { error = ''; }, (e) => { error = e.message; }).finally(() => { running = null; left = 0; }); },
    /** 웹에 보낸 것을 모두 지운다 */
    async clear() { await running; const ids = Object.keys(saved.sent); for (let i = 0; i < ids.length; i += 200) await cloud.send('POST', 'mac', { remove: ids.slice(i, i + 200) }); saved.sent = {}; error = ''; save(); },
    status: () => ({ left, error, sent: Object.keys(saved.sent).length }),
  };
};
