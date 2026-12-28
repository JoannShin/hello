// 체험판: 로그인 없이, 이 브라우저 안에서만 움직이는 연습용 서랍. 서버에 아무것도 보내지 않고, 새로 고치면 처음으로 돌아간다.
import { linkOf, parseLink } from './link.js';
import { VIDEOS } from './demo-data.js';
import { el } from './ui.js';

const id = () => crypto.randomUUID(), fail = (m) => { throw new Error(m); };
const same = (a, b) => a.kind === b.kind && a.videoId === b.videoId;
/** 진짜 서버와 같은 주소에 같은 모양으로 답한다 */
export function demoNet() {
  let rev = 1;
  const shelf = VIDEOS.map(([v, title, source, length, , parts]) => ({ ...linkOf('youtube', v), title, source, poster: null, ai: { tags: [], text: '', length, parts } }));
  const boards = [...new Set(VIDEOS.map((v) => v[4]))].map((name) => ({ id: id(), name, items: shelf.filter((x, i) => VIDEOS[i][4] === name) }));
  let scenes = [];
  const board = (key) => boards.find((b) => b.id === key) || fail('보드를 찾지 못했어요');
  const nameOf = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 40) || fail('보드 이름을 적어 주세요');
  const videoOf = (url) => { const l = parseLink(String(url).trim()) || fail('유튜브나 비메오의 영상 링크만 넣을 수 있어요.'); return shelf.find((x) => same(x, l)) || { ...l, title: '내가 넣은 영상', source: '체험판에서는 제목을 가져오지 않아요', poster: null, ai: null }; };
  const put = (b, x) => { if (!b.items.some((i) => same(i, x))) b.items.unshift(x); }, shelve = (x) => { if (!shelf.includes(x)) shelf.unshift(x); };
  const routes = {
    'GET me': () => ({ id: 'demo', email: '', name: '체험', admin: false, blocked: [] }),
    'GET boards': (k, s, b, q) => (q.get('rev') === String(rev) ? { rev, same: true } : { rev, shelf: [...shelf], boards: boards.map((x) => ({ ...x, items: [...x.items] })), scenes: [...scenes], mac: [] }),
    'POST boards': (k, s, b) => { const name = nameOf(b.name), old = boards.find((x) => x.name === name); if (old) return { board: old }; const made = { id: id(), name, items: [] }; boards.push(made); return { board: made }; },
    'PATCH boards/': (k, s, b) => { const name = nameOf(b.name); if (boards.some((x) => x.id !== k && x.name === name)) fail('같은 이름의 보드가 이미 있어요'); board(k).name = name; return {}; },
    'DELETE boards/': (k) => { boards.splice(boards.indexOf(board(k)), 1); return {}; },
    'PATCH boards/items': (k, s, b) => { const at = board(k); at.items = at.items.filter((i) => !b.remove.some((r) => same(r, i))); for (const a of b.add) { const x = shelf.find((v) => same(v, a)); if (x) put(at, x); } return {}; },
    'POST boards/items': (k, s, b) => { const x = videoOf(b.url), existed = board(k).items.some((i) => same(i, x)); shelve(x); put(board(k), x); return { existed }; },
    'DELETE boards/items': (k, s, b, q) => { const at = board(k); at.items = at.items.filter((i) => i.videoId !== q.get('video')); return {}; },
    'DELETE shelf': (k, s, b, q) => { const gone = (x) => x.videoId === q.get('video'); shelf.splice(shelf.findIndex(gone), 1); for (const x of boards) x.items = x.items.filter((i) => !gone(i)); scenes = scenes.filter((d) => !gone(d.scene)); return {}; },
    'POST drawer': (k, s, b) => { const x = videoOf(b.scene.url), { start, tags, memo } = b.scene, old = scenes.find((d) => same(d.scene, x) && Math.abs(d.scene.start - start) < 0.5); shelve(x); for (const n of b.boards || []) put(board(n), x); if (old) return { id: old.id, existed: true }; const made = { id: id(), origin: '', scene: { ...x, start, tags, memo, mood: '' } }; scenes.unshift(made); return { id: made.id, existed: false }; },
    'DELETE drawer/': (k) => { scenes = scenes.filter((d) => d.id !== k); return {}; },
  };
  return async (method, path, body) => {
    const [p, q] = path.split('?'), [kind, key, sub] = p.split('/');
    const run = routes[`${method} ${kind}${sub ? '/' + sub : key ? '/' : ''}`] || fail('체험판에서는 쓸 수 없는 기능이에요');
    const r = structuredClone(run(key, sub, body, new URLSearchParams(q)));
    if (method !== 'GET') rev++;
    return r;
  };
}

/** 누가 어떻게 쓰면 좋은지. 낱말을 누르면 바로 찾아 준다 */
const USES = [
  ['여행 영상을 찍으러 가요', '가기 전에 비슷한 장면을 찾아 구도와 시간대를 봐 두세요.', ['노을', '바다', '밤하늘']],
  ['우리 가게를 알리고 싶어요', '음식과 그릇이 어떻게 놓이고 얼마나 가까이 찍혔는지 살펴보세요.', ['요리', '디저트', '식탁']],
  ['가족 영상을 만들어요', '아이와 잔치 장면을 모아 두면 무엇을 찍을지 정하기 쉬워요.', ['아이', '파티', '결혼식']],
  ['발표나 과제를 준비해요', '말로 설명하기 어려운 분위기를 장면으로 보여 주세요.', ['우주', '따뜻함', '도로']],
  ['반려동물 채널을 해요', '다른 영상이 동물을 언제, 어떻게 등장시키는지 비교해 보세요.', ['강아지', '고양이']],
  ['광고나 영상 일을 해요', '낱말을 여러 개 적으면 모두 들어 있는 영상만 나와요.', ['자동차 노을', '클로즈업', '설원']],
];
export const uses = (run) => el('section', { class: 'uses', 'aria-labelledby': 'uses-title' }, el('h2', { id: 'uses-title' }, '이럴 때 써 보세요'),
  el('div', { class: 'use-grid' }, USES.map(([title, text, words]) => el('div', { class: 'panel use' }, el('h3', {}, title), el('p', {}, text), el('div', { class: 'row-actions' }, words.map((w) => el('button', { type: 'button', onclick: () => run(w) }, w)))))));

/** 연습용 서랍에서 직접 눌러 보는 튜토리얼 */
export function lesson({ $, state, runSearch, openPage }) {
  const first = () => [...document.querySelectorAll('.card')].find((c) => /\d:\d\d/.test(c.querySelector('.note.hit')?.textContent)), watch = () => document.querySelector('.watch[open]');
  const close = () => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); };
  return [
    { title: 'PICKUT에 오신 것을 환영해요', text: `광고 ${VIDEOS.length}편이 든 연습용 서랍이에요. 1분만 직접 눌러 보면 금방 익숙해져요. 여기서 바꾼 것은 저장되지 않으니 마음껏 눌러 보세요.`, next: '시작하기', enter: () => { close(); openPage('home'); } },
    { title: '장면을 말로 찾기', text: '‘강아지’라고 적고 검색을 눌러 보세요. ‘댕댕이’처럼 비슷한 말로 적어도 찾아요.', at: () => $('#search'), enter: () => $('#q').focus(), wait: () => Boolean(state.query && first()), auto: () => runSearch('강아지') },
    { title: '몇 초에 나오는지 보기', text: '빨간 표시가 찾은 장면이 나오는 시간이에요. 카드를 눌러 열어 보세요.', at: first, wait: () => Boolean(watch()) },
    { title: '그 장면으로 바로 가기', text: '시간을 누르면 그 장면부터 재생돼요. 한번 눌러 보세요.', at: () => watch()?.querySelector('.spots button'), click: true },
    { title: '창 닫기', text: '다 봤으면 오른쪽 위의 ×를 눌러 닫아요.', at: () => watch()?.querySelector('.close-x'), wait: () => !watch() },
    { title: '낱말이 안 떠오를 때', text: '카테고리를 고르면 서랍에 있는 키워드가 나와요. 사물, 인물, 배경처럼 나뉘어 있어요.', at: () => $('#common .cats'), leave: () => {} },
    { title: '보드로 묶기', text: '프로젝트나 분야별로 영상을 묶어 두는 곳이에요. ‘＋ 새 보드’로 만들고, 보드를 지워도 영상은 서랍에 남아요.', at: () => document.querySelector('.new-board') },
    { title: '내 레퍼런스 넣기', text: '유튜브나 비메오 링크를 붙여 넣으면 서랍에 들어와요. 링크 모음 파일이나 내 컴퓨터의 영상은 Mac 앱의 ‘로컬 연결’에서 한 번에 넣을 수 있어요.', at: () => document.querySelector('.drawer-top .solid') },
    { title: '이제 다 배웠어요', text: '체험판에서 더 눌러 보거나, 초대받은 계정으로 내 서랍을 시작해 보세요.', enter: close, actions: [{ label: '더 둘러보기', run: () => openPage('home') }, { label: '내 서랍으로 가기', run: () => { location.href = '/app'; } }] },
  ];
}
