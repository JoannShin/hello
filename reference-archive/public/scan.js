// 링크 영상 읽기. 영상을 내려받지 않고, 앱 안에서 재생되는 화면을 보며 컷마다 사진 한 장만 남긴다.
// 컷을 나누는 기준은 analyzer.m의 isCut과 같다.
const GW = 32, GH = 18, STEP = 0.4, MIN_SCENE = 0.5, KEEP = 12, TITLE = 4;

export function signature(px) {
  const rgb = new Float32Array(GW * GH * 3), hist = new Float32Array(64);
  for (let i = 0; i < GW * GH; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    rgb[i * 3] = r / 255; rgb[i * 3 + 1] = g / 255; rgb[i * 3 + 2] = b / 255;
    hist[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)] += 1 / (GW * GH);
  }
  return { rgb, hist };
}
export function pixelDiff(a, b) { let t = 0; for (let i = 0; i < a.rgb.length; i++) t += Math.abs(a.rgb[i] - b.rgb[i]); return t / a.rgb.length; }
function histDiff(a, b) { let t = 0; for (let i = 0; i < 64; i++) t += Math.abs(a.hist[i] - b.hist[i]); return t / 2; }
export function isCut(a, b) { const p = pixelDiff(a, b); return p > 0.20 || (p > 0.11 && histDiff(a, b) > 0.25); }

/** 화면을 차례로 받아 컷으로 나눈다. frame은 { t, sig, image } */
export class Cutter {
  scenes = []; recent = []; anchor = null; now = null;
  add(frame) {
    if (!this.now) { this.now = { start: 0, frames: [frame] }; this.anchor = frame; return; }
    this.recent.push(frame);
    if (frame.t - this.anchor.t < STEP) return;
    if (isCut(this.anchor.sig, frame.sig)) {
      // 0.4초 사이에서 새 화면으로 바뀐 첫 순간을 찾는다
      const i = this.recent.findIndex((f) => pixelDiff(f.sig, this.anchor.sig) >= pixelDiff(f.sig, frame.sig));
      this.keep(this.recent.slice(0, i));
      const at = this.recent[i].t;
      if (at - this.now.start >= MIN_SCENE) {
        this.scenes.push({ ...this.now, end: at });
        this.now = { start: at, frames: [], every: 0 };
      } else this.now.frames = [];
      this.keep(this.recent.slice(i));
    } else this.keep(this.recent);
    this.recent = []; this.anchor = frame;
  }
  /** 긴 장면도 사진을 몇 장만 들고 있게, 가득 차면 하나 걸러 버린다 */
  keep(frames) {
    const s = this.now;
    for (const f of frames) {
      if (s.frames.length && f.t - s.frames.at(-1).t < (s.every || 0)) continue;
      s.frames.push(f);
      if (s.frames.length > KEEP) { s.frames = s.frames.filter((_, i) => i % 2 === 0); s.every = (s.every || 0.1) * 2; }
    }
  }
  /** 끝내고 장면마다 가운데 사진 하나를 고른다 */
  finish(end) {
    if (!this.now) return [];
    this.keep(this.recent); this.recent = [];
    return [...this.scenes, { ...this.now, end: Math.max(end, this.now.start + 0.1) }].filter((s) => s.frames.length).map((s) => {
      const mid = (s.start + s.end) / 2;
      // 재생 직후 몇 초는 재생기가 제목을 띄우므로, 고를 수 있으면 그 뒤의 사진을 쓴다
      const clear = s.frames.filter((f) => f.t >= TITLE);
      const best = (clear.length ? clear : s.frames).reduce((a, b) => (Math.abs(b.t - mid) < Math.abs(a.t - mid) ? b : a));
      return { start: s.start, end: s.end, image: best.image };
    });
  }
}

/** 유튜브·비메오 재생기가 알려 주는 진짜 재생 위치. 앞에 나오는 광고 동안에는 움직이지 않는다 */
function follow(ref, frame) {
  const pos = { t: 0, at: 0, playing: false, ended: false, duration: ref.duration || 0, error: false };
  const youtube = ref.kind === 'youtube', origin = youtube ? 'https://www.youtube.com' : 'https://player.vimeo.com';
  const send = (m) => frame.contentWindow?.postMessage(JSON.stringify(m), origin);
  const move = (t) => { if (t !== pos.t) { pos.t = t; pos.at = performance.now(); } };
  const hello = () => { if (youtube) send({ event: 'listening', id: 1, channel: 'widget' }); else for (const value of ['playProgress', 'timeupdate', 'pause', 'finish', 'ended', 'error']) send({ method: 'addEventListener', value }); };
  const hear = (e) => {
    if (e.origin !== origin || e.source !== frame.contentWindow) return;
    let m; try { m = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    if (youtube) {
      if (m.event === 'onError') pos.error = true;
      const i = m.info;
      if (!i || typeof i !== 'object') return;
      if (i.duration) pos.duration = i.duration;
      // 소리 없이 틀면 유튜브가 자막을 저절로 켠다. 대사가 광고 카피로 읽히지 않게 끈다
      if (i.playerState === 1) send({ event: 'command', func: 'unloadModule', args: ['captions'] });
      if (typeof i.currentTime === 'number') move(i.currentTime);
      if (typeof i.playerState === 'number') { pos.playing = i.playerState === 1; if (i.playerState === 0) pos.ended = true; }
    } else {
      if (m.event === 'ready') hello();
      if (m.event === 'error') pos.error = true;
      if ((m.event === 'timeupdate' || m.event === 'playProgress') && m.data) { pos.playing = true; pos.duration = m.data.duration || pos.duration; move(Number(m.data.seconds)); }
      if (m.event === 'pause') pos.playing = false;
      if (m.event === 'ended' || m.event === 'finish') pos.ended = true;
    }
  };
  addEventListener('message', hear);
  frame.addEventListener('load', hello);
  const again = setInterval(() => { if (!pos.at) hello(); }, 500);
  return {
    pos,
    /** 재생 중일 때만 지금 위치를 돌려준다 */
    now() { const gap = (performance.now() - pos.at) / 1000; return pos.at && pos.t > 0 && pos.playing && gap < 1 ? pos.t + gap : null; },
    close() { removeEventListener('message', hear); clearInterval(again); },
  };
}

export async function askScreen() {
  const md = navigator.mediaDevices;
  if (!md?.getDisplayMedia || !md.setCaptureHandleConfig) throw new Error('링크 영상 분석은 크롬에서만 할 수 있어요. 크롬으로 이 앱을 열어 주세요.');
  const handle = crypto.randomUUID();
  md.setCaptureHandleConfig({ handle, permittedOrigins: [location.origin] });
  let stream;
  try { stream = await md.getDisplayMedia({ video: { frameRate: 30, cursor: 'never' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' }); } catch (e) {
    throw new Error(e.name === 'NotAllowedError' ? '화면 보기를 허락하지 않아서 분석하지 않았어요.' : '화면을 볼 수 없었어요. 다시 눌러 주세요.');
  }
  const track = stream.getVideoTracks()[0];
  if (track.getCaptureHandle?.()?.handle !== handle) { track.stop(); throw new Error('PICKUT 화면(이 탭)을 골라야 분석할 수 있어요.'); }
  return stream;
}

/** 재생을 끝까지 보며 컷을 모은다. stop.now가 true가 되면 거기까지만 쓴다 */
export async function scan({ ref, stream, frame, onProgress, stop }) {
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
  const track = stream.getVideoTracks()[0];
  const small = new OffscreenCanvas(GW, GH).getContext('2d', { willReadFrequently: true });
  small.imageSmoothingQuality = 'high';
  const cutter = new Cutter(), player = follow(ref, frame), { pos } = player;
  let last = 0, moved = performance.now();
  try {
    await video.play();
    for (;;) {
      await new Promise((r) => setTimeout(r, 90));
      if (pos.error) throw new Error('이 영상은 다른 곳에서 재생할 수 없게 막혀 있어요. 캡처를 넣어 분석해 주세요.');
      if (stop.cancel) return null;
      if (stop.now || track.readyState === 'ended' || pos.ended || (pos.duration && last > pos.duration - 0.35)) break;
      const t = player.now();
      if (t === null || t <= last) {
        if (performance.now() - moved > (last ? 30000 : 120000)) { if (last) break; throw new Error('영상이 재생되지 않아서 분석하지 못했어요. 잠시 뒤 다시 해 주세요.'); }
        onProgress({ t: last, duration: pos.duration, waiting: performance.now() - moved > 1500 });
        continue;
      }
      const box = frame.getBoundingClientRect(), k = video.videoWidth / innerWidth;
      if (box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth) throw new Error('영상이 화면 밖으로 나가서 멈췄어요. 창을 키우고 다시 해 주세요.');
      const w = Math.min(1280, Math.round(box.width * k)), h = Math.round(w * box.height / box.width);
      const pic = new OffscreenCanvas(w, h);
      pic.getContext('2d').drawImage(video, box.left * k, box.top * k, box.width * k, box.height * k, 0, 0, w, h);
      small.drawImage(pic, 0, 0, GW, GH);
      cutter.add({ t, sig: signature(small.getImageData(0, 0, GW, GH).data), image: pic });
      last = t; moved = performance.now();
      onProgress({ t, duration: pos.duration, waiting: false });
    }
  } finally {
    player.close(); track.stop(); video.srcObject = null;
  }
  const whole = !stop.now && pos.duration && last > pos.duration - 1.5;
  const scenes = cutter.finish(whole ? pos.duration : last);
  if (!scenes.length) throw new Error('읽은 화면이 없어요. 영상이 재생된 뒤에 멈춰 주세요.');
  const out = [];
  for (const s of scenes) {
    const bytes = new Uint8Array(await (await s.image.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer());
    let b = ''; for (let i = 0; i < bytes.length; i += 8192) b += String.fromCharCode(...bytes.subarray(i, i + 8192));
    out.push({ start: Math.round(s.start * 100) / 100, end: Math.round(s.end * 100) / 100, image: btoa(b) });
  }
  return { duration: pos.duration || null, scenes: out };
}
