// 로그인 전에 보는 화면: 체험 신청, 초대 링크로 가입, 약관
import { $, caller, el, newPasswordKey, onSubmit } from './ui.js';
const net = caller('/api/', '인터넷 연결을 확인하고 다시 해 주세요.');

net('GET', 'service').then(({ contact, operator, closed }) => {
  if (closed && $('#apply')) $('#apply').replaceWith(el('div', { class: 'panel done' }, el('h2', {}, '지금은 초대받은 분만 써요'), el('p', {}, '체험 신청은 준비되면 열게요. 초대 링크를 받았다면 그 링크로 들어와 주세요.')));
  document.querySelectorAll('[data-operator]').forEach((n) => { n.textContent = operator ? `운영: ${operator}` : ''; });
  document.querySelectorAll('[data-operator-name]').forEach((n) => { n.textContent = operator || '아직 정하지 않음'; });
  document.querySelectorAll('[data-contact]').forEach((n) => { n.hidden = !contact; n.href = 'mailto:' + contact; });
  document.querySelectorAll('[data-contact-text]').forEach((n) => { n.textContent = contact || '아직 정하지 않음'; if (contact) n.href = 'mailto:' + contact; });
}).catch(() => {});

if ($('#get')) fetch('/mac.json').then((r) => r.json()).then((mac) => {
  $('#get').hidden = !mac; $('#get-none').hidden = Boolean(mac);
  if (mac) $('#get-info').textContent = `시험판 ${mac.version}, ${Math.round(mac.size / 1e6)}MB`;
}).catch(() => { $('#get-none').hidden = false; });

// 받기를 누르면 이어서 할 일을 바로 보여 준다
if ($('#get')) $('#get a').addEventListener('click', () => { $('#got').hidden = false; $('#install').scrollIntoView(); $('#install').focus({ preventScroll: true }); });

if ($('#apply')) onSubmit($('#apply'), async (v) => {
  await net('POST', 'apply', { ...v, agree: v.agree === 'on' });
  $('#apply').replaceWith(el('div', { class: 'panel done', role: 'status' }, el('h2', {}, '신청을 받았어요'), el('p', {}, `자리가 나면 ${v.email}로 초대 링크를 보내 드릴게요.`)));
});

if ($('#join')) {
  const ticket = location.hash.slice(1);
  history.replaceState(null, '', location.pathname); // 주소에 남은 초대 열쇠가 방문 기록에 남지 않게
  net('POST', 'ticket', { ticket }).then(({ email, kind }) => {
    const form = $('#join');
    form.hidden = false; $('#join-email').value = email;
    if (kind === 'reset') { $('#join-title').textContent = '새 비밀번호 정하기'; form.querySelectorAll('.only-join').forEach((n) => n.remove()); }
    onSubmit(form, async (v) => { await net('POST', 'join', { ticket, name: v.name, key: await newPasswordKey(email, v.password), agree: v.agree === 'on' }); location.href = '/app'; });
  }).catch((e) => { $('#join-bad').hidden = false; $('#join-bad').textContent = e.message; });
}
