/* Blue Collar Content Workspace: BC global, util, store (local first, then synced), actions registry. */
(function () {
  'use strict';
  var BC = window.BC = window.BC || {};

  var NOTES_KEY = 'bcws.notes.v1';
  var DIRTY_KEY = 'bcws.dirty.v1';
  var SETTINGS_KEY = 'bcws.settings.v1';
  var SHELVES = ['thoughts', 'outlines', 'scripts', 'tree'];   // 'tree' is never on screen: lines kept out of calls and texts wait there (finds-ui.js)

  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function parse(s, fallback) { try { var v = JSON.parse(s); return v == null ? fallback : v; } catch (e) { return fallback; } }

  /* ---------- capabilities ---------- */
  var capMemo = {};
  BC.cap = function (name) {
    if (!window.claude || typeof window.claude.use !== 'function') return typeof BC.remoteCap === 'function' ? BC.remoteCap(name) : Promise.resolve(null);
    if (!capMemo[name]) {
      var p = new Promise(function (resolve) {
        try {
          Promise.resolve(window.claude.use(name)).then(function (v) { resolve(v || null); }, function () { resolve(null); });
        } catch (e) { resolve(null); }
      });
      capMemo[name] = p;
      p.then(function (v) { if (!v && capMemo[name] === p) delete capMemo[name]; });
    }
    return capMemo[name];
  };

  /* ---------- util ---------- */
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var LABEL_ONLY = /^(?:#{1,3}\s+(?:hook|intro|middle|end|cta)|\[(?:[^\[\]]*: )?still to write\]|bridge: still to write)$/i;
  BC.util = {
    title: function (note) {
      var text = note && typeof note.text === 'string' ? note.text : (typeof note === 'string' ? note : '');
      var lines = text.split(/\r?\n/);
      for (var i = 0; i < lines.length; i++) {
        var t = lines[i].trim();
        // "# Hook" and "[Hook: still to write]" are the app's own marks: the name is the first line of his under them
        if (t && LABEL_ONLY.test(t) && lines.slice(i + 1).some(function (x) { return x.trim() && !LABEL_ONLY.test(x.trim()); })) continue;
        if (t) {
          t = t.replace(/^#+\s+/, '').trim() || t;
          return t.length > 80 ? t.slice(0, 80) : t;
        }
      }
      return 'New note';
    },
    hash: function (str) {
      str = String(str == null ? '' : str);
      var h = 5381;
      for (var i = 0; i < str.length; i++) { h = (((h << 5) + h) + str.charCodeAt(i)) | 0; }
      return (h >>> 0).toString(36);
    },
    fmtDate: function (ms) {
      var d = new Date(ms), now = new Date();
      if (isNaN(d.getTime())) return '';
      var startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      var startD = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      if (startD === startToday) {
        var h = d.getHours(), m = d.getMinutes();
        var ap = h >= 12 ? 'PM' : 'AM';
        h = h % 12; if (h === 0) h = 12;
        return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
      }
      var diffDays = Math.round((startToday - startD) / 86400000);
      if (diffDays > 0 && diffDays < 7) return DAYS[d.getDay()];
      return MONTHS[d.getMonth()] + ' ' + d.getDate();
    }
  };

  /* ---------- store ---------- */
  var SYNCED_KEY = 'bcws.synced.v1';
  var CONFLICT_KEY = 'bcws.conflicts.v1';
  var notes = [];
  var byId = {};
  var dirty = {};          // ids with local changes not yet confirmed in the database
  var quiet = {};          // of those, the ones whose words did not change here (only a tie, a pin or a Notion mark)
  var synced = {};         // id -> hash of text at last confirmed write or accepted remote (kept out of the note doc)
  var conflicts = {};      // "id:hash" of remote versions already saved as "(other copy)"
  var mine = {};           // id -> {hash:true} texts this device saved and the database confirmed (this session)
  var sessionNew = {}, hadText = {}, inflight = {}, inflightHash = {};
  var listeners = [];
  var db = null;
  var offline = false, readOnly = false, listenerDead = false;
  var timers = {}, chains = {}, revs = {};
  var retryTimer = null;
  var firstSnapshot = true;

  function normalize(n) {
    if (!n || typeof n !== 'object' || !n.id) return null;
    return {
      id: String(n.id),
      shelf: n.origin && n.origin.from ? (/^Kept for the tree, from [^\n]*$/.test(String(n.text || '').trim()) ? 'tree' : SHELVES.indexOf(n.shelf) >= 0 && n.shelf !== 'tree' ? n.shelf : 'thoughts') : SHELVES.indexOf(n.shelf) >= 0 ? n.shelf : 'thoughts',   /* an older copy of the app calls the hidden shelf Thoughts; once he has written in it, it is his note */
      text: typeof n.text === 'string' ? n.text : '',
      createdAt: Number(n.createdAt) || Date.now(),
      updatedAt: Number(n.updatedAt) || Number(n.createdAt) || Date.now(),
      origin: n.origin ? JSON.parse(JSON.stringify(n.origin)) : null,
      notion: n.notion ? JSON.parse(JSON.stringify(n.notion)) : null,
      deleted: !!n.deleted,
      pinned: !!n.pinned
    };
  }
  /* Edit times: this device's clock, corrected by the server's when remote.js has measured it (more than 1 s off). */
  var lastMade = 0;
  function now() {
    var o = Number(BC.clockOffset);
    if (!isFinite(o)) o = Number(lsGet('bcws.clock.v1')) || 0;
    return Date.now() + (Math.abs(o) > 1000 ? Math.round(o) : 0);
  }
  /* Which of two versions of one note is the newer edit (SPEC, sync). The later edit time wins; the same time is broken
     by a fixed comparison of the two texts, so both devices always pick the same one. */
  function newer(a, b) {
    if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt;
    var ha = BC.util.hash(a.text), hb = BC.util.hash(b.text);
    return ha !== hb ? ha > hb : a.text > b.text;
  }
  function sig(n) { return [n.shelf, n.text, n.deleted ? 1 : 0, n.pinned ? 1 : 0, JSON.stringify(n.notion || null), JSON.stringify(n.origin || null)].join('\u0001'); }
  /* What ties a note to the framework tree sits in origin beside what Organize keeps there. It has its own clock (tiedAt):
     tying is not an edit, so it never makes older words look newer, and the last tie wins whichever words win. */
  var TIE_KEYS = ['ideas', 'forTree', 'piece', 'tiedAt'];
  function tiedAt(n) { return Number(n && n.origin && n.origin.tiedAt) || 0; }
  function tiesInto(origin, from) {   // origin with the ties of "from", always a new object
    var o = Object.assign({}, origin || {}), lines = joinSends(sends(origin), sends(from));
    TIE_KEYS.forEach(function (k) { if (from && from[k] !== undefined) o[k] = JSON.parse(JSON.stringify(from[k])); else delete o[k]; });
    if (lines.length) o.forTree = lines; else delete o.forTree;
    return Object.keys(o).length ? o : null;
  }
  /* Lines he sent to the tree are settled one by one, never as a list: a tie made elsewhere must not lose one. Each has its own
     time (at), and one he took back stays as a mark (x: 1) so it can't come back from another device. */
  function sends(origin) { return (origin && Array.isArray(origin.forTree) ? origin.forTree : []).filter(function (f) { return f && typeof f.t === 'string' && f.t; }); }
  function joinSends(a, b) {
    var at = Object.create(null), out = [];
    a.concat(b).forEach(function (f) {
      var k = at[f.t], old = out[k], w = function (x) { return Number(x.at) || 0; };
      if (k === undefined) { at[f.t] = out.length; out.push(Object.assign({}, f)); }
      else if (w(f) > w(old) || (w(f) === w(old) && JSON.stringify(f) > JSON.stringify(old))) out[k] = Object.assign({}, f);
    });
    return out;
  }
  function withoutSends(o) { if (o) delete o.forTree; return o && Object.keys(o).length ? o : null; }   // the note itself keeps them; a copy would file them twice
  function sameSends(a, b) { var s = function (l) { return JSON.stringify(l.map(function (f) { return [f.t, f.at || 0, f.x || 0]; }).sort()); }; return s(a) === s(b); }
  function rebuildIndex() { byId = {}; for (var i = 0; i < notes.length; i++) byId[notes[i].id] = notes[i]; }

  function loadLocal() {
    var arr = parse(lsGet(NOTES_KEY), []);
    notes = [];
    if (Array.isArray(arr)) {
      for (var i = 0; i < arr.length; i++) { var n = normalize(arr[i]); if (n) notes.push(n); }
    }
    rebuildIndex();
    var d = parse(lsGet(DIRTY_KEY), []);
    dirty = {};
    if (Array.isArray(d)) d.forEach(function (id) { dirty[id] = true; });
    var sy = parse(lsGet(SYNCED_KEY), {});
    synced = sy && typeof sy === 'object' && !Array.isArray(sy) ? sy : {};
    var cf = parse(lsGet(CONFLICT_KEY), []);
    conflicts = {};
    if (Array.isArray(cf)) cf.forEach(function (k) { conflicts[k] = true; });
  }
  function persist() { lsSet(NOTES_KEY, JSON.stringify(notes)); }
  function persistDirty() { lsSet(DIRTY_KEY, JSON.stringify(Object.keys(dirty))); }
  function persistSynced() { lsSet(SYNCED_KEY, JSON.stringify(synced)); }
  function persistConflicts() { lsSet(CONFLICT_KEY, JSON.stringify(Object.keys(conflicts))); }
  function emit() {
    listeners.slice().forEach(function (fn) { try { fn(); } catch (e) { if (window.console) console.error(e); } });
  }
  function newId() { return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function live() { return notes.filter(function (n) { return !n.deleted; }); }
  function errCode(e) { return e && (e.code || (e.error && e.error.code)) || ''; }

  /* ---------- sync ---------- */
  var settings = parse(lsGet(SETTINGS_KEY), {});
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) settings = {};
  var settingsDirty = false;
  var settingsTimer = null;

  function canWrite() { return !!db && !readOnly; }
  function hasDirty() { return Object.keys(dirty).length > 0 || settingsDirty; }

  function ensureRetry() {
    if (retryTimer || !canWrite()) return;
    retryTimer = setInterval(function () {
      if (!hasDirty() || !canWrite()) { clearInterval(retryTimer); retryTimer = null; return; }
      flushAll();
    }, 30000);
  }
  function flushAll() {
    Object.keys(dirty).forEach(function (id) { flush(id); });
    if (settingsDirty) flushSettings();
  }
  function markDirty(id) {
    dirty[id] = true;
    revs[id] = (revs[id] || 0) + 1;
    persistDirty();
    schedule(id);
  }
  function schedule(id) {
    if (!canWrite()) return;
    clearTimeout(timers[id]);
    timers[id] = setTimeout(function () { delete timers[id]; flush(id); }, 1500);
    ensureRetry();
  }
  function writeFailed(e) {
    if (errCode(e) === 'invalid_argument') { readOnly = true; if (retryTimer) { clearInterval(retryTimer); retryTimer = null; } }
    else { offline = true; ensureRetry(); }
    emit();
  }
  function flush(id) {
    if (!canWrite() || !dirty[id]) return Promise.resolve();
    chains[id] = (chains[id] || Promise.resolve()).then(function () {
      if (!canWrite() || !dirty[id]) return;
      var n = byId[id];
      if (!n) { delete dirty[id]; persistDirty(); return; }
      var rev = revs[id] || 0;
      var copy = JSON.parse(JSON.stringify(n));
      var h = BC.util.hash(copy.text);
      inflight[id] = true; inflightHash[id] = h;
      var p;
      try { p = Promise.resolve(db.collection('notes').doc(id).set(copy)); } catch (e) { p = Promise.reject(e); }
      return p.then(function () {
        inflight[id] = false;
        synced[id] = h; persistSynced();
        (mine[id] = mine[id] || {})[h] = true;
        if ((revs[id] || 0) === rev) { delete dirty[id]; persistDirty(); }
        var was = offline;
        offline = false;
        if (was || !hasDirty()) emit();
      }, function (e) {
        inflight[id] = false;
        if (errCode(e) === 'conflict') {
          /* the other device saved a version this one has not seen: nothing was written. The next snapshot brings it
             in and decides which edit is newer; this note stays waiting and is tried again shortly. */
          schedule(id);
          return;
        }
        writeFailed(e);
      });
    });
    return chains[id];
  }

  function docData(d) {
    if (!d) return null;
    var data = typeof d.data === 'function' ? d.data() : d;
    if (!data || typeof data !== 'object') return null;
    if (!data.id && d.id) { data = Object.assign({}, data, { id: d.id }); }
    return data;
  }
  function snapDocs(snap) {
    var out = [];
    if (!snap) return out;
    if (Array.isArray(snap.docs)) return snap.docs;
    if (typeof snap.forEach === 'function') { snap.forEach(function (d) { out.push(d); }); return out; }
    if (Array.isArray(snap)) return snap;
    return out;
  }
  /* The "(other copy)" of one version of one note gets the same id on every device (from the note's id and that
     version's text), so when both devices make it, the database holds it once and repeat syncs never add another. */
  function copyId(noteId, h) { return 'c' + BC.util.hash(noteId) + h; }
  function addConflictCopy(remote, rh) {
    var key = remote.id + ':' + rh;
    if (conflicts[key]) return false;
    conflicts[key] = true; persistConflicts();
    if (!remote.text.trim()) return false;
    var cid = copyId(remote.id, rh);
    if (byId[cid]) return false;                          // this copy exists already (made here or on the other device)
    var lines = remote.text.split(/\r?\n/), i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    var rest = lines.slice(i + 1).join('\n');
    var text = BC.util.title(remote) + ' (other copy)' + (rest ? '\n' + rest : '');
    for (var j = 0; j < notes.length; j++) { if (!notes[j].deleted && notes[j].text === text) return false; }   // the same copy is already here
    var t = now();
    var c = { id: cid, shelf: remote.shelf, text: text, createdAt: t, updatedAt: t, origin: withoutSends(tiesInto(null, remote.origin)), notion: null, deleted: false, pinned: false };
    notes.push(c); byId[c.id] = c; hadText[c.id] = true;
    persist(); markDirty(c.id);
    return true;
  }
  function knownText(id, h) { return h === synced[id] || h === inflightHash[id] || !!(mine[id] && mine[id][h]); }
  function takeRemote(local, remote, rh) {
    var id = remote.id;
    notes[notes.indexOf(local)] = remote; byId[id] = remote; synced[id] = rh;
  }
  function handleSnapshot(snap) {
    listenerDead = false;   // a snapshot arriving means the listener is alive again
    var changed = false, seen = {}, losers = [], pushAgain = [];
    /* SPEC (sync): when both devices changed a note, the newer edit stays the note (newer() above) and the other
       version is kept once as "(other copy)". Copies are made after the whole batch, so a copy the other device
       already made is seen first. */
    snapDocs(snap).forEach(function (d) {
      if (d && d.metadata && d.metadata.hasPendingWrites) return;
      if (d && d.exists === false) return;
      var remote = normalize(docData(d));
      if (!remote) return;
      var id = remote.id, rh = BC.util.hash(remote.text);
      seen[id] = true;
      var local = byId[id];
      if (!local) { notes.push(remote); byId[id] = remote; synced[id] = rh; changed = true; return; }
      var lines = joinSends(sends(remote.origin), sends(local.origin)), later = tiedAt(local) > tiedAt(remote);
      var ahead = later || !sameSends(lines, sends(remote.origin));   // tied or sent here since: that goes on whichever words win, and is sent
      if (ahead || tiedAt(remote) > tiedAt(local) || !sameSends(lines, sends(local.origin))) {
        var win = later ? local.origin : remote.origin, r0 = remote.origin;
        if (!later) changed = true;
        remote.origin = tiesInto(tiesInto(r0, local.origin), win); local.origin = tiesInto(tiesInto(local.origin, r0), win);
        if (ahead && !dirty[id]) pushAgain.push(id);
      }
      if (dirty[id]) {
        if (remote.deleted && quiet[id] && !local.deleted && remote.text === local.text) {   // only a tie, a pin or a mark was waiting here: the delete stands
          delete dirty[id]; clearTimeout(timers[id]); delete timers[id]; revs[id] = (revs[id] || 0) + 1;
          takeRemote(local, remote, rh); changed = true;
          if (ahead) pushAgain.push(id);
          return;
        }
        if (remote.deleted) return;                       // a local edit is never overridden by a remote delete
        if (remote.text === local.text) {
          synced[id] = rh;
          if (sig(remote) === sig(local) && !ahead && !inflight[id]) { delete dirty[id]; clearTimeout(timers[id]); delete timers[id]; revs[id] = (revs[id] || 0) + 1; }   // nothing left to send
          return;
        }
        if (knownText(id, rh)) return;                    // a version this device already had: ours is newer and is sent
        if (!local.deleted && newer(remote, local)) {
          /* the other device's edit is newer: it becomes the note here too, and ours is kept as "(other copy)".
             If our text already reached a server that checks versions, the other device saw it, so no copy. */
          var lh = BC.util.hash(local.text);
          if (!quiet[id] && !(db && db.checksBase && lh === synced[id])) losers.push([local, lh]);
          delete dirty[id]; clearTimeout(timers[id]); delete timers[id]; revs[id] = (revs[id] || 0) + 1;
          takeRemote(local, remote, rh); changed = true;
          if (ahead) pushAgain.push(id);
          return;
        }
        losers.push([remote, rh]);                        // ours is newer: it stays, is sent, and theirs is kept as a copy
        return;
      }
      if (sig(remote) === sig(local)) { synced[id] = rh; return; }
      /* An older version reached the database after ours (a save from an app or page that does not check versions,
         or a late answer): ours is the newer edit, so it stays and is sent again; theirs is kept as "(other copy)"
         unless this device already had that text. A delete never wins over a different text written elsewhere. */
      if (newer(local, remote) && !(local.deleted && !remote.deleted && remote.text !== local.text)) {
        if (!remote.deleted && !local.deleted && remote.text !== local.text && !knownText(id, rh)) losers.push([remote, rh]);
        pushAgain.push(id);
        return;
      }
      takeRemote(local, remote, rh);
      changed = true;
    });
    losers.forEach(function (x) { if (addConflictCopy(x[0], x[1])) changed = true; });
    pushAgain.forEach(function (id) { if (byId[id]) { dirty[id] = true; revs[id] = (revs[id] || 0) + 1; schedule(id); } });
    if (pushAgain.length) persistDirty();
    if (firstSnapshot) {
      firstSnapshot = false;
      notes.forEach(function (n) { if (!seen[n.id] && !dirty[n.id]) { dirty[n.id] = true; revs[n.id] = (revs[n.id] || 0) + 1; } });
      persistDirty();
      Object.keys(dirty).forEach(function (id) { schedule(id); });
    }
    persistSynced();
    if (changed) persist();
    emit();
  }

  function startSync() {
    BC.cap('db').then(function (d) {
      if (!d) return;
      try {
        db = d;
        db.collection('notes').onSnapshot(handleSnapshot, function () { listenerDead = true; emit(); });
        try {
          db.doc('settings/main').onSnapshot(handleSettingsSnapshot, function () { /* settings stay local */ });
          if (settingsDirty) scheduleSettings();
        } catch (e2) { /* settings stay local */ }
        emit();
      } catch (e) { db = null; }
    });
    try {
      window.addEventListener('online', function () { offline = false; flushAll(); emit(); });
      window.addEventListener('offline', function () { emit(); });
    } catch (e3) { /* ignore */ }
  }

  /* ---------- settings ---------- */
  function scheduleSettings() {
    if (!canWrite()) return;
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(flushSettings, 1500);
    ensureRetry();
  }
  function flushSettings() {
    if (!canWrite() || !settingsDirty) return;
    var copy = JSON.parse(JSON.stringify(settings));
    var p;
    try { p = Promise.resolve(db.doc('settings/main').set(copy)); } catch (e) { p = Promise.reject(e); }
    p.then(function () {
      if (JSON.stringify(settings) === JSON.stringify(copy)) settingsDirty = false;
    }, writeFailed);
  }
  function handleSettingsSnapshot(snap) {
    if (settingsDirty) return;
    if (snap && snap.metadata && snap.metadata.hasPendingWrites) return;
    if (snap && snap.exists === false) return;
    var data = docData(snap);
    if (!data) return;
    var changed = false;
    Object.keys(data).forEach(function (k) {
      if (JSON.stringify(settings[k]) !== JSON.stringify(data[k])) { settings[k] = JSON.parse(JSON.stringify(data[k])); changed = true; }
    });
    if (changed) { lsSet(SETTINGS_KEY, JSON.stringify(settings)); emit(); }
  }

  /* ---------- public store ---------- */
  loadLocal();

  BC.store = {
    ready: Promise.resolve(),
    list: function (shelf) {
      return (shelf === 'tree' ? notes : live()).filter(function (n) { return n.shelf === shelf; })   /* lines he kept outlast a delete made in an older copy of the app */
        .sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    },
    all: function () { return live().filter(function (n) { return n.shelf !== 'tree'; }); },   // his notes
    get: function (id) { return byId[id] || null; },
    create: function (o) {
      o = o || {};
      var t = lastMade = Math.max(now(), lastMade + 1);   /* several made in one tap keep their order in the list */
      var n = {
        id: newId(),
        shelf: SHELVES.indexOf(o.shelf) >= 0 ? o.shelf : 'thoughts',
        text: typeof o.text === 'string' ? o.text : '',
        createdAt: t, updatedAt: t,
        origin: o.origin || null, notion: null, deleted: false, pinned: !!o.pinned
      };
      notes.push(n); byId[n.id] = n;
      sessionNew[n.id] = true;
      if (n.text.trim()) hadText[n.id] = true;
      persist(); markDirty(n.id); emit();
      return n;
    },
    update: function (id, patch) {
      var n = byId[id];
      if (!n || !patch) return n || null;
      var keys = Object.keys(patch);
      /* notion marks, pins and ties are not edits: they leave the edited time (and so the list order) alone */
      var onlyNotion = keys.length > 0 && keys.every(function (k) { return k === 'notion' || k === 'pinned' || k === 'origin'; });
      if (!onlyNotion) delete quiet[id]; else if (!dirty[id]) quiet[id] = true;
      keys.forEach(function (k) {
        if (k === 'id' || k === 'createdAt') return;
        n[k] = k === 'pinned' ? !!patch[k] : patch[k];
      });
      if (typeof patch.text === 'string' && patch.text.trim()) hadText[id] = true;
      if (!onlyNotion) n.updatedAt = Math.max(now(), n.updatedAt + 1);
      persist(); markDirty(id); emit();
      return n;
    },
    /* ties: {ideas, forTree, piece}. Only the keys given change; the rest of origin stays as it is. */
    setTies: function (id, ties) {
      var n = byId[id];
      if (!n) return null;
      var o = Object.assign({}, n.origin || {});
      Object.keys(ties).forEach(function (k) { var v = ties[k]; if (v && (!Array.isArray(v) || v.length)) o[k] = v; else delete o[k]; });
      o.tiedAt = Math.max(now(), tiedAt(n) + 1);
      if (o.forTree) o.forTree = o.forTree.map(function (f) { return f.at ? f : Object.assign({}, f, { at: o.tiedAt }); });
      return BC.store.update(id, { origin: o });
    },
    /* an Undo that puts an older origin back keeps the ties made since */
    keepTies: function (id, origin) { var n = byId[id]; return tiesInto(origin, n && n.origin); },
    setPinned: function (id, on) {
      var n = byId[id];
      if (!n || !!n.pinned === !!on) return n || null;
      return BC.store.update(id, { pinned: !!on });
    },
    remove: function (id) {
      var n = byId[id];
      if (!n) return function () {};
      n.deleted = true;
      n.updatedAt = Math.max(now(), n.updatedAt + 1);
      persist(); markDirty(id); emit();
      return function () {
        var m = byId[id];
        if (!m) return;
        m.deleted = false;
        m.updatedAt = Math.max(now(), m.updatedAt + 1);
        persist(); markDirty(id); emit();
      };
    },
    /* Quiet removal only for a note made this session that never had text and never reached the database. */
    discard: function (id) {
      var n = byId[id];
      if (!n) return;
      if (sessionNew[id] && !hadText[id] && !synced[id] && !inflight[id] && !n.deleted) {
        notes.splice(notes.indexOf(n), 1); delete byId[id];
        delete dirty[id]; clearTimeout(timers[id]); delete timers[id];
        persist(); persistDirty(); emit();
      } else { BC.store.remove(id); }
    },
    /* Keep one version of a note as "(other copy)" (the same copy, with the same id, the sync would make). */
    keepCopy: function (noteId, text) {
      var n = byId[noteId];
      if (typeof text !== 'string' || !n) return false;
      var made = addConflictCopy({ id: noteId, shelf: n.shelf, text: text, origin: n.origin }, BC.util.hash(text));
      if (made) emit();
      return made;
    },
    on: function (fn) {
      listeners.push(fn);
      return function () { var i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
    },
    syncState: function () {
      if (!db || readOnly) return 'local';
      var off = false;
      try { off = navigator.onLine === false; } catch (e) { off = false; }
      if (listenerDead || offline || off) return 'offline';
      if (hasDirty()) return 'saving';
      return 'synced';
    },
    settings: {
      get: function (key) { return settings[key]; },
      set: function (key, value) {
        if (value === undefined) delete settings[key]; else settings[key] = value;
        lsSet(SETTINGS_KEY, JSON.stringify(settings));
        settingsDirty = true;
        scheduleSettings();
        emit();
      }
    }
  };

  /* ---------- actions registry ---------- */
  var acts = [];
  var actListeners = [];
  var actSeq = 0;
  BC.actions = {
    register: function (def) {
      if (!def || !def.id) return;
      for (var i = 0; i < acts.length; i++) { if (acts[i].id === def.id) { acts.splice(i, 1); break; } }
      def._seq = actSeq++;
      acts.push(def);
      acts.sort(function (a, b) {
        var ao = a.order == null ? 100 : a.order, bo = b.order == null ? 100 : b.order;
        return ao - bo || a._seq - b._seq;
      });
      actListeners.slice().forEach(function (fn) { try { fn(); } catch (e) { if (window.console) console.error(e); } });
    },
    list: function () { return acts.slice(); },
    on: function (fn) {
      actListeners.push(fn);
      return function () { var i = actListeners.indexOf(fn); if (i >= 0) actListeners.splice(i, 1); };
    }
  };

  BC.ui = BC.ui || {};
  startSync();
})();
