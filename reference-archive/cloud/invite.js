// Cloudflare에 올린 뒤 첫 운영자를 부른다: node cloud/invite.js <서비스 주소> <이메일>
// 저장소에는 링크를 알아볼 수 없게 바꾼 값만 넣고, 진짜 링크는 이 화면에만 나온다.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { mail, secret, sha } from './core.js';
const [site, address] = process.argv.slice(2);
let email; try { email = mail(address); if (!/^https:\/\/[^/']+$/.test(site)) throw new Error('주소를 https://로 시작하게 적어 주세요. 끝의 /는 빼 주세요.'); } catch (e) { console.error(e.message); process.exit(1); }
const t = secret(), q = (s) => `'${s.replaceAll("'", "''")}'`;
const sql = `INSERT INTO tickets (hash, kind, email, admin, expires) VALUES (${q(await sha(t))}, 'invite', ${q(email)}, 1, ${Date.now() + 14 * 864e5});`;
const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'pickut', '--remote', '--command', sql], { cwd: path.join(import.meta.dirname, '..'), stdio: ['inherit', 'ignore', 'inherit'] });
if (r.status !== 0) { console.error('초대 링크를 저장하지 못했어요.'); process.exit(1); }
console.log(`운영자 가입 링크 (14일 동안 한 번만 쓸 수 있어요)\n${site}/join#${t}`);
