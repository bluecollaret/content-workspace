/* The screens for finds.js: give it a call, a text or a screenshot, then one card at a time, keep or skip.
   What he keeps goes in a note of its own on the hidden shelf 'tree', in origin.forTree like the lines he sends from a note, so
   it syncs, can be taken back, and is filed the same way (README, "The tree in the app"). The cards themselves stay on this
   device only (KEY) until he has been through them: they hold the talk around his line, names and all. */
(function () {
  "use strict";
  var BC = window.BC, T = BC && BC.tree, F = BC && BC.findsCheck, K = BC && BC.treeUi && BC.treeUi.kit;
  if (!T || !F || !K) return;
  var h = K.h, btn = K.btn, KEY = "bcws.finds.v1", GRANOLA = "Granola", GIVE_UP_MS = 150000, MAX_PAGES = 12;
  var draft = none(), job = null, failed = "", unseen = false, set = load();
  var can = { calls: false, shots: 0, types: "image/*" };

  function none() { return { text: "", me: [], note: "", names: [], when: "", src: "" }; }   // draft.wants: it is his turn, and the tab says so

  /* set: {id, src, when, cards: [{raw, off, one, near, k, i, did}], at}. did: 1 kept, 2 skipped */
  function load() { try { var s = JSON.parse(localStorage.getItem(KEY)); return s && Array.isArray(s.cards) && s.cards.length ? s : null; } catch (e) { return null; } }
  // The other person's words stay on the device only while a card is waiting for him.
  function save() { try { if (set && unanswered()) localStorage.setItem(KEY, JSON.stringify(set)); else localStorage.removeItem(KEY); } catch (e) { /* full: they last as long as the page */ } }
  function left(kind) { return set ? set.cards.filter(function (c) { return !c.did && (!kind || (kind === "more") === (c.k === "more")); }) : []; }
  function fresh() { return left("fresh"); }
  function unanswered() { return fresh().length + (set && set.also ? left("more").length : 0); }   // cards waiting for him
  window.addEventListener("storage", function (e) { if (e.key === KEY) { set = load(); paint(true); } });   // the same cards in another tab
  function day(d) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ""); return m ? new Date(+m[1], m[2] - 1, +m[3]).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""; }
  function named(src, when) { return (src === "call" ? "a call" : "a text") + (when ? ", " + day(when) : ""); }

  /* ---------- what he kept ---------- */
  function waiting() {   // every line on its way to the tree, wherever it was sent from
    var out = [];
    BC.store.all().concat(BC.store.list("tree")).forEach(function (n) {
      (n.origin && Array.isArray(n.origin.forTree) ? n.origin.forTree : []).forEach(function (f) { if (f && f.t && !f.x && !T.filed(f.t)) out.push({ note: n.id, f: f }); });
    });
    var seen = Object.create(null);   // the same line kept on the phone and the iPad is one line
    return out.sort(function (a, b) { return (b.f.at || 0) - (a.f.at || 0); }).filter(function (w) { var k = T.flat(w.f.t); if (seen[k]) return false; return (seen[k] = true); });
  }
  function takeBack(line) {
    BC.store.all().concat(BC.store.list("tree")).forEach(function (n) { if ((n.origin && n.origin.forTree || []).some(function (f) { return f && f.t === line && !f.x; })) put(n.id, line, { t: line, x: 1 }); });
  }
  function put(noteId, line, entry) {
    var n = BC.store.get(noteId), all = n && n.origin && n.origin.forTree || [];
    BC.store.setTies(noteId, { forTree: all.filter(function (f) { return f.t !== line; }).concat([entry]) });
  }
  function keep(c, how) {
    var home = set.id && BC.store.get(set.id);
    if (!home || home.deleted) { set.id = BC.store.create({ shelf: "tree", text: "Kept for the tree, from " + named(set.src, set.when), origin: { from: { src: set.src, d: set.when } } }).id; }
    var f = { t: F.shown(c), d: set.when, k: how === "one" ? "more" : c.k, src: set.src };
    if (c.k === "new") { if (c.i) { f.u = c.i; if (c.his) f.his = 1; } } else f.i = c.i;
    if (how === "one" || c.one) f.one = 1;
    if (how === "one") f.against = 1;   // his exception to idea i, not more support for it
    if (c.about) f.a = F.aboutOf(c);
    put(set.id, f.t, f); c.did = 1; c.kept = f.t;
  }
  function undo(c) { if (c.did === 1 && set.id) put(set.id, c.kept, { t: c.kept, x: 1 }); delete c.did; delete c.kept; }

  /* ---------- reading ---------- */
  function why(e) {
    var c = e && e.code;
    if (c !== "not_granted" && navigator.onLine === false) return "No signal, so Claude can\u2019t be reached.";
    if (c === "not_granted") return "Claude access was declined for this page. Reload it and choose Allow.";
    if (c === "rate_limited") return "Claude is busy. Try again in a minute.";
    if (c === "image_rejected") return "That picture couldn\u2019t be read. Try a screenshot, not a photo or a video.";
    if (c === "prompt_too_large") return "That\u2019s too long to read at once. Paste half of it.";
    if (c === "session_expired") return "Claude signed you out. Reload the page and sign in.";
    if (c === "refused" || c === "empty_completion") return "Claude wouldn\u2019t read that one. Try a shorter piece of it.";
    if (c === "sampling_disabled" || c === "images_unavailable") return c === "images_unavailable" ? "Screenshots can\u2019t be read here. Paste the words instead." : "Claude can\u2019t be reached from here.";
    if (c === "slow") return "Claude took too long. Try again.";
    if (c === "words") return e.message;
    return "Claude didn\u2019t answer. Try again.";
  }
  function plainly(text) { var e = new Error(text); e.code = "words"; return e; }
  // one thing runs at a time. It goes on when he closes the panel, and the tab says so.
  function run(says, work) {
    var j = { says: says, ctl: new AbortController(), t0: Date.now() };
    stop(); failed = ""; job = j;
    j.ask = function (prompt, images) {
      var late = setTimeout(function () { j.late = true; j.ctl.abort(); }, GIVE_UP_MS);
      return BC.askClaude(prompt, j.ctl.signal, null, null, images, function () { j.cut = true; }).then(function (a) { clearTimeout(late); if (job !== j) throw plainly(""); return a; }, function (e) { clearTimeout(late); if (j.late) e = { code: "slow" }; throw e; });
    };
    j.say = function (s) { j.says = s; paint(); };
    j.here = function () { return job === j; };
    Promise.resolve().then(function () { return work(j); }).then(function () { end(j); }, function (e) { if (job === j) { failed = why(e); unseen = e && e.code === "words" ? "words" : true; } end(j); });
    paint();
  }
  function end(j) {
    if (job !== j) return;
    job = null; paint(true); announce();
    if (K.showing(main) || K.onTab()) return;   // he can already see it
    var t = todo(); if (t && !BC.ui.toastWaits()) { BC.ui.toast(t[0] + ".", { actionLabel: "Look", onAction: open }); told = true; }   // never over an Undo
  }
  // what the tab says is waiting for him: [title, line under it]
  function todo() {
    if (job) return [job.says + "\u2026", "Tap to see it"];
    if (failed && unseen) return unseen === "words" ? [failed.replace(/\.$/, ""), "Tap to see it"] : ["That one didn\u2019t go through", failed];
    if (draft.wants) return draft.wants === "who" ? ["Which one is you?", draft.title || "Your call"] : ["Your screenshot is ready to check", "Tap to see it"];
    var n = unanswered(); return n ? [K.plural(n, "card") + " to look at", "From " + named(set.src, set.when)] : null;
  }
  function stop() { if (job) { var j = job; job = null; j.ctl.abort(); } }
  function paint(top) { if (K.showing(main)) { if (top) K.top(); else K.redraw(); } K.tab(); }

  function find() {
    var got = F.readText(draft.text, draft.me), prompt = F.findPrompt(got), src = draft.src || (got.call ? "call" : "text"), names = F.namesIn(draft.names.join(" "), got.people.map(function (p) { return p.name; }).concat(got.also));
    draft.wants = "";
    if (new Blob([prompt]).size > 240000) { failed = why({ code: "prompt_too_large" }); paint(); return; }
    run("Finding what you said", function (j) {
      var r;
      return j.ask(prompt).then(function (a) {
        r = F.readFinds(a, got, names);
        if (!r) throw { code: "unreadable" };
        var had = Object.create(null);
        waiting().forEach(function (w) { had[T.flat(w.f.t)] = 1; });
        var all = r.finds.length;
        r.finds = r.finds.filter(function (f) { return !had[T.flat(F.shown(f))] && !T.filed(F.shown(f)); });
        if (!r.finds.length) throw plainly(all ? "Everything in that one is already kept." : "No training ideas in that one. Nothing was saved.");
        j.say("Checking it against your tree");
        return j.ask(F.placePrompt(T.get(), r.finds));
      }).then(function (a) {
        var cards = F.readPlaces(a, T.get(), r.finds);
        if (!cards) throw { code: "unreadable" };
        if (!cards.length) throw plainly("No training ideas in that one. Nothing was saved.");
        if (!j.here()) return;
        set = { id: "", src: src, when: draft.when || r.date || F.today(), cards: cards, at: Date.now() };
        if (!fresh().length) set.also = 1;   // nothing new: go straight to the lines he already has, and let the tab say so
        draft = none();
        save();
      });
    });
  }
  function shots(files) {
    var list = Array.prototype.slice.call(files || []).filter(function (f) { return /^image\//.test(f.type); });
    if (!list.length) return;
    var over = list.length - can.shots; if (over > 0) list = list.slice(0, can.shots);
    run(list.length > 1 ? "Reading your screenshots" : "Reading your screenshot", function (j) {
      return j.ask(F.SHOTS, list).then(function (a) {
        a = String(a || "").trim();
        if (!a || /^nothing\.?$/i.test(a)) throw plainly("No words in that one.");
        draft.text = (draft.text.trim() ? draft.text.trim() + "\n" : "") + a; draft.src = "text";
        draft.wants = "check";
        draft.note = "Read from your " + (list.length > 1 ? "screenshots" : "screenshot") + "." + (/^Me: /m.test(a) ? " Check the Me: lines are yours." : "") + (j.cut ? " It got cut off at the end. Add fewer at a time." : "") + (over > 0 ? " " + K.plural(over, "picture") + " didn\u2019t fit; add " + (over > 1 ? "them" : "it") + " next." : "");
      });
    });
  }

  /* ---------- his calls, from Granola ---------- */
  function granola(tool, input) {
    return BC.cap("mcp").then(function (mcp) {
      if (!mcp) throw plainly("Granola isn\u2019t connected in this view. Copy the transcript in Granola and paste it here.");
      return mcp.callTool(GRANOLA, tool, input);
    }).catch(function (e) {
      var c = e && e.code;
      if (c === "words") throw e;
      if (c === "approval_required") throw plainly("Granola needs your OK first. Tap Try again and choose Allow.");
      if (c === "needs_reauth" || c === "selection_required" || c === "server_not_connected" || c === "not_in_manifest" || c === "blocked_by_policy" || c === "not_granted") throw plainly("Granola isn\u2019t connected to this page. Connect it in Claude\u2019s settings, or copy the transcript and paste it here.");
      throw plainly("Granola didn\u2019t answer. Try again, or copy the transcript and paste it here.");
    });
  }
  function calls() {
    var list = null, bad = "", all = false, PAGES = 5;
    function get() {
      bad = ""; list = null;
      var d = new Date(Date.now() - 45 * 86400000), ask = { from_date: d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2), captured_by_me_only: true, limit: 60, max_participants: 0 };
      function show() { if (K.showing(draw)) K.redraw(); }
      function page(cursor, n) {   // the newest show at once; the older ones join the end
        return granola("search_meetings", cursor ? Object.assign({ cursor: cursor }, ask) : ask).then(function (r) {
          var got = F.callsIn(r), next = got.next; got = got.filter(function (c) { return !(list || []).some(function (x) { return x.id === c.id; }); });
          list = (list || []).concat(got); show();
          if (next && n < PAGES && K.showing(draw)) return page(next, n + 1);
        });
      }
      page("", 1).catch(function (e) { if (!list) { bad = e.message; show(); } });
    }
    function draw(box) {
      box.appendChild(h("h3", "tr-name", "Pick a call"));
      if (bad) { box.appendChild(h("p", "tr-says", bad)); box.appendChild(btn("Try again", "plain-btn", function () { get(); K.redraw(); })); return; }
      if (!list) { box.appendChild(h("p", "tr-says fi-wait", "Getting your calls\u2026")); return; }
      if (!list.length) { box.appendChild(h("p", "tr-says", "No calls from the last 45 days.")); return; }
      list.slice(0, all ? list.length : 12).forEach(function (c) {
        var b = btn(null, "row tr-row", function () { K.back(); take(c); }), m = h("span", "row-main"), at = new Date(c.at);
        m.appendChild(h("span", "row-title tr-title", c.title)); if (!isNaN(at)) m.appendChild(h("span", "row-meta", at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) + ", " + at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })));
        b.appendChild(m); box.appendChild(b);
      });
      if (!all && list.length > 12) box.appendChild(btn("Show " + (list.length - 12) + " more", "tr-more", function () { all = true; K.redraw(); }));
    }
    K.push(draw); get();
  }
  function take(c) {
    run("Getting the call", function (j) {
      var text = "";
      function page(offset, n) {
        return granola("get_meeting_transcript", offset ? { meeting_id: c.id, offset: offset } : { meeting_id: c.id }).then(function (r) {
          var t = F.transcriptIn(r);
          if (!t || !t.text) throw plainly(t && /pending|not_happened/.test(t.why) ? "Granola is still writing that one up. Try it in a few minutes." : "Granola has no transcript for that one.");
          text += t.text;
          return t.next && n < MAX_PAGES && j.here() ? page(t.next, n + 1) : t;
        });
      }
      return page(0, 1).then(function (t) {
        if (!j.here()) return;
        draft = { text: text, me: [], note: "", names: [c.title], when: t.at || String(c.at).slice(0, 10), src: "call", title: c.title };
        if (F.readText(text).ask) draft.wants = "who"; else find();   // it knows which voice is his: no reason to stop and look at a transcript
      });
    });
  }

  /* ---------- the one screen: give it something, wait, or a card ---------- */
  var told = false;
  function open() { if (told) { told = false; BC.ui.hideToast(); } BC.ui.flushEditor(); K.shut(); if (set && !left().length) set = null; K.push(main); K.tab(); announce(); }
  function main(box) {
    if (job) return busy(box);
    if (set && !failed) return fresh().length ? card(box, fresh()[0]) : set.also && left("more").length ? card(box, left("more")[0]) : done(box);
    ask(box);
  }
  function busy(box) {
    box.appendChild(h("h3", "tr-name", job.says + "\u2026"));
    var bar = h("div", "fi-bar"); bar.setAttribute("role", "status"); bar.setAttribute("aria-label", job.says); box.appendChild(bar);
    box.appendChild(h("p", "tr-says", "About half a minute. You can close this; it\u2019ll be on your Frameworks tab."));
    box.appendChild(btn("Stop", "plain-btn", function () { stop(); paint(true); }));
  }
  function ask(box) {
    var got = F.readText(draft.text, draft.me), enough = (draft.text.match(/[A-Za-z0-9]+/g) || []).length > 5;
    box.appendChild(h("h3", "tr-name", "From a call or a text"));
    draft.wants = draft.wants === "who" ? "who" : ""; unseen = false;   // he is looking at it
    if (failed) { var p = h("p", "tr-flag fi-bad", failed); p.setAttribute("role", "alert"); box.appendChild(p); }
    var picking = got.ask && got.people.length > 0;
    function pictures(name) {
      if (!can.shots) return;
      var lab = h("label", "plain-btn fi-way", name), f = h("input", "fi-file");
      f.type = "file"; f.accept = can.types; f.multiple = true; f.addEventListener("change", function () { shots(f.files); }); lab.appendChild(f); box.appendChild(lab);
    }
    if (!picking && !draft.text) {
      box.appendChild(h("p", "tr-says", "It finds the ideas in what you said. You keep or skip each one."));
      if (can.calls) box.appendChild(btn("Pick a call", "plain-btn fi-way", calls));
      pictures("Add screenshots");
    }
    if (draft.note) box.appendChild(h("p", "tr-says", draft.note));
    if (picking) {
      box.appendChild(h("h4", "tr-head", (draft.title ? draft.title + ". " : "") + "Which one is you?"));
      got.people.forEach(function (x) {
        var on = draft.me.indexOf(x.name) >= 0, b = btn(null, "row tr-row", function () { draft.me = [x.name]; find(); }), m = h("span", "row-main");
        m.appendChild(h("span", "row-title tr-title", x.name)); m.appendChild(h("span", "tr-phrase", x.says)); b.appendChild(m); box.appendChild(b);
      });
      if (!draft.title) box.appendChild(btn("It\u2019s all me", "tr-more tr-more-in", function () { draft.me = ["*"]; find(); }));
      box.appendChild(btn("Start over", "tr-more tr-more-in", clearIt));
      return;
    }
    var t = h("textarea", "search fi-text"), acts = h("div", "tr-acts tr-go"), go = btn("Find my ideas", "gold-btn", function () { t.blur(); find(); });
    t.placeholder = can.calls || can.shots ? "Or paste a text or a call" : "Paste a text or a call"; t.setAttribute("aria-label", "Paste a text or a call"); t.value = draft.text; t.rows = draft.text ? 12 : 5;
    var hint = h("p", "tr-from fi-hint", says(got, enough));
    t.addEventListener("input", function () {
      draft.text = t.value; if (!t.value.trim()) draft = none();
      var now = F.readText(draft.text, draft.me), ok = (draft.text.match(/[A-Za-z0-9]+/g) || []).length > 5; go.disabled = !ok; hint.textContent = says(now, ok);
      if (failed) { failed = ""; if (p) p.remove(); }
    });
    t.addEventListener("blur", function () { if (F.readText(draft.text, draft.me).ask) setTimeout(function () { if (!job && K.showing(main)) K.redraw(); }, 0); });
    t.addEventListener("paste", function (e) { var fs = e.clipboardData && e.clipboardData.files; if (can.shots && fs && fs.length) { e.preventDefault(); shots(fs); } });
    go.disabled = !enough; acts.appendChild(go);
    box.appendChild(t); box.appendChild(hint); if (draft.note) pictures("Add more screenshots"); box.appendChild(acts);
  }
  function says(got, enough) { return !enough ? "" : got.also.length ? "What the other person wrote is left out." : got.me.length ? "Only the lines marked " + got.me[0] + ": count as yours." : got.ask ? "" : "All of this counts as you. If someone else is in it, start their lines with Them: and yours with Me:"; }
  function clearIt() { draft = none(); failed = ""; paint(true); }

  /* ---------- one card ---------- */
  var hiding = false;
  function card(box, c) {
    var all = set.cards.filter(function (x) { return (x.k === "more") === (c.k === "more"); }), at = all.indexOf(c), y = c.i && T.idea(c.i);
    if (c.k !== "new" && !y) { c.k = "new"; c.i = null; }   // the idea left the tree since
    box.classList.add("fi-card");
    var kick = h("p", "tr-kicker", (c.k === "new" ? "New idea?" : c.k === "change" ? "Goes against your tree" : "You have this one. Keep these words too?"));
    kick.appendChild(h("span", "fi-count", (at + 1) + " of " + all.length)); kick.tabIndex = -1; box.appendChild(kick);
    if (c.about) box.appendChild(h("p", "tr-from fi-about", "About " + F.aboutOf(c)));
    box.appendChild(line(c));
    box.appendChild(h("p", "tr-from", "From " + named(set.src, set.when)));
    var tools = h("p", "fi-tools");
    tools.appendChild(btn(hiding ? "Done hiding" : "Hide a word", "tr-more tr-more-in", function () { hiding = !hiding; K.redraw(); }));
    if (last()) tools.appendChild(btn("Back one card", "tr-more tr-more-in", tap(goBack)));
    if (all.length - at > 2) tools.appendChild(btn("Skip the rest", "tr-more tr-more-in", tap(function () { all.forEach(function (x) { if (!x.did) x.did = 2; }); next(); })));
    box.appendChild(tools);
    if (c.one) { var one = h("p", "tr-from", "Said about one athlete, so it\u2019s filed as one case. "); one.appendChild(btn("It\u2019s how I coach everyone", "fi-link", function () { c.one = 0; save(); K.redraw(); })); box.appendChild(one); }
    if (c.k === "new") {
      box.appendChild(h("h4", "tr-head", y ? (c.his ? "Goes under" : "Looks like it goes under") : "No clear place for it yet"));
      if (y) box.appendChild(K.row(c.i, true));
      box.appendChild(btn(y ? "Somewhere else" : "Pick a place", "tr-more tr-more-in", function () { place(c); }));
    } else {
      box.appendChild(h("h4", "tr-head", c.k === "change" ? "Your tree says" : "In your tree as"));
      box.appendChild(K.row(c.i, true));
      if (c.k === "change") { box.appendChild(h("p", "tr-says", y.say)); box.appendChild(h("p", "tr-from", "Summary, not your exact words")); }
    }
    var acts = h("div", "tr-acts tr-go");
    // Keep and Skip hold the same two places on every card; a third answer goes above them
    if (c.k === "change") acts.appendChild(btn("Just that athlete", "plain-btn fi-third", tap(function () { keep(c, "one"); next(); })));
    acts.appendChild(btn(c.k === "change" ? "I think this now" : "Keep it", "gold-btn", tap(function () { keep(c); next(); })));
    acts.appendChild(btn("Skip", "plain-btn", tap(function () { c.did = 2; next(); })));
    if (c.near && c.near.length) K.fold(box, "What was said around it", function (inner) { c.near.forEach(function (n) { var p = h("p", "fi-turn"); p.appendChild(h("strong", null, n[0] ? "You: " : "Them: ")); p.appendChild(document.createTextNode(n[1])); inner.appendChild(p); }); });
    box.appendChild(acts);
  }
  function last() { var d = set.cards.filter(function (c) { return c.did; }); return d.sort(function (a, b) { return (b.when || 0) - (a.when || 0); })[0] || null; }
  // everything decided in one tap carries the same time, so one tap takes it back
  function next() { var now = Math.max(Date.now(), (last() && last().when || 0) + 1); hiding = false; set.cards.forEach(function (c) { if (c.did && !c.when) c.when = now; if (!c.did) delete c.when; }); turned(); }
  function goBack() { var w = last().when; set.cards.forEach(function (c) { if (c.did && c.when === w) { undo(c); delete c.when; } }); hiding = false; turned(); }
  // a new card is up: say so to VoiceOver, and don't take the second half of a double tap as an answer to it
  var turnedAt = 0;
  function turned() { turnedAt = Date.now(); save(); paint(true); announce(); }
  function announce() { var k = K.showing(main) && document.querySelector("#panel-body .fi-card .tr-kicker, #panel-body .fi-done"); if (k) k.focus({ preventScroll: true }); }
  function tap(fn) { return function () { if (Date.now() - turnedAt > 400) fn(); }; }
  // his line. A hidden word shows as [blank]; a tap brings it back. While hiding, every word is a button.
  function line(c) {
    if (!hiding && !c.off.length) return h("p", "tr-quote", K.quoted(F.shown(c)));
    var p = h("p", "tr-quote"), ws = F.wordsOf(c.raw);
    function flip(i) { var at = c.off.indexOf(i); if (at >= 0) c.off.splice(at, 1); else c.off.push(i); c.off.sort(function (a, b) { return a - b; }); save(); K.redraw(); }
    p.appendChild(document.createTextNode("\u201c"));
    ws.forEach(function (w, i) {
      var off = c.off.indexOf(i) >= 0;
      if (i) p.appendChild(document.createTextNode(" "));
      if (!off && !hiding) { p.appendChild(document.createTextNode(w)); return; }
      p.appendChild(btn(off && !hiding ? "[blank]" : w, "fi-word" + (off ? " is-off" : ""), function () { flip(i); }, off ? "Hidden: " + w + ". Tap to show it" : "Hide " + w));
    });
    p.appendChild(document.createTextNode("\u201d"));
    return p;
  }
  function place(c) {
    var typed = "";
    K.push(function (box) {
      box.appendChild(h("h3", "tr-name", "Where does it go?"));
      var s = h("input", "search"), out = h("div", "tr-hits");
      s.type = "search"; s.placeholder = "Search your frameworks"; s.setAttribute("aria-label", "Search your frameworks"); s.setAttribute("autocomplete", "off"); s.value = typed;
      function fill() {
        typed = s.value; K.clear(out);
        var ids = typed.trim() ? T.find(typed) : T.get().top;
        if (!ids.length) out.appendChild(h("p", "empty", "None of your ideas has those words. Try one word."));
        K.more(out, ids, 20, function (id) { return K.row(id, true, function () { c.i = id; c.his = 1; save(); K.back(); }); });
      }
      s.addEventListener("input", fill); box.appendChild(s); box.appendChild(out);
      box.appendChild(btn("It doesn\u2019t go under anything yet", "tr-more tr-more-in", function () { c.i = null; delete c.his; save(); K.back(); })); fill();
    });
  }
  function done(box) {
    var kept = set.cards.filter(function (c) { return c.did === 1; }).length, more = left("more").length;
    var head = h("h3", "tr-name fi-done", kept ? K.plural(kept, "line") + " kept" : set.cards.some(function (c) { return c.did; }) ? "Nothing kept" : "Nothing new in that one"); head.tabIndex = -1; box.appendChild(head);
    box.appendChild(h("p", "tr-says", kept ? "Tell Claude \u201cfile my tree lines\u201d and they go into your tree." : "Your tree is as it was."));
    var acts = h("div", "tr-acts");
    if (more) { box.appendChild(h("p", "tr-says", (more === 1 ? "One more line says" : more + " more lines say") + " something you already have. Sometimes the new words are better.")); acts.appendChild(btn(more === 1 ? "Look at it" : "Look at those", "plain-btn", tap(function () { set.also = 1; turned(); }))); }
    acts.appendChild(btn(more ? "I\u2019m done" : "Read another one", more ? "gold-btn" : "plain-btn", tap(function () { set = null; save(); if (more) K.shut(); else paint(true); K.tab(); })));
    box.appendChild(acts);
    if (last()) box.appendChild(btn("Back one card", "tr-more tr-more-in", tap(goBack)));
  }

  /* ---------- on the tab ---------- */
  function top(listEl) {   // cards he hasn't been through come before anything else
    var t = todo(); if (!t) return;
    var b = btn(null, "row tr-row fi-top", open), m = h("span", "row-main");
    m.appendChild(h("span", "row-title", t[0])); m.appendChild(h("span", "row-meta", t[1]));
    b.appendChild(m); listEl.appendChild(b);
  }
  function rows(listEl) {
    if (!todo()) { var a = btn(null, "row tr-row", open), m = h("span", "row-main"); m.appendChild(h("span", "row-title", "Find ideas in a call or a text")); a.appendChild(m); listEl.appendChild(a); }
    var w = waiting(); if (!w.length) return;
    var b = btn(null, "row tr-row", function () { K.push(kept); }), k = h("span", "row-main");
    k.appendChild(h("span", "row-title", "On the way to your tree")); k.appendChild(h("span", "row-meta", K.plural(w.length, "line") + " waiting to be filed")); b.appendChild(k); listEl.appendChild(b);
  }
  function kept(box) {
    var w = waiting();
    box.appendChild(h("h3", "tr-name", "On the way to your tree"));
    box.appendChild(h("p", "tr-says", w.length ? "Tell Claude \u201cfile my tree lines\u201d and they go in." : "Nothing waiting."));
    w.forEach(function (x) {
      var f = x.f, y = T.idea(f.i || f.u), c = h("div", "tr-said");
      c.appendChild(h("p", "tr-quote", K.quoted(f.t)));
      c.appendChild(h("p", "tr-from", (f.k === "change" ? "You think this now. It changes: " : f.against ? "One athlete\u2019s exception to: " : f.k === "more" ? "More words for: " : y ? "New, under: " : "New, no place yet") + (y ? y.t : "") + (f.one && !f.against ? " (one athlete)" : "")));
      if (f.a) c.appendChild(h("p", "tr-from", "About " + f.a));
      c.appendChild(btn("Take it back", "tr-more tr-more-in", function () { takeBack(f.t); K.redraw(); K.tab(); }));
      box.appendChild(c);
    });
  }
  function key() { return [(todo() || []).join("|"), set ? set.at : "", waiting().map(function (w) { return w.f.t.length + ":" + w.f.at; }).join()].join("/"); }

  BC.findsUi = { top: top, rows: rows, key: key, open: open };
  BC.cap("mcp").then(function (m) { can.calls = !!m && typeof m.callTool === "function"; if (K.showing(main) && !job) K.redraw(); });
  (window.BC_TEST_SAMPLE ? Promise.resolve(window.BC_TEST_SAMPLE) : BC.cap("sample")).then(function (s) { return s && typeof s.limits === "function" ? s.limits() : null; }).then(function (l) {
    if (l && l.images) { can.shots = l.images.maxCount || 1; can.types = (l.images.mediaTypes || []).join(",") || "image/*"; if (K.showing(main) && !job) K.redraw(); }
  }).catch(function () { /* no screenshots here */ });
  K.tab();
})();
