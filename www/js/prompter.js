/* Teleprompter. Builder C. Plain ES2019 classic script; no network of any kind. */
(function () {
  "use strict";

  var BCg = window.BC;
  if (!BCg || !BCg.actions || !BCg.store) {
    console.warn("[prompter] BC global not found; teleprompter not registered.");
    return;
  }

  var SETTINGS_KEY = "prompter";          // BC.store.settings key (synced)
  var LEGACY_KEY = "bcws.prompter.v1";    // old per-device localStorage key; read once, and used when there is no store.settings
  var WEBM = "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAILEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEyTbuMU6uEHFO7a1OsggH17AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjMuMS4xMDJXQYxMYXZmNjMuMS4xMDJEiYhAj0AAAAAAABZUrmvXrgEAAAAAAABO14EBc8WIhX4hhJISh4acgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QdzWUA4JCwgRC6gRCagQJVsIRVuYEBVe6BAOwBAAAAAAAAAgAAElTDZ/pzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYzLjEuMTAyc3PVY8CLY8WIhX4hhJISh4ZnyKBFo4dFTkNPREVSRIeTTGF2YzYzLjEuMTAyIGxpYnZweGfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDEuMDAwMDAwMDAwAB9DtnW/54EAo6OBAACAEAIAnQEqEAAQAABHCIWFiIWEiAICAAwNYAD+/6tQgKOVgQH0ALEBAAEQEAAYABhYL/QACAAAHFO7a5G7j7OBALeK94EB8YIBsfCBAw==";
  var MP4 = "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMwbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAlt0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAAAAABAAAAAAHTbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAQABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABfm1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAT5zdGJsAAAAvnN0c2QAAAAAAAAAAQAAAK5hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFExhdmM2My4xLjEwMiBsaWJ4MjY0AAAAAAAAAAAAAAAAGP//AAAANGF2Y0MBZAAK/+EAF2dkAAqs2V7ARAAAAwAEAAADABA8SJZYAQAGaOvjyyLA/fj4AAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAABaAAAAAAAAAABhzdHRzAAAAAAAAAAEAAAACAAAgAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAACAAAAAQAAABxzdHN6AAAAAAAAAAAAAAACAAACxAAAAAwAAAAUc3RjbwAAAAAAAAABAAADYAAAAGF1ZHRhAAAAWW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALGlsc3QAAAAkqXRvbwAAABxkYXRhAAAAAQAAAABMYXZmNjMuMS4xMDIAAAAIZnJlZQAAAthtZGF0AAACrQYF//+p3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NSByMzIyMiBiMzU2MDVhIC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyNSAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTEgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfcHlyYW1pZD0yIGJfYWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTIgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAPZYiEABT//vfHT8Cm6twnAAAACEGaIWxBL/7g";
  var SIZE_MIN = 28, SIZE_MAX = 140, SIZE_STEP = 4;
  var SPEED_MIN = 1, SPEED_MAX = 20;
  var CONTROLS_MS = 3000;
  var GLIDE_MS = 220;
  var FAST_WPM = 220;
  var LENGTH_PICKS = [30, 45, 60, 90, 180];
  var LENGTH_MIN = 5, LENGTH_MAX = 3600;
  var COUNT_PICKS = [0, 3, 5, 10];
  var MARGIN_NAMES = ["Narrow", "Medium", "Wide"];
  var SPACING = [1.35, 1.6];
  var SPACING_NAMES = ["Normal", "Roomy"];
  var NEAR_LINES = 5;
  var CAMS = ["top", "left", "right"];
  var CAM_NAMES = { top: "Top", left: "Left", right: "Right" };

  // speed 1..20 -> words per minute, linear: 60 at 1, 260 at 20.
  function wpmFor(speed) { return 60 + (speed - 1) * (200 / 19); }
  function speedForWpm(w) { return clamp(Math.round(1 + (w - 60) * 19 / 200), SPEED_MIN, SPEED_MAX); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function isTablet() { return Math.min(window.innerWidth || 0, window.innerHeight || 0) >= 600; }
  function isLandscape() { return (window.innerWidth || 0) > (window.innerHeight || 0); }
  function fmtTime(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  var st = null; // live session, null when closed

  // ---------- settings ----------
  function defaults(film) {
    return film ? Object.assign(defaults(), film.defaults) : {
      speed: 8, lengthSec: 0, sizeWide: 56, sizeNarrow: 40, mirror: false, margin: 0, spacing: 0,
      nearLens: false, camPortrait: "top", camLandscape: "top",
      readingLine: true, clock: true, stepMode: false, countdown: 3
    };
  }
  function sanitize(o, film) {
    var d = defaults(film);
    if (!o || typeof o !== "object") { if (!film) return d; o = {}; }      // first time filming: nothing saved yet, and his defaults still need settling
    function num(k, a, b) { if (typeof o[k] === "number" && isFinite(o[k])) d[k] = clamp(Math.round(o[k]), a, b); }
    function bool(k) { if (typeof o[k] === "boolean") d[k] = o[k]; }
    num("speed", SPEED_MIN, SPEED_MAX);
    if (typeof o.lengthSec === "number" && isFinite(o.lengthSec)) d.lengthSec = o.lengthSec <= 0 ? 0 : clamp(Math.round(o.lengthSec), LENGTH_MIN, LENGTH_MAX);
    num("sizeWide", SIZE_MIN, SIZE_MAX);
    num("sizeNarrow", SIZE_MIN, SIZE_MAX);
    if (typeof o.size === "number" && isFinite(o.size)) {           // old shape: one size for this device
      d[isTablet() ? "sizeWide" : "sizeNarrow"] = clamp(Math.round(o.size), SIZE_MIN, SIZE_MAX);
    }
    num("margin", 0, 2);
    num("spacing", 0, SPACING.length - 1);
    bool("mirror"); bool("nearLens"); bool("readingLine"); bool("clock"); bool("stepMode");
    if (CAMS.indexOf(o.camPortrait) >= 0) d.camPortrait = o.camPortrait;
    if (CAMS.indexOf(o.camLandscape) >= 0) d.camLandscape = o.camLandscape;
    if (COUNT_PICKS.indexOf(o.countdown) >= 0) d.countdown = o.countdown;
    return film ? film.settle(d, o) : d;
  }
  function hasStoreSettings() {
    try { return !!(BCg.store.settings && BCg.store.settings.get && BCg.store.settings.set); } catch (e) { return false; }
  }
  function loadSettings(film) {
    var src = null;
    if (hasStoreSettings()) {
      try { src = BCg.store.settings.get(film ? film.key : SETTINGS_KEY); } catch (e) { src = null; }
    }
    if (film) return sanitize(src, film);
    if (!src || typeof src !== "object") {
      try {
        var raw = localStorage.getItem(LEGACY_KEY);
        if (raw) src = JSON.parse(raw);
      } catch (e) { src = null; }
    }
    return sanitize(src);
  }
  function saveNow() {
    if (!st) return;
    if (st.saveTimer) { clearTimeout(st.saveTimer); st.saveTimer = 0; }
    var copy = JSON.parse(JSON.stringify(st.set));
    if (hasStoreSettings()) {
      try { BCg.store.settings.set(st.film ? st.film.key : SETTINGS_KEY, copy); return; } catch (e) { /* fall through */ }
    }
    try { localStorage.setItem(LEGACY_KEY, JSON.stringify(copy)); } catch (e) { /* ignore */ }
  }
  // Debounced: store.settings.set re-renders the app behind us, so key repeats must not hammer it.
  function save() {
    if (!st) return;
    if (st.saveTimer) clearTimeout(st.saveTimer);
    st.saveTimer = setTimeout(saveNow, 400);
  }
  function curSize() { return isTablet() ? st.set.sizeWide : st.set.sizeNarrow; }
  function setCurSize(v) { st.set[isTablet() ? "sizeWide" : "sizeNarrow"] = clamp(Math.round(v), SIZE_MIN, SIZE_MAX); }
  function curCam() { return st.film && st.film.side(isTablet(), isLandscape()) || (isLandscape() ? st.set.camLandscape : st.set.camPortrait); }
  function setCurCam(c) { if (CAMS.indexOf(c) < 0) return; st.set[isLandscape() ? "camLandscape" : "camPortrait"] = c; }

  // ---------- dom helpers ----------
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function btn(id, label, cls) {
    var b = el("button", "tp-btn" + (cls ? " " + cls : ""), label);
    b.type = "button";
    if (id) b.id = id;
    return b;
  }
  // Static icon markup only (never note text).
  var ICONS = {
    prev: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    gear: '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M10.17 4.62L10.28 1.64L13.72 1.64L13.83 4.62A7.6 7.6 0 0 1 15.92 5.49L18.10 3.46L20.54 5.90L18.51 8.08A7.6 7.6 0 0 1 19.38 10.17L22.36 10.28L22.36 13.72L19.38 13.83A7.6 7.6 0 0 1 18.51 15.92L20.54 18.10L18.10 20.54L15.92 18.51A7.6 7.6 0 0 1 13.83 19.38L13.72 22.36L10.28 22.36L10.17 19.38A7.6 7.6 0 0 1 8.08 18.51L5.90 20.54L3.46 18.10L5.49 15.92A7.6 7.6 0 0 1 4.62 13.83L1.64 13.72L1.64 10.28L4.62 10.17A7.6 7.6 0 0 1 5.49 8.08L3.46 5.90L5.90 3.46L8.08 5.49A7.6 7.6 0 0 1 10.17 4.62Z M12 8.4A3.6 3.6 0 1 0 12 15.6A3.6 3.6 0 1 0 12 8.4Z"/></svg>'
  };
  function iconBtn(id, icon, label) {
    var b = btn(id, null, "tp-btn-icon");
    b.innerHTML = ICONS[icon];
    b.setAttribute("aria-label", label);
    b.title = label;
    return b;
  }

  var REMINDER_RE = /^(\[(?:[^\[\]]*: )?still to write\]|\[[^\[\]]*goes here too\]|bridge: still to write|\[cue: .*\])$/i;

  // Split one spoken line into sentences: a word ending in . ? or ! (quotes or brackets may follow) closes one.
  // Not the number in front of a list line ("1."), and not a short form with more to come ("vs.", "e.g.", "5 p.m. on").
  var MORE_DAY = /^(mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?s?\b|^(eastern|central|mountain|pacific|ET|CT|MT|PT)\b/i;
  function splitSentences(t) {
    var words = t.match(/\S+/g) || [];
    var out = [], cur = [];
    for (var i = 0; i < words.length; i++) {
      var w = words[i], more = words[i + 1] || "";
      cur.push(w);
      if (!/[.!?]["'”’)\]]*$/.test(w)) continue;
      if (more && ((cur.length === 1 && /^\(?\d{1,3}[.)]+$/.test(w)) || /^\(?(vs|e\.g|i\.e|dr|mr|mrs|ms|st|mt|approx)\.$/i.test(w) || (/^\(?(etc|a\.m|p\.m|min|sec|mi)\.$/i.test(w) && (!/^["'“‘(\[]*[A-Z]/.test(more) || (/m\.$/i.test(w) && MORE_DAY.test(more)))) || /^\(?U\.[SK]\.$/.test(w)
        || (/^[A-HJ-Z]\.$/.test(w) && cur.length > 1 && /^[A-Z][a-z]+$/.test(cur[cur.length - 2]) && /^[A-Z]/.test(more)))) continue;
      out.push(cur); cur = [];
    }
    if (cur.length) out.push(cur);
    return out;
  }

  // ---------- open ----------
  // film: set by js/film.js. The camera goes behind the words; the hooks below are all this file knows about it.
  function open(noteId, film) {
    if (st) return;
    try { if (BCg.ui && BCg.ui.flushEditor) BCg.ui.flushEditor(); } catch (e) { /* ignore */ }
    var note = null;
    try { note = BCg.store.get(noteId); } catch (e) { /* ignore */ }
    if (!note) { console.warn("[prompter] note not found:", noteId); return; }

    st = {
      open: true, mode: "idle", y: 0, minY: 0, maxY: 0, readY: 0, lineH: 0, si: 0,
      film: film || null, hold: false, note: note,
      set: loadSettings(film), saveTimer: 0,
      sents: [], labels: [], words: 0, glide: null, elapsed: 0, lines: null, fitKey: "", now: null,
      cdLeft: 0, cdShown: 0, controlsLeft: 0, clockKey: "", frozen: false,
      sheetOpen: false, lock: null, video: null, releaseTimer: 0, wakeWanted: false,
      raf: 0, lastT: 0, p: null, prevOverflow: null, prevHtmlOverflow: "", fsEntered: false, listeners: [],
      laidOut: false
    };

    buildDom(note);
    lockPage();
    try { document.body.appendChild(st.overlay); } catch (e) { st = null; return; }

    // Fullscreen is optional and often refused. Not while filming: it fights the camera question and the save sheet.
    try {
      var o = st.overlay;
      var rf = !film && (o.requestFullscreen || o.webkitRequestFullscreen);
      if (rf) {
        var pr = rf.call(o);
        st.fsEntered = true;
        if (pr && pr.catch) pr.catch(function () { if (st) st.fsEntered = false; });
      }
    } catch (e) { st.fsEntered = false; }

    layout();
    bind();
    try { st.overlay.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    syncUi();
    render();
    st.lastT = 0;
    st.raf = requestAnimationFrame(loop);
    if (film) film.opened();
  }

  // The note as sentences, headings and gaps. While filming, a heading with nothing written under it can be a stop of its own
  // (it's the only cue he has there), and the app's reminders stay out.
  function spokenUnder(lines, i) {
    for (var j = i + 1; j < lines.length; j++) {
      var t = lines[j].trim();
      if (/^#{1,3}\s/.test(t + " ")) return false;
      if (t && !REMINDER_RE.test(t) && t.replace(/^`\s?/, "").replace(/^[-*•–]\s*/, "").trim()) return true;
    }
    return false;
  }
  function fillBody(body, note) {
    var film = st.film, stops = !!(film && film.headsAreStops(st.set, note));
    body.textContent = ""; st.sents = []; st.labels = []; st.words = 0;
    var lines = String(note.text == null ? "" : note.text).split(/\r?\n/);
    var pendingGap = false, any = false;
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i];
      var t = raw.trim();
      if (!t) { if (any) pendingGap = true; continue; }
      if (/^#{1,3}\s/.test(t + " ")) {
        var lt = t.replace(/^#{1,3}\s*/, "").trim();
        if (!lt) continue;
        if (pendingGap) { body.appendChild(el("div", "tp-gap")); pendingGap = false; }
        any = true;
        if (stops && !spokenUnder(lines, i)) {
          var hw = lt.match(/\S+/g) || [], hps = st.lines ? film.pieces(hw, st.lines) : [hw];
          for (var h = 0; h < hps.length; h++) {
            var hp = el("div", "tp-p tp-stop" + (h < hps.length - 1 ? " tp-bit" : "")), hs = el("span", "tp-s", hps[h].join(" "));
            hp.appendChild(hs); body.appendChild(hp);
            st.sents.push({ el: hs, words: hps[h].length, sec: -1, y: 0, yEnd: 0 }); st.words += hps[h].length;
          }
          continue;
        }
        var lab = el("div", "tp-label", lt);
        body.appendChild(lab);
        st.labels.push({ el: lab, text: lt, si: st.sents.length, y: 0 });
        continue;
      }
      // the app's own reminders ("[Hook: still to write]") are small and grey like a label: seen, never read out or timed
      if (REMINDER_RE.test(t)) {
        if (film) continue;
        if (pendingGap) { body.appendChild(el("div", "tp-gap")); pendingGap = false; }
        any = true;
        body.appendChild(el("div", "tp-label tp-todo", t.replace(/^\[|\]$/g, "")));
        continue;
      }
      // mono and bullet marks read as plain lines
      t = t.replace(/^`\s?/, "").replace(/^[-*•–]\s+/, "").trim();
      if (!t) continue;
      if (pendingGap) { body.appendChild(el("div", "tp-gap")); pendingGap = false; }
      any = true;
      var para = el("div", "tp-p");
      var parts = splitSentences(t);
      if (st.lines) {                      // filming, one tap at a time: every tap brings a piece that fits the box whole
        parts = parts.reduce(function (out, p) { return out.concat(film.pieces(p, st.lines)); }, []);
        for (var q = 0; q < parts.length; q++) {
          var bit = el("div", "tp-p" + (q < parts.length - 1 ? " tp-bit" : "")), bs = el("span", "tp-s", parts[q].join(" "));
          bit.appendChild(bs); body.appendChild(bit);
          st.sents.push({ el: bs, words: parts[q].length, sec: st.labels.length - 1, y: 0, yEnd: 0 }); st.words += parts[q].length;
        }
        continue;
      }
      for (var j = 0; j < parts.length; j++) {
        var span = el("span", "tp-s", parts[j].join(" ") + (j < parts.length - 1 ? " " : ""));
        para.appendChild(span);
        st.sents.push({ el: span, words: parts[j].length, sec: st.labels.length - 1, y: 0, yEnd: 0 });
        st.words += parts[j].length;
      }
      body.appendChild(para);
    }
    if (!any) {
      var e0 = el("div", "tp-p");
      var s0 = el("span", "tp-s", film ? "" : "This note is empty.");
      e0.appendChild(s0); body.appendChild(e0);
      st.sents.push({ el: s0, words: 0, sec: -1, y: 0, yEnd: 0 });
    }
  }

  function buildDom(note) {
    var ov = el("div", "tp-overlay");
    ov.id = "tp-overlay";
    ov.tabIndex = -1;
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Teleprompter");

    var stage = el("div", "tp-stage");
    var text = el("div", "tp-text");
    var body = el("div", "tp-body");
    fillBody(body, note);
    text.appendChild(body);
    stage.appendChild(text);

    var dimTop = el("div", "tp-dim tp-dim-top");
    var dimBot = el("div", "tp-dim tp-dim-bot");
    stage.appendChild(dimTop); stage.appendChild(dimBot);
    var guide = el("div", "tp-guide");
    guide.appendChild(el("div", "tp-tick tp-tick-l"));
    guide.appendChild(el("div", "tp-tick tp-tick-r"));
    stage.appendChild(guide);
    ov.appendChild(stage);

    var count = el("div", "tp-count");
    count.hidden = true;
    ov.appendChild(count);
    var clock = el("div", "tp-clock");
    clock.hidden = true;
    ov.appendChild(clock);
    var hint = el("div", "tp-hint", "Tap to start");
    hint.id = "tp-hint";
    ov.appendChild(hint);

    // Sections strip (only with 2+ labels)
    var secs = null;
    if (st.labels.length >= 2 && !st.film) {
      secs = el("div", "tp-sections tp-ui tp-scroll");
      secs.setAttribute("role", "toolbar");
      secs.setAttribute("aria-label", "Sections");
      secs.appendChild(el("span", "tp-sections-title", "Sections"));
      for (var k = 0; k < st.labels.length; k++) {
        var chip = btn(null, st.labels[k].text, "tp-chip tp-sec");
        chip.setAttribute("data-sec", String(k));
        st.labels[k].chip = chip;
        secs.appendChild(chip);
      }
    }

    // Control bar
    var bar = el("div", "tp-bar tp-ui");
    var g1 = el("div", "tp-group");
    var bClose = btn("tp-close", "Close");
    var bRestart = btn("tp-restart", "Restart");
    g1.appendChild(bClose); g1.appendChild(bRestart);
    var g2 = el("div", "tp-group");
    var bPrev = iconBtn("tp-prev", "prev", "Previous sentence");
    var bNext = iconBtn("tp-next", "next", "Next sentence");
    g2.appendChild(bPrev); g2.appendChild(bNext);
    var g3 = el("div", "tp-group tp-speedgroup");
    var bSlow = btn("tp-slower", "Slower");
    var vBox = el("div", "tp-val");
    var vMain = el("span", "tp-val-main", "8");
    vMain.id = "tp-speed";
    var vSub = el("span", "tp-val-sub", "");
    vBox.appendChild(vMain); vBox.appendChild(vSub);
    var bFast = btn("tp-faster", "Faster");
    g3.appendChild(bSlow); g3.appendChild(vBox); g3.appendChild(bFast);
    var g4 = el("div", "tp-group");
    var bGear = iconBtn("tp-gear", "gear", "Settings");
    g4.appendChild(bGear);
    var noteEl = el("div", "tp-note");
    noteEl.hidden = true;
    if (secs) bar.appendChild(secs);
    bar.appendChild(g1); bar.appendChild(g2); bar.appendChild(g3); bar.appendChild(g4); bar.appendChild(noteEl);
    ov.appendChild(bar);

    // Done panel
    var done = el("div", "tp-done tp-ui");
    done.hidden = true;
    done.appendChild(el("div", "tp-done-title", "Done"));
    var dRow = el("div", "tp-group");
    var dRestart = btn("tp-done-restart", "Restart");
    var dClose = btn("tp-done-close", "Close");
    dRow.appendChild(dRestart); dRow.appendChild(dClose);
    done.appendChild(dRow);
    ov.appendChild(done);

    st.overlay = ov; st.stage = stage; st.text = text; st.body = body;
    st.dimTop = dimTop; st.dimBot = dimBot; st.guide = guide;
    st.hint = hint; st.count = count; st.clock = clock; st.bar = bar; st.noteEl = noteEl;
    st.secs = secs; st.done = done; st.vMain = vMain; st.vSub = vSub;
    st.btn = {
      close: bClose, restart: bRestart, prev: bPrev, next: bNext, slower: bSlow, faster: bFast, gear: bGear,
      doneRestart: dRestart, doneClose: dClose
    };
    buildSheet();
    if (st.film) {
      ov.classList.add("tp-film"); ov.setAttribute("aria-label", "Film");
      st.film.build(ov, {
        set: function () { return st.set; }, mode: function () { return st.mode; }, patch: patchSettings, sheet: openSheet, close: close, jump: jump, wake: wantWake,
        awake: function () { return !!(st.lock && !st.lock.released); }, wpm: function () { return Math.round(curWpm()); }, speed: speedHand, size: setSize, curSize: curSize,
        start: function () { toTop(); begin(); }, go: function (m) { enterMode(m); render(); }, top: function () { toTop(); enterMode("idle"); render(); },
        refill: function () { fillBody(st.body, st.note); st.laidOut = false; layout(); syncUi(); render(); }, spot: function () { return [st.si, st.sents.length]; }
      });
    }
  }

  // ---------- settings sheet ----------
  function buildSheet() {
    var scrim = el("div", "tp-scrim tp-ui");
    scrim.hidden = true;
    var sheet = el("div", "tp-sheet tp-ui tp-scroll");
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-label", "Teleprompter settings");
    var head = el("div", "tp-sheet-head");
    head.appendChild(el("div", "tp-sheet-title", "Settings"));
    var bDone = btn("tp-sheet-done", "Done");
    head.appendChild(bDone);
    sheet.appendChild(head);

    var ui = { chips: [] };
    function row(label, sub) {
      var r = el("div", "tp-row");
      r.setAttribute("data-row", label);
      var l = el("div", "tp-row-label", label);
      r.appendChild(l);
      var c = el("div", "tp-row-ctl");
      r.appendChild(c);
      if (sub) r.appendChild(sub);
      sheet.appendChild(r);
      return c;
    }
    function chip(parent, label, group, value) {
      var b = btn(null, label, "tp-chip");
      b.setAttribute("data-group", group);
      b.setAttribute("data-v", String(value));
      parent.appendChild(b);
      ui.chips.push(b);
      return b;
    }

    // Length
    var lenInfo = el("div", "tp-row-sub");
    var lenWarn = el("div", "tp-row-warn", "That's fast for this many words");
    lenWarn.hidden = true;
    var lenWrap = el("div", "tp-row-subs");
    lenWrap.appendChild(lenInfo); lenWrap.appendChild(lenWarn);
    var c = row("Length", lenWrap);
    chip(c, "Off", "length", 0);
    for (var i = 0; i < LENGTH_PICKS.length; i++) chip(c, fmtTime(LENGTH_PICKS[i]), "length", LENGTH_PICKS[i]);
    var stp = el("div", "tp-stepper");
    var lenMinus = btn("tp-len-minus", "− 5 s");
    var lenVal = el("span", "tp-step-val", "Off");
    var lenPlus = btn("tp-len-plus", "+ 5 s");
    stp.appendChild(lenMinus); stp.appendChild(lenVal); stp.appendChild(lenPlus);
    c.appendChild(stp);

    // Speed
    c = row("Speed");
    var spMinus = btn("tp-sp-minus", "Slower");
    var spVal = el("span", "tp-step-val", "8");
    var spPlus = btn("tp-sp-plus", "Faster");
    c.appendChild(spMinus); c.appendChild(spVal); c.appendChild(spPlus);

    // Text size
    c = row("Text size");
    var szMinus = btn("tp-sz-minus", "Smaller");
    var szVal = el("span", "tp-step-val", "56");
    var szPlus = btn("tp-sz-plus", "Bigger");
    c.appendChild(szMinus); c.appendChild(szVal); c.appendChild(szPlus);

    // Margins, spacing
    c = row("Side margins");
    for (i = 0; i < 3; i++) chip(c, MARGIN_NAMES[i], "margin", i);
    c = row("Line spacing");
    for (i = 0; i < SPACING.length; i++) chip(c, SPACING_NAMES[i], "spacing", i);

    // Toggles
    c = row("Show");
    chip(c, "Reading line", "readingLine", "t");
    chip(c, "Clock", "clock", "t");
    chip(c, "Mirror", "mirror", "t");

    c = row("Near lens");
    chip(c, "Near lens", "nearLens", "t");
    var camLabel = el("span", "tp-inline-label", "Camera is at");
    c.appendChild(camLabel);
    for (i = 0; i < CAMS.length; i++) chip(c, CAM_NAMES[CAMS[i]], "camera", CAMS[i]);

    c = row("Step mode", el("div", "tp-row-sub", "Nothing scrolls by itself. Each tap, Space or right arrow brings the next sentence to the line."));
    chip(c, "Step mode", "stepMode", "t");

    c = row("Countdown (seconds)");
    for (i = 0; i < COUNT_PICKS.length; i++) chip(c, String(COUNT_PICKS[i]), "countdown", COUNT_PICKS[i]);

    var keys = el("div", "tp-keys", "Remote keys: Space, Enter or K pause · arrows or Page Up/Down move one sentence · + and − speed · ] and [ size · R restart · Esc close");
    sheet.appendChild(keys);

    scrim.appendChild(sheet);
    st.overlay.appendChild(scrim);
    st.scrim = scrim; st.sheet = sheet;
    ui.done = bDone; ui.lenInfo = lenInfo; ui.lenWarn = lenWarn; ui.lenVal = lenVal;
    ui.lenMinus = lenMinus; ui.lenPlus = lenPlus; ui.spMinus = spMinus; ui.spPlus = spPlus; ui.spVal = spVal;
    ui.szMinus = szMinus; ui.szPlus = szPlus; ui.szVal = szVal; ui.camLabel = camLabel;
    st.ui = ui;
  }

  function openSheet() {
    if (!st) return;
    if (st.mode === "play") enterMode("pause");
    else if (st.mode === "count") enterMode(st.elapsed > 0 ? "pause" : "idle");
    st.sheetOpen = true;
    st.scrim.hidden = false;
    syncUi(); render();
    try { st.ui.done.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  function closeSheet() {
    if (!st) return;
    st.sheetOpen = false;
    st.scrim.hidden = true;
    try { st.overlay.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    render();
  }

  // Reflect settings in the bar and sheet.
  function syncUi() {
    if (!st) return;
    var s = st.set, ui = st.ui;
    var w = Math.round(curWpm());
    var len = s.lengthSec > 0;
    st.overlay.classList.toggle("tp-stepmode", !!s.stepMode);
    st.vMain.textContent = len ? fmtTime(s.lengthSec) : String(s.speed);
    st.vMain.title = len ? "Length" : "Speed";
    var est = estSec();
    st.vSub.textContent = w + " wpm" + (len ? "" : (est > 0 ? " · " + fmtTime(est) : ""));
    var fast = len && w > FAST_WPM;
    ui.lenInfo.textContent = st.words + " words · " + w + " wpm · " + fmtTime(est);
    ui.lenWarn.hidden = !fast;
    ui.lenVal.textContent = len ? fmtTime(s.lengthSec) : "Off";
    ui.spVal.textContent = String(len ? speedForWpm(w) : s.speed) + (len ? " (Length on)" : "");
    ui.szVal.textContent = curSize() + " px";
    ui.camLabel.textContent = "Camera is at (" + (isLandscape() ? "landscape" : "portrait") + ")";
    var cam = curCam();
    for (var i = 0; i < ui.chips.length; i++) {
      var b = ui.chips[i], g = b.getAttribute("data-group"), v = b.getAttribute("data-v"), on;
      if (g === "length") on = String(s.lengthSec) === v || (v === "0" && !len);
      else if (g === "camera") on = cam === v;
      else if (v === "t") on = !!s[g];
      else on = String(s[g]) === v;
      b.setAttribute("aria-pressed", on ? "true" : "false");
    }
    updateNote();
  }

  // ---------- page lock ----------
  function lockPage() {
    try {
      st.prevOverflow = document.body.style.overflow;
      st.prevHtmlOverflow = document.documentElement.style.overflow;
      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";
    } catch (e) { /* ignore */ }
  }
  function unlockPage() {
    try {
      document.body.style.overflow = st.prevOverflow || "";
      document.documentElement.style.overflow = st.prevHtmlOverflow || "";
    } catch (e) { /* ignore */ }
  }

  // ---------- layout ----------
  function insets() {
    var r = { top: 0, right: 0, bottom: 0, left: 0 };
    try {
      var p = el("div", "tp-inset-probe");
      st.overlay.appendChild(p);
      var cs = getComputedStyle(p);
      r.top = parseFloat(cs.paddingTop) || 0; r.right = parseFloat(cs.paddingRight) || 0;
      r.bottom = parseFloat(cs.paddingBottom) || 0; r.left = parseFloat(cs.paddingLeft) || 0;
      st.overlay.removeChild(p);
    } catch (e) { /* ignore */ }
    return r;
  }

  // While filming one tap at a time, long sentences are cut to fit the box. Cut again when the size or the box changes,
  // and stay on the same words.
  function fitPieces(size, max) {
    if (!st.film || !st.set.stepMode) { st.lines = null; st.fitKey = ""; return; }
    var cs = getComputedStyle(st.body), w = st.body.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0), key = size + "|" + w + "|" + max;
    if (key === st.fitKey || w < 40) return;
    var g = document.createElement("canvas").getContext("2d"), seen = {}, i, at = 0;
    g.font = "700 " + size + "px " + getComputedStyle(st.text).fontFamily;
    function wide(t) { return seen["_" + t] || (seen["_" + t] = (g.measureText(t).width + t.length * size * 0.005) * 1.01); }
    for (i = 0; i < st.si; i++) at += st.sents[i].words;
    st.fitKey = key;
    st.lines = function (words) {
      var n = 1, x = 0, sp = wide(" ");
      words.forEach(function (t) { var a = wide(t); if (x && x + sp + a > w) { n++; x = 0; } x += (x ? sp : 0) + a; if (x > w) { n += Math.ceil(x / w) - 1; x = x % w; } });
      return n;
    };
    st.lines.max = max;
    fillBody(st.body, st.note);
    for (i = 0; i < st.sents.length - 1 && at >= st.sents[i].words; i++) at -= st.sents[i].words;
    st.si = i; st.now = null; st.laidOut = st.laidOut && st.sents.length > 0;
    if (st.laidOut) st.refit = true;
  }

  function layout() {
    if (!st) return;
    var s = st.set;
    // remember where we are: sentence + fraction toward the next one
    var keepSi = st.si, keepFrac = 0;
    if (st.laidOut && st.sents.length) {
      var a = st.sents[keepSi], b = st.sents[keepSi + 1];
      var span = b ? b.y - a.y : st.maxY - a.y;
      keepFrac = span > 1 ? clamp((st.y - a.y) / span, 0, 1) : 0;
    }
    var atEnd = st.laidOut && st.y >= st.maxY - 0.5 && st.mode === "ended";

    var size = curSize();
    var lh = SPACING[s.spacing] || SPACING[0];
    var L = size * lh;
    st.lineH = L;
    var ov = st.overlay;
    ov.setAttribute("data-margin", String(s.margin));
    ov.setAttribute("data-cam", curCam());
    ov.classList.toggle("tp-near", !!s.nearLens);
    ov.classList.toggle("tp-noline", !s.readingLine);
    ov.classList.toggle("tp-tablet", isTablet());
    st.text.style.fontSize = size + "px";
    st.text.style.lineHeight = String(lh);

    var W = ov.clientWidth || window.innerWidth || 800;
    var H = ov.clientHeight || window.innerHeight || 700;
    var stg = st.stage.style;
    var readY, fits = 3;
    if (s.nearLens) {
      var ins = insets();
      var cam = curCam();
      var boxW = isTablet() ? Math.round(W * 0.6) : Math.round(W - ins.left - ins.right - 32);
      if (st.film) boxW = Math.min(boxW, st.film.column(size, W, isTablet(), cam));
      var bits = !!(st.film && s.stepMode), boxH = Math.round(Math.min((bits ? 4.4 : st.film ? 4 : NEAR_LINES) * L, H - ins.top - ins.bottom - 16));
      var left, top;
      if (cam === "left") { left = ins.left + 8; top = Math.round((H - boxH) / 2); }
      else if (cam === "right") { left = Math.round(W - ins.right - 8 - boxW); top = Math.round((H - boxH) / 2); }
      else { left = isTablet() || st.film ? Math.round((W - boxW) / 2) : ins.left + 16; top = ins.top + 8; }
      stg.left = left + "px"; stg.top = top + "px"; stg.width = boxW + "px"; stg.height = boxH + "px";
      stg.right = "auto"; stg.bottom = "auto";
      // top camera: reading line on the second line (one line of context above); side camera: middle of the box
      readY = cam === "top" || bits ? Math.min(1.5 * L, boxH / 2) : boxH / 2;
      if (bits) {                          // big text on a short screen: give up the line above first, then a line of the piece
        readY = Math.min(1.5 * L, Math.max(0.75 * L, boxH - 2.9 * L));
        fits = clamp(Math.floor((boxH - readY) / L + 0.11), 1, 3);
      }
    } else {
      stg.left = "0px"; stg.top = "0px"; stg.width = "auto"; stg.height = "auto"; stg.right = "0px"; stg.bottom = "0px";
      readY = H / 3;
    }
    fitPieces(size, fits);
    if (st.refit) { st.refit = false; keepSi = st.si; keepFrac = 0; }
    var stageH = st.stage.clientHeight || H;
    st.readY = readY;
    st.text.style.paddingTop = Math.max(0, Math.round(readY - L / 2)) + "px";
    st.text.style.paddingBottom = Math.round(stageH) + "px";
    st.guide.style.top = readY + "px";
    // Clear window: one line either side of the reading line; the veil feathers in over 0.6 line so it never slices a glyph.
    var clearH = 1.4 * L, fade = 0.6 * L, topH = Math.max(0, readY - clearH);
    st.dimTop.style.height = topH + "px";
    st.dimTop.style.backgroundImage = "linear-gradient(to bottom, rgba(0,0,0,0.65) " + Math.max(0, topH - fade).toFixed(1) + "px, rgba(0,0,0,0) " + topH.toFixed(1) + "px)";
    st.dimBot.style.top = (readY + clearH) + "px";
    st.dimBot.style.backgroundImage = "linear-gradient(to bottom, rgba(0,0,0,0) 0px, rgba(0,0,0,0.65) " + fade.toFixed(1) + "px)";

    // measure (offsets relative to the text element cancel out the current transform)
    var tTop = st.text.getBoundingClientRect().top;
    function centerOf(r) { return (r.top + r.bottom) / 2 - tTop - readY; }
    for (var i = 0; i < st.sents.length; i++) {
      var sn = st.sents[i];
      var rs = sn.el.getClientRects(), first = null, last = null;
      for (var j = 0; j < rs.length; j++) { if (rs[j].width > 0.5) { if (!first) first = rs[j]; last = rs[j]; } }
      if (!first) { first = last = sn.el.getBoundingClientRect(); }
      sn.y = centerOf(first);
      sn.yEnd = centerOf(last);
    }
    for (i = 0; i < st.labels.length; i++) st.labels[i].y = centerOf(st.labels[i].el.getBoundingClientRect());
    // Start with the first spoken sentence on the reading line (a label above it stays in view),
    // so a set Length counts spoken words only.
    st.minY = st.sents.length ? st.sents[0].y : 0;
    st.maxY = Math.max(st.minY, st.sents.length ? st.sents[st.sents.length - 1].yEnd : st.minY);

    if (!st.laidOut) { st.y = st.minY; st.si = 0; }
    else if (atEnd) st.y = st.maxY;
    else if (st.sents.length) {
      var a2 = st.sents[keepSi], b2 = st.sents[keepSi + 1];
      var span2 = b2 ? b2.y - a2.y : st.maxY - a2.y;
      st.y = clamp(a2.y + keepFrac * span2, st.minY, st.maxY);
    }
    st.glide = null;
    st.laidOut = true;

    // countdown: large, in empty space, never on top of the first line
    var sl = st.stage.offsetLeft, stp = st.stage.offsetTop, sw = st.stage.offsetWidth, sh = st.stage.offsetHeight;
    var cx = W / 2, cy = Math.max(readY - L, L) / 2 + stp, room = Math.max(readY - L, L);
    if (s.nearLens) {
      var camN = curCam();
      if (isTablet() && camN === "left") { cx = sl + sw + (W - sl - sw) / 2; cy = H / 2; room = Math.min(W - sl - sw, H) * 0.8; }
      else if (isTablet() && camN === "right") { cx = sl / 2; cy = H / 2; room = Math.min(sl, H) * 0.8; }
      else { cx = sl + sw / 2; cy = stp + sh + (H - stp - sh) * 0.4; room = (H - stp - sh) * 0.6; }
    }
    st.count.style.left = cx + "px";
    st.count.style.top = cy + "px";
    st.count.style.fontSize = Math.round(clamp(room * 0.9, 60, Math.min(W, H) * 0.24)) + "px";
  }

  function dist() { return Math.max(0, st.maxY - st.minY); }
  function curWpm() {
    if (st.set.lengthSec > 0) return st.words * 60 / st.set.lengthSec;
    return wpmFor(st.set.speed);
  }
  function pps() {
    if (st.set.lengthSec > 0) return dist() / st.set.lengthSec;
    var w = wpmFor(st.set.speed);
    if (st.words > 0) return (w / 60) * dist() / st.words;
    return (w / 60) * curSize() * 0.42;
  }
  function estSec() {                 // full read time at the current pace
    if (st.set.lengthSec > 0) return st.set.lengthSec;
    return st.words > 0 ? st.words * 60 / wpmFor(st.set.speed) : 0;
  }
  function leftSec() { var p = pps(); return p > 0 ? Math.max(0, st.maxY - st.y) / p : 0; }

  // ---------- render ----------
  function render() {
    if (!st) return;
    st.text.style.transform = "translate3d(0," + (-st.y).toFixed(2) + "px,0) scaleX(" + (st.set.mirror ? -1 : 1) + ")";
    var m = st.mode;
    // hint
    var h = "";
    if (!st.sheetOpen && !st.film) {
      if (m === "idle") h = st.set.stepMode ? "Tap to start, then tap for each sentence" : "Tap to start";
      else if (m === "pause") h = "Paused. Tap to resume";
    }
    if (h) { if (st.hint.textContent !== h) st.hint.textContent = h; st.hint.hidden = false; }
    else st.hint.hidden = true;
    // countdown
    if (m === "count") {
      var n = Math.max(1, Math.ceil(st.cdLeft / 1000));
      if (n !== st.cdShown) {
        st.cdShown = n;
        st.count.textContent = String(n);
        st.count.classList.remove("tp-pop");
        void st.count.offsetWidth;
        st.count.classList.add("tp-pop");
      }
      st.count.hidden = false;
    } else {
      st.count.hidden = true; st.cdShown = 0;
    }
    // done
    var ended = m === "ended" && !st.film;
    if (st.done.hidden === ended) st.done.hidden = !ended;
    // controls visibility
    var show = !ended && !st.film && !st.sheetOpen && ((m !== "play" && m !== "count") || st.controlsLeft > 0);
    if (st.bar.classList.contains("tp-show") !== show) {
      st.bar.classList.toggle("tp-show", show);
      st.overlay.classList.toggle("tp-controls-on", show);
    }
    // current section chip
    if (st.secs) {
      var cs = currentSection();
      if (cs !== st.shownSec) {
        st.shownSec = cs;
        for (var i = 0; i < st.labels.length; i++) st.labels[i].chip.setAttribute("aria-pressed", i === cs ? "true" : "false");
      }
    }
    // clock: refresh when the shown second could change (driven by elapsed, so _tick moves it too)
    var ck = m + "|" + Math.floor(st.elapsed / 250) + "|" + Math.floor(st.y) + "|" + st.set.clock + "|" + st.set.lengthSec + "|" + st.set.stepMode;
    if (ck !== st.clockKey) {
      st.clockKey = ck;
      var showClock = !st.film && st.set.clock && m !== "idle" && m !== "count";
      if (showClock) {
        var c = fmtTime(st.elapsed / 1000);
        if (st.set.lengthSec > 0 && !st.set.stepMode) c += "  ·  " + fmtTime(leftSec()) + " left";
        if (st.clock.textContent !== c) st.clock.textContent = c;
      }
      if (st.clock.hidden === showClock) st.clock.hidden = !showClock;
    }
    if (m !== "play") syncUiLight();
    if (st.lines && st.sents[st.si] && st.now !== st.sents[st.si].el) { if (st.now) st.now.classList.remove("tp-now"); st.now = st.sents[st.si].el; st.now.classList.add("tp-now"); }
    if (st.film) st.film.paint(m);
  }
  function syncUiLight() {
    var est = estSec();
    var w = Math.round(curWpm());
    var sub = w + " wpm" + (st.set.lengthSec > 0 ? "" : (est > 0 ? " · " + fmtTime(est) : ""));
    if (st.vSub.textContent !== sub) st.vSub.textContent = sub;
  }

  function currentSection() {
    if (!st.labels.length) return -1;
    var k = -1;
    for (var i = 0; i < st.labels.length; i++) { if (st.labels[i].y <= st.y + 1) k = i; }
    return k;
  }

  // ---------- time stepping ----------
  function step(dt) {
    if (!st || !st.open) return;
    if (st.glide) {
      var g = st.glide;
      g.t += dt;
      var f = clamp(g.t / GLIDE_MS, 0, 1);
      var e = 1 - Math.pow(1 - f, 3);
      st.y = g.from + (g.to - g.from) * e;
      if (f >= 1) { st.y = g.to; st.glide = null; }
    }
    if (st.mode === "count") {
      st.cdLeft -= dt;
      if (st.cdLeft <= 0) {
        st.cdLeft = 0;
        enterMode("play");
        wantWake(true);
      }
    } else if (st.mode === "play") {
      st.elapsed += dt;
      if (!st.set.stepMode && !st.glide) {
        st.y += pps() * dt / 1000;
        followSentence();
        if (st.y >= st.maxY) {
          st.y = st.maxY;
          enterMode("ended");
        }
      }
    }
    if (st.mode === "play" && st.controlsLeft > 0) {
      st.controlsLeft -= dt;
      if (st.controlsLeft < 0) st.controlsLeft = 0;
    }
    render();
  }
  function followSentence() {
    var n = st.sents.length;
    while (st.si + 1 < n && st.sents[st.si + 1].y <= st.y + 0.5) st.si++;
    while (st.si > 0 && st.sents[st.si].y > st.y + 0.5) st.si--;
  }

  function loop(t) {
    if (!st) return;
    var dt = st.lastT ? t - st.lastT : 16;
    st.lastT = t;
    if (dt < 0) dt = 0;
    if (dt > 100) dt = 100; // backgrounded tab: do not jump on return
    if (!st.frozen) step(dt);
    if (st) st.raf = requestAnimationFrame(loop);
  }

  function enterMode(m) {
    if (!st) return;
    var was = st.mode;
    st.mode = m;
    if (m !== "play" && was === "play" && !st.film) scheduleRelease();
    if (m === "play" || m === "count") cancelRelease();
    if (m === "ended") { st.controlsLeft = 0; st.glide = null; }
    if (st.film) st.film.moved(m, was);
  }

  // ---------- controls logic ----------
  function begin() {
    wantWake(true);            // inside the tap gesture
    if (st.set.countdown > 0) {
      st.cdLeft = st.set.countdown * 1000; st.cdShown = 0;
      enterMode("count");
    } else {
      enterMode("play");
    }
  }
  function toggle() {
    if (!st) return;
    switch (st.mode) {
      case "idle":
        begin();
        break;
      case "count":
        enterMode(st.elapsed > 0 ? "pause" : "idle");
        break;
      case "play":
        if (st.set.stepMode) jump(1);
        else enterMode("pause");
        break;
      case "pause":
        wantWake(true);
        enterMode("play");
        break;
      case "ended":
        toTop();
        begin();
        break;
    }
    render();
  }
  function toTop() {
    st.y = st.minY; st.si = 0; st.elapsed = 0; st.glide = null;
  }
  function restart() {
    if (!st) return;
    toTop();
    enterMode("idle");
    render();
  }
  function glideTo(y) {
    y = clamp(y, st.minY, st.maxY);
    if (Math.abs(y - st.y) < 0.5) { st.y = y; st.glide = null; return; }
    st.glide = { from: st.y, to: y, t: 0 };
  }
  // Move n sentences (negative = back). In Step mode a "next" past the last sentence finishes.
  function jump(n) {
    if (!st || !st.sents.length) return;
    var count = st.sents.length;
    var base = st.si;
    var target;
    if (n < 0) {
      var into = (st.glide ? st.glide.to : st.y) - st.sents[base].y;
      target = into > st.lineH * 0.5 ? base + n + 1 : base + n;
    } else {
      if (st.set.stepMode && st.mode === "play" && base + n >= count && !st.film) {
        st.y = st.maxY; st.glide = null; enterMode("ended"); render(); return;
      }
      target = base + n;
    }
    target = clamp(target, 0, count - 1);
    st.si = target;
    glideTo(st.sents[target].y);
    if (st.mode === "ended") enterMode("pause");
    render();
  }
  function jumpSection(k) {
    if (!st || !st.labels[k]) return;
    var lb = st.labels[k];
    if (lb.si < st.sents.length && st.sents[lb.si].sec === k) {
      st.si = lb.si;
      glideTo(st.sents[lb.si].y);
    } else {
      glideTo(lb.y);
    }
    if (st.mode === "ended") enterMode("pause");
    render();
  }
  function speedHand(delta) {
    var s = st.set;
    if (s.lengthSec > 0) { s.speed = speedForWpm(curWpm()); s.lengthSec = 0; }
    s.speed = clamp(s.speed + delta, SPEED_MIN, SPEED_MAX);
    save(); syncUi(); render();
  }
  function setLength(sec) {
    st.set.lengthSec = sec <= 0 ? 0 : clamp(Math.round(sec), LENGTH_MIN, LENGTH_MAX);
    save(); syncUi(); render();
  }
  function stepLength(delta) {
    var cur = st.set.lengthSec;
    if (!(cur > 0)) cur = Math.max(LENGTH_MIN, Math.round(estSec() / 5) * 5);
    setLength(Math.max(LENGTH_MIN, cur + delta));
  }
  function setSize(v) {
    var nv = clamp(v, SIZE_MIN, SIZE_MAX);
    if (nv === curSize()) return;
    setCurSize(nv);
    layout();
    save(); syncUi(); render();
  }
  function applySetting(k, v) {
    var s = st.set;
    if (k === "camera") setCurCam(v);
    else if (k === "size") setCurSize(v);
    else if (k === "length" || k === "lengthSec") s.lengthSec = Number(v) <= 0 ? 0 : clamp(Math.round(Number(v)), LENGTH_MIN, LENGTH_MAX);
    else s[k] = v;
  }
  function patchSettings(patch) {
    if (!st || !patch) return;
    for (var k in patch) { if (Object.prototype.hasOwnProperty.call(patch, k)) applySetting(k, patch[k]); }
    st.set = sanitize(st.set, st.film);
    layout(); save(); syncUi(); render();
  }
  function onChip(b) {
    var g = b.getAttribute("data-group"), v = b.getAttribute("data-v");
    var p = {};
    if (g === "length") p.lengthSec = Number(v);
    else if (g === "camera") p.camera = v;
    else if (v === "t") p[g] = !st.set[g];
    else p[g] = Number(v);
    patchSettings(p);
  }
  function nudge(px) {
    st.glide = null;
    st.y = clamp(st.y + px, st.minY, st.maxY);
    followSentence();
    if (st.mode === "ended" && st.y < st.maxY) enterMode("pause");
    render();
  }
  function snapToSentence() {
    var best = 0, bd = Infinity;
    for (var i = 0; i < st.sents.length; i++) {
      var d = Math.abs(st.sents[i].y - st.y);
      if (d < bd) { bd = d; best = i; }
    }
    if (st.sents.length) { st.si = best; glideTo(st.sents[best].y); }
  }
  function touched() {
    if (!st) return;
    st.controlsLeft = CONTROLS_MS;
    if (st.mode === "play" || st.mode === "count") render();
  }

  // ---------- events ----------
  function on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    st.listeners.push([target, type, fn, opts]);
  }
  function inUi(t) { return !!(t && t.closest && t.closest(".tp-ui")); }

  function bind() {
    var ov = st.overlay;
    on(ov, "pointerdown", function (e) {
      if (inUi(e.target)) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      st.p = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(), lastY: e.clientY, moved: false, y0: st.y };
      touched();
      try { ov.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    on(ov, "pointermove", function (e) {
      var p = st.p;
      if (!p || p.id !== e.pointerId) return;
      var dist2 = Math.sqrt(Math.pow(e.clientX - p.x, 2) + Math.pow(e.clientY - p.y, 2));
      if (!p.moved) {
        if (dist2 >= 10) { p.moved = true; p.lastY = e.clientY; }
        return;
      }
      var dy = e.clientY - p.lastY;
      p.lastY = e.clientY;
      if (st.mode === "play" || st.mode === "count") { touched(); return; }
      nudge(-dy); // paused: drag scrubs
    });
    on(ov, "pointerup", function (e) {
      var p = st.p;
      if (!p || p.id !== e.pointerId) return;
      st.p = null;
      try { ov.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      var dt = Date.now() - p.t;
      var dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (!p.moved) { if (dt < 500) { if (st.film) st.film.tap(); else toggle(); } return; }
      var flick = Math.abs(dy) > 30 && Math.abs(dy) > Math.abs(dx) && dt < 350;
      if (flick || st.mode === "play" || st.mode === "count") {
        if (Math.abs(dy) > 30 && Math.abs(dy) > Math.abs(dx)) {
          if (st.mode !== "play" && st.mode !== "count") { st.y = p.y0; followSentence(); }
          jump(dy < 0 ? 1 : -1);   // swipe up = forward
        }
      } else if (st.mode !== "ended") {
        snapToSentence();
      }
    });
    on(ov, "pointercancel", function () { st.p = null; });
    on(st.stage, "wheel", function (e) {
      e.preventDefault();
      if (st.mode === "play" || st.mode === "count") return;
      nudge(e.deltaY);
    }, { passive: false });
    // Keep iOS from scrolling/zooming the page underneath (the sheet and the sections strip scroll themselves).
    on(ov, "touchmove", function (e) {
      var t = e.target;
      if (t && t.closest && t.closest(".tp-scroll")) return;
      e.preventDefault();
    }, { passive: false });
    on(ov, "gesturestart", function (e) { e.preventDefault(); }, { passive: false });
    on(ov, "contextmenu", function (e) { e.preventDefault(); });

    // Controls: touches here never toggle play. Buttons drop focus after a click so remote keys never re-press them.
    on(st.bar, "pointerdown", function () { touched(); });
    on(ov, "click", function (e) {
      var b = e.target && e.target.closest ? e.target.closest("button") : null;
      if (!b || !st) return;
      if (b.classList.contains("tp-chip") && b.hasAttribute("data-group")) onChip(b);
      else if (b.classList.contains("tp-sec")) jumpSection(Number(b.getAttribute("data-sec")));
      if (st && !st.sheetOpen) { try { b.blur(); } catch (err) { /* ignore */ } }
    });
    var B = st.btn, U = st.ui;
    on(B.close, "click", close);
    on(B.restart, "click", restart);
    on(B.prev, "click", function () { jump(-1); });
    on(B.next, "click", function () { jump(1); });
    on(B.slower, "click", function () { speedHand(-1); });
    on(B.faster, "click", function () { speedHand(1); });
    on(B.gear, "click", openSheet);
    on(B.doneRestart, "click", function () { restart(); });
    on(B.doneClose, "click", close);
    on(U.done, "click", closeSheet);
    on(st.scrim, "click", function (e) { if (e.target === st.scrim) closeSheet(); });
    on(U.lenMinus, "click", function () { stepLength(-5); });
    on(U.lenPlus, "click", function () { stepLength(5); });
    on(U.spMinus, "click", function () { speedHand(-1); });
    on(U.spPlus, "click", function () { speedHand(1); });
    on(U.szMinus, "click", function () { setSize(curSize() - SIZE_STEP); });
    on(U.szPlus, "click", function () { setSize(curSize() + SIZE_STEP); });

    on(document, "keydown", onKey, true);
    on(document, "keyup", function (e) {
      if (!st || st.sheetOpen) return;
      if (st.film && document.activeElement && document.activeElement.tagName === "BUTTON") return;   // a button he tabbed to
      if (e.key === " " || e.key === "Spacebar" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); }
    }, true);
    on(document, "visibilitychange", function () {
      if (!document.hidden && st) {
        st.lastT = 0;
        if (st.mode === "play") wantWake(true);
      }
    });
    on(window, "resize", function () { if (st) { layout(); syncUi(); render(); } });
    on(window, "orientationchange", function () { if (st) { setTimeout(function () { if (st) { layout(); syncUi(); render(); } }, 250); } });
  }

  function onKey(e) {
    if (!st) return;
    var k = e.key;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (st.sheetOpen) {
      if (k === "Escape") { closeSheet(); e.preventDefault(); e.stopPropagation(); }
      return; // the sheet's own buttons take keys while it is open
    }
    if (st.film) {                         // a clicker works here too; nothing on the keyboard can lose a take
      if (e.repeat) { e.preventDefault(); e.stopPropagation(); return; }       // a key held down is one press, never the second of two
      if (k === "Escape") close();
      else if (k === "+" || k === "=" || k === "-" || k === "_") speedHand(k === "+" || k === "=" ? 1 : -1);
      else if (!st.film.keys(k)) return;
      e.preventDefault(); e.stopPropagation(); return;
    }
    var handled = true;
    var stepPlay = st.set.stepMode && st.mode === "play";
    if (k === " " || k === "Spacebar" || k === "Enter" || k === "k" || k === "K") {
      if (stepPlay) jump(1); else toggle();
    } else if (k === "ArrowRight" || k === "ArrowDown" || k === "PageDown") {
      if (st.set.stepMode && (st.mode === "idle" || st.mode === "pause" || st.mode === "ended")) toggle();
      else jump(1);
    } else if (k === "ArrowLeft" || k === "ArrowUp" || k === "PageUp") { jump(-1); }
    else if (k === "+" || k === "=") { speedHand(1); }
    else if (k === "-" || k === "_") { speedHand(-1); }
    else if (k === "]") { setSize(curSize() + SIZE_STEP); }
    else if (k === "[") { setSize(curSize() - SIZE_STEP); }
    else if (k === "r" || k === "R") { restart(); }
    else if (k === "Escape") { close(); }
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  // ---------- keep awake ----------
  function cancelRelease() {
    if (st && st.releaseTimer) { clearTimeout(st.releaseTimer); st.releaseTimer = 0; }
  }
  function scheduleRelease() {
    cancelRelease();
    st.releaseTimer = setTimeout(function () {
      if (!st) return;
      st.releaseTimer = 0;
      st.wakeWanted = false;
      releaseWake();
    }, 60000);
  }
  function wantWake() {
    if (!st) return;
    st.wakeWanted = true;
    var haveLock = st.lock && !st.lock.released;
    if (haveLock) return;
    if (navigator.wakeLock && navigator.wakeLock.request) {
      var tried = st;
      try {
        navigator.wakeLock.request("screen").then(function (l) {
          if (!st || st !== tried || !st.wakeWanted) { try { l.release(); } catch (e) { /* ignore */ } return; }
          st.lock = l;
          updateNote();
          try { l.addEventListener("release", function () { if (st && st.lock === l) { st.lock = null; updateNote(); } }); } catch (e) { /* ignore */ }
        }).catch(function () { if (st === tried) startVideo(); });
      } catch (e) { startVideo(); }
    } else {
      startVideo();
    }
  }
  function releaseWake() {
    if (!st) return;
    if (st.lock) { try { st.lock.release(); } catch (e) { /* ignore */ } st.lock = null; }
    stopVideo();
  }
  // One quiet line in the control bar: the pace warning, else the dim tip unless a real wake lock is held.
  function updateNote() {
    if (!st) return;
    var msg = "";
    if (st.set.lengthSec > 0 && curWpm() > FAST_WPM) msg = "That's fast for this many words";
    else if (!(st.lock && !st.lock.released)) msg = "Screen may dim: set Auto-Lock to Never for the shoot.";
    if (st.noteEl.textContent !== msg) st.noteEl.textContent = msg;
    st.noteEl.classList.toggle("tp-note-warn", msg.indexOf("fast") >= 0);
    st.noteEl.hidden = !msg;
  }
  function startVideo() {
    if (!st || st.film) return;            // a second video playing could take the camera
    try {
      if (!st.video) {
        var v = document.createElement("video");
        v.className = "tp-video";
        v.setAttribute("playsinline", "");
        v.setAttribute("webkit-playsinline", "");
        v.setAttribute("muted", "");
        v.muted = true; v.loop = true; v.defaultMuted = true;
        v.setAttribute("aria-hidden", "true");
        var mp4 = v.canPlayType && v.canPlayType("video/mp4");
        var webm = v.canPlayType && v.canPlayType("video/webm");
        if (mp4) v.src = "data:video/mp4;base64," + MP4;
        else if (webm) v.src = "data:video/webm;base64," + WEBM;
        else { updateNote(); return; }
        st.overlay.appendChild(v);
        st.video = v;
      }
      var pr = st.video.play();
      if (pr && pr.catch) pr.catch(function () { updateNote(); });
    } catch (e) { updateNote(); }
  }
  function stopVideo() {
    if (st && st.video) { try { st.video.pause(); } catch (e) { /* ignore */ } }
  }

  // ---------- close ----------
  function close() {
    if (!st) return;
    if (st.film && !st.film.leave()) return;                 // a take is running or not saved yet
    if (st.saveTimer) saveNow();
    var s = st;
    s.open = false;
    try { cancelAnimationFrame(s.raf); } catch (e) { /* ignore */ }
    cancelRelease();
    for (var i = 0; i < s.listeners.length; i++) {
      var l = s.listeners[i];
      try { l[0].removeEventListener(l[1], l[2], l[3]); } catch (e) { /* ignore */ }
    }
    if (s.lock) { try { s.lock.release(); } catch (e) { /* ignore */ } s.lock = null; }
    if (s.video) { try { s.video.pause(); s.video.removeAttribute("src"); s.video.load(); } catch (e) { /* ignore */ } }
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        var ex = document.exitFullscreen || document.webkitExitFullscreen;
        if (ex) { var pr = ex.call(document); if (pr && pr.catch) pr.catch(function () {}); }
      }
    } catch (e) { /* ignore */ }
    try { if (s.overlay.parentNode) s.overlay.parentNode.removeChild(s.overlay); } catch (e) { /* ignore */ }
    unlockPage();
    st = null;
    if (s.film) s.film.closed();
  }

  // ---------- public ----------
  function keyEvent(name) {
    return { key: name, metaKey: false, ctrlKey: false, altKey: false, preventDefault: function () {}, stopPropagation: function () {} };
  }
  BCg.prompter = {
    open: open,
    close: close,
    // test helpers (tests/prompter-harness.html, tests/prompter-extras.test.html); time is driven by _tick, never real time
    _tick: function (ms) { step(ms); },
    _tap: function () { toggle(); },
    _state: function () {
      return st ? {
        mode: st.mode, y: st.y, minY: st.minY, maxY: st.maxY, speed: st.set.speed, size: curSize(), pps: pps(),
        wpm: curWpm(), words: st.words, readY: st.readY, lineH: st.lineH, gliding: !!st.glide,
        sheetOpen: st.sheetOpen, controls: st.bar.classList.contains("tp-show"), settings: JSON.parse(JSON.stringify(st.set))
      } : null;
    },
    _set: function (patch) { patchSettings(patch); return st ? JSON.parse(JSON.stringify(st.set)) : null; },
    _sentences: function () {
      if (!st) return null;
      return {
        count: st.sents.length, index: st.si, section: currentSection(),
        labels: st.labels.map(function (l) { return { text: l.text, index: l.si }; })
      };
    },
    _step: function (n) { jump(n || 1); },
    _section: function (k) { jumpSection(k); },
    _key: function (name) { onKey(keyEvent(name)); },
    _elapsed: function () { return st ? st.elapsed : 0; },
    _freeze: function (on) { if (st) st.frozen = on !== false; },
    _sheet: function (on) { if (on === false) closeSheet(); else openSheet(); },
    _save: function () { saveNow(); }
  };

  BCg.actions.register({
    id: "prompter",
    label: "Teleprompter",
    description: "Read it full screen",
    order: 30,
    primary: true,
    run: function (note) { open(note && note.id); }
  });
})();
