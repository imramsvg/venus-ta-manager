/* IndexedDB: auth cache, customer cache, and the offline sync queue (including resized photos). */
(function (w) {
  var DB_NAME = 'venus-pwa', VER = 1, dbp;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (ok, bad) {
      var r = indexedDB.open(DB_NAME, VER);
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'clientId' });
      };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { bad(r.error); };
    });
    return dbp;
  }
  function tx(store, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (ok, bad) {
        var t = db.transaction(store, mode), s = t.objectStore(store), req = fn(s);
        t.oncomplete = function () { ok(req && 'result' in req ? req.result : undefined); };
        t.onerror = function () { bad(t.error); };
        if (req && req.onsuccess) req.onsuccess = function () { /* result via transaction */ };
      });
    });
  }
  w.VenusDB = {
    get: function (k) {
      return open().then(function (db) {
        return new Promise(function (ok, bad) {
          var r = db.transaction('kv').objectStore('kv').get(k);
          r.onsuccess = function () { ok(r.result); }; r.onerror = function () { bad(r.error); };
        });
      });
    },
    set: function (k, v) {
      return open().then(function (db) {
        return new Promise(function (ok, bad) {
          var r = db.transaction('kv', 'readwrite').objectStore('kv').put(v, k);
          r.onsuccess = function () { ok(); }; r.onerror = function () { bad(r.error); };
        });
      });
    },
    enqueue: function (item) {
      item.status = item.status || 'pending';
      item.tries = item.tries || 0;
      item.queuedAt = item.queuedAt || Date.now();
      return open().then(function (db) {
        return new Promise(function (ok, bad) {
          var r = db.transaction('queue', 'readwrite').objectStore('queue').put(item);
          r.onsuccess = function () { ok(item); }; r.onerror = function () { bad(r.error); };
        });
      });
    },
    allQueue: function () {
      return open().then(function (db) {
        return new Promise(function (ok, bad) {
          var r = db.transaction('queue').objectStore('queue').getAll();
          r.onsuccess = function () {
            var rows = r.result || [];
            rows.sort(function (a, b) { return (a.queuedAt || 0) - (b.queuedAt || 0); });
            ok(rows);
          };
          r.onerror = function () { bad(r.error); };
        });
      });
    },
    updateQueue: function (clientId, patch) {
      var self = this;
      return open().then(function (db) {
        return new Promise(function (ok, bad) {
          var s = db.transaction('queue', 'readwrite').objectStore('queue');
          var g = s.get(clientId);
          g.onsuccess = function () {
            var row = g.result; if (!row) { ok(); return; }
            Object.keys(patch).forEach(function (k) { row[k] = patch[k]; });
            var p = s.put(row);
            p.onsuccess = function () { ok(row); }; p.onerror = function () { bad(p.error); };
          };
          g.onerror = function () { bad(g.error); };
        });
      });
    },
    removeQueue: function (clientId) {
      return open().then(function (db) {
        return new Promise(function (ok, bad) {
          var r = db.transaction('queue', 'readwrite').objectStore('queue').delete(clientId);
          r.onsuccess = function () { ok(); }; r.onerror = function () { bad(r.error); };
        });
      });
    },
    pendingCount: function () {
      return this.allQueue().then(function (rows) { return rows.filter(function (r) { return r.status !== 'done'; }).length; }); // v19: 'fix' items count too (forced-update check)
    }
  };
})(window);
