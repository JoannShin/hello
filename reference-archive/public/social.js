// 피드, 레퍼 구해요, 프로필 화면. 웹과 Mac 앱이 같은 파일을 쓴다.
import { $, askForm, el, guard, marked, onSubmit, parseTime, time, toast, words } from './ui.js';

export const posterOf = (s) => (s.kind === 'youtube' ? `https://i.ytimg.com/vi/${s.videoId}/hqdefault.jpg` : s.poster);
/** 사진을 누르면 그 자리에서 그 장면부터 재생한다 */
export function media(s) {
  const box = el('div', { class: 'media' }), start = Math.floor(s.start);
  box.append(el('button', { type: 'button', 'aria-label': `${s.title} ${time(s.start)}부터 재생`, onclick: () => {
    const src = s.kind === 'youtube' ? `https://www.youtube.com/embed/${s.videoId}?start=${start}&autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}` : `https://player.vimeo.com/video/${s.videoId}?autoplay=1#t=${start}s`;
    const frame = el('iframe', { src, title: s.title, allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', referrerPolicy: 'strict-origin-when-cross-origin' });
    box.replaceChildren(frame); s.playing?.(frame);
  } }, posterOf(s) && el('img', { src: posterOf(s), alt: '', loading: 'lazy' }), el('span', { class: 'play' }, `${time(s.start)} 장면 재생`)));
  return box;
}

/**
 * net: 온라인 서비스에 묻는 함수, scenes: 내 서랍의 장면 목록, keep: 장면을 내 서랍에 담는 함수,
 * signedOut: 로그인 전 화면, logout: 로그아웃, posted: 글을 올린 뒤 할 일
 */
export function setupSocial({ net, state, render, runSearch, scenes, keep, signedOut, logout, posted = () => {} }) {
  const EMPTY = { me: null, admin: false, users: [], posts: [], following: [], blocked: [], popular: [], more: false };
  let data = EMPTY, found = null, onlyFollowing = false, draft = null, problem = '', loading = false, turn = 0;
  const open = new Set(); // 댓글을 모두 펼친 글

  const isPage = () => ['feed', 'ask', 'me'].includes(state.page) || /^(user|post):/.test(state.page);
  const personId = () => (state.page === 'me' ? data.me : state.page.startsWith('user:') ? state.page.slice(5) : null);
  const user = (id) => data.users.find((u) => u.id === id) || { id, name: '알 수 없음', bio: '' };
  const ago = (iso) => { const m = Math.max(0, Math.floor((Date.now() - new Date(iso)) / 60000)); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : m < 43200 ? `${Math.floor(m / 1440)}일 전` : new Date(iso).toLocaleDateString('ko-KR'); };

  // ---------- 불러오기 ----------
  function address(before) {
    if (state.page.startsWith('post:')) return 'posts/' + state.page.slice(5);
    const q = new URLSearchParams();
    if (state.page === 'me') q.set('user', 'me'); else if (personId()) q.set('user', personId());
    else { q.set('kind', state.page === 'ask' ? 'ask' : 'archive'); if (onlyFollowing && state.page === 'feed') q.set('following', '1'); }
    if (before) q.set('before', before);
    return 'community?' + q;
  }
  /** 늦게 온 옛 대답이 새 화면을 덮지 않게, 마지막 요청의 대답만 쓴다 */
  async function fetchInto(path) {
    const mine = ++turn;
    loading = true; problem = '';
    let next, error;
    try { next = await net('GET', path); } catch (e) { error = e; }
    if (mine !== turn) return;
    loading = false;
    if (next) { data = { ...EMPTY, ...next }; found = next.found || null; } else { data = { ...EMPTY }; found = null; problem = error.status === 401 ? '' : error.message; }
  }
  const load = () => fetchInto(state.query ? searchPath() : address());
  const searchPath = () => 'search?' + new URLSearchParams({ q: state.query, ...(state.page === 'ask' ? { kind: 'ask' } : {}) });
  async function find() {
    if (state.page !== 'ask') state.page = 'feed';
    await load();
    if (found && !found.keywords.length) { state.query = ''; await load(); }
  }
  async function go(page) {
    state.page = page; state.query = ''; found = null; $('#q').value = ''; data = { ...data, posts: [], more: false }; loading = true;
    render(); scrollTo(0, 0);
    await load(); render();
  }
  /** 글 하나가 바뀌면 그 글만 다시 그린다. 재생 중인 다른 영상은 그대로 둔다 */
  function put(answer) {
    const post = answer.posts[0];
    data.users = [...data.users.filter((u) => !answer.users.some((x) => x.id === u.id)), ...answer.users];
    data.posts = data.posts.map((p) => (p.id === post.id ? post : p));
    document.querySelector(`[data-post="${post.id}"]`)?.replaceWith(card(post));
  }

  // ---------- 조각 ----------
  const nameButton = (id) => el('button', { type: 'button', class: 'name', onclick: guard(() => go(id === data.me ? 'me' : 'user:' + id)) }, user(id).name);
  const who = (id, when) => el('div', { class: 'who' },
    el('button', { type: 'button', class: 'face', 'aria-label': `${user(id).name} 프로필`, onclick: guard(() => go(id === data.me ? 'me' : 'user:' + id)) }, [...user(id).name][0]),
    el('div', {}, nameButton(id), el('p', { class: 'meta' }, ago(when))), id !== data.me && followButton(id));
  function followButton(id) {
    const on = data.following.includes(id);
    return el('button', { type: 'button', class: 'follow' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: guard(async () => {
      await net('PATCH', 'people/' + id, { follow: !on });
      data.following = on ? data.following.filter((x) => x !== id) : [...data.following, id]; render();
    }) }, on ? '팔로잉' : '팔로우');
  }
  const keepButton = (scene, from) => el('button', { type: 'button', class: 'keep', onclick: guard(async (e) => {
    const button = e.currentTarget; // 기다리는 동안 이벤트 정보가 사라진다
    const r = await keep(scene, `${user(from.user).name}: ${from.body}`);
    if (!r) return; // 담지 않고 닫음
    button.textContent = '담았어요'; button.disabled = true;
    toast(r.existed ? '이미 내 서랍에 있는 장면이에요' : '내 서랍에 담았어요');
  }) }, '내 서랍에 담기');
  const reportButton = (what) => el('button', { type: 'button', class: 'quiet', onclick: () => askForm({ title: '신고하기', note: '운영자가 직접 보고 확인해요. 글쓴이에게는 알리지 않아요.', submit: '신고', fields: [{ name: 'reason', label: '무엇이 문제인가요?', rows: 3, max: 500, placeholder: '예: 욕설이 있어요, 저작권 문제가 있어요' }], run: async (v) => { await net('POST', 'reports', { ...what, ...v }); toast('신고를 보냈어요'); } }) }, '신고');
  const chips = (tags) => tags.length > 0 && el('div', { class: 'tags' }, tags.map((t) => el('button', { type: 'button', onclick: () => runSearch(t, true) }, '#' + t)));

  function comment(post, c, terms) {
    const mine = c.user === data.me;
    return el('div', { class: 'comment' },
      el('p', {}, nameButton(c.user), ' ', ...marked(c.body, terms),
        (mine || data.admin) && el('button', { type: 'button', class: 'quiet', 'aria-label': '댓글 지우기', onclick: guard(async () => { if (!confirm('이 댓글을 지울까요?')) return; await net('DELETE', 'comments/' + c.id); put(await net('GET', 'posts/' + post.id)); }) }, '지우기'),
        !mine && reportButton({ comment: c.id })),
      c.scene && el('div', { class: 'attached' }, media(c.scene), el('div', {}, el('p', { class: 'film' }, c.scene.title), el('p', { class: 'meta' }, ...marked(c.scene.tags.join(', '), terms)), !mine && keepButton(c.scene, c))));
  }
  function card(post) {
    const hit = found?.results.find((r) => r.postId === post.id);
    const terms = hit ? [...new Set([...hit.via.filter((v) => v !== '메모'), ...found.keywords.flatMap((k) => k.split(/\s+/))])] : [];
    const s = post.scene, mine = post.user === data.me, all = open.has(post.id) || Boolean(found) || post.kind === 'ask' || state.page.startsWith('post:');
    const input = el('input', { placeholder: post.kind === 'ask' ? '이런 장면은 어때요?' : '댓글 달기', maxLength: 1000, autocomplete: 'off', 'aria-label': '댓글' });
    const n = el('article', { class: 'post' }, who(post.user, post.createdAt),
      post.kind === 'ask' && el('p', { class: 'asking' + (post.solved ? ' done' : '') }, post.solved ? '찾았어요' : '레퍼 구해요'),
      s && media(s),
      el('p', { class: 'body' }, ...marked(post.body, terms)),
      s && el('p', { class: 'meta film' }, `${s.title} · ${s.source}`),
      chips(post.tags),
      el('div', { class: 'row-actions' }, s && !mine && keepButton(s, post),
        mine && post.kind === 'ask' && el('button', { type: 'button', onclick: guard(async () => put(await net('PATCH', 'posts/' + post.id, { solved: !post.solved }))) }, post.solved ? '다시 구하기' : '찾았어요로 바꾸기'),
        (mine || data.admin) && el('button', { type: 'button', class: 'danger', onclick: guard(async () => { if (!confirm('이 글을 지울까요? 댓글도 함께 지워지고 되돌릴 수 없어요.')) return; await net('DELETE', 'posts/' + post.id); data.posts = data.posts.filter((p) => p.id !== post.id); render(); toast('글을 지웠어요'); }) }, '글 지우기'),
        !mine && reportButton({ post: post.id })),
      el('div', { class: 'comments' },
        (post.commentCount > post.comments.length || (!all && post.commentCount > 2)) && el('button', { type: 'button', class: 'quiet', onclick: guard(async () => { open.add(post.id); put(await net('GET', 'posts/' + post.id)); }) }, `댓글 ${post.commentCount}개 모두 보기`),
        (all ? post.comments : post.comments.slice(-2)).map((c) => comment(post, c, terms)),
        el('form', { onsubmit: guard(async (e) => { e.preventDefault(); const send = e.submitter; if (!input.value.trim()) return input.focus(); if (send) send.disabled = true; try { const r = await net('POST', `posts/${post.id}/comments`, { body: input.value }); open.add(post.id); put(r); } finally { if (send) send.disabled = false; } }) }, input,
          el('button', { type: 'button', onclick: () => compose('comment', { post, body: input.value }) }, '장면 붙이기'), el('button', { type: 'submit' }, '올리기'))));
    n.dataset.post = post.id;
    return n;
  }

  // ---------- 쓰기 ----------
  const f = {
    find: el('input', { type: 'search', placeholder: '내 서랍에서 찾기', autocomplete: 'off' }), scenes: el('div', { id: 'c-scenes' }),
    url: el('input', { placeholder: 'https://www.youtube.com/watch?v=…', autocomplete: 'off' }), at: el('input', { placeholder: '0:16', autocomplete: 'off' }),
    body: el('textarea', { id: 'c-body', rows: 4, maxLength: 2000 }), tags: el('input', { id: 'c-tags', placeholder: '예: 비, 밤, 택시', autocomplete: 'off' }),
    title: el('h2', { id: 'compose-title' }), label: el('span'), submit: el('button', { type: 'submit', class: 'solid' }), error: el('p', { class: 'error', role: 'alert' }),
  };
  const mineBox = el('div', { class: 'fields' }, el('label', {}, '내 서랍의 장면', f.find), f.scenes);
  const picker = el('div', { class: 'fields' }, mineBox, el('div', { class: 'link-row' }, el('label', {}, '영상 링크로 넣기', f.url), el('label', {}, '장면 시간', f.at)));
  const tagsRow = el('label', {}, '키워드 (쉼표로 나누기)', f.tags);
  const form = el('form', { class: 'fields' }, f.title, picker, el('label', {}, f.label, f.body), tagsRow, el('p', { class: 'meta' }, '영상 링크와 시간, 키워드, 여기에 적은 글만 올라가요.'), f.error,
    el('div', { class: 'row-actions' }, f.submit, el('button', { type: 'button', onclick: () => box.close() }, '취소')));
  const box = el('dialog', { id: 'compose', class: 'small', 'aria-labelledby': 'compose-title' }, form);
  document.body.append(box);

  function pickerDraw() {
    const all = scenes(), q = f.find.value.trim().toLowerCase();
    mineBox.hidden = !all.length;
    const list = all.filter((s) => !q || [s.title, s.memo, ...s.tags].join(' ').toLowerCase().includes(q)).slice(0, 60);
    f.scenes.replaceChildren(...(list.length ? list.map((s) => el('button', { type: 'button', class: 'cut', 'aria-pressed': String(draft.key === s.key), onclick: () => choose(s.key) },
      el('span', { class: 'frame' }, el('img', { src: s.image || posterOf(s), alt: '', loading: 'lazy' }), el('span', { class: 'no' }, time(s.start))),
      el('span', { class: 'pick-text' }, s.memo || s.tags.join(', ') || s.title))) : [el('p', { class: 'meta' }, '맞는 장면이 없어요.')]));
  }
  const tagsOf = (s) => [...new Set([...s.tags, s.mood].filter(Boolean))];
  function choose(key) {
    draft.key = draft.key === key ? null : key;
    const s = scenes().find((x) => x.key === draft.key);
    if (draft.key) f.url.value = f.at.value = '';
    if (!draft.typedTags) f.tags.value = s ? tagsOf(s).join(', ') : '';
    pickerDraw();
  }
  /** 서랍에서 고른 장면이나 붙여 넣은 링크. 서랍의 개인 메모는 보내지 않는다 */
  function picked() {
    if (f.url.value.trim()) return { url: f.url.value.trim(), start: f.at.value.trim() ? parseTime(f.at.value) : 0, tags: draft.mode === 'archive' ? words(f.tags.value) : [] };
    const s = draft.key && scenes().find((x) => x.key === draft.key);
    return s ? { kind: s.kind, videoId: s.videoId, start: s.start, tags: draft.mode === 'archive' ? words(f.tags.value) : tagsOf(s) } : null;
  }
  function compose(mode, { key = null, post = null, body = '' } = {}) {
    if (!data.me && state.signedIn !== true) return go('feed');
    draft = { mode, key: null, post, typedTags: false };
    const text = { archive: ['장면 남기기', '왜 이 장면을 남기나요?', '예: 말 한마디 없이 눈빛만으로 다 설명되는 컷. 이런 용기를 내고 싶다.', '피드에 올리기'], ask: ['레퍼 구하기', '어떤 레퍼를 찾고 있나요?', '예: 비 오는 밤, 택시 안에서 혼자 웃는 장면을 찾아요. 도와주세요!', '도움 구하기'], comment: ['장면 붙이기', '한마디 (안 적어도 돼요)', '예: 이 광고 12초쯤이 딱 그 느낌이에요', '댓글 올리기'] }[mode];
    f.title.textContent = text[0]; f.label.textContent = text[1]; f.body.placeholder = text[2]; f.submit.textContent = text[3];
    form.reset(); f.body.value = body; f.error.textContent = '';
    picker.hidden = mode === 'ask'; tagsRow.hidden = mode === 'comment';
    pickerDraw(); if (key) choose(key);
    box.showModal();
    f.scenes.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
    f.body.focus();
  }
  f.find.addEventListener('input', pickerDraw);
  f.tags.addEventListener('input', () => { draft.typedTags = true; });
  f.url.addEventListener('input', () => { if (f.url.value && draft.key) choose(draft.key); });
  onSubmit(form, async () => {
    const scene = draft.mode === 'ask' ? null : picked(), { mode, post } = draft;
    if (mode !== 'ask' && !scene) throw new Error('장면을 고르거나 영상 링크를 붙여 넣어 주세요');
    if (mode === 'comment') { const r = await net('POST', `posts/${post.id}/comments`, { body: f.body.value, scene }); open.add(post.id); put(r); }
    else await net('POST', 'posts', { kind: mode, body: f.body.value, scene, tags: words(f.tags.value) });
    box.close(); toast('올렸어요');
    if (mode !== 'comment') { posted(); onlyFollowing = false; await go(mode === 'ask' ? 'ask' : 'feed'); }
  });

  // ---------- 화면 ----------
  function profileTop(id) {
    const u = user(id), blocked = data.blocked.some((b) => b.id === id);
    return el('div', { class: 'profile' }, el('span', { class: 'face big-face' }, [...u.name][0]),
      el('div', {}, el('h2', {}, u.name), u.bio && el('p', {}, u.bio), el('p', { class: 'meta' }, `남긴 글 ${data.total ?? 0}개`)),
      el('div', { class: 'row-actions' }, ...(id === data.me ? [
        el('button', { type: 'button', onclick: () => askForm({ title: '프로필 고치기', submit: '저장', fields: [{ name: 'name', label: '활동 이름 (20자까지)', value: u.name, max: 20 }, { name: 'bio', label: '한 줄 소개', value: u.bio, max: 100, optional: true, placeholder: '예: 말 없는 장면을 모아요' }], run: async (v) => { await net('PATCH', 'me', v); await load(); render(); } }) }, '프로필 고치기'),
        el('button', { type: 'button', onclick: guard(logout) }, '로그아웃')]
        : [!blocked && followButton(id), el('button', { type: 'button', class: 'danger', onclick: guard(async () => {
          if (!blocked && !confirm(`${u.name} 님을 차단할까요? 서로의 글과 댓글이 보이지 않아요.`)) return;
          await net('PATCH', 'people/' + id, { block: !blocked }); toast(blocked ? '차단을 풀었어요' : '차단했어요'); await go(blocked ? 'user:' + id : 'feed');
        }) }, blocked ? '차단 풀기' : '차단')])));
  }
  function draw() {
    const { page } = state, person = personId(), posts = data.posts;
    $('#notice') && ($('#notice').hidden = true);
    $('#q').placeholder = '모두의 기록에서 찾기. 예: 추격, 외로움';
    $('#common').hidden = !data.popular.length;
    $('#common').replaceChildren(...data.popular.map((t) => el('button', { type: 'button', onclick: () => runSearch(t, true) }, t)));
    $('#status').textContent = found ? (posts.length ? `모두의 기록에서 ${found.total}개를 찾았어요` : '맞는 기록이 없어요') : '';
    if (!data.me && !loading) { $('#list').replaceChildren(el('div', { class: 'stream' }, problem ? el('div', { class: 'state-box' }, el('p', {}, problem), el('button', { type: 'button', onclick: guard(async () => { await load(); render(); }) }, '다시 연결')) : signedOut())); return; }
    const top = person ? data.me && profileTop(person) : !page.startsWith('post:') && el('div', { class: 'write' }, el('button', { type: 'button', onclick: () => compose(page === 'ask' ? 'ask' : 'archive') }, page === 'ask' ? '어떤 레퍼를 찾고 있나요?' : '오늘 마음에 남은 장면이 있나요?'),
      page === 'feed' && !found && el('div', { class: 'seg', role: 'group', 'aria-label': '누구의 글' }, [[false, '모두'], [true, '팔로잉']].map(([v, name]) => el('button', { type: 'button', 'aria-pressed': String(onlyFollowing === v), onclick: guard(async () => { onlyFollowing = v; await load(); render(); }) }, name))));
    const empty = loading ? el('p', { class: 'state-box' }, '불러오고 있어요') : found ? el('div', { class: 'state-box' }, el('p', {}, '아직 아무도 남기지 않은 장면이에요. 사람들에게 물어보세요.'), el('button', { type: 'button', class: 'solid', onclick: () => compose('ask', { body: `${state.query} 레퍼를 찾고 있어요. 도와주세요!` }) }, '레퍼 구해요에 올리기'))
      : el('p', { class: 'state-box' }, person ? '아직 남긴 글이 없어요.' : page === 'ask' ? '아직 부탁 글이 없어요. 찾고 있는 장면을 가장 먼저 물어보세요.' : onlyFollowing ? '팔로우한 사람의 글이 여기에 모여요.' : '아직 글이 없어요. 마음에 남은 장면을 가장 먼저 남겨 보세요.');
    const more = data.more && el('button', { type: 'button', onclick: guard(async (e) => {
      const button = e.currentTarget, mine = turn; button.disabled = true;
      try {
        const next = await net('GET', found ? `${searchPath()}&from=${data.from || 20}` : address(posts.at(-1).id));
        if (mine !== turn) return;
        const fresh = next.posts.filter((p) => !data.posts.some((x) => x.id === p.id));
        data.users = [...data.users, ...next.users.filter((u) => !data.users.some((x) => x.id === u.id))];
        if (found) { data.from = (data.from || 20) + 20; found.results.push(...next.found.results); }
        data.posts = [...data.posts, ...fresh]; data.more = next.more;
        button.before(...fresh.map(card)); if (!data.more) button.remove();
      } finally { button.disabled = false; }
    }) }, '더 보기');
    $('#list').replaceChildren(el('div', { class: 'stream' }, ...[top, ...(posts.length ? posts.map(card) : [empty]), more].filter(Boolean)));
  }
  return { isPage, draw, load, find, go, compose, reset: () => { turn++; data = { ...EMPTY }; found = null; }, me: () => data };
}
