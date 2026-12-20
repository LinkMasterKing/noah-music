/* ================= 介面 ================= */
const UI = (() => {
  const main = $('#main'), view = $('#view');
  { // 橫向列：滑鼠滾輪直向轉橫向，平滑帶慣性；捲到頭尾就把滾輪還給頁面
    const H = '.hscroll,.qgrid,.chips,.hchips,.smarts,.achips';
    const run = el => { const d = el._tx - el.scrollLeft; if (Math.abs(d) < 1.5) { el.scrollTo({ left: el._tx, behavior: 'instant' }); el._raf = 0; el._tx = null; return; } el.scrollTo({ left: el.scrollLeft + Math.sign(d) * Math.max(1, Math.abs(d) * 0.2), behavior: 'instant' }); el._raf = requestAnimationFrame(() => run(el)); };
    addEventListener('wheel', e => {
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return; // 觸控板本來就能橫滑
      const el = e.target.closest?.(H); if (!el) return;
      const max = el.scrollWidth - el.clientWidth; if (max < 2) return;
      const cur = el._tx ?? el.scrollLeft, dy = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? el.clientWidth : 1);
      if ((dy < 0 && cur <= 0) || (dy > 0 && cur >= max - 1)) return;
      e.preventDefault();
      el._tx = Math.max(0, Math.min(max, cur + dy * 1.4));
      if (!el._raf) el._raf = requestAnimationFrame(() => run(el));
    }, { passive: false });
  }
  { // 頁首（搜尋列）高度給歌手頁的光暈往上延伸；捲動後搜尋列才補回底色
    const top = $('#top'), setH = () => document.documentElement.style.setProperty('--toph', top.offsetHeight + 'px');
    setH(); addEventListener('resize', setH); new ResizeObserver(setH).observe(top);
    let sc = false; main.addEventListener('scroll', () => { const v = main.scrollTop > 24; if (v !== sc) { sc = v; main.classList.toggle('scrolled', v); } }, { passive: true });
  }
  const L = Lib.L;
  const tr = id => L.byId.get(id);
  const ICON = { songs: 'music_note', albums: 'album', artists: 'artist', genres: 'genres', folders: 'folder', playlists: 'library_music' };
  const NAME = { songs: '歌曲', albums: '專輯', artists: '歌手', genres: '類型', folders: '資料夾', playlists: '播放清單' };
  const BARS = '<span class="bars"><i></i><i></i><i></i></span>';
  let viewAC = new AbortController();

  /* ---------- 小工具 ---------- */
  const artDiv = (key, cls = '') => `<div class="art ${cls}" data-a="${esc(key || '')}"></div>`;
  function hydrate(root = document) {
    for (const el of root.querySelectorAll('.art[data-a]:not(.has)')) {
      const k = el.dataset.a; if (!k) continue;
      const now0 = Lib.artUrlNow(k); if (now0) { el.style.backgroundImage = `url("${now0}")`; el.classList.add('has'); continue; }
      Lib.artUrl(k).then(u => { if (u) { el.style.backgroundImage = `url("${u}")`; el.classList.add('has'); } });
    }
  }
  const sub = t => [t.artist || '未知歌手', t.album].filter(Boolean).join(' · ');
  function snack(text, act, fn, ms = 4000) {
    const s = $('#snack'); $('#snT').textContent = text; const b = $('#snB'); b.textContent = act || ''; b.hidden = !act; b.onclick = () => { s.classList.remove('on'); fn?.(); };
    s.classList.add('on'); clearTimeout(s._t); s._t = setTimeout(() => s.classList.remove('on'), ms);
  }

  /* ---------- 虛擬清單 ---------- */
  function vlist(host, ids, render, { scroller = main, rowH = 64, signal } = {}) {
    host.classList.add('vl'); host._ids = ids; host.style.height = ids.length * rowH + 'px'; host._render = render;
    if (host._refresh) { host._refresh(); return host; }
    let a = -1, b = -1, raf = 0;
    const draw = () => {
      raf = 0; if (!host.isConnected || host._lock) return; // 拖曳排序中不重畫，不然被拖的那列會被換掉
      if (document.body.classList.contains('nowup') && !host.closest('#now')) { a = -1; listsDirty = true; return; }
      const top = host.getBoundingClientRect().top - scroller.getBoundingClientRect().top, vh = scroller.clientHeight;
      const s = Math.max(0, Math.floor(-top / rowH) - 6), e = Math.min(host._ids.length, Math.ceil((vh - top) / rowH) + 6);
      if (s === a && e === b) return; a = s; b = e;
      const I = host._ids; let h = ''; for (let i = s; i < Math.min(e, I.length); i++) h += host._render(I[i], i, i * rowH);
      host.innerHTML = h; hydrate(host);
    };
    const sig = signal || (scroller === main ? viewAC : sheetAC).signal;
    scroller.addEventListener('scroll', () => { raf ||= requestAnimationFrame(draw); }, { passive: true, signal: sig });
    window.addEventListener('resize', () => { a = -1; draw(); }, { signal: sig });
    draw(); host._refresh = () => { a = -1; draw(); };
    return host;
  }
  function songRow(id, i, top, o = {}) {
    const t = tr(id); if (!t) return '';
    const isCur = Player.track()?.id === id && (o.qi == null || o.qi === i);
    const lead = o.num ? `<span class="no">${isCur ? BARS : (t.track || i + 1)}</span>` : artDiv(t.art);
    return `<div class="row${isCur ? ' cur' : ''}${o.cls || ''}" data-i="${i}" data-id="${esc(id)}" style="top:${top}px" tabindex="0">${o.grip ? '<span class="i grip" data-grip>drag_indicator</span>' : ''}${lead}
<div class="tx"><div class="t1">${!o.num && isCur ? BARS + ' ' : ''}${esc(t.title)}</div><div class="t2">${esc(o.num ? (t.artist || '未知歌手') : sub(t))}</div></div>
<span class="du">${t.dur ? fmt(t.dur) : ''}</span>${o.rm ? `<button class="ib" data-rm title="移除"><span class="i">close</span></button>` : `<button class="ib" data-more title="更多"><span class="i">more_vert</span></button>`}</div>`;
  }
  function songList(ids, o = {}) {
    const host = document.createElement('div'); host.dataset.list = '1'; host._opts = o; const signal = viewAC.signal; // 建立當下的頁面：下一幀才掛監聽時頁面可能已經換了
    requestAnimationFrame(() => { if (!signal.aborted) vlist(host, ids, (id, i, top) => songRow(id, i, top, o), { signal }); });
    host._ids = ids; return host;
  }
  let listsDirty = false; // 播放頁蓋住整個畫面時，後面的清單不重畫，關掉時再補
  const refreshLists = () => { const up = document.body.classList.contains('nowup'); listsDirty = up; for (const h of $$('.vl,.qgrid')) if (!up || h.closest('#now')) h._refresh?.(); };

  /* ---------- 標頭 ---------- */
  const head = (title, count, extra = '') => `<div class="vhead"><h1>${esc(title)}</h1>${count != null ? `<span class="count">${count}</span>` : ''}${extra}</div>`;
  const chips = (key, opts, curv) => `<div class="chips" data-sort="${key}">${opts.map(([k, label, icon]) => `<button class="chip${curv.k === k ? ' on' : ''}" data-k="${k}">${curv.k === k ? `<span class="i">${curv.d < 0 ? 'arrow_downward' : 'arrow_upward'}</span>` : icon ? `<span class="i">${icon}</span>` : ''}${label}</button>`).join('')}</div>`;
  const sorts = LS.get('sorts', { songs: { k: 'title', d: 1 }, albums: { k: 'title', d: 1 }, artists: { k: 'name', d: 1 } });
  const cmp = (a, b) => typeof a === 'number' ? a - b : coll.compare(a || '￿', b || '￿');

  /* ---------- 側邊欄展開／收合與播放清單 ---------- */
  const applyRail = () => { document.documentElement.dataset.rail = 'wide'; for (const d of $$('.dock')) d._relayout?.(); };
  /* 展開／收合：每個項目各自從舊位置滑到新位置（View Transitions），不支援的瀏覽器直接切 */
  $('#railTg').onclick = () => { Player.set.rail = Player.set.rail === 'wide' ? 'compact' : 'wide'; Player.saveSet();
    if (!document.startViewTransition || MOT.style === 'minimal' || matchMedia('(prefers-reduced-motion:reduce)').matches) return applyRail();
    const R = document.documentElement; R.classList.add('railvt'); document.startViewTransition(applyRail).finished.finally(() => R.classList.remove('railvt')); };
  $$('#dockV .nav').forEach(a => a.style.setProperty('--vt', 'nv-' + a.dataset.r));
  $('#railNew').onclick = () => sheetNewPl();
  $('#railList').onclick = e => { const b = e.target.closest('[data-go]'); if (b) { clearSearch(); go(b.dataset.go); } };
  function renderRail() {
    $('#railList').innerHTML = [['pl-fav', '按讚的歌曲', '自動播放清單'], ['pl-recent', '最近加入', '自動播放清單'], ['pl-history', '最近播放', '自動播放清單'], ...Lists.all().map(p => ['pl-' + p.id, p.name, p.ids.filter(id => L.byId.has(id)).length + ' 首'])]
      .map(([r, n, s]) => `<button class="rli" data-go="${esc(r)}"><b>${esc(n)}</b><span>${esc(s)}</span></button>`).join('');
  }
  /* ---------- 導覽膠囊：點選、拖曳選取、放手回彈（位移很小） ---------- */
  const NAVS = [['home', 'home', '首頁'], ['stats', 'bar_chart', '記錄'], ['songs', 'music_note', '歌曲'], ['albums', 'album', '專輯'], ['artists', 'artist', '歌手'], ['genres', 'genres', '類型'], ['folders', 'folder', '資料夾'], ['playlists', 'library_music', '播放清單']];
  const clearSearch = () => { $('#q').value = ''; $('#search').classList.remove('has'); };
  /* ---------- 鏡片功能列 ----------
     照「會務數位系統」nav.js 的鏡片分頁列搬過來（彈簧常數相同）：
     鏡片位置是每一格算的彈簧，不是 CSS 過渡；只有按在鏡片那一格才能拖，拖的時候直接跟著指標，
     拖過兩端整條列最多偏 4px；點別格＝按下 → 移過去 → 接近目標（間距 2.5%）或 400ms 後放開；
     按下時鏡片放大到 78/56、整列沿長邊放大 16px、鏡片那格內容放大 1.2；圖示反白跟著鏡片位置走。 */
  const spring = (x, z, k) => ({ x, v: 0, t: x, z, k });
  const sprStep = (s, dt) => { const c = 2 * s.z * Math.sqrt(s.k), n = 4, h = dt / n; for (let i = 0; i < n; i++) { s.v += (-s.k * (s.x - s.t) - c * s.v) * h; s.x += s.v * h; } };
  const sprDone = (s, e) => Math.abs(s.x - s.t) < e && Math.abs(s.v) < e * 20;
  const sprSnap = (s, x) => { s.x = s.t = x; s.v = 0; };
  const reduceMotion = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
  function LensBar(main, gear) {
    const el = main.querySelector('.ind'), all = $$('.nav', main), vert = main.dataset.o === 'v';
    const isWide = () => vert && document.documentElement.dataset.rail === 'wide';
    const lens = { val: spring(0, 1, 1000), press: spring(0, 1, 1000), sx: spring(1, .6, 250), sy: spring(1, .7, 250), vel: spring(0, .5, 300), off: spring(0, 1, 300), drag: null, releaseAt: 0, releasing: false, raf: 0, last: 0, shown: false };
    const g = { p: spring(0, .5, 300), ox: spring(0, .5, 300), oy: spring(0, .5, 300), down: false };
    let cur = '', geo = null, items = all;
    const tabEls = () => items;
    const geoDrop = () => { geo = null; };
    const centers = () => tabEls().map(b => ({ k: b.dataset.r, x: b.offsetLeft + b.offsetWidth / 2, y: b.offsetTop + b.offsetHeight / 2 }));
    const geoGet = () => { if (geo) return geo; const cs = centers(); if (!cs.length || !main.offsetWidth) return null; return geo = { cs, tabs: tabEls(), mw: main.offsetWidth, mh: main.offsetHeight, ew: el.offsetWidth, eh: el.offsetHeight, gw: gear ? gear.offsetWidth : 1, gh: gear ? gear.offsetHeight : 1, wide: isWide() }; };
    const interp = (cs, v, key) => { if (!cs.length) return 0; const i = Math.max(0, Math.min(cs.length - 1, Math.floor(v))), j = Math.min(cs.length - 1, i + 1), f = v - i; return cs[i][key] + (cs[j][key] - cs[i][key]) * f; };
    const tabIndex = k => tabEls().findIndex(b => b.dataset.r === k);
    function frame() {
      const G = geoGet(); if (!G) return; const cs = G.cs;
      const ax = vert ? 'y' : 'x', n = cs.length, p = lens.press.x, pos = interp(cs, lens.val.x, ax), other = interp(cs, lens.val.x, vert ? 'x' : 'y'), len = (vert ? G.mh : G.mw) || 1;
      const v = Math.abs(lens.vel.x) / 10, ma = lens.sx.x * (1 + Math.min(.2, v * .75)), cr = lens.sy.x * (1 - Math.min(.2, v * .25));
      if (vert) el.style.transform = `translate(${(other - G.ew / 2).toFixed(2)}px,${(pos - G.eh / 2).toFixed(2)}px) scale(${cr.toFixed(4)},${ma.toFixed(4)})`;
      else el.style.transform = `translate(${(pos - G.ew / 2).toFixed(2)}px,${(other - G.eh / 2).toFixed(2)}px) scale(${ma.toFixed(4)},${cr.toFixed(4)})`;
      const lit = el.classList.contains('off') ? -1 : Math.round(clamp(lens.val.x, 0, n - 1));
      G.tabs.forEach((b, i) => b.classList.toggle('lit', i === lit));
      const fr = clamp(lens.off.x / len, -1, 1), ease = 1 - Math.pow(1 - Math.abs(fr), 2), po = 4 * Math.sign(fr) * ease;
      main.style.transform = po ? `translate${vert ? 'Y' : 'X'}(${po.toFixed(2)}px)` : ''; main.style.scale = p > .0005 && !G.wide ? (1 + 16 / len * p).toFixed(4) : '';
      const ts = (1 + (G.wide ? .04 : .2) * p).toFixed(4); if (G.ts !== ts) { G.ts = ts; main.style.setProperty('--ts', ts); }
      if (gear) {
        const gh = G.gh || 1, gw = G.gw || 1, md = Math.min(gw, gh), mx = Math.max(gw, gh), ox = g.ox.x, oy = g.oy.x;
        const gs = 1 + 4 / gh * g.p.x, ang = Math.atan2(oy, ox), mds = 4 / gh;
        const tx = md * Math.tanh(.05 * ox / md), ty = md * Math.tanh(.05 * oy / md);
        const gsx = gs + mds * Math.abs(Math.cos(ang) * ox / mx) * Math.min(gw / gh, 1), gsy = gs + mds * Math.abs(Math.sin(ang) * oy / mx) * Math.min(gh / gw, 1);
        gear.style.transform = (tx || ty) ? `translate(${tx.toFixed(2)}px,${ty.toFixed(2)}px)` : '';
        gear.style.scale = g.p.x > .0005 || tx || ty ? `${gsx.toFixed(4)} ${gsy.toFixed(4)}` : '';
      }
    }
    const SPRINGS = [lens.val, lens.press, lens.sx, lens.sy, lens.vel, lens.off, g.p, g.ox, g.oy];
    function loop(now) {
      const dt = Math.min(1 / 30, Math.max(1 / 240, (now - (lens.last || now)) / 1000 || 1 / 60)); lens.last = now;
      if (!lens.drag) SPRINGS.forEach(s => sprStep(s, dt));
      else { [lens.press, lens.sx, lens.sy, g.p, g.ox, g.oy].forEach(s => sprStep(s, dt)); if (now - lens.drag.t > 80) sprSnap(lens.vel, 0); }
      if (lens.releasing) { const n = Math.max(1, (geo ? geo.cs.length : tabEls().length) - 1); if (Math.abs(lens.val.x - lens.val.t) < n * .025 || now - lens.releaseAt > 400) { lens.releasing = false; lens.vel.t = 0; lens.press.t = 0; lens.sx.t = 1; lens.sy.t = 1; } }
      frame();
      if (lens.drag || lens.releasing || g.down !== false || !SPRINGS.every(s => sprDone(s, .0008))) { lens.raf = requestAnimationFrame(loop); return; }
      SPRINGS.forEach(s => sprSnap(s, s.t)); frame(); lens.raf = 0; lens.last = 0;
    }
    const kick = () => { if (!lens.raf) { geoDrop(); lens.last = 0; lens.raf = requestAnimationFrame(loop); } };
    const PRESSED = () => isWide() ? 1.03 : 78 / 56;
    const lensPress = () => { if (reduceMotion()) return; lens.press.t = 1; lens.sx.t = PRESSED(); lens.sy.t = PRESSED(); lens.releasing = false; };
    const lensRelease = () => { lens.releasing = true; lens.releaseAt = performance.now(); };
    function lensTo(k, instant) {
      const i = k ? tabIndex(k) : -1; el.classList.toggle('off', i < 0);
      if (i < 0) { lens.shown = false; tabEls().forEach(b => b.classList.remove('lit')); return; }
      if (instant || reduceMotion() || !lens.shown) { lens.shown = true; sprSnap(lens.val, i); geoDrop(); frame(); return; }
      if (lens.val.t !== i && !lens.drag) { lens.val.t = i; lensPress(); lensRelease(); }
      kick();
    }
    const mark = () => all.forEach(a => { const on = a.dataset.r === cur; a.classList.toggle('sel', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const tabGo = k => { cur = k; mark(); lensTo(k); setTimeout(() => { clearSearch(); go(k); }, 60); };   // 鏡片先動，再畫新頁面
    let suppress = false, lastX = 0, lastT = 0, lastV = 0;
    const at = e => vert ? e.clientY : e.clientX;
    main.addEventListener('click', e => {
      const a = e.target.closest('.nav'); if (!a) return;
      if (!e.detail) return clearSearch();           // 鍵盤 Enter：照連結走
      e.preventDefault(); if (suppress) return; tabGo(a.dataset.r);
    });
    main.addEventListener('dragstart', e => e.preventDefault());
    main.addEventListener('pointerdown', e => {
      if (e.button > 0 || lens.drag || !e.target.closest('.nav')) return;
      const cs = centers(); if (!cs.length || el.classList.contains('off')) return;
      const ax = vert ? 'y' : 'x', r = main.getBoundingClientRect();
      const slot = cs.length > 1 ? Math.abs(cs[1][ax] - cs[0][ax]) : (vert ? main.offsetHeight : main.offsetWidth);
      const lp = interp(cs, lens.val.x, ax); if (Math.abs(at(e) - (vert ? r.top : r.left) - lp) > slot / 2) return;
      lens.drag = { id: e.pointerId, x: at(e), moved: false, slot, n: cs.length, t: performance.now(), raw: lens.val.x }; lastX = at(e); lastT = performance.now(); lastV = lens.val.x;
      try { main.setPointerCapture(e.pointerId); } catch {}
      main.classList.add('dragging'); lensPress(); kick();
    });
    main.addEventListener('pointermove', e => {
      const d = lens.drag; if (!d || e.pointerId !== d.id) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) { dragEnd(); return; }
      const c = at(e), dx = c - d.x; d.x = c; if (!dx) return; if (Math.abs(c - lastX) > 2 || d.moved) d.moved = true;
      d.raw += dx / d.slot; sprSnap(lens.val, clamp(d.raw, 0, d.n - 1)); sprSnap(lens.off, (d.raw - lens.val.x) * d.slot);
      const now = performance.now(), dt = Math.max(8, now - lastT) / 1000; sprSnap(lens.vel, (lens.val.x - lastV) / dt / Math.max(1, d.n - 1)); lastV = lens.val.x; lastT = now; d.t = now; lastX = c;
      kick();
    });
    function dragEnd() {
      const d = lens.drag; if (!d) return; lens.drag = null; main.classList.remove('dragging');
      if (d.moved) { suppress = true; setTimeout(() => suppress = false, 80); }
      const i = Math.round(clamp(lens.val.x, 0, d.n - 1)), k = tabEls()[i] && tabEls()[i].dataset.r;
      lens.vel.t = lens.vel.x; lens.off.t = 0; lens.val.t = i; lensRelease(); kick();
      if (d.moved && k && k !== cur) { cur = k; mark(); setTimeout(() => { clearSearch(); go(k); }, 60); }
    }
    main.addEventListener('pointerup', dragEnd); main.addEventListener('pointercancel', dragEnd);
    main.addEventListener('lostpointercapture', e => { if (e.target === main) dragEnd(); });
    addEventListener('pointerup', dragEnd); addEventListener('pointercancel', dragEnd); addEventListener('blur', dragEnd);
    if (gear) { // 設定圓鈕：按下放大 4px，被拖著微微偏移與拉伸，放開彈回
      gear.addEventListener('pointerdown', e => { if (e.button > 0 || reduceMotion()) return; g.down = e.pointerId; g.x0 = e.clientX; g.y0 = e.clientY; sprSnap(g.ox, 0); sprSnap(g.oy, 0); g.p.t = 1; try { gear.setPointerCapture(e.pointerId); } catch {} kick(); });
      gear.addEventListener('pointermove', e => { if (g.down !== e.pointerId) return; sprSnap(g.ox, e.clientX - g.x0); sprSnap(g.oy, e.clientY - g.y0); kick(); });
      const gearUp = e => { if (g.down === false || e && e.pointerId !== undefined && e.pointerId !== g.down) return; g.down = false; g.p.t = 0; g.ox.t = 0; g.oy.t = 0; kick(); };
      gear.addEventListener('pointerup', gearUp); gear.addEventListener('pointercancel', gearUp); addEventListener('pointerup', gearUp); addEventListener('blur', () => gearUp());
    }
    const relayout = () => lensTo(cur, true);
    new ResizeObserver(() => { geoDrop(); if (lens.shown && !lens.raf) relayout(); }).observe(main);
    addEventListener('resize', relayout); document.fonts?.ready.then(relayout);
    main._sync = sect => { if (sect != null) cur = sect; mark(); if (!lens.drag) lensTo(cur); };
    main._refresh = () => { const en = Player.set.nav; all.forEach(a => { a.style.display = en.includes(a.dataset.r) ? '' : 'none'; }); items = all.filter(a => en.includes(a.dataset.r)); lens.shown = false; geoDrop(); mark(); lensTo(cur, true); };
    main._relayout = relayout;
    main._refresh();
  }
  LensBar($('#dockV'), $('#setBtn')); LensBar($('#dockH'), null);

  /* ---------- 路由 ---------- */
  let route = '';
  function go(h) { if (location.hash.slice(1) === h) render(); else location.hash = h; }
  /* 換頁過渡：同層頁面沿功能列方向滑入，進入詳細頁向前、返回向後；卡片依序浮現 */
  let lastKey = null;
  function render() {
    const q = $('#q').value.trim(), r = location.hash.slice(1) || 'home', key = q ? 'search' : r;
    const prev = lastKey, changed = key !== prev; lastKey = key;
    render0();
    if (!changed || prev == null) return;
    const min = MOT.style === 'minimal', order = NAVS.map(n => n[0]), a = order.indexOf(prev), b = order.indexOf(key);
    let dx = 0, dy = 0;
    if (a >= 0 && b >= 0) { const s = b > a ? 1 : -1; if (innerWidth < 720) dx = 36 * s; else dy = 36 * s; }
    else if (b < 0 && key !== 'search') dx = 40; else if (a < 0 && b >= 0) dx = -40; else dy = 16;
    view.getAnimations().forEach(x => x.cancel());
    if (min) { view.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 }); return; }
    view.animate([{ opacity: 0, transform: `translate(${dx}px,${dy}px)` }, { opacity: 1, transform: 'none' }], { duration: 560, easing: SPR });
    $$('.card,.row.static', view).slice(0, 24).forEach((c, i) => c.animate([{ opacity: 0, transform: 'translateY(16px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay: 30 + i * 24, easing: SPR, fill: 'backwards' }));
    const hero = view.querySelector('.hero>:first-child'); hero?.animate([{ opacity: 0, transform: 'scale(.88)' }, { opacity: 1, transform: 'none' }], { duration: 640, easing: SPR });
  }
  function render0() {
    renderRail();
    viewAC.abort(); viewAC = new AbortController();
    const q = $('#q').value.trim();
    route = location.hash.slice(1) || 'home';
    const top = route.split('-')[0];
    const sect = { al: 'albums', ar: 'artists', ge: 'genres', fo: 'folders', pl: 'playlists' }[top] || top;
    for (const d of $$('.dock')) d._sync?.(sect); $('#setBtn').classList.toggle('on', route === 'settings' && !q);
    view.innerHTML = ''; view._ids = null;
    $('#fab').classList.toggle('hide', !L.tracks.length || !!q || route !== 'songs');
    if (q) return renderSearch(q);
    if (!L.tracks.length) return renderEmpty();
    const fn = { settings: vSettings, home: vHome, stats: vStats, songs: vSongs, albums: vAlbums, artists: vArtists, genres: vGenres, folders: vFolders, playlists: vPlaylists, al: vAlbum, ar: vArtist, ge: vGenre, fo: vFolder, pl: vPlaylist }[top];
    (fn || vHome)(route);
    hydrate(view);
  }
  addEventListener('hashchange', () => { main.scrollTop = 0; render(); });

  function renderEmpty() {
    view.innerHTML = `<div class="empty">
<svg class="vinyl" viewBox="0 0 200 200" aria-hidden="true">
 <circle cx="100" cy="100" r="92" fill="var(--surface-3)" stroke="var(--outline-variant)"/>
 <g fill="none" stroke="var(--outline-variant)" stroke-width=".8">${[80, 72, 64, 56, 48].map(r => `<circle cx="100" cy="100" r="${r}"/>`).join('')}</g>
 <g class="spin" fill="none" stroke="var(--on-surface)" stroke-opacity=".28" stroke-width="1.2" stroke-linecap="round"><path d="M100 24a76 76 0 0 1 54 22"/><path d="M100 176a76 76 0 0 1-54-22"/><path d="M100 40a60 60 0 0 1 30 8"/><path d="M100 160a60 60 0 0 1-30-8"/></g>
 <circle cx="100" cy="100" r="30" fill="var(--primary)"/>
 <circle cx="100" cy="100" r="3.5" fill="var(--surface-3)"/>
</svg>
<div class="row2"><button class="btn fill" data-act="addDir"><span class="i">folder_open</span>選擇音樂資料夾</button><button class="btn text" data-act="addFiles">選擇檔案</button></div>
<div class="hint">或把資料夾拖進視窗</div></div>`;
    const off = L.roots.filter(r => r.kind === 'handle');
    if (off.length) view.querySelector('.row2').insertAdjacentHTML('beforeend', `<button class="btn text" data-act="reconnect">重新連結</button>`);
  }

  /* ---------- 首頁（YT Music 式）：分類標籤＋大標題區塊，全部由本機播放紀錄與媒體庫產生 ---------- */
  let homeGenre = null;
  function vHome() {
    const stats = Lists.stats(), now = Date.now(), uniq = a => [...new Set(a)];
    let seed = Math.floor(now / 3.6e6); const rnd = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const shuf = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = rnd() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const genres = [...L.genres.values()].filter(g => g.name).sort((a, b) => b.ids.length - a.ids.length).slice(0, 12);
    if (homeGenre && !L.genres.has(homeGenre)) homeGenre = null;
    const pool = homeGenre ? new Set(L.genres.get(homeGenre).ids) : null, ok = id => L.byId.has(id) && (!pool || pool.has(id));
    const all = (pool ? [...pool] : L.tracks.map(t => t.id));
    const played = Object.entries(stats).filter(([id]) => ok(id));
    const sc = Lists.scores();
    const top = all.filter(id => (sc.get(id) || 0) > 0).sort((a, b) => sc.get(b) - sc.get(a));
    const recent = [...played].sort((a, b) => b[1].last - a[1].last).map(x => x[0]);
    const fresh = shuf(all.filter(id => !stats[id])), favs = Lists.favs().filter(ok);
    const artistsIn = [...L.artists.values()].filter(a => a.name && a.ids.some(ok));
    const topArtists = artistsIn.map(a => [a, a.ids.reduce((s, id) => s + (ok(id) ? stats[id]?.n || 0 : 0), 0)]).sort((x, y) => y[1] - x[1] || y[0].ids.length - x[0].ids.length).slice(0, 12);
    const songCard = id => { const t = tr(id); return `<div class="card play" data-song="${esc(id)}" tabindex="0">${artDiv(t.art)}<div class="t1">${esc(t.title)}</div><div class="t2">歌曲 · ${esc(t.artist || '未知歌手')}</div></div>`; };
    const albCard = al => `<div class="card" data-go="${al.id}" tabindex="0">${artDiv(al.art)}<div class="t1">${esc(al.title || '未知專輯')}</div><div class="t2">專輯 · ${esc(al.artist || '未知歌手')}</div></div>`;
    const artCard = a => `<div class="card round" data-go="${a.id}" tabindex="0">${artDiv(a.art)}<div class="t1">${esc(a.name)}</div><div class="t2">${a.ids.length} 首</div></div>`;
    // 再聽一次：常聽歌手、最近播放的歌與專輯交錯；沒有紀錄時從媒體庫挑
    const hasHist = recent.length >= 3;
    const againSongs = hasHist ? uniq([...recent.slice(0, 8), ...shuf(top.slice(0, 20)).slice(0, 4)]) : shuf(all).slice(0, 10);
    const againAlbums = uniq((hasHist ? recent : shuf(all)).map(id => tr(id).ak)).map(k => L.albums.get(k)).filter(Boolean).slice(0, 4);
    const again = []; if (hasHist && topArtists[0]?.[1]) again.push(artCard(topArtists[0][0]));
    againSongs.forEach((id, i) => { again.push(songCard(id)); if (i % 2 === 1 && againAlbums[i >> 1]) again.push(albCard(againAlbums[i >> 1])); });
    const quick = uniq([...shuf(top.slice(0, 24)).slice(0, 6), ...favs.slice(0, 3), ...fresh, ...shuf(all)]).slice(0, 16);
    const mixes = {}, mixCards = [];
    const hueOf = s => parseInt(fnv(s), 36) % 360;
    const addMix = (key, name, sub, ids, hue) => { ids = uniq(ids); if (ids.length < 4) return; mixes[key] = ids; const art = ids.map(id => tr(id).art).find(Boolean) || '';
      const names = uniq(ids.map(id => Lib.splitArtists(tr(id).artist)[0]).filter(Boolean)).slice(0, 3).join('、');
      mixCards.push(`<div class="card play" data-mix="${key}" tabindex="0"><div class="mixcov" style="--h:${hue ?? hueOf(key)}">${artDiv(art)}<i class="dot"></i><span class="mt">${esc(name)}</span></div><div class="t1">${esc(name)}</div><div class="t2">${esc(names || sub)}</div></div>`); };
    addMix('fav', '我的最愛合輯', '你按過讚的歌', shuf(favs), 12);
    addMix('top', '常聽合輯', '依喜好分數', shuf(top.slice(0, 50)), 268);
    addMix('new', '探索合輯', '還沒聽過的歌', fresh.slice(0, 50), 150);
    addMix('back', '重溫合輯', '好久沒聽的歌', shuf(played.filter(([, s]) => now - s.last > 14 * 864e5).map(x => x[0])), 55);
    if (!homeGenre) for (const g of genres.slice(0, 5)) addMix(g.id, g.name + ' 合輯', g.ids.length + ' 首', shuf(g.ids).slice(0, 60));
    for (const [a] of topArtists.slice(0, 4)) addMix(a.id, a.name + ' 精選', '歌手合輯', shuf(a.ids.filter(ok)).slice(0, 60));
    const newAlbums = [...L.albums.values()].filter(a => a.ids.some(ok)).map(a => [a, Math.max(...a.ids.map(id => tr(id).mtime || 0))]).sort((x, y) => y[1] - x[1]).slice(0, 14).map(x => x[0]);
    const forgotten = played.filter(([, s]) => now - s.last > 14 * 864e5).sort((a, b) => b[1].n - a[1].n).slice(0, 12).map(x => x[0]);
    const shead = (ov, title, more) => `<div class="shead"><div><div class="ov">${ov}</div><h2>${title}</h2></div><span class="sp"></span>${more ? `<button class="pillbtn" data-go="${more}">查看更多</button>` : ''}<button class="ib rnd" data-scr="-1" title="往前"><span class="i">chevron_left</span></button><button class="ib rnd" data-scr="1" title="往後"><span class="i">chevron_right</span></button></div>`;
    const row = (ov, title, more, cards) => cards.length ? shead(ov, title, more) + `<div class="hscroll big">${cards.join('')}</div>` : '';
    view.innerHTML = `<div class="hq"><button data-go="stats" title="聽歌記錄"><span class="i">history</span></button><button data-go="pl-fav" title="按過讚的歌"><span class="i">thumb_up</span></button><button data-go="pl-most" title="最常播放"><span class="i">trending_up</span></button><button data-hq="shuf" title="隨機播放全部"><span class="i">shuffle</span></button></div>` + (genres.length > 1 ? `<div class="hchips">${genres.map(g => `<button class="chip${homeGenre === g.id ? ' on' : ''}" data-hg="${g.id}">${esc(g.name)}</button>`).join('')}</div>` : '') +
      row(hasHist ? '依你的播放紀錄' : '從你的媒體庫', hasHist ? '再聽一次' : '開始聆聽', hasHist ? 'pl-history' : 'songs', again) +
      shead('隨選即播', '快速選播', 'songs') + `<div class="qgrid hscroll0" data-list="1" id="qp"></div>` +
      row('自動產生', '為你準備的合輯', '', mixCards) +
      row('媒體庫', '最近加入', 'albums', newAlbums.map(albCard)) +
      row('有一陣子了', '好久沒聽', 'stats', forgotten.map(songCard)) +
      row('依播放次數', '常聽的歌手', 'artists', topArtists.map(x => artCard(x[0])));
    view.querySelector('[data-hq=shuf]').onclick = () => $('#fab').click();
    view._mixes = mixes; view._songs = uniq([...againSongs, ...forgotten]);
    const el = $('#qp'); el._ids = quick; el._refresh = () => { el.innerHTML = quick.map((x, i) => songRow(x, i, 0, { cls: ' static' })).join(''); hydrate(el); }; el._refresh();
  }

  /* ---------- 聽歌記錄與統計 ---------- */
  let statP = '30';
  function vStats() {
    const hist = Lists.hist().filter(e => L.byId.has(e[1])), now = Date.now(), day = 864e5;
    const from = statP === 'all' ? 0 : statP === 'year' ? new Date(new Date().getFullYear(), 0, 1).getTime() : now - (+statP) * day;
    const ev = hist.filter(e => e[0] >= from);
    const dur = s => { const m = Math.round(s / 60), hh = Math.floor(m / 60); return hh ? `${hh} 小時 ${m % 60} 分` : `${m} 分`; };
    const dk = ts => { const d = new Date(ts); return d.getFullYear() * 1e4 + (d.getMonth() + 1) * 100 + d.getDate(); };
    const days = new Set(hist.map(e => dk(e[0]))); let streak = 0; for (let t = days.has(dk(now)) ? now : now - day; days.has(dk(t)); t -= day) streak++; // 今天還沒聽不算斷
    const chipsH = `<div class="hchips">${[['7', '7 天'], ['30', '30 天'], ['year', '今年'], ['all', '全部']].map(([k, n]) => `<button class="chip${statP === k ? ' on' : ''}" data-sp="${k}">${n}</button>`).join('')}</div>`;
    if (!hist.length) { view.innerHTML = head('聽歌記錄', null) + `<div class="empty"><div class="hint">開始聽歌後，這裡會出現你的聆聽時間、最常聽的歌曲與歌手。</div></div>`; return; }
    // 圖表：7／30 天按日，今年／全部按月
    const byDay = statP === '7' || statP === '30', nb = byDay ? +statP : 12, buckets = Array(nb).fill(0), labels = [];
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    for (const e of ev) { let i; if (byDay) i = nb - 1 - Math.floor((d0.getTime() + day - 1 - e[0]) / day); else { const d = new Date(e[0]); i = nb - 1 - ((d0.getFullYear() - d.getFullYear()) * 12 + d0.getMonth() - d.getMonth()); } if (i >= 0 && i < nb) buckets[i] += e[2]; }
    for (let i = 0; i < nb; i++) { const d = new Date(d0); if (byDay) { d.setDate(d.getDate() - (nb - 1 - i)); labels.push(`${d.getMonth() + 1}/${d.getDate()}`); } else { d.setDate(1); d.setMonth(d.getMonth() - (nb - 1 - i)); labels.push(`${d.getMonth() + 1} 月`); } }
    const mx = Math.max(60, ...buckets);
    const agg = keyFn => { const m = new Map(); for (const e of ev) { if (!e[3]) continue; for (const k of [].concat(keyFn(tr(e[1])))) { const o = m.get(k) || { n: 0, s: 0 }; o.n++; o.s += e[2]; m.set(k, o); } } return [...m].sort((a, b) => b[1].n - a[1].n || b[1].s - a[1].s); };
    const topSongs = agg(t => t.id).slice(0, 10), topArtists = agg(t => Lib.splitArtists(t.artist).map(a => 'ar-' + fnv(norm(a)))).filter(([k]) => L.artists.get(k)?.name).slice(0, 12), topAlbums = agg(t => t.ak).filter(([k]) => L.albums.has(k)).slice(0, 12);
    const sechead = (ov, t) => `<div class="shead"><div><div class="ov">${ov}</div><h2>${t}</h2></div><span class="sp"></span><button class="ib rnd" data-scr="-1" title="往前"><span class="i">chevron_left</span></button><button class="ib rnd" data-scr="1" title="往後"><span class="i">chevron_right</span></button></div>`;
    const plain = (ov, t) => `<div class="shead"><div><div class="ov">${ov}</div><h2>${t}</h2></div></div>`;
    const srow = (id, lead, tail) => { const t = tr(id); return `<div class="row static" data-song="${esc(id)}" tabindex="0"><span class="no">${lead}</span>${artDiv(t.art)}<div class="tx"><div class="t1">${esc(t.title)}</div><div class="t2">${esc(sub(t))}</div></div><span class="cnt">${tail}</span></div>`; };
    const ago = ts => { const m = Math.floor((now - ts) / 6e4); return m < 1 ? '剛剛' : m < 60 ? `${m} 分鐘前` : m < 1440 ? `${Math.floor(m / 60)} 小時前` : `${Math.floor(m / 1440)} 天前`; };
    const recentEv = [...ev].reverse().slice(0, 30);
    view.innerHTML = head('聽歌記錄', null) + chipsH +
      `<div class="nums"><div><b>${dur(ev.reduce((s, e) => s + e[2], 0))}</b><span>聆聽時間</span></div><div><b>${ev.filter(e => e[3]).length}</b><span>播放次數</span></div><div><b>${new Set(ev.map(e => e[1])).size}</b><span>不同歌曲</span></div><div><b>${ev.filter(e => !e[3]).length}</b><span>跳過</span></div><div><b>${streak} 天</b><span>連續聆聽</span></div></div>` +
      `<div class="bars2">${buckets.map((b, i) => `<i style="height:${(b / mx * 100).toFixed(1)}%;animation-delay:${i * 14}ms" title="${labels[i]} · ${dur(b)}"></i>`).join('')}</div><div class="barx"><span>${labels[0]}</span><span>${labels[Math.floor(nb / 2)]}</span><span>${labels[nb - 1]}</span></div>` +
      (topSongs.length ? plain('聽完次數最多', '最常聽的歌') + topSongs.map(([id, o], i) => srow(id, i + 1, `${o.n} 次`)).join('') : '') +
      (topArtists.length ? sechead('依播放次數', '最常聽的歌手') + `<div class="hscroll big">${topArtists.map(([k, o]) => { const a = L.artists.get(k); return `<div class="card round" data-go="${k}" tabindex="0">${artDiv(a.art)}<div class="t1">${esc(a.name)}</div><div class="t2">${o.n} 次 · ${dur(o.s)}</div></div>`; }).join('')}</div>` : '') +
      (topAlbums.length ? sechead('依播放次數', '最常聽的專輯') + `<div class="hscroll big">${topAlbums.map(([k, o]) => { const al = L.albums.get(k); return `<div class="card" data-go="${k}" tabindex="0">${artDiv(al.art)}<div class="t1">${esc(al.title || '未知專輯')}</div><div class="t2">${o.n} 次 · ${esc(al.artist || '')}</div></div>`; }).join('')}</div>` : '') +
      plain('逐筆記錄', '最近播放') + recentEv.map(e => srow(e[1], e[3] ? '' : '<span class="i" style="font-size:16px" title="跳過">skip_next</span>', `${fmt(e[2])} · ${ago(e[0])}`)).join('');
    view._songs = [...new Set([...topSongs.map(x => x[0]), ...recentEv.map(e => e[1])])];
  }

  /* ---------- 歌曲 ---------- */
  function vSongs() {
    const s = sorts.songs;
    const key = { title: t => t.title, artist: t => t.artist, album: t => t.album, added: t => -(t.mtime || 0), dur: t => t.dur || 0 }[s.k] || (t => t.title);
    const ids = [...L.tracks].sort((a, b) => s.d * cmp(key(a), key(b)) || coll.compare(a.title, b.title)).map(t => t.id);
    view.innerHTML = head('歌曲', ids.length) + chips('songs', [['title', '標題'], ['artist', '歌手'], ['album', '專輯'], ['added', '加入時間'], ['dur', '長度']], s);
    view.append(songList(ids));
  }
  /* ---------- 專輯 ---------- */
  const albumCard = al => `<div class="card" data-go="${al.id}" tabindex="0">${artDiv(al.art)}<div class="t1">${esc(al.title || '未知專輯')}</div><div class="t2">${esc([al.artist, al.year || ''].filter(Boolean).join(' · '))}</div></div>`;
  function vAlbums() {
    const s = sorts.albums;
    const key = { title: a => a.title, artist: a => a.artist, year: a => a.year || 0, added: a => -Math.max(...a.ids.map(id => tr(id).mtime || 0)) }[s.k];
    const list = [...L.albums.values()].sort((a, b) => s.d * cmp(key(a), key(b)) || coll.compare(a.title, b.title));
    view.innerHTML = head('專輯', list.length) + chips('albums', [['title', '名稱'], ['artist', '歌手'], ['year', '年份'], ['added', '加入時間']], s) + `<div class="grid" style="margin-top:14px">${list.map(albumCard).join('')}</div>`;
  }
  function vAlbum(r) {
    const al = L.albums.get(r); if (!al) return go('albums');
    const dur = al.ids.reduce((s, id) => s + (tr(id).dur || 0), 0);
    view.innerHTML = `<div class="hero">${artDiv(al.art)}<div><h1>${esc(al.title || '未知專輯')}</h1><div class="sub"><a href="#${artistOf(al.artist)}" class="hl" style="text-decoration:none">${esc(al.artist || '未知歌手')}</a>${al.year ? ' · ' + al.year : ''} · ${al.ids.length} 首 · ${fmt(dur)}</div>${heroActs()}</div></div>`;
    const discs = new Set(al.ids.map(id => tr(id).disc || 1));
    view.append(songList(al.ids, { num: true }));
    view._ids = al.ids; if (discs.size > 1) {/* 多光碟：曲號已依光碟排序 */ }
  }
  const artistOf = name => 'ar-' + fnv(norm(Lib.splitArtists(name)[0] || name || ''));
  const heroActs = (extra = '') => `<div class="acts"><button class="btn fill" data-act="playAll"><span class="i fill">play_arrow</span>播放</button><button class="btn tonal" data-act="shufAll"><span class="i">shuffle</span>隨機</button><button class="ib" data-act="queueAll" title="加入佇列"><span class="i">add_to_queue</span></button><button class="ib" data-act="plAll" title="加入播放清單"><span class="i">playlist_add</span></button>${extra}</div>`;
  /* ---------- 歌手 ---------- */
  function vArtists() {
    const s = sorts.artists;
    const list = [...L.artists.values()].sort((a, b) => s.k === 'count' ? s.d * (b.ids.length - a.ids.length) : s.d * cmp(a.name, b.name));
    view.innerHTML = head('歌手', list.length) + chips('artists', [['name', '名稱'], ['count', '歌曲數']], s) + `<div class="grid" style="margin-top:14px">${list.map(a => `<div class="card round" data-go="${a.id}" tabindex="0">${artDiv(a.art)}<div class="t1">${esc(a.name || '未知歌手')}</div><div class="t2">${a.ids.length} 首</div></div>`).join('')}</div>`;
  }
  function vArtist(r) {
    const a = L.artists.get(r); if (!a) return go('artists');
    const albums = [...a.albums].map(k => L.albums.get(k)).filter(Boolean).sort((x, y) => (y.year || 0) - (x.year || 0));
    const ids = albums.flatMap(al => al.ids.filter(id => a.ids.includes(id)));
    const gs = [...new Set(a.ids.flatMap(id => (tr(id).genre || '').split(/\s*[;\/,，]\s*/).filter(Boolean)))].slice(0, 6).map(g => [...L.genres.values()].find(G => G.name === g)).filter(Boolean);
    view.innerHTML = `<div class="ahero">${artDiv(a.art, 'abg')}<div class="ain">${artDiv(a.art, 'acov')}<div class="atx"><h1>${esc(a.name || '未知歌手')}</h1><div class="achips"><span>${albums.length} 張專輯</span><span>${a.ids.length} 首歌曲</span>${gs.map(g => `<button data-go="${g.id}">${esc(g.name)}</button>`).join('')}</div>` +
      `<div class="acts"><button class="btn fill" data-act="playAll"><span class="i fill">play_arrow</span>全部播放</button><button class="ib ol" data-act="shufAll" title="隨機播放"><span class="i">shuffle</span></button><button class="ib ol" data-act="queueAll" title="加入佇列"><span class="i">add_to_queue</span></button><button class="ib ol" data-act="plAll" title="加入播放清單"><span class="i">playlist_add</span></button></div></div></div></div>` +
      (albums.length > 1 ? `<div class="sect">專輯</div><div class="hscroll">${albums.map(albumCard).join('')}</div>` : '') + `<div class="sect">歌曲</div>`;
    view.append(songList(ids));
  }
  /* ---------- 類型 ---------- */
  /* 公式封面：名字決定色相、圖樣（同心圓／斜線／波紋／點陣／弧線）與重點圓的位置，同一個名字永遠長一樣 */
  /* 公式封面：圖樣畫成靜態遮罩，動的是整層的 transform（交給合成器，不重畫），所以一整頁封面一起動也不卡。
     斜線／波紋／點陣是無縫小圖磚，整層剛好平移一塊磚；同心圓用等比間距的圓，放大一個公比剛好接回原樣。 */
  const GM = (() => {
    const enc = s => `url('data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" ' + s + '</svg>')}')`;
    const ring = (cx, cy) => { let c = ''; for (let r = 2.2; r < 190; r *= 1.14) c += `<circle cx="${cx}" cy="${cy}" r="${r.toFixed(2)}"/>`; return enc(`viewBox="0 0 100 100" fill="none" stroke="#000" stroke-width=".42">${c}`); };
    return {
      line: enc('viewBox="0 0 14 14" stroke="#000" stroke-width="1"><path d="M-3.5,3.5L3.5,-3.5M0,14L14,0M10.5,17.5L17.5,10.5"/>'),
      wave: enc('viewBox="0 0 36 12" fill="none" stroke="#000" stroke-width="1"><path d="M0,6C4.5,1.5 13.5,1.5 18,6S31.5,10.5 36,6"/>'),
      dot: enc('viewBox="0 0 14 14"><circle cx="7" cy="7" r="1.15"/>'),
      ring: [ring(0, 0), ring(100, 0), ring(100, 100), ring(0, 100)]
    };
  })();
  const gcov = (seed, label, icon) => {
    const n = parseInt(fnv('g' + seed), 36), k = (n >>> 3) % 5, a = (n >>> 6) % 4, tone = (n >>> 9) % 3, dur = 5 + n % 4, dl = -(n % 50) / 10;
    const O = [['0%', '0%'], ['100%', '0%'], ['100%', '100%'], ['0%', '100%']];
    const rl = c => `<i class="gl gr" style="--m:${GM.ring[c]};transform-origin:${O[c][0]} ${O[c][1]}"></i>`;
    const lay = k === 0 ? rl(a) : k === 1 ? `<i class="gl gx" style="--m:${GM.line}"></i>` : k === 2 ? `<i class="gl gw" style="--m:${GM.wave}"></i>` : k === 3 ? `<i class="gl gd" style="--m:${GM.dot}"></i>` : rl(3) + rl(1);
    return `<div class="gcov" style="--tn:${[10, 16, 22][tone]}%;--dur:${dur}s;--dl:${dl}s"><div class="gz">${lay}</div>${icon ? `<span class="i">${icon}</span>` : ''}${label ? `<span class="gt">${esc(label)}</span>` : ''}</div>`;
  };
  const mosaic = arts => `<div class="mosaic">${[0, 1, 2, 3].map(i => artDiv(arts[i % Math.max(1, arts.length)] || '')).join('')}</div>`;
  function vGenres() {
    const list = [...L.genres.values()].sort((a, b) => b.ids.length - a.ids.length);
    view.innerHTML = head('類型', list.length) + `<div class="grid">${list.map(g => `<div class="card" data-go="${g.id}" tabindex="0">${gcov(g.name || '未分類', g.name || '未分類')}<div class="t1">${esc(g.name || '未分類')}</div><div class="t2">${g.ids.length} 首</div></div>`).join('')}</div>`;
  }
  function vGenre(r) {
    const g = L.genres.get(r); if (!g) return go('genres');
    view.innerHTML = `<div class="hero"><div>${gcov(g.name || '未分類', '')}</div><div><h1>${esc(g.name || '未分類')}</h1><div class="sub">${g.ids.length} 首</div>${heroActs()}</div></div>`;
    view.append(songList(g.ids));
  }
  /* ---------- 資料夾 ---------- */
  const folderRow = F => `<div class="row static" data-go="${F.id}" tabindex="0"><div class="art${F.art ? '' : ''}" data-a="${esc(F.art)}" style="border-radius:14px"></div><div class="tx"><div class="t1">${esc(F.name)}</div><div class="t2">${countDeep(F)} 首</div></div><span class="i" style="color:var(--on-surface-variant)">chevron_right</span></div>`;
  const countDeep = F => F.ids.length + [...F.subs].reduce((s, k) => s + countDeep(L.folders.get(k)), 0);
  const deepIds = F => [...F.ids, ...[...F.subs].sort((a, b) => coll.compare(L.folders.get(a).name, L.folders.get(b).name)).flatMap(k => deepIds(L.folders.get(k)))];
  function vFolders() {
    const roots = [...L.folders.values()].filter(F => !F.parent);
    if (roots.length === 1) return vFolder(roots[0].id);
    view.innerHTML = head('資料夾', roots.length) + roots.map(folderRow).join('');
  }
  function vFolder(r) {
    const F = L.folders.get(r); if (!F) return go('folders');
    const chain = []; for (let x = F; x; x = L.folders.get(x.parent)) chain.unshift(x);
    const subs = [...F.subs].map(k => L.folders.get(k)).sort((a, b) => coll.compare(a.name, b.name));
    view.innerHTML = `<div class="crumbs">${chain.map((x, i) => `${i ? '<span class="i">chevron_right</span>' : ''}<button data-go="${x.id}">${esc(x.name)}</button>`).join('')}</div>` +
      head(F.name, countDeep(F), `<button class="ib" data-act="shufAll" title="隨機播放"><span class="i">shuffle</span></button><button class="ib" data-act="playAll" title="播放"><span class="i fill">play_arrow</span></button>`) + subs.map(folderRow).join('');
    view._ids = deepIds(F);
    if (F.ids.length) { if (subs.length) view.insertAdjacentHTML('beforeend', '<div class="sect"></div>'); view.append(songList(F.ids)); }
  }
  /* ---------- 播放清單 ---------- */
  const SMART = {
    'pl-fav': { name: '按讚的歌曲', icon: 'thumb_up', ids: () => Lists.favs().filter(id => L.byId.has(id)) },
    'pl-recent': { name: '最近加入', icon: 'schedule', ids: () => [...L.tracks].sort((a, b) => (b.mtime || 0) - (a.mtime || 0)).slice(0, 100).map(t => t.id) },
    'pl-most': { name: '最常播放', icon: 'trending_up', ids: () => Object.entries(Lists.stats()).filter(([id]) => L.byId.has(id)).sort((a, b) => b[1].n - a[1].n).slice(0, 100).map(([id]) => id) },
    'pl-history': { name: '最近播放', icon: 'history', ids: () => Object.entries(Lists.stats()).filter(([id]) => L.byId.has(id)).sort((a, b) => b[1].last - a[1].last).slice(0, 100).map(([id]) => id) },
  };
  function vPlaylists() {
    const user = Lists.all();
    view.innerHTML = head('播放清單', null, `<button class="ib" data-act="newPl" title="新增播放清單"><span class="i">add</span></button>`) +
      `<div class="smarts">${Object.entries(SMART).map(([k, s]) => `<div class="srow" data-go="${k}" tabindex="0" title="${s.name} · ${s.ids().length} 首" aria-label="${s.name}">${gcov(s.name, '', s.icon)}</div>`).join('')}</div>
<div class="grid">${user.map(p => `<div class="card" data-go="pl-${p.id}" tabindex="0">${gcov(p.name, p.name)}<div class="t1">${esc(p.name)}</div><div class="t2">${p.ids.filter(id => L.byId.has(id)).length} 首${p.m3u ? ' · M3U' : ''}</div></div>`).join('')}</div>`;
    // 小方塊跟著游標微微傾斜
    for (const r of $$('.srow', view)) { const g = r.firstElementChild; r.onpointermove = e => { const b = g.getBoundingClientRect(); g.style.transform = `perspective(300px) rotateY(${clamp((e.clientX - b.left - b.width / 2) / 14, -10, 10).toFixed(1)}deg) rotateX(${clamp(-(e.clientY - b.top - b.height / 2) / 6, -10, 10).toFixed(1)}deg)`; }; r.onpointerleave = () => { g.style.transform = ''; }; }
  }
  function vPlaylist(r) {
    const sm = SMART[r];
    if (sm) { const ids = sm.ids(); view.innerHTML = `<div class="hero"><div>${gcov(sm.name, '', sm.icon)}</div><div><h1>${sm.name}</h1><div class="sub">${ids.length} 首</div>${heroActs()}</div></div>`; view.append(songList(ids)); return; }
    const p = Lists.get(r.slice(3)); if (!p) return go('playlists');
    const ids = p.ids.filter(id => L.byId.has(id));
    view.innerHTML = `<div class="hero"><div>${gcov(p.name, '')}</div><div><h1>${esc(p.name)}</h1><div class="sub">${ids.length} 首 · ${fmt(ids.reduce((s, id) => s + (tr(id).dur || 0), 0))}</div>${heroActs(`<button class="ib" data-act="renPl" title="重新命名"><span class="i">edit</span></button><button class="ib" data-act="delPl" title="刪除"><span class="i">delete</span></button>`)}</div></div>`;
    const list = songList(ids, { grip: true, plId: p.id }); view.append(list);
  }
  /* ---------- 搜尋 ---------- */
  function renderSearch(q) {
    const terms = q.split(/\s+/).map(norm).filter(Boolean);
    const hit = s => terms.every(t => s.includes(t));
    const songs = L.tracks.filter(t => hit(t.s)).slice(0, 300).map(t => t.id);
    const albums = [...L.albums.values()].filter(a => hit(norm(a.title + ' ' + a.artist))).slice(0, 12);
    const artists = [...L.artists.values()].filter(a => hit(norm(a.name))).slice(0, 12);
    if (!songs.length && !albums.length && !artists.length) { view.innerHTML = `<div class="empty"><div class="hint">找不到符合的結果</div></div>`; return; }
    view.innerHTML = (artists.length ? `<div class="sect">歌手</div><div class="hscroll">${artists.map(a => `<div class="card round" data-go="${a.id}">${artDiv(a.art)}<div class="t1">${esc(a.name || '未知歌手')}</div></div>`).join('')}</div>` : '') +
      (albums.length ? `<div class="sect">專輯</div><div class="hscroll">${albums.map(albumCard).join('')}</div>` : '') + (songs.length ? `<div class="sect">歌曲 <span class="count">${songs.length}</span></div>` : '');
    if (songs.length) view.append(songList(songs));
    hydrate(view);
  }

  /* ---------- 互動：清單 ---------- */
  const viewIds = () => { const l = view.querySelector('[data-list]'); return view._ids || l?._ids || []; };
  view.addEventListener('click', async e => {
    const el = e.target.closest('[data-more],[data-scr],[data-sp],[data-hg],[data-song],[data-mix],[data-act],[data-go],[data-k],.row[data-i]'); if (!el) return;
    if (el.dataset.scr) { const sc = el.closest('.shead').nextElementSibling; sc?.scrollBy({ left: +el.dataset.scr * sc.clientWidth * 0.85, behavior: 'smooth' }); return; }
    if (el.dataset.sp) { statP = el.dataset.sp; render(); view.animate([{ opacity: .4 }, { opacity: 1 }], { duration: 260 }); return; }
    if (el.dataset.hg) { homeGenre = homeGenre === el.dataset.hg ? null : el.dataset.hg; const x = view.querySelector('.hchips').scrollLeft; render(); const c = view.querySelector('.hchips'); if (c) c.scrollLeft = x; view.animate([{ opacity: .4 }, { opacity: 1 }], { duration: 260 }); return; }
    if (el.dataset.song) { const ids = view._songs || [el.dataset.song]; return Player.setQueue(ids, Math.max(0, ids.indexOf(el.dataset.song))); }
    if (el.dataset.mix) { const ids = view._mixes?.[el.dataset.mix]; if (ids) { Player.st.shuffle = false; Player.setQueue(ids, 0); snack(`正在播放「${el.querySelector('.t1').textContent}」 · ${ids.length} 首`); } return; }
    if (el.dataset.k) { const box = el.closest('[data-sort]').dataset.sort; const s = sorts[box]; if (s.k === el.dataset.k) s.d *= -1; else { s.k = el.dataset.k; s.d = el.dataset.k === 'added' || el.dataset.k === 'count' ? 1 : 1; } LS.set('sorts', sorts); return render(); }
    if (el.dataset.go) { $('#q').value = ''; $('#search').classList.remove('has'); return go(el.dataset.go); }
    if (el.dataset.more != null) { const row = el.closest('.row'); return menuFor([row.dataset.id], el, row.closest('[data-list]')); }
    const a = el.dataset.act;
    if (a === 'addDir') return addFolder(); if (a === 'addFiles') return $('#fileIn').click();
    if (a === 'reconnect') return reconnect();
    const ids = viewIds().length ? viewIds() : (view.querySelector('[data-list]')?._ids || []);
    if (a === 'playAll') return Player.setQueue(ids, 0, { shuffle: false });
    if (a === 'shufAll') { Player.st.shuffle = false; return Player.setQueue(ids, 0, { shuffle: true, random: true }); }
    if (a === 'queueAll') { Player.enqueue(ids); return snack(`已加入佇列 · ${ids.length} 首`); }
    if (a === 'plAll') return sheetPick(ids);
    if (a === 'newPl') return sheetNewPl();
    if (a === 'renPl') return sheetRename(route.slice(3));
    if (a === 'delPl') { const p = Lists.get(route.slice(3)); const copy = { ...p, ids: [...p.ids] }; Lists.remove(p.id); go('playlists'); return snack('已刪除播放清單', '復原', () => { Lists.all().push(copy); Lists.saveAll(); go('pl-' + copy.id); }); }
    if (el.classList.contains('row')) { const host = el.closest('[data-list]'); if (e.target.closest('[data-grip]')) return; return Player.setQueue(host._ids, +el.dataset.i); }
  });
  view.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.row,.card')) e.target.click(); });
  view.addEventListener('contextmenu', e => { const row = e.target.closest('.row[data-id]'); if (!row) return; e.preventDefault(); menuFor([row.dataset.id], { x: e.clientX, y: e.clientY }, row.closest('[data-list]')); });
  // 播放清單內拖曳排序
  view.addEventListener('pointerdown', e => {
    const g = e.target.closest('[data-grip]'); if (!g) return; const host = g.closest('[data-list]'); const pid = host._opts?.plId; if (!pid) return;
    dragSort(e, g.closest('.row'), host, (from, to) => { const p = Lists.get(pid); const ids = p.ids.filter(id => L.byId.has(id)); const [x] = ids.splice(from, 1); ids.splice(to, 0, x); p.ids = ids; Lists.saveAll(); render(); });
  });
  function dragSort(e, row, host, done, scroller = main) {
    if (e.button > 0) return;
    e.preventDefault(); const from = +row.dataset.i, y0 = e.clientY, st0 = scroller.scrollTop; row.classList.add('drag'); row.style.zIndex = 3; row.style.transition = 'none'; host._lock = true;
    const mv = ev => { const dy = ev.clientY - y0 + scroller.scrollTop - st0; row.style.transform = `translateY(${dy}px) scale(1.02)`; const r = scroller.getBoundingClientRect(); if (ev.clientY < r.top + 60) scroller.scrollTop -= 8; if (ev.clientY > r.bottom - 60) scroller.scrollTop += 8; };
    const up = ev => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); host._lock = false; const dy = ev.type === 'pointercancel' ? 0 : ev.clientY - y0 + scroller.scrollTop - st0; const to = clamp(from + Math.round(dy / 64), 0, host._ids.length - 1); row.style.transform = ''; row.style.zIndex = ''; row.style.transition = ''; row.classList.remove('drag'); if (to !== from) done(from, to); else host._refresh?.(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  /* ---------- 右鍵選單 ---------- */
  const ctx = $('#ctx');
  function menuFor(ids, at, host) {
    const t = tr(ids[0]); const plId = host?._opts?.plId; const qi = host?._opts?.queue ? +host.querySelector(`.row[data-id="${CSS.escape(ids[0])}"]`)?.dataset.i : null;
    const items = [
      ['queue_play_next', '下一首播放', () => { Player.playNext(ids); snack('將在下一首播放'); }],
      ['add_to_queue', '加入佇列', () => { Player.enqueue(ids); snack('已加入佇列'); }],
      ['playlist_add', '加入播放清單', () => sheetPick(ids)],
      ['thumb_up', Lists.isFav(t.id) ? '收回讚' : '讚', () => { Lists.toggleFav(t.id); updateHeart(); if (route === 'pl-fav' && !now.classList.contains('open')) render(); }],
      ['album', '前往專輯', () => { closeNow(); go(t.ak); }],
      ['artist', '前往歌手', () => { closeNow(); go(artistOf(t.artist)); }],
      ['folder', '前往資料夾', () => { closeNow(); go('fo-' + fnv(t.dir)); }],
    ];
    if (plId) items.push(['playlist_remove', '從清單移除', () => { const p = Lists.get(plId); p.ids = p.ids.filter(x => x !== t.id); Lists.saveAll(); render(); }]);
    ctx.innerHTML = `<div style="padding:10px 14px 8px;font-size:13px;color:var(--on-surface-variant);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:280px">${esc(t.title)}</div>` + items.map(([i, l], k) => `<button class="mi" data-k="${k}"><span class="i">${i}</span>${l}</button>`).join('');
    ctx._items = items;
    let x, y; if (at instanceof Element) { const r = at.getBoundingClientRect(); x = r.right - 240; y = r.bottom; } else ({ x, y } = at);
    ctx.style.left = clamp(x, 8, innerWidth - 248) + 'px'; ctx.style.top = '0px'; ctx.classList.add('on');
    const h = ctx.offsetHeight; ctx.style.top = (y + h > innerHeight - 8 ? Math.max(8, y - h) : y) + 'px';
    ctx.style.transformOrigin = y + h > innerHeight - 8 ? 'bottom right' : 'top right';
  }
  ctx.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; ctx.classList.remove('on'); ctx._items[+b.dataset.k][2](); });
  addEventListener('pointerdown', e => { if (!ctx.contains(e.target)) ctx.classList.remove('on'); }, true);
  addEventListener('scroll', () => ctx.classList.remove('on'), true);

  /* ---------- 面板 ---------- */
  let sheetAC = new AbortController();
  const sheet = $('#sheet'), scrim = $('#scrim');
  function openSheet(title, body, acts = '') {
    sheetAC.abort(); sheetAC = new AbortController();
    $('#shT').textContent = title; $('#shA').innerHTML = acts; const b = $('#shB'); b.innerHTML = ''; b.scrollTop = 0;
    if (typeof body === 'string') b.innerHTML = body; else b.append(body);
    sheet.classList.add('on'); scrim.classList.add('on'); sheet.setAttribute('aria-hidden', 'false'); hydrate(b);
    return b;
  }
  function closeSheet() { sheet.classList.remove('on'); scrim.classList.remove('on'); sheet.setAttribute('aria-hidden', 'true'); sheetAC.abort(); sheet._kind = ''; scrim.classList.remove('clear'); }
  scrim.onclick = closeSheet; $('#shX').onclick = closeSheet;

  function sheetPick(ids) {
    const pls = Lists.all().filter(p => !p.m3u);
    const b = openSheet('加入播放清單', `<div style="display:flex;gap:8px;margin:4px 4px 12px"><input class="field" id="npName" placeholder="新的播放清單" maxlength="80"><button class="ib on" id="npGo" title="建立"><span class="i">add</span></button></div>` +
      `<button class="mi" data-p="__fav"><span class="i fill" style="color:var(--primary)">thumb_up</span>按讚的歌曲</button>` + pls.map(p => `<button class="mi" data-p="${p.id}"><span class="i">queue_music</span>${esc(p.name)}<span class="r">${p.ids.length}</span></button>`).join(''));
    const make = () => { const n = $('#npName').value.trim(); if (!n) return $('#npName').focus(); const p = Lists.create(n, ids); closeSheet(); snack(`已加入「${n}」`, '查看', () => go('pl-' + p.id)); if (route === 'playlists') render(); else renderRail(); };
    $('#npGo').onclick = make; $('#npName').onkeydown = e => e.key === 'Enter' && make();
    b.addEventListener('click', e => { const x = e.target.closest('[data-p]'); if (!x) return; if (x.dataset.p === '__fav') { ids.forEach(id => Lists.isFav(id) || Lists.toggleFav(id)); updateHeart(); snack('已按讚'); } else { Lists.add(x.dataset.p, ids); snack(`已加入「${Lists.get(x.dataset.p).name}」`); } closeSheet(); if (route === 'pl-' + x.dataset.p || route === 'pl-fav') render(); else renderRail(); });
  }
  function sheetNewPl() {
    openSheet('新增播放清單', `<div style="display:flex;gap:8px;margin:4px"><input class="field" id="npName" placeholder="名稱" maxlength="80"><button class="ib on" id="npGo" title="建立"><span class="i">check</span></button></div>`);
    const make = () => { const n = $('#npName').value.trim(); if (!n) return; const p = Lists.create(n); closeSheet(); go('pl-' + p.id); };
    $('#npGo').onclick = make; $('#npName').onkeydown = e => e.key === 'Enter' && make(); setTimeout(() => $('#npName').focus(), 300);
  }
  function sheetRename(id) {
    const p = Lists.get(id); openSheet('重新命名', `<div style="display:flex;gap:8px;margin:4px"><input class="field" id="npName" value="${esc(p.name)}" maxlength="80"><button class="ib on" id="npGo" title="完成"><span class="i">check</span></button></div>`);
    const ok = () => { const n = $('#npName').value.trim(); if (n) Lists.rename(id, n); closeSheet(); render(); };
    $('#npGo').onclick = ok; $('#npName').onkeydown = e => e.key === 'Enter' && ok();
  }

  /* 佇列 */
  function sheetQueue() {
    const host = document.createElement('div'); host.dataset.list = '1'; host._opts = { queue: true, grip: true, rm: true };
    const b = openSheet('播放佇列', host, `<button class="ib" id="qClear" title="清除佇列"><span class="i">clear_all</span></button>`); sheet._kind = 'queue';
    const draw = () => { vlist(host, Player.st.queue, (id, i, top) => songRow(id, i, top, { grip: true, rm: true, qi: Player.st.qi, cls: i < Player.st.qi ? ' past' : '' }), { scroller: b }); };
    requestAnimationFrame(() => { draw(); b.scrollTop = Math.max(0, Player.st.qi * 64 - 80); });
    host._redraw = draw;
    $('#qClear').onclick = () => { Player.clearQueue(); };
    host.addEventListener('click', e => { const row = e.target.closest('.row'); if (!row) return; if (e.target.closest('[data-rm]')) return Player.removeAt(+row.dataset.i); if (e.target.closest('[data-grip]')) return; Player.playAt(+row.dataset.i); });
    host.addEventListener('pointerdown', e => { const g = e.target.closest('[data-grip]'); if (!g) return; dragSort(e, g.closest('.row'), host, (f, t) => Player.move(f, t), b); });
    host.addEventListener('contextmenu', e => { const row = e.target.closest('.row'); if (!row) return; e.preventDefault(); menuFor([row.dataset.id], { x: e.clientX, y: e.clientY }); });
  }

  /* 等化器 */
  const PRESETS = { flat: ['平坦', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]], bass: ['低音', [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]], treble: ['高音', [0, 0, 0, 0, 0, 1, 2, 4, 5, 6]], vocal: ['人聲', [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1]], rock: ['搖滾', [5, 4, 2, -1, -2, -1, 2, 3, 4, 5]], pop: ['流行', [-1, 1, 3, 4, 3, 0, -1, -1, 0, 1]], jazz: ['爵士', [3, 2, 1, 2, -1, -1, 0, 1, 2, 3]], classical: ['古典', [4, 3, 2, 1, -1, -1, 0, 2, 3, 4]], electronic: ['電子', [5, 4, 1, 0, -2, 2, 1, 2, 4, 5]], acoustic: ['原聲', [3, 3, 2, 1, 1, 1, 2, 2, 2, 1]], loud: ['響度', [6, 4, 0, 0, -1, 0, -1, 0, 4, 6]] };
  function sheetEq() {
    const S = Player.set;
    const b = openSheet('等化器', `<div id="eqc"><svg id="eqs"></svg></div>
<div class="chips" id="eqp" style="flex-wrap:wrap;margin:10px 0">${Object.entries(PRESETS).map(([k, [n]]) => `<button class="chip${S.preset === k ? ' on' : ''}" data-p="${k}">${n}</button>`).join('')}</div>
<div class="lbl"><span class="i" style="font-size:18px">volume_down</span>前級增益 <span id="preV" style="margin-left:auto;font-variant-numeric:tabular-nums"></span></div>
<div style="padding:0 8px"><div class="sl" id="preSl"><div class="tr"></div><div class="fi"></div><div class="th"></div><div class="tip"></div></div></div>
<div class="lbl"><span class="i" style="font-size:18px">speed</span>速度 <span id="spV" style="margin-left:auto;font-variant-numeric:tabular-nums"></span></div>
<div style="padding:0 8px"><div class="sl" id="spSl"><div class="tr"></div><div class="fi"></div><div class="th"></div><div class="tip"></div></div></div>
<div class="lbl"><span class="i" style="font-size:18px">music_note</span>音調 <span id="ptV" style="margin-left:auto;font-variant-numeric:tabular-nums"></span></div>
<div style="padding:0 8px"><div class="sl" id="ptSl"><div class="tr"></div><div class="fi"></div><div class="th"></div><div class="tip"></div></div></div>
<div style="display:flex;justify-content:flex-end;margin-top:8px"><button class="btn text" id="tpReset">還原速度與音調</button></div>`,
      `<button class="sw${S.eqOn ? ' on' : ''}" id="eqSw" title="開關" role="switch" aria-checked="${S.eqOn}"></button>`);
    const svg = $('#eqs'), box = $('#eqc');
    const fx = f => (Math.log10(f) - Math.log10(20)) / (Math.log10(20000) - Math.log10(20));
    const draw = () => {
      const W = box.clientWidth, H = box.clientHeight, pad = 22, mid = H / 2 - 8, sc = (mid - pad) / 12;
      const N = 120, fr = new Float32Array(N); for (let i = 0; i < N; i++) fr[i] = 20 * 10 ** (3 * i / (N - 1));
      const resp = Player.eqResponse(fr) || fr.map(() => 0);
      const X = f => 14 + fx(f) * (W - 28), Y = g => mid - clamp(g, -15, 15) * sc;
      let d = ''; for (let i = 0; i < N; i++) d += (i ? 'L' : 'M') + X(fr[i]).toFixed(1) + ',' + Y(S.eqOn ? resp[i] : 0).toFixed(1);
      const on = S.eqOn ? 1 : 0.4;
      svg.innerHTML = `<line x1="14" x2="${W - 14}" y1="${mid}" y2="${mid}" stroke="var(--outline-variant)" stroke-dasharray="3 5"/>
<path d="${d}L${W - 14},${H - 22}L14,${H - 22}Z" fill="var(--on-surface)" opacity="${0.05 * on}"/><path d="${d}" fill="none" stroke="var(--on-surface)" stroke-width="1.25" opacity="${on}" stroke-linecap="round"/>
${Player.FREQ.map((f, i) => `<g class="eqk" data-i="${i}" opacity="${on}"><line x1="${X(f)}" x2="${X(f)}" y1="${pad - 6}" y2="${H - 30}" stroke="var(--outline-variant)" stroke-width=".5" opacity=".6"/><circle cx="${X(f)}" cy="${Y(S.eq[i])}" r="16" fill="transparent"/><circle cx="${X(f)}" cy="${Y(S.eq[i])}" r="3.5" fill="var(--on-surface)"/>
<text x="${X(f)}" y="${H - 8}" text-anchor="middle" font-size="10.5" fill="var(--on-surface-variant)">${f >= 1000 ? f / 1000 + 'k' : f}</text></g>`).join('')}`;
      $('#preV').textContent = (S.pre > 0 ? '+' : '') + S.pre.toFixed(1) + ' dB';
      $('#preSl').style.setProperty('--v', (S.pre + 12) / 24);
      $('#spV').textContent = S.speed.toFixed(2) + '×'; $('#spSl').style.setProperty('--v', (S.speed - 0.5) / 1.5);
      $('#ptV').textContent = S.pitch ? (S.pitch > 0 ? '+' : '') + S.pitch + ' 半音' : '原調'; $('#ptSl').style.setProperty('--v', (S.pitch + 12) / 24);
    };
    requestAnimationFrame(draw); new ResizeObserver(draw).observe(box);
    box.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      const W = box.clientWidth, H = box.clientHeight, pad = 22, mid = H / 2 - 8, sc = (mid - pad) / 12; const r = box.getBoundingClientRect();
      const x = e.clientX - r.left; let i = 0, best = 1e9; Player.FREQ.forEach((f, k) => { const d = Math.abs(14 + fx(f) * (W - 28) - x); if (d < best) { best = d; i = k; } });
      if (!S.eqOn) { S.eqOn = true; $('#eqSw').classList.add('on'); }
      box.setPointerCapture(e.pointerId);
      const set = ev => { S.eq[i] = clamp(Math.round((mid - (ev.clientY - r.top)) / sc * 2) / 2, -12, 12); S.preset = 'custom'; $$('#eqp .chip').forEach(c => c.classList.remove('on')); Player.applyEq(); Player.saveSet(); draw(); };
      set(e); box.onpointermove = set; box.onpointerup = box.onpointercancel = () => { box.onpointermove = box.onpointerup = box.onpointercancel = null; };
    });
    $('#eqp').onclick = e => { const c = e.target.closest('[data-p]'); if (!c) return; S.preset = c.dataset.p; S.eq = [...PRESETS[c.dataset.p][1]]; S.eqOn = true; $('#eqSw').classList.add('on'); $$('#eqp .chip').forEach(x => x.classList.toggle('on', x === c)); Player.applyEq(); Player.saveSet(); draw(); };
    $('#eqSw').onclick = e => { S.eqOn = !S.eqOn; e.currentTarget.classList.toggle('on', S.eqOn); e.currentTarget.setAttribute('aria-checked', S.eqOn); Player.applyEq(); Player.saveSet(); draw(); syncEqBtn(); };
    const spOf = v => Math.round((0.5 + v * 1.5) * 20) / 20, ptOf = v => Math.round(v * 24 - 12);
    slider($('#spSl'), { get: () => (S.speed - 0.5) / 1.5, input: v => { S.speed = spOf(v); Player.ensureCtx?.(); Player.applyTempo(); Player.saveSet(); draw(); }, tip: v => spOf(v).toFixed(2) + '×' });
    slider($('#ptSl'), { get: () => (S.pitch + 12) / 24, input: v => { S.pitch = ptOf(v); Player.ensureCtx?.(); Player.applyTempo(); Player.saveSet(); draw(); }, tip: v => (ptOf(v) > 0 ? '+' : '') + ptOf(v) });
    $('#tpReset').onclick = () => { S.speed = 1; S.pitch = 0; Player.applyTempo(); Player.saveSet(); draw(); };
    slider($('#preSl'), { get: () => (S.pre + 12) / 24, input: v => { S.pre = Math.round((v * 24 - 12) * 2) / 2; Player.applyEq(); Player.saveSet(); draw(); }, tip: v => ((v * 24 - 12) > 0 ? '+' : '') + (Math.round((v * 24 - 12) * 2) / 2).toFixed(1) + ' dB' });
  }
  const syncEqBtn = () => $$('#bEq,#nEq').forEach(b => b.classList.toggle('on', Player.set.eqOn));

  /* 睡眠定時 */
  function sheetSleep() {
    const st = Player.st;
    openSheet('睡眠定時', `<div class="sleepdial"><svg viewBox="0 0 180 180"><circle cx="90" cy="90" r="78" fill="none" stroke="var(--surface-4)" stroke-width="10"/><circle id="slRing" cx="90" cy="90" r="78" fill="none" stroke="var(--primary)" stroke-width="10" stroke-linecap="round" transform="rotate(-90 90 90)" stroke-dasharray="490" stroke-dashoffset="490" style="transition:stroke-dashoffset .8s var(--spring)"/><foreignObject x="20" y="55" width="140" height="70"><div xmlns="http://www.w3.org/1999/xhtml" style="display:grid;place-items:center;height:100%"><span class="big" id="slLeft"></span></div></foreignObject></svg></div>
<div class="seg" id="slSeg">${[15, 30, 45, 60, 90].map(m => `<button data-m="${m}">${m}′</button>`).join('')}<button data-m="end" title="播完這首"><span class="i">last_page</span></button></div>
<div style="display:flex;justify-content:center"><button class="btn text" id="slOff"><span class="i">close</span>取消定時</button></div>`);
    let total = st._sleepTotal || 0;
    const upd = () => {
      const left = st.sleepAt ? Math.max(0, st.sleepAt - Date.now()) : 0;
      $('#slLeft').innerHTML = st.stopAfter ? '<span class="i" style="font-size:44px">last_page</span>' : left ? fmt(left / 1000) : '<span class="i" style="font-size:44px;opacity:.4">bedtime</span>';
      $('#slRing').style.strokeDashoffset = st.stopAfter ? 0 : left && total ? 490 * (1 - left / total) : 490;
      $('#slOff').style.visibility = st.sleepAt || st.stopAfter ? 'visible' : 'hidden';
      $$('#slSeg button').forEach(b => b.classList.toggle('on', b.dataset.m === 'end' ? st.stopAfter : !!st.sleepAt && +b.dataset.m * 60000 === total));
    };
    upd(); const iv = setInterval(upd, 1000); sheetAC.signal.addEventListener('abort', () => clearInterval(iv));
    $('#slSeg').onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; const m = b.dataset.m === 'end' ? 'end' : +b.dataset.m; total = st._sleepTotal = m === 'end' ? 0 : m * 60000; Player.sleepIn(m); upd(); };
    $('#slOff').onclick = () => { Player.sleepIn(0); upd(); };
  }
  function syncSleep() {
    const st = Player.st; const left = st.sleepAt ? Math.ceil((st.sleepAt - Date.now()) / 60000) : 0;
    for (const b of $$('#bSleep,#nSleep')) { b.classList.toggle('on', !!(left || st.stopAfter)); let bd = b.querySelector('.badge'); if (left || st.stopAfter) { if (!bd) b.append(bd = Object.assign(document.createElement('span'), { className: 'badge' })); bd.textContent = st.stopAfter ? '1' : left; } else bd?.remove(); }
  }

  /* 設定 */
  const SW = [[25, 0.13], [80, 0.11], [150, 0.1], [225, 0.1], [290, 0.13], [0, 0.012]];
  /* ---------- 封面牆：播放頁封面兩側的空白，放這位歌手、他的專輯、再來是其他專輯 ---------- */
  let wallKey = '';
  function drawWall(force) {
    const el = $('#nWall'); if (!el) return;
    const t = Player.track();
    if (!Player.set.wall || !t || !now.classList.contains('open') || innerWidth < 900) { if (el.firstChild) el.textContent = ''; wallKey = ''; return; }
    const pg = $('#pager').getBoundingClientRect(), lf = el.parentElement.getBoundingClientRect();
    const gap = 10, room = pg.left - lf.left - gap * 2; let rows = 3, s = 0;
    for (; rows <= 6; rows++) { s = Math.floor((pg.height - gap * (rows - 1)) / rows); if (s <= room) break; }
    const cols = rows > 6 ? 0 : Math.min(3, Math.floor((room + gap) / (s + gap)));
    const key = [t.artist, t.ak, cols, s, Math.round(pg.left - lf.left), Math.round(pg.top - lf.top)].join('|');
    if (!force && key === wallKey) return; wallKey = key;
    el.textContent = ''; if (cols < 1 || s < 48) return;
    // 候選：同歌手（圓形）→ 同歌手的其他專輯 → 同類型的專輯 → 其他專輯；同一張封面只出現一次
    const seen = new Set([t.art || '']), items = [];
    const push = (art, go, tip, rd) => { if (!art || seen.has(art)) return; seen.add(art); items.push({ art, go, tip, rd }); };
    const ars = Lib.splitArtists(t.artist).map(n => L.artists.get('ar-' + fnv(norm(n)))).filter(Boolean);
    for (const a of ars) { const alt = a.ids.map(id => L.byId.get(id)).find(x => x && x.art && x.art !== t.art); if (alt) push(alt.art, a.id, a.name, true); }
    for (const a of ars) for (const ak of a.albums) { const al = L.albums.get(ak); if (al) push(al.art, al.id, al.title || '未知專輯'); }
    const rest = [...L.albums.values()].filter(al => al.art), g = t.genre || '';
    const same = rest.filter(al => g && L.byId.get(al.ids[0])?.genre === g), other = rest.filter(al => !same.includes(al));
    const h = fnv(t.ak || t.id), rot = arr => { if (!arr.length) return arr; const k = parseInt(String(h).slice(-6), 36) % arr.length; return [...arr.slice(k), ...arr.slice(0, k)]; };
    for (const al of [...rot(same), ...rot(other)]) { if (items.length >= cols * rows * 2) break; push(al.art, al.id, al.title || '未知專輯'); }
    const x0 = pg.left - lf.left, y0 = pg.top - lf.top; let k = 0;
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) for (const sd of [-1, 1]) {
      const it = items[k++]; if (!it) return;
      const d = document.createElement('div'); d.className = 'wt' + (it.rd ? ' rd' : ''); d.title = it.tip; d.dataset.go = it.go;
      d.style.cssText = `width:${s}px;height:${s}px;top:${y0 + r * (s + gap)}px;left:${sd < 0 ? x0 - (c + 1) * (s + gap) - gap : x0 + pg.width + gap * 2 + c * (s + gap)}px;--o:${[0.55, 0.32, 0.18][c]};transition-delay:${(c * 3 + r) * 40}ms`;
      el.append(d); Lib.artUrl(it.art).then(url => { d.style.backgroundImage = `url("${url}")`; requestAnimationFrame(() => d.classList.add('in')); });
    }
  }
  $('#nWall').addEventListener('click', e => { const d = e.target.closest('[data-go]'); if (d) { closeNow(); clearSearch(); go(d.dataset.go); } });
  addEventListener('resize', debounce(() => drawWall(), 150));
  function applyLook() {
    now.classList.toggle('noside', !!Player.set.noside);
    const S = Player.set, R = document.documentElement; R.dataset.bg = S.bg; R.dataset.wall = S.wall ? 1 : 0; drawWall(true);
    if (S.scheme === 'auto') { if (R.dataset.themeBy === 'user') { delete R.dataset.theme; delete R.dataset.themeBy; } } else { R.dataset.theme = S.scheme; R.dataset.themeBy = 'user'; }
    Motion.apply(S.motion); readSPR(); Pager.relay(); applyTheme();
  }
  /* 設定：獨立整頁（左邊即時預覽，右邊選項） */
  function vSettings() {
    const S = Player.set;
    view.innerHTML = head('設定') + '<div class="setpage" id="setPage"></div>'; const b = $('#setPage');
    b.innerHTML = `<div class="pv" id="pv"><div class="pvbg"><i class="bl"></i><i class="bl"></i><i class="bl"></i></div><canvas id="pvFx"></canvas><div class="pvveil"></div>
<div class="pvdock"><i class="ind"></i><span class="i">home</span><span class="i">music_note</span><span class="i">album</span></div>
<div class="pvcov" id="pvCov"><div class="art pvc"></div><div class="art pvc"></div><div class="art pvc"></div></div>
<div class="pvr"><div class="pvt1" id="pvT1"></div><div class="pvt2" id="pvT2"></div><div class="pvbtns"><span class="sk"><span class="i fill">skip_previous</span></span><span class="pvpp"><span class="i fill">pause</span></span><span class="sk"><span class="i fill">skip_next</span></span></div></div></div><div id="setBody"></div>`;
    const body = $('#setBody');
    { // 即時預覽：每隔一下自動換一首，選項一改就立刻重播
      { const pc = $('#pvFx'), px = pc.getContext('2d'); let pl = 0;
        const tick = ts => { if (!pc.isConnected) return; requestAnimationFrame(tick); const dt = pl ? Math.min(.05, (ts - pl) / 1000) : .016; pl = ts;
          const on = FXM.test(Player.set.bg); pc.parentNode.classList.toggle('fx', on); if (!on || now.classList.contains('open')) return;
          const cw = pc.clientWidth, ch = pc.clientHeight, r = Math.min(2, devicePixelRatio || 1); if (pc.width !== Math.round(cw * r) || pc.height !== Math.round(ch * r)) { pc.width = Math.round(cw * r); pc.height = Math.round(ch * r); }
          Fx.draw(dt, 0, true); const s = Fx.cv, vh = s.height * Math.min(1, (ch / cw) / (innerHeight / innerWidth)); px.imageSmoothingQuality = 'high'; px.drawImage(s, 0, 0, s.width, vh, 0, 0, pc.width, pc.height); };
        requestAnimationFrame(tick); }
      const pv = $('#pv'), cards = $$('.pvc', pv), sp = Spring(190, 23); cards.forEach((c, k) => c._o = k - 1);
      const pool = [...new Map(L.tracks.filter(t => t.art).map(t => [t.art, t])).values()].slice(0, 5);
      const demo = pool.length >= 3 ? pool.map(t => ({ t1: t.title, t2: t.artist || '未知歌手', art: t.art })) : [[25, '第一首歌'], [150, '第二首歌'], [260, '第三首歌'], [330, '第四首歌']].map(([hh, n]) => ({ t1: n, t2: '歌手', bg: `linear-gradient(135deg,oklch(.74 .13 ${hh}),oklch(.42 .12 ${hh + 70}))` }));
      const paint = (c, d) => { c.classList.add('has'); if (d.bg) { c.style.backgroundImage = d.bg; return d.bg; } Lib.artUrl(d.art).then(url => { c.style.backgroundImage = `url("${url}")`; }); return null; };
      sp.on(p => { for (const c of cards) coverStyle(c, c._o + p, 132, Player.set.coverFx); });
      let k = 0;
      const step = first => {
        k++; const n = demo.length, cur = demo[k % n];
        paint(cards[0], demo[(k - 1 + n) % n]); paint(cards[1], cur); paint(cards[2], demo[(k + 1) % n]);
        if (cur.art) Lib.artUrl(cur.art).then(url => pv.querySelector('.pvbg').style.setProperty('--cov', `url("${url}")`)); else pv.querySelector('.pvbg').style.setProperty('--cov', cur.bg);
        if (first) sp.to(0, true); else { sp.to(1, true); sp.to(0); }
        swapText($('#pvT1'), cur.t1, first ? 0 : 1); swapText($('#pvT2'), cur.t2, first ? 0 : 1);
        pv.querySelector('.pvdock').style.setProperty('--i', k % 3);
        const pp = pv.querySelector('.pvpp'); pp.classList.toggle('playing', k % 2 === 0); pp.firstElementChild.textContent = k % 2 === 0 ? 'pause' : 'play_arrow';
      };
      step(true); let iv = setInterval(step, 2400);
      pv._kick = () => { clearInterval(iv); step(); iv = setInterval(step, 2400); };
      viewAC.signal.addEventListener('abort', () => clearInterval(iv));
    }
    const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-set="${key}" data-v="${v}" class="${S[key] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const draw = () => {
      body.innerHTML = `<div class="lbl"><span class="i" style="font-size:18px">palette</span>配色</div>
${seg('colorMode', [['art', '依專輯封面'], ['fixed', '固定顏色']])}
<div class="sws">${SW.map(([h, c]) => `<button class="swb${S.colorMode === 'fixed' && S.seedH === h && S.seedC === c ? ' on' : ''}" data-h="${h}" data-c="${c}" style="background:oklch(.72 ${Math.max(c, 0.02)} ${h})" title="固定顏色"></button>`).join('')}</div>
${seg('scheme', [['auto', '跟隨系統'], ['light', '淺色'], ['dark', '深色']])}
<div class="lbl"><span class="i" style="font-size:18px">animation</span>介面動畫</div>
${seg('motion', [['elegant', '優雅'], ['springy', '彈性'], ['lively', '活潑'], ['minimal', '極簡']])}
<div class="lbl"><span class="i" style="font-size:18px">swipe</span>換歌動畫</div>
${seg('coverFx', [['squeeze', '擠壓'], ['slide', '滑動'], ['cascade', '層疊'], ['depth', '深度'], ['flip', '翻轉'], ['fade', '淡化']])}
<div class="lbl"><span class="i" style="font-size:18px">blur_on</span>播放背景</div>
${seg('bg', [['flute', '條紋玻璃'], ['streak', '微光'], ['dust', '星塵'], ['flow', '流動'], ['blur', '模糊'], ['plain', '純色']])}
<div class="lbl"><span class="i" style="font-size:18px">animation</span>背景動態</div>
${seg('bgMo', [['weave', '交織'], ['drift', '漂移'], ['stream', '橫流'], ['orbit', '環繞'], ['beat', '律動']])}
<button class="mi" id="instBtn"><span class="i">download</span>安裝 Noah Music 到這台裝置</button>
<button class="mi" data-tg="wall"><span class="i">grid_view</span>封面兩側顯示歌手與專輯封面<span class="sw${S.wall ? ' on' : ''}" style="margin-left:auto"></span></button>
<div class="lbl"><span class="i" style="font-size:18px">swap_horiz</span>交叉淡入淡出 <span style="margin-left:auto;font-variant-numeric:tabular-nums" id="xfV">${S.xf ? S.xf + ' 秒' : '無縫'}</span></div>
<div style="padding:0 8px"><div class="sl" id="xfSl"><div class="tr"></div><div class="fi"></div><div class="th"></div><div class="tip"></div></div></div>
<button class="mi" data-tg="smartXf"><span class="i">album</span>同專輯連續曲目保持無縫<span class="sw${S.smartXf ? ' on' : ''}" style="margin-left:auto"></span></button>
<div class="lbl"><span class="i" style="font-size:18px">dock_to_left</span>功能列上的頁面</div>
${NAVS.map(([r, ic, n]) => `<div class="mi"><span class="i">${ic}</span><span style="flex:1">${n}</span><button class="ib" data-open="${r}" title="開啟"><span class="i">chevron_right</span></button><button class="sw${S.nav.includes(r) ? ' on' : ''}" data-nav="${r}" role="switch" aria-checked="${S.nav.includes(r)}" title="常駐"></button></div>`).join('')}
<div class="lbl"><span class="i" style="font-size:18px">folder</span>音樂資料夾</div>
${L.roots.map(r => { const n = L.tracks.filter(t => t.r === r.id).length; const live = r.kind === 'handle' || r.live; return `<div class="mi"><span class="i">${live ? 'folder' : 'link_off'}</span><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.name)}</span><span class="r">${n}</span>${r.kind === 'handle' ? `<button class="ib" data-rs="${r.id}" title="重新掃描"><span class="i">refresh</span></button>` : `<button class="ib" data-rl="${r.id}" title="重新連結"><span class="i">link</span></button>`}<button class="ib" data-rm="${r.id}" title="移除"><span class="i">delete</span></button></div>`; }).join('')}
<button class="mi" data-act="addDir"><span class="i">create_new_folder</span>加入資料夾</button>
<div class="lbl"><span class="i" style="font-size:18px">keyboard</span>快捷鍵</div>
<div style="font-size:12.5px;color:var(--on-surface-variant);padding:0 12px;line-height:2">空白鍵 播放／暫停 · ←→ 快轉 5 秒 · Shift+←→ 上／下一首 · ↑↓ 音量 · / 搜尋 · L 歌詞 · Q 佇列 · M 靜音</div>`;
      slider($('#xfSl'), { get: () => S.xf / 12, input: v => { S.xf = Math.round(v * 12); $('#xfV').textContent = S.xf ? S.xf + ' 秒' : '無縫'; Player.saveSet(); }, tip: v => Math.round(v * 12) ? Math.round(v * 12) + ' 秒' : '無縫' });
    };
    draw();
    b.addEventListener('click', async e => {
      const x = e.target.closest('[data-rs],[data-rl],[data-rm],[data-tg],[data-act],[data-set],[data-h],[data-nav],[data-open]'); if (!x) return;
      if (x.dataset.open) { clearSearch(); return go(x.dataset.open); }
      if (x.dataset.nav) { const r = x.dataset.nav, on = S.nav.includes(r); if (on && S.nav.length <= 1) return snack('至少保留一個頁面'); S.nav = NAVS.map(n => n[0]).filter(k => k === r ? !on : S.nav.includes(k)); Player.saveSet(); for (const d of $$('.dock')) d._refresh(); const st = main.scrollTop; draw(); main.scrollTop = st; return; }
      if (x.dataset.act === 'addDir') { return addFolder(); }
      if (x.dataset.set) { S[x.dataset.set] = x.dataset.v; Player.saveSet(); applyLook(); $('#pv')._kick(); const st = main.scrollTop; draw(); main.scrollTop = st; return; }
      if (x.dataset.h != null) { S.seedH = +x.dataset.h; S.seedC = +x.dataset.c; S.colorMode = 'fixed'; Player.saveSet(); applyTheme(); const st = main.scrollTop; draw(); main.scrollTop = st; return; }
      if (x.dataset.tg) { S[x.dataset.tg] = !S[x.dataset.tg]; Player.saveSet(); if (x.dataset.tg === 'wall') applyLook(); const st = main.scrollTop; draw(); main.scrollTop = st; return; }
      if (x.dataset.rs) { const r = L.roots.find(r => r.id === x.dataset.rs); await runScan(p => Lib.rescan(r, p)); return; }
      if (x.dataset.rl) { return addFolder(); }
      if (x.dataset.rm) { await Lib.removeRoot(x.dataset.rm); render(); }
    });
  }

  /* ---------- 滑桿 ---------- */
  function slider(el, { get, input, commit, tip }) {
    const tp = el.querySelector('.tip');
    const upd = () => { if (!el.classList.contains('drag')) el.style.setProperty('--v', clamp(get(), 0, 1)); };
    el._upd = upd; upd();
    el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      el.setPointerCapture(e.pointerId); el.classList.add('drag');
      const at = ev => { const r = el.getBoundingClientRect(); const v = clamp((ev.clientX - r.left) / r.width, 0, 1); el.style.setProperty('--v', v); if (tp && tip) tp.textContent = tip(v); input?.(v); return v; };
      let v = at(e);
      el.onpointermove = ev => { v = at(ev); };
      el.onpointerup = el.onpointercancel = () => { el.onpointermove = el.onpointerup = null; el.classList.remove('drag'); commit?.(v); upd(); };
    });
    el.tabIndex = 0;
    el.addEventListener('keydown', e => { const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.02 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.02 : 0; if (!d) return; e.preventDefault(); e.stopPropagation(); const v = clamp(get() + d, 0, 1); input?.(v); commit?.(v); el.style.setProperty('--v', v); });
    return el;
  }

  /* ---------- 播放器 UI ---------- */
  const now = $('#now');
  let lyr = null, fullUrl = '';
  function openNow() { clearTimeout(now._up); now._up = setTimeout(() => now.classList.contains('open') && document.body.classList.add('nowup'), 650); now.classList.add('open'); now.setAttribute('aria-hidden', 'false'); loop(); setTimeout(() => drawWall(true), 420); setTimeout(() => { layoutLyr(true); drawNQ(); if (side.dataset.tab === 'queue') nq.scrollTop = Math.max(0, Player.st.qi * 64 - 96); }, 50); }
  function closeNow() { clearTimeout(now._up); document.body.classList.remove('nowup'); if (listsDirty) refreshLists(); now.classList.remove('open'); now.setAttribute('aria-hidden', 'true'); }
  $('#barWho').onclick = openNow; $('#nClose').onclick = closeNow;
  { // 迷你播放器：點一下展開、左右滑動切歌
    const m = $('#mini'); let x0 = null, dx = 0;
    const parts = () => [m.querySelector('.tx'), m.querySelector('.art')];
    m.addEventListener('pointerdown', e => { if (e.button > 0 || e.target.closest('button')) return; x0 = e.clientX; dx = 0; m.setPointerCapture(e.pointerId); });
    m.addEventListener('pointermove', e => { if (x0 == null) return; dx = e.clientX - x0; for (const p of parts()) { p.style.transition = 'none'; p.style.transform = `translateX(${dx * 0.6}px)`; p.style.opacity = 1 - Math.min(0.7, Math.abs(dx) / 200); } });
    const end = () => { if (x0 == null) return; x0 = null; for (const p of parts()) { p.style.transition = 'transform .5s var(--spring),opacity .2s'; p.style.transform = ''; p.style.opacity = ''; }
      if (Math.abs(dx) < 8) return openNow(); if (dx < -56) Player.next(); else if (dx > 56) goPrev(); };
    m.addEventListener('pointerup', end); m.addEventListener('pointercancel', () => { dx = 100000 * 0; x0 = null; for (const p of parts()) { p.style.transform = ''; p.style.opacity = ''; } });
  }
  const goPrev = () => { const st = Player.st; if (st.qi > 0) Player.playAt(st.qi - 1); else Player.prev(); };
  /* 右側分頁：歌詞／待播清單（手機上會蓋過封面） */
  const side = $('#nSide'), nq = $('#nq'), nqList = $('#nqList'), nqAC = new AbortController(); let userTab = null;
  nqList._opts = { queue: true };
  const drawNQ = () => { vlist(nqList, Player.st.queue, (id, i, top) => songRow(id, i, top, { grip: true, rm: true, qi: Player.st.qi, cls: i < Player.st.qi ? ' past' : '' }), { scroller: nq, signal: nqAC.signal }); };
  const setTab = (t, by) => { if (by) userTab = t; side.dataset.tab = t; if (t === 'queue') { drawNQ(); nq.scrollTo({ top: Math.max(0, Player.st.qi * 64 - 96), behavior: by ? 'smooth' : 'auto' }); } else layoutLyr(true);
    syncPane(); };
  const syncPane = () => { const t = side.dataset.tab, vis = innerWidth < 900 ? now.classList.contains('lyrmode') : !now.classList.contains('noside'); $('#lyrBtn').classList.toggle('on', vis && t === 'lyr'); $('#nQueue').classList.toggle('on', vis && t === 'queue'); };
  /* 桌面版：再按一次同一顆就把右側收起來，播放器滑到中間 */
  const setSide = show => { if (now.classList.contains('noside') === !show) return; const lf = side.previousElementSibling, x0 = lf.getBoundingClientRect().left; now.classList.toggle('noside', !show); Player.set.noside = !show; Player.saveSet(); const dx = x0 - lf.getBoundingClientRect().left; if (innerWidth < 900 && dx) lf.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 560, easing: SPR }); setTimeout(() => { drawWall(true); layoutLyr(true); }, 30); };
  const paneBtn = t => { if (innerWidth < 900) { const same = now.classList.contains('lyrmode') && side.dataset.tab === t; now.classList.toggle('lyrmode', !same); } else { const same = !now.classList.contains('noside') && side.dataset.tab === t; setSide(!same); if (same) return syncPane(); } setTab(t, true); };
  $('#nSideX').onclick = () => { setSide(false); syncPane(); };
  side.querySelector('.stabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab, true); });
  $('#nqClear').onclick = () => Player.clearQueue();
  $('#lyrEdit').onclick = () => editLyrics();
  nqList.addEventListener('click', e => { const row = e.target.closest('.row'); if (!row) return; if (e.target.closest('[data-rm]')) return Player.removeAt(+row.dataset.i); if (e.target.closest('[data-grip]')) return; Player.playAt(+row.dataset.i); });
  nqList.addEventListener('pointerdown', e => { const g = e.target.closest('[data-grip]'); if (!g) return; dragSort(e, g.closest('.row'), nqList, (f, t) => Player.move(f, t), nq); });
  nqList.addEventListener('contextmenu', e => { const row = e.target.closest('.row'); if (!row) return; e.preventDefault(); menuFor([row.dataset.id], { x: e.clientX, y: e.clientY }); });
  $('#bLyr').onclick = () => { openNow(); now.classList.add('lyrmode'); now.classList.remove('noside'); setTab('lyr', true); };
  $('#lyrBtn').onclick = () => paneBtn('lyr');
  for (const id of ['bPlay', 'mPlay', 'nPlay']) $('#' + id).onclick = () => Player.toggle();
  let SPR = 'cubic-bezier(.05,.7,.1,1)';
  const readSPR = () => { try { const v = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim(); document.createElement('i').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1, easing: v }); SPR = v; } catch { SPR = 'cubic-bezier(.05,.7,.1,1)'; } };
  const skipAnim = (btn, dir) => btn.querySelector('.i').animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${dir * 22}px) scaleX(1.3)`, opacity: 0, offset: 0.28 }, { transform: `translateX(${-dir * 22}px) scaleX(1.3)`, opacity: 0, offset: 0.29 }, { transform: 'none', opacity: 1 }], { duration: 520, easing: 'cubic-bezier(.2,0,0,1)' });
  for (const id of ['bNext', 'mNext', 'nNext']) $('#' + id).onclick = e => { skipAnim(e.currentTarget, 1); Player.next(); };
  for (const id of ['bPrev', 'nPrev']) $('#' + id).onclick = e => { skipAnim(e.currentTarget, -1); Player.prev(); };
  for (const id of ['bShuf', 'nShuf']) $('#' + id).onclick = e => { e.currentTarget.querySelector('.i').animate([{ transform: 'scaleX(-1) rotate(30deg) scale(.6)' }, { transform: 'none' }], { duration: 560, easing: SPR }); Player.toggleShuffle(); };
  for (const id of ['bRep', 'nRep']) $('#' + id).onclick = () => Player.cycleRepeat();
  $('#bQueue').onclick = () => { if (innerWidth < 900) return sheetQueue(); openNow(); now.classList.remove('noside'); setTab('queue', true); }; $('#nQueue').onclick = () => paneBtn('queue');
  for (const id of ['bEq', 'nEq']) $('#' + id).onclick = sheetEq;
  for (const id of ['bSleep', 'nSleep']) $('#' + id).onclick = sheetSleep;
  $('#setBtn').onclick = $('#setBtn2').onclick = () => { clearSearch(); go('settings'); };
  $('#heart').onclick = () => { const t = Player.track(); if (!t) return; Lists.toggleFav(t.id); updateHeart(); };
  $('#nMore').onclick = e => { const t = Player.track(); if (t) menuFor([t.id], e.currentTarget); };
  $('#nT2').onclick = () => { const t = Player.track(); if (t) { closeNow(); go(artistOf(t.artist)); } };
  const toggleMute = () => { Player.set.muted = !Player.set.muted; Player.applyVol(); Player.saveSet(); syncVol(); };
  $('#bMute').onclick = toggleMute;
  $('#nVolBtn').onclick = toggleMute;
  function updateHeart() { const t = Player.track(); $('#heart').classList.toggle('on', !!t && Lists.isFav(t.id)); }
  function syncVol() { const S = Player.set; const ic = S.muted || S.vol === 0 ? 'volume_off' : S.vol < 0.5 ? 'volume_down' : 'volume_up'; for (const b of $$('#bMute .i,#nVolBtn .i')) b.textContent = ic; $('#bVol')._upd?.(); $('#nVol')._upd?.(); }
  slider($('#bVol'), { get: () => Player.set.muted ? 0 : Player.set.vol, input: v => { Player.set.vol = v; Player.set.muted = false; Player.applyVol(); syncVol(); }, commit: () => Player.saveSet(), tip: v => Math.round(v * 100) });
  slider($('#nVol'), { get: () => Player.set.muted ? 0 : Player.set.vol, input: v => { Player.set.vol = v; Player.set.muted = false; Player.applyVol(); syncVol(); }, commit: () => Player.saveSet(), tip: v => Math.round(v * 100) });
  let seeking = null;
  slider($('#bSeek'), { get: () => Player.duration() ? Player.time() / Player.duration() : 0, input: v => { seeking = v; }, commit: v => { seeking = null; Player.seek(v * Player.duration()); }, tip: v => fmt(v * Player.duration()) });

  // 波浪進度條
  const wave = $('#nSeek'); let amp = 0, phase = 0, wSeek = null;
  wave.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    wave.setPointerCapture(e.pointerId);
    const at = ev => { const r = wave.getBoundingClientRect(); wSeek = clamp((ev.clientX - r.left) / r.width, 0, 1); };
    at(e); wave.onpointermove = at; wave.onpointerup = () => { wave.onpointermove = wave.onpointerup = wave.onpointercancel = null; Player.seek(wSeek * Player.duration()); wSeek = null; };
    wave.onpointercancel = () => { wave.onpointermove = wave.onpointerup = wave.onpointercancel = null; wSeek = null; }; // 觸控被系統取消時要放開，不然進度會卡在手指的位置
  });
  let wW = 0, wX = -1, wCur = '', wPx = '', wLvl = 0, wT0 = 0, wPh1 = 0, wPh2 = 0;
  new ResizeObserver(() => { wW = wave.clientWidth; wX = -1; }).observe(wave);
  const wPath = $('#wDone');
  /* 進度條：一條活的線。兩組波長、速度不同的波疊在一起（所以不會像同一段波被往前送），
     振幅跟著音量起伏，頭尾收斂到中線，線尾剛好接在滑塊上；相位用實際時間算，掉格也不會頓。 */
  function drawWave(dt) {
    const W = wW; if (!W) return;
    const p = wSeek ?? (Player.duration() ? Player.time() / Player.duration() : 0), tx = p * W;
    if (wX < 0 || wSeek != null || Math.abs(tx - wX) > 24) wX = tx; else wX += (tx - wX) * Math.min(1, dt * 10);
    const nowT = performance.now() / 1000, rdt = wT0 ? Math.min(0.25, nowT - wT0) : 0; wT0 = nowT;
    amp += ((Player.st.playing && wSeek == null ? 1 : 0) - amp) * Math.min(1, rdt * 5);
    wLvl += (beat - wLvl) * Math.min(1, rdt * (beat > wLvl ? 9 : 2.5));
    wPh1 += rdt * (3.2 + wLvl * 2.5) * amp; wPh2 += rdt * (1.9 + wLvl * 1.2) * amp;
    const x = wX, A = (2.1 + wLvl * 3.4) * amp, mid = 14;
    let d = 'M0,' + mid;
    if (A > 0.02 && x > 6) {
      for (let i = 3; i < x; i += 3) {
        const env = Math.min(1, i / 22) * Math.min(1, (x - i) / 26);
        const y = mid + A * env * (0.62 * Math.sin(i / 8.5 - wPh1) + 0.38 * Math.sin(i / 14.5 + 1.3 - wPh2) + 0.18 * Math.sin(i / 31 - wPh1 * 0.5));
        d += 'L' + i + ',' + y.toFixed(2);
      }
    }
    d += 'L' + x.toFixed(2) + ',' + mid;
    wPath.setAttribute('d', d);
    const px = x.toFixed(1) + 'px'; if (px !== wPx) wave.style.setProperty('--x', wPx = px);
    const cur = fmt(p * Player.duration()); if (cur !== wCur) $('#nCur').textContent = wCur = cur;
  }

  // 每格更新
  /* ---------- 流動背景：封面取 5 個顏色，變成慢慢游動、跟著低頻脹縮的色塊（畫在小畫布上再放大，自然就是柔的） ---------- */
  const FXM = /^(flow|flute|streak|dust)$/;
  const Fx = (() => {
    const cv = $('#nFx'), g = cv.getContext('2d'); let cols = [], want = [], tt = 0, base = '#111', mode = '', bf = null, bg2 = null, shade = null, bands = 0, bx = [0], rf = [];
    const hsl = (h, s, l) => { const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [f(0), f(8), f(4)]; };
    let hues = null, palN = 0;
    const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
    const fallbackH = () => { const h = Theme.seed.h; return [h, h + 14, h + 34, h - 16, h + 46]; };
    const pal = () => { const dk = isDark(), L = dk ? [.74, .3, .56, .16, .44] : [.97, .72, .88, .62, .8], S = dk ? .5 : .62; want = (hues || fallbackH()).map((h, i) => hsl(((h % 360) + 360) % 360, S, L[i])); };
    const fallback = () => { const h = Theme.seed.h; return [0, 40, -35, 80, -70].map((d, i) => hsl((h + d + 360) % 360, .55, [.55, .48, .6, .45, .52][i])); };
    async function setArt(url) {
      let out = null;
      try {
        if (url) {
          const im = new Image(); im.src = url; await im.decode();
          const c = new OffscreenCanvas(24, 24), x = c.getContext('2d'); x.drawImage(im, 0, 0, 24, 24); const px = x.getImageData(0, 0, 24, 24).data;
          const bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
          for (let i = 0; i < px.length; i += 4) { const r = px[i], gg = px[i + 1], b = px[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), d = mx - mn; if (d < 24 || mx < 40) continue;
            let h = mx === r ? ((gg - b) / d + 6) % 6 : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4; const w = d * d, bn = bins[Math.floor(h * 2) % 12]; bn[0] += r * w; bn[1] += gg * w; bn[2] += b * w; bn[3] += w; }
          const top = bins.filter(b => b[3] > 0).sort((a, b) => b[3] - a[3]);
          if (top.length) { const hue = b => { const r = b[0] / b[3], gg = b[1] / b[3], bl = b[2] / b[3], mx = Math.max(r, gg, bl), d = mx - Math.min(r, gg, bl) || 1; return 60 * (mx === r ? ((gg - bl) / d + 6) % 6 : mx === gg ? (bl - r) / d + 2 : (r - gg) / d + 4); };
            const h0 = hue(top[0]), h1 = top[1] && top[1][3] > top[0][3] * .35 ? hue(top[1]) : h0 + 34; out = [h0, h0 + 14, h1, h0 - 16, h1 + 12]; }
        }
      } catch {}
      hues = out || fallbackH(); pal(); if (!cols.length) cols = want.map(c => c.slice());
    }
    const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
    /* 色塊是真的在模擬的東西：每顆有位置跟方向，等速前進，靠近邊界就轉向。沒有時間軸，所以不會循環、不會跳回起點。 */
    const P = Array.from({ length: 5 }, (_, i) => { const a = i * 2.399; return { x: .5 + .35 * Math.cos(a), y: .5 + .3 * Math.sin(a), a, vx: Math.cos(a * 1.7 + .6), vy: Math.sin(a * 1.7 + .6), r: .56 }; });
    function step(dt, beat, playing) {
      const mo = Player.set.bgMo || 'drift', k = playing ? 1 : .2, e = Math.min(1, dt * 1.5);
      P.forEach((p, i) => {
        if (mo === 'orbit') { p.a += dt * k * (.16 + i * .035) * (i % 2 ? -1 : 1); p.x += (.5 + (.3 + .05 * i) * Math.cos(p.a) - p.x) * e; p.y += (.5 + (.34 - .03 * i) * Math.sin(p.a) - p.y) * e; }
        else if (mo === 'stream') { p.x += dt * k * (.05 + i * .012); if (p.x > 1.8) p.x = -.8; p.y += (.5 + (i - 2) * .2 - p.y) * e; }
        else {
          const sp = k * .05 * (mo === 'beat' ? 1 + beat * 5 : 1);
          if (p.x < .05) p.vx += dt * 1.6; else if (p.x > .95) p.vx -= dt * 1.6; if (p.y < .05) p.vy += dt * 1.6; else if (p.y > .95) p.vy -= dt * 1.6;
          const n = Math.hypot(p.vx, p.vy) || 1; p.vx /= n; p.vy /= n; p.x += p.vx * sp * dt; p.y += p.vy * sp * dt;
        }
        p.r += ((mo === 'beat' ? .5 * (1 + beat * (i % 2 ? .9 : .5)) : .56) - p.r) * Math.min(1, dt * 8);
      });
    }
    function blobs(c, W, H, k = 1.15, bgc = base) {
      c.fillStyle = bgc; c.fillRect(0, 0, W, H); const m = Math.min(W, H);
      for (let i = 0; i < 5; i++) {
        const p = P[i], x = W * p.x, y = H * p.y, r = m * p.r * k, cc = cols[i], gr = c.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, rgba(cc, 1)); gr.addColorStop(.5, rgba(cc, .55)); gr.addColorStop(1, rgba(cc, 0));
        c.fillStyle = gr; c.fillRect(0, 0, W, H);
      }
    }
    let wImg = null, ph1 = 0, ph2 = 1.7, baseRGB = [16, 16, 18];
    function weave(c, W, H, dt, playing) {
      if (!wImg || wImg.width !== W || wImg.height !== H) wImg = c.createImageData(W, H);
      const k = playing ? 1 : .2; ph1 += dt * k * .055; ph2 -= dt * k * .038;
      const d = wImg.data, P = Math.min(W, H) * .8, ca = Math.cos(.96) / P, sa = Math.sin(.96) / P, dk = isDark();
      const D = dk ? [5, 5, 7] : baseRGB, Lc = dk ? cols[0] : cols[3], Ac = dk ? cols[2] : cols[1], T = 6.2832;
      for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) {
        const p = x * ca + y * sa, q = x * ca - y * sa, wp = .24 * Math.sin(T * (q * .37 + ph1 * .6)) + .16 * Math.sin(T * (p * .23 + q * .11 - ph2 * .8) + 1.3);
        let a = .5 + .5 * Math.sin(T * (p + wp + ph1)), b = .5 + .5 * Math.sin(T * (q * .84 - wp * .7 + .1 * Math.sin(T * p * .31 + 2) + ph2));
        a *= .5 + .5 * Math.sin(T * (p * .19 - q * .27 + ph1 * .35) + .6); b *= .55 + .45 * Math.sin(T * (p * .29 + q * .17 + ph2 * .3) + 2.2);
        a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
        for (let q = 0; q < 3; q++) d[o + q] = (D[q] + (Lc[q] - D[q]) * a) * (1 - b) + (Ac[q] + (D[q] - Ac[q]) * a) * b;
        d[o + 3] = 255;
      }
      c.putImageData(wImg, 0, 0);
    }
    /* 星塵：一粒一粒真的在飄的粉塵。每粒有自己的深度（近的大、亮、快），等速前進，飄出畫面才從另一側進來；各自慢慢明滅。 */
    const DUST = Array.from({ length: 460 }, () => ({ x: Math.random() * 1.1 - .05, y: Math.random() * 1.1 - .05, z: .25 + Math.random() ** 2 * .75, a: Math.random() * 6.28, tw: Math.random() * 6.28, ts: .3 + Math.random() * 1.1, c: Math.random() * 5 | 0 }));
    let dImg = null;
    function dust(W, H, dt, beat, playing) {
      const dk = isDark(), w = bf.width, h = bf.height, asp = W / H, k = playing ? 1 : .3;
      // 一道從左上斜斜打下來的光（外加一道細的），光軸很慢地擺動
      const sx = asp * .26, sy = -.28, th = 1.22 + .06 * Math.sin(tt * .045), th2 = th + .44 + .03 * Math.sin(tt * .07 + 2);
      const light = (X, Y) => { const dx = X - sx, dy = Y - sy, a = Math.atan2(dy, dx), f = .3 + .7 * Math.exp(-Math.hypot(dx, dy) * .6), d1 = (a - th) / .21, d2 = (a - th2) / .075; return f * (Math.exp(-d1 * d1) + .45 * Math.exp(-d2 * d2)); };
      if (!dImg || dImg.width !== w || dImg.height !== h) dImg = bg2.createImageData(w, h);
      const d = dImg.data, D = dk ? [4, 4, 6] : baseRGB, Lc = dk ? cols[0] : cols[3], s = dk ? .62 : .3;
      for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { const I = Math.min(1, light(x / w * asp, y / h)) * s; d[o] = D[0] + (Lc[0] - D[0]) * I; d[o + 1] = D[1] + (Lc[1] - D[1]) * I; d[o + 2] = D[2] + (Lc[2] - D[2]) * I; d[o + 3] = 255; }
      bg2.putImageData(dImg, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.drawImage(bf, 0, 0, W, H);
      // 粉塵：每粒自己隨機轉向慢慢飄，走進光裡才亮起來
      const sp = k * .011 * dt * (Player.set.bgMo === 'beat' ? 1 + beat * 4 : 1), u0 = Math.max(1, W / 1300);
      g.globalCompositeOperation = dk ? 'lighter' : 'source-over';
      for (const p of DUST) {
        p.a += (Math.random() - .5) * dt * 1.6; p.x += Math.cos(p.a) * sp * p.z / asp; p.y += (Math.sin(p.a) * p.z + .25) * sp; p.tw += dt * p.ts;
        if (p.x > 1.05) p.x = -.05; else if (p.x < -.05) p.x = 1.05; if (p.y < -.05) p.y = 1.05; else if (p.y > 1.05) p.y = -.05;
        const I = light(p.x * asp, p.y), al = Math.min(1, p.z * (.4 + .6 * (.5 + .5 * Math.sin(p.tw))) * (.07 + 1.25 * I)); if (al < .02) continue;
        const cc = cols[p.c]; g.globalAlpha = dk ? al : al * .7;
        g.fillStyle = dk ? `rgb(${(cc[0] + 510) / 3 | 0},${(cc[1] + 510) / 3 | 0},${(cc[2] + 510) / 3 | 0})` : `rgb(${cc[0] * .5 | 0},${cc[1] * .5 | 0},${cc[2] * .5 | 0})`;
        g.beginPath(); g.arc(p.x * W, p.y * H, (.35 + p.z * 1.2) * u0, 0, 6.2832); g.fill();
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    function streaks(c, W, H, beat) { // 微光：斜向的模糊光帶，沿著自己的方向慢慢滑過
      c.fillStyle = base; c.fillRect(0, 0, W, H); const m = Math.max(W, H);
      for (let i = 0; i < 7; i++) {
        const ang = -.66 + .03 * Math.sin(i * 2.1), s = ((tt * (.028 + (i % 5) * .006) + i * .229) % 1.6) - .3;
        const off = (i - 3) * .2, cx = W * (.5 + off) + Math.cos(ang) * (s - .5) * m * 2.5, cy = H * .5 + Math.sin(ang) * (s - .5) * m * 2.5;
        const r = m * (.6 + .1 * Math.sin(i * 1.9)), th = .12 + .05 * Math.sin(i * 1.7) + ((Player.set.bgMo === 'beat') ? beat * .08 : 0);
        c.save(); c.translate(cx, cy); c.rotate(ang); c.scale(1, th);
        const cc = cols[i % 5], gr = c.createRadialGradient(0, 0, 0, 0, 0, r);
        gr.addColorStop(0, rgba(cc, .95)); gr.addColorStop(.5, rgba(cc, .5)); gr.addColorStop(1, rgba(cc, 0));
        c.fillStyle = gr; c.fillRect(-r, -r, r * 2, r * 2); c.restore();
      }
    }
    function draw(dt, beat, playing) {
      if (mode !== Player.set.bg) size();
      if (!want.length || ++palN > 90) { palN = 0; pal(); if (!cols.length) cols = want.map(c => c.slice()); }
      const W = cv.width, H = cv.height;
      tt += dt * (playing ? 1 : .25) * 1.6;
      for (let i = 0; i < 5; i++) for (let k = 0; k < 3; k++) cols[i][k] += (want[i][k] - cols[i][k]) * Math.min(1, dt * 1.6);
      step(dt, beat, playing);
      if (mode === 'streak') return weave(g, W, H, dt, playing);
      if (mode === 'dust') return dust(W, H, dt, beat, playing);
      if (mode !== 'flute') return blobs(g, W, H, beat);
      // 條紋玻璃：先畫流動色塊，再一條一條各自取一段較寬的畫面壓進去（像直紋玻璃的折射）
      const w = bf.width, h = bf.height; if ((Player.set.bgMo || 'weave') === 'weave') weave(bg2, w, h, dt, playing); else blobs(bg2, w, h, .92, isDark() ? '#050506' : base);
      for (let b = 0; b < bands; b++) { const x0 = bx[b], bw = bx[b + 1] - x0, sw = Math.min(w, w / bands * rf[b]), sx = Math.max(0, Math.min(w - sw, (x0 + bw / 2) / W * w - sw / 2)); g.drawImage(bf, sx, 0, sw, h, x0, 0, bw + .5, H); }
      g.drawImage(shade, 0, 0, W, 1, 0, 0, W, H);
    }
    /* 底色另外讀，不重建畫布；畫布只有換款式或視窗尺寸變了才重建（換歌不會），條紋的隨機量用固定種子，重建也長一樣 */
    const readBase = () => { base = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim() || '#111';
      try { const o1 = new OffscreenCanvas(1, 1), x1 = o1.getContext('2d'); x1.fillStyle = base; x1.fillRect(0, 0, 1, 1); baseRGB = [...x1.getImageData(0, 0, 1, 1).data].slice(0, 3); } catch {} };
    const prng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    let sizeKey = '';
    const size = () => {
      const key = [Player.set.bg, innerWidth, innerHeight, devicePixelRatio].join(); readBase(); if (key === sizeKey) return; sizeKey = key;
      mode = Player.set.bg; const r = innerWidth / Math.max(1, innerHeight), w = r > 1 ? 96 : Math.round(96 * r) || 48, h = r > 1 ? Math.round(96 / r) || 48 : 96; const rnd = prng(20261206);
      if (mode === 'dust') { const s = Math.min(2, devicePixelRatio || 1) * Math.min(1, 1920 / Math.max(innerWidth, innerHeight)); cv.width = Math.round(innerWidth * s); cv.height = Math.round(innerHeight * s); bf = new OffscreenCanvas(w, h); bg2 = bf.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; return; }
      if (mode !== 'flute') { cv.width = w; cv.height = h; return; }
      bands = Math.max(16, Math.min(120, Math.round(innerWidth / 18))); const pw = Math.max(10, Math.round(Math.min(1920, innerWidth * Math.min(2, devicePixelRatio || 1)) / bands)); g.imageSmoothingQuality = 'high';
      cv.width = bands * pw; cv.height = h * 2; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; bf = new OffscreenCanvas(w, h); bg2 = bf.getContext('2d');
      shade = new OffscreenCanvas(cv.width, 1); const sc = shade.getContext('2d');
      { const ws = Array.from({ length: bands }, () => 1), tot = ws.reduce((s, v) => s + v, 0); bx = [0]; let acc = 0; for (const v of ws) { acc += v; bx.push(Math.round(acc / tot * cv.width)); } rf = ws.map(() => 3.5 + rnd() * 6.5); }
      for (let b = 0; b < bands; b++) { const X0 = bx[b], X1 = bx[b + 1], k = .6 + rnd() * .7; const gr = sc.createLinearGradient(X0, 0, X1, 0); gr.addColorStop(0, `rgba(255,255,255,${(.2 * k).toFixed(3)})`); gr.addColorStop(.12, `rgba(255,255,255,${(.1 * k).toFixed(3)})`); gr.addColorStop(.5, 'rgba(255,255,255,0)'); gr.addColorStop(.55, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${(.3 * k).toFixed(3)})`); sc.fillStyle = gr; sc.fillRect(X0, 0, X1 - X0, 1); }
    };
    size(); addEventListener('resize', debounce(size, 200));
    return { setArt, draw, size, readBase, cv };
  })();
  let raf = 0, lastT = 0, fbuf = null, beat = 0, fxSkip = 0; let vS = 0;
  function loop() { if (!raf) raf = requestAnimationFrame(frame); }
  function frame(ts) {
    raf = 0; const dt = lastT ? Math.min(0.05, (ts - lastT) / 1000) : 0.016; lastT = ts;
    const dur = Player.duration(), t = Player.time(), v = dur ? t / dur : 0;
    const bs = $('#bSeek'); if (!bs.classList.contains('drag')) { vS = Math.abs(v - vS) > 0.02 ? v : vS + (v - vS) * Math.min(1, dt * 10); bs.style.setProperty('--v', vS.toFixed(5)); }
    $('#bCur').textContent = fmt(seeking != null ? seeking * dur : t);
    $('#miniLine').style.width = v * 100 + '%';
    const open = now.classList.contains('open');
    if (open) { drawWave(dt); tickLyr(t);
      const an = Player.analyser; if (an && FXM.test(Player.set.bg)) { fbuf ||= new Uint8Array(an.frequencyBinCount); an.getByteFrequencyData(fbuf); let s = 0; for (let i = 1; i < 7; i++) s += fbuf[i]; const tgt = Player.st.playing ? Math.max(0, s / 6 / 255 - 0.45) * 1.8 : 0; beat += (tgt - beat) * (tgt > beat ? 0.5 : 0.08); now.style.setProperty('--beat', beat.toFixed(3)); }
      if (FXM.test(Player.set.bg)) Fx.draw(dt, beat, Player.st.playing); }
    if (Player.st.playing || (open && (amp > 0.01 || FXM.test(Player.set.bg)))) loop(); else lastT = 0;
  }

  /* ---------- 歌詞顯示 ---------- */
  const lyrBox = $('#lyr'), lyrIn = $('#lyrIn'); let lyrIdx = -2, manualUntil = 0, manualOff = 0;
  function renderLyr(data) {
    lyr = data; lyrIdx = -2; manualOff = 0; lyrIn.style.transform = '';
    lyrBox.querySelector('.none')?.remove();
    if (data?.synced) {
      lyrIn.innerHTML = data.synced.map((l, i) => l.gap ? `<div class="ln gap" data-i="${i}"><i></i><i></i><i></i></div>` :
        `<div class="ln" data-i="${i}">${l.words ? l.words.map(w => `<span class="w">${esc(w.s)}</span>`).join('') : esc(l.s)}${l.tr ? `<span class="tr">${esc(l.tr)}</span>` : ''}</div>`).join('');
    } else if (data?.plain) lyrIn.innerHTML = `<div class="plain">${esc(data.plain)}</div>`;
    else { lyrIn.innerHTML = ''; lyrBox.insertAdjacentHTML('beforeend', `<div class="none">沒有歌詞</div>`); }
    now.classList.toggle('nolyr', !(data?.synced || data?.plain));
    if (data && !userTab) setTab(data.synced || data.plain ? 'lyr' : 'queue');
    $$('#bLyr').forEach(b => b.classList.toggle('dim', !(data?.synced || data?.plain)));
    layoutLyr(true);
  }
  function findLine(t) { const a = lyr.synced; let lo = 0, hi = a.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m].t <= t + 0.15) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
  function layoutLyr(force) {
    if (!lyr?.synced) return; const i = Math.max(0, lyrIdx);
    const lines = lyrIn.children; const el = lines[i]; if (!el) return;
    const anchor = lyrBox.clientHeight * 0.32;
    const y = anchor - el.offsetTop - el.offsetHeight / 2 + manualOff;
    const manual = Date.now() < manualUntil;
    for (let k = 0; k < lines.length; k++) {
      const L = lines[k], dist = k - i;
      L.style.setProperty('--y', y + 'px');
      L.style.setProperty('--d', force || manual ? '0ms' : (dist < -1 ? 0 : Math.min(dist + 1, 8) * 40) + 'ms');
      L.style.setProperty('--b', manual ? '0px' : Math.min(Math.abs(dist) * 0.9, 4) + 'px');
      L.classList.toggle('on', k === lyrIdx); L.classList.toggle('past', k < lyrIdx);
    }
  }
  /* 逐字歌詞：換行（含往回拖）時把其他行的字填滿或清空，不然往回跳的時候後面的行還是亮的 */
  function resetWords(i) {
    lyr.synced.forEach((L, k) => { if (!L.words || k === i) return; const el = lyrIn.children[k]; if (!el) return; const v = k < i ? 1 : 0; for (const w of el.querySelectorAll('.w')) w.style.setProperty('--p', v); });
  }
  function tickLyr(t) {
    if (!lyr?.synced) return;
    const i = findLine(t);
    if (i !== lyrIdx) { lyrIdx = i; if (Date.now() >= manualUntil) manualOff = 0; layoutLyr(false); resetWords(i); }
    const L = lyr.synced[i]; const el = lyrIn.children[i];
    if (L?.words && el) { const ws = el.querySelectorAll('.w'); L.words.forEach((w, k) => ws[k]?.style.setProperty('--p', clamp((t - w.t) / Math.max(0.05, w.e - w.t), 0, 1))); }
  }
  lyrBox.addEventListener('wheel', e => { if (!lyr?.synced) return; e.preventDefault(); manualOff -= e.deltaY; manualUntil = Date.now() + 3000; layoutLyr(true); clearTimeout(lyrBox._t); lyrBox._t = setTimeout(() => { manualOff = 0; manualUntil = 0; layoutLyr(false); }, 3000); }, { passive: false });
  { let y0 = null; lyrBox.addEventListener('touchstart', e => { y0 = e.touches[0].clientY; }, { passive: true }); lyrBox.addEventListener('touchmove', e => { if (y0 == null || !lyr?.synced) return; const y = e.touches[0].clientY; manualOff += y - y0; y0 = y; manualUntil = Date.now() + 3000; layoutLyr(true); clearTimeout(lyrBox._t); lyrBox._t = setTimeout(() => { manualOff = 0; manualUntil = 0; layoutLyr(false); }, 3000); }, { passive: true }); }
  lyrIn.addEventListener('click', e => { const l = e.target.closest('.ln'); if (!l || !lyr?.synced) return; manualOff = 0; manualUntil = 0; Player.seek(lyr.synced[+l.dataset.i].t + 0.01); if (!Player.st.playing) Player.toggle(); });
  new ResizeObserver(() => layoutLyr(true)).observe(lyrBox);

  function coverStyle(c, x, W, fx) { const r = coverCalc(x, W, fx); c.style.transform = r.tf; c.style.opacity = r.op; c.style.zIndex = r.z; c.style.clipPath = r.clip || ''; }
  function coverCalc(x, W, fx) {
    const d = Math.min(1, Math.abs(x)); let tf, op, z = d < 0.5 ? 2 : 1;
    if (fx === 'squeeze') { // 擠壓滑動：兩張封面並排，一張被擠窄、另一張撐開，中間留一道縫；圖片在各自的框裡置中
      const Wp = W - 36, w = Math.max(0, Wp - d * (Wp + 10)), ins = (Wp - w) / 2;
      return { tf: `translateX(${(Math.sign(x) * ins).toFixed(1)}px)`, op: w > 0.5 ? '1' : '0', z, clip: `inset(0px ${ins.toFixed(1)}px round 14px)` };
    }
    if (fx === 'cascade') { tf = `translateX(${(x * W).toFixed(1)}px) scale(${(1 - 0.2 * d).toFixed(3)}) rotate(${(x * 6 * d).toFixed(2)}deg)`; op = 1 - d * d; }
    else if (fx === 'depth') { if (x <= 0) { tf = `translateX(${(x * W * 0.12).toFixed(1)}px) scale(${(1 - 0.22 * d).toFixed(3)})`; op = 1 - d; z = 1; } else { tf = `translateX(${(x * W).toFixed(1)}px)`; op = 1 - d ** 6; z = 3; } }
    else if (fx === 'flip') { tf = `perspective(1400px) rotateY(${(x * 180).toFixed(1)}deg) scale(${(1 - 0.12 * Math.sin(d * Math.PI)).toFixed(3)})`; op = d >= 1 ? 0 : 1; }
    else if (fx === 'fade') { tf = `scale(${(1 + 0.1 * x).toFixed(3)})`; op = 1 - d; }
    else { tf = `translateX(${(x * W).toFixed(1)}px)`; op = d < 0.6 ? 1 : 1 - ((d - 0.6) / 0.4) ** 2; }
    return { tf, op: Math.max(0, op).toFixed(3), z };
  }
  /* ---------- 封面翻頁（可拖曳切歌，彈簧回位） ---------- */
  const Pager = (() => {
    const el = $('#pager'); const sp = Spring(190, 23); let cards = [], pending = null;
    const setArt = (d, url) => { d.style.backgroundImage = url ? `url("${url}")` : ''; d.classList.toggle('has', !!url); };
    const fill = (d, t) => { d._t = t; setArt(d, ''); const end = !t && d._o !== 0; d.classList.toggle('end', end); d.textContent = end ? (d._o < 0 ? '已經是第一首' : '到底了') : ''; if (t?.art) Lib.artUrl(t.art).then(u => d._t === t && setArt(d, u)); };
    const lay = p => { const W = el.clientWidth + 36; for (const c of cards) coverStyle(c, c._o + p, W, Player.set.coverFx); };
    sp.on(lay);
    const nb = () => { const st = Player.st, q = st.queue, g = i => Lib.L.byId.get(q[i]); return [st.qi > 0 ? g(st.qi - 1) : null, st.qi + 1 < q.length ? g(st.qi + 1) : st.repeat === 1 && q.length > 1 ? g(0) : null]; };
    const sides = () => { const [p, n] = nb(); if (cards.length) { fill(cards[0], p); fill(cards[2], n); } return [p, n]; };
    function show(t, dir) {
      const old = cards[1]; const oldBg = old?.style.backgroundImage;
      el.innerHTML = ''; cards = [-1, 0, 1].map(o => { const d = document.createElement('div'); d.className = 'art pc'; d._o = o; el.append(d); return d; });
      fill(cards[1], t); sides();
      if (dir && old) { // 舊封面放到離場那一側，從那裡接續動畫
        const ghost = cards[dir > 0 ? 0 : 2]; ghost._t = null; ghost.classList.remove('end'); ghost.textContent = ''; ghost.style.backgroundImage = oldBg; ghost.classList.toggle('has', !!oldBg);
        const start = dir + (pending ?? 0); pending = null; sp.to(0, true); glide(start);
      } else { pending = null; sp.to(0, true); }
    }
    /* 換歌動畫交給合成器跑：先把彈簧軌跡算成關鍵影格，主執行緒忙著讀檔解碼時也不會卡 */
    function glide(start) {
      if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
      const k = 190 * MOT.stiff, c = 23 * MOT.damp, ps = []; let x = start, v = 0;
      for (let i = 0; i < 240; i++) { if (i % 4 === 0) ps.push(x); const f = -k * x - c * v; v += f / 120; x += v / 120; if (i > 24 && Math.abs(x) < 0.002 && Math.abs(v) < 0.02) break; }
      ps.push(0);
      const W = el.clientWidth + 36, fx = Player.set.coverFx;
      for (const cd of cards) cd.animate(ps.map(p => { const r = coverCalc(cd._o + p, W, fx); return r.clip ? { transform: r.tf, opacity: r.op, clipPath: r.clip } : { transform: r.tf, opacity: r.op }; }), { duration: (ps.length - 1) * 1000 / 30, easing: 'linear' });
    }
    let x0 = null, dx = 0, t0 = 0;
    el.addEventListener('pointerdown', e => { if (e.button > 0) return; for (const cd of cards) cd.getAnimations().forEach(a => a.cancel()); x0 = e.clientX; dx = 0; t0 = performance.now(); el.setPointerCapture(e.pointerId); el.classList.add('drag'); sides(); });
    el.addEventListener('pointermove', e => { if (x0 == null) return; dx = e.clientX - x0; const [p, n] = nb(); let v = dx / (el.clientWidth + 36); if ((v > 0 && !p) || (v < 0 && !n)) v *= 0.25; sp.to(v, true); });
    const end = () => {
      if (x0 == null) return; x0 = null; el.classList.remove('drag');
      const W = el.clientWidth + 36, v = dx / W, fast = Math.abs(dx) > 30 && performance.now() - t0 < 260; const [p, n] = nb();
      if (Math.abs(dx) < 6) { if (innerWidth < 900) paneBtn(side.dataset.tab); return sp.to(0); }
      if ((v < -0.22 || (fast && v < 0)) && n) { pending = v; Player.next(); }
      else if ((v > 0.22 || (fast && v > 0)) && p) { pending = v; Player.playAt(Player.st.qi - 1); }
      if (pending != null || true) { if (pending == null) sp.to(0); }
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', () => { x0 = null; el.classList.remove('drag'); sp.to(0); });
    new ResizeObserver(() => lay(sp.value)).observe(el);
    return { show, relay: () => lay(sp.value), setCenter(u) { if (cards[1] && u) setArt(cards[1], u); } };
  })();
  function swapText(el, text, dir) {
    if (el._text === text) return; el._text = text;
    if (!dir || !el.offsetParent) { el.getAnimations().forEach(a => a.cancel()); el.textContent = text; return; }
    el.getAnimations().forEach(a => a.cancel());
    const out = el.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${-dir * 26}px)`, opacity: 0 }], { duration: 120, easing: 'cubic-bezier(.3,0,.8,.15)', fill: 'forwards' });
    out.onfinish = () => { out.cancel(); el.textContent = el._text; el.animate([{ transform: `translateX(${dir * 40}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 560, easing: SPR }); };
  }

  /* ---------- 曲目切換 ---------- */
  let shownId = null, lastQi = -1;
  async function applyTheme() {
    const S = Player.set, fixed = { h: +S.seedH, c: +S.seedC }, t = Player.track();
    if (S.colorMode === 'fixed' || !t) return Theme.set(fixed);
    const seed = await Lib.artSeed(t.art); if (Player.track() === t && S.colorMode !== 'fixed') Theme.set(seed || fixed);
  }
  async function onTrack() {
    const t = Player.track();
    const has = !!t; $('#bar').classList.toggle('none', !has); $('#mini').classList.toggle('none', !has);
    if (!t) return;
    const st = Player.st, changed = shownId !== t.id;
    const dir = !changed || shownId == null ? 0 : (st.qi < lastQi && !(lastQi === st.queue.length - 1 && st.qi === 0)) ? -1 : 1;
    lastQi = st.qi;
    for (const s of ['#barT1', '#miniT1', '#nT1']) swapText($(s), t.title, dir);
    for (const s of ['#barT2', '#miniT2']) swapText($(s), t.artist || '未知歌手', dir);
    swapText($('#nT2'), [t.artist || '未知歌手', t.album].filter(Boolean).join(' · '), dir);
    $('#nDur').textContent = $('#bDur').textContent = fmt(t.dur);
    $('#nQual').textContent = [t.codec, t.bits && t.sr ? `${t.bits}/${+(t.sr / 1000).toFixed(1)}` : t.sr ? `${+(t.sr / 1000).toFixed(1)} kHz` : ''].filter(Boolean).join(' ');
    $('#nQual').hidden = !t.codec;
    document.title = `${t.title} · ${t.artist || 'Noah Music'}`;
    for (const s of ['#barArt', '#miniArt']) { const el = $(s); if (el.dataset.a === (t.art || '') && !changed) continue; el.dataset.a = t.art || ''; el.classList.remove('has'); el.style.backgroundImage = ''; if (dir) el.animate([{ transform: `translateX(${dir * 18}px) scale(.6) rotate(${dir * 12}deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 620, easing: SPR }); }
    hydrate($('#bar')); hydrate($('#mini'));
    updateHeart();
    if (!changed) { refreshLists(); applyTheme(); return; } shownId = t.id;
    const tShow = performance.now(), moving = dir && now.classList.contains('open'), calm = ms => new Promise(r => setTimeout(r, moving ? ms : 0));
    Pager.show(t, dir);
    renderLyr(null); lyrIn.innerHTML = '';
    // 封面還在滑的時候，不做會整頁重繪的事（換色、背景、清單、讀檔）
    await calm(620); if (Player.track()?.id !== t.id) return;
    refreshLists(); applyTheme();
    Lib.artUrl(t.art).then(u => Player.track()?.id === t.id && setGlow(u));
    const data = await Lyrics.load(t).catch(() => ({}));
    if (Player.track()?.id !== t.id) return;
    if (data.tags?.cover?.data?.length) { if (fullUrl) URL.revokeObjectURL(fullUrl); fullUrl = URL.createObjectURL(new Blob([data.tags.cover.data], { type: data.tags.cover.mime })); const u = fullUrl; const im = new Image(); im.src = u; im.decode().then(() => Player.track()?.id === t.id && Pager.setCenter(u)).catch(() => {}); }
    renderLyr(data);
  }
  const stamp = s => { const m = Math.floor(s / 60), x = s - m * 60; return `[${String(m).padStart(2, '0')}:${x.toFixed(2).padStart(5, '0')}]`; };
  function editLyrics() {
    const t = Player.track(); if (!t) return snack('先播放一首歌');
    const raw = lyr?.raw ?? '';
    const head = raw.trim() ? raw : [`[ti:${t.title || ''}]`, `[ar:${t.artist || ''}]`, ''].join('\n');
    const b = openSheet('編輯歌詞', `<div class="lrbar"><button class="lrb" id="leStamp" title="把目前播放時間寫到游標所在行"><span class="i">schedule</span>標記時間</button><button class="lrb" id="lePlay" title="播放／暫停"><span class="i">${Player.st.playing ? 'pause' : 'play_arrow'}</span></button><button class="lrb" id="leBack" title="倒退 3 秒"><span class="i">replay</span>3 秒</button><span class="tm" id="leTm"></span></div>
<textarea class="lrced" id="leTx" spellcheck="false" wrap="off"></textarea>
<div class="lrhint">LRC 格式：每行開頭寫 [分:秒.百分秒]。邊聽邊按「標記時間」（或 Alt+Enter），會把目前時間寫到游標那一行，並跳到下一行。同一時間戳的兩行會當成翻譯。</div>
<div class="lrfoot">${lyr?.own ? '<button class="lrb" id="leReset">還原原本歌詞</button>' : ''}<button class="lrb" id="leDl"><span class="i">download</span>.lrc</button><button class="lrb pri" id="leSave">儲存</button></div>`);
    const tx = b.querySelector('#leTx'); tx.value = head;
    const sig = { signal: sheetAC.signal };
    const upd = () => { $('#leTm').textContent = fmt(Player.time()) + ' / ' + fmt(Player.duration() || 0); const pi = b.querySelector('#lePlay .i'); if (pi) pi.textContent = Player.st.playing ? 'pause' : 'play_arrow'; };
    upd(); const iv = setInterval(upd, 250); sheetAC.signal.addEventListener('abort', () => clearInterval(iv));
    const doStamp = () => {
      const v = tx.value, c = tx.selectionStart, a = v.lastIndexOf('\n', c - 1) + 1; let e = v.indexOf('\n', c); if (e < 0) e = v.length;
      const line = v.slice(a, e).replace(/^(\s*\[\d+:\d+(?:[.:]\d+)?\])+/, '');
      const nl = stamp(Math.max(0, Player.time() - 0.15)) + line;
      tx.setRangeText(nl, a, e, 'end');
      let n = a + nl.length + 1; if (n > tx.value.length) { tx.value += '\n'; n = tx.value.length; }
      tx.setSelectionRange(n, n); tx.focus();
      const lh = parseFloat(getComputedStyle(tx).lineHeight) || 22, row = tx.value.slice(0, n).split('\n').length - 1;
      tx.scrollTop = Math.max(0, row * lh - tx.clientHeight / 2);
    };
    b.querySelector('#leStamp').addEventListener('click', doStamp, sig);
    b.querySelector('#lePlay').addEventListener('click', () => { Player.toggle(); setTimeout(upd, 50); }, sig);
    b.querySelector('#leBack').addEventListener('click', () => Player.seek(Math.max(0, Player.time() - 3)), sig);
    tx.addEventListener('keydown', e => { if (e.key === 'Enter' && e.altKey) { e.preventDefault(); doStamp(); } }, sig);
    const apply = (text, own) => { const p = Lyrics.parse(text); renderLyr({ ...(lyr || {}), synced: p || undefined, plain: p ? undefined : (text.trim() || undefined), raw: text, own }); };
    b.querySelector('#leSave').addEventListener('click', () => {
      if (Player.track()?.id !== t.id) return snack('歌曲已經換了，沒有儲存');
      LS.set('lrc:' + t.id, tx.value); apply(tx.value, true); closeSheet(); snack('已儲存歌詞');
    }, sig);
    b.querySelector('#leDl').addEventListener('click', () => {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + tx.value], { type: 'text/plain;charset=utf-8' }));
      a.download = `${(t.artist ? t.artist + ' - ' : '') + (t.title || 'lyrics')}.lrc`.replace(/[\\/:*?"<>|]/g, '_'); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, sig);
    b.querySelector('#leReset')?.addEventListener('click', async () => {
      try { localStorage.removeItem('mm:lrc:' + t.id); } catch {}
      closeSheet(); const d = await Lyrics.load(t).catch(() => ({})); if (Player.track()?.id === t.id) renderLyr(d); snack('已還原');
    }, sig);
    setTimeout(() => tx.focus({ preventScroll: true }), 300);
  }
  function setGlow(u) { Fx.setArt(u); (window.requestIdleCallback || setTimeout)(() => Fx.readBase(), { timeout: 1200 }); const g = $('#nGlow'); g.style.opacity = 0; setTimeout(() => { g.style.setProperty('--cov', u ? `url("${u}")` : 'none'); g.style.opacity = ''; }, 260); }
  function onState() {
    const p = Player.st.playing; PP.set(p); now.classList.toggle('paused', !p); document.body.classList.toggle('paused', !p);
    for (const b of $$('.bars')) b.parentElement.closest('.row')?.classList.toggle('paused', !p);
    view.classList.toggle('paused', !p); $('#sheet').classList.toggle('paused', !p); loop();
  }
  function onMode() {
    const st = Player.st;
    for (const b of $$('#bShuf,#nShuf')) b.classList.toggle('on', st.shuffle);
    for (const b of $$('#bRep,#nRep')) { b.classList.toggle('on', st.repeat > 0); const i = b.querySelector('.i'); const ic = st.repeat === 2 ? 'repeat_one' : 'repeat'; if (i.textContent !== ic) { i.textContent = ic; i.animate([{ transform: 'rotate(-180deg) scale(.6)' }, { transform: 'none' }], { duration: 500, easing: 'cubic-bezier(.05,.7,.1,1)' }); } }
  }
  Player.on(w => {
    if (w === 'track') { onTrack(); setTimeout(() => drawWall(), 760); } else if (w === 'state') onState(); else if (w === 'mode') onMode(); else if (w === 'time') loop();
    else if (w === 'busy') $$('.pp').forEach(b => b.classList.toggle('busy', Player.st.busy));
    else if (w === 'queue') { refreshLists(); drawNQ(); if (sheet._kind === 'queue') $('#shB [data-list]')?._redraw?.(); }
    else if (w === 'sleep') syncSleep();
    else if (w?.error) onError(w);
  });
  function onError({ error, t }) {
    const root = error.root;
    if (error.message === 'offline' || error.message === 'perm') {
      return snack(root?.kind === 'handle' ? '需要重新授權讀取資料夾' : `重新選擇「${root?.name || '音樂資料夾'}」以繼續播放`, '連結', () => root?.kind === 'handle' ? reconnect() : addFolder(), 8000);
    }
    snack(`無法播放「${t.title}」`, '略過', () => Player.next(), 5000);
    if (Player.st.queue.length > 1) setTimeout(() => Player.st.qi === Player.st.queue.indexOf(t.id) && !Player.st.playing && Player.next(), 1500);
  }

  /* ---------- 加入資料夾 ---------- */
  const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();
  async function addFolder() {
    if (window.showDirectoryPicker && !framed) {
      try { const h = await showDirectoryPicker({ id: 'music', mode: 'read' }); await runScan(p => Lib.fromHandle(h, p)); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    $('#dirIn').click();
  }
  async function reconnect() {
    let any = false;
    for (const r of L.roots.filter(r => r.kind === 'handle')) { if (await Lib.perm(r, true)) { any = true; runScan(p => Lib.rescan(r, p)); } }
    if (!any) addFolder();
  }
  async function runScan(fn) {
    const box = $('#scan'); box.classList.add('on'); $('#scanBar').style.width = '0';
    try { await fn((d, n) => { $('#scanBar').style.width = (n ? d / n * 100 : 5) + '%'; $('#scanN').textContent = n ? `${d} / ${n}` : '…'; }); }
    catch (e) { snack('讀取資料夾失敗'); }
    box.classList.remove('on'); render();
  }
  $('#dirIn').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) runScan(p => Lib.fromFiles(f, p)); };
  /* PWA：離線快取、安裝、從系統用 Noah Music 開啟音訊檔、標題列跟著介面底色 */
  if ('serviceWorker' in navigator && !framed && (location.protocol === 'https:' || location.hostname === 'localhost')) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  let instEv = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); instEv = e; document.documentElement.classList.add('can-install'); });
  addEventListener('appinstalled', () => { instEv = null; document.documentElement.classList.remove('can-install'); snack('已安裝 Noah Music'); });
  document.addEventListener('click', e => { if (e.target.closest('#instBtn') && instEv) instEv.prompt(); });
  if ('launchQueue' in window) launchQueue.setConsumer(async p => { const f = await Promise.all((p.files || []).map(x => x.getFile())); if (!f.length) return; await runScan(q => Lib.fromFiles(f, q)); const ids = f.map(x => '檔案/' + x.name).filter(id => L.byId.has(id)); if (ids.length) Player.setQueue(ids, 0, { shuffle: false }); }); // 從系統「用 Noah Music 開啟」就直接播
  { const mt = document.querySelector('meta[name=theme-color]'), R = document.documentElement;
    const sync = debounce(() => { const c = getComputedStyle(R).getPropertyValue('--surface').trim(); if (!c || !mt) return; try { const x = new OffscreenCanvas(1, 1).getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const [r, g, b] = x.getImageData(0, 0, 1, 1).data; mt.content = '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join(''); } catch { mt.content = c; } }, 120);
    new MutationObserver(sync).observe(R, { attributes: true, attributeFilter: ['style', 'data-theme', 'class'] }); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', sync); sync(); }
  $('#fileIn').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) runScan(p => Lib.fromFiles(f, p)); };
  $('#addBtn2').onclick = addFolder;
  $('#fab').onclick = () => { Player.st.shuffle = false; Player.setQueue(L.tracks.map(t => t.id), 0, { shuffle: true, random: true }); };
  // 拖放
  let dragN = 0; const drop = $('#drop');
  addEventListener('dragenter', e => { if ([...e.dataTransfer.types].includes('Files')) { dragN++; drop.classList.add('on'); } });
  addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; drop.classList.remove('on'); } });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); dragN = 0; drop.classList.remove('on'); const dt = e.dataTransfer; runScan(p => Lib.fromDrop(dt, p)); });

  /* ---------- 搜尋 ---------- */
  const q = $('#q');
  q.addEventListener('input', debounce(() => { $('#search').classList.toggle('has', !!q.value); main.scrollTop = 0; render(); }, 120));
  $('#qx').onclick = () => { q.value = ''; $('#search').classList.remove('has'); render(); q.focus(); };

  /* ---------- 鍵盤 ---------- */
  addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (ctx.classList.contains('on')) return ctx.classList.remove('on'); if (sheet.classList.contains('on')) return closeSheet(); if (now.classList.contains('open')) return closeNow(); if (document.activeElement === q) { clearSearch(); render(); q.blur(); } return; }
    if (e.target.closest('input,textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === ' ') { if (e.target.closest('button,.row,.card')) return; e.preventDefault(); Player.toggle(); }
    else if (k === 'ArrowRight' && !e.target.closest('.sl')) { e.preventDefault(); e.shiftKey ? Player.next() : Player.seek(Player.time() + 5); }
    else if (k === 'ArrowLeft' && !e.target.closest('.sl')) { e.preventDefault(); e.shiftKey ? Player.prev() : Player.seek(Player.time() - 5); }
    else if ((k === 'ArrowUp' || k === 'ArrowDown') && !e.target.closest('.sl') && now.classList.contains('open')) { e.preventDefault(); Player.set.vol = clamp(Player.set.vol + (k === 'ArrowUp' ? 0.05 : -0.05), 0, 1); Player.set.muted = false; Player.applyVol(); Player.saveSet(); syncVol(); }
    else if (k === '/') { e.preventDefault(); q.focus(); }
    else if (k === 'l' || k === 'L') { if (now.classList.contains('open')) closeNow(); else { openNow(); now.classList.add('lyrmode'); } }
    else if (k === 'q' || k === 'Q') { if (now.classList.contains('open')) paneBtn('queue'); else sheet.classList.contains('on') ? closeSheet() : sheetQueue(); }
    else if (k === 'm' || k === 'M') $('#bMute').click();
  });

  /* ---------- 啟動 ---------- */
  async function init() {
    await Lists.load(); await Lib.load();
    Lib.on(debounce(() => { if (!Lib.scanning) render(); }, 60));
    applyRail(); applyLook(); render(); syncVol(); syncEqBtn(); onMode();
    await Player.restore(); onState(); Player.applyTempo();
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => document.documentElement.classList.remove('boot'), 250)));
    // 已授權的資料夾在背景更新
    for (const r of L.roots.filter(r => r.kind === 'handle')) if (await Lib.perm(r, false)) Lib.rescan(r).then(() => render()).catch(() => {});
  }
  return { init, render, snack, go, openNow };
})();
UI.init();
