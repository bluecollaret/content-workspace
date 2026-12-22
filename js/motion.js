/* How things move and press. Paul's picks of 2026-12-18 (system-building/context/app-layouts-v2.md), same numbers:
   press = raised key, down on the next frame, held at least 80 ms, back up in 120 ms; a list arriving = "Quickest,
   bounce" at Faster; switching views = "Pour across" at Faster; rows opening = "Slide out, clean" at Faster.
   Opening a note is the one change from his pick: the same zoom from the row you tapped, at 380 ms instead of 1375,
   because a note has to be ready to type in. Everything here is off under reduced motion, and nothing waits on it. */
(function () {
  'use strict';
  var root = window, BC = root.BC = root.BC || {};

  function still() {
    try { return !!root.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }
  function can(el) { return !!(el && typeof el.animate === 'function' && !still()); }

  /* ---------- press ---------- */
  var KEYS = '.row, .gold-btn, .plain-btn, .org-btn, .ho-btn, .sheet-btn, .menu-item, .tab-btn, .vd-top, .fmt-btn, .mic-btn, .style-btn';
  var down = null, t0 = 0, x0 = 0, y0 = 0;
  function up() {
    if (!down) return;
    var k = down; down = null;
    setTimeout(function () {
      k.classList.add('rel'); k.classList.remove('dn');
      setTimeout(function () { k.classList.remove('rel'); }, 140);
    }, Math.max(0, 80 - (performance.now() - t0)));
  }
  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    var k = e.target.closest ? e.target.closest(KEYS) : null;
    up();
    if (!k || k.disabled) return;
    down = k; t0 = performance.now(); x0 = e.clientX; y0 = e.clientY;
    k.classList.remove('rel'); k.classList.add('dn');
  }, true);
  /* a finger that starts to scroll or swipe isn't pressing any more */
  document.addEventListener('pointermove', function (e) {
    if (down && Math.max(Math.abs(e.clientX - x0), Math.abs(e.clientY - y0)) > 8) up();
  }, true);
  ['pointerup', 'pointercancel'].forEach(function (n) { document.addEventListener(n, up, true); });

  /* ---------- a list arriving ---------- */
  var ROW_MS = 350, ROW_GAP = 53, ROW_MAX = 12, arrivedAt = 0;
  function sweep(listEl) {
    var since = performance.now() - arrivedAt;
    var items = Array.prototype.slice.call(listEl.children, 0, ROW_MAX);
    if (!items.length || since > ROW_MS + ROW_GAP * items.length) return;
    items.forEach(function (el, i) {
      if (!can(el) || since >= ROW_GAP * i + ROW_MS) return;
      var a = el.animate(
        [{ transform: 'translateX(105%)' }, { transform: 'translateX(-12px)', offset: .75 }, { transform: 'none' }],
        { duration: ROW_MS, delay: ROW_GAP * i, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
      a.currentTime = since;   /* a sync redraw halfway carries on where the rows were */
    });
  }
  function arrive(listEl) { if (still()) return; arrivedAt = performance.now(); sweep(listEl); }

  /* ---------- pour across: drains left to right, swaps while hidden, pours back in ---------- */
  var pouring = null;
  function pour(el, swap) {
    if (pouring) pouring();
    if (!can(el)) { swap(); return; }
    var done = false, cur = null;
    function finish() {   /* also what a second tap calls: jump to the end, never leave the view clipped */
      if (done) return;
      done = true; pouring = null;
      if (cur) cur.cancel();
      el.style.clipPath = '';
    }
    var swapped = false;
    function doSwap() { if (!swapped) { swapped = true; swap(); } }
    pouring = function () { doSwap(); finish(); };
    var mine = pouring;
    setTimeout(function () { if (!done) mine(); }, 900);   /* a page in the background may never get its next frame */
    cur = el.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 0 100%)' }], { duration: 175, easing: 'ease-in' });
    cur.onfinish = function () {
      if (done) return;
      el.style.clipPath = 'inset(0 100% 0 0)';
      doSwap();
      cur = el.animate(
        [{ clipPath: 'inset(0 100% 0 0)', transform: 'translateX(-10px)' }, { clipPath: 'inset(0 0 0 0)', transform: 'none' }],
        { duration: 266, easing: 'cubic-bezier(.34,1.56,.64,1)' });
      el.style.clipPath = '';
      cur.onfinish = finish;
    };
  }

  /* ---------- rows opening in between ---------- */
  function grow(el) {
    if (!can(el)) return;
    var h = el.scrollHeight;
    el.style.overflow = 'hidden';
    var a = el.animate([{ height: '0px', opacity: 0 }, { height: h + 'px', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,.8,.3,1)' });
    a.onfinish = a.oncancel = function () { el.style.overflow = ''; };
  }
  function slideOpen(box, id) {
    var cards = box.querySelectorAll ? box.querySelectorAll('.vd-card') : [];
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].getAttribute('data-video') === id) { var b = cards[i].querySelector('.vd-body'); if (b) grow(b); }
    }
  }

  /* ---------- opening a note: the row you tapped becomes the page ---------- */
  var OPEN_MS = 380, BACK_MS = 300, EASE = 'cubic-bezier(.4,0,.2,1)';
  function rowBox(app, row) {
    var a = app.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (!r.height || r.bottom < a.top || r.top > a.bottom) return null;
    return 'inset(' + Math.max(0, r.top - a.top) + 'px ' + Math.max(0, a.right - r.right) + 'px ' + Math.max(0, a.bottom - r.bottom) + 'px ' + Math.max(0, r.left - a.left) + 'px round 4px)';
  }
  var FULL = 'inset(0px 0px 0px 0px round 0px)', live = [];
  function stopZoom() { live.forEach(function (a) { a.cancel(); }); live = []; }
  function zoom(app, row, opening) {
    stopZoom();
    var ed = document.getElementById('editor-screen'), li = document.getElementById('list-screen');
    if (!can(ed)) return;
    var from = row && rowBox(app, row), ms = opening ? OPEN_MS : BACK_MS;
    var small = from || 'inset(38% 16px 38% 16px round 4px)';
    var kids = Array.prototype.slice.call(ed.children);
    /* the screen being left stays drawn until its part is over */
    live.push(ed.animate(opening ? [{ clipPath: small, visibility: 'visible' }, { clipPath: FULL, visibility: 'visible' }]
      : [{ clipPath: FULL, opacity: 1, visibility: 'visible' }, { opacity: 1, offset: .7, visibility: 'visible' }, { clipPath: small, opacity: 0, visibility: 'visible' }], { duration: ms, easing: EASE }));
    live.push(li.animate(opening ? [{ opacity: 1, visibility: 'visible' }, { opacity: 0, offset: .35, visibility: 'visible' }, { opacity: 0, visibility: 'visible' }]
      : [{ opacity: 0, visibility: 'visible' }, { opacity: 1, visibility: 'visible' }], { duration: ms, easing: EASE }));
    kids.forEach(function (k) {
      if (k.hidden) return;
      live.push(k.animate(opening ? [{ opacity: 0 }, { opacity: 0, offset: .15 }, { opacity: 1, offset: .7 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: .35 }, { opacity: 0 }], { duration: ms, easing: 'linear' }));
    });
  }

  /* ---------- panels, menus and the message bar: up from where they live, quickly ---------- */
  function rise(el, px) {
    if (!can(el)) return;
    el.animate([{ transform: (el.id === 'toast' ? 'translateX(-50%) ' : '') + 'translateY(' + (px || 16) + 'px)', opacity: 0 }, { transform: el.id === 'toast' ? 'translateX(-50%)' : 'none', opacity: 1 }], { duration: 200, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }
  /* a full screen sheet: solid the whole way, so his words never show through the panel's */
  function sheet(el) {
    if (!can(el)) return;
    el.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }
  function drop(el) {
    if (!can(el)) return;
    el.animate([{ transform: 'scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 140, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }

  BC.motion = { still: still, arrive: arrive, sweep: sweep, pour: pour, grow: grow, slideOpen: slideOpen, zoom: zoom, rise: rise, sheet: sheet, drop: drop };
})();
