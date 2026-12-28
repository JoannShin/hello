// 검색 정답 채점: 처음 들어 있는 자료로 정해 둔 검색어 10개를 확인한다
const test = require('node:test');
const assert = require('node:assert');
const { search } = require('../lib/shared/search.js');
const { describe } = require('../lib/shared/lexicon.js');
let n = 0;
const refs = require('../lib/seed').map((r, i) => ({ ...r, id: 'r' + i, why: '', scenes: r.scenes.map((s) => ({ ...s, id: 's' + ++n, text: [], labels: [] })) }));
const at = (x) => `${refs.find((r) => r.id === x.refId).videoId}@${x.start}`;
const A = 'TvIBzS0KHGY', B = 'rFexfb3aZqE', T = 'Tsbx2QJn6m8', S = 'YVHoHgc5bu8';
const cases = [
  ['해먹', [`${A}@5`]],
  ['sf, 자동차', [`${T}@8`, `${T}@16`]],
  ['개', [`${S}@1`, `${S}@16`, `${S}@22`]],
  ['동물', [`${S}@1`, `${S}@16`, `${S}@22`]],
  ['스마트폰', [`${A}@1`]],
  ['해먹에서 쉬는', [`${A}@5`]],
  ['청소기 강아지', [`${S}@1`, `${S}@16`, `${S}@22`]],
  ['차', [`${T}@16`]],
  ['웃긴 장면', [`${B}@10`]],
  ['모래먼지', [`${T}@8`]],
];
for (const [q, want] of cases) test('검색: ' + q, () => assert.deepEqual(search(q, refs).results.map(at).sort(), [...want].sort()));
test('없는 키워드는 따로 알려 준다', () => { const r = search('해먹, 우주선', refs); assert.deepEqual(r.missing, ['우주선']); assert.equal(r.results.length, 1); });
test('빈 검색', () => assert.deepEqual(search(' , ', refs), { keywords: [], missing: [], wide: {}, results: [] }));
test('AI 결과를 한국어 키워드로', () => {
  const d = describe({ labels: { dog: 0.9, animal: 0.95, vacuum: 0.8 }, people: 0, face: 0, lum: 0.5, sat: 0.2, warm: 0 });
  assert.deepEqual(d.tags, ['강아지', '청소기']);
});
test('화면 속 카피로 찾기: 글자만 보고, 키워드는 보지 않는다', () => {
  const r = [{ ...refs[0], scenes: refs[0].scenes.map((s, i) => ({ ...s, text: i ? ['단 하루만 50% 할인'] : [] })) }];
  assert.deepEqual(search('할인', r, 'copy').results.map((x) => x.sceneId), [r[0].scenes[1].id]);
  assert.equal(search('해먹', r, 'copy').results.length, 0);
});

test('AI가 훑어본 키워드로 링크 영상이 찾힌다', () => {
  const { search } = require('../lib/shared/search.js'), scene = { id: 's', start: 3, tags: ['바다'], mood: '', memo: '', text: [], labels: [] };
  const link = { id: 'link', title: 'Q5', source: 'Audi', why: '', scenes: [], peek: { tags: ['자동차', '노을', '바다'], moods: ['차분함'], text: ['Vorsprung'], labels: ['car'] } };
  const refs = [link, { id: 'cut', title: '', source: '', why: '', scenes: [scene] }, { id: 'none', title: '', source: '', why: '', scenes: [], peek: { tags: ['꽃'], moods: [], text: [], labels: [] } }];
  const ids = (q, m) => search(q, refs, m).results.map((r) => r.refId);
  assert.deepEqual(ids('노을'), ['link']); assert.deepEqual(ids('차분함'), ['link']); assert.deepEqual(ids('audi 노을'), ['link'], '제목이나 채널과 섞어 찾아도 된다');
  assert.deepEqual(ids('바다'), ['cut', 'link'], '시간까지 아는 장면이 위로 온다'); assert.equal(search('노을', refs).results[0].sceneId, null);
  assert.deepEqual(ids('vorsprung', 'copy'), ['link']); assert.deepEqual(ids('노을', 'copy'), []);
});
test('훑어보기: 큰 사진이 없으면 작은 사진을 보고, 인터넷이 끊기면 다음에 이어 간다', async () => {
  const createPeek = require('../lib/peek.js'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'peek-')), real = globalThis.fetch, asked = [];
  const refs = [{ kind: 'youtube', videoId: 'aaaaaaaaaaa' }, { kind: 'file' }, { kind: 'youtube', videoId: 'bbbbbbbbbbb' }]; let down = false;
  globalThis.fetch = async (u) => { asked.push(u); if (down) throw new Error('끊김'); return u.includes('maxres') ? new Response('', { status: 404 }) : new Response(Buffer.from([0xff, 0xd8, 1])); };
  try {
    const p = createPeek(dir, { refs: () => refs, save: () => { if (refs[0].peek) down = true; }, read: async (f) => { assert.ok(fs.existsSync(f)); return { tags: ['비'], mood: ['어두움'], text: [], labels: [] }; } });
    const wait = async () => { while (p.left()) await new Promise((r) => setTimeout(r, 5)); await new Promise((r) => setTimeout(r, 5)); };
    down = false; refs.length = 2; p.start(); await wait(); assert.deepEqual(refs[0].peek, { tags: ['비'], moods: ['어두움'], text: [], labels: [], shots: 4, parts: [[null, ['비', '어두움']], [0.25, ['비', '어두움']], [0.5, ['비', '어두움']], [0.75, ['비', '어두움']]] }); assert.ok(!refs[1].peek);
    refs.push({ kind: 'youtube', videoId: 'bbbbbbbbbbb' }); p.start(); await wait(); assert.ok(!refs[2].peek); down = false; p.start(); await wait(); assert.equal(refs[2].peek.shots, 4);
    assert.ok(asked.every((u) => u.startsWith('https://i.ytimg.com/vi/'))); assert.deepEqual(fs.readdirSync(dir), [], '사진을 남기지 않는다');
  } finally { globalThis.fetch = real; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('유사어와 카테고리로 찾고, 나오는 때를 알려 준다', () => {
  const { search, spots } = require('../lib/shared/search.js'), { categoryOf, grouped, CATEGORIES } = require('../lib/shared/lexicon.js');
  const ref = (id, tags) => ({ id, title: '', source: '', why: '', scenes: [{ id: id + 's', start: 12, tags, mood: '차분함', memo: '', text: [], labels: [] }] });
  const refs = [ref('a', ['블렌더']), ref('b', ['아이']), ref('c', ['탑샷']), ref('d', ['여성', '연인']), ref('e', ['카메라']), ref('f', ['고속 카메라']), ref('g', ['영화같은'])];
  const ids = (q) => search(q, refs).results.map((r) => r.refId);
  for (const [q, id] of [['믹서기', 'a'], ['가전제품', 'a'], ['탑뷰', 'c'], ['버드 아이 뷰', 'c'], ['커플', 'd'], ['애인', 'd'], ['여자', 'd'], ['슬로우 모션', 'f'], ['고속 카메라', 'f'], ['시네마틱', 'g'], ['영화 같은', 'g']]) assert.deepEqual(ids(q), [id], q);
  assert.equal(ids('잔잔한').length, 7, '분위기도 비슷한 말로 찾는다');
  const r = search('여자아이', refs); assert.deepEqual(r.results.map((x) => x.refId), ['b']); assert.deepEqual(r.wide, { 여자아이: '아이' }); assert.deepEqual(r.missing, []);
  assert.deepEqual(search('노인', refs).missing, ['노인'], '없는 것은 없다고 한다');
  assert.deepEqual(['냉장고', '여자아이', '가족', '뱀', '원테이크', '사막', '웅장한', '내가 적은 말'].map(categoryOf), ['사물', '인물', '인물 그룹', '생물', '카메라', '배경', '그 밖', '그 밖']);
  assert.deepEqual(grouped(['뱀', '소파', '의자']), [['사물', ['소파', '의자']], ['생물', ['뱀']]]); assert.equal(CATEGORIES.length, 7);
  const m = [{ at: 3, tags: ['노을'] }, { at: 9, tags: ['바다', '노을'] }, { at: 20, tags: ['도시'] }], at = (q) => spots(q, m).map((s) => [s.moment.at, s.words]);
  assert.deepEqual(at('석양'), [[3, ['노을']], [9, ['노을']]]); assert.deepEqual(at('노을 바다'), [[9, ['노을', '바다']]]); assert.deepEqual(at('숲'), []);
});
test('사람 수, 소리, 촬영 방식으로 키워드를 붙인다', () => {
  const { describe } = require('../lib/shared/lexicon.js'), t = (x) => describe({ labels: {}, people: 0, face: 0, ...x }).tags;
  assert.deepEqual(t({ sounds: { speech: 0.9 } }), ['나레이션']); assert.ok(t({ people: 2, sounds: { speech: 0.9 } }).includes('대사')); assert.ok(!t({ sounds: { speech: 0.3 } }).length);
  assert.ok(t({ people: 2 }).includes('두 사람')); assert.ok(t({ people: 9 }).includes('군중')); assert.deepEqual(t({ shot: ['원테이크'] }), ['원테이크']); assert.ok(t({ labels: { snake: 0.8, blender: 0.7 } }).includes('뱀'));
});
test('켠 영상의 정보만 보내고, 바뀐 것만 다시 보낸다', async () => {
  const createShare = require('../lib/share.js'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'share-'));
  const web = new Map(); let calls = 0, cut = 0, list = Array.from({ length: 20 }, (_, i) => ({ id: 'v' + i, title: '영상 ' + i, duration: 9, scenes: [[0, ['산']]], boards: [], thumb: 'x.jpg' }));
  const cloud = { site: 's', send: async (m, p, b) => { if (++calls === cut) throw new Error('끊김'); for (const id of b.remove || []) web.delete(id); for (const v of b.add || []) web.set(v.id, v); } };
  const open = () => createShare(dir, { cloud, list: () => list, photo: async () => 'QUJD' }); let s = open();
  cut = 2; await s.run('me'); assert.equal(s.status().error, '끊김'); assert.equal(web.size, 8); cut = 0; await s.run('me'); assert.equal(web.size, 20); assert.equal(web.get('v3').photo, 'QUJD'); assert.ok(!('thumb' in web.get('v3')));
  s = open(); calls = 0; await s.run('me'); assert.equal(calls, 0, '껐다 켜도 다시 보내지 않는다');
  list[4].title = '바꿈'; list = list.slice(1); await s.run('me'); assert.equal(calls, 2); assert.equal(web.get('v4').title, '바꿈'); assert.ok(!web.has('v0'));
  await s.clear(); assert.equal(web.size, 0); fs.rmSync(dir, { recursive: true });
});
