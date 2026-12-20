/* ================= ffmpeg.wasm 後備解碼 ================= */
const FF = (() => {
  const CDN = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd/';
  const own = location.protocol.startsWith('http') ? new URL('ffmpeg/', location.href).href : CDN;
  const code = `
let core=null,cur=0;
async function boot(base){importScripts(base+'ffmpeg-core.js');core=await createFFmpegCore({mainScriptUrlOrBlob:base+'ffmpeg-core.js#'+btoa(JSON.stringify({wasmURL:base+'ffmpeg-core.wasm',workerURL:''}))});
 core.setLogger(()=>{});core.setProgress(p=>self.postMessage({id:cur,progress:p.progress}));}
self.onmessage=async e=>{const{id,bases,name,data,args}=e.data;cur=id;
 try{if(!core){let err;for(const b of bases){try{await boot(b);err=null;break}catch(x){err=x;core=null}}if(err)throw err}
  core.FS.writeFile(name,new Uint8Array(data));core.exec('-i',name,...args,'out.flac');
  let out;try{out=core.FS.readFile('out.flac')}catch(x){}
  try{core.FS.unlink(name)}catch(x){}try{core.FS.unlink('out.flac')}catch(x){}core.reset&&core.reset();
  if(!out||!out.length)throw new Error('decode');self.postMessage({id,out},[out.buffer]);
 }catch(x){self.postMessage({id,error:String(x&&x.message||x)})}};`;
  let w = null, seq = 0; const jobs = new Map(); let chain = Promise.resolve();
  function worker() {
    if (w) return w;
    w = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    w.onmessage = e => { const j = jobs.get(e.data.id); if (!j) return; if ('progress' in e.data) return j.p?.(e.data.progress); jobs.delete(e.data.id); e.data.error ? j.rej(new Error(e.data.error)) : j.res(e.data.out); };
    w.onerror = e => { for (const j of jobs.values()) j.rej(new Error('worker')); jobs.clear(); w = null; };
    return w;
  }
  function decode(file, ext, onProgress) {
    const run = async () => {
      const data = await file.arrayBuffer(); const id = ++seq;
      return new Promise((res, rej) => { jobs.set(id, { res, rej, p: onProgress }); worker().postMessage({ id, bases: own === CDN ? [CDN] : [own, CDN], name: 'in.' + (ext || 'bin'), data, args: ['-vn', '-map', '0:a:0', '-c:a', 'flac', '-compression_level', '0'] }, [data]); })
        .then(out => new Blob([out], { type: 'audio/flac' }));
    };
    const p = chain.then(run, run); chain = p.catch(() => {}); return p;
  }
  return { decode };
})();

/* ================= 播放引擎 ================= */
const Player = (() => {
  const S = LS.get('settings', {});
  const set = Object.assign({ xf: 0, smartXf: true, wall: false, speed: 1, pitch: 0, vol: 0.85, muted: false, eqOn: false, eq: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], pre: 0, preset: 'flat', followArt: true, motion: 'elegant', coverFx: 'squeeze', bg: 'flute', bgMo: 'weave', colorMode: S.followArt === false ? 'fixed' : 'art', seedH: 25, seedC: 0.13, scheme: 'auto', rail: innerWidth >= 1100 ? 'wide' : 'compact', nav: ['home', 'stats', 'songs', 'albums', 'artists', 'genres', 'folders', 'playlists'] }, S);
  if (!set.homeAdded) { if (!set.nav.includes('home')) set.nav = ['home', ...set.nav]; set.homeAdded = true; LS.set('settings', set); }
  if (!set.statsAdded) { if (!set.nav.includes('stats')) set.nav = [...set.nav, 'stats']; set.statsAdded = true; LS.set('settings', set); }
  const saveSet = debounce(() => LS.set('settings', set), 200);
  const FREQ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const NATIVE_NO = new Set(['ape', 'wma', 'wv', 'tta', 'dsf', 'dff', 'mpc', 'tak', 'ac3', 'eac3', 'dts', 'amr', 'ra', 'rm', 'aif', 'aiff', 'aifc', 'alac', 'spx', '3gp']);
  const probe = new Audio();
  const canNative = t => {
    if (NATIVE_NO.has(t.ext)) { if (/^aif/.test(t.ext) && probe.canPlayType('audio/aiff')) return true; return false; }
    if (t.codec === 'ALAC') return !!probe.canPlayType('audio/mp4; codecs="alac"');
    if (t.ext === 'mka' || t.ext === 'caf') return false;
    return true;
  };

  if (!S.bgV) { if (set.bg === 'flow') set.bg = 'flute'; set.bgV = 2; }
  if (set.bgV < 3) { if (set.coverFx === 'slide') set.coverFx = 'squeeze'; set.bgV = 3; }
  if (set.bgV < 4) { set.bgMo = 'weave'; set.bgV = 4; }
  let ctx = null, mg, pre, filters = [], vol, sleepG, analyser, lim, limG, pkCtx = null, pkF = null;
  const decks = [0, 1].map(() => { const el = new Audio(); el.preload = 'auto'; return { el, src: null, g: null, t: null, url: '', ready: false }; });
  let cur = 0; // decks[cur] 為目前播放
  const st = { queue: [], orig: null, qi: -1, shuffle: false, repeat: 0, playing: false, busy: false, transitioning: false, stopAfter: false, sleepAt: 0 };
  const subs = []; const emit = (what) => subs.forEach(f => f(what));
  const decoded = new Map(); // id -> url（LRU）

  function ensureCtx() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    try { ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' }); } catch { return; }
    mg = ctx.createGain(); pre = ctx.createGain(); vol = ctx.createGain(); sleepG = ctx.createGain(); analyser = ctx.createAnalyser(); analyser.fftSize = 256;
    filters = FREQ.map((f, i) => { const b = ctx.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === 9 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1.1; return b; });
    for (const d of decks) { d.el.volume = 1; d.src = ctx.createMediaElementSource(d.el); d.g = ctx.createGain(); d.g.gain.value = d === decks[cur] ? 1 : 0; d.src.connect(d.g).connect(mg); }
    mg.connect(pre); let n = pre; for (const f of filters) { n.connect(f); n = f; } lim = ctx.createDynamicsCompressor(); lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.14; limG = ctx.createGain(); limG.gain.value = 0.89;
    n.connect(lim).connect(limG).connect(vol).connect(sleepG).connect(analyser).connect(ctx.destination);
    applyEq(); applyVol(); applyTempo();
  }
  /* 音調：兩條延遲線輪流用鋸齒波掃延遲時間（延遲變長＝降調、變短＝升調），交接處淡入淡出。全用瀏覽器內建節點，不需要另外載入程式 */
  let pitchNode = null, pitchOn = false;
  function makePitch() {
    const sr = ctx.sampleRate, BUF = 0.1, FADE = 0.05, n1 = Math.round(BUF * sr), n2 = Math.round((BUF - 2 * FADE) * sr), len = n1 + n2, fl = Math.round(FADE * sr);
    const ramp = up => { const b = ctx.createBuffer(1, len, sr), d = b.getChannelData(0); for (let i = 0; i < n1; i++) d[i] = up ? (n1 - i) / n1 : i / n1; return b; };
    const fadeB = ctx.createBuffer(1, len, sr), fd = fadeB.getChannelData(0); for (let i = 0; i < n1; i++) fd[i] = i < fl ? Math.sqrt(i / fl) : i >= n1 - fl ? Math.sqrt(Math.max(0, 1 - (i - (n1 - fl)) / fl)) : 1;
    const src = b => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; return s; };
    const input = ctx.createGain(), output = ctx.createGain(), dn = ramp(false), up = ramp(true);
    const m = [src(dn), src(dn), src(up), src(up)], mg4 = m.map(() => ctx.createGain()), g1 = ctx.createGain(), g2 = ctx.createGain(), d1 = ctx.createDelay(1), d2 = ctx.createDelay(1), f1 = src(fadeB), f2 = src(fadeB), x1 = ctx.createGain(), x2 = ctx.createGain();
    m.forEach((s, i) => s.connect(mg4[i])); mg4[0].connect(g1); mg4[1].connect(g2); mg4[2].connect(g1); mg4[3].connect(g2);
    g1.connect(d1.delayTime); g2.connect(d2.delayTime); x1.gain.value = 0; x2.gain.value = 0; f1.connect(x1.gain); f2.connect(x2.gain);
    input.connect(d1).connect(x1).connect(output); input.connect(d2).connect(x2).connect(output);
    const t = ctx.currentTime + 0.05, t2 = t + BUF - FADE; m[0].start(t); m[1].start(t2); m[2].start(t); m[3].start(t2); f1.start(t); f2.start(t2);
    const setRatio = r => { const k = r - 1, upw = k > 0; mg4[0].gain.value = mg4[1].gain.value = upw ? 0 : 1; mg4[2].gain.value = mg4[3].gain.value = upw ? 1 : 0; g1.gain.setTargetAtTime(BUF * Math.abs(k), ctx.currentTime, 0.02); g2.gain.setTargetAtTime(BUF * Math.abs(k), ctx.currentTime, 0.02); };
    return { input, output, setRatio };
  }
  /* 速度用瀏覽器內建的變速不變調；音調另外處理，兩者互不影響 */
  function applyTempo() {
    const sp = clamp(+set.speed || 1, 0.5, 2);
    for (const d of decks) { d.el.preservesPitch = true; d.el.defaultPlaybackRate = sp; d.el.playbackRate = sp; }
    if (!ctx) return;
    const want = !!set.pitch;
    if (want && !pitchNode) pitchNode = makePitch();
    if (want !== pitchOn) { try { mg.disconnect(); } catch {} if (want) { mg.connect(pitchNode.input); pitchNode.output.connect(pre); } else { try { pitchNode.output.disconnect(); } catch {} mg.connect(pre); } pitchOn = want; }
    if (want) pitchNode.setRatio(2 ** (set.pitch / 12));
  }
  /* 等化器曲線的最高點（dB）。推高的頻段會讓波形超過 0dB 而破音，所以前級自動降回來。 */
  const PKF = Float32Array.from({ length: 64 }, (_, i) => 20 * 1000 ** (i / 63)), PKM = new Float32Array(64), PKP = new Float32Array(64);
  function eqPeak() {
    try {
      if (!pkF) { pkCtx = new OfflineAudioContext(1, 1, 44100); pkF = FREQ.map((f, i) => { const b = pkCtx.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === 9 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1.1; return b; }); }
      const tot = new Float32Array(64);
      pkF.forEach((b, i) => { b.gain.value = set.eq[i]; b.getFrequencyResponse(PKF, PKM, PKP); for (let k = 0; k < 64; k++) tot[k] += 20 * Math.log10(PKM[k]); });
      return Math.max(...tot);
    } catch { return Math.max(0, ...set.eq); }
  }
  function applyEq() {
    if (!ctx) return; const on = set.eqOn;
    filters.forEach((f, i) => f.gain.setTargetAtTime(on ? set.eq[i] : 0, ctx.currentTime, 0.03));
    pre.gain.setTargetAtTime(on ? 10 ** ((set.pre - Math.max(0, eqPeak() + set.pre)) / 20) : 1, ctx.currentTime, 0.03);
  }
  function applyVol() { const v = set.muted ? 0 : set.vol ** 2; if (ctx) vol.gain.setTargetAtTime(v, ctx.currentTime, 0.02); else for (const d of decks) d.el.volume = v; }
  const ramp = (param, to, sec) => { const t = ctx.currentTime; param.cancelScheduledValues(t); param.setValueAtTime(param.value, t); param.linearRampToValueAtTime(to, t + sec); };
  const curveRamp = (param, up, sec) => { const n = 64, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1); c[i] = up ? Math.sin(x * Math.PI / 2) : Math.cos(x * Math.PI / 2); } const t = ctx.currentTime; param.cancelScheduledValues(t); try { param.setValueCurveAtTime(c, t, sec); } catch { ramp(param, up ? 1 : 0, sec); } };

  /* ---------- 取得可播放的網址 ---------- */
  async function playable(t, progress) {
    if (decoded.has(t.id)) { const u = decoded.get(t.id); decoded.delete(t.id); decoded.set(t.id, u); return { url: u, temp: false }; }
    const f = await Lib.file(t);
    if (canNative(t)) return { url: URL.createObjectURL(f), temp: true, file: f };
    return { url: await decodeUrl(t, f, progress), temp: false };
  }
  async function decodeUrl(t, f, progress) {
    const blob = await FF.decode(f, t.ext, progress);
    const u = URL.createObjectURL(blob); decoded.set(t.id, u);
    while (decoded.size > 4) { const [k, v] = decoded.entries().next().value; if (decks.some(d => d.url === v)) break; URL.revokeObjectURL(v); decoded.delete(k); }
    return u;
  }
  function loadDeck(d, t, progress) {
    return new Promise(async (res, rej) => {
      d.ready = false; d.t = t;
      let p; try { p = await playable(t, progress); } catch (e) { return rej(e); }
      if (d.t !== t) return rej(new Error('stale'));
      const old = d.url; d.url = p.url; d.temp = p.temp;
      const el = d.el; let tried = false;
      const ok = () => { cleanup(); d.ready = true; if (old && old !== p.url && !Array.from(decoded.values()).includes(old)) URL.revokeObjectURL(old); res(d); };
      const bad = async () => {
        cleanup(); if (tried || d.t !== t) return rej(new Error('play'));
        tried = true; // 原生不行 → ffmpeg
        try { const u = await decodeUrl(t, p.file || await Lib.file(t), progress); if (p.temp) URL.revokeObjectURL(p.url); if (d.t !== t) return rej(new Error('stale')); d.url = u; d.temp = false; const fail = () => { el.removeEventListener('canplay', ok2); rej(new Error('decode')); }, ok2 = () => { el.removeEventListener('error', fail); ok(); }; el.src = u; el.addEventListener('canplay', ok2, { once: true }); el.addEventListener('error', fail, { once: true }); } catch (e) { rej(e); }
      };
      const cleanup = () => { el.removeEventListener('canplay', ok); el.removeEventListener('error', bad); };
      el.addEventListener('canplay', ok, { once: true }); el.addEventListener('error', bad, { once: true });
      el.src = p.url; el.load();
    });
  }

  /* ---------- 佇列 ---------- */
  const track = () => Lib.L.byId.get(st.queue[st.qi]);
  const nextIndex = (manual) => {
    if (!st.queue.length) return -1;
    if (st.repeat === 2 && !manual) return st.qi;
    if (st.qi + 1 < st.queue.length) return st.qi + 1;
    return st.repeat === 1 || manual ? 0 : -1;
  };
  function shuffleArr(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function setQueue(ids, start = 0, opts = {}) {
    st.queue = ids.filter(id => Lib.L.byId.has(id)); st.orig = null;
    if (opts.shuffle) { st.shuffle = true; st.orig = [...st.queue]; const first = opts.random ? st.queue[Math.random() * st.queue.length | 0] : st.queue[start]; st.queue = [first, ...shuffleArr(st.queue.filter(x => x !== first))]; start = 0; }
    else if (st.shuffle) { st.orig = [...st.queue]; const first = st.queue[start]; st.queue = [first, ...shuffleArr(st.queue.filter((x, i) => i !== start))]; start = 0; }
    st.qi = start; saveQ(); emit('queue'); return playAt(start);
  }
  function toggleShuffle() {
    st.shuffle = !st.shuffle; const id = st.queue[st.qi];
    if (st.shuffle) { st.orig = [...st.queue]; st.queue = [id, ...shuffleArr(st.queue.filter((x, i) => i !== st.qi))].filter(Boolean); st.qi = id ? 0 : -1; }
    else if (st.orig) { st.queue = st.orig; st.orig = null; st.qi = Math.max(0, st.queue.indexOf(id)); }
    resetNext(); saveQ(); emit('queue'); emit('mode');
  }
  function cycleRepeat() { st.repeat = (st.repeat + 1) % 3; resetNext(); saveQ(); emit('mode'); }
  function playNext(ids) { st.queue.splice(st.qi + 1, 0, ...ids); if (st.orig) st.orig.push(...ids); if (st.qi < 0) return setQueue(ids); resetNext(); saveQ(); emit('queue'); }
  function enqueue(ids) { st.queue.push(...ids); if (st.orig) st.orig.push(...ids); if (st.qi < 0) return setQueue(ids); resetNext(); saveQ(); emit('queue'); }
  function removeAt(i) { if (i === st.qi) return; const [id] = st.queue.splice(i, 1); if (st.orig) { const k = st.orig.indexOf(id); if (k >= 0) st.orig.splice(k, 1); } // 隨機模式下也要從原順序拿掉，不然關掉隨機會跑回來
    if (i < st.qi) st.qi--; resetNext(); saveQ(); emit('queue'); }
  function move(from, to) { const [x] = st.queue.splice(from, 1); st.queue.splice(to, 0, x); if (st.qi === from) st.qi = to; else if (from < st.qi && to >= st.qi) st.qi--; else if (from > st.qi && to <= st.qi) st.qi++; resetNext(); saveQ(); emit('queue'); }
  function clearQueue() { const id = st.queue[st.qi]; st.queue = id ? [id] : []; st.orig = null; st.qi = id ? 0 : -1; resetNext(); saveQ(); emit('queue'); }
  const saveQ = debounce(() => DB.put('kv', 'q', { queue: st.queue, orig: st.orig, qi: st.qi, shuffle: st.shuffle, repeat: st.repeat, pos: decks[cur].el.currentTime || 0 }), 400);

  /* ---------- 播放 ---------- */
  let sess = null;
  const flush = () => { if (sess && sess.secs > 2) Lists.log(sess.id, sess.secs, sess.dur); sess = null; };
  const begin = t => { sess = { id: t.id, secs: 0, at: 0, dur: t.dur || 0 }; };
  addEventListener('pagehide', flush);
  let token = 0;
  async function playAt(i, { fade = true, autoplay = true, pos = 0 } = {}) {
    ensureCtx();
    const t = Lib.L.byId.get(st.queue[i]); if (!t) return;
    const my = ++token; st.qi = i; st.transitioning = false; counted = false; flush(); begin(t);
    const old = decks[cur]; const nd = decks[1 - cur];
    st.busy = true; emit('track'); emit('busy');
    try { await loadDeck(nd, t, p => emit({ progress: p })); }
    catch (e) { if (my !== token) return; st.busy = false; emit('busy'); if (e.message === 'stale') return; emit({ error: e, t }); return; }
    if (my !== token) return;
    st.busy = false; emit('busy');
    // 舊的淡出
    if (ctx && !old.el.paused) { curveRamp(old.g.gain, false, fade ? 0.35 : 0.05); const oe = old.el; setTimeout(() => { if (decks[cur] !== old) oe.pause(); }, 420); } else old.el.pause();
    cur = 1 - cur;
    nd.el.currentTime = pos || 0;
    if (ctx) { nd.g.gain.cancelScheduledValues(ctx.currentTime); nd.g.gain.setValueAtTime(autoplay && fade && old.t ? 0 : 1, ctx.currentTime); if (autoplay && fade && old.t) curveRamp(nd.g.gain, true, 0.35); mg.gain.cancelScheduledValues(ctx.currentTime); mg.gain.setValueAtTime(1, ctx.currentTime); }
    if (autoplay) { try { await nd.el.play(); st.playing = true; } catch { st.playing = false; } } else st.playing = false;
    resetNext(); emit('state'); emit('track'); saveQ(); media();
  }
  async function toggle() {
    ensureCtx(); const d = decks[cur];
    if (!d.t) { if (st.qi >= 0) return playAt(st.qi, { pos: restorePos }); return; }
    if (st.playing) { st.playing = false; emit('state'); if (ctx) { ramp(mg.gain, 0, 0.18); await sleep(190); } if (!st.playing) d.el.pause(); }
    else { st.playing = true; emit('state'); if (ctx) { mg.gain.cancelScheduledValues(ctx.currentTime); mg.gain.setValueAtTime(0, ctx.currentTime); } try { await d.el.play(); } catch { st.playing = false; emit('state'); return; } if (ctx) ramp(mg.gain, 1, 0.25); }
    media(); saveQ();
  }
  function next(manual = true) { const n = nextIndex(manual); if (n < 0) { stop(); return; } if (manual && st.repeat === 2) return playAt((st.qi + 1) % st.queue.length); playAt(n); }
  function prev() { const d = decks[cur]; if (d.el.currentTime > 3 || (st.qi <= 0 && !(st.repeat === 1 && st.queue.length > 1))) { seek(0); if (!st.playing) toggle(); return; } playAt(st.qi > 0 ? st.qi - 1 : st.queue.length - 1); } // 全部重複時第一首往前＝最後一首
  function stop() { const d = decks[cur]; st.playing = false; d.el.pause(); emit('state'); media(); }
  function seek(s) { const d = decks[cur]; if (!d.t || !isFinite(s)) return; d.el.currentTime = clamp(s, 0, d.el.duration || 0); st.transitioning = false; if (decks[1 - cur].ready) decks[1 - cur].el.currentTime = 0; emit('time'); msPos(); }

  /* ---------- 下一首預載、無縫與交叉淡入淡出 ---------- */
  let nextLoading = null;
  function resetNext() { const nd = decks[1 - cur]; if (nd.el.paused && !st.transitioning) { nd.ready = false; nd.t = null; } nextLoading = null; }
  function xfFor(a, b) {
    if (!set.xf) return 0;
    if (set.smartXf && a && b && a.ak === b.ak && b.track === a.track + 1) return 0; // 同專輯連續曲目 → 無縫
    return set.xf;
  }
  let counted = false;
  function tick() {
    const d = decks[cur], el = d.el, t = d.t;
    if (sess) { if (t && t.id === sess.id && st.playing && !el.paused) { const n = performance.now(); if (sess.at) sess.secs += Math.min(1, (n - sess.at) / 1000); sess.at = n; if (isFinite(el.duration)) sess.dur = el.duration; } else sess.at = 0; }
    if (!t || !st.playing) return;
    const dur = el.duration, rem = dur - el.currentTime;
    if (!counted && (el.currentTime > 30 || el.currentTime > dur / 2)) { counted = true; Lists.played(t.id); }
    if (!isFinite(dur) || st.transitioning) return;
    const ni = nextIndex(false); const nt = ni >= 0 ? Lib.L.byId.get(st.queue[ni]) : null;
    if (st.stopAfter || !nt) return;
    const nd = decks[1 - cur];
    if (rem < 45 && nd.t !== nt && !nextLoading) { nextLoading = loadDeck(nd, nt).catch(() => {}).finally(() => { nextLoading = null; }); }
    const xf = Math.min(xfFor(t, nt), dur / 3);
    if (nd.ready && nd.t === nt && rem <= Math.max(xf, 0.045)) {
      st.transitioning = true; const old = d;
      nd.el.currentTime = 0;
      if (ctx) { if (xf > 0) { nd.g.gain.setValueAtTime(0, ctx.currentTime); curveRamp(nd.g.gain, true, xf); curveRamp(old.g.gain, false, xf); } else { nd.g.gain.cancelScheduledValues(ctx.currentTime); nd.g.gain.setValueAtTime(1, ctx.currentTime); } }
      nd.el.play().catch(() => {});
      cur = 1 - cur; st.qi = ni; counted = false; flush(); begin(nt);
      old.el.addEventListener('ended', () => { if (decks[cur] !== old) { old.el.pause(); old.t = null; old.ready = false; } }, { once: true });
      setTimeout(() => { st.transitioning = false; if (decks[cur] !== old && !old.el.paused) { old.el.pause(); } old.t = null; old.ready = false; }, (xf + 0.6) * 1000);
      emit('track'); emit('queue'); saveQ(); media();
    }
  }
  setInterval(tick, 40);
  for (const d of decks) {
    d.el.addEventListener('ended', () => {
      if (d !== decks[cur]) return;
      if (st.stopAfter) { st.stopAfter = false; st.sleepAt = 0; st.playing = false; flush(); emit('state'); emit('sleep'); media(); return; }
      const ni = nextIndex(false); if (ni < 0) { st.playing = false; flush(); emit('state'); media(); return; }
      if (!st.transitioning) playAt(ni, { fade: false });
    });
    d.el.addEventListener('timeupdate', () => d === decks[cur] && emit('time'));
    d.el.addEventListener('loadedmetadata', () => { if (d.t && (!d.t.dur || Math.abs(d.t.dur - d.el.duration) > 2) && isFinite(d.el.duration)) { d.t.dur = d.el.duration; Lib.save(); } });
  }

  /* ---------- 睡眠定時 ---------- */
  let sleepTimer = 0;
  function sleepIn(min) {
    clearInterval(sleepTimer); st.stopAfter = false; st.sleepAt = 0; st._fading = false; // 淡出中取消再重設時，旗標沒清掉下一次就不會淡出
    if (ctx) { sleepG.gain.cancelScheduledValues(ctx.currentTime); sleepG.gain.setValueAtTime(1, ctx.currentTime); }
    if (min === 'end') { st.stopAfter = true; }
    else if (min > 0) {
      st.sleepAt = Date.now() + min * 60000;
      sleepTimer = setInterval(() => {
        const left = st.sleepAt - Date.now();
        if (left <= 12000 && ctx && !st._fading) { st._fading = true; ramp(sleepG.gain, 0, Math.max(0.5, left / 1000)); }
        if (left <= 0) { clearInterval(sleepTimer); st.sleepAt = 0; st._fading = false; decks[cur].el.pause(); st.playing = false; if (ctx) setTimeout(() => { sleepG.gain.cancelScheduledValues(ctx.currentTime); sleepG.gain.setValueAtTime(1, ctx.currentTime); }, 300); emit('state'); media(); saveQ(); }
        emit('sleep');
      }, 1000);
    }
    emit('sleep');
  }

  /* ---------- 系統媒體控制 ---------- */
  async function media() {
    if (!('mediaSession' in navigator)) return;
    const t = track(); if (!t) return;
    const art = await Lib.artUrl(t.art);
    try { navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album, artwork: art ? [{ src: art, sizes: '384x384' }] : [] }); } catch {}
    navigator.mediaSession.playbackState = st.playing ? 'playing' : 'paused';
    msPos();
  }
  /* 系統媒體控制（鎖定畫面、耳機、工作列）上的進度條 */
  function msPos() {
    const el = decks[cur].el, d = el.duration;
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState || !isFinite(d) || d <= 0) return;
    try { navigator.mediaSession.setPositionState({ duration: d, playbackRate: el.playbackRate || 1, position: clamp(el.currentTime || 0, 0, d) }); } catch {}
  }
  if ('mediaSession' in navigator) {
    const h = { play: () => !st.playing && toggle(), pause: () => st.playing && toggle(), previoustrack: prev, nexttrack: () => next(), seekto: e => seek(e.seekTime), seekbackward: () => seek(time() - 10), seekforward: () => seek(time() + 10) };
    for (const k in h) try { navigator.mediaSession.setActionHandler(k, h[k]); } catch {}
  }
  const time = () => decks[cur].el.currentTime || 0;
  const duration = () => { const d = decks[cur].el.duration; return isFinite(d) ? d : (track()?.dur || 0); };

  let restorePos = 0;
  async function restore() {
    const q = await DB.get('kv', 'q'); if (!q?.queue?.length) return;
    st.queue = q.queue.filter(id => Lib.L.byId.has(id)); st.orig = q.orig ? q.orig.filter(id => Lib.L.byId.has(id)) : null; st.shuffle = q.shuffle; st.repeat = q.repeat || 0; // 已經不在媒體庫的歌也要從原順序拿掉
    st.qi = Math.min(Math.max(0, st.queue.indexOf(q.queue[q.qi])), st.queue.length - 1); restorePos = q.pos || 0;
    emit('track'); emit('queue'); emit('mode');
  }

  return {
    st, set, saveSet, FREQ, ensureCtx, applyEq, applyVol, applyTempo, setQueue, playAt, toggle, next, prev, seek, time, duration, track, toggleShuffle, cycleRepeat,
    playNext, enqueue, removeAt, move, clearQueue, sleepIn, restore, on: f => subs.push(f), get analyser() { return analyser; }, get restorePos() { return restorePos; },
    eqResponse(freqs) { // 用 BiquadFilter 計算真實曲線
      if (!ctx) ensureCtxSilent(); if (!filters.length) return null;
      const mag = new Float32Array(freqs.length), ph = new Float32Array(freqs.length), tot = new Float32Array(freqs.length).fill(0);
      const tmp = new OfflineAudioContext(1, 1, 44100);
      FREQ.forEach((f, i) => { const b = tmp.createBiquadFilter(); b.type = filters[i].type; b.frequency.value = f; b.Q.value = 1.1; b.gain.value = set.eq[i]; b.getFrequencyResponse(freqs, mag, ph); for (let k = 0; k < freqs.length; k++) tot[k] += 20 * Math.log10(mag[k]); });
      for (let k = 0; k < freqs.length; k++) tot[k] += set.pre; return tot;
    },
  };
  function ensureCtxSilent() { if (!filters.length) filters = FREQ.map((f, i) => ({ type: i === 0 ? 'lowshelf' : i === 9 ? 'highshelf' : 'peaking' })); }
})();

/* ================= 歌詞 ================= */
const Lyrics = (() => {
  const T = s => { const m = /^(\d+):(\d+(?:[.:]\d+)?)$/.exec(s.trim()); return m ? +m[1] * 60 + parseFloat(m[2].replace(':', '.')) : null; };
  function parse(text) {
    text = text.replace(/^﻿/, '');
    let offset = 0; const raw = [];
    for (const line of text.split(/\r\n|\r|\n/)) {
      const om = /^\[offset:\s*([+-]?\d+)\]/i.exec(line); if (om) { offset = +om[1] / 1000; continue; }
      const tags = []; let rest = line, m;
      while ((m = /^\s*\[(\d+:\d+(?:[.:]\d+)?)\]/.exec(rest))) { tags.push(T(m[1])); rest = rest.slice(m[0].length); }
      if (!tags.length) continue;
      // 逐字 <mm:ss.xx>
      let words = null;
      if (/<\d+:\d+(?:[.:]\d+)?>/.test(rest)) {
        words = []; const re = /<(\d+:\d+(?:[.:]\d+)?)>([^<]*)/g; let w;
        const lead = rest.split('<')[0]; if (lead.trim()) words.push({ t: tags[0], s: lead });
        while ((w = re.exec(rest))) { if (w[2]) words.push({ t: T(w[1]), s: w[2] }); else if (words.length) words[words.length - 1].end = T(w[1]); } // 行尾單獨的 <時間> 是最後一個字的結束時間
        rest = words.map(x => x.s).join('');
      }
      for (const t of tags) raw.push({ t: t - offset, s: rest.trim(), words: words && words.map(x => ({ ...x, t: x.t - offset, end: x.end != null ? x.end - offset : undefined })) });
    }
    if (!raw.length) return null;
    raw.sort((a, b) => a.t - b.t);
    const lines = [];
    for (const r of raw) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.t - r.t) < 0.02 && r.s && last.s) { last.tr = last.tr ? last.tr + ' ' + r.s : r.s; continue; } // 同時間戳 → 翻譯
      lines.push({ ...r });
    }
    for (let i = 0; i < lines.length; i++) {
      const L = lines[i], e = lines[i + 1]?.t ?? L.t + 6; L.e = e;
      if (L.words) L.words.forEach((w, k) => w.e = L.words[k + 1]?.t ?? w.end ?? e);
      if (!L.s) L.gap = true;
    }
    if (lines[0].t > 5) lines.unshift({ t: 0, e: lines[0].t, s: '', gap: true });
    return lines;
  }
  async function load(t) {
    const own = LS.get('lrc:' + t.id, null);
    if (typeof own === 'string') {
      let tags = {}; try { tags = await Tags.parse(Tags.fileSource(await Lib.file(t))); } catch {}
      const p = parse(own); return p ? { synced: p, tags, raw: own, own: true } : own.trim() ? { plain: own.trim(), tags, raw: own, own: true } : { tags, raw: '', own: true };
    }
    let lrcText = null;
    try { const f = await Lib.lrcFile(t); if (f) { const b = new Uint8Array(await f.arrayBuffer()); lrcText = b[0] === 0xff && b[1] === 0xfe ? new TextDecoder('utf-16le').decode(b) : b[0] === 0xfe && b[1] === 0xff ? new TextDecoder('utf-16be').decode(b) : Tags.smart(b); } } catch {}
    let tags = {};
    try { const f = await Lib.file(t); tags = await Tags.parse(Tags.fileSource(f)); } catch {}
    if (lrcText) { const p = parse(lrcText); if (p) return { synced: p, tags, raw: lrcText }; }
    if (tags.lyrics) { const p = parse(tags.lyrics); if (p) return { synced: p, tags, raw: tags.lyrics }; }
    if (tags.sylt) { const raw = tags.sylt.map(([s, x]) => `[${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}]${x}`).join('\n'); const p = parse(raw); if (p) return { synced: p, tags, raw }; }
    if (tags.lyrics?.trim()) return { plain: tags.lyrics.trim(), tags, raw: tags.lyrics.trim() };
    if (lrcText?.trim()) { const raw = lrcText.replace(/\[[^\]]*\]/g, '').trim(); return { plain: raw, tags, raw }; }
    return { tags, raw: '' };
  }
  return { parse, load };
})();
