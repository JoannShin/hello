// 유튜브·비메오 링크를 읽는다. Mac 앱과 온라인 서버가 함께 쓴다.
/** 아는 영상 링크면 { kind, videoId, link }, 아니면 null */
function parseLink(text) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  if (host === 'youtube.com') id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/) || [])[1];
  if (id) return linkOf('youtube', id);
  if (host === 'vimeo.com' || host === 'player.vimeo.com') return linkOf('vimeo', (u.pathname.match(/\/(\d{6,})/) || [])[1]);
  return null;
}
function linkOf(kind, videoId) {
  if (kind === 'youtube' && /^[\w-]{11}$/.test(videoId || '')) return { kind, videoId, link: 'https://www.youtube.com/watch?v=' + videoId };
  if (kind === 'vimeo' && /^\d{6,12}$/.test(videoId || '')) return { kind, videoId, link: 'https://vimeo.com/' + videoId };
  return null;
}
/** 제목, 채널, 표지를 가져온다. 없는 영상이면 null, 인터넷 문제면 오류를 던진다 */
async function fetchInfo(l) {
  const base = l.kind === 'youtube' ? 'https://www.youtube.com/oembed' : 'https://vimeo.com/api/oembed.json';
  const r = await fetch(`${base}?format=json&url=${encodeURIComponent(l.link)}`, { signal: AbortSignal.timeout(8000) });
  if (r.status >= 500 || r.status === 429) throw new Error('oembed ' + r.status);
  if (!r.ok) return null;
  const j = await r.json();
  return { title: j.title || '제목 없음', source: j.author_name || '', duration: j.duration || null, poster: l.kind === 'vimeo' && /^https:\/\/i\.vimeocdn\.com\//.test(j.thumbnail_url || '') ? j.thumbnail_url : null };
}
export { parseLink, linkOf, fetchInfo };
