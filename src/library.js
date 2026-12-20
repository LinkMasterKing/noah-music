/* ================= 媒體庫：資料夾、掃描、索引 ================= */
const Lib = (() => {
  const L = {
    roots: [],          // {id, name, kind:'handle'|'files', handle?}
    tracks: [], byId: new Map(),
    albums: new Map(), artists: new Map(), genres: new Map(), folders: new Map(),
    files: new Map(),   // id -> () => Promise<File>
    lrc: new Map(),     // 'dir/base'(小寫) -> () => Promise<File>
    dirArt: new Map(),  // dir -> artKey
    m3u: [],
  };
  const artUrls = new Map();
  const listeners = [];
  const emit = () => listeners.forEach(f => f());

  /* ---------- 封面縮圖 ---------- */
  async function thumb(blob) {
    const bmp = await createImageBitmap(blob);
    const s = Math.min(bmp.width, bmp.height), size = Math.min(384, s);
    const cv = new OffscreenCanvas(size, size), x = cv.getContext('2d');
    x.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
    bmp.close?.();
    return cv.convertToBlob({ type: 'image/webp', quality: 0.85 }).catch(() => cv.convertToBlob({ type: 'image/jpeg', quality: 0.85 }));
  }
  async function storeArt(key, blob) {
    if (await DB.get('art', key)) return key;
    try { const t = await thumb(blob); const seed = await Theme.seedFromBlob(t); await DB.put('art', key, { blob: t, seed }); return key; } catch { return ''; }
  }
  const coverKey = d => 'c' + fnv(d.length + ':' + Array.from(d.subarray(0, 64)).join(',') + Array.from(d.subarray(d.length - 64)).join(','));
  async function artUrl(key) {
    if (!key) return '';
    if (artUrls.has(key)) return artUrls.get(key);
    const r = await DB.get('art', key); if (!r) { artUrls.set(key, ''); return ''; }
    const u = URL.createObjectURL(r.blob); artUrls.set(key, u); return u;
  }
  const artSeed = async key => key ? (await DB.get('art', key))?.seed : null;

  /* ---------- 收集檔案 ---------- */
  async function* walkHandle(dir, prefix) {
    for await (const [name, h] of dir.entries()) {
      if (name.startsWith('.')) continue;
      const p = prefix + '/' + name;
      if (h.kind === 'directory') yield* walkHandle(h, p);
      else yield { path: p, get: () => h.getFile() };
    }
  }
  async function* walkEntry(entry, prefix) { // 拖放 (webkitGetAsEntry)
    if (entry.isFile) { yield { path: prefix + '/' + entry.name, get: () => new Promise((r, j) => entry.file(r, j)) }; return; }
    const rd = entry.createReader(); let batch;
    do { batch = await new Promise((r, j) => rd.readEntries(r, j)); for (const e of batch) if (!e.name.startsWith('.')) yield* walkEntry(e, prefix + '/' + entry.name); } while (batch.length);
  }

  /* ---------- 掃描 ---------- */
  /* 掃描排隊：前一個還在掃（例如開啟時背景更新）就等它做完再掃，不能直接略過，不然新加的資料夾或第二個資料夾會沒掃到 */
  let scanning = false, scanQ = Promise.resolve();
  function scan(...a) { const p = scanQ.then(() => scan0(...a)); scanQ = p.catch(() => {}); return p; }
  async function scan0(root, iter, onProgress, merge = false) {
    scanning = true;
    try {
      const audio = [], images = [], playlists = [];
      for await (const e of iter) {
        const name = e.path.slice(e.path.lastIndexOf('/') + 1), dot = name.lastIndexOf('.'), ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
        const dir = e.path.slice(0, e.path.lastIndexOf('/'));
        if (AUDIO.has(ext)) audio.push({ ...e, name, ext, dir });
        else if (ext === 'lrc') L.lrc.set((dir + '/' + name.slice(0, dot)).toLowerCase(), e.get);
        else if (IMG.test(name)) images.push({ ...e, dir, name });
        else if (ext === 'm3u' || ext === 'm3u8') playlists.push({ ...e, dir, name: name.slice(0, dot) });
        if ((audio.length & 255) === 0) onProgress?.(0, audio.length);
      }
      // 資料夾圖片（cover.jpg 優先）
      images.sort((a, b) => (/^(cover|folder|front)/i.test(a.name) ? 0 : 1) - (/^(cover|folder|front)/i.test(b.name) ? 0 : 1));
      const dirImg = new Map(); for (const im of images) if (!dirImg.has(im.dir)) dirImg.set(im.dir, im);
      const keep = new Map(L.tracks.filter(t => merge || t.r !== root.id).map(t => [t.id, t])); // merge：零散檔案是累加，不取代同一個來源之前加的
      const out = []; let done = 0; const total = audio.length; const metaWrites = [];
      const work = async a => {
        const id = a.path; L.files.set(id, a.get);
        try {
          const f = await a.get(); const sig = f.size + ':' + f.lastModified;
          let m = await DB.get('meta', id);
          if (!m || m.sig !== sig) {
            const t = await Tags.parse(Tags.fileSource(f));
            let art = '';
            if (t.cover?.data?.length) art = await storeArt(coverKey(t.cover.data), new Blob([t.cover.data], { type: t.cover.mime }));
            m = { sig, title: t.title || '', artist: t.artist || '', album: t.album || '', albumArtist: t.albumArtist || '', genre: t.genre || '', year: t.year || 0, track: t.track || 0, disc: t.disc || 0, dur: t.dur || 0, art, codec: t.codec || a.ext.toUpperCase(), sr: t.sr || 0, bits: t.bits || 0, lyr: !!(t.lyrics || t.sylt), size: f.size, mtime: f.lastModified };
            metaWrites.push([id, m]);
          }
          out.push(build(id, a, m, root));
        } catch (e) { /* 讀不到的檔案略過 */ }
        done++; if (done % 8 === 0 || done === total) onProgress?.(done, total);
        if (metaWrites.length >= 200) await DB.putMany('meta', metaWrites.splice(0));
      };
      let idx = 0; await Promise.all(Array.from({ length: 6 }, async () => { while (idx < audio.length) await work(audio[idx++]); }));
      if (metaWrites.length) await DB.putMany('meta', metaWrites);
      // 沒有內嵌封面 → 用資料夾圖片
      for (const [dir, im] of dirImg) { try { const k = 'd' + fnv(dir); const f = await im.get(); const key = await storeArt(k + fnv(f.size + ':' + f.lastModified), f); if (key) L.dirArt.set(dir, key); } catch {} }
      for (const t of out) if (!t.art) t.art = L.dirArt.get(t.dir) || L.dirArt.get(t.dir.slice(0, t.dir.lastIndexOf('/'))) || '';
      for (const t of out) keep.set(t.id, t);
      setTracks([...keep.values()]);
      // M3U 播放清單
      for (const p of playlists) { try { const txt = Tags.smart(new Uint8Array(await (await p.get()).arrayBuffer())); importM3U(p, txt); } catch {} }
      await save();
    } finally { scanning = false; }
  }
  function importM3U(p, txt) {
    const byLower = new Map(L.tracks.map(t => [t.id.toLowerCase(), t.id]));
    const ids = [];
    for (let line of txt.replace(/^﻿/, '').split(/\r\n|\r|\n/)) {
      line = line.trim(); if (!line || line.startsWith('#')) continue;
      line = line.replace(/\\/g, '/').replace(/^file:\/\/\/?/i, ''); try { line = decodeURIComponent(line); } catch {}
      const parts = (p.dir + '/' + line).split('/'), st = [];
      for (const s of parts) { if (s === '..') st.pop(); else if (s && s !== '.') st.push(s); }
      let id = byLower.get(st.join('/').toLowerCase());
      if (!id) { const tail = '/' + line.split('/').slice(-2).join('/').toLowerCase(); id = L.tracks.find(t => ('/' + t.id.toLowerCase()).endsWith(tail))?.id; } // 從斜線切齊比對，避免 abc/x.mp3 配到 xabc/x.mp3
      if (id) ids.push(id);
    }
    if (!ids.length) return;
    const pid = 'm' + fnv(p.path);
    const pls = Lists.all(); const ex = pls.find(x => x.id === pid);
    if (ex) ex.ids = ids; else pls.push({ id: pid, name: p.name, ids, m3u: true, created: Date.now() });
    Lists.saveAll();
  }
  function build(id, a, m, root) {
    const base = a.name.replace(/\.[^.]+$/, '');
    let title = m.title, artist = m.artist;
    if (!title) { const mm = /^(?:\d+[\s.\-_]+)?(.+?)\s+-\s+(.+)$/.exec(base); if (mm && !artist && !/^\d+$/.test(mm[1])) { artist = mm[1]; title = mm[2]; } else title = mm && /^\d+$/.test(mm[1]) ? mm[2] : base.replace(/^\d+[\s.\-_]+/, ''); } // 「01 - 歌名」的 01 是曲號，不是歌手
    const dirName = a.dir.slice(a.dir.lastIndexOf('/') + 1);
    return { id, r: root.id, dir: a.dir, name: a.name, ext: a.ext, title, artist: artist || '', album: m.album || dirName, albumArtist: m.albumArtist || '', genre: m.genre || '', year: m.year, track: m.track, disc: m.disc, dur: m.dur, art: m.art, codec: m.codec, sr: m.sr, bits: m.bits, lyr: m.lyr, size: m.size, mtime: m.mtime };
  }

  /* ---------- 索引 ---------- */
  const splitArtists = s => (s || '').split(/\s*(?:\/|;|；|、|\bfeat\.?\s|\bft\.\s)\s*/i).map(x => x.trim()).filter(Boolean);
  function setTracks(list) {
    L.tracks = list; L.byId = new Map(list.map(t => [t.id, t]));
    L.albums = new Map(); L.artists = new Map(); L.genres = new Map(); L.folders = new Map();
    for (const t of list) {
      t.s = norm([t.title, t.artist, t.album, t.albumArtist, t.name].join(' '));
      const aa = t.albumArtist || splitArtists(t.artist)[0] || '';
      const ak = 'al-' + fnv(norm(aa) + '|' + norm(t.album) + (t.album ? '' : t.dir));
      t.ak = ak;
      let al = L.albums.get(ak); if (!al) L.albums.set(ak, al = { id: ak, title: t.album, artist: aa, year: t.year, art: t.art, ids: [] });
      al.ids.push(t.id); if (!al.art && t.art) al.art = t.art; if (!al.year && t.year) al.year = t.year;
      for (const ar of (splitArtists(t.artist).length ? splitArtists(t.artist) : [''])) {
        const k = 'ar-' + fnv(norm(ar)); let a = L.artists.get(k); if (!a) L.artists.set(k, a = { id: k, name: ar, ids: [], albums: new Set(), art: '' });
        a.ids.push(t.id); a.albums.add(ak); if (!a.art && t.art) a.art = t.art;
      }
      for (const g of (t.genre ? t.genre.split(/\s*[;\/,，]\s*/).filter(Boolean) : [''])) {
        const k = 'ge-' + fnv(norm(g)); let G = L.genres.get(k); if (!G) L.genres.set(k, G = { id: k, name: g, ids: [], arts: [] });
        G.ids.push(t.id); if (t.art && G.arts.length < 4 && !G.arts.includes(t.art)) G.arts.push(t.art);
      }
      // 資料夾樹
      let p = t.dir; let child = null;
      while (p) {
        const k = 'fo-' + fnv(p); let F = L.folders.get(k);
        if (!F) L.folders.set(k, F = { id: k, path: p, name: p.slice(p.lastIndexOf('/') + 1), ids: [], subs: new Set(), parent: '', art: '' });
        if (!child) F.ids.push(t.id); else F.subs.add(child);
        if (!F.art && t.art) F.art = t.art;
        const up = p.lastIndexOf('/') > 0 ? p.slice(0, p.lastIndexOf('/')) : '';
        F.parent = up ? 'fo-' + fnv(up) : '';
        child = k; p = up;
      }
    }
    const byTrack = (a, b) => (L.byId.get(a).disc - L.byId.get(b).disc) || (L.byId.get(a).track - L.byId.get(b).track) || coll.compare(L.byId.get(a).name, L.byId.get(b).name);
    for (const al of L.albums.values()) al.ids.sort(byTrack);
    for (const F of L.folders.values()) F.ids.sort((a, b) => coll.compare(L.byId.get(a).name, L.byId.get(b).name));
    emit();
  }
  const save = debounce(async () => {
    const slim = L.tracks.map(({ s, ak, ...t }) => t);
    await DB.put('kv', 'lib', slim);
    await DB.put('kv', 'roots', L.roots.map(r => ({ id: r.id, name: r.name, kind: r.kind, handle: r.handle })));
  }, 300);

  async function load() {
    const roots = await DB.get('kv', 'roots'); if (roots) L.roots = roots;
    const lib = await DB.get('kv', 'lib'); if (lib?.length) setTracks(lib);
  }

  /* ---------- 加入／移除資料夾 ---------- */
  function addRoot(name, kind, handle) {
    let r = L.roots.find(x => x.name === name && x.kind === kind);
    if (kind === 'handle' && handle) r = L.roots.find(x => x.kind === 'handle' && x.name === name) || r;
    if (!r) { r = { id: 'r' + fnv(name + Date.now()), name, kind, handle }; L.roots.push(r); }
    else if (handle) r.handle = handle;
    r.live = true; return r;
  }
  async function fromHandle(h, onP) { const r = addRoot(h.name, 'handle', h); await scan(r, walkHandle(h, h.name), onP); }
  async function fromFiles(list, onP) {
    const files = [...list]; if (!files.length) return;
    const groups = new Map();
    for (const f of files) { const p = f.webkitRelativePath || ('檔案/' + f.name); const top = p.split('/')[0]; (groups.get(top) || groups.set(top, []).get(top)).push({ path: p, get: async () => f }); }
    for (const [name, items] of groups) { const r = addRoot(name, 'files'); await scan(r, (async function* () { yield* items; })(), onP, files.every(f => !f.webkitRelativePath)); }
  }
  async function fromDrop(dt, onP) {
    // DataTransferItem 只在 drop 事件當下有效：entry、file、handle 都要先同步拿出來，await 之後就讀不到了
    const items = [...dt.items].filter(i => i.kind === 'file');
    const entries = items.map(i => i.webkitGetAsEntry?.() || null), files = items.map(i => i.getAsFile());
    const handles = await Promise.all(items.map(i => i.getAsFileSystemHandle?.().catch(() => null) ?? null));
    const loose = [];
    for (let i = 0; i < items.length; i++) {
      const h = handles[i];
      if (h && h.kind === 'directory') { await fromHandle(h, onP); continue; }
      const e = entries[i];
      if (e?.isDirectory) { const r = addRoot(e.name, 'files'); await scan(r, walkEntry(e, ''), onP); continue; }
      if (files[i]) loose.push(files[i]);
    }
    if (loose.length) await fromFiles(loose, onP); // 一次加完，不要一個檔案掃一次
  }
  async function removeRoot(id) {
    L.roots = L.roots.filter(r => r.id !== id);
    setTracks(L.tracks.filter(t => t.r !== id)); await save();
  }
  async function rescan(root, onP) {
    if (root.kind === 'handle' && root.handle) { if (!(await perm(root, true))) return false; root.live = true; await scan(root, walkHandle(root.handle, root.handle.name), onP); return true; }
    return false;
  }
  async function perm(root, ask) {
    if (!root.handle?.queryPermission) return false;
    let s = await root.handle.queryPermission({ mode: 'read' });
    if (s === 'prompt' && ask) s = await root.handle.requestPermission({ mode: 'read' }).catch(() => 'denied');
    return s === 'granted';
  }

  /* ---------- 取得檔案 ---------- */
  async function walkTo(root, rel) {
    let d = root.handle; const parts = rel.split('/'); const name = parts.pop();
    for (const p of parts) d = await d.getDirectoryHandle(p);
    return [d, name];
  }
  async function file(t) {
    const g = L.files.get(t.id); if (g) return g();
    const root = L.roots.find(r => r.id === t.r);
    if (root?.kind === 'handle' && root.handle) {
      if (!(await perm(root, true))) throw Object.assign(new Error('perm'), { root });
      const [d, name] = await walkTo(root, t.id.slice(t.id.indexOf('/') + 1));
      return (await d.getFileHandle(name)).getFile();
    }
    throw Object.assign(new Error('offline'), { root });
  }
  async function lrcFile(t) {
    const base = t.name.replace(/\.[^.]+$/, '');
    const g = L.lrc.get((t.dir + '/' + base).toLowerCase()); if (g) return g();
    const root = L.roots.find(r => r.id === t.r);
    if (root?.kind === 'handle' && root.handle && await perm(root, false)) {
      try { const [d] = await walkTo(root, t.id.slice(t.id.indexOf('/') + 1)); for (const ext of ['.lrc', '.LRC', '.Lrc']) { try { return await (await d.getFileHandle(base + ext)).getFile(); } catch {} } } catch {}
    }
    return null;
  }
  const isLive = t => L.files.has(t.id) || L.roots.find(r => r.id === t.r)?.kind === 'handle';

  return { L, load, save, fromHandle, fromFiles, fromDrop, removeRoot, rescan, perm, file, lrcFile, artUrl, artUrlNow: k => artUrls.get(k), artSeed, storeArt, coverKey, isLive, on: f => listeners.push(f), splitArtists, get scanning() { return scanning; } };
})();

/* ================= 播放清單、喜歡、統計 ================= */
const Lists = (() => {
  let pls = [], fav = new Set(), stats = {}, hist = [];
  const saveAll = debounce(() => { DB.put('kv', 'pls', pls); DB.put('kv', 'fav', [...fav]); DB.put('kv', 'stats', stats); DB.put('kv', 'hist', hist); }, 300);
  return {
    async load() { pls = (await DB.get('kv', 'pls')) || []; fav = new Set((await DB.get('kv', 'fav')) || []); stats = (await DB.get('kv', 'stats')) || {}; hist = (await DB.get('kv', 'hist')) || []; },
    all: () => pls, saveAll, get: id => pls.find(p => p.id === id),
    create(name, ids = []) { const p = { id: 'pl' + fnv(name + Date.now()), name, ids: [...ids], created: Date.now() }; pls.push(p); saveAll(); return p; },
    add(id, ids) { const p = this.get(id); if (!p) return; for (const x of ids) if (!p.ids.includes(x)) p.ids.push(x); saveAll(); },
    remove(id) { pls = pls.filter(p => p.id !== id); saveAll(); },
    rename(id, name) { const p = this.get(id); if (p) { p.name = name; saveAll(); } },
    isFav: id => fav.has(id), toggleFav(id) { fav.has(id) ? fav.delete(id) : fav.add(id); saveAll(); return fav.has(id); }, favs: () => [...fav],
    played(id) { const s = stats[id] ||= { n: 0, last: 0 }; s.n++; s.last = Date.now(); saveAll(); },
    stats: () => stats, hist: () => hist,
    /* 一次聆聽結束時記一筆：[時間, 歌曲, 聽了幾秒, 是否算聽完]。聽不到 30 秒或一半就離開算「跳過」 */
    log(id, secs, dur) {
      const s = stats[id] ||= { n: 0, last: 0 }; const done = secs >= Math.min(30, (dur || 60) / 2);
      s.sec = (s.sec || 0) + secs; if (!done) s.skip = (s.skip || 0) + 1; s.last = Date.now();
      hist.push([Date.now(), id, Math.round(secs), done ? 1 : 0]); if (hist.length > 20000) hist = hist.slice(-20000); saveAll();
    },
    /* 喜好分數：每次聽完 +1、跳過 −0.6，越久以前的影響越小（45 天衰減一半多），按過喜歡再加分 */
    scores() {
      const now = Date.now(), m = new Map(), seen = new Set(), add = (id, v) => m.set(id, (m.get(id) || 0) + v);
      for (const [ts, id, secs, done] of hist) { seen.add(id); add(id, (done ? 1 : -0.6) * Math.exp(-(now - ts) / (45 * 864e5))); }
      for (const id in stats) if (!seen.has(id)) add(id, 0.5 * stats[id].n * Math.exp(-(now - stats[id].last) / (45 * 864e5)));
      for (const id of fav) add(id, 1.5);
      return m;
    },
  };
})();
