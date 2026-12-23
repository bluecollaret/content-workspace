/* The framework tree inside the app: loading it, searching it, and working out which ideas a note comes from.
   No screens here (tree-ui.js draws them) and no tree text: the app's code has a public copy and the tree is private.
   The tree arrives as one file, tree.json, made by tools/framework-tree/workspace_tree.py. */
(function () {
  "use strict";
  var root = typeof window !== "undefined" ? window : this;
  var BC = root.BC = root.BC || {};

  var MAX_TIES = 8, SHORTLIST = 150, SAYS_CHARS = 170, LINE_CHARS = 90;

  /* ---------- words (pure) ---------- */
  var STOP = {};
  ("a an and are as at be been being but by can could did do does doing done don't for from get gets getting go going gonna got had has have he her here " +
   "him his how i i'm i've if in into is isn't it it's its just kind kinda know let let's like lot make makes me mean more most much my no not now of oh on " +
   "one only or other our out over really right say says see she so some something sort than that that's the their them then there there's these they they're " +
   "thing things think this those through to too uh um up us very want was way we we're well were what when where which who why will with would yeah you " +
   "you're your").split(" ").forEach(function (w) { STOP[w] = 1; });
  function stem(w) {
    w = w.replace(/['\u2019]s$/, "").replace(/['\u2019]/g, "");
    if (w.length > 4) {
      w = w.replace(/ies$/, "y").replace(/ings?$/, "").replace(/ed$/, "").replace(/(?:ness|ment|ly)$/, "").replace(/(?:es|s)$/, "")
        .replace(/(.)\1$/, "$1").replace(/e$/, "");
    }
    return w;
  }
  function words(s) {
    return (String(s || "").toLowerCase().match(/[a-z0-9][a-z0-9'\u2019]*/g) || []).filter(function (w) { return w.length > 1 && !STOP[w]; }).map(stem).filter(Boolean);
  }

  function indexOf(tree) {
    var docs = [], df = Object.create(null), total = 0;
    Object.keys(tree.ideas).forEach(function (id) {
      var x = tree.ideas[id], tf = Object.create(null), len = 0;
      function add(s, w) { words(s).forEach(function (k) { tf[k] = (tf[k] || 0) + w; len += w; }); }
      add(x.t, 2); add(x.s, 2); add(x.say, 1); add(x.why, 0.5);
      (x.g || []).forEach(function (g) { add(g, 1); });
      Object.keys(tf).forEach(function (k) { df[k] = (df[k] || 0) + 1; });
      docs.push({ id: id, tf: tf, len: len }); total += len;
    });
    return { docs: docs, df: df, avg: total / (docs.length || 1) };
  }
  // every idea that shares a word with the text, best first (BM25)
  function rank(ix, text) {
    var q = Object.create(null), N = ix.docs.length;
    words(text).forEach(function (w) { q[w] = (q[w] || 0) + 1; });
    var keys = Object.keys(q);
    return ix.docs.map(function (d) {
      var s = 0;
      keys.forEach(function (w) {
        var f = d.tf[w];
        if (!f) return;
        var idf = Math.log(1 + (N - ix.df[w] + 0.5) / (ix.df[w] + 0.5));
        s += idf * (f * 2.2) / (f + 1.2 * (0.4 + 0.6 * d.len / ix.avg)) * (1 + Math.log(q[w]));
      });
      return { id: d.id, s: s };
    }).filter(function (r) { return r.s > 0; }).sort(function (a, b) { return b.s - a.s || (a.id < b.id ? -1 : 1); });
  }

  /* The search box. Every word he typed must be there, the last one may be half typed. When no idea has them all, the closest
     ones come back instead (out.near is true): a slip of the thumb or an extra word should never look like "you don't have this". */
  var shelf = null;
  function plain(s) { return String(s || "").toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim(); }
  function shelfOf(tree) {
    if (shelf && shelf.tree === tree) return shelf;
    var seen = Object.create(null);
    var rows = Object.keys(tree.ideas).map(function (id) {
      var x = tree.ideas[id], name = " " + plain((x.s || "") + " " + x.t) + " ", body = " " + plain([x.say, (x.g || []).join(" "), (x.q || []).map(function (q) { return q[0]; }).join(" ")].join(" ")) + " ";
      (name + body).split(" ").forEach(function (w) { if (w) seen[w] = (seen[w] || 0) + 1; });
      return { id: id, name: name, body: body, plus: (x.s ? 0.5 : 0) + ("xpstm".indexOf(x.l) >= 0 ? (4 - "xpstm".indexOf(x.l)) / 10 : 0) };
    });
    return shelf = { tree: tree, rows: rows, words: seen };
  }
  function slips(a, b, max) {   // how many letters are off, two swapped letters counting once; gives up past max
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var before = [], prev = [], row, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      row = [i];
      for (j = 1; j <= b.length; j++) {
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
      }
      before = prev; prev = row;
    }
    return prev[b.length];
  }
  function closest(sh, w) {   // the word he most likely meant, or null when nothing in the tree is near it
    var best = null, off = w.length > 6 ? 2 : 1, n = 0, all = Object.keys(sh.words);
    if (/\d/.test(w)) return all.filter(function (v) { return v.length > 2 && /\d/.test(v) && w.indexOf(v) === 0; }).sort(function (a, b) { return b.length - a.length; })[0] || null;   // vo2max -> vo2
    if (w.length < 4) return null;
    all.forEach(function (v) { if (v[0] !== w[0]) return; var d = slips(w, v, off); if (d < off || (d === off && (!best || sh.words[v] > n))) { best = v; off = d; n = sh.words[v]; } });
    return best;
  }
  function find(tree, text) {
    var sh = shelfOf(tree), typed = plain(text).split(" ").filter(Boolean), said = typed.join(" "), out = [];
    if (!typed.length) return [];
    function has(hay, w) {   // "runs" finds run, "injuries" finds injury
      var one = w.length > 4 && /ies$/.test(w) ? w.slice(0, -3) + "y" : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : "";
      return hay.indexOf(" " + w) >= 0 || (!!one && hay.indexOf(" " + one + " ") >= 0);
    }
    function score(want, r) {
      var s = 0, n = 0;
      want.forEach(function (w) { if (has(r.name, w)) { s += 3; n++; } else if (has(r.body, w)) { s += 1; n++; } });
      return { id: r.id, n: n, s: s + (want.length > 1 && r.name.indexOf(said) >= 0 ? 4 : 0) + r.plus };
    }
    function order(l) { return l.sort(function (a, b) { return b.n - a.n || b.s - a.s || (a.id < b.id ? -1 : 1); }).map(function (h) { return h.id; }); }
    out = order(sh.rows.map(function (r) { return score(typed, r); }).filter(function (h) { return h.n === typed.length; }));
    if (out.length) return out;
    var want = typed.filter(function (w) { return !STOP[w] && w.length > 1; }).map(function (w) {
      return sh.rows.some(function (r) { return has(r.name, w) || has(r.body, w); }) ? w : closest(sh, w);
    }).filter(Boolean);
    if (!want.length) return [];
    // the rare word says what he is after: "race day nerves" is about nerves
    var hits = sh.rows.map(function (r) {
      var s = r.plus / 10;
      want.forEach(function (w) { var rare = Math.log(1 + sh.rows.length / (sh.words[w] || 1)); s += has(r.name, w) ? 1.5 * rare : has(r.body, w) ? rare : 0; });
      return { id: r.id, n: 0, s: s };
    }), top = Math.max.apply(null, hits.map(function (h) { return h.s; }));
    out = order(hits.filter(function (h) { return h.s >= top * 0.5 && h.s >= 1; })).slice(0, 30);
    out.near = true;
    return out;
  }

  /* ---------- asking which ideas a note comes from (pure) ----------
     Claude reads his note as numbered lines and answers with idea numbers and line numbers, nothing else.
     So nothing it writes can end up on the screen as his words, or as the tree's. */
  function cut(s, n) {
    s = String(s || "").replace(/\s+/g, " ").trim();
    return s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, "") + "\u2026";
  }
  function matchPrompt(tree, numbered, ids) {
    return [
      "Paul is a running coach. Below are some of the ideas in his framework tree (what he believes about training and coaching), and one note of his with its lines numbered. Say which ideas the note comes from.",
      "",
      "IDEAS (number | name | what it says)",
      ids.map(function (id) { var x = tree.ideas[id]; return id + " | " + x.t + " | " + cut(x.say, SAYS_CHARS); }).join("\n"),
      "",
      "HIS NOTE",
      numbered,
      "",
      "Rules",
      "- An idea counts only when a line of the note says it, or plainly rests on it. Being about the same topic is not enough.",
      "- He says the same idea in many different words, so go by meaning.",
      "- Take the most specific idea that fits. Add a broader one only when the note says the broader thing too.",
      "- \"main\": the one idea the note is most about. \"ties\": up to 4 others, strongest first. Fewer is better than a weak one. Travel, camp chatter, race calling or a plain to-do list has none: leave both empty.",
      "- \"against\": only when a line says the opposite of what an idea says now. Different emphasis is not the opposite.",
      "- \"new\": lines with a training or coaching belief that none of the ideas above holds. Not stories, logistics, video notes or jokes. At most 3.",
      "- Every entry names the line or lines that show it, such as \"4\" or \"4a 4b\".",
      "",
      "Answer with this JSON and nothing else:",
      "{\"main\": {\"idea\": \"0000\", \"lines\": \"4\"}, \"ties\": [{\"idea\": \"0000\", \"lines\": \"7a\"}], \"against\": [{\"idea\": \"0000\", \"lines\": \"9\"}], \"new\": [\"12\"]}",
      "With no main idea, \"main\" is null."
    ].join("\n");
  }
  // -> {ties: [{i, l: [his lines]}], against: [...], fresh: [his lines]} or null when the answer can't be read
  function readMatch(answer, num, offered) {
    var check = BC.organizeCheck, s = String(answer == null ? "" : answer), a = s.indexOf("{"), b = s.lastIndexOf("}"), o = null;
    try { o = JSON.parse(s.slice(a, b + 1)); } catch (e) { o = null; }
    if (a < 0 || !o || typeof o !== "object") return null;
    var allowed = Object.create(null), seen = Object.create(null);
    offered.forEach(function (id) { allowed[id] = 1; });
    function linesOf(x) {
      var us = check && check.unitsOf ? check.unitsOf(typeof x === "number" ? String(x) : x, num) : null;
      return us && us.length ? us.map(function (u) { return u.text.trim(); }).filter(Boolean) : [];
    }
    function take(x) {
      if (!x || typeof x !== "object") return null;
      var id = String(x.idea == null ? "" : x.idea).trim(); if (/^\d{1,3}$/.test(id)) id = ("0000" + id).slice(-4);
      var l = linesOf(x.lines);
      if (!allowed[id] || seen[id] || !l.length) return null;   // no idea of his by that number, or no line of his that shows it
      seen[id] = 1;
      return { i: id, l: l.slice(0, 3) };
    }
    function many(list, n) { return (Array.isArray(list) ? list : []).map(take).filter(Boolean).slice(0, n); }
    var main = take(o.main), ties = many(o.ties, 4), against = many(o.against, 2), fresh = [];
    (Array.isArray(o["new"]) ? o["new"] : []).forEach(function (x) {
      var l = linesOf(x && typeof x === "object" ? x.lines : x).join(" ");
      if (l && fresh.indexOf(l) < 0 && fresh.length < 3) fresh.push(l);
    });
    return { ties: (main ? [main] : []).concat(ties), against: against, fresh: fresh };
  }

  /* ---------- ties on a note (pure) ----------
     They live in note.origin, which every version of the app keeps and syncs. origin.ideas: [{i: idea, l: [starts of his lines]}] */
  function tiesOf(note) {
    var o = note && note.origin, list = o && Array.isArray(o.ideas) ? o.ideas : [];
    return list.filter(function (t) { return t && typeof t.i === "string"; });
  }
  function withTies(origin, ties) {
    var o = Object.assign({}, origin || {});
    if (ties && ties.length) {
      o.ideas = ties.slice(0, MAX_TIES).map(function (t) {
        var out = { i: t.i };
        if (t.l && t.l.length) out.l = t.l.slice(0, 3).map(function (x) { return String(x).slice(0, LINE_CHARS); });
        return out;
      });
    } else delete o.ideas;
    return Object.keys(o).length ? o : null;
  }
  // a new piece made from notes takes their ties; with several pieces, each takes the ties whose lines are in it
  function flat(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  function inherit(notes, text, split) {
    var out = [], at = Object.create(null), body = flat(text);
    notes.forEach(function (n) {
      tiesOf(n).forEach(function (t) {
        if (at[t.i]) return;
        var lines = t.l || [];
        if (split && lines.length && !lines.some(function (l) { var f = flat(l); return f && body.indexOf(f) >= 0; })) return;
        at[t.i] = 1; out.push(t);
      });
    });
    return out;
  }

  /* ---------- what the tree knows (pure) ---------- */
  function first(say, n) {   // the first sentence, for a card that stays short
    var s = String(say || "").trim(), m = /^[\s\S]{20,}?[.!?](?=\s|$)/.exec(s), one = m ? m[0] : s;
    return one.length > (n || 220) ? cut(one, n || 220) : one;
  }
  function trail(tree, id) {   // the ideas above it, nearest first
    var out = [], x = tree.ideas[id];
    while (x && x.p && tree.ideas[x.p] && out.indexOf(x.p) < 0) { out.push(x.p); x = tree.ideas[x.p]; }
    return out;
  }
  function valid(t) { return !!(t && t.ideas && t.top && t.kids && typeof t.v === "string" && Object.keys(t.ideas).length); }

  /* ---------- loading: this device's copy first, then a newer one when there is one ---------- */
  var DB = "bcws.tree", current = null, ix = null, asked = null, waiting = [];
  function idb(mode, fn) {
    return new Promise(function (resolve) {
      var done = false, end = function (v) { if (!done) { done = true; resolve(v); } };
      try {
        var r = root.indexedDB.open(DB, 1);
        r.onupgradeneeded = function () { try { r.result.createObjectStore("t"); } catch (e) { /* there already */ } };
        r.onerror = r.onblocked = function () { end(null); };
        r.onsuccess = function () {
          try {
            var tx = r.result.transaction("t", mode), q = fn(tx.objectStore("t"));
            tx.oncomplete = function () { end(q && q.result || null); r.result.close(); };
            tx.onerror = tx.onabort = function () { end(null); r.result.close(); };
          } catch (e) { end(null); }
        };
      } catch (e) { end(null); }
      setTimeout(function () { end(null); }, 4000);   // a private window can leave it hanging
    });
  }
  function accept(t) {
    if (!valid(t) || (current && current.v === t.v)) return false;
    current = t; ix = null;
    waiting.slice().forEach(function (fn) { try { fn(t); } catch (e) { if (root.console) console.error(e); } });
    return true;
  }
  // Where a fresh copy comes from. On the Claude page: the private file beside it. The sync server can add its own later (BC.treeSource).
  function fetchTree() {
    if (typeof root.BC_TEST_TREE === "object" && root.BC_TEST_TREE) return Promise.resolve(root.BC_TEST_TREE);
    if (typeof BC.treeSource === "function") return Promise.resolve().then(BC.treeSource);
    if (!root.claude) return Promise.resolve(null);
    return fetch("tree.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; });
  }
  function load() {
    if (asked) return asked;
    asked = idb("readonly", function (s) { return s.get("tree"); }).then(function (kept) {
      accept(kept);
      return fetchTree().catch(function () { return null; }).then(function (t) {
        if (accept(t)) idb("readwrite", function (s) { return s.put(t, "tree"); });
        if (!current) asked = null;   // nothing yet: a later ask tries again
        return current;
      });
    });
    return asked;
  }

  BC.tree = {
    load: load,
    get: function () { return current; },
    onChange: function (fn) { waiting.push(fn); if (current) fn(current); },
    // an idea merged into another keeps answering to its old number
    id: function (id) { return current && !current.ideas[id] && current.was && current.was[id] || id; },
    idea: function (id) { return current && current.ideas[this.id(id)] || null; },
    kids: function (id) { return current && current.kids[id] || []; },
    trail: function (id) { return current ? trail(current, id) : []; },
    find: function (text) { return current ? find(current, text) : []; },
    rank: function (text) { if (!current) return []; ix = ix || indexOf(current); return rank(ix, text); },
    shortlist: function (text) { return this.rank(text).slice(0, SHORTLIST).map(function (r) { return r.id; }); },
    maxTies: MAX_TIES, tiesOf: tiesOf, withTies: withTies, inherit: inherit, first: first, cut: cut, flat: flat,
    // -> {ties, against, fresh}; throws with code "unavailable", "unreadable" or whatever Claude's side gave.
    // Only his own words are read: not the app's marks, not a hook Claude drafted, not a quote just put in from the tree.
    match: function (note, signal) {
      var self = this, check = BC.organizeCheck, not = Object.create(null);
      ((note.origin && note.origin.drafts) || []).forEach(function (t) { not[flat(t)] = 1; });
      tiesOf(note).forEach(function (t) { var x = self.idea(t.i); (x && x.q || []).forEach(function (q) { not[flat(q[0])] = 1; }); });
      var text = String(note.text || "").split("\n").filter(function (l) { return !not[flat(l)] || !flat(l); }).join("\n");
      var num = check.numberNote(text, { own: check.wasSaved(note) }), ids = self.shortlist(num.src);
      if (!num.units.length || !ids.length) return Promise.resolve({ ties: [], against: [], fresh: [] });
      return BC.askClaude(matchPrompt(current, check.numberedText(num), ids), signal).then(function (answer) {
        var got = readMatch(answer, num, ids);
        if (!got) { var e = new Error("unreadable"); e.code = "unreadable"; throw e; }
        return got;
      });
    },
    filed: function (line) {   // a line he sent to the tree that is in it now
      var f = flat(line);
      if (!current || f.length <= 12) return false;
      return (current.filed || []).some(function (l) { return flat(l) === f; }) || Object.keys(current.ideas).some(function (id) { return (current.ideas[id].q || []).some(function (q) { var g = flat(q[0]); return g.indexOf(f) >= 0 || (g.length > 40 && f.indexOf(g) >= 0); }); });
    }
  };
  BC.treeCheck = { words: words, indexOf: indexOf, rank: rank, find: find, matchPrompt: matchPrompt, readMatch: readMatch, tiesOf: tiesOf, withTies: withTies, inherit: inherit, first: first, cut: cut, trail: trail, SHORTLIST: SHORTLIST };
})();
