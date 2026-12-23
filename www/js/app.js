/* Blue Collar Content Workspace: shell (tabs, list, line editor, format row, mic, panel, toast). */
(function () {
  'use strict';
  var BC = window.BC;
  var $ = function (id) { return document.getElementById(id); };

  var SHELVES = ['thoughts', 'outlines', 'scripts'];
  var NAMES = { thoughts: 'Thoughts', outlines: 'Outlines', scripts: 'Scripts' };
  var FWD = { thoughts: 'outlines', outlines: 'scripts' };
  var BACK = { outlines: 'thoughts', scripts: 'outlines' };
  var WARN = 'Not backed up yet: saved on this device only';
  var SYNC_WORDS = { local: WARN, synced: 'Synced', saving: 'Saving', offline: 'Offline, saved on this device' };   /* offline: SPEC wording */

  var state = {
    shelf: 'thoughts', query: '', current: null,
    select: false, selected: {}, saveTimer: null, tree: false,
    panel: null, raw: '', canon: '',
    undo: [], lastEditAt: 0
  };

  var app = $('app'), listEl = $('note-list'), editor = $('editor-text'), searchEl = $('search-input');
  var moreMenu = $('more-menu'), moreBtn = $('more-button');

  function h(tag, props, text) {
    var e = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'class') e.className = props[k]; else e.setAttribute(k, props[k]);
    });
    if (text != null) e.textContent = text;
    return e;
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function isWide() { return window.matchMedia('(min-width: 820px)').matches; }
  /* movement lives in motion.js; every call here is skipped when that file is missing */
  function move(name) { var m = BC.motion; if (m && m[name]) m[name].apply(m, Array.prototype.slice.call(arguments, 1)); }
  function byUpdated(a, b) { return b.updatedAt - a.updatedAt; }

  /* ---------- toast ---------- */
  var toastEl = $('toast'), toastTimer = null;
  function toast(msg, opts) {
    opts = opts || {};
    clearTimeout(toastTimer);
    clear(toastEl);
    toastEl.appendChild(h('span', { class: 'toast-msg' }, msg));
    if (opts.actionLabel) {
      var a;
      if (opts.href) {
        a = h('a', { class: 'toast-action', href: opts.href, target: '_blank', rel: 'noopener' }, opts.actionLabel);
        a.addEventListener('click', function () { hideToast(); });
      } else {
        a = h('button', { class: 'toast-action', type: 'button' }, opts.actionLabel);
        a.addEventListener('click', function () {
          hideToast();
          if (typeof opts.onAction === 'function') { try { opts.onAction(); } catch (e) { if (window.console) console.error(e); } }
        });
      }
      toastEl.appendChild(a);
    }
    toastEl.hidden = false;
    move('rise', toastEl, 12);
    toastTimer = setTimeout(hideToast, opts.actionLabel ? 8000 : 4500);
  }
  function toastWaits() { return !toastEl.hidden && !!toastEl.querySelector('.toast-action'); }   // an Undo is up
  function hideToast() { clearTimeout(toastTimer); toastEl.hidden = true; }

  /* ---------- panel ---------- */
  var panelEl = $('panel');
  function closePanelInternal() {
    var p = state.panel;
    if (!p) return;
    state.panel = null;
    panelEl.hidden = true;
    app.classList.remove('panel-open');
    clear($('panel-body'));
    if (typeof p.onClose === 'function') { try { p.onClose(); } catch (e) { if (window.console) console.error(e); } }
  }
  function openPanel(o) {
    o = o || {};
    closePanelInternal();
    var handle = {};
    var rec = { onClose: o.onClose, handle: handle };
    handle.close = function () { if (state.panel === rec) closePanelInternal(); };
    state.panel = rec;
    $('panel-title').textContent = o.title || '';
    var body = $('panel-body');
    clear(body);
    if (o.body && o.body.nodeType === 1) body.appendChild(o.body);
    panelEl.hidden = false;
    app.classList.add('panel-open');
    body.scrollTop = 0;
    if (!isWide()) move('sheet', panelEl);
    return handle;
  }
  $('panel-close').addEventListener('click', function () { if (state.panel) closePanelInternal(); });

  /* ---------- list ---------- */
  function preview(n) {
    var lines = n.text.split(/\r?\n/), seenTitle = false, out = [];
    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].trim();
      if (!t) continue;
      if (!seenTitle) { seenTitle = true; continue; }
      out.push(t.replace(/^#+\s+/, ''));
      if (out.join(' ').length > 110) break;
    }
    var s = out.join(' ');
    return s.length > 110 ? s.slice(0, 110) : s;
  }
  function notionMark(n) {
    if (!n.notion) return '';
    return n.notion.hash === BC.util.hash(n.text) ? 'In Notion' : 'Changed since sent';
  }
  function matches(n, q) {
    var t = n.text.toLowerCase();
    var words = q.split(/\s+/).filter(Boolean);
    for (var i = 0; i < words.length; i++) { if (t.indexOf(words[i]) < 0) return false; }
    return true;
  }

  function renderShelves() {
    SHELVES.forEach(function (s) {
      var b = $('shelf-' + s);
      b.setAttribute('aria-pressed', String(s === state.shelf && !state.tree));
      b.querySelector('.seg-count').textContent = String(BC.store.list(s).length);
    });
  }

  var PIN_SVG = 'M16 3l5 5-2 1-3 3 1 5-2 2-4-4-6 6-1-1 6-6-4-4 2-2 5 1 3-3z';
  function pinMark() {
    var ns = 'http://www.w3.org/2000/svg';
    var sv = document.createElementNS(ns, 'svg');
    sv.setAttribute('viewBox', '0 0 24 24'); sv.setAttribute('class', 'row-pin'); sv.setAttribute('aria-label', 'Pinned'); sv.setAttribute('role', 'img');
    var p = document.createElementNS(ns, 'path'); p.setAttribute('d', PIN_SVG); sv.appendChild(p);
    return sv;
  }
  function noteRow(n, q) {
    var li = h('li', { class: 'note-item', 'data-id': n.id });
    var cls = 'row' + (n.id === state.current ? ' is-current' : '') + (state.select && state.selected[n.id] ? ' is-selected' : '');
    var b = h('button', { class: cls, type: 'button', id: 'note-' + n.id, 'data-id': n.id });
    if (state.select) {
      b.setAttribute('role', 'checkbox');
      b.setAttribute('aria-checked', String(!!state.selected[n.id]));
      b.appendChild(h('span', { class: 'check', 'aria-hidden': 'true' }));
    } else {
      li.appendChild(h('button', { class: 'sw-pin', type: 'button', 'data-act': 'pin', tabindex: '-1' }, n.pinned ? 'Unpin' : 'Pin'));
      var right = h('div', { class: 'sw-right' });
      right.appendChild(h('button', { class: 'sw-move', type: 'button', 'data-act': 'move', tabindex: '-1' }, 'Move'));
      right.appendChild(h('button', { class: 'sw-delete', type: 'button', 'data-act': 'delete', tabindex: '-1' }, 'Delete'));
      li.appendChild(right);
    }
    var main = h('span', { class: 'row-main' });
    main.appendChild(h('span', { class: 'row-title' }, BC.util.title(n)));
    var pv = preview(n);
    if (pv) main.appendChild(h('span', { class: 'row-preview' }, pv));
    var meta = h('span', { class: 'row-meta' });
    if (n.pinned) meta.appendChild(pinMark());
    meta.appendChild(h('span', { class: 'row-date' }, BC.util.fmtDate(n.updatedAt)));
    if (q) meta.appendChild(h('span', { class: 'row-shelf' }, NAMES[n.shelf]));
    var nm = notionMark(n);
    if (nm) meta.appendChild(h('span', { class: 'row-notion' + (nm === 'In Notion' ? '' : ' is-changed') }, nm));
    main.appendChild(meta);
    b.appendChild(main);
    li.appendChild(b);
    return li;
  }

  /* The Frameworks tab has a list of its own (tree-ui.js). It is not a shelf: no note lives there. */
  function setTree(on) {
    if (state.tree === !!on) return;
    if (on && state.select) setSelect(false);
    state.tree = !!on;
    app.classList.toggle('tree-on', state.tree);
    listEl.hidden = state.tree; $('tree-list').hidden = !state.tree;
    $('tab-tree').setAttribute('aria-pressed', String(state.tree));
    searchEl.placeholder = state.tree ? 'Search your frameworks' : 'Search';
    if (state.query) { state.query = ''; searchEl.value = ''; }
  }
  function renderList() {
    renderShelves();
    if (state.tree) { if (BC.treeUi) BC.treeUi.renderTab(state.query); return; }
    if (SW.drag && SW.drag.mode === 'h') { SW.pending = true; return; }
    SW.pending = false;
    var q = state.query.trim().toLowerCase();
    var notes = q ? BC.store.all().filter(function (n) { return matches(n, q); }).sort(byUpdated) : BC.store.list(state.shelf);
    /* pinned notes first (same newest-first order inside each group); a search keeps one plain list */
    var pinned = q ? [] : notes.filter(function (n) { return n.pinned; });
    var rest = q ? notes : notes.filter(function (n) { return !n.pinned; });
    var frag = document.createDocumentFragment();
    if (pinned.length) {
      frag.appendChild(h('li', { class: 'list-label', id: 'pinned-label' }, 'Pinned'));
      pinned.forEach(function (n) { frag.appendChild(noteRow(n, q)); });
    }
    rest.forEach(function (n) { frag.appendChild(noteRow(n, q)); });
    if (!notes.length) {
      var msg = q ? 'No matches.' :
        (state.shelf === 'thoughts' ? 'No thoughts yet. Tap New note and get one down.' :
          'Nothing in this tab yet. Move a note here when it is ready.');
      frag.appendChild(h('li', { class: 'empty' }, msg));
    }
    clear(listEl);
    listEl.appendChild(frag);
    swReapply();
    move('sweep', listEl);   /* only while the rows are still arriving */
  }

  listEl.addEventListener('click', function (e) {
    var act = e.target.closest ? e.target.closest('[data-act]') : null;
    if (act && listEl.contains(act)) {
      var li = act.closest('.note-item');
      swAct(act.getAttribute('data-act'), li && li.getAttribute('data-id'));
      return;
    }
    var b = e.target.closest ? e.target.closest('button.row') : null;
    if (!b) return;
    if (SW.swallow) { SW.swallow = false; e.preventDefault(); return; }   /* the click that ends a swipe, or a tap that only closed a row */
    var id = b.getAttribute('data-id');
    if (state.select) {
      if (state.selected[id]) delete state.selected[id]; else state.selected[id] = true;
      renderList(); renderSelectBar();
    } else {
      openNote(id);
    }
  });

  /* ---------- swipe actions on rows (like Notes): right = Pin, left = Move + Delete ---------- */
  var SW = { open: null, drag: null, swallow: false, pending: false, openTop: 0 };
  var PIN_W = 84, RIGHT_W = 168, LOCK_PX = 10, OPEN_PX = 40;
  function swLi(id) {
    var lis = listEl.children;
    for (var i = 0; i < lis.length; i++) { if (lis[i].getAttribute('data-id') === id) return lis[i]; }
    return null;
  }
  function swSet(li, x, animate) {
    var row = li.querySelector('.row'); if (!row) return;
    row.style.transition = animate ? 'transform .2s ease' : 'none';
    row.style.transform = x ? 'translateX(' + x + 'px)' : '';
    li.classList.toggle('sw-r', x > 0);
    li.classList.toggle('sw-l', x < 0);
    var pin = li.querySelector('.sw-pin'), right = li.querySelector('.sw-right');
    if (pin) pin.style.width = x > 0 ? x + 'px' : '0';
    if (right) right.style.width = x < 0 ? (-x) + 'px' : '0';
    if (animate && x === 0) setTimeout(function () { if (!SW.open || SW.open.li !== li) { li.classList.remove('sw-r', 'sw-l'); } }, 220);
  }
  function swClose(animate) {
    var o = SW.open; SW.open = null;
    if (o && o.li && o.li.parentNode) swSet(o.li, 0, animate !== false);
  }
  function swReapply() {
    if (!SW.open) return;
    var li = swLi(SW.open.id);
    if (!li) { SW.open = null; return; }
    SW.open.li = li;
    swSet(li, SW.open.x, false);
  }
  function swAct(act, id) {
    var n = id && BC.store.get(id);
    swClose(true);
    if (!n) return;
    if (act === 'pin') BC.store.setPinned(id, !n.pinned);
    else if (act === 'delete') deleteNote(id);
    else if (act === 'move') openMoveSheet(id);
  }
  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    SW.swallow = false; clearTimeout(SW.swTimer);
    var t = e.target;
    if (SW.open && !(SW.open.li && SW.open.li.contains(t))) {
      var onOtherRow = t.closest && listEl.contains(t) && t.closest('.note-item');
      swClose(true);
      if (onOtherRow) SW.swallow = true;   /* tapping another row only closes the open one; a swipe on it still starts */
    }
    if (state.select || !t.closest) return;
    var row = t.closest('button.row');
    if (!row || !listEl.contains(row)) return;
    var li = row.closest('.note-item');
    var baseX = SW.open && SW.open.li === li ? SW.open.x : 0;
    SW.drag = { id: li.getAttribute('data-id'), li: li, row: row, pid: e.pointerId, x0: e.clientX, y0: e.clientY, base: baseX, x: baseX, mode: null, w: row.offsetWidth || 320 };
  }, true);
  document.addEventListener('pointermove', function (e) {
    var d = SW.drag;
    if (!d || e.pointerId !== d.pid) return;
    var dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    if (!d.mode) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < LOCK_PX) return;
      if (Math.abs(dy) >= Math.abs(dx)) { d.mode = 'v'; SW.drag = null; return; }   /* a scroll, never a swipe */
      d.mode = 'h';
      try { d.row.setPointerCapture(e.pointerId); } catch (x) { /* synthetic pointers can't be captured */ }
      d.li.classList.add('sw-drag');
    }
    if (d.mode !== 'h') return;
    var x = Math.max(-d.w, Math.min(d.w, d.base + dx));
    d.x = x;
    swSet(d.li, x, false);
    if (e.cancelable) e.preventDefault();
  }, true);
  function swEnd(e, cancelled) {
    var d = SW.drag;
    if (!d || e.pointerId !== d.pid) return;
    SW.drag = null;
    if (d.mode !== 'h') {
      /* a tap: on an open row it only closes it */
      if (!cancelled && SW.open && SW.open.li === d.li) { swClose(true); SW.swallow = true; }
      return;
    }
    d.li.classList.remove('sw-drag');
    SW.swallow = true;
    clearTimeout(SW.swTimer); SW.swTimer = setTimeout(function () { SW.swallow = false; }, 400);
    var x = d.x, full = d.w * 0.5;
    if (cancelled) { x = d.base; }
    if (x > 0) {
      if (x >= full) { SW.open = null; swSet(d.li, 0, true); BC.store.setPinned(d.id, !(BC.store.get(d.id) || {}).pinned); }
      else if (x >= OPEN_PX) { SW.open = { id: d.id, li: d.li, side: 'r', x: PIN_W }; SW.openTop = listEl.scrollTop; swSet(d.li, PIN_W, true); }
      else { SW.open = null; swSet(d.li, 0, true); }
    } else if (x < 0) {
      if (-x >= full) { SW.open = null; swSet(d.li, 0, true); deleteNote(d.id); }
      else if (-x >= OPEN_PX) { SW.open = { id: d.id, li: d.li, side: 'l', x: -RIGHT_W }; SW.openTop = listEl.scrollTop; swSet(d.li, -RIGHT_W, true); }
      else { SW.open = null; swSet(d.li, 0, true); }
    } else { SW.open = null; swSet(d.li, 0, true); }
    if (SW.pending) renderList();
  }
  document.addEventListener('pointerup', function (e) { swEnd(e, false); }, true);
  document.addEventListener('pointercancel', function (e) { swEnd(e, true); }, true);
  listEl.addEventListener('scroll', function () { if (SW.open && Math.abs(listEl.scrollTop - SW.openTop) > 4) swClose(true); });

  /* ---------- move sheet (which tab?) ---------- */
  var sheetEl = null;
  function closeMoveSheet() { if (sheetEl && sheetEl.parentNode) sheetEl.parentNode.removeChild(sheetEl); sheetEl = null; }
  function openMoveSheet(id) {
    var n = BC.store.get(id);
    if (!n) return;
    closeMoveSheet();
    var back = h('div', { class: 'sheet-back', id: 'move-sheet' });
    var sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Move to' });
    sheet.appendChild(h('div', { class: 'sheet-title' }, 'Move to'));
    SHELVES.filter(function (sh) { return sh !== n.shelf; }).forEach(function (sh) {
      var b = h('button', { class: 'sheet-btn', type: 'button', id: 'sheet-move-' + sh }, NAMES[sh]);
      b.addEventListener('click', function () { closeMoveSheet(); moveTo(sh, id); });
      sheet.appendChild(b);
    });
    var c = h('button', { class: 'sheet-btn is-cancel', type: 'button', id: 'sheet-cancel' }, 'Cancel');
    c.addEventListener('click', closeMoveSheet);
    sheet.appendChild(c);
    back.appendChild(sheet);
    back.addEventListener('click', function (e) { if (e.target === back) closeMoveSheet(); });
    app.appendChild(back);
    sheetEl = back;
    move('sheet', sheet);
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheetEl) closeMoveSheet(); });

  document.querySelectorAll('.seg-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      swClose(false);
      var same = state.shelf === b.getAttribute('data-shelf') && !state.query && !state.tree;
      setTree(false);
      state.shelf = b.getAttribute('data-shelf');
      if (state.query) { state.query = ''; searchEl.value = ''; }
      renderShelves();   /* the tab answers at once; the list pours in behind it */
      if (same || !BC.motion) { renderList(); return; }
      BC.motion.pour(listEl, function () { renderList(); listEl.scrollTop = 0; });
    });
  });
  searchEl.addEventListener('input', function () { swClose(false); state.query = searchEl.value; renderList(); });

  function renderSync() {
    var st = BC.store.syncState(), el = $('sync-state');
    el.textContent = SYNC_WORDS[st] || '';
    el.classList.toggle('is-warn', st === 'local' || st === 'offline');
  }

  /* ---------- select mode ---------- */
  function setSelect(on) {
    swClose(false);
    state.select = on; state.selected = {};
    $('select-toggle').textContent = on ? 'Done' : 'Select';
    $('select-toggle').setAttribute('aria-pressed', String(on));
    $('new-note').hidden = on;
    renderList(); renderSelectBar();
  }
  function renderSelectBar() {
    var bar = $('select-bar');
    bar.hidden = !state.select;
    app.classList.toggle('selecting', state.select);
    if (!state.select) return;
    var ids = Object.keys(state.selected);
    $('select-count').textContent = ids.length + ' selected';
    var holder = $('select-actions');
    clear(holder);
    BC.actions.list().filter(function (a) { return a.multi && typeof a.runMulti === 'function'; }).forEach(function (a) {
      var b = h('button', { class: 'gold-btn small', type: 'button', id: 'multi-' + a.id }, a.multiLabel || a.label || a.id);
      if (!ids.length) b.disabled = true;
      b.addEventListener('click', function () {
        flushEditor();
        var picked = BC.store.all().filter(function (n) { return state.selected[n.id]; }).sort(byUpdated);
        if (!picked.length) return;
        try { a.runMulti(picked); } catch (err) { if (window.console) console.error(err); toast('That didn’t work. Try again.'); }
      });
      holder.appendChild(b);
    });
  }
  $('select-toggle').addEventListener('click', function () { setSelect(!state.select); });
  $('select-cancel').addEventListener('click', function () { setSelect(false); });

  /* ---------- editor: one block per line (BC.lines is the text model) ---------- */
  var L = BC.lines;
  var STYLE_OK = {};
  L.STYLES.forEach(function (s) { STYLE_OK[s] = 1; });
  var BLOCK_RE = /^(DIV|P|LI|UL|OL|H[1-6]|PRE|BLOCKQUOTE|SECTION|ARTICLE|TABLE|TR)$/;

  function isLineEl(n) { return !!(n && n.nodeType === 1 && n.parentNode === editor && n.tagName === 'DIV' && n.classList.contains('ln')); }
  function isLive(n) { return !!(n && n.nodeType === 1 && n.classList && n.classList.contains('live')); }
  function lineEls() { return Array.prototype.filter.call(editor.children, isLineEl); }
  function styleOf(el) { var s = el.getAttribute('data-s'); return STYLE_OK[s] ? s : 'body'; }
  function indentOf(el) {
    if (!L.isList(styleOf(el))) return 0;
    var i = parseInt(el.getAttribute('data-i'), 10) || 0;
    return i < 0 ? 0 : (i > L.MAX ? L.MAX : i);
  }
  function setStyle(el, s, i) {
    el.setAttribute('data-s', s);
    el.setAttribute('data-i', String(L.isList(s) ? (i || 0) : 0));
    el.removeAttribute('data-typed');
  }
  /* the number he typed himself, so a countdown (3, 2, 1) stays one */
  function typedOf(el) { return parseInt(el.getAttribute('data-typed'), 10) || undefined; }
  function makeLine(s, i, t, n) {
    var d = document.createElement('div');
    d.className = 'ln';
    setStyle(d, s || 'body', i || 0);
    if (n) d.setAttribute('data-typed', String(n));
    if (t) d.appendChild(document.createTextNode(t)); else d.appendChild(document.createElement('br'));
    return d;
  }
  function cleanText(s) { return s.replace(/ /g, ' ').replace(/[​\r\n]/g, ''); }
  function lineText(el, withLive) {
    var out = '';
    (function walk(n) {
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) out += c.data;
        else if (c.nodeType === 1) {
          if (isLive(c)) { if (withLive) out += c.textContent; }
          else if (c.tagName !== 'BR') walk(c);
        }
      }
    })(el);
    return cleanText(out);
  }
  function model() {
    return lineEls().map(function (el) { return { s: styleOf(el), i: indentOf(el), t: lineText(el, false), n: typedOf(el) }; });
  }
  function getText() { return L.serialize(model()); }
  function setText(text) {
    clear(editor);
    L.parse(text).forEach(function (l) { editor.appendChild(makeLine(l.s, l.i, l.t, l.n)); });
    if (!editor.firstChild) editor.appendChild(makeLine('body', 0, ''));
    afterStructure();
  }
  function renumber() {
    var els = lineEls();
    var nums = L.numbering(els.map(function (el) { return { s: styleOf(el), i: indentOf(el), t: lineText(el, false), n: typedOf(el) }; }));
    els.forEach(function (el, k) {
      if (nums[k]) { if (el.getAttribute('data-n') !== String(nums[k])) el.setAttribute('data-n', String(nums[k])); }
      else if (el.hasAttribute('data-n')) el.removeAttribute('data-n');
    });
  }
  function updateEmpty() {
    var els = lineEls();
    var empty = els.length <= 1 && (!els[0] || (!lineText(els[0], true) && !els[0].querySelector('.live')));
    editor.classList.toggle('is-empty', empty);
  }
  function afterStructure() { renumber(); updateEmpty(); updateFmt(); }

  /* ----- caret / selection, as (line index, text offset) ----- */
  function lineOfPoint(node, off) {
    if (node === editor) {
      var kids = editor.childNodes;
      if (!kids.length) return null;
      var k = kids[Math.min(off, kids.length - 1)];
      return isLineEl(k) ? k : null;
    }
    while (node && node.parentNode !== editor) node = node.parentNode;
    return isLineEl(node) ? node : null;
  }
  function offsetIn(el, node, off) {
    if (node === editor) return 0;
    try {
      var r = document.createRange();
      r.setStart(el, 0); r.setEnd(node, off);
      return cleanText(r.toString()).length;
    } catch (e) { return 0; }
  }
  function selInfo() {
    var sel = window.getSelection ? window.getSelection() : null;
    if (!sel || !sel.rangeCount) return null;
    var r = sel.getRangeAt(0);
    if (!editor.contains(r.startContainer) || !editor.contains(r.endContainer)) return null;
    var a = lineOfPoint(r.startContainer, r.startOffset), b = lineOfPoint(r.endContainer, r.endOffset);
    if (!a || !b) return null;
    var els = lineEls();
    return {
      a: els.indexOf(a), b: els.indexOf(b), aEl: a, bEl: b, collapsed: r.collapsed,
      aOff: offsetIn(a, r.startContainer, r.startOffset), bOff: offsetIn(b, r.endContainer, r.endOffset)
    };
  }
  function pointAt(el, off) {
    var left = Math.max(0, off || 0), kids = el.childNodes, k;
    for (k = 0; k < kids.length; k++) {
      var c = kids[k];
      if (c.nodeType === 3) {
        if (left <= c.data.length) return { node: c, off: left };
        left -= c.data.length;
      } else if (isLive(c)) {
        if (left === 0) return { node: el, off: k };
        left -= c.textContent.length;
        if (left <= 0) return { node: el, off: k + 1 };
      }
    }
    var end = kids.length;
    while (end > 0 && kids[end - 1].nodeType === 1 && kids[end - 1].tagName === 'BR') end--;
    return { node: el, off: end };
  }
  function setCaret(idx, off, idx2, off2) {
    var els = lineEls();
    if (!els.length) return;
    var el = els[Math.max(0, Math.min(idx, els.length - 1))];
    var p = pointAt(el, off), q = p;
    if (idx2 != null) {
      var el2 = els[Math.max(0, Math.min(idx2, els.length - 1))];
      q = pointAt(el2, off2);
    }
    try {
      var sel = window.getSelection(), r = document.createRange();
      r.setStart(p.node, p.off); r.setEnd(q.node, q.off);
      sel.removeAllRanges(); sel.addRange(r);
    } catch (e) { /* ignore */ }
  }
  /* the lines the format buttons act on: the selection, else where the caret last was */
  var lastSel = null;
  function targetLines() {
    var s = selInfo() || lastSel;
    var els = lineEls();
    if (!s) return els.length ? [els[els.length - 1]] : [];
    var a = Math.max(0, Math.min(s.a, s.b)), b = Math.min(els.length - 1, Math.max(s.a, s.b));
    return els.slice(a, b + 1);
  }
  document.addEventListener('selectionchange', function () {
    var s = selInfo();
    if (s) { lastSel = { a: s.a, b: s.b, off: s.bOff }; updateFmt(); }
  });

  /* ----- keep the DOM in shape: only .ln blocks; inside them only text, <br> and the live span ----- */
  function normalize() {
    var sel = window.getSelection ? window.getSelection() : null;
    var saved = null;
    if (sel && sel.rangeCount) { var r0 = sel.getRangeAt(0); if (editor.contains(r0.endContainer)) saved = { node: r0.endContainer, off: r0.endOffset }; }
    var moved = false;
    function flatten(c) {
      var txt = document.createTextNode(cleanText(lineText(c, false)));
      var lives = c.querySelectorAll ? c.querySelectorAll('.live') : [];
      if (saved && c.contains(saved.node)) { saved = { node: txt, off: Math.min(txt.data.length, offsetIn(c, saved.node, saved.off)) }; }
      c.parentNode.insertBefore(txt, c);
      Array.prototype.forEach.call(lives, function (lv) { c.parentNode.insertBefore(lv, c); });
      c.parentNode.removeChild(c);
      moved = true;
    }
    for (var pass = 0; pass < 4; pass++) {
      var again = false;
      /* top level */
      var kids = Array.prototype.slice.call(editor.childNodes), cur = null;
      kids.forEach(function (n) {
        if (isLineEl(n)) { cur = null; return; }
        moved = true;
        if (n.nodeType === 1 && BLOCK_RE.test(n.tagName)) {
          var d = document.createElement('div');
          d.className = 'ln';
          setStyle(d, STYLE_OK[n.getAttribute('data-s')] ? n.getAttribute('data-s') : 'body', parseInt(n.getAttribute('data-i'), 10) || 0);
          while (n.firstChild) d.appendChild(n.firstChild);
          editor.replaceChild(d, n);
          cur = null; again = true;
        } else if (n.nodeType === 3 && !n.data.length) {
          editor.removeChild(n);
        } else if (n.nodeType === 1 && n.tagName === 'BR') {
          if (cur) editor.removeChild(n);
          else { var e2 = makeLine('body', 0, ''); editor.replaceChild(e2, n); }
          cur = null;
        } else {
          if (!cur) { cur = document.createElement('div'); cur.className = 'ln'; setStyle(cur, 'body', 0); editor.insertBefore(cur, n); }
          cur.appendChild(n);
        }
      });
      /* inside lines */
      lineEls().forEach(function (el) {
        /* a block inside a line becomes its own line (after this one) */
        var kidsIn = Array.prototype.slice.call(el.childNodes), after = el, tail = null, seenBlock = false;
        kidsIn.forEach(function (c) {
          if (c.nodeType === 1 && BLOCK_RE.test(c.tagName)) {
            seenBlock = true; moved = true; again = true;
            editor.insertBefore(c, after.nextSibling); after = c; tail = null;
          } else if (seenBlock) {
            if (!tail) { tail = document.createElement('div'); tail.className = 'ln'; setStyle(tail, styleOf(el), indentOf(el)); editor.insertBefore(tail, after.nextSibling); after = tail; }
            tail.appendChild(c);
          }
        });
        Array.prototype.slice.call(el.childNodes).forEach(function (c) {
          if (c.nodeType === 3 || isLive(c)) return;
          if (c.nodeType === 1 && c.tagName === 'BR') return;
          if (c.nodeType === 1) flatten(c); else el.removeChild(c);
        });
        if (el.className !== 'ln') el.className = 'ln';
        if (el.hasAttribute('style')) el.removeAttribute('style');
        var s = styleOf(el), i = indentOf(el);
        if (el.getAttribute('data-s') !== s || el.getAttribute('data-i') !== String(i)) setStyle(el, s, i);
        if (!el.firstChild) el.appendChild(document.createElement('br'));
      });
      if (!again) break;
    }
    if (!lineEls().length) { editor.appendChild(makeLine('body', 0, '')); moved = true; }
    if (moved && saved && saved.node && document.documentElement.contains(saved.node)) {
      try { var r = document.createRange(); r.setStart(saved.node, Math.min(saved.off, saved.node.nodeType === 3 ? saved.node.data.length : saved.node.childNodes.length)); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); } catch (e) { /* ignore */ }
    }
    afterStructure();
  }

  /* ----- saving ----- */
  function scheduleSave() {
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(flushEditor, 400);
  }
  function loadText(text) {
    setText(text);
    state.raw = text;
    state.canon = getText();
  }

  /* ----- Return, Backspace, typed shortcuts ----- */
  var inCommand = false;
  function exec(cmd, val) {
    inCommand = true;
    try { return document.execCommand(cmd, false, val); } catch (e) { return false; } finally { inCommand = false; }
  }
  function doEnter() {
    var s = selInfo();
    if (!s) return false;
    var el = s.aEl, cur = { s: styleOf(el), i: indentOf(el) }, typed = el.getAttribute('data-typed');
    if (s.collapsed) {
      var full = lineText(el, true);
      var r = L.onReturn(cur, !full.trim(), full.slice(s.aOff).length === 0 ? true : false);
      if (r.kind === 'restyle') { setStyle(el, r.s, r.i); afterStructure(); scheduleSave(); return true; }
    }
    var restEmpty = s.collapsed ? lineText(el, true).slice(s.aOff).length === 0 : true;
    var rule = L.onReturn(cur, false, restEmpty);
    if (!exec('insertParagraph')) {
      /* no execCommand: split by hand */
      var before = lineText(el, false).slice(0, s.aOff), after = lineText(el, false).slice(s.aOff);
      clear(el); el.appendChild(before ? document.createTextNode(before) : document.createElement('br'));
      var nl = makeLine(rule.s, rule.i, after);
      editor.insertBefore(nl, el.nextSibling);
      setCaret(lineEls().indexOf(nl), 0);
    }
    normalize();
    var now = selInfo();
    if (now) {
      var nEl = now.aEl, prev = nEl.previousElementSibling;
      setStyle(nEl, rule.s, rule.i);
      if (prev && isLineEl(prev)) { setStyle(prev, cur.s, cur.i); if (typed) prev.setAttribute('data-typed', typed); }
    }
    afterStructure(); scheduleSave(); caretIntoView();
    return true;
  }
  function doBackspace() {
    var s = selInfo();
    if (!s || !s.collapsed || s.aOff !== 0) return false;
    var el = s.aEl, r = L.onBackspaceAtStart({ s: styleOf(el), i: indentOf(el) });
    if (!r) return false;
    setStyle(el, r.s, r.i); afterStructure(); scheduleSave();
    return true;
  }
  function doShortcut() {
    var s = selInfo();
    if (!s || !s.collapsed) return false;
    var before = lineText(s.aEl, true).slice(0, s.aOff), count = typedOf(s.aEl) && before.match(/^\d{1,3}([.)]) $/);
    if (styleOf(s.aEl) === 'number' && count) {   // "3. " became a list, then "2. ": he is counting down on one line, so it is plain text again
      var first = typedOf(s.aEl) + count[1] + ' ';
      setStyle(s.aEl, 'body', 0);
      setCaret(s.a, 0);
      exec('insertText', first); normalize();
      setCaret(s.a, first.length + before.length);
      afterStructure(); scheduleSave();
      return true;
    }
    if (styleOf(s.aEl) !== 'body') return false;
    var r = L.shortcut(before);
    if (!r) return false;
    var el = s.aEl, idx = s.a;
    setCaret(idx, 0, idx, s.aOff);
    if (!exec('delete')) { var t = lineText(el, false); clear(el); el.appendChild(t.slice(s.aOff) ? document.createTextNode(t.slice(s.aOff)) : document.createElement('br')); }
    normalize();
    setStyle(lineEls()[idx] || el, r.s, r.i);
    if (r.s === 'number' && lineEls()[idx]) lineEls()[idx].setAttribute('data-typed', parseInt(before, 10));   // the number he typed
    setCaret(idx, 0);
    afterStructure(); scheduleSave();
    return true;
  }
  /* paste: plain text only, one line per line */
  function insertPlain(text) {
    text = String(text || '').replace(/\r\n?/g, '\n');
    if (!text) return;
    var parts = text.split('\n');
    if (parts.length === 1) { if (!exec('insertText', parts[0])) document.execCommand('insertText', false, parts[0]); normalize(); scheduleSave(); return; }
    var s = selInfo();
    if (!s) return;
    if (!s.collapsed) { exec('delete'); normalize(); s = selInfo(); if (!s) return; }
    var el = s.aEl, full = lineText(el, false), headTxt = full.slice(0, s.aOff), tailTxt = full.slice(s.aOff);
    var live = el.querySelector('.live');
    var parsed = parts.map(L.parseLine);
    clear(el);
    var firstText = headTxt + parts[0];
    el.appendChild(firstText ? document.createTextNode(firstText) : document.createElement('br'));
    if (live) el.appendChild(live);
    var after = el, lastEl = el;
    for (var k = 1; k < parsed.length; k++) {
      var p = parsed[k], t = p.t + (k === parsed.length - 1 ? tailTxt : '');
      lastEl = makeLine(p.s, p.i, t);
      editor.insertBefore(lastEl, after.nextSibling); after = lastEl;
    }
    afterStructure();
    var li = lineEls().indexOf(lastEl);
    setCaret(li, lineText(lastEl, true).length - tailTxt.length);
    scheduleSave(); caretIntoView();
  }

  var composing = false;
  editor.addEventListener('compositionstart', function () { composing = true; });
  editor.addEventListener('compositionend', function () { composing = false; });
  editor.addEventListener('beforeinput', function (e) {
    if (composing || inCommand) return;
    var t = e.inputType;
    if (t === 'insertParagraph' || t === 'insertLineBreak') { e.preventDefault(); doEnter(); return; }
    if (t === 'deleteContentBackward') { if (doBackspace()) e.preventDefault(); return; }
    if (/^format/.test(t)) { e.preventDefault(); return; }
    if (t === 'insertFromPaste' || t === 'insertFromDrop') {
      var dt = e.dataTransfer;
      var txt = dt && dt.getData ? dt.getData('text/plain') : null;
      if (txt != null) { e.preventDefault(); insertPlain(txt); }
    }
  });
  editor.addEventListener('paste', function (e) {
    var cd = e.clipboardData || window.clipboardData;
    if (!cd) return;
    e.preventDefault();
    insertPlain(cd.getData('text/plain') || cd.getData('Text') || '');
  });
  editor.addEventListener('drop', function (e) {
    var dt = e.dataTransfer;
    if (!dt) return;
    e.preventDefault();
    insertPlain(dt.getData('text/plain') || '');
  });
  editor.addEventListener('input', function (e) {
    if (inCommand) return;
    normalize();
    if (e && e.inputType === 'insertText' && e.data === ' ') doShortcut();
    scheduleSave();
  });
  editor.addEventListener('blur', function () { flushEditor(); });

  /* ----- styles and lists ----- */
  /* a style, list or indent change is its own Undo step (SPEC): typing just before it is saved as a separate step
     first, and the change is saved at once so typing right after it starts a new step too */
  function styleStepStart() { flushEditor(); state.lastEditAt = 0; }
  function styleStepEnd() { afterStructure(); flushEditor(); state.lastEditAt = 0; }
  function applyStyle(s) {
    styleStepStart();
    var els = targetLines();
    els.forEach(function (el) {
      if (L.isList(s)) setStyle(el, s, L.isList(styleOf(el)) ? indentOf(el) : 0);
      else setStyle(el, s, 0);
    });
    styleStepEnd();
  }
  function toggleList(s) {
    styleStepStart();
    var els = targetLines();
    var allOn = els.length && els.every(function (el) { return styleOf(el) === s; });
    els.forEach(function (el) {
      var r = allOn ? { s: 'body', i: 0 } : L.toggleList({ s: styleOf(el) === s ? 'body' : styleOf(el), i: indentOf(el) }, s);
      setStyle(el, r.s, r.i);
    });
    styleStepEnd();
  }
  function shiftEl(el, dir) {
    var r = L.shift({ s: styleOf(el), i: indentOf(el) }, dir);
    if (!r) return false;
    setStyle(el, r.s, r.i);
    return true;
  }
  function shiftLines(els, dir) {
    var any = false;
    styleStepStart();
    els.forEach(function (el) { if (shiftEl(el, dir)) any = true; });
    if (any) styleStepEnd();
    return any;
  }
  editor.addEventListener('keydown', function (e) {
    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      shiftLines(targetLines(), e.shiftKey ? -1 : 1);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && !e.altKey && /^[biu]$/i.test(e.key)) e.preventDefault();  /* plain text: no bold/italic */
  });

  /* ----- swipe a line right to indent, left to outdent (like Notes) ----- */
  function lineAtY(clientY) {
    var els = lineEls();
    for (var k = 0; k < els.length; k++) {
      var r = els[k].getBoundingClientRect();
      if (clientY < r.bottom || k === els.length - 1) return els[k];
    }
    return null;
  }
  var sw = null;
  editor.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1) { sw = null; return; }
    var t = e.touches[0];
    if (t.clientX < 24 || t.clientX > window.innerWidth - 24) { sw = null; return; }  /* leave edge swipes to iOS */
    sw = { x: t.clientX, y: t.clientY, t: Date.now(), lock: null };
  }, { passive: true });
  editor.addEventListener('touchmove', function (e) {
    if (!sw || e.touches.length !== 1) return;
    var t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (sw.lock === null && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
      sw.lock = Math.abs(dx) > Math.abs(dy) * 1.8 ? 'h' : 'v';
    }
    if (sw.lock === 'h' && e.cancelable) e.preventDefault();
  }, { passive: false });
  editor.addEventListener('touchend', function (e) {
    var g = sw; sw = null;
    if (!g || g.lock !== 'h') return;
    var t = e.changedTouches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (Math.abs(dx) < 44 || Math.abs(dy) > 30 || Date.now() - g.t > 700) return;
    var s = selInfo();
    if (s && !s.collapsed) return;   /* don't fight text selection */
    var el = lineAtY(g.y);
    if (el && shiftLines([el], dx > 0 ? 1 : -1) && e.cancelable) e.preventDefault();
  }, { passive: false });
  editor.addEventListener('touchcancel', function () { sw = null; });

  /* ----- the format row ----- */
  var fmtMain = $('fmt-main'), fmtStyles = $('fmt-styles'), fmtBar = $('editor-bar');
  function updateFmt() {
    var s = selInfo() || lastSel;
    var els = lineEls();
    var el = s ? els[Math.min(s.a, els.length - 1)] : null;
    var st = el ? styleOf(el) : 'body';
    $('fmt-bullet').setAttribute('aria-pressed', String(st === 'bullet'));
    $('fmt-number').setAttribute('aria-pressed', String(st === 'number'));
    Array.prototype.forEach.call(fmtStyles.querySelectorAll('.style-btn'), function (b) {
      var on = b.getAttribute('data-style') === st;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }
  function showStyles(on) {
    fmtStyles.hidden = !on; fmtMain.hidden = on;
    if (on) {
      updateFmt();
      var cur = fmtStyles.querySelector('.style-btn.is-on');
      if (cur && cur.scrollIntoView) { try { cur.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* ignore */ } }
    }
  }
  /* buttons never take focus from the editor, so the keyboard stays up */
  function keepFocus(e) { if (e.target.closest && e.target.closest('button')) e.preventDefault(); }
  fmtBar.addEventListener('pointerdown', keepFocus);

  /* caret pad: press the empty middle of the row and drag to move the cursor.
     Sideways moves by character, up/down by line, with the whole keyboard's height
     below the thumb. Nothing here takes focus from the note. */
  (function () {
    var pad = fmtBar.querySelector('.fmt-mid');
    if (!pad) return;
    var STEP_X = 9, STEP_Y = 20, st = null;
    function move(dir, unit, n) {
      var sel = window.getSelection ? window.getSelection() : null;
      if (!sel || typeof sel.modify !== 'function' || !sel.rangeCount) return;
      if (!editor.contains(sel.anchorNode)) return;
      for (var i = 0; i < n; i++) { try { sel.modify('move', dir, unit); } catch (e) { return; } }
    }
    function onMove(e) {
      if (!st || e.pointerId !== st.id) return;
      e.preventDefault();
      var dx = e.clientX - st.x, dy = e.clientY - st.y;
      var nx = dx > 0 ? Math.floor(dx / STEP_X) : Math.ceil(dx / STEP_X);
      var ny = dy > 0 ? Math.floor(dy / STEP_Y) : Math.ceil(dy / STEP_Y);
      if (nx !== st.nx) { move(nx > st.nx ? 'forward' : 'backward', 'character', Math.abs(nx - st.nx)); st.nx = nx; }
      if (ny !== st.ny) { move(ny > st.ny ? 'forward' : 'backward', 'line', Math.abs(ny - st.ny)); st.ny = ny; }
      if (typeof caretIntoView === 'function') { try { caretIntoView(); } catch (err) { /* ignore */ } }
    }
    function end(e) {
      if (!st || (e && e.pointerId !== st.id)) return;
      st = null; fmtBar.classList.remove('is-padding');
    }
    pad.addEventListener('pointerdown', function (e) {
      if (fmtBar.classList.contains('is-listening')) return;
      e.preventDefault();
      st = { id: e.pointerId, x: e.clientX, y: e.clientY, nx: 0, ny: 0 };
      fmtBar.classList.add('is-padding');
      try { pad.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    pad.addEventListener('pointermove', onMove);
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    BC._caretPad = { move: move };
  })();
  fmtBar.addEventListener('mousedown', keepFocus);
  $('fmt-aa').addEventListener('click', function () { showStyles(true); });
  $('fmt-back').addEventListener('click', function () { showStyles(false); });
  $('fmt-bullet').addEventListener('click', function () { toggleList('bullet'); });
  $('fmt-number').addEventListener('click', function () { toggleList('number'); });
  Array.prototype.forEach.call(fmtStyles.querySelectorAll('.style-btn'), function (b) {
    b.addEventListener('click', function () { applyStyle(b.getAttribute('data-style')); showStyles(false); });
  });

  /* ---------- mic: talk like Claude; grey words until you stop ---------- */
  var MIC_REFUSED = 'The mic can’t run here yet. Use the keyboard mic for now.';
  var mic = { on: false, fake: false, rec: null, span: null, done: '', sess: '', interim: '', lead: false, trail: false, token: 0, lastStart: 0, quick: 0, heard: false };
  function micApi() { return window.SpeechRecognition || window.webkitSpeechRecognition || null; }
  function joinWords(arr) { return arr.map(function (x) { return String(x || '').trim(); }).filter(Boolean).join(' ').replace(/\s+/g, ' '); }
  function micUI() {
    var b = $('mic-button');
    b.setAttribute('aria-pressed', String(mic.on));
    b.setAttribute('aria-label', mic.on ? 'Stop talking' : 'Talk');
    fmtBar.classList.toggle('is-listening', mic.on);
  }
  function beginLive() {
    var span = document.createElement('span');
    span.className = 'live';
    span.setAttribute('contenteditable', 'false');
    var s = selInfo(), els = lineEls(), el, off;
    if (s) { el = s.collapsed ? s.aEl : s.bEl; off = s.collapsed ? s.aOff : s.bOff; }
    else if (lastSel && els[lastSel.b]) { el = els[lastSel.b]; off = Math.min(lastSel.off || 0, lineText(el, true).length); }
    else { el = els[els.length - 1]; off = lineText(el, true).length; }
    var p = pointAt(el, off);
    try {
      var r = document.createRange(); r.setStart(p.node, p.off); r.collapse(true); r.insertNode(span);
    } catch (e) { el.appendChild(span); }
    var full = lineText(el, true), pos = offsetIn(el, span.parentNode, Array.prototype.indexOf.call(span.parentNode.childNodes, span));
    mic.lead = pos > 0 && !/\s$/.test(full.slice(0, pos));
    mic.trail = pos < full.length && !/^\s/.test(full.slice(pos));
    mic.span = span; mic.on = true; mic.done = ''; mic.sess = ''; mic.interim = ''; mic.heard = false;
    micUI(); updateEmpty();
  }
  function renderLive() {
    if (!mic.span) return;
    var finals = joinWords([mic.done, mic.sess]), words = joinWords([finals, mic.interim]);
    mic.span.textContent = words ? (mic.lead ? ' ' : '') + words + (mic.trail ? ' ' : '') : '';
    mic.span.setAttribute('data-final', String(finals.length));
    updateEmpty();
  }
  function micStart() {
    if (mic.on) return;
    var Api = micApi();
    if (!Api) { toast(MIC_REFUSED); return; }
    var rec;
    try { rec = new Api(); } catch (e) { toast(MIC_REFUSED); return; }
    try { rec.continuous = true; rec.interimResults = true; rec.lang = navigator.language || 'en-US'; } catch (e) { /* ignore */ }
    beginLive();
    mic.fake = false; mic.rec = rec; mic.quick = 0;
    var tok = ++mic.token;
    rec.onresult = function (ev) {
      if (tok !== mic.token || !mic.on) return;
      var f = '', it = '';
      for (var k = 0; k < ev.results.length; k++) {
        var res = ev.results[k], tr = res && res[0] ? res[0].transcript : '';
        if (res.isFinal) f += ' ' + tr; else it += ' ' + tr;
      }
      mic.sess = f; mic.interim = it; mic.heard = true;
      renderLive();
    };
    rec.onerror = function (ev) {
      if (tok !== mic.token) return;
      var c = ev && ev.error;
      if (c === 'not-allowed' || c === 'service-not-allowed') { micStop(); toast(mic.heard ? 'The mic stopped. Tap it to talk again.' : MIC_REFUSED); }
      else if (c === 'audio-capture') { micStop(); toast('No microphone was found.'); }
      else if (c === 'network') { micStop(); toast('The mic needs signal. Try again when you have it.'); }
      /* no-speech, aborted: the end handler starts it again */
    };
    rec.onend = function () {
      if (tok !== mic.token) return;
      mic.done = joinWords([mic.done, mic.sess]); mic.sess = ''; mic.interim = '';
      renderLive();
      if (!mic.on) return;
      var now = Date.now();
      mic.quick = now - mic.lastStart < 1500 ? mic.quick + 1 : 0;
      if (mic.quick >= 4) { micStop(); toast('The mic stopped. Tap it to talk again.'); return; }
      try { mic.lastStart = now; rec.start(); } catch (e) { micStop(); }
    };
    try { mic.lastStart = Date.now(); rec.start(); }
    catch (e) { micStop(); toast(MIC_REFUSED); }
  }
  /* stop: every grey word becomes normal text in the note, saved */
  function micStop() {
    if (!mic.on && !mic.span) return;
    var rec = mic.rec;
    mic.on = false; mic.token++; mic.rec = null;
    if (rec) { try { rec.onresult = rec.onerror = rec.onend = null; } catch (e) { /* ignore */ } try { rec.stop(); } catch (e) { /* ignore */ } }
    var span = mic.span;
    mic.span = null;
    if (span && span.parentNode) {
      var el = span.parentNode, txt = span.textContent;
      var s = selInfo(), els = lineEls();
      var caretLine = s ? s.a : -1, caretOff = s ? s.aOff : 0;
      var spanLine = els.indexOf(el);
      if (txt.trim()) el.replaceChild(document.createTextNode(txt), span); else el.removeChild(span);
      el.normalize();
      if (!el.firstChild) el.appendChild(document.createElement('br'));
      if (s && document.activeElement === editor) setCaret(caretLine, caretOff);
      else if (spanLine >= 0) lastSel = { a: spanLine, b: spanLine, off: 0 };
    }
    mic.done = mic.sess = mic.interim = '';
    micUI(); afterStructure();
    flushEditor();
  }
  var micBtn = $('mic-button');
  micBtn.addEventListener('click', function () { if (mic.on) micStop(); else micStart(); });
  editor.addEventListener('blur', function () { if (mic.on && !mic.fake) setTimeout(function () { if (document.activeElement !== editor && mic.on) micStop(); }, 0); });
  /* test hook: _feed fakes recognition results so grey-then-solid can be checked with no microphone */
  BC._mic = {
    start: micStart,
    stop: micStop,
    _feed: function (interimText, finalText) {
      if (!mic.on) { beginLive(); mic.fake = true; }
      if (finalText) mic.sess = joinWords([mic.sess, finalText]);
      mic.interim = interimText || '';
      renderLive();
    },
    active: function () { return mic.on; }
  };

  /* ---------- open / close notes ---------- */
  /* on a phone the tapped row opens into the note, and the note closes back into its row */
  function setScreen(s) {
    var was = app.getAttribute('data-screen');
    app.setAttribute('data-screen', s);
    if (was === s || isWide()) return;
    var li = state.zoomId && swLi(state.zoomId);
    move('zoom', app, li && li.querySelector('.row'), s === 'editor');
  }
  function flushEditor() {
    if (state.saveTimer) { clearTimeout(state.saveTimer); state.saveTimer = null; }
    if (!state.current) return;
    var n = BC.store.get(state.current);
    if (!n || n.deleted) return;
    var cur = getText();
    if (cur === state.canon) return;   /* untouched: keep the note's text exactly as stored */
    var outside = n.text !== state.raw;   /* the note changed underneath while typing (the other device's edit landed) */
    state.canon = cur; state.raw = cur;
    if (cur !== n.text) {
      var theirs = n.text;
      if (outside) resetUndo();
      rememberText(theirs); BC.store.update(n.id, { text: cur });
      if (outside) BC.store.keepCopy(n.id, theirs);   /* keep that version as "(other copy)" instead of typing over it, the same copy the sync makes */
    }
  }
  /* ---------- Undo (the ••• menu): steps back through this note's own changes made on this device ----------
     One step = a burst of typing (saves less than UNDO_GAP apart join into one step), a style or indent change,
     or a Move. An undo is an ordinary edit: it is saved and synced like typing, so it never fights the sync.
     When the note changes from somewhere else (the other device, or a Claude action with its own Undo bar)
     the steps are dropped, so Undo can never wipe words it did not see written here. */
  var UNDO_GAP = 2000, UNDO_MAX = 100;
  function rememberText(prevText) {
    var now = Date.now(), top = state.undo[state.undo.length - 1];
    if (!top || top.kind !== 'text' || now - state.lastEditAt > UNDO_GAP) {
      state.undo.push({ kind: 'text', text: prevText });
      if (state.undo.length > UNDO_MAX) state.undo.shift();
    }
    state.lastEditAt = now;
  }
  function resetUndo() { state.undo = []; state.lastEditAt = 0; }
  function undoLast() {
    if (mic.on || mic.span) micStop();
    flushEditor();
    var id = state.current, n = id && BC.store.get(id);
    var step = state.undo.pop();
    state.lastEditAt = 0;
    if (!n || n.deleted || !step) { toast('Nothing to undo.'); return; }
    if (step.kind === 'shelf') {
      BC.store.update(id, { shelf: step.shelf });
      if (!state.query) state.shelf = step.shelf;
      toast('Moved back to ' + NAMES[step.shelf] + '.');
      renderAll();
      return;
    }
    loadText(step.text);              /* raw now matches, so the store listener will not reload over it */
    BC.store.update(id, { text: step.text });
    toast('Undone.');
  }
  function releaseCurrent() {
    if (!state.current) return;
    if (mic.on || mic.span) micStop();
    flushEditor();
    var id = state.current, n = BC.store.get(id);
    state.current = null;
    if (n && !n.deleted && !L.plain(n.text).trim()) BC.store.discard(id);
  }
  function showEditorBody(on) {
    $('editor-body').hidden = !on;
    $('editor-empty').hidden = on;
    moreBtn.hidden = $('editor-organize').hidden = !on;
  }
  function renderMeta() {
    var n = state.current ? BC.store.get(state.current) : null;
    $('editor-meta').textContent = n ? NAMES[n.shelf] : '';
    if (BC.treeUi) BC.treeUi.noteShown(n);
  }
  function openNote(id, opts) {
    var n = BC.store.get(id);
    if (!n || n.deleted) return;
    if (state.select) setSelect(false);   /* a note opened from "Organize together": picking is over */
    if (state.current && state.current !== id) releaseCurrent();
    if (state.current !== id) resetUndo();
    setTree(false);
    state.current = id;
    if (n.shelf !== state.shelf && !state.query) state.shelf = n.shelf;
    loadText(n.text);
    lastSel = null;
    showStyles(false);
    showEditorBody(true);
    state.zoomId = id;
    setScreen('editor');
    closeMenu();
    renderMeta(); renderList();
    editor.scrollTop = 0;
    if (opts && opts.focus) {
      try { editor.focus(); } catch (e) { /* ignore */ }
      var els = lineEls(), last = els.length - 1;
      if (!L.plain(n.text).trim()) setCaret(0, 0); else setCaret(last, lineText(els[last], true).length);
      updateFmt();
    }
  }
  function closeEditor() {
    releaseCurrent();
    closeMenu();
    if (isWide()) showEditorBody(false);
    setScreen('list');
    renderList();
  }

  /* ---------- Done drops the keyboard ---------- */
  var doneBtn = $('editor-done');
  var doneTimer = null;
  editor.addEventListener('focus', function () { clearTimeout(doneTimer); if (doneBtn) doneBtn.hidden = false; app.classList.add('editing'); });
  editor.addEventListener('blur', function () {
    clearTimeout(doneTimer);
    doneTimer = setTimeout(function () {
      if (document.activeElement !== editor) { if (doneBtn) doneBtn.hidden = true; app.classList.remove('editing'); }
    }, 250);
  });
  if (doneBtn) {
    doneBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); });
    doneBtn.addEventListener('click', function () { if (mic.on || mic.span) micStop(); editor.blur(); flushEditor(); doneBtn.hidden = true; });
  }
  /* keep the line being typed above the keyboard */
  function caretIntoView() {
    if (document.activeElement !== editor) return;
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    var r = sel.getRangeAt(0).getBoundingClientRect(), box = editor.getBoundingClientRect();
    if (!r || (!r.top && !r.bottom)) {
      var s = selInfo();
      if (!s) return;
      r = s.aEl.getBoundingClientRect();
    }
    if (r.bottom > box.bottom - 12) editor.scrollTop += r.bottom - box.bottom + 24;
    else if (r.top < box.top + 4) editor.scrollTop -= box.top - r.top + 12;
  }
  $('back-button').addEventListener('click', closeEditor);
  document.addEventListener('visibilitychange', function () { if (document.hidden) { if (mic.on || mic.span) micStop(); flushEditor(); } });
  window.addEventListener('pagehide', flushEditor);

  /* test hook */
  BC._typing = {
    getText: getText, setText: function (t) { loadText(t); }, lines: model, setCaret: setCaret,
    enter: doEnter,
    backspace: function () { if (!doBackspace()) { exec('delete'); normalize(); scheduleSave(); } },
    type: function (str) { exec('insertText', str); normalize(); if (str === ' ') doShortcut(); scheduleSave(); },
    paste: insertPlain,
    tab: function (shift) { return shiftLines(targetLines(), shift ? -1 : 1); },
    swipe: function (idx, dx) { var el = lineEls()[idx]; return el ? shiftLines([el], dx > 0 ? 1 : -1) : false; },
    applyStyle: applyStyle, toggleList: toggleList, showStyles: showStyles,
    lineAtY: function (y) { return lineEls().indexOf(lineAtY(y)); },
    normalize: normalize
  };

  /* ---------- moves, delete ---------- */
  /* the editor's Move (note menu) and the list's swipe Move share this: the note leaves its tab (no copy is kept), with Undo */
  function moveTo(shelf, listId) {
    if (!listId) flushEditor();
    var id = listId || state.current, n = id && BC.store.get(id);
    if (!n || n.shelf === shelf) return;
    var prev = n.shelf;
    if (!listId || listId === state.current) { state.undo.push({ kind: 'shelf', shelf: prev }); state.lastEditAt = 0; }
    BC.store.update(id, { shelf: shelf });
    if (!listId && !state.query) state.shelf = shelf;
    toast('Moved to ' + NAMES[shelf] + '.', {
      actionLabel: 'Undo',
      onAction: function () {
        var top = state.undo[state.undo.length - 1];
        if (id === state.current && top && top.kind === 'shelf' && top.shelf === prev) state.undo.pop();
        BC.store.update(id, { shelf: prev }); if (!listId && !state.query) state.shelf = prev; renderAll();
      }
    });
    renderAll();
  }
  function deleteCurrent() {
    if (mic.on || mic.span) micStop();
    flushEditor();
    var id = state.current;
    if (!id) return;
    var wasWide = isWide();
    var undo = BC.store.remove(id);
    state.current = null;
    if (wasWide) showEditorBody(false);
    setScreen('list');
    toast('Deleted.', { actionLabel: 'Undo', onAction: function () { undo(); openNote(id); } });
    renderAll();
  }
  /* delete from the list: same remove and same Undo bar; Undo just brings the row back */
  function deleteNote(id) {
    if (id === state.current) { deleteCurrent(); return; }
    if (!BC.store.get(id)) return;
    var undo = BC.store.remove(id);
    toast('Deleted.', { actionLabel: 'Undo', onAction: function () { undo(); } });
    renderAll();
  }

  /* ---------- More menu: every action, each with a one-line description ---------- */
  var DESC = {
    organize: 'Your words into a script or outline',
    prompter: 'Read it full screen',
    film: 'Record yourself with your words on screen',
    'copy-claude': 'Copies it for a Claude chat',
    'send-notion': 'Adds it to Notion'
  };
  function actionsFor(n) {
    return BC.actions.list().filter(function (a) { return !a.shelves || a.shelves.indexOf(n.shelf) >= 0; });
  }
  function runAction(a) {
    if (mic.on || mic.span) micStop();
    flushEditor();
    var n = state.current && BC.store.get(state.current);
    if (!n || typeof a.run !== 'function') return;
    try { a.run(n); } catch (err) { if (window.console) console.error(err); toast('That didn’t work. Try again.'); }
  }
  function menuItem(id, label, desc, cls, fn) {
    var b = h('button', { class: 'menu-item' + (cls ? ' ' + cls : ''), type: 'button', role: 'menuitem', id: id });
    b.appendChild(h('span', { class: 'mi-name' }, label));
    if (desc) b.appendChild(h('span', { class: 'mi-desc' }, desc));
    b.addEventListener('click', function () { closeMenu(); fn(); });
    moreMenu.appendChild(b);
  }
  function buildMenu() {
    var n = state.current ? BC.store.get(state.current) : null;
    clear(moreMenu);
    if (!n) return;
    var step = state.undo[state.undo.length - 1];
    var canUndo = !!step || state.canon !== getText();
    menuItem('undo-edit', 'Undo', !canUndo ? 'Nothing to undo yet' : step && step.kind === 'shelf' && state.canon === getText() ? 'Puts it back in ' + NAMES[step.shelf] : 'Takes back your last change', canUndo ? '' : 'disabled', undoLast);
    if (!canUndo) moreMenu.lastChild.disabled = true;
    actionsFor(n).forEach(function (a) {
      menuItem('action-' + a.id, a.label || a.id, a.description || DESC[a.id] || '', '', function () { runAction(a); });
    });
    var from = n.origin && n.origin.ids && BC.store.get(n.origin.ids[0]);
    if (from && !from.deleted) menuItem('open-original', 'Open the original', 'The note this was made from', '', function () { openNote(from.id); });
    if (FWD[n.shelf]) menuItem('move-forward', 'Move to ' + NAMES[FWD[n.shelf]], 'Sends it to that tab', '', function () { moveTo(FWD[n.shelf]); });
    if (BACK[n.shelf]) menuItem('move-back', 'Move to ' + NAMES[BACK[n.shelf]], 'Sends it to that tab', '', function () { moveTo(BACK[n.shelf]); });
    menuItem('delete-note', 'Delete', '', 'danger', deleteCurrent);
  }
  function refreshMenu() { if (!moreMenu.hidden) buildMenu(); }
  function closeMenu() {
    moreMenu.hidden = true;
    moreBtn.setAttribute('aria-expanded', 'false');
  }
  moreBtn.addEventListener('click', function () {
    if (!moreMenu.hidden) { closeMenu(); return; }
    flushEditor();
    buildMenu();
    moreMenu.hidden = false;
    move('drop', moreMenu);
    moreBtn.setAttribute('aria-expanded', 'true');
  });
  document.addEventListener('click', function (e) {
    if (moreMenu.hidden) return;
    if (moreMenu.contains(e.target) || moreBtn.contains(e.target)) return;
    closeMenu();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!moreMenu.hidden) { closeMenu(); try { moreBtn.focus(); } catch (x) { /* ignore */ } }
  });

  BC.actions.on(function () { refreshMenu(); renderSelectBar(); });

  /* ---------- Organize, right on the note ---------- */
  $('editor-organize').addEventListener('click', function () {
    closeMenu();
    var a = BC.actions.list().filter(function (x) { return x.id === 'organize'; })[0];
    if (a) runAction(a);
  });

  /* ---------- new note ---------- */
  $('new-note').addEventListener('click', function () {
    var shelf = state.query ? 'thoughts' : state.shelf;
    if (state.query) { state.query = ''; searchEl.value = ''; }
    state.shelf = shelf;
    var n = BC.store.create({ shelf: shelf, text: '' });
    openNote(n.id, { focus: true });
  });

  /* ---------- BC.ui ---------- */
  BC.ui.toast = toast; BC.ui.toastWaits = toastWaits; BC.ui.hideToast = hideToast;
  BC.ui.openPanel = openPanel;
  BC.ui.openNote = function (id) { openNote(id); };
  BC.ui.openShelf = function (shelf) {   /* the list, on that tab, with its rows arriving */
    if (SHELVES.indexOf(shelf) < 0) return;
    setTree(false);
    state.shelf = shelf;
    if (state.query) { state.query = ''; searchEl.value = ''; }
    if (state.current) closeEditor(); else renderList();
    listEl.scrollTop = 0;
    move('arrive', listEl);
  };
  BC.ui.currentNoteId = function () { return state.current; };
  BC.ui.isWide = isWide;
  BC.ui.runAction = function (id) { var a = BC.actions.list().filter(function (x) { return x.id === id; })[0]; if (a) runAction(a); };
  BC.ui.openTree = function (on) { setTree(on !== false); renderList(); if (state.tree) $('tree-list').scrollTop = 0; };
  BC.ui.flushEditor = flushEditor;

  /* ---------- store changes ---------- */
  function renderAll() { renderSync(); renderList(); renderMeta(); refreshMenu(); renderSelectBar(); }
  BC.store.on(function () {
    renderSync();
    if (state.current) {
      var n = BC.store.get(state.current);
      if (!n || n.deleted) {
        state.current = null;
        if (isWide()) showEditorBody(false);
        setScreen('list');
      } else if (!state.saveTimer && n.text !== state.raw && !mic.on && !mic.span) {
        /* changed by sync or another script (not by typing): refresh, keep the caret line.
           Undo steps are dropped: they were taken against text that is no longer there. */
        resetUndo();
        var had = document.activeElement === editor ? selInfo() : null;
        loadText(n.text);
        if (had) setCaret(had.a, had.aOff);
      }
    }
    renderList(); renderMeta(); refreshMenu(); renderSelectBar();
  });
  window.addEventListener('online', renderSync);
  window.addEventListener('offline', renderSync);
  setInterval(renderSync, 5000);

  /* ---------- keyboard / viewport ---------- */
  function fitViewport() {
    var vv = window.visualViewport;
    if (vv) {
      app.style.height = Math.round(vv.height) + 'px';
      app.style.transform = vv.offsetTop ? 'translate3d(0,' + Math.round(vv.offsetTop) + 'px,0)' : '';
      /* keyboard up: the format row sits on it, so drop the safe-area gap and hide the tabs */
      app.classList.toggle('kb-up', window.innerHeight - vv.height > 120);
      setTimeout(caretIntoView, 60);
    } else {
      app.style.height = '';
    }
    if (window.scrollX || window.scrollY) { try { window.scrollTo(0, 0); } catch (e) { /* ignore */ } }
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitViewport);
    window.visualViewport.addEventListener('scroll', fitViewport);
  }
  window.addEventListener('resize', function () {
    fitViewport();
    if (isWide() && !state.current) showEditorBody(false);
  });
  window.addEventListener('scroll', function () { if (window.scrollX || window.scrollY) { try { window.scrollTo(0, 0); } catch (e) { /* ignore */ } } });
  fitViewport();

  /* ---------- first run ---------- */
  function welcome() {
    if (BC.store.all().length || lsGet('bcws.welcomed')) return;
    try { if (BC.SERVER_URL && localStorage.getItem('bc.syncKey')) { lsSet('bcws.welcomed', '1'); return; } } catch (e) {}  // a connected device gets its notes from the server
    var lines = [
      '# How this works',
      'Notes live in three tabs: Thoughts, Outlines, Scripts. Dump ideas in Thoughts first, in your own words.',
      'Tap New note and start typing, or tap the mic and talk. It saves itself.',
      '- Aa above the keyboard sets a title, heading or list.',
      '- Swipe a line right to make it a sub-bullet, left to undo it.',
      '- Organize turns the note into a script, an outline or several videos. Claude moves your own words and adds only labels. It never writes your script.',
      'The … menu at the top holds the rest:',
      '- Undo takes back your last change to the note you have open.',
      '- Teleprompter runs any note full screen so you can read it to camera.',
      '- Film records you on this phone with your words on screen. It works in Safari and in the phone app, not inside the Claude app.',
      '- Send to Claude copies a note for a Claude chat. Send to Notion files it in your Notion.',
      '- Move to Outlines, then Scripts, when a note is ready.'
    ];
    BC.store.create({ shelf: 'thoughts', text: lines.join('\n') });
    lsSet('bcws.welcomed', '1');
  }

  BC.store.ready.then(function () {
    welcome();
    showEditorBody(false);
    setScreen('list');
    renderAll();
    move('arrive', listEl);
  });
})();
