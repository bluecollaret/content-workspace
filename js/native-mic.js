/* Native mic bridge. Only does anything inside the iPhone/iPad app shell (Capacitor),
   where the browser speech engine does not exist. It offers the same small surface the
   app's mic code uses (start, stop, onresult, onerror, onend), backed by Apple's speech
   recognition through the Capacitor speech-recognition plugin. In a browser this file
   leaves everything alone. NOT YET RUN ON A REAL DEVICE. */
(function () {
  'use strict';
  var cap = window.Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return;
  var plugin = cap.Plugins ? cap.Plugins.SpeechRecognition : null;
  if (!plugin) return;

  function NativeRec() { this.lang = 'en-US'; this.continuous = true; this.interimResults = true;
    this.onresult = null; this.onerror = null; this.onend = null; this._subs = []; this._last = ''; this._live = false; }

  NativeRec.prototype._emit = function (text, isFinal) {
    if (typeof this.onresult !== 'function') return;
    var res = [{ transcript: text }]; res.isFinal = !!isFinal;
    try { this.onresult({ resultIndex: 0, results: [res] }); } catch (e) { /* keep the mic alive */ }
  };
  NativeRec.prototype._fail = function (code) {
    if (typeof this.onerror === 'function') { try { this.onerror({ error: code }); } catch (e) { /* ignore */ } }
  };
  NativeRec.prototype._finish = function () {
    if (!this._live) return;
    this._live = false;
    this._subs.forEach(function (s) { try { if (s && s.remove) s.remove(); } catch (e) { /* ignore */ } });
    this._subs = [];
    if (this._last) this._emit(this._last, true);
    this._last = '';
    if (typeof this.onend === 'function') { try { this.onend({}); } catch (e) { /* ignore */ } }
  };
  NativeRec.prototype.start = function () {
    var self = this;
    if (self._live) return;
    self._live = true; self._last = '';
    Promise.resolve()
      .then(function () { return plugin.requestPermissions(); })
      .then(function (p) {
        var ok = p ? (p.speechRecognition === 'granted' || p.permission === true || p.permission === 'granted') : false;
        if (!ok) { self._live = false; self._fail('not-allowed'); return null; }
        return Promise.all([
          plugin.addListener('partialResults', function (d) {
            var t = d && d.matches && d.matches.length ? String(d.matches[0]) : '';
            if (t) { self._last = t; self._emit(t, false); }
          }),
          plugin.addListener('listeningState', function (d) {
            if (d && d.status === 'stopped') self._finish();
          })
        ]).then(function (subs) {
          self._subs = subs;
          return plugin.start({ language: self.lang || 'en-US', partialResults: true, popup: false });
        });
      })
      .catch(function () { var was = self._live; self._live = false; if (was) self._fail('service-not-allowed'); });
  };
  NativeRec.prototype.stop = function () {
    var self = this;
    Promise.resolve().then(function () { return plugin.stop(); }).catch(function () { /* ignore */ })
      .then(function () { self._finish(); });
  };
  NativeRec.prototype.abort = NativeRec.prototype.stop;

  window.SpeechRecognition = NativeRec;
})();
