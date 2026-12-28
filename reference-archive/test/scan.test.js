const test = require('node:test');
const assert = require('node:assert/strict');
const flat = (r, g, b) => { const p = new Uint8Array(32 * 18 * 4); for (let i = 0; i < p.length; i += 4) { p[i] = r; p[i + 1] = g; p[i + 2] = b; } return p; };
async function cut(plan, end) {
  const { Cutter, signature } = await import('../public/scan.js');
  const c = new Cutter();
  for (let i = 0; i < end * 10; i++) { const t = i / 10; const color = plan.findLast((p) => t >= p[0])[1]; c.add({ t, sig: signature(flat(...color)), image: t }); }
  return c.finish(end);
}
test('재생 화면이 확 바뀌는 곳에서 컷을 나누고 가운데 사진을 고른다', async () => {
  const s = await cut([[0, [250, 0, 0]], [2.3, [0, 0, 250]], [5, [0, 250, 0]]], 8);
  assert.deepEqual(s.map((x) => [x.start, x.end]), [[0, 2.3], [2.3, 5], [5, 8]]);
  for (const x of s) assert.ok(Math.abs(x.image - (x.start + x.end) / 2) < 0.6, JSON.stringify(x));
});
test('바뀌지 않는 긴 화면은 한 컷이고 사진을 몇 장만 들고 있다', async () => {
  const s = await cut([[0, [90, 90, 90]]], 120);
  assert.equal(s.length, 1); assert.ok(Math.abs(s[0].image - 60) < 12);
});
test('유튜브가 띄운 제목과 채널 이름은 카피에서 뺀다', () => {
  const { withoutPlayer } = require('../lib/overlay');
  assert.deepEqual(withoutPlayer(['The Empowered, TuCSON I Performance 편', '변사도차 0yands ksd', 'Inspired by', 'More videos', '• Youlube'], 'The Empowered, TUCSON | Performance 편'), ['Inspired by']);
  assert.deepEqual(withoutPlayer(['TUCSON', '세상에 맞설 힘의 시작'], 'The Empowered, TUCSON | Performance 편'), ['TUCSON', '세상에 맞설 힘의 시작']);
});
