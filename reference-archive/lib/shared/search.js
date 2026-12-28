import { ancestors, categoryOf, concepts, conceptsOf, norm } from './lexicon.js';

const PARTICLES = ['으로부터', '에서는', '이라는', '에서', '에게', '한테', '으로', '부터', '까지', '처럼', '이랑', '하고', '보다', '로', '을', '를', '이', '가', '은', '는', '에', '의', '도', '만', '와', '과', '랑'];
const STOP = new Set(['장면', '영상', '나오는', '나온', '있는', '하는', '오는', '찾아줘', '보여줘', '느낌', '느낌의', '같은']);

const words = (s) => norm(s).match(/[0-9a-z가-힣]+/g) || [];

function stem(w) {
  for (const p of PARTICLES) if (w.length > p.length && w.endsWith(p)) return w.slice(0, -p.length);
  return w;
}
/** '강아지가' → ['강아지가', '강아지'] */
const forms = (w) => [...new Set([w, stem(w)])];

function textHas(text, q) {
  return words(text).some((w) => w === q || (q.length >= 2 ? w.startsWith(q) : /[가-힣]/.test(q) && stem(w) === q));
}

/** 단어 하나가 장면에 얼마나 맞는지. 0이면 안 맞음 */
function scoreWord(word, scene, mode) {
  if (mode === 'copy') {
    const found = (scene.text || []).join(' ').toLowerCase();
    const q = forms(word).find((f) => (f.length >= 2 ? found.includes(f) : textHas(found, f)));
    return q ? { score: 10, via: q } : { score: 0, via: null };
  }
  let best = 0;
  let via = null;
  const hit = (n, v) => { if (n > best) { best = n; via = v; } };
  for (const [i, q] of forms(word).entries()) {
    const qc = conceptsOf(q);
    for (const tag of scene.tags) {
      const t = norm(tag);
      if (t === q) hit(10 - i, tag);
      const tc = conceptsOf(t);
      if (tc.some((c) => qc.includes(c))) hit(8 - i, tag);
      else if (tc.some((c) => ancestors(c).some((a) => qc.includes(a)))) hit(6 - i, tag);
      if (q.length >= 2 && (words(t).includes(q) || t.includes(q))) hit(6 - i, tag);
    }
    if (scene.mood && (norm(scene.mood) === q || conceptsOf(scene.mood).some((c) => qc.includes(c)))) hit(6 - i, scene.mood);
    if (textHas(scene.memo || '', q)) hit(5 - i, '메모');
    if ((scene.text || []).some((x) => textHas(x, q))) hit(4 - i, '화면 글자');
    if (/^[a-z]{3,}$/.test(q) && (scene.labels || []).some((l) => l.split('_').includes(q))) hit(4 - i, q);
  }
  return { score: best, via };
}

function scoreRef(word, ref) {
  for (const q of forms(word)) {
    if (textHas(ref.why || '', q)) return { score: 3, via: '저장 이유' };
    if (textHas(ref.title, q)) return { score: 2, via: '제목' };
    if (textHas(ref.source || '', q)) return { score: 1, via: '출처' };
  }
  return { score: 0, via: null };
}

function searchOne(keyword, refs, mode) {
  let tokens = words(keyword);
  const useful = tokens.filter((t) => !STOP.has(t));
  if (useful.length) tokens = useful;
  // '비 오는 밤'처럼 띄어 쓴 말이 그대로 키워드일 수 있다
  const phrase = norm(keyword), whole = tokens.length > 1 ? conceptsOf(phrase) : [];
  if (whole.length && !['사물', '생물', '배경'].includes(categoryOf(whole[0]))) tokens = [phrase.replaceAll(' ', '')]; // '고속 카메라'를 '카메라'로 찾지 않게
  const said = (tags) => tags.find((t) => norm(t) === phrase || (whole.length && conceptsOf(t).some((c) => whole.includes(c) || ancestors(c).some((a) => whole.includes(a)))));
  const hits = [];
  for (const ref of refs) {
    const own = [];
    for (const scene of ref.scenes) {
      const parts = tokens.map((t) => scoreWord(t, scene, mode)).filter((x) => x.score);
      const exact = mode !== 'copy' && said(scene.tags);
      if (parts.length || exact) {
        const refParts = mode === 'copy' ? 0 : tokens.filter((t) => !scoreWord(t, scene).score && scoreRef(t, ref).score).length;
        own.push({
          ref, scene,
          matched: exact ? tokens.length : parts.length + refParts,
          score: (exact ? 12 : 0) + parts.reduce((a, p) => a + p.score, 0),
          via: [...new Set(exact ? [exact] : parts.map((p) => p.via))],
        });
      }
    }
    if (own.length) { hits.push(...own); continue; }
    // 장면에는 없지만 AI가 훑어본 키워드에 있으면 영상 한 장으로 보여 준다
    if (ref.peek) {
      const seen = { tags: [...ref.peek.tags, ...ref.peek.moods], text: ref.peek.text, labels: ref.peek.labels };
      const looked = tokens.map((t) => { const a = scoreWord(t, seen, mode), b = mode === 'copy' ? a : scoreRef(t, ref); return a.score ? a : b; }).filter((x) => x.score);
      const exact = mode !== 'copy' && said(seen.tags);
      if (looked.length || exact) { hits.push({ ref, scene: null, matched: exact ? tokens.length : looked.length, score: Math.max(1, (exact ? 10 : 0) + looked.reduce((a, p) => a + p.score, 0) - 1), via: [...new Set(exact ? [exact] : looked.map((p) => p.via))] }); continue; }
    }
    if (mode === 'copy') continue;
    // 장면에는 없고 영상 제목이나 저장 이유에만 있으면 영상 한 장으로 보여 준다
    const parts = tokens.map((t) => scoreRef(t, ref)).filter((x) => x.score);
    if (parts.length) {
      hits.push({ ref, scene: null, matched: parts.length, score: parts.reduce((a, p) => a + p.score, 0), via: [...new Set(parts.map((p) => p.via))] });
    }
  }
  const most = Math.max(0, ...hits.map((h) => h.matched));
  return hits.filter((h) => h.matched === most);
}

/** 쉼표로 나눈 키워드마다 찾아서 합친다. 여러 키워드에 맞는 장면이 위로 온다 */
function search(query, refs, mode = 'scene') {
  const keywords = [...new Set(String(query).split(/[,，、]/).map((s) => s.trim()).filter((s) => words(s).length))];
  const merged = new Map();
  const missing = [], wide = {};
  for (const k of keywords) {
    let hits = searchOne(k, refs, mode);
    // AI는 나이나 성별을 구분하지 못한다. '여자아이'가 없으면 '아이'로 넓혀 찾고 알려 준다
    const c = !hits.length && mode !== 'copy' && concepts.get(conceptsOf(k)[0]), up = c && c.category === '인물' && c.parents.find((p) => p !== '사람');
    if (up) { hits = searchOne(up, refs, mode); if (hits.length) wide[k] = up; }
    if (!hits.length) missing.push(k);
    for (const h of hits) {
      const id = h.scene ? h.scene.id : 'ref:' + h.ref.id;
      const m = merged.get(id);
      if (m) {
        m.keywords.push(k); m.score += h.score; m.via = [...new Set([...m.via, ...h.via])];
      } else merged.set(id, { refId: h.ref.id, sceneId: h.scene ? h.scene.id : null, start: h.scene ? h.scene.start : 0, keywords: [k], score: h.score, via: h.via });
    }
  }
  const results = [...merged.values()].sort((a, b) => b.keywords.length - a.keywords.length || b.score - a.score || a.refId.localeCompare(b.refId) || a.start - b.start);
  return { keywords, missing, wide, results };
}

/**
 * 찾은 말이 나오는 순간들. moments: [{ tags, mood, memo, text, … }], 돌려주는 값: [{ moment, words: ['노을'] }]
 * 여러 낱말을 찾으면 더 많이 맞는 순간만 남긴다
 */
function spots(query, moments, mode = 'scene') {
  const found = [];
  for (const moment of moments) {
    const r = search(query, [{ id: 'x', title: '', source: '', why: '', scenes: [{ id: 'x', start: 0, mood: '', memo: '', text: [], labels: [], ...moment }] }], mode).results[0];
    if (r) found.push({ moment, words: r.via });
  }
  const most = Math.max(0, ...found.map((f) => f.words.length));
  return found.filter((f) => f.words.length === most || most < 2);
}

/** 저장할 때 미리 뽑아 두는 찾을 말. [말, 점수] 목록이고 '~'로 시작하면 뜻이 같은 묶음이다 */
function termsOf(tags, mood, talk) {
  const out = new Map();
  const add = (t, n) => { if (t && t.length <= 60 && n > (out.get(t) || 0)) out.set(t, n); };
  for (const tag of tags) {
    const t = norm(tag), letters = [...t];
    add(t, 10);
    for (let i = 1; i < letters.length - 1; i++) add(letters.slice(i).join(''), 6); // '자동차추격'을 '추격'으로도 찾게
    for (const c of conceptsOf(t)) { add('~' + c, 8); for (const a of ancestors(c)) add('~' + a, 6); }
  }
  add(norm(mood || ''), 6);
  const text = new Set(words(talk).flatMap((w) => (stem(w).length === 1 ? [w, stem(w)] : [w])));
  for (const w of [...text].slice(0, 400)) add(w, 5);
  return [...out];
}
/** 검색어를 키워드별로, 단어마다 찾을 조건으로 바꾼다 */
function plan(query) {
  const keywords = [...new Set(String(query).split(/[,，、]/).map((s) => s.trim()).filter((s) => words(s).length))].slice(0, 6);
  return keywords.map((keyword) => {
    let tokens = words(keyword);
    const useful = tokens.filter((t) => !STOP.has(t));
    if (useful.length) tokens = useful;
    return { keyword, phrase: norm(keyword), tokens: [...new Set(tokens)].slice(0, 6).map((t) => {
      const f = forms(t);
      return { starts: f.filter((x) => x.length >= 2), exact: [...f.filter((x) => x.length < 2), ...f.flatMap(conceptsOf).map((c) => '~' + c)] };
    }) };
  });
}

export { plan, search, spots, termsOf };
