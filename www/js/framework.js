/* Organize, "Framework" mode: pulls a messy note apart, tags each line, orders it, and lets Paul attach the
   loose micro tactics and stories. Plain ES2019 script; loads after organize.js and uses its word check as is.
   Rule: Claude only SPLITS, TAGS, ORDERS, LABELS and SUGGESTS. Every line shown is checked against his note by
   BC.organizeCheck.buildResult (the same check the other modes use); anything dropped is listed. */
(function () {
  "use strict";

  var root = typeof window !== "undefined" ? window : this;
  var BC = root.BC;
  var C = BC && BC.organizeCheck;
  if (!C) {
    if (typeof console !== "undefined") console.warn("framework.js: organize.js is missing; Framework mode is off.");
    return;
  }

  /* ---------- what the tags mean ----------
     "means" is Paul's own wording (2026-12-19, the same four levels as framework-tree/RULES.md). The examples are
     Claude's, there to show the kind of line; swap one here and nothing else needs to change. */
  var DEFINITIONS = {
    philosophy: { means: "what I believe about training and why" },
    strategy: { means: "the broad approach that follows from a philosophy", example: "Easy days exist so the hard days can be hard." },
    tactic: { means: "a specific method that carries out a strategy", example: "Run your easy days slow enough to talk." },
    micro: { means: "the small, exact detail of how a tactic is done", example: "Say one full sentence out loud every mile." },
  };
  var NAMES = { hook: "Hook", strategy: "Strategy", tactic: "Tactic", micro: "Micro tactic", story: "Story", cta: "CTA" };

  var BESIDE = { about: true, around: true, roughly: true, approximately: true, almost: true, some: true, many: true };

  // Same pace as the teleprompter's starting speed (8 on its dial), so the two numbers agree.
  var WORDS_PER_MINUTE = 134;

  function prompt(text, multi) {
    var d = DEFINITIONS;
    text = clean(text);
    return (
      "You are sorting a running coach's own messy notes into a framework for him. You may only SPLIT, TAG, ORDER, LABEL and SUGGEST. He speaks from words he wrote himself, so his wording must survive untouched.\n\n" +
      "Rules:\n" +
      "1. Every line you return must be copied from his notes word for word. Never add a word, swap a word, fix grammar or spelling, or merge two lines into a new sentence.\n" +
      "2. Split a long run-on into separate lines at natural breaks when its parts have different tags. When you split, the only words you may drop are bare fillers at the very start or end of a line (\"and\", \"like\", \"you know\", \"okay\", \"um\"). Keep his bridge words (\"but\", \"because\", \"so\", \"first thing\") and his hedges (\"I think\", \"maybe\", \"most\", \"usually\", \"if\", \"unless\") on the line they belong to. A line that leans on the one before it (\"that\", \"which\", \"it\", \"but\", \"or\") stays right after it, in the same item. \"Or they...\" answers the line it followed: keep the two together, and if you can't, make neither one the hook. So does a short sentence that limits, finishes or takes back the one before it (\"Not always but usually.\", \"Way too much.\", \"That's not optional.\"): place both, one after the other. If you split one sentence, its pieces stay next to each other in the same list, in his order. When you can't keep the pieces together, don't split.\n" +
      "3. Each line gets exactly one tag and appears exactly once. Never return the same line twice.\n" +
      "4. The tags:\n" +
      "   - hook: the one or two lines that grab the right runner, by calling out who this is for or naming a problem that runner has.\n" +
      "   - strategy: " + d.strategy.means + ". Example of the kind of line: \"" + d.strategy.example + "\" (A philosophy is \"" + d.philosophy.means + "\". It has no tag of its own: a line that states one goes first in the lines of the strategy that follows from it.)\n" +
      "   - tactic: " + d.tactic.means + ". Example: \"" + d.tactic.example + "\"\n" +
      "   - micro tactic: " + d.micro.means + ". Example: \"" + d.micro.example + "\"\n" +
      "   - story: something that happened to a runner, a group or him (a race, a day, a season). Keep its lines together, in the order he told them.\n" +
      "   - cta: what he asks the viewer to do next (comment, follow, send it to someone, sign up, try it this week).\n" +
      "   To tell the levels apart, ask his line \"why?\" and \"how?\". Why moves you up a level: the line that answers why he does a tactic is its strategy. How moves you down: the line that says exactly how a tactic is done is its micro tactic.\n" +
      "   The examples only show the kind of line. They are not his words: never return them.\n" +
      "5. ORDER: the hook, then each strategy with the tactics that carry it out under it, then the cta. A tactic goes under the strategy that is his reason for it, not one that only shares its topic. Put strategies and tactics in the order a runner would need them; when two orders work equally well, keep his.\n" +
      "6. A tactic with no strategy line of his goes under a strategy whose \"lines\" is []. Never write the missing strategy. If he has no hook or no cta, return [] for it.\n" +
      "7. Micro tactics and stories are NOT placed under a tactic. Return each one in its own list, and in \"fits\" give the ids of the tactics it could attach to, best first, three at most. Suggest only a tactic it truly helps or proves. If none fits, return []. \n" +
      "8. LABELS: give each strategy and each tactic a label of 2 to 5 words in sentence case, plain words he would use. Labels are yours; the lines are his. Give every strategy its own id (\"s1\", \"s2\") and every tactic its own id (\"t1\", \"t2\").\n" +
      "9. Lose nothing. Place every line of his that says something about the topic, even when it is an aside or a second topic. Only a line that repeats one you placed, or a note to himself about the video, may stay out, and it goes in \"left_out\", word for word.\n" +
      "10. VIDEOS: in \"videos\", say how he would film this note, by what each part is for. One video makes one point a runner can use. Each has a label (same rule as above) and \"of\": the ids it is made from, in the order he would say them out loud: a line that brings up a subject (\"also want to talk about shoes\") comes before any line that already assumes it. A tactic with enough of his words to stand by itself is its own video. Tactics that are only a few words each, or that only work as a list, belong together in one. A strategy with no tactics, and enough to say, is its own video. If the note is plainly one video, return one. Every strategy and tactic is in at least one video. In \"hook\" give the numbers of his hook lines (1 for the first) that would open this video for the right runner, or [] when none is about it.\n" +
      "11. No intro, no transitions, no summary, no advice, no new sentences of any kind.\n\n" +
      "Answer with one JSON object only, no code fence, nothing before or after it, and no second version:\n" +
      "{\"hook\":[\"...\"],\"strategies\":[{\"id\":\"s1\",\"label\":\"...\",\"lines\":[\"...\"],\"tactics\":[{\"id\":\"t1\",\"label\":\"...\",\"lines\":[\"...\"]}]}],\"micro_tactics\":[{\"lines\":[\"...\"],\"fits\":[\"t1\"]}],\"stories\":[{\"lines\":[\"...\"],\"fits\":[\"t1\"]}],\"cta\":[\"...\"],\"videos\":[{\"label\":\"...\",\"of\":[\"s1\",\"t1\"],\"hook\":[1]}],\"left_out\":[\"...\"]}\n\n" +
      (multi ? "The line \"" + C.SOURCE_MARKER + "\" only separates different notes. It is not his words: never return it.\n\n" : "") +
      "HIS NOTES:\n<<<\n" + text + "\n>>>"
    );
  }

  /* ---------- building the framework (pure, unit tested) ---------- */

  function list(x) { return Array.isArray(x) ? x : []; }
  // Claude sometimes answers, then writes "Corrected answer:" and answers again. The last whole answer is the one it
  // means; it goes through the same check as any other.
  function parse(text) {
    var one = C.parseJson(text);
    if (one || typeof text !== "string") return one;
    var last = null, depth = 0, start = -1, inside = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (inside) { if (ch === "\\") i++; else if (ch === '"') inside = false; continue; }
      if (ch === '"' && depth) inside = true;
      else if (ch === "{") { if (!depth++) start = i; }
      else if (ch === "}" && depth && !--depth) {
        try { var x = JSON.parse(text.slice(start, i + 1)); if (x && Array.isArray(x.strategies)) last = x; } catch (e) { /* not a whole answer */ }
      }
    }
    return last;
  }
  // His note with its headings and bullets still marked, for build(): what stood under which heading matters there.
  // Claude gets the plain words. List numbers become bullets, so "1" is never one of his words.
  function marked(text) {
    if (!BC.lines || !BC.lines.parse) return String(text || "");
    var pre = { title: "# ", heading: "## ", subheading: "### ", bullet: "- ", dash: "- ", number: "- " };
    return BC.lines.parse(text || "").map(function (l) { return l.t.trim() ? (pre[l.s] || "") + l.t : ""; }).join("\n");
  }
  function str(x) { return typeof x === "string" ? x.trim() : ""; }
  // A label is Claude's, so it must never be able to pass for his words: one line, at most 5 words and 48
  // characters, no heading or bracket marks, and never the "next note" marker. Anything longer isn't a label.
  function labelOf(x) {
    var t = str(x);
    if (/[\r\n\u2028\u2029\u0085\v\f]/.test(t) || /next note/i.test(t)) return "";
    t = t.replace(/[\[\]"\u201c\u201d`]/g, "").replace(/^[#\-*\s]+/, "").replace(/\s+/g, " ").trim();
    return t.length > 48 || t.split(" ").length > 5 ? "" : t;
  }
  // Notes this app arranged before carry its own tags and reminders. They aren't his words, so Claude never sees
  // them and the check never counts them.
  var OWN_LINE = /^\s*(?:#\s+(?:(?:hook|cta)|(?:strategy|tactic)(?::.*)?|(?:micro tactic|story)(?: \(loose, not attached\))?)|\[[^\]]*(?:still to write|goes here too)\]|\[?bridge: still to write\]?)\s*$/i;
  function clean(source) {
    return String(source == null ? "" : source).split("\n").filter(function (l) { return !OWN_LINE.test(l); }).join("\n");
  }
  // what clean() took out, so even that is shown to him and never vanishes
  function skippedIn(source) {
    return String(source == null ? "" : source).split("\n").filter(function (l) { return OWN_LINE.test(l); }).map(function (l) { return l.trim(); });
  }
  // the bare fillers the instructions let Claude drop when it splits a run-on; listed together on one short line
  var FILLER_RUN = /^(?:and|like|um|uh|okay|ok|yeah|you know)(?: (?:and|like|um|uh|okay|ok|yeah|you know))*$/;

  // Hedges the shared list doesn't carry, for this mode only.
  var HEDGES = { perhaps: true, guess: true, mostly: true, ish: true, supposedly: true, hopefully: true, rarely: true, hardly: true, seldom: true };
  function isHedge(tokens, i) {
    var w = tokens[i];
    if (w === "think" && tokens[i + 1] === "about") return false;
    return C.isGuardWord(w) || !!HEDGES[w] || (w === "so" && tokens[i - 1] === "or") || (w === "less" && tokens[i - 1] === "or");
  }
  // A sentence of his that qualifies the one beside it: made only of hedging words ("Or so." "Not always, I'd say."),
  // or opening with a condition or a hedge ("Unless it's hot." "Only in winter." "Most of the time, at least.").
  var SCRAP_WORDS = /^(?:or|so|i|i'd|say|it|that|that's|this|but|and|a|lot|of|the|time|always|every|everyone|everybody|day|days|for|me|us|at|least|more|less|be|could|would|give|take|sure|really|all|on|in|my|opinion|well|then|just|ever|people|runners|kids|you|is|do|does)$/;
  var CONDITION = /^(?:not|never|unless|except|only|if|when|whenever|until|till|while|without|depending|depends|provided|assuming|though|although|once|as long|at least|as far|in case|for some)\b/;
  function qualifier(tokens, a, b, text) {
    var hedge = false, only = b - a < 8, i = a;
    for (var k = a; k <= b; k++) { if (isHedge(tokens, k)) hedge = true; else if (!SCRAP_WORDS.test(tokens[k])) only = false; }
    if (only && hedge) return "scrap";
    while (i < b && /^(?:and|but|or|so|well|also|just|then|i|it)$/.test(tokens[i])) i++;
    var opens = tokens.slice(i, i + 3).join(" ");
    if (!CONDITION.test(opens) && !isHedge(tokens, i)) return "";
    // "If you're hurt, stop." stands on its own; "If legs ok." doesn't
    if (/^(?:if|when|whenever|once|until|while|unless|as long|in case)\b/.test(opens) && /,\s*\S+\s+\S|,\s*\p{L}+[.!]?$/u.test(text)) return "";
    // "Some running every day is usually better." opens on a hedge but says something of its own
    return CONDITION.test(opens) ? "condition" : "hedged";
  }

  // Spoken lead-ins: dropping these in front of a line takes nothing from it.
  var LEAD_IN = /^(?:(?:and|also|so|then|um|uh|oh|okay|ok|yeah|alright|hey guys|hey|like|well|look|honestly|anyway|you know|i mean|the thing is|the (?:first|main|big|other|next|last) thing is) ?)+$/;

  // Which sentence each of his words sits in. The shared check breaks on every full stop, which cuts "a.m." and
  // "1. Comment" in half; here a stop only counts with a space after it, and not after a list number or an initial.
  function sentencesOf(src, ts) {
    var out = [], n = 0, carried = false, began = false;
    ts.pos.forEach(function (p, i) {
      if (i) {
        var prev = ts.pos[i - 1], gap = src.slice(prev.e, p.s), lineStart = src.lastIndexOf("\n", prev.s - 1) + 1;
        var number = /^\d+$/.test(ts.tokens[i - 1]) && /^[\s\-*\u2022(]*$/.test(src.slice(lineStart, prev.s)) && /^[.)]/.test(gap);
        var initial = prev.e - prev.s === 1 && src.charAt(prev.s - 1) === ".";
        var word = ts.tokens[i - 1], next = src.slice(p.s, p.s + 1), low = next !== next.toUpperCase();
        // "Run 6 mi. easy": a stop after a short form doesn't end his sentence
        var short = /^\./.test(gap) && (/^(?:dr|mr|mrs|ms|st|vs|approx|e\.g|i\.e)$/.test(word) || (/^(?:mi|min|mins|sec|secs|hr|hrs|km|ft|yd|yds|lb|lbs|etc|avg|max|reps)$/.test(word) && (low || /\d/.test(next))));
        if (gap.indexOf("\n") >= 0) {
          // A sentence can run on to the next line. It does when the line has no closing mark, there is no blank line
          // or bullet between, and the next one starts in lower case after a line that started with a capital, or
          // starts on a word that only carries a sentence on.
          var start = /^[\s\-*\u2022("\u201c]*(\S)/.exec(src.slice(lineStart)), capital = start && start[1] !== start[1].toLowerCase();
          if (carried) capital = began;   // a third line follows the line the sentence began on
          began = capital;
          carried = /^[,;\u2014\u2013)"\u201d ]*\n[ \t]*$/.test(gap) && !/^\s*:/.test(src.slice(p.e)) && (!low ? /^(?:is|isn't|are|aren't|was|wasn't|were|which|because|unless|according|said|says)$/.test(ts.tokens[i]) : capital ||
            /^(?:is|isn't|are|aren't|was|wasn't|were|and|but|because|that|which|who|to|of|for|in|on|with|at|if|unless|when|until|only|not|or|than|as|by|from|so|said|says|according|has|have|had|will|would|does|did|makes|made)$/.test(ts.tokens[i]));
          if (!carried) n++;
        } else if ((/[.?!\u2026][^\s]*\s/.test(gap) && !number && !initial && !short && !(low && /^(?:\.{2,}|\u2026)/.test(gap)))) n++;
      }
      out.push(n);
    });
    return out;
  }
  function onlyText(x) { return list(x).filter(function (t) { return typeof t === "string" && t.trim(); }); }

  // Claude's answer -> {hook, strategies:[{label, lines, tactics:[{key,label,lines}]}], loose:[...], cta, leftOut}.
  // Returns null when the shape is wrong or none of his lines were placed.
  function build(source, parsed) {
    // where each later note starts, when several are organized together
    var cuts = [], soFar = 0;
    clean(source).split("\n").forEach(function (line) { if (C.stripMarkers(line) === "" && line !== "") cuts.push(soFar); else soFar += line.length + 1; });
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.strategies)) return null;

    var skipped = skippedIn(source);
    source = clean(source);

    // No line twice: one that only repeats words an earlier line already placed is taken out here. Any word that
    // loses its place this way is then listed by the check below, so nothing goes quietly.
    var src = C.stripMarkers(source), ts = C.tokenizeSentences(src);
    var used = [], none = Object.create(null), sent = sentencesOf(src, ts);
    // a gap in the numbering between two notes, so the last sentence of one is no neighbour of the next one's first
    cuts.forEach(function (c) { var bump = 0; for (var x = 0; x < sent.length; x++) if (ts.pos[x].s >= c) { if (!bump) bump = x && sent[x] === sent[x - 1] ? 2 : 1; sent[x] += bump; } });
    function once(lines) {
      var out = [];
      onlyText(lines).forEach(function (t) {
        t = t.replace(/\s+/g, " ").trim();
        var c = C.classifyLine(C.tokenize(t), ts.tokens, none, ts.sent, used);
        // a list number or bullet the app doesn't send to Claude is formatting, not a changed word
        var bare = t.replace(/^(?:\d+[.)]|[-*\u2022])\s+/, "");
        if (c.kind === "changed" && bare !== t) {
          var again2 = C.classifyLine(C.tokenize(bare), ts.tokens, none, ts.sent, used);
          if (again2.kind === "yours" || again2.kind === "trimmed") { c = again2; t = bare; }
        }
        if (c.kind !== "yours" && c.kind !== "trimmed") { out.push({ text: t }); return; }   // the check deals with these
        var again = c.positions.filter(function (p) { return used[p]; }).length;
        if (again * 2 >= c.positions.length) return;
        c.positions.forEach(function (p) { used[p] = true; });
        if (c.kind === "trimmed") {
          // words cut from inside one sentence is a trim; cut across two of them is a new sentence
          var joined = sent[c.positions[0]] !== sent[c.positions[c.positions.length - 1]];
          var soft = c.cut.filter(function (p) { return isHedge(ts.tokens, p); }).map(function (p) { return ts.tokens[p]; });
          out.push({ text: t, at: c.positions, held: joined ? "joined from separate lines" : soft.length ? "cut \u201c" + soft.join("\u201d, \u201c") + "\u201d" : "" });
          return;
        }
        // two of his lines returned as one go back to being two lines
        var from = 0;
        c.positions.forEach(function (p, i) {
          var next = c.positions[i + 1];
          if (next !== undefined && src.slice(ts.pos[p].e, ts.pos[next].s).indexOf("\n") < 0) return;
          var at = c.positions.slice(from, i + 1);
          out.push({ text: exact(at, t), at: at });
          from = i + 1;
        });
      });
      return out;
    }
    // his line exactly as he typed it: his capitals, closing punctuation, symbols and emoji, not Claude's
    function exact(at, t) {
      var first = at[0], last = at[at.length - 1], a = ts.pos[first].s, b = ts.pos[last].e;
      var before = src.slice(first ? ts.pos[first - 1].e : 0, a), after = src.slice(b, last + 1 < ts.pos.length ? ts.pos[last + 1].s : src.length);
      var lineEnds = after.indexOf("\n") >= 0 || last + 1 === ts.pos.length;
      before = before.slice(before.lastIndexOf("\n") + 1);
      after = after.split("\n")[0];
      var lead = /\p{Extended_Pictographic}/u.test(before) ? before.replace(/^[\s\-*\u2022]+/, "") : (/(?:["\u201c'\u2018($~+@#[{`]|[<\u2264\u2265~]\s?|^[\s\-*\u2022]*\+\s?|(?:^|\s)[-=]{0,2}>\s?)*$/.exec(before) || [""])[0].replace(/^\s+/, "");
      var tail = lineEnds ? after
        : /\s/.test(after) ? (/^\S*(?:\s+[\p{Extended_Pictographic}\u200d\ufe0f]+[.?!]*)*/u.exec(after) || [""])[0]
        : (/^[.?!\u2026%)"\u201d'\u2019]*/.exec(after) || [""])[0];
      tail = tail.replace(/\s+$/, "");
      if (!lineEnds && !/[,;:\u2014\u2013-]$/.test(t)) tail = tail.replace(/[,;:\u2014\u2013-]+$/, "");
      return lead + src.slice(a, b) + tail;
    }
    // The shared check catches a "not" or "most" cut from the middle of a line. This catches one cut from either
    // end: words of the same sentence, next to this line, that no line carries, or that were split off into a
    // scrap of their own ("I think") somewhere else. owner[i] = the line that carries word i.
    var owner = [];
    function scrap(it) {
      return it.at.length <= 4 && it.at.some(function (p) { return isHedge(ts.tokens, p); }) &&
        (sent[it.at[0] - 1] === sent[it.at[0]] || sent[it.at[it.at.length - 1] + 1] === sent[it.at[0]]);
    }
    function nextTo(a, b) { return a.slot === b.slot && Math.abs(a.n - b.n) === 1; }
    // Words that turn the claim beside them around: dropping them always holds that claim back.
    var REVERSAL = /^(?:myth|myths|lie|lies|lying|wrong|worst|false|untrue|nonsense|bogus|garbage|bs|baloney|disagree|mistake|opposite|terrible|horrible|awful|stupid|dumb|ridiculous|backwards|overrated)$/;
    function reverses(a, b) { for (var x = a; x <= b; x++) if (!ts.head[x] && REVERSAL.test(ts.tokens[x])) return true; return false; }
    // "... is wrong and honestly | the fix is ...": an "and" or "so" right before the line starts a new thought
    function newThought(first) {
      return /^(?:and|so)$/.test(ts.tokens[first - 1]) || (/^(?:and|so)$/.test(ts.tokens[first - 2]) && /^(?:then|honestly|also|now|um|uh|like|really|basically)$/.test(ts.tokens[first - 1]));
    }
    // a few words Claude put somewhere else doesn't hide what comes after it from the line before it
    function stray(x, it) { var o = owner[x]; return !!o && o !== it && o.at.length <= 5 && !nextTo(o, it); }
    // His sentences, start and end word, and what kind each is.
    var range = [];
    for (var gi = 0, gj; gi < sent.length; gi = gj) {
      for (gj = gi; gj < sent.length && sent[gj] === sent[gi]; gj++);
      range[sent[gi]] = { a: gi, b: gj - 1, n: gj - gi, kind: qualifier(ts.tokens, gi, gj - 1, src.slice(ts.pos[gi].s, ts.pos[gj - 1].e)) };
    }
    function sameLine(x, y) { return src.slice(ts.pos[x.b].e, ts.pos[y.a].s).indexOf("\n") < 0; }
    // The sentence before and after this line. Dropped: a qualifier always holds the line back, and so does ANY
    // sentence of five words or fewer that followed it, whatever its words ("Weather permitting."). Moved somewhere
    // else: a short qualifier holds back both itself and the line.
    function besideIt(it) {
      var first = range[sent[it.at[0]]], last = range[sent[it.at[it.at.length - 1]]], q, i, why = "";
      function ownersOf(g) { var o = []; for (var x = g.a; x <= g.b; x++) if (owner[x] && o.indexOf(owner[x]) < 0) o.push(owner[x]); return o; }
      function words(g) { return "\u201c" + brief(src.slice(ts.pos[g.a].s, ts.pos[g.b].e).replace(/\s+/g, " ")) + "\u201d"; }
      // a short one, or a longer one that can't stand alone ("Only during the winter months when there are no races.")
      function near(g) { return g.n <= 8 || (g.n <= 20 && /^(?:unless|except|only|until|depending|provided)$/.test(ts.tokens[g.a])); }
      function tied(g) {   // is this short qualifier right beside a line from one of its two neighbours?
        return ownersOf(g).some(function (o) {
          return [range[sent[g.a] - 1], range[sent[g.b] + 1]].some(function (m) { return m && ownersOf(m).some(function (c) { return c === o || nextTo(c, o); }); });
        });
      }
      var POINTS = /^(?:(?:and|but|so|well|yeah|no|honestly|now|look) )*(?:that|that's|thats|this|those|these|they|they're|he|he's|she|she's|it|it's|its|which)\b/;
      function takesBack(g) {
        // "Myth number one." is a label for what comes next, not a verdict on what came before
        if (g.n <= 5 && /\b(?:number|one|two|three|four|five|first|second|third|next|\d+)\b/.test(ts.tokens.slice(g.a, g.b + 1).join(" ")) && !POINTS.test(ts.tokens.slice(g.a, g.a + 5).join(" "))) return false;
        return g.n <= 30 && reverses(g.a, g.b) && /^(?:(?:and|but|so|well|yeah|no|honestly|now|look) )*(?:that|that's|thats|this|those|these|they|they're|he|he's|she|she's|it|it's|its|which|wrong|false|total|complete|pure|worst|terrible|nonsense|myth|lie|bs|garbage)\b/.test(ts.tokens.slice(g.a, g.a + 5).join(" "));
      }
      for (i = it.at[it.at.length - 1] + 1; i <= last.b; i++) if (owner[i] && owner[i] !== it) { last = null; break; }
      for (i = it.at[0] - 1; i >= first.a; i--) if (owner[i] && owner[i] !== it) { first = null; break; }
      q = last && range[sent[last.b] + 1];
      if (q) {
        var line = sameLine(last, q), none1 = !ownersOf(q).length;
        if (none1 && reverses(q.a, q.b)) why = "dropped " + words(q);
        // "That is terrible advice." placed, but not right under the sentence it is about
        else if (!none1 && takesBack(q) && !ownersOf(q).some(function (o) { return o === it || (o.slot === it.slot && o.n === it.n + 1); })) why = "split from " + words(q);
        else if (none1 && ((line && (q.kind || q.n <= 5)) || q.kind === "scrap" || (q.kind && CONDITION.test(ts.tokens.slice(q.a, q.a + 3).join(" "))))) why = "dropped " + words(q);
        else if (!none1 && q.kind && q.kind !== "hedged" && near(q) && !tied(q)) why = "split from " + words(q);
      }
      q = !why && first && range[sent[first.a] - 1];
      if (q && sameLine(q, first) && !ownersOf(q).length && reverses(q.a, q.b)) why = "dropped " + words(q);
      else if (q && q.kind && (sameLine(q, first) || q.kind === "scrap")) {
        if (!ownersOf(q).length) why = "dropped " + words(q);
        else if (near(q) && q.kind !== "hedged" && !tied(q) && (q.kind === "scrap" || !range[sent[q.a] - 1])) why = "split from " + words(q);
      }
      // "Myth number one." or "Big mistake.": a few words that could belong to the sentence before or the one after.
      // Placed away from both, it holds back all three.
      function tag(g) { return g && g.n <= 5 && ts.tokens[g.a] !== "comment" && reverses(g.a, g.b) && !POINTS.test(ts.tokens.slice(g.a, g.a + 5).join(" ")); }
      function loneTag(g) {
        var o = ownersOf(g), b = range[sent[g.a] - 1], a = range[sent[g.b] + 1];
        if (!o.length) return false;
        return !(b && ownersOf(b).some(function (x) { return x === o[0] || (x.slot === o[0].slot && x.n === o[0].n - 1); })) &&
          !(a && ownersOf(a).some(function (x) { return x === o[0] || (x.slot === o[0].slot && x.n === o[0].n + 1); }));
      }
      if (!why) {
        var s1 = sent[it.at[0]], s2 = sent[it.at[it.at.length - 1]];
        if (tag(range[s1]) && loneTag(range[s1])) why = "split from the sentence it belongs to";
        else [range[s1 - 1], range[s2 + 1]].forEach(function (g) { if (!why && tag(g) && loneTag(g)) why = "split from " + words(g); });
      }
      // "You should run twice a day. I heard it for years. It is terrible advice.": a take-back up to eight sentences
      // on counts too, unless he sees the sentences from here to there one under the other
      if (!why) {
        var lastS = sent[it.at[it.at.length - 1]], under = it;
        for (i = lastS + 1; i <= lastS + 8 && range[i]; i++) {
          var os = ownersOf(range[i]);
          if (i > lastS + 1 && takesBack(range[i]) && (!os.length || under === null || !os.some(function (o) { return o === under || (o.slot === under.slot && o.n === under.n + 1); }))) { why = (os.length ? "split from " : "dropped ") + words(range[i]); break; }
          if (!os.length || under === null) continue;   // a dropped one in between is named on the line already
          under = os.every(function (o) { return o === under || (o.slot === under.slot && o.n > under.n && o.n <= under.n + os.length); }) ? os[os.length - 1] : null;
        }
      }
      // and the take-back itself, when the sentence it is about was placed somewhere else
      var mine = range[sent[it.at[0]]], prev = range[sent[mine.a] - 1];
      if (!why && prev && it.at[0] === mine.a && takesBack(mine) && ownersOf(prev).length && !ownersOf(prev).some(function (o) { return o === it || (o.slot === it.slot && o.n === it.n - 1); })) why = "split from the sentence it belongs to";
      // this line IS the qualifier, and neither neighbour is beside it
      var me = range[sent[it.at[0]]];
      if (!why && me.kind && me.kind !== "hedged" && near(me) && it.at.length === me.n && (range[sent[me.a] - 1] || me.kind === "scrap") && range.length > 1 && !tied(me)) {
        var p = range[sent[me.a] - 1];
        if (me.kind === "scrap" || (p && sameLine(p, me))) why = "split from the sentence it belongs to";
      }
      return why;
    }
    function cutAtEdge(it) {
      var at = it.at, risky = [];
      function walk(i, step, s) {
        // A long dictated run-on holds several thoughts. Walking back, a condition reaches forward until he changes the
        // subject ("also", "anyway"); walking on, only the clause this line is in counts, plus any "unless" or "except".
        var long = sent.lastIndexOf(s) - sent.indexOf(s) >= 30, over = 0;
        for (var far = 1; i >= 0 && i < ts.tokens.length && sent[i] === s; i += step, far++) {
          var o = owner[i], w = ts.tokens[i];
          if (o && (!scrap(o) || nextTo(o, it))) return;
          if (long && step < 0 && /^(?:also|anyway|anyways)$/.test(w)) return;
          if (long && step < 0 && newThought(at[0]) && !/^(?:if|unless|when|only|except)$/.test(w)) continue;
          if (long && step > 0 && !over && /^(?:and|because|so|then)$/.test(w)) over = far;
          if (over && far > over + 1 && w !== "unless" && w !== "except") continue;
          if (!isHedge(ts.tokens, i) || risky.indexOf(w) >= 0) continue;
          // "about 10 miles" and "6 miles, give or take some" are hedges; "I want to talk about shoes, ..." is not
          if (BESIDE[w] && far > (step > 0 ? 4 : 1)) continue;
          risky.push(w);
        }
      }
      var end = at[at.length - 1] + 1;
      if (/^(?:okay|ok)$/.test(ts.tokens[end]) && sent[end] === sent[end - 1] && sent[end + 1] !== sent[end] && !owner[end]) risky.push(ts.tokens[end]);
      walk(at[0] - 1, -1, sent[at[0]]);
      walk(at[at.length - 1] + 1, 1, sent[at[at.length - 1]]);
      // and the scrap itself, when the rest of its sentence isn't right beside it
      if (scrap(it)) {
        var l = owner[at[0] - 1], r = owner[at[at.length - 1] + 1], alone = true;
        if (l && l !== it && sent[at[0] - 1] === sent[at[0]] && nextTo(l, it)) alone = false;
        if (r && r !== it && sent[at[at.length - 1] + 1] === sent[at[0]] && nextTo(r, it)) alone = false;
        if (alone) return { why: "split from the rest of its sentence" };
      }
      // The same rule inside his sentence: anything dropped from either end holds the line back, however long
      // ("A lot of coaches will tell you that", "on Sunday mornings with the group"), unless it is bare filler.
      // In a dictated run-on (over 30 words) a long dropped stretch is another thought, so only five words or fewer count.
      function scrapOff(i, step) {
        var run = [], s0 = sent[i - step], long = sent.lastIndexOf(s0) - sent.indexOf(s0) >= 30;
        for (; i >= 0 && i < ts.tokens.length && sent[i] === s0 && (!owner[i] || stray(i, it)); i += step) if (!owner[i]) run.push(i);
        if (step < 0) run.reverse();
        if (!run.length) return "";
        // In a run-on, a long stretch is only another thought if it doesn't finish this one ("every day | is a myth").
        var finishes = step > 0 && /^(?:is|isn't|are|aren't|was|wasn't|were|weren't|which|who|that|unless|if|when|until|except|only|but|according|said|says|for|to|in|on|at|with|without|after|before|during|has|hasn't|have|haven't|had|sounds|seems)$/.test(ts.tokens[run[0]]);
        if (reverses(run[0], run[run.length - 1]) && !(step < 0 && newThought(at[0]))) finishes = true;
        if (long && run.length > 5 && !finishes) return "";
        var w = run.map(function (x) { return ts.tokens[x]; }).join(" "), z = run[run.length - 1];
        // "look", "I mean", "the thing is" are lead-ins only with a comma after them or in a run-on: "Look at your splits."
        var loose = long || /\byou know like\b|\blike (?:um|uh)\b/.test(w) || /^\s*,/.test(src.slice(ts.pos[z].e));
        var filler = step > 0 ? /^(?:(?:and|also|so|um|uh|you know like|like um|like uh) ?)+$/
          : loose || (/\b(?:okay|ok|so|and) the (?:(?:first|main|big|other|next|last) )?thing is$/.test(w) && /^(?:you|your|we|i|they|he|she|it|most|if|when|kids|runners)$/.test(ts.tokens[z + 1])) ? LEAD_IN
          : /^(?:(?:and|also|so|um|uh|oh|okay|ok) ?)+$/;
        if (filler.test(w) && !/^(?:few|little|many|much|is|are|do|does|long|far)$/.test(step < 0 && ts.tokens[z] === "so" ? ts.tokens[z + 1] : "")) return "";
        var t = src.slice(ts.pos[run[0]].s, ts.pos[z].e).replace(/\s+/g, " ");
        return "dropped \u201c" + (t.length > 60 ? t.slice(0, 57).replace(/\s+\S*$/, "") + " \u2026" : t) + "\u201d";
      }
      var beside = besideIt(it) || scrapOff(end, 1) || scrapOff(at[0] - 1, -1);
      if (beside && !risky.length) return { why: beside };
      return risky.length ? { why: "cut \u201c" + risky.join("\u201d, \u201c") + "\u201d" } : null;
    }

    // One sentence of his cut into pieces, with nothing dropped, can still say something he never said when the
    // pieces are shown apart or in another order ("race every weekend" + "during the school season", with "in the
    // summer but never" under another tag). So the pieces of one thought must be shown one after the other, in his
    // order; if not, all of them are held back. A new thought in the same sentence starts after an "and" or a "so".
    function outOfOrder() {
      var bySent = Object.create(null), shown = 0;
      sections.forEach(function (s) {
        s.items.forEach(function (it) {
          if (!it.at || it.held) return;
          it.shown = shown++;
          var seen = Object.create(null);
          it.at.forEach(function (p) { var k = sent[p]; if (!seen[k]) { seen[k] = true; (bySent[k] = bySent[k] || []).push(it); } });
        });
      });
      Object.keys(bySent).forEach(function (k) {
        var pieces = bySent[k];
        if (pieces.length < 2) return;
        var rank = new Map(), thoughts = [];
        pieces.forEach(function (it, i) { rank.set(it, i); });   // the order they are shown in
        var longOne = range[k].n > 30, was = null;
        pieces.slice().sort(function (a, b) { return a.at[0] - b.at[0]; }).forEach(function (it) {
          var f = it.at[0], fresh = it.at.length >= 3 && (newThought(f) || /^(?:and|so)$/.test(ts.tokens[f]));
          // in a dictated run-on, an "and" or "so" among the dropped words between two pieces is a change of thought too
          if (longOne && was) for (var x = was.at[was.at.length - 1] + 1; x < f; x++) if (/^(?:and|so)$/.test(ts.tokens[x])) fresh = true;
          was = it;
          // "and that is terrible advice", "and it's a myth": it points back at what he just said, or turns it around,
          // so it belongs to that, "and" or not
          var w0 = ts.tokens.slice(f, f + 4).join(" ").replace(/^(?:(?:and|so|then|honestly|also|now|um|uh|like|really|basically) )+/, "");
          if (/^(?:that|that's|thats|this|it|it's|its|which|these|those|said|says|according)\b/.test(w0) || reverses(f, it.at[it.at.length - 1])) fresh = false;
          if (!thoughts.length || fresh) thoughts.push([it]); else thoughts[thoughts.length - 1].push(it);
        });
        // "Never skip breakfast and run hard on Tuesday": the "never" reaches past the "and", so in an ordinary
        // sentence the second half can't be shown ahead of the half that holds the "never"
        thoughts.forEach(function (t, ti) {
          // and "if your legs are heavy ... so take a day off" can't be shown with the "so" half ahead of its "if", however
          // long the sentence. An "if" inside a piece ("comment PACE if you want it") is about that piece only.
          var ahead = thoughts.slice(0, ti).some(function (e, ei) {
            if (longOne && ei < ti - 1) return false;
            return e.some(function (it) {
              if (rank.get(it) < rank.get(t[0])) return false;
              var start = ts.tokens[it.at[0]] === "and" || ts.tokens[it.at[0]] === "so" ? ts.tokens[it.at[1]] : ts.tokens[it.at[0]];
              return /^(?:if|unless|when|until|only|whenever|once)$/.test(start) ||
                (!longOne && it.at.some(function (p) { return /^(?:not|never|no|nobody|don't|dont|doesn't|didn't|can't|cannot|won't|shouldn't|isn't|aren't|unless|avoid|stop|without|only)$/.test(ts.tokens[p]); }));
            });
          });
          // words that take the claim back must sit right under it, not two headings further down
          var apart = t.some(function (it, i) { return i && reverses(it.at[0], it.at[it.at.length - 1]) && !nextTo(it, t[i - 1]); });
          var inOrder = !ahead && !apart && t.every(function (it, i) { return !i || rank.get(it) === rank.get(t[i - 1]) + 1; });
          // and when one piece of a thought is held back, the rest of it waits too
          if (inOrder && !t.some(function (it) { return it.why; })) return;
          t.forEach(function (it) { if (!it.why) it.why = inOrder ? "part of a sentence that is held back" : "one sentence of yours, its pieces not shown together in your order"; });
        });
      });
    }

    var sections = [];
    function slot(lines) { var key = "s" + sections.length; sections.push({ label: key, items: once(lines) }); return key; }

    var hook = slot(parsed.hook);
    var byId = Object.create(null), n = 0;
    var stratById = Object.create(null);
    var strategies = parsed.strategies.filter(function (s) { return s && typeof s === "object"; }).map(function (s) {
      var own = slot(s.lines), sid = str(s.id);
      if (sid && !stratById[sid]) stratById[sid] = own;
      return {
        label: labelOf(s.label), slot: own,
        tactics: list(s.tactics).filter(function (t) { return t && typeof t === "object"; }).map(function (t) {
          var tac = { key: "k" + (++n), label: labelOf(t.label) || "Tactic " + n, slot: slot(t.lines) };
          var id = str(t.id);
          if (id && !byId[id]) byId[id] = tac.key;
          return tac;
        }),
      };
    });
    function loose(kind, items) {
      return list(items).filter(function (x) { return x && typeof x === "object"; }).map(function (x) {
        var fits = [];
        list(x.fits).forEach(function (id) { var k = byId[str(id)]; if (k && fits.indexOf(k) < 0) fits.push(k); });
        return { kind: kind, slot: slot(x.lines), fits: fits.slice(0, 3), on: [] };
      });
    }
    var items = loose("micro", parsed.micro_tactics).concat(loose("story", parsed.stories));
    // How he'd film it (Videos view): labels and ids only, so nothing here can put a word in his mouth.
    function keysOf(ids) {
      var out = [];
      list(ids).forEach(function (id) { var k = byId[str(id)] || stratById[str(id)]; if (k && out.indexOf(k) < 0) out.push(k); });
      return out;
    }
    var videos = list(parsed.videos).filter(function (v) { return v && typeof v === "object"; }).map(function (v) { 
      // his hook lines by number; kept as their words, because the check can split or merge a line
      return { label: labelOf(v.label), of: keysOf(v.of), hook: !Array.isArray(v.hook) ? null : v.hook.map(function (n) { return C.tokenize(str(list(parsed.hook)[Number(n) - 1])).join(" "); }).filter(Boolean) };
    });
    var cta = slot(parsed.cta);

    // the same word check as Outline and Script order, unchanged
    sections.forEach(function (s, si) {
      s.items.forEach(function (it, n) { it.slot = si; it.n = n; if (it.at && !it.held) it.at.forEach(function (p) { owner[p] = it; }); });
    });
    sections.forEach(function (s) {
      s.items.forEach(function (it) { var c = it.at && !it.held ? cutAtEdge(it) : null; if (c) it.why = c.why; });
    });
    outOfOrder();
    sections.forEach(function (s) {
      s.items.forEach(function (it) { if (it.why) it.held = it.why; });
      s.lines = s.items.filter(function (it) { return !it.held; }).map(function (it) { return it.text; });
    });
    var res = C.buildResult(source, { sections: sections, left_out: parsed.left_out });
    if (!res) return null;
    var checked = Object.create(null), any = false, placed = [];
    res.sections.forEach(function (s) { checked[s.label] = s.lines; });
    sections.forEach(function (s) {
      var good = (checked[s.label] || []).slice(), out = [];
      s.items.forEach(function (it) {
        // held back like any changed line; its whole sentence is in Left out, in his wording
        if (it.held) out.push({ text: it.text, kind: "changed", reason: it.held, his: !!it.at, cut: "", parts: null, unknown: [] });
        else if (good.length && good[0].text === it.text) {
          var l = good.shift();
          if (l.kind !== "changed" && it.at) it.at.forEach(function (p) { placed[p] = true; });
          out.push(l);
        }
      });
      checked[s.label] = out;
      if (out.length) any = true;
    });
    if (!any) return null;

    // A whole sentence of his can be dropped and only listed. When it sat right beside a line that was placed, say
    // so on that line, where he is reading, not only in the list at the bottom.
    // The reason on a held line is cut to fit. The warning on a SAVED line never is: the words that change its
    // meaning could be anywhere in what was dropped.
    function brief(t) { return t.length > 110 ? t.slice(0, 107).replace(/\s+\S*$/, "") + " \u2026" : t; }
    var order = [];
    sections.forEach(function (s) { s.items.forEach(function (it) { if (it.at && !it.held) order.push(it); }); });
    function pointsBack(g) {
      var w = ts.tokens.slice(g.a, g.b + 1).join(" ");
      return /^(?:(?:and|but|so|because|then|now|honestly|also) )*(?:it|it's|its|that|that's|thats|this|they|they're|them|those|these|he|he's|she|she's)\b/.test(w) ||
        (/\b(?:not|never|don't|dont|doesn't|didn't|can't|cannot|won't|shouldn't|isn't|no|stop|avoid)\b/.test(w) && /\b(?:it|them|this|those|these)\b/.test(w));
    }
    // What stood over a line in his note and gave it its meaning: a heading (with any heading over that one), a line
    // ending in a colon, or a label like "Here's a lie every coach tells." If he can't see it right above the line, the
    // line says so. No guessing from the words of a heading or a colon line: "Old school ideas" counts like "Myths".
    function words(a, b) { return src.slice(ts.pos[a].s, ts.pos[b].e).replace(/\s+/g, " "); }
    function lineOf(i) { var a = src.lastIndexOf("\n", ts.pos[i].s - 1) + 1, b = src.indexOf("\n", a); return src.slice(a, b < 0 ? src.length : b); }
    function gapAfter(g) { return src.slice(ts.pos[g.b].e, range[sent[g.b] + 1] ? ts.pos[range[sent[g.b] + 1].a].s : src.length); }
    function blankIn(g) { return /\n[ \t]*\n/.test(gapAfter(g)); }
    function opensList(g) { return /^[\s*_)"\u201d]*:[\s*_]*\n/.test(gapAfter(g)); }
    // a short line alone on top of a block ("Old school ideas", then bullets or full sentences) is a heading without the "#"
    function bareHead(g) {
      var up = range[sent[g.a] - 1], down = range[sent[g.b] + 1], gap = gapAfter(g);
      return !!down && !ts.head[g.a] && g.n <= 6 && (!up || blankIn(up)) && /^[\s*_]*\n/.test(gap) && !/\n[ \t]*\n/.test(gap) && !/^\s*(?:[-*\u2022]|\d+[.)])\s/.test(lineOf(g.a)) &&
        (/^\s*(?:[-*\u2022]|\d+[.)])\s/.test(lineOf(down.a)) || /[.!?]\s*$/.test(lineOf(down.a)));
    }
    var AHEAD = /^(?:(?:and|but|so|okay|ok|now|well|look|also) )*(?:here's|heres|here is|here are|there's|theres|there is|there are|the|a|one|another|biggest|common|worst|first|second|third|next|big|myth|myths|lie|lies|mistake|mistakes|false|wrong)\b/;
    var SAYS = /\b(?:used to (?:believe|think|say|tell|do|teach)|gets? (?:this |it )?wrong|old school|outdated)\b/;
    function isLabel(g) { return reverses(g.a, g.b) || SAYS.test(ts.tokens.slice(g.a, g.b + 1).join(" ")); }
    function opens(g) { return AHEAD.test(ts.tokens.slice(g.a, g.a + 5).join(" ")); }
    function bullet(g) { return /^\s*(?:[-*\u2022]|\d+[.)])\s/.test(lineOf(g.a)); }
    function same(list, g) { return list.some(function (x) { return x.a === g.a; }); }
    // two notes organized together: nothing in the first stands over the second
    function noteStart(n) { var st = 0; cuts.forEach(function (c) { if (c <= ts.pos[range[n].a].s) st = c; }); return st; }
    var TURNS = /\b(?:myths?|lies|lie|mistakes?|wrong|worst|bad|don't|don'ts|donts|avoid|stop|never|not|overrated|false|old|used to)\b/;
    // "Now I know better." on a line of its own: from here on he is past the label. Only a few words that can't be an
    // item themselves: "What works for pros works for kids." or "Do it on Saturday instead." can be one of the myths.
    var TURN = /^(?:(?:and|but|so|well|okay|ok) )*(?:now i know(?: better)?|here's what works|heres what works|what works|what actually works|what i do now)$/;
    function turned(from, n) {
      for (var k = from; k <= n; k++) if (!bullet(range[k]) && TURN.test(ts.tokens.slice(range[k].a, range[k].b + 1).join(" "))) return true;
      return false;
    }
    function over(n) {
      var out = [], level = 99, k, g, me = range[n], from = noteStart(n);
      if (ts.head[me.a]) return [];
      function mine(x) { return x >= 0 && !!range[x] && ts.pos[range[x].a].s >= from; }
      for (k = n - 1; mine(k); k--) {
        g = range[k];
        if (!ts.head[g.a]) continue;
        var depth = (/^\s*(#+)/.exec(lineOf(g.a)) || ["", "#"])[1].length;
        if (depth < level) { out.unshift(g); level = depth; }
      }
      // the note's own title stands over everything, so it only counts when its words turn things around
      if (out.length && ts.pos[out[0].a].s - from < 6 && !TURNS.test(ts.tokens.slice(out[0].a, out[0].b + 1).join(" "))) out.shift();
      for (k = n - 1; mine(k) && !ts.head[range[k].a] && !blankIn(range[k]); k--) {
        g = range[k];
        // a colon over bullets stands over the bullets only
        if (opensList(g) && bullet(range[k + 1]) && !bullet(me)) break;
        if (opensList(g) || bareHead(g)) { if (!turned(k + 1, n)) out.push(g); break; }
      }
      // "Things I used to believe: run twice a day. Stretch a lot.": the words before the colon stand over both
      for (k = n - 1; mine(k) && sameLine(range[k], me); k--) {
        var c = /:\s/.exec(src.slice(ts.pos[range[k].a].s, ts.pos[range[k].b].e));
        if (!c) continue;
        for (var e = range[k].a; e < range[k].b && ts.pos[e + 1].s < ts.pos[range[k].a].s + c.index; e++);
        out.push({ a: range[k].a, b: e, n: e - range[k].a + 1 });
        break;
      }
      // the label sentence itself: any length right before the line, and up to eight sentences back when it reads like
      // the opening of something ("Myth number one."), or three when it is short
      for (k = n - 1; mine(k) && k >= n - 8 && !ts.head[range[k].a]; k--) {
        g = range[k];
        if (same(out, g) || !isLabel(g)) continue;
        if (turned(k + 1, n)) break;
        if ((k === n - 1 && opens(g)) || (n - k <= 3 && g.n <= 12) || (opens(g) && g.n <= 20)) { out.push({ a: g.a, b: g.b, n: g.n, after: true }); break; }
      }
      return out;
    }
    var left = leftOver(src, ts, sent, placed, parsed.left_out);
    // a label that is word for word a line of his we did NOT place would read as if it were placed. His own heading is
    // fine over lines that all stood under it: "Myths" over his myths is what keeps them myths.
    function notHisLine(label, key) {
      var w = C.tokenize(label).join(" ");
      if (!w || left.sentences.indexOf(w) < 0) return label;
      var block = sections.filter(function (x) { return x.label === key; })[0], mine = block ? block.items : [];
      // held lines count too: one tap on Keep puts them under this label
      var his = mine.length && mine.every(function (it) { return it.at && over(sent[it.at[0]]).some(function (g) { return !g.after && ts.tokens.slice(g.a, g.b + 1).join(" ") === w; }); });
      return his ? label : "";
    }
    strategies.forEach(function (s) {
      s.label = notHisLine(s.label, s.slot);
      s.tactics.forEach(function (t) { t.label = notHisLine(t.label, t.slot) || "Tactic " + t.key.slice(1); });
    });
    var labelOn = Object.create(null);
    var parentOf = Object.create(null);   // a tactic's block -> its strategy's
    strategies.forEach(function (x) { labelOn[x.slot] = x.label; x.tactics.forEach(function (t) { labelOn[t.slot] = t.label; parentOf[t.slot] = x.slot; }); });
    var said = Object.create(null);   // block -> what its last line already named, so a run of lines says it once
    function quoted(list) { return list.map(function (g) { return "\u201c" + words(g.a, g.b) + "\u201d"; }).join(", "); }
    function add(l, t) { l.near = (l.near ? l.near + ". " : "") + t; }
    function namesOver(it, l, s) {
      var shown = s.items.filter(function (o) { return o.at && !o.held; }), me = shown.indexOf(it);
      // "Comment REST for the plan" is the same ask wherever it stood
      var ask = s.label === cta && /^(?:comment|follow|dm|message|save|share|send|link|subscribe|sign|join|click|tap|grab)$/.test(ts.tokens[it.at[0]]);
      var list0 = ask ? [] : over(sent[it.at[0]]);
      function has(o, g) { return o.at[0] <= g.a && o.at[o.at.length - 1] >= g.b; }
      // he sees it when it is above in this block with only lines that stood under it in between
      function seen(g) {
        if (has(it, g)) return true;
        for (var i = me - 1; i >= 0; i--) {
          if (has(shown[i], g)) return true;
          if (!same(over(sent[shown[i].at[0]]), g)) return false;
        }
        // or it is the strategy line this tactic sits under
        var up = sections.filter(function (x) { return x.label === parentOf[s.label]; })[0];
        up = up && up.items.filter(function (o) { return o.at && !o.held; }).pop();
        return !!up && !g.after && has(up, g);
      }
      function keyOf(list) { return list.map(function (g) { return g.a; }).join(); }
      // and when the block is labelled with the heading's own words, he reads it there
      var tag = " " + C.tokenize(labelOn[s.label] || "").join(" ") + " ";
      var mine = list0.filter(function (g) { return !seen(g) && tag.indexOf(" " + ts.tokens.slice(g.a, g.b + 1).join(" ") + " ") < 0; }), key = keyOf(mine);
      var before = said[s.label]; said[s.label] = { key: key, n: it.n };
      if (mine.length && !(before && before.key === key && before.n === it.n - 1)) {
        var run = 1;
        for (var i = me + 1; i < shown.length && shown[i].n === it.n + run && keyOf(over(sent[shown[i].at[0]])) === keyOf(list0); i++) run++;
        mine = mine.filter(function (g) { return run > 1 || !l.near || l.near.indexOf("\u201c" + words(g.a, g.b)) < 0; });
        var under = mine.filter(function (g) { return !g.after; }), after = mine.filter(function (g) { return g.after; });
        var who = run > 1 ? "This and the next " + (run === 2 ? "line" : run - 1 + " lines") + " came " : "";
        if (under.length) add(l, (who ? who + "from under " : "From under ") + quoted(under.slice().reverse()).replace(/, \u201c/g, ", inside \u201c"));
        if (after.length) add(l, (who ? who + "after " : "Came after ") + quoted(after) + " in your note");
      }
      // the other way round: a line of his shown right under a label that was never about it
      var up = order[order.indexOf(it) - 1], g1 = up && range[sent[up.at[up.at.length - 1]]];
      if (g1 && up.at[0] <= g1.a && sent[it.at[0]] !== sent[g1.a] && !ask && sent[it.at[0]] !== sent[g1.a] + 1 && !list0.some(function (x) { return x.a === g1.a && !x.after; }) && !ts.head[g1.a] &&
        (opensList(g1) || (isLabel(g1) && opens(g1) && g1.n <= 20 && !takenBack(g1)))) add(l, "In your note this did not come right after " + quoted([g1]));
    }
    // "A lie is a lie." or "The worst part was the heat.": says its piece, opens nothing
    function takenBack(g) { return !/\b(?:myths?|lies?|mistakes?|wrong|used to)\b/.test(ts.tokens.slice(g.a, g.b + 1).join(" ")); }
    sections.forEach(function (s) {
      var at = 0;
      s.items.forEach(function (it) {
        var l = checked[s.label][at];
        if (!l || l.text !== it.text) return;
        at++;
        if (l.kind === "changed" || !it.at) return;
        var first = sent[it.at[0]], last = sent[it.at[it.at.length - 1]], near = [];
        [range[first - 1], range[last + 1]].forEach(function (g, i) {
          if (!g || ts.head[g.a]) return;
          for (var x = g.a; x <= g.b; x++) if (placed[x]) return;
          var t = src.slice(ts.pos[g.a].s, ts.pos[g.b].e).replace(/\s+/g, " ");
          near.push((i ? "after" : "before") + " it you wrote \u201c" + t + "\u201d");
        });
        // The same inside his sentence: every stretch dropped from it on either side, however the pieces between were
        // split up, wherever they went and in whatever order they are shown. No exceptions: each one was a hole.
        [-1, 1].forEach(function (step) {
          var edge = step < 0 ? it.at[0] : it.at[it.at.length - 1], runs = [], run = null;
          for (var x = edge + step; x >= 0 && x < ts.tokens.length && sent[x] === sent[edge]; x += step) {
            if (placed[x]) { run = null; continue; }
            if (!run) { run = [x, x]; runs.push(run); }
            run[step < 0 ? 0 : 1] = x;
          }
          var said = runs.filter(function (r) {
            var w = ts.tokens.slice(r[0], r[1] + 1).join(" ");
            return !FILLER_RUN.test(w) && !(LEAD_IN.test(w) && (step < 0 || r[1] < range[sent[edge]].b));
          }).map(function (r) { return "\u201c" + src.slice(ts.pos[r[0]].s, ts.pos[r[1]].e).replace(/\s+/g, " ") + "\u201d"; });
          if (step < 0) said.reverse();
          if (said.length) near.push((step > 0 ? "after" : "before") + " it you wrote " + said.join(" and "));
        });
        if (near.length) l.near = "Left out: " + near.join("; ");
        namesOver(it, l, s);
        // "I'm not saying never use it." moved under another subject: "it" now points at something else. Say what it
        // came after, unless that line is right above it or is named as left out already.
        var g0 = range[first], from = range[first - 1], above = order[order.indexOf(it) - 1];
        if (from && it.at[0] - g0.a <= 3 && pointsBack(g0) && !ts.head[from.a]) {
          var has = false, right = false;
          for (var y = from.a; y <= from.b; y++) if (placed[y]) { has = true; if (above && above.at && above.at.indexOf(y) >= 0) right = true; }
          if (has && !right) l.near = (l.near ? l.near + ". " : "") + "Moved: in your note this came after \u201c" + src.slice(ts.pos[from.a].s, ts.pos[from.b].e).replace(/\s+/g, " ") + "\u201d";
        }
      });
    });
    function linesOf(key) { return checked[key].map(function (l) { l.keep = l.kind !== "changed"; return l; }); }

    strategies.forEach(function (s) {
      s.lines = linesOf(s.slot);
      s.tactics.forEach(function (t) { t.lines = linesOf(t.slot); });
      s.tactics = s.tactics.filter(function (t) { return t.lines.length; });
    });
    strategies = strategies.filter(function (s) { return s.lines.length || s.tactics.length; });
    var live = Object.create(null);
    strategies.forEach(function (s) { live[s.slot] = true; s.tactics.forEach(function (t) { live[t.key] = true; }); });
    items.forEach(function (it) { it.lines = linesOf(it.slot); it.fits = it.fits.filter(function (k) { return live[k]; }); });

    return { hook: linesOf(hook), videos: videos.map(function (v) { return { label: v.label && notHisLine(v.label, ""), of: v.of.filter(function (k) { return live[k]; }), hook: v.hook }; }).filter(function (v) { return v.of.length; }), strategies: strategies, loose: items.filter(function (it) { return it.lines.length; }), cta: linesOf(cta), leftOut: left.list, small: left.small, skipped: skipped };
  }

  // Every word of his that is not in a placed line, in his wording. The shared check lets cuts of 1-3 words go
  // unlisted; here nothing does. A sentence that was partly used is shown whole with the missing words named (or,
  // in a long run-on, with the words around them). Bare fillers go together on one short line.
  function leftOver(src, ts, sent, placed, claudeLeft) {
    var N = ts.tokens.length, listed = [], out = [], small = [], sentences = [], none = Object.create(null);
    onlyText(claudeLeft).forEach(function (t) {
      var c = C.classifyLine(C.tokenize(t), ts.tokens, none, ts.sent, placed.map(function (p, i) { return p || listed[i]; }));
      if (c.kind === "yours" || c.kind === "trimmed") c.positions.forEach(function (p) { listed[p] = true; });
    });
    function his(a, b) {
      var e = ts.pos[b].e, st = ts.pos[a].s, tail = /^[^\s\p{L}\p{N}]*/u.exec(src.slice(e))[0];
      while (st > 0 && /["\u201c'\u2018($~+@#[<]/.test(src.charAt(st - 1))) st--;
      return src.slice(st, e).replace(/\s+/g, " ") + tail;
    }
    for (var i = 0, j; i < N; i = j) {
      for (j = i; j < N && sent[j] === sent[i]; j++);
      var runs = [], have = 0, k = i;
      while (k < j) {
        if (placed[k]) { have++; k++; continue; }
        var a = k;
        while (k < j && !placed[k]) k++;
        var words = ts.tokens.slice(a, k).join(" ");
        // "okay", "like" or "you know" closing a sentence can be the point of it ("Hills are okay."): shown in full
        if (FILLER_RUN.test(words) && k - a < j - i && (k < j || /^(?:and|um|uh| )+$/.test(words)) && (!/you know/.test(words) || j - i > 30 || /^\s*,/.test(src.slice(ts.pos[k - 1].e)))) small.push(words); else runs.push([a, k - 1]);
      }
      if (!runs.length) continue;
      sentences.push(ts.tokens.slice(i, j).join(" "));
      var byCheck = function (r) { for (var q = r[0]; q <= r[1]; q++) if (!listed[q]) return true; return false; };
      if (!have) out.push({ text: his(i, j - 1), auto: runs.some(byCheck), cut: "" });
      else if (j - i <= 30) out.push({ text: his(i, j - 1), auto: runs.some(byCheck), cut: runs.map(function (r) { return his(r[0], r[1]); }).join(" \u2026 ") });
      else runs.forEach(function (r) {
        var x = Math.max(i, r[0] - 5), y = Math.min(j - 1, r[1] + 5);
        out.push({ text: (x > i ? "\u2026 " : "") + his(x, y) + (y < j - 1 ? " \u2026" : ""), auto: byCheck(r), cut: his(r[0], r[1]) });
      });
    }
    return { list: out, small: small, sentences: sentences };
  }

  function tacticsOf(fw) {
    var out = [];
    fw.strategies.forEach(function (s) { s.tactics.forEach(function (t) { out.push(t); }); });
    return out;
  }

  // One tap: attach to a tactic, or take it off again. The item is one thing that points at its tactics, so
  // attaching to three tactics never makes a second copy of his words.
  function toggle(fw, item, key) {
    item.touched = true;   // his choice now, so the Videos view stops using the suggestion
    var i = item.on.indexOf(key);
    if (i >= 0) { item.on.splice(i, 1); return; }
    var order = tacticsOf(fw).map(function (t) { return t.key; });
    if (order.indexOf(key) < 0) return;
    item.on.push(key);
    item.on.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
  }

  function kept(lines) { return lines.filter(function (l) { return l.keep; }).map(function (l) { return l.text; }); }
  function countWords(lines) { return C.tokenize(kept(lines).join(" ")).length; }

  // words: what is in the framework now. loose: what would be added if everything loose were attached.
  function length(fw) {
    var words = countWords(fw.hook) + countWords(fw.cta), extra = 0;
    fw.strategies.forEach(function (s) {
      words += countWords(s.lines);
      s.tactics.forEach(function (t) { words += countWords(t.lines); });
    });
    fw.loose.forEach(function (it) { if (it.on.length) words += countWords(it.lines); else extra += countWords(it.lines); });
    return { words: words, seconds: words * 60 / WORDS_PER_MINUTE, looseWords: extra, looseSeconds: extra * 60 / WORDS_PER_MINUTE };
  }
  // rough on purpose: to the nearest 5 seconds
  function says(seconds) {
    var s = seconds > 0 ? Math.max(5, Math.round(seconds / 5) * 5) : 0;
    var m = Math.floor(s / 60), r = s % 60;
    return m ? m + " min" + (r ? " " + r + " sec" : "") : r + " sec";
  }

  // The saved note. "# " lines are labels (the app's rule: not spoken); every other line is his, word for word,
  // apart from bracketed reminders. An attached item is written once, under its first tactic; its other tactics
  // get a bracketed pointer to it.
  function toText(fw) {
    var out = [], label = Object.create(null);
    function put(head, lines) { if (lines.length) out.push("# " + head + "\n" + lines.join("\n")); }
    function blank(name) { return ["[" + name + ": still to write]"]; }
    tacticsOf(fw).forEach(function (t) { label[t.key] = t.label; });

    var hook = kept(fw.hook), cta = kept(fw.cta);
    put(NAMES.hook, hook.length ? hook : blank(NAMES.hook));
    fw.strategies.forEach(function (s) {
      var sl = kept(s.lines);
      put(NAMES.strategy + (s.label ? ": " + s.label : ""), sl.length ? sl : blank(NAMES.strategy));
      s.tactics.forEach(function (t) {
        var tl = kept(t.lines);
        var mine = fw.loose.filter(function (it) { return it.on.indexOf(t.key) >= 0 && kept(it.lines).length; });
        var pointers = mine.filter(function (it) { return it.on[0] !== t.key; }).map(function (it) {
          return "[" + NAMES[it.kind].toLowerCase() + " under \"" + label[it.on[0]] + "\" goes here too]";
        }).filter(function (p, i, all) { return all.indexOf(p) === i; });
        if (!tl.length && !mine.length) return;
        put(NAMES.tactic + ": " + t.label, (tl.length ? tl : blank(NAMES.tactic)).concat(pointers));
        mine.filter(function (it) { return it.on[0] === t.key; }).forEach(function (it) { put(NAMES[it.kind], kept(it.lines)); });
      });
    });
    put(NAMES.cta, cta.length ? cta : blank(NAMES.cta));
    fw.loose.forEach(function (it) { if (!it.on.length) put(NAMES[it.kind] + " (loose, not attached)", kept(it.lines)); });
    return out.join("\n\n");
  }

  /* ---------- the result screen ---------- */

  // ui = { body, h, btn, clear, onSave(text), onRetry(), onDiscard() } from organize.js
  function show(fw, ui) {
    var h = ui.h, btn = ui.btn;
    var openItem = null;   // the loose item whose full tactic list is open
    var view = BC.videos && ui.view === "videos" ? "videos" : "framework";
    var vstate = {};       // what is open and saved in the Videos view

    // A long stretch he has already read in full on this screen is named by its first words after that.
    var nearShown = Object.create(null);
    function shortly(text) {
      return text.replace(/\u201c([^\u201d]+)\u201d/g, function (all, q) {
        var w = q.split(" ");
        if (w.length <= 10) return all;
        if (!nearShown[q]) { nearShown[q] = true; return all; }
        return "\u201c" + w.slice(0, 6).join(" ") + "\u2026\u201d (shown in full above)";
      });
    }

    function lineRow(line) {
      var row = h("div", "org-line org-line-" + line.kind + (line.kind === "changed" && !line.keep ? " org-dropped" : ""));
      var txt = h("span", "org-line-text");
      if (line.parts) line.parts.forEach(function (p) { txt.appendChild(p.bad ? h("span", "org-bad", p.t) : document.createTextNode(p.t)); });
      else txt.textContent = line.text;
      if (line.reason) txt.appendChild(h("span", "org-reason", " (" + line.reason + ")"));
      if (line.cut && line.kind === "trimmed") {
        var cut = h("span", "org-cut", "cut: ");
        cut.appendChild(h("s", "org-cut-words", line.cut));
        txt.appendChild(cut);
      }
      if (line.near) txt.appendChild(h("span", "fw-near", shortly(line.near)));
      row.appendChild(txt);
      if (line.kind === "trimmed" || line.kind === "changed") {
        var side = h("span", "org-line-side");
        if (line.kind === "trimmed") side.appendChild(h("span", "org-trim-word", "trimmed"));
        else {
          var keep = btn(line.keep ? "Kept" : "Keep", "org-small", null, function () { line.keep = !line.keep; render(); });
          keep.setAttribute("aria-pressed", line.keep ? "true" : "false");
          side.appendChild(keep);
        }
        row.appendChild(side);
      }
      return row;
    }

    function block(kind, label, lines, blankSays) {
      var box = h("div", "org-section fw-" + kind);
      var head = h("div", "org-section-head");
      head.appendChild(h("span", "fw-tag fw-tag-" + kind, NAMES[kind]));
      if (label) head.appendChild(h("span", "org-label", label));
      box.appendChild(head);
      lines.forEach(function (l) { box.appendChild(lineRow(l)); });
      if (!lines.length && blankSays) box.appendChild(h("p", "org-blank", blankSays));
      return box;
    }

    function chip(item, t, suggested) {
      var on = item.on.indexOf(t.key) >= 0;
      var b = btn((on ? "✓ " : "+ ") + t.label, "org-small fw-chip" + (on ? " fw-chip-on" : suggested ? " fw-chip-sug" : ""), null, function () { toggle(fw, item, t.key); render(); });
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.setAttribute("aria-label", (on ? "Attached to " : "Attach to ") + t.label);
      return b;
    }

    function looseCard(item, tactics) {
      var card = h("div", "fw-card" + (item.on.length ? " fw-card-on" : ""));
      var box = block(item.kind, item.on.length ? "Attached" : "Loose", item.lines);
      card.appendChild(box);
      if (!tactics.length) { card.appendChild(h("p", "fw-hint", "No tactics in this note to attach it to.")); return card; }
      var first = tactics.filter(function (t) { return item.fits.indexOf(t.key) >= 0; });
      first.sort(function (a, b) { return item.fits.indexOf(a.key) - item.fits.indexOf(b.key); });
      var rest = tactics.filter(function (t) { return item.fits.indexOf(t.key) < 0; });
      var open = openItem === item;
      card.appendChild(h("p", "fw-hint", first.length ? "Suggested. Tap to attach, as many as you like:" : "No suggested place. Pick a tactic:"));
      var chips = h("div", "fw-chips");
      first.forEach(function (t) { chips.appendChild(chip(item, t, true)); });
      rest.forEach(function (t) { if (open || !first.length || item.on.indexOf(t.key) >= 0) chips.appendChild(chip(item, t, false)); });
      var hidden = rest.filter(function (t) { return item.on.indexOf(t.key) < 0; }).length;
      if (first.length && hidden) {
        chips.appendChild(btn(open ? "Fewer" : "Other tactics (" + hidden + ")", "org-small fw-chip fw-chip-more", null, function () { openItem = open ? null : item; render(); }));
      }
      card.appendChild(chips);
      return card;
    }

    // Sort | Videos (the button says "Sort" since 2026-12-21; the code still calls it framework): two readings of the same answer
    function tabs() {
      var row = h("div", "fw-tabs", null, { role: "group", "aria-label": "View" });
      [["framework", "Sort"], ["videos", "Videos"]].forEach(function (v) {
        var b = btn(v[1] + (v[0] === "videos" ? " (" + BC.videos.videosOf(fw).filter(function (x) { return !x.long && !x.waiting; }).length + ")" : ""), "fw-tab", "fw-view-" + v[0], function () {
          if (view === v[0]) return;
          var swap = function () { view = v[0]; render(); var s = scroller(); if (s) s.scrollTop = 0; };
          if (BC.motion) BC.motion.pour(ui.body, swap); else swap();
        });
        b.setAttribute("aria-pressed", view === v[0] ? "true" : "false");
        row.appendChild(b);
      });
      return row;
    }

    function bar(label, disabled, save) {
      var row = h("div", "org-bar fw-bar");
      var s = btn(label, "org-btn-gold", "org-save", save);
      s.disabled = !!disabled;
      row.appendChild(s);
      row.appendChild(btn("Try again", "", "org-retry", ui.onRetry));
      row.appendChild(btn("Discard", "", "org-discard", ui.onDiscard));
      return row;
    }

    function render() {
      var keepScroll = scroller(), at = keepScroll ? keepScroll.scrollTop : 0;
      ui.clear(ui.body);
      nearShown = Object.create(null);
      if (BC.videos) ui.body.appendChild(tabs());
      if (view === "videos") {
        var act = BC.videos.draw({ fw: fw, ui: ui, box: ui.body, lineRow: lineRow, render: render, state: vstate });
        leftOutBox();
        ui.body.appendChild(bar(act.label, act.disabled, act.save));
        if (keepScroll) keepScroll.scrollTop = at;
        // the card he tapped stays under his finger, even when the open one above it closes
        if (keepScroll && vstate.moved && typeof vstate.tapY === "number") {
          var tapped = Array.prototype.filter.call(ui.body.querySelectorAll(".vd-card"), function (c) { return c.getAttribute("data-video") === vstate.moved; })[0];
          if (tapped) keepScroll.scrollTop += tapped.getBoundingClientRect().top - vstate.tapY;
          vstate.tapY = null;
        }
        if (BC.motion && vstate.moved) { BC.motion.slideOpen(ui.body, vstate.moved); vstate.moved = null; }
        return;
      }
      var tactics = tacticsOf(fw), byKey = Object.create(null);
      tactics.forEach(function (t) { byKey[t.key] = t; });
      var looseLeft = fw.loose.filter(function (it) { return !it.on.length; }).length;

      var len = length(fw);
      var lp = h("p", "fw-length");
      lp.id = "fw-length";
      lp.appendChild(h("strong", "", "About " + says(len.seconds)));
      lp.appendChild(document.createTextNode(" out loud (" + len.words + " words, rough)" + (len.looseWords ? ". Up to " + says(len.looseSeconds) + " more if you attach everything loose." : ".")));
      ui.body.appendChild(lp);

      var legend = h("p", "org-legend");
      legend.appendChild(h("span", "org-lg-yours", "Your words"));
      legend.appendChild(document.createTextNode(" · "));
      legend.appendChild(h("span", "org-lg-trim", "Trimmed (words cut)"));
      legend.appendChild(document.createTextNode(" · "));
      legend.appendChild(h("span", "org-lg-changed", "Changed by Claude (dropped unless you keep it)"));
      legend.appendChild(document.createTextNode(" · Tags and labels are Claude’s"));
      ui.body.appendChild(legend);

      ui.body.appendChild(block("hook", "", fw.hook, "Blank. None of your lines reads as a hook. Still yours to write."));
      fw.strategies.forEach(function (s) {
        ui.body.appendChild(block("strategy", s.label, s.lines, "Blank. You have tactics for this, but no line that says the strategy. Still yours to write."));
        s.tactics.forEach(function (t) {
          var box = block("tactic", t.label, t.lines);
          fw.loose.forEach(function (it) {
            if (it.on.indexOf(t.key) < 0) return;
            if (it.on[0] === t.key) {
              var inner = block(it.kind, "", it.lines);
              inner.className += " fw-attached";
              box.appendChild(inner);
            } else {
              box.appendChild(h("p", "fw-pointer", NAMES[it.kind] + " under “" + byKey[it.on[0]].label + "” goes here too"));
            }
          });
          ui.body.appendChild(box);
        });
      });
      ui.body.appendChild(block("cta", "", fw.cta, "Blank. None of your lines asks the viewer to do something. Still yours to write."));

      if (fw.loose.length) {
        ui.body.appendChild(h("h4", "org-part fw-loose-head", "Micro tactics and stories: " + (looseLeft ? looseLeft + " loose" : "all attached")));
        var fit = BC.videos ? fw.loose.filter(BC.videos.canAttach).length : 0;
        if (fit > 1) ui.body.appendChild(btn("Attach " + fit + " to their best fit", "fw-attach-all", "fw-attach-all", function () { BC.videos.attachBest(fw); render(); }));
        fw.loose.forEach(function (it) { ui.body.appendChild(looseCard(it, tactics)); });
      }

      leftOutBox();
      ui.body.appendChild(bar("Save", false, function () { ui.onSave(toText(fw)); }));
      if (keepScroll) keepScroll.scrollTop = at;
    }

    function leftOutBox() {
      if (fw.leftOut.length || fw.small.length || fw.skipped.length) {
        var lo = h("div", "org-leftout");
        lo.appendChild(h("h4", "org-lo-head", "Left out (still in your original)"));
        var ul = h("ul", "org-lo-list");
        fw.leftOut.forEach(function (it) {
          var li = h("li", "", it.text);
          if (it.cut) li.appendChild(h("span", "org-tag", "not used: " + it.cut));
          else if (it.auto) li.appendChild(h("span", "org-tag", "found missing by the check"));
          ul.appendChild(li);
        });
        if (fw.leftOut.length) lo.appendChild(ul);
        if (fw.small.length) lo.appendChild(h("p", "fw-hint", "Small words cut: " + fw.small.filter(function (w, i, all) { return all.indexOf(w) === i; }).map(function (w) { var n = fw.small.filter(function (x) { return x === w; }).length; return "\u201c" + w + "\u201d" + (n > 1 ? " \u00d7" + n : ""); }).join(", ")));
        if (fw.skipped.length) lo.appendChild(h("p", "fw-hint", "Skipped, read as tags from an earlier sort: " + fw.skipped.join(" \u00b7 ")));
        ui.body.appendChild(lo);
      }
    }
    // the part of the screen that scrolls, so a tap on a chip doesn't throw him back to the top
    function scroller() { return typeof document.getElementById === "function" ? document.getElementById("panel-body") : null; }
    render();
  }

  BC.framework = {
    DEFINITIONS: DEFINITIONS, WORDS_PER_MINUTE: WORDS_PER_MINUTE,
    prompt: prompt, clean: clean, marked: marked, parse: parse, build: build, tacticsOf: tacticsOf, toggle: toggle, length: length, says: says, toText: toText, show: show,
  };
})();
