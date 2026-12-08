/* Venus PWA queue runner (v19).
 * Root causes fixed (v18 entries stayed "pending" until the Queue screen was opened):
 *  1. run() was skipped whenever navigator.onLine was false; on Android the flag (and the 'online' event) is often stale
 *     after Wi-Fi/mobile-data switches, and the 30 s timer was also gated on it -> nothing ever ran.
 *  2. a request that hung on a dying network never settled, so `running` stayed true and every later run() returned early.
 *  3. sync only started after a successful boot (bootstrap) - an app opened offline never started the runner.
 *  4. permanent errors (validation) were retried forever with no message on Home; a failed Start blocked its End silently.
 * Now: a real reachability probe, a hard per-request timeout, a runner that starts at script load, backoff for transient
 * errors, and permanent errors moved to "Needs your fix" (status 'fix') shown on Home. The IndexedDB queue is unchanged. */
(function (w) {
  var timer = null, running = false, runStarted = 0, started = false, again = false;
  var REQ_TIMEOUT = 45000, PROBE_TIMEOUT = 6000;
  function L19() { return w.VenusTrip19 || null; }
  function backoffMs(tries) { var s = [5000, 15000, 45000, 120000, 300000, 600000]; return s[Math.min(Math.max(0, Number(tries) || 0), s.length - 1)]; }
  /** ok | auth | transient | permanent (same rules as VenusLogic19.classifySyncError on the server side). */
  function classify(res, networkError) {
    if (networkError || !res) return 'transient';
    if (res.ok || res.idempotent) return 'ok';
    if (res.auth || res.needPin) return 'auth';
    var msg = ((res.errors || []).join(' ') + ' ' + String(res.error || '')).toLowerCase();
    if (/timeout|timed out|temporar|service unavailable|internal error|rate limit|too many|quota|lock timeout|could not obtain lock|busy|502|503|504|server error|network|failed to fetch|exceeded maximum execution/.test(msg)) return 'transient';
    return 'permanent';
  }
  function counts() {
    return VenusDB.allQueue().then(function (rows) {
      var c = { waiting: 0, fix: 0, rows: rows };
      rows.forEach(function (r) { if (r.status === 'fix') c.fix++; else if (r.status !== 'done') c.waiting++; });
      return c;
    });
  }
  var lastOnline = navigator.onLine !== false;
  function badge() {
    return counts().then(function (c) {
      if (w.VenusApp && w.VenusApp.setSyncBadge) w.VenusApp.setSyncBadge(lastOnline, c.waiting, c.fix);
      return c.waiting;
    }).catch(function () { return 0; });
  }
  /** Reachability probe: navigator.onLine is only a hint. A tiny no-store GET of version.json (same origin). */
  function probe() {
    if (typeof fetch !== 'function') return Promise.resolve(navigator.onLine !== false);
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, PROBE_TIMEOUT);
    return fetch('version.json?probe=' + Date.now(), { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { clearTimeout(t); return !!(r && (r.ok || r.status === 304 || r.type === 'opaque')); })
      .catch(function () { clearTimeout(t); return false; });
  }
  function withTimeout(p, ms) {
    return new Promise(function (ok, bad) {
      var t = setTimeout(function () { bad(new Error('timeout')); }, ms);
      p.then(function (x) { clearTimeout(t); ok(x); }, function (e) { clearTimeout(t); bad(e); });
    });
  }
  function due(r, now) { return (r.status === 'pending' || r.status === 'error') && (!r.nextAt || r.nextAt <= now); }
  /** opts.force: ignore backoff (app opened / network came back). */
  function run(opts) {
    opts = opts || {};
    // a run stuck for > 3 minutes (should be impossible with the timeouts) never blocks the next one
    if (running && Date.now() - runStarted < 180000) { if (opts.force) again = true; return badge(); }
    running = true; runStarted = Date.now(); // set at once: overlapping triggers (online + timer + enqueue) never send twice
    return counts().then(function (c) {
      var now = Date.now();
      var todo = c.rows.filter(function (r) { return opts.force ? (r.status === 'pending' || r.status === 'error') : due(r, now); });
      if (!todo.length) return 0;
      return probe().then(function (up) {
        lastOnline = up;
        if (!up) return 0;
        var done = 0, needPin = false;
        var chain = Promise.resolve(), startFailed = false;
        todo.forEach(function (item) {
          chain = chain.then(function () {
            // v13: an End must never reach the server before its (offline) Start; wait for the next run.
            if (startFailed && item.action === 'submitTrip') return;
            return withTimeout(VenusAPI.post(item.body, { noPrompt: true, silentLoader: true }), REQ_TIMEOUT).then(function (res) {
              var k = classify(res, false);
              if (k === 'ok') { done++; return VenusDB.removeQueue(item.clientId); }
              if (item.action === 'startTrip') startFailed = true;
              var errs = (res && res.errors) || [w.VenusI18n ? w.VenusI18n.t('sync_failed') : 'Sync failed'];
              // v13: a login / PIN problem is not the item's fault - keep it pending; Home asks for the PIN.
              if (k === 'auth') { if (res.needPin) needPin = res.needPin; return VenusDB.updateQueue(item.clientId, { status: 'pending', lastError: errs.join('; '), nextAt: 0 }); }
              if (k === 'permanent') return VenusDB.updateQueue(item.clientId, { status: 'fix', tries: (item.tries || 0) + 1, lastError: errs.join('; ') });
              return VenusDB.updateQueue(item.clientId, { status: 'error', tries: (item.tries || 0) + 1, lastError: errs.join('; '), nextAt: Date.now() + backoffMs(item.tries || 0) });
            }).catch(function (e) {
              if (item.action === 'startTrip') startFailed = true;
              return VenusDB.updateQueue(item.clientId, { status: 'error', tries: (item.tries || 0) + 1, lastError: String(e && e.message || e), nextAt: Date.now() + backoffMs(item.tries || 0) });
            });
          });
        });
        return chain.then(function () { w.VenusSync.needPin = needPin; return done; });
      });
    }).then(function (done) {
      return badge().then(function (n) {
        if (done && w.VenusApp && w.VenusApp.onSynced) try { w.VenusApp.onSynced(done, n); } catch (e) {}
        return n;
      });
    }).catch(function () { return badge(); }).finally(function () {
      running = false;
      if (again) { again = false; setTimeout(function () { run({ force: true }); }, 500); } // a trigger that came in mid-run (e.g. a new entry)
    });
  }
  function enqueue(action, body) {
    var clientId = body.clientId || (body.trip && body.trip.clientId) || ('q-' + Date.now());
    body.action = action; body.clientId = clientId;
    if (!body.appVersion) body.appVersion = w.VENUS_VERSION || '';
    return VenusDB.enqueue({ clientId: clientId, action: action, body: body, status: 'pending', queuedAt: Date.now() }).then(function () {
      badge();
      setTimeout(function () { run({ force: true }); }, 1500);
      if (navigator.serviceWorker && navigator.serviceWorker.ready) {
        navigator.serviceWorker.ready.then(function (reg) { if (reg.sync) return reg.sync.register('venus-sync'); }).catch(function () {});
      }
      return { queued: true, clientId: clientId };
    });
  }
  /** Replace a "Needs your fix" item after the user re-saved it (local queue only). */
  function resolveFix(clientId) { return VenusDB.removeQueue(clientId).then(badge); }
  function start() {
    if (started) return badge();
    started = true;
    badge();
    w.addEventListener('online', function () { lastOnline = true; run({ force: true }); });
    w.addEventListener('offline', function () { lastOnline = false; badge(); });
    w.addEventListener('pageshow', function () { run({ force: true }); });
    w.addEventListener('focus', function () { run(); });
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') run({ force: true }); });
    if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', function (e) {
      if (e.data && e.data.type === 'venus-sync') run({ force: true });
    });
    // poll every 15 s regardless of navigator.onLine (the probe decides); also notices a silent onLine flip
    clearInterval(timer);
    timer = setInterval(function () {
      var on = navigator.onLine !== false;
      if (on && !lastOnline) run({ force: true }); else run();
    }, 15000);
    return run({ force: true });
  }
  w.VenusSync = { start: start, run: run, enqueue: enqueue, badge: badge, counts: counts, resolveFix: resolveFix, classify: classify, backoffMs: backoffMs, probe: probe, needPin: false };
})(window);
