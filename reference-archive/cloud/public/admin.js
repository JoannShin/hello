// 운영자 화면: 신청자 초대, 신고 처리, 회원 관리
import { $, askForm, caller, el, guard, toast } from './ui.js';
const net = caller('/api/', '인터넷 연결을 확인하고 다시 해 주세요.');
const day = (n) => new Date(n).toLocaleDateString('ko-KR');
const STATUS = { waiting: '기다리는 중', invited: '초대함', joined: '가입함' };

/** 초대 메일이 나갔으면 알려 주고, 아니면 직접 보낼 글을 보여 준다 */
function invited(r) { if (r.sent) toast(`${r.email}로 초대 메일을 보냈어요`); else showLink(r); }
function showLink({ email, url, problem }, kind) {
  const body = kind === 'reset' ? `안녕하세요, PICKUT입니다.\n아래 링크에서 새 비밀번호를 정해 주세요. 링크는 2일 동안 한 번만 쓸 수 있어요.\n\n${url}` : `안녕하세요, PICKUT 체험에 초대합니다.\n아래 링크에서 바로 시작할 수 있어요. 링크는 14일 동안 한 번만 쓸 수 있으니 다른 사람에게 전하지 말아 주세요.\n\n${url}`;
  const area = el('textarea', { rows: 9, readOnly: true, value: body, 'aria-label': '보낼 글' });
  const box = el('dialog', { class: 'small', onclose: () => box.remove() }, el('div', { class: 'fields sheet' }, el('h2', {}, `${email}에게 보낼 글`), el('p', { class: 'meta' }, (problem ? `메일을 보내지 못했어요. ${problem} ` : '이메일은 자동으로 나가지 않아요. ') + '복사해서 직접 보내 주세요. 이 창을 닫으면 링크를 다시 볼 수 없고, 새로 만들어야 해요.'), area,
    el('div', { class: 'row-actions' }, el('button', { type: 'button', class: 'solid', onclick: guard(async () => { await navigator.clipboard.writeText(body); toast('복사했어요'); }) }, '글 복사'), el('button', { type: 'button', onclick: () => box.close() }, '닫기'))));
  document.body.append(box); box.showModal();
}
const act = (name, fn, props = {}) => el('button', { type: 'button', ...props, onclick: guard(async () => { if ((await fn()) !== false) await draw(); }) }, name);
const table = (heads, rows, empty) => (rows.length ? el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, heads.map((h) => el('th', {}, h)))), el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, ...[c].flat()))))))) : el('p', { class: 'meta' }, empty));

let mail = false;
async function draw() {
  let d;
  try { d = await net('GET', 'admin'); } catch (e) { $('#invite').hidden = true; $('#admin').replaceChildren(el('div', { class: 'panel' }, el('p', {}, e.status === 401 || e.status === 404 ? '운영자로 로그인해야 볼 수 있어요.' : e.message), el('a', { class: 'btn', href: '/app' }, '로그인하러 가기'))); return; }
  mail = d.mail;
  const waiting = d.applications.filter((a) => a.status === 'waiting').length;
  $('#admin').replaceChildren(
    el('section', {}, el('h1', {}, `신고 ${d.reports.length}건`), table(['받은 날', '이유', '글', '쓴 사람', '처리'], d.reports.map((r) => [day(r.created), r.reason, r.body, r.writer_name || '', el('div', { class: 'row-actions' },
      r.post && el('a', { class: 'btn', href: '/app#post/' + r.post }, '글 보기'),
      act('지우기', async () => { if (!confirm('이 글을 지울까요? 되돌릴 수 없어요.')) return false; await net('DELETE', r.comment ? 'comments/' + r.comment : 'posts/' + r.post); }, { class: 'danger' }),
      act('문제없음', () => net('DELETE', 'admin/reports/' + r.id)))]), '처리할 신고가 없어요.')),
    el('section', {}, el('h1', {}, `체험 신청 ${d.applications.length}명, 기다리는 중 ${waiting}명`), table(['신청한 날', '이름', '하는 일', '불편한 점', '이메일', '상태', '처리'], d.applications.map((a) => [day(a.created), a.name, a.job, a.reason, a.email, STATUS[a.status], a.status === 'joined' ? '' : el('div', { class: 'row-actions' },
      act(a.status === 'invited' ? '다시 초대' : '초대', async () => { invited(await net('POST', 'admin/invite', { application: a.id })); }, { class: a.status === 'waiting' ? 'solid' : '' }),
      act('지우기', async () => { if (!confirm(`${a.name} 님의 신청을 지울까요?`)) return false; await net('DELETE', 'admin/applications/' + a.id); }, { class: 'danger' }))]), '아직 신청이 없어요.')),
    el('section', {}, el('h1', {}, `회원 ${d.users.length}명`), table(['가입한 날', '이름', '이메일', '글', '상태', '처리'], d.users.map((u) => [day(u.created), u.name, u.email, String(u.posts), u.admin ? '운영자' : u.suspended ? '멈춤' : '이용 중', el('div', { class: 'row-actions' },
      act('비밀번호 링크', async () => { if (!confirm(`${u.name} 님의 새 비밀번호 링크를 만들까요? 본인이 부탁했는지 먼저 확인해 주세요.`)) return false; showLink(await net('POST', 'admin/reset/' + u.id), 'reset'); }),
      !u.admin && act(u.suspended ? '다시 열기' : '이용 멈추기', async () => { if (!u.suspended && !confirm(`${u.name} 님의 이용을 멈출까요? 바로 로그아웃되고 글이 보이지 않아요.`)) return false; await net('PATCH', 'admin/users/' + u.id, { suspended: !u.suspended }); }, { class: u.suspended ? '' : 'danger' }))]), '아직 회원이 없어요.')));
}
$('#invite').onclick = () => askForm({ title: '바로 초대하기', note: mail ? '초대 메일이 바로 나가요. 링크는 14일 동안 한 번만 쓸 수 있어요.' : '', submit: mail ? '초대 메일 보내기' : '초대 링크 만들기', fields: [{ name: 'email', label: '초대할 사람의 이메일', type: 'email' }], run: async (v) => { invited(await net('POST', 'admin/invite', v)); } });
draw();
