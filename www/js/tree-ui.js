/* Frameworks: the tree as a tab, one idea at a time, and the ties between a note and the ideas it comes from.
   Loading, searching and asking live in tree.js. Without a tree on this device nothing here shows at all.
   Honest marks, on every screen: quotation marks only round his exact words; "placed" wherever an idea stands under a parent
   he never named; a summary is called a summary; credit, doubt about the speaker and one athlete's case are said out loud. */
(function () {
  "use strict";
  var BC = window.BC, T = BC && BC.tree;
  if (!T) return;
  var $ = function (id) { return document.getElementById(id); };
  var tab = $("tab-tree"), listEl = $("tree-list"), strip = $("tie-strip"), field = $("editor-text");
  var WHO = ["High school runner", "Adult runner", "Parent", "Coach"], JOB = ["Understand it", "Try it", "Trust me"];
  var SHOW = [["idea", "Just the idea"], ["piece", "A piece of it"], ["whole", "The whole thing"]];
  var PRIVATE = ["call", "coaching answer", "plan note"];
  var PICKS = 3, WHOLE_MAX = 8, FEW = 6, MIN_WORDS = 6, OLD_MONTHS = 9, READ_MS = 60000;

  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(text, cls, fn, label) { var b = h("button", cls || "plain-btn", text); b.type = "button"; if (label) b.setAttribute("aria-label", label); b.addEventListener("click", fn); return b; }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }
  function noteOf(id) { var n = id && BC.store.get(id); return n && !n.deleted ? n : null; }
  function open() { return noteOf(BC.ui.currentNoteId()); }
  function count(text) { return (String(text || "").match(/[A-Za-z0-9]+/g) || []).length; }
  function tieIds(n) { return T.tiesOf(n).map(function (t) { return T.id(t.i); }); }
  function tiedNotes(id) { return BC.store.all().filter(function (n) { return tieIds(n).indexOf(id) >= 0; }); }
  function quoted(t) { return "\u201c" + t.charAt(0).toUpperCase() + t.slice(1) + "\u201d"; }

  /* ---------- what may be said about an idea ---------- */
  // A quote is [his words, where, when, public, fit]. Fit was judged line by line when the tree was packed: 0 never goes into a note,
  // 1 can, 2 is worth hearing on its own. Never a private line from an idea where anything was about one athlete, or where the speaker is in doubt.
  function usable(x, q) { return q[4] >= 1 && !/\[|\]/.test(q[0]) && !((x.one || x.un) && !q[3]) && !(x.cr && x.cr[1] === 2) && !x.ev; }
  function isCut(q) { return /\S\s*(?:\.\.\.|\u2026)\s*\S/.test(q[0]); }   // two pieces with something left out: fine to read, not to say on camera
  function best(x, film) {
    var at = function (q) { return (isCut(q) ? 4 : 0) + (hush(q) ? 2 : 0) + (q[4] === 2 ? 0 : 1); };   // whole before pieced together, public before private, then the stronger one
    return (x.q || []).filter(function (q) { return usable(x, q) && !(film && isCut(q)); }).sort(function (a, b) { return at(a) - at(b); })[0] || null;
  }
  function plainlyHis(x) { return "xpst".indexOf(x.l) >= 0 && !x.one && !x.cr && !x.ev && !x.un && x.st !== "unsettled"; }
  // the card on the tab only offers what is plainly his, general, and said in words worth hearing
  function offered(x) { var q = best(x); return !!q && q[4] === 2 && plainlyHis(x); }
  function unposted() { return Object.keys(T.get().ideas).filter(function (id) { var x = T.idea(id); return !x.pub && plainlyHis(x) && best(x); }).sort(function (a, b) { return "xpst".indexOf(T.idea(a).l) - "xpst".indexOf(T.idea(b).l) || (a < b ? -1 : 1); }); }
  function hush(q) { return !q[3] && PRIVATE.indexOf(q[1]) >= 0; }
  function from(q) { return (hush(q) ? "Said privately: " : "") + q[1] + (q[2] ? ", " + q[2] : ""); }
  function monthsAgo(ym) { var m = /^(\d{4})-(\d\d)/.exec(ym || ""), d = new Date(); return m ? (d.getFullYear() - m[1]) * 12 + d.getMonth() + 1 - m[2] : 999; }
  function posts(n) { return n ? plural(n, "post") : ""; }

  function placed(x) { return x.b ? h("span", "tr-placed", "placed") : null; }
  // one row for an idea, the same everywhere it is listed. under: say which idea it stands below
  function row(id, under, onTap) {
    var x = T.idea(id), b = btn(null, "row tr-row", onTap || function () { show(id); }), main = h("span", "row-main"), meta = h("span", "row-meta");
    if (x.s) { main.appendChild(h("span", "tr-short", x.s)); main.appendChild(h("span", "tr-phrase", x.t)); }
    else main.appendChild(h("span", "row-title tr-title", x.t));
    if (under && x.p) meta.appendChild(h("span", null, "under " + (T.idea(x.p).s || T.idea(x.p).t)));
    if (placed(x) && (under || !x.s)) meta.appendChild(placed(x));
    var n = x.br || (x.pub && x.pub[0]);
    if (n) meta.appendChild(h("span", null, posts(n)));
    if (meta.firstChild) main.appendChild(meta);
    b.appendChild(main); b.setAttribute("data-idea", id);
    return b;
  }

  /* ---------- the tab ---------- */
  var drawn = "", skip = 0;
  function pool() {
    var day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000), busy = Object.create(null), fresh = Date.now() - 60 * 86400000;
    BC.store.all().forEach(function (n) { if (n.updatedAt > fresh) tieIds(n).forEach(function (i) { busy[i] = 1; }); });
    function mix(id) { return parseInt(BC.util.hash(id + ":" + day), 36); }
    return Object.keys(T.get().ideas).filter(function (id) {
      var x = T.idea(id);
      return offered(x) && !busy[id] && (!x.pub || monthsAgo(x.pub[2]) >= OLD_MONTHS);
    }).sort(function (a, b) { return mix(a) - mix(b); });
  }
  function pickCard() {
    var all = pool();
    if (!all.length) return null;
    var id = all[skip % all.length], x = T.idea(id), q = best(x), card = h("section", "tr-pick");
    card.setAttribute("aria-label", "An idea to make something from");
    card.appendChild(h("p", "tr-kicker", x.pub ? "Last posted " + x.pub[1] : "Nothing posted on this yet"));
    var t = btn(x.t, "tr-pick-title", function () { show(id); }); card.appendChild(t);
    card.appendChild(h("p", "tr-quote", quoted(T.cut(q[0], 180)))); card.appendChild(h("p", "tr-from", from(q)));
    var acts = h("div", "tr-acts");
    acts.appendChild(btn("Start a piece", "gold-btn", function () { start(id); }));
    acts.appendChild(btn("Another", "plain-btn", function () { skip++; drawn = ""; renderTab(""); }, "Another idea"));
    card.appendChild(acts);
    return card;
  }
  function renderTab(query) {
    var tree = T.get(), q = String(query || "").trim();
    if (!tree) return;
    var key = [tree.v, q, skip, BC.store.all().filter(function (n) { return T.tiesOf(n).length; }).map(function (n) { return n.id + tieIds(n); }).join(), BC.findsUi ? BC.findsUi.key() : ""].join("|");
    if (key === drawn) return;   // the list redraws on every sync; his place in it stays
    drawn = key;
    clear(listEl);
    if (BC.findsUi && !q) BC.findsUi.top(listEl);
    if (q) {
      var hits = T.find(q);
      if (!hits.length) { listEl.appendChild(h("p", "empty", "None of your ideas has those words. Try one word.")); return; }
      if (hits.near) listEl.appendChild(h("p", "tr-near", "Closest matches"));
      more(listEl, hits, 30, function (id) { return row(id, true); });
      return;
    }
    var card = pickCard();
    if (card) listEl.appendChild(card);
    if (BC.findsUi) BC.findsUi.rows(listEl);
    tree.top.forEach(function (id) { listEl.appendChild(row(id)); });
    function shelfRow(name, meta, says, ids) {
      if (!ids.length) return;
      var b = btn(null, "row tr-row", function () { list(name, says, ids); }), m = h("span", "row-main");
      m.appendChild(h("span", "row-title", name)); m.appendChild(h("span", "row-meta", plural(ids.length, "idea") + meta));
      b.appendChild(m); listEl.appendChild(b);
    }
    shelfRow("Not posted yet", " you\u2019ve said, never in public", "You have these in your own words. Nothing public on file for any of them.", unposted());
    shelfRow("Loose pieces", " without a place yet", "Ideas that don\u2019t sit under anything yet.", tree.loose);
    var d = /^(\d{4})-(\d\d)-(\d\d)/.exec(tree.built || ""), on = d && new Date(+d[1], d[2] - 1, +d[3]), now = new Date();
    if (d) listEl.appendChild(h("p", "tr-foot", "Your tree as of " + (on.toDateString() === now.toDateString() ? "today" :
      on.toLocaleDateString("en-US", on.getFullYear() === now.getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" }))));
  }
  // the first n, then the rest behind one tap. name: remembers the tap for when he comes back to this screen
  function more(box, ids, n, make, name) {
    var v = name && view, all = v && v.open["more " + name];
    ids = ids.filter(function (id) { return T.idea(id); });
    ids.slice(0, all ? ids.length : n).forEach(function (id) { box.appendChild(make(id)); });
    if (all || ids.length <= n) return;
    var b = btn("Show " + (ids.length - n) + " more", "tr-more", function () { if (v) v.open["more " + name] = 1; b.remove(); ids.slice(n).forEach(function (id) { box.appendChild(make(id)); }); });
    box.appendChild(b);
  }

  /* ---------- the panel: one thing at a time, with a way back ---------- */
  // each screen keeps its place: how far down he was, and what he had opened
  var panel = null, body = null, stack = [], view = null, about = "";   // about: the note a panel belongs to, when it belongs to one
  function push(draw) {
    if (!panel) {
      body = h("div", "tr-body");
      stack = [];
      panel = BC.ui.openPanel({ title: "Frameworks", body: body, onClose: function () { panel = body = view = null; stack = []; about = ""; } });
    } else if (view) view.top = body.parentNode.scrollTop;
    view = { draw: draw, top: 0, open: {} };
    stack.push(view); drawAt(0);
  }
  function drawAt(top) {
    clear(body); body.className = "tr-body";
    if (stack.length > 1) body.appendChild(btn("\u2039 Back", "tr-back", function () { stack.pop(); view = stack[stack.length - 1]; drawAt(view.top); }));
    view.draw(body);
    if (body && body.parentNode) body.parentNode.scrollTop = top;
  }
  function redraw() { if (body) drawAt(body.parentNode ? body.parentNode.scrollTop : 0); }
  function shut() { if (panel) panel.close(); }
  function list(title, says, ids) {
    push(function (box) {
      box.appendChild(h("h3", "tr-name", title));
      if (says) box.appendChild(h("p", "tr-says", says));
      more(box, ids, 40, function (id) { return row(id); }, "list");
    });
  }
  function fold(box, label, fill) {
    var v = view, key = "fold " + label.replace(/ \(\d+\)$/, ""), isOpen = v.open[key], inner = h("div", "tr-in");
    var b = btn(null, "tr-fold", function () { var on = inner.hidden; inner.hidden = !on; v.open[key] = on; b.setAttribute("aria-expanded", String(on)); if (on && !inner.firstChild) fill(inner); });
    b.appendChild(h("span", null, label)); b.appendChild(h("span", "tr-mark"));
    inner.hidden = !isOpen; b.setAttribute("aria-expanded", String(!!isOpen));
    if (isOpen) fill(inner);
    box.appendChild(b); box.appendChild(inner);
  }

  /* ---------- one idea ---------- */
  function show(id) { push(function (box) { var now = T.id(id); if (T.idea(now)) idea(box, now); else gone(box); }); }
  function gone(box) { box.appendChild(h("p", "tr-says", "This idea isn\u2019t in the newest copy of your tree.")); }
  function quoteBlock(x, id, q) {
    var b = h("div", "tr-said"), n = open();
    b.appendChild(h("p", "tr-quote", quoted(q[0])));
    b.appendChild(h("p", "tr-from", from(q)));
    if (n && usable(x, q)) b.appendChild(btn("Put in my note", "plain-btn tr-put", function () { put(id, q[0]); }));
    return b;
  }
  function idea(box, id) {
    var x = T.idea(id), n = open(), tied = n && tieIds(n).indexOf(id) >= 0, qs = x.q || [], flags = h("div", "tr-flags");
    if (x.p) {
      var up = btn(null, "tr-up", function () { show(x.p); });
      up.appendChild(h("span", "tr-kicker", "Why")); up.appendChild(h("span", "tr-up-name", T.idea(x.p).s || T.idea(x.p).t));
      if (x.b) up.appendChild(placed(x));
      box.appendChild(up);
    }
    if (x.s) box.appendChild(h("p", "tr-short tr-short-big", x.s));
    box.appendChild(h("h3", "tr-name", x.t));
    if (qs.length) box.appendChild(quoteBlock(x, id, qs[0]));
    else summary(box, x);

    function flag(t, sub) { var f = h("p", "tr-flag"); f.appendChild(h("strong", null, t)); if (sub) f.appendChild(h("span", null, " " + sub)); flags.appendChild(f); }
    if (x.ev === "o") flag("Seen in your plans.", "You haven\u2019t said this one.");
    if (x.ev === "u" || x.un) flag("Not sure who said it.", "The recording doesn\u2019t settle whether it was you.");
    if (x.cr) flag(x.cr[1] === 2 ? "Mostly someone else\u2019s." : "Someone else is in this.", x.cr[0]);
    if (x.one === 1) flag("One case, not a rule.", "Said about one athlete or one race.");
    if (flags.firstChild) box.appendChild(flags);
    if (x.one === 2) box.appendChild(h("p", "tr-from tr-part", "Some of what\u2019s on file here was about one athlete or one race."));

    var acts = h("div", "tr-acts");
    acts.appendChild(btn("Start a piece", "gold-btn", function () { start(id); }));
    if (n) acts.appendChild(btn(tied ? "Untie from this note" : "Tie to this note", "plain-btn", function () { if (tied) untie(n.id, id, true); else tie(n.id, [{ i: id }], true); redraw(); }));
    box.appendChild(acts);

    var kids = T.kids(id);
    if (kids.length) {
      box.appendChild(h("h4", "tr-head", "How (" + kids.length + ")"));
      more(box, kids, FEW, function (k) { return row(k); }, "how");
    }
    if (qs.length) fold(box, "What it says", function (b) { summary(b, x); });
    if (qs.length > 1) fold(box, "More of your words (" + (qs.length - 1) + ")", function (b) { qs.slice(1).forEach(function (q) { b.appendChild(quoteBlock(x, id, q)); }); });
    if (x.v) fold(box, x.st === "unsettled" ? "Two views on file" : x.st === "swing" ? "You moved off this and came back" : "You changed your mind here", function (b) {
      x.v.forEach(function (v) { b.appendChild(h("p", "tr-kicker", v[2] ? (/ to /.test(v[0]) ? "Now, " : "Now, since ") + v[0] : v[0])); b.appendChild(h("p", "tr-says", v[1])); });
    });
    if (x.x) fold(box, "Pulls against (" + x.x.length + ")", function (b) {
      x.x.forEach(function (p) { if (!T.idea(p[0])) return; b.appendChild(row(p[0], true)); b.appendChild(h("p", "tr-from", "Tree note: " + p[1])); });
    });
    var made = tiedNotes(id);
    if (x.pub || x.old || made.length) fold(box, "Made from this" + (made.length ? " (" + made.length + ")" : ""), function (b) {
      b.appendChild(h("p", "tr-says", x.pub ? "Said in public " + (x.pub[0] === 1 ? "once, " : x.pub[0] + " times, last in ") + x.pub[1] + "." : "Nothing public on file yet."));
      if (x.old) b.appendChild(h("p", "tr-says", plural(x.old, "older post") + (x.old === 1 ? " holds" : " hold") + " your earlier view."));
      made.forEach(function (m) {
        var r = btn(null, "row tr-row", function () { if (!BC.ui.isWide()) shut(); BC.ui.openNote(m.id); }), s = h("span", "row-main");
        s.appendChild(h("span", "row-title", BC.util.title(m))); s.appendChild(h("span", "row-meta", { thoughts: "Thought", outlines: "Outline", scripts: "Script" }[m.shelf] + ", " + BC.util.fmtDate(m.updatedAt)));
        r.appendChild(s); b.appendChild(r);
      });
    });
    var also = (x.lk || []).concat(x.cb || []).filter(function (k, i, a) { return a.indexOf(k) === i; });
    if (also.length) fold(box, "See also (" + also.length + ")", function (b) { also.forEach(function (k) { if (T.idea(k)) b.appendChild(row(k, true)); }); });
  }
  function summary(box, x) {
    var one = T.first(x.say), rest = String(x.say || "").trim();
    box.appendChild(h("p", "tr-kicker", x.ev === "o" ? "What your plans show" : "Summary, not your exact words"));
    var p = h("p", "tr-says", one); box.appendChild(p);
    if (rest.length > one.length + 1) { var b = btn("Read the rest", "tr-more tr-more-in", function () { p.textContent = rest; b.remove(); }); box.appendChild(b); }
    if (x.why) box.appendChild(h("p", "tr-says", "Why: " + x.why));
  }

  /* ---------- ties ---------- */
  function tie(noteId, ties, say) {
    var n = noteOf(noteId); if (!n) return;
    var have = T.tiesOf(n), ids = tieIds(n), add = ties.filter(function (t) { return ids.indexOf(T.id(t.i)) < 0; });
    if (!add.length) return;
    if (have.length >= T.maxTies) { if (say) BC.ui.toast("This note is tied to " + T.maxTies + " ideas already. Untie one first."); return; }
    BC.store.setTies(noteId, { ideas: (T.withTies(null, have.concat(add)) || {}).ideas });
    if (say) BC.ui.toast("Tied to " + T.idea(add[0].i).t + ".", { actionLabel: "Undo", onAction: function () { add.forEach(function (t) { untie(noteId, t.i); }); redraw(); } });
  }
  function untie(noteId, id, say) {
    var n = noteOf(noteId); if (!n) return;
    var was = T.tiesOf(n), a = asked[noteId], x = T.idea(id);
    BC.store.setTies(noteId, { ideas: was.filter(function (t) { return T.id(t.i) !== T.id(id); }) });
    if (!say) return;
    if (a && a.off) a.off[T.id(id)] = 1;   // he said no to it: it isn't offered again
    BC.ui.toast("Untied from " + (x ? x.t : "that idea") + ".", { actionLabel: "Undo", onAction: function () {
      var m = noteOf(noteId); if (!m) return;
      var now = T.tiesOf(m), at = was.map(function (t) { return T.id(t.i); }).indexOf(T.id(id));
      if (at >= 0 && tieIds(m).indexOf(T.id(id)) < 0) { now.splice(at, 0, was[at]); BC.store.setTies(noteId, { ideas: (T.withTies(null, now) || {}).ideas }); }
      redraw(); paint();
    } });
  }
  // an exact quote of his goes in at the end of the open note
  function put(id, q) {
    BC.ui.flushEditor();
    var n = open(); if (!n) return;
    var had = tieIds(n).indexOf(T.id(id)) >= 0, was = n.text, now = was.replace(/\s+$/, "") + (was.trim() ? "\n\n" : "") + q.charAt(0).toUpperCase() + q.slice(1);
    BC.store.update(n.id, { text: now }); tie(n.id, [{ i: id }]);
    if (!window.matchMedia("(min-width: 900px)").matches) shut();
    BC.ui.openNote(n.id);
    BC.ui.toast("Added at the end of your note.", { actionLabel: "Undo", onAction: function () {
      var m = noteOf(n.id);
      if (!m || m.text !== now) return BC.ui.toast("The note has changed since, so it stays.");
      BC.store.update(n.id, { text: was }); if (!had) untie(n.id, id);
      BC.ui.openNote(n.id);
    } });
  }

  /* ---------- the strip on a note: one tap reads it, the main idea is tied, everything else waits behind one button ---------- */
  var asked = Object.create(null), painted = "";   // note id -> {busy} or {more: [ties], against, fresh, none, base, off}, kept until the app closes
  function read(noteId) {
    BC.ui.flushEditor();
    var n = noteOf(noteId); if (!n || (asked[noteId] && asked[noteId].busy)) return;
    var before = asked[noteId], job = asked[noteId] = { busy: true }, base = T.flat(n.text), stop = window.AbortController ? new AbortController() : null, timer;
    paint();
    Promise.race([T.match(n, stop && stop.signal), new Promise(function (_, no) {
      timer = setTimeout(function () { no(Object.assign(new Error("slow"), { code: "slow" })); if (stop) stop.abort(); }, BC.treeUiCheck.readMs || READ_MS);
    })]).then(function (got) {
      clearTimeout(timer);
      if (asked[noteId] !== job) return;
      var now = noteOf(noteId), ids = now ? tieIds(now) : [], list = got.ties.filter(function (t) { return ids.indexOf(t.i) < 0; });
      asked[noteId] = { more: list, against: got.against, fresh: got.fresh, none: !list.length && !ids.length, base: base, off: Object.create(null) };
      if (now && !ids.length && list.length) tie(noteId, [list.shift()]);
      paint();
    }, function (e) {
      clearTimeout(timer);
      if (asked[noteId] !== job) return;
      if (before) asked[noteId] = before; else delete asked[noteId];
      paint();
      if (window.console) console.warn("frameworks:", e && (e.code || e.message));
      BC.ui.toast(e && (e.code === "unavailable" || e.code === "not_granted") ? "Claude can\u2019t read it here. You can pick the idea yourself." : e && e.code === "slow" ? "That took too long. Try again, or pick it yourself." : "That didn\u2019t work. Try again.",
        { actionLabel: "Pick one", onAction: function () { var o = open(); if (!noteOf(noteId)) return; if (!o || o.id !== noteId) BC.ui.openNote(noteId); picker(noteId); } });
    });
  }
  // What the reading found that still holds: a line he has since taken out of the note takes its suggestion with it
  // his lines as he said them: a gap shows between two that weren't next to each other, so it never reads as one sentence he didn't say
  function together(noteId, l) {
    var base = (asked[noteId] || {}).base || "";
    return l.reduce(function (s, x, i) { return i ? s + (base.indexOf(T.flat(l[i - 1] + " " + x)) >= 0 ? " " : " \u2026 ") + x : x; }, "");
  }
  function found(n) {
    var a = asked[n.id] || {}, now = T.flat(n.text), ids = tieIds(n), base = a.base || "";
    function here(l) { var f = T.flat(l); return base.indexOf(f) < 0 || now.indexOf(f) >= 0; }
    var o = {
      ideas: (a.more || []).filter(function (t) { return T.idea(t.i) && ids.indexOf(T.id(t.i)) < 0 && !a.off[T.id(t.i)] && t.l.some(here); }),
      against: (a.against || []).filter(function (t) { return T.idea(t.i) && t.l.some(here); }),
      fresh: (a.fresh || []).filter(function (l) { return here(l) && !T.filed(l); }),
      none: !!a.none && now === base
    };
    var shown = o.against.map(function (t) { return together(n.id, t.l); }).concat(o.fresh);
    o.sent = sent(n).filter(function (f) { return shown.indexOf(f.t) < 0; });
    o.todo = o.ideas.length + shown.filter(function (l) { return !state(l, n); }).length;
    return o;
  }
  function noteShown(n) {
    var id = n && n.id || "";
    if (about && id !== about) shut(); else if (id !== painted && panel) redraw();
    paint();
  }
  function lines(n) { return (n.origin && Array.isArray(n.origin.forTree) ? n.origin.forTree : []).filter(function (f) { return f && f.t; }); }
  function sent(n) { return lines(n).filter(function (f) { return !f.x; }); }   // x: he took it back; the mark stays so another device can't bring it back
  function paint() {
    var n = open(), tree = T.get(), id = n ? n.id : "", same = id === painted;
    painted = id;
    if (!n || !tree) { strip.hidden = true; clear(strip); return; }
    var ties = T.tiesOf(n).filter(function (t) { return T.idea(t.i); }), a = asked[n.id] || {}, f = found(n), chips = strip.querySelector(".tie-chips"), left = same && chips ? chips.scrollLeft : 0;
    // it never pushes his words down while he is typing them: it waits until he stops
    if (same && strip.hidden && document.activeElement === field) return;
    clear(strip);
    strip.hidden = !ties.length && !a.busy && !f.none && !f.todo && !f.sent.length && count(n.text) < MIN_WORDS;
    if (strip.hidden) return;
    chips = h("div", "tie-chips"); strip.appendChild(chips);
    ties.forEach(function (t) {
      var x = T.idea(t.i), c = h("span", "tie-chip");
      c.appendChild(btn(x.s || x.t, "tie-name", function () { shut(); show(t.i); }));
      c.appendChild(btn("\u00d7", "tie-x", function () { untie(n.id, t.i, true); if (panel) redraw(); }, "Untie " + x.t));
      chips.appendChild(c);
    });
    if (a.busy) { chips.appendChild(h("span", "tie-say", "Reading your note\u2026")); strip.setAttribute("aria-busy", "true"); return; }
    strip.removeAttribute("aria-busy");
    var piece = n.origin && n.origin.piece, waits = lines(n).filter(function (l) { return !l.x && !T.filed(l.t); }).length;
    if (f.none && !f.against.length) chips.appendChild(h("span", "tie-say", "No framework in this one."));
    if (piece && piece.who) chips.appendChild(h("span", "tie-for", "For: " + piece.who.toLowerCase() + (piece.job ? " \u00b7 " + piece.job.toLowerCase() : "")));
    if (!ties.length && !f.none && !f.todo) chips.appendChild(btn("Tie to your frameworks", "tie-ask", function () { read(n.id); }));
    if (f.todo || waits) strip.appendChild(btn(f.todo ? f.todo + " more" : waits + " sent", "tie-add tie-more", function () { also(n.id); }, f.todo ? plural(f.todo, "more thing") + " in this note" : plural(waits, "line") + " sent to your tree"));
    if (ties.length || f.none || f.todo || waits) strip.appendChild(btn("+", "tie-add tie-plus", function () { picker(n.id); }, "Tie another idea"));
    chips.scrollLeft = left;
  }

  /* ---------- the rest of what is in the note: other ideas, lines that go against the tree, lines that aren't in it ---------- */
  function send(noteId, line, kind, id) {
    var n = noteOf(noteId); if (!n) return;
    var f = { t: line, d: new Date().toISOString().slice(0, 10), k: kind }; if (id) f.i = id;
    BC.store.setTies(noteId, { forTree: lines(n).filter(function (l) { return l.t !== line; }).concat([f]) }); redraw(); paint();
  }
  function takeBack(noteId, line) {
    var n = noteOf(noteId); if (!n) return;
    BC.store.setTies(noteId, { forTree: lines(n).map(function (l) { return l.t === line ? { t: line, x: 1 } : l; }) }); redraw(); paint();
  }
  function state(line, n) { return T.filed(line) ? "In your tree" : sent(n).some(function (f) { return f.t === line; }) ? "Waiting to be filed" : ""; }
  function lineCard(box, line, n, label, kind, id) {
    var c = h("div", "tr-said"), s = state(line, n);
    c.appendChild(h("p", "tr-quote", line));
    if (s) {
      c.appendChild(h("p", "tr-from", s));
      if (s !== "In your tree") c.appendChild(btn("Take it back", "tr-more tr-more-in", function () { takeBack(n.id, line); }));
    } else c.appendChild(btn(label, "plain-btn tr-put", function () { send(n.id, line, kind, id); }));
    box.appendChild(c);
  }
  function also(noteId) {
    shut();
    push(function (box) {
      var n = noteOf(noteId); if (!n) return;
      var f = found(n), any = f.ideas.length + f.against.length + f.fresh.length + f.sent.length;
      box.appendChild(h("h3", "tr-name", "Also in this note"));
      if (!any) box.appendChild(h("p", "tr-says", "Nothing left. That\u2019s everything in this one."));
      if (f.ideas.length) box.appendChild(h("h4", "tr-head", "Other ideas in it"));
      f.ideas.forEach(function (t) {
        var c = h("div", "tr-said");
        c.appendChild(h("p", "tr-quote", together(n.id, t.l)));
        c.appendChild(row(t.i, true));
        c.appendChild(btn("Tie to this note", "plain-btn", function () { tie(n.id, [t], true); redraw(); paint(); }, "Tie to this note: " + T.idea(t.i).t));
        box.appendChild(c);
      });
      if (f.against.length) box.appendChild(h("h4", "tr-head", "Goes against your tree"));
      f.against.forEach(function (t) {
        box.appendChild(h("p", "tr-kicker", "Your note")); lineCard(box, together(n.id, t.l), n, "I think this now", "change", t.i);
        box.appendChild(h("p", "tr-kicker", "Your tree")); box.appendChild(row(t.i, true));
      });
      if (f.fresh.length) {
        box.appendChild(h("h4", "tr-head", "Not in your tree yet?"));
        box.appendChild(h("p", "tr-says", "Send one and it gets filed the next time the tree is worked on."));
        f.fresh.forEach(function (l) { lineCard(box, l, n, "Send to my tree", "new"); });
      }
      if (f.sent.length) box.appendChild(h("h4", "tr-head", "Sent to your tree"));
      f.sent.forEach(function (l) { lineCard(box, l.t, n, "", l.k, l.i); });
    });
    about = noteId;
  }

  /* ---------- picking an idea himself ---------- */
  function picker(noteId) {
    shut();
    var typed = "";
    push(function (box) {
      var n = noteOf(noteId); if (!n) return;
      box.appendChild(h("h3", "tr-name", "Tie another idea"));
      if (count(n.text) >= MIN_WORDS) box.appendChild(btn("Read my note again", "plain-btn tr-again", function () { shut(); read(noteId); }));
      var s = h("input", "search"), out = h("div", "tr-hits"), here = view;
      s.type = "search"; s.placeholder = "Search your frameworks"; s.setAttribute("aria-label", "Search your frameworks"); s.value = typed; s.setAttribute("autocomplete", "off");
      function fill() {
        typed = s.value; clear(out);
        var ids = typed.trim() ? T.find(typed) : T.get().top;
        if (!ids.length) out.appendChild(h("p", "empty", "None of your ideas has those words. Try one word."));
        if (ids.near) out.appendChild(h("p", "tr-near", "Closest matches"));
        more(out, ids, 20, function (id) { return row(id, true, function () { show(id); }); }, "pick");
      }
      s.addEventListener("input", function () { delete here.open["more pick"]; fill(); }); box.appendChild(s); box.appendChild(out); fill();
    });
    about = noteId;
  }

  /* ---------- a piece that starts from an idea ---------- */
  function kept() { var p = BC.store.settings.get("piece"); return p && typeof p === "object" ? p : {}; }
  function chips(box, name, all, on, set) {
    box.appendChild(h("h4", "tr-head", name));
    var r = h("div", "tr-choose"); r.setAttribute("role", "radiogroup"); r.setAttribute("aria-label", name);
    all.forEach(function (o) {
      var v = o[1] ? o : [o, o], isStr = typeof o === "string", key = isStr ? o : o[0], text = isStr ? o : v[1];
      var b = btn(text, "tr-choice", function () { set(key); }); b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(on === key)); r.appendChild(b);
    });
    box.appendChild(r);
  }
  function start(id) {
    id = T.id(id);
    var x = T.idea(id), kids = T.kids(id), k = kept(), picks = [];
    var set = { who: WHO.indexOf(k.who) >= 0 ? k.who : WHO[0], job: JOB.indexOf(k.job) >= 0 ? k.job : JOB[0], show: k.show || "idea" };
    var can = SHOW.filter(function (s) { return s[0] === "idea" || (s[0] === "piece" && kids.length > 1) || (s[0] === "whole" && kids.length > 1 && kids.length <= WHOLE_MAX); });
    if (!can.some(function (s) { return s[0] === set.show; })) set.show = "idea";
    push(function (box) {
      if (!T.idea(id)) return gone(box);
      var line = best(x);
      box.appendChild(h("h3", "tr-name", x.t));
      if (line) {
        box.appendChild(h("p", "tr-kicker", "Starts with your line"));
        box.appendChild(h("p", "tr-quote", quoted(line[0]))); box.appendChild(h("p", "tr-from", from(line)));
        if (isCut(line)) box.appendChild(h("p", "tr-from", "It\u2019s two pieces joined, so it stays out if you film it."));
      }
      chips(box, "Who it\u2019s for", WHO, set.who, function (v) { set.who = v; again(); });
      chips(box, "So they", JOB, set.job, function (v) { set.job = v; again(); });
      if (can.length > 1) chips(box, "How much of it shows", can, set.show, function (v) { set.show = v; again(); });
      if (set.show === "piece") {
        box.appendChild(h("h4", "tr-head", "Which part? Pick up to " + PICKS));
        kids.forEach(function (c) {
          var y = T.idea(c), on = picks.indexOf(c) >= 0, b = btn(null, "row tr-row tr-tick" + (on ? " is-on" : ""), function () {
            if (on) picks.splice(picks.indexOf(c), 1); else if (picks.length < PICKS) picks.push(c); else { BC.ui.toast("Three is the most. Take one off first."); return; }
            again();
          }), m = h("span", "row-main");
          b.setAttribute("role", "checkbox"); b.setAttribute("aria-checked", String(on));
          m.appendChild(h("span", "row-title tr-title", y.t)); if (y.b || y.one === 1) { var e = h("span", "row-meta"); if (y.b) e.appendChild(placed(y)); if (y.one === 1) e.appendChild(h("span", null, "One case, not a rule")); m.appendChild(e); }
          b.appendChild(h("span", "tr-box")); b.appendChild(m); box.appendChild(b);
        });
      }
      var parts = set.show === "piece" ? kids.filter(function (c) { return picks.indexOf(c) >= 0; }) : set.show === "whole" ? kids : [], ready = set.show !== "piece" || parts.length;
      var acts = h("div", "tr-acts tr-go"), go = btn("Start writing", "gold-btn", function () { make(id, set, parts, false); });
      go.disabled = !ready; acts.appendChild(go);
      if (best(x, true) || parts.some(function (c) { return best(T.idea(c), true); })) { var f = btn("Film it now", "plain-btn", function () { make(id, set, parts, true); }); f.disabled = !ready; acts.appendChild(f); }
      box.appendChild(h("p", "tr-from tr-part", !parts.length ? (line ? "Your line goes in. The rest is yours." : "Starts blank, tied to this idea.") : (line || parts.some(function (c) { return best(T.idea(c)); }) ? "Your lines where you\u2019ve said it, blanks where you haven\u2019t." : "Blanks to fill in: none of your own lines here stand alone yet.") + " The headings are the tree\u2019s."));
      box.appendChild(acts);
    });
    function again() { redraw(); }
  }
  // Only his exact words, headings, and the app's own reminders go in. An outline's sections end with the bridge reminder (Paul, Dec 9).
  function textOf(id, parts, film) {
    var x = T.idea(id), q = best(x, film), up = function (t) { return t.charAt(0).toUpperCase() + t.slice(1); }, blocks = [];
    function part(y, l) { blocks.push("## " + y.t + (l ? "\n" + up(l[0]) : film ? "" : "\n[still to write]")); }
    if (q) blocks.push(up(q[0])); else if (parts.length) part(x, null);
    parts.forEach(function (c) { var y = T.idea(c); part(y, best(y, film)); });
    return blocks.join(film || !parts.length ? "\n\n" : "\n\nbridge: still to write\n\n");
  }
  function make(id, set, parts, film) {
    var text = textOf(id, parts, film), shelf = film ? "scripts" : parts.length ? "outlines" : "thoughts";
    BC.store.settings.set("piece", { who: set.who, job: set.job, show: set.show });
    var ties = [id].concat(parts).map(function (i) { return { i: i }; });
    var n = BC.store.create({ shelf: shelf, text: text, origin: Object.assign(T.withTies(null, ties), { piece: { who: set.who, job: set.job, show: set.show }, tiedAt: Date.now() }) });
    shut();
    BC.ui.openNote(n.id);
    if (film) BC.ui.runAction(BC.film ? "film" : "prompter");
    else BC.ui.toast((shelf === "outlines" ? "Started in Outlines." : "Started in Thoughts.") + (text ? "" : " It\u2019s kept once you write in it."));
  }

  /* ---------- on ---------- */
  tab.addEventListener("click", function () { BC.ui.openTree(true); });
  field.addEventListener("blur", function () { setTimeout(paint, 0); });
  BC.treeUi = { renderTab: renderTab, noteShown: noteShown, show: show, kit: {   // the same pieces for finds-ui.js, so both look and move alike
    h: h, btn: btn, clear: clear, plural: plural, row: row, more: more, fold: fold, quoted: quoted, push: push, redraw: redraw, shut: shut,
    top: function () { if (body) drawAt(0); }, back: function () { if (stack.length > 1) { stack.pop(); view = stack[stack.length - 1]; drawAt(view.top); } },
    showing: function (draw) { return !!view && view.draw === draw; }, tab: function () { if (!listEl.hidden) renderTab($("search-input").value); }, onTab: function () { return !listEl.hidden && !$("search-input").value.trim() && (BC.ui.isWide() || (!panel && !BC.ui.currentNoteId())); } } };
  BC.treeUiCheck = { textOf: textOf, usable: usable, best: best, offered: offered, pool: pool };
  T.onChange(function (t) {
    tab.hidden = false; $("shelves").classList.add("has-tree");
    tab.querySelector(".seg-count").textContent = Object.keys(t.ideas).length.toLocaleString("en-US");
    drawn = ""; if (!listEl.hidden) renderTab($("search-input").value);
    redraw(); paint();
  });
  T.load();
})();
