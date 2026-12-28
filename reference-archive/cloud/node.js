// 이 Mac의 미리보기나 일반 서버에서 켜지는 문. 자료는 파일 하나(pickut.db)에 들어간다.
//   node cloud/node.js                 켜기
//   node cloud/node.js invite <이메일>  첫 운영자 초대 링크 만들기
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createApp, HEADERS } from './core.js';
import { FILES } from './files.js';

const HERE = import.meta.dirname, ROOT = path.join(HERE, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

/** 자료 파일을 열고, 아직 적용하지 않은 모양 바꾸기(migrations)를 차례로 적용한다 */
export function openDb(file) {
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const steps = fs.readdirSync(path.join(HERE, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
  for (let v = raw.prepare('PRAGMA user_version').get().user_version; v < steps.length; v++) raw.exec(`BEGIN; ${fs.readFileSync(path.join(HERE, 'migrations', steps[v]), 'utf8')}; PRAGMA user_version = ${v + 1}; COMMIT;`);
  const cache = new Map(), st = (sql) => { if (!cache.has(sql)) cache.set(sql, raw.prepare(sql)); return cache.get(sql); };
  return {
    all: async (sql, ...a) => st(sql).all(...a), get: async (sql, ...a) => st(sql).get(...a) ?? null, run: async (sql, ...a) => st(sql).run(...a),
    batch: async (list) => { raw.exec('BEGIN IMMEDIATE'); try { for (const [sql, ...a] of list) st(sql).run(...a); raw.exec('COMMIT'); } catch (e) { raw.exec('ROLLBACK'); throw e; } },
    close: () => raw.close(),
  };
}
/** 하루에 한 번 자료를 통째로 복사해 7일 치를 남긴다 */
async function backup(db, dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const full = path.join(dir, `pickut-${new Date().toISOString().slice(0, 10)}.db`);
    if (fs.existsSync(full)) return;
    fs.rmSync(full + '.tmp', { force: true }); await db.run('VACUUM INTO ?', full + '.tmp'); fs.renameSync(full + '.tmp', full);
    for (const f of fs.readdirSync(dir).filter((x) => /^pickut-[\d-]+\.db$/.test(x)).sort().slice(0, -7)) fs.rmSync(path.join(dir, f));
  } catch (e) { console.error('백업하지 못했어요', e); }
}
export function serve({ db, backups, ipHeader = '', ...options }) {
  const app = createApp({ db, ...options }), secure = options.origin.startsWith('https://');
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, options.origin);
    if (url.pathname === '/health' || url.pathname.startsWith('/api/')) {
      const parts = []; let size = 0;
      try { for await (const c of req) { size += c.length; if (size > 3e5) { res.writeHead(413, { Connection: 'close' }).end(); return; } parts.push(c); } } catch { return; }
      const r = await app.handle(new Request(url, { method: req.method, headers: req.headers, body: size && req.method !== 'GET' && req.method !== 'HEAD' ? Buffer.concat(parts) : undefined }), (ipHeader && req.headers[ipHeader]) || req.socket.remoteAddress);
      res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (url.pathname === '/mac.json' || url.pathname === '/download/PICKUT-mac.zip') {
      const zip = path.join(ROOT, 'mac/dist/PICKUT-mac.zip'), size = fs.existsSync(zip) ? fs.statSync(zip).size : 0;
      if (url.pathname === '/mac.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(size ? { version: fs.readFileSync(path.join(ROOT, 'mac/VERSION'), 'utf8').trim(), size } : null)); return; }
      if (!size) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': size, 'Content-Disposition': 'attachment; filename="PICKUT-mac.zip"' });
      if (req.method === 'HEAD') res.end(); else fs.createReadStream(zip).on('error', () => res.destroy()).pipe(res);
      return;
    }
    const name = url.pathname === '/' ? 'index.html' : Object.hasOwn(FILES, url.pathname.slice(1) + '.html') ? url.pathname.slice(1) + '.html' : url.pathname.slice(1);
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !Object.hasOwn(FILES, name)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('없는 주소예요'); return; }
    const data = fs.readFileSync(path.join(ROOT, FILES[name])), tag = `"${createHash('sha256').update(data).digest('hex').slice(0, 20)}"`;
    if (req.headers['if-none-match'] === tag) { res.writeHead(304).end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)] + '; charset=utf-8', 'Cache-Control': 'no-cache', ETag: tag }).end(req.method === 'HEAD' ? undefined : data);
  });
  server.requestTimeout = 30e3; server.headersTimeout = 15e3;
  const daily = async () => { try { await app.clean(); } catch (e) { console.error(e); } if (backups) await backup(db, backups); };
  const ready = daily(), timer = setInterval(daily, 3600e3); timer.unref();
  return { ...app, server, ready, close: () => { clearInterval(timer); server.closeAllConnections(); server.close(); db.close(); } };
}

async function main() {
  const env = process.env, dir = env.CLOUD_DATA || path.join(HERE, 'data'), port = Number(env.PORT || 4888), live = env.NODE_ENV === 'production';
  fs.mkdirSync(dir, { recursive: true });
  const origin = (env.PUBLIC_URL || `http://127.0.0.1:${port}`).replace(/\/$/, ''), db = openDb(path.join(dir, 'pickut.db'));
  if (live && (!origin.startsWith('https://') || !env.CONTACT_EMAIL || !env.OPERATOR_NAME)) { console.error('PUBLIC_URL(https로 시작하는 주소), CONTACT_EMAIL(문의 이메일), OPERATOR_NAME(운영하는 사람이나 회사 이름)을 정해 주세요.'); process.exit(1); }
  if (process.argv[2]) {
    const app = createApp({ db, origin });
    if (process.argv[2] === 'empty') process.exitCode = await app.isEmpty() ? 0 : 1;
    else if (process.argv[2] === 'invite') { try { console.log(await app.invite(process.argv[3], true)); } catch (e) { console.error(e.message); process.exitCode = 1; } }
    db.close();
  } else {
    const cloud = serve({ db, origin, contact: env.CONTACT_EMAIL, operator: env.OPERATOR_NAME, ipHeader: (env.CLIENT_IP_HEADER || '').toLowerCase(), backups: path.join(dir, 'backups') });
    cloud.server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `${port}번 자리를 다른 프로그램이 쓰고 있어요.` : e); process.exit(1); });
    cloud.server.listen(port, live ? '0.0.0.0' : '127.0.0.1', () => console.log(`PICKUT 온라인: ${origin}`));
    for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { cloud.close(); process.exit(0); });
  }
}
if (import.meta.main ?? process.argv[1] === import.meta.filename) main();
