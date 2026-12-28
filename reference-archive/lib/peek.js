// 링크 영상 훑어보기: 유튜브·비메오가 공개한 표지와 중간 장면 사진 몇 장을 이 Mac의 AI가 보고 키워드를 붙인다.
// 영상은 내려받지 않고, 사진은 읽은 뒤 바로 지운다. 중간 사진 세 장은 영상의 4분의 1, 2, 3쯤이라, 길이를 알면 대략 몇 초인지도 알려 줄 수 있다.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

/** 사진 주소. 큰 사진이 없는 오래된 영상은 작은 사진을 쓴다 */
const picturesOf = (r) => (r.kind === 'youtube'
  ? [['maxresdefault', 'hqdefault'], ['maxres1', 'hq1'], ['maxres2', 'hq2'], ['maxres3', 'hq3']].map((l) => l.map((n) => `https://i.ytimg.com/vi/${r.videoId}/${n}.jpg`))
  : /^https:\/\/i\.vimeocdn\.com\//.test(r.poster || '') ? [[r.poster]] : []);
async function download(urls) {
  for (const u of urls) {
    const x = await fetch(u, { signal: AbortSignal.timeout(10000), redirect: 'error' });
    if (x.status >= 500 || x.status === 429) throw new Error('사진 서버가 바빠요 ' + x.status);
    if (!x.ok) continue;
    const data = Buffer.from(await x.arrayBuffer());
    if (data.length < 5e6 && data[0] === 0xff && data[1] === 0xd8) return data;
  }
  return null;
}
/** read(파일): 사진 한 장을 분석해 { tags, mood, text, labels }를 준다 */
module.exports = function createPeek(dir, { refs, read, save }) {
  let running = null, again = false;
  const waiting = () => refs().filter((r) => r.kind !== 'file' && !r.peek?.parts);
  async function one(ref) {
    const shots = [];
    const images = await Promise.all(picturesOf(ref).map(download));
    for (const [i, image] of images.entries()) {
      if (!image) continue;
      const file = path.join(dir, `peek-${randomUUID()}.jpg`);
      try { fs.writeFileSync(file, image); shots.push({ ...await read(file, ref), part: i ? i / 4 : null }); } finally { fs.rmSync(file, { force: true }); }
    }
    const all = (k) => [...new Set(shots.flatMap((s) => s[k]))];
    ref.peek = { tags: all('tags').slice(0, 40), moods: all('mood'), text: all('text').slice(0, 20), labels: all('labels'), shots: shots.length, parts: shots.map((s) => [s.part, [...new Set([...s.tags, ...s.mood])]]) };
  }
  async function work() {
    let done = 0;
    try { for (let r; (r = waiting()[0]);) { await one(r); if (++done % 10 === 0) save(); } } catch (e) { console.error('훑어보기를 멈췄어요. 다음에 이어서 해요:', e.message); } // 인터넷이 끊긴 경우
    if (done) save();
  }
  return {
    /** 아직 훑지 않은 영상을 뒤에서 하나씩 훑는다 */
    start() { if (running) { again = true; return; } running = work().finally(() => { running = null; if (again) { again = false; this.start(); } }); },
    left: () => (running ? waiting().length : 0),
  };
};
