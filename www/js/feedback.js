/* Settings: one feedback box and a Send button (2026-12-17).
   The text is kept on this device as it is typed (a draft), and a sent note waits in an outbox on this device until the
   sync server confirms it, so nothing is lost when the connection drops. Each note has its own id made when Send is
   tapped, so a retry after a dropped answer never makes a second copy. The Mac picks new notes up from the server
   (tools/content-workspace/feedback/pickup.py). Inside Claude's page there is no server: the box keeps the draft and
   says where it can be sent from. */
(function () {
  'use strict';
  var BC = window.BC = window.BC || {};
  var DRAFT_KEY = 'bcws.feedback.draft.v1';
  var OUTBOX_KEY = 'bcws.feedback.outbox.v1';
  var MAX = 4000;
  var RETRY_MS = 30000;
  var TIMEOUT_MS = 20000;

  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function outbox() { try { var a = JSON.parse(lsGet(OUTBOX_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function saveOutbox(a) { lsSet(OUTBOX_KEY, JSON.stringify(a)); }
  function newId() { return 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function canSend() { return !!(BC.remote && BC.remote.active && BC.remote.active()); }

  var sending = false, timer = null, listeners = [];
  var lastResult = '';   // 'sent' | 'waiting' | 'refused' | ''
  var lastError = '';    // why the last try did not go: 'connection' | 'key' | 'busy' | 'server' | ''
  function emit() { listeners.slice().forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } }); }

  function flush() {
    if (sending || !canSend()) return Promise.resolve();
    var box = outbox().filter(function (x) { return !x.failed; });
    if (!box.length) return Promise.resolve();
    sending = true;
    var item = box[0];
    var stop = null, cut = null;   // a server that never answers must not hold the outbox for ever
    try { stop = new AbortController(); cut = setTimeout(function () { stop.abort(); }, TIMEOUT_MS); } catch (e) { stop = null; }
    return BC.remote.call('PUT', '/v1/feedback/' + encodeURIComponent(item.id), { text: item.text, createdAt: item.createdAt }, stop && stop.signal).then(function () {
      saveOutbox(outbox().filter(function (x) { return x.id !== item.id; }));
      lastResult = 'sent'; lastError = '';
    }, function (e) {
      var s = e && e.status;
      lastError = s === 401 ? 'key' : s === 429 ? 'busy' : s || (e && e.name === 'AbortError') ? 'server' : 'connection';
      if (s === 400 || s === 413) {
        /* the server will never take this one: keep the text on screen, stop retrying it */
        saveOutbox(outbox().map(function (x) { if (x.id === item.id) x.failed = true; return x; }));
        lastResult = 'refused';
      } else {
        lastResult = 'waiting';   // offline, server down, busy (429) or key refused: try again later
      }
    }).then(function () {
      clearTimeout(cut);
      sending = false;
      emit();
      if (lastResult === 'sent' && outbox().some(function (x) { return !x.failed; })) return flush();
      armRetry();
    });
  }
  function armRetry() {
    clearTimeout(timer);
    if (outbox().some(function (x) { return !x.failed; })) timer = setTimeout(flush, RETRY_MS);
  }
  function wake() { if (!document.hidden) flush(); }
  window.addEventListener('online', wake);
  window.addEventListener('focus', wake);
  document.addEventListener('visibilitychange', wake);

  function submit(text) {
    text = String(text || '').replace(/\r\n?/g, '\n').trim();
    if (!text || text.length > MAX) return null;
    var item = { id: newId(), text: text, createdAt: Date.now() };
    var box = outbox(); box.push(item); saveOutbox(box);
    lastResult = 'waiting';
    emit();
    flush();
    return item;
  }

  /* ---------- the Settings panel ---------- */
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function openSettings() {
    if (lastResult === 'sent') lastResult = '';   // "Sent." is about a note sent just now, not last week
    var body = el('div', 'settings');
    var sec = el('section', 'fb');
    var label = el('label', 'fb-label', 'Feedback');
    label.setAttribute('for', 'fb-text');
    var hint = el('p', 'fb-hint', 'What should change in this app? It goes straight to Claude on your Mac.');
    var ta = el('textarea', 'fb-text');
    ta.id = 'fb-text'; ta.rows = 6;
    ta.setAttribute('autocapitalize', 'sentences'); ta.setAttribute('spellcheck', 'true');
    ta.placeholder = 'Type your feedback';
    ta.value = lsGet(DRAFT_KEY) || '';
    var row = el('div', 'fb-row');
    var send = el('button', 'gold-btn fb-send', 'Send');
    send.type = 'button'; send.id = 'fb-send';
    var msg = el('p', 'fb-msg'); msg.id = 'fb-msg'; msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite');
    row.appendChild(send);
    sec.appendChild(label); sec.appendChild(hint); sec.appendChild(ta); sec.appendChild(row); sec.appendChild(msg);
    body.appendChild(sec);

    function render() {
      var box = outbox();
      var waiting = box.filter(function (x) { return !x.failed; }).length;
      var failed = box.filter(function (x) { return x.failed; });
      var over = ta.value.trim().length - MAX;
      send.disabled = !ta.value.trim() || over > 0 || !(BC.SERVER_URL) || !!window.claude;
      msg.classList.remove('is-warn');
      if (window.claude || !BC.SERVER_URL) {
        msg.textContent = 'Feedback sends from the phone or web app. Your text stays here.';
      } else if (over > 0) {
        msg.classList.add('is-warn');
        msg.textContent = over + (over === 1 ? ' character' : ' characters') + ' too long. Shorten it, or send it as two notes.';
      } else if (failed.length) {
        msg.classList.add('is-warn');
        msg.textContent = 'One note was too long to send. It is back in the box: shorten it and tap Send.';
      } else if (waiting) {
        var off = false; try { off = navigator.onLine === false; } catch (e) { off = false; }
        var why = !canSend() || lastError === 'key' ? 'Connect this device with the sync key to send it.' :
          lastError === 'busy' ? 'The server is busy; it tries again by itself.' :
          lastError === 'server' ? 'The server had a problem; it tries again by itself.' :
          off || lastError === 'connection' ? 'No connection right now. It sends by itself when you are back online.' : 'Sending…';
        msg.textContent = (waiting === 1 ? '1 note' : waiting + ' notes') + ' saved on this device. ' + why;
      } else if (lastResult === 'sent') {
        msg.textContent = 'Sent.';
      } else {
        msg.textContent = '';
      }
    }
    /* a note the server refused comes back into the box, so the words are never lost */
    var refused = outbox().filter(function (x) { return x.failed; });
    if (refused.length && !ta.value.trim()) { ta.value = refused[0].text; lsSet(DRAFT_KEY, ta.value); }

    ta.addEventListener('input', function () { lsSet(DRAFT_KEY, ta.value); if (lastResult === 'sent') lastResult = ''; render(); });
    send.addEventListener('click', function () {
      var text = ta.value;
      if (!text.trim()) return;
      saveOutbox(outbox().filter(function (x) { return !x.failed; }));   // a resend replaces the refused copy
      if (!submit(text)) return;
      ta.value = ''; lsSet(DRAFT_KEY, '');
      render();
    });
    listeners.push(render);
    var tick = setInterval(render, 3000);
    BC.ui.openPanel({ title: 'Settings', body: body, onClose: function () {
      clearInterval(tick);
      var i = listeners.indexOf(render); if (i >= 0) listeners.splice(i, 1);
    } });
    render();
    flush();
  }

  BC.feedback = { submit: submit, flush: flush, outbox: outbox, open: openSettings };

  function init() {
    var b = document.getElementById('settings-button');
    if (b) b.addEventListener('click', openSettings);
    setTimeout(flush, 1500);   // anything left from last time
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
