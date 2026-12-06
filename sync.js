/* Queue runner: online event + periodic retry + Background Sync (when the browser supports it). Idempotent clientIds. */
(function (w) {
  var timer = null, running = false;
  function badge() {
    return VenusDB.pendingCount().then(function (n) {
      if (w.VenusApp && w.VenusApp.setSyncBadge) w.VenusApp.setSyncBadge(navigator.onLine, n);
      return n;
    });
  }
  function run() {
    if (running || !navigator.onLine) return badge();
    running = true;
    var done = 0;
    return VenusDB.allQueue().then(function (rows) {
      var pending = rows.filter(function (r) { return r.status === 'pending' || r.status === 'error'; });
      var chain = Promise.resolve(), startFailed = false;
      pending.forEach(function (item) {
        chain = chain.then(function () {
          // v13: an End must never reach the server before its (offline) Start; wait for the next run.
          if (startFailed && item.action === 'submitTrip') return;
          return VenusAPI.post(item.body, { noPrompt: true }).then(function (res) {
            if (res && (res.ok || res.idempotent)) { done++; return VenusDB.removeQueue(item.clientId); }
            if (item.action === 'startTrip') startFailed = true;
            // v13: a login / PIN problem is not the item's fault — keep it pending until the user logs in again.
            if (res && (res.auth || res.needPin)) return VenusDB.updateQueue(item.clientId, { status: 'pending', lastError: (res.errors || []).join('; ') });
            var errs = (res && res.errors) || [window.VenusI18n ? window.VenusI18n.t('sync_failed') : 'Sync failed'];
            return VenusDB.updateQueue(item.clientId, { status: 'error', tries: (item.tries || 0) + 1, lastError: errs.join('; ') });
          }).catch(function (e) {
            if (item.action === 'startTrip') startFailed = true;
            return VenusDB.updateQueue(item.clientId, { status: 'error', tries: (item.tries || 0) + 1, lastError: e.message });
          });
        });
      });
      return chain;
    }).then(badge).then(function (n) {
      if (done && w.VenusApp && w.VenusApp.onSynced) try { w.VenusApp.onSynced(done, n); } catch (e) {}
      return n;
    }).finally(function () { running = false; });
  }
  function enqueue(action, body) {
    var clientId = body.clientId || (body.trip && body.trip.clientId) || ('q-' + Date.now());
    body.action = action; body.clientId = clientId;
    return VenusDB.enqueue({ clientId: clientId, action: action, body: body, status: 'pending' }).then(function () {
      badge();
      if (navigator.onLine) run();
      if (navigator.serviceWorker && navigator.serviceWorker.ready) {
        navigator.serviceWorker.ready.then(function (reg) { if (reg.sync) return reg.sync.register('venus-sync'); }).catch(function () {});
      }
      return { queued: true, clientId: clientId };
    });
  }
  function start() {
    badge();
    w.addEventListener('online', run);
    w.addEventListener('offline', badge);
    if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', function (e) {
      if (e.data && e.data.type === 'venus-sync') run();
    });
    clearInterval(timer);
    timer = setInterval(function () { if (navigator.onLine) run(); }, 30000);
  }
  w.VenusSync = { start: start, run: run, enqueue: enqueue, badge: badge };
})(window);
