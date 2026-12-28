// 로그인한 사람이 쓰는 웹 화면: 피드, 레퍼 구해요, 프로필, 내 서랍, 설정
import { $, askForm, caller, chooseBoards, editBoard, el, guard, newPasswordKey, onSubmit, parseTime, passwordKey, time, toast, words } from './ui.js';
import { search } from './search.js';
import { media, setupSocial } from './social.js';
import { firstTime, tour } from './tour.js';
import { asked, browse, groupList, hitNote, hitsOf, label, lengthOf, spotBar, timeOf, wideNote } from './moments.js';

// /demo는 같은 화면을 로그인 없이, 연습용 자료로 보여 준다
const demo = /^\/demo(\.html)?$/.test(location.pathname) ? await import('./demo.js') : null;
const net = demo ? demo.demoNet() : caller('/api/', '인터넷 연결을 확인하고 다시 해 주세요.');
const state = { page: 'home', query: '', drawer: [], shelf: [], mac: [], category: '', boards: [], account: null, signedIn: false };
/** 서랍의 영상, 장면, 보드를 한 번에 가져온다. 바뀐 것이 없으면 서버가 짧게 답한다 */
const mine = (page) => page === 'home' || page === 'drawer' || page.startsWith('board:');
const loadMine = async () => { const r = await net('GET', 'boards?web=1' + (state.rev === undefined ? '' : '&rev=' + state.rev)); if (!r.same) { state.boards = r.boards; state.shelf = r.shelf; state.mac = r.mac.map((m) => ({ kind: 'mac', videoId: m.id, title: m.title, source: '내 Mac의 영상', at: m.created, length: m.duration, scenes: JSON.parse(m.scenes), boards: JSON.parse(m.boards), poster: `/api/mac/${m.id}/photo?v=${r.rev}` })); state.drawer = r.scenes; state.rev = r.rev; } };
const macIn = (b) => state.mac.filter((m) => m.boards.includes(b.name));
const boardNow = () => state.boards.find((b) => 'board:' + b.id === state.page);

const together = setupSocial({
  net, state, render, runSearch: (...a) => runSearch(...a),
  scenes: () => state.drawer.map((d) => ({ ...d.scene, key: d.id })),
  keep: async (scene, from) => { const boards = await chooseBoards(state.boards); if (!boards) return null; const r = await net('POST', 'drawer', { scene, from, boards }); await loadMine(); renderNav(); return r; },
  signedOut: loginForm, logout,
});
async function logout() { await net('POST', 'logout'); location.href = '/app'; }

function loginForm() {
  const form = el('form', { class: 'fields panel' }, el('h2', {}, '로그인'),
    el('label', {}, '이메일', el('input', { name: 'email', type: 'email', required: true, autocomplete: 'username' })),
    el('label', {}, '비밀번호', el('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })),
    el('p', { class: 'error', role: 'alert' }), el('button', { type: 'submit', class: 'solid' }, '로그인'),
    el('p', { class: 'meta' }, '아직 계정이 없나요? ', el('a', { href: '/' }, '체험 신청하기'), '. 비밀번호를 잊었다면 운영자에게 새 링크를 받아 주세요.'), el('p', { class: 'meta' }, el('a', { href: '/demo' }, '로그인 없이 체험판 써 보기')));
  onSubmit(form, async (v) => { await net('POST', 'login', { email: v.email, key: await passwordKey(v.email, v.password) }); await start(); });
  return form;
}
function renderNav() {
  document.body.classList.toggle('signed-out', !state.signedIn);
  if (!state.signedIn) return $('#nav').replaceChildren();
  const item = (page, name, count) => el('div', { class: 'nav-row' }, el('button', { type: 'button', class: 'nav', 'aria-current': state.page === page ? 'page' : null, onclick: guard(() => openPage(page)) }, el('span', {}, name), count != null && el('span', {}, String(count))));
  $('#nav').replaceChildren(item('home', '홈'), el('h3', {}, '내 서랍'), item('drawer', '모든 레퍼런스', state.shelf.length + state.mac.length),
    el('h3', {}, '보드'), ...state.boards.map((b) => item('board:' + b.id, b.name, b.items.length + macIn(b).length)), el('div', { class: 'nav-row' }, el('button', { type: 'button', class: 'nav new-board', onclick: newBoard }, '＋ 새 보드')),
    ...(demo ? [el('h3', {}, '체험판'), el('div', { class: 'nav-row' }, el('button', { type: 'button', class: 'nav', onclick: teach }, '튜토리얼 다시 하기')), el('div', { class: 'nav-row' }, el('a', { class: 'nav', href: '/' }, 'PICKUT 소개')), el('div', { class: 'nav-row' }, el('a', { class: 'nav', href: '/app' }, '로그인'))] : [
    el('h3', {}, '설정'), item('settings', '내 계정'), el('div', { class: 'nav-row' }, el('a', { class: 'nav', href: '/mac' }, 'Mac 앱 받기')), el('div', { class: 'nav-row' }, el('a', { class: 'nav', href: '/demo#tour' }, '사용 가이드')),
    ...(state.account?.admin ? [el('h3', {}, '운영'), el('div', { class: 'nav-row' }, el('a', { class: 'nav', href: '/admin' }, '운영자 화면'))] : []),
    el('h3', {}, '함께 보기'), item('feed', '피드'), item('ask', '레퍼 구해요'), item('me', '내 프로필')]));
}
async function openPage(page) {
  if (!mine(page) && page !== 'settings') return together.go(page);
  state.page = page; state.query = ''; $('#q').value = '';
  if (page !== 'settings') { await loadMine(); if (page.startsWith('board:') && !boardNow()) { toast('이 보드는 지워졌어요'); state.page = 'drawer'; } } else state.account = await net('GET', 'me');
  render(); scrollTo(0, 0); if (page === 'home') $('#q').focus();
}
function render() {
  renderNav();
  const home = state.signedIn && state.page === 'home';
  document.body.classList.toggle('start', home); $('#add-ref').hidden = !home;
  if (together.isPage()) return together.draw();
  $('#common').hidden = true; $('#status').textContent = '';
  if (home) { $('#q').placeholder = '어떤 장면을 찾나요?'; $('#list').replaceChildren(...(demo ? [demo.uses((w) => runSearch(w))] : [])); } else if (state.page === 'settings') drawSettings(); else drawVideos();
}
const runSearch = guard(async (q, everyone) => {
  $('#q').value = q; state.query = q.trim();
  if (state.page === 'home' && !everyone) { if (!state.query) return; state.page = 'drawer'; }
  if (mine(state.page) && !everyone) return render();
  if (mine(state.page)) state.page = 'feed';
  if (state.page === 'settings') state.page = 'feed';
  await together.find(); render(); scrollTo(0, 0);
});

// ---------- 내 서랍과 보드 ----------
// 서랍은 내가 모은 영상 전부, 보드는 그 안의 묶음, 장면은 영상 안의 한 순간이다
const same = (a, b) => a.kind === b.kind && a.videoId === b.videoId;
const scenesOf = (x) => state.drawer.filter((d) => same(d.scene, x)).sort((a, b) => a.scene.start - b.scene.start);
const boardsOf = (x) => state.boards.filter((b) => (x.kind === 'mac' ? x.boards.includes(b.name) : b.items.some((i) => same(i, x))));
const aiOf = (x) => (x.kind === 'mac' ? { tags: [], text: '', scenes: x.scenes, length: x.length } : state.shelf.find((v) => same(v, x))?.ai) || { tags: [], text: '' };
const lengths = new Map(); // 재생하며 알게 된 영상 길이
const lengthFor = (x) => aiOf(x).length || lengths.get(x.videoId) || null;
/** 영상 안의 순간들: 내가 남긴 장면, Mac의 AI가 읽은 장면, 그것이 없으면 공개 사진에서 본 것 */
function momentsOf(x) {
  const ai = aiOf(x), read = (ai.scenes || []).map(([at, tags]) => ({ at, tags, ai: true }));
  return [...(x.kind === 'mac' ? [] : scenesOf(x).map((d) => ({ at: d.scene.start, tags: d.scene.tags, mood: d.scene.mood, memo: d.scene.memo }))), ...read, ...(read.length ? [] : (ai.parts || []).map(([part, tags]) => ({ part, tags, ai: true })))];
}
const spotsIn = (x) => (state.query && state.asked ? hitsOf(state.asked, momentsOf(x), lengthFor(x)) : []);
const inMac = (x) => (t) => `pickut://open?video=${x.videoId}&t=${t.toFixed(2)}`;
const opening = () => toast('Mac 앱에서 여는 중이에요. 열리지 않으면 이 Mac에 PICKUT 앱이 있는지 확인해 주세요.');
/** 이미 다 받아 두었으므로 서버에 묻지 않고 찾는다. 뜻이 가까운 말로 찾은 것 뒤에, 제목에 그 글자가 든 것을 붙인다 */
function findVideos(q, list) {
  const about = (x) => [aiOf(x).text, x.title, x.source, ...boardsOf(x).map((b) => b.name), ...scenesOf(x).flatMap((d) => [d.scene.memo, d.origin])].join('\n');
  const refs = list.map((x, i) => ({ id: String(i), title: '', source: '', why: '', scenes: [{ id: String(i), start: 0, mood: '', text: [], labels: [], tags: [...new Set([...momentsOf(x).flatMap((m) => [...m.tags, m.mood]), ...aiOf(x).tags].filter(Boolean))], memo: about(x) }] }));
  const parts = q.toLowerCase().split(/\s+/).filter(Boolean), plain = refs.filter((r) => parts.every((w) => r.scenes[0].memo.toLowerCase().includes(w))).map((r) => r.id);
  const found = search(q, refs); state.asked = asked(found, q); state.wide = wideNote(found);
  return [...new Set([...found.results.map((r) => r.refId), ...plain])].map((n) => list[Number(n)]);
}
const reload = async () => { await loadMine(); render(); };
const newBoard = () => askForm({ title: '새 보드', submit: '만들기', note: '보드는 나만 볼 수 있어요.', fields: [{ name: 'name', label: '보드 이름', placeholder: '예: 자동차', max: 40 }], run: async (v) => { const { board } = await net('POST', 'boards', { name: v.name }); await openPage('board:' + board.id); } });
const sceneFields = [{ name: 'start', label: '장면 시간', placeholder: '0:16', optional: true }, { name: 'tags', label: '키워드 (쉼표로 나누기)', placeholder: '예: 비, 밤, 택시', optional: true }, { name: 'memo', label: '메모', rows: 3, optional: true }];
const sceneFrom = (url, v) => ({ url, start: v.start.trim() ? parseTime(v.start) : 0, tags: words(v.tags), memo: v.memo });

const addLink = (board) => askForm({ title: board ? `'${board.name}'에 링크 넣기` : '레퍼런스 추가하기', submit: '담기', note: '나만 볼 수 있어요. 시간, 키워드, 메모를 적으면 장면으로도 남아요. 내 컴퓨터의 영상 파일은 Mac 앱에서 넣을 수 있어요.', fields: [{ name: 'url', label: '유튜브나 비메오 링크', placeholder: 'https://www.youtube.com/watch?v=…' }, ...sceneFields],
  run: async (v) => {
    const noted = !board || v.start.trim() || v.tags.trim() || v.memo.trim();
    const r = noted ? await net('POST', 'drawer', { scene: sceneFrom(v.url, v), boards: board ? [board.id] : [] }) : await net('POST', `boards/${board.id}/items`, { url: v.url });
    await loadMine(); if (state.page === 'home') state.page = 'drawer'; render(); toast(r.existed ? '이미 있어요' : '담았어요');
  } });
const image = (x) => (x.kind === 'youtube' ? `https://i.ytimg.com/vi/${x.videoId}/hqdefault.jpg` : x.poster);
function changeBoard(board) {
  const key = (x) => `${x.kind}:${x.videoId}`, video = (k) => { const [kind, videoId] = k.split(':'); return { kind, videoId }; };
  editBoard({ name: board.name, videos: state.shelf.map((x) => ({ key: key(x), title: x.title, image: image(x), on: board.items.some((i) => same(i, x)) })),
    save: async ({ name, add, remove }) => {
      try {
        if (name !== board.name) await net('PATCH', 'boards/' + board.id, { name });
        for (let i = 0; i < Math.max(add.length, remove.length); i += 200) await net('PATCH', `boards/${board.id}/items`, { add: add.slice(i, i + 200).map(video), remove: remove.slice(i, i + 200).map(video) });
      } finally { await reload(); }
    },
    drop: async () => { await net('DELETE', 'boards/' + board.id); await openPage('drawer'); } });
}
function drawVideos() {
  const board = boardNow(), all = [...(board ? macIn(board) : state.mac), ...(board ? board.items : state.shelf)], shown = state.query ? findVideos(state.query, all) : all;
  $('#q').placeholder = board ? '이 보드에서 찾기' : '내 서랍에서 찾기. 예: 비, 자동차';
  $('#status').textContent = `영상 ${shown.length}개`;
  browse($('#common'), all.map((x) => [...momentsOf(x).flatMap((m) => m.tags), ...aiOf(x).tags]), state, (t) => runSearch(t));
  const card = (x) => { const spot = spotsIn(x), note = hitNote(spot); return el('button', { type: 'button', class: 'card', onclick: () => openVideo(x) }, el('span', { class: 'frame' }, image(x) && el('img', { src: image(x), alt: '', loading: 'lazy' }), x.kind === 'mac' && el('span', { class: 'badge' }, '내 Mac'), note && el('span', { class: 'note hit' }, note)), el('span', { class: 'title' }, x.title)); };
  const empty = state.query ? '맞는 영상이 없어요.' : board ? '아직 비어 있어요. 링크를 넣거나, ‘보드 편집’에서 서랍의 영상을 골라 보세요.' : '아직 모은 영상이 없어요. 피드에서 ‘내 서랍에 담기’를 누르거나 링크로 담아 보세요.';
  $('#list').replaceChildren(el('div', { class: 'drawer-top row-actions' }, el('h1', {}, board ? board.name : '내 서랍'), el('button', { type: 'button', class: 'solid', onclick: () => addLink(board) }, board ? '링크 넣기' : '+ 레퍼런스 추가하기'), board && el('button', { type: 'button', onclick: () => changeBoard(board) }, '보드 편집')),
    state.query && state.wide && shown.length > 0 && el('p', { class: 'notice' }, state.wide) || '',
    shown.length ? el('div', { class: 'board-grid' }, shown.map(card)) : el('div', { class: 'state-box' }, el('p', {}, empty), state.query && !demo && el('button', { type: 'button', onclick: () => runSearch(state.query, true) }, '모두의 기록에서 찾기')));
}
/** 카드를 눌러야 보이는 창: 재생, 남긴 장면, 들어 있는 보드 */
function openVideo(x) {
  const mac = x.kind === 'mac', player = el('div'), body = el('div', { class: 'watch-text' });
  const play = (start) => { player.replaceChildren(media({ ...x, start, playing: (frame) => { if (!lengthFor(x)) lengthOf(frame, x.kind, (n) => { lengths.set(x.videoId, n); draw(); }); } })); player.querySelector('button').click(); };
  const head = el('div', { class: 'v-head' }, el('div', {}, el('h2', {}, x.title), el('p', { class: 'meta' }, x.source)), el('button', { type: 'button', class: 'close-x', 'aria-label': '닫기', title: '닫기', onclick: () => box.close() }, '×'));
  const box = el('dialog', { class: 'watch', 'aria-label': x.title, onclose: () => { box.remove(); render(); } }, head, player, body);
  const jump = (m) => { const w = timeOf(m, lengthFor(x)); return w && el('div', { class: 'moment' }, mac ? el('a', { class: 'btn', href: inMac(x)(w.t), 'aria-label': `${label(w)}부터 Mac 앱에서 보기`, onclick: opening }, label(w)) : el('button', { type: 'button', 'aria-label': `${label(w)}부터 재생`, onclick: () => play(w.t) }, label(w)), el('p', { class: 'meta' }, m.tags.join(', ') || '키워드 없음')); };
  const change = (work, said) => guard(async () => { try { await work(); if (said) toast(said); } finally { await loadMine(); draw(); renderNav(); } });
  const post = (d) => { box.close(); together.compose('archive', { key: d.id }); };
  const scene = (d) => el('div', { class: 'moment' }, el('button', { type: 'button', 'aria-label': `${time(d.scene.start)}부터 재생`, onclick: () => play(d.scene.start) }, time(d.scene.start)),
    el('div', {}, d.scene.memo && el('p', {}, d.scene.memo), d.scene.tags.length > 0 && el('p', { class: 'meta' }, d.scene.tags.join(', ')), d.origin && el('p', { class: 'origin' }, d.origin)),
    el('div', { class: 'row-actions' }, !demo && el('button', { type: 'button', onclick: () => post(d) }, '피드에 올리기'), el('button', { type: 'button', class: 'danger', 'aria-label': `${time(d.scene.start)} 장면 지우기`, onclick: () => { if (confirm('이 장면을 지울까요? 영상은 서랍에 남아요.')) change(() => net('DELETE', 'drawer/' + d.id), '장면을 지웠어요')(); } }, '지우기')));
  const write = () => askForm({ title: '장면 적기', submit: '저장', fields: sceneFields, run: async (v) => { const r = await net('POST', 'drawer', { scene: sceneFrom(x.link, v) }); await loadMine(); draw(); toast(r.existed ? '그 시간의 장면이 이미 있어요' : '장면을 적었어요'); } });
  const pick = (b) => el('label', {}, el('input', { type: 'checkbox', checked: b.items.some((i) => same(i, x)), onchange: (e) => (e.target.checked ? change(() => net('POST', `boards/${b.id}/items`, { url: x.link })) : change(() => net('DELETE', `boards/${b.id}/items?kind=${x.kind}&video=${x.videoId}`)))() }), b.name);
  const remove = guard(async () => { const n = scenesOf(x).length; if (!confirm(`이 영상을 서랍에서 지울까요?${n ? ` 남긴 장면 ${n}개도 지워져요.` : ''} 보드에서도 빠지고 되돌릴 수 없어요.`)) return; await net('DELETE', `shelf?kind=${x.kind}&video=${x.videoId}`); await loadMine(); box.close(); toast('서랍에서 지웠어요'); });
  function draw() {
    const list = scenesOf(x), ai = aiOf(x), read = momentsOf(x).filter((m) => m.ai), rows = read.map(jump).filter(Boolean), keys = [...ai.tags, ...read.flatMap((m) => m.tags)];
    const found = spotBar(spotsIn(x), mac ? { href: inMac(x), opened: opening } : { go: play, waiting: !lengthFor(x) });
    const known = [keys.length > 0 && el('section', {}, el('h3', {}, '키워드'), groupList(keys)), rows.length > 0 && el('section', {}, el('h3', {}, ai.scenes?.length ? 'AI가 읽은 장면' : 'AI가 훑어본 장면'), el('div', { class: 'scroll-list' }, rows))];
    if (mac) return body.replaceChildren(...[found, el('p', {}, '영상은 내 Mac에 있어요. 시간을 누르면 Mac 앱이 열리고 그 장면부터 재생돼요.'), ...known, boardsOf(x).length > 0 && el('p', { class: 'meta' }, '보드: ' + boardsOf(x).map((b) => b.name).join(', ') + '. 보드에 넣고 빼기는 Mac 앱에서 할 수 있어요.')].filter(Boolean));
    body.replaceChildren(found || '', el('div', { class: 'row-actions' }, el('a', { class: 'btn', target: '_blank', rel: 'noopener', href: x.link }, '원본 열기'), el('button', { type: 'button', class: 'danger', onclick: remove }, '서랍에서 지우기')),
      ...known.filter(Boolean),
      el('section', {}, el('div', { class: 'row-actions' }, el('h3', {}, '남긴 장면'), el('button', { type: 'button', onclick: write }, '장면 적기')), list.length ? list.map(scene) : el('p', { class: 'meta' }, '아직 없어요. 장면을 적으면 키워드로 찾거나 피드에 올릴 수 있어요.')),
      ...(state.boards.length ? [el('section', {}, el('h3', {}, '보드'), el('div', { class: 'pick across' }, state.boards.map(pick)))] : []));
  }
  draw(); document.body.append(box); box.showModal();
  if (mac) player.replaceChildren(el('div', { class: 'media still' }, el('img', { src: x.poster, alt: '' }))); else play(spotsIn(x).find((h) => h.when)?.when.t ?? scenesOf(x)[0]?.scene.start ?? 0);
}
addEventListener('visibilitychange', guard(async () => { if (document.hidden || !state.signedIn || document.querySelector('dialog[open]')) return; const old = state.rev; await loadMine(); if (old === state.rev) return; if (together.isPage()) renderNav(); else if (state.page.startsWith('board:') && !boardNow()) await openPage('drawer'); else render(); }));
// ---------- 설정 ----------
function drawSettings() {
  const a = state.account;
  $('#q').placeholder = '모두의 기록에서 찾기. 예: 추격, 외로움';
  const row = (title, text, ...buttons) => el('section', { class: 'setting' }, el('div', {}, el('h2', {}, title), el('p', { class: 'meta' }, text)), el('div', { class: 'row-actions' }, buttons));
  const secret = (name, label, autocomplete) => ({ name, label, type: 'password', autocomplete, max: 200 });
  $('#list').replaceChildren(el('div', { class: 'stream settings' },
    row('계정', a.email, el('button', { type: 'button', onclick: guard(logout) }, '로그아웃')),
    row('Mac 앱', '내 컴퓨터의 영상 파일까지 AI로 정리하고, 보드는 웹과 맞출 수 있어요.', el('a', { class: 'btn', href: '/mac' }, 'Mac 앱 받기')),
    state.mac.length > 0 && row('Mac 영상 정보', `웹에 보낸 영상 ${state.mac.length}개의 제목, 장면 시간, 키워드, 대표 사진이에요. 계속 보내지 않으려면 Mac 앱의 폴더 설정에서도 꺼 주세요.`, el('button', { type: 'button', class: 'danger', onclick: guard(async () => { if (!confirm('웹에 있는 Mac 영상 정보를 모두 지울까요? Mac의 영상과 기록은 그대로예요.')) return; await net('POST', 'mac', { all: true }); await loadMine(); render(); toast('지웠어요'); }) }, '웹에서 지우기')),
    row('비밀번호', '바꾸면 다른 기기에서는 로그아웃돼요.', el('button', { type: 'button', onclick: () => askForm({ title: '비밀번호 바꾸기', submit: '바꾸기', fields: [secret('password', '지금 비밀번호', 'current-password'), secret('newPassword', '새 비밀번호 (10자 이상)', 'new-password')], run: async (v) => { await net('PATCH', 'me', { key: await passwordKey(a.email, v.password), newKey: await newPasswordKey(a.email, v.newPassword) }); toast('비밀번호를 바꿨어요'); } }) }, '바꾸기')),
    row('차단한 사람', a.blocked.length ? '차단을 풀면 서로의 글이 다시 보여요.' : '차단한 사람이 없어요.', ...a.blocked.map((b) => el('button', { type: 'button', onclick: guard(async () => { await net('PATCH', 'people/' + b.id, { block: false }); await openPage('settings'); }) }, `${b.name} 차단 풀기`))),
    row('탈퇴', '내 글, 댓글, 서랍, 보드가 모두 지워지고 되돌릴 수 없어요. 내 글에 달린 다른 사람의 댓글도 함께 지워져요.', el('button', { type: 'button', class: 'danger', onclick: () => askForm({ title: 'PICKUT 탈퇴', note: '모든 기록이 지워지고 되돌릴 수 없어요.', danger: true, submit: '탈퇴하고 모두 지우기', fields: [secret('password', '비밀번호', 'current-password')], run: async (v) => { await net('DELETE', 'me', { key: await passwordKey(a.email, v.password) }); location.href = '/'; } }) }, '탈퇴')),
    el('p', { class: 'meta' }, el('a', { href: '/terms' }, '이용약관'), ' ', el('a', { href: '/privacy' }, '개인정보 처리방침'))));
}

$('#search').onsubmit = (e) => { e.preventDefault(); runSearch($('#q').value); };
$('#q').addEventListener('input', () => { if (!$('#q').value && state.query) runSearch(''); });
$('#home').onclick = guard(() => (state.signedIn ? openPage('home') : together.go('feed')));
$('#add-ref').onclick = () => addLink();
const teach = () => tour(demo.lesson({ $, state, runSearch, openPage: guard(openPage) }));
/** 처음 로그인한 사람에게 연습부터 해 볼지 묻는다 */
const welcome = () => tour([{ title: '처음이신가요?', text: '광고 영상이 든 연습용 서랍에서 1분 동안 직접 눌러 보며 배울 수 있어요. 나중에 왼쪽의 ‘사용 가이드’에서 다시 볼 수 있어요.', actions: [{ label: '1분 튜토리얼 하기', run: () => { location.href = '/demo#tour'; } }, { label: '바로 시작하기', run: () => $('#q').focus() }] }]);
async function start() {
  if (demo) {
    const now = location.hash === '#tour'; if (now) history.replaceState(null, '', location.pathname);
    document.title = 'PICKUT 체험판'; document.body.classList.add('demo');
    $('main').prepend(el('p', { class: 'demo-bar' }, el('b', {}, '체험판'), ' 여기서 바꾼 것은 저장되지 않아요.'));
    state.account = await net('GET', 'me'); state.signedIn = true; await openPage('home');
    if (firstTime('demo') || now) teach();
    return;
  }
  try { state.account = await net('GET', 'me'); state.signedIn = true; await loadMine(); } catch (e) { if (e.status !== 401) toast(e.message); state.signedIn = false; }
  const post = /^#post\/([\w-]+)$/.exec(location.hash);
  if (location.hash) history.replaceState(null, '', location.pathname);
  if (post || !state.signedIn) await together.go(post ? 'post:' + post[1] : 'feed'); else { await openPage('home'); if (firstTime(state.account.id)) welcome(); }
}
start();
