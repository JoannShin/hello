// 보드 이름 다듬기와, Mac과 웹의 보드를 서로 맞추는 규칙. 두 곳이 함께 쓴다.
/** 두 곳에서 같은 보드로 알아보도록 이름을 똑같이 다듬는다 */
export const boardName = (v) => (typeof v === 'string' ? v : '').normalize('NFC').replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 40).trim();
export const itemKey = (board, x) => JSON.stringify([board, x.kind, x.videoId]);
const boardOf = (key) => JSON.parse(key)[0];
const minus = (a, ...others) => [...a].filter((x) => !others.some((o) => o.has(x)));
const both = (a, b) => [...a].filter((x) => b.has(x));

/**
 * base: 지난번에 맞춘 모습, mine: 지금 이 Mac, theirs: 지금 웹. 모두 { boards: Set(이름), items: Set(itemKey) }
 * 지난번과 달라진 것만 서로에게 전하므로, 한쪽에서 지운 것이 다른 쪽 때문에 되살아나지 않는다.
 */
export function merge(base, mine, theirs) {
  const change = (from, to) => ({ // from에서 바뀐 것을 to에 전한다
    add: minus(from.items, base.items, to.items), remove: both(new Set(minus(base.items, from.items)), to.items),
    addBoards: minus(from.boards, base.boards, to.boards), dropBoards: both(new Set(minus(base.boards, from.boards)), to.boards),
  });
  const up = change(mine, theirs), down = change(theirs, mine);
  // 한쪽이 지운 보드에 다른 쪽이 새 영상을 넣었다면, 보드를 지우지 않고 새 영상만 남긴다
  const keep = (dropped, added, back) => {
    const alive = new Set(added.map(boardOf));
    for (const b of dropped.dropBoards.filter((x) => alive.has(x))) back.addBoards.push(b);
    dropped.dropBoards = dropped.dropBoards.filter((x) => !alive.has(x));
  };
  keep(down, up.add, up); keep(up, down.add, down);
  const after = (s, c) => ({ boards: new Set([...minus(s.boards, new Set(c.dropBoards)), ...c.addBoards]), items: new Set([...minus(s.items, new Set(c.remove)), ...c.add]) });
  return { up, down, next: after(theirs, up) };
}
