/* ---------- 標籤解析：ID3v1/v2、FLAC、Ogg(Vorbis/Opus)、MP4/M4A、ASF/WMA、APEv2、WAV、AIFF、DSF、WavPack ---------- */
const Tags = (() => {
  const GENRES = ['Blues','Classic Rock','Country','Dance','Disco','Funk','Grunge','Hip-Hop','Jazz','Metal','New Age','Oldies','Other','Pop','R&B','Rap','Reggae','Rock','Techno','Industrial','Alternative','Ska','Death Metal','Pranks','Soundtrack','Euro-Techno','Ambient','Trip-Hop','Vocal','Jazz+Funk','Fusion','Trance','Classical','Instrumental','Acid','House','Game','Sound Clip','Gospel','Noise','AlternRock','Bass','Soul','Punk','Space','Meditative','Instrumental Pop','Instrumental Rock','Ethnic','Gothic','Darkwave','Techno-Industrial','Electronic','Pop-Folk','Eurodance','Dream','Southern Rock','Comedy','Cult','Gangsta','Top 40','Christian Rap','Pop/Funk','Jungle','Native American','Cabaret','New Wave','Psychadelic','Rave','Showtunes','Trailer','Lo-Fi','Tribal','Acid Punk','Acid Jazz','Polka','Retro','Musical','Rock & Roll','Hard Rock','Folk','Folk-Rock','National Folk','Swing','Fast Fusion','Bebop','Latin','Revival','Celtic','Bluegrass','Avantgarde','Gothic Rock','Progressive Rock','Psychedelic Rock','Symphonic Rock','Slow Rock','Big Band','Chorus','Easy Listening','Acoustic','Humour','Speech','Chanson','Opera','Chamber Music','Sonata','Symphony','Booty Bass','Primus','Porn Groove','Satire','Slow Jam','Club','Tango','Samba','Folklore','Ballad','Power Ballad','Rhythmic Soul','Freestyle','Duet','Punk Rock','Drum Solo','A Cappella','Euro-House','Dance Hall','Goa','Drum & Bass','Club-House','Hardcore','Terror','Indie','BritPop','Afro-Punk','Polsk Punk','Beat','Christian Gangsta Rap','Heavy Metal','Black Metal','Crossover','Contemporary Christian','Christian Rock','Merengue','Salsa','Thrash Metal','Anime','JPop','Synthpop'];
  const td = (l, f) => { try { return new TextDecoder(l, f ? { fatal: true } : undefined); } catch { return null; } };
  const U8 = td('utf-8'), U8F = td('utf-8', 1), B5 = td('big5', 1), GBK = td('gbk', 1), L1 = td('latin1'), U16LE = td('utf-16le'), U16BE = td('utf-16be');
  /* 舊 MP3 常把中文用 Big5／GBK 塞在 latin1 欄位：依序嘗試 */
  function smart(b) {
    let hi = false; for (let i = 0; i < b.length; i++) if (b[i] > 127) { hi = true; break; }
    if (!hi) return L1.decode(b);
    for (const d of [U8F, B5, GBK]) { if (!d) continue; try { return d.decode(b); } catch {} }
    return L1.decode(b);
  }
  const clean = s => (s || '').replace(/\0+$/g, '').replace(/\0/g, ' / ').trim();
  const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const le16 = (b, o) => b[o] | (b[o + 1] << 8);
  const ss = (b, o) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3];
  const asc = (b, o, n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(b[o + i]); return s; };
  const num = s => { const m = /\d+/.exec(s || ''); return m ? +m[0] : 0; };
  const year = s => { const m = /(\d{4})/.exec(s || ''); return m ? +m[1] : 0; };
  function genre(s) {
    s = clean(s); if (!s) return '';
    if (/^\((\d+|RX|CR)\)/.test(s)) { // ID3v2.3：(17)(18)Text，後面的文字優先，否則把每個編號都換成名稱
      const refs = []; const rest = s.replace(/\((\d+|RX|CR)\)/g, (_, x) => { refs.push(x === 'RX' ? 'Remix' : x === 'CR' ? 'Cover' : GENRES[+x] || ''); return ''; }).trim();
      return rest || refs.filter(Boolean).join(';');
    }
    if (/^\d+$/.test(s)) return GENRES[+s] || '';
    return s;
  }

  /* ---------- ID3v2 ---------- */
  function decText(b, enc) {
    if (enc === 0) return smart(b);
    if (enc === 3) return U8.decode(b);
    if (enc === 2) return U16BE.decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return U16BE.decode(b.subarray(2));
    if (b[0] === 0xff && b[1] === 0xfe) return U16LE.decode(b.subarray(2));
    return U16LE.decode(b);
  }
  function term(b, o, enc) { // 回傳字串結尾位置（不含結束符）
    if (enc === 1 || enc === 2) { for (let i = o; i + 1 < b.length; i += 2) if (!b[i] && !b[i + 1]) return [i, i + 2]; return [b.length, b.length]; }
    for (let i = o; i < b.length; i++) if (!b[i]) return [i, i + 1];
    return [b.length, b.length];
  }
  function unsync(b) { const o = []; for (let i = 0; i < b.length; i++) { o.push(b[i]); if (b[i] === 0xff && b[i + 1] === 0) i++; } return Uint8Array.from(o); }
  const MAP3 = { TT2: 'TIT2', TP1: 'TPE1', TP2: 'TPE2', TAL: 'TALB', TCO: 'TCON', TRK: 'TRCK', TPA: 'TPOS', TYE: 'TYER', ULT: 'USLT', PIC: 'APIC', TLE: 'TLEN', TXX: 'TXXX', SLT: 'SYLT' };
  function id3v2(tag, t) {
    const ver = tag[3], flags = tag[5];
    let b = tag.subarray(10);
    if (flags & 0x80 && ver < 4) b = unsync(b);
    let p = 0;
    if (flags & 0x40) p = ver === 4 ? ss(b, 0) : be32(b, 0) + 4;
    while (p < b.length) {
      let id, size, fl = 0, hl;
      if (ver === 2) { if (p + 6 > b.length) break; id = asc(b, p, 3); size = (b[p + 3] << 16) | (b[p + 4] << 8) | b[p + 5]; hl = 6; }
      else { if (p + 10 > b.length) break; id = asc(b, p, 4); size = ver === 4 ? ss(b, p + 4) : be32(b, p + 4); fl = b[p + 9]; hl = 10; }
      if (!/^[A-Z0-9]{3,4}$/.test(id) || size <= 0) break;
      let d = b.subarray(p + hl, p + hl + size); p += hl + size;
      if (ver === 2) id = MAP3[id] || id;
      if (ver === 4) { if (fl & 0x0c) continue; if (fl & 0x40) d = d.subarray(1); if (fl & 0x02) d = unsync(d); if (fl & 0x01) d = d.subarray(4); } // 壓縮／加密：略過；群組編號多 1 byte
      if (ver === 3) { if (fl & 0xc0) continue; if (fl & 0x20) d = d.subarray(1); }
      try { frame(id, d, t, ver); } catch {}
    }
  }
  function frame(id, d, t, ver) {
    const enc = d[0];
    if (id[0] === 'T' && id !== 'TXXX') {
      const v = clean(decText(d.subarray(1), enc));
      switch (id) {
        case 'TIT2': t.title ||= v; break;
        case 'TPE1': t.artist ||= v; break;
        case 'TPE2': t.albumArtist ||= v; break;
        case 'TALB': t.album ||= v; break;
        case 'TCON': t.genre ||= genre(v.replace(/ \/ /g, ';')); break;
        case 'TRCK': t.track ||= num(v); break;
        case 'TPOS': t.disc ||= num(v); break;
        case 'TYER': case 'TDRC': case 'TDOR': t.year ||= year(v); break;
        case 'TLEN': if (!t.dur && +v) t.dur = +v / 1000; break;
      }
      return;
    }
    if (id === 'TXXX') {
      const [e, n] = term(d, 1, enc); const k = decText(d.subarray(1, e), enc).toUpperCase();
      const v = decText(d.subarray(n), enc).replace(/\0+$/, '');
      if (/LYRICS/.test(k) && !t.lyrics) t.lyrics = v;
      if (k === 'ALBUM ARTIST' || k === 'ALBUMARTIST') t.albumArtist ||= v.trim();
      return;
    }
    if (id === 'APIC') {
      let o = 1, mime;
      if (ver === 2) { const f = asc(d, 1, 3).toLowerCase(); mime = f === 'png' ? 'image/png' : 'image/jpeg'; o = 4; }
      else { const [e, n] = term(d, 1, 0); mime = asc(d, 1, e - 1) || 'image/jpeg'; o = n; }
      const type = d[o]; const [, n2] = term(d, o + 1, enc);
      if (!t.cover || type === 3) t.cover = { data: d.slice(n2), mime: mime.includes('/') ? mime : 'image/' + mime };
      return;
    }
    if (id === 'USLT' && !t.lyrics) { const [, n] = term(d, 4, enc); t.lyrics = decText(d.subarray(n), enc).replace(/\0+$/, ''); return; }
    if (id === 'SYLT' && !t.sylt) {
      if (d[4] !== 2) return; // 只支援毫秒
      let [, o] = term(d, 6, enc); const lines = [];
      while (o < d.length) { const [e, n] = term(d, o, enc); const s = decText(d.subarray(o, e), enc); if (n + 4 > d.length) break; lines.push([be32(d, n) / 1000, s.replace(/^[\r\n]+/, '')]); o = n + 4; }
      if (lines.length) t.sylt = lines;
    }
  }

  /* ---------- Vorbis comment / FLAC picture ---------- */
  function flacPic(b) {
    let o = 4; const ml = be32(b, o); o += 4; const mime = asc(b, o, ml); o += ml;
    const dl = be32(b, o); o += 4 + dl + 16; const len = be32(b, o); o += 4;
    return { type: be32(b, 0), data: b.slice(o, o + len), mime: mime || 'image/jpeg' };
  }
  function b64(s) { const bin = atob(s.replace(/\s+/g, '')); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function vorbis(b, t, o = 0) {
    const vl = le32(b, o); o += 4 + vl; const n = le32(b, o); o += 4;
    for (let i = 0; i < n && o + 4 <= b.length; i++) {
      const l = le32(b, o); o += 4; const s = U8.decode(b.subarray(o, o + l)); o += l;
      const eq = s.indexOf('='); if (eq < 0) continue;
      const k = s.slice(0, eq).toUpperCase(), v = s.slice(eq + 1);
      switch (k) {
        case 'TITLE': t.title ||= v; break;
        case 'ARTIST': t.artist = t.artist ? t.artist + ' / ' + v : v; break;
        case 'ALBUMARTIST': case 'ALBUM ARTIST': t.albumArtist ||= v; break;
        case 'ALBUM': t.album ||= v; break;
        case 'GENRE': t.genre = t.genre ? t.genre + ';' + v : v; break;
        case 'DATE': case 'YEAR': t.year ||= year(v); break;
        case 'TRACKNUMBER': t.track ||= num(v); break;
        case 'DISCNUMBER': t.disc ||= num(v); break;
        case 'LYRICS': case 'UNSYNCEDLYRICS': case 'UNSYNCED LYRICS': t.lyrics ||= v; break;
        case 'METADATA_BLOCK_PICTURE': try { const p = flacPic(b64(v)); if (!t.cover || p.type === 3) t.cover = p; } catch {} break;
        case 'COVERART': try { t.cover ||= { data: b64(v), mime: 'image/jpeg' }; } catch {} break;
      }
    }
  }

  async function flac(src, o, t) {
    o += 4;
    for (let guard = 0; guard < 128; guard++) {
      const h = await src.read(o, 4); if (h.length < 4) break;
      const last = h[0] & 0x80, type = h[0] & 0x7f, len = (h[1] << 16) | (h[2] << 8) | h[3];
      if (type === 0 || type === 4 || type === 6) {
        const b = await src.read(o + 4, len);
        if (type === 0) {
          const sr = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4);
          const bits = (((b[12] & 1) << 4) | (b[13] >> 4)) + 1;
          const total = (b[13] & 0x0f) * 2 ** 32 + be32(b, 14);
          t.sr = sr; t.bits = bits; if (sr && total) t.dur = total / sr;
        } else if (type === 4) vorbis(b, t);
        else { const p = flacPic(b); if (!t.cover || p.type === 3) t.cover = p; }
      }
      o += 4 + len; if (last) break;
    }
    t.codec = 'FLAC';
  }

  /* ---------- Ogg ---------- */
  async function ogg(src, t) {
    let o = 0; const packets = []; let cur = []; let curLen = 0;
    for (let guard = 0; guard < 4000 && packets.length < 2; guard++) {
      const h = await src.read(o, 27); if (h.length < 27 || asc(h, 0, 4) !== 'OggS') break;
      const ns = h[26]; const lace = await src.read(o + 27, ns); let dataOff = o + 27 + ns, total = 0;
      for (let i = 0; i < ns; i++) total += lace[i];
      const data = await src.read(dataOff, total); let p = 0;
      for (let i = 0; i < ns; i++) {
        const l = lace[i]; cur.push(data.subarray(p, p + l)); curLen += l; p += l;
        if (l < 255) { const pk = new Uint8Array(curLen); let q = 0; for (const c of cur) { pk.set(c, q); q += c.length; } packets.push(pk); cur = []; curLen = 0; if (packets.length >= 2) break; }
      }
      if (curLen > 24e6) break;
      o = dataOff + total;
    }
    const [id, cm] = packets; let rate = 0, pre = 0;
    if (id && asc(id, 0, 8) === 'OpusHead') { rate = 48000; pre = le16(id, 10); t.codec = 'Opus'; t.sr = le32(id, 12) || 48000; if (cm) vorbis(cm, t, 8); }
    else if (id && asc(id, 1, 6) === 'vorbis') { rate = le32(id, 12); t.sr = rate; t.codec = 'Vorbis'; if (cm) vorbis(cm, t, 7); }
    else if (id && asc(id, 1, 4) === 'FLAC') { t.codec = 'FLAC'; if (cm && (cm[0] & 0x7f) === 4) vorbis(cm, t, 4); rate = (id[27] << 12) | (id[28] << 4) | (id[29] >> 4); t.sr = rate; }
    if (rate) { // 最後一頁的 granule
      const n = Math.min(src.size, 65536), tail = await src.read(src.size - n, n);
      for (let i = tail.length - 27; i >= 0; i--) if (tail[i] === 0x4f && asc(tail, i, 4) === 'OggS') {
        if (le32(tail, i + 10) === 0xffffffff) continue; // granule -1：這頁沒有結束的封包，往前找
        const g = le32(tail, i + 6) + le32(tail, i + 10) * 2 ** 32; if (g > 0) t.dur = (g - pre) / rate; break;
      }
    }
  }

  /* ---------- MP4 ---------- */
  async function mp4(src, t) {
    let o = 0, moov = null;
    while (o + 8 <= src.size) {
      const h = await src.read(o, 16); let size = be32(h, 0); const type = asc(h, 4, 4); let hl = 8;
      if (size === 1) { size = be32(h, 8) * 2 ** 32 + be32(h, 12); hl = 16; } else if (size === 0) size = src.size - o;
      if (size < 8) break;
      if (type === 'moov') { moov = await src.read(o + hl, Math.min(size - hl, 64e6)); break; }
      o += size;
    }
    if (!moov) return;
    const kids = (b, s, e, cb) => { let p = s; while (p + 8 <= e) { let sz = be32(b, p); const ty = asc(b, p + 4, 4); let hl = 8; if (sz === 1) { sz = be32(b, p + 12); hl = 16; } if (sz < 8 || p + sz > e) sz = e - p; cb(ty, p + hl, p + sz); p += sz; } };
    const walk = (s, e) => kids(moov, s, e, (ty, a, z) => {
      if (ty === 'mvhd') { const v = moov[a]; const ts = v ? be32(moov, a + 20) : be32(moov, a + 12); const du = v ? be32(moov, a + 24) * 2 ** 32 + be32(moov, a + 28) : be32(moov, a + 16); if (ts) t.dur = du / ts; }
      else if (['trak', 'mdia', 'minf', 'stbl', 'udta'].includes(ty)) walk(a, z);
      else if (ty === 'stsd' && !t.codec) { const et = asc(moov, a + 12, 4); t.codec = et === 'alac' ? 'ALAC' : et === 'mp4a' ? 'AAC' : et === 'fLaC' ? 'FLAC' : et === 'Opus' ? 'Opus' : et === 'ac-3' ? 'AC-3' : et; if (et === 'alac' || et === 'mp4a') { t.sr = (moov[a + 8 + 8 + 24] << 8) | moov[a + 8 + 8 + 25]; t.bits = (moov[a + 8 + 8 + 18] << 8) | moov[a + 8 + 8 + 19]; } }
      else if (ty === 'meta') { const st = asc(moov, a + 4, 4) === 'hdlr' ? a : a + 4; walk(st, z); }
      else if (ty === 'ilst') kids(moov, a, z, (it, ia, iz) => ilst(it, ia, iz));
    });
    const ilst = (it, ia, iz) => {
      let mean = '', name = '';
      kids(moov, ia, iz, (dt, da, dz) => {
        if (dt === 'name') name = U8.decode(moov.subarray(da + 4, dz));
        if (dt === 'mean') mean = U8.decode(moov.subarray(da + 4, dz));
        if (dt !== 'data') return;
        const kind = be32(moov, da) & 0xffffff, d = moov.subarray(da + 8, dz), s = () => U8.decode(d);
        switch (it) {
          case '\xa9nam': t.title ||= s(); break;
          case '\xa9ART': t.artist ||= s(); break;
          case 'aART': t.albumArtist ||= s(); break;
          case '\xa9alb': t.album ||= s(); break;
          case '\xa9gen': t.genre ||= s(); break;
          case 'gnre': t.genre ||= GENRES[((d[0] << 8) | d[1]) - 1] || ''; break;
          case '\xa9day': t.year ||= year(s()); break;
          case 'trkn': t.track ||= (d[2] << 8) | d[3]; break;
          case 'disk': t.disc ||= (d[2] << 8) | d[3]; break;
          case '\xa9lyr': t.lyrics ||= s(); break;
          case 'covr': if (!t.cover) t.cover = { data: d.slice(), mime: kind === 14 ? 'image/png' : 'image/jpeg' }; break;
          case '----': if (/LYRICS/i.test(name)) t.lyrics ||= s(); break;
        }
      });
    };
    walk(0, moov.length);
  }

  /* ---------- ASF / WMA ---------- */
  const G = s => s.replace(/-/g, '').toLowerCase();
  const guid = (b, o) => { const h = x => x.toString(16).padStart(2, '0'); const r = [3, 2, 1, 0, 5, 4, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15]; return r.map(i => h(b[o + i])).join(''); };
  async function asf(src, t) {
    const h = await src.read(0, 30); const hs = le32(h, 16); const b = await src.read(0, Math.min(hs, 32e6));
    let o = 30; const n = le32(h, 24);
    const u16 = (a, l) => U16LE.decode(b.subarray(a, a + l)).replace(/\0+$/, '');
    for (let i = 0; i < n && o + 24 <= b.length; i++) {
      const g = guid(b, o), sz = le32(b, o + 16);
      if (g === G('75B22633-668E-11CF-A6D9-00AA0062CE6C')) {
        const L = [0, 1, 2, 3, 4].map(k => le16(b, o + 24 + k * 2)); let p = o + 34;
        t.title ||= u16(p, L[0]); p += L[0]; t.artist ||= u16(p, L[1]);
      } else if (g === G('D2D0A440-E307-11D2-97F0-00A0C95EA850')) {
        let p = o + 24; const c = le16(b, p); p += 2;
        for (let k = 0; k < c; k++) {
          const nl = le16(b, p); const nm = u16(p + 2, nl); p += 2 + nl; const vt = le16(b, p), vl = le16(b, p + 2); p += 4;
          const v = vt === 0 ? u16(p, vl) : vt === 3 ? String(le32(b, p)) : vt === 5 ? String(le16(b, p)) : '';
          switch (nm) {
            case 'WM/AlbumTitle': t.album ||= v; break;
            case 'WM/AlbumArtist': t.albumArtist ||= v; break;
            case 'WM/Genre': t.genre ||= v; break;
            case 'WM/Year': t.year ||= year(v); break;
            case 'WM/TrackNumber': t.track ||= num(v); break;
            case 'WM/Track': t.track ||= num(v) + 1; break;
            case 'WM/PartOfSet': t.disc ||= num(v); break;
            case 'WM/Lyrics': t.lyrics ||= v; break;
            case 'WM/Picture': if (vt === 1 && !t.cover) {
              let q = p + 1; const dl = le32(b, q); q += 4; let e = q; while (e + 1 < p + vl && (b[e] || b[e + 1])) e += 2; const mime = U16LE.decode(b.subarray(q, e)); q = e + 2;
              e = q; while (e + 1 < p + vl && (b[e] || b[e + 1])) e += 2; q = e + 2; t.cover = { data: b.slice(q, q + dl), mime: mime || 'image/jpeg' };
            } break;
          }
          p += vl;
        }
      } else if (g === G('8CABDCA1-A947-11CF-8EE4-00C00C205365')) {
        const play = le32(b, o + 64) + le32(b, o + 68) * 2 ** 32, pre = le32(b, o + 80);
        if (play) t.dur = play / 1e7 - pre / 1000;
      }
      if (!sz) break; o += sz;
    }
    t.codec = 'WMA';
  }

  /* ---------- APEv2 / ID3v1（檔尾） ---------- */
  async function tail(src, t) {
    if (src.size < 160) return;
    const end = await src.read(src.size - 160, 160);
    let apeEnd = src.size;
    if (asc(end, 32, 3) === 'TAG') {
      apeEnd = src.size - 128;
      const v1 = end.subarray(32); const s = (a, l) => { let b = v1.subarray(a, a + l); const z = b.indexOf(0); if (z >= 0) b = b.subarray(0, z); return clean(smart(b)); }; // 先切掉 NUL 後面的垃圾再解碼，Big5／GBK 才不會整串解錯
      t.title ||= s(3, 30); t.artist ||= s(33, 30); t.album ||= s(63, 30); t.year ||= year(s(93, 4));
      if (!v1[125] && v1[126]) t.track ||= v1[126]; if (!t.genre && v1[127] < GENRES.length) t.genre = GENRES[v1[127]];
    }
    const f = await src.read(apeEnd - 32, 32);
    if (asc(f, 0, 8) !== 'APETAGEX') return;
    const size = le32(f, 12), n = le32(f, 16); const b = await src.read(apeEnd - size, size - 32);
    let o = 0;
    for (let i = 0; i < n && o + 8 < b.length; i++) {
      const vl = le32(b, o), fl = le32(b, o + 4); o += 8; let e = o; while (b[e]) e++; const k = asc(b, o, e - o).toLowerCase(); o = e + 1;
      const d = b.subarray(o, o + vl); o += vl;
      if ((fl >> 1 & 3) === 1) { if (k.startsWith('cover art') && (!t.cover || k.includes('front'))) { let z = 0; while (d[z]) z++; const data = d.slice(z + 1); t.cover = { data, mime: data[0] === 0x89 ? 'image/png' : 'image/jpeg' }; } continue; }
      const v = U8.decode(d).replace(/\0/g, ' / ');
      switch (k) {
        case 'title': t.title ||= v; break; case 'artist': t.artist ||= v; break;
        case 'album': t.album ||= v; break; case 'album artist': case 'albumartist': t.albumArtist ||= v; break;
        case 'genre': t.genre ||= v; break; case 'year': t.year ||= year(v); break;
        case 'track': t.track ||= num(v); break; case 'disc': t.disc ||= num(v); break;
        case 'lyrics': case 'unsyncedlyrics': t.lyrics ||= v; break;
      }
    }
  }

  /* ---------- MP3 長度 ---------- */
  const BR = { 1: [[0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]], 2: [[0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]] };
  async function mp3(src, o, t) {
    const b = await src.read(o, 65536);
    for (let i = 0; i + 4 < b.length; i++) {
      if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) continue;
      const vb = (b[i + 1] >> 3) & 3, lb = (b[i + 1] >> 1) & 3, bi = b[i + 2] >> 4, si = (b[i + 2] >> 2) & 3;
      if (vb === 1 || lb === 0 || bi === 0 || bi === 15 || si === 3) continue;
      const v1 = vb === 3, layer = 4 - lb, sr = [44100, 48000, 32000][si] / (v1 ? 1 : vb === 2 ? 2 : 4);
      const kbps = BR[v1 ? 1 : 2][v1 ? layer - 1 : layer === 1 ? 0 : 1][bi];
      const spf = layer === 1 ? 384 : layer === 2 || v1 ? 1152 : 576; const mono = (b[i + 3] >> 6) === 3;
      const pad = (b[i + 2] >> 1) & 1, flen = layer === 1 ? ((12 * kbps * 1000 / sr) | 0) * 4 + pad * 4 : ((spf / 8 * kbps * 1000 / sr) | 0) + pad;
      if (flen < 21) continue;
      const j = i + flen; if (j + 1 < b.length && !(b[j] === 0xff && (b[j + 1] & 0xe0) === 0xe0)) continue; // 下一個 frame 也要對得上，避免把雜訊當成 MP3
      const side = v1 ? (mono ? 17 : 32) : (mono ? 9 : 17);
      const x = i + 4 + side; const tag = asc(b, x, 4);
      t.sr = sr; t.codec = layer === 3 ? 'MP3' : 'MP' + layer;
      if ((tag === 'Xing' || tag === 'Info') && (b[x + 7] & 1)) { t.dur = be32(b, x + 8) * spf / sr; return; }
      if (asc(b, i + 36, 4) === 'VBRI') { t.dur = be32(b, i + 36 + 14) * spf / sr; return; }
      if (!t.dur) t.dur = (src.size - o - i) * 8 / (kbps * 1000);
      return;
    }
  }

  /* ---------- RIFF/WAV、AIFF ---------- */
  async function riff(src, t, bigEndian) {
    let o = 12; const r32 = bigEndian ? be32 : le32;
    let byteRate = 0, dataSize = 0;
    while (o + 8 <= src.size) {
      const h = await src.read(o, 8); const id = asc(h, 0, 4), sz = r32(h, 4);
      if (id === 'fmt ') { const f = await src.read(o + 8, 16); t.sr = le32(f, 4); byteRate = le32(f, 8); t.bits = le16(f, 14); t.codec = le16(f, 0) === 3 ? 'PCM float' : 'PCM'; }
      else if (id === 'COMM') { const f = await src.read(o + 8, 18); const frames = be32(f, 2); t.bits = (f[6] << 8) | f[7]; const e = ((f[8] & 0x7f) << 8) | f[9]; const m = be32(f, 10) * 2 ** 32 + be32(f, 14); const sr = Math.round(m * 2 ** (e - 16383 - 63)); t.sr = sr; if (sr) t.dur = frames / sr; t.codec = 'AIFF'; }
      else if (id === 'data') dataSize = sz;
      else if (id === 'LIST' && sz < 1e6) {
        const d = await src.read(o + 8, sz);
        if (asc(d, 0, 4) === 'INFO') { let p = 4; while (p + 8 <= d.length) { const k = asc(d, p, 4), l = le32(d, p + 4); const v = clean(smart(d.subarray(p + 8, p + 8 + l))); ({ INAM: () => t.title ||= v, IART: () => t.artist ||= v, IPRD: () => t.album ||= v, IGNR: () => t.genre ||= v, ICRD: () => t.year ||= year(v), ITRK: () => t.track ||= num(v), IPRT: () => t.track ||= num(v) })[k]?.(); p += 8 + l + (l & 1); } }
      } else if ((id === 'id3 ' || id === 'ID3 ') && sz < 64e6) { const d = await src.read(o + 8, sz); if (asc(d, 0, 3) === 'ID3') id3v2(d, t); }
      o += 8 + sz + (sz & 1);
    }
    if (byteRate && dataSize && !t.dur) t.dur = dataSize / byteRate;
  }

  async function id3At(src, o, t) {
    const h = await src.read(o, 10); if (asc(h, 0, 3) !== 'ID3') return 0;
    const size = ss(h, 6) + 10 + (h[5] & 0x10 ? 10 : 0);
    id3v2(await src.read(o, size), t); return size;
  }

  async function parse(src) {
    const t = {};
    const h = await src.read(0, 64);
    let o = 0;
    if (asc(h, 0, 3) === 'ID3') { o = await id3At(src, 0, t); }
    const m = await src.read(o, 16), m4 = asc(m, 0, 4);
    try {
      if (m4 === 'fLaC') await flac(src, o, t);
      else if (m4 === 'OggS') await ogg(src, t);
      else if (asc(m, 4, 4) === 'ftyp') await mp4(src, t);
      else if (guid(m, 0) === G('75B22630-668E-11CF-A6D9-00AA0062CE6C')) await asf(src, t);
      else if (m4 === 'RIFF' && asc(m, 8, 4) === 'WAVE') await riff(src, t, false);
      else if (m4 === 'FORM' && /^AIF[FC]$/.test(asc(m, 8, 4))) await riff(src, t, true);
      else if (m4 === 'DSD ') { const p = await src.read(20, 8); const mp = le32(p, 0) + le32(p, 4) * 2 ** 32; const f = await src.read(28, 52); if (asc(f, 0, 4) === 'fmt ') { t.sr = le32(f, 28); const sc = le32(f, 36) + le32(f, 40) * 2 ** 32; if (t.sr) t.dur = sc / t.sr; } if (mp) await id3At(src, mp, t); t.codec = 'DSD'; }
      else if (m4 === 'wvpk') { const rates = [6000, 8000, 9600, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 64000, 88200, 96000, 192000]; const total = le32(m, 12); const f = await src.read(24, 4); const sr = rates[(le32(f, 0) >> 23) & 15]; if (sr && total !== 0xffffffff) { t.dur = total / sr; t.sr = sr; } t.codec = 'WavPack'; }
      else if (m4 === 'MAC ') t.codec = 'APE';
      else if (m4 === 'TTA1') { t.sr = le32(m, 10); const total = le32(m, 14); if (t.sr) t.dur = total / t.sr; t.codec = 'TTA'; }
      else if (m4 === 'MPCK' || asc(m, 0, 3) === 'MP+') t.codec = 'Musepack';
      else if (m4 === 'tBaK') t.codec = 'TAK';
      else if (m[0] === 0x1a && m[1] === 0x45 && m[2] === 0xdf && m[3] === 0xa3) t.codec = 'Matroska';
      else if (m4 === 'caff') t.codec = 'CAF';
      else if (asc(m, 0, 5) === '#!AMR') t.codec = 'AMR';
      else await mp3(src, o, t);
    } catch (e) { /* 壞檔：盡量保留已讀到的 */ }
    try { await tail(src, t); } catch {}
    for (const k of ['title', 'artist', 'album', 'albumArtist', 'genre']) if (t[k]) t[k] = clean(t[k]);
    if (t.genre) t.genre = genre(t.genre);
    return t;
  }

  function fileSource(file) { return { size: file.size, read: (o, n) => file.slice(o, o + n).arrayBuffer().then(b => new Uint8Array(b)) }; }
  return { parse, fileSource, smart };
})();
if (typeof module !== 'undefined') module.exports = Tags;
