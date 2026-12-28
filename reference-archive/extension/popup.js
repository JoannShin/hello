// 보고 있던 영상의 링크, 시간, 장면 사진을 이 Mac에서 켜 둔 PICKUT으로 보낸다. 다른 곳으로는 보내지 않는다.
const APP = 'http://127.0.0.1:4777';
const $ = (id) => document.getElementById(id);
const say = (text, bad) => { $('message').textContent = text; $('message').className = bad ? 'bad' : ''; };
const time = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };

async function call(method, path, body) {
  let r;
  try { r = await fetch(`${APP}/api/${path}`, { method, body: body && !(body instanceof Blob) ? JSON.stringify(body) : body }); } catch { throw new Error('PICKUT이 꺼져 있어요. 시작하기.command로 켠 뒤 다시 눌러 주세요.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'PICKUT에 저장하지 못했어요. 앱을 껐다가 다시 켜 주세요.');
  return j;
}

/** 보고 있는 페이지 안에서 실행된다. 영상의 지금 장면을 사진 한 장으로 만든다 */
function look() {
  if (document.querySelector('.ad-showing')) return { error: '지금은 유튜브 광고가 나오고 있어요. 끝난 뒤 다시 눌러 주세요.' };
  const area = (v) => { const r = v.getBoundingClientRect(); return Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)); };
  const v = [...document.querySelectorAll('video')].filter((x) => x.videoWidth && x.readyState > 1).sort((a, b) => area(b) - area(a))[0];
  if (!v) return { error: '재생 중인 영상을 찾지 못했어요. 영상을 재생한 뒤 다시 눌러 주세요.' };
  const at = v.currentTime, k = Math.min(1, 1280 / v.videoWidth);
  const c = document.createElement('canvas');
  c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
  let image = null;
  try { c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); image = c.toDataURL('image/jpeg', 0.9); } catch { /* 사진을 막아 둔 영상은 시간만 저장한다 */ }
  return { at, image };
}
const supported = (url) => /^https:\/\/(www\.|m\.)?youtube\.com\/(watch|shorts\/|live\/)/.test(url) || /^https:\/\/(www\.)?vimeo\.com\/.*\d{6,}/.test(url);

let found, saved;
async function start() {
  const tab = (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!tab?.url || !supported(tab.url)) throw new Error('유튜브나 비메오의 영상 화면에서 눌러 주세요.');
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: look });
  if (result.error) throw new Error(result.error);
  const { boards } = await call('GET', 'library');
  found = { ...result, url: tab.url };
  $('title').textContent = tab.title.replace(/^\(\d+\)\s*/, '').replace(/ (- YouTube|on Vimeo)$/, '');
  $('time').textContent = time(result.at);
  if (result.image) $('pic').src = result.image; else $('pic').hidden = true;
  $('board').replaceChildren(new Option('고르지 않음', ''), ...boards.map((b) => new Option(b.name, b.id)));
  $('board-row').hidden = !boards.length;
  $('form').hidden = false; say(''); $('memo').focus();
}
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = $('form').querySelector('[type=submit]');
  button.disabled = true; say('저장하고 있어요');
  try {
    const { ref } = await call('POST', 'refs', { link: found.url });
    const t = Math.round(found.at * 10) / 10;
    const { scene } = found.image
      ? await call('POST', `refs/${ref.id}/captures?t=${t}&name=scene.jpg`, await (await fetch(found.image)).blob())
      : await call('POST', `refs/${ref.id}/scenes`, { start: t, tags: [] });
    if ($('memo').value.trim()) await call('PATCH', `scenes/${scene.id}`, { memo: $('memo').value });
    const board = $('board').value;
    if (board && !ref.boards.includes(board)) await call('PATCH', `refs/${ref.id}`, { boards: [...ref.boards, board] });
    saved = `${APP}/#${ref.id}/${scene.id}`;
    $('form').hidden = true; $('open').hidden = false; $('open').focus();
    say(`${time(t)} 장면을 저장했어요.${scene.tags.length ? ' AI 키워드: ' + scene.tags.join(', ') : ''}`);
  } catch (x) { say(x.message, true); }
  button.disabled = false;
});
$('open').addEventListener('click', () => { chrome.tabs.create({ url: saved }); });
start().catch((e) => say(e.message || '화면을 읽지 못했어요. 페이지를 새로고침한 뒤 다시 눌러 주세요.', true));
