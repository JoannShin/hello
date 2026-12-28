import { decode, MOST, readLinks } from './links.js';
import { askScreen, scan } from './scan.js';
import { setupSocial } from './social.js';
import { firstTime, tour } from './tour.js';
import { asked, browse, groupList, hitNote, hitsOf, label, lengthOf, spotBar, tagPicker, timeOf, wideNote } from './moments.js';
import { $, askForm, caller, chooseBoards, editBoard, el, guard, marked, onSubmit, parseTime, passwordKey, time, toast } from './ui.js';

const OFF = '앱이 꺼져 있어요. PICKUT을 다시 켜 주세요.';
const call = caller('/api/', OFF), net = caller('/api/cloud/', OFF); // net은 온라인 서비스에 묻는다
const saved = JSON.parse(localStorage.getItem('view') || '{}');
const state = { refs: [], boards: [], folders: [], files: { count: 0 }, share: {}, left: 0, category: '', query: '', found: null, refId: null, sceneId: null, page: 'all', kind: '', mode: saved.mode === 'copy' ? 'copy' : 'scene', tab: 'cuts', sync: null };
const remember = () => localStorage.setItem('view', JSON.stringify({ mode: state.mode }));

const clean = (s) => s.replace(/[\\/:*?"<>|_\s]+/g, '');
const folderName = (s) => clean(s.tags[0] || '') || '미분류';
const fileName = (s) => `${folderName(s)}_${clean(s.mood) || '분위기없음'}_${String(s.no).padStart(3, '0')}`;
const refOf = (id) => state.refs.find((r) => r.id === id);
const poster = (r) => (r.kind === 'youtube' ? `https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg` : r.poster);

const KIND = { youtube: '유튜브', vimeo: '비메오', file: '내 파일' };
const range = (s) => time(s.start) + (s.end ? '-' + time(s.end) : '');

// ---------- 목록 ----------
function picture(ref, scene) {
  const src = scene?.thumb ? '/thumbs/' + scene.thumb : (!scene && ref.scenes.find((s) => s.thumb && ref.kind === 'file') ? '/thumbs/' + ref.scenes.find((s) => s.thumb).thumb : poster(ref));
  return src && el('img', { src, alt: '', loading: 'lazy' });
}
function cutButton(ref, scene, no, hit, extra) {
  return el('button', { type: 'button', class: 'cut' + (hit ? ' hit' : ''), 'aria-label': `${no}번 장면 ${range(scene)} ${scene.tags.join(', ')}`, onclick: () => openViewer(ref.id, scene.id) },
    el('span', { class: 'frame' + (scene.thumb ? '' : ' cover') }, picture(ref, scene),
      el('span', { class: 'no' }, String(no)),
      !scene.thumb && el('span', { class: 'cover-note' }, '표지'),
      !scene.confirmed && el('span', { class: 'draft', title: '확인 전' })),
    el('span', { class: 'when' }, range(scene)), extra);
}
/** 영상 안의 순간들. AI가 읽은 장면이 없으면 공개 사진에서 본 것을 쓴다 */
const momentsOf = (r) => [...r.scenes.map((s) => ({ at: s.start, id: s.id, tags: s.tags, mood: s.mood, memo: s.memo, text: s.text, labels: s.labels })), ...(r.scenes.some((s) => s.by === 'ai') ? [] : (r.peek?.parts || []).map(([part, tags]) => ({ part, tags })))];
const spotsIn = (r) => (state.found ? hitsOf(asked(state.found, state.query), momentsOf(r), r.duration, state.mode) : []);
/** 목록의 카드. 사진과 제목만 보이고, 나머지는 눌러서 연 창에서 본다 */
function card({ ref, scenes, hits }) {
  const first = scenes.find((s) => hits.has(s.id)) || (state.page === 'draft' ? scenes[0] : null);
  const busy = ref.status === 'analyzing', spot = state.found ? spotsIn(ref) : [], first0 = spot.find((h) => h.when);
  const note = ref.missing ? '원본 파일이 없어요' : ref.status === 'waiting' ? '분석을 기다리는 중' : busy ? (ref.progress > 0 ? `AI가 보는 중 ${Math.round(ref.progress * 100)}%` : 'AI가 볼 준비 중 (처음엔 1분쯤)') : ref.error ? '분석하지 못했어요' : hitNote(spot);
  const n = el('button', { type: 'button', class: 'card', onclick: () => openViewer(ref.id, first0 ? first0.moment.id : first?.id, first0?.when.t) },
    el('span', { class: 'frame' }, picture(ref), el('span', { class: 'badge' }, KIND[ref.kind]),
      note && el('span', { class: 'note' + (spot.length ? ' hit' : '') }, note),
      busy && el('span', { class: 'progress' }, el('i', { style: `width:${(ref.progress || 0) * 100}%` }))),
    el('span', { class: 'title' }, ref.title));
  n.dataset.ref = ref.id;
  return n;
}

/** 지금 메뉴, 출처, 검색어에 맞는 영상들 */
function visible() {
  const ok = (r) => (!state.kind || r.kind === state.kind) && (state.page === 'all' || (state.page === 'draft' ? r.scenes.some((s) => !s.confirmed) : state.page.startsWith('folder:') ? (state.page === 'folder:files' ? r.kind === 'file' && !state.folders.some((f) => f.id === r.folder) : r.folder === state.page.slice(7)) : r.boards.includes(state.page)));
  const pick = (r) => (state.page === 'draft' ? r.scenes.filter((s) => !s.confirmed) : r.scenes);
  if (!state.found) return state.refs.filter(ok).map((ref) => ({ ref, scenes: pick(ref), hits: new Set(), terms: [] }));
  const rows = new Map();
  for (const x of state.found.results) {
    const ref = refOf(x.refId);
    if (!ref || !ok(ref)) continue;
    const scenes = pick(ref);
    if (x.sceneId && !scenes.some((s) => s.id === x.sceneId)) continue;
    if (!rows.has(ref.id)) rows.set(ref.id, { ref, scenes, hits: new Set(), terms: [] });
    const row = rows.get(ref.id);
    if (x.sceneId) row.hits.add(x.sceneId);
    row.terms.push(...x.via, ...state.found.keywords.flatMap((k) => k.split(/\s+/)));
  }
  for (const r of rows.values()) r.terms = [...new Set(r.terms)];
  return [...rows.values()];
}
/** 내 서랍과 함께 보기는 찾는 곳이 다르므로, 서로 넘어갈 때는 검색을 비운다 */
function openPage(page) {
  const social = (p) => ['feed', 'ask', 'me'].includes(p) || /^(user|post):/.test(p);
  if (social(page)) return together.go(page);
  if (social(state.page)) { state.query = ''; state.found = null; $('#q').value = ''; }
  state.page = page; render(); scrollTo(0, 0);
}
function renderNav() {
  const item = (page, name, count, board) => el('div', { class: 'nav-row' },
    el('button', { type: 'button', class: 'nav', 'aria-current': state.page === page ? 'page' : null, onclick: guard(() => openPage(page)) }, el('span', {}, name, page === 'draft' && el('i', { class: 'dot' })), count != null && el('span', {}, String(count))),
    board && el('button', { type: 'button', class: 'x', 'aria-label': `${name} 보드 편집`, title: '보드 편집', onclick: () => changeBoard(board) }, '⋯'));
  $('#nav').replaceChildren(...[
    el('h3', {}, '내 서랍'),
    item('all', '모든 레퍼런스', state.refs.length),
    item('draft', '확인 전 장면', state.refs.reduce((n, r) => n + r.scenes.filter((s) => !s.confirmed).length, 0)),
    el('h3', {}, '보드'),
    ...state.boards.map((b) => item(b.id, b.name, state.refs.filter((r) => r.boards.includes(b.id)).length, b)),
    ...(state.boards.length ? [] : [el('p', { class: 'meta' }, '영상을 열고 ‘보드에 저장’을 누르면 여기에 모여요.')]),
    state.peeking > 0 && el('p', { class: 'meta' }, `AI가 링크 영상을 훑어보는 중이에요. ${state.peeking}개 남았어요.`),
    syncRow(),
    ...(state.folders.length || state.files.count ? [el('h3', {}, '내 Mac의 영상'), ...state.folders.map((f) => item('folder:' + f.id, f.name, f.count)), ...(state.files.count ? [item('folder:files', '직접 넣은 영상', state.files.count)] : [])] : []),
    state.share.left > 0 && el('p', { class: 'meta' }, `웹에 영상 정보를 보내는 중이에요. ${state.share.left}개 남았어요.`),
    state.share.error && el('p', { class: 'error' }, '영상 정보를 웹에 보내지 못했어요: ' + state.share.error),
    linkRow(),
    state.left > 0 && el('p', { class: 'meta' }, `AI가 폴더의 영상을 분석하고 있어요. ${state.left}개 남았어요.`),
    ...state.folders.filter((f) => f.problem).map((f) => el('p', { class: 'error' }, `${f.name}: ${f.problem}`)),
    el('h3', {}, '함께 보기'),
    item('feed', '피드'), item('ask', '레퍼 구해요'), item('me', '내 프로필'),
    el('h3', {}, '도움말'), el('div', { class: 'nav-row' }, el('button', { type: 'button', class: 'nav', id: 'guide', onclick: teach }, '사용 가이드'))].filter(Boolean));
}
// ---------- 웹과 맞추기 ----------
function syncRow() {
  const s = state.sync;
  if (!state.site || !s) return null;
  const text = !s.on ? '웹에서도 보드 보기' : !s.signedIn ? '로그인하면 다시 맞춰요' : s.error ? '웹과 맞추지 못했어요' : '웹과 맞춰져 있어요';
  return el('div', { class: 'nav-row sync' }, el('button', { type: 'button', class: 'nav' + (s.on && (s.error || !s.signedIn) ? ' wait' : ''), title: s.error || null, onclick: guard(openSync) }, el('span', {}, text)));
}
async function openSync() {
  const s = state.sync;
  if (!s.signedIn) { await together.go('feed'); toast('로그인한 뒤 다시 눌러 주세요'); return; }
  if (s.on && s.error) { await syncNow(); toast(state.sync.error || '웹과 맞췄어요'); return; }
  const files = state.refs.filter((r) => r.kind === 'file' && r.boards.length).length;
  askForm(s.on
    ? { title: '웹과 맞추기 끄기', submit: '끄기', fields: [], note: `끄면 여기서 바꾼 것이 웹에 전해지지 않아요. 웹에 보낸 Mac 영상 정보는 지워져요. 이미 있는 보드는 양쪽에 그대로 남아요.${s.at ? ` 마지막으로 맞춘 시간: ${new Date(s.at).toLocaleString('ko-KR')}` : ''}`, run: async () => { state.sync = await call('POST', 'sync', { on: false }); renderNav(); } }
    : { title: '웹에서도 보드 보기', submit: '맞추기 켜기', fields: [], note: `보드 이름과 그 안의 유튜브·비메오 링크, 제목, 채널, AI가 표지와 공개 사진을 보고 붙인 키워드를 내 계정에 저장해요. 나만 볼 수 있어요. 켜 두면 한쪽에서 넣거나 뺀 것이 다른 쪽에도 반영돼요. 웹의 서랍에 담은 장면은 이 Mac으로 가져와요. 각 장면의 시간과 키워드도 보내요. 이 Mac의 영상 파일, 장면 메모, 저장 이유는 보내지 않아요.${files ? ` 내 파일 ${files}개는 보내지 않아요. 폴더 설정에서 따로 켤 수 있어요.` : ''}`, run: async () => {
      state.sync = await call('POST', 'sync', { on: true }); await refresh();
      if (state.sync.error) throw new Error(state.sync.error);
      toast('웹과 맞췄어요');
    } });
}
async function syncNow() {
  const before = JSON.stringify([state.sync?.on, state.sync?.error, state.sync?.signedIn]);
  state.sync = await call('POST', 'sync', {});
  if (state.sync.changed) { await refresh(); watchPeek(); } else if (before !== JSON.stringify([state.sync.on, state.sync.error, state.sync.signedIn])) renderNav();
}
let syncTimer;
/** 바꾼 뒤 1.5초, 화면으로 돌아왔을 때, 그리고 보고 있는 동안 1분마다 맞춘다 */
function syncSoon(wait = 1500) { clearTimeout(syncTimer); syncTimer = setTimeout(async () => { if (!document.hidden && state.sync?.on) await syncNow().catch(() => {}); syncSoon(60000); }, wait); }
addEventListener('visibilitychange', () => { if (!document.hidden) syncSoon(300); });

function render() {
  if (state.page !== 'all' && state.page !== 'draft' && !together.isPage() && !state.boards.some((b) => b.id === state.page) && !folderNow()) state.page = 'all';
  renderNav();
  document.body.classList.toggle('social', together.isPage());
  const board = state.boards.find((b) => b.id === state.page), folder = folderNow();
  $('#page-top').hidden = !board && !folder; $('#edit-board').hidden = !board; $('#edit-folder').hidden = !folder; $('#page-title').textContent = (board || folder)?.name || '';
  if (together.isPage()) return together.draw();
  for (const k of ['mode', 'kind']) document.querySelectorAll(`[data-${k}]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[k] === state[k])));
  $('#q').placeholder = state.mode === 'copy' ? '화면에 나온 글자를 적어 보세요. 예: 할인' : '어떤 장면을 찾나요? 예: sf, 자동차';
  if (state.mode === 'copy') $('#common').hidden = true;
  else browse($('#common'), state.refs.map((r) => [...r.scenes.flatMap((x) => x.tags), ...(r.peek?.tags || [])]), state, (t) => runSearch(t));

  const rows = visible();
  $('#status').textContent = state.found ? (rows.length ? `영상 ${rows.length}개를 찾았어요` : '맞는 장면이 없어요') : `영상 ${rows.length}개`;

  const focused = document.activeElement?.dataset?.ref; // 다시 그려도 고른 카드를 잃지 않게
  $('#list').replaceChildren(...rows.map(card));
  if (focused) document.querySelector(`[data-ref="${focused}"]`)?.focus({ preventScroll: true });
  if (!rows.length && !state.found) $('#list').replaceChildren(el('p', { class: 'state-box' }, state.page === 'draft' ? '모두 확인했어요.' : folder ? folder.problem || (folder.scanning ? '폴더에서 영상을 찾고 있어요.' : '이 폴더에는 mp4, mov, m4v 영상이 없어요.') : state.page !== 'all' ? '이 보드는 비어 있어요. ‘보드 편집’을 눌러 서랍의 영상을 넣어 보세요.' : '아직 영상이 없어요. ‘로컬 연결’로 영상 폴더나 링크 모음을 가져오거나, 파일을 이 화면에 끌어다 놓아 보세요.'));

  $('#notice').hidden = true;
  const wide = wideNote(state.found);
  if (wide && rows.length) { $('#notice').hidden = false; $('#notice').replaceChildren(el('span', {}, wide)); }
  if (state.found) {
    const { missing, keywords } = state.found;
    if (missing.length || rows.length < 5) {
      $('#notice').hidden = false;
      $('#notice').replaceChildren(wide && el('span', {}, wide) || '', el('span', {}, missing.length ? `못 찾은 키워드: ${missing.join(', ')}` : '맞는 영상이 5개보다 적어요.'),
        ...(missing.length ? missing : keywords).map((k) => el('a', { class: 'btn', target: '_blank', rel: 'noopener', href: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(k + ' 광고') }, `유튜브에서 '${k}' 찾기`)),
        el('button', { type: 'button', onclick: () => runSearch(state.query, true) }, '모두의 기록에서 찾기'));
    }
  }
}
const find = () => call('GET', `search?mode=${state.mode}&q=` + encodeURIComponent(state.query));
const runSearch = guard(async (q, everyone) => {
  $('#q').value = q; state.query = q.trim();
  if (together.isPage() || everyone) { state.found = null; await together.find(); render(); scrollTo(0, 0); return; }
  state.found = state.query ? await find() : null;
  if (state.found && !state.found.keywords.length) state.found = null;
  render();
});
document.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => { state.mode = b.dataset.mode; remember(); runSearch($('#q').value); }; });
document.querySelectorAll('[data-kind]').forEach((b) => { b.onclick = () => { state.kind = b.dataset.kind; render(); }; });

const together = setupSocial({
  net, state, render, runSearch, signedOut: loginForm,
  // 내 파일은 링크가 없어 나눌 수 없다
  scenes: () => state.refs.filter((r) => r.kind !== 'file').flatMap((r) => r.scenes.map((s) => ({ key: s.id, kind: r.kind, videoId: r.videoId, title: r.title, poster: r.poster, start: s.start, tags: s.tags, mood: s.mood, memo: s.memo, image: s.thumb && '/thumbs/' + s.thumb }))),
  keep: async (scene, from) => { const boards = await chooseBoards(state.boards); if (!boards) return null; const r = await call('POST', 'keep', { scene, from, boards }); await refresh(); if (boards.length) syncSoon(); return r; },
  posted: () => { if ($('#viewer').open) $('#viewer').close(); },
  logout: async () => { await net('POST', 'logout'); state.signedIn = false; state.sync = await call('GET', 'sync'); await together.go('feed'); },
});
function loginForm() {
  if (!state.site) return el('div', { class: 'panel' }, el('p', {}, '함께 보기는 아직 열리지 않았어요. 열리면 여기에서 로그인할 수 있어요.'));
  const form = el('form', { class: 'fields panel' }, el('h2', {}, 'PICKUT 계정으로 로그인'), el('p', { class: 'meta' }, '로그인해도 내 서랍의 영상과 메모는 이 Mac에만 있어요. 직접 올린 글만 다른 사람에게 보여요. 보드는 원할 때만 웹과 맞출 수 있어요.'),
    el('label', {}, '이메일', el('input', { name: 'email', type: 'email', required: true, autocomplete: 'username' })),
    el('label', {}, '비밀번호', el('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })),
    el('p', { class: 'error', role: 'alert' }), el('button', { type: 'submit', class: 'solid' }, '로그인'),
    el('p', { class: 'meta' }, '계정이 없다면 ', el('a', { href: state.site, target: '_blank', rel: 'noopener' }, '체험을 신청해 주세요'), '.'));
  onSubmit(form, async (v) => { await net('POST', 'login', { email: v.email, key: await passwordKey(v.email, v.password) }); state.signedIn = true; state.sync = await call('GET', 'sync'); await together.go(state.page); syncSoon(0); if (!state.folders.length && !state.refs.length) openLocal(); });
  return form;
}
let poll;
async function refresh() {
  const [lib, f] = await Promise.all([call('GET', 'library'), call('GET', 'folders')]);
  state.refs = lib.refs; state.boards = lib.boards; state.folders = f.folders; state.left = f.left; state.files = f.files; state.share = f.share;
  if (together.isPage()) renderNav(); // 재생 중인 영상과 쓰던 댓글을 지우지 않는다
  else { if (state.query) state.found = await find(); render(); }
  if ($('#viewer').open && !scanning && state.tab === 'cuts' && refOf(state.refId)) { // 열어 둔 창에도 분석 결과를 바로 보여 준다
    state.sceneId = refOf(state.refId).scenes.some((s) => s.id === state.sceneId) ? state.sceneId : refOf(state.refId).scenes[0]?.id || null;
    renderViewer();
  }
  clearTimeout(poll);
  // 폴더의 영상은 많고 오래 걸리므로 천천히 묻는다
  if (state.refs.some((r) => r.status === 'analyzing' && !r.path)) poll = setTimeout(guard(refresh), 300);
  else if (state.left || state.share.left || state.folders.some((x) => x.scanning)) poll = setTimeout(guard(refresh), 3000);
}

let peekTimer;
/** 훑어보기가 끝날 때까지 남은 개수만 묻고, 끝나면 목록을 새로 그린다 */
async function watchPeek() {
  clearTimeout(peekTimer);
  const { left } = await call('GET', 'peek'), before = state.peeking;
  state.peeking = left;
  if (left) { if (left !== before) renderNav(); peekTimer = setTimeout(() => watchPeek().catch(() => {}), 2000); } else if (before) { await refresh(); syncSoon(300); }
}

// ---------- 폴더 ----------
const folderNow = () => state.folders.find((f) => 'folder:' + f.id === state.page) || (state.page === 'folder:files' && state.files.count ? { id: 'files', name: '직접 넣은 영상', ...state.files } : undefined);
async function connectFolder() {
  toast('열린 창에서 폴더를 골라 주세요');
  const r = await call('POST', 'folders', {});
  if (r.canceled) return false;
  together.reset(); state.query = ''; state.found = null; state.kind = ''; $('#q').value = ''; state.page = 'folder:' + r.folder.id;
  await refresh(); scrollTo(0, 0);
  const n = folderNow()?.count || 0;
  toast(n ? `영상 ${n}개를 찾았어요. AI가 하나씩 분석해요` : '폴더를 연결했어요. 영상을 넣으면 저절로 정리돼요');
  return true;
}
/** 이 Mac에 있는 것을 가져오는 두 가지 길: 영상 폴더, 링크 모음 파일 */
function openLocal() {
  const way = (id, title, text, run) => el('button', { type: 'button', class: 'way', id, onclick: async (e) => { const b = e.currentTarget; b.disabled = true; err.textContent = ''; try { if (await run() !== false) box.close(); } catch (x) { err.textContent = x.message; } b.disabled = false; } }, el('b', {}, title), el('span', {}, text));
  const err = el('p', { class: 'error', role: 'alert' });
  const box = el('dialog', { class: 'small local', 'aria-label': '로컬 연결', onclose: () => box.remove() }, el('div', { class: 'fields sheet-in' },
    el('div', { class: 'local-head' }, el('h2', {}, '로컬 연결'), el('button', { type: 'button', class: 'close-x', 'aria-label': '닫기', title: '닫기', onclick: () => box.close() }, '×')),
    way('way-folder', '폴더 연결', '고른 폴더의 영상을 찾아 AI가 장면을 나누고 키워드를 붙여요. 원본은 옮기거나 고치지 않고, 인터넷으로 보내지도 않아요.', connectFolder),
    way('way-links', '링크 모음 업로드', '메모장(txt)이나 표(csv)에 모아 둔 유튜브·비메오 링크를 한 번에 서랍에 넣어요. 곁에 적은 메모도 함께 가져와요.', () => $('#link-files').click()), err));
  document.body.append(box); box.showModal();
}
$('#add-local').onclick = openLocal;
$('#edit-folder').onclick = () => {
  const f = folderNow(), files = f.id === 'files', more = [f.cloudOnly && `iCloud에만 있어 건너뛴 영상 ${f.cloudOnly}개.`, f.blocked && `권한이 없어 보지 못한 곳 ${f.blocked}개.`, f.full && '영상이 너무 많아 2만 개까지만 올렸어요.'].filter(Boolean).join(' ');
  const web = guard(async () => {
    if (!f.web && !(state.sync?.on && state.sync.signedIn)) { box.close(); toast('먼저 ‘웹에서도 보드 보기’를 켜 주세요'); return openSync(); }
    await call('PATCH', 'folders/' + f.id, { web: !f.web }); box.close(); await refresh(); toast(f.web ? '웹에서 이 영상들의 정보를 지우고 있어요' : '웹에 영상 정보를 보내고 있어요');
  });
  const cut = guard(async () => { if (!confirm(`'${f.name}' 폴더 연결을 끊을까요? 정리한 영상은 서랍에 남고, 원본 파일도 그대로예요.`)) return; await call('DELETE', 'folders/' + f.id); box.close(); state.page = 'all'; await refresh(); toast('폴더 연결을 끊었어요'); });
  const box = el('dialog', { class: 'small', 'aria-label': f.name, onclose: () => box.remove() }, el('div', { class: 'fields sheet-in' }, el('h2', {}, f.name),
    !files && el('p', { class: 'meta' }, `${f.path}. ${f.problem || '새 영상을 넣으면 저절로 정리돼요.'} ${more}`),
    el('h3', {}, f.web ? '웹에서도 찾는 중' : '웹에서도 찾기'),
    el('p', { class: 'meta' }, f.web ? '웹의 서랍에서도 찾을 수 있어요. 끄면 웹에 보낸 정보가 지워져요.' : '제목, 영상 길이, 장면 시간과 키워드, 넣은 보드 이름, 작은 대표 사진 한 장을 내 계정에 보내요. 나만 볼 수 있어요. 영상 파일, 파일 위치, 메모는 보내지 않아요. 공개 전 광고라면 제목과 사진도 보내도 되는지 먼저 확인해 주세요.'),
    el('div', { class: 'row-actions' }, el('button', { type: 'button', class: f.web ? '' : 'solid', onclick: web }, f.web ? '웹에서 끄기' : '웹에서도 찾기 켜기'), el('button', { type: 'button', onclick: () => box.close() }, '닫기'), !files && el('button', { type: 'button', class: 'danger end', onclick: cut }, '연결 끊기'))));
  document.body.append(box); box.showModal();
};

// ---------- 보드 ----------
function changeBoard(board) {
  const image = (r) => picture(r)?.src;
  editBoard({ name: board.name, warn: state.sync?.on ? ' 웹에서도 이 보드가 지워져요.' : '',
    videos: state.refs.map((r) => ({ key: r.id, title: r.title, image: image(r), on: r.boards.includes(board.id) })),
    save: async ({ name, add, remove }) => {
      if (name !== board.name) await call('PATCH', 'boards/' + board.id, { name });
      if (add.length || remove.length) await call('PATCH', `boards/${board.id}/items`, { add, remove });
      await refresh(); syncSoon();
    },
    drop: async () => { await call('DELETE', 'boards/' + board.id); if (state.page === board.id) state.page = 'all'; await refresh(); syncSoon(); } });
}
$('#edit-board').onclick = () => changeBoard(state.boards.find((b) => b.id === state.page));
let boardRef = null;
function openBoards(button, refId) {
  boardRef = refId;
  renderBoards();
  const menu = $('#board-menu'), r = button.getBoundingClientRect();
  ($('#viewer').open ? $('#viewer') : document.body).append(menu); // 열린 창 안에 있어야 눌린다
  menu.showPopover();
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(r.bottom + 6, innerHeight - menu.offsetHeight - 8)) + 'px';
}
function renderBoards() {
  const ref = refOf(boardRef);
  $('#board-list').replaceChildren(...state.boards.map((b) => el('label', {}, el('input', { type: 'checkbox', checked: ref.boards.includes(b.id), onchange: (e) => putBoard(b.id, e.target.checked) }), b.name)));
}
const putBoard = guard(async (id, on) => {
  const now = refOf(boardRef).boards.filter((x) => x !== id);
  await call('PATCH', 'refs/' + boardRef, { boards: on ? [...now, id] : now });
  await refresh(); renderBoards(); syncSoon();
  if ($('#viewer').open) renderViewer();
});
$('#board-form').onsubmit = guard(async (e) => {
  e.preventDefault();
  const { board } = await call('POST', 'boards', { name: $('#board-name').value });
  $('#board-name').value = '';
  state.boards.push(board);
  await putBoard(board.id, true);
});
$('#v-share').onclick = guard(async () => {
  if (state.signedIn) return together.compose('archive', { key: state.sceneId });
  $('#viewer').close(); await together.go('feed'); toast('로그인하면 이 장면을 올릴 수 있어요');
});
$('#v-board').onclick = (e) => openBoards(e.currentTarget, state.refId);

// ---------- 영상 창 ----------
let playing = null;
function play(ref, at) {
  const box = $('#player');
  if (ref.kind === 'file') {
    let v = box.querySelector('video');
    if (!v || playing !== ref.id) {
      v = el('video', { controls: true, playsInline: true, preload: 'metadata', src: ref.path ? '/local/' + ref.id : '/media/' + ref.file });
      v.addEventListener('error', () => toast(ref.missing ? '원본 파일을 찾지 못했어요. 옮겼거나 외장 디스크를 뺐을 수 있어요.' : '이 영상 형식은 브라우저에서 재생할 수 없어요. 키워드와 대표 사진은 그대로 쓸 수 있어요.'));
      box.replaceChildren(v);
    }
    v.currentTime = at + 0.01;
    v.play().catch(() => {});
  } else {
    const s = Math.floor(at);
    const src = ref.kind === 'youtube'
      ? `https://www.youtube.com/embed/${ref.videoId}?start=${s}&autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`
      : `https://player.vimeo.com/video/${ref.videoId}?autoplay=1#t=${s}s`;
    const frame = el('iframe', { src, title: ref.title, allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', referrerPolicy: 'strict-origin-when-cross-origin' });
    box.replaceChildren(frame);
    if (!ref.duration) lengthOf(frame, ref.kind, guard(async (n) => { await call('PATCH', 'refs/' + ref.id, { duration: n }); const r = refOf(ref.id); if (r) r.duration = n; if (state.refId === ref.id && !scanning) { drawSpots(); if (!r.scenes.length) renderViewer(); } }));
  }
  playing = ref.id;
}
/** 검색한 말이 나오는 때. 누르면 그때부터 재생한다 */
function drawSpots() {
  const ref = refOf(state.refId);
  $('#v-spots').replaceChildren(...[spotBar(spotsIn(ref), { waiting: !ref.duration, go: (t) => { const s = ref.scenes.find((x) => x.start === t); if (s) { state.sceneId = s.id; renderViewer(); } play(ref, t); } })].filter(Boolean));
}
function openViewer(refId, sceneId, at) {
  const ref = refOf(refId);
  if (state.refId !== refId) state.tab = 'cuts';
  state.refId = refId;
  const scene = ref.scenes.find((s) => s.id === sceneId) || ref.scenes[0];
  state.sceneId = scene?.id || null;
  $('#v-why').value = ref.why;
  renderViewer();
  if (!$('#viewer').open) $('#viewer').showModal();
  $('#scene-panel [aria-current]')?.scrollIntoView({ block: 'nearest' });
  drawSpots();
  play(ref, at ?? scene?.start ?? 0);
}
/** 컷 아래 글. 검색어에 맞은 컷은 찾은 말에 형광펜을 칠한다 */
function sceneText(s, terms) {
  const tags = s.tags.join(', ');
  return [el('p', {}, marked(s.memo || tags || '키워드 없음', terms)),
    s.memo && tags && el('p', { class: 'meta' }, marked(tags, terms)),
    s.text.length > 0 && el('p', { class: 'meta' }, marked(s.text.join(' / '), terms))];
}
/** 공개 사진마다 대략 언제인지와 키워드 */
const partRows = (ref, terms) => ref.duration > 0 && (ref.peek.parts || []).filter(([p, t]) => p != null && t.length).map(([p, tags]) => el('div', { class: 'moment' }, el('button', { type: 'button', onclick: () => play(ref, timeOf({ part: p }, ref.duration).t) }, label(timeOf({ part: p }, ref.duration))), el('p', { class: 'meta' }, marked(tags.join(', '), terms))));
/** 아직 장면이 없는 링크 영상: AI가 공개 사진만 보고 붙인 키워드 */
function peekNote(ref) {
  if (!ref.peek?.shots) return [];
  const terms = (state.found && visible().find((r) => r.ref === ref)?.terms) || [];
  return [el('div', { class: 'peek' }, el('h3', {}, 'AI가 훑어본 키워드'), groupList([...ref.peek.tags, ...ref.peek.moods], terms), partRows(ref, terms),
    ref.peek.text.length > 0 && el('p', { class: 'meta' }, '화면 글자: ', marked(ref.peek.text.join(' / '), terms)),
    el('p', { class: 'meta' }, `공개된 사진 ${ref.peek.shots}장만 본 것이라 틀리거나 빠진 것이 있어요. 정확한 시간과 나머지 장면까지 보려면 ‘재생하며 분석’을 눌러 주세요.`))];
}
function renderViewer() {
  const ref = refOf(state.refId);
  $('#v-title').textContent = ref.title;
  $('#v-source').textContent = ref.source;
  const boards = state.boards.filter((b) => ref.boards.includes(b.id));
  $('#v-board').textContent = boards.length ? '저장됨: ' + boards.map((b) => b.name).join(', ') : '보드에 저장';
  $('#v-board').classList.toggle('on', boards.length > 0);
  const scene = ref.scenes.find((s) => s.id === state.sceneId);
  $('#v-link').hidden = !ref.link;
  if (ref.link) $('#v-link').href = ref.kind === 'youtube' ? `${ref.link}&t=${Math.floor(scene?.start || 0)}s` : ref.link;
  $('#v-share').hidden = ref.kind === 'file' || !scene;
  $('#add-capture').hidden = $('#scan').hidden = ref.kind === 'file';
  $('#scan').disabled = ref.status === 'analyzing';
  $('#re-analyze').hidden = ref.kind !== 'file';
  $('#re-analyze').disabled = ref.status === 'analyzing' || ref.missing;
  $('#reveal').hidden = ref.kind !== 'file' || ref.missing;
  document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === state.tab)));
  const panel = $('#scene-panel'), top = panel.firstChild?.scrollTop || 0;
  if (!scene) panel.replaceChildren(...peekNote(ref), el('p', { class: ref.error ? 'error' : 'meta' }, ref.error || (ref.status === 'analyzing' ? 'AI가 영상을 보고 있어요. 끝나면 장면이 나와요.' : ref.status === 'waiting' ? '분석할 차례를 기다리고 있어요.' : '아직 장면이 없어요. ' + (ref.kind === 'file' ? '직접 적어 주세요.' : '‘재생하며 분석’을 누르면 AI가 채워요.'))));
  else if (state.tab === 'edit') panel.replaceChildren(sceneForm(ref, scene));
  else {
    const { hits, terms } = (state.found && visible().find((r) => r.ref === ref)) || { hits: new Set(), terms: [] };
    panel.replaceChildren(el('div', { class: 'big' }, ref.scenes.map((s, i) => {
      const b = cutButton(ref, s, i + 1, hits.has(s.id), sceneText(s, hits.has(s.id) ? terms : []));
      if (s.id === scene.id) b.setAttribute('aria-current', 'true');
      return b;
    })));
    panel.firstChild.scrollTop = top;
  }
}
document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { state.tab = b.dataset.tab; renderViewer(); }; });
async function copy(text) {
  await navigator.clipboard.writeText(text);
  toast('복사했어요: ' + text.split('\n')[0]);
}
function sceneForm(ref, scene) {
  const tags = el('textarea', { rows: 2, value: scene.tags.join(', ') });
  const mood = el('input', { value: scene.mood });
  const at = el('input', { value: time(scene.start) });
  const memo = el('textarea', { rows: 3, value: scene.memo, placeholder: '어떤 장면인가요?' });
  const save = guard(async (e) => {
    e.preventDefault();
    const body = { tags: tags.value.split(/[,，]/), mood: mood.value, memo: memo.value, confirmed: true };
    if (at.value !== time(scene.start)) body.start = parseTime(at.value);
    await call('PATCH', 'scenes/' + scene.id, body);
    await refresh(); renderViewer(); toast('확인하고 저장했어요');
  });
  const note = scene.confirmed ? '확인한 장면이에요.' : scene.by === 'ai' ? 'AI가 붙인 키워드예요. 틀린 것을 고치고 확인해 주세요.' : '생각노트의 참고 시간이에요. 맞는지 확인해 주세요.';
  return el('form', { class: 'fields', onsubmit: save },
    el('p', { class: 'state' + (scene.confirmed ? '' : ' wait') }, note),
    el('label', {}, '키워드 (쉼표로 나누고, 대표 장면을 맨 앞에)', tags),
    tagPicker(tags),
    el('div', { class: 'two' }, el('label', {}, '분위기', mood), el('label', {}, '시작 시간', at)),
    el('label', {}, '메모', memo),
    scene.text.length > 0 && el('p', { class: 'meta' }, '화면 속 글자: ' + scene.text.join(' / ')),
    el('div', { class: 'row-actions' },
      el('button', { type: 'submit', class: 'solid' }, scene.confirmed ? '저장' : '확인하고 저장'),
      el('button', { type: 'button', class: 'danger', onclick: guard(async () => {
        if (!confirm(`${time(scene.start)} 장면을 지울까요? 되돌릴 수 없어요.`)) return;
        await call('DELETE', 'scenes/' + scene.id); await refresh();
        state.sceneId = refOf(ref.id).scenes[0]?.id || null; renderViewer();
      }) }, '장면 지우기')),
    el('div', { class: 'names' },
      ...[['제안 파일 이름', fileName(scene)], ['제안 폴더 이름', folderName(scene)]].map(([k, v]) => el('div', {}, el('p', {}, el('span', {}, k), el('code', {}, v)), el('button', { type: 'button', 'aria-label': k + ' 복사', onclick: guard(() => copy(v)) }, '복사'))),
      ref.link && el('button', { type: 'button', onclick: guard(() => copy(`${ref.title} (${ref.source})\n${$('#v-link').href}\n${scene.memo}`.trim())) }, '제목·링크·메모 복사')));
}

// ---------- 링크 모음 ----------
const isList = (f) => /\.(txt|csv|tsv)$/i.test(f.name);
/** 파일을 읽어 무엇이 들어갈지 먼저 보여 주고, 확인하면 넣는다 */
const importLinks = guard(async (files) => {
  const read = await Promise.all(files.map(async (f) => { if (f.size > 5e6) throw new Error(`${f.name}이(가) 너무 커요. 5MB보다 작게 나눠 주세요.`); return readLinks(decode(await f.arrayBuffer()), f.name); }));
  const all = new Map(); for (const x of read.flatMap((r) => r.items)) if (!all.has(x.kind + x.videoId)) all.set(x.kind + x.videoId, x);
  const items = [...all.values()], other = read.flatMap((r) => r.other), have = items.filter((x) => state.refs.some((r) => r.kind === x.kind && r.videoId === x.videoId)).length, memos = items.filter((x) => x.memo).length;
  if (!items.length) throw new Error(other.length ? '유튜브나 비메오 링크가 없어요. 지금은 두 곳의 링크만 넣을 수 있어요.' : '파일에서 링크를 찾지 못했어요. 엑셀 파일은 CSV로 저장해서 올려 주세요.');
  if (items.length > MOST) throw new Error(`링크가 ${items.length.toLocaleString('ko')}개예요. 한 번에 ${MOST.toLocaleString('ko')}개까지 넣을 수 있으니 파일을 나눠 주세요.`);
  const base = files[0].name.replace(/\.[^.]+$/, '').normalize('NFC').slice(0, 40), name = el('input', { name: 'newBoard', value: base, maxLength: 40, autocomplete: 'off', 'aria-label': '새 보드 이름' });
  const pick = el('select', { name: 'board' }, el('option', { value: '' }, '서랍에만 넣기'), el('option', { value: 'new' }, '새 보드 만들기'), state.boards.map((b) => el('option', { value: b.id }, b.name))), named = el('label', { hidden: true }, '새 보드 이름', name);
  pick.onchange = () => { named.hidden = pick.value !== 'new'; };
  const form = el('form', { class: 'fields' }, el('h2', {}, `링크 ${items.length}개를 찾았어요`),
    el('ul', { class: 'found' }, [have < items.length ? `새로 넣을 영상 ${items.length - have}개` : '모두 이미 서랍에 있어요', have > 0 && have < items.length && `이미 서랍에 있는 영상 ${have}개`, memos > 0 && `곁에 적은 메모 ${memos}개는 ‘저장 이유’로 가져와요`].filter(Boolean).map((t) => el('li', {}, t))),
    other.length > 0 && el('details', {}, el('summary', {}, `넣을 수 없는 링크 ${other.length}개`), el('p', { class: 'meta' }, '유튜브와 비메오의 영상 링크만 넣을 수 있어요.'), el('ul', { class: 'urls' }, other.slice(0, 200).map((u) => el('li', {}, u)))),
    el('label', {}, '어디에 넣을까요?', pick), named, state.sync?.on && el('p', { class: 'meta' }, '보드에 넣은 영상은 웹에서도 보여요.'),
    el('p', { class: 'error', role: 'alert' }), el('div', { class: 'row-actions' }, el('button', { type: 'submit', class: 'solid' }, '서랍에 넣기'), el('button', { type: 'button', onclick: () => box.close() }, '취소')));
  const box = el('dialog', { class: 'small', 'aria-label': '링크 모음 업로드', onclose: () => box.remove() }, form);
  onSubmit(form, async (v) => {
    const r = await call('POST', 'links', { items, ...(v.board === 'new' ? { newBoard: v.newBoard } : { board: v.board }) });
    box.close(); document.querySelector('.local')?.close();
    together.reset(); state.query = ''; state.found = null; state.kind = ''; $('#q').value = ''; state.page = r.board?.id || 'all';
    await refresh(); await watchLinks();
  });
  document.body.append(box); box.showModal();
});
$('#link-files').onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) importLinks(f); };
let linkTimer;
/** 다 넣을 때까지 지켜보며 들어온 영상을 바로 보여 준다 */
async function watchLinks() {
  clearTimeout(linkTimer);
  const before = state.links; state.links = (await call('GET', 'links')).job;
  if (!state.links) return before && renderNav();
  if (JSON.stringify(before) !== JSON.stringify(state.links)) await refresh();
  if (state.links.left) { linkTimer = setTimeout(() => watchLinks().catch(() => {}), state.links.waiting ? 15000 : 1500); return; }
  const { added, had, failed } = state.links;
  if (before?.left || !failed.length) toast(`영상 ${added}개를 넣었어요${had ? `. ${had}개는 이미 있었어요` : ''}${failed.length ? `. ${failed.length}개는 넣지 못했어요` : ''}`);
  if (!failed.length) { await call('DELETE', 'links'); state.links = null; renderNav(); }
  if (before?.left) { watchPeek(); syncSoon(); }
}
function linkRow() {
  const j = state.links;
  if (!j) return null;
  if (j.left) return el('p', { class: 'meta' }, j.waiting ? `인터넷을 기다리고 있어요. 링크 ${j.left}개가 남았어요.` : `링크 모음을 넣는 중이에요. ${j.total}개 중 ${j.total - j.left}개를 확인했어요.`);
  return j.failed.length ? el('div', { class: 'nav-row sync' }, el('button', { type: 'button', class: 'nav wait', onclick: showFailed }, el('span', {}, `넣지 못한 링크 ${j.failed.length}개 보기`))) : null;
}
function showFailed() {
  const list = state.links.failed;
  const box = el('dialog', { class: 'small', 'aria-label': '넣지 못한 링크', onclose: () => box.remove() }, el('div', { class: 'fields sheet-in' }, el('h2', {}, `넣지 못한 링크 ${list.length}개`), el('p', { class: 'meta' }, '비공개이거나 지워졌거나, 다른 곳에서 재생하지 못하게 막은 영상이에요.'),
    el('ul', { class: 'urls' }, list.map((x) => el('li', {}, el('a', { href: x.link, target: '_blank', rel: 'noopener' }, x.link), x.memo && ` ${x.memo}`))),
    el('div', { class: 'row-actions' }, el('button', { type: 'button', onclick: guard(() => copy(list.map((x) => [x.link, x.memo].filter(Boolean).join(' ')).join('\n'))) }, '목록 복사'), el('button', { type: 'button', class: 'solid', onclick: guard(async () => { await call('DELETE', 'links'); state.links = null; box.close(); renderNav(); }) }, '확인했어요'))));
  document.body.append(box); box.showModal();
}

// ---------- 넣기 ----------
const upload = guard(async (all) => {
  const lists = all.filter(isList), files = all.filter((f) => !isList(f));
  if (lists.length) importLinks(lists);
  for (const f of files) {
    toast(`${f.name} 넣는 중`);
    await call('POST', 'upload?name=' + encodeURIComponent(f.name), f);
    together.reset(); state.query = ''; state.found = null; state.page = 'all'; state.kind = ''; $('#q').value = '';
    await refresh();
  }
});
$('#add-file').onclick = () => $('#file').click();
$('#file').onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; upload(f); };
let depth = 0, inside = false;
addEventListener('dragstart', () => { inside = true; });
addEventListener('dragend', () => { inside = false; });
const hasFiles = (e) => !inside && e.dataTransfer?.types.includes('Files') && !document.querySelector('dialog[open]');
addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; $('#drop').hidden = false; } });
addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('#drop').hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); depth = 0; $('#drop').hidden = true; if (hasFiles(e)) upload([...e.dataTransfer.files]); });

function formDialog(form, work) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]'), err = form.querySelector('.error');
    err.textContent = ''; btn.disabled = true;
    try { await work(); form.closest('dialog').close(); } catch (x) { err.textContent = x.message; }
    btn.disabled = false;
  });
}
$('#add-link').onclick = () => { $('#link-form').reset(); $('#link-form .error').textContent = ''; $('#link-dialog').showModal(); };
formDialog($('#link-form'), async () => {
  const r = await call('POST', 'refs', { link: $('#l-link').value, why: $('#l-why').value });
  await refresh(); watchPeek();
  toast(r.existed ? '이미 있는 영상이라 그 영상을 열었어요' : '추가했어요. ‘재생하며 분석’을 눌러 보세요');
  openViewer(r.ref.id);
});

// 링크 영상: 한 번 재생하면서 컷을 읽는다
let scanning = null;
$('#scan').onclick = guard(async () => {
  const ref = refOf(state.refId), stream = await askScreen(), stop = { now: false, cancel: false };
  scanning = stop;
  const s = ref.kind === 'youtube'
    ? `https://www.youtube.com/embed/${ref.videoId}?autoplay=1&mute=1&controls=0&disablekb=1&rel=0&iv_load_policy=3&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`
    : `https://player.vimeo.com/video/${ref.videoId}?autoplay=1&muted=1&title=0&byline=0&portrait=0&api=1`;
  const frame = el('iframe', { src: s, title: ref.title, allow: 'autoplay; encrypted-media', referrerPolicy: 'strict-origin-when-cross-origin' });
  const viewer = $('#viewer');
  viewer.classList.add('scanning'); $('#scan-bar').hidden = false; $('#scan-fill').style.width = '0';
  viewer.scrollTop = 0; playing = null;
  $('#player').replaceChildren(frame);
  try {
    const result = await scan({ ref, stream, frame, stop, onProgress: ({ t, duration, waiting }) => {
      $('#scan-text').textContent = waiting ? '영상이 나오길 기다리고 있어요. 광고가 먼저 나올 수 있어요.' : `영상을 보고 있어요 ${time(t)}${duration ? ' / ' + time(duration) : ''}. 끝날 때까지 이 화면을 그대로 두세요.`;
      $('#scan-fill').style.width = duration ? `${Math.min(100, t / duration * 100)}%` : '0';
    } });
    if (!result) return;
    $('#scan-text').textContent = '컷을 다 읽었어요. AI에게 넘기는 중이에요.';
    await call('POST', `refs/${ref.id}/scan`, result);
    toast(`컷 ${result.scenes.length}개를 읽었어요. AI가 키워드를 붙이고 있어요`);
    await refresh();
  } finally {
    scanning = null;
    viewer.classList.remove('scanning'); $('#scan-bar').hidden = true;
    if (viewer.open && state.refId === ref.id) { $('#player').replaceChildren(); state.tab = 'cuts'; renderViewer(); }
  }
});
$('#scan-stop').onclick = () => { if (scanning) scanning.now = true; };
$('#scan-cancel').onclick = () => { if (scanning) scanning.cancel = true; };

let captureFiles = [];
$('#add-capture').onclick = () => $('#captures').click();
$('#captures').onchange = (e) => {
  captureFiles = [...e.target.files].map((file) => {
    const m = /^(?:(\d{1,2})[-_.])?(\d{1,2})[-_.]([0-5]\d)$/.exec(file.name.replace(/\.[^.]+$/, ''));
    return { file, input: el('input', { value: m ? time(Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3])) : '', placeholder: '0:16', required: true, 'aria-label': file.name + ' 시간' }) };
  });
  e.target.value = '';
  if (!captureFiles.length) return;
  $('#capture-form .error').textContent = '';
  $('#capture-rows').replaceChildren(...captureFiles.map((c) => el('div', { class: 'cap-row' }, el('span', { title: c.file.name }, c.file.name), c.input)));
  $('#capture-dialog').showModal();
};
formDialog($('#capture-form'), async () => {
  const jobs = captureFiles.map((c) => ({ c, t: parseTime(c.input.value) }));
  for (const { c, t } of jobs) {
    const r = await call('POST', `refs/${state.refId}/captures?t=${t}&name=${encodeURIComponent(c.file.name)}`, c.file);
    state.sceneId = r.scene.id; state.tab = 'edit';
    captureFiles = captureFiles.filter((x) => x !== c); // 중간에 실패해도 다시 누르면 남은 것만 넣는다
    c.input.closest('.cap-row').remove();
    await refresh(); renderViewer();
  }
  toast('캡처를 분석했어요. 키워드를 확인해 주세요');
});
$('#add-scene').onclick = guard(async () => {
  const v = $('#player video');
  const r = await call('POST', `refs/${state.refId}/scenes`, { start: v ? Math.round(v.currentTime * 10) / 10 : 0, tags: [] });
  state.sceneId = r.scene.id; state.tab = 'edit'; await refresh(); renderViewer();
  $('#scene-panel textarea').focus();
  toast('빈 장면을 만들었어요. 시작 시간과 키워드를 적어 주세요');
});
$('#re-analyze').onclick = guard(async () => { await call('POST', `refs/${state.refId}/analyze`); $('#viewer').close(); await refresh(); });
$('#reveal').onclick = guard(() => call('POST', `refs/${state.refId}/reveal`));
$('#ref-form').onsubmit = guard(async (e) => { e.preventDefault(); await call('PATCH', 'refs/' + state.refId, { why: $('#v-why').value }); await refresh(); toast('저장 이유를 저장했어요'); });
$('#del-ref').onclick = guard(async () => {
  const ref = refOf(state.refId);
  if (!confirm(`'${ref.title}'과 장면 ${ref.scenes.length}개를 지울까요? 되돌릴 수 없어요.${state.sync?.on && ref.link && ref.boards.length ? ' 웹의 보드에서도 빠져요.' : ''}${ref.kind === 'file' ? (ref.path ? ' 원본 파일은 그대로 남고, 폴더를 다시 훑어도 올라오지 않아요.' : ' 앱에 복사된 영상만 지워지고 원래 파일은 남아요.') : ''}`)) return;
  await call('DELETE', 'refs/' + ref.id); $('#viewer').close(); await refresh(); syncSoon();
});

document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
$('#viewer').addEventListener('close', () => { if (scanning) scanning.cancel = true; $('#player').replaceChildren(); playing = null; });
$('#search').onsubmit = (e) => { e.preventDefault(); runSearch($('#q').value); };
$('#q').addEventListener('input', () => { if (!$('#q').value) runSearch(''); });
$('#home').onclick = () => { state.kind = ''; state.page = 'all'; runSearch(''); };
// ---------- 튜토리얼 ----------
/** 지금 서랍에 든 영상으로 직접 해 보게 한다. 비어 있으면 넣는 법부터 알려 준다 */
function teach() {
  const viewer = $('#viewer'), hit = () => { const l = [...document.querySelectorAll('.card:has(.note.hit)')]; return l.find((c) => /\d:\d\d/.test(c.querySelector('.note.hit').textContent)) || l[0]; }, local = () => document.querySelector('.local[open]');
  const close = () => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); };
  const known = state.refs.flatMap((r) => (r.peek?.parts || []).filter(([p]) => p != null).flatMap(([, t]) => t).concat(r.scenes.flatMap((s) => s.tags))), word = ['꽃', '노을', '바다', '강아지', '아이', '자동차', '하늘'].find((w) => known.includes(w)) || known.find((t) => t.length > 1);
  const steps = [
    { title: 'PICKUT에 오신 것을 환영해요', text: '모아 둔 영상에서 원하는 장면을 말로 찾는 앱이에요. 1분만 함께 눌러 볼까요?', next: '시작하기', enter: () => { close(); openPage('all'); runSearch(''); } },
    { title: '한 번에 가져오기', text: '이 Mac에 있는 것을 가져오는 곳이에요. ‘로컬 연결’을 눌러 보세요.', at: () => $('#add-local'), wait: () => Boolean(local()) },
    { title: '폴더 연결', text: '영상이 든 폴더를 고르면 AI가 장면을 나누고 키워드를 붙여요. 원본은 그대로 있어요.', at: () => $('#way-folder') },
    { title: '링크 모음 업로드', text: '메모장이나 표에 모아 둔 유튜브·비메오 링크를 한 번에 넣어요. 곁에 적은 메모도 가져와요.', at: () => $('#way-links'), leave: () => local()?.close() },
    { title: '하나씩 넣기', text: '영상 하나, 링크 하나만 넣을 때는 이 두 버튼을 쓰세요. 파일을 화면에 끌어다 놓아도 돼요.', at: () => $('#add-link') },
    ...(word ? [
      { title: '장면을 말로 찾기', text: `‘${word}’을(를) 적고 검색해 보세요. 비슷한 말로 적어도 찾아요.`, at: () => $('#search'), enter: () => $('#q').focus(), wait: () => Boolean(state.found && document.querySelector('.card')), auto: () => runSearch(word) },
      { title: '장면 열어 보기', text: '빨간 표시가 찾은 장면이에요. 시간을 알면 몇 초인지도 나와요. 카드를 눌러 보세요.', at: () => hit() || document.querySelector('.card'), wait: () => viewer.open },
      { title: '키워드 고치기', text: 'AI가 놓친 것은 여기서 고쳐요. 성별, 관계, 분위기처럼 AI가 모르는 말도 눌러서 붙일 수 있어요.', at: () => document.querySelector('.v-right [data-tab=edit]') },
      { title: '창 닫기', text: '다 봤으면 ×를 눌러 닫아요.', at: () => viewer.querySelector('.close-x'), wait: () => !viewer.open },
    ] : [{ title: '장면을 말로 찾기', text: '영상을 넣은 뒤 ‘노을’이나 ‘강아지’처럼 적으면, 그 장면이 몇 초에 나오는지 알려 줘요.', at: () => $('#search') }]),
    { title: '보드로 묶기', text: '프로젝트나 분야별로 영상을 묶을 수 있어요. 영상을 열고 ‘보드에 저장’을 누르면 여기에 모여요.', at: () => [...document.querySelectorAll('#nav h3')].find((n) => n.textContent === '보드') },
    state.site && { title: '웹에서도 보기', text: '켜 두면 보드를 다른 컴퓨터의 웹에서도 볼 수 있어요. 켜기 전에는 아무것도 보내지 않아요.', at: () => document.querySelector('.sync') },
    { title: '이제 다 배웠어요', text: state.refs.length ? '언제든 왼쪽 아래의 ‘사용 가이드’에서 다시 볼 수 있어요.' : '가지고 있는 영상 폴더나 링크 모음부터 넣어 볼까요?', enter: () => { close(); runSearch(''); },
      actions: [state.refs.length ? { label: '시작하기' } : { label: '로컬 연결 열기', run: openLocal }, state.site && { label: '연습용 서랍 열기', run: () => open(state.site + '/demo#tour', '_blank', 'noopener') }].filter(Boolean) },
  ].filter(Boolean);
  tour(steps);
}
/** 확장 프로그램의 'PICKUT에서 보기'로 열면 그 장면을 바로 보여 준다 */
function openFromAddress() {
  const [refId, sceneId, at] = location.hash.slice(1).split('/');
  if (!refId) return;
  if (refId === 'video') { // 웹에서 초수를 눌러 온 경우
    history.replaceState(null, '', location.pathname);
    const ref = refOf(sceneId), t = Math.max(0, Number(at) || 0);
    if (!ref) return toast('이 Mac의 서랍에 없는 영상이에요. 영상이 있는 Mac에서 열어 주세요.');
    if (together.isPage()) { together.reset(); state.page = 'all'; render(); }
    return openViewer(ref.id, ref.scenes.findLast((s) => s.start <= t + 0.01)?.id, t);
  }
  history.replaceState(null, '', location.pathname);
  if (refOf(refId)) openViewer(refId, sceneId);
}
addEventListener('hashchange', guard(async () => { await refresh(); openFromAddress(); }));
guard(async () => { Object.assign(state, await net('GET', 'site')); state.sync = await call('GET', 'sync'); const direct = location.hash.length > 1; await refresh(); openFromAddress(); if (!direct && firstTime()) teach(); syncSoon(0); watchPeek(); watchLinks().catch(() => {}); })();
