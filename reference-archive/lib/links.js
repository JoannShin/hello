// 링크 모음 넣기: 링크를 줄 세워 두고, 제목과 채널을 몇 개씩 받아 오며 서랍에 넣는다.
// 줄은 library.json에 저장하므로 앱을 껐다 켜도 이어진다. 인터넷이 끊기면 기다렸다가 다시 한다.
const AT_ONCE = 4, LAST = 30; // 한 영상을 다시 해 보는 횟수의 끝

/** info(링크): 제목을 받는다. 없는 영상이면 status 422를 던진다. has(링크): 서랍에 있나. put(링크, 제목 정보, 새로 넣나) */
module.exports = function createLinks({ db, save, info, has, put, done = () => {}, wait = 60e3 }) {
  let running = null, timer = null, waiting = false;
  const job = () => db().links;
  async function work() {
    let any = false; waiting = false;
    while (job()?.left.length) {
      const j = job(), pack = j.left.slice(-AT_ONCE); // 파일의 첫 줄이 서랍의 맨 앞에 오게 뒤쪽부터 넣는다
      const got = await Promise.all(pack.map(async (x) => { if (has(x)) return { old: true }; try { return { info: await info(x) }; } catch (e) { return { gone: e.status === 422 }; } }));
      if (job() !== j) return; // 그사이 그만뒀다
      const failed = got.filter((g) => !g.old && !g.info && !g.gone).length, offline = failed === pack.length;
      const again = [];
      for (let i = pack.length - 1; i >= 0; i--) {
        const x = pack[i], g = got[i];
        if (g.old || g.info) { put(x, g.info || {}); j[g.old ? 'had' : 'added']++; any = true; } else if (g.gone || (x.tries = (x.tries || 0) + (offline ? 1 : 10)) >= LAST) j.failed.push({ link: x.link, memo: x.memo }); else again.unshift(x);
      }
      j.left = offline ? [...j.left.slice(0, -pack.length), ...again] : [...again, ...j.left.slice(0, -pack.length)];
      save();
      if (offline) { waiting = true; clearTimeout(timer); timer = setTimeout(start, wait); timer.unref?.(); break; }
    }
    if (any) done();
  }
  function start() { running ??= work().catch((e) => console.error('링크 넣기를 멈췄어요:', e)).finally(() => { running = null; if (!waiting && job()?.left.length) start(); }); return running; }
  return {
    start,
    add(items, board) {
      const j = job()?.left.length ? job() : (db().links = { left: [], total: 0, added: 0, had: 0, failed: [] });
      j.left.unshift(...items.map((x) => ({ ...x, board }))); j.total += items.length; save(); start();
    },
    /** 다 넣은 뒤 결과를 확인하면 지운다. 넣는 중에 부르면 남은 것을 그만둔다 */
    clear() { db().links = null; waiting = false; save(); },
    status: () => { const j = job(); return j ? { total: j.total, left: j.left.length, added: j.added, had: j.had, failed: j.failed, waiting } : null; },
  };
};
