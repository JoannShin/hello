// Cloudflare에서 켜지는 문. 화면 파일은 Cloudflare가 바로 내보내고, /api/ 요청만 여기로 온다.
import { connect } from 'cloudflare:sockets';
import { createApp } from './core.js';
import { mailer } from './mail.js';

const d1 = (DB) => {
  const st = ([sql, ...a]) => (a.length ? DB.prepare(sql).bind(...a) : DB.prepare(sql));
  return { all: async (...q) => (await st(q).all()).results, get: (...q) => st(q).first(), run: (...q) => st(q).run(), batch: (list) => DB.batch(list.map(st)) };
};
/** 나눠 둔 Mac 앱을 차례로 이어 보낸다. 내용을 들여다보지 않고 흘려보내기만 해서 계산 시간을 거의 쓰지 않는다 */
async function macApp(req, env, ctx) {
  const part = (p) => env.ASSETS.fetch(new URL(p, req.url));
  const mac = await (await part('/mac.json')).json();
  if (!mac || (req.method !== 'GET' && req.method !== 'HEAD')) return new Response('없는 주소예요', { status: 404 });
  const headers = { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="PICKUT-mac.zip"', 'Content-Length': String(mac.size), 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Strict-Transport-Security': 'max-age=31536000' };
  if (req.method === 'HEAD') return new Response(null, { headers });
  const { readable, writable } = new FixedLengthStream(mac.size);
  ctx.waitUntil((async () => {
    try {
      for (let i = 0; i < mac.parts; i++) { const r = await part(`/parts/mac-${i}.bin`); if (!r.ok) throw new Error('조각이 없어요 ' + i); await r.body.pipeTo(writable, { preventClose: true }); }
      await writable.close();
    } catch (e) { await writable.abort(e).catch(() => {}); } // 받는 사람이 중간에 그만둔 경우
  })());
  return new Response(readable, { headers });
}
// MAIL_PASSWORD는 Cloudflare에 비밀 값으로만 둔다. 없으면 예전처럼 링크를 복사해 보낸다
const sender = (env) => (env.MAIL_USER && env.MAIL_PASSWORD ? mailer({ user: env.MAIL_USER, password: env.MAIL_PASSWORD, connect: () => connect({ hostname: 'smtp.gmail.com', port: 465 }, { secureTransport: 'on', allowHalfOpen: false }) }) : null);
let app;
const start = (env, origin) => (app ??= createApp({ db: d1(env.DB), origin: env.PUBLIC_URL || origin, contact: env.CONTACT_EMAIL, operator: env.OPERATOR_NAME, closed: !env.CONTACT_EMAIL || !env.OPERATOR_NAME, send: sender(env) }));

export default {
  fetch: (req, env, ctx) => (new URL(req.url).pathname === '/download/PICKUT-mac.zip' ? macApp(req, env, ctx) : start(env, new URL(req.url).origin).handle(req, req.headers.get('cf-connecting-ip') || '')),
  scheduled: (event, env) => createApp({ db: d1(env.DB), origin: env.PUBLIC_URL || 'https://pickut.invalid' }).clean(),
};
