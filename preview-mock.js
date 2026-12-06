/* Loaded only by preview.html for screenshots. Not used in production. */
(function () {
  var q = new URLSearchParams(location.search), preview = q.get('preview') || 'home';
  if (q.get('lang')) try { localStorage.setItem('venusLang', q.get('lang')); } catch (e) {} // v15 screenshots per language
  var BOOT = window.__BOOT;
  if (preview === 'end' || preview === 'home-pending') BOOT.pendingTrip = window.__PENDING;
  var LOGGED_IN = preview !== 'login';
  BOOT.auth = { via: 'device', expiresAt: '2027-02-03 18:10:00', pin: 'SET', pinRequired: true, deviceStatus: 'REGISTERED' };

  var QITEMS = [
    { clientId: 'cid-offline-1', action: 'submitTrip', status: 'pending', body: { action: 'submitTrip' }, queuedAt: Date.now() - 60000 },
    { clientId: 'cid-offline-2', action: 'uploadPhoto', status: 'error', lastError: 'Network error', body: {}, queuedAt: Date.now() - 30000 }
  ];
  if (window.VenusDB) {
    if (preview === "login") { VenusDB.get = function () { return Promise.resolve(null); }; }
    var _all = VenusDB.allQueue.bind(VenusDB);
    VenusDB.allQueue = function () { return preview === 'queue' ? Promise.resolve(QITEMS) : _all(); };
    VenusDB.pendingCount = function () { return this.allQueue().then(function (rows) { return rows.filter(function (r) { return r.status === 'pending' || r.status === 'error'; }).length; }); };
  }
  window.VenusAPI = {
    init: function () { return Promise.resolve(null); },
    setInvite: function () {},
    hasLogin: function () { return LOGGED_IN; },
    session: function () { return LOGGED_IN ? { dt: 'preview' } : null; },
    email: function () { return LOGGED_IN ? 'preview@example.com' : ''; },
    pinFlow: function () { return Promise.resolve(true); },
    syncLanguage: function () { return Promise.resolve(true); },
    ensureSession: function () { return Promise.resolve(LOGGED_IN ? { ok: true } : { ok: false, auth: 'NONE' }); },
    setAtt: function () {}, hasAtt: function () { return false; }, googleUrl: function (u) { return u; },
    forget: function () {},
    get: function () { return Promise.resolve(JSON.parse(JSON.stringify(BOOT))); },
    post: function (b) {
      var a = b && b.action;
      if (a === 'bootstrap') return Promise.resolve(JSON.parse(JSON.stringify(BOOT)));
      if (a === 'adminDevices') return Promise.resolve({ ok: true, rows: [{ deviceId: 'd1', name: 'Android · Chrome', status: 'REGISTERED', lastSeen: '2026-12-05 18:00:00', expiresAt: '2027-02-03', session: true }] });
      if (a === 'adminEmployees') return Promise.resolve({ ok: true, employees: [{ name: 'Ramachandran', email: 'iamramachandransvg@gmail.com', role: 'technical_head', designation: 'Technical Head' }] });
      if (a === 'adminApprovals') return Promise.resolve({ ok: true, rows: [{ id: 'DAY-1', name: 'Ramachandran', date: '2026-12-05', total: 1630, status: 'PENDING' }] });
      if (a === 'adminLateList') return Promise.resolve({ ok: true, rows: [{ name: 'Ramachandran', email: 'iamramachandransvg@gmail.com', date: '2026-12-04', expiresAt: '2026-12-05 10:00:00', status: 'USED' }] });
      if (a === 'adminMonthReport' || a === 'adminWorkbook') return Promise.resolve({ ok: true, xlsxUrl: '#', emailMode: 'DRY_RUN' });
      if (a === 'shareCandidates') return Promise.resolve({ ok: true, scope: 'TEAM', people: [{ id: 'VE-02', name: 'Ravi Kumar' }, { id: 'VE-03', name: 'Mgr A' }], me: { id: 'VE-01', name: 'Preview Engineer' } });
      if (a === 'myReportPdf') return Promise.resolve({ ok: true, name: 'Venus-Preview-report.pdf', mime: 'application/pdf', base64: btoa('%PDF-1.4 preview') });
      if (a === 'setTripOngoing' || a === 'tripPing') return Promise.resolve({ ok: true });
      if (a === 'dayBreakdownPdf') return Promise.resolve({ ok: true, name: 'Venus-Preview-' + b.date + '.pdf', mime: 'application/pdf', base64: btoa('%PDF-1.4 preview') });
      if (a === 'teamList') return Promise.resolve({ ok: true, engineers: [{ name: 'Preview Engineer', email: 'preview@example.com', employeeId: 'VE-01', status: 'ACTIVE' }] });
      if (a === 'dayBreakdown') return Promise.resolve({ ok: true, self: !b.targetEmail, engineer: { name: 'Preview Engineer', email: 'preview@example.com', employeeId: 'VE-01' }, date: b.date, dayStatus: 'PENDING', dayStatusGroup: 'pending',
        totals: { spend: 714, companyPaid: 300, claimable: 414, own: 414, lines: 3 },
        lines: [
          { kind: 'travel', mode: 'Bike', from: 'Madurai', to: 'Dindigul', time: '09:05', customer: 'Sri Rice Mill', amount: 264, claim: 264, status: 'PENDING', statusGroup: 'pending', payer: { code: 'own' }, payerText: 'Own money (claimable)', title: 'Madurai → Dindigul (Bike)', bills: [],
            odo: { start: '12480', end: '12546', km: 66, gmapKm: '64.2', kmCheck: 'OK', flags: '', openPhoto: '#', closePhoto: '#' } },
          { kind: 'expense', mode: 'Petrol', category: 'fuel', time: '11:00', amount: 300, claim: 0, status: 'PENDING', statusGroup: 'pending', payer: { code: 'card' }, payerText: 'Company card', title: 'Petrol (Fuel)', bills: ['#'] },
          { kind: 'travel', mode: 'Taxi', from: 'Dindigul', to: 'Palani', time: '13:10', amount: 150, claim: 150, status: 'PENDING', statusGroup: 'pending', payer: { code: 'none' }, payerText: 'Not recorded', title: 'Dindigul → Palani (Taxi)', bills: [] }
        ] });
      return Promise.resolve({ ok: true });
    }
  };
  var dest = { home: '#home', 'home-pending': '#home', trip: '#trip', start: '#start', end: '#end', queue: '#queue', day: '#day', admin: '#sadmin', sadmin_set: '#sadmin/set', brk: '#brk/2026-12-05', login: '#home' }[preview] || '#home';
  if (location.hash !== dest) history.replaceState(null, '', location.pathname + location.search + dest);
  setTimeout(function () {
    if (preview === 'trip') {
      var chips = document.querySelectorAll('#modes .chip');
      if (chips[2]) chips[2].click();
    }
    if (preview === 'admin') {
      setTimeout(function () { var b = document.querySelector('[data-adm="emp"]'); if (b) b.click(); }, 200);
    }
  }, 300);
})();
