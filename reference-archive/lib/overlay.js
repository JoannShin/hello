// 유튜브는 재생을 시작하면 몇 초 동안 영상 위에 제목, 채널 이름, 'More videos', 로고를 띄운다.
// 광고 카피가 아니므로 읽은 글자에서 뺀다. 글자가 조금 잘못 읽혀도 알아보도록 비슷한 정도로 견준다.
const plain = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function pairs(s) { const p = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); p.set(k, (p.get(k) || 0) + 1); } return p; }
function alike(a, b) {
  a = plain(a); b = plain(b);
  if (a.length < 2 || b.length < 2) return 0;
  const x = pairs(a), y = pairs(b); let same = 0;
  for (const [k, n] of x) same += Math.min(n, y.get(k) || 0);
  return (2 * same) / (a.length + b.length - 2);
}
/** lines: 위에서 아래 순서로 읽은 글자 */
function withoutPlayer(lines, title) {
  const at = lines.findIndex((l) => alike(l, title.slice(0, Math.max(l.length + 4, 8))) > 0.6);
  return lines.filter((l, i) => {
    if (at >= 0 && (i === at || i === at + 1)) return false; // 제목 바로 아래 줄은 채널 이름
    return alike(l, 'More videos') < 0.6 && alike(l, 'YouTube') < 0.5 && alike(l, '동영상 더보기') < 0.6;
  });
}
module.exports = { withoutPlayer };
