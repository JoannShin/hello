// 링크 모음: 글과 표에서 링크를 꺼내고, 끊겨도 이어서 넣는다
const test = require('node:test');
const assert = require('node:assert/strict');
const createLinks = require('../lib/links');
const { decode, readLinks } = require('../lib/shared/links.js');
const A = 'aaaaaaaaaaa', B = 'bbbbbbbbbbb', C = 'ccccccccccc';
test('메모장: 링크와 곁에 적은 메모를 꺼낸다', () => {
  const r = readLinks(`\ufeff참고 광고 모음\n1. https://youtu.be/${A}?t=1m35s 컷 전환이 좋음\n\nyoutube.com/watch?v=${B}\r\n- (https://vimeo.com/123456789).\nhttps://www.instagram.com/p/abc/ 못 넣음\nhttps://www.youtube.com/watch?v=${A}&t=20 색감`);
  assert.deepEqual(r.items.map((x) => [x.videoId, x.memo, x.times]), [[A, '컷 전환이 좋음 · 색감', [95, 20]], [B, '', []], ['123456789', '', []]]);
  assert.deepEqual(r.other, ['https://www.instagram.com/p/abc/']); assert.equal(r.repeated, 1);
});
test('숫자로 시작하는 메모를 잘라 먹지 않는다', () => {
  assert.equal(readLinks(`https://youtu.be/${A} 30초 버전, 2.35:1 화면`).items[0].memo, '30초 버전, 2.35:1 화면');
  assert.equal(readLinks(`3) 3D 그래픽 https://youtu.be/${A}`).items[0].memo, '3D 그래픽');
});
test('표: 따옴표 안의 쉼표와 줄바꿈, 제목 칸, 한국어 엑셀 글자를 읽는다', () => {
  const r = readLinks(`번호,제목,링크,메모\n1,광고 하나,https://youtu.be/${A},"비, 밤\n택시"\n2,둘,https://example.com/x,\n3,셋,"https://www.youtube.com/shorts/${B}",웅장함\n`, '모음.csv');
  assert.deepEqual(r.items.map((x) => x.memo), ['비, 밤 택시', '웅장함']); assert.equal(r.other.length, 1);
  assert.equal(readLinks(`메모;https://youtu.be/${A}\n`, 'a.csv').items[0].memo, '메모'); assert.equal(readLinks(`이름\t주소\n가\thttps://youtu.be/${A}`, 'a.tsv').items[0].memo, '가');
  assert.equal(decode(Uint8Array.from([0xb1, 0xa4, 0xb0, 0xed])), '광고'); assert.equal(decode(new TextEncoder().encode('광고')), '광고'); assert.equal(decode(Uint8Array.from([0xff, 0xfe, 0x11, 0xad])), '광');
});
test('이상한 파일에도 멈추지 않는다', () => {
  assert.equal(readLinks('').items.length, 0); assert.equal(readLinks('"닫히지 않은 따옴표, https://youtu.be/' + A, 'a.csv').items.length, 1);
  const t = Date.now(); readLinks(('가나다 - - - '.repeat(50) + '\n').repeat(5000)); readLinks('- '.repeat(2e5) + `https://youtu.be/${A}`); assert.ok(Date.now() - t < 2000);
});
const item = (videoId) => ({ kind: 'youtube', videoId, link: 'https://www.youtube.com/watch?v=' + videoId, memo: '', times: [] });
function setup(info, wait = 20) {
  let db = { links: null }; const refs = [];
  const make = () => createLinks({ db: () => db, save: () => { db = JSON.parse(JSON.stringify(db)); }, info, wait, has: (l) => refs.includes(l.videoId), put: (x) => { if (!refs.includes(x.videoId)) refs.unshift(x.videoId); } });
  return { refs, make, links: make() };
}
const until = async (ok) => { for (let i = 0; i < 200; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail('끝나지 않음'); };
test('파일 순서대로 넣고, 없는 영상은 따로 알려 준다', async () => {
  const s = setup(async (l) => { if (l.videoId === B) throw Object.assign(new Error(), { status: 422 }); return { title: l.videoId }; });
  s.refs.push(C); const many = Array.from({ length: 9 }, (_, i) => String(i).repeat(11)); s.links.add([A, B, C, ...many].map(item), null);
  await until(() => s.links.status().left === 0);
  assert.deepEqual(s.refs, [A, ...many, C]); const { added, had, failed } = s.links.status(); assert.deepEqual([added, had, failed.length], [10, 1, 1]); s.links.clear(); assert.equal(s.links.status(), null);
});
test('인터넷이 끊기면 기다렸다가 잃지 않고 이어서 한다. 한 영상만 계속 실패하면 포기한다', async () => {
  let on = false; const s = setup(async (l) => { if (!on || l.videoId === B) throw Object.assign(new Error(), { status: 502 }); return {}; }, 15);
  s.links.add([A, B, C].map(item), null); await until(() => s.links.status().waiting); assert.equal(s.links.status().left, 3);
  on = true; await until(() => s.links.status().left === 0); assert.deepEqual(s.refs, [A, C]); assert.equal(s.links.status().failed[0].link, item(B).link);
});
test('체험판은 서버 없이 진짜 서버와 같은 모양으로 답한다', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { FILES } = await import('../cloud/files.js'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-')); // 웹에 올라가는 모습 그대로 모아서 돌려 본다
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    for (const [name, from] of Object.entries(FILES)) fs.copyFileSync(path.join(__dirname, '..', from), path.join(dir, name));
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) for (const [, need] of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/(?:from|import\()\s*'\.\/([^']+)'/g)) assert.ok(FILES[need], `${f}가 쓰는 ${need}도 올려야 한다`);
    const { demoNet } = await import(path.join(dir, 'demo.js')), net = demoNet(), get = () => net('GET', 'boards?web=1');
    let r = await get(); assert.ok(r.shelf.length > 40); assert.equal(r.boards.reduce((n, b) => n + b.items.length, 0), r.shelf.length); assert.equal((await net('GET', 'boards?web=1&rev=' + r.rev)).same, true);
    const { board } = await net('POST', 'boards', { name: ' 새  보드 ' }); assert.equal(board.name, '새 보드');
    assert.equal((await net('POST', `boards/${board.id}/items`, { url: 'https://youtu.be/' + A })).existed, false); assert.equal((await net('POST', `boards/${board.id}/items`, { url: 'https://youtu.be/' + A })).existed, true);
    const d = await net('POST', 'drawer', { scene: { url: 'https://youtu.be/' + A, start: 3, tags: ['비'], memo: '' }, boards: [board.id] }); r = await get(); assert.equal(r.scenes[0].id, d.id);
    await assert.rejects(net('POST', 'drawer', { scene: { url: 'https://example.com', start: 0 } }), /유튜브나 비메오/); await assert.rejects(net('POST', 'posts', {}), /체험판/); await assert.rejects(net('PATCH', 'boards/' + board.id, { name: r.boards[0].name }), /같은 이름/);
    await net('DELETE', 'boards/' + board.id); r = await get(); assert.ok(r.shelf.some((x) => x.videoId === A), '보드를 지워도 영상은 남는다');
    await net('DELETE', 'shelf?kind=youtube&video=' + A); r = await get(); assert.ok(!r.shelf.some((x) => x.videoId === A)); assert.equal(r.scenes.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
