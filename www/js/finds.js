/* Suggestions for the framework tree out of a call, a text or a screenshot (Paul, 2026-12-23: "you should be able to have
   screenshots or call transcripts or texts I send to athletes be suggested new frameworks or updates to the framework tree").
   Two short questions to Claude: which of HIS lines hold an idea, then where each one stands against the tree. Claude answers
   with line numbers and idea numbers, so every word on a card is his, taken from what was read.
   Rules: only lines marked as his can become a card; names are blanked before anything is saved; nothing reaches the tree
   without his tap; what the other person said stays on this device and goes when the cards are done. */
(function () {
  "use strict";
  var root = typeof window !== "undefined" ? window : this;
  var BC = root.BC = root.BC || {}, T = BC.tree, C = BC.treeCheck, O = BC.organizeCheck;
  if (!T || !O) return;

  var MAX_FINDS = 12, NEAR = 40, LISTED = 300, MAX_CHARS = 230000, AROUND = 4, BLANK = "[blank]";
  var ME = /^(?:me|you|microphone(?: \(.*\))?|(?:coach )?paul(?: s(?:tafford|\.)?)?)$/i, THEM = /^(?:them|quoted|system audio(?: \(.*\))?|speaker\s*\w{1,2}|unknown(?: speaker)?)$/i;
  var CLOCK = "\\[?\\(?\\d{1,2}:\\d{2}(?::\\d{2})?(?:[.,]\\d{1,3})?(?:\\s?[AaPp]\\.?[Mm]\\.?)?\\)?\\]?", NAME = "[\\p{L}+~][\\p{L}\\p{N}_.'\u2019()+ -]{0,40}?";
  var SAID = new RegExp("^\\s*(?:" + CLOCK + "\\s*[-\u2013]?\\s*)?(" + NAME + ")\\s*(?:" + CLOCK + ")?\\s*:\\s+(.*)$", "u");
  var ALONE = new RegExp("^\\s*\\[?(\\p{Lu}[\\p{L}\\p{N}_.'\u2019-]*(?: [\\p{Lu}(\\d][\\p{L}\\p{N}_.'\u2019()-]*){0,3})\\]?\\s+" + CLOCK + "\\s*$", "u");
  // the day in front of every line of a WhatsApp copy
  var DATED = /^[\u200e\u200f\s]*(?=\[|[\d.\/-]+,)\[?(\d{1,4})([.\/-])(\d{1,2})\2(\d{1,4}),?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s?[ap]\.?\s?m\.?)?\]?\s*[-\u2013:]?\s*/iu;
  var CUE = /^\s*(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{3}\s*-->\s*\d/;   // a caption file's timing line. "5:40 --> 5:20" is a pace
  // a plan he texts has "Monday: 8 miles" on every line, and a note has "Why: ..."; those are not people
  var NOT_A_PERSON = /^(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?s?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?: \d+)?|(?:week|day|warm|cool|workout|easy|long run|session|stride|rest|note|goal|plan|total|option|step|part|set|pace|split|effort|mileage|distance|heart rate|rep|recover|tempo|threshold|interval|fuel|shoe|gear|rule|reason|example|problem|key|point|tip|question|answer|idea|result|race|time|link|update|phase|block|focus|cue|drill|boy|girl|men|women|varsity|jv|fall|winter|spring|summer|reminder|takeaway|exception|disclaimer|warmup|warm-up|cooldown|cool-down|recovery|sleep|nutrition|core|mobility|bonus|weekend|weekday|total|average|avg|min|max|hill|lift|strength|speed|volume|intensity|before|after|also|remember|first|second|third|next|then|finally|today|tomorrow|tonight|morning|afternoon|evening|thanks|thank you|hey|hi|hello)(?:s|es|ing|ery)?(?: .*)?|am|pm|a\.m\.|p\.m\.|ps|p\.s\.|edit|re|fwd|to|from|cc|bcc|subject|date|sent|why|how|what|when|where|who|because|but|and|so|or|if|q|a|hr|rpe|https?)$/i;
  var A_NAME_TOO = /^(?:will|grant|chase|hunter|mark|drew|rob|bill|frank|jack|art|dean|faith|grace|hope|joy|summer|autumn|dawn|rose|lane|cooper|mason|carter|parker|tanner|walker|gene|ray|brook|clay|cliff|dale|glen|heath|reed|rich|robin|wade|pat|sue|nick|skip|rusty|sandy|sunny|violet|iris|ivy|lily|daisy|olive|pearl|ruby|jade|amber|mom|mum|dad|mama|papa|wife|husband|brother|sister|coach.*)$/i;
  function aPerson(n) {   // a label in front of a line that reads as someone's name
    if (NOT_A_PERSON.test(n)) return false;
    if (A_NAME_TOO.test(n) || /^[~+]/.test(n)) return true;
    return /^\p{Lu}[\p{L}\p{N}.'\u2019-]*(?: [\p{Lu}(][\p{L}\p{N}.'\u2019()-]*){0,3}$/u.test(n) && !n.split(" ").every(function (w) { return vocabulary().small[w.toLowerCase()]; });
  }

  /* ---------- reading what he gave (pure) ----------
     -> {turns: [{who, me, units}], units: [{n, me, text, turn}], people: [{name, says}], me: [names], ask: he has to say which one he is,
         also: names seen in the headers, on: the day the text itself gives} */
  function him(s) { return /\bpaul\s+stafford\b|\bpaul@|^\W*(?:from:\s*)?paul\W*$/i.test(s); }
  // An email thread, turned into Me: and Them: lines. ">" lines belong to whoever the "wrote:" line above them names.
  function unmailed(lines, also) {
    var HEAD = /^\s*(?:from|de):\s*(.+)$/i, FIELD = /^\s*(?:sent|date|to|cc|bcc|subject|reply-to):\s/i, out = [], WROTE = /^\s*On\s.+\bwrote:\s*$/i;
    var ls = lines.reduce(function (o, l) { var p = o[o.length - 1]; if (p !== undefined && /^[>\s]*On\s/.test(p) && !/wrote:\s*$/i.test(p) && p.length < 200 && /wrote:\s*$/i.test(l)) o[o.length - 1] = p.trim() + " " + l.replace(/^[>\s]+/, ""); else o.push(l); return o; }, []);
    // "Name <address>", a date, "to me": a message as Gmail shows it
    var TO = /^\s*to\s+\S.{0,60}$/i, CARD = /^\s*[^<>]{1,60}<[^<>\s]+@[^<>\s]+>\s*$/;
    ls = ls.reduce(function (o, l, i) {
      if (o.skip > 0) { o.skip--; return o; }
      var k = CARD.test(l) ? ls.slice(i + 1, i + 4).findIndex(function (x) { return TO.test(x); }) : -1;
      if (k < 0) { o.out.push(l); return o; }
      o.skip = k + 1; o.out.push("From: " + l.trim(), "Subject: x"); return o;
    }, { out: [], skip: 0 }).out;
    var arrows = ls.some(function (l) { return /^\s*>/.test(l); }), marked = arrows || ls.some(function (l, i) { return WROTE.test(l) || (HEAD.test(l) && ls.slice(i + 1, i + 4).some(function (x) { return FIELD.test(x); })); });
    if (!marked) return lines;
    var by = {}, first = null, now = null, flat = 0;
    ls.forEach(function (l) {   // who wrote the top: not the one it answers
      var m = l.replace(/^[>\s]+/, ""); if (first === null && WROTE.test(m)) first = !him(m);
    });
    by[0] = first === null ? true : first;
    ls.forEach(function (l, i) {
      var depth = (/^[>\s]*/.exec(l)[0].match(/>/g) || []).length, t = l.replace(/^[>\s]+/, ""), m;
      if (WROTE.test(t)) { names(t.replace(/^On\s.*?(?:\d{4}|[AP]M),?\s*/i, "")); if (arrows) by[depth + 1] = him(t); else { flat = 1; by[0] = him(t); } return; }
      if ((m = HEAD.exec(t)) && (FIELD.test((ls[i + 1] || "").replace(/^[>\s]+/, "")) || FIELD.test((ls[i + 2] || "").replace(/^[>\s]+/, "")))) { by[depth] = him(t); names(m[1]); return; }
      if (FIELD.test(t) || /^-{2,}\s*(?:original|forwarded) message/i.test(t)) { if (/^\s*(?:to|cc):/i.test(t)) names(t.replace(/^\s*\w+:/, "")); return; }
      if (!t.trim()) return;
      var me = by[depth] === undefined ? depth === 0 : by[depth];
      out.push(me === now ? t : (me ? "Me: " : "Quoted: ") + t); now = me;
    });
    function names(s) { s = s.replace(/<[^>]*>|\S+@\S+|\bwrote:\s*$|["\u201c\u201d]/gi, " ").trim(); if (s) also.push(s); }
    return out;
  }
  function speakers(lines, sure) {
    var seen = Object.create(null), names = [], hits = 0, filled = 0;
    lines.forEach(function (l) {
      if (!l.trim()) return;
      filled++;
      var m = ALONE.exec(l) || SAID.exec(l), n = m && m[1].trim();
      if (!n || !(ME.test(n) || THEM.test(n) || sure[n] || aPerson(n))) return;
      hits++;
      if (!seen[n]) { seen[n] = 0; names.push(n); }
      seen[n]++;
    });
    if (names.some(function (n) { return ME.test(n) || THEM.test(n); })) return names;   // someone else's name in front of a line is never him, even once
    var often = names.filter(function (n) { return seen[n] > 1; });
    return names.length > 1 && names.length <= 15 && (often.length > 1 || hits >= filled * 0.4) ? names : [];
  }
  function pieces(text) {   // a turn cut into sentences, and a long run-on into its clauses
    var starts = O.sentenceStarts(text), out = [];
    starts.forEach(function (a, i) {
      var s = text.slice(a, i + 1 < starts.length ? starts[i + 1] : text.length).trim();
      if (!s) return;
      if (s.split(/\s+/).length <= 40) { out.push(s); return; }
      O.clauseStarts(s).forEach(function (c, k, all) { var p = s.slice(c, k + 1 < all.length ? all[k + 1] : s.length).trim(); if (p) out.push(p); });
    });
    return out;
  }
  function dayOf(d) {   // 12/23/26, 23.12.26 or 2026-12-23
    var a = +d[1], b = +d[3], c = +d[4], y, m, x;
    if (d[1].length === 4) { y = a; m = b; x = c; } else { y = c < 100 ? 2000 + c : c; if (d[2] === "." || a > 12) { m = b; x = a; } else { m = a; x = b; } }
    var s = y + "-" + ("0" + m).slice(-2) + "-" + ("0" + x).slice(-2);
    return m >= 1 && m <= 12 && x >= 1 && x <= 31 && s <= today() ? s : "";
  }
  function readText(text, me) {
    var also = [], on = "", lines = String(text || "").replace(/\r/g, "").replace(/[\u200e\u200f\u202a-\u202e]/g, "").split("\n");
    var sure = Object.create(null), timed = lines.some(function (l) { return CUE.test(l); });
    lines = lines.filter(function (l, i, all) {
      if (/^\s*\d{1,2}:\d{2}:\d{2}\s*$/.test(l)) return false;   // a time on its own between two turns
      return !(timed && (CUE.test(l) || /^\s*WEBVTT/.test(l) || (/^\s*\d+\s*$/.test(l) && CUE.test(all[i + 1] || ""))));
    }).map(function (l) {
      var d = DATED.exec(l); if (!d) return l;
      on = dayOf(d) || on; l = l.slice(d[0].length);
      var m = /^\s*([^:]{1,50}):\s+(.*)$/.exec(l); if (!m) return l;   // the app that made the copy put the sender there, whatever the name looks like
      var n = m[1].replace(/[^\p{L}\p{N}'\u2019 .-]+/gu, " ").replace(/\s+/g, " ").trim().replace(/(^|\s)(\p{L})/gu, function (x, a, b) { return a + b.toUpperCase(); });
      if (!/^\p{L}/u.test(n)) n = "Them"; else if (!ME.test(n)) also.push(m[1]);
      sure[n] = 1; return n + ": " + m[2];
    });
    lines = unmailed(lines, also);
    var names = [].concat(me || []).indexOf("*") >= 0 ? [] : speakers(lines, sure), turns = [], units = [], now = null;
    var mine = [].concat(me || []).filter(function (n) { return names.indexOf(n) >= 0; });   // a machine can hear one man as two speakers
    if (!mine.length) mine = names.filter(function (n) { return ME.test(n); });
    lines.forEach(function (l) {
      if (!l.trim()) return;
      var m = names.length ? ALONE.exec(l) || SAID.exec(l) : null, who = m && m[1].trim(), said = l.trim();
      if (who && names.indexOf(who) >= 0) {
        said = (m[2] || "").trim();
        if (!now || now.who !== who) turns.push(now = { who: who, me: mine.indexOf(who) >= 0, units: [] });
        if (!said) return;
      } else if (!now) turns.push(now = { who: "", me: !names.length, units: [] });
      pieces(said).forEach(function (p) {
        if (!/[\p{L}\p{N}]/u.test(p)) return;
        var u = { n: units.length + 1, me: now.me, text: p, turn: turns.length - 1 };
        units.push(u); now.units.push(u);
      });
    });
    return {
      turns: turns, units: units, me: mine, also: also, on: on, ask: names.length > 0 && !mine.length,
      people: names.map(function (n) { var t = turns.filter(function (x) { return x.who === n; }), long = t.map(function (x) { return x.units.map(function (u) { return u.text; }).join(" "); }).sort(function (a, b) { return b.length - a.length; })[0] || ""; return { name: n, says: C.cut(long, 90) }; }),
      call: units.length > 80 || names.some(function (n) { return /^(?:microphone|system audio|speaker\s*\w{1,2}$)/i.test(n); })
    };
  }

  /* ---------- the first question: which of his lines hold an idea (pure) ---------- */
  function findPrompt(got) {
    var two = got.units.some(function (u) { return !u.me; });
    return [
      "Paul is a running coach. Below is " + (got.call ? "one of his calls, written out by a machine" : "something he wrote") + ", as numbered lines." + (two ? " Lines marked P are Paul's. Lines marked T are someone else's." : " Every line is his."),
      "",
      "Find where Paul says something he believes about training, racing or coaching that would hold for more than this one conversation: a rule, a reason, a way of doing it, a number he works by, a limit, a picture he uses to explain it. These are suggestions for the tree of ideas he coaches from.",
      "",
      got.units.map(function (u) { return u.n + (two ? (u.me ? " P" : " T") : "") + " | " + u.text; }).join("\n"),
      "",
      "Rules",
      two ? "- Only P lines. When the other person says it and Paul only agrees (\"yeah, exactly\"), it is not his." : "- Go by what the lines say, not by what a coach would usually mean.",
      "- Not his either: what he reads out loud from someone else, or tells about what another coach or a study says, unless he says he does it too. A story about what someone else had a runner do counts only with Paul's own verdict on it in the same entry.",
      "- Leave out: travel, small talk, the app, prices, what a package includes, praise, and a story with no point drawn from it. A rule or a reason about training he gives while selling does count.",
      "- A day, a session, a distance, a pace or a few weeks' plan he gives one runner is their schedule, not an idea. It counts only when the same lines say why, and the why would hold for another runner. A reason that is only this runner's state right now (just raced, in a good spot, hurt, waiting on a scan) is not a why. \"We'll have you doing hills\" or \"after these 4 weeks we'll go longer\" is a schedule, even when it ends in a general purpose. News of anyone's injury is never an idea. A wish or a pep line (\"get better at that\", \"really focus on it\") is not an idea.",
      "- Take the fewest lines that say it whole, 50 words or so, and take his reason and his payoff with it. Leave the winding up and the repeats. Never take a line that is a question, or one that only answers or reacts to theirs; start where the point starts. Stop where it ends: no praise, no sign-off, no last sentence that turns to something else. Lines may sit apart: \"41 44-45\".",
      "- Then read your lines alone, as someone who missed the call. They must name the thing: which run, rep, hill, session or body part. An \"it\", \"that\", \"he\" or \"something in the middle\" with no name is not enough: take the P line that names it, even one well above. A half thought must be finished. A picture or a caution brings the line that says what it is about; a comparison brings the line where he applies it to running.",
      "- \"about\": when no P line names it and only the talk around it does, say what he was talking about in 2 to 6 plain words, no names (\"downhill strides\", \"threshold intervals\"). Otherwise null. When even the talk around it doesn't make it clear, leave the entry out.",
      "- \"from\": when the first line opens with winding up (\"let me pull this up because like\"), the first few words where the point starts, copied exactly. Otherwise null. \"to\": the same for the end, when the last line runs on past the point: the last few words of the point.",
      "- One entry per idea. When he says it twice, take the clearer one.",
      "- At most " + MAX_FINDS + ", the strongest first. Three good ones beat ten weak ones. None is fine.",
      "- \"one\": true when it is about this one runner: their numbers (their heart rate, their miles, their week), their body, their race, or what he wants them to do on set days or weeks (\"I would want you to\", \"on Friday\"), even when the reason holds for anyone. False when he says it as how he coaches.",
      "- \"hide\": every word in those lines that could tell someone who the other person is: names, nicknames, a school, a team, a town, a meet, a course, their own race result, their age, an illness or condition of theirs. Copied exactly as it stands there. Paces, distances, mileage and body parts stay.",
      "- \"famous\": names in those lines of well-known professional athletes, coaches and scientists, copied exactly. Those stay readable.",
      "",
      "Answer with this JSON and nothing else (\"date\" is the day it was said when the text shows it, else null):",
      "{\"finds\": [{\"lines\": \"41 44-45\", \"about\": null, \"from\": null, \"to\": null, \"one\": false, \"hide\": [\"Sam\"], \"famous\": []}], \"date\": \"2026-01-31\"}"
    ].join("\n");
  }
  function unitsAt(entry, got) {   // "41 44-45" -> his units there, in order; someone else's are dropped
    var out = [];
    String(entry == null ? "" : entry).replace(/\s*(?:[-\u2013]|\bto\b)\s*/g, "-").split(/[^0-9-]+/).forEach(function (w) {
      var m = /^(\d+)(?:-(\d+))?$/.exec(w); if (!m) return;
      var a = +m[1], b = +(m[2] || m[1]); if (b < a || b - a > 60) return;
      for (var i = a; i <= b; i++) { var u = got.units[i - 1]; if (u && u.me && out.indexOf(u) < 0) out.push(u); }
    });
    return out.sort(function (a, b) { return a.n - b.n; });
  }
  // the winding up before the point goes, if Claude names where the point starts and nothing that turns the meaning is in what goes
  function opened(t, from) {
    if (typeof from !== "string" || from.trim().split(/\s+/).length < 2) return t;
    var i = t.toLowerCase().indexOf(from.trim().toLowerCase()), cut = i > 0 ? t.slice(0, i) : "";
    return !cut || cut.split(/\s+/).length > 24 || !/[\s,]$/.test(cut) || /\b(?:not|no|never|unless|if|except|without|unlike|instead|than|he|she|they|used to|thought|until|when|before|after|only|\w+n['\u2019]t)\b/i.test(cut) ? t : t.slice(i);
  }
  function closed(t, to) {
    if (typeof to !== "string" || to.trim().split(/\s+/).length < 2) return t;
    var i = t.toLowerCase().lastIndexOf(to.trim().toLowerCase()), end = i + to.trim().length, cut = i < 0 ? "" : t.slice(end);
    return !/\w/.test(cut) || /^\w/.test(cut) || /\b(?:not|never|unless|if|except|without|unlike|instead|only|until|when|before|after|because|as long|\w+n['\u2019]t)\b/i.test(cut) ? t : t.slice(0, end);
  }
  function joined(us, got, from, to) {   // his words in his order; "…" where he said something in between that was left out
    var s = "";
    us.forEach(function (u, i) {
      var gap = false;
      for (var k = i ? us[i - 1].n : u.n; k < u.n - 1; k++) if (got.units[k].me && got.units[k].text.split(/\s+/).length > 2) gap = true;
      var t = i ? u.text : opened(u.text, from);
      if (i === us.length - 1) t = closed(t, to);
      var w = /^[A-Z][a-z']*/.exec(t);   // the machine starts a new line with a capital in the middle of his sentence
      if (i && !gap && w && !/[.?!]["\u201d]?$/.test(us[i - 1].text) && (lowIn(got)[w[0].toLowerCase()] || vocabulary().small[w[0].toLowerCase()]) && !A_NAME_TOO.test(w[0]) && w[0] !== "May") t = t.charAt(0).toLowerCase() + t.slice(1);
      s += (i ? (gap ? " \u2026 " : " ") : "") + t;
    });
    return s;
  }
  // Spoken words written the way a person would write them down: no "um", no word said twice in a row, no run-up before the
  // point. Nothing is reworded and nothing is added; the tree's own call lines read this way.
  // Filler goes only where it can't be a real word: "So, " but not "So much", "Well, " but not "Well under threshold".
  var RUN_UP = /^(?:(?:um|uh|erm|and|but|yeah|yep)\b[,.\s]+|(?:so|like|okay|ok|well|right|i mean|you know|you know what)[,.][\s,.]*|so\s+(?=(?:i|you|we|it|he|she|they|if|when|there|i'm|you're|we're|it's|that's|there's)\b))+/i;
  var RUN_OUT = /(?:[\s,.\u2026]+(?:um|uh|erm|and|but|or|because)(?:[\s,]+(?:like|so|just|you know|then|i mean))*\b[,.?\s]*|,\s*(?:so|like|you know|right)\b[,.?\s]*)+$/i;
  var TWICE_IS_FINE = /^(?:that|had|very|really|more|over|again|no|yes|is|was|way|much|so|far|long|many|too|easy|slow|slowly|big|hard|super|bye|do)$/i, NEVER_ENDS = /^(?:the|a|an|and|but|or|if|because|my|your|our|their)$/i;
  var A_NUMBER = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|half)\b/i;   // "sixty, sixty five miles"
  var CUT_SHORT = / (?:like|to|of|the|a|an|and|but|or|if|because|my|your|our|their|with|for|is|are|was|that|just|really)$/i, LEANS = /^\s*(?:if|when|whenever|once|unless|until|as|what|wherever|the (?:more|less|\w+er))\b/i;
  function tidy(s) {
    var t = s.replace(/(^|[\s(])(?:um|uh|erm)\b[,.]?(?=\s|$)/gi, "$1").replace(/\s+/g, " ").trim(), was;
    do {
      was = t;
      t = t.replace(/(^|[^\w'\u2019])((?:[\w'\u2019]+ ){0,3}[\w'\u2019]+)(,|\s?[\u2014-])? \2(?![\w'\u2019])/gi, function (m, a, w, mark, at, all) {
        if (/\d/.test(w) || TWICE_IS_FINE.test(w) || A_NUMBER.test(w)) return m;                      // "6 x 1 minute, 1 minute easy" is a workout, not a stutter
        if (mark && CUT_SHORT.test(w) && !LEANS.test((all.slice(0, at) + a).split(/[.?!,\u2026]/).pop() + w)) return a + w;   // "it's almost like, it's almost like walking"
        if (mark && !NEVER_ENDS.test(w) && !/(?:^|[.?!,\u2026\u2014]|\b(?:so|and|but|yeah|because|like))\s*$/i.test(all.slice(0, at) + a)) return m;   // "If it hurts, it hurts" is a sentence
        return a + w;
      });
    } while (t !== was);
    t = t.replace(/ ([,.?!])/g, "$1").replace(/([.?!,]) ?[,.](?=\s|$)/g, "$1").replace(/^[\s\u2026,.]+/, "").replace(/(?:\u2026\s*){2,}/g, "\u2026 ");
    var start = t.replace(RUN_UP, "").replace(/^[\s\u2026,.]+/, ""), end = start.replace(RUN_OUT, "");
    if (end.split(/\s+/).length < 5) end = t;
    end = end.replace(/[\s,;:\u2014\u2026-]+$/, "");
    return end.charAt(0).toUpperCase() + end.slice(1) + (/[.?!"\u201d)]$/.test(end) ? "" : ".");
  }
  function jsonOf(answer) {
    var s = String(answer == null ? "" : answer), a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a < 0 || b < a) return null;
    try { var o = JSON.parse(s.slice(a, b + 1)); return o && typeof o === "object" ? o : null; } catch (e) { return null; }
  }
  // names: people named outside the lines (the call's title, who is speaking); they are blanked wherever they turn up
  function words(v) { return [].concat(v == null ? [] : v).filter(function (x) { return typeof x === "string" && x.trim(); }).map(function (x) { return x.trim(); }); }
  function readFinds(answer, got, names) {
    var o = jsonOf(answer), used = Object.create(null), all = (names || []).slice(), out = [];
    if (!o || !Array.isArray(o.finds)) return null;
    o.finds.forEach(function (f) { words(f && f.hide).forEach(function (x) { [x].concat(namesIn(x)).forEach(function (y) { if (all.indexOf(y) < 0) all.push(y); }); }); });
    o.finds.forEach(function (f) {
      var us = f && typeof f === "object" ? unitsAt(f.lines, got).filter(function (u) { return !used[u.n]; }) : [];
      if (!us.length || out.length >= MAX_FINDS) return;
      var raw = tidy(joined(us, got, f.from, f.to));
      if ((raw.match(/[\p{L}\p{N}]+/gu) || []).length < 5) return;
      us.forEach(function (u) { used[u.n] = 1; });
      var star = hiddenIn(raw, words(f.famous)), about = typeof f.about === "string" && /\w/.test(f.about) && f.about.split(/\s+/).length <= 10 ? f.about.trim().replace(/[.\s]+$/, "") : "";
      var c = { raw: raw, one: f.one === true ? 1 : 0, off: hiddenIn(raw, all, strangers(raw, got).map(function (yes, i) { return yes && star.indexOf(i) < 0; })), near: around(us, got) };
      if (about) c.about = shown({ raw: about, off: hiddenIn(about, all, strangers(about, got)) });
      out.push(c);
    });
    return { finds: out, date: got.on || (/^20\d\d-\d\d-\d\d$/.test(o.date || "") && o.date <= today() ? o.date : null) };
  }
  function around(us, got) {   // the talk just before and after, so he can see who said what
    var a = Math.max(0, us[0].turn - AROUND), b = Math.min(got.turns.length - 1, us[us.length - 1].turn + 1), out = [];
    for (var i = a; i <= b && out.length < 14; i++) { var t = got.turns[i], s = t.units.map(function (u) { return u.text; }).join(" "); if (s) out.push([t.me ? 1 : 0, C.cut(s, 260)]); }
    return got.turns.length > 1 ? out : [];
  }

  /* ---------- names (pure) ----------
     A card keeps his line with the places of the hidden words, so he can hide one more or bring one back. Three guards before
     the tree: what Claude marked, names from the call itself, and any capital in mid-sentence the tree has never used. The
     check that knows every athlete's name runs when a line is filed (tools/framework-tree/tree.py check). */
  var FINE = /^(?:i|i'm|i'll|i've|i'd|ok|okay|am|pm|mr|mrs|ms|dr|tv|usa|us|uk|eu|god|christmas|thanksgiving|easter|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|january|february|march|april|may|june|july|august|september|october|november|december|garmin|coros|whoop|oura|stryd|zwift|trainingpeaks|nike|adidas|hoka|asics|saucony|maurten|gatorade|advil|tylenol|claude|chatgpt|gemini|android|iphone|ipad|macbook|testflight|strava|apple|google|youtube|instagram|tiktok|norwegian|kenyan|ethiopian|american|english|european|olympics?|olympic|bcet|ncaa|usatf|naia|njcaa|d1|d2|d3|xc|pr|prs|pb|gps|hrv|rpe|ai|it|id|dna|nsaids?)$/i;
  // words of a call's title that are never the other person
  var OURS = /^(?:call|calls|phone|with|and|for|the|from|paul|stafford|training|running|runner|plan|planning|check|checkin|coaching|coach|microphone|system|audio|speaker|unknown|them|you|me|quoted|blue|bluecollar|collar|endurance|race|marathon|review|meeting|bcet|granola|zoom|google|meet|weekly|monthly|intro|consult|consultation|session|sync|team|update|chat|follow|up|in|re|on|at|to|of|a|x)$/i;
  // a capital at the start of a sentence says little, so a plain word there is let through
  var OPENS = /^(?:sorry|jeez|dude|man|oftentimes|whatever|yeah|yep|nah|sure|cool|okay|wow|\w+(?:ly|ing|ed|ever|n't|'re|'ll|'ve|'d)|a|an|the|this|that|these|those|i|you|we|he|she|it|they|my|your|our|his|her|its|their|unless|until|although|though|because|since|while|when|where|what|which|who|why|how|if|then|than|there|here|now|once|after|before|during|within|without|with|for|from|into|over|under|between|through|against|about|around|across|along|behind|beyond|above|below|despite|except|instead|rather|even|just|only|also|still|yet|maybe|perhaps|sometimes|always|never|often|most|many|much|more|less|few|some|any|all|both|each|every|either|neither|none|nothing|everything|something|anything|someone|everyone|anyone|people|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|last|next|do|does|did|don't|is|are|was|were|be|been|has|have|had|can|could|should|would|will|may|might|must|let|let's|get|go|give|take|make|keep|put|try|start|stop|think|know|see|say|tell|ask|use|look|find|want|need|run|as|at|by|in|of|on|or|out|off|to|up|not|no|nor|so|but|and|same|another|other|others|such|too|very|again|ever|anyway|otherwise|plus|per|good|great|better|best|bad|big|small|long|short|high|low|new|old|easy|hard|fast|slow)$/;
  function wordsOf(raw) { return String(raw).split(/\s+/).filter(Boolean); }
  function bare(w) { return w.replace(/\u2019/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replace(/'s$/i, ""); }
  function small(w) { return w === w.toLowerCase(); }
  function lowIn(got) {   // every word the text itself writes small somewhere: not a name
    return got.low || (got.low = got.units.reduce(function (o, u) { wordsOf(u.text).forEach(function (w) { var b = bare(w); if (b && small(b)) o[b] = 1; }); return o; }, Object.create(null)));
  }
  function looksNamed(b) {   // Jo, O'Neil, McKay, Zoe with dots, ROBIN; not "Ks", not "LT1"
    return !/\d/.test(b) && /^\p{Lu}['\p{L}-]+$/u.test(b) && !/^\p{Lu}s$/u.test(b) && !(b === b.toUpperCase() && b.length < 5) && !FINE.test(b);
  }
  function strangers(raw, got) {
    var known = vocabulary().any, low = lowIn(got);
    return wordsOf(raw).map(function (w, i, all) { var b = bare(w), l = b.toLowerCase(); if ((!i || /[.?!\u2026]["\u201d)]*$/.test(all[i - 1])) && OPENS.test(l)) return false; return looksNamed(b) && !known[l] && !low[l] && !b.split("-").every(function (p) { return known[p.toLowerCase()] || low[p.toLowerCase()]; }); });
  }
  var vocab = null;
  function vocabulary() {   // any: every word the tree uses. small: the ones it writes without a capital, so not only a name
    var t = T.get();
    if (vocab && vocab.tree === t) return vocab;
    var any = Object.create(null), low = Object.create(null);
    if (t) Object.keys(t.ideas).forEach(function (id) { var x = t.ideas[id]; [x.t, x.s, x.say, x.why].concat((x.q || []).map(function (q) { return q[0]; })).forEach(function (s) { wordsOf(s || "").forEach(function (k) { var b = bare(k), l = b.toLowerCase(); any[l] = 1; if (b && small(b)) low[l] = 1; }); }); });
    return (vocab = { tree: t, any: any, small: low });
  }
  // A hidden name is blanked however it is written. An ordinary word that is also a name ("will", "may") goes only where it has its capital.
  function hiddenIn(raw, names, also) {
    var b = wordsOf(raw).map(bare), off = [], low = vocabulary().small;
    function hit(have, want) {
      var h = have.toLowerCase(), w = want.toLowerCase();
      if (have === want) return true;
      return (h === w || (!small(have) && h === w + "s")) && (!small(have) || !(low[h] || A_NAME_TOO.test(h) || OPENS.test(h) || h === "may"));
    }
    names.forEach(function (n) {
      var want = wordsOf(n).map(bare).filter(Boolean);
      if (!want.length) return;
      for (var i = 0; i + want.length <= b.length; i++) if (want.every(function (w, k) { return hit(b[i + k], w); })) for (var k = 0; k < want.length; k++) if (off.indexOf(i + k) < 0) off.push(i + k);
    });
    (also || []).forEach(function (yes, i) { if (yes && off.indexOf(i) < 0) off.push(i); });
    return off.sort(function (x, y) { return x - y; });
  }
  function shown(card) {   // his line as it will be kept
    var ws = wordsOf(card.raw), out = [];
    ws.forEach(function (w, i) {
      if (card.off.indexOf(i) < 0) { out.push(w); return; }
      var lead = /^[^\p{L}\p{N}]*/u.exec(w)[0], tail = /(?:['\u2019]s)?[^\p{L}\p{N}]*$/iu.exec(w)[0], prev = out[out.length - 1];
      if (i && card.off.indexOf(i - 1) >= 0 && (/\[blank\]$/.test(prev) || (/\[blank\]\.$/.test(prev) && ws[i - 1].length < 5))) out[out.length - 1] = prev.replace(/\.$/, "") + tail; else out.push(lead + BLANK + tail);
    });
    return out.join(" ");
  }
  // the label above his line, with every word he or the guards hid in the line hidden there too
  function aboutOf(card) {
    if (!card.about) return "";
    var ws = wordsOf(card.raw), gone = card.off.map(function (i) { return bare(ws[i] || ""); }).filter(Boolean);
    return shown({ raw: card.about, off: hiddenIn(card.about, gone) });
  }
  // "Call: First Last", "Phone call with First Last", "System audio (First Last)" -> the words that are someone's name.
  // people: names for certain (who is speaking, an email's From), so those count even when the word is also an ordinary one.
  function namesIn(title, people) {
    var v = vocabulary(), t = String(title || ""), out = [], sure = (people || []).slice(), m, re = /(?:\bwith\s+|^\s*(?:phone\s+)?call:\s*|<>\s*|\/\s*|&\s*)((?:\p{Lu}[\p{L}'\u2019.-]*\s*){1,4})/gu;
    while ((m = re.exec(t))) sure.push(m[1]);
    if ((m = /^\s*((?:\p{Lu}[\p{L}'\u2019.-]*\s*){1,4})(?:<>|\/|&)/u.exec(t))) sure.push(m[1]);
    function add(w) { if (w.length > 1 && !OURS.test(w) && !FINE.test(w) && out.indexOf(w) < 0) out.push(w); }
    wordsOf(sure.join(" ").replace(/[()]/g, " ")).map(bare).forEach(function (w) { if (/^\p{L}/u.test(w) && !/^\w$/.test(w)) add(w); });
    var plain = t === t.toLowerCase();   // "robin vale check in"
    wordsOf(t).map(bare).forEach(function (w) { var l = w.toLowerCase(); if (/^\p{L}/u.test(w) && (plain ? !v.any[l] : !small(w) && !v.small[l])) add(w); });
    return out;
  }

  /* ---------- the second question: where each line stands against the tree (pure) ---------- */
  function placePrompt(tree, finds) {
    var near = [], at = Object.create(null), each = Math.max(NEAR, Math.ceil(LISTED / Math.max(1, finds.length))), lists = finds.map(function (f) { return T.rank((f.about ? f.about + ". " : "") + shown(f)).slice(0, each).map(function (r) { return r.id; }); });
    function add(id) { if (id && tree.ideas[id] && !at[id] && near.length < LISTED) { at[id] = 1; near.push(id); } }
    for (var i = 0; i < each; i++) lists.forEach(function (l) { add(l[i]); if (l[i] && i < 12) add(tree.ideas[l[i]].p); });
    var rest = Object.keys(tree.ideas).filter(function (id) { return !at[id] && "xpst".indexOf(tree.ideas[id].l) >= 0; });
    return [
      "Paul is a running coach. His framework tree holds what he believes about training and coaching. Below are ideas from it, then new lines of his. For each line say where it stands against the tree.",
      "",
      "IDEAS (number | name | what it says)",
      near.map(function (id) { var x = tree.ideas[id]; return id + " | " + x.t + " | " + C.cut(x.say, 200); }).join("\n"),
      "",
      "OTHER IDEAS IN THE TREE (number | name)",
      rest.map(function (id) { return id + " | " + tree.ideas[id].t; }).join("\n"),
      "",
      "HIS LINES",
      finds.map(function (f, i) { return String.fromCharCode(65 + i) + " | " + (f.about ? "(about " + aboutOf(f) + ") " : "") + shown(f) + (f.one ? "  (said about one athlete)" : ""); }).join("\n"),
      "",
      "Each line is exactly one of these",
      "- {\"same\": \"0000\"}: an idea already says this. Go by meaning; he says one idea in many different words.",
      "- {\"against\": \"0000\"}: the line can't be true together with what an idea says now: a different rule, number, order or reason for the same situation. A different emphasis, a special case or a range that overlaps is not against.",
      "- {\"new\": \"0000\"}: no idea says it. The number is the idea it would sit under: the one that answers \"why?\" for it, or the general idea it is a how, a number, a step or a limit of. Use null when nothing fits; never force it.",
      "- {\"no\": true}: read alone it is not a coaching idea: you can't tell what it is about, or it is only one runner's plan, a story or a wish with no rule or reason in it.",
      "",
      "Rules",
      "- When an idea holds the general point and the line adds a number, a step, a limit or a reason that no idea has, that is new, under that idea.",
      "- One runner's, one race's or one course's example of what an idea already says is not a new step: that is same. Compare the point, not the details: if all the idea lacks is who, where or which week, it is same. So is a line marked (said about one athlete) that only applies an idea to that person's week.",
      "- If the idea you would name under new already states the line's point, the answer is same. His own story or another drill as the only addition doesn't make it new.",
      "- Before you answer new, look for an idea whose \"what it says\" already states it, even when its name is about something else.",
      "- An idea fits only when it is about the same kind of session or situation. One about continuous running doesn't cover intervals; one about mileage doesn't cover how hard a rep is. A shared word or a shared topic is not enough. A list of his own shoes or past builds is never the why.",
      "- A caution or a limit sits under the idea about what goes wrong, not under the thing it mentions: \"be careful when volume is high\" is not a reason volume pays off. An idea about continuous runs matches only a line about one unbroken run, not reps or threshold in general.",
      "- Two lines that say the same thing: give the weaker one {\"no\": true}.",
      "",
      "Answer with this JSON and nothing else, one entry per line:",
      "{\"A\": {\"same\": \"0000\"}, \"B\": {\"new\": \"0000\"}, \"C\": {\"against\": \"0000\"}, \"D\": {\"new\": null}, \"E\": {\"no\": true}}"
    ].join("\n");
  }
  function readPlaces(answer, tree, finds) {
    var o = jsonOf(answer);
    if (!o) return null;
    function idOf(v) { var s = String(v == null ? "" : v).trim(); if (/^\d{1,3}$/.test(s)) s = ("0000" + s).slice(-4); return tree.ideas[s] ? s : null; }
    var any = false, out = finds.map(function (f, i) {
      var a = o[String.fromCharCode(65 + i)], c = { raw: f.raw, off: f.off, one: f.one, near: f.near, k: "new", i: null }; if (f.about) c.about = f.about;
      if (a && typeof a === "object") {
        any = true;
        if (idOf(a.against)) { c.k = "change"; c.i = idOf(a.against); }
        else if (idOf(a.same)) { c.k = "more"; c.i = idOf(a.same); }
        else if (a.no === true) c.k = "no";
        else { c.i = idOf(a["new"]); if (c.i && tree.ideas[c.i].l === "l") c.i = null; }   // a loose piece has nothing under it
      }
      return c;
    });
    if (!any) return null;
    var order = { "new": 0, change: 1, more: 2 };
    return out.filter(function (c) { return c.k !== "no"; }).map(function (c, i) { return [c, i]; }).sort(function (a, b) { return order[a[0].k] - order[b[0].k] || a[0].one - b[0].one || a[1] - b[1]; }).map(function (x) { return x[0]; });
  }

  /* ---------- screenshots and Granola's answers (pure) ---------- */
  var SHOTS = [
    "These are screenshots a running coach named Paul took, in order. Write out what they say, copied exactly, spelling and all.",
    "- A text conversation: his messages are the coloured bubbles on the right, the other person's are the grey ones on the left. One message per line, oldest first. Start each of his with \"Me: \" and each of theirs with \"Them: \".",
    "- Anything else (a note, an email, a post): just the words, one paragraph per line, with nothing in front.",
    "- Leave out the name or number at the top, times, \"Delivered\", \"Read\", reactions, buttons and menus. A message that shows in two screenshots is written once.",
    "- A word you can't read is [?]. Never guess and never fill in.",
    "Answer with the words only. If there is nothing to read, answer NOTHING."
  ].join("\n");
  function unescaped(s) { return String(s).replace(/&(amp|lt|gt|quot|apos|#39);/g, function (m, k) { return { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", "#39": "'" }[k]; }); }
  function textIn(r) {   // a connector's answer as text, whatever shape it came in
    var p = r && r.payload !== undefined ? r.payload : r;
    if (typeof p === "string") return p;
    if (p && Array.isArray(p.content)) return p.content.map(function (c) { return c && c.text || ""; }).join("\n");
    return p ? JSON.stringify(p) : "";
  }
  function callsIn(r) {   // -> [{id, title, at}], newest first
    var s = textIn(r), out = [], re = /<meeting ([^>]*)>/g, m;
    while ((m = re.exec(s))) {
      var a = {}; m[1].replace(/([\w-]+)="([^"]*)"/g, function (x, k, v) { a[k] = unescaped(v); return x; });
      if (a.id && !out.some(function (c) { return c.id === a.id; })) out.push({ id: a.id, title: a.title || "Call", at: a.meeting_at || a.created_at || "" });
    }
    out.sort(function (x, y) { return x.at < y.at ? 1 : -1; });
    var pg = /<pagination ([^>]*)>/.exec(s), cur = pg && /has_more="true"/.test(pg[1]) && /next_cursor="([^"]+)"/.exec(pg[1]);
    out.next = cur ? unescaped(cur[1]) : "";   // there are more, further back
    return out;
  }
  function transcriptIn(r) {   // -> {text, next, at} ; text is null when there is none
    var p = r && r.payload !== undefined ? r.payload : r, o = p && typeof p === "object" && !Array.isArray(p.content) ? p : jsonOf(textIn(r));
    if (!o) return null;
    return { text: typeof o.transcript === "string" && o.transcript.trim() ? o.transcript : null, next: o.truncated && o.next_offset > 0 ? o.next_offset : 0, at: String(o.meeting_at || "").slice(0, 10), why: o.transcript_unavailable || "" };
  }
  function today() { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }

  BC.findsCheck = { readText: readText, findPrompt: findPrompt, readFinds: readFinds, placePrompt: placePrompt, readPlaces: readPlaces, shown: shown, aboutOf: aboutOf, tidy: tidy, wordsOf: wordsOf, namesIn: namesIn, today: today, callsIn: callsIn, transcriptIn: transcriptIn, SHOTS: SHOTS };
})();
