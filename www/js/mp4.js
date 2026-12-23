/* BC.mp4: turns a browser's recording into an ordinary MP4, without touching the picture or the sound.

   Safari records in one-second pieces with no length written in the file, so some apps show 0:00 or refuse it. It can also
   write a broken time that makes a one-minute take claim to be 1,988 hours long (WebKit bug 328645). This reads the pieces,
   writes one normal index in front, and leaves the countdown off the front. Nothing is compressed again.
   The countdown goes in two steps: whole pieces are dropped up to the last full picture before it ended, and a start mark
   (an "edit list", which players, Photos and editors follow) skips the second or so that's left.

   plain(blob, skip, wall) -> Promise of { blob, changed, secs, cut, w, h, fps, mbps, gap, gapAt, frozen, silent, quiet, quietAt }
     skip: seconds from the tap to the end of the countdown.  wall: seconds from the tap to Stop, if known; it shows how late
     the camera really started, so the cut never reaches his first word.
     gap: longest time one picture stayed up.  quiet: longest stretch with no sound at all (a dead mic, not a quiet room).
   Anything it doesn't fully understand comes back exactly as it went in, with changed:false. */
(function () {
  "use strict";
  var BC = window.BC = window.BC || {};
  var U32 = 4294967296;
  var TINY = 32;                                        // a packet of sound with nothing in it is 4 to 20 bytes; a quiet room is still 100 or more
  function Odd(why) { this.message = why; }

  // ---------- reading ----------
  function u32(v, p) { return v.getUint32(p); }
  function u64(v, p) { return v.getUint32(p) * U32 + v.getUint32(p + 4); }
  function name(v, p) { return String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3)); }
  function view(blob, a, z) { return blob.slice(a, z).arrayBuffer().then(function (b) { return new DataView(b); }); }
  function kids(v, a, z) {
    var out = [];
    while (a + 8 <= z) {
      var s = u32(v, a), h = 8;
      if (s === 1) { s = u64(v, a + 8); h = 16; }
      if (s < h || a + s > z) throw new Odd("box");
      out.push({ t: name(v, a + 4), a: a, body: a + h, z: a + s });
      a += s;
    }
    return out;
  }
  function one(list, t) { for (var i = 0; i < list.length; i++) if (list[i].t === t) return list[i]; return null; }
  function need(list, t) { var b = one(list, t); if (!b) throw new Odd("no " + t); return b; }
  function inside(v, box, t) { return need(kids(v, box.body, box.z), t); }

  // the file's top level: where each piece is. A piece cut off by a crash is left out.
  async function top(blob) {
    var p = 0, out = [];
    while (p + 8 <= blob.size) {
      var v = await view(blob, p, Math.min(blob.size, p + 16)), s = u32(v, 0), h = 8;
      if (s === 1) { if (v.byteLength < 16) break; s = u64(v, 8); h = 16; }
      if (s === 0) s = blob.size - p;
      if (s < h) throw new Odd("top");
      if (p + s > blob.size) break;
      out.push({ t: name(v, 4), a: p, body: p + h, z: p + s });
      p += s;
    }
    return out;
  }

  function readTracks(v) {
    var moov = kids(v, 0, v.byteLength)[0], list = kids(v, moov.body, moov.z), tracks = {}, order = [];
    list.forEach(function (b) {
      if (b.t !== "trak") return;
      var k = kids(v, b.body, b.z), tk = need(k, "tkhd"), md = need(k, "mdia"), mh = inside(v, md, "mdhd");
      if (one(k, "edts")) throw new Odd("edit list");
      var kind = name(v, inside(v, md, "hdlr").body + 8);
      if (kind !== "vide" && kind !== "soun") throw new Odd("track " + kind);
      var id = u32(v, tk.body + (v.getUint8(tk.body) ? 20 : 12));
      // an upright iPhone file is stored lying down with a quarter turn written beside it: report it the way it plays
      var turned = !v.getInt32(tk.z - 44) && !v.getInt32(tk.z - 28) && v.getInt32(tk.z - 40), w = v.getUint16(tk.z - 8), h = v.getUint16(tk.z - 4);
      tracks[id] = { id: id, kind: kind, box: b, scale: u32(v, mh.body + (v.getUint8(mh.body) ? 20 : 12)), def: {}, w: turned ? h : w, h: turned ? w : h };
      order.push(tracks[id]);
    });
    kids(v, need(list, "mvex").body, need(list, "mvex").z).forEach(function (b) {
      if (b.t !== "trex") return;
      var t = tracks[u32(v, b.body + 4)];
      if (t) t.def = { dur: u32(v, b.body + 12), size: u32(v, b.body + 16), flags: u32(v, b.body + 20) };
    });
    var mv = need(list, "mvhd");
    return { v: v, moov: moov, mvhd: mv, scale: u32(v, mv.body + (v.getUint8(mv.body) ? 20 : 12)), tracks: tracks, order: order };
  }

  // one piece: for each track, its start time and its runs of samples
  function readPiece(v, at, mdat, info) {
    var runs = [], bytes = 0;
    kids(v, 8, v.byteLength).forEach(function (tf) {
      if (tf.t !== "traf") return;
      var k = kids(v, tf.body, tf.z), hd = need(k, "tfhd"), f = u32(v, hd.body) & 0xffffff, p = hd.body + 8, tr = info.tracks[u32(v, hd.body + 4)];
      if (!tr) throw new Odd("stray track");
      var d = { dur: tr.def.dur, size: tr.def.size, flags: tr.def.flags }, base = at;
      if (f & 1) { base = u64(v, p); p += 8; }
      if (f & 2) { if (u32(v, p) !== 1) throw new Odd("sample description"); p += 4; }
      if (f & 8) { d.dur = u32(v, p); p += 4; }
      if (f & 0x10) { d.size = u32(v, p); p += 4; }
      if (f & 0x20) d.flags = u32(v, p);
      var td = need(k, "tfdt"), t = (v.getUint8(td.body) ? u64(v, td.body + 4) : u32(v, td.body + 4)) % U32, next = null;
      k.forEach(function (b) {
        if (b.t !== "trun") return;
        var tfl = u32(v, b.body) & 0xffffff, n = u32(v, b.body + 4), q = b.body + 8, first = null, off;
        if (tfl & 1) { off = base + v.getInt32(q); q += 4; } else if (next !== null) off = next; else throw new Odd("no offset");
        if (tfl & 4) { first = u32(v, q); q += 4; }
        var run = { track: tr, off: off - mdat.body, samples: [] }, sum = 0;
        for (var i = 0; i < n; i++) {
          var s = { dur: d.dur, size: d.size, flags: d.flags, shift: 0 };
          if (tfl & 0x100) { s.dur = u32(v, q); q += 4; }
          if (tfl & 0x200) { s.size = u32(v, q); q += 4; }
          if (tfl & 0x400) { s.flags = u32(v, q); q += 4; } else if (!i && first !== null) s.flags = first;
          if (tfl & 0x800) { s.shift = v.getInt32(q); q += 4; }
          s.t = t; t = (t + s.dur) % U32;              // times wrap here, which is what undoes the 1,988-hour fault
          s.key = !(s.flags & 0x10000); sum += s.size;
          run.samples.push(s);
        }
        next = off + sum; bytes += sum;
        if (run.off < 0 || run.off + sum > mdat.z - mdat.body) throw new Odd("outside");
        if (n) runs.push(run);
      });
    });
    if (bytes !== mdat.z - mdat.body) throw new Odd("bytes");
    return { runs: runs, mdat: mdat };
  }
  function firstOf(piece, kind) { for (var i = 0; i < piece.runs.length; i++) if (piece.runs[i].track.kind === kind) return piece.runs[i].samples[0]; return null; }

  // ---------- writing ----------
  function bytes(n) { var b = new Uint8Array(n); return { b: b, v: new DataView(b.buffer) }; }
  function box(t, parts) {
    var n = 8; parts.forEach(function (p) { n += p.byteLength; });
    var o = bytes(n), at = 8; o.v.setUint32(0, n);
    for (var i = 0; i < 4; i++) o.b[4 + i] = t.charCodeAt(i);
    parts.forEach(function (p) { o.b.set(p, at); at += p.byteLength; });
    return o.b;
  }
  function table(t, rows, wide, lead, version) {        // version and flags, any lead numbers, a count, then the rows
    lead = lead || [];
    var o = bytes(8 + lead.length * 4 + rows.length * wide * 4), p = 4; o.b[0] = version || 0;
    lead.forEach(function (x) { o.v.setUint32(p, x); p += 4; });
    o.v.setUint32(p, rows.length); p += 4;
    rows.forEach(function (r) { for (var i = 0; i < wide; i++) { o.v.setUint32(p, (wide > 1 ? r[i] : r) >>> 0); p += 4; } });
    return box(t, [o.b]);
  }
  function runsOf(list) { var out = []; list.forEach(function (x) { var l = out[out.length - 1]; if (l && l[1] === x) l[0]++; else out.push([1, x]); }); return out; }
  function copy(v, b) { return new Uint8Array(v.buffer.slice(v.byteOffset + b.a, v.byteOffset + b.z)); }
  function withLength(v, b, v0, v1, n) {                // a header box with its length filled in
    var c = copy(v, b), d = new DataView(c.buffer), h = b.body - b.a;
    if (d.getUint8(h)) { d.setUint32(h + v1, 0); d.setUint32(h + v1 + 4, n); } else d.setUint32(h + v0, n);
    return c;
  }
  function swap(v, b, change) {                         // a container again, with some of its boxes changed or left out
    return box(b.t, kids(v, b.body, b.z).map(function (k) { var r = change(k); return r === undefined ? copy(v, k) : r; }).filter(Boolean));
  }

  // the start mark: play from here on
  function startAt(info, t, from) {
    var o = bytes(20), n = Math.round(from * t.scale); o.v.setUint32(4, 1); o.v.setUint32(8, Math.round((t.total - n) / t.scale * info.scale)); o.v.setUint32(12, n); o.v.setUint32(16, 65536);
    return box("edts", [box("elst", [o.b])]);
  }
  function join(a, b) { var o = new Uint8Array(a.length + b.length); o.set(a, 0); o.set(b, a.length); return o; }

  function over(t, from) { return !t.n || t.total / t.scale <= from + 0.02; }       // nothing of it left after the start mark
  function moov(info, base, from) {
    var v = info.v, longest = 0;
    info.order.forEach(function (t) { if (!over(t, from)) longest = Math.max(longest, t.total / t.scale - from); });
    return swap(v, info.moov, function (k) {
      if (k.t === "mvex") return null;
      if (k.t === "mvhd") return withLength(v, k, 16, 24, Math.round(longest * info.scale));
      if (k.t !== "trak") return undefined;
      var t = info.order.filter(function (x) { return x.box.a === k.a; })[0];
      if (over(t, from)) return null;
      return swap(v, k, function (b) {
        if (b.t === "tkhd") { var hd = withLength(v, b, 20, 28, Math.round((t.total / t.scale - from) * info.scale)); return from ? join(hd, startAt(info, t, from)) : hd; }
        if (b.t !== "mdia") return undefined;
        return swap(v, b, function (m) {
          if (m.t === "mdhd") return withLength(v, m, 16, 24, t.total);
          if (m.t !== "minf") return undefined;
          return swap(v, m, function (s) {
            if (s.t !== "stbl") return undefined;
            var desc = need(kids(v, s.body, s.z), "stsd"), parts = [copy(v, desc), table("stts", runsOf(t.durs), 2)], sc = [], last = 0;
            if (t.shifts.some(Boolean)) parts.push(table("ctts", runsOf(t.shifts), 2, null, 1));
            if (t.kind === "vide") parts.push(table("stss", t.keys, 1));
            t.chunks.forEach(function (c, i) { if (c.n !== last) { sc.push([i + 1, c.n, 1]); last = c.n; } });
            parts.push(table("stsc", sc, 3), table("stsz", t.sizes, 1, [0]), table("stco", t.chunks.map(function (c) { return c.at + base; }), 1));
            return box("stbl", parts);
          });
        });
      });
    });
  }

  async function rebuild(blob, skip, wall) {
    var list = await top(blob), mv = one(list, "moov");
    if (!mv || !one(list, "moof")) throw new Odd("not in pieces");
    var info = readTracks(await view(blob, mv.a, mv.z)), pieces = [], i, cut = 0;
    for (i = 0; i < list.length; i++) {
      if (list[i].t !== "moof") continue;
      var md = list[i + 1];
      if (!md) break;                                   // the crash came between a piece and its picture
      if (md.t !== "mdat") throw new Odd("order");
      pieces.push(readPiece(await view(blob, list[i].a, list[i].z), list[i].a, md, info));
    }
    var vid = info.order.filter(function (t) { return t.kind === "vide"; }), snd = info.order.filter(function (t) { return t.kind === "soun"; });
    if (vid.length !== 1 || snd.length > 1 || !pieces.length) throw new Odd("tracks");
    vid = vid[0]; snd = snd[0] || null;

    // leave the countdown off: start at the last piece that begins on a full picture before it ended
    var from = 0, start = Infinity, finish = 0;
    pieces.forEach(function (p) { p.runs.forEach(function (r) {
      var l = r.samples[r.samples.length - 1]; start = Math.min(start, r.samples[0].t / r.track.scale); finish = Math.max(finish, (l.t + (l.dur < r.track.scale ? l.dur : 0)) / r.track.scale);
    }); });
    // The camera starts a moment after the tap. What the clock saw and the file doesn't hold is that moment, so take it off.
    var late = !skip ? 0 : wall > 0 && finish > start ? Math.min(0.6, Math.max(0, wall - (finish - start))) : 0.3, want = Math.max(0, skip - late);
    for (i = 0; i < pieces.length; i++) {
      var s0 = firstOf(pieces[i], "vide");
      if (s0 && s0.key && s0.t / vid.scale - start <= want + 0.001 && (!snd || firstOf(pieces[i], "soun"))) from = i;
    }
    pieces = pieces.slice(from);

    info.order.forEach(function (t) { t.n = 0; t.times = []; t.sizes = []; t.shifts = []; t.keys = []; t.chunks = []; t.lastDur = 0; });
    var at = 0, body = [];
    pieces.forEach(function (p) {
      p.runs.forEach(function (r) {
        var t = r.track;
        t.chunks.push({ at: at + r.off, n: r.samples.length });
        r.samples.forEach(function (s) {
          t.n++; t.times.push(s.t); t.sizes.push(s.size); t.shifts.push(s.shift); if (s.key) t.keys.push(t.n); t.lastDur = s.dur;
        });
      });
      body.push(blob.slice(p.mdat.body, p.mdat.z)); at += p.mdat.z - p.mdat.body;
    });
    if (!vid.n || vid.keys[0] !== 1) throw new Odd("no picture");
    if (at + 8 > U32 / 2) throw new Odd("too big");

    // Lengths come from the start times, so a broken length can't survive. The first picture is held to meet the sound.
    var zero = snd && snd.n ? snd.times[0] / snd.scale : vid.times[0] / vid.scale, gap = 0, gapAt = 0, stuck = 0, mark = 0, aim = start + want - zero;
    info.order.forEach(function (t) {
      if (!t.n) return;
      var z = Math.round(zero * t.scale), x = t.times.map(function (y) { return y - z; }), usual = Math.round(t.scale / (t.kind === "vide" ? 30 : 47));
      x[0] = 0; t.durs = [];
      for (var j = 1; j < t.n; j++) {
        if (x[j] - x[j - 1] > 60 * t.scale) throw new Odd("a hole in the times");
        x[j] = Math.max(x[j - 1] + 1, x[j]);
        t.durs.push(x[j] - x[j - 1]);
        if (t.kind === "vide") {
          var held = (x[j] - x[j - 1]) / t.scale;
          if (x[j] / t.scale <= aim + 0.001) mark = x[j] / t.scale;         // the last picture before the countdown ended
          else if (j > 1) { if (held > gap) { gap = held; gapAt = x[j - 1] / t.scale; } if (held > 0.5) stuck += held; }
        }
      }
      t.durs.push(t.lastDur > 0 && t.lastDur < t.scale ? t.lastDur : usual);
      t.total = x[t.n - 1] + t.durs[t.n - 1];
      if (t.kind === "soun") t.x = x;
    });
    if (mark < 0.02 || want <= 0) mark = 0;
    cut = want > 0 ? Math.max(0, zero + mark - start) : 0;

    // a mic that died: packets with nothing in them, or none at all while the picture goes on
    var secs = vid.total / vid.scale, quiet = 0, quietAt = 0, since = -1, heard = snd && snd.n ? snd.total / snd.scale : 0;
    if (heard) for (i = 0; i <= snd.n; i++) {
      var now = i < snd.n ? snd.x[i] / snd.scale : heard;
      if (i < snd.n && snd.sizes[i] < TINY) { if (since < 0) since = now; }
      else if (since >= 0) { var z = i === snd.n ? Math.max(now, secs) : now; if (z - since > quiet) { quiet = z - since; quietAt = since; } since = -1; }
    }
    if (secs - heard > Math.max(quiet, 1.5)) { quiet = secs - heard; quietAt = heard; }

    var ft = bytes(24); [0x6d703432, 0, 0x6d703432, 0x69736f6d, 0x61766331, 0x6d703431].forEach(function (x, k) { ft.v.setUint32(k * 4, x); });
    var ftyp = box("ftyp", [ft.b]), size = moov(info, 0, mark).byteLength, head = bytes(8);
    head.v.setUint32(0, at + 8); head.v.setUint32(4, 0x6d646174);
    var idx = moov(info, ftyp.byteLength + size + 8, mark);
    if (idx.byteLength !== size) throw new Odd("index");
    var sum = function (l) { return l.reduce(function (a, b) { return a + b; }, 0); };
    return {
      blob: new Blob([ftyp, idx, head.b].concat(body), { type: "video/mp4" }), changed: true, cut: cut,
      secs: Math.max(secs, heard) - mark, w: vid.w, h: vid.h, fps: vid.n / Math.max(0.1, secs - stuck), mbps: sum(vid.sizes) * 8 / secs / 1e6, gap: gap, gapAt: Math.max(0, gapAt - mark),
      quiet: quiet, quietAt: Math.max(0, quietAt - mark),
      frozen: heard - secs > 1.5,       // the picture stopped and the sound went on (WebKit bug 315091)
      silent: !snd || over(snd, mark) || sum(snd.sizes) / snd.n < TINY                  // a dead mic packs down to almost nothing
    };
  }

  BC.mp4 = {
    plain: async function (blob, skip, wall) {
      try { return await rebuild(blob, Math.max(0, skip || 0), wall || 0); }
      catch (e) { return { blob: blob, changed: false, cut: 0, why: (e && e.message) || "odd" }; }
    }
  };
})();
