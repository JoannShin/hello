// 키워드와 시간을 보여 주는 화면 조각. 웹과 Mac 앱이 함께 쓴다.
// 순간(moment): { at: 초 } 또는 { part: 영상의 몇 분의 몇 } 또는 둘 다 없음(표지), 그리고 tags, mood, memo, text
import { el, marked, time, words } from './ui.js';
import { CATEGORIES, categoryOf, concepts, grouped } from './lexicon.js';
import { spots } from './search.js';

/** 순간의 시간. 중간 사진에서 찾은 것은 길이를 알 때만 대략의 시간이 나온다. 컷을 놓치지 않게 1초 앞을 준다 */
export function timeOf(m, length) { return m.at != null ? { t: m.at, about: false } : m.part != null && length ? { t: Math.max(0, m.part * length - 1), about: true } : null; }
export const label = ({ t, about }) => (about ? '약 ' : '') + time(t);
/** 검색어를, 넓혀 찾은 말로 바꾼다 ('여자아이' → '아이') */
export const asked = (found, query) => (found ? found.keywords.map((k) => found.wide?.[k] || k).join(',') : query);
export const wideNote = (found) => Object.entries(found?.wide || {}).map(([k, w]) => `‘${k}’(으)로 적힌 영상이 아직 없어서 ‘${w}’(으)로 찾았어요. AI는 성별과 자세한 나이를 구분하지 못해요.`).join(' ');

/** 시간이 있는 것을 앞에, 이른 순서로 */
export function hitsOf(query, moments, length, mode) {
  return spots(query, moments, mode).map((s) => ({ ...s, when: timeOf(s.moment, length) })).sort((a, b) => (a.when ? a.when.t : 1e9) - (b.when ? b.when.t : 1e9));
}
/** 카드에 적을 한 줄: '노을 0:12 외 2곳' */
export function hitNote(hits) {
  const timed = hits.filter((h) => h.when);
  if (!timed.length) return hits.length ? hits[0].words.join(', ') : '';
  return `${timed[0].words.join(', ')} ${label(timed[0].when)}${timed.length > 1 ? ` 외 ${timed.length - 1}곳` : ''}`;
}
/** 찾은 말이 나오는 때를 누를 수 있게 늘어놓는다. go(초)는 그때부터 재생, href(초)는 Mac 앱으로 여는 주소 */
export function spotBar(hits, { go, href, opened, waiting }) {
  if (!hits.length) return null;
  const timed = hits.filter((h) => h.when), chip = (h) => { const inside = [el('b', {}, label(h.when)), ' ', h.words.join(', ')]; return href ? el('a', { class: 'btn', href: href(h.when.t), onclick: opened }, inside) : el('button', { type: 'button', onclick: () => go(h.when.t) }, inside); };
  const note = timed.some((h) => h.when.about) ? '‘약’은 영상의 4분의 1, 2, 3쯤에서 뽑은 사진을 보고 어림한 시간이에요.' : !timed.length ? (waiting && hits.some((h) => h.moment.part != null) ? '영상 길이를 확인하면 시간을 알려 드려요.' : '표지 사진에서 찾은 말이라 몇 초인지는 아직 몰라요.') : '';
  return el('div', { class: 'spots' }, el('h3', {}, '찾은 말이 나오는 때'), timed.length > 0 && el('div', { class: 'row-actions' }, timed.map(chip)), note && el('p', { class: 'meta' }, note));
}
/** 키워드를 카테고리로 나눠 적는다 */
export const groupList = (tags, terms = []) => el('dl', { class: 'groups' }, grouped([...new Set(tags)]).map(([c, list]) => el('div', {}, el('dt', {}, c), el('dd', {}, marked(list.join(', '), terms)))));

// 거의 모든 영상에 붙는 말은 '자주 나온 말'에 넣지 않는다
const PLAIN = new Set(['어두움', '밝음', '따뜻함', '차가움', '차분함', '무채색', '사람', '어른', '한 사람', '두 사람', '여러 사람', '클로즈업', '하늘', '옷']);
/** 카테고리를 고르면 그 안에서 자주 나온 키워드가 나온다. lists: 영상마다의 키워드 목록 */
export function browse(box, lists, view, run) {
  const counts = new Map();
  for (const l of lists) for (const t of new Set(l)) counts.set(t, (counts.get(t) || 0) + 1);
  const all = [...counts].sort((a, b) => b[1] - a[1]), have = CATEGORIES.filter((c) => all.some(([t]) => categoryOf(t) === c));
  if (view.category && !have.includes(view.category)) view.category = '';
  const shown = view.category ? all.filter(([t]) => categoryOf(t) === view.category).slice(0, 24) : all.filter(([t]) => !PLAIN.has(t)).slice(0, 8);
  box.hidden = !all.length;
  box.replaceChildren(el('div', { class: 'cats seg', role: 'group', 'aria-label': '키워드 카테고리' }, ['', ...have].map((c) => el('button', { type: 'button', 'aria-pressed': String((view.category || '') === c), onclick: () => { view.category = c; browse(box, lists, view, run); } }, c || '자주 나온 말'))),
    el('div', { class: 'cat-words' }, shown.map(([t, n]) => el('button', { type: 'button', onclick: () => run(t) }, t, el('span', {}, String(n))))));
}
/** 카테고리에서 눌러 키워드를 넣고 빼는 칸. AI가 모르는 성별, 관계, 앵글은 여기서 붙인다 */
export function tagPicker(input) {
  const box = el('div', { class: 'picker' }); let open = '인물';
  const draw = () => {
    const now = words(input.value);
    box.replaceChildren(el('div', { class: 'cats seg', role: 'group', 'aria-label': '카테고리' }, CATEGORIES.map((c) => el('button', { type: 'button', 'aria-pressed': String(c === open), onclick: () => { open = c; draw(); } }, c))),
      el('div', { class: 'cat-words' }, [...concepts.values()].filter((c) => c.category === open).map(({ name }) => el('button', { type: 'button', 'aria-pressed': String(now.includes(name)), onclick: () => { input.value = (now.includes(name) ? now.filter((x) => x !== name) : [...now, name]).join(', '); draw(); } }, name))));
  };
  input.addEventListener('input', draw); draw();
  return box;
}
/** 재생기가 알려 주는 영상 길이를 한 번 받아 온다. 재생기 주소에 enablejsapi=1이 있어야 한다 */
export function lengthOf(frame, kind, got) {
  const youtube = kind === 'youtube', origin = youtube ? 'https://www.youtube.com' : 'https://player.vimeo.com';
  const ask = () => { if (!frame.isConnected) return stop(); frame.contentWindow?.postMessage(JSON.stringify(youtube ? { event: 'listening', id: 1, channel: 'widget' } : { method: 'getDuration' }), origin); };
  const hear = (e) => {
    if (e.origin !== origin || e.source !== frame.contentWindow) return;
    let m; try { m = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    const n = youtube ? m.info?.duration : m.method === 'getDuration' ? m.value : 0;
    if (n > 0) { stop(); got(n); }
  };
  const stop = () => { removeEventListener('message', hear); clearInterval(timer); };
  addEventListener('message', hear);
  const timer = setInterval(ask, 500);
}
