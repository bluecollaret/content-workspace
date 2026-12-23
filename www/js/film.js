/* Film: the front camera behind the teleprompter, so he can read his own note while he records himself.
   Paul, Dec 23: "I would want to be able to see my writing while I am recording", and "we don't want file sizes to screw up".

   What the phone does with the picture is decided here and in js/mp4.js. The words are never in the video.
   Four iPhone faults shape this file (all open on Dec 23, 2026); leave the marked lines as they are:
     A  asking for a TALL picture gives a sideways file, so it asks for a wide one (WebKit bug 323550)
     B  recording that starts later than the tap can lose the mic after about 40 s, so it starts IN the tap and the
        countdown is cut off the front afterwards (325916)
     C  recording without one-second pieces can freeze the picture (315091)
     D  the length written in the file can be wrong or missing (328645): js/mp4.js writes it again */
(function () {
  "use strict";
  var BC = window.BC;
  if (!BC || !BC.prompter || !BC.actions || !BC.store) return;

  var VIDEO_BPS = 12e6, AUDIO_BPS = 128e3;      // measured Dec 23 on his own talking footage: 8 loses a little, past 14 adds nothing you can see
  var TIKTOK_MB = 280;                          // its iPhone app is widely reported to stop at about 287 MB; TikTok doesn't publish it
  var TYPES = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"];
  var WORDS = [["roll", "Roll"], ["tap", "Tap for next"], ["off", "No words"]];
  var MARK = "bcws.film.v1", FLIP = "bcws.film.flip";
  var CUT = "The camera stopped by itself, so the take ended there.";

  var F = null;                                 // the open filming screen
  var lost = null;                              // a take from last time that was never saved
  var downloads = window.claude && window.claude.use ? window.claude.use("downloads").catch(function () { return null; }) : Promise.resolve(null);

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function btn(cls, text, fn) { var b = el("button", "tp-btn " + cls, text); b.type = "button"; b.addEventListener("click", fn); return b; }
  function mmss(s) { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + s % 60; }
  function local(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private window */ } return null; }
  function touch() { return navigator.maxTouchPoints > 0; }
  function titleOf(note) { return String(note.text || "").split("\n").map(function (l) { return l.replace(/^[#`\-*\u2022\u2013\s\d.]+/, "").trim(); }).filter(Boolean)[0] || ""; }
  function slug(s) { return s.replace(/[^A-Za-z0-9 ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 40).replace(/-$/, "").toLowerCase() || "take"; }
  function rolling() { return !!(F && F.rec && F.rec.state === "recording"); }

  // ---------- a copy of the take on this device while it records, so a crash doesn't lose it ----------
  // Each take has its own, kept until he saves it or throws it away, so filming again (or a second tab) can't write over one.
  var backup = (function () {
    var dbp = null, chain = Promise.resolve(), count = {}, kept = {}, over = {}, release = {}, lockName = "bcws-take-";
    function open() {
      return dbp || (dbp = new Promise(function (ok, no) {
        var r = indexedDB.open("bcws-takes", 1);
        r.onupgradeneeded = function () { r.result.createObjectStore("parts"); r.result.createObjectStore("meta"); };
        r.onsuccess = function () { r.result.onclose = r.result.onversionchange = function () { dbp = null; }; ok(r.result); }; r.onerror = function () { no(r.error); };
      }));
    }
    function once(stores, fn, mode) {
      return open().then(function (d) { return new Promise(function (ok, no) {
        var t = d.transaction(stores, mode || "readwrite"), r = fn(t);
        t.oncomplete = function () { ok(r && r.result); }; t.onerror = t.onabort = function () { no(t.error); };
      }); });
    }
    function run(stores, fn, mode) { return once(stores, fn, mode).catch(function () { dbp = null; return once(stores, fn, mode); }); }     // iPhones drop the connection now and then
    function go(fn) { chain = chain.then(fn).catch(function (e) { if (window.console) console.warn("[film] backup", e); }); return chain; }
    function all(id) { return IDBKeyRange.bound([id], [id, []]); }
    function meta(m) { var c = JSON.parse(JSON.stringify(m)); return go(function () { if (!over[c.id]) return run(["meta"], function (t) { t.objectStore("meta").put(c, c.id); }); }); }
    function wipe(id) { return run(["parts", "meta"], function (t) { t.objectStore("parts").delete(all(id)); t.objectStore("meta").delete(id); }); }
    // while a take is open here, another tab leaves it alone
    function hold(id) { try { navigator.locks.request(lockName + id, { ifAvailable: true }, function () { return new Promise(function (k) { release[id] = k; }); }).catch(function () {}); } catch (e) { /* no locks here */ } }
    async function busy() { try { return (await navigator.locks.query()).held.map(function (l) { return l.name; }); } catch (e) { return []; } }
    return {
      hold: hold, kept: function (id) { return kept[id] || 0; },
      begin: function (m) { count[m.id] = 0; hold(m.id); meta(m); },
      note: function (m) { meta(m); },
      add: function (m, blob) {
        var id = m.id, i = count[id]++;
        go(async function () {
          if (over[id] || m.nocopy) return;
          try { var b = await blob.arrayBuffer(); await run(["parts"], function (t) { t.objectStore("parts").put(b, [id, i]); }); kept[id] = (kept[id] || 0) + b.byteLength; }
          catch (e) { m.nocopy = true; if (!i) await wipe(id); throw e; }        // full: what's there so far still plays, so stop adding to it
        });
      },
      clear: function (id) { over[id] = true; if (release[id]) release[id](); return go(function () { return wipe(id); }); },
      find: async function () {
        try {
          var metas = (await run(["meta"], function (t) { return t.objectStore("meta").getAll(); }, "readonly") || []).sort(function (x, y) { return x.at < y.at ? 1 : -1; }), mine = await busy();
          for (var k = 0; k < metas.length; k++) {
            var m = metas[k], parts = [], n = 0;
            if (over[m.id] || mine.indexOf(lockName + m.id) >= 0) continue;
            if (m.saved) { await wipe(m.id); continue; }                         // he has it already
            var keys = await run(["parts"], function (t) { return t.objectStore("parts").getAllKeys(all(m.id)); }, "readonly") || [];
            for (var i = 0; i < keys.length && keys[i][1] === i; i++) {          // one second at a time, so a long take doesn't fill the phone's memory
              var b = new Blob([await run(["parts"], (function (key) { return function (t) { return t.objectStore("parts").get(key); }; })(keys[i]), "readonly")]);
              n += b.size; parts.push(b);
            }
            if (n >= 2e4) return { take: m, blob: new Blob(parts, { type: m.type || "video/mp4" }) };
            if (Date.now() - new Date(m.at) > 6e5) await wipe(m.id);             // only the file's opening line, no picture
          }
        } catch (e) { /* no storage here */ }
        return null;
      }
    };
  })();

  // ---------- open ----------
  function open(note, opts) {
    opts = opts || {};
    var shelf = note.shelf || "thoughts", hasWords = String(note.text || "").split("\n").some(function (l) { return l.replace(/^#+\s*$/, "").trim(); });
    F = { note: note, shelf: shelf, hasWords: hasWords, phase: "idle", stream: null, rec: null, take: null, asking: 0, said: "", saidT: 0, sure: "", url: "", nudged: false, ask: !!opts.ask };
    BC.prompter.open(note.id, {
      key: "film",
      defaults: { nearLens: true, sizeNarrow: 30, sizeWide: 44, countdown: 3, clock: false, by: { scripts: "roll", outlines: "tap", thoughts: "tap" } },
      // his choice of how the words move is kept for each shelf; the reader's own settings for these don't apply here
      settle: function (d, o) {
        var by = o.by && typeof o.by === "object" ? o.by : {}, now = {};
        ["scripts", "outlines", "thoughts"].forEach(function (s) { now[s] = WORDS.some(function (w) { return w[0] === by[s]; }) ? by[s] : s === "scripts" ? "roll" : "tap"; });
        d.by = now; d.nearLens = true; d.mirror = false; d.margin = d.spacing = 0; d.clock = false; d.readingLine = true; d.stepMode = now[shelf] === "tap";
        return d;
      },
      headsAreStops: function (set) { return !!set.by && set.by[shelf] === "tap"; },
      side: side, column: column, build: build, opened: opened, paint: paint, moved: moved, tap: tap, keys: keys, pieces: pieces, leave: leave, closed: closed
    });
    if (!document.getElementById("tp-overlay")) F = null;
  }
  function words() { return !F.hasWords ? "off" : F.c.set().by[F.shelf]; }

  // Upright: the lens is above the words. On its side: whichever end the lens is at. An iPad's lens can be anywhere, so he says.
  function side(tablet, wide) {
    if (tablet) return "";
    if (!wide) return "top";
    var a = window.screen && screen.orientation && typeof screen.orientation.angle === "number" ? screen.orientation.angle : (window.orientation || 0);
    return (a + 360) % 360 === 270 ? "right" : "left";
  }
  // About three words a line: any wider and people watching can see his eyes move.
  function column(size, W, tablet, cam) { return Math.round(tablet ? Math.min(W * 0.6, size * 10 + 28) : cam === "top" ? size * 9 + 28 : Math.min(size * 8 + 28, W * 0.42)); }

  // One tap, one thing to say. A sentence longer than three lines is cut where he'd take a breath: after a comma, else before
  // a joining word, else wherever keeps the pieces even.
  var JOIN = /^(and|but|so|because|which|that|when|where|if|or|then|who|while|until|unless|than|instead)$/i, LINK = /^(to|for|with|in|on|at|from|into|like|as|before|after|about|is|are|was)$/i;
  // Words that are said in one breath stay together: "6 x 800", "52.5 miles", "4:35 per mile", a first and last name.
  function glued(a, b) {
    return /^[x\u00d7]$/i.test(a) || /^[x\u00d7]$/i.test(b) || /^per$/i.test(a) || /^[~$(]*\d[\d,.:\/\u2013-]*[k%]?$/i.test(a) && !/[,.:]$/.test(a) && !JOIN.test(b) ? 7
      : /^(a|an|the|my|your|his|her|their|our)$/i.test(a) || /^[A-Z][a-z]+$/.test(a) && /^[A-Z][a-z]/.test(b) ? 2 : 0;
  }
  function pieces(words, lines) {
    var out = [], room = lines.max || 3;                 // on its side with big text, fewer lines fit
    while (words.length > 1 && lines(words) > room) {
      var n = words.length, goal = n / Math.ceil(lines(words) / room), best = 1, top = -99;
      for (var i = 1; i < n && (i === 1 || lines(words.slice(0, i)) <= room); i++) {
        var end = words[i - 1].replace(/["'\u201d\u2019]+$/, ""), sc = -glued(words[i - 1], words[i]) + -4 * Math.abs(i - goal) / goal + (/[,;:\u2014\u2013)]$/.test(end) || end === "-" ? 3 : JOIN.test(words[i]) ? 2 : LINK.test(words[i]) ? 1 : 0) - (i < 3 ? 4 : 0) - (n - i < 3 ? 4 : 0);
        if (sc >= top) { top = sc; best = i; }
      }
      out.push(words.slice(0, best)); words = words.slice(best);
    }
    out.push(words);
    return out;
  }

  function build(ov, c) {
    F.c = c; F.ov = ov;
    var v = F.live = el("video", "film-live"); v.muted = true; v.setAttribute("playsinline", ""); v.setAttribute("autoplay", ""); v.setAttribute("aria-label", "You, as the camera sees you");
    ov.insertBefore(v, ov.firstChild);

    var foot = F.foot = el("div", "film-foot tp-ui");
    F.pick = el("div", "film-pick"); F.pick.setAttribute("role", "group"); F.pick.setAttribute("aria-label", "How your words move");
    WORDS.forEach(function (w) {
      var b = btn("film-word", w[1], function () { var by = Object.assign({}, c.set().by); by[F.shelf] = w[0]; c.patch({ by: by }); c.refill(); });
      b.setAttribute("data-w", w[0]); F.pick.appendChild(b);
    });
    F.line = el("div", "film-line"); F.line.setAttribute("role", "status");
    var row = el("div", "film-row");
    F.left = btn("film-side", "Close", function () { if (rolling()) nudge(-1); else c.close(); });
    F.recB = el("button", "film-rec"); F.recB.type = "button"; F.recB.appendChild(el("i")); F.recB.addEventListener("click", record);
    F.right = btn("film-side", "Settings", function () { if (rolling()) nudge(1); else c.sheet(); });
    row.appendChild(F.left); row.appendChild(F.recB); row.appendChild(F.right);
    foot.appendChild(F.pick); foot.appendChild(F.line); foot.appendChild(row); ov.appendChild(foot);

    var card = F.card = el("div", "film-card tp-ui tp-scroll"); card.hidden = true; ov.appendChild(card);
    var rev = F.rev = el("div", "film-rev tp-ui tp-scroll"); rev.hidden = true; ov.appendChild(rev);
    // the settings that make no sense here are hidden in css/film.css; the sheet sits above everything
    ov.appendChild(ov.querySelector(".tp-scrim"));
  }
  function opened() {
    F.c.wake();
    if (lost) { offerLost(); return; }
    if (F.ask) { off("Almost there", "Tap to turn the camera on. This time it should stay on.", "Turn the camera on"); return; }
    camera();
  }
  function say(t) { if (F) { F.said = t; F.saidT = Date.now() + 1800; } }

  function read(h) { h.tabIndex = -1; try { h.focus({ preventScroll: true }); } catch (e) { /* old browser */ } }      // VoiceOver reads it out

  // Losing something takes two taps, and a shaky double tap doesn't count as two. It goes back to normal by itself.
  function sure(which) {
    if (F.sure === which) return Date.now() - F.sureAt > 700;
    clearTimeout(F.sureT); F.sure = which; F.sureAt = Date.now(); var f = F; F.sureT = setTimeout(function () { if (F === f) unsure(); }, 6000);
    label(); return false;
  }
  function unsure() { clearTimeout(F.sureT); F.sure = ""; label(); }
  function label() {
    if (F.toss) put(F.toss, F.sure === "lost" ? "Tap again to throw it away" : "Throw it away");
    if (!F.again) return;
    var t = F.sent ? "Tap again if you have it" : "Tap again to lose this one";
    put(F.again, F.sure === "again" ? t : F.saved ? "Film another" : "Film it again"); put(F.shut, F.sure === "shut" ? t : F.saved ? "Done" : "Close");
  }

  // ---------- cards: one message, one gold button ----------
  function cardUp(title, text, buttons) {
    var h = el("div", "film-h", title); F.card.textContent = ""; F.card.appendChild(h); F.card.appendChild(el("div", "film-p", text));
    buttons.forEach(function (b, i) { F.card.appendChild(btn(i ? "film-plain" : "film-gold", b[0], b[1])); });
    F.card.hidden = false; F.card.scrollTop = 0; F.foot.hidden = true; F.ov.classList.add("film-carded"); read(h);
  }
  function cardDown() { F.card.hidden = true; F.foot.hidden = false; F.ov.classList.remove("film-carded"); }
  function off(title, text, again) {
    F.phase = "off";
    cardUp(title, text, (again ? [[again, function () { F.c.wake(); camera(); }]] : []).concat([["Just show the words", function () { var id = F.note.id; F.c.close(); BC.prompter.open(id); }], ["Close", function () { F.c.close(); }]]));
  }
  function offerLost() {
    F.phase = "lost";
    var t = lost.take, l = lost;
    cardUp("A take didn\u2019t get saved", (t.title ? "\u201c" + t.title.slice(0, 60) + "\u201d, filmed " : "Filmed ") + new Date(t.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) + ". It\u2019s still on this device.", [
      ["Open it", function () { lost = null; cardDown(); backup.hold(t.id); F.take = t; review(l.blob, ""); }],
      ["Not now", function () { lost = null; F.sure = ""; cardDown(); camera(); }],                     // it stays, and is offered again next time
      ["Throw it away", function () { if (!sure("lost")) return; F.sure = ""; lost = null; backup.clear(t.id); cardDown(); camera(); }]
    ]);
    F.toss = F.card.lastChild;
  }

  // ---------- camera ----------
  var SAFARI = "Open the Workspace in Safari on your iPhone. The camera doesn\u2019t work inside the Claude app.";
  function inApp() { var c = window.Capacitor; return !!(c && typeof c.isNativePlatform === "function" && c.isNativePlatform()); }   // the iPhone and iPad app
  async function camera() {
    var f = F, mine = f.asking = Date.now() + Math.random();       // only the newest ask counts; an older one that answers late is shut off
    cardDown(); letGo(); f.phase = "opening"; f.toss = null; paint();
    var md = navigator.mediaDevices, got, wide = local(FLIP) !== "1";
    if (!md || !md.getUserMedia || !window.MediaRecorder) { f.asking = 0; off("No camera here", inApp() ? "This version of the app can\u2019t film yet. Update it in TestFlight." : SAFARI); return; }
    local(MARK, JSON.stringify({ note: f.note.id, at: Date.now() }));        // allowing the camera reloads the Claude page: this brings him back here
    try {
      got = await md.getUserMedia({                                         // fault A: wide on purpose, an iPhone held upright then records upright
        video: { facingMode: "user", width: { ideal: wide ? 1920 : 1080 }, height: { ideal: wide ? 1080 : 1920 }, frameRate: { ideal: 30 } },
        audio: { echoCancellation: false }                                  // the plain mic, not the phone-call one
      });
    } catch (e) {
      if (F !== f || f.asking !== mine) return;
      f.asking = 0;
      if (e && e.name === "NotFoundError") off("No camera found", "This device doesn\u2019t have one the app can use.");
      else if (e && e.name === "NotReadableError") off("Something else has the camera", "Close the other app or end the call, then try again.", "Try again");
      else off("The camera is off", "If you just tapped Allow, tap the gold button once more.\n\n" + (inApp() ? "If it stays off, open Settings on your iPhone, find BCET Workspace, and turn on Camera and Microphone." : "If it stays off, o" + SAFARI.slice(1)), "Turn the camera on");
      return;
    }
    if (F !== f || f.asking !== mine) { got.getTracks().forEach(function (t) { t.stop(); }); return; }
    local(MARK, null); f.asking = 0; f.stream = got; f.phase = "ready"; f.readyAt = Date.now();
    f.live.srcObject = got; var p = f.live.play(); if (p && p.catch) p.catch(function () { /* autoplay does it */ });
    got.getTracks().forEach(function (t) {
      t.onended = function () { if (F === f && f.stream === got) { if (rolling()) stop(CUT); else if (f.phase === "ready") f.nudged = false; } };
      t.onmute = function () { setTimeout(function () { if (F === f && t.muted && t.readyState === "live") stop("A call or another app took the mic or camera, so the take ended there."); }, 1200); };
    });
    paint();
  }
  function tracks(kind) { return F.stream ? F.stream.getTracks().filter(function (t) { return !kind || t.kind === kind; }) : []; }
  function healthy() { return tracks().length > 1 && tracks().every(function (t) { return t.readyState === "live" && !t.muted; }); }
  function letGo() { tracks().forEach(function (t) { t.onended = t.onmute = null; t.stop(); }); F.stream = null; F.live.srcObject = null; }
  function micName() { var t = tracks("audio")[0], n = t && t.label || ""; return !n || /iphone|ipad|built-?in|default|macbook|mock|fake/i.test(n) ? "" : n.length > 26 ? n.slice(0, 25) + "\u2026" : n; }

  // ---------- record ----------
  function record() {
    if (!F) return;
    F.c.wake();
    if (rolling()) { if (performance.now() - F.t0 < 450) return; if (F.c.mode() === "count") cancel(); else stop(); return; }      // the second half of a double tap isn't Stop
    if (F.phase !== "ready") return;
    // after a call the mic can stay dead: open it fresh once, then let him record with a warning
    if (!healthy() && (!F.nudged || tracks().some(function (t) { return t.readyState !== "live"; }))) { F.nudged = true; camera(); say("Restarting the camera. Tap record again."); return; }
    if (healthy()) F.nudged = false;
    var type = TYPES.filter(function (t) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t); })[0], rec;
    // a full picture every second: Safari does it anyway, Chrome hands over nothing between them, so the crash copy and the cut need it
    try { rec = new MediaRecorder(F.stream, Object.assign({ videoBitsPerSecond: VIDEO_BPS, audioBitsPerSecond: AUDIO_BPS, videoKeyFrameIntervalDuration: 1000 }, type ? { mimeType: type } : {})); }
    catch (e) { off("This browser can\u2019t record", "Open the Workspace in Safari on your iPhone."); return; }
    var f = F, take = { id: "t" + Date.now(), note: f.note.id, title: titleOf(f.note), at: new Date().toISOString(), skip: 0, wide: local(FLIP) !== "1", upright: innerHeight > innerWidth, dead: !healthy(), type: type || "" }, chunks = [];
    f.bytes = 0;
    f.why = ""; f.dropped = false;
    rec.ondataavailable = function (e) { if (e.data && e.data.size && !take.gone) { chunks.push(e.data); f.bytes += e.data.size; backup.add(take, e.data); } };
    rec.onstop = function () {
      if (take.gone || F !== f) return;
      if (!f.ending) ended(CUT);                                            // it stopped without being asked
      review(new Blob(chunks, { type: rec.mimeType || type || "video/mp4" }), f.why);
    };
    rec.onerror = function () { if (F === f) stop(CUT); };
    try { rec.start(1000); }                                                // faults B and C: here, in the tap, in one-second pieces
    catch (e) { camera(); say("The camera dropped out. Tap record again."); return; }
    f.rec = rec; f.take = take; f.t0 = performance.now(); f.ending = false; f.phase = "rec"; f.turned = false;
    backup.begin(take);
    f.c.start();                                                            // the countdown runs on top; it's cut off afterwards
    paint();
  }
  // the reader moved on: when the countdown gives way to the words, that's where the take begins
  function moved(m, was) {
    if (F && was === "count" && m === "play" && F.take && rolling()) { F.take.skip = Math.max(0, (performance.now() - F.t0) / 1000 - 0.1); backup.note(F.take); }
  }
  function cancel() {
    var t = F.take; t.gone = true; F.take = null; var r = F.rec; F.rec = null; F.phase = "ready"; try { r.stop(); } catch (e) { /* already stopped */ }
    backup.clear(t.id); F.c.top(); paint();
  }
  function stop(why) {
    if (!rolling()) return;
    if (F.c.mode() === "count" && !why) { cancel(); return; }
    ended(why); F.rec.stop();
  }
  function ended(why) { F.ending = true; F.take.wall = (performance.now() - F.t0) / 1000; F.why = why || (F.take.dead ? "A call or another app had the mic or camera. Check this take before you keep it." : ""); F.phase = "working"; F.c.top(); paint(); }

  // ---------- while filming ----------
  function nudge(n) {                                                       // the two buttons beside Stop
    if (words() === "roll") { F.c.speed(n); say(F.c.wpm() + " words a minute"); } else F.c.jump(n);
    paint();
  }
  function tap() {
    if (!F || F.phase === "off" || F.phase === "lost" || F.phase === "review" || F.phase === "working") return;
    F.c.wake();
    if (!rolling()) { say("Tap the red button to record"); paint(); return; }
    var m = F.c.mode(), w = words();
    if (m === "count" || w === "off") return;
    if (w === "tap") F.c.jump(1); else if (m === "play") F.c.go("pause"); else if (m === "pause") F.c.go("play");
    paint();
  }
  function keys(k) {
    var a = document.activeElement;
    if (F.phase !== "ready" && F.phase !== "rec") return false;
    if (F.c.mode() === "count" && /^(Arrow|Page)/.test(k)) return true;                    // the words haven't started: a clicker can't skip the first one
    if ((k === " " || k === "Spacebar" || k === "Enter") && a && a.tagName === "BUTTON" && F.ov.contains(a)) return false;      // he tabbed to a button: that's what he means
    if (k === " " || k === "Spacebar" || k === "Enter" || k === "k" || k === "K") { if (rolling()) tap(); else record(); return true; }
    if (k === "ArrowRight" || k === "ArrowDown" || k === "PageDown") { F.c.jump(1); return true; }
    if (k === "ArrowLeft" || k === "ArrowUp" || k === "PageUp") { F.c.jump(-1); return true; }
    return false;
  }
  function put(n, t) { if (n.textContent !== t) n.textContent = t; }
  function paint() {
    if (!F || !F.foot) return;
    var live = rolling(), w = words(), m = F.c.mode(), count = live && m === "count", ov = F.ov, line = "";
    ov.classList.toggle("film-on", live); ov.classList.toggle("film-nowords", w === "off"); ov.setAttribute("data-phase", F.phase);
    F.pick.hidden = live || !F.hasWords || F.phase === "working";
    for (var i = 0; i < F.pick.children.length; i++) { var b = F.pick.children[i]; b.setAttribute("aria-pressed", b.getAttribute("data-w") === w ? "true" : "false"); }
    put(F.left, !live ? "Close" : w === "roll" ? "Slower" : "Back"); put(F.right, !live ? "Settings" : w === "roll" ? "Faster" : "Next");
    F.left.style.visibility = F.right.style.visibility = (live && (w === "off" || count)) || F.phase === "working" ? "hidden" : "";
    F.recB.disabled = F.phase === "opening" || F.phase === "working"; F.recB.setAttribute("aria-label", count ? "Cancel" : live ? "Stop" : "Record");
    if (F.saidT > Date.now()) line = F.said;
    else if (F.phase === "opening") line = "Starting the camera";
    else if (F.phase === "working") line = "Getting your take ready";
    else if (live) {
      var s = (performance.now() - F.t0) / 1000 - F.take.skip, at = F.c.spot();
      line = count ? "Get ready" : mmss(s) + (F.turned ? "  \u00b7  Keep the phone the way you started" : w === "roll" && m === "pause" ? "  \u00b7  Words paused, still recording" : F.bytes > TIKTOK_MB * 0.88e6 ? "  \u00b7  Getting big for TikTok" : w === "tap" && at[1] > 1 ? "  \u00b7  " + (at[0] + 1) + " of " + at[1] : "");
    } else if (F.phase === "ready") line = micName() ? "Mic: " + micName() : !F.c.awake() && Date.now() - F.readyAt > 1500 ? "For long takes, set Auto-Lock to Never in Settings" : "";
    var talk = live ? "off" : "polite"; if (F.line.getAttribute("aria-live") !== talk) F.line.setAttribute("aria-live", talk);      // no voice counting the seconds into his take
    put(F.line, line);
  }

  // ---------- the take ----------
  async function review(raw, why) {
    var f = F, take = f.take, W = f.rev;
    letGo(); f.rec = null; f.phase = "working"; f.sure = ""; f.saved = f.sent = false; f.toss = null; paint();
    var r = await BC.mp4.plain(raw, take.skip, take.wall);
    if (F !== f || f.take !== take) return;
    f.phase = "review"; f.blob = r.blob; f.foot.hidden = true; paint();
    var ext = /webm/.test(r.blob.type) ? "webm" : "mp4", d = new Date(take.at), two = function (n) { return (n < 10 ? "0" : "") + n; };
    f.file = new File([r.blob], slug(take.title) + "-" + two(d.getMonth() + 1) + two(d.getDate()) + "-" + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()) + "." + ext, { type: r.blob.type || "video/mp4" });
    if (f.url) URL.revokeObjectURL(f.url);
    f.url = URL.createObjectURL(r.blob);

    W.textContent = "";
    var v = el("video", "film-play"); v.controls = true; v.setAttribute("playsinline", ""); v.preload = "auto"; v.src = f.url; W.appendChild(v);
    var box = el("div", "film-facts"), head = el("div", "film-h"), facts = el("div", "film-p"), warn = el("div", "film-warn"); box.appendChild(head); box.appendChild(facts); box.appendChild(warn); W.appendChild(box);
    f.save = btn("film-gold", "Save to this phone", save); if (!touch()) f.save.textContent = "Save the video"; f.saveSays = f.save.textContent;
    f.again = btn("film-plain", "Film it again", function () { if (F.saved || sure("again")) { W.hidden = true; done(); camera(); } });
    f.shut = btn("film-plain", "Close", function () { F.c.close(); });
    var pair = el("div", "film-two"); pair.appendChild(f.again); pair.appendChild(f.shut); box.appendChild(f.save); box.appendChild(pair);
    f.savedLine = el("div", "film-p film-how"); f.savedLine.setAttribute("role", "status"); f.savedLine.hidden = true; box.appendChild(f.savedLine);

    // The check on every take: is this good enough to post? Said in one line, with a reason only when it isn't.
    function judge() {
      var w = v.videoWidth || r.w || 0, h = v.videoHeight || r.h || 0, mb = r.blob.size / 1e6, bad = [], note = [];
      if (why) bad.push(why);
      if (!r.changed) bad.push("This take couldn\u2019t be checked. Play it through before you post.");
      if (r.silent) bad.push("There\u2019s no sound in this take. Check which mic is connected, then film it again.");
      else if (r.quiet > 4) bad.push("The sound cut out at " + mmss(r.quietAt) + ". Check which mic is connected, then film it again.");
      if (r.frozen) bad.push("The picture froze partway and the sound kept going. Film it again.");
      else if (r.gap > 0.7) bad.push("The picture froze for " + (r.gap < 1.6 ? "about a second" : Math.round(r.gap) + " seconds") + " at " + mmss(r.gapAt) + ". Watch that part before you post.");
      if (touch() && take.upright && w > h) {                               // only the player knows which way up it plays, so the setting waits for it
        if (v.videoWidth) local(FLIP, take.wide ? "1" : null);
        bad.push("This one came out sideways. Film it again: the next take uses a different setting.");
      }
      if (w && Math.min(w, h) < 1080) bad.push("The camera gave a smaller picture than full HD, so it\u2019ll look softer.");
      if (r.fps && r.fps < 24) bad.push("The picture is choppy (" + Math.round(r.fps) + " frames a second). More light usually fixes it.");
      if (!r.changed && take.skip > 0.5) note.push("The countdown is still on the front. Trim it when you post.");
      if (mb > TIKTOK_MB) note.push("That\u2019s a big file. If TikTok won\u2019t take it, post it in two parts.");
      put(head, bad.length ? "Check this one" : "Looks good to post");
      put(facts, [mmss(r.secs || (isFinite(v.duration) ? v.duration : 0)), w ? Math.min(w, h) >= 1080 ? "full HD" : Math.min(w, h) + "p" : "", r.fps ? Math.round(r.fps) + " fps" : "", Math.max(1, Math.round(mb)) + " MB"].filter(Boolean).join("  \u00b7  "));
      put(warn, bad.concat(note).join("\n")); warn.hidden = !warn.textContent; f.judged = { w: w, h: h, bad: bad, note: note, r: r };
    }
    v.addEventListener("loadedmetadata", judge);
    // Safari's first Play jumps past the start mark to the next full picture and clips his first word. Asking for the start by name stops that.
    v.addEventListener("loadedmetadata", function () { if (!v.currentTime) v.currentTime = 0.001; }, { once: true });
    v.addEventListener("error", function () { put(head, "Check this one"); put(warn, "This take won\u2019t play here. Save it anyway and check it in Photos."); warn.hidden = false; });
    if (take.nocopy) { f.savedLine.hidden = false; put(f.savedLine, "There\u2019s no safety copy of this one (your phone may be low on space). Save it before you leave."); }
    judge(); W.hidden = false; W.scrollTop = 0; read(head);
  }
  function done() {
    var t = F.take; if (F.url) { URL.revokeObjectURL(F.url); F.url = ""; }
    clearTimeout(F.sureT); F.take = F.blob = F.file = F.again = F.shut = null; F.sure = ""; if (t) backup.clear(t.id);
    F.rev.textContent = ""; F.foot.hidden = false;
  }

  var LATE = {};
  function within(p, ms) { return Promise.race([p, new Promise(function (k) { setTimeout(function () { k(LATE); }, ms); })]); }
  var NO_SAVE = { host_unavailable: 1, unavailable: 1, not_granted: 1, capability_disabled: 1, capability_removed: 1, extension_not_enabled: 1 };
  async function save() {
    var f = F, file = f.file, b = f.save, how = "", err = "", fin = false, here = function () { return F === f && f.file === file; };
    if (!file || b.disabled) return;
    unsure(); b.disabled = true; b.textContent = "Saving";
    function finish() {
      fin = true; f.saved = true; f.sent = false; f.take.saved = true; backup.note(f.take); b.disabled = false; f.savedLine.hidden = false; b.textContent = "Save it again"; label();
      put(f.savedLine, how === "shared" ? "Done. On TikTok\u2019s post screen, look under More options for the high-quality upload switch and turn it on."
        : "Saved to your downloads.");
    }
    // A phone never says whether a download really landed (the browser can drop one without a word), so the take stays until he says he has it.
    var FILES = "Open Files, then Downloads. Tap the video, Share, Save Video. Keep this open until you see it there.";
    // On a phone the share sheet goes straight to Photos. Where it isn't allowed, the ordinary download.
    var can = false; try { can = touch() && !!navigator.canShare && navigator.canShare({ files: [file] }); } catch (e) { can = false; }
    if (can) {
      try { await navigator.share({ files: [file] }); how = "shared"; }
      catch (e) { if (e && e.name === "AbortError") err = f.saved ? "Nothing was saved that time. To put it in Photos, tap Save it again, then Save Video." : "Not saved yet. Tap Save, then Save Video."; }
    }
    if (!how && !err) {
      var dl = await within(downloads, 11000), slow = "This is taking a while. The take is still here: leave this open, or tap Save again.";
      if (dl === LATE) err = slow;
      else if (dl) {
        try {
          var asked = dl.save({ filename: file.name, data: file }), got = await within(asked, 30000);
          if (got === LATE) { err = slow; asked.then(function () { if (!here() || f.saved) return; how = "file"; if (!touch()) { finish(); return; } f.sent = true; b.disabled = false; b.textContent = "Save it again"; label(); put(f.savedLine, FILES); }, function () { /* he sees the line above */ }); }
          else { how = "file"; if (touch()) { f.sent = true; err = FILES; } }
        } catch (e) {
          var c = e && e.code; err = c === "declined" ? "Not saved. The take is still here." : c === "rate_limited" ? "Give it a few seconds, then tap Save again." : c === "too_large" ? "Too big to save here. Open the Workspace in Safari."
            : NO_SAVE[c] ? "Saving isn\u2019t available in this view. Open the Workspace in Safari. The take is still here." : "It didn\u2019t save. The take is still here; try again.";
        }
      } else if (window.claude) err = "Saving isn\u2019t available in this view. Open the Workspace in Safari. The take is still here.";
      else {
        var a = el("a"); a.href = f.url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); how = "file";
        if (touch()) { f.sent = true; err = "If Safari asks, tap Download. " + FILES; }
      }
    }
    if (!here() || fin) return;
    if (!err) { finish(); return; }
    b.disabled = false; f.savedLine.hidden = false; b.textContent = f.sent || f.saved ? "Save it again" : f.saveSays; label(); put(f.savedLine, err);
  }

  // ---------- leaving ----------
  function leave() {
    if (rolling()) { stop(); return false; }                                // never throws a take away
    if (F.phase === "working") return false;
    if (F.phase === "review" && F.take && !F.saved && !sure("shut")) return false;
    return true;
  }
  function closed() {
    var f = F; f.asking = 0; clearTimeout(f.sureT);
    if (f.take && f.phase === "review") backup.clear(f.take.id);
    letGo(); local(MARK, null); if (f.url) URL.revokeObjectURL(f.url);
    F = null;
  }
  document.addEventListener("visibilitychange", function () {
    if (!F) return;
    if (document.hidden) { if (rolling()) { if (F.c.mode() === "count") cancel(); else stop("The take ended when you left the app. This is what it caught."); } }
    else if (F.phase === "ready") { F.c.wake(); if (!healthy()) camera(); else { var p = F.live.play(); if (p && p.catch) p.catch(function () {}); } }
  });
  window.addEventListener("orientationchange", function () { if (rolling()) F.turned = true; });

  // ---------- on ----------
  BC.actions.register({ id: "film", label: "Film", description: "Record yourself with your words on screen", order: 31, run: function (note) { open(note); } });
  BC.film = {
    open: open,
    _state: function () { return F ? { phase: F.phase, words: words(), mode: F.c.mode(), recording: rolling(), take: F.take, judged: F.judged || null, saved: !!F.saved, file: F.file || null, kept: F.take ? backup.kept(F.take.id) : 0 } : null; }
  };
  BC.store.ready.then(async function () {
    lost = await backup.find();
    var m = null; try { m = JSON.parse(local(MARK) || "null"); } catch (e) { m = null; }
    local(MARK, null);
    if (m && Date.now() - m.at < 3 * 60e3) {                                // he just allowed the camera and the page started over
      for (var i = 0; i < 40 && !BC.store.get(m.note); i++) await new Promise(function (k) { setTimeout(k, 250); });
      var n = BC.store.get(m.note);
      if (n && !F) { if (BC.ui && BC.ui.openNote) BC.ui.openNote(n.id); open(n, { ask: true }); return; }
    }
    if (lost && BC.ui && BC.ui.toast) BC.ui.toast("A take didn\u2019t get saved.", { actionLabel: "Open it", onAction: function () {
      var n = lost && (BC.store.get(lost.take.note) || BC.store.all()[0] || BC.store.create({ shelf: "thoughts", text: lost.take.title || "A take" }));      // his note may be gone; any note can open the screen
      if (n) { if (BC.ui.openNote) BC.ui.openNote(n.id); open(n); }
    } });
  });
})();
