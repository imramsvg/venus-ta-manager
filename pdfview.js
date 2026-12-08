/* v19: shared PDF helper for #brk (daily breakdown) and #reports (My Reports).
 * The server returns the PDF bytes (base64) through the authenticated API. The client builds a Blob and:
 *  - DEFAULT: opens an in-app full-screen viewer (pdf.js if bundled locally, else <iframe>/<object> fallback) - never navigates away
 *  - Download: blob URL + <a download> (kept 60 s); in in-app browsers (chat webviews) it shows "Open in Chrome" guidance instead
 *  - Share / Save: navigator.share({files}) when the phone supports it
 * Every PDF is stored in IndexedDB ('My PDFs', max 20 files / 30 MB, oldest removed first). */
(function (w) {
  var DB = 'venus-pdfs', STORE = 'pdfs', MAX_FILES = 20, MAX_BYTES = 30 * 1024 * 1024;
  function tr(k, p) { try { return w.VenusI18n ? w.VenusI18n.t(k, p) : k; } catch (e) { return k; } }
  function toast(m) { try { if (w.VenusApp && w.VenusApp.toast) w.VenusApp.toast(m); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function openDb() {
    return new Promise(function (ok, bad) {
      var r = indexedDB.open(DB, 1);
      r.onupgradeneeded = function () { var db = r.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }); };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { bad(r.error); };
    });
  }
  function tx(mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (ok, bad) {
        var t = db.transaction(STORE, mode), s = t.objectStore(STORE), req = fn(s);
        t.oncomplete = function () { ok(req && req.result); };
        t.onerror = function () { bad(t.error); };
      });
    });
  }
  function b64ToBlob(b64, mime) {
    var bin = atob(b64 || ''), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime || 'application/pdf' });
  }
  function list() {
    return tx('readonly', function (s) { return s.getAll(); }).then(function (rows) {
      return (rows || []).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    }).catch(function () { return []; });
  }
  function prune() {
    return list().then(function (rows) {
      var total = rows.reduce(function (s, r) { return s + (r.size || 0); }, 0), drop = [];
      var oldest = rows.slice().reverse();
      while (oldest.length && (rows.length - drop.length > MAX_FILES || total > MAX_BYTES)) { var r = oldest.shift(); drop.push(r.id); total -= r.size || 0; }
      return Promise.all(drop.map(function (id) { return tx('readwrite', function (s) { return s.delete(id); }); }));
    });
  }
  function store(rec) {
    rec.id = rec.id || ('pdf-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7));
    rec.at = rec.at || Date.now();
    rec.size = rec.blob ? rec.blob.size : 0;
    return tx('readwrite', function (s) { return s.put(rec); }).then(prune).then(function () { return rec; }).catch(function () { return rec; });
  }
  function remove(id) { return tx('readwrite', function (s) { return s.delete(id); }); }
  function get(id) { return tx('readonly', function (s) { return s.get(id); }); }

  /** In-app browser / chat webview detection. */
  function isWebView() {
    var ua = navigator.userAgent || '';
    if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|WhatsApp|; wv\)|\bwv\b|Twitter|Snapchat|Telegram/i.test(ua)) return true;
    var a = document.createElement('a');
    if (!('download' in a)) return true;
    return false;
  }
  function isIOS() { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function isAndroid() { return /Android/i.test(navigator.userAgent || ''); }
  function chromeIntentUrl() {
    var u = location.href.split('#')[0];
    var m = /^https?:\/\/([^\/]+)(\/.*)?$/.exec(u);
    if (!m) return '';
    return 'intent://' + m[1] + (m[2] || '/') + '#Intent;scheme=https;package=com.android.chrome;end';
  }

  function download(rec, statusEl) {
    var url = URL.createObjectURL(rec.blob);
    var a = document.createElement('a');
    a.href = url; a.download = rec.name; a.rel = 'noopener'; a.style.display = 'none';
    document.body.appendChild(a);
    var msg;
    if (isWebView()) {
      msg = tr('pdf_webview_hint');
    } else {
      try { a.click(); msg = tr('pdf_saved_downloads', { f: rec.name }); } catch (e) { msg = tr('pdf_download_failed'); }
    }
    setTimeout(function () { try { URL.revokeObjectURL(url); a.remove(); } catch (e) {} }, 60000);
    if (statusEl) statusEl.textContent = msg;
    toast(msg);
    return msg;
  }
  function share(rec, statusEl) {
    try {
      var file = new File([rec.blob], rec.name, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
        return navigator.share({ files: [file], title: rec.name }).then(function () {
          var m = tr('pdf_shared', { f: rec.name }); if (statusEl) statusEl.textContent = m; return true;
        }).catch(function (e) {
          if (e && e.name === 'AbortError') return false;
          var m = tr('pdf_share_failed'); if (statusEl) statusEl.textContent = m; toast(m); return false;
        });
      }
    } catch (e) {}
    var m = tr('pdf_share_unavailable'); if (statusEl) statusEl.textContent = m; toast(m);
    return Promise.resolve(false);
  }
  function openInChrome(statusEl) {
    var link = location.href.split('#')[0], intent = isAndroid() ? chromeIntentUrl() : '';
    var done = function (m) { if (statusEl) statusEl.textContent = m; toast(m); };
    if (intent) { try { location.href = intent; return; } catch (e) {} }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(function () { done(tr('pdf_link_copied')); }, function () { done(tr('pdf_open_chrome_manual')); });
    else done(tr('pdf_open_chrome_manual'));
  }

  var pdfjsLoading = null;
  function loadPdfJs() {
    if (w.pdfjsLib) return Promise.resolve(w.pdfjsLib);
    if (pdfjsLoading) return pdfjsLoading;
    pdfjsLoading = new Promise(function (ok, bad) {
      var s = document.createElement('script'); s.src = 'vendor/pdf.min.js';
      s.onload = function () { if (w.pdfjsLib) { try { w.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; } catch (e) {} ok(w.pdfjsLib); } else bad(new Error('pdfjs')); };
      s.onerror = function () { bad(new Error('pdfjs missing')); };
      document.head.appendChild(s);
    }).catch(function (e) { pdfjsLoading = null; throw e; });
    return pdfjsLoading;
  }
  function renderWithPdfJs(blob, body, status) {
    return loadPdfJs().then(function (lib) { return blob.arrayBuffer().then(function (buf) { return lib.getDocument({ data: new Uint8Array(buf) }).promise; }); })
      .then(function (doc) {
        body.innerHTML = '';
        var chain = Promise.resolve();
        for (var i = 1; i <= doc.numPages; i++) (function (n) {
          chain = chain.then(function () { return doc.getPage(n); }).then(function (page) {
            var base = page.getViewport({ scale: 1 });
            var scale = Math.min(2.5, Math.max(0.5, (body.clientWidth - 16) / base.width)) * (w.devicePixelRatio > 1 ? 1.5 : 1);
            var vp = page.getViewport({ scale: scale });
            var c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.style.width = Math.round(vp.width / (w.devicePixelRatio > 1 ? 1.5 : 1)) + 'px';
            body.appendChild(c);
            return page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
          });
        })(i);
        return chain.then(function () { status.textContent = tr('pdf_pages', { n: doc.numPages }); });
      });
  }
  function renderFallback(blob, body) {
    var url = URL.createObjectURL(blob);
    body.innerHTML = '<object data="' + url + '" type="application/pdf"><iframe src="' + url + '" title="PDF"></iframe></object>';
  }
  /** Open the in-app viewer. Does not change location. */
  function view(rec) {
    close();
    var v = document.createElement('div'); v.className = 'pdfv'; v.id = 'pdfViewer'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true');
    var canShareFiles = false;
    try { canShareFiles = !!(navigator.canShare && navigator.share && navigator.canShare({ files: [new File([rec.blob], rec.name, { type: 'application/pdf' })] })); } catch (e) {}
    var web = isWebView();
    v.innerHTML = '<div class="pdfv-bar"><button type="button" class="btn ghost" id="pdfvClose" aria-label="' + esc(tr('close')) + '">✕ ' + esc(tr('close')) + '</button>' +
      '<b>' + esc(rec.name) + '</b>' +
      '<button type="button" class="btn lime" id="pdfvDownload">⬇ ' + esc(tr('pdf_download')) + '</button>' +
      (canShareFiles ? '<button type="button" class="btn navy" id="pdfvShare">↗ ' + esc(tr('pdf_share')) + '</button>' : '') +
      (web && isAndroid() ? '<button type="button" class="btn ghost" id="pdfvChrome">' + esc(tr('pdf_open_chrome')) + '</button>' : '') + '</div>' +
      '<div class="pdfv-status" id="pdfvStatus">' + esc(tr('loading')) + '</div><div class="pdfv-body" id="pdfvBody"></div>';
    document.body.appendChild(v);
    var status = v.querySelector('#pdfvStatus'), body = v.querySelector('#pdfvBody');
    if (web) status.textContent = tr('pdf_webview_hint');
    v.querySelector('#pdfvClose').onclick = function () { close(); };
    v.querySelector('#pdfvDownload').onclick = function () { download(rec, status); };
    var sb = v.querySelector('#pdfvShare'); if (sb) sb.onclick = function () { share(rec, status); };
    var cb = v.querySelector('#pdfvChrome'); if (cb) cb.onclick = function () { openInChrome(status); };
    renderWithPdfJs(rec.blob, body, status).catch(function () { renderFallback(rec.blob, body); if (!web) status.textContent = ''; });
    return v;
  }
  function close() { var v = document.getElementById('pdfViewer'); if (v) v.remove(); }
  function isOpen() { return !!document.getElementById('pdfViewer'); }

  /** Server result {name, mime, base64} -> store + open viewer (default). */
  function fromServer(p, kind) {
    var blob = b64ToBlob(p.base64, p.mime);
    return store({ name: p.name || 'Venus.pdf', blob: blob, kind: kind || '' }).then(function (rec) { view(rec); return rec; });
  }
  function fmtSize(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  /** 'My PDFs' list html + binding. */
  function myPdfsHtml(rows) {
    return '<div class="card mypdfs" id="myPdfs"><h3>📄 ' + esc(tr('my_pdfs')) + '</h3>' + (rows.length ? '<div class="list">' + rows.map(function (r) {
      var d = new Date(r.at + 330 * 60000).toISOString().slice(0, 16).replace('T', ' ');
      return '<div class="item"><div><b>' + esc(r.name) + '</b><small>' + esc(d) + ' IST · ' + fmtSize(r.size || 0) + '</small></div>' +
        '<div style="display:flex;gap:6px"><button type="button" class="btn ghost" data-pdfopen="' + esc(r.id) + '">' + esc(tr('open')) + '</button>' +
        '<button type="button" class="btn ghost" data-pdfdel="' + esc(r.id) + '" aria-label="delete">🗑</button></div></div>';
    }).join('') + '</div>' : '<div class="hint">' + esc(tr('my_pdfs_empty')) + '</div>') + '</div>';
  }
  function bindMyPdfs(root, rerender) {
    if (!root) return;
    root.addEventListener('click', function (e) {
      var o = e.target.closest('[data-pdfopen]'), d = e.target.closest('[data-pdfdel]');
      if (o) get(o.getAttribute('data-pdfopen')).then(function (r) { if (r) view(r); else toast(tr('pdf_missing')); });
      if (d) remove(d.getAttribute('data-pdfdel')).then(function () { if (rerender) rerender(); });
    });
  }
  w.VenusPdf = { fromServer: fromServer, view: view, close: close, isOpen: isOpen, download: download, share: share, list: list, store: store, remove: remove, get: get,
    isWebView: isWebView, isIOS: isIOS, chromeIntentUrl: chromeIntentUrl, myPdfsHtml: myPdfsHtml, bindMyPdfs: bindMyPdfs, b64ToBlob: b64ToBlob, MAX_FILES: MAX_FILES, MAX_BYTES: MAX_BYTES };
})(window);
