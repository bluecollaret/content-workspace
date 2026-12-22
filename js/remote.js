/* Server-backed stand-ins for the "db" and "sample" capabilities, used only outside Claude's page. */
(function () {
  'use strict';
  var BC = window.BC = window.BC || {};
  var KEY_NAME = 'bc.syncKey';
  var POLL_MS = 8000;

  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* ignore */ } }

  function serverUrl() { return String(BC.SERVER_URL || '').replace(/\/+$/, ''); }
  function inClaude() { return !!window.claude; }
  function getKey() { return lsGet(KEY_NAME) || ''; }

  /* A link ending #key=... stores the key, then the address bar is cleaned. */
  (function takeKeyFromLink() {
    if (inClaude() || !serverUrl()) return;
    var m = /(?:^#|&)key=([^&]+)/.exec(window.location.hash || '');
    if (!m) return;
    var k = '';
    try { k = decodeURIComponent(m[1]); } catch (e) { k = m[1]; }
    if (k) lsSet(KEY_NAME, k);
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e2) { /* ignore */ }
  })();

  function active() { return !inClaude() && !!serverUrl() && !!getKey(); }

  function call(method, path, body, signal) {
    var opts = { method: method, headers: { Authorization: 'Bearer ' + getKey() }, cache: 'no-store' };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    if (signal) opts.signal = signal;
    return fetch(serverUrl() + path, opts).then(function (res) {
      return res.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) { data = null; }
        if (!res.ok) {
          var err = new Error('HTTP ' + res.status);
          err.status = res.status;
          err.serverCode = data && data.error && data.error.code;
          throw err;
        }
        return data;
      });
    });
  }
  function dbError(e) {
    var s = e && e.status;
    var code = s === 409 ? 'conflict' : (s === 400 || s === 401 || s === 403 || s === 413) ? 'invalid_argument' : 'unavailable';
    var out = new Error(e && e.message || 'failed'); out.code = code; return out;
  }
  /* The server's clock (sent with every read) against this device's: store.js stamps edits with the corrected time,
     so a device whose clock is wrong does not win or lose "which edit is newer" because of it. */
  function noteClock(serverNow, t0, t1) {
    if (typeof serverNow !== 'number' || !isFinite(serverNow) || t1 - t0 > 10000) return;
    var off = Math.round(serverNow - (t0 + t1) / 2);
    BC.clockOffset = off;
    lsSet('bcws.clock.v1', String(off));
  }

  /* ---------- db ---------- */
  var dbObj = null;
  function makeDb() {
    var since = 0, noteNext = null, noteErr = null, setNext = null;
    var busy = false, failing = false, first = true, lastSettings = null, timer = null, soon = null;
    var savesDone = 0;   // note saves confirmed by the server; a poll answered across one may hold rows older than our save
    var own = {};        // id -> seq of this device's last confirmed save of that note
    var api;

    function noteDoc(o) { return { id: o.id, exists: true, data: function () { return o; }, metadata: { fromCache: false, hasPendingWrites: false } }; }

    function poll() {
      if (busy || !noteNext) return Promise.resolve();
      busy = true;
      var savesAtStart = savesDone;
      var t0 = Date.now();
      var work = call('GET', '/v1/notes?since=' + since).then(function (r) {
        if (r && typeof r.now === 'number') { noteClock(r.now, t0, Date.now()); api.checksBase = true; }
        /* One of our saves finished while this poll was out: its rows may predate that save. Drop the answer,
           keep "since" where it was, and ask again (the server then returns the current rows). */
        if (savesDone !== savesAtStart) { pollSoon(300); return; }
        var notes = (r && r.notes) || [];
        since = (r && r.seq) || since;
        var wasFailing = failing; failing = false;
        if (notes.length || first || wasFailing) { first = false; noteNext({ docs: notes.map(noteDoc) }); }
      }, function () {
        if (!failing) { failing = true; if (noteErr) noteErr(new Error('listener dead')); }
      });
      var sets = setNext ? call('GET', '/v1/settings/main').then(function (r) {
        var s = JSON.stringify(r);
        if (s !== lastSettings) { lastSettings = s; setNext({ exists: !!(r && r.exists), data: function () { return r && r.data || {}; } }); }
      }, function () { /* settings stay local */ }) : Promise.resolve();
      return Promise.all([work, sets]).then(function () { busy = false; }, function () { busy = false; });
    }
    function loop() { clearTimeout(timer); timer = setTimeout(function () { poll().then(loop); }, POLL_MS); }
    function pollSoon(ms) { clearTimeout(soon); soon = setTimeout(function () { poll(); }, ms || 300); }
    function start() { poll().then(loop); }

    function wake() { if (!document.hidden) { pollSoon(0); } }
    try {
      document.addEventListener('visibilitychange', wake);
      window.addEventListener('focus', wake);
      window.addEventListener('online', wake);
    } catch (e) { /* ignore */ }

    api = {
      checksBase: false,   // true once the server shows it refuses saves over versions this device has not seen
      collection: function (name) {
        return {
          onSnapshot: function (next, onError) { noteNext = next; noteErr = onError; setTimeout(start, 0); },
          doc: function (id) {
            return {
              set: function (obj) {
                /* base = the newest version of this note this device has seen: every row up to "since" was handed to
                   store.js, and our own last save of it. A row saved after that by the other device gets a 409. */
                var base = Math.max(since, own[id] || 0);
                return call('PUT', '/v1/notes/' + encodeURIComponent(id) + '?base=' + base, obj).then(function (r) {
                  savesDone++;
                  if (r && typeof r.seq === 'number') own[id] = Math.max(own[id] || 0, r.seq);
                  pollSoon(300);
                }, function (e) {
                  if (e && e.status === 409) pollSoon(0);   // read the other device's version now
                  throw dbError(e);
                });
              }
            };
          }
        };
      },
      doc: function (path) {
        return {
          onSnapshot: function (next) { setNext = next; },
          set: function (obj) { return call('PUT', '/v1/settings/main', obj).then(function () { lastSettings = null; }, function (e) { throw dbError(e); }); }
        };
      }
    };
    return api;
  }

  /* ---------- sample ---------- */
  sampler.oneShot = true;   // the whole answer comes at the end; nothing to watch on the way
  function sampler(prompt, opts) {
    return call('POST', '/v1/sample', { prompt: String(prompt) }, opts && opts.signal).then(function (r) {
      return { text: r && typeof r.text === 'string' ? r.text : '' };
    }, function (e) {
      if (e && e.name === 'AbortError') throw e;
      var err = new Error('sample failed');
      err.code = e && (e.serverCode === 'rate_limited' || e.serverCode === 'refused') ? e.serverCode : 'unavailable';
      throw err;
    });
  }

  /* For the feedback box (2026-12-17): the same signed-in call the notes use. */
  BC.remote = { active: active, call: call };

  BC.remoteCap = function (name) {
    if (!active()) return Promise.resolve(null);
    if (name === 'db') { if (!dbObj) dbObj = makeDb(); return Promise.resolve(dbObj); }
    if (name === 'sample') return Promise.resolve(sampler);
    return Promise.resolve(null);
  };

  /* ---------- "Connect this device" row ---------- */
  function buildRow() {
    if (inClaude() || !serverUrl() || getKey()) return;
    var top = document.querySelector('.list-top');
    if (!top) return;
    var row = document.createElement('div');
    row.className = 'connect-row';
    var input = document.createElement('input');
    input.type = 'text'; input.className = 'search connect-input'; input.id = 'connect-key';
    input.placeholder = 'Sync key'; input.setAttribute('aria-label', 'Sync key');
    input.autocomplete = 'off'; input.autocapitalize = 'off'; input.spellcheck = false;
    var go = document.createElement('button');
    go.type = 'button'; go.className = 'gold-btn small'; go.id = 'connect-go'; go.textContent = 'Connect';
    var msg = document.createElement('div');
    msg.className = 'connect-msg'; msg.id = 'connect-msg'; msg.setAttribute('role', 'status');
    row.appendChild(input); row.appendChild(go); row.appendChild(msg);
    top.appendChild(row);
    function connect() {
      var k = input.value.trim();
      if (!k) return;
      msg.textContent = '';
      fetch(serverUrl() + '/v1/notes?since=999999999999', { headers: { Authorization: 'Bearer ' + k }, cache: 'no-store' }).then(function (res) {
        if (!res.ok) throw new Error('bad');
        lsSet(KEY_NAME, k);
        msg.textContent = 'Connected';
        setTimeout(function () { window.location.reload(); }, 600);
      }, function () { throw new Error('bad'); }).catch(function () { msg.textContent = 'That key didn’t work'; });
    }
    go.addEventListener('click', connect);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') connect(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildRow); else buildRow();
})();
