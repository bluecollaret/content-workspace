/* Blue Collar Content Workspace: the line model behind the editor (no DOM).
   A note is stored as PLAIN TEXT. Each line has a style and (for lists) an indent level:
     title       "# text"
     heading     "## text"
     subheading  "### text"
     body        "text"
     mono        "` text"
     bullet      "- text"      (4 spaces per indent level before the marker)
     dash        "* text"
     number      "1. text"     (renumbered on save, per indent run; see typedRuns for the two he keeps)
   Version-one notes ("- ", "* ", "•", "–", "1.", "1)", 4-space or tab indents) load the same way. */
(function (root) {
  'use strict';
  var BC = root.BC = root.BC || {};

  var STYLES = ['title', 'heading', 'subheading', 'body', 'mono', 'bullet', 'dash', 'number'];
  var LIST = { bullet: 1, dash: 1, number: 1 };
  var HEAD = { title: 1, heading: 1, subheading: 1 };
  var MAX = 4, IND = '    ', COUNT = /^\d{1,3}[.)](?:\s|$)/;

  function isList(s) { return !!LIST[s]; }
  function clampI(i) { i = parseInt(i, 10) || 0; return i < 0 ? 0 : (i > MAX ? MAX : i); }
  function line(s, i, t) { return { s: s, i: isList(s) ? clampI(i) : 0, t: t == null ? '' : String(t) }; }

  function parseLine(raw) {
    raw = String(raw).replace(/\r$/, '');
    var m = raw.match(/^([ \t]*)([-*•–])[ \t](.*)$/) || raw.match(/^([ \t]*)([-*•–])$/);
    if (m) {
      var depth = Math.floor(m[1].replace(/\t/g, IND).length / 4);
      return line(m[2] === '*' || m[2] === '–' ? 'dash' : 'bullet', depth, m[3] || '');
    }
    m = raw.match(/^([ \t]*)(\d{1,3})[.)][ \t](.*)$/) || raw.match(/^([ \t]*)(\d{1,3})[.)]$/);
    if (m && COUNT.test(m[3] || '')) return line('body', 0, raw);   // "3. 2. 1. go": a countdown on one line, not a list
    if (m) { var num = line('number', Math.floor(m[1].replace(/\t/g, IND).length / 4), m[3] || ''); num.n = parseInt(m[2], 10); return num; }
    m = raw.match(/^(#{1,3})(?:[ \t](.*)|)$/);
    if (m) return line(m[1].length === 1 ? 'title' : (m[1].length === 2 ? 'heading' : 'subheading'), 0, m[2] || '');
    m = raw.match(/^`(?: (.*)|)$/);
    if (m) return line('mono', 0, m[1] || '');
    return line('body', 0, raw);
  }

  function parse(text) {
    var src = text == null ? '' : String(text);
    return src.split('\n').map(parseLine);
  }

  /* Numbers he typed that are kept as they are: a countdown (3, 2, 1), and 1, 2, 3 with plain lines between them. Only while
     every number under one heading is one he typed and they run without a hole. The same when each number has a heading of
     its own, or one list runs on over several headings. -> {line index: number} */
  function typedRuns(lines) {
    var keep = {}, runs = [], all = [], alone = [], heads = 0;
    function run(r) {
      var up = r.length > 1 && lines[r[0]].n === 1 ? 1 : -1;
      return r.length > 1 && r.every(function (k, q) { return lines[k].n > 0 && (!q || lines[k].n === lines[r[q - 1]].n + up); });
    }
    function close(from) {
      if (!from && runs[0] && runs[0].length === 1) alone.push(runs[0][0]);
      for (var i = from; i < runs.length; i++) {
        var r = runs[i] || [];
        if (run(r)) r.forEach(function (k) { keep[k] = lines[k].n; });
      }
      runs.length = Math.min(runs.length, from);
    }
    lines.forEach(function (l, k) {
      if (HEAD[l.s]) { close(0); heads++; }
      if (l.s === 'number' && !l.i) all.push(k);
      if (!isList(l.s)) return;
      close(l.s === 'number' ? l.i + 1 : l.i);
      if (l.s === 'number') (runs[l.i] = runs[l.i] || []).push(k);
    });
    close(0);
    // "3. " became a list item as he typed, then "2. 1. go" followed: a countdown on one line
    lines.forEach(function (l, k) { if (l.s === 'number' && l.n > 0 && COUNT.test(l.t || '')) keep[k] = l.n; });
    if (heads && run(all)) all.forEach(function (k) { keep[k] = lines[k].n; });
    else if (heads && alone.length > 1 && alone.every(function (k) { return lines[k].n > 0; })) alone.forEach(function (k) { keep[k] = lines[k].n; });
    return keep;
  }

  /* number shown on each line (0 when not a numbered line) */
  function numbering(lines) {
    var counters = [], out = [], typed = typedRuns(lines);
    for (var k = 0; k < lines.length; k++) {
      var l = lines[k];
      if (!isList(l.s)) { counters = []; out.push(0); continue; }
      counters.length = Math.min(counters.length, l.i + 1);
      if (l.s === 'number') {
        counters[l.i] = (counters[l.i] || 0) + 1;
        out.push(typed[k] || counters[l.i]);
      } else {
        counters[l.i] = 0;
        out.push(0);
      }
    }
    return out;
  }

  function serialize(lines) {
    var nums = numbering(lines);
    return lines.map(function (l, k) {
      var t = l.t == null ? '' : String(l.t);
      var pad = new Array(clampI(l.i) + 1).join(IND);
      switch (l.s) {
        case 'title': return '# ' + t;
        case 'heading': return '## ' + t;
        case 'subheading': return '### ' + t;
        case 'mono': return '` ' + t;
        case 'bullet': return pad + '- ' + t;
        case 'dash': return pad + '* ' + t;
        case 'number': return pad + nums[k] + '. ' + t;
        default: return t;
      }
    }).join('\n');
  }

  /* ---------- typing rules (pure: they take a line, return what it becomes) ---------- */

  /* Return pressed. empty = the line has no text.
     -> {kind:'restyle', s, i}  change this line, add no new line
        {kind:'split', s, i}    split here; the new line gets s/i */
  function onReturn(l, empty, restEmpty) {
    if (isList(l.s)) {
      if (empty) return l.i > 0 ? { kind: 'restyle', s: l.s, i: l.i - 1 } : { kind: 'restyle', s: 'body', i: 0 };
      return { kind: 'split', s: l.s, i: l.i };
    }
    if (l.s === 'mono') {
      if (empty) return { kind: 'restyle', s: 'body', i: 0 };
      return { kind: 'split', s: 'mono', i: 0 };
    }
    if (HEAD[l.s]) return { kind: 'split', s: restEmpty === false ? l.s : 'body', i: 0 };
    return { kind: 'split', s: 'body', i: 0 };
  }

  /* Backspace at the very start of a line: styled or list line turns into body first. null = let it merge. */
  function onBackspaceAtStart(l) {
    if (l.s !== 'body') return { s: 'body', i: 0 };
    return null;
  }

  /* swipe right / Tab (dir 1), swipe left / Shift-Tab (dir -1). null = nothing to do. */
  function shift(l, dir) {
    if (dir > 0) {
      if (!isList(l.s)) return l.s === 'body' ? { s: 'bullet', i: 0 } : null;
      return l.i < MAX ? { s: l.s, i: l.i + 1 } : null;
    }
    if (!isList(l.s)) return null;
    return l.i > 0 ? { s: l.s, i: l.i - 1 } : { s: 'body', i: 0 };
  }

  /* list button: toggle that list style on the line */
  function toggleList(l, s) {
    if (l.s === s) return { s: 'body', i: 0 };
    return { s: s, i: isList(l.s) ? l.i : 0 };
  }

  /* typed shortcut at the start of a body line ("- ", "* ", "1. ", "# ") */
  function shortcut(prefix) {
    var m = String(prefix).match(/^(?:([-•])|([*–])|(\d{1,3})[.)]|(#{1,3})|(`)) $/);
    if (!m) return null;
    if (m[1]) return { s: 'bullet', i: 0 };
    if (m[2]) return { s: 'dash', i: 0 };
    if (m[3]) return { s: 'number', i: 0 };
    if (m[4]) return { s: m[4].length === 1 ? 'title' : (m[4].length === 2 ? 'heading' : 'subheading'), i: 0 };
    return { s: 'mono', i: 0 };
  }

  /* plain words for reading aloud or sending to Claude: drops style markers, keeps "# " labels */
  function plain(text, opts) {
    opts = opts || {};
    return parse(text).map(function (l) {
      if (l.s === 'title' && opts.keepLabels) return '# ' + l.t;
      return l.t;
    }).join('\n');
  }

  BC.lines = {
    STYLES: STYLES, MAX: MAX,
    isList: isList, parse: parse, parseLine: parseLine, serialize: serialize, numbering: numbering,
    onReturn: onReturn, onBackspaceAtStart: onBackspaceAtStart, shift: shift, toggleList: toggleList,
    shortcut: shortcut, plain: plain
  };
})(typeof window !== 'undefined' ? window : this);
