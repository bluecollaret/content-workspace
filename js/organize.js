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
    return BRIDGE_START.test(t) || /^\d+[.)]\s/.test(t);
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
  function buildResult(sourceText, parsed) {
    if (!parsed || !Array.isArray(parsed.sections)) return null;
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

  function parseJson(text) {
    if (typeof text !== "string") return null;
    var s = text.replace(/```[a-zA-Z]*/g, "").replace(/```/g, "");
    var a = s.indexOf("{");
    var b = s.lastIndexOf("}");
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }

  /* ---------- prompts (word for word from the contract) ---------- */

  var SOURCE_MARKER = "--- next note ---";

  function arrangePrompt(mode, text, multi) {
    var p =
      "You are arranging a running coach's own notes for him. You are an editor who may only MOVE and CUT. He speaks with conviction from words he wrote himself, so his wording must survive untouched.\n\n" +
      "Rules:\n" +
      "1. Every line you return must be copied from his notes word for word. You may cut words out of a line. You may never add a word, swap a word, fix grammar, or merge two lines into a new sentence.\n" +
      "2. You may split a long run-on into separate lines at natural breaks. When you split, the only words you may drop are bare fillers at the start or end of a line (\"and\", \"like\", \"you know\", \"okay\", \"um\", and \"so\" only when it opens the whole note). Keep his bridge words, because they carry the listener from one idea to the next: \"but\", \"because\", \"so\", \"also\", \"the reason is\", \"instead\", \"one more thing\", and signposts like \"first thing\", \"second thing\", \"last thing\", \"so to wrap it up\". A bridge or signpost stays at the start of the line it introduces.\n" +
      "3. Keep his hedges and qualifiers on the line they belong to: \"I think\", \"maybe\", \"probably\", \"most\", \"usually\", \"not always\", \"if...\", \"unless...\". Cutting one changes what he means.\n" +
      "4. Sort his lines into three parts: hook, middle, end. Every part holds only his lines. If none of his lines fits a part, leave that part empty ([]); never write one. An empty part tells him what he still has to write.\n" +
      "5. HOOK: the one or two lines of his that grab the right runner: a line that calls out who this is for (\"high schoolers\", \"if you run your easy days...\") or names a problem or topic that runner cares about. Move it, never copy it. Before you take a line for the hook, read the line next to it in his note: if the two make one thought (a claim and its reason, a fact and what it means, \"X. Or Y.\"), they move together, both into the hook or both into the middle. If his own first line does the job, prefer it. If no line of his does that, the hook is empty.\n" +
      "6. MIDDLE: group his lines by idea. A group is one idea, and a line goes with its group even if he said it far from the rest. A line that leans on the line before it (\"that\", \"which\", \"so\", \"it\", \"but\", \"or\", \"not always\") stays right after that line. If you split one sentence of his into two lines, keep them next to each other. His line breaks mean something too: when he typed two or three sentences on one line of a note he broke into lines, they are one thought, so they stay side by side in the same part, hook and end included. Give each group a shape that matches what his lines already are: \"list\" (separate points, each followed by its example), \"steps\" (things to do, in the order they are done; keep a promised list like \"first thing, second thing\" together and in order), \"story\" (see rule 7), or \"point\" (a claim with its reason and example) when none of those fits. Inside a group: claim, then why it is true, then his example, then what to do. Order the groups: the problem or big claim first, then what it costs or why it matters, then the fixes or steps in the order they happen. When two orders work equally well, keep his.\n" +
      "7. STORIES: anything that happened to a runner, a group or him (a race, a day, a season) is a story. Keep its lines in the order he told it, and put it right before or right after the point it proves. Split a story into its parts, one group each, with shape \"story\" and \"part\" set to: \"before\" (where, who, what things were like), \"wall\" (what went wrong or was hard), \"turn\" (what changed, what was realized or tried), \"after\" (what happened, the result). Return all four parts in that order; a part he never told gets \"lines\": [] so he sees what is missing.\n" +
      "8. BRIDGES: for every middle group after the first, set \"link\" to how it connects to the group before it: \"challenges\" (it pushes back on or turns the last part, a \"but\" bridge), \"supports\" (it gives the reason or proof for the last part, a \"because\" bridge), or \"next\" (it is the next step, point or moment). If he has his own bridge line or word (\"but\", \"because\", \"the reason is\", \"first thing\", \"that's when\"), put that line first in the group it leads into. Never write a bridge.\n" +
      "9. Label each middle group with 2 to 5 words in sentence case, plain words he would use (\"Why easy days\", \"The 10 percent rule\"). Labels are yours; the lines are his. If his notes already have headings, keep those groups and use each heading word for word as its label. Never label a group Hook, Intro, Story, Payoff, Conclusion or Step 1.\n" +
      "10. END: the line it lands on: his clearest short statement of the point (\"It works.\") or of what to do (\"Don't race the long run.\"). Look at his last few lines first; take a line from the middle of his note only when nothing he wrote later lands it. The end never takes half of a thought whose other half sits in the hook or the middle (the same next-line test as the hook), never cuts a piece off one of his lines, and never takes a tip that is one of several in a group. Test it: said last, with nothing after it, would it sound finished? A line that opens a new idea, asks a question, or only adds one more fact would not. If nothing he wrote passes, leave the end empty: that is a right answer, and it shows him what he still has to write.\n" +
      "11. Lose nothing. Any line of his you do not place goes in \"left_out\", word for word. If he said the same thing twice, keep the stronger wording and put the other in \"left_out\". Lines that are notes to himself about the video rather than the topic (\"I think that's the video\", \"not sure if this is one video or two\") go in \"left_out\".\n" +
      "12. No intro, no transitions, no summary, no advice, no new sentences of any kind.\n" +
      "13. Last check, before you answer: walk through his note from the top, each line with the one after it. Where the second explains, finishes, answers or turns the first, make sure the two sit side by side in your answer, in that order.\n\n";
    if (mode === "outline") {
      p += "This is a talk-through he can skim while speaking. Keep every idea in his notes.\n\n";
    } else {
      p += "This is a short video spoken to camera, one idea only. If the notes hold more than one idea, build it from the strongest one and put the other idea's lines, and anything that does not serve the idea, in \"left_out\". Use at most four middle groups.\n\n";
    }
    p += "Answer with JSON only, no code fence:\n{\"hook\":[\"...\"],\"sections\":[{\"label\":\"...\",\"shape\":\"story|list|steps|point\",\"part\":\"before|wall|turn|after (stories only)\",\"link\":\"challenges|supports|next\",\"lines\":[\"...\"]}],\"end\":[\"...\"],\"left_out\":[\"...\"]}\n\n";
    if (multi) {
      p += "The line \"" + SOURCE_MARKER + "\" only separates different notes. It is not his words: never return it.\n\n";
    }
    p += "HIS NOTES:\n<<<\n" + text + "\n>>>";
    return p;
  }

  function hooksPrompt(text) {
    return (
      "A running coach wrote the notes below. Draft three opening lines (hooks) he could say to camera in the first two seconds of a short video on this idea. One sentence each, 15 words or fewer, plain spoken words a coach would actually say. Use his own words and numbers where you can; add no fact, number or story he didn't write. Keep his hedges (\"might\", \"not always\", \"for most runners\"): never turn a hedged idea into a flat claim. No clickbait, no \"the secret\", no \"you must\", no credentials, no hype.\n" +
      "Hook 1 comes from his main idea. Hook 2 comes from his most specific detail. Hook 3 is the question his main idea answers, asked the way he'd ask a runner.\n" +
      "Answer with JSON only: {\"hooks\":[\"...\",\"...\",\"...\"]}\n\n" +
      "HIS NOTES:\n<<<\n" + text + "\n>>>"
    );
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
    hooksPrompt: hooksPrompt,
    SOURCE_MARKER: SOURCE_MARKER,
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

  function callClaude(prompt, signal, onText, onWay) {
    return getSample().then(function (fn) {
      if (fn && onWay) onWay(!!fn.oneShot);
      if (!fn) { var e = new Error("unavailable"); e.code = "unavailable"; throw e; }
      // model: Paul asked for Opus 5.6 by name (2026-12-21); where it can't answer, the page falls back to modelTier.
      // The sync server picks its own model (ORGANIZE_MODEL) and ignores these.
      return fn(prompt, { model: CLAUDE_MODEL, effort: CLAUDE_EFFORT, modelTier: "default", cache: false, signal: signal, onText: onText });
    }).then(function (res) { return res && typeof res === "object" ? res.text : res; });
  }

  function errorMessage(err) {
    var code = err && err.code;
    if (code === "not_granted") return "Claude access was declined for this page.";
    if (code === "rate_limited") return "Claude is busy. Try again in a minute.";
    return "Claude didn't answer. If a box asked for permission, tap Try again and choose Allow.";
  }

  /* ---------- Organize panel ---------- */

  function openOrganize(notesIn) {
    BC.ui.flushEditor();
    var notes = notesIn.map(function (n) { return BC.store.get(n.id) || n; });
    var multi = notes.length > 1;
    // plain words for Claude and the guard: style marks ("## ", "- ", "` ") dropped, "# " labels kept
    var plainOf = function (t) { return BC.lines && BC.lines.plain ? BC.lines.plain(t || "", { keepLabels: true }) : (t || ""); };
    var source = notes.map(function (n) { return plainOf(n.text); }).join("\n" + SOURCE_MARKER + "\n");
    var body = h("div", "org-body");
    var closed = false;
    var ctrl = null;
    var mode = null;
    var panel = BC.ui.openPanel({
      title: "Organize",
      body: body,
      onClose: function () { closed = true; if (ctrl) { try { ctrl.abort(); } catch (e) {} } },
    });

    function copyButton() {
      return btn("Copy for Claude", "org-btn-gold", "org-copy-fallback", function () {
        copyNote(notes[0]);
      });
    }

    function showChooser(message) {
      clear(body);
      if (message) body.appendChild(h("p", "org-note org-error", message));
      body.appendChild(h("p", "org-note", "Claude only moves, groups and cuts your own words. Nothing runs until you tap."));
      var row = h("div", "org-choose");
      if (declined) {
        body.appendChild(h("p", "org-note org-error", "Claude access was declined for this page."));
        body.appendChild(copyButton());
        return;
      }
      function choice(name, says, id, m) {
        var b = btn("", "org-choice", id, function () { run(m); });
        b.appendChild(h("span", "org-choice-name", name));
        b.appendChild(h("span", "org-choice-says", says));
        row.appendChild(b);
      }
      choice("Outline", "A talk-through to skim while you speak", "org-mode-outline", "outline");
      choice("Script order", "One short video, hook to finish", "org-mode-script", "script");
      if (BC.framework) choice("Framework", "Strategy, tactics, micro tactics and stories", "org-mode-framework", "framework");
      if (BC.videos) choice("Videos", multi ? "These notes split into separate scripts" : "This note split into separate scripts", "org-mode-videos", "videos");
      if (!multi) choice("3 hooks", "Three opening lines, drafted by Claude", "org-mode-hooks", "hooks");
      body.appendChild(row);
      getSample().then(function (fn) {
        if (closed || fn) return;
        clear(body);
        body.appendChild(h("p", "org-note", "Claude isn't available in this view. Use Copy for Claude instead."));
        body.appendChild(copyButton());
      });
    }

    // While Claude works: his own words, quiet, each stretch coming up to full ink as it lands in the answer. Where
    // the answer can't be watched as it is written (the sync server), they wait with the seconds counting.
    function showRunning(m) {
      clear(body);
      var head = h("p", "org-note org-working", "Reading your words\u2026");
      head.setAttribute("role", "status");
      body.appendChild(head);
      var secs = h("p", "org-secs", "");
      body.appendChild(secs);
      var rows = [], box = h("div", "org-wait");
      if (m !== "hooks") {
        source.split(/\n+/).forEach(function (t) {
          if (!tokenize(t).length || MARKER_RE.test(t) || rows.length >= 120) return;
          var line = h("p", "org-wait-line"), ws = t.replace(/^#+\s+/, "").trim().split(/\s+/);
          for (var i = 0; i < ws.length; i += 7) {   // a dictated run-on lights up a stretch at a time
            var piece = ws.slice(i, i + 7).join(" "), el = h("span", "", piece + " ");
            rows.push({ el: el, key: " " + tokenize(piece).slice(0, 4).join(" ") + " ", on: false });
            line.appendChild(el);
          }
          box.appendChild(line);
        });
      }
      body.appendChild(btn("Cancel", "", "org-cancel", function () {
        if (ctrl) { try { ctrl.abort(); } catch (e) {} }
        ctrl = null;
        showChooser();
      }));
      body.appendChild(box);
      var t0 = Date.now(), last = t0, quiet = 0, local = ctrl, oneShot = false;
      (function tick() {
        if (closed || ctrl !== local || secs.stopped) return;
        var now = Date.now(), s = Math.round((now - t0) / 1000);
        quiet += Math.min(now - last, 2000);   // a phone asleep in his pocket is not Claude being slow
        last = now;
        if (quiet >= (oneShot ? ONE_SHOT_GIVE_UP_MS : GIVE_UP_MS)) {
          ctrl = null;
          if (local) { try { local.abort(); } catch (e) {} }
          return showError("Claude took too long, so this stopped. Your note is unchanged." + (oneShot ? "" : " If a box asked for permission, choose Allow, then try again."));
        }
        if (s > 1) secs.textContent = s + " sec" + (quiet >= (oneShot ? ONE_SHOT_SLOW_MS : SLOW_MS) ? ". Slower than usual. You can wait or cancel." : "");
        if (typeof setTimeout === "function") { var id = setTimeout(tick, 1000); if (id && id.unref) id.unref(); }
      })();
      return {
        stop: function () { secs.stopped = true; },
        oneShot: function (yes) { oneShot = yes; },
        onText: function (u) {
          if (closed || ctrl !== local || !u || typeof u.text !== "string") return;
          quiet = 0;
          var got = " " + tokenize(u.text).join(" ") + " ", n = 0;
          rows.forEach(function (r) {
            if (!r.on && got.indexOf(r.key) >= 0) { r.on = true; r.el.className += " is-in"; }
            if (r.on) n++;
          });
          if (n) head.textContent = "Placing your words\u2026 " + Math.round(100 * n / rows.length) + "%";
        },
      };
    }

    function showError(msg) {
      clear(body);
      body.appendChild(h("p", "org-note org-error", msg));
      var row = h("div", "org-actions");
      if (!declined && mode) row.appendChild(btn("Try again", "", "org-retry", function () { run(mode); }));
      row.appendChild(btn("Back", "", "org-back", function () { showChooser(); }));
      body.appendChild(row);
    }

    function run(m) {
      mode = m;
      var local = typeof AbortController !== "undefined" ? new AbortController() : null;
      ctrl = local;
      var wait = showRunning(m);
      var frame = m === "framework" || m === "videos";
      var prompt = m === "hooks" ? hooksPrompt(source) : frame ? BC.framework.prompt(source, multi) : arrangePrompt(m, source, multi);
      callClaude(prompt, local ? local.signal : undefined, wait.onText, wait.oneShot).then(function (text) {
        wait.stop();
        if (closed || ctrl !== local) return;
        var parsed = frame ? BC.framework.parse(text) : parseJson(text);
        if (m === "hooks") {
          var hooks = parsed && Array.isArray(parsed.hooks) ? parsed.hooks.filter(function (x) { return typeof x === "string" && x.trim(); }) : [];
          if (!hooks.length) return showError("Claude's answer didn't come back clean. Try again.");
          return showHooks(hooks.slice(0, 3).map(function (x) { return x.trim(); }));
        }
        if (frame) {
          var fw = BC.framework.build(notes.map(function (n) { return BC.framework.marked(n.text); }).join("\n" + SOURCE_MARKER + "\n"), parsed);
          // every line set aside: a list of video ideas or shot notes, nothing he'd say to camera yet
          if (!fw && parsed && ["hook", "strategies", "micro_tactics", "stories", "cta"].every(function (k) { return Array.isArray(parsed[k]) && !parsed[k].length; }) && Array.isArray(parsed.left_out) && parsed.left_out.length) return showError("Nothing to sort yet. Claude read every line here as a note to yourself about the video, not something you\u2019d say in it.");
          return fw ? showFramework(fw, m) : showError("Claude's answer didn't come back clean. Try again.");
        }
        var res = buildResult(source, parsed);
        if (!res || !res.sections.length) return showError("Claude's answer didn't come back clean. Try again.");
        showResult(res, m);
      }).catch(function (err) {
        wait.stop();
        if (closed || ctrl !== local) return;
        if (err && (err.name === "AbortError" || err.code === "cancelled")) return;
        if (err && err.code === "not_granted") declined = true;
        showError(errorMessage(err));
      });
    }

    function showHooks(hooks) {
      clear(body);
      body.appendChild(h("h3", "org-heading", "Claude's drafts. Hooks only; the script under them is yours."));
      var noteId = notes[0].id;
      hooks.forEach(function (hook) {
        var card = h("div", "org-hook");
        card.appendChild(h("span", "org-tag", "Claude's draft"));
        card.appendChild(h("p", "org-hook-text", hook));
        var put = btn("Put at top of note", "", null, function () {
          BC.ui.flushEditor();
          var cur = BC.store.get(noteId);
          if (!cur) return;
          var prefix = hook + "\n";
          var before = cur.text || "";
          BC.store.update(noteId, { text: before ? prefix + before : hook });
          BC.ui.openNote(noteId);
          put.disabled = true;
          put.textContent = "Added";
          BC.ui.toast("Hook added at the top.", {
            actionLabel: "Undo",
            onAction: function () {
              var now = BC.store.get(noteId);
              if (!now) return;
              if ((now.text || "").indexOf(prefix) === 0) BC.store.update(noteId, { text: now.text.slice(prefix.length) });
              else if (now.text === hook) BC.store.update(noteId, { text: "" });
            },
          });
        });
        card.appendChild(put);
        body.appendChild(card);
      });
      var row = h("div", "org-actions");
      row.appendChild(btn("Try again", "", "org-retry", function () { run("hooks"); }));
      row.appendChild(btn("Discard", "", "org-discard", function () { panel.close(); }));
      body.appendChild(row);
    }

    function savedToast(shelf) {
      var from = [];
      notes.forEach(function (n) { var nm = SHELF[n.shelf] || "Thoughts"; if (from.indexOf(nm) < 0) from.push(nm); });
      BC.ui.toast("Saved to " + SHELF[shelf] + ". Your original" + (multi ? "s are" : " is") + " untouched in " + from.join(" and ") + ".");
    }

    // Framework mode: the screen and the saved text live in framework.js; saving always makes a new note
    // (Videos: one new script per video)
    function showFramework(fw, m) {
      BC.framework.show(fw, {
        body: body, h: h, btn: btn, clear: clear, view: m,
        // jobs: {id, text, before: {text, note} or null}. Gives back {job id: note id}.
        onSaveVideos: function (jobs, all, undone) {
          var ids = {}, made = [], changed = [];
          // made last to first, so the list shows them in the order they were on screen
          jobs.slice().reverse().forEach(function (j) {
            var old = j.before && BC.store.get(j.before.note);
            if (old && !old.deleted && old.text === j.before.text) {
              ids[j.id] = old.id;
              changed.push({ id: old.id, was: j.before.text, now: j.text });
              BC.store.update(old.id, { text: j.text });
            } else {
              ids[j.id] = BC.store.create({ shelf: "scripts", text: j.text, origin: { ids: notes.map(function (n) { return n.id; }), mode: "video" } }).id;
              made.push(ids[j.id]);
            }
          });
          if (all) { panel.close(); if (BC.ui.openShelf) BC.ui.openShelf("scripts"); }
          BC.ui.toast(jobs.length > 1 ? jobs.length + " scripts saved to Scripts." : made.length ? "Script saved to Scripts." : "Script updated in Scripts.", {
            actionLabel: "Undo",
            onAction: function () {
              made.forEach(function (id) { BC.store.remove(id); });
              changed.forEach(function (c) { var n = BC.store.get(c.id); if (n && n.text === c.now) BC.store.update(c.id, { text: c.was }); });
              if (undone) undone();
            },
          });
          return ids;
        },
        onSave: function (text) {
          var note = BC.store.create({ shelf: "outlines", text: text, origin: { ids: notes.map(function (n) { return n.id; }), mode: "framework" } });
          BC.ui.openNote(note.id);
          panel.close();
          savedToast("outlines");
        },
        onRetry: function () { run(m); },
        onDiscard: function () { panel.close(); },
      });
    }

    function showResult(res, m) {
      // working copy: lines get keep/removed state
      res.sections.forEach(function (s) {
        s.lines.forEach(function (l) { l.keep = l.kind !== "changed"; });
      });

      function keptSections() {
        return res.sections
          .map(function (s) { return { part: s.part, storyPart: s.storyPart, link: s.link, blank: !!s.blank && !s.lines.length, label: s.label, lines: s.lines.filter(function (l) { return l.keep; }).map(function (l) { return l.text; }) }; })
          .filter(function (s) { return s.lines.length || s.blank; });
      }

      // an emptied hook or end stays as a blank (still his to write); an emptied middle group goes
      function dropOrBlank(si) {
        var sec = res.sections[si];
        var middles = res.sections.filter(function (x) { return x.part === "middle"; }).length;
        if (sec.storyPart) sec.blank = true;
        else if (sec.part === "hook" || sec.part === "end" || (sec.part === "middle" && middles === 1)) { sec.blank = true; if (sec.part === "middle") sec.label = "Middle"; }
        else res.sections.splice(si, 1);
      }
      var BRIDGE_MARK = "bridge: still to write";
      function blankMark(sec) { return "[" + (sec.storyPart ? "story, " + STORY_PARTS[sec.storyPart] : sec.label) + ": still to write]"; }

      function move(si, li, dir) {
        var from = res.sections[si];
        var line = from.lines[li];
        var ti = li + dir;
        if (ti >= 0 && ti < from.lines.length) {
          from.lines.splice(li, 1);
          from.lines.splice(ti, 0, line);
        } else {
          var ns = si + dir;
          if (ns < 0 || ns >= res.sections.length) return;
          from.lines.splice(li, 1);
          var to = res.sections[ns];
          if (dir > 0) to.lines.unshift(line); else to.lines.push(line);
          if (!from.lines.length) dropOrBlank(si);
        }
        render();
      }

      function save() {
        var kept = keptSections();
        var seams = seamsOf(kept.map(function (s) { return { part: s.part, storyPart: s.storyPart, link: s.link, lines: s.lines }; }));
        // a missing bridge goes at the END of the section before the seam (after its lines and a blank line, right
        // before the next heading), with no brackets, so he types over it in place (Paul, 2026-12-09)
        kept.forEach(function (s, i) { if (seams[i] && seams[i].bare) kept[i - 1].bridgeAfter = true; });
        function bodyOf(s) { return (s.lines.length ? s.lines.join("\n") : blankMark(s)) + (s.bridgeAfter ? "\n\n" + BRIDGE_MARK : ""); }
        if (!kept.some(function (s) { return s.lines.length; })) { BC.ui.toast("Nothing to save."); return; }
        var text, shelf;
        if (m === "outline") {
          shelf = "outlines";
          text = kept.map(function (s) { return "# " + s.label + "\n" + bodyOf(s); }).join("\n\n");
        } else {
          shelf = "scripts";
          text = kept.map(bodyOf).join("\n\n");
        }
        var note = BC.store.create({ shelf: shelf, text: text, origin: { ids: notes.map(function (n) { return n.id; }), mode: m === "outline" ? "outline" : "script" } });
        BC.ui.openNote(note.id);
        panel.close();
        savedToast(shelf);
      }

      var openLine = null, justOpened = false;   // the one line whose tools are showing

      function render() {
        clear(body);
        var legend = h("p", "org-legend");
        legend.appendChild(h("span", "org-lg-yours", "Your words"));
        legend.appendChild(document.createTextNode(" · "));
        legend.appendChild(h("span", "org-lg-trim", "Trimmed (words cut)"));
        legend.appendChild(document.createTextNode(" · "));
        legend.appendChild(h("span", "org-lg-changed", "Changed by Claude (dropped unless you keep it)"));
        body.appendChild(legend);

        var middleShown = false;
        var seams = seamsOf(res.sections.map(function (s) {
          return { part: s.part, storyPart: s.storyPart, link: s.link, lines: s.lines.filter(function (l) { return l.keep; }) };
        }));
        res.sections.forEach(function (sec, si) {
          var seam = seams[si];
          if (seam && seam.bare) {
            var sr = h("div", "org-seam");
            sr.appendChild(h("span", "org-seam-head", "Bridge: still yours to write. "));
            sr.appendChild(document.createTextNode(SEAM_SAYS[seam.style] + " Options: " + BRIDGE_OPTIONS[seam.style].join(" · ")));
            body.appendChild(sr);
          }
          if (sec.part === "middle" && !middleShown) {
            middleShown = true;
            if (sec.lines.length) body.appendChild(h("h4", "org-part", "Middle"));
          }
          var box = h("div", "org-section" + (sec.part === "hook" || sec.part === "end" ? " org-section-part" : ""));
          var head = h("div", "org-section-head");
          head.appendChild(h("span", "org-label", sec.label || "Untitled"));
          if ((sec.part === "middle" && (sec.lines.length || sec.storyPart)) || !sec.part) {
            head.appendChild(h("span", "org-tag", sec.storyPart ? "story · " + STORY_PARTS[sec.storyPart] : sec.shape ? sec.shape + " · label" : "label"));
          }
          box.appendChild(head);
          if (!sec.lines.length && sec.blank) {
            box.appendChild(h("p", "org-blank", sec.part === "hook"
              ? "Blank. None of your lines calls out who this is for. Still yours to write."
              : sec.part === "end"
                ? "Blank. None of your lines lands it. Still yours to write."
                : sec.storyPart
                ? "Blank. This part of the story (" + STORY_HINT[sec.storyPart] + ") isn't in your note yet."
                : "Blank. Nothing here yet: your story, list or steps. Still yours to write."));
          }
          sec.lines.forEach(function (line, li) {
            var row = h("div", "org-line org-line-" + line.kind + (line.kind === "changed" && !line.keep ? " org-dropped" : ""));
            var txt = h("span", "org-line-text");
            if (line.parts) {
              line.parts.forEach(function (p) {
                if (p.bad) txt.appendChild(h("span", "org-bad", p.t));
                else txt.appendChild(document.createTextNode(p.t));
              });
            } else {
              txt.textContent = line.text;
            }
            if (line.reason) txt.appendChild(h("span", "org-reason", " (" + line.reason + ")"));
            if (line.cut && line.kind === "trimmed") {
              var cutRow = h("span", "org-cut", "cut: ");
              cutRow.appendChild(h("s", "org-cut-words", line.cut));
              txt.appendChild(cutRow);
            }
            row.appendChild(txt);
            var side = h("span", "org-line-side");
            if (line.kind === "trimmed") side.appendChild(h("span", "org-trim-word", "trimmed"));
            if (line.kind === "changed") {
              var keep = btn(line.keep ? "Kept" : "Keep", "org-small", null, function () { line.keep = !line.keep; render(); });
              keep.setAttribute("aria-pressed", line.keep ? "true" : "false");
              side.appendChild(keep);
            }
            var open = openLine === line;
            var more = btn("\u22ef", "org-small org-icon org-more", null, function () { openLine = open ? null : line; justOpened = !open; render(); });
            more.setAttribute("aria-label", "Move or remove this line");
            more.setAttribute("aria-expanded", open ? "true" : "false");
            side.appendChild(more);
            row.appendChild(side);
            box.appendChild(row);
            if (open) {
              var tools = h("div", "org-tools");
              tools.appendChild(btn("\u2191 Up", "org-small", null, function () { move(si, li, -1); })).setAttribute("aria-label", "Move up");
              tools.appendChild(btn("\u2193 Down", "org-small", null, function () { move(si, li, 1); })).setAttribute("aria-label", "Move down");
              tools.appendChild(btn("Remove", "org-small", null, function () {
                sec.lines.splice(li, 1);
                openLine = null;
                if (!sec.lines.length) dropOrBlank(si);
                render();
              })).setAttribute("aria-label", "Remove line");
              box.appendChild(tools);
              if (justOpened && BC.motion) BC.motion.grow(tools);
              justOpened = false;
            }
          });
          body.appendChild(box);
        });

        if (res.leftOut.length) {
          var lo = h("div", "org-leftout");
          lo.appendChild(h("h4", "org-lo-head", "Left out (still in your original)"));
          var ul = h("ul", "org-lo-list");
          res.leftOut.forEach(function (it) {
            var li = h("li", "", it.text);
            if (it.auto) li.appendChild(h("span", "org-tag", "found missing by the check"));
            ul.appendChild(li);
          });
          lo.appendChild(ul);
          body.appendChild(lo);
        }

        var bar = h("div", "org-bar");
        bar.appendChild(btn(m === "outline" ? "Save as outline" : "Save as script", "org-btn-gold", "org-save", save));
        bar.appendChild(btn("Try again", "", "org-retry", function () { run(m); }));
        bar.appendChild(btn("Discard", "", "org-discard", function () { panel.close(); }));
        body.appendChild(bar);
      }
      render();
    }

    showChooser();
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
    var n = BC.store.get(note.id) || note;
    var text = n.text || "";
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
    description: "Claude reorders your words",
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
