// Cloudflare에 올릴 화면 파일을 cloud/dist에 모은다. wrangler가 올리기 전에 저절로 실행한다.
import fs from 'node:fs';
import path from 'node:path';
import { HEADERS } from './core.js';
import { FILES } from './files.js';
const HERE = import.meta.dirname, dist = path.join(HERE, 'dist');
fs.rmSync(dist, { recursive: true, force: true }); fs.mkdirSync(dist);
for (const [name, from] of Object.entries(FILES)) fs.copyFileSync(path.join(HERE, '..', from), path.join(dist, name));
fs.writeFileSync(path.join(dist, '_headers'), ['/*', ...Object.entries({ ...HEADERS, 'Strict-Transport-Security': 'max-age=31536000' }).map(([k, v]) => `  ${k}: ${v}`)].join('\n') + '\n');
// Cloudflare는 파일 하나를 25MB까지만 받으므로 Mac 앱을 나눠 올리고, 받을 때 worker.js가 이어 붙인다
const zip = path.join(HERE, '../mac/dist/PICKUT-mac.zip'), SLICE = 20e6;
let mac = null;
if (fs.existsSync(zip)) {
  const data = fs.readFileSync(zip), parts = Math.ceil(data.length / SLICE);
  fs.mkdirSync(path.join(dist, 'parts'));
  for (let i = 0; i < parts; i++) fs.writeFileSync(path.join(dist, 'parts', `mac-${i}.bin`), data.subarray(i * SLICE, (i + 1) * SLICE));
  mac = { version: fs.readFileSync(path.join(HERE, '../mac/VERSION'), 'utf8').trim(), size: data.length, parts };
} else console.log('Mac 앱이 없어서 내려받기는 닫혀요. 먼저 ./mac/build.sh를 실행하세요.');
fs.writeFileSync(path.join(dist, 'mac.json'), JSON.stringify(mac));
console.log(`화면 파일 ${Object.keys(FILES).length}개를 모았어요`);
