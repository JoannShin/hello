// Mac 앱과 온라인 서비스를 잇는다. 로그인 열쇠는 이 Mac의 파일에만 두고 브라우저 화면에는 넘기지 않는다.
const fs = require('node:fs');
const path = require('node:path');
const { site } = require('../service.json');
const ALLOWED = /^(community|search|me|posts(\/[\w-]+(\/comments)?)?|(comments|people)\/[\w-]+|reports|login|logout)$/;

module.exports = function cloud(dir, { Bad, readJson, base = process.env.PICKUT_SITE ?? site }) {
  const file = path.join(dir, 'account.json');
  let token = null;
  try { const a = JSON.parse(fs.readFileSync(file, 'utf8')); if (a.site === base) token = a.token; } catch { /* 아직 로그인하지 않음 */ }
  const remember = (t) => { token = t; if (t) { fs.writeFileSync(file, JSON.stringify({ site: base, token: t }), { mode: 0o600 }); fs.chmodSync(file, 0o600); } else fs.rmSync(file, { force: true }); };

  /** 온라인 서비스에 묻는다. 로그인이 풀렸으면 이 Mac의 열쇠도 지운다 */
  async function send(method, what, body) {
    if (!base || (!token && what !== 'login')) throw new Bad('로그인해 주세요', 401);
    const used = token;
    let r, j;
    try {
      r = await fetch(`${base}/api/${what}`, { method, redirect: 'error', signal: AbortSignal.timeout(15000), headers: { ...(used && what !== 'login' ? { Authorization: 'Bearer ' + used } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(what === 'login' ? { ...body, client: 'mac' } : body) });
      j = await r.json();
    } catch {
      if (what === 'logout') remember(null);
      throw new Bad('온라인 서비스에 연결하지 못했어요. 인터넷을 확인하고 다시 해 주세요.', 502);
    }
    if (what === 'login' && r.ok) { remember(j.token); return {}; }
    if (what === 'logout' || (r.status === 401 && token === used)) remember(null);
    if (!r.ok && what !== 'logout') throw new Bad(j.error || '요청을 처리하지 못했어요', r.status);
    return j;
  }
  async function ask(req, url) {
    const what = url.pathname.replace('/api/cloud/', '');
    if (what === 'site') return { site: base, signedIn: Boolean(token) };
    if (!ALLOWED.test(what) || (what === 'me' && req.method === 'DELETE')) throw new Bad('없는 주소예요', 404);
    return send(req.method, what + url.search, req.method === 'GET' ? undefined : await readJson(req));
  }
  return { ask, send, site: base, signedIn: () => Boolean(token) };
};
