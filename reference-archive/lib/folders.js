// 사용자가 고른 폴더를 지켜보며, 안에 든 영상을 서랍에 올린다.
// 원본은 읽기만 한다. 옮기거나 고치거나 지우지 않고, 앱 안으로 복사하지도 않는다.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const PACKAGE = /\.(app|photoslibrary|fcpbundle|imovielibrary|tvlibrary|theater|bundle|framework)$/i;
const MOST = 20000, DEEP = 15, SETTLE = 3000;

/** 폴더 안의 영상 파일을 찾는다. 숨은 파일, 바로가기, 앱이나 사진 보관함 속은 보지 않는다 */
async function walk(root, exts, avoid) {
  const found = [], stack = [[root, 0]];
  let blocked = 0, cloudOnly = 0;
  while (stack.length && found.length < MOST) {
    const [dir, depth] = stack.pop();
    let list;
    try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { if (dir === root) throw e; blocked++; continue; }
    for (const f of list) {
      if (f.name.startsWith('.')) continue;
      const full = path.join(dir, f.name);
      if (f.isDirectory()) { if (depth < DEEP && !PACKAGE.test(f.name) && full !== avoid) stack.push([full, depth + 1]); continue; }
      if (!f.isFile() || !exts.includes(path.extname(f.name).toLowerCase()) || /[\t\r\n]/.test(full)) continue;
      try {
        const st = await fs.promises.stat(full);
        if (!st.size) continue;
        if (!st.blocks) { cloudOnly++; continue; } // iCloud에만 있는 파일은 저절로 내려받지 않는다
        found.push({ path: full, key: `${st.dev}:${st.ino}`, size: st.size, mtime: Math.round(st.mtimeMs) });
      } catch { blocked++; }
    }
  }
  return { found, blocked, cloudOnly };
}

/**
 * db(): { refs, folders, skipped } 저장된 자료, add(정보): 영상을 서랍에 넣고 분석 줄에 세운다, again(ref): 다시 분석한다
 */
module.exports = function createFolders({ db, add, again, save, exts, avoid, Bad }) {
  avoid = fs.realpathSync(avoid);
  const watchers = new Map(), timers = new Map(), states = new Map(), scanning = new Map();
  const titleOf = (p) => path.parse(p).name.normalize('NFC');
  const placeOf = (folder, p) => [folder.name, ...path.relative(folder.path, path.dirname(p)).split(path.sep)].filter(Boolean).join(' / ').normalize('NFC');

  async function scanOnce(folder) {
    let r;
    try { r = await walk(folder.path, exts, avoid); } catch (e) {
      states.set(folder.id, { problem: e.code === 'EPERM' || e.code === 'EACCES' ? '폴더를 볼 권한이 없어요. 시스템 설정의 개인정보 보호 및 보안에서 허용해 주세요.' : '폴더를 찾지 못했어요. 외장 디스크라면 연결해 주세요.' });
      let lost = false;
      for (const ref of db().refs) if (ref.folder === folder.id && !ref.missing) { ref.missing = true; lost = true; }
      if (lost) save();
      return;
    }
    if (!db().folders.includes(folder)) return; // 훑는 사이 연결을 끊었다
    const { refs, skipped } = db(), byPath = new Map(refs.filter((x) => x.path).map((x) => [x.path, x])), seen = new Set(r.found.map((f) => f.path));
    const byKey = new Map(refs.filter((x) => x.path && x.folder === folder.id && !seen.has(x.path)).map((x) => [x.key, x])), skip = new Set(skipped);
    let changed = false, soon = false;
    for (const f of r.found) {
      if (skip.has(f.path)) continue;
      const old = byPath.get(f.path), moved = !old && byKey.get(f.key), ref = old || moved;
      if (ref) {
        if (moved) { if (ref.title === titleOf(ref.path)) ref.title = titleOf(f.path); ref.path = f.path; ref.source = placeOf(folder, f.path); changed = true; }
        if (ref.missing || ref.folder !== folder.id) { ref.missing = false; ref.folder = folder.id; changed = true; }
        if (ref.size !== f.size || ref.mtime !== f.mtime) {
          if (Date.now() - f.mtime < SETTLE) { soon = true; continue; }
          Object.assign(ref, { key: f.key, size: f.size, mtime: f.mtime }); again(ref); changed = true;
        }
        continue;
      }
      if (Date.now() - f.mtime < SETTLE) { soon = true; continue; } // 아직 복사되고 있을 수 있다
      add({ title: titleOf(f.path), source: placeOf(folder, f.path), folder: folder.id, ...f }); changed = true;
    }
    for (const ref of refs) if (ref.folder === folder.id && !ref.missing && !seen.has(ref.path)) { ref.missing = true; changed = true; }
    states.set(folder.id, { problem: '', cloudOnly: r.cloudOnly, blocked: r.blocked, full: r.found.length >= MOST });
    if (changed) save();
    if (soon) later(folder, SETTLE + 500);
  }
  /** 같은 폴더를 동시에 두 번 훑지 않는다. 훑는 사이 또 바뀌면 끝난 뒤 한 번 더 훑는다 */
  function scan(folder) {
    const now = scanning.get(folder.id);
    if (now) { now.again = true; return now.done; }
    const job = { again: false };
    job.done = scanOnce(folder).catch((e) => console.error('폴더를 훑지 못했어요', e)).then(() => { scanning.delete(folder.id); if (job.again && db().folders.includes(folder)) return scan(folder); });
    scanning.set(folder.id, job);
    return job.done;
  }
  function later(folder, wait = 1500) { clearTimeout(timers.get(folder.id)); const t = setTimeout(() => { if (db().folders.includes(folder)) scan(folder); }, wait); t.unref(); timers.set(folder.id, t); }
  function watch(folder) {
    if (watchers.has(folder.id)) return;
    try {
      const w = fs.watch(folder.path, { recursive: true, persistent: false }, () => later(folder));
      w.on('error', () => { w.close(); watchers.delete(folder.id); });
      watchers.set(folder.id, w);
    } catch { /* 연결이 끊긴 디스크. 10분마다 다시 본다 */ }
  }
  const check = () => { for (const f of db().folders) { if (states.get(f.id)?.problem) { watchers.get(f.id)?.close(); watchers.delete(f.id); } scan(f).then(() => { if (db().folders.includes(f)) watch(f); }); } };
  return {
    start() { check(); setInterval(check, 600e3).unref(); },
    async connect(given) {
      let full;
      try { full = await fs.promises.realpath(given); if (!(await fs.promises.stat(full)).isDirectory()) throw 0; } catch { throw new Bad('폴더를 찾지 못했어요'); }
      const home = await fs.promises.realpath(os.homedir()), inside = (a, b) => a === b || a.startsWith(b.endsWith('/') ? b : b + '/');
      if (inside(home, full) || ['/Volumes', '/System', '/Library', '/Applications', '/private'].includes(full) || inside(full, path.join(home, 'Library'))) throw new Bad('디스크나 홈 폴더 전체는 연결할 수 없어요. 영상이 든 폴더를 골라 주세요.');
      if (inside(full, avoid)) throw new Bad('PICKUT이 자료를 저장하는 폴더예요. 다른 폴더를 골라 주세요.');
      const over = db().folders.find((f) => inside(full, f.path));
      if (over) throw new Bad(over.path === full ? '이미 연결한 폴더예요' : `이미 연결한 '${over.name}' 폴더 안에 있어요`);
      const folder = { id: randomUUID(), path: full, name: (path.basename(full) || full).normalize('NFC') };
      for (const f of db().folders.filter((x) => inside(x.path, full))) this.disconnect(f.id); // 더 큰 폴더가 대신한다
      db().folders.push(folder); save(); watch(folder); await scan(folder);
      return folder;
    },
    /** 연결만 끊는다. 이미 정리된 영상은 서랍에 남고, 원본도 그대로다 */
    disconnect(id) { watchers.get(id)?.close(); watchers.delete(id); clearTimeout(timers.get(id)); states.delete(id); db().folders = db().folders.filter((f) => f.id !== id); save(); },
    list: () => db().folders.map((f) => ({ ...f, count: db().refs.filter((r) => r.folder === f.id && !r.missing).length, scanning: scanning.has(f.id), ...states.get(f.id) })),
    stop() { for (const w of watchers.values()) w.close(); for (const t of timers.values()) clearTimeout(t); },
  };
};
