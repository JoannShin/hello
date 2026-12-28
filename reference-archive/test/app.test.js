// 앱 전체 시험: 임시 폴더에서 앱을 켜고 넣기 → 분석 → 검색 → 고치기 → 지우기를 해 본다
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-test-'));
const PORT = 4799, base = `http://127.0.0.1:${PORT}`;
let child;
async function start() {
  child = spawn('node', [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, ARCHIVE_DATA: path.join(tmp, 'data'), PICKUT_NO_PEEK: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok) => child.stdout.once('data', ok));
}
const stop = () => new Promise((ok) => { child.once('exit', ok); child.kill(); });
const api = async (m, p, b) => { const r = await fetch(base + '/api/' + p, { method: m, body: b && !Buffer.isBuffer(b) ? JSON.stringify(b) : b }); return { status: r.status, ...(await r.json()) }; };
const pics = ['Big Sur Road', 'Catalina Sunset', 'Big Sur Night Succulents', 'Dome', 'Big Sur Waters Edge'].map((n) => `/System/Library/Desktop Pictures/.thumbnails/${n}.heic`);

test.before(async () => {
  execFileSync('clang', ['-fobjc-arc', '-w', ...['Foundation', 'AVFoundation', 'CoreMedia', 'CoreVideo', 'CoreGraphics', 'ImageIO'].flatMap((f) => ['-framework', f]), path.join(__dirname, 'make-video.m'), '-o', path.join(tmp, 'mk')]);
  execFileSync(path.join(tmp, 'mk'), [path.join(tmp, 'v.mp4'), ...pics]);
  await start();
});
test.after(async () => { await stop(); fs.rmSync(tmp, { recursive: true, force: true }); });

let ref;
test('영상 넣기: 장면 5개를 0.1초 안쪽 오차로 나눈다', async () => {
  ({ ref } = await api('POST', 'upload?name=' + encodeURIComponent('시험 영상.mp4'), fs.readFileSync(path.join(tmp, 'v.mp4'))));
  for (let i = 0; i < 300 && ref.status !== 'ready'; i++) {
    await new Promise((r) => setTimeout(r, 300));
    ref = (await api('GET', 'library')).refs.find((r) => r.id === ref.id);
    assert.notEqual(ref.status, 'error', ref.error);
  }
  assert.equal(ref.title, '시험 영상');
  assert.equal(ref.scenes.length, 5);
  ref.scenes.forEach((s, i) => assert.ok(Math.abs(s.start - i * 2) < 0.1, `${s.start}`));
  assert.ok(ref.scenes[0].tags.includes('도로'));
  assert.equal((await fetch(`${base}/thumbs/${ref.scenes[0].thumb}`)).status, 200);
});
test('AI가 붙인 키워드로 찾힌다', async () => {
  const r = await api('GET', 'search?q=' + encodeURIComponent('길'));
  assert.ok(r.results.some((x) => x.sceneId === ref.scenes[0].id));
});
test('중간부터 재생할 수 있게 일부만 보낸다', async () => {
  const r = await fetch(`${base}/media/${ref.file}`, { headers: { Range: 'bytes=100-199' } });
  assert.equal(r.status, 206); assert.equal((await r.arrayBuffer()).byteLength, 100);
});
test('고친 장면은 다시 분석해도 남고, 앱을 껐다 켜도 남는다', async () => {
  await api('PATCH', 'scenes/' + ref.scenes[2].id, { tags: ['네온 식물'], confirmed: true });
  await api('POST', `refs/${ref.id}/analyze`);
  let now;
  for (let i = 0; i < 100; i++) { await new Promise((r) => setTimeout(r, 300)); now = (await api('GET', 'library')).refs.find((r) => r.id === ref.id); if (now.status !== 'analyzing') break; }
  assert.equal(now.scenes.length, 5);
  await stop(); await start();
  now = (await api('GET', 'library')).refs.find((r) => r.id === ref.id);
  assert.deepEqual(now.scenes[2].tags, ['네온 식물']);
});
test('링크 영상에 캡처를 넣으면 그 시간의 장면이 된다', async () => {
  const yt = (await api('GET', 'library')).refs.find((r) => r.kind === 'youtube');
  const r = await api('POST', `refs/${yt.id}/captures?t=16&name=00-16.heic`, fs.readFileSync(pics[1]));
  assert.equal(r.scene.start, 16); assert.equal(r.scene.confirmed, false); assert.ok(r.scene.tags.length);
});
test('재생하며 읽은 컷이 장면이 되고, 적어 둔 장면은 남는다', async () => {
  const vm = (await api('GET', 'library')).refs.filter((r) => r.kind === 'youtube').at(-1);
  const jpg = pics.map((p, i) => { const out = path.join(tmp, `${i}.jpg`); execFileSync('sips', ['-s', 'format', 'jpeg', '-Z', '960', p, '--out', out], { stdio: 'ignore' }); return fs.readFileSync(out).toString('base64'); });
  const scenes = jpg.map((image, i) => ({ start: 100 + i * 2, end: 102 + i * 2, image }));
  const done = async () => { for (let i = 0; i < 100; i++) { await new Promise((r) => setTimeout(r, 200)); const r = (await api('GET', 'library')).refs.find((x) => x.id === vm.id); if (r.status !== 'analyzing') return r; } };
  await api('POST', `refs/${vm.id}/scan`, { duration: 110, scenes });
  let r = await done();
  assert.equal(r.status, 'ready'); assert.equal(r.scenes.length, vm.scenes.length + scenes.length);
  await api('POST', `refs/${vm.id}/scan`, { duration: 110, scenes });
  r = await done();
  assert.equal(r.scenes.length, vm.scenes.length + scenes.length, '다시 해도 겹치지 않는다');
  await api('POST', `refs/${vm.id}/scan`, { duration: 110, scenes: [{ start: 0, end: 100, image: jpg[0] }] });
  r = await done();
  assert.equal(r.scenes.length, vm.scenes.length);
  assert.deepEqual(r.scenes.map((s) => s.tags), vm.scenes.map((s) => s.tags)); assert.ok(r.scenes[0].thumb);
  assert.equal((await api('POST', `refs/${vm.id}/scan`, { scenes: [{ start: 0, end: 1, image: 'xx' }] })).status, 400);
});
test('보드에 담고, 보드를 지워도 영상은 남는다', async () => {
  const { board } = await api('POST', 'boards', { name: '제품 등장' });
  assert.equal((await api('PATCH', 'refs/' + ref.id, { boards: [board.id, 'none'] })).ref.boards.length, 1);
  await api('DELETE', 'boards/' + board.id);
  const lib = await api('GET', 'library');
  assert.equal(lib.boards.length, 0);
  assert.deepEqual(lib.refs.find((r) => r.id === ref.id).boards, []);
});
test('보드 이름을 바꾸고 영상을 여러 개 넣고 뺀다', async () => {
  const { board } = await api('POST', 'boards', { name: '가' }); await api('POST', 'boards', { name: '나' });
  assert.equal((await api('PATCH', 'boards/' + board.id, { name: '나' })).status, 400); assert.equal((await api('PATCH', 'boards/' + board.id, { name: ' ' })).status, 400);
  assert.equal((await api('PATCH', 'boards/' + board.id, { name: '다' })).board.name, '다');
  const on = async () => (await api('GET', 'library')).refs.filter((r) => r.boards.includes(board.id)).map((r) => r.id);
  await api('PATCH', `boards/${board.id}/items`, { add: [ref.id, ref.id, 'none'] }); assert.deepEqual(await on(), [ref.id]);
  await api('PATCH', `boards/${board.id}/items`, { remove: [ref.id] }); assert.deepEqual(await on(), []);
  for (const b of (await api('GET', 'library')).boards) await api('DELETE', 'boards/' + b.id);
});
test('연결한 폴더의 영상을 원본 그대로 두고 정리한다', async () => {
  const dir = path.join(tmp, '레퍼런스'), sub = path.join(dir, '자동차'); fs.mkdirSync(path.join(dir, 'x.photoslibrary'), { recursive: true }); fs.mkdirSync(sub);
  const old = new Date(Date.now() - 60e3), src = path.join(tmp, 'v.mp4'), put = (p) => { fs.copyFileSync(src, p); fs.utimesSync(p, old, old); };
  put(path.join(sub, '광고 하나.mp4')); put(path.join(dir, 'x.photoslibrary', '숨김.mp4')); put(path.join(dir, '.가림.mp4')); fs.writeFileSync(path.join(dir, '메모.txt'), 'x');
  const shot = () => fs.readdirSync(dir, { recursive: true }).sort().map((f) => { const s = fs.statSync(path.join(dir, f)); return s.isFile() ? `${f} ${s.size} ${s.mtimeMs} ${s.ino}` : f; });
  const before = shot(), media = fs.readdirSync(path.join(tmp, 'data', 'media')).length;
  const mine = async () => (await api('GET', 'library')).refs.filter((r) => r.path);
  const until = async (ok) => { for (let i = 0; i < 80; i++) { const l = await mine(); if (ok(l)) return l; await new Promise((r) => setTimeout(r, 250)); } assert.fail('기다려도 바뀌지 않음: ' + JSON.stringify((await mine()).map((r) => [r.title, r.status, r.missing]))); };
  for (const bad of [os.homedir(), '/', path.join(tmp, 'data'), path.join(tmp, '없음')]) assert.equal((await api('POST', 'folders', { path: bad })).status, 400, bad);
  const { folder } = await api('POST', 'folders', { path: dir }); assert.equal((await api('POST', 'folders', { path: sub })).status, 400);
  let [one, ...rest] = await until((l) => l[0]?.status === 'ready'); assert.equal(rest.length, 0);
  assert.equal(one.title, '광고 하나'); assert.equal(one.source, '레퍼런스 / 자동차'); assert.equal(one.scenes.length, 5);
  assert.ok((await api('GET', 'search?q=' + encodeURIComponent('도로'))).results.some((x) => x.refId === one.id), '키워드로 찾힌다');
  assert.deepEqual(shot(), before, '원본은 그대로'); assert.equal(fs.readdirSync(path.join(tmp, 'data', 'media')).length, media, '복사하지 않는다');
  assert.equal((await fetch(`${base}/local/${one.id}`, { headers: { Range: 'bytes=0-9' } })).status, 206); assert.equal((await fetch(`${base}/local/${ref.id}`)).status, 404);
  assert.equal((await api('PATCH', 'folders/' + folder.id, { web: true })).status, 400, '웹과 맞추기를 켜야 보낼 수 있다'); assert.equal((await fetch(base + '/lexicon.js')).status, 200);
  // 옮기면 따라가고, 새로 넣으면 저절로 올라온다
  await api('PATCH', 'scenes/' + one.scenes[0].id, { memo: '내 메모', confirmed: true });
  fs.renameSync(path.join(sub, '광고 하나.mp4'), path.join(dir, '이름 바꿈.mp4')); put(path.join(sub, '둘째.mp4'));
  let list = await until((l) => l.length === 2 && l.every((r) => r.status === 'ready') && l.some((r) => r.title === '이름 바꿈'));
  const moved = list.find((r) => r.id === one.id); assert.equal(moved.title, '이름 바꿈'); assert.equal(moved.scenes[0].memo, '내 메모');
  // 서랍에서 지워도 원본은 남고, 껐다 켜도 다시 올라오지 않는다. 파일이 사라지면 기록은 남긴다
  const second = list.find((r) => r.id !== one.id); await api('DELETE', 'refs/' + second.id); assert.ok(fs.existsSync(path.join(sub, '둘째.mp4')));
  await stop(); fs.renameSync(path.join(dir, '이름 바꿈.mp4'), path.join(tmp, '밖.mp4')); await start();
  list = await until((l) => l.length === 1 && l[0].missing); assert.equal(list[0].scenes.length, 5);
  fs.renameSync(path.join(tmp, '밖.mp4'), path.join(dir, '이름 바꿈.mp4')); await until((l) => l.length === 1 && !l[0].missing && l[0].status === 'ready');
  await api('DELETE', 'folders/' + folder.id); assert.equal((await api('GET', 'folders')).folders.length, 0); assert.equal((await mine()).length, 1, '연결을 끊어도 정리한 것은 남는다'); assert.ok(fs.existsSync(path.join(dir, '이름 바꿈.mp4')));
  await api('DELETE', 'refs/' + one.id);
});
test('링크 모음: 이미 있는 영상은 겹치지 않고, 새 보드에 모은다', async () => {
  const yt = (await api('GET', 'library')).refs.find((r) => r.kind === 'youtube'), n = (await api('GET', 'library')).refs.length;
  const { board } = await api('POST', 'links', { newBoard: '모은 링크', items: [{ kind: 'youtube', videoId: yt.videoId, memo: '메모', times: [77] }] });
  let job; for (let i = 0; i < 50; i++) { job = (await api('GET', 'links')).job; if (!job.left) break; await new Promise((r) => setTimeout(r, 50)); }
  assert.deepEqual([job.had, job.added, job.failed.length], [1, 0, 0]);
  const lib = await api('GET', 'library'), now = lib.refs.find((r) => r.id === yt.id); assert.equal(lib.refs.length, n); assert.ok(now.boards.includes(board.id)); assert.ok(now.scenes.some((s) => s.start === 77)); if (yt.why) assert.equal(now.why, yt.why);
  await api('DELETE', 'links'); assert.equal((await api('GET', 'links')).job, null); await api('DELETE', 'boards/' + board.id); await api('DELETE', 'scenes/' + now.scenes.find((s) => s.start === 77).id);
  for (const bad of [{}, { items: [] }, { items: [{ kind: 'x', videoId: '../' }] }, { items: [{ kind: 'youtube', videoId: yt.videoId }], board: 'none' }]) assert.ok((await api('POST', 'links', bad)).status >= 400);
  for (const f of ['links.js', 'link.js', 'tour.js']) assert.equal((await fetch(`${base}/${f}`)).status, 200);
});
test('잘못된 입력은 쉬운 말로 거절한다', async () => {
  assert.equal((await api('POST', 'refs', { link: 'https://example.com/a' })).status, 400);
  assert.equal((await api('POST', 'upload?name=a.exe', Buffer.from('x'))).status, 400);
  assert.equal((await api('PATCH', 'scenes/none', {})).status, 404);
  const bad = await api('POST', 'upload?name=broken.mp4', Buffer.from('not a video'));
  let r;
  for (let i = 0; i < 50; i++) { await new Promise((x) => setTimeout(x, 200)); r = (await api('GET', 'library')).refs.find((x) => x.id === bad.ref.id); if (r.status !== 'analyzing') break; }
  assert.equal(r.status, 'error'); assert.match(r.error, /[가-힣]/);
});
test('다른 웹사이트에서 온 요청과 폴더 밖 파일은 막는다', async () => {
  assert.equal((await fetch(base + '/api/library', { headers: { Origin: 'https://evil.example' } })).status, 403);
  const code = await new Promise((ok) => http.get({ host: '127.0.0.1', port: PORT, path: '/media/..%2f..%2flibrary.json' }, (r) => { r.resume(); ok(r.statusCode); }));
  assert.equal(code, 404);
  const host = await new Promise((ok) => http.get({ host: '127.0.0.1', port: PORT, path: '/', headers: { Host: 'evil.example' } }, (r) => { r.resume(); ok(r.statusCode); }));
  assert.equal(host, 403);
});
test('영상을 지우면 복사본과 대표 사진도 지워진다', async () => {
  const cur = (await api('GET', 'library')).refs.find((r) => r.id === ref.id);
  await api('DELETE', 'refs/' + ref.id);
  assert.ok(!fs.existsSync(path.join(tmp, 'data', 'media', cur.file)));
  for (const s of cur.scenes) assert.ok(!fs.existsSync(path.join(tmp, 'data', 'thumbs', s.thumb)));
});
