/* ================= 基礎工具 ================= */
const $ = s => document.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = s => { if (!isFinite(s) || s < 0) s = 0; s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const coll = new Intl.Collator(['zh-Hant-TW', 'en'], { numeric: true, sensitivity: 'base' });
const norm = s => (s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
const AUDIO = new Set('mp3 mp2 mp1 m4a m4b mp4 aac adts flac ogg oga opus webm weba wav wave aif aiff aifc wma ape wv mpc tta ac3 eac3 dts dsf dff caf mka alac amr 3gp spx tak ra rm'.split(' '));
const IMG = /^(cover|folder|front|album|albumart|albumartsmall|thumb)\.(jpe?g|png|webp)$/i;

/* ================= IndexedDB ================= */
const DB = (() => {
  let p;
  const open = () => p ||= new Promise((res, rej) => {
    try {
      const r = indexedDB.open('music-master', 1);
      r.onupgradeneeded = () => { const d = r.result; for (const s of ['kv', 'meta', 'art']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
  /* 空間不足等情況交易會 abort 而不是 error：兩個都要接住，不然 await 會永遠卡住 */
  const tx = async (s, mode, f) => { try { const d = await open(); return await new Promise((res, rej) => { const t = d.transaction(s, mode); const q = f(t.objectStore(s)); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('abort')); }); } catch { return undefined; } };
  return {
    get: (s, k) => tx(s, 'readonly', o => o.get(k)),
    put: (s, k, v) => tx(s, 'readwrite', o => o.put(v, k)),
    del: (s, k) => tx(s, 'readwrite', o => o.delete(k)),
    putMany: (s, entries) => tx(s, 'readwrite', o => { for (const [k, v] of entries) o.put(v, k); }),
  };
})();
const LS = { get(k, d) { try { const v = localStorage.getItem('mm:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('mm:' + k, JSON.stringify(v)); } catch {} } };

/* ================= 彈簧動畫：產生 CSS linear() ================= */
function springEase(stiff, damp, mass = 1) {
  const w0 = Math.sqrt(stiff / mass), z = damp / (2 * Math.sqrt(stiff * mass));
  const x = t => { if (z < 1) { const wd = w0 * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + (z * w0 / wd) * Math.sin(wd * t)); } return 1 - Math.exp(-w0 * t) * (1 + w0 * t); };
  let T = 0; for (let t = 0; t < 5; t += 0.01) { if (Math.abs(1 - x(t)) > 0.002) T = t; }
  T += 0.02; const n = 48, pts = []; for (let i = 0; i <= n; i++) pts.push(+x(T * i / n).toFixed(4));
  pts[n] = 1; return { ease: `linear(${pts.join(',')})`, ms: Math.round(T * 1000) };
}
/* 動畫款式：同時調整 CSS 彈簧曲線與 JS 彈簧的剛性／阻尼 */
const MOT = { stiff: 0.8, damp: 1.35, style: 'elegant' };
const Motion = {
  presets: { elegant: [[170, 26], [240, 31], [200, 23], 0.8, 1.35], springy: [[260, 22], [500, 32], [320, 16], 1, 1], lively: [[300, 17], [520, 26], [380, 12], 1.15, 0.7] },
  apply(style) {
    const P = this.presets[style], r = document.documentElement.style; MOT.style = style; document.documentElement.dataset.motion = style;
    let ok = false; try { ok = CSS.supports('transition-timing-function', 'linear(0,1)'); } catch {}
    if (!P || !ok) { for (const n of ['--spring', '--spring-fast', '--spring-bouncy']) r.setProperty(n, 'cubic-bezier(.2,0,0,1)'); MOT.stiff = P ? P[3] : 2.6; MOT.damp = P ? P[4] : 2.6; return; }
    r.setProperty('--spring', springEase(...P[0]).ease); r.setProperty('--spring-fast', springEase(...P[1]).ease); r.setProperty('--spring-bouncy', springEase(...P[2]).ease);
    MOT.stiff = P[3]; MOT.damp = P[4];
  }
};
/* JS 彈簧（用在圖示變形） */
function Spring(k = 340, c = 24) {
  let x = 0, v = 0, target = 0, raf = 0, subs = [];
  const step = (() => { let last = 0; return now => { const dt = Math.min(0.032, (now - (last || now)) / 1000); last = now; const f = -k * MOT.stiff * (x - target) - c * MOT.damp * v; v += f * dt; x += v * dt; subs.forEach(s => s(x)); if (Math.abs(v) < 0.001 && Math.abs(x - target) < 0.001) { x = target; subs.forEach(s => s(x)); raf = 0; last = 0; return; } raf = requestAnimationFrame(step); }; })();
  return { to(t, instant) { target = t; if (instant || matchMedia('(prefers-reduced-motion:reduce)').matches) { x = t; v = 0; subs.forEach(s => s(x)); return; } if (!raf) raf = requestAnimationFrame(step); }, on(f) { subs.push(f); f(x); }, get value() { return x; } };
}

/* ================= 播放↔暫停 變形圖示 ================= */
const PP_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="pa" fill="currentColor"/><path class="pb" fill="currentColor"/></svg>';
const PP = (() => {
  // 0 = 播放三角形（暫停中顯示），1 = 兩條暫停棒
  const play = [[[8, 5], [13.5, 8.5], [13.5, 15.5], [8, 19]], [[13.5, 8.5], [19, 12], [19, 12], [13.5, 15.5]]];
  const pause = [[[6, 5], [10, 5], [10, 19], [6, 19]], [[14, 5], [18, 5], [18, 19], [14, 19]]];
  const sp = Spring(420, 26);
  const d = (q, t) => 'M' + play[q].map((p, i) => { const a = play[q][i], b = pause[q][i]; return (a[0] + (b[0] - a[0]) * t).toFixed(2) + ',' + (a[1] + (b[1] - a[1]) * t).toFixed(2); }).join('L') + 'Z';
  sp.on(t => { const a = d(0, t), b = d(1, t); const rot = `rotate(${(t * 180).toFixed(1)}deg)`; for (const s of $$('.pp svg')) { s.children[0].setAttribute('d', a); s.children[1].setAttribute('d', b); s.style.transform = rot; } });
  return { set(playing) { sp.to(playing ? 1 : 0); for (const b of $$('.pp')) b.classList.toggle('playing', playing); } };
})();

/* ================= 動態配色（OKLCH 產生 M3 色調） ================= */
const Theme = (() => {
  let seed = (() => { try { const v = JSON.parse(localStorage.getItem('mm:seed')); if (v && isFinite(v.h) && isFinite(v.c)) return v; } catch {} return { h: 38, c: 0.13 }; })();
  const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
  const ok = (l, c, h) => `oklch(${l.toFixed(3)} ${Math.max(0, c).toFixed(3)} ${h.toFixed(1)})`;
  function apply() {
    const { h, c } = seed, D = dark(), s = Math.min(c, 0.16), n = Math.min(c, 0.05) / 0.05;
    const r = D ? {
      'primary': ok(.82, Math.min(s, .13), h), 'on-primary': ok(.3, s * .7, h), 'primary-container': ok(.38, s * .65, h), 'on-primary-container': ok(.92, s * .3, h),
      'secondary-container': ok(.34, .035 * n + .01, h), 'on-secondary-container': ok(.91, .03 * n, h), 'tertiary-container': ok(.36, .05 * n + .01, h + 60),
      'surface': ok(.165, .012 * n, h), 'surface-1': ok(.195, .014 * n, h), 'surface-2': ok(.22, .016 * n, h), 'surface-3': ok(.25, .018 * n, h), 'surface-4': ok(.285, .02 * n, h),
      'on-surface': ok(.93, .012 * n, h), 'on-surface-variant': ok(.8, .022 * n, h), 'outline': ok(.62, .02 * n, h), 'outline-variant': ok(.38, .02 * n, h)
    } : {
      'primary': ok(.5, s, h), 'on-primary': ok(.99, 0, h), 'primary-container': ok(.9, s * .45, h), 'on-primary-container': ok(.28, s * .8, h),
      'secondary-container': ok(.91, .035 * n + .008, h), 'on-secondary-container': ok(.27, .04 * n, h), 'tertiary-container': ok(.9, .06 * n + .01, h + 60),
      'surface': ok(.985, .008 * n, h), 'surface-1': ok(.968, .012 * n, h), 'surface-2': ok(.948, .014 * n, h), 'surface-3': ok(.928, .016 * n, h), 'surface-4': ok(.905, .018 * n, h),
      'on-surface': ok(.22, .015 * n, h), 'on-surface-variant': ok(.42, .025 * n, h), 'outline': ok(.6, .025 * n, h), 'outline-variant': ok(.84, .02 * n, h)
    };
    const st = document.documentElement.style; for (const k in r) st.setProperty('--' + k, r[k]); st.setProperty('--sh', h.toFixed(1));
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', r.surface);
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', apply);
  new MutationObserver(apply).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  /* 從封面萃取種子色：OKLab 色相分箱，取「有彩度又夠多」的那一群 */
  function fromPixels(px) {
    const bins = Array.from({ length: 24 }, () => ({ w: 0, a: 0, b: 0, c: 0 }));
    const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    let tot = 0;
    for (let i = 0; i < px.length; i += 4) {
      const r = lin(px[i]), g = lin(px[i + 1]), b = lin(px[i + 2]);
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
      const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
      const C = Math.hypot(A, B); if (L < 0.2 || L > 0.95) continue;
      const w = C * C * (1 - Math.abs(L - 0.6)); tot += C;
      const k = Math.floor(((Math.atan2(B, A) * 180 / Math.PI + 360) % 360) / 15); const bn = bins[k]; bn.w += w; bn.a += A * w; bn.b += B * w; bn.c += C * w;
    }
    let best = bins[0]; for (let i = 0; i < 24; i++) { const s = bins[i].w + 0.5 * (bins[(i + 23) % 24].w + bins[(i + 1) % 24].w); if (s > (best._s || 0)) { best = bins[i]; best._s = s; } }
    const n = px.length / 4; if (!best.w || tot / n < 0.02) return { h: best.w ? (Math.atan2(best.b, best.a) * 180 / Math.PI + 360) % 360 : 38, c: 0.012 };
    return { h: (Math.atan2(best.b, best.a) * 180 / Math.PI + 360) % 360, c: clamp(best.c / best.w * 1.2, 0.04, 0.17) };
  }
  async function seedFromBlob(blob) {
    try {
      const bmp = await createImageBitmap(blob, { resizeWidth: 40, resizeHeight: 40 });
      const cv = new OffscreenCanvas(40, 40), x = cv.getContext('2d'); x.drawImage(bmp, 0, 0, 40, 40);
      return fromPixels(x.getImageData(0, 0, 40, 40).data);
    } catch { return null; }
  }
  apply();
  return { set(s) { if (!s) s = { h: 38, c: 0.13 }; if (s.h === seed.h && s.c === seed.c) return; seed = s; try { localStorage.setItem('mm:seed', JSON.stringify(s)); } catch {} apply(); }, seedFromBlob, get seed() { return seed; } };
})();
