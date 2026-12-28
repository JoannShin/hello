// 웹과 Mac 앱이 함께 쓰는 화면 도구
export const $ = (s) => document.querySelector(s);
/** 화면 조각 만들기. 글자는 항상 글자로만 넣는다 */
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter((x) => x != null && x !== false));
  return n;
}
/** 서버에 묻는 함수를 만든다. 실패하면 사람이 읽을 말과 번호(status)를 담아 던진다 */
export const caller = (base, offline) => async (method, path, body) => {
  const file = body instanceof Blob;
  let r;
  try { r = await fetch(base + path, { method, body: file ? body : body && JSON.stringify(body), headers: body && !file ? { 'Content-Type': 'application/json' } : {} }); } catch { throw new Error(offline); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || '요청을 처리하지 못했어요'), { status: r.status });
  return j;
};
let toastTimer;
export function toast(msg) {
  const t = $('#toast');
  if (t.matches(':popover-open')) t.hidePopover();
  t.textContent = msg;
  t.showPopover(); // 열린 창보다 위에 보이게
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.hidePopover(), 4000);
}
export const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };
export const time = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
export function parseTime(t) {
  const m = /^(?:(\d+):)?(\d{1,3}):([0-5]?\d(?:\.\d+)?)$/.exec(t.trim());
  if (m) return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  if (/^\d+(\.\d+)?$/.test(t.trim())) return Number(t);
  throw new Error('시간을 0:16처럼 적어 주세요');
}
/** 찾은 말에 형광펜을 칠한다 */
export function marked(text, terms) {
  const list = terms.filter(Boolean).sort((a, b) => b.length - a.length).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!list.length) return [text];
  return text.split(new RegExp(`(${list.join('|')})`, 'gi')).map((x, i) => (i % 2 ? el('mark', {}, x) : x)).filter((x) => x !== '');
}
export const words = (text) => text.split(/[,，#]/).map((t) => t.trim()).filter(Boolean);
/** 제출 버튼을 잠그고 일을 한 뒤, 실패하면 그 자리에 이유를 적는다 */
export function onSubmit(form, work) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]'), err = form.querySelector('.error');
    err.textContent = ''; btn.disabled = true;
    try { await work(Object.fromEntries(new FormData(form))); } catch (x) { err.textContent = x.message; }
    btn.disabled = false;
  });
}
/** 짧은 입력 창을 띄운다. fields: [{ name, label, value, rows, type, placeholder, optional }] */
export function askForm({ title, note, fields, submit, danger, run }) {
  const form = el('form', { class: 'fields' }, el('h2', {}, title), note && el('p', { class: 'meta' }, note),
    fields.map((f) => el('label', {}, f.label, el(f.rows ? 'textarea' : 'input', { name: f.name, value: f.value || '', rows: f.rows, type: f.rows ? null : f.type || 'text', placeholder: f.placeholder, required: !f.optional, autocomplete: f.autocomplete || 'off', maxLength: f.max || 2000 }))),
    el('p', { class: 'error', role: 'alert' }),
    el('div', { class: 'row-actions' }, el('button', { type: 'submit', class: danger ? 'danger' : 'solid' }, submit), el('button', { type: 'button', onclick: () => box.close() }, '취소')));
  const box = el('dialog', { class: 'small', 'aria-label': title, onclose: () => box.remove() }, form);
  onSubmit(form, async (v) => { await run(v); box.close(); });
  document.body.append(box); box.showModal();
}

/** 비밀번호를 그대로 보내지 않고, 60만 번 섞은 열쇠로 바꿔 보낸다. 서버도 진짜 비밀번호를 모른다 */
export async function passwordKey(email, password) {
  const bytes = (t) => new TextEncoder().encode(t.normalize('NFC'));
  const base = await crypto.subtle.importKey('raw', bytes(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes('pickut:v1:' + email.trim().toLowerCase()), iterations: 600000 }, base, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
export async function newPasswordKey(email, password) {
  if ([...password].length < 10) throw new Error('비밀번호는 10자 이상으로 적어 주세요');
  if (password.toLowerCase().includes(email.split('@')[0].toLowerCase()) || /^(.)\1+$/.test(password) || /^(0?1234567890?|qwertyuiop|password)/i.test(password)) throw new Error('쉽게 맞힐 수 있는 비밀번호예요. 다른 것으로 정해 주세요.');
  return passwordKey(email, password);
}

/** 담을 보드를 고르게 한다. 고른 보드의 id 목록을 돌려주고, 취소하면 null. 보드가 없으면 묻지 않는다 */
export const chooseBoards = (boards) => new Promise((done) => {
  if (!boards.length) return done([]);
  let picked = null;
  const form = el('form', { class: 'fields' }, el('h2', {}, '어느 보드에 넣을까요?'), el('p', { class: 'meta' }, '고르지 않으면 서랍에만 담아요.'),
    el('div', { class: 'pick' }, boards.map((b) => el('label', {}, el('input', { type: 'checkbox', name: 'board', value: b.id }), b.name))),
    el('div', { class: 'row-actions' }, el('button', { type: 'submit', class: 'solid' }, '담기'), el('button', { type: 'button', onclick: () => box.close() }, '취소')));
  const box = el('dialog', { class: 'small', 'aria-label': '어느 보드에 넣을까요?', onclose: () => { box.remove(); done(picked); } }, form);
  form.addEventListener('submit', (e) => { e.preventDefault(); picked = new FormData(form).getAll('board'); box.close(); });
  document.body.append(box); box.showModal();
});

/**
 * 보드 편집 창: 이름을 바꾸고, 서랍의 영상을 골라 넣거나 빼고, 보드를 지운다.
 * videos: [{ key, title, image, on }], save({ name, add, remove }), drop(): 보드만 지운다
 */
export function editBoard({ name, videos, warn = '', save, drop }) {
  const MOST = 200, on = new Set(videos.filter((v) => v.on).map((v) => v.key)), was = new Set(on);
  const order = [...videos.filter((v) => v.on), ...videos.filter((v) => !v.on)];
  const title = el('input', { name: 'name', value: name, required: true, maxLength: 40, autocomplete: 'off' }), find = el('input', { type: 'search', placeholder: '제목으로 찾기', autocomplete: 'off', 'aria-label': '넣을 영상 찾기' });
  const count = el('p', { class: 'meta', role: 'status' }), grid = el('div', { class: 'pick-grid' });
  const say = () => { count.textContent = `${on.size}개를 골랐어요`; };
  function draw() {
    const q = find.value.trim().toLowerCase(), list = order.filter((v) => !q || v.title.toLowerCase().includes(q));
    grid.replaceChildren(...list.slice(0, MOST).map((v) => el('button', { type: 'button', class: 'pick-card', 'aria-pressed': String(on.has(v.key)), onclick: (e) => { if (!on.delete(v.key)) on.add(v.key); e.currentTarget.setAttribute('aria-pressed', String(on.has(v.key))); say(); } },
      el('span', { class: 'frame' }, v.image && el('img', { src: v.image, alt: '', loading: 'lazy' })), el('span', { class: 'pick-text' }, v.title))),
      ...(list.length > MOST ? [el('p', { class: 'meta' }, `${list.length - MOST}개가 더 있어요. 제목으로 찾아 보세요.`)] : list.length ? [] : [el('p', { class: 'meta' }, q ? '맞는 영상이 없어요.' : '서랍에 아직 영상이 없어요.')]));
  }
  const form = el('form', { class: 'fields' }, el('h2', {}, '보드 편집'), el('label', {}, '보드 이름', title),
    el('div', { class: 'fields' }, el('p', {}, '이 보드에 넣을 영상'), find, grid, count), el('p', { class: 'error', role: 'alert' }),
    el('div', { class: 'row-actions' }, el('button', { type: 'submit', class: 'solid' }, '저장'), el('button', { type: 'button', onclick: () => box.close() }, '취소'),
      el('button', { type: 'button', class: 'danger end', onclick: guard(async () => { if (!confirm(`'${name}' 보드를 지울까요? 안에 있는 영상은 내 서랍에 그대로 남아요.${warn}`)) return; await drop(); box.close(); toast('보드를 지웠어요. 영상은 서랍에 있어요'); }) }, '보드 지우기')));
  const box = el('dialog', { class: 'wide', 'aria-label': '보드 편집', onclose: () => box.remove() }, form);
  find.addEventListener('input', draw);
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  onSubmit(form, async () => { await save({ name: title.value.trim(), add: [...on].filter((k) => !was.has(k)), remove: [...was].filter((k) => !on.has(k)) }); box.close(); toast('보드를 저장했어요'); });
  draw(); say(); document.body.append(box); box.showModal();
}
