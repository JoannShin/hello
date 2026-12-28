// 링크를 모아 둔 글(txt)이나 표(csv)에서 유튜브·비메오 링크와 곁에 적은 메모를 꺼낸다. 화면과 서버가 함께 쓴다.
import { parseLink } from './link.js';

export const MOST = 2000; // 한 번에 넣을 수 있는 링크 수
const URLS = /https?:\/\/[^\s"'<>]+|(?<![\w./-])(?:(?:www|m|music|player)\.)?(?:youtube\.com|youtu\.be|vimeo\.com)\/[^\s"'<>]+/gi;
const SKIP = /^(번호|순번|no\.?|#|날짜|등록일|date|제목|영상 ?제목|title|채널|channel|길이|조회수)$/i; // 저절로 채우거나 필요 없는 칸

/** 파일을 글자로 바꾼다. 한국어 엑셀이 만든 옛 방식(euc-kr)도 읽는다 */
export function decode(bytes) {
  const b = new Uint8Array(bytes);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('euc-kr').decode(b); }
}
/** 표를 줄과 칸으로 나눈다. 따옴표 안의 쉼표와 줄바꿈은 그대로 둔다 */
function cells(text) {
  const head = text.slice(0, 5000).split(/\r?\n/).slice(0, 5).join('\n'), count = (c) => head.split(c).length;
  const mark = [',', '\t', ';'].sort((a, b) => count(b) - count(a))[0], rows = [[]];
  let now = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') now += c; else if (text[i + 1] === '"') { now += '"'; i++; } else quoted = false; } else if (c === '"' && !now.trim()) { quoted = true; now = ''; } else if (c === mark) { rows.at(-1).push(now); now = ''; } else if (c === '\n') { rows.at(-1).push(now); now = ''; rows.push([]); } else if (c !== '\r') now += c;
  }
  rows.at(-1).push(now);
  return rows;
}
/** 링크에 적힌 시작 시간: t=95, t=1m35s, #t=95s */
function startOf(url) {
  const v = /[?&#](?:t|start)=([\dhms.]+)/i.exec(url)?.[1];
  if (!v) return null;
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)(?:\.\d+)?s?)?$/i.exec(v), t = m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  return t > 0 && t <= 86400 ? t : null;
}
/**
 * { items: [{ kind, videoId, link, memo, times }], other: [넣을 수 없는 주소], repeated: 파일 안에서 겹친 수 }
 * 같은 영상이 여러 번 나오면 하나로 합치고, 메모와 시간은 모두 남긴다
 */
export function readLinks(text, name = '') {
  const table = /\.(csv|tsv)$/i.test(name), clean = text.replace(/^\ufeff/, '');
  let rows = table ? cells(clean) : clean.split(/\r?\n/).map((l) => [l]), skip = new Set();
  const has = (s) => s.match(URLS) !== null;
  if (table && rows.length > 1 && !rows[0].some(has)) { skip = new Set(rows[0].flatMap((c, i) => (SKIP.test(c.trim()) ? [i] : []))); rows = rows.slice(1); }
  const found = new Map(), other = new Set(); let repeated = 0;
  for (const row of rows) {
    const urls = row.flatMap((c) => c.match(URLS) || []).map((u) => u.replace(/[.,;)\]}>]+$/, ''));
    if (!urls.length) continue;
    const memo = row.filter((c, i) => !skip.has(i)).map((c) => c.replace(URLS, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—•*·:|,.\d)(]+(?=\s|$)|[\s\-–—:|,(]+$/g, '').trim()).filter((c) => c && !/^[\d\s.,:/-]+$/.test(c)).join(' · ').slice(0, 300);
    for (const url of urls) {
      const l = parseLink(url);
      if (!l) { other.add(url.slice(0, 300)); continue; }
      const key = l.kind + l.videoId, t = startOf(url), old = found.get(key);
      if (!old) { found.set(key, { ...l, memo, times: t ? [t] : [] }); continue; }
      repeated++;
      if (memo && !old.memo.includes(memo)) old.memo = [old.memo, memo].filter(Boolean).join(' · ').slice(0, 300);
      if (t && !old.times.includes(t)) old.times.push(t);
    }
  }
  return { items: [...found.values()], other: [...other], repeated };
}
