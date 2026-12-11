/* ==========================================================================
   Enesthesia ICU Suite — Visitor & Simulation Session Telemetry Counter
   Works with:
     1. Cloudflare Worker KV endpoint (/api/stats) — native & zero-cost
     2. Firebase Cloud Firestore (enesthesia_meta/stats) — if configured
     3. Browser localStorage fallback — works offline with zero setup
   ========================================================================== */

window.Enesthesia = window.Enesthesia || {};

(function (E) {
  'use strict';

  var LS_KEY = 'enesthesia_local_telemetry_v1';
  var VISIT_MARK_KEY = 'enesthesia_visit_counted_session';
  var stats = { visits: 0, sessions: 0, source: 'Local' };

  function readLocal() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        return {
          visits: Math.max(0, Number(parsed.visits) || 0),
          sessions: Math.max(0, Number(parsed.sessions) || 0)
        };
      }
    } catch (e) {}
    return { visits: 0, sessions: 0 };
  }

  function writeLocal(v, s) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({ visits: v, sessions: s }));
    } catch (e) {}
  }

  function formatNum(n) {
    var num = Number(n) || 0;
    try { return num.toLocaleString(); } catch (e) { return String(num); }
  }

  function paintStats() {
    var vEl = document.getElementById('stat-visitors');
    var sEl = document.getElementById('stat-sessions');
    var srcEl = document.getElementById('stat-source');
    if (vEl) vEl.textContent = formatNum(stats.visits);
    if (sEl) sEl.textContent = formatNum(stats.sessions);
    if (srcEl) srcEl.textContent = stats.source;
  }

  function hasFirebase() {
    var c = E.FIREBASE_CONFIG || {};
    return Boolean(c.apiKey && c.projectId);
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function tryCloudflareEndpoint(method, eventType) {
    var endpoint = E.STATS_ENDPOINT || '/api/stats';
    if (window.location.protocol === 'file:') {
      return Promise.reject(new Error('file protocol'));
    }
    var opts = {
      method: method,
      headers: { 'Accept': 'application/json' }
    };
    if (method === 'POST') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify({ event: eventType });
    }
    return fetch(endpoint, opts).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      if (typeof data.visits !== 'number' || typeof data.sessions !== 'number') {
        throw new Error('Invalid stats payload');
      }
      stats.visits = data.visits;
      stats.sessions = data.sessions;
      stats.source = 'Cloudflare Live';
      writeLocal(stats.visits, stats.sessions);
      paintStats();
      return stats;
    });
  }

  function tryFirebaseStats(eventType) {
    if (!hasFirebase()) return Promise.reject(new Error('No Firebase config'));
    var ready = window.firebase && window.firebase.firestore
      ? Promise.resolve()
      : loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js').then(function () {
          return loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js');
        });

    return ready.then(function () {
      if (!window.firebase.apps.length) {
        window.firebase.initializeApp(E.FIREBASE_CONFIG);
      }
      var db = window.firebase.firestore();
      var ref = db.collection('enesthesia_meta').doc('stats');
      var inc = window.firebase.firestore.FieldValue.increment(1);

      var op = Promise.resolve();
      if (eventType === 'visit') {
        op = ref.set({ visits: inc, updatedAt: Date.now() }, { merge: true });
      } else if (eventType === 'session') {
        op = ref.set({ sessions: inc, updatedAt: Date.now() }, { merge: true });
      }

      return op.then(function () { return ref.get(); }).then(function (snap) {
        var d = snap.exists ? snap.data() : {};
        stats.visits = Number(d.visits) || 0;
        stats.sessions = Number(d.sessions) || 0;
        stats.source = 'Firebase Live';
        writeLocal(stats.visits, stats.sessions);
        paintStats();
        return stats;
      });
    });
  }

  function applyLocalFallback(eventType) {
    var cur = readLocal();
    if (eventType === 'visit') cur.visits += 1;
    else if (eventType === 'session') cur.sessions += 1;
    writeLocal(cur.visits, cur.sessions);
    stats.visits = cur.visits;
    stats.sessions = cur.sessions;
    stats.source = 'This Device';
    paintStats();
  }

  E.TelemetryStats = {
    init: function () {
      var alreadyCounted = false;
      try { alreadyCounted = sessionStorage.getItem(VISIT_MARK_KEY) === '1'; } catch (e) {}

      // Paint cached count immediately so there is zero flash of "--"
      var cached = readLocal();
      stats.visits = cached.visits;
      stats.sessions = cached.sessions;
      paintStats();

      var eventType = alreadyCounted ? null : 'visit';
      if (!alreadyCounted) {
        try { sessionStorage.setItem(VISIT_MARK_KEY, '1'); } catch (e) {}
      }

      var method = eventType ? 'POST' : 'GET';
      tryCloudflareEndpoint(method, eventType)
        .catch(function () { return tryFirebaseStats(eventType); })
        .catch(function () { applyLocalFallback(eventType); });
    },

    recordSessionStart: function () {
      tryCloudflareEndpoint('POST', 'session')
        .catch(function () { return tryFirebaseStats('session'); })
        .catch(function () { applyLocalFallback('session'); });
    },

    getStats: function () {
      return Object.assign({}, stats);
    }
  };
})(window.Enesthesia);
