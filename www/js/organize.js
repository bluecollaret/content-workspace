/* Organize with Claude + Copy for Claude. Plain ES2019 script. Needs the BC global (app.js).
   Rule: Claude only MOVES and CUTS Paul's own words. The checks below enforce it. */
(function () {
  "use strict";

  var root = typeof window !== "undefined" ? window : this;
  var BC = root.BC;
  var MARKER_RE = /^\s*-{2,}\s*next note\s*-{2,}\s*$/i;

  /* ---------- pure checking functions (unit tested) ---------- */

  // Cutting one of these out of his line can flip or harden what he said ("not", "might", "most runners").
  var GUARD_WORDS = Object.create(null);
  ("not no never nothing none nobody nor without cannot " +
    "might maybe may probably usually often sometimes most some many generally typically likely " +
    "almost about around roughly approximately unless except only if think depends kind sort")
    .split(" ").forEach(function (w) { GUARD_WORDS[w] = true; });
  function isGuardWord(t) { return !!GUARD_WORDS[t] || /n't$/.test(t); }
  // His bridges between ideas ("but", "first thing", "the reason is"): never quiet filler.
  var BRIDGE_WORDS = Object.create(null);
  ("but because therefore instead also first second third fourth fifth next last finally reason").split(" ")
    .forEach(function (w) { BRIDGE_WORDS[w] = true; });
  function isBridgeWord(t) { return !!BRIDGE_WORDS[t]; }

  var HEADING_RE = /^\s*#{1,6}\s/;

  // Words with their place in the text (start/end character), lowercase, apostrophes kept.
  function tokenizePos(s) {
    var str = String(s == null ? "" : s).toLowerCase().replace(/[‘’ʼ]/g, "'");
    var re = /[\p{L}\p{N}']+/gu;
    var out = [];
    var m;
    while ((m = re.exec(str))) {
      var w = m[0], a = m.index, b = a + w.length;
      while (w.charAt(0) === "'") { w = w.slice(1); a++; }
      while (w.charAt(w.length - 1) === "'") { w = w.slice(0, -1); b--; }
      if (w) out.push({ t: w, s: a, e: b });
    }
    return out;
  }

  function tokenize(s) {
    return tokenizePos(s).map(function (x) { return x.t; });
  }

  function vocabOf(tokens) {
    var v = Object.create(null);
    for (var i = 0; i < tokens.length; i++) v[tokens[i]] = true;
    return v;
  }

  // Source tokens, the sentence each sits in (split on .?! and line breaks), where it sits, and
  // whether it is on a heading line ("# ...", "## ...").
  function tokenizeSentences(text) {
    var str = String(text == null ? "" : text);
    var tokens = [], sent = [], pos = [], head = [], n = 0, off = 0;
    str.split("\n").forEach(function (line) {
      var isHead = HEADING_RE.test(line);
      var re = /[^.?!]+/g;
      var m;
      while ((m = re.exec(line))) {
        var tk = tokenizePos(m[0]);
        for (var i = 0; i < tk.length; i++) {
          tokens.push(tk[i].t);
          sent.push(n);
          pos.push({ s: off + m.index + tk[i].s, e: off + m.index + tk[i].e });
          head.push(isHead);
        }
        if (tk.length) n++;
      }
      off += line.length + 1;
    });
    return { tokens: tokens, sent: sent, pos: pos, head: head };
  }

  // Where a returned line sits in his notes. used[] marks source words already claimed by an
  // earlier line, so a repeated phrase lands on the copy nobody has used yet.
  function alignLine(lineTokens, srcTokens, sentIdx, used) {
    var n = lineTokens.length, N = srcTokens.length;
    var i, j, k, best = null;
    function free(ps) {
      if (!used) return true;
      for (var q = 0; q < ps.length; q++) if (used[ps[q]]) return false;
      return true;
    }
    for (i = 0; i + n <= N; i++) {
      if (srcTokens[i] !== lineTokens[0]) continue;
      for (j = 1; j < n; j++) if (srcTokens[i + j] !== lineTokens[j]) break;
      if (j !== n) continue;
      var run = [];
      for (k = 0; k < n; k++) run.push(i + k);
      if (free(run)) return { kind: "yours", positions: run };
      if (!best) best = { kind: "yours", positions: run };
    }
    if (best) return best;
    var windowMax = 3 * n + 12;
    var stitched = false;
    for (i = 0; i < N; i++) {
      if (srcTokens[i] !== lineTokens[0]) continue;
      var ps = [i];
      var seen = {};
      seen[sentIdx ? sentIdx[i] : 0] = true;
      j = 1;
      k = i + 1;
      while (k < N && j < n && k - i < windowMax) {
        if (srcTokens[k] === lineTokens[j]) { ps.push(k); j++; if (sentIdx) seen[sentIdx[k]] = true; }
        k++;
      }
      if (j < n) continue;
      if (Object.keys(seen).length > 2) { stitched = true; continue; }
      if (free(ps)) return { kind: "trimmed", positions: ps };
      if (!best) best = { kind: "trimmed", positions: ps };
    }
    if (best) return best;
    return { kind: "changed", positions: [], stitched: stitched };
  }

  // kind: "yours" | "trimmed" | "changed" | "empty". positions = his words this line uses;
  // cut = his words cut from the middle of it.
  function classifyLine(lineTokens, srcTokens, vocab, sentIdx, used) {
    var n = lineTokens.length;
    if (!n) return { kind: "empty", unknown: [], positions: [], cut: [] };
    var a = alignLine(lineTokens, srcTokens, sentIdx, used);
    if (a.kind === "changed") {
      var unknown = [];
      for (var i = 0; i < n; i++) if (!vocab[lineTokens[i]]) unknown.push(lineTokens[i]);
      var r = { kind: "changed", unknown: unknown, positions: [], cut: [] };
      if (a.stitched) r.reason = "stitched from separate lines";
      return r;
    }
    var cut = [];
    if (a.kind === "trimmed") {
      var p = a.positions, inLine = {};
      p.forEach(function (x) { inLine[x] = true; });
      for (var q = p[0]; q <= p[p.length - 1]; q++) if (!inLine[q]) cut.push(q);
      var risky = [];
      cut.forEach(function (x) { if (isGuardWord(srcTokens[x]) && risky.indexOf(srcTokens[x]) < 0) risky.push(srcTokens[x]); });
      if (risky.length) {
        return { kind: "changed", unknown: [], positions: a.positions, cut: cut, reason: "cut “" + risky.join("”, “") + "”" };
      }
    }
    return { kind: a.kind, unknown: [], positions: a.positions, cut: cut };
  }

  function stripMarkers(text) {
    return String(text == null ? "" : text)
      .split("\n")
      .filter(function (l) { return !MARKER_RE.test(l); })
      .join("\n");
  }

  function sliceSrc(src, ts, a, b) {
    return src.slice(ts.pos[a].s, ts.pos[b].e).trim();
  }

  // His words that nothing placed and nothing in left_out accounts for, in his wording:
  // a whole sentence when under 60% of it is accounted for, otherwise any missing run of
  // 4+ words, or any missing run holding a word like "not" or "might". Headings are skipped.
  function missingFrom(src, ts, covered, quiet) {
    var out = [], N = ts.tokens.length, i = 0;
    while (i < N) {
      var s = ts.sent[i], j = i;
      while (j < N && ts.sent[j] === s) j++;
      if (!ts.head[i]) {
        var have = 0, q;
        for (q = i; q < j; q++) if (covered[q]) have++;
        if (have < j - i) {
          if (have / (j - i) < 0.6) {
            out.push(sliceSrc(src, ts, i, j - 1));
          } else {
            var r = i;
            while (r < j) {
              if (covered[r]) { r++; continue; }
              var e = r, risky = false;
              while (e < j && !covered[e]) { if (isGuardWord(ts.tokens[e]) || isBridgeWord(ts.tokens[e])) risky = true; e++; }
              if (e - r >= 4 || risky) out.push(sliceSrc(src, ts, r, e - 1));
              else if (quiet) quiet.push(sliceSrc(src, ts, r, e - 1));
              r = e;
            }
          }
        }
      }
      i = j;
    }
    return out;
  }

  function cutText(src, ts, cut) {
    var runs = [], k = 0;
    while (k < cut.length) {
      var a = cut[k];
      while (k + 1 < cut.length && cut[k + 1] === cut[k] + 1) k++;
      runs.push(sliceSrc(src, ts, a, cut[k]));
      k++;
    }
    return runs.join(" … ");
  }

  // Lines placed in order, then left_out; returns what is still unaccounted for.
  function coverage(sourceText, placedTexts, leftOutTexts) {
    var src = stripMarkers(sourceText);
    var ts = tokenizeSentences(src);
    var vocab = vocabOf(ts.tokens);
    var covered = [];
    (placedTexts || []).forEach(function (t) {
      var c = classifyLine(tokenize(t), ts.tokens, vocab, ts.sent, covered);
      if (c.kind === "yours" || c.kind === "trimmed") c.positions.forEach(function (x) { covered[x] = true; });
    });
    (leftOutTexts || []).forEach(function (t) {
      var c = classifyLine(tokenize(t), ts.tokens, vocab, ts.sent, covered);
      if (c.kind === "yours" || c.kind === "trimmed") c.positions.forEach(function (x) { covered[x] = true; });
    });
    return missingFrom(src, ts, covered);
  }

  function wordParts(text, vocab) {
    var bits = String(text).split(/(\s+)/);
    var parts = [];
    for (var i = 0; i < bits.length; i++) {
      if (bits[i] === "") continue;
      var bad = false;
      if (!/^\s+$/.test(bits[i])) {
        var tk = tokenize(bits[i]);
        for (var j = 0; j < tk.length; j++) if (!vocab[tk[j]]) bad = true;
      }
      parts.push({ t: bits[i], bad: bad });
    }
    return parts;
  }

  // parsed = {hook:[...], sections:[{label, shape, lines:[...]}], end:[...], left_out:[...]};
  // returns null when the shape is wrong. When hook/end are present, they become sections with
  // part "hook"/"end" (blank: true when empty, so he sees what he still has to write).
  var SHAPES = { story: true, list: true, steps: true, point: true };
  var STORY_PARTS = { before: "before", wall: "the wall", turn: "the turn", after: "after" };
  var LINKS = { challenges: true, supports: true, next: true };

  // Does this line open with one of his bridges into the part before it? His notes come from the
  // iPhone, so curly apostrophes count ("Here’s", "That’s why"), and so do his signposts ("Option
  // two", "Number 3", "Focus number one", "Reason number three", "The second thing", "Overall"),
  // with or without a leading "And". (Found by the bench, 2026-12-08: 41 of 245 bridge marks on
  // its dev answers sat in front of a bridge he had already written.)
  var NUMBER_WORD = "(?:one|two|three|four|five|six|seven|eight|nine|ten|\\d+)";
  var BRIDGE_START = new RegExp("^(?:and\\s+)?(?:but|because|so|also|instead|one more thing|one last thing|oh and|on top of that|plus|however|except|then|next|finally|first|firstly|second|secondly|third|thirdly|fourth|fifth|last|lastly|overall|another|after|until|now|therefore|that's why|that is why|that's when|which means|the reason|the problem|the thing is|here's|to wrap|that's|then|or" +
    "|(?:at )?(?:number|option|step|tip|way|reason|focus|mistake|myth|rule|point|part)(?: number)? " + NUMBER_WORD +
    "|the (?:first|second|third|fourth|fifth|next|last|other|final) (?:thing|one|way|reason|mistake|step|option|tip|point|part|question))\\b", "i");
  function opensWithBridge(text) {
    var t = String(text || "").replace(/[‘’ʼ`´]/g, "'").replace(/^[^A-Za-z0-9]+/, "").trim();
    return BRIDGE_START.test(t) || /^\d+[.)]\s/.test(t) || /^(?:one|two|three|four|five|six|seven)\s*[,:.\-\u2013\u2014]/i.test(t);
  }
  // Bridge words to choose from at a bare seam. These are options he picks and words himself; Organize never inserts them.
  var BRIDGE_OPTIONS = {
    challenges: ["But", "The problem is", "Here's the catch", "Except", "Instead", "That's not the whole story"],
    supports: ["Because", "The reason is", "That's why", "Here's why", "Which means", "So"],
    next: ["Then", "Next", "The second thing", "After that", "Once you have that", "Now"],
    story: ["Then", "That's when", "Until", "So", "After that", "And that's when it clicked"],
    end: ["So", "That's why", "Which means", "Bottom line", "So here's what to do"],
  };
  // One entry per section: the seam into it from the section before. bare = both sides have his lines
  // and the section's first line is not one of his bridges. Seams next to a blank are skipped (the blank already says it).
  function seamsOf(sections) {
    return (sections || []).map(function (sec, i) {
      if (i === 0) return null;
      var prev = sections[i - 1];
      if (!sec.lines.length || !prev.lines.length) return null;
      var style = sec.part === "end" ? "end"
        : sec.storyPart && prev.storyPart ? "story"
        : LINKS[sec.link] ? sec.link : "next";
      return { bare: !opensWithBridge(sec.lines[0].text || sec.lines[0]), style: style };
    });
  }
  function buildResult(sourceText, parsed, opts) {
    if (!parsed || (!Array.isArray(parsed.sections) && !Array.isArray(parsed.videos))) return null;
    if (Array.isArray(parsed.videos) || usesNumbers(parsed)) return buildFromNumbers(sourceText, parsed, opts);
    var src = stripMarkers(sourceText);
    var ts = tokenizeSentences(src);
    var vocab = vocabOf(ts.tokens);
    var covered = [];
    var sections = [];
    var parts = "hook" in parsed || "end" in parsed;
    function checkLines(list) {
      var lines = [];
      (Array.isArray(list) ? list : []).forEach(function (raw) {
        if (typeof raw !== "string") return;
        var text = raw.trim();
        if (MARKER_RE.test(text)) return;
        var c = classifyLine(tokenize(text), ts.tokens, vocab, ts.sent, covered);
        if (c.kind === "empty") return;
        if (c.kind === "yours" || c.kind === "trimmed") c.positions.forEach(function (x) { covered[x] = true; });
        lines.push({
          text: text,
          kind: c.kind,
          unknown: c.unknown,
          reason: c.reason || null,
          cut: c.cut.length ? cutText(src, ts, c.cut) : "",
          parts: c.kind === "changed" ? wordParts(text, vocab) : null,
        });
      });
      return lines;
    }
    if (parts) {
      var hook = checkLines(parsed.hook);
      sections.push({ part: "hook", label: "Hook", lines: hook, blank: !hook.length });
    }
    parsed.sections.forEach(function (sec) {
      if (!sec || !Array.isArray(sec.lines)) return;
      var lines = checkLines(sec.lines);
      var shape = typeof sec.shape === "string" && SHAPES[sec.shape.trim().toLowerCase()] ? sec.shape.trim().toLowerCase() : null;
      var sp = typeof sec.part === "string" ? sec.part.trim().toLowerCase() : "";
      var storyPart = shape === "story" && STORY_PARTS[sp] ? sp : null;
      var link = typeof sec.link === "string" && LINKS[sec.link.trim().toLowerCase()] ? sec.link.trim().toLowerCase() : null;
      // an empty story part stays as a blank: that part of the story is still his to tell
      if (lines.length || storyPart) sections.push({ part: "middle", shape: shape, storyPart: storyPart, link: link, label: typeof sec.label === "string" && sec.label.trim() ? sec.label.trim() : storyPart ? "Story, " + STORY_PARTS[storyPart] : "", lines: lines, blank: !lines.length });
    });
    if (parts && !sections.some(function (x) { return x.part === "middle"; })) {
      sections.push({ part: "middle", shape: null, label: "Middle", lines: [], blank: true });
    }
    if (parts) {
      var end = checkLines(parsed.end);
      sections.push({ part: "end", label: "End", lines: end, blank: !end.length });
    }
    var leftOut = [];
    (Array.isArray(parsed.left_out) ? parsed.left_out : []).forEach(function (t) {
      if (typeof t !== "string" || !t.trim()) return;
      var c = classifyLine(tokenize(t), ts.tokens, vocab, ts.sent, covered);
      // a left_out line that isn't his exact wording is replaced by his own words (found by the check)
      if (c.kind !== "yours" && c.kind !== "trimmed") return;
      c.positions.forEach(function (x) { covered[x] = true; });
      leftOut.push({ text: t.trim(), auto: false });
    });
    var quiet = []; // short filler cuts (1-3 words, no "not"/"might"-type word): not listed, counted
    missingFrom(src, ts, covered, quiet).forEach(function (t) { leftOut.push({ text: t, auto: true }); });
    var placed = sections.some(function (sec) { return sec.lines.length; });
    return { sections: placed ? sections : [], leftOut: leftOut, quietCuts: quiet };
  }

  // "um" and "uh" at the front of a piece that a run-on was cut into, and the source tag the Content Desk puts behind a
  // line of his ("(your reel 210)"). The only words the app itself drops, and the screen lists them. ("like", "you know"
  // and "and" stay: they are often real words, "every year like the long run", "and you know your own body".)
  var FILLER_START = /^(?:(?:um+|uh+)\b[,\s]*)+/i;
  // Only the desk's own form counts: "(your call)" or "(your notes matter more)" is him talking.
  var SOURCE_TAG = /\s*\((?:your (?:reel|video|yap|short|post|call|note)s?\s+#?\d+|your c\d+|a coaching (?:call|text|email|note|conversation))\)\s*$/i;

  function idSet(list, num) {
    var set = Object.create(null);
    (Array.isArray(list) ? list : []).forEach(function (x) { (unitsOf(x, num) || []).forEach(function (u) { set[u.id] = true; }); });
    return set;
  }

  // Claude's numbers -> his lines. sections: hook, the middle parts, end. With several videos in one note, videos holds
  // one set of sections each. Whatever Claude didn't place is listed, never lost.
  function buildFromNumbers(sourceText, parsed, opts) {
    opts = opts || {};
    var num = numberNote(sourceText, opts), drafts = opts.drafts || {};
    var ts = tokenizeSentences(num.src);
    var covered = [], used = Object.create(null), quiet = [];
    var marked = num.blocks.some(function (b) { return !b.sep && b.style !== "body"; });
    var cues = idSet(parsed.cues, num), todo = idSet(parsed.unfinished, num);
    function claim(u) {
      used[u.id] = true;
      for (var i = 0; i < ts.pos.length; i++) if (ts.pos[i].s >= u.s && ts.pos[i].e <= u.e) covered[i] = true;
    }
    function lineFrom(us) {
      var first = us[0], last = us[us.length - 1], t = num.raw.slice(first.s, last.e).trim(), b = first.block, m;
      if (first.run && (m = FILLER_START.exec(t)) && tokenize(t.slice(m[0].length)).length > 2) { quiet.push(m[0].trim()); t = t.slice(m[0].length); }
      if ((m = SOURCE_TAG.exec(t)) && m.index > 0) { quiet.push(m[0].trim()); t = t.slice(0, m.index); }
      var top = first.k === 0 || (first.cut && b.style !== "number");
      return { text: t, kind: "yours", unknown: [], reason: null, cut: "", parts: null, ids: us.map(function (u) { return u.id; }),
        style: top ? b.style : "body", indent: top ? b.indent : 0, num: first.k === 0 ? b.num : 0, gap: first.k === 0 && b.gap, cue: b.cue || !!cues[first.id], todo: !!todo[last.id],
        bridge: !!b.bridge && first.k === 0, draft: !!drafts[t] };
    }
    // neighbours from one line of his are one line again; anything else starts a new one
    function linesFrom(us) {
      var lines = [], run = [];
      us.forEach(function (u) {
        var p = run[run.length - 1];
        if (p && (p.block !== u.block || u.k !== p.k + 1 || !!cues[p.id] !== !!cues[u.id])) { lines.push(lineFrom(run)); run = []; }
        run.push(u);
      });
      if (run.length) lines.push(lineFrom(run));
      return lines;
    }
    function checkLines(list) {
      var lines = [];
      (Array.isArray(list) ? list : []).forEach(function (raw) {
        var us = (unitsOf(raw, num) || []).filter(function (u) { if (used[u.id]) return false; claim(u); return true; });
        lines = lines.concat(linesFrom(us));
      });
      return lines;
    }
    // a label is his own heading (by number) or a few words of Claude's
    function labelOf(v) {
      var us = unitsOf(v, num);
      if (us && us.length) {
        us = us.filter(function (u) { return u.block === us[0].block; });
        return { text: num.raw.slice(us[0].s, us[us.length - 1].e).trim().replace(/\s*:$/, ""), units: us };
      }
      var t = typeof v === "string" ? v.replace(/[\[\]#`]/g, "").replace(/\s+/g, " ").trim() : "";
      return { text: t.length > 60 ? "" : t, units: null };
    }
    function sectionsOf(src) {
      var list = Array.isArray(src.sections) ? src.sections : [], out = [];
      var labels = list.map(function (sec) { return labelOf(sec && sec.label); });
      labels.forEach(function (l) { if (l.units) l.units = l.units.filter(function (u) { return !used[u.id]; }); if (l.units) l.units.forEach(claim); });
      var hook = checkLines(src.hook), end = checkLines(src.end); // the end is claimed before the middle, so a line named in both lands once
      out.push({ part: "hook", label: hook.reduce(function (n, l) { return n + tokenize(l.text).length; }, 0) > 45 ? "Intro" : "Hook", lines: hook, blank: !hook.length });
      list.forEach(function (sec, si) {
        if (!sec) return;
        var lines = checkLines(sec.lines), lab = labels[si];
        var shape = typeof sec.shape === "string" && SHAPES[sec.shape.trim().toLowerCase()] ? sec.shape.trim().toLowerCase() : null;
        var sp = typeof sec.part === "string" ? sec.part.trim().toLowerCase() : "";
        var storyPart = shape === "story" && STORY_PARTS[sp] ? sp : null;
        var link = typeof sec.link === "string" && LINKS[sec.link.trim().toLowerCase()] ? sec.link.trim().toLowerCase() : null;
        var his = !!(lab.units && lab.units.length);
        // a bare topic with nothing under it is a point to talk about; a real heading of his stays a heading, still to fill
        if (!lines.length && his && !storyPart && !/^(?:title|heading|subheading)$/.test(lab.units[0].block.style) && !(marked && lab.units[0].block.style === "body")) {
          var bare = lineFrom(lab.units), before = out[out.length - 1];
          if (before.bare) { before.lines.push(bare); return; }
          out.push({ part: "middle", shape: "list", storyPart: null, link: link, label: "Also cover", his: false, bare: true, lines: [bare], blank: false });
          return;
        }
        if (lines.length || storyPart || his) out.push({ part: "middle", shape: shape, storyPart: storyPart, link: link,
          label: lab.text || (storyPart ? "Story, " + STORY_PARTS[storyPart] : ""), his: his, headStyle: his ? lab.units[0].block.style : null, headIds: his ? lab.units.map(function (u) { return u.id; }) : null, lines: lines, blank: !lines.length });
      });
      // a heading straight above another one is the name of the group, not a part he forgot to write
      var LEVEL = { title: 1, heading: 2, subheading: 3 };
      out.forEach(function (x, k) {
        var nx = out[k + 1];
        if (!x.his || x.lines.length || !nx || !nx.his) return;
        var xb = num.byId[x.headIds[0]].block, nb = num.byId[nx.headIds[0]].block, a = LEVEL[xb.style], b = LEVEL[nb.style];
        if ((a && b && b > a) || (!a && !b && nb.n === xb.n + 1 && !nb.gap && nx.lines.length)) { x.parent = true; x.blank = false; }
      });
      // lines Claude put in the hook or the end belong under his own "Intro" or "Outro" heading when he typed one
      function under(x, from) {
        if (!x || !x.his || x.lines.length || x.parent || !LEVEL[num.byId[x.headIds[0]].block.style] || !from.lines.length) return;
        x.lines = from.lines; x.blank = false; from.lines = []; from.blank = true;
      }
      var mids = out.slice(1), foot = { lines: end };
      if (mids[0] && HIS_OPEN.test(mids[0].label)) under(mids[0], out[0]);
      if (mids.length && HIS_CLOSE.test(mids[mids.length - 1].label)) under(mids[mids.length - 1], foot);
      end = foot.lines;
      if (out[0].label === "Intro" && mids.some(function (x) { return x.his && HIS_OPEN.test(x.label); })) out[0].label = "Hook";   // his own Intro keeps the name
      if (!out.some(function (x) { return x.part === "middle"; })) out.push({ part: "middle", shape: null, label: "Middle", lines: [], blank: true });
      out.push({ part: "end", label: "End", lines: end, blank: !end.length });
      return out;
    }

    var form = Array.isArray(parsed.videos) && parsed.videos.length ? "videos" : opts.mode === "outline" || opts.mode === "script" ? opts.mode : parsed.form === "outline" || parsed.form === "script" ? parsed.form : null;
    function wholeAgain(lines) {
      var out = [];
      lines.forEach(function (l) {
        var p = out[out.length - 1], a = p && num.byId[p.ids[p.ids.length - 1]], b = num.byId[l.ids[0]];
        if (p && a.block === b.block && b.k === a.k + 1 && (!b.run || b.soft) && !b.cut && p.cue === l.cue) out[out.length - 1] = Object.assign({}, p, { text: num.raw.slice(num.byId[p.ids[0]].s, num.byId[l.ids[l.ids.length - 1]].e).trim(), ids: p.ids.concat(l.ids), todo: l.todo });
        else out.push(l);
      });
      return out;
    }

    var title = null, titleIds = null, tu = unitsOf(parsed.title, num);
    var sections = [], videos = null, all;
    if (Array.isArray(parsed.videos) && parsed.videos.length) {
      videos = parsed.videos.filter(function (v) { return v && typeof v === "object"; }).map(function (v, i) {
        var lab = labelOf(v.label), secs = sectionsOf(v);
        var own = lab.units && lab.units.every(function (u) { return !used[u.id]; });
        if (own) lab.units.forEach(claim); // his heading, when it isn't also the spoken hook
        return { label: lab.text || "Video " + (i + 1), his: !!lab.units, headIds: lab.units ? lab.units.map(function (u) { return u.id; }) : null, sections: secs };
      });
      all = [].concat.apply([], videos.map(function (v) { return v.sections; }));
    } else {
      sections = sectionsOf(parsed);
      all = sections;
    }
    if (form === "outline") all.forEach(function (s) { s.lines = wholeAgain(s.lines); });
    var leftOut = [];
    if (tu && tu.length && !tu.some(function (u) { return used[u.id]; })) {
      tu = tu.filter(function (u) { return u.block === tu[0].block; });
      tu.forEach(claim);
      title = num.raw.slice(tu[0].s, tu[tu.length - 1].e).trim();
      titleIds = tu.map(function (u) { return u.id; });
      leftOut.push({ text: title, auto: false, title: true });
    }
    function leave(list, extra) {
      checkLines(list).forEach(function (l) { leftOut.push(Object.assign(l, { auto: false }, extra)); });
    }
    leave(parsed.spare_hooks, { spare: true });
    leave(parsed.left_out, {});
    // nothing gets lost: a sub-point Claude forgot goes back under its point; anything else is listed
    num.blocks.forEach(function (b, bi) {
      if (b.sep) return;
      var rest = b.units.filter(function (u) { return !used[u.id]; });
      if (!rest.length) return;
      if (rest.length === b.units.length && b.indent > 0) {
        for (var q = bi - 1; q >= 0 && !num.blocks[q].sep; q--) {
          var pb = num.blocks[q], lastId = pb.units[pb.units.length - 1].id, spot = null;
          all.forEach(function (s) { s.lines.forEach(function (l, li) { if (l.ids.indexOf(lastId) >= 0) spot = { s: s, li: li }; }); });
          if (spot) { rest.forEach(claim); [].splice.apply(spot.s.lines, [spot.li + 1, 0].concat(linesFrom(rest))); return; }
          if (pb.indent < b.indent) break;
        }
      }
      rest.forEach(claim);
      linesFrom(rest).forEach(function (l) { leftOut.push(Object.assign(l, { auto: true })); });
    });
    missingFrom(num.src, ts, covered, quiet).forEach(function (t) { leftOut.push({ text: t, auto: true }); });
    var placed = all.some(function (sec) { return sec.lines.length || sec.his; }) || !!(videos && videos.some(function (v) { return v.his; }));
    return { form: form, kind: typeof parsed.kind === "string" ? parsed.kind : "",
      title: title, titleIds: titleIds, sections: placed ? sections : [], videos: placed ? videos : null, leftOut: leftOut, quietCuts: quiet.filter(function (q, i) { return quiet.indexOf(q) === i; }), skipped: num.skipped };
  }

  function parseJson(text) {
    if (typeof text !== "string") return null;
    var s = text.replace(/```[a-zA-Z]*/g, "").replace(/```/g, "");
    var a = s.indexOf("{");
    var b = s.lastIndexOf("}");
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) {}
    // answered twice, or talked around it: the last whole answer counts
    for (var i = s.lastIndexOf("\n{"); i >= 0; i = i > 0 ? s.lastIndexOf("\n{", i - 1) : -1) {
      try { var o = JSON.parse(s.slice(i, b + 1)); if (o && (o.sections || o.videos || o.hooks)) return o; } catch (e2) {}
    }
    return null;
  }


  /* ---------- his note as numbered lines (pure) ----------
     Claude answers with line numbers and the app puts his exact text back, so his words can't change on the way.
     A line he typed keeps one number. A long paragraph gets a letter per sentence (7a, 7b), and a dictated
     run-on with no full stops is cut where a new clause starts, so its pieces can still be placed. */

  var LONG_LINE = 40;      // words: a longer line is numbered sentence by sentence
  var RUNON = 45;          // words: a longer sentence is a dictated run-on, numbered clause by clause
  // Dictation often drops the full stop but keeps the capital: "bring your spikes Then we stretch".
  var LOST_STOP = /[a-z0-9%”"’)](\s+)(?=([A-Z][\p{L}'’]*))/gu;
  var OPENERS = Object.create(null);
  ("the this that these those if when while you you're you've you'll your we we're we've our they they're it it's its he she in on at so but and or for here here's there there's " +
    "first second third fourth fifth next last lastly finally then number option step rule reason tip what what's why how who which most many my a an one now because by as to after before once " +
    "don't do take think try let's overall remember another also instead rather however although maybe just not only every some all no yes").split(" ").forEach(function (w) { OPENERS[w] = true; });
  // Where a new clause can start in a run-on: a joining word and the start of a clause, a filler, or a fresh start.
  // "and the last rep" is one thing with what stands before it; "and the reason is" is a new clause.
  var CLAUSE = "(?:then|also|so|yeah|oh|um|uh|that's|that|if|when|while|because|i|i'm|i've|i'd|i'll|you|you're|you've|you'll|we|we're|we've|we'll|they|they're|they've|he|he's|she|she's|it|it's|its|there|there's|what|what's|how|why|who|most|nobody|everybody|everyone|somebody|a\\s+lot|now|even|just|not|don't|do|say|take|make|get|keep|people|runners|athletes|kids|basically|honestly|actually|usually|sometimes|obviously|eventually|probably|for\\s+example)";
  var THING = "(?:the|this|these|those|my|your|our|their|his|her|some)";
  var NEW_CLAUSE = new RegExp("\\s+(?=(?:(?:and|but|so|because|then|or|also|plus|which|until|whereas|although)\\s+" + CLAUSE + "\\b|(?:but|so|because|then|which|until|whereas|although)\\s+" + THING +
    "\\b|and\\s+(?:the|my|your|this)\\s+(?:other\\s+)?(?:reason|problem|thing|point|idea|goal|key|trick|way|next|first|second|third|is)\\b|(?:um|uh|oh|okay)\\b|also\\b|(?:film|shoot|show)\\s+(?:it|this|that|each|them|me|the|a)\\b|one\\s+(?:more|last|other)\\s+thing\\b" +
    "|(?:i\\s+(?:don't|think|guess|mean|would|always|just|told|had|was)|it\\s+(?:feels|was|just|doesn't)|you\\s+(?:don't|just|have|gotta|need|can|can't)|they\\s+(?:just|don't|think|had|were)|we\\s+(?:just|don't|had|were)|those\\s+are|these\\s+are|that's|what\\s+i|everybody|nobody|not\\s+(?:all|always|every))\\b))", "i");
  // "you also need", "go film it", "in front of everybody": the word belongs to what stands before it
  var HELD = /(?:^|\s)(?:i|you|we|they|he|she|it|who|that|is|are|was|were|am|be|been|can|could|should|would|will|may|might|must|do|does|did|to|and|but|so|or|then|not|just|go|let's|\S+'(?:m|re|s|ve|ll|d|t))$/i;
  var HELD_FILM = /(?:^|\s)(?:i|you|we|they|can|could|should|would|will|may|might|must|do|don't|to|and|but|so|or|then|not|just|go|let's|i'll|we'll|you'll|i'd|we'd)$/i;
  var HELD_BY = /(?:^|\s)(?:of|for|to|with|from|in|on|at|by|about|than|like|as|is|was|are|were|the|a|an|tell|tells|told|show|give|let|make|makes|know|think|thinks|say|says|said|mean|means|hope|guess|feel|if|when|while|that|because|what|how|why|and|but|so|or|then)$/i;
  // after "the ones you care about", "those are your third lap" is a new clause; "about everybody" is not
  var AFTER_PREP = /(?:^|\s)(?:of|for|with|from|in|on|at|by|about)$/i, OWN_VERB = /^(?:i\s+(?!think|guess|mean)|they\s|we\s|(?:those|these)\s+are\b|that's\b)/i;
  // "but most and if you just": one word between two joiners is no line of its own
  var SCRAP = /^(?:(?:and|but|or)\s+(?:most|some|many|all|half|none|everybody|everyone|nobody)|or\s+so)\s+(?:and|but|or)\b/i;
  // "who trained and who just showed up": two halves of one question
  var PAIRED = /^(?:and|or)\s+(who|what|how|why|where)\b/i;
  var FRESH = /^(?:and\s+then|and\s+also|also|oh|okay|one\s+(?:more|last|other)\s+thing)\b/i;
  var DEPENDS = /^(?:(?:and|but|so|because|then|or)\s+)?(?:if|when|while|once|since|before|after|until)\b/i;
  // "I want to make a video about" in front of the idea: a note to himself, so it gets its own number
  var VIDEO_TALK = /^(?:[a-z']+[\s,]+){0,7}?(?:make|do|film|shoot|record)\s+(?:a|an|this|one|another)\s+(?:\S+\s+)?(?:video|reel|short|post|yap)\s+(?:about|on)\s+/i;

  function countWords(s) { return tokenize(s).length; }

  // Lines an earlier Organize wrote into the note ("bridge: still to write", "[End: still to write]"). They aren't his
  // words: Claude never sees them, and the check never counts them. A heading like "## Hook" is the app's only in a note
  // the app saved, or straight above such a reminder; typed by him, "## Intro" is his heading like any other.
  var OWN_MARK = /^\s*(?:(?:[-*•]\s+)?\[[^\]]*(?:still to write|goes here too)\]|\[?bridge: still to write\]?)\s*$/i;
  var OWN_HEAD = /^\s*#{1,3}\s+(?:hook|intro|middle|end|cta|also cover)\s*$/i;
  // lines of a note (split on line breaks) -> which of them the app wrote. own: the app saved this note; "wrote:Hook|End"
  // names the headings it wrote, so every other one is his (true: a note saved before it kept that list).
  function ownLines(lines, own) {
    var wrote = typeof own === "string" ? own.slice(6).toLowerCase().split("|") : null;
    return lines.map(function (l, i) {
      if (OWN_MARK.test(l)) return true;
      if (!OWN_HEAD.test(l)) return false;
      if (wrote ? wrote.indexOf(l.replace(/^[\s#]+/, "").trim().toLowerCase()) >= 0 : own) return true;
      for (i++; i < lines.length && !lines[i].trim(); i++) {}
      return OWN_MARK.test(lines[i] || "");
    });
  }
  // a camera note the app saved earlier: "[cue: van door opens]"
  var SAVED_CUE = /^(\[cue:\s*)(.*?)\s*\]$/i;
  // his own bridge, typed over the app's reminder: "Bridge: and in order to do that"
  var HIS_BRIDGE = /^(\[?\s*bridge\s*:\s*)(.*?)\s*\]?$/i;
  // "CTA: [still to write]": the name is his, the rest is a reminder
  var STILL_BLANK = /(?:\s*:)?\s*\[\s*still to write\s*\]\s*$/i;
  // ✅ after a script means "filmed": a status, not something to say
  var TICKS = /[\s\u2705\u2611\u2714\ufe0f]+$/;

  // Start places of his sentences in a line. "7.5 miles", "a.m." and "vs. New" stay whole.
  function sentenceStarts(t) {
    var out = [0], re = /[.?!]+["'”’)\]]*\s+/g, m;
    while ((m = re.exec(t))) {
      var before = t.slice(0, m.index), next = t.slice(m.index + m[0].length);
      if (/(?:^|\s)(?:vs|ex|e\.g|i\.e|etc|dr|mr|mrs|ms|st|approx|a\.m|p\.m|min|mi|sec|hr|no)$/i.test(before) && /\./.test(m[0])) continue;
      if (!next) continue;
      out.push(m.index + m[0].length);
    }
    LOST_STOP.lastIndex = 0;
    while ((m = LOST_STOP.exec(t))) {
      var w = m[2].toLowerCase().replace(/’/g, "'"), at = m.index + m[0].length;
      if (OPENERS[w] || /.ing$/.test(w) || new RegExp("(?:^|[^\\p{L}])" + m[2].charAt(0).toLowerCase() + m[2].slice(1) + "(?![\\p{L}])", "u").test(t)) { if (out.indexOf(at) < 0) out.push(at); }
    }
    return out.sort(function (a, b) { return a - b; });
  }
  // Start places of the clauses in a run-on, never leaving a very short piece.
  function clauseStarts(t) {
    var out = [0], at = 0, rest = t, waited = -1;
    while (rest) {
      var m = NEW_CLAUSE.exec(rest);
      if (!m) break;
      var cut = at + m.index + m[0].length, last = out[out.length - 1], piece = t.slice(last, cut), next = t.slice(cut), long = countWords(piece);
      var before = t.slice(0, at + m.index).replace(/’/g, "'"), bare = !/^(?:and|but|so|because|then|or|also|plus|which|until|whereas|although|um|uh|oh|okay|one)\b/i.test(next);
      var held = /^also\b/i.test(next) ? HELD : /^(?:film|shoot|show)\b/i.test(next) ? HELD_FILM : bare ? HELD_BY : null;
      if (held === HELD_BY && AFTER_PREP.test(before) && OWN_VERB.test(next.replace(/’/g, "'"))) held = null;
      var pair = PAIRED.exec(next);
      var ok = countWords(next) >= 3 && !(held && held.test(before)) && !SCRAP.test(next) && !(pair && new RegExp("\\b" + pair[1] + "\\b", "i").test(piece));
      // "if you still feel good | you can push it": the first half can't stand alone, so its other half stays with it
      if (ok && DEPENDS.test(piece) && waited !== last && (bare || (/^(?:and|or)\b/i.test(next) && !FRESH.test(next) && long < 7))) { waited = last; ok = false; }
      if (ok && long >= 4) out.push(cut);
      else if (ok && out.length > 1 && FRESH.test(next)) out[out.length - 1] = cut;   // the better place to cut, a few words on
      at = cut; rest = next;
      // step past the joiner itself so the next search moves on
      var w = /^\S+\s*/.exec(rest); if (!w) break; at += w[0].length; rest = rest.slice(w[0].length);
    }
    return out;
  }
  function letters(k) { var s = ""; k++; while (k > 0) { k--; s = String.fromCharCode(97 + (k % 26)) + s; k = Math.floor(k / 26); } return s; }

  // text (his note, marks and all) -> {blocks, units, byId, src}. src is the text with list marks, separator lines and the
  // app's own marks blanked out, same length, so every place in it still matches.
  // opts.own: the app saved this note (true, or one answer per note when there are several). opts.cuts: places in the text
  // where he cut a line in two himself.
  function numberNote(text, opts) {
    var raw = String(text == null ? "" : text), off = 0, n = 0, note = 0;
    var blocks = [], unitsOut = [], byId = Object.create(null), src = [], gap = false, skipped = [];
    var parseLine = BC && BC.lines && BC.lines.parseLine, own = opts && opts.own, cuts = (opts && opts.cuts) || [];
    var rows = raw.split("\n"), first = 0, mine = [];
    rows.concat("--- next note ---").forEach(function (line, i) {
      if (!MARKER_RE.test(line)) return;
      mine = mine.concat(ownLines(rows.slice(first, i), Array.isArray(own) ? own[note] : own), false); first = i + 1; note++;
    });
    note = 0;
    function hush(s) { return s.replace(/[^\r]/g, " "); }
    rows.forEach(function (line, row) {
      var start = off; off += line.length + 1;
      if (mine[row]) { src.push(hush(line)); gap = true; skipped.push(line.trim()); return; }
      if (MARKER_RE.test(line)) { src.push(hush(line)); note++; gap = false; blocks.push({ sep: true }); return; }
      var l = parseLine ? parseLine(line) : { s: "body", i: 0, t: line };
      var skip = line.replace(/\r$/, "").length - l.t.length; if (skip < 0) skip = 0;
      var head = l.s === "title" || l.s === "heading" || l.s === "subheading";
      if (!tokenize(l.t).length) { src.push(line); gap = true; return; }
      n++;
      var lead = /^\s*/.exec(l.t)[0].length;
      var body = l.t.slice(lead).replace(TICKS, ""), base = start + skip + lead;
      var saved = SAVED_CUE.exec(body), bridge = !head && !saved && HIS_BRIDGE.exec(body), mark = saved || bridge;
      if (mark && tokenize(mark[2]).length) { base += mark[1].length; body = mark[2]; } else saved = bridge = null;
      if (/still to write/i.test(body) && tokenize(body.replace(STILL_BLANK, "")).length) body = body.replace(STILL_BLANK, "");
      var a0 = base - start, z0 = a0 + body.length;
      src.push(head ? line.slice(0, z0) + hush(line.slice(z0)) : hush(line.slice(0, a0)) + line.slice(a0, z0) + hush(line.slice(z0)));
      var starts = [0], total = countWords(body);
      if (!head && !saved && total > LONG_LINE) starts = sentenceStarts(body);
      if (!head && !saved) {
        var finer = [];
        starts.forEach(function (a, k) {
          var piece = body.slice(a, k + 1 < starts.length ? starts[k + 1] : body.length);
          if (countWords(piece) <= RUNON) { finer.push({ a: a, run: false }); return; }
          var soft = /[,;:.?!\u2013\u2014]\s/.test(piece);   // a long sentence he wrote, not one he dictated without a stop
          clauseStarts(piece).forEach(function (c, q) { finer.push({ a: a + c, run: q > 0, soft: soft }); });
        });
        starts = finer;
        var talk = VIDEO_TALK.exec(body);
        if (talk && countWords(body.slice(talk[0].length)) >= 4) {
          starts = [{ a: 0, run: false }, { a: talk[0].length, run: true }].concat(starts.filter(function (st) { return st.a > talk[0].length + 12; }));
        }
      } else starts = [{ a: 0, run: false }];
      if (!head) {
        cuts.forEach(function (c) {
          var a = c - base;
          if (a <= 0 || a >= body.length) return;
          var there = starts.filter(function (st) { return st.a === a; })[0];
          if (there) { there.run = there.cut = true; there.soft = false; } else starts.push({ a: a, run: true, cut: true });
        });
        starts.sort(function (x, y) { return x.a - y.a; });
      }
      var block = { n: n, style: l.s, indent: l.i || 0, num: l.s === "number" ? parseInt(/\d+/.exec(line)[0], 10) : 0, gap: gap && blocks.length > 0, note: note, cue: !!saved, bridge: !!bridge, units: [] };
      gap = false;
      starts.forEach(function (st, k) {
        var a = st.a, b = k + 1 < starts.length ? starts[k + 1].a : body.length;
        var t = body.slice(a, b).replace(/\s+$/, "");
        if (!tokenize(t).length) { if (block.units.length) { var pu = block.units[block.units.length - 1]; pu.e = base + a + t.length; pu.text = body.slice(pu.s - base, a + t.length); } return; }
        var u = { id: "", block: block, k: block.units.length, s: base + a, e: base + a + t.length, text: t, run: st.run, soft: !!st.soft, cut: !!st.cut, words: countWords(t) };
        block.units.push(u);
      });
      block.units.forEach(function (u, k) { u.id = String(n) + (block.units.length > 1 ? letters(k) : ""); byId[u.id] = u; unitsOut.push(u); });
      if (block.units.length > 1) byId[String(n)] = block; // "7" for all of 7a, 7b, 7c
      blocks.push(block);
    });
    return { raw: raw, src: src.join("\n"), blocks: blocks, units: unitsOut, byId: byId, skipped: skipped };
  }

  // what Claude reads: one numbered line per unit, his headings and bullets marked, his blank lines kept
  function numberedText(num) {
    var out = [];
    num.blocks.forEach(function (b) {
      if (b.sep) { out.push(SOURCE_MARKER); return; }
      if (b.gap) out.push("");
      var mark = b.style === "title" || b.style === "heading" ? "[heading] " : b.style === "subheading" ? "[sub-heading] "
        : b.style === "bullet" || b.style === "dash" ? new Array(b.indent + 1).join("  ") + "• " : b.style === "number" ? new Array(b.indent + 1).join("  ") + "(" + b.num + ") " : b.cue ? "[cue] " : b.bridge ? "[bridge] " : "";
      b.units.forEach(function (u, k) { out.push(u.id + " | " + (k ? "" : mark) + u.text); });
    });
    return out.join("\n");
  }

  var IDS_RE = /^\s*\[?\d{1,4}[a-z]{0,2}\]?(?:(?:\s*[,+&]\s*|\s*[-–]\s*|\s+|\s*to\s*)\[?\d{1,4}[a-z]{0,2}\]?)*\s*$/;
  // "7a 7b", "12-15", 9 -> the units, or null when it isn't line numbers
  function unitsOf(entry, num) {
    if (typeof entry === "number") entry = String(entry);
    if (typeof entry !== "string" || !IDS_RE.test(entry)) return null;
    var out = [], bad = false;
    entry.replace(/[\[\]]/g, "").replace(/\s*(?:[-–]|\bto\b)\s*/g, "-").split(/[\s,+&]+/).forEach(function (w) {
      if (!w) return;
      var ends = w.split("-"), got = ends.map(function (id) { return num.byId[id]; });
      if (got.some(function (g) { return !g; })) { bad = true; return; }
      var first = got[0].units ? got[0].units[0] : got[0], lastG = got[got.length - 1], last = lastG.units ? lastG.units[lastG.units.length - 1] : lastG;
      var a = num.units.indexOf(first), b = num.units.indexOf(last);
      for (var i = a; i <= b; i++) out.push(num.units[i]);
    });
    return out.length || !bad ? out : [];
  }
  function usesNumbers(parsed) {
    var yes = 0, no = 0;
    function see(list) { (Array.isArray(list) ? list : []).forEach(function (x) { if (typeof x === "number" || (typeof x === "string" && IDS_RE.test(x))) yes++; else if (typeof x === "string" && x.trim()) no++; }); }
    if (IDS_RE.test(String(parsed.title))) yes++;
    see(parsed.hook); see(parsed.end); see(parsed.left_out);
    (Array.isArray(parsed.sections) ? parsed.sections : []).forEach(function (s) { if (!s) return; see(s.lines); if (IDS_RE.test(String(s.label))) yes++; });   // headings with nothing under them count too
    return yes > no;
  }

  /* ---------- prompts (word for word from the contract) ---------- */

  var SOURCE_MARKER = "--- next note ---";

  // more: { last: Claude's last answer (text), ask: what he said to change, own and cuts: as in numberNote }
  function arrangePrompt(mode, text, multi, more) {
    var num = numberNote(text, more);
    var p =
      "A running coach writes his own notes, then speaks from them on camera. Put his note in the order he would say it. You decide what goes where; every word stays his. Each line of his note has a number. You answer with numbers, and the app puts his exact words back.\n\n" +
      "1. READ THE WHOLE NOTE and decide what it is (\"kind\"):\n" +
      "- \"script\": full sentences he would say out loud. The talk is already written, but lines may sit out of place. Find the order it was written to be said in. If it already reads right, leave it as it is; if one or two lines sit wrong, move only those.\n" +
      "- \"outline\": his own headings or topic names with short points under them. The structure is his and it is the video. Keep every heading, in his order and his words, as the labels. Keep each point under the heading he put it under, sub-points under their point. Only file loose lines where they belong.\n" +
      "- \"thoughts\": loose ideas, half sentences, talking to himself. Group what belongs together and find the order that builds.\n\n" +
      "2. FIND THE LINES THAT TOUCH (\"pairs\"). For each line ask: what has to be heard right before this for it to make sense? These touch:\n" +
      "- a short label or numbered point (\"number two\", \"next up\", \"option A\", a topic name) and the lines that explain it. That block moves as one, and it runs until the next label;\n" +
      "- a line that starts with This, These, They, It, That or Because, and the line that names what it points at. Find that thing first;\n" +
      "- a question and its answer; a promise (\"here's why\", \"remember this\", \"let's say\") and what it promises;\n" +
      "- a claim and its reason, its example, its number or its limit (\"not always\", \"small study\"); a quote and who said it;\n" +
      "- two sides of one comparison, in the order he wrote them. When both sides carry the same sub-topics, keep both full sets.\n" +
      "\"But\", \"so\" and \"and\" at the start of a line don't prove a pair: read what it answers. Lines he typed one after the other usually do belong together; trust that unless the sense breaks.\n\n" +
      "3. CHAIN THEM INTO ONE TALK (\"order\"), the way he builds one:\n" +
      "- Opening line, then straight under it any line that says what is coming (\"here's three ways\", \"let me explain with two examples\").\n" +
      "- A list: every item in its number order (a countdown runs high to low), each item followed by its own explanation.\n" +
      "- One argument: the claim, the problem or wrong belief, why, the example, the fix, the closing thought. The fix never comes before the problem it answers.\n" +
      "- A workout: the session, how hard, the recovery, what it does for you, then his own story with it.\n" +
      "- Anything with weeks, seasons, race phases or layers: that order.\n" +
      "- An afterthought (\"oh and also\") goes after the point it belongs to, never between a problem and its reason.\n" +
      (num.blocks.some(function (b) { return b.bridge; }) ? "- A line marked [bridge] is his way into what comes next: put it first in the section it leads into.\n" : "") +
      "Then say your order back in your head. If \"this\" points at nothing, or a line answers something nobody has raised yet, fix it.\n\n" +
      "4. CUT THAT ORDER into hook, sections and end, without reordering it again.\n" +
      "HOOK: the line that names the topic to somebody who has heard nothing yet: a flat claim, a question, \"if you...\", what most runners do or believe, \"here's three...\", \"try this workout\", a quote he is about to answer. Never a story, an example, a line that starts with a joining or pointing word, or a call to follow. One line; take a second only when it says what is coming or the first can't stand without it. A finished intro paragraph (\"in this video...\", \"let's get to it\") is the hook, whole, in his order, together with the story or question that sparked it when he put that at the top. In a \"script\" there is always a hook, and a heading that is a full sentence to the viewer is usually it. Otherwise leave it empty unless one of his lines truly is something he would open with: a video title, a topic name and a goal for the video are not.\n" +
      "END: the last thing he says. To test a line ask: is it about the whole talk, or only about the line above it?\n" +
      "- If a line wraps up the whole talk (\"overall\", \"remember\", \"so next time\", what to do now, the point said once more, an invitation to comment, share or watch), that is the end.\n" +
      "- If it is a list and nothing wraps it up, he simply stops on the last item: the end is that last item with its explanation. Don't pull a line out of an earlier item to make an ending.\n" +
      "- Never end on an example, or on a line full of paces, unless it is that last item.\n" +
      "- One line, or two when the last can't stand without the one before it.\n" +
      "In a \"script\" there is always an end. In an \"outline\" or \"thoughts\", leave it empty unless one of his lines truly lands the whole talk, and never pull a line out of one of his own parts to fill it. His own outro or closing part stays a section. An empty hook or end is a good answer there: it shows him what he still has to write.\n" +
      "SECTIONS: each is one idea or one item. Lines that touch stay in the same section. \"label\": if one of his own lines is the name of that part, give its number (and don't repeat it in \"lines\"); a full sentence he would say is a line, not a label. Otherwise write 2 to 5 plain words he would use, never Hook, Intro, Story, Conclusion or Step 1. A [heading] with nothing under it still gets its section, with \"lines\": []. Any other topic with nothing under it is a point: put it in \"lines\". \"shape\": \"list\", \"steps\", \"story\" or \"point\". \"link\": how it follows the section before: \"challenges\" (a \"but\"), \"supports\" (a \"because\") or \"next\".\n" +
      "STORIES: only when he tells what happened to someone, moment by moment. Keep the order it happened. Shape \"story\", one section for each part he told, with \"part\": \"before\", \"wall\", \"turn\" or \"after\". An example in a line or two stays with its point.\n" +
      "LEFT OUT: only notes to himself: a goal or plan for the video, a doubt about it (\"not sure if this is one video\"), something to do or look up, empty form labels, text an assistant wrote for him (a summary of the idea, \"your take?\"). Everything he could say has a place. A stray topic of one or two words is a point he still wants to make, not a note to himself. A line he repeats on purpose stays in every place he put it. When in doubt, keep it in.\n\n" +
      "ONLY WHEN THE NOTE HAS THEM:\n" +
      "- \"title\": the number of the line that only names the note or the video. It is not said out loud, so it goes nowhere else.\n" +
      "- \"cues\": the numbers of lines he won't say out loud but needs in that spot: what to film, show or play (a shot, a clip, a song, words on screen, a pause, a length), or what he still means to add there (\"maybe end with something about sleep\"). Keep them in their place among the lines as well; the app marks them so he doesn't read them out.\n" +
      "- \"unfinished\": the numbers of lines that break off (a number with nothing after it, half a sentence, an analogy he only named). A short topic under a heading is not unfinished. Keep them in their place as well; the app marks what is still to write.\n" +
      "- \"spare_hooks\": when he wrote several openings to pick from, the best one is the hook and the others go here and nowhere else.\n\n";
    var one = "\"hook\":[\"3\"],\"sections\":[{\"label\":\"...\",\"shape\":\"story|list|steps|point\",\"part\":\"before|wall|turn|after (stories only)\",\"link\":\"challenges|supports|next\",\"lines\":[\"1\",\"5\"]}],\"end\":[\"2\"]";
    var rest = ",\"left_out\":[\"8\"],\"title\":\"\",\"cues\":[],\"unfinished\":[],\"spare_hooks\":[]}";
    var head = "\"kind\":\"script|outline|thoughts\",\"pairs\":[\"3 1\",\"5 6 7\"],\"order\":\"3 1 5 6 7 2\",";
    var shape = "{" + head + one + rest;
    var many = "{" + head + "\"videos\":[{\"label\":\"...\"," + one + "}]" + rest;
    var SCRIPT = "one short video, said straight to camera, at most five sections. If the note is one idea, use every line.";
    var VIDEOS = "separate videos. One entry in \"videos\" for each video he could film, in his order, with its own hook, sections and end. \"label\" is his own heading or idea line by number, or 2 to 5 plain words. A finished script keeps its order. On a list of ideas every top line is its own video, even one or two words or a single shot. An idea he only named has nothing in it yet: \"hook\", \"sections\" and \"end\" empty. A note to himself about one video goes in \"cues\", inside that video. Never mix lines from two videos.";
    if (mode === "outline") {
      p += "THIS TIME: an outline he can glance at while he talks. Keep every idea in the note.\n\n";
    } else if (mode === "videos") {
      p += "THIS TIME: " + VIDEOS + " If the note is one long subject, make one video for each point a runner could use by itself.\n\n";
    } else if (mode === "auto") {
      p += "THIS TIME, pick the form that fits this note (\"form\"):\n" +
        "- \"script\": " + SCRIPT + "\n" +
        "- \"outline\": a longer video he talks through. Pick this when he has his own headings or parts, a finished intro over rough points, a plan by weeks or layers, or one subject with more than about 300 words. Keep every idea in the note.\n" +
        "- \"videos\": " + VIDEOS + " Pick this only when the note plainly holds separate videos: a list of video ideas, or two or more scripts that each open by themselves. Two points in one talk are not two videos.\n\n";
    } else {
      p += "THIS TIME: " + SCRIPT + " Only if it clearly holds separate videos, build the strongest one and put the others in \"left_out\".\n\n";
    }
    p += "NUMBERS: \"12\" is a whole line. A long line is split into 7a, 7b, 7c. In \"lines\", each string is one line on his screen: \"4\", or \"7a 7b\" for pieces that read as one. When he dictated without full stops the pieces are small: join them so every line is something he can say in one breath, and leave a line break where he would pause. A piece that makes no sense alone joins the one before it. \"9-14\" means each of those lines, in that order. Use every number exactly once.\n\n" +
      "Answer with JSON only, no code fence, in this order:\n" +
      (mode === "videos" ? many : mode === "auto" ? "{\"form\":\"script|outline\"," + shape.slice(1) + "\nor, for separate videos:\n{\"form\":\"videos\"," + many.slice(1) : shape) + "\n\n";
    if (multi) p += "\"" + SOURCE_MARKER + "\" only separates different notes. If two notes hold the same script, use the fuller one and put the other in \"left_out\".\n\n";
    p += "HIS NOTE:\n<<<\n" + numberedText(num) + "\n>>>";
    if (more && more.ask) {
      p += "\n\nYou already answered this:\n" + String(more.last || "").trim() + "\n\nHe looked at it and says:\n\"" + String(more.ask).trim() + "\"\n\nDo what he asks, even where it goes against the rules above. Change only what that needs and keep the rest as it was. Numbers only, never new words of your own for him to say. You can move, group, leave out and rename; you can't write, reword or shorten a line. If any part of what he asks needs that, put \"new_words\":true first in the JSON, still do the rest, and leave the lines he wanted reworded exactly where they are; if there is no rest, answer only {\"new_words\":true}. Otherwise answer with the whole JSON again.";
    }
    return p;
  }

  function hooksPrompt(text) {
    return (
      "A running coach wrote the notes below. Draft three opening lines (hooks) he could say to camera in the first two seconds of a short video on this idea. One sentence each, 15 words or fewer, plain spoken words a coach would actually say. Use his own words and numbers where you can; add no fact, number or story he didn't write. Keep his hedges (\"might\", \"not always\", \"for most runners\"): never turn a hedged idea into a flat claim. No clickbait, no \"the secret\", no \"you must\", no credentials, no hype.\n" +
      "Hook 1 comes from his main idea. Hook 2 comes from his most specific detail. Hook 3 is the question his main idea answers, asked the way he'd ask a runner. Never hand back one of his lines as it stands: he has that one already.\n" +
      "Answer with JSON only: {\"hooks\":[\"...\",\"...\",\"...\"]}\n\n" +
      "HIS NOTES:\n<<<\n" + text + "\n>>>"
    );
  }

  /* ---------- what is on his screen: the result as a thing he can change, and as text to save ---------- */

  var WORDS_PER_MINUTE = 134;   // measured on his own reels; the same number framework.js uses
  var LONG_REEL = 245;
  var HIS_CLOSE = /\b(?:outro|closing|conclusion|cta|call to action|wrap|ending|end)\b/i, HIS_OPEN = /^\W*(?:intro|introduction|hook|opening|open)\b/i;
  var BRIDGE_MARK = "bridge: still to write", POINT_MARK = "[this point: still to write]";

  function lineFor(it) {
    return { text: it.text, kind: it.kind === "trimmed" ? "trimmed" : "yours", cut: it.cut || "", ids: it.ids || [], style: it.style || "body", indent: it.indent || 0,
      num: it.num || 0, gap: !!it.gap, cue: !!it.cue, todo: !!it.todo, bridge: !!it.bridge, draft: !!it.draft };
  }
  function blankSections() {
    return [{ part: "hook", label: "Hook", lines: [] }, { part: "middle", label: "Middle", lines: [] }, { part: "end", label: "End", lines: [] }];
  }
  function sectionsFor(list) {
    var out = (list || []).map(function (s) {
      return { part: s.part, label: s.label || "", his: !!s.his, headIds: s.headIds || null, headStyle: s.headStyle || null, parent: !!s.parent, shape: s.shape || null,
        storyPart: s.storyPart || null, link: s.link || null,
        // a line Claude reworded never shows as his: it goes, and his own line is in Left out
        lines: s.lines.filter(function (l) { return l.kind !== "changed"; }).map(lineFor) };
    });
    return out.length ? out : blankSections();
  }
  // res: what buildResult gave back. The view is plain data, so a copy of it is an undo step.
  function viewOf(res, form) {
    form = form || res.form || "script";
    var v = { form: form, kind: res.kind || "", title: res.title || null, titleIds: res.titleIds || null, sections: res.videos ? [] : sectionsFor(res.sections),
      videos: res.videos ? res.videos.map(function (x) { return { label: x.label, his: !!x.his, headIds: x.headIds || null, sections: sectionsFor(x.sections), note: null }; }) : null,
      left: res.leftOut.filter(function (x) { return !x.title; }).map(function (x) { var l = lineFor(x); l.auto = !!x.auto; l.spare = !!x.spare; return l; }), dropped: (res.quietCuts || []).slice() };
    v.empty = !groupsOf(v).some(function (g) { return g.some(function (s) { return s.lines.length || s.his; }); }) && !(v.videos && v.videos.some(function (x) { return x.his; }));
    if (v.empty) { v.videos = null; v.sections = blankSections(); if (v.form === "videos") v.form = "script"; }
    return v;
  }
  function groupsOf(v) { return v.videos ? v.videos.map(function (x) { return x.sections; }) : [v.sections]; }

  // A hook or an end nobody wrote yet shows as a blank, except where a section of his own already does that job.
  function isBlank(secs, i) {
    var s = secs[i], mids = secs.filter(function (x) { return x.part === "middle"; });
    if (s.lines.length || s.parent) return false;
    if (s.part === "hook") return !(mids[0] && mids[0].his && HIS_OPEN.test(mids[0].label));
    if (s.part === "end") { var last = mids[mids.length - 1]; return !(last && last.his && HIS_CLOSE.test(last.label)); }
    return true;
  }
  function shown(secs, i) { return !!(secs[i].lines.length || secs[i].parent || isBlank(secs, i)); }

  // a line's place in his note, as one number: "7c" -> 7003
  function placeNo(id) { var m = /^(\d+)([a-z]*)$/.exec(String(id || "")), k = 0; if (!m) return 0; for (var i = 0; i < m[2].length; i++) k = k * 26 + m[2].charCodeAt(i) - 96; return Number(m[1]) * 1000 + k; }
  // Two lines he wrote one after the other. A camera note, a line he left out, or one that went to the hook or the end
  // may have stood between them; another line he says may not.
  function together(a, b, mids) {
    var x = placeNo(a.ids[a.ids.length - 1]), y = placeNo(b.ids[0]);
    return !!x && y > x && !mids.some(function (l) { var p = placeNo(l.ids[0]); return p > x && p < y; });
  }
  function spoken(s) { return s.lines.filter(function (l) { return !l.cue; }); }
  // One entry per section, like seamsOf. In an outline every section ends with its bridge reminder, right before the next
  // heading, his own headings included (Paul, 2026-12-09: "I would like the bridge to appear here"), unless he wrote the
  // bridge himself. A script is read straight through, so there it is asked for only at a join Claude made: not in front
  // of his own heading, and not between two lines he wrote one after the other.
  function seamsIn(secs, outline) {
    var say = secs.map(function (s) { return { part: s.part, storyPart: s.storyPart, link: s.link, lines: spoken(s) }; });
    var mids = [].concat.apply([], secs.map(function (s) { return s.part === "middle" ? spoken(s) : []; }));
    return seamsOf(say).map(function (seam, i) {
      if (!seam || !seam.bare || (!outline && secs[i].his)) return null;
      var a = say[i - 1].lines[say[i - 1].lines.length - 1], b = say[i].lines[0];
      return a.bridge || b.bridge || (!outline && together(a, b, mids)) ? null : seam;
    });
  }
  function saidWords(secs) {
    return secs.reduce(function (n, s) { return s.lines.reduce(function (m, l) { return m + (l.cue ? 0 : countWords(l.text)); }, n); }, 0);
  }
  function timeOf(words) {
    var s = Math.round(words / WORDS_PER_MINUTE * 60 / 5) * 5;
    return s < 60 ? Math.max(5, s) + " sec" : Math.floor(s / 60) + " min" + (s % 60 ? " " + (s % 60) + " sec" : "");
  }

  function cueText(t) { return "[cue: " + t.replace(/^\[\s*/, "").replace(/\s*\]$/, "") + "]"; }
  // The saved note. An outline keeps his headings, bullets and numbers; a script is lines to say, with only his own headings.
  function toText(v, video) {
    var secs = video ? video.sections : v.sections, outline = v.form === "outline", out = [], title = video ? (video.his ? video.label : null) : v.title;
    var body = function (t) { return { s: "body", i: 0, t: t }; };
    if (!title && video && !secs.some(function (s) { return s.part === "hook" && s.lines.length; })) title = video.label;
    if (title) out.push({ s: "title", i: 0, t: title });
    var twoLevels = secs.some(function (s) { return s.his && s.headStyle && s.headStyle !== "subheading"; });
    var keep = secs.map(function (s, i) { return shown(secs, i) || s.his; }), seams = seamsIn(secs, v.form === "outline");
    var ideaOnly = video && !secs.some(function (s) { return spoken(s).length; });   // a video he only named: no empty parts under it
    secs.forEach(function (s, i) {
      if (!keep[i] || (ideaOnly && !s.lines.length && !s.his)) return;
      if (out.length) out.push(body(""));
      if ((outline && !s.unnamed) || s.his) out.push({ s: s.headStyle === "subheading" && twoLevels ? "subheading" : "heading", i: 0, t: s.label || "Middle" });
      if (!s.lines.length && !s.parent) out.push(body(s.his ? "[still to write]" : "[" + (s.storyPart ? "story, " + STORY_PARTS[s.storyPart] : (s.label || "Middle")) + ": still to write]"));
      s.lines.forEach(function (l, k) {
        var list = l.style === "bullet" || l.style === "dash" || l.style === "number";
        if (outline && l.gap && k && !list) out.push(body(""));
        if (l.cue) out.push(body(cueText(l.text)));
        else if (outline && list) out.push({ s: l.style, i: l.indent, t: l.text, n: l.num || undefined });
        else if (outline && (l.style === "subheading" || l.style === "heading")) out.push({ s: "subheading", i: 0, t: l.text });
        else out.push(body(l.text));
        if (l.todo) out.push(body(POINT_MARK));
      });
      if (seams[i + 1]) { out.push(body("")); out.push(body(BRIDGE_MARK)); }
    });
    return BC && BC.lines && BC.lines.serialize ? BC.lines.serialize(out) : out.map(function (l) { return (l.s === "title" ? "# " : l.s === "heading" ? "## " : l.s === "subheading" ? "### " : "") + l.t; }).join("\n");
  }

  // What is on the screen now, written the way Claude answers, so a change he asks for starts from his own fixes.
  function answerOf(v) {
    var ids = function (lines) { return lines.filter(function (l) { return l.ids.length; }).map(function (l) { return l.ids.join(" "); }); };
    var part = function (secs) {
      var o = { hook: [], sections: [], end: [] };
      secs.forEach(function (s) {
        if (s.part !== "middle") { o[s.part] = o[s.part].concat(ids(s.lines)); return; }
        if (!s.lines.length && !s.his) return;
        var sec = { label: s.his && s.headIds ? s.headIds.join(" ") : s.label, shape: s.shape || "point" };
        if (s.storyPart) sec.part = s.storyPart;
        if (s.link) sec.link = s.link;
        sec.lines = ids(s.lines);
        o.sections.push(sec);
      });
      return o;
    };
    var all = [].concat.apply([], groupsOf(v)), a = { kind: v.kind };
    if (v.videos) a.videos = v.videos.map(function (x) { return Object.assign({ label: x.his && x.headIds ? x.headIds.join(" ") : x.label }, part(x.sections)); });
    else Object.assign(a, part(v.sections));
    var flagged = function (k) { return [].concat.apply([], all.map(function (s) { return ids(s.lines.filter(function (l) { return l[k]; })); })); };
    a.left_out = ids(v.left.filter(function (l) { return !l.spare; }));
    a.title = v.titleIds ? v.titleIds.join(" ") : "";
    a.cues = flagged("cue"); a.unfinished = flagged("todo"); a.spare_hooks = ids(v.left.filter(function (l) { return l.spare; }));
    return JSON.stringify(a);
  }

  // Which numbers have shown up in an answer that is still being written
  function placedIn(text, num) {
    var i = text.indexOf("\"order\""), seen = Object.create(null);
    if (i < 0) return seen;
    (text.slice(i + 7).match(/\d{1,4}[a-z]{0,2}(?:\s*-\s*\d{1,4}[a-z]{0,2})?/g) || []).forEach(function (w) { (unitsOf(w, num) || []).forEach(function (u) { seen[u.id] = true; }); });
    return seen;
  }

  /* The note changed while a result for it is kept (a hook went in, he cut a line in two, he typed some more): every line in
     the result gets its new numbers, so nothing he arranged is lost and Claude is never told the wrong ones. */
  function blockText(num, b) { return num.raw.slice(b.units[0].s, b.units[b.units.length - 1].e); }
  function realBlocks(num) { return num.blocks.filter(function (b) { return !b.sep; }); }
  // each line of the old note -> the same line in the new one (or none)
  function pairBlocks(was, now) {
    var nb = realBlocks(now), taken = [], from = 0;
    return realBlocks(was).map(function (b) {
      var t = blockText(was, b), at = -1, j;
      for (j = from; j < nb.length && at < 0; j++) if (!taken[j] && blockText(now, nb[j]) === t) at = j;
      for (j = 0; j < from && at < 0; j++) if (!taken[j] && blockText(now, nb[j]) === t) at = j;
      if (at < 0) return null;
      taken[at] = true; if (at >= from) from = at + 1;
      return nb[at];
    });
  }
  // His cuts in a paragraph that changed: found again by the words on both sides
  function findCut(was, now, c) {
    for (var w = 40; w >= 12; w -= 14) {
      var key = was.slice(Math.max(0, c - w), c + w), at = now.indexOf(key);
      if (at >= 0 && now.indexOf(key, at + 1) < 0) return at + (c - Math.max(0, c - w));
    }
    return -1;
  }
  // was/now: {src, own, cuts}. Gives back {num, cuts, map: old number -> new numbers}. now.cuts = null: his cuts move along with their lines.
  function moveNumbers(was, now) {
    var a = numberNote(was.src, was), cuts = now.cuts, map = Object.create(null), pairs;
    if (!cuts) {
      cuts = []; pairs = pairBlocks(a, numberNote(now.src, { own: now.own }));
      realBlocks(a).forEach(function (b, i) {
        (was.cuts || []).forEach(function (c) {
          if (c <= b.units[0].s || c >= b.units[b.units.length - 1].e) return;
          var to = pairs[i] ? c - b.units[0].s + pairs[i].units[0].s : findCut(was.src, now.src, c);
          if (to >= 0) cuts.push(to);
        });
      });
    }
    var b2 = numberNote(now.src, { own: now.own, cuts: cuts });
    pairs = pairBlocks(a, b2);
    realBlocks(a).forEach(function (b, i) {
      var to = pairs[i]; if (!to) return;
      var d = to.units[0].s - b.units[0].s;
      b.units.forEach(function (u) { map[u.id] = to.units.filter(function (x) { return x.s >= u.s + d && x.e <= u.e + d; }).map(function (x) { return x.id; }); });
    });
    // a paragraph that changed: the sentences he left alone are paired one by one, in his order
    var free = [], from = 0;
    realBlocks(b2).forEach(function (b) { if (pairs.indexOf(b) < 0) free = free.concat(b.units); });
    realBlocks(a).forEach(function (b, i) {
      if (pairs[i]) return;
      b.units.forEach(function (u) {
        for (var j = from; j < free.length; j++) if (free[j].text === u.text) { map[u.id] = [free[j].id]; from = j + 1; return; }
      });
    });
    return { num: b2, cuts: cuts, map: map };
  }
  // Changes a view in place. A line that is gone from the note goes from the result; a new one lands under Left out.
  // fresh(line): true when the caller placed the new line itself.
  function moveView(v, moved, fresh) {
    var seen = Object.create(null);
    function ids(list) { var out = []; (list || []).forEach(function (id) { out = out.concat(moved.map[id] || []); }); out.forEach(function (id) { seen[id] = true; }); return out; }
    function lines(list) { return list.filter(function (l) { if (!l.ids.length) return true; l.ids = ids(l.ids); return l.ids.length > 0; }); }
    function heads(x) { if (!x.headIds) return; x.headIds = ids(x.headIds); if (!x.headIds.length) { x.headIds = null; x.his = false; } }
    (v.videos || []).forEach(heads);
    groupsOf(v).forEach(function (g) { g.forEach(function (s) { heads(s); s.lines = lines(s.lines); }); });
    v.left = lines(v.left);
    if (v.titleIds) { v.titleIds = ids(v.titleIds); if (!v.titleIds.length) v.title = v.titleIds = null; }
    realBlocks(moved.num).forEach(function (b) {
      var runs = [];   // pieces that touch are one new line
      b.units.forEach(function (u, k) { if (seen[u.id]) return; if (k && runs.length && !seen[b.units[k - 1].id]) runs[runs.length - 1].push(u); else runs.push([u]); });
      runs.forEach(function (us) {
        var top = us[0] === b.units[0];
        var l = lineFor({ text: moved.num.raw.slice(us[0].s, us[us.length - 1].e).trim(), ids: us.map(function (u) { return u.id; }), style: top ? b.style : "body", indent: top ? b.indent : 0, num: top ? b.num : 0, cue: b.cue, bridge: top && b.bridge });
        if (fresh && fresh(l, v)) return;
        l.auto = true; l.isNew = true; v.left.push(l);
      });
    });
    return v;
  }

  // A hook goes in the note's own hook spot: after "# Hook", under his title, or on top
  function withHook(text, hook, before) {
    var lines = String(text || "").split("\n"), at = -1, i;
    if (before) { i = lines.indexOf(before); if (i >= 0) { lines[i] = hook; return lines.join("\n"); } }
    for (i = 0; i < lines.length && at < 0; i++) if (/^#{1,3}\s+hook\s*$/i.test(lines[i])) at = i + 1;
    if (at >= 0) {
      if (/^\s*\[hook: still to write\]\s*$/i.test(lines[at] || "")) lines[at] = hook; else lines.splice(at, 0, hook);
      return lines.join("\n");
    }
    for (i = 0; i < lines.length && !lines[i].trim(); i++) {}
    if (/^\s*\[hook: still to write\]\s*$/i.test(lines[i] || "")) { lines[i] = hook; return lines.join("\n"); }
    if (/^#\s+\S/.test(lines[i] || "")) { lines.splice(i + 1, 0, hook); return lines.join("\n"); }
    return text ? hook + "\n" + text : hook;
  }

  var organizeCheck = {
    tokenize: tokenize,
    tokenizeSentences: tokenizeSentences,
    classifyLine: classifyLine,
    coverage: coverage,
    buildResult: buildResult,
    parseJson: parseJson,
    stripMarkers: stripMarkers,
    isGuardWord: isGuardWord,
    seamsOf: seamsOf,
    opensWithBridge: opensWithBridge,
    BRIDGE_OPTIONS: BRIDGE_OPTIONS,
    arrangePrompt: arrangePrompt,
    sentenceStarts: sentenceStarts,
    clauseStarts: clauseStarts,
    numberNote: numberNote,
    numberedText: numberedText,
    unitsOf: unitsOf,
    wasSaved: wasSaved,
    hooksPrompt: hooksPrompt,
    SOURCE_MARKER: SOURCE_MARKER,
    viewOf: viewOf,
    toText: toText,
    answerOf: answerOf,
    seamsIn: seamsIn,
    withHook: withHook,
    moveNumbers: moveNumbers,
    moveView: moveView,
  };

  if (!BC) {
    if (typeof console !== "undefined") console.warn("organize.js: BC is missing; Organize and Copy for Claude are not registered.");
    return;
  }
  BC.organizeCheck = organizeCheck;

  /* ---------- small DOM helpers (text only, never innerHTML with Claude's words) ---------- */

  function h(tag, cls, text, attrs) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (attrs) for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    return e;
  }
  function btn(label, cls, id, onClick) {
    var b = h("button", "org-btn" + (cls ? " " + cls : ""), label, { type: "button" });
    if (id) b.id = id;
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  var SHELF = { thoughts: "Thoughts", outlines: "Outlines", scripts: "Scripts" };
  var SEAM_SAYS = {
    challenges: "This part pushes back on the last one, so a \u201cbut\u201d bridge fits.",
    supports: "This part backs up the last one, so a \u201cbecause\u201d bridge fits.",
    next: "This is the next point or step.",
    story: "This is the next part of the story.",
    end: "This is where it lands.",
  };
  var STORY_HINT = { before: "before: where, who, what it was like", wall: "the wall: what went wrong or was hard", turn: "the turn: what changed or clicked", after: "after: what happened" };
  var declined = false; // set after not_granted; stops offering Claude until reload

  /* ---------- calling Claude ---------- */

  function getSample() {
    if (typeof root.BC_TEST_SAMPLE === "function") return Promise.resolve(root.BC_TEST_SAMPLE);
    return BC.cap("sample");
  }

  var CLAUDE_MODEL = "claude-opus-5-6", CLAUDE_EFFORT = "low";

  // With nothing new from Claude for this long, say it is slow, then stop waiting. A usual answer takes 7 to 30 seconds.
  // Through the sync server nothing arrives until the whole answer does, so a long note there gets longer.
  var SLOW_MS = 30000, GIVE_UP_MS = 120000, ONE_SHOT_SLOW_MS = 60000, ONE_SHOT_GIVE_UP_MS = 300000;

  function callClaude(prompt, signal, onText, onWay, images, onCut) {   // onCut: the answer stopped at the length limit
    return getSample().then(function (fn) {
      if (fn && onWay) onWay(!!fn.oneShot);
      if (!fn) { var e = new Error("unavailable"); e.code = "unavailable"; throw e; }
      // model: Paul asked for Opus 5.6 by name (2026-12-21); where it can't answer, the page falls back to modelTier.
      // The sync server picks its own model (ORGANIZE_MODEL) and ignores these.
      var o = { model: CLAUDE_MODEL, effort: CLAUDE_EFFORT, modelTier: "default", cache: false, signal: signal };
      if (onText) o.onText = onText;
      if (images && images.length) o.images = images;   // screenshots, only from finds-ui.js
      return fn(prompt, o);
    }).then(function (res) { if (res && res.truncated && onCut) onCut(); return res && typeof res === "object" ? res.text : res; });
  }
  BC.askClaude = callClaude;   // the Frameworks tab asks the same way (tree.js)

  function errorMessage(err) {
    var code = err && err.code;
    if (code !== "not_granted" && typeof navigator !== "undefined" && navigator.onLine === false) return "No signal, so Claude can't be reached. Your note is unchanged.";
    if (code === "not_granted") return "Claude access was declined for this page.";
    if (code === "rate_limited") return "Claude is busy. Try again in a minute.";
    return "Claude didn't answer. If a box asked for permission, tap Try again and choose Allow.";
  }

  /* ---------- Organize panel ----------
     One tap runs it: Claude reads the note, picks the form (script, outline or several videos) and the result opens.
     The row on top switches form; each answer is kept, so switching back, closing the panel or a failed run loses nothing. */

  var FORMS = [["script", "Script"], ["outline", "Outline"], ["videos", "Videos"], ["framework", "Sort"], ["hooks", "3 hooks"]];
  var FORM_SAYS = { auto: "Finding the shape of this note", script: "One short video, hook to finish", outline: "Your headings, with the points under them", videos: "Separate videos, one by one", framework: "Strategy, tactics, micro tactics and stories", hooks: "Three opening lines, drafted by Claude" };
  /* note ids -> what Organize holds for that note: {src, own, cuts, drafts, form, by: {form: result}, job}.
     It is also written to this device (never synced), so a phone that closes the app in his pocket keeps his fixes. */
  var KEPT = Object.create(null), KEPT_KEY = "bcws.organize.v1", KEPT_NOTES = 8, KEPT_CHARS = 300000, LIVE = ["script", "outline", "videos"];
  function keepSoon() { clearTimeout(keepSoon.t); keepSoon.t = setTimeout(keepNow, 400); if (keepSoon.t && keepSoon.t.unref) keepSoon.t.unref(); }
  function keepNow() {
    clearTimeout(keepSoon.t);
    try {
      var all = Object.keys(KEPT).filter(function (k) { return k.split(",").every(function (id) { var n = BC.store.get(id); return n && !n.deleted; }) && LIVE.some(function (m) { return KEPT[k].by[m]; }); }).sort(function (a, b) { return (KEPT[b].at || 0) - (KEPT[a].at || 0); }).slice(0, KEPT_NOTES), out = {}, size = 0;
      all.forEach(function (k) {
        var x = KEPT[k], by = {};
        LIVE.concat("hooks").forEach(function (m) { if (x.by[m]) by[m] = Object.assign({}, x.by[m], x.by[m].hist ? { hist: x.by[m].hist.slice(-8) } : null); });
        var one = { src: x.src, own: x.own, cuts: x.cuts, form: by[x.form] ? x.form : LIVE.filter(function (m) { return by[m]; })[0], by: by, at: x.at, asking: x.asking || undefined }, n = JSON.stringify(one).length;
        if (size && size + n > KEPT_CHARS) return;
        size += n; out[k] = one;
      });
      root.localStorage.setItem(KEPT_KEY, JSON.stringify(out));
    } catch (e) { try { root.localStorage.removeItem(KEPT_KEY); } catch (e2) {} }   // full, or not allowed: his notes come first
  }
  function readKept() {
    if (readKept.done) return;
    readKept.done = true;
    try {
      var all = JSON.parse(root.localStorage.getItem(KEPT_KEY) || "{}");
      Object.keys(all).forEach(function (k) { var x = all[k]; if (!KEPT[k] && x && typeof x.src === "string" && x.by && x.by[x.form]) KEPT[k] = { src: x.src, own: x.own, cuts: x.cuts || [], drafts: {}, form: x.form, by: x.by, at: x.at || 0, job: null, asking: x.asking || "" }; });
    } catch (e) {}
  }
  function viewsOf(kept, fn) {
    LIVE.forEach(function (m) {
      var x = kept.by[m];
      if (!x) return;
      fn(x.view);
      x.hist = x.hist.map(function (s) { var v = JSON.parse(s); fn(v); return JSON.stringify(v); });
    });
  }
  // the note's text changed: every kept result follows it
  function follow(kept, src, own, fresh) {
    var moved = moveNumbers(kept, { src: src, own: own, cuts: null });
    viewsOf(kept, function (v) { moveView(v, moved, fresh); });
    kept.src = src; kept.own = own; kept.cuts = moved.cuts;
    delete kept.by.framework;   // Sort works from the words themselves, so it reads the note again
  }
  function draftsOf(notes) {
    var d = {};
    notes.forEach(function (n) { ((n.origin && n.origin.drafts) || []).forEach(function (t) { d[t] = true; }); });
    return d;
  }
  function wasSaved(n) { var o = n.origin; return !(o && o.mode) ? false : Array.isArray(o.wrote) ? "wrote:" + o.wrote.join("|") : true; }
  // his own words are what the app didn't write
  function hisText(t, own) { var ls = String(t || "").split("\n"), app = ownLines(ls, own); return ls.filter(function (_, i) { return !app[i]; }).join("\n"); }

  function stopJob(kept) {
    var job = kept.job;
    kept.job = null;
    if (job && job.stop) { try { job.stop.abort(); } catch (e) {} }
  }

  // then: what he tapped when the note turned out to have changed under the open panel: {m, ask, hookFor, show}
  function openOrganize(notesIn, then) {
    BC.ui.flushEditor();
    readKept();
    var notes = notesIn.map(function (n) { return BC.store.get(n.id) || n; });
    var multi = notes.length > 1, own = notes.map(wasSaved);
    var raw = notes.map(function (n) { return n.text || ""; }).join("\n" + SOURCE_MARKER + "\n");
    // plain words for the forms that don't work by line number: style marks and the app's own reminders dropped
    function plainText() {
      return notes.map(function (n) {
        var t = hisText((BC.store.get(n.id) || n).text, wasSaved(n));
        return BC.lines && BC.lines.plain ? BC.lines.plain(t, { keepLabels: true }) : t;
      }).join("\n" + SOURCE_MARKER + "\n");
    }
    var origin = notes.map(function (n) { return n.id; }), key = origin.join(","), kept = KEPT[key], news = null, asking = (kept && kept.asking) || "";
    if (kept && (kept.src !== raw || String(kept.own) !== String(own))) {
      if (kept.job) { stopJob(kept); }
      // his own work can sit in another form than the one he looked at last
      var his = Object.keys(kept.by).filter(function (f) { var e = kept.by[f]; return e.view && (e.hist.length || (then && (then.ask || then.hookFor) && f === (then.hookFor || then.m))); });
      if (his.length) {
        if (then && his.indexOf(then.hookFor || then.m) >= 0) kept.form = then.hookFor || then.m;
        else if (his.indexOf(kept.form) < 0) kept.form = his[0];
        var latest = kept.by[kept.form];
        // he had already moved things around, and then changed the note: keep his work, show what is new
        follow(kept, raw, own);
        var still = groupsOf(latest.view).reduce(function (n, g) { return g.reduce(function (m, s) { return m + s.lines.length; }, n); }, 0);
        if (!still) kept = null; else news = { fresh: latest.view.left.filter(function (l) { return l.isNew; }).length, placed: still };
      } else kept = null;
    }
    if (!kept) kept = KEPT[key] = { src: raw, own: own, cuts: [], drafts: {}, form: null, by: Object.create(null), at: 0, job: null, asking: asking };
    kept.drafts = draftsOf(notes);

    var closed = false, mode = null, screen = null, blurTimer = null;
    var body = h("div", "org-body org-main"), forms = h("div", "org-forms", null, { role: "group", "aria-label": "Form" }), stage = h("div", "org-stage");
    body.appendChild(forms); body.appendChild(stage);
    var panel = BC.ui.openPanel({
      title: "Organize",
      body: body,
      // closing the panel doesn't stop Claude: the answer is waiting when he comes back
      onClose: function () { closed = true; if (kept.job && kept.job.screen === screen) kept.job.screen = kept.job.show = null; keepNow(); },
    });
    function toTop() { var p = body.parentNode; if (p && typeof p.scrollTop === "number") p.scrollTop = 0; }
    function store(m, entry) { kept.by[m] = entry; kept.form = m; kept.at = Date.now(); keepSoon(); }

    function drawForms(now) {
      clear(forms);
      FORMS.forEach(function (f) {
        if ((f[0] === "framework" && !BC.framework) || (f[0] === "hooks" && multi)) return;
        var b = btn(f[1], "org-form" + (now === f[0] ? " is-on" : ""), "org-mode-" + f[0], function () { pick(f[0]); });
        b.setAttribute("aria-pressed", now === f[0] ? "true" : "false");
        forms.appendChild(b);
      });
    }
    function pick(m) {
      stopJob(kept);
      if (kept.by[m] && noteChanged({ m: m, show: true })) return;
      if (kept.by[m]) return showKept(m); // answered before: no second call
      run(m);
    }
    function showKept(m, message) {
      mode = m; kept.form = m; screen = null;
      drawForms(m);
      toTop();
      if (m === "hooks") showHooks(kept.by.hooks.hooks, message);
      else if (m === "framework") showFramework(kept.by.framework.fw, message);
      else showResult(kept.by[m], message);
    }

    function unavailable() {
      clear(forms); clear(stage);
      stage.appendChild(h("p", "org-note" + (declined ? " org-error" : ""), declined ? "Claude access was declined for this page." : "Claude isn't available in this view. Use Copy for Claude instead."));
      stage.appendChild(btn("Copy for Claude", "org-btn-gold", "org-copy-fallback", function () { copyNote(notes); }));
    }

    // While Claude works: his own words, quiet, each piece coming up to full ink as it finds its place. Where the
    // answer can't be watched as it is written (the sync server), they wait with the seconds counting.
    function showRunning(job) {
      var m = job.m, num = job.num;
      mode = m; screen = job.screen = {};
      job.show = function (r) { if (r.closedOff) unavailable(); else if (r.fail) fallBack(r.fail, !r.calm); else showKept(r.form, r.message); };
      drawForms(m); clear(stage); toTop();
      var here = screen, head = h("p", "org-note org-working", job.ask ? "Changing it\u2026" : "Reading your words\u2026");
      head.setAttribute("role", "status");
      stage.appendChild(head);
      var secs = h("p", "org-secs", FORM_SAYS[m] || "");
      stage.appendChild(secs);
      var rows = [], box = h("div", "org-wait"), t0 = job.t0, last = Date.now();
      if (m !== "hooks") {
        var line = null, block = null;
        num.units.slice(0, 160).forEach(function (u) {
          if (u.block !== block) { block = u.block; line = h("p", "org-wait-line"); box.appendChild(line); }
          var el = h("span", "", u.text + " ");
          rows.push({ el: el, id: u.id, key: " " + tokenize(u.text).slice(0, 4).join(" ") + " ", on: false });
          line.appendChild(el);
        });
      }
      stage.appendChild(btn("Cancel", "", "org-cancel", function () {
        stopJob(kept);
        fallBack("Stopped. Your note is unchanged.");
      }));
      stage.appendChild(box);
      (function tick() {
        if (closed || kept.job !== job || job.screen !== here) return;
        var now = Date.now(), s = Math.round((now - t0) / 1000);
        job.quiet += Math.min(now - last, 2000);   // a phone asleep in his pocket is not Claude being slow
        last = now;
        if (job.quiet >= (job.oneShot ? ONE_SHOT_GIVE_UP_MS : GIVE_UP_MS)) {
          stopJob(kept);
          return fallBack("Claude took too long, so this stopped. Your note is unchanged." + (job.oneShot ? "" : " If a box asked for permission, choose Allow, then try again."), true);
        }
        if (s > 1) secs.textContent = (FORM_SAYS[m] ? FORM_SAYS[m] + " \u00b7 " : "") + s + " sec" + (job.quiet >= (job.oneShot ? ONE_SHOT_SLOW_MS : SLOW_MS) ? ". Slower than usual. You can wait or cancel." : "");
        if (typeof setTimeout === "function") { var id = setTimeout(tick, 1000); if (id && id.unref) id.unref(); }
      })();
      here.onText = function (text) {
        var seen = m === "framework" ? null : placedIn(text, num), got = seen ? "" : " " + tokenize(text).join(" ") + " ", n = 0;
        rows.forEach(function (r) {
          if (!r.on && (seen ? seen[r.id] : got.indexOf(r.key) >= 0)) { r.on = true; r.el.className += " is-in"; }
          if (r.on) n++;
        });
        if (n) head.textContent = n === rows.length ? "Setting it out\u2026" : "Placing your words\u2026 " + Math.round(100 * n / rows.length) + "%";
      };
      if (job.text) here.onText(job.text);
    }

    // Something went wrong or was stopped: back to the last result if there is one, never to an empty screen
    function fallBack(msg, bad) {
      var back = mode !== "auto" && kept.by[mode] ? mode : kept.form && kept.by[kept.form] ? kept.form : null, tried = mode;
      if (back) return showKept(back, { text: msg, bad: bad, retry: bad && tried !== back ? tried : null });
      drawForms(null); clear(stage);
      stage.appendChild(h("p", "org-note" + (bad ? " org-error" : ""), msg));
      if (!declined) stage.appendChild(btn("Try again", "org-btn-gold", "org-retry", function () { run(tried || "auto"); }));
    }
    function banner(message) {
      if (!message) return;
      var p = h("p", "org-note org-msg" + (message.bad ? " org-error" : ""), message.text);
      p.setAttribute("role", "status");
      stage.appendChild(p);
      if (message.retry) stage.appendChild(btn(message.label || "Try again", "org-retry-row", message.label ? "org-again" : "org-retry", function () { run(message.retry); }));
    }

    // hookFor: the form whose blank hook asked for the drafts
    // on a wide screen he can type in the note beside this panel: read it again before working from it
    function noteChanged(then) {
      BC.ui.flushEditor();
      var now = notes.map(function (n) { return (BC.store.get(n.id) || n).text || ""; }).join("\n" + SOURCE_MARKER + "\n");
      if (now === raw) return false;
      openOrganize(notes, then);
      return true;
    }
    function run(m, ask, hookFor) {
      if (noteChanged({ m: m, ask: ask, hookFor: hookFor })) return;
      var prev = kept.by[m], num = numberNote(raw, kept), frame = m === "framework";
      stopJob(kept);
      mode = m;
      if (!num.units.length) { clear(forms); clear(stage); stage.appendChild(h("p", "org-note", "This note is empty. Type or talk your thoughts into it first, in any order.")); return; }
      if (declined) return unavailable();
      var job = kept.job = { m: m, ask: ask || "", num: num, t0: Date.now(), quiet: 0, oneShot: false, text: "", screen: null, stop: typeof AbortController !== "undefined" ? new AbortController() : null };
      showRunning(job);
      var plain = m === "hooks" || frame ? plainText() : "";
      var prompt = m === "hooks" ? hooksPrompt(plain) : frame ? BC.framework.prompt(plain, multi) : arrangePrompt(m, raw, multi, { own: own, cuts: kept.cuts, last: ask ? answerOf(prev.view) : "", ask: ask || "" });
      var UNCLEAN = "Claude's answer didn't come back clean. Try again.";
      // {form, message} or {fail}: shown by the panel that is open when it lands; with none open it waits for him
      function done(r) { kept.job = null; if (job.show) job.show(r); }
      callClaude(prompt, job.stop ? job.stop.signal : undefined, function (u) {
        if (kept.job !== job || !u || typeof u.text !== "string") return;
        job.quiet = 0; job.text = u.text;
        if (job.screen && job.screen.onText) job.screen.onText(u.text);
      }, function (yes) { job.oneShot = yes; }).then(function (text) {
        if (kept.job !== job) return;
        var parsed = frame ? BC.framework.parse(text) : parseJson(text);
        if (m === "hooks") {
          var hooks = parsed && Array.isArray(parsed.hooks) ? parsed.hooks.filter(function (x) { return typeof x === "string" && x.trim(); }) : [];
          if (!hooks.length) return done({ fail: UNCLEAN });
          kept.by.hooks = { hooks: hooks.slice(0, 3).map(function (x) { return x.trim(); }), placed: kept.by.hooks && kept.by.hooks.placed, lifted: kept.by.hooks && kept.by.hooks.lifted };
          keepSoon();
          if (hookFor && kept.by[hookFor]) kept.by[hookFor].drafts = true; else kept.form = "hooks";
          return done({ form: hookFor && kept.by[hookFor] ? hookFor : "hooks" });
        }
        if (frame) {
          var fw = BC.framework.build(notes.map(function (n) { return BC.framework.marked((BC.store.get(n.id) || n).text); }).join("\n" + SOURCE_MARKER + "\n"), parsed);
          // every line set aside: a list of video ideas or shot notes, nothing he'd say to camera yet
          if (!fw && parsed && ["hook", "strategies", "micro_tactics", "stories", "cta"].every(function (k) { return Array.isArray(parsed[k]) && !parsed[k].length; }) && Array.isArray(parsed.left_out) && parsed.left_out.length) return done({ fail: "Nothing to sort yet. Claude read every line here as a note to yourself about the video, not something you\u2019d say in it." });
          if (!fw) return done({ fail: UNCLEAN });
          store("framework", { fw: fw });
          return done({ form: "framework" });
        }
        // he asked for words Claude may not write
        var WONT = "Claude can move, group, rename and leave out. It won\u2019t write or reword your lines.";
        var wants = !!(ask && parsed && parsed.new_words);
        if (wants && !Array.isArray(parsed.sections) && !Array.isArray(parsed.videos)) return done({ form: m, message: { text: WONT + " Nothing changed." } });
        // only an answer by line number counts: words Claude typed out itself could carry a changed meaning
        var res = parsed && (Array.isArray(parsed.videos) || usesNumbers(parsed)) ? buildResult(raw, parsed, { mode: m, own: own, cuts: kept.cuts, drafts: kept.drafts }) : null;
        if (!res) return done({ fail: UNCLEAN });
        kept.made = (kept.made || 0) + 1;
        var view = viewOf(res, m === "auto" ? res.form : res.videos ? "videos" : m), into = view.empty && m !== "auto" ? m : view.form, before = kept.by[into] || kept.by[view.form], entry = { view: view, hist: [], records: before ? before.records || {} : {} };
        // which answer this is, so a saved script belongs to the version it came from; a change he asked for is still that version
        view.gen = ask && prev && prev.view && !view.videos && view.form === prev.view.form && prev.view.gen || Date.now().toString(36) + kept.made;
        // nothing placed: whatever he already has stays
        if (view.empty && (prev || before)) return done({ form: prev ? m : kept.by[into] ? into : view.form, message: { text: "Claude found nothing to place this time, so this is unchanged.", bad: true, retry: m } });
        if (prev && prev.view) keepDraft(prev.view, view);
        if (prev && prev.view && ask && JSON.stringify(strip(prev.view)) === JSON.stringify(strip(view))) return done({ form: m, message: { text: "Nothing changed. " + WONT } });
        if (before && before.view) entry.hist = before.hist.concat(JSON.stringify(before.view)); // Undo goes back to the version before
        store(view.form, entry);
        if (ask && !wants) kept.asking = "";   // done; until then his request stays in the box
        done({ form: view.form, message: view.empty ? { text: "Nothing is placed yet. Claude read every line here as a note to yourself about the video. Tap a line under Left out to put it in." } : wants ? { text: "Moved what it could. " + WONT } : null });
      }).catch(function (err) {
        if (kept.job !== job) { if (err && err.name !== "AbortError" && root.console) root.console.error(err); return; }
        if (err && err.code === "not_granted") declined = true;
        if (err && (err.name === "AbortError" || err.code === "cancelled")) return done({ fail: "Stopped. Your note is unchanged.", calm: true });
        done(!kept.form && (declined || (err && err.code === "unavailable")) ? { closedOff: true } : { fail: errorMessage(err) });
      });
    }
    // everything about a version that he can see
    function strip(v) {
      var secs = function (g) { return g.map(function (s) { return [s.part, s.label, s.lines.map(function (l) { return [l.text, l.cue, l.todo]; })]; }); };
      return [v.title, v.videos ? v.videos.map(function (x) { return [x.label, secs(x.sections)]; }) : secs(v.sections), v.left.map(function (l) { return [l.text, !!l.spare]; })];
    }
    // a hook he picked from Claude's drafts has no line number, so it is carried over by hand
    function keepDraft(was, now) {
      if (was.videos || now.videos) return;
      var a = was.sections.filter(function (s) { return s.part === "hook"; })[0], b = now.sections.filter(function (s) { return s.part === "hook"; })[0];
      var d = a && a.lines.filter(function (l) { return l.draft; });
      if (d && d.length && b && !b.lines.length) b.lines = d;
    }

    /* ---------- 3 hooks ---------- */

    function showHooks(hooks, message) {
      clear(stage);
      banner(message);
      stage.appendChild(h("h3", "org-heading", "Claude's drafts. Hooks only; the script under them is yours."));
      var noteId = notes[0].id, placed = kept.by.hooks.placed || null, puts = [];
      if (placed && raw.split("\n").indexOf(placed) < 0) placed = kept.by.hooks.placed = kept.by.hooks.lifted = null;
      hooks.forEach(function (hook) {
        var card = h("div", "org-hook");
        var his = isHis(hook);
        card.appendChild(h("span", "org-tag", his ? "Your own line" : "Claude's draft"));
        card.appendChild(h("p", "org-hook-text", hook));
        var put = btn("Put in my note", "", null, function () {
          BC.ui.flushEditor();
          var cur = BC.store.get(noteId);
          if (!cur) return;
          var was = cur.text || "", wasOrigin = cur.origin || null, wasPlaced = placed, wasLifted = kept.by.hooks.lifted || null;
          var back = placed && wasLifted ? putBack(was, placed, wasLifted) : was, lift = his ? liftLine(back, hook) : { text: back, from: null };
          var now = withHook(lift.text, hook, back === was ? placed : null);
          kept.by.hooks.lifted = lift.from;
          // the note remembers which line is Claude's, so it is marked as a draft wherever it turns up
          var drafts = ((wasOrigin && wasOrigin.drafts) || []).filter(function (t) { return t !== placed && t !== hook; }).concat(his ? [] : [hook]);
          BC.store.update(noteId, { text: now, origin: Object.assign({ ids: [], mode: null }, wasOrigin, { drafts: drafts }) });
          keepSource(now, hook);
          BC.ui.openNote(noteId);
          kept.by.hooks.placed = placed = hook;
          marks();
          BC.ui.toast(wasPlaced ? "Hook swapped." : "Hook added.", {
            actionLabel: "Undo",
            onAction: function () {
              var n = BC.store.get(noteId);
              if (!n || n.text !== now) return BC.ui.toast("The note has changed since, so nothing was undone.");
              BC.store.update(noteId, { text: was, origin: BC.store.keepTies(noteId, wasOrigin) });
              keepSource(was, wasPlaced);
              kept.by.hooks.placed = placed = wasPlaced; kept.by.hooks.lifted = wasLifted;
              marks();
            },
          });
        });
        puts.push({ b: put, hook: hook });
        card.appendChild(put);
        stage.appendChild(card);
      });
      function marks() { puts.forEach(function (p) { p.b.disabled = p.hook === placed; p.b.textContent = p.hook === placed ? "In your note" : placed ? "Use this one instead" : "Put in my note"; }); }
      marks();
      var row = h("div", "org-actions");
      row.appendChild(btn("3 more", "", "org-retry", function () { run("hooks"); }));
      stage.appendChild(row);
    }
    function isHis(hook) { var t = tokenize(hook).join(" "); return numberNote(raw, kept).units.some(function (u) { return tokenize(u.text).join(" ") === t; }) && !kept.drafts[hook]; }
    // a line of his that becomes the hook moves there; it isn't said twice
    function liftLine(text, hook) {
      var t = tokenize(hook).join(" "), ls = text.split("\n"), at = -1, line = null;
      ls.forEach(function (l, i) { if (at < 0 && !HEADING_RE.test(l) && tokenize(l).join(" ") === t) at = i; });
      if (at >= 0) line = ls.splice(at, 1)[0];
      return { text: ls.join("\n"), from: at < 0 ? null : { line: line, at: at } };
    }
    // another hook takes its place: his line goes back to where it stood
    function putBack(text, placed, from) {
      var ls = text.split("\n"), i = ls.indexOf(placed);
      if (i < 0) return text;
      ls.splice(i, 1); ls.splice(Math.min(from.at, ls.length), 0, from.line);
      return ls.join("\n");
    }
    // The hook he tapped went into the note: every result already made gets it too, first in its hook, marked as a draft
    function keepSource(text, hook) {
      if (multi) return;
      kept.drafts = draftsOf([BC.store.get(notes[0].id) || notes[0]]);
      follow(kept, text, own, function (l, v) {
        if (!hook || l.text !== hook) return false;
        l.draft = !!kept.drafts[hook];
        if (v.videos) { v.left.unshift(l); return true; }
        var top = v.sections.filter(function (s) { return s.part === "hook"; })[0];
        if (top) top.lines.unshift(l); else v.sections.unshift({ part: "hook", label: "Hook", lines: [l] });
        return true;
      });
      raw = text;
      keepSoon();
    }

    /* ---------- Sort (its screen and saved text live in framework.js) ---------- */

    function savedToast(note, shelf, undone) {
      var from = [], text = note.text;   // the words now: the note itself changes as he types
      notes.forEach(function (n) { var nm = SHELF[n.shelf] || "Thoughts"; if (from.indexOf(nm) < 0) from.push(nm); });
      BC.ui.toast("Saved to " + SHELF[shelf] + ". Your original" + (multi ? "s are" : " is") + " untouched in " + from.join(" and ") + ".", {
        actionLabel: "Undo",
        onAction: function () {
          var n = BC.store.get(note.id);
          if (n && n.text !== text) return BC.ui.toast("You\u2019ve changed it since, so it stays.");
          BC.store.remove(note.id);
          if (undone) undone();
          BC.ui.openNote(notes[0].id);
          openOrganize(notes);
        },
      });
    }
    // jobs: {id, text, shelf, drafts, before: {text, note} or null}. Gives back {job id: note id}. Saving again updates that note, unless he has edited it since.
    function originOf(mode, drafts, wrote, was) {
      var o = Object.assign({ ids: origin, mode: mode }, was);
      delete o.drafts; delete o.wrote;
      if (drafts && drafts.length) o.drafts = drafts;
      if (wrote) o.wrote = wrote;
      return o;
    }
    // A new piece takes the framework ties of the notes it came from. Of several videos, each takes the ties whose lines are in it.
    function tied(o, text, split) {
      var from = notes.map(function (n) { return BC.store.get(n.id) || n; }), ties = BC.tree ? BC.tree.inherit(from, text, split) : [];
      if (ties.length) { o.ideas = ties; o.tiedAt = Date.now(); }
      if (from.length === 1 && from[0].origin && from[0].origin.piece) o.piece = from[0].origin.piece;
      return o;
    }
    function saveMany(jobs, says, all, undone) {
      var ids = {}, made = [], changed = [];
      // made last to first, so the list shows them in the order they were on screen
      jobs.slice().reverse().forEach(function (j) {
        var old = j.before && BC.store.get(j.before.note);
        if (old && !old.deleted && old.text === j.before.text) {
          ids[j.id] = old.id;
          changed.push({ id: old.id, was: j.before.text, now: j.text, shelf: old.shelf, origin: old.origin || null });
          var set = { text: j.text, origin: originOf("video", j.drafts, j.wrote, old.origin) };
          if (old.shelf === "thoughts" && j.shelf === "scripts") set.shelf = j.shelf;   // an idea with a script in it now
          BC.store.update(old.id, set);
        } else {
          ids[j.id] = BC.store.create({ shelf: j.shelf || "scripts", text: j.text, origin: tied(originOf("video", j.drafts, j.wrote), j.text, jobs.length > 1 || !all) }).id;
          made.push({ id: ids[j.id], text: j.text });
        }
      });
      if (all) { panel.close(); if (BC.ui.openShelf) BC.ui.openShelf(jobs[0].shelf || "scripts"); }
      BC.ui.toast(says || (jobs.length > 1 ? jobs.length + " scripts saved to Scripts." : made.length ? "Script saved to Scripts." : "Script updated in Scripts."), {
        actionLabel: "Undo",
        onAction: function () {
          var stays = 0;
          made.forEach(function (x) { var n = BC.store.get(x.id); if (n && n.text !== x.text) stays++; else BC.store.remove(x.id); });
          changed.forEach(function (c) { var n = BC.store.get(c.id); if (n && n.text === c.now) BC.store.update(c.id, { text: c.was, shelf: c.shelf, origin: BC.store.keepTies(c.id, c.origin) }); else stays++; });
          if (undone) undone();
          if (stays) BC.ui.toast(stays === 1 ? "You\u2019ve changed one since, so it stays." : "You\u2019ve changed " + stays + " since, so they stay.");
        },
      });
      return ids;
    }
    function showFramework(fw, message) {
      clear(stage);
      banner(message);
      var inner = h("div");
      stage.appendChild(inner);
      BC.framework.show(fw, {
        body: inner, h: h, btn: btn, clear: clear, view: "framework",
        onSaveVideos: function (jobs, all, undone) { return saveMany(jobs, null, all, undone); },
        onSave: function (text) {
          var note = BC.store.create({ shelf: "outlines", text: text, origin: tied({ ids: origin, mode: "framework" }, text) });
          BC.ui.openNote(note.id);
          panel.close();
          savedToast(note, "outlines");
        },
        onRetry: function () { run("framework"); },
        onDiscard: function () { panel.close(); },
      });
    }

    /* ---------- script, outline, several videos ---------- */

    function showResult(entry, message) {
      var v = entry.view;
      var open = null, picking = false, renaming = false, splitting = false, grow = false, options = null;   // what is unfolded right now
      var aim = null, openTools = null;   // where on the screen the thing he is moving was, so it stays under his thumb
      entry.records = entry.records || {};
      if (v.videos && entry.openVideo === undefined) { var first = v.videos.filter(hasWords)[0]; entry.openVideo = first ? v.videos.indexOf(first) : null; }

      function change(fn) {
        entry.hist.push(JSON.stringify(v));
        if (entry.hist.length > 60) entry.hist.shift();
        fn();
        kept.at = Date.now(); keepSoon();
        render();
      }
      function panelTop() { var p = body.parentNode; return p && p.getBoundingClientRect ? p.getBoundingClientRect().top : 0; }
      function hold(el) { aim = el && el.getBoundingClientRect ? el.getBoundingClientRect().top - panelTop() : null; }
      function undo() {
        if (!entry.hist.length) return;
        entry.view = v = JSON.parse(entry.hist.pop());
        open = null; picking = renaming = splitting = false;
        keepSoon();
        render();
      }
      // a line and the deeper points under it move together
      function blockLen(lines, li) {
        var n = 1;
        while (li + n < lines.length && lines[li + n].indent > lines[li].indent) n++;
        return n;
      }
      function step(secs, si, li, dir) {
        var from = secs[si].lines, n = blockLen(from, li), ti;
        if (dir < 0 && li > 0) {
          for (ti = li - 1; ti > 0 && from[ti].indent > from[li].indent;) ti--;
        } else if (dir > 0 && li + n < from.length) ti = li + blockLen(from, li + n);
        else {
          var to = secs[si + dir];
          if (!to) return;
          change(function () { var b = from.splice(li, n); if (dir > 0) to.lines = b.concat(to.lines); else to.lines = to.lines.concat(b); tidy(secs, secs[si]); });
          return;
        }
        change(function () { var b = from.splice(li, n); [].splice.apply(from, [ti, 0].concat(b)); });
      }
      // an emptied group of Claude's goes; a hook, an end, a story part or his own heading stays, still to write
      function tidy(secs, sec) {
        if (sec.lines.length || sec.part !== "middle" || sec.storyPart || sec.his) return;
        if (secs.filter(function (x) { return x.part === "middle"; }).length > 1) secs.splice(secs.indexOf(sec), 1);
        else sec.label = "Middle";
      }
      function nameOf(sec, i, secs) {
        return sec.part === "middle" ? sec.label || "Part " + secs.slice(0, i + 1).filter(function (x) { return x.part === "middle"; }).length : sec.label;
      }

      // "Move to": every place it could go, in one list
      function places(box, secs, from, take) {
        var list = h("div", "org-places");
        list.appendChild(h("p", "org-places-head", from ? "Move to" : "Put it in"));
        function place(name, id, put) {
          var b = btn(name, "org-place", id, function () { hold(openTools || b); change(function () { var ls = take(); put(ls); open = ls[0]; picking = false; }); });
          list.appendChild(b);
        }
        var spot = from ? null : spotFor(open, secs);
        if (spot) place(spot.name, "org-place-back", function (ls) { [].splice.apply(spot.sec.lines, [spot.at, 0].concat(ls)); });
        secs.forEach(function (s, i) { if (s !== from) place(nameOf(s, i, secs), null, function (ls) { s.lines = s.lines.concat(ls); }); });
        place("A new part", "org-place-new", function (ls) {
          var at = from ? secs.indexOf(from) + 1 : secs.length - (secs[secs.length - 1].part === "end" ? 1 : 0);
          if (from && from.part === "end") at = secs.indexOf(from);
          secs.splice(Math.max(at, secs[0].part === "hook" ? 1 : 0), 0, { part: "middle", label: "New part", unnamed: true, his: false, headIds: null, headStyle: null, parent: false, shape: "point", storyPart: null, link: "next", lines: ls });
        });
        if (v.videos) v.videos.forEach(function (x, i) {
          if (x.sections === secs) return;
          place("Video " + (i + 1) + ": " + x.label, null, function (ls) {
            var mids = x.sections.filter(function (s) { return s.part === "middle"; }), to = mids[mids.length - 1] || x.sections[0];
            to.lines = to.lines.concat(ls); entry.openVideo = i;
          });
        });
        box.appendChild(list);
      }
      // Where a line under Left out stood: beside the line it was beside when he took it out, else after the line before it in his note
      function spotFor(line, secs) {
        if (!line || !line.ids.length) return null;
        var was = line.was, best = null, me = placeNo(line.ids[0]);
        secs.forEach(function (s) {
          s.lines.forEach(function (l, k) {
            if (!l.ids.length) return;
            var a = l.ids[l.ids.length - 1], p = placeNo(a);
            if (was && was.after && l.ids.indexOf(was.after) >= 0) best = { sec: s, at: k + 1, sure: true };
            else if (was && !was.after && was.before && l.ids.indexOf(was.before) >= 0) best = { sec: s, at: k, sure: true };
            else if (!(best && best.sure) && !was && p < me && (!best || p > best.p)) best = { sec: s, at: k + 1, p: p, text: l.text };
          });
        });
        if (!best) return null;
        best.name = best.sure ? "Back where it was" : "After \u201c" + best.text.split(/\s+/).slice(0, 6).join(" ") + (best.text.split(/\s+/).length > 6 ? "\u2026" : "") + "\u201d";
        return best;
      }
      // where a line stands in his note as one piece, or -1 (two pieces joined, or an "um" gone from the middle)
      function placeIn(line) { var u = numberNote(raw, kept).byId[line.ids[0]]; return u && typeof u.s === "number" ? raw.indexOf(line.text, u.s) === u.s ? u.s : raw.slice(u.s, u.e).indexOf(line.text) >= 0 ? raw.indexOf(line.text, u.s) : -1 : -1; }
      // one line becomes two. The cut is kept with the note's numbers, so Claude can place each half when he asks for a change.
      function cutLine(sec, li, at) {
        var line = sec.lines[li], spot = placeIn(line) + at;
        change(function () {
          var moved = moveNumbers(kept, { src: raw, own: own, cuts: kept.cuts.concat(spot) });
          viewsOf(kept, function (x) { moveView(x, moved); });
          kept.cuts = moved.cuts;
          var two = moved.num.byId, a = line.ids.filter(function (id) { return two[id].s < spot; }), b = line.ids.filter(function (id) { return two[id].s >= spot; });
          var rest = Object.assign({}, line, { text: line.text.slice(at).trim(), ids: b, gap: false, bridge: false, style: line.style === "number" ? "body" : line.style, num: 0 });
          line.text = line.text.slice(0, at).trim(); line.ids = a; line.todo = false;
          sec.lines.splice(li + 1, 0, rest);
          open = rest; splitting = false;
        });
      }
      function toggle(item) { grow = open !== item; open = open === item ? null : item; picking = renaming = splitting = false; render(); }
      function unfold(tools) { if (grow && BC.motion && BC.motion.grow) BC.motion.grow(tools); grow = false; }

      function drawLine(box, secs, si, li) {
        var sec = secs[si], line = sec.lines[li], isOpen = open === line;
        var list = line.style === "bullet" || line.style === "dash" || line.style === "number";
        var row = h("div", "org-line" + (line.cue ? " org-line-cue" : "") + (line.indent ? " org-in-" + Math.min(line.indent, 3) : "") + (isOpen ? " is-open" : ""));
        var txt = h("span", "org-line-text", (v.form === "outline" && list && !line.cue ? (line.num ? line.num + ". " : "\u2022 ") : "") + line.text);
        if (line.cue) txt.appendChild(h("span", "org-tag", "not said"));
        if (line.todo) txt.appendChild(h("span", "org-tag", "still to finish"));
        if (line.draft) txt.appendChild(h("span", "org-tag", "Claude's draft"));
        if (line.cut && line.kind === "trimmed") { var c = h("span", "org-cut", "cut: "); c.appendChild(h("s", "org-cut-words", line.cut)); txt.appendChild(c); }
        txt.addEventListener("click", function () { var s = typeof root.getSelection === "function" && root.getSelection(); if (s && String(s).length) return; toggle(line); });
        row.appendChild(txt);
        var more = btn("\u22ef", "org-small org-icon org-more", null, function () { toggle(line); });
        tag(more, "line " + (line.ids[0] || line.text));
        more.setAttribute("aria-label", "Move, split or leave out this line");
        more.setAttribute("aria-expanded", isOpen ? "true" : "false");
        row.appendChild(more);
        box.appendChild(row);
        if (!isOpen) return;
        var tools = openTools = h("div", "org-tools");
        var up = btn("\u2191 Up", "org-small", null, function () { hold(tools); step(secs, si, li, -1); }), down = btn("\u2193 Down", "org-small", null, function () { hold(tools); step(secs, si, li, 1); });
        tag(up, "up"); tag(down, "down");
        up.setAttribute("aria-label", "Move up"); down.setAttribute("aria-label", "Move down");
        up.disabled = si === 0 && li === 0; down.disabled = si === secs.length - 1 && li + blockLen(sec.lines, li) >= sec.lines.length;
        tools.appendChild(up); tools.appendChild(down);
        var to = btn("Move to\u2026", "org-small", "org-move-to", function () { picking = !picking; splitting = false; render(); });
        to.setAttribute("aria-expanded", picking ? "true" : "false");
        tag(to, "to");
        tools.appendChild(to);
        if (canSplit(line)) {
          var cut = btn("Split", "org-small", "org-split", function () { splitting = !splitting; picking = false; render(); });
          cut.setAttribute("aria-expanded", splitting ? "true" : "false");
          tag(cut, "split");
          tools.appendChild(cut);
        }
        tools.appendChild(btn("Leave out", "org-small", "org-leave", function () {
          change(function () {
            var prev = sec.lines[li - 1], next = sec.lines[li + 1];
            line.was = { after: prev && prev.ids.length ? prev.ids[prev.ids.length - 1] : null, before: next && next.ids.length ? next.ids[0] : null };
            // a hook of Claude's that isn't in his note has nothing to go back to
            v.left = sec.lines.splice(li, 1).filter(function (l) { return !l.draft || l.ids.length; }).concat(v.left); open = null; tidy(secs, sec);
          });
        }));
        box.appendChild(tools);
        if (splitting) drawSplit(box, sec, li);
        if (picking) places(box, secs, sec, function () { var b = sec.lines.splice(li, blockLen(sec.lines, li)); tidy(secs, sec); return b; });
        unfold(tools);
      }
      function canSplit(line) { return line.ids.length > 0 && !line.cue && !line.cut && !/^(?:title|heading|subheading)$/.test(line.style) && countWords(line.text) > 3 && placeIn(line) >= 0; }
      function drawSplit(box, sec, li) {
        var text = sec.lines[li].text, wrap = h("div", "org-split"), re = /\S+/g, m, first = true;
        wrap.appendChild(h("p", "org-places-head", "Tap the word that starts the new line"));
        var words = h("div", "org-split-words");
        while ((m = re.exec(text))) (function (word, at) {
          if (first) { first = false; words.appendChild(h("span", "org-split-first", word)); return; }
          words.appendChild(btn(word, "org-word", null, function () { hold(openTools); cutLine(sec, li, at); }));
        })(m[0], m.index);
        wrap.appendChild(words);
        box.appendChild(wrap);
      }

      function drawHead(box, secs, si) {
        var sec = secs[si], head = h("div", "org-section-head"), name = nameOf(sec, si, secs);
        if (sec.part !== "middle") { head.appendChild(h("span", "org-label", name)); box.appendChild(head); return; }
        var b = btn("", "org-head-btn", null, function () { toggle(sec); });
        b.appendChild(h("span", "org-label" + (sec.his ? " org-label-his" : ""), name));
        b.appendChild(h("span", "org-head-more", "\u22ef", { "aria-hidden": "true" }));
        tag(b, "part " + name);
        b.setAttribute("aria-label", name + ": move, rename or join this part");
        b.setAttribute("aria-expanded", open === sec ? "true" : "false");
        head.appendChild(b); box.appendChild(head);
        if (open !== sec) return;
        var tools = openTools = h("div", "org-tools"), mids = secs.filter(function (x) { return x.part === "middle"; }), at = mids.indexOf(sec);
        function shift(dir) { hold(tools); change(function () { var other = mids[at + dir], a = secs.indexOf(sec), b2 = secs.indexOf(other); secs[a] = other; secs[b2] = sec; }); }
        var up = btn("\u2191 Up", "org-small", null, function () { shift(-1); }), down = btn("\u2193 Down", "org-small", null, function () { shift(1); });
        tag(up, "up"); tag(down, "down");
        up.setAttribute("aria-label", "Move part up"); down.setAttribute("aria-label", "Move part down");
        up.disabled = at === 0; down.disabled = at === mids.length - 1;
        tools.appendChild(up); tools.appendChild(down);
        tools.appendChild(btn("Rename", "org-small", "org-rename", function () { renaming = !renaming; render(); var name = stage.querySelector(".org-rename input"); if (name) name.focus(); }));
        var join = btn("Join above", "org-small", "org-join", function () {
          change(function () {
            var prev = mids[at - 1], own = sec.his ? [lineFor({ text: sec.label, ids: sec.headIds || [], style: "subheading" })] : [];
            prev.lines = prev.lines.concat(own, sec.lines); prev.parent = false; secs.splice(secs.indexOf(sec), 1); open = null;
          });
        });
        join.disabled = at === 0;
        tools.appendChild(join);
        box.appendChild(tools);
        if (renaming) {
          var form = h("div", "org-rename"), input = h("input", "ho-input org-input", null, { type: "text", "aria-label": "Name of this part", maxlength: "80", autocapitalize: "sentences" });
          input.value = sec.label;
          var ok = function () { var t = String(input.value || "").trim(); renaming = false; if (!t || t === sec.label) return render(); change(function () { if (sec.his) v.left.unshift(lineFor({ text: sec.label, ids: sec.headIds || [] })); sec.label = t; sec.his = sec.unnamed = false; sec.headIds = null; open = null; }); };
          input.addEventListener("keydown", function (e) { if (e.key === "Enter") ok(); });
          form.appendChild(input); form.appendChild(btn("Save name", "org-small", "org-rename-ok", ok));
          box.appendChild(form);
        }
        unfold(tools);
      }

      function drawBlank(box, secs, si) {
        var sec = secs[si], p = h("div", "org-blank");
        p.appendChild(h("span", "org-blank-says", sec.part === "hook" ? "Still yours to write. None of your lines opens it."
          : sec.part === "end" ? "Still yours to write. None of your lines lands it."
          : sec.storyPart ? "Still to write: " + STORY_HINT[sec.storyPart] + "."
          : "Nothing under this yet."));
        box.appendChild(p);
        if (sec.part !== "hook" || multi || v.videos) return;
        var drafts = kept.by.hooks && entry.drafts ? kept.by.hooks.hooks : null;
        if (!drafts) {
          p.appendChild(btn("Draft 3 hooks", "org-small", "org-draft-hooks", function () { if (kept.by.hooks) { entry.drafts = true; return render(); } run("hooks", null, v.form); }));
          return;
        }
        drafts.forEach(function (t) {
          var c = h("div", "org-hook");
          c.appendChild(h("span", "org-tag", "Claude's draft"));
          c.appendChild(h("p", "org-hook-text", t));
          c.appendChild(btn("Use this", "org-small", null, function () { change(function () { sec.lines = [lineFor({ text: t, draft: true })]; }); }));
          box.appendChild(c);
        });
      }
      // openings he wrote himself and didn't use: one tap swaps one in
      function drawSpares(box, sec) {
        var spares = v.left.filter(function (l) { return l.spare; });
        if (!spares.length) return;
        box.appendChild(h("p", "org-sub", "Your other hooks"));
        spares.forEach(function (l) {
          var row = h("div", "org-line org-spare");
          row.appendChild(h("span", "org-line-text", l.text));
          row.appendChild(btn("Swap in", "org-small", null, function () {
            change(function () {
              var out = sec.lines.filter(function (x) { return !x.draft; });
              out.forEach(function (x) { x.spare = true; });
              v.left.splice.apply(v.left, [v.left.indexOf(l), 1].concat(out));
              l.spare = false; sec.lines = [l];
            });
          }));
          box.appendChild(row);
        });
      }

      function drawSections(into, secs) {
        var seams = seamsIn(secs, v.form === "outline");
        secs.forEach(function (sec, si) {
          if (!shown(secs, si) && !sec.his) return;
          var seam = seams[si];
          if (seam) {
            var sr = h("div", "org-seam"), on = options === sec;
            var sb = btn("Bridge: still yours to write", "org-seam-btn", null, function () { options = on ? null : sec; render(); });
            sb.setAttribute("aria-expanded", on ? "true" : "false");
            sr.appendChild(sb);
            if (on) sr.appendChild(h("p", "org-seam-says", SEAM_SAYS[seam.style] + " Yours to pick from: " + BRIDGE_OPTIONS[seam.style].join(" \u00b7 ")));
            into.appendChild(sr);
          }
          var box = h("div", "org-section" + (sec.parent ? " org-section-parent" : ""));
          drawHead(box, secs, si);
          if (!sec.lines.length && !sec.parent) drawBlank(box, secs, si);
          sec.lines.forEach(function (_, li) { drawLine(box, secs, si, li); });
          if (sec.part === "hook" && !v.videos) drawSpares(box, sec);
          into.appendChild(box);
        });
      }

      function hasWords(x) { return x.sections.some(function (s) { return s.lines.some(function (l) { return !l.cue; }); }); }
      function recordKey(x) { return (v.gen || "") + ":" + (x ? v.videos.indexOf(x) : "all"); }
      // what was saved from this version: {note, text}, unless that note is gone
      function record(x) { var r = entry.records[recordKey(x)], n = r && BC.store.get(r.note); return n && !n.deleted ? r : null; }
      function saved(x, text) { var r = record(x); return !!r && r.text === text; }
      function draftsIn(secs) { var out = []; secs.forEach(function (s) { s.lines.forEach(function (l) { if (l.draft) out.push(l.text); }); }); return out; }
      // the headings that are the app's, not his: only these are skipped when he organizes the saved note again
      function wroteIn(secs) { var out = []; if (v.form === "outline") secs.forEach(function (s) { if (!s.his && OWN_HEAD.test("# " + s.label) && out.indexOf(s.label) < 0) out.push(s.label); }); return out; }
      function saveVideos(list, shelf, all) {
        var keys = list.map(recordKey), was = list.map(record);
        var jobs = list.map(function (x, i) { return { id: keys[i], text: toText(v, x), shelf: shelf, drafts: draftsIn(x.sections), wrote: wroteIn(x.sections), before: was[i] }; });
        var ids = saveMany(jobs, shelf === "thoughts" ? (jobs.length === 1 ? "1 note" : jobs.length + " notes") + " saved to Thoughts." : null, all, function () { keys.forEach(function (k, i) { if (was[i]) entry.records[k] = was[i]; else delete entry.records[k]; }); keepSoon(); if (!closed && kept.by[kept.form] === entry && !kept.job) render(); });
        jobs.forEach(function (j) { entry.records[j.id] = { note: ids[j.id], text: j.text }; });
        keepSoon();
        if (!all) render();
      }
      function drawVideos() {
        v.videos.forEach(function (x, i) {
          var isOpen = entry.openVideo === i, words = saidWords(x.sections), full = hasWords(x);
          var card = h("div", "org-video" + (isOpen ? " is-open" : "")), top = btn("", "org-video-top", null, function () { entry.openVideo = isOpen ? null : i; open = null; render(); });
          top.appendChild(h("span", "org-video-name", (i + 1) + ". " + x.label));
          top.appendChild(h("span", "org-video-meta", full ? words + " words \u00b7 " + timeOf(words) : "An idea, nothing under it yet"));
          top.setAttribute("aria-expanded", isOpen ? "true" : "false");
          card.appendChild(top);
          if (isOpen) {
            var inner = h("div", "org-video-body");
            if (full || x.sections.some(function (s) { return s.lines.length; })) drawSections(inner, x.sections);
            var done = saved(x, toText(v, x)), shelf = full ? "scripts" : "thoughts";
            var b = btn(done ? "Saved" : full ? (record(x) ? "Save the change" : "Save this script") : "Make it a note", "org-video-save", "org-video-save", function () { saveVideos([x], shelf); });
            b.disabled = done;
            inner.appendChild(b);
            card.appendChild(inner);
          }
          stage.appendChild(card);
        });
      }

      function drawLeft() {
        var hookShown = !v.videos && v.sections.some(function (s, i) { return s.part === "hook" && shown(v.sections, i); });
        var list = v.left.filter(function (l) { return !l.spare || !hookShown; }), gone = (v.dropped || []).filter(function (x) { return x; });
        if (gone.length) stage.appendChild(h("p", "org-dropped", "Dropped: " + gone.map(function (x) { return "\u201c" + x + "\u201d"; }).join(", ")));
        if (!list.length) return;
        var lo = h("div", "org-leftout");
        lo.appendChild(h("h4", "org-lo-head", "Left out (tap one to put it in)"));
        // what Claude skipped without saying so comes first; a long list folds
        list = list.filter(function (l) { return l.auto; }).concat(list.filter(function (l) { return !l.auto; }));
        var skipped = list.filter(function (l) { return l.auto; }).length, showing = entry.allLeft || list.length <= 5 ? list.length : Math.max(3, skipped, list.indexOf(open) + 1);
        list.slice(0, showing).forEach(function (it) {
          var isOpen = open === it, b = btn("", "org-lo-item", null, function () { toggle(it); });
          b.appendChild(h("span", "", it.text));
          if (it.auto) b.appendChild(h("span", "org-tag", it.isNew ? "New in your note" : "Claude skipped this"));
          if (it.draft) b.appendChild(h("span", "org-tag", "Claude's draft"));
          tag(b, "left " + (it.ids[0] || it.text));
          b.setAttribute("aria-expanded", isOpen ? "true" : "false");
          lo.appendChild(b);
          if (isOpen) places(lo, v.videos ? v.videos[entry.openVideo || 0].sections : v.sections, null, function () { v.left.splice(v.left.indexOf(it), 1); it.auto = it.spare = it.isNew = false; return [it]; });
        });
        if (showing < list.length) lo.appendChild(btn("Show " + (list.length - showing) + " more", "org-small", "org-lo-more", function () { entry.allLeft = true; render(); }));
        stage.appendChild(lo);
      }

      function drawAsk() {
        var box = h("div", "org-ask"), ta = h("textarea", "org-ask-text", null, { id: "org-ask", rows: "2", placeholder: "Start with the story. Drop the part about shoes.", "aria-label": "Say what to change", autocapitalize: "sentences" });
        box.appendChild(h("label", "org-sub", "Say what to change", { "for": "org-ask" }));
        ta.value = kept.asking || "";
        var go = btn("Change it", "", "org-ask-go", function () { var t = String(ta.value || "").trim(); if (!t) { if (ta.focus) ta.focus(); return; } kept.asking = t; body.classList.remove("is-asking"); run(v.form, t); });
        ta.addEventListener("input", function () { kept.asking = ta.value; keepSoon(); });
        // the keyboard leaves little room: the Save bar steps aside so he sees what he types and the button under it
        function seen() { if (document.activeElement === ta && box.scrollIntoView) box.scrollIntoView({ block: "nearest" }); }
        ta.addEventListener("focus", function () { clearTimeout(blurTimer); body.classList.add("is-asking"); seen(); setTimeout(seen, 120); setTimeout(seen, 450); });
        ta.addEventListener("blur", function () { clearTimeout(blurTimer); blurTimer = setTimeout(function () { body.classList.remove("is-asking"); }, 250); });
        box.appendChild(ta);
        var row = h("div", "org-actions");
        row.appendChild(go);
        row.appendChild(btn("Start over", "", "org-retry", function () { run(v.form); }));
        box.appendChild(row);
        stage.appendChild(box);
      }

      function save() {
        var shelf = v.form === "outline" ? "outlines" : "scripts";
        if (!v.sections.some(function (s) { return s.lines.length || s.his; })) { BC.ui.toast("Nothing to save."); return; }
        var text = toText(v), k = recordKey(null), was = record(null), n = was && BC.store.get(was.note);
        if (n && saved(null, text)) { BC.ui.openNote(n.id); panel.close(); return; }   // already there: open it, no second copy
        var drafts = draftsIn(v.sections), wrote = wroteIn(v.sections);
        if (n && n.text === was.text) {
          var wasOrigin = n.origin || null;
          BC.store.update(n.id, { text: text, origin: originOf(v.form, drafts, wrote, wasOrigin) });
          entry.records[k] = { note: n.id, text: text };
          BC.ui.openNote(n.id);
          panel.close();
          BC.ui.toast((v.form === "outline" ? "Outline" : "Script") + " updated in " + SHELF[n.shelf] + ".", { actionLabel: "Undo", onAction: function () {
            var now = BC.store.get(n.id);
            if (!now || now.text !== text) return BC.ui.toast("You\u2019ve changed it since, so it stays.");
            BC.store.update(n.id, { text: was.text, origin: BC.store.keepTies(n.id, wasOrigin) }); entry.records[k] = was; keepSoon();
            BC.ui.openNote(notes[0].id); openOrganize(notes);
          } });
          return;
        }
        var note = BC.store.create({ shelf: shelf, text: text, origin: tied(originOf(v.form, drafts, wrote), text) });
        entry.records[k] = { note: note.id, text: text };
        BC.ui.openNote(note.id);
        panel.close();
        savedToast(note, shelf, function () { delete entry.records[k]; keepSoon(); });
      }

      function tag(el, key) { el.setAttribute("data-at", key); }
      function render() {
        var p = body.parentNode, was = p && p.scrollTop || 0, at = document.activeElement && stage.contains(document.activeElement) && document.activeElement.getAttribute("data-at");
        openTools = null;
        clear(stage);
        banner(message); message = null;
        var words = [].concat.apply([], groupsOf(v)), n = saidWords(words), parts = words.filter(function (s) { return s.part === "middle" && s.lines.length; }).length;
        var meta = v.videos ? v.videos.length + (v.videos.length === 1 ? " video" : " videos") : v.form === "outline" ? parts + (parts === 1 ? " part" : " parts") + " \u00b7 " + n + " words" : n + " words \u00b7 about " + timeOf(n) + " out loud";
        if (v.title) stage.appendChild(h("p", "org-title", v.title));
        stage.appendChild(h("p", "org-legend", meta + ". Your words, moved. Nothing reworded."));
        if (!v.videos && v.form === "script" && n > LONG_REEL) stage.appendChild(h("p", "org-hint", "Long for one reel. Videos splits it."));
        if (v.videos) drawVideos(); else drawSections(stage, v.sections);
        drawLeft();
        drawAsk();
        var bar = h("div", "org-bar");
        if (v.videos) {
          var scripts = v.videos.filter(function (x) { return hasWords(x) && !saved(x, toText(v, x)); }), ideas = v.videos.filter(function (x) { return !hasWords(x) && !saved(x, toText(v, x)); });
          var all = btn(!scripts.length ? (v.videos.some(hasWords) ? "Scripts saved" : "No scripts yet") : scripts.length === 1 ? "Save 1 script" : "Save " + scripts.length + " scripts", "org-btn-gold", "org-save", function () { saveVideos(scripts, "scripts", true); });
          all.disabled = !scripts.length;
          bar.appendChild(all);
          if (ideas.length) bar.appendChild(btn(ideas.length === 1 ? "Save 1 idea" : "Save " + ideas.length + " ideas", "", "org-save-ideas", function () { saveVideos(ideas, "thoughts"); }));
        } else {
          var what = v.form === "outline" ? "outline" : "script", r = record(null), rn = r && BC.store.get(r.note);
          bar.appendChild(btn(r && r.text === toText(v) ? "Open the saved " + what : rn && rn.text === r.text ? "Save the change" : "Save as " + what, "org-btn-gold", "org-save", save));
        }
        var back = btn("Undo", "", "org-undo", undo);
        back.disabled = !entry.hist.length;
        bar.appendChild(back);
        stage.appendChild(bar);
        // same place on the page, and what he is moving stays under his thumb
        if (p) { p.scrollTop = was; if (aim !== null && openTools && openTools.getBoundingClientRect) p.scrollTop += openTools.getBoundingClientRect().top - panelTop() - aim; }
        aim = null;
        if (at) [].some.call(stage.querySelectorAll("[data-at]"), function (el) { if (el.getAttribute("data-at") !== at || el.disabled) return false; try { el.focus({ preventScroll: true }); } catch (err) {} return true; });
      }
      render();
    }

    // straight to work, back to where he left this note, or back to a run that is still going
    if (kept.job) return showRunning(kept.job);
    if (then && !(then.show && kept.by[then.m])) return run(then.m, kept.by[then.m] && kept.by[then.m].view ? then.ask : null, kept.by[then.hookFor] ? then.hookFor : null);
    if (kept.form && kept.by[kept.form] && news !== null) {
      if (news.fresh > news.placed) return run("auto");   // mostly new: read it again (Undo brings his version back)
      return showKept(kept.form, { text: "You changed this note since. " + (news.fresh ? (news.fresh === 1 ? "The new line is" : "The " + news.fresh + " new lines are") + " under Left out; the rest is" : "What you arranged here is") + " as you left it.", retry: kept.form, label: "Organize again" });
    }
    if (kept.form && kept.by[kept.form]) return showKept(kept.form);
    drawForms(null);
    run("auto");
  }

  /* ---------- Copy for Claude ---------- */

  function copyFallback(text) {
    var body = h("div", "org-body");
    body.appendChild(h("p", "org-note", "Copy didn't work here. Press and hold, then Copy."));
    var ta = h("textarea", "org-copy-text", null, { readonly: "readonly", rows: "12" });
    ta.value = text;
    body.appendChild(ta);
    BC.ui.openPanel({ title: "Copy for Claude", body: body });
    setTimeout(function () { try { ta.focus(); ta.setSelectionRange(0, 999999); } catch (e) {} }, 60);
  }

  function copyNote(note) {
    try { BC.ui.flushEditor(); } catch (e) {}
    var text = [].concat(note).map(function (n) { return (BC.store.get(n.id) || n).text || ""; }).join("\n\n" + SOURCE_MARKER + "\n\n");
    function ok() {
      BC.ui.toast("Copied. Paste it into Claude.", { actionLabel: "Open Claude", href: "https://claude.ai/new" });
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
        var settled = false;
        var slow = setTimeout(function () { if (!settled) { settled = true; copyFallback(text); } }, 1500);
        navigator.clipboard.writeText(text).then(
          function () { if (!settled) { settled = true; clearTimeout(slow); ok(); } },
          function () { if (!settled) { settled = true; clearTimeout(slow); copyFallback(text); } }
        );
        return;
      }
    } catch (e) {}
    copyFallback(text);
  }

  /* ---------- register ---------- */

  BC.actions.register({
    id: "organize",
    label: "Organize",
    description: "Your words into a script or outline",
    order: 10,
    primary: true,
    multi: true,
    multiLabel: "Organize together",
    run: function (note) { openOrganize([note]); },
    runMulti: function (notes) { openOrganize(notes); },
  });
  BC.actions.register({
    id: "copy-claude",
    label: "Send to Claude",
    description: "Copies it for a Claude chat",
    order: 40,
    primary: true,
    run: function (note) { copyNote(note); },
  });
})();
