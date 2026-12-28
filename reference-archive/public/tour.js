// 튜토리얼: 화면의 한 곳을 밝혀 주고, 직접 눌러 보면 다음으로 넘어간다. 웹과 Mac 앱이 함께 쓴다.
import { el } from './ui.js';

let stop = null;
/**
 * steps: [{ title, text, at: () => 밝힐 곳, click: 그곳을 누르면 넘어감, wait: () => 되면 넘어감, auto: 대신 해 주기, next: 버튼 글자, enter, leave, actions: [{ label, run }] }]
 * end(다 했나): 끝나거나 그만둘 때
 */
export function tour(steps, end = () => {}) {
  stop?.();
  let now = -1, target = null, moving = false;
  const from = document.activeElement;
  const ring = el('div', { class: 'tour-ring', hidden: true }), count = el('p', { class: 'meta' }), title = el('h2', {}), text = el('p', {}), buttons = el('div', { class: 'row-actions' }), skip = el('button', { type: 'button', class: 'solid', hidden: true, onclick: () => next() }, '다음');
  const card = el('div', { class: 'tour-card', role: 'dialog', 'aria-label': '사용 가이드', tabIndex: -1 }, el('div', { class: 'local-head' }, count, el('button', { type: 'button', class: 'close-x', 'aria-label': '가이드 그만 보기', title: '그만 보기', onclick: () => finish(false) }, '×')), el('div', { class: 'tour-say', role: 'status' }, title, text), el('div', { class: 'row-actions' }, buttons, skip));
  const root = el('div', { class: 'tour', popover: 'manual' }, ring, card);

  /** 창이 열려 있으면 그 창 안에 붙어야 누를 수 있다 */
  function settle() {
    const host = [...document.querySelectorAll('dialog[open]')].at(-1) || document.body;
    if (root.parentNode !== host) host.append(root);
    if (!root.matches(':popover-open')) root.showPopover();
  }
  function place() {
    const s = steps[now], before = target, W = innerWidth, H = innerHeight, gap = 14; target = s.at?.() || null;
    let r = target?.getBoundingClientRect(); const seen = Boolean(r && r.width && r.height);
    if (seen && target !== before && (r.top < 0 || r.bottom > H || r.left < 0 || r.right > W)) { target.scrollIntoView({ block: 'center', inline: 'nearest' }); r = target.getBoundingClientRect(); }
    skip.hidden = seen || !(s.click || s.wait); // 누를 곳이 없는 화면이 되어도 막히지 않게
    ring.hidden = !seen; root.classList.toggle('plain', !seen);
    const w = card.offsetWidth, h = card.offsetHeight; let x = (W - w) / 2, y = (H - h) / 2;
    if (seen) {
      const pad = 6, box = [r.left - pad, r.top - pad, r.width + pad * 2, r.height + pad * 2];
      ['left', 'top', 'width', 'height'].forEach((k, i) => { ring.style[k] = box[i] + 'px'; });
      x = r.left + r.width / 2 - w / 2;
      if (r.bottom + gap + h < H) y = r.bottom + gap; else if (r.top - gap - h > 0) y = r.top - gap - h; else { y = Math.min(r.top, H - h - 12); x = r.right + gap + w < W ? r.right + gap : r.left - gap - w > 0 ? r.left - gap - w : W - w - 12; if (x === W - w - 12) y = H - h - 12; }
    }
    card.style.left = Math.max(12, Math.min(x, W - w - 12)) + 'px'; card.style.top = Math.max(12, Math.min(y, H - h - 12)) + 'px';
  }
  function show(i) {
    if (steps[now]) steps[now].leave?.();
    now = i; moving = false; target = null;
    const s = steps[i]; s.enter?.();
    count.textContent = steps.length > 1 ? `${i + 1} / ${steps.length}` : ''; title.textContent = s.title; text.textContent = typeof s.text === 'function' ? s.text() : s.text;
    const doing = s.click || s.wait;
    buttons.replaceChildren(...(s.actions ? s.actions.map((a, n) => el('button', { type: 'button', class: n ? '' : 'solid', onclick: () => { finish(true); a.run?.(); } }, a.label))
      : [doing ? el('button', { type: 'button', onclick: () => (s.auto ? s.auto() : s.at()?.click()) }, '대신 해 주기') : el('button', { type: 'button', class: 'solid', onclick: next }, s.next || '다음')]));
    settle(); place(); const t = target;
    (doing && t ? t : buttons.querySelector('button'))?.focus({ preventScroll: true });
  }
  function next() { if (moving) return; moving = true; if (now + 1 < steps.length) show(now + 1); else finish(true); }
  const later = () => { if (!moving) { moving = true; setTimeout(() => { if (stop === quit) { moving = false; next(); } }, 450); } }; // 누른 결과가 보일 틈을 준다
  const clicked = (e) => { const s = steps[now]; if (s?.click && s.at?.()?.contains(e.target)) later(); };
  const key = (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) finish(false); };
  function tick() {
    settle(); place();
    const s = steps[now];
    if (s.wait?.()) later();
  }
  function quit() { clearInterval(timer); document.removeEventListener('click', clicked, true); removeEventListener('keydown', key); removeEventListener('resize', place); steps[now]?.leave?.(); root.remove(); stop = null; }
  function finish(done) { quit(); if (from?.isConnected) from.focus?.({ preventScroll: true }); end(done); }
  document.addEventListener('click', clicked, true); addEventListener('keydown', key); addEventListener('resize', place);
  const timer = setInterval(tick, 120);
  stop = quit;
  show(0);
}
/** 처음 온 사람인지. 한 번 물으면 다시 나오지 않는다 */
export function firstTime(who = '') {
  const key = 'guide:' + who;
  try { if (localStorage.getItem(key)) return false; localStorage.setItem(key, '1'); return true; } catch { return false; }
}
