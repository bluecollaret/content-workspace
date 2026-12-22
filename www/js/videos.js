/* Organize, "Videos" view: one framework, read as separate short videos. Loads after framework.js.
   No second Claude call and no new words: Claude only says which strategies and tactics make one video, by id. In
   each, the strategy is the why, the tactic is the what, its micro tactics are the how and its stories the proof.
   Every line comes from the framework, so it has already been checked against his note. What he hasn't said yet is a
   blank, never filled in. */
(function () {
  "use strict";

  var root = typeof window !== "undefined" ? window : this;
  var BC = root.BC;
  var F = BC && BC.framework, C = BC && BC.organizeCheck;
  if (!F || !C) return;

  var NAMES = { hook: "Hook", strategy: "Strategy", tactic: "Tactic", micro: "Micro tactic", story: "Story", cta: "CTA" };

  // held back for what Claude cut or moved around it: every word in it is his
  function moved(p) { return p.lines.every(function (l) { return !!l.his; }); }

  function kept(lines) { return lines.filter(function (l) { return l.keep; }); }

  // Where a loose item goes: where he attached it, or its best suggestion until he says otherwise.
  function placesOf(it) { return it.touched || it.on.length ? it.on : it.fits.slice(0, 1); }

  // He moved it himself: from here on only his choice counts, in this view and in the framework.
  function place(fw, it, key, on) {
    var now = placesOf(it).slice();
    it.touched = true;
    it.on = now;
    if ((now.indexOf(key) >= 0) !== !!on) F.toggle(fw, it, key);
  }

  // Loose, with somewhere to go, and not something he took out himself.
  function canAttach(it) { return !it.on.length && !it.touched && it.fits.length > 0; }

  // Attach everything still loose to its best suggested tactic. Returns how many moved.
  function attachBest(fw) {
    var n = 0;
    fw.loose.forEach(function (it) { if (canAttach(it)) { F.toggle(fw, it, it.fits[0]); n++; } });
    return n;
  }

  // The videos in a framework. Claude says which strategies and tactics make one video (fw.videos, ids only); anything
  // it forgot gets its own. A tactic always brings its strategy along: that is the why.
  // parts: { kind, lines, item?, key? } in the order he'd say them; missing: kinds still blank.
  function videosOf(fw) {
    var out = [], strat = Object.create(null), tac = Object.create(null), used = Object.create(null);
    fw.strategies.forEach(function (s) { strat[s.slot] = s; s.tactics.forEach(function (t) { tac[t.key] = { t: t, s: s }; }); });

    function make(o, ids, extra) {
      var why = [], what = [], items = [], has = Object.create(null), parts = [], held = [];
      function hold(kind, lines) { if (lines.length && !kept(lines).length) held.push({ kind: kind, lines: lines }); }
      // the why comes first, unless Claude put it after a tactic he said before it
      function strategy(s) {
        if (why.indexOf(s) >= 0) return;
        why.push(s);
        if (kept(s.lines).length) what.push({ kind: "strategy", lines: s.lines }); else hold("strategy", s.lines);
      }
      ids.forEach(function (k) {
        if (strat[k]) return strategy(strat[k]);
        if (ids.indexOf(tac[k].s.slot) < 0) strategy(tac[k].s);
        if (kept(tac[k].t.lines).length) what.push({ kind: "tactic", lines: tac[k].t.lines }); else hold("tactic", tac[k].t.lines);
        ["micro", "story"].forEach(function (kind) {
          fw.loose.forEach(function (it) {
            if (it.kind !== kind || placesOf(it).indexOf(k) < 0 || items.indexOf(it) >= 0) return;
            items.push(it);
            if (!kept(it.lines).length) return hold(kind, it.lines);
            what.push({ kind: kind, lines: it.lines, item: it, key: k });
          });
        });
      });
      if (kept(o.hook || []).length) parts.push({ kind: "hook", lines: o.hook }); else hold("hook", o.hook || []);
      parts = parts.concat(what, extra || []);
      // nothing to say yet: with his lines held back it still shows, so he can keep them; with none it is no video
      var waiting = !parts.some(function (p) { return p.kind !== "hook"; });
      if (waiting && (o.long || !held.some(function (p) { return p.kind !== "hook"; }))) return null;
      if (kept(fw.cta).length) parts.push({ kind: "cta", lines: fw.cta }); else hold("cta", fw.cta);
      parts.forEach(function (p) { has[p.kind] = true; });
      var v = { id: o.id, label: o.label, long: !!o.long, waiting: waiting, parts: parts, held: held };
      v.missing = ["hook", "strategy", "tactic", "cta"].filter(function (k) { return !has[k] && !(k === "tactic" && o.story); });
      v.toCheck = held.map(function (p) { return p.kind; }).filter(function (k, i, all) { return all.indexOf(k) === i; });
      v.noHow = !!has.tactic && !has.micro && v.toCheck.indexOf("micro") < 0;
      v.words = parts.reduce(function (n, p) { return n + C.tokenize(kept(p.lines).map(function (l) { return l.text; }).join(" ")).length; }, 0);
      v.seconds = v.words * 60 / F.WORDS_PER_MINUTE;
      return v;
    }

    function hookLines(said) {
      return !said ? [] : fw.hook.filter(function (l) {
        var w = " " + C.tokenize(l.text).join(" ") + " ";
        return said.some(function (t) { return (" " + t + " ").indexOf(w) >= 0 || w.indexOf(" " + t + " ") >= 0; });
      });
    }
    var plan = (fw.videos || []).map(function (v) { v.of.forEach(function (k) { used[k] = true; }); return { label: v.label, of: v.of, hook: hookLines(v.hook) }; });
    fw.strategies.forEach(function (s) {
      s.tactics.forEach(function (t) { if (!used[t.key]) plan.push({ label: t.label, of: [t.key] }); });
      if (!used[s.slot] && !s.tactics.length) plan.push({ label: s.label, of: [s.slot] });
    });
    // a video that is only a piece of a fuller one is the same video twice, unless the fuller one is just a round-up
    function holds(p) {   // what it says: its tactics, and any strategy it names without one
      return p.of.filter(function (k) { return tac[k] || (strat[k].lines.length && !p.of.some(function (x) { return tac[x] && tac[x].s.slot === k; })); });
    }
    function within(a, b) { var hb = holds(b), all = hb.concat(hb.filter(function (k) { return tac[k]; }).map(function (k) { return tac[k].s.slot; })); return holds(a).every(function (k) { return all.indexOf(k) >= 0; }); }
    var into = plan.map(function (p, i) {   // the fuller video each piece folds into, or nothing
      return plan.filter(function (q, j) {
        if (q === p || !within(p, q) || (within(q, p) && j > i)) return false;
        var pieces = plan.filter(function (r) { return r !== q && within(r, q) && !within(q, r); });
        return !holds(q).every(function (k) { return pieces.some(function (r) { return holds(r).indexOf(k) >= 0; }); });
      })[0];
    });
    plan.forEach(function (p, i) {   // its hook goes to the one that is left standing
      var end = into[i];
      if (!end) return;
      while (into[plan.indexOf(end)]) end = into[plan.indexOf(end)];
      end.hook = fw.hook.filter(function (l) { return (end.hook || []).indexOf(l) >= 0 || (p.hook || []).indexOf(l) >= 0; });
    });
    plan = plan.filter(function (p, i) { return !into[i]; });
    var shorts = [];
    function short(o, ids, extra) {
      var v = make(o, ids, extra);
      if (v && !out.some(function (x) { return x.id === v.id; })) { shorts.push({ o: o, ids: ids, extra: extra, at: out.length }); out.push(v); }
    }
    plan.forEach(function (p, i) {
      var one = p.of[0], label = p.label || (tac[one] ? tac[one].t.label : strat[one].label) || "Video " + (i + 1);
      short({ id: "v-" + p.of.join("-"), label: label, hook: p.hook }, p.of);
    });
    // a strategy spread over two or more videos also makes one longer one
    fw.strategies.forEach(function (s, i) {
      var keys = s.tactics.map(function (t) { return t.key; });
      var over = plan.filter(function (p) { return p.of.some(function (k) { return keys.indexOf(k) >= 0; }); });
      if (over.length < 2) return;
      var name = s.label || "Strategy " + (i + 1);
      if (out.some(function (o) { return o.label === name; })) name += ", the long version";
      var v = make({ id: "long-" + s.slot, label: name, long: true, hook: fw.hook.filter(function (l) { return over.some(function (p) { return (p.hook || []).indexOf(l) >= 0; }); }) }, keys);
      if (v) out.push(v);
    });
    // a story that proves none of his tactics can carry a video by itself
    var stories = 0;
    fw.loose.forEach(function (it, i) {
      if (it.kind !== "story" || placesOf(it).length || !kept(it.lines).length || it.touched) return;
      stories++;
      short({ id: "story-" + i, label: "Story " + stories, story: true }, [], [{ kind: "story", lines: it.lines, item: it }]);
    });
    // a hook line that is on none of the cards opens the first one, so it is never dropped
    var homeless = fw.hook.filter(function (l) { return !shorts.some(function (s) { return (s.o.hook || []).indexOf(l) >= 0; }); });
    if (shorts.length && homeless.length) {
      var first = shorts[0], had = first.o.hook || [];
      first.o.hook = fw.hook.filter(function (l) { return homeless.indexOf(l) >= 0 || had.indexOf(l) >= 0; });
      out[first.at] = make(first.o, first.ids, first.extra);
    }
    return out;
  }

  // Loose items no video uses, held-back ones too, so nothing drops out of sight.
  function unplaced(fw) {
    return fw.loose.filter(function (it) { return !placesOf(it).length && (it.kind !== "story" || it.touched || !kept(it.lines).length); });
  }

  // The saved script. "# " is the label (never spoken); everything else is his words or a bracketed blank.
  function toText(v) {
    var out = ["# " + v.label];
    function blank(kind) { if (v.missing.indexOf(kind) >= 0) out.push("[" + NAMES[kind] + ": still to write]"); }
    function put(kind) {
      v.parts.forEach(function (p) { if (p.kind === kind) out.push(kept(p.lines).map(function (l) { return l.text; }).join("\n")); });
    }
    blank("hook"); put("hook");
    blank("strategy");
    v.parts.forEach(function (p) { if (p.kind !== "hook" && p.kind !== "cta") out.push(kept(p.lines).map(function (l) { return l.text; }).join("\n")); });
    blank("tactic");
    blank("cta"); put("cta");
    return out.join("\n\n");
  }

  /* ---------- the screen ---------- */

  // x = { fw, ui, box, lineRow, render, state } from framework.js; state.open / state.saved live as long as the result
  function draw(x) {
    var h = x.ui.h, btn = x.ui.btn, fw = x.fw, st = x.state;
    st.saved = st.saved || Object.create(null);
    var vids = videosOf(fw), shorts = vids.filter(function (v) { return !v.long && !v.waiting; });
    var longs = vids.filter(function (v) { return v.long; }).length, waits = vids.filter(function (v) { return v.waiting; }).length;
    function nameOf(k) { return k === "cta" ? "CTA" : NAMES[k].toLowerCase(); }
    function isSaved(v) { return !!st.saved[v.id] && st.saved[v.id].text === toText(v); }
    // Saving a video again after changing it updates its script, unless he has edited that script since.
    function saveThese(list, all) {
      var jobs = list.map(function (v) { return { id: v.id, text: toText(v), before: st.saved[v.id] || null }; });
      var notes = x.ui.onSaveVideos(jobs, all, function () {
        jobs.forEach(function (j) { if (j.before) st.saved[j.id] = j.before; else delete st.saved[j.id]; });
        if (st.live && st.live.isConnected) x.render();
      }) || {};
      jobs.forEach(function (j) { st.saved[j.id] = { text: j.text, note: notes[j.id] }; });
    }
    var tactics = F.tacticsOf(fw), labelOf = Object.create(null);
    tactics.forEach(function (t) { labelOf[t.key] = t.label; });
    if (st.open === undefined) st.open = vids.length ? vids[0].id : null;

    var lead = h("p", "fw-length");
    lead.appendChild(h("strong", "", shorts.length === 1 ? "1 video in here" : shorts.length + " videos in here"));
    lead.appendChild(document.createTextNode((longs ? ", plus " + longs + " longer." : ".") + (waits ? " " + waits + " more " + (waits === 1 ? "waits" : "wait") + " on you to keep a line." : "")));
    st.live = lead;
    x.box.appendChild(lead);
    var solo = vids.length ? [] : [["hook", fw.hook], ["cta", fw.cta]].filter(function (p) { return p[1].length; });
    if (!vids.length && (solo.length || fw.loose.length)) {
      x.box.appendChild(h("p", "org-blank", "No strategy or tactic in this note yet, so there is nothing to build a video around. Write the point you want to make, then sort it again. What you have so far:"));
      solo.forEach(function (p) {
        var card = h("div", "fw-card"), head = h("div", "vd-part-head");
        head.appendChild(h("span", "fw-tag fw-tag-" + p[0], NAMES[p[0]]));
        card.appendChild(head);
        p[1].forEach(function (l) { card.appendChild(x.lineRow(l)); });
        x.box.appendChild(card);
      });
    } else if (!vids.length) x.box.appendChild(h("p", "org-blank", "Nothing here to film yet. No line Claude sent back for a video matched your words, so none was used. Your note is unchanged; tap Try again."));
    else x.box.appendChild(h("p", "fw-hint", "Every word is yours; only the labels are Claude\u2019s. A strategy line or CTA can sit in more than one."));

    vids.forEach(function (v) {
      var open = st.open === v.id, saved = isSaved(v);
      var card = h("div", "vd-card" + (open ? " is-open" : ""));
      card.setAttribute("data-video", v.id);
      var top = h("button", "vd-top", null, { type: "button", "aria-expanded": open ? "true" : "false" });
      var name = h("span", "vd-name", v.label);
      if (v.long) name.appendChild(h("span", "org-tag", "longer video"));
      top.appendChild(name);
      var write = v.missing.filter(function (k) { return v.toCheck.indexOf(k) < 0; }), says = v.waiting ? [] : [F.says(v.seconds)];
      if (v.toCheck.length) says.push("to check: " + v.toCheck.map(nameOf).join(", "));
      if (write.length) says.push("to write: " + write.map(nameOf).join(", "));
      if (!v.toCheck.length && !write.length) says.push("ready to film");
      if (saved) says.push("saved");
      top.appendChild(h("span", "vd-meta", says.join(" \u00b7 ")));
      top.addEventListener("click", function () { st.tapY = top.getBoundingClientRect ? top.getBoundingClientRect().top : null; st.open = open ? null : v.id; st.moved = v.id; x.render(); });
      card.appendChild(top);
      if (open) {
        var inner = h("div", "vd-body");
        function blankRow(k) {
          var held = v.held.filter(function (x) { return x.kind === k; });
          if (v.missing.indexOf(k) >= 0 || held.length) inner.appendChild(h("p", "org-blank", NAMES[k] + (held.length ? (held.every(moved) ? ": held back, because Claude cut or moved words around it, and that can change what it means. The words here are yours. Keep it if it still reads right." : ": held back, because Claude changed your words. Keep it if it still says what you mean; yours is under Left out.") : ": still yours to write.")));
          held.forEach(function (p) { p.lines.forEach(function (l) { inner.appendChild(x.lineRow(l)); }); });
        }
        function part(p) {
          var row = h("div", "vd-part");
          var head = h("div", "vd-part-head");
          head.appendChild(h("span", "fw-tag fw-tag-" + p.kind, NAMES[p.kind]));
          if (p.item && p.key) {
            var out = btn("Take out", "org-small vd-out", null, function () { place(fw, p.item, p.key, false); x.render(); });
            out.setAttribute("aria-label", "Take this " + NAMES[p.kind].toLowerCase() + " out of " + v.label);
            head.appendChild(out);
          }
          row.appendChild(head);
          p.lines.forEach(function (l) { row.appendChild(x.lineRow(l)); });
          inner.appendChild(row);
        }
        function parts(kind) { v.parts.forEach(function (p) { if (p.kind === kind) part(p); }); }
        blankRow("hook"); parts("hook");
        blankRow("strategy");
        v.parts.forEach(function (p) { if (p.kind !== "hook" && p.kind !== "cta") part(p); });
        blankRow("tactic"); blankRow("micro"); blankRow("story");
        if (v.noHow) inner.appendChild(h("p", "fw-hint", "No micro tactic here yet: exactly how is it done?"));
        blankRow("cta"); parts("cta");
        var save = btn(saved ? "Saved to Scripts" : "Save this one", saved ? "" : "org-btn-gold", "vd-save-" + v.id, function () { saveThese([v], false); x.render(); });
        save.disabled = saved;
        if (!v.waiting) inner.appendChild(save);
        card.appendChild(inner);
      }
      x.box.appendChild(card);
    });

    var rest = unplaced(fw);
    if (rest.length) {
      x.box.appendChild(h("h4", "org-part fw-loose-head", "Not in a video yet: " + rest.length));
      rest.forEach(function (it) {
        var card = h("div", "fw-card");
        var head = h("div", "vd-part-head");
        head.appendChild(h("span", "fw-tag fw-tag-" + it.kind, NAMES[it.kind]));
        card.appendChild(head);
        it.lines.forEach(function (l) { card.appendChild(x.lineRow(l)); });
        if (tactics.length) {
          card.appendChild(h("p", "fw-hint", "Put it in:"));
          var chips = h("div", "fw-chips");
          tactics.forEach(function (t) {
            var c = btn("+ " + t.label, "org-small fw-chip" + (it.fits.indexOf(t.key) >= 0 ? " fw-chip-sug" : ""), null, function () { place(fw, it, t.key, true); x.render(); });
            c.setAttribute("aria-label", "Put it in " + t.label);
            chips.appendChild(c);
          });
          card.appendChild(chips);
        }
        x.box.appendChild(card);
      });
    }
    var left = shorts.filter(function (v) { return !isSaved(v); });
    return {
      label: !shorts.length ? "Nothing to save" : !left.length ? "All saved" : left.length === 1 ? "Save 1 script" : "Save " + left.length + " scripts",
      disabled: !left.length,
      save: function () { saveThese(left, true); },
    };
  }

  BC.videos = { videosOf: videosOf, unplaced: unplaced, placesOf: placesOf, place: place, canAttach: canAttach, attachBest: attachBest, toText: toText, draw: draw };
})();
