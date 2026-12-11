(function () {
  var $ = function (id) { return document.getElementById(id); };
  var app = $('app'), toastEl = $('toast');
  var B = null, AUTH = { e: '', k: '' }, route = 'home', draft = {};
  var lastBadge = null;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function toast(m) { toastEl.textContent = m; toastEl.classList.add('show'); clearTimeout(toastEl._h); toastEl._h = setTimeout(function () { toastEl.classList.remove('show'); }, 2800); }
  function inr(n) { return '₹' + (Math.round((n || 0) * 100) / 100).toLocaleString('en-IN'); }
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
  }
  function istNow() { return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 19).replace('T', ' '); }
  function hhmm(t) { var m = /(\d{2}):(\d{2})/.exec(String(t || '').slice(10)) || /(\d{2}):(\d{2})/.exec(String(t || '')); return m ? m[1] + ':' + m[2] : String(t || ''); }

  window.VenusApp = {
    toast: function (m) { toast(m); },
    /** v19: non-interactive status chip: "⏳ N waiting to sync" / "✓ All synced" / "Offline". 'fix' items are on the Home card. */
    setSyncBadge: function (online, pending, fix) {
      lastBadge = [online, pending, fix]; // v15: re-drawn in the new language when the picker changes
      var el = $('syncBadge'); if (!el) return;
      el.setAttribute('aria-live', 'polite'); el.setAttribute('role', 'status');
      if (!online) { el.className = 'sync off'; el.textContent = T('chip_offline') + (pending ? ' · ⏳ ' + pending : ''); }
      else if (pending) { el.className = 'sync pend'; el.textContent = T('chip_waiting', { n: pending }); }
      else if (fix) { el.className = 'sync pend'; el.textContent = T('chip_fix', { n: fix }); }
      else { el.className = 'sync ok'; el.textContent = T('chip_synced'); }
      if (window.__v12Badge) window.__v12Badge(online, pending);
      if (fixCountShown !== (fix || 0)) { fixCountShown = fix || 0; if (B && route.split('/')[0] === 'home') paintFixCards(); }
    },
    // v13: after queued items reach the server, refresh (server pending trip replaces the phone copy) when not mid-form
    onSynced: function (n) { toast(n === 1 ? T('synced_1') : T('synced_n', { n: n })); if (B && /^(home|day)$/.test(route)) boot(); }
  };

  var fixCountShown = -1;
  // ======================= v19: real in-app history (back button / Android back returns to the previous screen) =======================
  var navDepth = 0, NAVSEQ = 0, routeFromHistory = false;
  function hashRoute() {
    var h = (location.hash || '').replace(/^#/, '');
    if (/^att=/.test(h)) h = '';
    return h || '';
  }
  function go(name, opts) {
    opts = opts || {};
    name = String(name || 'home');
    var changed = name !== route;
    if (changed) NAVSEQ++;
    route = name;
    try {
      if (!changed || opts.replace) history.replaceState({ venus: 1, route: name, depth: navDepth }, '', '#' + name);
      else { navDepth++; history.pushState({ venus: 1, route: name, depth: navDepth }, '', '#' + name); }
    } catch (e) {}
    if (changed && window.VenusLoader && B) VenusLoader.nav(220); // immediate reticle on every route change
    render();
  }
  /** In-app back: use our own history entry when there is one, else the role's fallback screen (never leaves the PWA). */
  function appBack(fallback) {
    var st = null; try { st = history.state; } catch (e) {}
    if (st && st.venus && (st.depth || 0) > 0) { history.back(); return; }
    go(fallback || 'home', { replace: true });
  }
  function onHistoryNav(e) {
    if (window.VenusPdf && VenusPdf.isOpen()) { VenusPdf.close(); try { history.pushState({ venus: 1, route: route, depth: navDepth }, '', '#' + route); } catch (x) {} return; }
    var st = e && e.state;
    var h = hashRoute() || 'welcome';
    if (st && st.venus) navDepth = st.depth || 0;
    if (h === route) return;
    NAVSEQ++; route = h;
    if (window.VenusLoader && B) VenusLoader.nav(220);
    render();
  }
  window.addEventListener('popstate', onHistoryNav);
  window.addEventListener('hashchange', function (e) { onHistoryNav(e); });

  /** v13: the personal link is an invite. Strip it from the URL at once (it never stays in history), keep it in memory
   *  only, and exchange it for a per-device token. A v12 phone's saved link is exchanged silently. */
  function readLink() {
    var q = new URLSearchParams(location.search);
    var e = q.get('e') || '', k = q.get('k') || '';
    if (e && k) {
      VenusAPI.setInvite(e, k);
      try { history.replaceState(null, '', location.pathname + location.hash); } catch (err) {}
    }
    // v14: back from the Google check page with a signed attestation (#att=...). Strip it from the URL at once.
    if (ATT_HASH) VenusAPI.setAtt(ATT_HASH);
    return VenusAPI.init().then(function () {
      AUTH = { e: VenusAPI.email() };
      window.VENUS_AUTH = AUTH;
      return AUTH;
    });
  }

  // v19: paint the cached bootstrap at once (before the network answers) so a reload / back never shows a blank screen.
  var paintedFromCache = false;
  function paintCachedBoot() {
    if (B || !VenusAPI.hasLogin()) return Promise.resolve();
    return VenusDB.get('boot').then(function (cached) {
      if (!cached || B) return;
      return VenusDB.get('localTrip').then(function (lt) {
        if (B) return;
        B = cached; B._fromCache = true; paintedFromCache = true;
        if (lt && !B.pendingTrip) B.pendingTrip = lt;
        filterDismissedNotes();
        attachPlanned(B);
        $('nav').hidden = false; showAdminNav(cached.employee); render();
      });
    }).catch(function () {});
  }
  function boot() {
    if (!VenusAPI.hasLogin()) { renderLogin(); return Promise.resolve(); }
    paintCachedBoot();
    return VenusAPI.ensureSession().catch(function () { return null; }).then(function (x) {
      if (x && x.needGoogle) return { _google: x };
      return VenusAPI.post({ action: 'bootstrap' }, { noPrompt: true });
    }).then(function (b) {
      if (b && b._google) { renderGoogle(b._google); return; }
      if (b && b.needGoogle) { renderGoogle(b); return; }
      if (b && b.pinGate) { adoptLanguage(b.employee); renderPinGate(b); return; }
      if (!b || !b.ok) { var er = new Error((b && b.errors && b.errors[0]) || T('could_not_load')); er.auth = b && b.auth; throw er; }
      adoptLanguage(b.employee);
      return reconcileLocalTrip(b).then(function () {
        B = b;
        AUTH = { e: b.employee.email };
        filterDismissedNotes(); // v19
        VenusDB.set('boot', b);
        $('nav').hidden = false;
        showAdminNav(b.employee);
        render();
      });
    }).catch(function (e) {
      if (e && e.auth) { renderLogin(e.message); return; }
      return VenusDB.get('boot').then(function (cached) {
        if (cached) {
          return VenusDB.get('localTrip').then(function (lt) {
            B = cached; B._offline = true;
            if (lt && !B.pendingTrip) B.pendingTrip = lt;
            $('nav').hidden = false; showAdminNav(cached.employee); render(); toast(T('offline_cached'));
          });
        }
        renderLogin(e.message);
      });
    });
  }

  /** v15: the account language wins on a new phone; a choice made on this phone before it reached the server is sent up. */
  function adoptLanguage(emp) {
    var sl = I.norm ? I.norm(emp && emp.language) : '';
    if (I.unsynced() || (!sl && I.chosen && I.chosen())) { if (VenusAPI.syncLanguage) VenusAPI.syncLanguage(I.get()); return; }
    if (sl && sl !== I.get()) { I.set(sl, true); document.documentElement.lang = sl; }
    else if (sl) I.markSynced();
  }

  /** v13 offline Start: a trip started offline lives on the phone until its startTrip syncs; then the server copy wins. */
  /** v19: planned destination typed in the running-trip popup lives on the phone; re-attach it to the running trip. */
  function attachPlanned(b) {
    return VenusDB.get('plannedDest').then(function (pd) {
      if (pd && b && b.pendingTrip && !b.pendingTrip.plannedDestination) b.pendingTrip.plannedDestination = pd.value || '';
      if (!b || !b.pendingTrip) return VenusDB.set('plannedDest', null);
    }).catch(function () {});
  }
  function reconcileLocalTrip(b) {
    return VenusDB.get('localTrip').then(function (lt) {
      if (!lt) return;
      if (b.pendingTrip) return VenusDB.set('localTrip', null);
      return VenusDB.allQueue().then(function (rows) {
        var stillQueued = rows.some(function (r) { return r.clientId === lt.clientId && (r.status === 'pending' || r.status === 'error'); });
        if (stillQueued) b.pendingTrip = lt; else return VenusDB.set('localTrip', null);
      });
    }).then(function () { return attachPlanned(b); });
  }

  function renderLogin(err) {
    $('nav').hidden = true;
    app.innerHTML = '<div class="card login"><div class="logo">V</div><h2>Venus TA Manager</h2>' +
      '<p class="hint">' + TE('login_hint') + '</p>' +
      (err ? '<div class="banner bad">' + esc(err) + '</div>' : '') + langCard('lLang') + '</div>';
    bindLang('lLang', function () { renderLogin(err); });
  }

  /** v14: a new phone must confirm the Google account (Gmail) assigned to this person before it is logged in. */
  function renderGoogle(x) {
    $('nav').hidden = true;
    var who = x.email || VenusAPI.email() || '';
    var mismatch = x.googleCode === 'MISMATCH';
    var reverify = x.googleCode === 'REVERIFY';
    app.innerHTML = '<div class="card login"><div class="logo">V</div><h2>' + TE('g_title') + '</h2>' +
      '<p class="hint">' + TE(reverify ? 'g_reverify' : 'g_new') +
      (who ? ': <b>' + esc(who) + '</b>' : '') + '.</p>' +
      (mismatch ? '<div class="banner bad">' + I.t('g_mismatch', { a: '<b>' + esc(who) + '</b>', b: '<b>' + esc(x.googleEmail || '?') + '</b>' }) + '</div>'
        : (x.googleCode && x.googleCode !== 'NO_ATT' && x.errors && x.errors[0] ? '<div class="banner warn">' + esc(x.errors[0]) + '</div>' : '')) +
      (x.attestUrl ? '<button class="btn lime" id="gGo">' + TE('g_btn') + '</button>' +
        '<p class="hint" style="margin-top:10px">' + TE('g_pick', { a: who || 'your Gmail' }) + '</p>'
        : '<div class="banner bad">' + TE('g_notset') + '</div>') + langCard('gLang') + '</div>';
    bindLang('gLang', function () { renderGoogle(x); });
    if ($('gGo')) $('gGo').onclick = function () { location.href = VenusAPI.googleUrl(x.attestUrl); };
  }

  // ---------- v13: PIN sheet (4 digits; set twice, or verify) ----------
  window.VenusOnAuthLost = function (reason) { B = null; renderLogin(T(reason === 'REVOKED' ? 'auth_revoked' : reason === 'EXPIRED' ? 'auth_expired' : reason === 'BLOCKED' ? 'auth_blocked' : 'auth_open_link')); };
  window.VenusPinPrompt = function (mode, msg) {
    return new Promise(function (resolve) {
      var old = $('pinSheet'); if (old) old.parentNode.removeChild(old);
      var o = document.createElement('div'); o.id = 'pinSheet'; o.className = 'upd-overlay';
      var title = T(mode === 'SET' ? 'pin_set_title' : mode === 'LOCKED' ? 'pin_locked_title' : 'pin_enter_title');
      var inp = function (id, ph) { return '<input id="' + id + '" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="' + ph + '" style="font-size:28px;letter-spacing:12px;text-align:center">'; };
      o.innerHTML = '<div class="sheet-card" style="text-align:center"><h2>🔒 ' + esc(title) + '</h2>' +
        (msg ? '<div class="banner ' + (mode === 'LOCKED' ? 'bad' : 'warn') + '">' + esc(msg) + '</div>' : '') +
        (mode === 'LOCKED' ? '<p class="hint">' + TE('pin_locked_hint') + '</p>' :
          '<label class="f">' + inp('pin1', '••••') + '</label>' + (mode === 'SET' ? '<label class="f"><span>' + TE('pin_again') + '</span>' + inp('pin2', '••••') + '</label><div class="hint">' + TE('pin_rules') + '</div>' : '')) +
        (mode === 'LOCKED' ? '' : '<button class="btn lime" id="pinOk" style="margin-top:12px">' + TE('ok') + '</button>') +
        '<button class="btn ghost" id="pinNo" style="margin-top:8px">' + TE(mode === 'LOCKED' ? 'close' : 'cancel') + '</button></div>';
      document.body.appendChild(o);
      function done(v) { if (o.parentNode) o.parentNode.removeChild(o); resolve(v); }
      $('pinNo').onclick = function () { done(null); };
      if ($('pinOk')) {
        setTimeout(function () { if ($('pin1')) $('pin1').focus(); }, 50);
        $('pinOk').onclick = function () {
          var a = $('pin1').value, b2 = $('pin2') ? $('pin2').value : a;
          if (!/^\d{4}$/.test(a)) { toast(T('pin_4digits')); return; }
          if (a !== b2) { toast(T('pin_nomatch')); return; }
          done({ pin: a });
        };
      }
    });
  };
  function renderPinGate(b) {
    $('nav').hidden = true;
    var mode = b.pinGate;
    app.innerHTML = '<div class="card login"><div class="logo">V</div><h2>' + esc(b.employee && b.employee.name || 'Venus') + '</h2>' +
      '<p class="hint">' + TE(mode === 'SET' ? 'pin_gate_set' : mode === 'LOCKED' ? 'pin_gate_locked' : 'pin_gate_verify') + '</p>' +
      (mode === 'LOCKED' ? '' : '<button class="btn lime" id="pinGo">' + TE(mode === 'SET' ? 'pin_set_btn' : 'pin_enter_btn') + '</button>') + langCard('pLang') + '</div>';
    bindLang('pLang', function () { renderPinGate(b); });
    if ($('pinGo')) $('pinGo').onclick = function () { VenusAPI.pinFlow(mode).then(function (ok) { if (ok) boot(); }); };
  }

  /** v17 client-side route guard (the server still decides): '' = allowed, else the English refusal text. Accounts keeps #dash (isManager is true for Accounts). */
  function routeDenied(rt, boot) {
    var parts = String(rt || '').split('/'), key = parts[0], e = (boot && boot.employee) || {};
    var team = !!(boot && boot.isManager) || !!e.superAdmin;
    if (key === 'dash') return team ? '' : 'Admin only.';
    if (key === 'places') return boot && boot.canReviewPlaces ? '' : 'Super Admin only.';
    if (key === 'super') return e.superAdmin ? '' : 'Super Admin only.';
    if (key === 'brk' && parts[2]) {
      var other = ''; try { other = decodeURIComponent(parts[2]); } catch (x) { other = parts[2]; }
      if (other && other.toLowerCase() !== String(e.email || '').toLowerCase()) return team ? '' : 'Admin only.';
    }
    return '';
  }

  function render() {
    if (!B && route !== 'login') { /* still booting */ return; }
    var map = { home: viewHome, trip: viewTrip, start: viewStart, end: viewEnd, queue: function () { go('home', { replace: true }); }, day: viewDay, admin: viewAdmin, sadmin: viewAdmin,
      notes: viewNotes, backdate: viewBackdate, dash: viewDash, places: viewPlaces, super: viewSuper, welcome: viewWelcome, brk: viewBreakdown, reports: viewReports };
    app.onclick = null;
    var key = route.split('/')[0];
    $('nav').hidden = key === 'welcome';
    applyNavLabels();
    var denied = routeDenied(route, B); // v17: role guard on the phone first - no admin header, no API call
    if (denied) { app.innerHTML = '<div class="card" id="routeDenied">' + esc(denied) + '</div>'; if (B) B._admBase = ''; Array.prototype.forEach.call(document.querySelectorAll('.nav button'), function (b) { b.classList.remove('on'); }); return; }
    if (SHELL_TITLES[key]) admShell(key); // v16: dashboard / places / company-booked open as a page with a back button
    (map[key] || viewHome)();
    var navKey = key === 'start' || key === 'end' ? 'trip' : (SHELL_TITLES[key] && B && B._admBase) ? B._admBase : (key === 'brk' && !route.split('/')[2]) ? 'day' : key;
    Array.prototype.forEach.call(document.querySelectorAll('.nav button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-go') === navKey);
    });
  }

  /** v19: one-line 'Add to Home screen' hint when opened in a browser tab / chat browser (not when installed). */
  function installHintHtml() {
    var standalone = false;
    try { standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; } catch (e) {}
    if (standalone) return '';
    try { if (localStorage.getItem('venusInstallHintHide') === '1') return ''; } catch (e) {}
    return '<div class="hint install-hint no-print" id="installHint">📲 ' + TE('install_hint') + ' <button type="button" class="gps-refresh" id="installHide" aria-label="hide">✕</button></div>';
  }
  function bindInstallHint() { var b = $('installHide'); if (b) b.onclick = function () { try { localStorage.setItem('venusInstallHintHide', '1'); } catch (e) {} var h = $('installHint'); if (h) h.remove(); }; }

  function viewHome() {
    var pend = B.pendingTrip, trips = B.todayTrips || [];
    app.innerHTML =
      (B._offline ? '<div class="banner warn">' + TE('offline_banner') + '</div>' : '') +
      statusCardHtml() + installHintHtml() + '<div id="fixHost"></div>' +
      (pend ? '<div class="banner trip"><b>' + TE('trip_started_at', { t: hhmm(pend.startedAt) }) + '</b><small style="color:#cbd5e1">' + esc(modeL(pend.vehicle)) + ' · ' + TE('opening_km', { n: pend.openingOdo }) + (pend.destination ? ' · → ' + esc(pend.destination) : '') + '</small>' + tripOngoingHtml(pend) + '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn lime" id="goEnd" style="flex:1">' + TE('end_trip_btn') + '</button><button class="btn ghost" id="goRun" style="flex:1;color:#fff;border-color:#94a3b8">' + TE('view_trip_btn') + '</button></div></div>' : '') +
      '<div class="card welcome-ish"><div style="display:flex;align-items:center;gap:12px">' +
      '<button class="av-btn" id="homeAv" title="' + TE('profile_photo') + '">' + avatarHtml(B.employee.name, B.employee.email, myPhoto(), 44) + '</button>' +
      '<div><b>' + esc(B.employee.name) + '</b><div class="hint">' + esc(B.employee.designation || B.employee.role) + ' · ' + esc(B.employee.email) + '</div></div></div>' +
      '<div class="kpi"><div><b>' + (B.todayTripCount || 0) + ' / ' + (B.settings.MAX_TRIPS || 10) + '</b><span class="hint">' + TE('trips_today') + '</span></div>' +
      '<div><b>' + inr((trips || []).reduce(function (s, t) { return s + (Number(t.amount) || 0); }, 0)) + '</b><span class="hint">' + TE('today_claim') + '</span></div>' +
      '<div><b>₹' + B.rates.Bike + '/₹' + B.rates.Car + '</b><span class="hint">' + TE('bike_car_km') + '</span></div></div>' +
      (B.money ? '<div class="money"><div><b>' + inr((B.money.advances && B.money.advances.balance) || 0) + '</b><span class="hint">' + TE('advance_balance') + '</span></div><div><b>' + inr((B.money.ev && B.money.ev.balance) || 0) + '</b><span class="hint">' + TE('ev_balance') + '</span></div></div>' : '') +
      ((B.deviceBinding && B.deviceBinding.required && !B.deviceBinding.ok) ? '<div class="banner warn">' + esc((B.deviceBinding.errors && B.deviceBinding.errors[0]) || T('device_wait')) + '</div>' : '') +
      '</div>' +
      v11HomeCards() +
      '<div class="card"><h2>' + TE('today') + ' · ' + esc(B.today) + '</h2><div class="list" id="tripList">' +
      (trips.length ? trips.map(tripRow).join('') : '<div class="hint">' + TE('no_trips') + '</div>') +
      '</div><button class="btn lime" id="goTrip" style="margin-top:12px">+ ' + TE('new_trip') + '</button></div>' +
      langCard('hLang', true) +
      securityCardHtml();
    var gt = $('goTrip'); if (gt) gt.onclick = function () { go(pend ? 'end' : 'trip'); };
    var ge = $('goEnd'); if (ge) ge.onclick = function () { go('end'); };
    var gr = $('goRun'); if (gr) gr.onclick = function () { showRunningSheet(); };
    if ($('homeAv')) $('homeAv').onclick = profilePhotoSheet;
    bindLang('hLang', render);
    bindTripOngoing();
    bindV11Home();
    bindSecurityCard();
    bindInstallHint();
    paintFixCards();
  }
  function tripRow(t) {
    return '<div class="item"><div><b>' + esc(modeL(t.mode)) + (t.company ? ' · ' + esc(t.company) : '') + (t.customer ? ' · ' + esc(t.customer) : '') + '</b><small>' +
      esc([t.from, t.to].filter(Boolean).join(' → ')) + (t.capturedAt ? ' · ' + esc(hhmm(t.capturedAt)) : '') + '</small></div>' +
      '<div style="text-align:right"><b>' + inr(t.amount) + '</b><br><span class="pill ' + (t.status === 'APPROVED' ? 'ok' : 'warn') + '">' + esc(stL(t.status)) + '</span></div></div>';
  }

  function viewTrip() {
    if (B.pendingTrip) { go('end'); return; }
    if ((B.todayTripCount || 0) >= (B.settings.MAX_TRIPS || 10)) {
      app.innerHTML = '<div class="card"><div class="banner bad">' + TE('max_trips_today', { n: B.settings.MAX_TRIPS || 10 }) + '</div><button class="btn ghost" id="back">' + TE('back') + '</button></div>';
      $('back').onclick = function () { go('home'); };
      return;
    }
    var fixD = B._fixDraft; B._fixDraft = null;
    draft = fixD || { clientId: uuid(), capturedAt: istNow(), mode: '', startPlace: '', endPlace: '', customerName: '', customerPlace: '', customerPhone: '', customerEmail: '', amount: '' };
    app.innerHTML = '<div class="card"><h2>' + TE('new_trip') + '</h2>' +
      '<div class="lab">' + TE('mode') + '</div><div class="chips" id="modes"></div>' +
      '<div id="companyHost"></div>' +
      '<div class="hint">' + TE('time_locked', { t: draft.capturedAt }) + '</div>' +
      '<div id="formArea"></div></div>';
    var box = $('modes');
    var modeList = (B.modes || []).concat(B.expenseTypes || []).filter(function (m, i, a) { return a.indexOf(m) === i && m !== 'EXTRA' && m !== 'Food'; }); // v19: Extras -> Other, Food removed
    if (!modeList.length) modeList = ['Bike', 'Car', 'Auto', 'Taxi', 'Bus', 'Train', 'Flight', 'Petrol', 'EV Charging', 'Lodge', 'DA', 'Other'];
    modeList.forEach(function (m) {
      var b = document.createElement('button'); b.className = 'chip'; b.type = 'button'; b.textContent = modeL(m); b.setAttribute('data-m', m); b.onclick = function () { draft.mode = m; paintModes(); paintCompanyHost(); formForMode(); };
      box.appendChild(b);
    });
    if (draft.mode) { paintModes(); paintCompanyHost(); formForMode(); }
    function paintModes() { Array.prototype.forEach.call(box.children, function (c) { c.classList.toggle('on', c.getAttribute('data-m') === draft.mode); }); }
  }

  function formForMode() {
    var area = $('formArea'); if (!area) return;
    var optionalStart = /^(Auto|Taxi|Bus|Train|Flight|EV Charging)$/.test(draft.mode);
    if (draft.mode === 'Petrol') { petrolForm(area); return; }
    if (draft.mode === 'Bike' || draft.mode === 'Car') {
      area.innerHTML = '<div class="banner info">' + TE('bike_first_start', { m: modeL(draft.mode) }) + '</div>' +
        '<button class="btn navy" id="toStart">' + TE('start_mode_trip', { m: modeL(draft.mode) }) + '</button>';
      $('toStart').onclick = function () { draft.vehicle = draft.mode; go('start'); };
      return;
    }
    if (optionalStart) {
      area.innerHTML = '<div class="banner info">' + TE('optional_start') + '</div>' +
        '<button class="btn navy" id="toStart" style="margin-bottom:10px">' + TE('start_trip_gps') + '</button>' +
        fieldsHtml(false) + '<button class="btn lime" id="submitTrip">' + TE('save_one_step') + '</button>';
      $('toStart').onclick = function () { draft.vehicle = draft.mode; draft.skipOdo = true; go('start'); };
      bindFields(area, false);
      $('submitTrip').onclick = function () { submitPublic(); };
      oneStepExtras(area);
      return;
    }
    area.innerHTML = expenseHtml() + '<button class="btn lime" id="submitTrip">' + TE('save_expense') + '</button>';
    bindExpense();
    $('submitTrip').onclick = function () { submitExpense(); };
  }
  function payModeHtml() {
    var modes = B.payModes || ['Own money', 'Company cash', 'Company credit card'];
    draft.payMode = draft.payMode || 'Own money';
    return '<div class="lab">' + TE('pay_mode') + '</div><div class="chips" id="payModes">' + modes.map(function (m) {
      return '<button class="chip' + (m === draft.payMode ? ' on' : '') + '" type="button" data-pm="' + esc(m) + '">' + esc(pmL(m)) + '</button>';
    }).join('') + '</div><div class="hint">' + TE('pay_hint') + '</div>';
  }
  function expenseHtml() {
    var evOpts = (B.evRates || []).map(function (r) { return '<option value="' + esc(r.location) + '"' + (draft.evLocation === r.location ? ' selected' : '') + '>' + esc(r.location) + ' · ₹' + esc(r.rate) + TE('per_unit') + '</option>'; }).join('');
    var stOpts = (B.states || []).map(function (s) { return '<option' + (draft.daState === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
    return payModeHtml() +
      (draft.mode === 'EV Charging' ? '<label class="f"><span>' + TE('charging_location') + '</span><select id="evLocation"><option value="">' + TE('select') + '</option>' + evOpts + '</select></label>' +
        '<label class="f"><span>' + TE('units') + '</span><input id="evUnits" inputmode="decimal" value="' + esc(draft.evUnits || '') + '"></label><div class="hint" id="evHint"></div>' :
       draft.mode === 'DA' ? '<label class="f"><span>' + TE('state_ut') + '</span><select id="daState"><option value="">' + TE('select_state') + '</option>' + stOpts + '</select></label><div class="hint">' + TE('da_fixed') + '</div>' :
       '<label class="f"><span>' + TE('amount_numbers') + '</span><input id="amount" inputmode="decimal" value="' + esc(draft.amount || '') + '"></label>') +
      (draft.mode === 'Lodge' ? '<div class="lab">' + TE('shared_stay') + '</div><label class="f" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="sharedOn" style="width:auto;min-height:0"' + (draft.sharedOn ? ' checked' : '') + '> ' + TE('shared_yes') + '</label><div id="shareBox" class="share-list"></div>' : '') +
      (draft.mode === 'Other' ? '<label class="f"><span>' + TE('other_desc') + '</span><input id="notes" minlength="3" required value="' + esc(draft.notes || '') + '"></label>'
        : '<label class="f"><span>' + TE('notes') + '</span><input id="notes" value="' + esc(draft.notes || '') + '"></label>') +
      ((draft.mode === 'Lodge' && B.lodgeLimit) ? '<div class="hint">' + TE('lodge_limit_hint', { n: B.lodgeLimit }) + '</div>' : '');
  }
  function bindExpense() {
    bindPayMode();
    ['amount', 'evUnits', 'notes'].forEach(function (k) {
      var el = $(k); if (el) el.addEventListener('input', function () { draft[k] = el.value; if (k === 'evUnits') evHint(); });
    });
    if ($('evLocation')) $('evLocation').onchange = function () { draft.evLocation = this.value; evHint(); };
    if ($('daState')) $('daState').onchange = function () { draft.daState = this.value; };
    var sh = $('sharedOn');
    if (sh) sh.onchange = function () { draft.sharedOn = sh.checked; renderShare(); };
    evHint(); renderShare();
  }
  function evHint() {
    var h = $('evHint'); if (!h) return;
    var loc = (B.evRates || []).filter(function (r) { return r.location === draft.evLocation; })[0];
    var u = Number(draft.evUnits);
    if (loc && u) h.textContent = T('ev_amount', { u: u, r: loc.rate, a: Math.round(u * loc.rate * 100) / 100 });
    else h.textContent = loc ? T('ev_rate', { r: loc.rate }) : T('ev_pick');
  }
  /** v19: "Who paid" first, then "Who did you share with?" (searchable multi-select of the team: id + name, self excluded). */
  function renderShare() {
    var box = $('shareBox'); if (!box) return;
    if (!draft.sharedOn) { box.innerHTML = ''; return; }
    VenusAPI.post({ action: 'shareCandidates' }).then(function (r) {
      if (!r || !r.ok) throw new Error('share');
      var me = r.me || { id: '', name: B.employee.name };
      var rows = (r.people || []).filter(function (e) { return e.id !== me.id; });
      B.colleagues = rows; B._shareMe = me;
      draft.sharers = (draft.sharers || []).filter(function (id) { return rows.some(function (e) { return e.id === id; }); });
      box.innerHTML = '<label class="f"><span>' + TE('who_paid') + '</span><select id="payerId"><option value="' + esc(me.id) + '">' + esc(T('share_me', { n: me.name })) + '</option>' + rows.map(function (e) {
          return '<option value="' + esc(e.id) + '"' + (draft.payerId === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
        }).join('') + '</select></label>' +
        '<div class="lab">' + TE('who_shared') + '</div><div class="hint">' + TE('share_hint') + '</div>' +
        '<input id="shareQ" class="share-q" placeholder="' + TE('share_search') + '" autocomplete="off">' +
        '<div class="hint" id="sharePicked"></div><div id="shareList" class="share-list"></div>';
      function paintList() {
        var q = (($('shareQ') && $('shareQ').value) || '').trim().toLowerCase();
        var payer = draft.payerId && draft.payerId !== me.id ? draft.payerId : '';
        $('shareList').innerHTML = rows.filter(function (e) { return !q || String(e.name).toLowerCase().indexOf(q) >= 0 || String(e.id).toLowerCase().indexOf(q) >= 0; }).slice(0, 60).map(function (e) {
          var on = (draft.sharers || []).indexOf(e.id) >= 0 || e.id === payer;
          return '<label><input type="checkbox" data-share="' + esc(e.id) + '"' + (on ? ' checked' : '') + (e.id === payer ? ' disabled' : '') + '> ' + esc(e.name) + ' <small class="hint">' + esc(e.id) + '</small></label>';
        }).join('');
        var pn = payer ? (rows.filter(function (e) { return e.id === payer; })[0] || {}).name : '';
        $('sharePicked').textContent = T('share_picked', { n: (draft.sharers || []).length + (payer && (draft.sharers || []).indexOf(payer) < 0 ? 1 : 0) }) + (pn ? ' · ' + T('share_payer_in', { n: pn }) : '');
      }
      paintList();
      $('shareQ').oninput = paintList;
      $('payerId').onchange = function () { draft.payerId = this.value; paintList(); };
      $('shareList').onchange = function (ev) {
        var t = ev.target, id = t && t.getAttribute('data-share'); if (!id) return;
        var cur = draft.sharers || [];
        if (t.checked && cur.indexOf(id) < 0) cur.push(id);
        if (!t.checked) cur = cur.filter(function (x) { return x !== id; });
        draft.sharers = cur; paintList();
      };
    }).catch(function () { box.innerHTML = '<div class="hint">' + TE('share_load_fail') + '</div>'; });
  }
  function bindPayMode() {
    var box = $('payModes'); if (!box) return;
    box.onclick = function (e) {
      var b = e.target.closest('[data-pm]'); if (!b) return;
      draft.payMode = b.getAttribute('data-pm');
      Array.prototype.forEach.call(box.children, function (c) { c.classList.toggle('on', c.getAttribute('data-pm') === draft.payMode); });
    };
  }
  function submitExpense() {
    if ($('notes')) draft.notes = $('notes').value;
    if (draft.mode === 'Other' && String(draft.notes || '').replace(/\s+/g, ' ').trim().length < 3) { toast(T('other_desc_req')); if ($('notes')) $('notes').focus(); return; }
    var sharers = (draft.sharedOn && draft.sharers) ? draft.sharers.slice() : [];
    var me0 = (B._shareMe && B._shareMe.id) || '';
    if (draft.sharedOn && draft.payerId && draft.payerId !== me0 && sharers.indexOf(draft.payerId) < 0) sharers.push(draft.payerId); // the payer is always in the share
    var body = { action: 'submitExpense', clientId: draft.clientId || uuid(), expense: {
      type: draft.mode, amount: draft.amount, payMode: draft.payMode || 'Own money', notes: draft.notes, capturedAt: draft.capturedAt || istNow(),
      evLocation: draft.evLocation, evUnits: draft.evUnits, daState: draft.daState,
      sharerIds: sharers, description: draft.mode === 'Other' ? draft.notes : undefined,
      payerId: draft.sharedOn ? (draft.payerId || '') : ''
    } };
    if (draft.fixOf) body.fixOf = draft.fixOf;
    sendOrQueue('submitExpense', body).then(function (res) {
      var r = res.result || res;
      if (r && r.ok && body.fixOf) VenusSync.resolveFix(body.fixOf).catch(function () {});
      if (r && r.ok) { toast(T('saved_amt', { a: inr(r.charge || r.amount) }) + (r.warnings && r.warnings.length ? ' · ' + r.warnings.join(', ') : '')); go('home'); boot(); }
      else if (res.queued) { toast(T('saved_offline')); go('home'); }
      else toast(((r && r.errors) || [T('not_saved')]).join('\n'));
    }).catch(function (e) { toast(e.message); });
  }

  function fieldsHtml(isEnd) {
    return '<label class="f"><span>' + TE('start_place') + '</span><input id="startPlace" value="' + esc(draft.startPlace || (B.pendingTrip && B.pendingTrip.startLocation) || '') + '"' + (isEnd && B.pendingTrip ? ' readonly class="lock"' : '') + '></label>' +
      '<label class="f"><span>' + TE('end_place') + (isEnd && B.pendingTrip ? placeChipHtml('end') : '') + '</span><input id="endPlace" value="' + esc(draft.endPlace || (B.pendingTrip && (B.pendingTrip.plannedDestination || B.pendingTrip.destination)) || '') + '"></label>' +
      '<label class="f"><span>' + TE('customer_site') + '</span><input id="customerName" value="' + esc(draft.customerName || '') + '" autocomplete="off"><div class="suggest hide" id="custSug"></div></label>' +
      '<div class="row"><label class="f"><span>' + TE('place') + '</span><input id="customerPlace" value="' + esc(draft.customerPlace || '') + '"></label>' +
      '<label class="f"><span>' + TE('phone') + '</span><input id="customerPhone" inputmode="tel" value="' + esc(draft.customerPhone || '') + '"></label></div>' +
      '<label class="f"><span>' + TE('email') + '</span><input id="customerEmail" inputmode="email" value="' + esc(draft.customerEmail || '') + '"></label>' +
      (isEnd || (draft.mode !== 'Bike' && draft.mode !== 'Car') ? '<div id="billWrap"' + (draft.companyBooked ? ' hidden' : '') + '><label class="f"><span>' + TE('bill_amount') + '</span><input id="amount" inputmode="decimal" value="' + esc(draft.amount || '') + '"><div class="hint" id="amtHint"></div></label>' +
        '<div class="lab">' + TE('bill_photo') + '</div><div class="photo"><button class="cam" type="button" id="camBill">📷 ' + TE('take_photo') + '</button><input id="fileBill" type="file" accept="image/*" capture="environment" hidden><div id="thumbBill"></div></div>' +
        '<div class="hint">' + TE('live_cam_hint') + '</div></div>' : '') +
      '<div id="payWrap"' + (draft.companyBooked ? ' hidden' : '') + '>' + payModeHtml() + '</div><div class="hint" id="gpsHint"></div>';
  }
  function bindFields(root, isEnd) {
    ['startPlace', 'endPlace', 'customerName', 'customerPlace', 'customerPhone', 'customerEmail', 'amount'].forEach(function (k) {
      var el = $(k); if (!el) return;
      el.addEventListener('input', function () {
        if (k === 'amount' && T19) { var nv = T19.numbersOnly(el.value); if (nv !== el.value) el.value = nv; } // v19: numbers only
        draft[k] = el.value;
        if (k === 'amount' && draft.ticketId) draft.amountEdited = true;
        if (k === 'customerName') suggestCust(el.value);
        if (k === 'amount') warnAmount();
      });
    });
    var cam = $('camBill'); if (cam) cam.onclick = function () { takePhoto('bill'); };
    var fb = $('fileBill'); if (fb) fb.addEventListener('change', function () { if (fb.files[0]) ingestFile(fb.files[0], 'bill', 'file-fallback'); fb.value = ''; });
    bindPayMode();
    warnAmount();
  }
  function warnAmount() {
    var h = $('amtHint'); if (!h) return;
    var n = Number(String(draft.amount || '').replace(/,/g, ''));
    if (draft.mode === 'Taxi' && n > (B.settings.TAXI_WARN_ABOVE || 1000)) h.innerHTML = '<span class="pill warn">' + TE('warn_above', { n: B.settings.TAXI_WARN_ABOVE }) + '</span>';
    else if (draft.mode === 'Auto' && n > (B.settings.AUTO_WARN_ABOVE || 500)) h.innerHTML = '<span class="pill warn">' + TE('warn_above', { n: B.settings.AUTO_WARN_ABOVE }) + '</span>';
    else h.textContent = T(draft.mode === 'Taxi' || draft.mode === 'Auto' ? 'warn_only' : 'as_on_bill');
  }
  function suggestCust(q) {
    var box = $('custSug'); if (!box) return;
    q = (q || '').toLowerCase();
    var hits = (B.customers || []).filter(function (c) { return !q || (c.name || '').toLowerCase().indexOf(q) >= 0 || (c.place || '').toLowerCase().indexOf(q) >= 0; }).slice(0, 6);
    if (!hits.length) { box.classList.add('hide'); return; }
    box.classList.remove('hide');
    box.innerHTML = hits.map(function (c) { return '<div data-id="' + esc(c.id) + '"><b>' + esc(c.name) + '</b> · ' + esc(c.place || '') + '</div>'; }).join('');
    box.onclick = function (e) {
      var d = e.target.closest('[data-id]'); if (!d) return;
      var c = (B.customers || []).filter(function (x) { return x.id === d.getAttribute('data-id'); })[0];
      if (!c) return;
      draft.customerId = c.id; draft.customerName = c.name; draft.customerPlace = c.place; draft.customerPhone = c.phone; draft.customerEmail = c.email;
      ['customerName', 'customerPlace', 'customerPhone', 'customerEmail'].forEach(function (k) { if ($(k)) $(k).value = draft[k] || ''; });
      box.classList.add('hide');
    };
  }

  function paintOdoLive() {
    var h = $('odoLive'); if (!h || !T19) return;
    var p = B.pendingTrip || {};
    var c = T19.closingCheck(p.openingOdo, draft.closingOdo, 1000);
    if (c.reason === 'empty') { h.textContent = ''; return; }
    if (c.reason === 'low') { h.innerHTML = '<span class="pill bad">' + TE('odo_low') + '</span>'; return; }
    h.innerHTML = TE('trip_km_live', { n: c.km }) + (c.reason === 'jump' ? ' <span class="pill warn">' + TE('odo_big_jump', { n: c.km }) + '</span>' : '');
  }
  function paintGpsKm() {
    var box = $('gpsKmVal'); if (!box || !T19) return;
    var p = B.pendingTrip || {};
    var end = draft.endGpsLive || draft.endGps || null;
    var k = T19.gpsKm(p.startGps, end, draft.roadKm);
    if (k.km == null) { box.textContent = '—'; return; }
    box.innerHTML = esc(k.km) + ' km <small>(' + TE(k.source === 'road' ? 'gps_km_road' : 'gps_km_straight') + ')</small>';
    draft.gpsKm = k.km; draft.gpsKmSource = k.source;
    if (navigator.onLine && k.source !== 'road' && !draft._roadAsked && p.startGps && end) {
      draft._roadAsked = true;
      VenusAPI.post({ action: 'gpsRoadKm', startGps: p.startGps, endGps: end }, { silentLoader: true, noPrompt: true }).then(function (r) {
        if (r && r.ok && r.source === 'road') { draft.roadKm = r.km; paintGpsKm(); }
      }).catch(function () {});
    }
  }
  function billAttachHtml() {
    var a = draft.billAttachment;
    return '<div class="lab">' + TE('bill_attach_lab') + '</div><div class="attach-row" id="attachRow">' +
      (a ? '<span class="pill ok">🧾 ' + esc(a.name || 'bill') + '</span> <button type="button" class="btn ghost sm" id="attReplace">' + TE('bill_attach_replace') + '</button> <button type="button" class="btn ghost sm" id="attRemove">' + TE('bill_attach_remove') + '</button>'
         : '<button type="button" class="btn ghost" id="attPick">' + TE('bill_attach_btn') + '</button>') +
      '<input id="attFile" type="file" accept="image/*,application/pdf" hidden></div>';
  }
  function repaintAttach() { var row = $('attachRow'); if (!row) return; var tmp = document.createElement('div'); tmp.innerHTML = billAttachHtml(); row.replaceWith(tmp.querySelector('#attachRow')); bindBillAttach(); }
  function bindBillAttach() {
    var pick = $('attPick') || $('attReplace'), file = $('attFile'), rm = $('attRemove');
    if (pick && file) pick.onclick = function () { file.click(); };
    if (file) file.onchange = function () {
      var f = file.files[0]; file.value = '';
      if (!f) return;
      var chk = T19 ? T19.attachmentCheck(draft.mode, f) : { ok: true };
      if (!chk.ok) { toast(T(chk.reason === 'big' ? 'bill_attach_pdf_big' : 'bill_attach_type')); return; }
      var rd = new FileReader();
      rd.onload = function () {
        var store = function (dataUrl) {
          draft.billAttachment = { name: f.name, mime: chk.pdf ? 'application/pdf' : 'image/jpeg', dataUrl: dataUrl, uploading: true };
          repaintAttach();
          if (!navigator.onLine) return;
          VenusAPI.post({ action: 'uploadAttachment', dataUrl: dataUrl, name: f.name, date: (draft.capturedAt || B.today || '').slice(0, 10), clientId: 'at-' + uuid() }, { silentLoader: true })
            .then(function (r) { if (r && r.ok && draft.billAttachment) { draft.billAttachment.url = r.url; draft.billAttachment.id = r.id; draft.billAttachment.uploading = false; repaintAttach(); } })
            .catch(function () {});
        };
        if (chk.pdf) { store(rd.result); return; }
        var img = new Image();
        img.onload = function () {
          var k = Math.min(1, PHOTO_MAX_PX / Math.max(img.width, img.height)), c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
          store(c.toDataURL('image/jpeg', PHOTO_JPEG_Q));
        };
        img.onerror = function () { toast(T('bill_attach_type')); };
        img.src = rd.result;
      };
      rd.readAsDataURL(f);
    };
    if (rm) rm.onclick = function () { draft.billAttachment = null; repaintAttach(); };
  }

  // ======================= v19: GPS place auto-fill (Start = From, End = To) =======================
  var T19 = window.VenusTrip19 || null;
  /** Silent GPS fix: resolves null instead of rejecting (never blocks Start/End). */
  function silentGps(timeoutMs) {
    return new Promise(function (ok) {
      if (!navigator.geolocation) { ok(null); return; }
      var done = false, timer = setTimeout(function () { if (!done) { done = true; ok(null); } }, (timeoutMs || 12000) + 500);
      navigator.geolocation.getCurrentPosition(function (p) {
        if (done) return; done = true; clearTimeout(timer);
        ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy), time: istNow() });
      }, function () { if (done) return; done = true; clearTimeout(timer); ok(null); }, { enableHighAccuracy: true, timeout: timeoutMs || 12000, maximumAge: 0 });
    });
  }
  function placeChipHtml(which) {
    return '<span class="gps-chip hide" id="chip_' + which + '"></span><button type="button" class="gps-refresh" id="ref_' + which + '" aria-label="' + TE('gps_refresh') + '" title="' + TE('gps_refresh') + '">⟳</button>';
  }
  function setChip(which, source) {
    var c = $('chip_' + which); if (!c) return;
    if (!source) { c.classList.add('hide'); return; }
    c.classList.remove('hide');
    c.textContent = source === 'manual' ? T('gps_manual_chip') : T('gps_auto_chip');
    c.classList.toggle('manual', source === 'manual');
  }
  /** Auto-fill a place input from live GPS. which: 'start' | 'end'. silent = no blocking, no toast on failure. */
  function autofillPlace(which, opts) {
    opts = opts || {};
    var inputId = which === 'start' ? 'startPlace' : 'endPlace';
    var input = $(inputId); if (!input) return Promise.resolve(null);
    var stateKey = which + 'PlaceSource';
    var c = $('chip_' + which);
    if (c && T19 && T19.mayAutofill({ source: draft[stateKey], value: input.value }, opts.refresh)) { c.classList.remove('hide'); c.textContent = T('gps_finding'); }
    return silentGps(opts.timeoutMs || 12000).then(function (g) {
      input = $(inputId); if (!input) return null;
      if (!g) {
        if (c && !input.value) { c.classList.remove('hide'); c.textContent = T('gps_unavailable'); }
        draft[which + 'GpsState'] = 'unavailable';
        return null;
      }
      draft[which + 'GpsLive'] = g;
      if (which === 'start' && !draft.startGps) draft.startGps = g;
      if (which === 'end') draft.endGpsLive = g;
      var apply = function (place, source) {
        input = $(inputId); if (!input) return;
        if (T19 && !T19.mayAutofill({ source: draft[stateKey], value: input.value }, opts.refresh)) { setChip(which, 'manual'); return; }
        input.value = place; draft[inputId] = place; draft[stateKey] = 'auto';
        setChip(which, 'auto');
      };
      var fallback = T19 ? T19.nearText(g) : ('Near ' + g.lat + ', ' + g.lng);
      if (!navigator.onLine) { apply(fallback, 'coords'); return g; }
      return VenusAPI.post({ action: 'resolvePlace', gps: g }, { silentLoader: true, noPrompt: true }).then(function (r) {
        if (r && r.ok && r.place) apply(r.place, r.source); else apply(fallback, 'coords');
        return g;
      }).catch(function () { apply(fallback, 'coords'); return g; });
    });
  }
  function bindPlaceChip(which) {
    var inputId = which === 'start' ? 'startPlace' : 'endPlace';
    var input = $(inputId), ref = $('ref_' + which);
    if (input) input.addEventListener('input', function () { draft[inputId] = input.value; draft[which + 'PlaceSource'] = input.value.trim() ? 'manual' : ''; setChip(which, input.value.trim() ? 'manual' : ''); });
    if (ref) ref.onclick = function () { autofillPlace(which, { refresh: true }); };
  }
  function ownVehicleDraft() { var m = draft.vehicle || draft.mode; return m === 'Bike' || m === 'Car'; }

  // ======================= v19 batch 2: sync "Needs your fix" card, company picker, tickets, bus, petrol =======================
  /** Home: permanent sync errors as "Needs your fix" (opens the entry's form); PIN-gated waiting items ask for the PIN. */
  function paintFixCards() {
    var host = $('fixHost'); if (!host || !window.VenusSync || !VenusSync.counts) return;
    VenusSync.counts().then(function (c) {
      host = $('fixHost'); if (!host) return;
      var fix = c.rows.filter(function (r) { return r.status === 'fix'; });
      var pin = VenusSync.needPin && c.waiting ? '<div class="banner warn" id="pinSync">🔒 ' + TE('pin_to_sync', { n: c.waiting }) + ' <button type="button" class="btn navy sm" id="pinSyncBtn">' + TE('pin_to_sync_btn') + '</button></div>' : '';
      host.innerHTML = pin + (fix.length ? '<div class="card fix-card" id="fixCard"><h2>⚠️ ' + TE('fix_title') + ' (' + fix.length + ')</h2><div class="hint">' + TE('fix_hint') + '</div><div class="list">' +
        fix.map(function (r) {
          var b = r.body || {}, x = b.expense || b.trip || {};
          var what = (x.type || x.mode || x.vehicle) ? modeL(x.type || x.mode || x.vehicle) : I.label('act_', r.action);
          var amt = x.amount ? ' · ' + inr(x.amount) : '';
          var canFix = /^(submitTrip|submitExpense|startTrip)$/.test(r.action);
          return '<div class="item" style="display:block"><b>' + esc(what) + esc(amt) + '</b><small>' + esc(hhmm(x.capturedAt || '') || '') + (r.lastError ? ' · ' + esc(r.lastError) : '') + '</small>' +
            '<div style="display:flex;gap:6px;margin-top:6px">' + (canFix ? '<button type="button" class="btn lime sm" data-fix="' + esc(r.clientId) + '">' + TE('fix_open') + '</button>' : '') +
            '<button type="button" class="btn ghost sm" data-fixdel="' + esc(r.clientId) + '">' + TE('fix_discard') + '</button></div></div>';
        }).join('') + '</div></div>' : '');
      var pb = $('pinSyncBtn');
      if (pb) pb.onclick = function () { VenusAPI.pinFlow(VenusSync.needPin).then(function () { VenusSync.needPin = false; return VenusSync.run({ force: true }); }).then(paintFixCards).catch(function () {}); };
      host.onclick = function (ev) {
        var f = ev.target.closest('[data-fix]'), d = ev.target.closest('[data-fixdel]');
        if (f) { var item = fix.filter(function (r) { return r.clientId === f.getAttribute('data-fix'); })[0]; if (item) openFix(item); }
        if (d && confirm(T('fix_discard_confirm'))) VenusSync.resolveFix(d.getAttribute('data-fixdel')).then(paintFixCards);
      };
    }).catch(function () {});
  }
  /** Open the failed entry in its own form (same client id: a re-save replaces the queue item, success removes it). */
  function openFix(item) {
    var b = item.body || {};
    if (item.action === 'submitExpense') {
      var x = b.expense || {}, typ = /^extra$/i.test(x.type) || x.type === 'Food' ? 'Other' : x.type;
      B._fixDraft = { clientId: b.clientId, fixOf: item.clientId, capturedAt: x.capturedAt || istNow(), mode: typ, amount: x.amount || '', payMode: x.payMode, notes: x.description || x.notes || '',
        evLocation: x.evLocation, evUnits: x.evUnits, daState: x.daState, litres: x.litres, billPhoto: x.billPhoto || null };
    } else if (item.action === 'submitTrip') {
      var t = b.trip || {};
      B._fixDraft = { clientId: b.clientId || t.clientId, fixOf: item.clientId, capturedAt: t.capturedAt || istNow(), mode: t.mode, startPlace: t.startPlace || '', endPlace: t.endPlace || '',
        customerName: (t.customer && t.customer.name) || '', customerPlace: (t.customer && t.customer.place) || '', customerPhone: '', customerEmail: '', amount: t.amount || '',
        billPhoto: t.billPhoto || null, companyId: t.companyId || '', companyName: t.companyName || '', oneStartGps: t.startGps || null };
    } else if (item.action === 'startTrip') {
      var s0 = b.trip || {};
      B._fixDraft = { clientId: uuid(), startClientId: item.clientId, fixOf: item.clientId, capturedAt: istNow(), mode: s0.vehicle, startPlace: s0.startPlace || '', companyId: s0.companyId || '', companyName: s0.companyName || '' };
    }
    go('trip');
  }

  // ---- company (Master Customers) picker: built-ins always on top, type-ahead over name + place, cached in IndexedDB (works offline)
  var COMP = null;
  var BUILTIN_COMPANIES = [{ id: 'INT-OFFICE', label: 'Office / Internal', name: 'Office / Internal', builtin: true },
    { id: 'INT-TRAVEL', label: 'Travel only (no customer visit)', name: 'Travel only (no customer visit)', builtin: true },
    { id: 'INT-TRAINING', label: 'Training', name: 'Training', builtin: true }];
  function travelMode(m) { return /^(Bike|Car|Auto|Taxi|Bus|Train|Flight)$/.test(String(m || '')); }
  function ticketMode(m) { return /^(Bus|Train|Flight)$/.test(String(m || '')); }
  function compIndex(list) {
    var seen = {}, out = [];
    BUILTIN_COMPANIES.concat(list || []).forEach(function (c) {
      if (!c || !c.id || seen[c.id]) return; seen[c.id] = 1;
      var builtin = c.builtin || /^INT-/.test(c.id);
      out.push({ id: c.id, label: c.label || c.name, name: c.name || c.label, place: c.place || '', builtin: builtin, hay: (String(c.name || c.label || '') + ' ' + String(c.place || '')).toLowerCase() });
    });
    return out;
  }
  function loadCompanies(force) {
    if (COMP && !force && Date.now() - COMP.at < 6 * 3600000) return Promise.resolve(COMP);
    var fromCache = VenusDB.get('companies').catch(function () { return null; });
    return fromCache.then(function (c) {
      if (c && c.list) COMP = { at: c.at || 0, list: compIndex(c.list), required: c.required !== false, cached: true };
      var fresh = COMP && Date.now() - COMP.at < 6 * 3600000 && !force;
      if (fresh) return COMP;
      var net = VenusAPI.post({ action: 'masterCompanies' }, { silentLoader: true, noPrompt: true }).then(function (r) {
        if (r && r.ok && r.companies) {
          VenusDB.set('companies', { at: Date.now(), list: r.companies, required: !!r.required }).catch(function () {});
          COMP = { at: Date.now(), list: compIndex(r.companies), required: !!r.required, cached: false };
        }
        return COMP || { at: 0, list: compIndex([]), required: true, offline: true };
      }).catch(function () { return COMP || { at: 0, list: compIndex([]), required: true, offline: true }; });
      return COMP ? (net.catch(function () {}), COMP) : net; // cached copy at once; the network refresh runs in the background
    });
  }
  function companySearchLocal(list, q, limit) {
    var words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    var rows = list.filter(function (c) { return !c.builtin; });
    var hits = words.length ? rows.filter(function (c) { return words.every(function (w) { return c.hay.indexOf(w) >= 0; }); }) : rows;
    if (words.length) hits.sort(function (a, b) { var pa = a.hay.indexOf(words[0]) === 0 ? 0 : 1, pb = b.hay.indexOf(words[0]) === 0 ? 0 : 1; return pa - pb || String(a.name).localeCompare(String(b.name)); });
    return { total: hits.length, rows: hits.slice(0, limit || 40) };
  }
  function companyMissing() {
    if (!travelMode(draft.mode || draft.vehicle) || draft.companyId) return false;
    return !COMP || COMP.required !== false;
  }
  function paintCompanyHost() {
    var host = $('companyHost'); if (!host) return;
    if (!travelMode(draft.mode || draft.vehicle)) { host.innerHTML = ''; return; }
    host.innerHTML = '<div class="lab">🏢 ' + TE('company') + '</div><button type="button" class="company-field' + (draft.companyId ? ' set' : '') + '" id="companyBtn">' +
      (draft.companyId ? '<b>' + esc(draft.companyName || draft.companyId) + '</b>' + (draft.companyPlace ? '<small>' + esc(draft.companyPlace) + '</small>' : '') : '<span>' + TE('company_pick') + '</span>') + '<i>›</i></button>';
    $('companyBtn').onclick = openCompanyPicker;
    loadCompanies();
  }
  function openCompanyPicker() {
    var old = $('cpick'); if (old) old.remove();
    var d = document.createElement('div'); d.id = 'cpick'; d.className = 'cpick'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
    d.innerHTML = '<div class="cpick-head"><button type="button" class="rs-close" id="cpClose" aria-label="' + TE('back') + '">←</button><input id="cpQ" type="search" autocomplete="off" placeholder="' + TE('company_search') + '"></div>' +
      '<div class="cpick-body" id="cpBody"><div class="hint">' + TE('loading') + '</div></div>';
    document.body.appendChild(d);
    var close = function () { d.remove(); };
    $('cpClose').onclick = close;
    var q = $('cpQ');
    setTimeout(function () { try { q.focus(); } catch (e) {} }, 50);
    var paint = function () {
      var c = COMP || { list: compIndex([]) };
      var res = companySearchLocal(c.list, q.value, 40);
      var row = function (x) { return '<button type="button" class="cp-row' + (x.id === draft.companyId ? ' on' : '') + '" data-cid="' + esc(x.id) + '"><b>' + esc(x.label || x.name) + '</b>' + (x.place ? '<small>' + esc(x.place) + '</small>' : '') + '</button>'; };
      $('cpBody').innerHTML = (c.offline || c.cached && !navigator.onLine ? '<div class="hint">📴 ' + TE('company_offline') + '</div>' : '') +
        '<div class="cp-sec">' + TE('company_general') + '</div>' + c.list.filter(function (x) { return x.builtin; }).map(row).join('') +
        '<div class="cp-sec">' + TE('company_list', { n: c.list.filter(function (x) { return !x.builtin; }).length }) + '</div>' +
        (res.rows.length ? res.rows.map(row).join('') : '<div class="hint">' + TE('company_none') + '</div>') +
        (res.total > res.rows.length ? '<div class="hint">' + TE('company_more', { n: res.total }) + '</div>' : '');
    };
    var tmr = null;
    q.oninput = function () { clearTimeout(tmr); tmr = setTimeout(paint, 60); };
    $('cpBody').onclick = function (ev) {
      var b = ev.target.closest('[data-cid]'); if (!b) return;
      var x = (COMP ? COMP.list : compIndex([])).filter(function (c) { return c.id === b.getAttribute('data-cid'); })[0]; if (!x) return;
      draft.companyId = x.id; draft.companyName = x.name; draft.companyPlace = x.place || '';
      close(); paintCompanyHost(); haptic(10);
    };
    loadCompanies().then(paint, paint);
  }

  // ---- company-booked tickets (engineer cards), company-booked bus, one-step GPS km
  function busToggleHtml() {
    return '<label class="f ongoing-row"><input type="checkbox" id="cbBus"' + (draft.companyBooked ? ' checked' : '') + '><span>🏢 ' + TE('company_booked_bus') + '</span></label>' +
      '<div class="hint" id="cbBusHint"' + (draft.companyBooked ? '' : ' hidden') + '>' + TE('company_booked_hint') + '</div>';
  }
  function applyCompanyBooked() {
    var on = !!draft.companyBooked;
    if ($('billWrap')) $('billWrap').hidden = on;
    if ($('payWrap')) $('payWrap').hidden = on;
    if ($('cbBusHint')) $('cbBusHint').hidden = !on;
    if ($('cbBus')) $('cbBus').checked = on;
  }
  function bindBusToggle() {
    var c = $('cbBus'); if (!c) return;
    c.onchange = function () { draft.companyBooked = c.checked; if (!c.checked && !draft.ticketClaim) draft.ticketId = ''; applyCompanyBooked(); paintTicketLink(); };
    applyCompanyBooked();
  }
  function paintTicketLink() {
    var h = $('ticketLinked'); if (!h) return;
    h.innerHTML = draft.ticketId ? '<div class="banner info">🎫 ' + TE('ticket_linked', { id: draft.ticketId }) + ' <button type="button" class="btn ghost sm" id="tkUnlink">' + TE('ticket_unlink') + '</button></div>' : '';
    var u = $('tkUnlink'); if (u) u.onclick = function () { draft.ticketId = ''; draft.ticketClaim = false; draft.companyBooked = false; applyCompanyBooked(); paintTicketLink(); };
  }
  function loadTicketCards(mode) {
    var host = $('ticketHost'); if (!host || !navigator.onLine) return;
    VenusAPI.post({ action: 'myTickets', date: (draft.capturedAt || B.today || '').slice(0, 10), mode: mode }, { silentLoader: true, noPrompt: true }).then(function (r) {
      host = $('ticketHost'); if (!host || !r || !r.ok || !(r.tickets || []).length) return;
      host.innerHTML = '<div class="lab">🎫 ' + TE('tickets_for_you') + '</div>' + r.tickets.map(function (k) {
        return '<div class="item ticket-card" style="display:block"><b>' + esc(modeL(k.mode)) + ' · ' + esc(k.from || '—') + ' → ' + esc(k.to || '—') + '</b><small>' + esc(k.date) + (k.pnr ? ' · PNR ' + esc(k.pnr) : '') + ' · ' + esc(k.bookedByLabel || '') + '</small>' +
          '<div class="hint">' + TE('ticket_share', { a: k.share }) + '</div><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
          '<button type="button" class="btn lime sm" data-tku="' + esc(k.id) + '">' + TE('ticket_use') + '</button>' +
          (k.canClaimFull ? '<button type="button" class="btn navy sm" data-tkc="' + esc(k.id) + '">' + TE('ticket_claim_full', { a: k.total }) + '</button>' : '') + '</div></div>';
      }).join('') + '<div id="ticketLinked"></div>';
      paintTicketLink();
      host.onclick = function (ev) {
        var u = ev.target.closest('[data-tku]'), c = ev.target.closest('[data-tkc]'); if (!u && !c) return;
        var id = (u || c).getAttribute(u ? 'data-tku' : 'data-tkc');
        var k = r.tickets.filter(function (x) { return x.id === id; })[0]; if (!k) return;
        draft.ticketId = k.id;
        ['startPlace', 'endPlace'].forEach(function (f, i) { var el = $(f), v = i ? k.to : k.from; if (el && v && (!el.value || draft[f + 'Source'] !== 'manual')) { el.value = v; draft[f] = v; } });
        if (u) { draft.companyBooked = true; draft.ticketClaim = false; draft.amount = ''; }
        else { draft.companyBooked = false; draft.ticketClaim = true; draft.amount = String(k.total); if ($('amount')) $('amount').value = draft.amount; draft.amountEdited = false; }
        applyCompanyBooked(); paintTicketLink(); haptic(10);
      };
    }).catch(function () {});
  }
  /** One-step travel form (no Trip Start): start GPS captured when the form opens; GPS km shown; tickets / company-booked bus. */
  function oneStepExtras(area) {
    var m = draft.mode;
    var top = '<div class="gpskm" id="gpsKmOne"><small>' + TE('gps_km_label') + '</small><b id="gpsKmOneVal">—</b> <button type="button" class="gps-refresh" id="gpsKmRef" aria-label="' + TE('gps_refresh') + '">⟳</button><div class="hint">' + TE('gps_km_oneshot') + '</div></div>' +
      (ticketMode(m) ? '<div id="ticketHost"></div>' : '') + (m === 'Bus' ? busToggleHtml() : '');
    area.insertAdjacentHTML('afterbegin', top);
    if (/^(Auto|Taxi)$/.test(m) && $('submitTrip')) { $('submitTrip').insertAdjacentHTML('beforebegin', billAttachHtml()); bindBillAttach(); }
    if (m === 'Bus') bindBusToggle();
    if (ticketMode(m)) loadTicketCards(m);
    var paint = function (now) {
      var el = $('gpsKmOneVal'); if (!el || !T19) return false;
      var k = T19.gpsKm(draft.oneStartGps, now, null);
      el.innerHTML = k.km == null ? '—' : esc(k.km) + ' km <small>(' + TE('gps_km_straight') + ')</small>';
      return true;
    };
    var startedFor = draft.clientId;
    (draft.oneStartGps ? Promise.resolve(draft.oneStartGps) : silentGps(8000)).then(function (g) {
      if (draft.clientId !== startedFor) return;
      if (g && !draft.oneStartGps) draft.oneStartGps = g;
      paint(g);
      var ref = $('gpsKmRef');
      if (ref) ref.onclick = function () { silentGps(8000).then(function (n) { if (!draft.oneStartGps && n) { draft.oneStartGps = n; } else if (n) { draft.endGpsLive = n; } paint(n); }); };
      var iv = setInterval(function () {
        if (!$('gpsKmOneVal') || draft.clientId !== startedFor) { clearInterval(iv); return; }
        silentGps(8000).then(function (n) { if (n) { draft.endGpsLive = n; paint(n); } });
      }, 30000);
    });
  }
  /** Petrol: no customer fields; place filled silently from GPS as "Fuel station"; litres OR amount; bill photo kept. */
  function petrolForm(area) {
    draft.fuelPlace = draft.fuelPlace || T('fuel_station');
    area.innerHTML = '<div class="hint" id="fuelPlaceHint">📍 ' + esc(draft.fuelPlace) + '</div>' +
      '<div class="row"><label class="f"><span>' + TE('amount_numbers') + '</span><input id="amount" inputmode="decimal" value="' + esc(draft.amount || '') + '"></label>' +
      '<label class="f"><span>' + TE('litres') + '</span><input id="litres" inputmode="decimal" value="' + esc(draft.litres || '') + '"></label></div>' +
      '<div class="hint">' + TE('petrol_hint') + '</div>' +
      '<div class="lab">' + TE('bill_photo') + '</div><div class="photo"><button class="cam" type="button" id="camBill">📷 ' + TE('take_photo') + '</button><input id="fileBill" type="file" accept="image/*" capture="environment" hidden><div id="thumbBill"></div></div>' +
      payModeHtml() + '<button class="btn lime" id="submitTrip">' + TE('save_expense') + '</button>';
    ['amount', 'litres'].forEach(function (k) { var el = $(k); el.oninput = function () { var v = T19 ? T19.numbersOnly(el.value) : el.value; if (v !== el.value) el.value = v; draft[k] = v; }; });
    $('camBill').onclick = function () { takePhoto('bill'); };
    $('fileBill').addEventListener('change', function () { if (this.files[0]) ingestFile(this.files[0], 'bill', 'file-fallback'); this.value = ''; });
    bindPayMode(); renderThumbs();
    var forId = draft.clientId;
    silentGps(10000).then(function (g) {
      if (!g || draft.clientId !== forId) return;
      draft.fuelGps = g;
      if (!navigator.onLine) return;
      return VenusAPI.post({ action: 'resolvePlace', gps: g }, { silentLoader: true, noPrompt: true }).then(function (r) {
        if (r && r.ok && r.place && draft.clientId === forId) { draft.fuelPlace = T('fuel_station') + ' · ' + r.place; var h = $('fuelPlaceHint'); if (h) h.textContent = '📍 ' + draft.fuelPlace; }
      });
    }).catch(function () {});
    $('submitTrip').onclick = function () {
      var a = String(draft.amount || '').trim(), l = String(draft.litres || '').trim();
      if (!a && !l) { toast(T('petrol_need')); return; }
      var body = { action: 'submitExpense', clientId: draft.clientId || uuid(), expense: { type: 'Petrol', amount: a, litres: l, payMode: draft.payMode || 'Own money',
        to: draft.fuelPlace || 'Fuel station', place: draft.fuelPlace || 'Fuel station', gps: draft.fuelGps || null, capturedAt: draft.capturedAt || istNow(), billPhoto: photoRef(draft.billPhoto) } };
      if (draft.fixOf) body.fixOf = draft.fixOf;
      sendOrQueue('submitExpense', body).then(function (res) {
        var r = res.result || res;
        if (r && r.ok) { if (body.fixOf) VenusSync.resolveFix(body.fixOf).catch(function () {}); toast(!a ? T('petrol_amount_missing') : T('saved_amt', { a: inr(r.charge || r.amount) })); go('home'); boot(); }
        else if (res.queued) { toast(T('saved_offline')); go('home'); }
        else toast(((r && r.errors) || [T('not_saved')]).join('\n'));
      }).catch(function (e) { toast(e.message); });
    };
  }

  function viewStart() {
    draft.vehicle = draft.vehicle || draft.mode || 'Bike';
    draft.capturedAt = draft.capturedAt || istNow();
    var own = ownVehicleDraft();
    app.innerHTML = '<div class="card"><h2>' + TE('step1_title', { m: modeL(draft.vehicle) }) + '</h2>' +
      '<div class="hint">' + TE('locked_time', { t: draft.capturedAt }) + '</div>' +
      '<div id="companyHost"></div>' +
      (own ? '<label class="f"><span>' + TE('opening_odo') + '</span><input id="openingOdo" inputmode="decimal" value="' + esc(draft.openingOdo || '') + '"></label>' +
      '<div class="lab">' + TE('opening_photo_lab') + '</div><div class="photo"><button class="cam" type="button" id="camOpen">📷 ' + TE('opening_photo_btn') + '</button><input id="fileOpen" type="file" accept="image/*" capture="environment" hidden><div id="thumbOpen"></div></div>' : '') +
      '<label class="f"><span>' + TE('start_place') + placeChipHtml('start') + '</span><input id="startPlace" value="' + esc(draft.startPlace || '') + '"></label>' +
      (own ? '<div class="hint">' + TE('gps_required') + '</div>' : '') +
      '<label class="f ongoing-row"><input type="checkbox" id="ongoingNew"' + (draft.ongoing ? ' checked' : '') + '><span>🌙 ' + TE('ongoing_label') + '</span></label><div class="hint">' + TE('ongoing_hint') + '</div>' +
      '<button class="btn navy" id="saveStart" style="margin-top:14px">' + TE('trip_start_btn') + '</button>' +
      '<button class="btn ghost" id="back" style="margin-top:8px">' + TE('back') + '</button></div>';
    if (own) {
      $('camOpen').onclick = function () { takePhoto('open'); };
      $('fileOpen').addEventListener('change', function () { if (this.files[0]) ingestFile(this.files[0], 'open', 'file-fallback'); this.value = ''; });
      $('openingOdo').oninput = function () { draft.openingOdo = T19 ? T19.numbersOnly(this.value) : this.value; if (this.value !== draft.openingOdo) this.value = draft.openingOdo; };
    }
    $('ongoingNew').onchange = function () { draft.ongoing = this.checked; };
    $('back').onclick = function () { go('trip'); };
    $('saveStart').onclick = saveStart;
    paintCompanyHost();
    bindPlaceChip('start');
    setChip('start', draft.startPlaceSource);
    if (!draft.startPlace) autofillPlace('start');
    renderThumbs();
  }

  // ======================= v19: running-trip bottom sheet (after Trip Start) =======================
  function closeRunningSheet() { var s = $('runSheet'); if (s) s.remove(); }
  function showRunningSheet() {
    closeRunningSheet();
    var p = B.pendingTrip; if (!p) return;
    var wrap = document.createElement('div'); wrap.id = 'runSheet'; wrap.className = 'runsheet';
    var planned = p.plannedDestination || '';
    wrap.innerHTML = '<div class="panel" role="dialog" aria-modal="true" aria-label="' + TE('running_title') + '">' +
      '<div class="rs-head"><h2>🟢 ' + TE('running_title') + '</h2><button type="button" class="rs-close" id="rsClose" aria-label="' + TE('close_min') + '">✕</button></div>' +
      '<div class="hint">' + TE('running_started', { t: hhmm(p.startedAt), m: modeL(p.vehicle) }) + (p.local ? ' · ⏳' : '') + '</div>' +
      '<div class="list"><div class="item"><div><small>' + TE('running_start_place') + '</small><b>' + esc(p.startLocation || '—') + '</b></div>' +
      ((p.vehicle === 'Bike' || p.vehicle === 'Car') && p.openingOdo !== '' && p.openingOdo != null ? '<div style="text-align:right"><small>Odo</small><b>' + esc(p.openingOdo) + ' km</b></div>' : '') + '</div></div>' +
      '<label class="f"><span>' + TE('planned_dest') + '</span><input id="rsDest" value="' + esc(planned) + '"></label>' +
      '<button class="btn ghost" id="rsSaveDest">' + TE('planned_dest_save') + '</button>' +
      '<button class="btn lime" id="rsEnd" style="margin-top:10px">' + TE('end_trip_btn') + '</button>' +
      '<button class="btn ghost" id="rsMin" style="margin-top:8px">' + TE('close_min') + '</button></div>';
    document.body.appendChild(wrap);
    $('rsClose').onclick = closeRunningSheet;
    $('rsMin').onclick = closeRunningSheet;
    $('rsEnd').onclick = function () { closeRunningSheet(); go('end'); };
    $('rsSaveDest').onclick = function () {
      var v = ($('rsDest').value || '').trim();
      p.plannedDestination = v;
      // v19: planned destination is kept on the phone and sent with the End (submitTrip); no re-save of the Start.
      VenusDB.set('plannedDest', { key: p.clientId || p.startedAt || '', value: v }).catch(function () {});
      if (p.local) VenusDB.set('localTrip', p).catch(function () {});
      toast(T('planned_saved'));
    };
  }

  function viewEnd() {
    var p = B.pendingTrip;
    if (!p) { app.innerHTML = '<div class="card"><div class="banner warn">' + TE('no_saved_trip') + '</div><button class="btn ghost" id="back">' + TE('back') + '</button></div>'; $('back').onclick = function () { go('home'); }; return; }
    if (draft.startClientId) draft = {}; // v13: never reuse the Start draft (its id and time) for End
    draft.mode = p.vehicle; draft.clientId = draft.clientId || ('en-' + uuid()); draft.capturedAt = draft.capturedAt || istNow();
    draft.startPlace = p.startLocation || draft.startPlace;
    var own = p.vehicle === 'Bike' || p.vehicle === 'Car';
    var autoTaxi = /^(Auto|Taxi)$/.test(p.vehicle);
    if (!draft.endPlace || draft.endPlaceSource !== 'manual') draft.endPlace = '';
    app.innerHTML = '<div class="banner trip"><b>' + TE('trip_started_at', { t: hhmm(p.startedAt) }) + '</b><small style="color:#cbd5e1">' + esc(modeL(p.vehicle)) + (own ? ' · ' + TE('opening_km', { n: p.openingOdo }) : '') + (p.startLocation ? ' · ' + esc(p.startLocation) : '') + '</small>' + tripOngoingHtml(p) + '</div>' +
      '<div class="card"><h2>' + TE('step2_title') + '</h2>' +
      (p.companyName ? '<div class="hint company-line">🏢 ' + TE('company') + ': <b>' + esc(p.companyName) + '</b></div>' : '') +
      (ticketMode(p.vehicle) ? '<div id="ticketHost"></div>' : '') +
      (p.vehicle === 'Bus' ? busToggleHtml() : '') +
      (own ? '<label class="f"><span>' + TE('closing_odo') + '</span><input id="closingOdo" inputmode="decimal" value="' + esc(draft.closingOdo || '') + '"><div class="hint" id="odoLive"></div></label>' +
      '<div class="lab">' + TE('closing_photo_lab') + '</div><div class="photo"><button class="cam" type="button" id="camClose">📷 ' + TE('closing_photo_btn') + '</button><input id="fileClose" type="file" accept="image/*" capture="environment" hidden><div id="thumbClose"></div></div>' : '') +
      (!own ? '<div class="gpskm" id="gpsKmBox"><small>' + TE('gps_km_label') + '</small><b id="gpsKmVal">—</b></div>' : '') +
      fieldsHtml(true) +
      (autoTaxi ? billAttachHtml() : '') +
      '<button class="btn lime" id="submitTrip">' + (p.vehicle === 'Bus' ? '🚌 ' + TE('bus_end_btn') : TE('submit_trip')) + '</button>' +
      '<button class="btn danger" id="cancelTrip" style="margin-top:8px">' + TE('cancel_trip') + '</button></div>';
    bindFields(app, true);
    bindPlaceChip('end');
    setChip('end', draft.endPlaceSource);
    if (own) {
      $('closingOdo').oninput = function () { this.value = T19 ? T19.numbersOnly(this.value) : this.value; draft.closingOdo = this.value; paintOdoLive(); };
      $('camClose').onclick = function () { takePhoto('close'); };
      $('fileClose').addEventListener('change', function () { if (this.files[0]) ingestFile(this.files[0], 'close', 'file-fallback'); this.value = ''; });
      paintOdoLive();
    }
    if (autoTaxi) bindBillAttach();
    if (p.vehicle === 'Bus') bindBusToggle();
    if (ticketMode(p.vehicle)) loadTicketCards(p.vehicle);
    $('submitTrip').onclick = submitPublic;
    // v19: End captures live GPS as the end place (typed planned destination never overrides GPS; used only if GPS fails)
    var plannedEnd = p.plannedDestination || '';
    if (!draft.endPlace) {
      autofillPlace('end').then(function (g) {
        var el = $('endPlace');
        if (!g && el && !el.value && plannedEnd) { el.value = plannedEnd; draft.endPlace = plannedEnd; draft.endPlaceSource = 'planned'; }
        if (!own) paintGpsKm();
      });
    } else if (!own) paintGpsKm();
    $('cancelTrip').onclick = function () {
      if (!confirm(T('cancel_trip_q'))) return;
      var lp = B.pendingTrip;
      var done = function () { B.pendingTrip = null; draft = {}; VenusDB.set('localTrip', null); toast(T('trip_cancelled')); go('home'); if (navigator.onLine) boot(); };
      if (lp && lp.local) {
        // started offline: if its startTrip has not synced yet, just drop it from the queue
        VenusDB.allQueue().then(function (rows) {
          var q = rows.filter(function (r) { return r.clientId === lp.clientId; })[0];
          if (q) return VenusDB.removeQueue(q.clientId).then(function () { VenusSync.badge(); done(); });
          return sendOrQueue('cancelTrip', { action: 'cancelTrip', clientId: 'cx-' + uuid() }).then(done);
        });
      } else sendOrQueue('cancelTrip', { action: 'cancelTrip', clientId: 'cx-' + uuid() }).then(done);
    };
    renderThumbs();
  }

  // v19: the Queue screen and manual "Sync now" are gone (auto-sync + status chip + "Needs your fix" card on Home). #queue opens Home.

  function viewDay() {
    var rec = B.recent || [];
    app.innerHTML = '<div class="card"><h2>' + TE('day_title') + '</h2>' +
      '<div class="hint">' + TE('day_closes') + '</div>' +
      '<div class="list">' + (rec.length ? rec.map(function (d) {
        return '<div class="item"><div><b>' + esc(d.date) + '</b><small>' + TE('trips_km', { n: d.trips, k: d.km }) + '</small></div>' +
          '<div style="text-align:right"><b>' + inr(d.total) + '</b><br><span class="pill ' + (d.status === 'APPROVED' ? 'ok' : 'warn') + '">' + esc(stL(d.status)) + '</span><br><button type="button" class="btn ghost brk-btn" data-brk="' + esc(d.date) + '">🧾 ' + TE('brk_open') + '</button></div></div>' +
          routeCardsHtml(d.routes, I.get(), d.routeKm, true);
      }).join('') : '<div class="hint">' + TE('no_days') + '</div>') + '</div></div>' + decisionsHtml();
    Array.prototype.forEach.call(app.querySelectorAll('[data-brk]'), function (b) { b.onclick = function () { pressed(b); go('brk/' + b.getAttribute('data-brk')); }; });
    bindRouteCopy(app, I.get());
    bindDecisions();
  }


  // ======================= v17: overnight / ongoing trips =======================
  /** The 'overnight / ongoing' mark on the open trip: a switch the engineer sets (here, or on the Start screen). */
  function tripOngoingHtml(p) {
    if (!p) return '';
    return (p.carriedFrom ? '<div class="hint" style="color:#cbd5e1;margin-top:6px">🌙 ' + TE('carried_banner', { d: String(p.carriedFrom).split('|')[1] || '' }) + '</div>' : '') +
      '<label class="ongoing-row" style="margin-top:8px"><input type="checkbox" id="ongoingTrip"' + (p.ongoing ? ' checked' : '') + '><span>🌙 ' + TE('ongoing_label') + '</span></label>' +
      '<div class="hint" style="color:#cbd5e1">' + TE('ongoing_hint') + '</div>';
  }
  function bindTripOngoing() {
    var cb = $('ongoingTrip'); if (!cb) return;
    cb.onchange = function () {
      var on = cb.checked;
      VenusAPI.post({ action: 'setTripOngoing', on: on }).then(function (r) {
        if (r && r.ok) { if (r.trip) B.pendingTrip = r.trip; toast(T(on ? 'ongoing_on' : 'ongoing_off')); }
        else { cb.checked = !on; toast(((r && r.errors) || [T('not_saved')]).join(' ')); }
      }).catch(function (e) { cb.checked = !on; toast(e.message); });
    };
  }
  /** Client-side midnight check (the server trigger runs at 00:00 IST; this covers a phone that was open or off): roll over, else send the last-known location. */
  function tripKeepAlive() {
    if (!B || B._offline || !B.pendingTrip || !navigator.onLine) return;
    var p = B.pendingTrip, d = String(p.date || p.startedAt || '').slice(0, 10);
    if (d && d < istNow().slice(0, 10)) {
      VenusAPI.post({ action: 'tripRollover' }).then(function (r) { if (r && r.ok && (r.closed || []).length) boot(); }).catch(function () {});
      return;
    }
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(function (pos) {
      VenusAPI.post({ action: 'tripPing', gps: { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy), time: istNow() } }).catch(function () {});
    }, function () {}, { enableHighAccuracy: false, timeout: 15000, maximumAge: 120000 });
  }

  // ======================= v17: My Reports (own entries only; charts are plain SVG, no CDN) =======================
  var REP_COLORS = ['#2563eb', '#16a34a', '#f59e0b', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569'];
  var RP = { period: 'month', anchor: '' };
  function repShare(v, total) { return total > 0 ? Math.round(v / total * 1000) / 10 : 0; }
  /** Donut: items [{key,label,spend}] -> inline SVG + legend. */
  function donutSvg(items, code) {
    var total = items.reduce(function (s, x) { return s + x.spend; }, 0);
    if (!(total > 0)) return '';
    var R = 40, C = 2 * Math.PI * R, off = 0, segs = '', legend = '';
    items.forEach(function (x, i) {
      var len = x.spend / total * C, col = REP_COLORS[i % REP_COLORS.length];
      segs += '<circle class="rep-seg" r="' + R + '" cx="60" cy="60" fill="none" stroke="' + col + '" stroke-width="22" stroke-dasharray="' + len.toFixed(2) + ' ' + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" transform="rotate(-90 60 60)"><title>' + esc(x.label) + ' ' + inr(x.spend) + '</title></circle>';
      off += len;
      legend += '<div class="rep-leg"><i style="background:' + col + '"></i><span>' + esc(x.label) + '</span><b>' + inr(x.spend) + '</b><small>' + repShare(x.spend, total) + '%</small></div>';
    });
    return '<div class="rep-donut"><svg viewBox="0 0 120 120" role="img" aria-label="' + esc(I.t('rep_by_type', null, code)) + '"><g>' + segs + '</g><text x="60" y="64" text-anchor="middle" class="rep-center">' + inr(total) + '</text></svg><div class="rep-legend">' + legend + '</div></div>';
  }
  /** Bars: [{key,spend,claim}] per day (week/month) or month (year). */
  function barsSvg(bars, period, code) {
    if (!bars.length) return '';
    var max = bars.reduce(function (m, b) { return Math.max(m, b.spend); }, 0) || 1, W = 320, H = 110, pad = 18, n = bars.length, gap = 3, bw = Math.max(4, Math.min(34, (W - 8) / n - gap)), out = '';
    bars.forEach(function (b, i) {
      var h = Math.max(2, Math.round((b.spend / max) * (H - pad - 14))), x = 4 + i * (bw + gap), y = H - pad - h, lab = String(b.key).slice(-2);
      out += '<rect class="rep-bar" x="' + x + '" y="' + y + '" width="' + bw + '" height="' + h + '" rx="2" fill="#2563eb"><title>' + esc(b.key) + ' ' + inr(b.spend) + '</title></rect>' +
        (n <= 16 || i % 5 === 0 ? '<text x="' + (x + bw / 2) + '" y="' + (H - 4) + '" text-anchor="middle" class="rep-lab">' + esc(lab) + '</text>' : '');
    });
    return '<svg class="rep-bars" viewBox="0 0 ' + Math.max(W, 8 + n * (bw + gap)) + ' ' + H + '" role="img" aria-label="' + esc(I.t(period === 'year' ? 'rep_by_month' : 'rep_by_day', null, code)) + '">' + out + '</svg>';
  }
  function stackBar(parts) {
    var total = parts.reduce(function (s, x) { return s + x.v; }, 0);
    if (!(total > 0)) return '';
    return '<div class="rep-stack">' + parts.map(function (x) { return x.v > 0 ? '<span style="width:' + repShare(x.v, total) + '%;background:' + x.c + '" title="' + esc(x.l) + ' ' + inr(x.v) + '"></span>' : ''; }).join('') + '</div>' +
      '<div class="rep-legend">' + parts.map(function (x) { return '<div class="rep-leg"><i style="background:' + x.c + '"></i><span>' + esc(x.l) + '</span><b>' + inr(x.v) + '</b></div>'; }).join('') + '</div>';
  }
  function reportHtml(r, code, offlineAt) {
    var t = function (k, p) { return esc(I.t(k, p || null, code)); }, tot = r.totals || {}, items = r.items || [];
    var types = (r.byType || []).map(function (x) { return { key: x.key, label: lab('mode_', x.key, code), spend: x.spend }; });
    var pay = (r.byPay || []).map(function (x) { return { v: x.spend, l: payerLabel({ code: x.key }, code), c: REP_COLORS[['own', 'cash', 'card', 'booked', 'shared', 'none'].indexOf(x.key) % REP_COLORS.length] }; });
    var st = r.byStatus || {};
    var days = [], byDate = {};
    items.forEach(function (x) { if (!byDate[x.date]) { byDate[x.date] = { date: x.date, rows: [], sum: 0 }; days.push(byDate[x.date]); } byDate[x.date].rows.push(x); if (!x.infoOnly) byDate[x.date].sum += x.amount; });
    var pill = function (g) { return g === 'approved' ? 'ok' : g === 'rejected' ? 'bad' : 'warn'; };
    return (offlineAt ? '<div class="banner warn">' + t('rep_offline', { t: offlineAt }) + '</div>' : '') +
      '<div class="card rep-card" id="repCard"><div class="kpi rep-kpi"><div><b>' + inr(tot.spend) + '</b><span class="hint">' + t('rep_spend') + '</span></div><div><b>' + inr(tot.claimable) + '</b><span class="hint">' + t('rep_claim') + '</span></div></div>' +
      '<div class="kpi rep-kpi"><div><b>' + inr(tot.companyPaid) + '</b><span class="hint">' + t('rep_company') + '</span></div><div><b>' + inr(tot.own) + '</b><span class="hint">' + t('rep_own') + '</span></div>' +
      '<div><b>' + (tot.kmKnown ? esc(I.t('route_km', { n: tot.km }, code)) : '—') + '</b><span class="hint">' + t('rep_km_total') + '</span></div></div></div>' +
      (types.length ? '<div class="card"><h3>' + t('rep_by_type') + '</h3>' + donutSvg(types, code) + '</div>' : '') +
      ((r.bars || []).length ? '<div class="card"><h3>' + t(r.period === 'year' ? 'rep_by_month' : 'rep_by_day') + '</h3>' + barsSvg(r.bars, r.period, code) + '</div>' : '') +
      (pay.length ? '<div class="card"><h3>' + t('rep_by_paid') + '</h3>' + stackBar(pay) + '</div>' : '') +
      (tot.lines ? '<div class="card"><h3>' + t('rep_by_status') + '</h3>' + stackBar([{ v: st.approved || 0, l: I.t('rep_st_approved', null, code), c: '#16a34a' }, { v: st.partial || 0, l: I.t('rep_st_partial', null, code), c: '#f59e0b' }, { v: st.pending || 0, l: I.t('rep_st_pending', null, code), c: '#2563eb' }, { v: st.rejected || 0, l: I.t('rep_st_rejected', null, code), c: '#dc2626' }]) + '</div>' : '') +
      '<div class="card"><h3>' + t('rep_list') + ' · ' + t('rep_items', { n: items.length }) + '</h3>' + (r.truncated ? '<div class="hint">' + t('rep_truncated', { n: items.length }) + '</div>' : '') +
      (days.length ? days.map(function (d) {
        return '<div class="rep-day"><div class="rep-dayh"><b>' + esc(d.date) + '</b><span>' + inr(d.sum) + '</span></div>' + d.rows.map(function (x) {
          return '<div class="rep-item"><div><b>' + esc(brkTitle(x, code)) + '</b><small>' + (x.time ? esc(x.time) + ' · ' : '') + esc(payerLabel({ code: x.payerCode, name: x.payerName }, code)) + '</small></div>' +
            '<div class="rep-amt"><b>' + inr(x.amount) + '</b><small>' + t('rep_claim') + ' ' + inr(x.claim) + '</small><span class="pill ' + pill(x.statusGroup) + '">' + esc(lab('stat_', x.status, code)) + '</span></div></div>';
        }).join('') + '</div>';
      }).join('') : '<div class="hint">' + t('rep_none') + '</div>') + '</div>';
  }
  function repCacheKey(period, anchor) { return 'venusRep:' + (B && B.employee ? B.employee.email : '') + ':' + period + ':' + anchor; }
  function viewReports() {
    var code = I.get(), t = function (k, p) { return esc(I.t(k, p || null, code)); };
    RP.anchor = RP.anchor || B.today;
    app.innerHTML = '<div class="adm-head" id="admHead"><div class="adm-head-row"><button class="adm-back" id="admBack" type="button" aria-label="' + t('back') + '">←</button><div><h2>📈 ' + t('rep_title') + '</h2></div></div></div>' +
      '<div class="card no-print"><div class="hint">' + t('rep_hint') + '</div>' +
      '<div class="chips rep-periods" id="repPeriods">' + ['week', 'month', 'year'].map(function (p) { return '<button class="chip' + (RP.period === p ? ' on' : '') + '" type="button" data-p="' + p + '">' + t('rep_' + { week: 'week', month: 'month', year: 'year' }[p]) + '</button>'; }).join('') + '</div>' +
      '<div class="rep-nav"><button class="btn ghost" type="button" id="repPrev">' + t('rep_prev') + '</button><b id="repLabel"></b><button class="btn ghost" type="button" id="repNext">' + t('rep_next') + '</button></div></div>' +
      '<div id="repOut"><div class="hint">' + t('brk_loading') + '</div></div>' +
      '<div class="card no-print brk-actions"><button type="button" class="btn lime" id="repPdf">📄 ' + t('rep_pdf') + '</button><div id="repPdfOut"></div></div><div id="myPdfsHost"></div>';
    $('admBack').onclick = function () { pressed(this); appBack('home'); };
    if (window.VenusPdf) VenusPdf.list().then(function (rows) { var h = $('myPdfsHost'); if (h) { h.innerHTML = VenusPdf.myPdfsHtml(rows); VenusPdf.bindMyPdfs(h, function () { viewReports(); }); } });
    var cur = null;
    function show(r, offlineAt) {
      cur = r; $('repLabel').textContent = r.label; $('repNext').disabled = !r.hasNext;
      $('repOut').innerHTML = reportHtml(r, code, offlineAt);
      bindRouteCopy($('repOut'), code);
    }
    function load() {
      var period = RP.period, anchor = RP.anchor, key = repCacheKey(period, anchor);
      $('repOut').innerHTML = '<div class="hint">' + t('brk_loading') + '</div>';
      var fromCache = function () {
        var c = null; try { c = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
        if (c && c.r) show(c.r, c.at); else $('repOut').innerHTML = '<div class="banner warn">' + t('rep_offline_none') + '</div>';
      };
      if (!navigator.onLine) { fromCache(); return; }
      VenusAPI.post({ action: 'myReport', period: period, anchor: anchor }).then(function (r) {
        if (!r || !r.ok) { fromCache(); return; }
        try { localStorage.setItem(key, JSON.stringify({ at: istNow(), r: r })); } catch (e) {}
        show(r, '');
      }).catch(fromCache);
    }
    $('repPeriods').onclick = function (e) { var b = e.target.closest('[data-p]'); if (!b) return; pressed(b); RP.period = b.getAttribute('data-p'); RP.anchor = B.today; viewReports(); };
    $('repPrev').onclick = function () { if (cur) { RP.anchor = cur.prev; load(); } };
    $('repNext').onclick = function () { if (cur && cur.hasNext) { RP.anchor = cur.next; load(); } };
    $('repPdf').onclick = function () {
      var b = $('repPdf'); pressed(b); b.disabled = true; toast(I.t('brk_pdf_making', null, code));
      VenusAPI.post({ action: 'myReportPdf', period: RP.period, anchor: RP.anchor, lang: code }).then(function (p) {
        b.disabled = false;
        if (!p || !p.ok) { toast(((p && p.errors) || ['PDF failed']).join(' ')); return; }
        savePdf(p, $('repPdfOut'), code); toast(I.t('brk_pdf_ready', null, code));
      }).catch(function (e) { b.disabled = false; toast(e.message); });
    };
    load();
  }

  // ======================= v16: per-engineer DAILY BREAKDOWN =======================
  // Engineer: own days, in their language. Admin: own team; Super Admin: everyone (English, owner rule).
  function lab(prefix, v, code) { var k = prefix + String(v == null ? '' : v).trim().replace(/[^A-Za-z0-9]+/g, '_'); return I.D && I.D.en && I.D.en[k] != null ? I.t(k, code) : String(v == null ? '' : v); }
  function payerLabel(py, code) {
    py = py || { code: 'none' };
    if (py.code === 'shared') return I.t('payer_shared', { n: py.name || '?' }, code);
    return I.t({ own: 'payer_own', cash: 'payer_cash', card: 'payer_card', booked: 'payer_booked' }[py.code] || 'payer_none', code);
  }
  /** "Madurai → Dindigul (Bike)"; other types "Lodge · Madurai (Stay)". Mode/category always in brackets. */
  function brkTitle(x, code) {
    if (x.kind === 'travel') return (x.from || '—') + ' → ' + (x.to || '—') + ' (' + lab('mode_', x.mode, code) + ')';
    var where = [x.from, x.to].filter(Boolean).join(' → ');
    return lab('mode_', x.mode, code) + (where ? ' · ' + where : '') + ' (' + I.t(CAT_KEYS[x.category] || CAT_KEYS.extra, code) + ')';
  }
  var CAT_KEYS = { stay: 'cat_stay', food: 'cat_food', allowance: 'cat_allowance', ev: 'cat_ev', fuel: 'cat_fuel', extra: 'cat_extra' };
  // ---- v17: compact route cards ("From → To (Mode)" + distance) and copy-for-WhatsApp ----
  function kmText(km, code) { return km === null || km === undefined || km === '' ? '—' : I.t('route_km', { n: Math.round(Number(km) * 10) / 10 }, code); }
  function routeCopyText(x, code) {
    var title = brkTitle(x, code);
    return x.km === null || x.km === undefined || x.km === '' ? title : title + ', ' + (Math.round(Number(x.km) * 10) / 10) + ' km';
  }
  function routeCardsHtml(routes, code, dist, compact) {
    routes = routes || []; if (!routes.length) return '';
    var t = function (k, p) { return esc(I.t(k, p || null, code)); };
    return '<div class="card route-card' + (compact ? ' route-mini' : '') + '"><h2>' + t('route_title') + '</h2>' + routes.map(function (x) {
      return '<div class="route-row"><div class="route-info"><b class="route-title">' + esc(brkTitle(x, code)) + '</b><small class="route-km">' + esc(kmText(x.km, code)) + (x.time ? ' · ' + esc(x.time) : '') + (x.company ? ' · 🏢 ' + esc(x.company) : '') + '</small></div>' +
        '<button type="button" class="btn ghost route-copy no-print" data-copy="' + esc(routeCopyText(x, code)) + '" aria-label="' + t('route_copy') + '">📋 ' + t('route_copy') + '</button></div>';
    }).join('') + (dist ? '<div class="route-total">' + (dist.known ? t('route_total_km', { n: Math.round(dist.km * 10) / 10 }) : '—') + (dist.unknown ? ' · ' + t('route_km_unknown', { n: dist.unknown }) : '') + '</div>' : '') + '</div>';
  }
  /** Copy text: navigator.clipboard, else a hidden textarea + execCommand (older iOS / non-secure pages). Always answers with a toast. */
  function copyText(text, code) {
    function ok() { toast(I.t('route_copied', null, code)); return true; }
    function bad() { toast(I.t('route_copy_fail', null, code)); return false; }
    function fallback() {
      try {
        var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
        document.body.appendChild(ta); ta.focus(); ta.select(); try { ta.setSelectionRange(0, text.length); } catch (e) {}
        var done = document.execCommand && document.execCommand('copy'); ta.remove();
        return done ? ok() : bad();
      } catch (e) { return bad(); }
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(ok, function () { return fallback(); });
    }
    return Promise.resolve(fallback());
  }
  function bindRouteCopy(root, code) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-copy]'), function (b) {
      b.onclick = function () { pressed(b); copyText(b.getAttribute('data-copy'), code); };
    });
  }
  /** PDF of one day from the server (same scope as the breakdown). The file is offered as a download AND as a tap-to-open link (iOS standalone apps ignore silent downloads). */
  /** v19: server PDF bytes -> stored in 'My PDFs' (IndexedDB) -> in-app viewer (never navigates away).
   *  The inline box shows an "Open PDF" button that re-opens the viewer (user gesture, works in chat webviews). */
  function savePdf(p, box, code) {
    if (!(typeof window !== "undefined" && window.VenusPdf)) { return Promise.resolve(null); }
    return window.VenusPdf.fromServer(p, 'pdf').then(function (rec) {
      if (box) {
        box.innerHTML = '<button type="button" class="btn ghost pdf-open-btn" id="pdfOpenBtn">📄 ' + esc(I.t('brk_pdf_open', null, code)) + ' · ' + esc(rec.name) + '</button>';
        var ob = $('pdfOpenBtn'); if (ob) ob.onclick = function () { VenusPdf.view(rec); };
      }
      return rec;
    });
  }
  function breakdownHtml(r, code) {
    var t = function (k, p) { return esc(I.t(k, p || null, code)); };
    var lines = r.lines || [], tot = r.totals || {};
    var pill = function (g) { return g === 'approved' ? 'ok' : g === 'rejected' ? 'bad' : 'warn'; };
    var link = function (u, k) { return u ? '<a class="brk-ph" href="' + esc(u) + '" target="_blank" rel="noopener">📷 ' + t(k) + '</a>' : ''; };
    return '<div class="card brk-card" id="brkCard"><h2>' + t('brk_title') + ' · ' + esc(r.date) + '</h2>' +
      '<div class="hint">' + esc(r.engineer ? r.engineer.name + (r.engineer.employeeId ? ' · ' + r.engineer.employeeId : '') : '') + ' · ' + t('brk_lines', { n: lines.length }) + '</div>' +
      '<div class="kpi brk-kpi"><div><b>' + inr(tot.spend) + '</b><span class="hint">' + t('brk_total_spend') + '</span></div><div><b>' + inr(tot.companyPaid) + '</b><span class="hint">' + t('brk_company_paid') + '</span></div><div><b>' + inr(tot.claimable) + '</b><span class="hint">' + t('brk_total_claim') + '</span></div></div>' +
      (r.dayStatus ? '<div class="brk-day">' + t('brk_day_status') + ': <span class="pill ' + pill(r.dayStatusGroup) + '">' + esc(lab('stat_', r.dayStatus, code)) + '</span>' +
        (r.approval && r.approval.approved !== '' && r.approval.approved != null && (r.approval.status === 'PARTIAL' || Number(r.approval.minus) > 0) ? ' · ' + t('brk_approved_amt', { a: r.approval.approved, m: r.approval.minus || 0 }) : '') + '</div>' : '') +
      (r.petrolWithKm && !r.self ? petrolKmChip(true, code) : '') +
      '</div>' + routeCardsHtml(r.routes, code, r.distance, false) +
      (lines.length ? lines.map(function (x) {
        var o = x.odo;
        return '<div class="card brk-line' + (x.payer && x.payer.infoOnly ? ' info-only' : '') + '">' +
          '<div class="brk-top"><b class="brk-route">' + esc(brkTitle(x, code)) + '</b><span class="hint">' + esc(x.time || '') + '</span></div>' +
          (x.customer ? '<div class="hint">' + t('brk_customer') + ': ' + esc(x.customer) + '</div>' : '') +
          (x.company ? '<div class="hint">🏢 ' + t('company') + ': ' + esc(x.company) + '</div>' : '') +
          (o ? '<div class="brk-odo"><span>' + t('brk_odo_start') + ': <b>' + esc(o.start || '—') + '</b></span><span>' + t('brk_odo_end') + ': <b>' + esc(o.end || '—') + '</b></span><span>' + t('brk_km') + ': <b>' + esc(o.km || 0) + '</b></span>' +
            (o.gmapKm ? '<span>' + t('brk_gmap') + ': <b>' + esc(o.gmapKm) + '</b>' + (o.kmCheck ? ' · ' + esc(o.kmCheck) : '') + '</span>' : '') + '</div>' +
            '<div class="brk-photos">' + link(o.openPhoto, 'brk_photo_open') + link(o.closePhoto, 'brk_photo_close') + '</div>' : '') +
          ((x.bills || []).length ? '<div class="brk-photos">' + x.bills.map(function (u) { return '<a class="brk-ph" href="' + esc(u) + '" target="_blank" rel="noopener">🧾 ' + t('brk_bill') + '</a>'; }).join('') + '</div>' : '') +
          (x.distance ? '<div class="hint brk-dist">' + kmText(x.distance.km, code) + '</div>' : '') + '<div class="brk-grid"><span>' + t('brk_who_paid') + '</span><b class="brk-payer">' + esc(payerLabel(x.payer, code)) + '</b>' +
          '<span>' + t('brk_amount') + '</span><b>' + inr(x.amount) + '</b><span>' + t('brk_claimable') + '</span><b>' + inr(x.claim) + '</b>' +
          '<span>' + t('brk_status') + '</span><b><span class="pill ' + pill(x.statusGroup) + '">' + esc(lab('stat_', x.status, code)) + '</span></b></div>' +
          (x.petrolWithKm && !r.self ? petrolKmChip(true, code) : '') +
          ((o && o.flags) || x.flags ? '<div class="hint">⚠ ' + t('brk_flags') + ': ' + esc((o && o.flags) || x.flags) + '</div>' : '') +
          (x.source && x.source !== 'NORMAL' ? '<div class="hint">🏢 ' + t('brk_admin_entry') + '</div>' : '') +
          (x.payer && x.payer.infoOnly ? '<div class="hint">' + t('brk_info_only') + '</div>' : '') + '</div>';
      }).join('') : '<div class="card hint">' + t('brk_none') + '</div>') +
      '<div class="brk-actions no-print"><button type="button" class="btn lime" id="brkPdf">📄 ' + t('brk_pdf') + '</button><div id="brkPdfOut"></div>' +
      '<button type="button" class="btn ghost" id="brkPrint">🖨 ' + t('brk_print') + '</button></div>';
  }
  /** v17: the PDF has its own date picker, and an engineer picker for the roles that may see other people's days (the server still checks). */
  function canPickEngineer() {
    return !!(B && (B.isManager || (B.employee && B.employee.superAdmin) || /accounts/i.test((B.employee && B.employee.role) || '')));
  }
  /** v19: PDF date + engineer each in its own labelled box, inside the sticky app-bar.
   *  The PDF button stays disabled (with a small spinner) until the engineer list has loaded, so the PDF never silently falls back to the viewer's own day. */
  function pdfPickers(box, r, email, date, code) {
    var hostEl = $('brkPickHost'); if (!hostEl) return;
    var team = canPickEngineer();
    hostEl.innerHTML = '<label class="pdf-box"><span>' + esc(I.t('brk_pdf_date', null, code)) + '</span><input type="date" id="brkPdfD" value="' + esc(date) + '"></label>' +
      (team ? '<label class="pdf-box"><span>' + esc(I.t('brk_pdf_eng', null, code)) + '</span><select id="brkPdfE" disabled><option value="">' + esc(I.t('loading', null, code)) + '</option></select></label>' : '');
    // v19: the PDF date only chooses which day the PDF is for (the page's breakdown stays); it is also the screen's date picker now.
    var pdfBtn = $('brkPdf');
    if (!team) { if (pdfBtn) pdfBtn.disabled = false; return; }
    if (pdfBtn) { pdfBtn.disabled = true; pdfBtn.classList.add('busy'); pdfBtn.insertAdjacentHTML('afterbegin', '<span class="spin" id="brkPdfSpin"></span>'); }
    VenusAPI.post({ action: 'teamList' }).then(function (tl) {
      var sel = $('brkPdfE'); if (!sel) return;
      var me = B.employee.email, list = ((tl && tl.engineers) || []).slice();
      if (!list.some(function (e) { return e.email === me; })) list.unshift({ name: B.employee.name, email: me, employeeId: B.employee.employeeId || '' });
      sel.innerHTML = list.map(function (e) { return '<option value="' + esc(e.email) + '">' + esc(e.name) + (e.employeeId ? ' · ' + esc(e.employeeId) : '') + '</option>'; }).join('');
      sel.value = email || me;
      sel.disabled = false;
      sel.onchange = function () { go('brk/' + (($('brkPdfD') && $('brkPdfD').value) || date) + (sel.value && sel.value !== me ? '/' + encodeURIComponent(sel.value) : '')); };
      var pb = $('brkPdf'); if (pb) { pb.disabled = false; pb.classList.remove('busy'); var sp = $('brkPdfSpin'); if (sp) sp.remove(); }
    }).catch(function () {
      var sel = $('brkPdfE'); if (sel) { sel.innerHTML = email && email !== B.employee.email ? '<option value="' + esc(email) + '">Selected engineer</option>' : '<option value="">' + esc(B.employee.name) + '</option>'; }
      var pb = $('brkPdf'); if (pb) { pb.disabled = false; pb.classList.remove('busy'); var sp = $('brkPdfSpin'); if (sp) sp.remove(); }
      toast(I.t('pdf_list_failed', null, code));
    });
  }
  function loadBreakdown(box, email, date, code) {
    box.innerHTML = '<div class="hint">' + esc(I.t('brk_loading', code)) + '</div>';
    return VenusAPI.post({ action: 'dayBreakdown', targetEmail: email || '', date: date }).then(function (r) {
      if (!r.ok) { box.innerHTML = '<div class="banner bad">' + esc((r.errors || []).join(' ')) + '</div>'; return r; }
      box.innerHTML = breakdownHtml(r, code);
      var selfDay = !email || email === (B.employee && B.employee.email);
      if (selfDay && r.date && B && r.date < B.today) box.insertAdjacentHTML('afterbegin', '<div class="banner info no-print" id="brkLocked">🔒 ' + esc(I.t('day_locked', null, code)) + '</div>');
      pdfPickers(box, r, email, date, code);
      var pb = $('brkPrint'); if (pb) pb.onclick = function () { if ($('brkPdf') && !$('brkPdf').disabled) $('brkPdf').click(); else { pressed(pb); try { window.print(); } catch (e) {} } };
      bindRouteCopy(box, code);
      var pdf = $('brkPdf');
      if (pdf) pdf.onclick = function () {
        pressed(pdf); pdf.disabled = true; toast(I.t('brk_pdf_making', null, code));
        var pdfDate = ($('brkPdfD') && $('brkPdfD').value) || date, pdfEmail = $('brkPdfE') ? ($('brkPdfE').value || email || '') : (email || '');
        VenusAPI.post({ action: 'dayBreakdownPdf', targetEmail: pdfEmail || '', date: pdfDate, lang: code }).then(function (p) {
          pdf.disabled = false;
          if (!p || !p.ok) { toast(((p && p.errors) || ['PDF failed']).join(' ')); return; }
          savePdf(p, $('brkPdfOut'), code); toast(I.t('brk_pdf_ready', null, code));
        }).catch(function (e) { pdf.disabled = false; toast(e.message); });
      };
      reveal($('brkCard'));
      return r;
    }).catch(function (e) { box.innerHTML = '<div class="banner bad">' + esc(e.message) + '</div>'; });
  }
  /** Route brk/<date>[/<engineer email>] - own day (engineer language) or a team engineer's day (English). */
  function viewBreakdown() {
    var parts = route.split('/'), date = parts[1] || B.today, email = decodeURIComponent(parts[2] || '');
    var self = !email || email === B.employee.email, code = self ? I.get() : 'en';
    var back = self ? 'day' : (B._admBase ? B._admBase + '/brk' : 'dash');
    app.innerHTML = '<div class="adm-head brk-appbar" id="admHead"><div class="adm-head-row"><button class="adm-back" id="admBack" type="button" aria-label="' + esc(I.t('back', code)) + '">←</button><div><h2>' + esc(I.t('brk_title', code)) + '</h2></div></div>' +
      '<div class="brk-pdfpick no-print" id="brkPickHost"></div></div>' +
      '<div class="hint no-print brk-pagehint">' + esc(I.t('brk_hint', code)) + '</div><div id="brkOut"></div>';
    $('admBack').onclick = function () { pressed(this); appBack(back); };

    loadBreakdown($('brkOut'), self ? '' : email, date, code);
  }
  /** Admin / Super Admin item: pick an engineer (own team; Super Admin: all) + date. English. */
  function adminBreakdown() {
    var body = host();
    body.innerHTML = '<div class="card"><div class="hint">Every expense of the day in order: From → To (mode), odometer, who paid, amount, claimable, status. Admin: only your own engineers.</div>' +
      '<label class="f"><span>Engineer</span><select id="bkE"><option value="">Loading…</option></select></label>' +
      '<label class="f"><span>Date</span><input type="date" id="bkD" value="' + esc(B._bkDate || B.today) + '"></label>' +
      '<button class="btn lime" id="bkGo" type="button" style="margin-top:8px">Show breakdown</button></div><div id="brkOut"></div>';
    VenusAPI.post({ action: 'teamList' }).then(function (r) {
      var list = (r && r.engineers) || [];
      $('bkE').innerHTML = list.length ? list.map(function (e) { return '<option value="' + esc(e.email) + '"' + (e.email === B._bkEmail ? ' selected' : '') + '>' + esc(e.name) + (e.employeeId ? ' · ' + esc(e.employeeId) : '') + (e.status && e.status !== 'ACTIVE' ? ' (' + esc(e.status) + ')' : '') + '</option>'; }).join('') : '<option value="">No engineers assigned to you</option>';
    });
    $('bkGo').onclick = function () {
      pressed(this);
      B._bkEmail = $('bkE').value; B._bkDate = $('bkD').value;
      if (!B._bkEmail || !B._bkDate) { toast('Choose an engineer and a date'); return; }
      loadBreakdown($('brkOut'), B._bkEmail, B._bkDate, 'en');
    };
  }

  // ======================= v16: two menus - 'Admin' (own team) and 'Super Admin' (Ramachandran) =======================
  // Every item opens as its own page with a back button (one pattern for all admin items). Tap: pressed colour + short
  // vibration where the phone supports it (Android Chrome; iOS Safari has no vibrate - it is skipped silently).
  // The last opened item stays highlighted in the menu. Screens stay English (owner rule).
  var ADMIN_ITEMS = [
    { k: 'appr', t: 'Approvals', d: 'Approve / part-approve / reject days', fn: function () { adminApprovals(); }, lv: 'team', g: 'team' },
    { k: 'dash', t: 'Team dashboard', d: 'All uploads and engineer pages', route: 'dash', lv: 'team', g: 'team' },
    { k: 'brk', t: 'Daily breakdown', d: 'One engineer, one day: route, odometer, who paid', fn: function () { adminBreakdown(); }, lv: 'team', g: 'team' },
    { k: 'bd', t: 'Backdate / re-edit requests', d: 'Grant or deny a 1-60 minute window', fn: function () { adminBackdates(); }, lv: 'team', g: 'team' },
    { k: 'ent', t: 'Admin entry / forgotten bill', d: 'Add an entry for an engineer', fn: function () { adminEntry(); }, lv: 'team', g: 'team' },
    { k: 'tk', t: 'Company-booked tickets', d: 'Bus / train / flight booked by the office: split per engineer', fn: function () { adminTickets(); }, lv: 'team', g: 'team', acc: true },
    { k: 'da', t: 'DA rates (per state)', d: 'One fixed DA per day for each state', fn: function () { adminDaRates(); }, lv: 'team', g: 'team' },
    { k: 'emp', t: 'Employees', d: 'Add, Gmail, designation, manager, phones', fn: function () { adminEmployees(); }, lv: 'super', g: 'people' },
    { k: 'more', t: 'Roles, blocks, devices, advances, EV, DA, lodge, company-booked', d: 'Money and access for every engineer', fn: function () { adminMore(); }, lv: 'super', g: 'people' },
    { k: 'set', t: 'Rates & settings', d: 'Bike/car rate, limits, timings', fn: function () { adminSettings(); }, lv: 'super', g: 'company' },
    { k: 'ov', t: 'All employees overview', d: 'Charts for everyone', fn: function () { adminOverview(); }, lv: 'super', g: 'company' },
    { k: 'cb', t: 'Company-booked tickets & flags', d: 'Tickets, rejections and flags', route: 'super', lv: 'super', g: 'company' },
    { k: 'pl', t: 'Frequent places (GST review)', d: 'Check GST numbers', route: 'places', lv: 'super', g: 'company' },
    { k: 'files', t: 'Engineer Google Sheet files', d: 'One file per engineer', fn: function () { adminFiles(); }, lv: 'super', g: 'company' },
    { k: 'rep', t: 'Download Excel / month report', d: 'Month report, full workbook', fn: function () { adminReports(); }, lv: 'super', g: 'company' },
    { k: 'bak', t: 'Daily Drive backup', d: 'Status / run now', fn: function () { adminBackup(); }, lv: 'super', g: 'company' },
    { k: 'aud', t: 'Audit log', d: 'Who did what', fn: function () { adminAudit(); }, lv: 'super', g: 'company' }
  ];
  var SHELL_TITLES = { dash: 'Team dashboard', places: 'Frequent places (GST review)', super: 'Company-booked tickets & flags' };
  function showAdminNav(emp) {
    emp = emp || {};
    if ($('navAdmin')) $('navAdmin').hidden = !((emp.admin || emp.accounts) && !emp.superAdmin); // v19: Accounts get the Admin tab (Tickets page only)
    if ($('navSuper')) $('navSuper').hidden = !emp.superAdmin;
  }
  function adminItemsFor(base, emp) {
    var e = emp || (typeof B !== 'undefined' && B && B.employee) || {};
    var accOnly = base !== 'sadmin' && !e.admin && !e.superAdmin && e.accounts;
    return ADMIN_ITEMS.filter(function (x) { return base === 'sadmin' ? true : accOnly ? !!x.acc : x.lv === 'team'; });
  }
  function haptic(ms) {
    try { if (navigator && typeof navigator.vibrate === 'function') { navigator.vibrate(ms || 12); return true; } } catch (e) {}
    return false; // iOS Safari and desktops: no vibration API - silently skipped
  }
  function reducedMotion() { try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }
  /** Bring a newly opened section into view with a short slide/fade (none when the phone asks for reduced motion). */
  function reveal(el) {
    if (!el) return;
    el.classList.remove('reveal'); void el.offsetWidth; el.classList.add('reveal');
    try { el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }); } catch (e) { try { el.scrollIntoView(); } catch (e2) {} }
  }
  function pressed(el) {
    if (!el || el.classList.contains('pressed')) return;
    el.classList.add('pressed'); haptic(12);
    setTimeout(function () { el.classList.remove('pressed'); }, 220);
  }
  function setActive(container, el) {
    Array.prototype.forEach.call(container.querySelectorAll('.active'), function (x) { if (x !== el) { x.classList.remove('active'); x.removeAttribute('aria-current'); } });
    if (el) { el.classList.add('active'); el.setAttribute('aria-current', 'true'); }
  }
  /** Page header (highlighted) + body for an admin page. */
  function admShell(key, title, back) {
    var base = B && B._admBase;
    title = title || SHELL_TITLES[key] || '';
    back = back || (base ? base : 'home');
    if (key === 'dash' && route.split('/')[1] === 'eng') { title = 'Engineer report'; back = 'dash'; }
    app.innerHTML = '<div class="adm-head" id="admHead"><button class="adm-back" id="admBack" type="button" aria-label="Back">←</button><div><small>' +
      esc(base === 'sadmin' ? 'Super Admin' : base === 'admin' ? 'Admin' : '') + '</small><h2>' + esc(title) + '</h2></div></div><div id="adminBody" class="adm-body"></div>';
    $('admBack').onclick = function () { pressed(this); appBack(back); };
    reveal($('admHead'));
  }
  function pageLoading(el) {
    if (el && !el.innerHTML.trim()) el.innerHTML = '<div class="card page-loading" aria-busy="true"><div class="hint">' + TE('loading') + '</div></div>';
  }
  function host() { return $('adminBody') || app; }
  /** v19: stale-response guard. Take a token before an async load; when it returns, ignore it if the user has navigated away. */
  function navToken() { return { seq: NAVSEQ, route: route }; }
  function isStale(tok) { return !tok || tok.seq !== NAVSEQ || tok.route !== route; }
  // Sections that open BELOW a button inside a page (phones list, invite link, report links, files, my phones):
  // when they get content they slide in and scroll into view, so the change is noticed.
  var REVEAL_IDS = { devBox: 1, devOut: 1, rlink: 1, fOut: 1, secOut: 1, llist: 0 };
  function watchReveals(root) {
    if (!root || typeof MutationObserver === 'undefined') return null;
    var mo = new MutationObserver(function (muts) {
      var seen = [];
      muts.forEach(function (m) {
        var el = m.target && m.target.nodeType === 1 ? m.target : null;
        if (el && REVEAL_IDS[el.id] && el.childNodes.length && seen.indexOf(el) < 0) { seen.push(el); reveal(el); }
      });
    });
    mo.observe(root, { childList: true, subtree: true });
    return mo;
  }
  // Pressed colour + short vibration on every admin page button (menu items handle their own).
  function bindPressFeedback(root) {
    if (!root) return;
    root.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('.adm-body .btn, .adm-body .chip, .adm-body [data-act]') : null;
      if (b && !b.classList.contains('pressed')) pressed(b);
    }, true);
  }

  function viewAdmin() {
    var parts = route.split('/'), base = parts[0] === 'sadmin' ? 'sadmin' : 'admin', sub = parts[1];
    var e = B.employee || {};
    if (base === 'sadmin' ? !e.superAdmin : !(e.admin || e.superAdmin || e.accounts)) { app.innerHTML = '<div class="card">' + (base === 'sadmin' ? 'Super Admin only.' : 'Admin only.') + '</div>'; return; }
    B._admBase = base;
    if (sub) {
      var item = adminItemsFor(base).filter(function (x) { return x.k === sub; })[0];
      if (!item) { go(base); return; }
      B._admLast = B._admLast || {}; B._admLast[base] = sub;
      admShell(base, item.t, base);
      item.fn();
      return;
    }
    var items = adminItemsFor(base), last = (B._admLast || {})[base];
    var groups = base === 'sadmin' ? [['team', 'Approvals & reports (all engineers)'], ['people', 'People & access'], ['company', 'Company']] : [['team', 'My team (' + (e.teamSize || 0) + ' engineer' + (e.teamSize === 1 ? '' : 's') + ')']];
    app.innerHTML = '<div class="card adm-menu" id="admMenu"><h2>' + (base === 'sadmin' ? '👑 Super Admin' : '⚙️ Admin') + '</h2><div class="hint">' +
      (base === 'sadmin' ? 'Everything, for every engineer. Only you (Ramachandran) see this menu.' : 'Only the engineers assigned to you (manager = you). Adding people, Gmail, manager assignment, roles and blocks: Super Admin (Ramachandran).') + '</div>' +
      groups.map(function (g) {
        var list = items.filter(function (x) { return x.g === g[0]; });
        return list.length ? '<h3>' + esc(g[1]) + '</h3><div class="adm-list">' + list.map(function (x) {
          return '<button type="button" class="adm-item' + (x.k === last ? ' active' : '') + '" data-adm="' + x.k + '"' + (x.k === last ? ' aria-current="true"' : '') + '><span><b>' + esc(x.t) + '</b><small>' + esc(x.d) + '</small></span><span class="chev">›</span></button>';
        }).join('') + '</div>' : '';
      }).join('') + '</div>';
    var menu = $('admMenu');
    menu.onclick = function (ev) {
      var b = ev.target.closest('[data-adm]'); if (!b) return;
      var k = b.getAttribute('data-adm'), item = items.filter(function (x) { return x.k === k; })[0];
      pressed(b); setActive(menu, b);
      B._admLast = B._admLast || {}; B._admLast[base] = k;
      setTimeout(function () { go(item.route ? item.route : base + '/' + k); }, 120);
    };
  }

  function adminEmployees() {
    var __tok = navToken();
    pageLoading($('adminBody'));
    var sup = !!B.employee.superAdmin;
    VenusAPI.post({ action: 'adminEmployees' }).then(function (r) {
      if (isStale(__tok)) return;
      var rows = (r.employees || []);
      $('adminBody').innerHTML = '<div class="card"><h2>Employees</h2><div class="hint">Tap 📱 to see a person\'s logged-in phones (revoke one), reset their invite link, or (super admin) reset their PIN.</div><div class="list">' + rows.map(function (e) {
        return '<div class="item"><div><b>' + esc(e.name) + '</b><small>' + esc(e.email) + ' · ' + esc(e.role) + (e.status && e.status !== 'ACTIVE' ? ' · ' + esc(e.status) : '') + '</small></div>' +
          '<button ' + small('ghost') + ' data-act="empdev" data-e="' + esc(e.email) + '" data-n="' + esc(e.name) + '">📱</button></div>';
      }).join('') + '</div><div id="devBox"></div>' +
        '<h2 style="margin-top:16px">' + (sup ? 'Add / edit' : 'Edit') + '</h2>' +
        '<div class="hint">' + (sup ? 'Only you (super admin) can add employees, set their Gmail, manager, role and blocks. Login is only with the assigned Gmail (Google check on a new phone). Block/unblock and limits are in “Advances, EV, DA…”.' : 'Admins can edit only the name, designation and reminders of existing engineers. Adding people, Gmail/email, manager assignment, role and blocks: Ramachandran (super admin) only.') + '</div>' +
        '<label class="f"><span>Name</span><input id="en"></label><label class="f"><span>Email (Gmail — the login)</span><input id="ee" type="email"></label>' +
        '<label class="f"><span>Designation</span><select id="ed"><option value="">(keep / choose)</option>' + (r.designations || []).map(function (d) { return '<option value="' + esc(d) + '">' + esc(d) + '</option>'; }).join('') + '</select></label>' +
        (sup ? '<label class="f"><span>Role</span><select id="er"><option value="">(keep / engineer)</option><option value="service_engineer">Service Engineer</option><option value="service_manager">Service Manager</option><option value="accounts">Accounts</option><option value="technical_head">Technical Head</option></select></label>' : '') +
        (sup ? '<label class="f"><span>Manager email</span><input id="eman"></label>' : '') +
        '<button class="btn lime" id="esave" style="margin-top:12px">Save employee</button>' +
        '<div class="hint" id="elink"></div></div>';
      $('esave').onclick = function () {
        var emp = { name: $('en').value, email: $('ee').value, designation: $('ed').value };
        if ($('eman')) emp.manager_email = $('eman').value;
        if ($('er') && $('er').value) emp.role = $('er').value;
        Object.keys(emp).forEach(function (k) { if (emp[k] === '' && k !== 'email' && k !== 'name') delete emp[k]; });
        VenusAPI.post({ action: 'adminSaveEmployee', employee: emp })
          .then(function (res) {
            if (!res.ok) { toast((res.errors || []).join(' ')); return; }
            $('elink').innerHTML = 'Personal invite link (send only to this person; the first open logs their phone in):<br><input readonly value="' + esc(res.pwaUrl) + '" onclick="this.select()">';
            toast('Saved');
          });
      };
      Array.prototype.forEach.call(document.querySelectorAll('[data-act=empdev]'), function (b) {
        b.onclick = function () { pressed(b); setActive($('adminBody'), b); adminDevicesFor(b.getAttribute('data-e'), b.getAttribute('data-n')); };
      });
    }).catch(function (e) { toast(e.message); });
  }

  /** v13: one person's devices: revoke one / all, reset invite link, reset PIN (super admin). */
  function adminDevicesFor(email, name) {
    var box = $('devBox'); if (!box) return;
    box.innerHTML = '<div class="hint">Loading devices…</div>';
    VenusAPI.post({ action: 'adminDevices', targetEmail: email }).then(function (r) {
      if (!r.ok) { box.innerHTML = '<div class="banner bad">' + esc((r.errors || []).join(' ')) + '</div>'; return; }
      var live = (r.rows || []).filter(function (d) { return d.session || d.status === 'PENDING' || d.status === 'REGISTERED'; });
      box.innerHTML = '<div class="card" style="margin-top:10px"><h2>📱 ' + esc(name) + '</h2><div class="list">' + (live.length ? live.map(function (d) {
        var on = d.status !== 'REVOKED' && d.status !== 'EXPIRED';
        return '<div class="item"><div><b>' + esc(d.name || d.userAgent.slice(0, 40) || d.deviceId) + '</b><small>' + esc(d.status) + ' · last seen ' + esc(d.lastSeen || d.createdAt || '—') +
          (d.expiresAt && on ? ' · expires ' + esc(String(d.expiresAt).slice(0, 10)) : '') + (d.revokedBy ? ' · revoked by ' + esc(d.revokedBy) : '') + '</small></div>' +
          (on ? '<button ' + small('danger') + ' data-act="devrv" data-id="' + esc(d.deviceId) + '">Revoke</button>' : '') + '</div>';
      }).join('') : '<div class="hint">No logged-in phones yet.</div>') + '</div>' +
        '<button class="btn danger" id="devAll" style="margin-top:8px">Revoke all phones</button>' +
        '<label class="f" style="display:flex;align-items:center;gap:8px;margin-top:10px"><input type="checkbox" id="riRv" style="width:auto;min-height:0"> also revoke all phones</label>' +
        '<button class="btn navy" id="devInv">Reset invite link (old link stops working)</button>' +
        (B.employee.superAdmin ? '<button class="btn ghost" id="devPin" style="margin-top:8px">Reset PIN (super admin)</button>' : '') +
        '<div id="devOut" class="hint"></div></div>';
      function after(res, msg) { if (!res.ok) { toast((res.errors || ['Failed']).join(' ')); return; } toast(msg); adminDevicesFor(email, name); }
      Array.prototype.forEach.call(box.querySelectorAll('[data-act=devrv]'), function (b) {
        b.onclick = function () { if (!confirm('Revoke this phone? It must open the invite link again.')) return; VenusAPI.post({ action: 'adminRevokeSession', targetDeviceId: b.getAttribute('data-id') }).then(function (x) { after(x, 'Revoked'); }); };
      });
      $('devAll').onclick = function () { if (!confirm('Revoke ALL phones of ' + name + '?')) return; VenusAPI.post({ action: 'adminRevokeAllDevices', targetEmail: email }).then(function (x) { after(x, 'Revoked ' + (x.revoked || 0)); }); };
      $('devInv').onclick = function () {
        if (!confirm('Make a new invite link for ' + name + '? The old link stops working.')) return;
        VenusAPI.post({ action: 'adminResetInvite', targetEmail: email, revokeDevices: $('riRv').checked }).then(function (x) {
          if (!x.ok) { toast((x.errors || []).join(' ')); return; }
          $('devOut').innerHTML = 'New invite link (send only to ' + esc(name) + '):<br><input readonly value="' + esc(x.pwaUrl) + '" onclick="this.select()">' + (x.revoked ? '<div>' + x.revoked + ' phone(s) revoked.</div>' : '');
        });
      };
      if ($('devPin')) $('devPin').onclick = function () { if (!confirm('Clear the PIN of ' + name + '? They set a new one on the next open.')) return; VenusAPI.post({ action: 'adminResetPin', targetEmail: email }).then(function (x) { after(x, 'PIN reset'); }); };
    }).catch(function (e) { box.innerHTML = '<div class="banner bad">' + esc(e.message) + '</div>'; });
  }

  /** v13: my login on this phone + PIN (optional for engineers). */
  function securityCardHtml() {
    var a = (B && B.auth) || {};
    return '<div class="card"><h2>🔒 ' + TE('sec_title') + '</h2><div class="hint">' + TE('sec_signed') + ' ' +
      (a.expiresAt ? TE('sec_renew', { d: String(a.expiresAt).slice(0, 10) }) : '') + '</div>' +
      '<div class="hint">' + TE('sec_pin') + ': <b>' + TE(a.pin === 'SET' ? 'pin_state_set' : a.pin === 'LOCKED' ? 'pin_state_locked' : 'pin_state_none') + '</b> ' + TE(a.pinRequired ? 'pin_required_role' : 'pin_optional') + '</div>' +
      '<button ' + small('navy') + ' id="secPin">' + TE(a.pin === 'SET' ? 'pin_change' : 'pin_set_btn') + '</button> <button ' + small('ghost') + ' id="secDev">' + TE('my_phones') + '</button><div id="secOut"></div></div>';
  }
  function bindSecurityCard() {
    if ($('secPin')) $('secPin').onclick = function () {
      var a = (B && B.auth) || {};
      var first = a.pin === 'SET' ? window.VenusPinPrompt('VERIFY', T('pin_current')) : Promise.resolve({ pin: '' });
      first.then(function (cur) {
        if (!cur) return;
        return window.VenusPinPrompt('SET', T('pin_new')).then(function (nw) {
          if (!nw) return;
          return VenusAPI.post({ action: 'setPin', pin: nw.pin, currentPin: cur.pin }, { noPrompt: true }).then(function (r) { toast(r.ok ? T('pin_saved') : (r.errors || []).join(' ')); if (r.ok) boot(); });
        });
      });
    };
    if ($('secDev')) $('secDev').onclick = function () {
      VenusAPI.post({ action: 'myDevices' }).then(function (r) {
        $('secOut').innerHTML = '<div class="list">' + (r.rows || []).filter(function (d) { return d.session; }).map(function (d) {
          return '<div class="item"><div><b>' + esc(d.name || d.deviceId) + (d.deviceId === r.current ? ' ' + TE('this_phone') : '') + '</b><small>' + esc(stL(d.status)) + ' · ' + TE('last_seen', { t: d.lastSeen }) + '</small></div></div>';
        }).join('') + '</div>';
      });
    };
  }
  function adminSettings() {
    var s = B.settings;
    $('adminBody').innerHTML = '<div class="card"><h2>Settings (editable anytime)</h2>' +
      ['BIKE_RATE_PER_KM', 'CAR_RATE_PER_KM', 'TAXI_WARN_ABOVE', 'AUTO_WARN_ABOVE', 'MAX_TRIPS', 'LATE_SYNC_HOURS', 'CLOCK_SKEW_MINUTES'].map(function (k) {
        return '<label class="f"><span>' + k + '</span><input data-k="' + k + '" inputmode="decimal" value="' + esc(s[k]) + '"></label>';
      }).join('') + '<button class="btn lime" id="ssave" style="margin-top:12px">Save settings</button></div>';
    $('ssave').onclick = function () {
      var values = {};
      Array.prototype.forEach.call(document.querySelectorAll('[data-k]'), function (i) { values[i.getAttribute('data-k')] = i.value; });
      VenusAPI.post({ action: 'adminSettings', values: values }).then(function (r) { if (r.ok) { toast('Settings saved'); boot(); } else toast((r.errors || []).join(' ')); });
    };
  }
  function adminApprovals() {
    var __tok = navToken();
    pageLoading($('adminBody'));
    VenusAPI.post({ action: 'adminApprovals' }).then(function (r) {
      if (isStale(__tok)) return;
      $('adminBody').innerHTML = '<div class="card"><h2>Approvals</h2><div class="hint">Approve only up to the allowable limit (minus balance shown). A reason is required to part-approve or reject; the engineer is told in the app and can justify. The super admin hears only about rejections and flags.</div><div class="list" id="apList">' +
        ((r.rows || []).map(approvalItem).join('') || '<div class="hint">No approvals yet.</div>') + '</div></div>';
      bindApprovalActions($('apList'), adminApprovals);
    });
  }

  function adminMore() {
    VenusAPI.post({ action: 'adminTabData' }).then(function (r) {
      if (!r.ok) { toast((r.errors || []).join(' ')); return; }
      var emps = r.employees || [];
      var empOpts = emps.map(function (e) { return '<option value="' + esc(e.email) + '">' + esc(e.name) + ' · ' + esc(e.employee_id || '') + '</option>'; }).join('');
      var stOpts = (r.states || []).map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('');
      function moneyLine(e) {
        var m = e.money || {}, a = m.advances || {}, ev = m.ev || {};
        return 'claims ' + inr(m.claims) + ' · advance bal ' + inr(a.balance) + ' · EV bal ' + inr(ev.balance) + (e.status && e.status !== 'ACTIVE' ? ' · ' + e.status : '');
      }
      $('adminBody').innerHTML = '<div class="card"><h2>All engineers — advances & balances</h2><div class="list">' + emps.map(function (e) {
        return '<div class="item"><div><b>' + esc(e.name) + '</b><small>' + esc(e.email) + ' · ' + esc(e.employee_id || '') + ' · ' + esc(e.role) + '<br>' + moneyLine(e) + '</small></div></div>';
      }).join('') + '</div></div>' +
        '<div class="card"><h2>Weekly advance</h2>' +
        '<label class="f"><span>Engineer</span><select id="advE">' + empOpts + '</select></label>' +
        '<label class="f"><span>Week start</span><input id="advW" type="date"></label>' +
        '<label class="f"><span>Amount ₹</span><input id="advA" inputmode="decimal"></label>' +
        '<label class="f"><span>Note</span><input id="advN"></label>' +
        '<button class="btn lime" id="advS" style="margin-top:10px">Save advance</button></div>' +
        '<div class="card"><h2>EV rates & credit</h2>' +
        '<label class="f"><span>Location</span><input id="evL"></label><label class="f"><span>₹ / unit (14–30 usual)</span><input id="evR" inputmode="decimal"></label>' +
        '<button class="btn navy" id="evRS" style="margin-top:8px">Save EV rate</button>' +
        '<label class="f"><span>EV credit to</span><select id="evCE">' + empOpts + '</select></label>' +
        '<label class="f"><span>Credit ₹ (e.g. 6000)</span><input id="evCA" inputmode="decimal"></label>' +
        '<button class="btn lime" id="evCS" style="margin-top:8px">Save EV credit</button></div>' +
        '<div class="card"><h2>DA rates (all states/UTs)</h2>' +
        '<label class="f"><span>Engineer (or * default)</span><input id="daE" placeholder="email or *"></label>' +
        '<label class="f"><span>State / UT</span><select id="daS"><option value="*">* default</option>' + stOpts + '</select></label>' +
        '<label class="f"><span>Rate ₹</span><input id="daR" inputmode="decimal"></label>' +
        '<button class="btn lime" id="daSave" style="margin-top:8px">Save DA rate</button></div>' +
        '<div class="card"><h2>Lodge limits</h2>' +
        '<label class="f"><span>Engineer email or *</span><input id="lgE"></label>' +
        '<label class="f"><span>Limit ₹</span><input id="lgL" inputmode="decimal"></label>' +
        '<button class="btn lime" id="lgS" style="margin-top:8px">Save lodge limit</button></div>' +
        '<div class="card"><h2>Company-booked tickets</h2>' +
        '<label class="f"><span>Engineer</span><select id="cbE">' + empOpts + '</select></label>' +
        '<label class="f"><span>Date</span><input id="cbD" type="date"></label>' +
        '<label class="f"><span>Type</span><select id="cbT"><option>Flight</option><option>Train</option><option>Bus</option><option>Taxi</option></select></label>' +
        '<label class="f"><span>Amount ₹</span><input id="cbA" inputmode="decimal"></label>' +
        '<label class="f"><span>Pay mode</span><select id="cbP"><option>Company cash</option><option>Company credit card</option></select></label>' +
        '<label class="f"><span>Details</span><input id="cbN"></label>' +
        '<button class="btn lime" id="cbS" style="margin-top:8px">Save company-booked ticket</button></div>' +
        (B.employee.superAdmin ? '<div class="card"><h2>Block / archive engineer</h2><div class="hint">History is copied to Archive tabs and live sheets are renamed, not deleted. The token stops working. A later hire on the same email gets a new employee ID and new sheets.</div>' +
        '<label class="f"><span>Engineer</span><select id="blE">' + empOpts + '</select></label>' +
        '<label class="f"><span>Resignation date</span><input id="blD" type="date"></label>' +
        '<label class="f"><span>Reason</span><input id="blR"></label>' +
        '<button class="btn danger" id="blS" style="margin-top:8px">Block and archive</button></div>' +
        '<div class="card"><h2>Roles</h2><div class="hint">Ramachandran is the only super admin (no other super admins can be added). You can set roles and admin rights. Everyone logs in only with their assigned Gmail.</div>' +
        '<label class="f"><span>Engineer</span><select id="rlE">' + empOpts + '</select></label>' +
        '<label class="f"><span>Role</span><select id="rlR"><option value="">(keep)</option><option>service_engineer</option><option>service_manager</option><option>accounts</option><option>technical_head</option><option>owner</option></select></label>' +
        '<label class="f"><span>Admin</span><select id="rlA"><option value="">(keep)</option><option value="Y">Yes</option><option value="N">No</option></select></label>' +
        '<button class="btn lime" id="rlGo" style="margin-top:8px">Save role</button></div>' +
        '<div class="card"><h2>Google account check</h2><div class="hint">Every NEW phone login must confirm the assigned Gmail with Google. Phones already logged in stay logged in. Optional: make every phone confirm again (off by default).</div>' +
        '<div class="hint" id="idcSt">Status: …</div>' +
        '<button class="btn ghost" id="idcF" style="margin-top:8px">Force all phones to re-verify</button> <button class="btn ghost" id="idcC" style="margin-top:8px">Turn re-verify off</button></div>' +
        '<div class="card"><h2>Devices (soft binding)</h2><div class="hint">The device id lives in the phone localStorage and can be copied. Only super-admin devices are bound. A second device stays pending until approved here.</div><div class="list">' + (r.devices || []).map(function (d) {
          var did = d['Device ID'] || d.device_id || '';
          return '<div class="item"><div><b>' + esc(did) + '</b><small>' + esc(d.Email || d.email) + ' · ' + esc(d.Status || d.status) + '</small></div><div><button class="btn navy dev-ok" data-id="' + esc(did) + '">Approve</button> <button class="btn ghost dev-no" data-id="' + esc(did) + '">Revoke</button></div></div>';
        }).join('') + '</div></div>' : '<div class="hint">Block, device approval and some writes need a registered super-admin device.</div>');
      function postA(body) { return VenusAPI.post(body).then(function (res) { if (!res.ok) toast((res.errors || ['Failed']).join(' ')); else { toast('Saved'); adminMore(); } }); }
      $('advS').onclick = function () { postA({ action: 'adminSaveAdvance', targetEmail: $('advE').value, weekStart: $('advW').value, amount: $('advA').value, note: $('advN').value }); };
      $('evRS').onclick = function () { postA({ action: 'adminSaveEvRate', location: $('evL').value, rate: $('evR').value }); };
      $('evCS').onclick = function () { postA({ action: 'adminSaveEvCredit', targetEmail: $('evCE').value, amount: $('evCA').value }); };
      $('daSave').onclick = function () { postA({ action: 'adminSaveDaRate', targetEmail: $('daE').value || '*', state: $('daS').value, rate: $('daR').value }); };
      $('lgS').onclick = function () { postA({ action: 'adminSaveLodgeLimit', targetEmail: $('lgE').value || '*', limit: $('lgL').value }); };
      $('cbS').onclick = function () { postA({ action: 'adminSaveCompanyBooked', targetEmail: $('cbE').value, date: $('cbD').value, type: $('cbT').value, amount: $('cbA').value, payMode: $('cbP').value, details: $('cbN').value }); };
      if ($('blS')) $('blS').onclick = function () {
        if (!confirm('Archive this engineer history and revoke their link? Data is not deleted.')) return;
        postA({ action: 'adminBlockEmployee', targetEmail: $('blE').value, resignedOn: $('blD').value, reason: $('blR').value });
      };
      if ($('idcSt')) {
        var idcShow = function (x) { if (x && x.ok) $('idcSt').textContent = 'Status: Google check ' + x.idCheck + (x.reverifyAfter ? ' · re-verify forced since ' + x.reverifyAfter + ' IST' : ' · re-verify off'); else if (x) toast((x.errors || ['Failed']).join(' ')); };
        VenusAPI.post({ action: 'adminIdCheck', mode: 'status' }, { noPrompt: true }).then(idcShow).catch(function () {});
        $('idcF').onclick = function () { if (confirm('Every phone (including yours) must confirm its Google account again. Continue?')) VenusAPI.post({ action: 'adminIdCheck', mode: 'forceReverify' }).then(idcShow); };
        $('idcC').onclick = function () { VenusAPI.post({ action: 'adminIdCheck', mode: 'clearReverify' }).then(idcShow); };
      }
      if ($('rlGo')) $('rlGo').onclick = function () {
        postA({ action: 'adminSetRole', targetEmail: $('rlE').value, role: $('rlR').value, admin: $('rlA').value });
      };
      Array.prototype.forEach.call(document.querySelectorAll('.dev-ok'), function (b) {
        b.onclick = function () { postA({ action: 'adminApproveDevice', targetDeviceId: b.getAttribute('data-id') }); };
      });
      Array.prototype.forEach.call(document.querySelectorAll('.dev-no'), function (b) {
        b.onclick = function () { postA({ action: 'adminRevokeDevice', targetDeviceId: b.getAttribute('data-id') }); };
      });
    }).catch(function (e) { toast(e.message); });
  }

  function adminReports() {
    var month = (B.today || '').slice(0, 7);
    $('adminBody').innerHTML = '<div class="card"><h2>Reports</h2>' +
      '<label class="f"><span>Month</span><input id="rm" value="' + esc(month) + '"></label>' +
      '<button class="btn lime" id="rmonth" style="margin-top:12px">Month report (.xlsx)</button>' +
      '<button class="btn ghost" id="rbook" style="margin-top:8px">Full workbook (.xlsx)</button>' +
      '<label class="f" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="remail" style="width:auto;min-height:0"> Also email the owner (respects EMAIL_MODE=' + esc(B.settings.EMAIL_MODE) + ')</label>' +
      '<div id="rlink" class="hint"></div></div>';
    function show(res, label) {
      if (!res.ok) { toast((res.errors || []).join(' ')); return; }
      $('rlink').innerHTML = label + ': <a href="' + esc(res.xlsxUrl) + '" target="_blank">Download .xlsx</a>' +
        (res.emailed ? '<div>Email requested (mode: ' + esc(res.emailMode) + ').</div>' : '') +
        '<div>Open the link while signed in as iamramachandransvg@gmail.com.</div>';
    }
    $('rmonth').onclick = function () { VenusAPI.post({ action: 'adminMonthReport', month: $('rm').value, emailToOwner: $('remail').checked }).then(function (r) { show(r, 'Month report'); }); };
    $('rbook').onclick = function () { VenusAPI.post({ action: 'adminWorkbook', emailToOwner: $('remail').checked }).then(function (r) { show(r, 'Workbook'); }); };
  }

  // ======================= v11 UI: notifications, backdate/re-edit, justification, dashboard, places, overview =======================
  function small(btnCls) { return 'class="btn ' + btnCls + '" style="min-height:40px;padding:8px 12px;width:auto"'; }
  function downloadBlob(name, mime, data, isBase64) {
    var blob;
    if (isBase64) { var bin = atob(data), arr = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i); blob = new Blob([arr], { type: mime }); }
    else blob = new Blob([data], { type: mime });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function toCsv(headers, rows) {
    function q(v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
    return '\ufeff' + [headers].concat(rows).map(function (r) { return r.map(q).join(','); }).join('\r\n');
  }
  function barChart(items, opt) {
    opt = opt || {}; items = (items || []).slice(0, opt.max || 12);
    if (!items.length) return '<div class="hint">No data yet.</div>';
    var max = Math.max.apply(null, items.map(function (i) { return i.value || 0; })) || 1, rowH = 26, w = 320, h = items.length * rowH + 4;
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" class="chart" role="img">' + items.map(function (it, i) {
      var bw = Math.max(2, Math.round((it.value || 0) / max * 170)), y = i * rowH + 2;
      return '<text x="0" y="' + (y + 16) + '" font-size="11" fill="#334155">' + esc(String(it.label || it.key).slice(0, 18)) + '</text>' +
        '<rect x="110" y="' + (y + 4) + '" width="' + bw + '" height="16" rx="4" fill="' + (i === 0 && opt.highlight ? '#84cc16' : '#13315c') + '"></rect>' +
        '<text x="' + (114 + bw) + '" y="' + (y + 16) + '" font-size="11" fill="#0f172a">' + esc(inr(it.value)) + '</text>';
    }).join('') + '</svg>';
  }
  function lineChart(points) {
    points = points || [];
    if (points.length < 2) return '<div class="hint">' + (points.length ? esc(points[0].key) + ': ' + inr(points[0].value) : 'No data yet.') + '</div>';
    var w = 320, h = 140, pad = 24, max = Math.max.apply(null, points.map(function (p) { return p.value; })) || 1;
    var xy = points.map(function (p, i) { return [pad + i * (w - 2 * pad) / (points.length - 1), h - pad - (p.value / max) * (h - 2 * pad)]; });
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" class="chart" role="img"><polyline fill="none" stroke="#13315c" stroke-width="2.5" points="' +
      xy.map(function (a) { return a[0].toFixed(1) + ',' + a[1].toFixed(1); }).join(' ') + '"></polyline>' +
      xy.map(function (a, i) { return '<circle cx="' + a[0].toFixed(1) + '" cy="' + a[1].toFixed(1) + '" r="3" fill="#84cc16"><title>' + esc(points[i].key + ' ' + inr(points[i].value)) + '</title></circle>'; }).join('') +
      '<text x="' + pad + '" y="' + (h - 6) + '" font-size="10" fill="#64748b">' + esc(points[0].key) + '</text><text x="' + (w - pad) + '" y="' + (h - 6) + '" font-size="10" text-anchor="end" fill="#64748b">' + esc(points[points.length - 1].key) + '</text>' +
      '<text x="' + pad + '" y="12" font-size="10" fill="#64748b">max ' + esc(inr(max)) + '</text></svg>';
  }

  function v11HomeCards() {
    var out = '', unread = (B.notifications || []).filter(function (n) { return !n.read; });
    if (unread.length) out += '<div class="banner info"><b>🔔 ' + TE('new_msgs', { n: unread.length }) + '</b> — ' + esc(unread[0].title) + ' <button ' + small('navy') + ' id="goNotes">' + TE('open') + '</button></div>';
    var active = (B.backdates || []).filter(function (g) { return g.active; })[0];
    if (active) out += '<div class="banner trip"><b>' + TE('bd_allowed', { k: T(active.kind === 'REEDIT' ? 'kind_REEDIT' : 'kind_BACKDATE'), d: active.date }) + '</b><small style="color:#cbd5e1">' + TE('bd_until', { t: hhmm(active.expiresAt) }) + '</small><div style="margin-top:10px"><button class="btn lime" id="goBackdate">' + TE('bd_add') + '</button></div></div>';
    var needJ = (B.decisions || []).filter(function (d) { return (d.status === 'PARTIAL' || d.status === 'REJECTED') && !d.justification; });
    if (needJ.length) out += '<div class="banner bad"><b>' + esc(needJ[0].date) + ': ' + (needJ[0].status === 'REJECTED' ? TE('day_rejected') : TE('day_partial', { a: inr(needJ[0].minus) })) + '</b><br>' + TE('reason_x', { r: needJ[0].reason || '' }) + ' <button ' + small('navy') + ' id="goJustify">' + TE('add_justification') + '</button></div>';
    out += '<div class="card"><div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button ' + small('ghost') + ' id="goBdReq">' + TE('bd_request_btn', { u: (B.backdateUsed || []).length, l: B.backdateLimit || 3 }) + '</button>' +
      (B.isManager ? '<button ' + small('navy') + ' id="goDash">' + TE('mgr_dash') + '</button>' : '') +
      (B.canReviewPlaces ? '<button ' + small('ghost') + ' id="goPlaces">' + TE('freq_places') + '</button>' : '') +
      (B.employee.superAdmin ? '<button ' + small('ghost') + ' id="goSuper">' + TE('super_admin') + '</button>' : '') + '</div></div>';
    return out;
  }
  function bindV11Home() {
    var m = { goNotes: 'notes', goBackdate: 'backdate', goBdReq: 'backdate', goJustify: 'day', goDash: 'dash', goPlaces: 'places', goSuper: 'super' };
    Object.keys(m).forEach(function (id) { var el = $(id); if (el) el.onclick = function () { B._admBase = null; go(m[id]); }; });
  }

  // ======================= v19: notifications - tap opens the message (+ deep link), dismiss removes it =======================
  var DISMISS_KEY = 'venusDismissedNotes';
  function dismissedNotes() { try { return JSON.parse(localStorage.getItem(DISMISS_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function rememberDismissed(ids) {
    var d = dismissedNotes(); (ids || []).forEach(function (i) { d[i] = Date.now(); });
    var keys = Object.keys(d).sort(function (a, b) { return d[b] - d[a]; }).slice(0, 300), keep = {};
    keys.forEach(function (k) { keep[k] = d[k]; });
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify(keep)); } catch (e) {}
  }
  /** Client-side guard: a dismissed / read notification never reappears from a cached or stale bootstrap. */
  function filterDismissedNotes() {
    if (!B) return;
    var d = dismissedNotes();
    B.notifications = (B.notifications || []).filter(function (n) { return !n.read && !d[n.id]; });
  }
  function persistDismiss(ids) {
    rememberDismissed(ids);
    var body = { action: 'markNotificationsRead', ids: ids, clientId: 'nr-' + uuid() };
    if (!navigator.onLine) return VenusSync.enqueue('markNotificationsRead', body);
    return VenusAPI.post(body, { noPrompt: true, silentLoader: true }).then(function (r) {
      if (!(r && r.ok)) return VenusSync.enqueue('markNotificationsRead', body);
      return r;
    }).catch(function () { return VenusSync.enqueue('markNotificationsRead', body); });
  }
  /** Where a notification leads. Returns { route, label } or null (older notifications: text only). Role guard applied. */
  function noteTarget(n) {
    var e = (B && B.employee) || {}, team = !!(B && B.isManager) || !!e.superAdmin;
    var text = [n.title, n.body, n.ref].join(' ');
    var dm = /(20\d\d-\d\d-\d\d)/.exec(text), date = dm ? dm[1] : '';
    var kind = String(n.kind || '').toUpperCase();
    if (kind === 'BACKDATE_REQUEST') return e.superAdmin ? { route: 'sadmin/bd', label: 'note_open_backdates' } : null;
    if (kind === 'BACKDATE_GRANTED' || kind === 'BACKDATE_DENIED') return { route: 'backdate', label: 'note_open_backdate' };
    if (kind === 'TRIP_ROLLOVER') return { route: 'home', label: 'note_open_trip' };
    if (kind === 'JUSTIFICATION') return team ? { route: 'dash', label: 'note_open_dash' } : null;
    if (/^(ADMIN_ENTRY|DAY_REJECTED|DAY_PARTIAL|FINAL_DECISION|FLAG_REJECT|FLAG_PARTIAL)$/.test(kind) && date) return { route: 'brk/' + date, label: 'note_open_day' };
    if (date) return { route: 'brk/' + date, label: 'note_open_day' };
    return null;
  }
  function openNote(n) {
    // optimistic: remove from the list and update the badge straight away, persist read server-side (queued offline)
    B.notifications = (B.notifications || []).filter(function (x) { return x.id !== n.id; });
    persistDismiss([n.id]);
    var target = noteTarget(n);
    var allowed = target && !routeDenied(target.route, B);
    var old = document.getElementById('noteDetail'); if (old) old.remove();
    var box = document.createElement('div'); box.className = 'note-detail'; box.id = 'noteDetail';
    box.innerHTML = '<div class="panel"><h3 style="margin-top:0">' + esc(n.title) + '</h3><small class="hint">' + esc(n.at) + '</small>' +
      '<div style="white-space:pre-wrap;margin:10px 0">' + esc(n.body || '') + '</div>' +
      (allowed ? '<button class="btn lime" id="ndGo">' + TE(target.label) + '</button>' : '') +
      '<button class="btn ghost" id="ndClose" style="margin-top:8px">' + TE('close') + '</button></div>';
    document.body.appendChild(box);
    box.onclick = function (ev) { if (ev.target === box) box.remove(); };
    $('ndClose').onclick = function () { box.remove(); };
    if (allowed) $('ndGo').onclick = function () { box.remove(); go(target.route); };
    if (route === 'notes') viewNotes();
  }
  function viewNotes() {
    filterDismissedNotes();
    var rows = B.notifications || [];
    app.innerHTML = '<div class="card"><h2>' + TE('messages') + '</h2><div class="list">' + (rows.length ? rows.map(function (n) {
      return '<div class="item note-row" role="button" tabindex="0" data-note="' + esc(n.id) + '"><div style="flex:1"><b>🔵 ' + esc(n.title) + '</b><small>' + esc(n.at) + '</small><div style="white-space:pre-wrap;font-size:13px">' + esc(n.body) + '</div></div>' +
        '<button type="button" class="btn ghost" data-ndismiss="' + esc(n.id) + '" aria-label="' + esc(T('note_dismiss')) + '">✕</button></div>';
    }).join('') : '<div class="hint">' + TE('no_messages') + '</div>') + '</div>' +
      (rows.length ? '<button class="btn ghost" id="nRead" style="margin-top:10px">' + TE('note_dismiss_all') + '</button>' : '') + '</div>';
    app.onclick = function (ev) {
      var d = ev.target.closest('[data-ndismiss]');
      if (d) {
        var id = d.getAttribute('data-ndismiss');
        B.notifications = (B.notifications || []).filter(function (x) { return x.id !== id; });
        persistDismiss([id]); viewNotes(); return;
      }
      var row = ev.target.closest('[data-note]'); if (!row) return;
      var n = (B.notifications || []).filter(function (x) { return x.id === row.getAttribute('data-note'); })[0];
      if (n) openNote(n);
    };
    var all = $('nRead');
    if (all) all.onclick = function () {
      var ids = (B.notifications || []).map(function (x) { return x.id; });
      B.notifications = []; persistDismiss(ids); viewNotes();
    };
  }

  function viewBackdate() {
    var active = (B.backdates || []).filter(function (g) { return g.active; });
    var types = B.backdateTypes || ['Bike', 'Car', 'Auto', 'Taxi', 'Bus', 'Train', 'Flight'];
    var html = '';
    if (active.length) {
      var g = active[0];
      html += '<div class="card"><h2>' + TE('bd_entry_title', { d: g.date }) + '</h2><div class="hint">' + TE('bd_entry_hint', { t: g.expiresAt }) + '</div>' +
        '<label class="f"><span>' + TE('mode') + '</span><select id="bdMode">' + types.map(function (t) { return '<option value="' + esc(t) + '">' + esc(modeL(t)) + '</option>'; }).join('') + '</select></label>' +
        '<label class="f"><span>' + TE('from') + '</span><input id="bdFrom"></label><label class="f"><span>' + TE('to_site') + '</span><input id="bdTo" list="placeList"></label>' +
        '<div id="bdOdo"><label class="f"><span>' + TE('opening_km_lab') + '</span><input id="bdO" inputmode="numeric"></label><label class="f"><span>' + TE('closing_km_lab') + '</span><input id="bdC" inputmode="numeric"></label></div>' +
        '<div id="bdAmt" hidden><label class="f"><span>' + TE('amount_rs') + '</span><input id="bdA" inputmode="decimal"></label></div>' +
        (g.kind === 'REEDIT' ? '<label class="f"><span>' + TE('actual_time') + '</span><input id="bdT" placeholder="09:30"></label>' : '') +
        '<label class="f"><span>' + TE('notes') + '</span><input id="bdN"></label>' +
        '<button class="btn lime" id="bdSave" style="margin-top:10px">' + TE('bd_save') + '</button></div>';
    }
    html += '<div class="card"><h2>' + TE('bd_req_title') + '</h2><div class="hint">' + TE('bd_req_hint', { l: B.backdateLimit || 3, u: (B.backdateUsed || []).join(', ') || T('none') }) + '</div>' +
      '<label class="f"><span>' + TE('date') + '</span><input id="rqD" type="date"></label>' +
      '<label class="f"><span>' + TE('type') + '</span><select id="rqK"><option value="BACKDATE">' + TE('rq_backdate') + '</option><option value="REEDIT">' + TE('rq_reedit') + '</option></select></label>' +
      '<div id="rqRe" hidden><label class="f"><span>' + TE('missed_entries') + '</span><input id="rqM" inputmode="numeric" placeholder="3"></label>' +
      '<label class="f" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="rqS" style="width:auto;min-height:0"> ' + TE('whole_day') + '</label></div>' +
      '<label class="f"><span>' + TE('reason') + '</span><input id="rqR" placeholder="' + TE('reason_ph') + '"></label>' +
      '<button class="btn navy" id="rqGo" style="margin-top:10px">' + TE('send_request') + '</button></div>' +
      '<div class="card"><h2>' + TE('my_requests') + '</h2><div class="list">' + ((B.backdates || []).map(function (r) {
        return '<div class="item"><div><b>' + esc(r.date) + ' · ' + TE(r.kind === 'REEDIT' ? 'kind_REEDIT' : 'kind_BACKDATE') + '</b><small>' + esc(r.reason || '') + (r.note ? ' · ' + esc(r.note) : '') + '</small></div><span class="pill ' + (r.active ? 'ok' : r.status === 'DENIED' ? 'bad' : 'neutral') + '">' + esc(r.active ? T('open_now') : stL(r.status)) + '</span></div>';
      }).join('') || '<div class="hint">' + TE('none_dot') + '</div>') + '</div></div>' +
      '<datalist id="placeList">' + (B.places || []).map(function (p) { return '<option value="' + esc(p.name) + '">'; }).join('') + '</datalist>';
    app.innerHTML = html;
    $('rqK').onchange = function () { $('rqRe').hidden = this.value !== 'REEDIT'; };
    $('rqGo').onclick = function () {
      VenusAPI.post({ action: 'requestBackdate', date: $('rqD').value, kind: $('rqK').value, reason: $('rqR').value, missedCount: $('rqM').value, skippedDay: $('rqS').checked })
        .then(function (r) { toast(r.ok ? T('req_sent') : (r.errors || []).join('\n')); if (r.ok) boot(); });
    };
    if (active.length) {
      var paint = function () { var m = $('bdMode').value, bike = m === 'Bike' || m === 'Car'; $('bdOdo').hidden = !bike; $('bdAmt').hidden = bike; };
      $('bdMode').onchange = paint; paint();
      $('bdSave').onclick = function () {
        var body = { action: 'submitBackdated', clientId: uuid(), entry: { date: active[0].date, mode: $('bdMode').value, from: $('bdFrom').value, to: $('bdTo').value,
          openingOdo: $('bdO').value, closingOdo: $('bdC').value, amount: $('bdA').value, notes: $('bdN').value, adjustedTime: $('bdT') ? $('bdT').value : '' } };
        VenusAPI.post(body).then(function (r) { toast(r.ok ? T('saved_for', { a: inr(r.charge), d: r.date }) : (r.errors || []).join('\n')); if (r.ok) boot(); });
      };
    }
  }

  function decisionsHtml() {
    var ds = B.decisions || [];
    if (!ds.length) return '';
    return '<div class="card"><h2>' + TE('my_day_approvals') + '</h2><div class="list">' + ds.map(function (d) {
      var canJ = (d.status === 'PARTIAL' || d.status === 'REJECTED') && !d.justification;
      return '<div class="item" style="display:block"><div style="display:flex;justify-content:space-between"><b>' + esc(d.date) + ' · ' + inr(d.total) + '</b><span class="pill ' + (/APPROVED/.test(d.status) ? 'ok' : /REJECT|PARTIAL/.test(d.status) ? 'bad' : 'warn') + '">' + esc(stL(d.status)) + '</span></div>' +
        (d.reason ? '<small>' + TE('reason_x', { r: d.reason }) + (d.approvedAmount !== '' && d.approvedAmount != null ? ' · ' + TE('approved_minus', { a: inr(Number(d.approvedAmount)), m: inr(Number(d.minus) || 0) }) : '') + '</small>' : '') +
        (d.justification ? '<small>' + TE('my_justification', { j: d.justification }) + '</small>' : '') +
        (canJ ? '<label class="f"><span>' + TE('justification_lab') + '</span><input data-j="' + esc(d.id) + '"></label><button ' + small('navy') + ' data-js="' + esc(d.id) + '">' + TE('send_justification') + '</button>' : '') + '</div>';
    }).join('') + '</div></div>';
  }
  function bindDecisions() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-js]'), function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-js'), inp = document.querySelector('[data-j="' + id + '"]');
        VenusAPI.post({ action: 'justifyDay', submissionId: id, text: inp ? inp.value : '' }).then(function (r) { toast(r.ok ? T('sent_manager') : (r.errors || []).join(' ')); if (r.ok) boot(); });
      };
    });
  }

  // ---------- approvals with allowable / partial / reject (reason mandatory) / final after justification ----------
  /** v19.1: soft-flag chip for approvers (Bike/Car km + Petrol/EV same day). Admin screens are English. */
  function petrolKmChip(on, code) { return on ? '<div class="pk-chip" role="note">' + esc(code ? I.t('petrol_km_warn', null, code) : '⚠️ Bike/Car km + Petrol same day – check') + '</div>' : ''; }
  function approvalItem(x) {
    var pend = /^PENDING/.test(x.status), just = x.status === 'JUSTIFIED';
    var over = x.allowable != null && x.dayTotal != null && Number(x.allowable) < Number(x.dayTotal);
    return '<div class="item" data-apid="' + esc(x.id) + '" style="display:block"><div style="display:flex;justify-content:space-between"><div><b>' + esc(x.name) + '</b><small>' + esc(x.date) + ' · claimed ' + inr(x.dayTotal != null ? x.dayTotal : x.total) +
      (x.allowable != null ? ' · allowable ' + inr(x.allowable) + (over ? ' · <b style="color:#b91c1c">minus ' + inr(x.minusIfAllowable) + '</b>' : '') : '') + '</small></div>' +
      '<span class="pill ' + (/APPROVED/.test(x.status) ? 'ok' : /REJECT|PARTIAL/.test(x.status) ? 'bad' : 'warn') + '">' + esc(x.status) + '</span></div>' +
      '<div><a class="brk-ph" href="#brk/' + esc(x.date) + '/' + encodeURIComponent(x.email || '') + '" data-billday="1">🧾 bill</a></div>' + petrolKmChip(x.petrolWithKm) +
      (x.reason ? '<small>Reason: ' + esc(x.reason) + '</small>' : '') + (x.justification ? '<small>Justification: ' + esc(x.justification) + '</small>' : '') +
      (pend ? '<label class="f"><span>Reason (required for partial / reject)</span><input data-r="' + esc(x.id) + '"></label>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' + (over ? '' : '<button ' + small('lime') + ' data-d="approve" data-id="' + esc(x.id) + '">✓ Approve</button>') +
        '<button ' + small('navy') + ' data-d="partial" data-id="' + esc(x.id) + '">Approve allowable' + (x.allowable != null ? ' ' + inr(x.allowable) : '') + '</button>' +
        '<button ' + small('danger') + ' data-d="reject" data-id="' + esc(x.id) + '">✕ Reject (flag)</button></div>' : '') +
      (just ? '<label class="f"><span>Amount to approve (blank = full)</span><input data-fa="' + esc(x.id) + '" inputmode="decimal"></label><div style="display:flex;gap:6px;margin-top:6px">' +
        '<button ' + small('lime') + ' data-f="1" data-id="' + esc(x.id) + '">Accept justification</button><button ' + small('danger') + ' data-f="0" data-id="' + esc(x.id) + '">Not accepted</button></div>' : '') + '</div>';
  }
  /** v19: instant feedback for Approve / partial / Reject / final decision.
   *  - tapped button disabled + spinner at once, sibling buttons disabled (no double submit)
   *  - success: toast 'Approved ✓ <engineer>, <date>', item removed from the waiting list, counts updated, background refresh
   *  - failure: buttons restored + server error toast */
  function bindApprovalActions(root, after) {
    if (!root) return;
    root.onclick = function (e) {
      var b = e.target.closest('[data-d],[data-f]'); if (!b) return;
      if (b.disabled) return;
      var id = b.getAttribute('data-id');
      var item = root.querySelector('[data-apid="' + id + '"]');
      var name = item ? (item.querySelector('b') || {}).textContent || '' : '';
      var dm = item ? /(20\d\d-\d\d-\d\d)/.exec(item.textContent || '') : null, date = dm ? dm[1] : '';
      var group = Array.prototype.slice.call(root.querySelectorAll('[data-id="' + id + '"]'));
      var label = b.innerHTML;
      group.forEach(function (x) { x.disabled = true; });
      b.innerHTML = '<span class="spin"></span>' + label;
      var decision = b.hasAttribute('data-d') ? b.getAttribute('data-d') : (b.getAttribute('data-f') === '1' ? 'accept' : 'reject');
      var body;
      if (b.hasAttribute('data-d')) {
        var r = root.querySelector('[data-r="' + id + '"]');
        body = { action: 'decideDay', submissionId: id, decision: decision, reason: r ? r.value : '' };
      } else {
        var a = root.querySelector('[data-fa="' + id + '"]');
        body = { action: 'finalDecision', submissionId: id, accept: b.getAttribute('data-f') === '1', amount: a ? a.value : '' };
      }
      var restore = function () { group.forEach(function (x) { x.disabled = false; }); b.innerHTML = label; };
      VenusAPI.post(body).then(function (res) {
        if (!res || !res.ok) { restore(); toast(((res && res.errors) || ['Failed']).join(' ')); return; }
        var key = decision === 'approve' || decision === 'accept' ? 'appr_done_approved' : decision === 'partial' ? 'appr_done_partial' : 'appr_done_rejected';
        toast(T(key, { n: name, d: (res.date || date) }) + (res.minus ? ' · minus ' + inr(res.minus) : '') + (res.status === 'PENDING_ACCOUNTS' ? ' · ' + T('appr_to_accounts') : ''));
        if (item) {
          var card = item.parentNode;
          item.remove();
          var head = card && card.parentNode ? card.parentNode.querySelector('h2') : null;
          if (head && /Waiting for decision \(\d+\)/.test(head.textContent)) {
            var left = card.querySelectorAll('[data-apid]').length;
            head.textContent = head.textContent.replace(/\(\d+\)/, '(' + left + ')');
            if (!left) card.innerHTML = '<div class="hint">Nothing pending.</div>';
          }
        }
        if (after) setTimeout(function () { try { after(); } catch (x) {} }, 50);
      }).catch(function (err) { restore(); toast(err.message || 'Network error'); });
    };
  }

  // ---------- manager dashboard + engineer report ----------
  function viewDash() {
    var __tok = navToken();
    var parts = route.split('/'), sub = parts[1], email = decodeURIComponent(parts[2] || '');
    if (sub === 'eng' && email) return viewEngineer(email);
    host().innerHTML = '<div class="card"><h2>Manager dashboard</h2><div class="hint">Loading uploads…</div></div>';
    VenusAPI.post({ action: 'managerDashboard', from: B._dashFrom || '', to: B._dashTo || '' }).then(function (r) {
      if (isStale(__tok)) return;
      if (!r.ok) { host().innerHTML = '<div class="card"><div class="banner bad">' + esc((r.errors || []).join(' ')) + '</div></div>'; return; }
      host().innerHTML = '<div class="card"><h2>Manager dashboard</h2>' +
        '<div style="display:flex;gap:8px"><label class="f" style="flex:1"><span>From</span><input type="date" id="dF" value="' + esc(r.from) + '"></label><label class="f" style="flex:1"><span>To</span><input type="date" id="dT" value="' + esc(r.to) + '"></label></div>' +
        '<button ' + small('ghost') + ' id="dGo">Refresh</button></div>' +
        '<div class="card"><h2>Waiting for decision (' + r.approvals.length + ')</h2><div class="list" id="dAppr">' + (r.approvals.map(approvalItem).join('') || '<div class="hint">Nothing pending.</div>') + '</div></div>' +
        '<div class="card"><h2>Engineers</h2><div class="chips">' + r.engineers.map(function (e) { return '<button class="chip chip-av" data-eng="' + esc(e.email) + '">' + avatarHtml(e.name, e.email, (r.thumbs || {})[e.email], 26) + ' ' + esc(e.name) + '</button>'; }).join('') + '</div></div>' +
        '<div class="card"><h2>All uploads (' + r.uploads.length + (r.truncated ? '+' : '') + ')</h2><div class="list">' + r.uploads.map(function (u) {
          return '<div class="item"><div style="display:flex;gap:8px;align-items:flex-start">' + avatarHtml(u.name, u.email, (r.thumbs || {})[u.email], 30) + '<div><b>' + esc(u.name) + ' · ' + esc(u.type) + '</b><small>' + esc(u.date) + ' ' + esc(hhmm(u.at)) + ' · ' + esc([u.from, u.to].filter(Boolean).join(' → ')) +
            (u.source && u.source !== 'NORMAL' ? ' · <b>' + esc(u.source) + '</b>' : '') + (u.flags ? ' · ⚠ ' + esc(u.flags) : '') + (u.bill ? ' · <a href="' + esc(u.bill) + '" target="_blank">bill</a>' : '') + '</small>' + petrolKmChip(u.petrolWithKm) + '</div></div>' +
            '<div style="text-align:right"><b>' + inr(u.claim) + '</b><br><small>' + esc(u.payMode || '') + '</small><span class="pill">' + esc(u.status) + '</span></div></div>';
        }).join('') + '</div></div>';
      $('dGo').onclick = function () { B._dashFrom = $('dF').value; B._dashTo = $('dT').value; viewDash(); };
      Array.prototype.forEach.call(document.querySelectorAll('[data-eng]'), function (b) { b.onclick = function () { go('dash/eng/' + encodeURIComponent(b.getAttribute('data-eng'))); }; });
      bindApprovalActions($('dAppr'), viewDash);
    }).catch(function (e) { toast(e.message); });
  }

  function viewEngineer(email) {
    var month = B._engMonth || (B.today || '').slice(0, 7);
    host().innerHTML = '<div class="card"><h2>Engineer report</h2><div class="hint">Loading…</div></div>';
    VenusAPI.post({ action: 'engineerReport', targetEmail: email, month: month }).then(function (r) {
      if (!r.ok) { host().innerHTML = '<div class="card"><div class="banner bad">' + esc((r.errors || []).join(' ')) + '</div></div>'; return; }
      var total = r.breakdown.reduce(function (s, x) { return s + (Number(x[6]) || 0); }, 0);
      host().innerHTML = '<div class="card"><button ' + small('ghost') + ' id="eBack">← Dashboard</button><h2 style="margin-top:10px">' + esc(r.engineer.name) + ' · ' + esc(r.engineer.employeeId) + '</h2>' +
        '<label class="f"><span>Month (yyyy-MM or yyyy)</span><input id="eM" value="' + esc(r.month) + '"></label>' +
        '<div class="kpi"><div><b>' + inr(total) + '</b><span class="hint">Claims</span></div><div><b>' + r.days.length + '</b><span class="hint">Days</span></div><div><b>' + inr((r.money && r.money.advances && r.money.advances.balance) || 0) + '</b><span class="hint">Advance bal.</span></div></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button ' + small('lime') + ' id="eCsv">Excel (CSV)</button><button ' + small('navy') + ' id="ePdf">PDF</button>' +
        (r.fileUrl ? '<a ' + small('ghost') + ' href="' + esc(r.fileUrl) + '" target="_blank">Engineer Google Sheet (owner sign-in)</a>' : '') + '</div></div>' +
        '<div class="card"><h2>Per-date breakdown</h2><div class="list">' + (r.breakdown.map(function (x) {
          return '<div class="item"><div><b>' + esc(x[0]) + ' · ' + esc(x[1]) + '</b><small>' + esc([x[2], x[3]].filter(Boolean).join(' → ')) + (x[4] ? ' · ' + esc(x[4]) + ' km' : '') + (x[9] ? ' · ' + esc(x[9]) : '') + '</small></div><div style="text-align:right"><b>' + inr(x[6]) + '</b><br><small>' + esc(x[7]) + ' · ' + esc(x[8]) + '</small><br><button type="button" class="btn ghost brk-btn" data-brkd="' + esc(x[0]) + '">🧾 Day breakdown</button></div></div>';
        }).join('') || '<div class="hint">No entries.</div>') + '</div></div>';
      $('eBack').onclick = function () { go('dash'); };
      Array.prototype.forEach.call(host().querySelectorAll('[data-brkd]'), function (b) { b.onclick = function () { pressed(b); go('brk/' + b.getAttribute('data-brkd') + '/' + encodeURIComponent(email)); }; });
      $('eM').onchange = function () { B._engMonth = this.value; viewEngineer(email); };
      $('eCsv').onclick = function () { downloadBlob('Venus-' + r.engineer.name.replace(/\W+/g, '_') + '-' + r.month + '.csv', 'text/csv;charset=utf-8', toCsv(r.headers, r.breakdown)); };
      $('ePdf').onclick = function () {
        toast('Building PDF…');
        VenusAPI.post({ action: 'engineerPdf', targetEmail: email, month: r.month }).then(function (p) { if (!p.ok) { toast((p.errors || []).join(' ')); return; } downloadBlob(p.name, p.mime, p.base64, true); });
      };
    }).catch(function (e) { toast(e.message); });
  }

  // ---------- frequent places (manager GST review) ----------
  function viewPlaces() {
    var __tok = navToken();
    pageLoading(host());
    VenusAPI.post({ action: 'listPlaces' }).then(function (r) {
      if (isStale(__tok)) return;
      if (!r.ok) { host().innerHTML = '<div class="card"><div class="banner bad">' + esc((r.errors || []).join(' ')) + '</div></div>'; return; }
      host().innerHTML = '<div class="card"><h2>Frequent places</h2><div class="hint">Saved automatically from engineer entries. Check the GST number/details and approve. No super-admin step.</div></div>' +
        r.places.map(function (p) {
          return '<div class="card"><div style="display:flex;justify-content:space-between"><b>' + esc(p.name) + '</b><span class="pill ' + (p.status === 'APPROVED' ? 'ok' : p.status === 'REJECTED' ? 'bad' : 'warn') + '">' + esc(p.status) + ' · ' + p.count + '×</span></div>' +
            '<small class="hint">Last: ' + esc(p.lastEngineer || '') + ' ' + esc(p.lastSeen || '') + '</small>' +
            '<label class="f"><span>GST number</span><input data-g="' + esc(p.id) + '" value="' + esc(p.gst || '') + '" placeholder="33ABCDE1234F1Z5"></label>' +
            '<label class="f"><span>GST details / legal name</span><input data-gd="' + esc(p.id) + '" value="' + esc(p.gstDetails || '') + '"></label>' +
            '<label class="f"><span>Address</span><input data-ad="' + esc(p.id) + '" value="' + esc(p.address || '') + '"></label>' +
            '<div style="display:flex;gap:6px;margin-top:8px"><button ' + small('lime') + ' data-pv="APPROVED" data-id="' + esc(p.id) + '">Approve</button><button ' + small('danger') + ' data-pv="REJECTED" data-id="' + esc(p.id) + '">Not a real place</button></div></div>';
        }).join('') || '<div class="card hint">No places yet.</div>';
      app.onclick = function (e) {
        var b = e.target.closest('[data-pv]'); if (!b) return;
        var id = b.getAttribute('data-id'), v = function (a) { var el = app.querySelector('[' + a + '="' + id + '"]'); return el ? el.value : ''; };
        VenusAPI.post({ action: 'reviewPlace', id: id, status: b.getAttribute('data-pv'), gst: v('data-g'), gstDetails: v('data-gd'), address: v('data-ad') })
          .then(function (res) { toast(res.ok ? res.status : (res.errors || []).join(' ')); if (res.ok) { app.onclick = null; viewPlaces(); } });
      };
    }).catch(function (e) { toast(e.message); });
  }

  // ---------- super admin: company-booked tickets + reject/flag alerts ----------
  function viewSuper() {
    var __tok = navToken();
    pageLoading(host());
    VenusAPI.post({ action: 'superCompanyBooked' }).then(function (r) {
      if (isStale(__tok)) return;
      if (!r.ok) { host().innerHTML = '<div class="card"><div class="banner bad">' + esc((r.errors || []).join(' ')) + '</div></div>'; return; }
      var months = Object.keys(r.byMonth).sort().map(function (k) { return { key: k, value: r.byMonth[k] }; });
      var types = Object.keys(r.byType).map(function (k) { return { key: k, value: r.byType[k] }; }).sort(function (a, b) { return b.value - a.value; });
      host().innerHTML = '<div class="card"><h2>Super admin · company-booked tickets</h2><div class="hint">Counted in totals, blocked from engineer claims. Add new tickets in Admin → Advances, EV, …, company tickets.</div>' +
        '<h3>By month</h3>' + barChart(months) + '<h3>By type</h3>' + barChart(types) +
        '<button ' + small('lime') + ' id="cbCsv" style="margin-top:8px">Excel (CSV)</button></div>' +
        '<div class="card"><h2>Tickets</h2><div class="list">' + (r.rows.map(function (x) {
          return '<div class="item"><div><b>' + esc(x.name) + ' · ' + esc(x.type) + '</b><small>' + esc(x.date) + ' · ' + esc(x.payMode) + ' · ' + esc(x.details || '') + ' · by ' + esc(x.by || '') + '</small></div><div><b>' + inr(x.amount) + '</b><br><span class="pill">COMPANY BOOKED</span></div></div>';
        }).join('') || '<div class="hint">None yet.</div>') + '</div></div>' +
        '<div class="card"><h2>Rejections & flags (only these reach the super admin)</h2><div class="list">' + (r.flags.map(function (n) {
          return '<div class="item"><div><b>' + esc(n.title) + '</b><small>' + esc(n.at) + '</small><div style="font-size:13px;white-space:pre-wrap">' + esc(n.body) + '</div></div></div>';
        }).join('') || '<div class="hint">No rejections or flags.</div>') + '</div></div>';
      $('cbCsv').onclick = function () {
        downloadBlob('Venus-company-booked.csv', 'text/csv;charset=utf-8', toCsv(['Date', 'Employee', 'Employee ID', 'Type', 'Amount', 'Pay mode', 'Details', 'By', 'Status'],
          r.rows.map(function (x) { return [x.date, x.name, x.employeeId, x.type, x.amount, x.payMode, x.details, x.by, x.status]; })));
      };
    }).catch(function (e) { toast(e.message); });
  }

  // ---------- admin: overview infographic, backdate requests, admin entry, engineer files ----------
  function adminOverview() {
    var y = (B.today || '').slice(0, 4);
    $('adminBody').innerHTML = '<div class="card"><h2>All employees overview</h2><div class="hint">Loading…</div></div>';
    VenusAPI.post({ action: 'adminOverview', from: B._ovFrom || (y + '-01-01'), to: B._ovTo || B.today }).then(function (r) {
      if (!r.ok) { toast((r.errors || []).join(' ')); return; }
      $('adminBody').innerHTML = '<div class="card"><h2>All employees overview</h2>' +
        '<div style="display:flex;gap:8px"><label class="f" style="flex:1"><span>From</span><input type="date" id="oF" value="' + esc(r.from) + '"></label><label class="f" style="flex:1"><span>To</span><input type="date" id="oT" value="' + esc(r.to) + '"></label></div>' +
        '<button ' + small('ghost') + ' id="oGo">Refresh</button>' +
        '<div class="kpi"><div><b>' + inr(r.total) + '</b><span class="hint">Claims</span></div><div><b>' + inr(r.companyPaid) + '</b><span class="hint">Company-paid lines</span></div><div><b>' + inr(r.companyBooked) + '</b><span class="hint">Company-booked</span></div></div>' +
        (r.highest ? '<div class="banner info" style="margin-top:10px">🏆 Highest spender: <b>' + esc(r.highest.name) + '</b> — ' + inr(r.highest.claims) + '</div>' : '') + '</div>' +
        '<div class="card"><h2>Totals by mode</h2>' + barChart(r.byMode) + '</div>' +
        '<div class="card"><h2>Engineers</h2><div class="list">' + r.byEmployee.map(function (e) { return '<div class="item"><div style="display:flex;gap:8px;align-items:center">' + avatarHtml(e.name, e.email, (r.thumbs || {})[e.email], 32) + '<b>' + esc(e.name) + '</b></div><b>' + inr(e.claims) + '</b></div>'; }).join('') + '</div></div>' +
        '<div class="card"><h2>Spend per engineer</h2>' + barChart(r.byEmployee.map(function (e) { return { key: e.name, value: e.claims }; }), { max: 25, highlight: true }) + '</div>' +
        '<div class="card"><h2>Daily trend (last 60 days in range)</h2>' + lineChart(r.daily) + '</div>' +
        '<div class="card"><h2>Monthly trend</h2>' + barChart(r.monthly, { max: 24 }) + '</div>';
      $('oGo').onclick = function () { B._ovFrom = $('oF').value; B._ovTo = $('oT').value; adminOverview(); };
    }).catch(function (e) { toast(e.message); });
  }

  function adminBackdates() {
    var __tok = navToken();
    pageLoading($('adminBody'));
    VenusAPI.post({ action: 'adminBackdateList' }).then(function (r) {
      if (isStale(__tok)) return;
      var canGrant = !!r.canGrant; // v17: only Ramachandran (Super Admin) grants or denies; managers see the status
      $('adminBody').innerHTML = '<div class="card"><h2>Backdate / re-edit requests</h2><div class="hint">' + (canGrant ? 'Grant a 1–60 minute window. Max 3 days per engineer per month (checked again on grant). A day is locked after midnight (IST): only you approve a backdate or re-edit, per engineer.' : 'View only: a day is locked after midnight (IST). Only Ramachandran (Super Admin) approves a backdate or re-edit — you can see the request status here.') + '</div><div class="list" id="bdl">' +
        ((r.rows || []).map(function (x) {
          var open = String(x.status).toUpperCase() === 'REQUESTED';
          return '<div class="item" style="display:block"><div style="display:flex;justify-content:space-between"><b>' + esc(x.name) + ' · ' + esc(x.date) + ' · ' + esc(x.kind) + '</b><span class="pill ' + (open ? 'warn' : 'neutral') + '">' + esc(x.status) + '</span></div>' +
            '<small>' + esc(x.reason || '') + ' · used this month ' + x.usedThisMonth + '/3' + (x.expiresAt ? ' · until ' + esc(x.expiresAt) : '') + '</small>' +
            (open && canGrant ? '<div style="display:flex;gap:6px;align-items:center;margin-top:6px"><input data-min="' + esc(x.id) + '" inputmode="numeric" value="15" style="width:70px"> min <button ' + small('lime') + ' data-g="' + esc(x.id) + '">Grant</button><button ' + small('danger') + ' data-x="' + esc(x.id) + '">Deny</button></div>' : '') + '</div>';
        }).join('') || '<div class="hint">No requests.</div>') + '</div></div>' +
        (canGrant ? '<div class="card"><h2>Grant directly</h2><label class="f"><span>Engineer email</span><input id="gE"></label><label class="f"><span>Date</span><input id="gD" type="date"></label>' +
        '<label class="f"><span>Minutes (1–60)</span><input id="gM" value="15" inputmode="numeric"></label><button class="btn navy" id="gGo" style="margin-top:8px">Grant window</button></div>' : '');
      $('bdl').onclick = function (e) {
        var g = e.target.closest('[data-g]'), x = e.target.closest('[data-x]');
        if (g) { var id = g.getAttribute('data-g'); VenusAPI.post({ action: 'adminGrantBackdate', id: id, minutes: Number(document.querySelector('[data-min="' + id + '"]').value) }).then(function (res) { toast(res.ok ? 'Open until ' + res.expiresAt : (res.errors || []).join(' ')); adminBackdates(); }); }
        if (x) { var note = prompt('Reason for denying?') || ''; VenusAPI.post({ action: 'adminDenyBackdate', id: x.getAttribute('data-x'), note: note }).then(function () { adminBackdates(); }); }
      };
      if ($('gGo')) $('gGo').onclick = function () { VenusAPI.post({ action: 'adminGrantBackdate', targetEmail: $('gE').value, date: $('gD').value, minutes: Number($('gM').value) }).then(function (res) { toast(res.ok ? 'Open until ' + res.expiresAt : (res.errors || []).join(' ')); adminBackdates(); }); };
    });
  }

  // ======================= v19: Company-booked tickets (Service Manager: own team; Accounts + Super Admin: everyone) =======================
  function adminTickets() {
    var body = $('adminBody');
    body.innerHTML = '<div class="card"><h2>Company-booked tickets</h2><div class="hint">Bus / Train / Flight booked by the office. The charge is split evenly between the engineers (any remainder on the first person) as company-paid lines that cannot be claimed. ' +
      'Changing the engineers re-splits the same lines (no duplicates). Every create / edit / cancel is written to the Audit Log.</div>' +
      '<button class="btn lime" id="tkNew" style="margin-top:8px">+ New ticket</button><div id="tkForm"></div></div><div class="card"><h2>Tickets</h2><div id="tkList" class="list"><div class="hint">Loading…</div></div></div>';
    var people = null, peopleP = VenusAPI.post({ action: 'ticketPeople' }).then(function (r) { people = (r && r.ok && r.people) || []; return people; }).catch(function () { people = []; return people; });
    var list = [];
    var load = function () {
      var tok = navToken();
      VenusAPI.post({ action: 'ticketList' }).then(function (r) {
        if (isStale(tok)) return;
        var el = $('tkList'); if (!el) return;
        if (!r || !r.ok) { el.innerHTML = '<div class="hint">' + esc((r && r.errors || ['Could not load tickets']).join(' ')) + '</div>'; return; }
        list = r.tickets || [];
        el.innerHTML = list.length ? list.map(function (k) {
          var off = String(k.status).toUpperCase() === 'CANCELLED';
          return '<div class="item" style="display:block"><div style="display:flex;justify-content:space-between;gap:8px"><b>' + esc(k.mode) + ' · ' + esc(k.from || '—') + ' → ' + esc(k.to || '—') + '</b><span class="pill ' + (off ? 'bad' : 'ok') + '">' + esc(k.status) + '</span></div>' +
            '<small>' + esc(k.date) + ' · ' + inr(k.total) + (k.pnr ? ' · PNR ' + esc(k.pnr) : '') + ' · ' + esc(k.bookedByLabel || '') + (k.claimedBy ? ' · claimed by ' + esc(k.claimedBy) : '') + '</small>' +
            '<small>' + (k.passengers || []).map(function (x) { return esc(x.name) + ' ' + inr(x.share); }).join(' · ') + '</small>' +
            (k.file ? '<div><a class="brk-ph" href="' + esc(k.file) + '" target="_blank" rel="noopener">🎫 ticket file</a></div>' : '') +
            (off ? '' : '<div style="display:flex;gap:6px;margin-top:6px"><button class="btn navy sm" data-tke="' + esc(k.id) + '">Edit</button><button class="btn danger sm" data-tkx="' + esc(k.id) + '">Cancel ticket</button></div>') + '</div>';
        }).join('') : '<div class="hint">No tickets yet.</div>';
      }).catch(function () { var el = $('tkList'); if (el) el.innerHTML = '<div class="hint">Could not load tickets (offline?).</div>'; });
    };
    var form = function (k) {
      k = k || { mode: 'Bus', date: B.today, from: '', to: '', total: '', pnr: '', passengers: [] };
      var picked = (k.passengers || []).map(function (x) { return x.employeeId || x.email; });
      var file = null;
      $('tkForm').innerHTML = '<div class="tk-form"><h3>' + (k.id ? 'Edit ticket ' + esc(k.id) : 'New ticket') + '</h3>' +
        '<div class="row"><label class="f"><span>Mode</span><select id="tkM">' + ['Bus', 'Train', 'Flight'].map(function (m) { return '<option' + (m === k.mode ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select></label>' +
        '<label class="f"><span>Date</span><input id="tkD" type="date" value="' + esc(k.date || '') + '"></label></div>' +
        '<div class="row"><label class="f"><span>From</span><input id="tkF" value="' + esc(k.from || '') + '"></label><label class="f"><span>To</span><input id="tkT" value="' + esc(k.to || '') + '"></label></div>' +
        '<div class="row"><label class="f"><span>Charges ₹ (total)</span><input id="tkA" inputmode="decimal" value="' + esc(k.total || '') + '"></label><label class="f"><span>PNR (optional)</span><input id="tkP" value="' + esc(k.pnr || '') + '"></label></div>' +
        '<label class="f"><span>Ticket file (optional, image or PDF)</span><input id="tkFile" type="file" accept="image/*,application/pdf"></label><div class="hint" id="tkFileHint"></div>' +
        '<div class="lab">Engineers</div><input id="tkQ" placeholder="Search name" autocomplete="off"><div class="hint" id="tkPicked"></div><div id="tkPeople" class="share-list"><div class="hint">Loading…</div></div>' +
        '<div class="hint" id="tkSplit"></div>' +
        '<div style="display:flex;gap:6px;margin-top:10px"><button class="btn lime" id="tkSave">' + (k.id ? 'Save changes' : 'Save ticket') + '</button><button class="btn ghost" id="tkClose">Close</button></div></div>';
      var split = function () {
        var n = picked.length, tot = Number(String($('tkA').value || '').replace(/,/g, '')) || 0;
        if (!n || !tot) { $('tkSplit').textContent = ''; return; }
        var base = Math.floor(tot * 100 / n) / 100, first = Math.round((tot - base * (n - 1)) * 100) / 100;
        $('tkSplit').textContent = 'Split: ' + (n > 1 ? inr(first) + ' (first) + ' + (n - 1) + ' × ' + inr(base) : inr(tot));
      };
      var paintPeople = function () {
        var q = ($('tkQ').value || '').toLowerCase();
        $('tkPeople').innerHTML = (people || []).filter(function (p) { return !q || String(p.name).toLowerCase().indexOf(q) >= 0 || String(p.employeeId).toLowerCase().indexOf(q) >= 0; }).slice(0, 80).map(function (p) {
          var id = p.employeeId || p.email;
          return '<label><input type="checkbox" data-tkp="' + esc(id) + '"' + (picked.indexOf(id) >= 0 ? ' checked' : '') + '> ' + esc(p.name) + ' <small class="hint">' + esc(p.employeeId || '') + '</small></label>';
        }).join('') || '<div class="hint">No engineers in your scope.</div>';
        $('tkPicked').textContent = picked.length + ' selected';
        split();
      };
      peopleP.then(paintPeople);
      $('tkQ').oninput = paintPeople; $('tkA').oninput = split;
      $('tkPeople').onchange = function (ev) {
        var id = ev.target && ev.target.getAttribute('data-tkp'); if (!id) return;
        if (ev.target.checked) { if (picked.indexOf(id) < 0) picked.push(id); } else picked = picked.filter(function (x) { return x !== id; });
        $('tkPicked').textContent = picked.length + ' selected'; split();
      };
      $('tkFile').onchange = function () {
        var f = this.files[0]; if (!f) return;
        if (!/^image\//.test(f.type) && f.type !== 'application/pdf') { toast('Image or PDF only'); this.value = ''; return; }
        if (f.type === 'application/pdf' && f.size > 5 * 1024 * 1024) { toast('PDF max 5 MB'); this.value = ''; return; }
        var rd = new FileReader();
        rd.onload = function () {
          $('tkFileHint').textContent = 'Uploading…';
          VenusAPI.post({ action: 'uploadAttachment', dataUrl: rd.result, name: f.name, date: $('tkD').value, clientId: 'tkf-' + uuid() }).then(function (r) {
            if (r && r.ok) { file = { url: r.url, id: r.id }; $('tkFileHint').textContent = '✓ ' + f.name; } else $('tkFileHint').textContent = (r && r.errors || ['Upload failed']).join(' ');
          }).catch(function () { $('tkFileHint').textContent = 'Upload failed (offline?)'; });
        };
        rd.readAsDataURL(f);
      };
      $('tkClose').onclick = function () { $('tkForm').innerHTML = ''; };
      $('tkSave').onclick = function () {
        var btn = this; btn.disabled = true;
        var req = { action: k.id ? 'ticketEdit' : 'ticketSave', id: k.id, mode: $('tkM').value, date: $('tkD').value, from: $('tkF').value, to: $('tkT').value,
          total: $('tkA').value, pnr: $('tkP').value, ticketFile: file, passengers: picked.slice() };
        VenusAPI.post(req).then(function (r) {
          btn.disabled = false;
          if (r && r.ok) { toast('Ticket saved · ' + (r.ticket && r.ticket.shares ? r.ticket.shares.map(inr).join(' / ') : '')); $('tkForm').innerHTML = ''; load(); }
          else toast((r && r.errors || ['Not saved']).join(' '));
        }).catch(function (e) { btn.disabled = false; toast(e.message); });
      };
    };
    $('tkNew').onclick = function () { form(null); };
    $('tkList').onclick = function (ev) {
      var e = ev.target.closest('[data-tke]'), x = ev.target.closest('[data-tkx]');
      if (e) { var k = list.filter(function (t) { return t.id === e.getAttribute('data-tke'); })[0]; if (k) { form(k); reveal($('tkForm')); } }
      if (x && confirm('Cancel this ticket? Its company-paid lines are marked CANCELLED (nothing is deleted).')) {
        VenusAPI.post({ action: 'ticketCancel', id: x.getAttribute('data-tkx') }).then(function (r) { toast(r && r.ok ? 'Ticket cancelled' : (r && r.errors || ['Not cancelled']).join(' ')); load(); });
      }
    };
    load();
  }

  // ======================= v19: DA rates (per state) - Service Manager Admin level, audited, Super Admin notified =======================
  function adminDaRates() {
    var body = $('adminBody');
    var stOpts = (B.states || []).map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('');
    body.innerHTML = '<div class="card"><h2>DA rates (per state)</h2><div class="hint">One fixed DA amount per engineer per day for each state. Engineers cannot change it. ' +
      '<b>This rate applies company-wide (every engineer working in that state).</b> Every change is in the Audit Log (old → new) and the Super Admin is notified.</div>' +
      '<div class="row"><label class="f"><span>State / UT</span><select id="daSt"><option value="">Choose state</option>' + stOpts + '</select></label><label class="f"><span>Rate ₹ per day</span><input id="daRt" inputmode="decimal"></label></div>' +
      '<label class="f"><span>Note (optional)</span><input id="daNt"></label><button class="btn lime" id="daSave" style="margin-top:8px">Save DA rate</button></div>' +
      '<div class="card"><h2>Current rates</h2><div id="daList" class="list"><div class="hint">Loading…</div></div></div>';
    var load = function () {
      var tok = navToken();
      VenusAPI.post({ action: 'adminDaRates' }).then(function (r) {
        if (isStale(tok)) return;
        var el = $('daList'); if (!el) return;
        if (!r || !r.ok) { el.innerHTML = '<div class="hint">' + esc((r && r.errors || ['Could not load']).join(' ')) + '</div>'; return; }
        var rows = (r.rows || []).filter(function (x) { return !x.email || x.email === '*'; });
        var others = (r.rows || []).length - rows.length;
        el.innerHTML = (rows.length ? rows.map(function (x) {
          return '<div class="item"><div><b>' + esc(x.state === '*' || !x.state ? 'All states (default)' : x.state) + '</b><small>' + esc(x.by || '') + (x.at ? ' · ' + esc(x.at) + ' IST' : '') + (x.notes ? ' · ' + esc(x.notes) : '') + '</small></div><b>' + inr(x.rate) + '</b></div>';
        }).join('') : '<div class="hint">No state rates yet.</div>') + (others ? '<div class="hint">+ ' + others + ' per-engineer override(s) set by the Super Admin.</div>' : '');
      }).catch(function () { var el = $('daList'); if (el) el.innerHTML = '<div class="hint">Could not load (offline?).</div>'; });
    };
    $('daRt').oninput = function () { var v = T19 ? T19.numbersOnly(this.value) : this.value; if (v !== this.value) this.value = v; };
    $('daSave').onclick = function () {
      var st = $('daSt').value, rt = $('daRt').value;
      if (!st || !rt) { toast('Choose the state and enter the rate'); return; }
      if (!confirm('Set DA for ' + st + ' to ₹' + rt + ' per day for EVERY engineer? The Super Admin will be notified.')) return;
      VenusAPI.post({ action: 'adminSaveDaRate', state: st, rate: rt, targetEmail: '*', notes: $('daNt').value }).then(function (r) {
        toast(r && r.ok ? 'DA for ' + st + ': ' + (r.old === '' ? '(none)' : inr(r.old)) + ' → ' + inr(r.new) : (r && r.errors || ['Not saved']).join(' '));
        load();
      });
    };
    load();
  }

  function adminEntry() {
    var types = ['Bike', 'Car', 'Auto', 'Taxi', 'Bus', 'Train', 'Flight', 'Petrol', 'EV Charging', 'Lodge', 'DA', 'Other']; // v19: no Extras / Food
    $('adminBody').innerHTML = '<div class="card"><h2>Admin entry (flagged ADMIN ENTRY)</h2><div class="hint">Enter from the details the engineer sent. Only admins / super admin can add a forgotten bill.</div>' +
      '<label class="f"><span>Engineer email</span><input id="aeE"></label><label class="f"><span>Date</span><input id="aeD" type="date"></label>' +
      '<label class="f"><span>Type</span><select id="aeT">' + types.map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select></label>' +
      '<label class="f"><span>From</span><input id="aeF"></label><label class="f"><span>To</span><input id="aeTo"></label>' +
      '<div id="aeOdo"><label class="f"><span>Opening KM</span><input id="aeO" inputmode="numeric"></label><label class="f"><span>Closing KM</span><input id="aeC" inputmode="numeric"></label></div>' +
      '<div id="aeAmt" hidden><label class="f"><span>Amount ₹</span><input id="aeA" inputmode="decimal"></label></div>' +
      '<label class="f"><span>Pay mode</span><select id="aeP"><option>Own money</option><option>Company cash</option><option>Company credit card</option></select></label>' +
      '<label class="f"><span>Bill link (Drive URL, optional)</span><input id="aeB"></label>' +
      '<label class="f"><span>Details</span><input id="aeN"></label>' +
      '<label class="f" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="aeFB" style="width:auto;min-height:0"> Forgotten bill</label>' +
      '<button class="btn lime" id="aeGo" style="margin-top:10px">Save admin entry</button></div>';
    var paint = function () { var t = $('aeT').value, bike = t === 'Bike' || t === 'Car'; $('aeOdo').hidden = !bike; $('aeAmt').hidden = bike; };
    $('aeT').onchange = paint; paint();
    $('aeGo').onclick = function () {
      VenusAPI.post({ action: 'adminAddEntry', targetEmail: $('aeE').value, date: $('aeD').value, type: $('aeT').value, from: $('aeF').value, to: $('aeTo').value,
        openingOdo: $('aeO').value, closingOdo: $('aeC').value, amount: $('aeA').value, payMode: $('aeP').value, billUrl: $('aeB').value, details: $('aeN').value, forgottenBill: $('aeFB').checked })
        .then(function (r) { toast(r.ok ? r.kind + ' saved ' + inr(r.amount) : (r.errors || []).join(' ')); });
    };
  }

  function adminFiles() {
    $('adminBody').innerHTML = '<div class="card"><h2>One Google Sheet per engineer</h2><div class="hint">Files live in “Venus Engineer Files” in iamramachandransvg@gmail.com’s Drive and are NOT shared. Page 1 = every entry this year; page 2 = per-date breakdown. Refreshed nightly at day close and when an engineer is added.</div>' +
      '<button class="btn lime" id="fSync" style="margin-top:10px">Create / refresh all files now</button><div id="fOut" class="list"></div></div>';
    $('fSync').onclick = function () {
      toast('Working… this can take a minute');
      VenusAPI.post({ action: 'adminSyncEngineerFiles' }).then(function (r) {
        if (!r.ok) { toast((r.errors || []).join(' ')); return; }
        $('fOut').innerHTML = '<div class="hint">Folder: <a href="' + esc(r.folderUrl) + '" target="_blank">open (owner sign-in)</a>' + (r.partial ? ' · partial, run again' : '') + '</div>' +
          r.files.map(function (f) { return '<div class="item"><div><b>' + esc(f.name) + '</b></div><a href="' + esc(f.url) + '" target="_blank">open</a></div>'; }).join('') +
          r.errors.map(function (x) { return '<div class="banner bad">' + esc(x) + '</div>'; }).join('');
      });
    };
  }

  // ---------- photos: live getUserMedia only; file picker is a flagged fallback ----------
  function takePhoto(kind) {
    if (window.VenusCamera) {
      VenusCamera.take(function (dataUrl, metrics, source) {
        ingestDataUrl(dataUrl, kind, { exifTime: '', fileTime: istNow(), photoSource: source, clarity: metrics });
      }, function () {
        toast(T('cam_unavailable'));
        fallbackFile(kind);
      });
    } else fallbackFile(kind);
  }
  function fallbackFile(kind) {
    var id = kind === 'open' ? 'fileOpen' : kind === 'close' ? 'fileClose' : 'fileBill';
    var el = $(id); if (el) el.click(); else toast(T('cam_none'));
  }
  function ingestFile(file, kind, source) {
    var reader = new FileReader();
    reader.onload = function () {
      var url = reader.result;
      var meta = { exifTime: '', fileTime: file.lastModified ? new Date(file.lastModified + 330 * 60000).toISOString().slice(0, 19).replace('T', ' ') : istNow(), photoSource: source || (window.VenusCamera && VenusCamera.flagFallback()) || 'file-fallback' };
      if (window.VenusCamera) {
        VenusCamera.metricsFromDataUrl(url, function (m) {
          if (!m.ok && !m.skipped) { toast(T('photo_unclear', { r: clarityL(m.reasons) })); return; }
          meta.clarity = m;
          ingestDataUrl(url, kind, meta);
        });
      } else ingestDataUrl(url, kind, meta);
    };
    reader.readAsDataURL(file);
  }
  function ingestDataUrl(dataUrl, kind, meta) {
    // resize
    var img = new Image();
    img.onload = function () {
      var max = PHOTO_MAX_PX, k = Math.min(1, max / Math.max(img.width, img.height)); // v12: compress for Drive (~1280 px, JPEG 0.7)
      var c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      var resized = c.toDataURL('image/jpeg', PHOTO_JPEG_Q);
      var t = document.createElement('canvas'); var tk = 120 / Math.max(c.width, c.height); t.width = Math.max(1, Math.round(c.width * tk)); t.height = Math.max(1, Math.round(c.height * tk));
      t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
      var thumb = t.toDataURL('image/jpeg', 0.7);
      var slot = kind === 'open' ? 'openingPhoto' : kind === 'close' ? 'closingPhoto' : 'billPhoto';
      draft[slot] = { dataUrl: resized, thumb: thumb, uploading: true, meta: meta };
      renderThumbs();
      var date = (draft.capturedAt || B.today || '').slice(0, 10);
      sendOrQueue('uploadPhoto', { action: 'uploadPhoto', kind: kind === 'open' ? 'odo_open' : kind === 'close' ? 'odo_close' : 'bill', dataUrl: resized, date: date, meta: meta, clientId: 'ph-' + uuid() })
        .then(function (res) {
          var r = res.result || res;
          if (r && r.url) {
            draft[slot] = Object.assign(draft[slot], { url: r.url, id: r.id, captureTime: r.captureTime, check: r.check, uploading: false, photoSource: (meta && meta.photoSource) || 'live-camera', clarity: meta && meta.clarity });
            maybeOcr(slot, kind);
          }
          else if (res.queued) { draft[slot].queued = true; draft[slot].uploading = false; }
          else { draft[slot].uploading = false; toast(T('photo_upload_fail')); }
          renderThumbs();
        });
    };
    img.src = dataUrl;
  }
  function renderThumbs() {
    function one(id, photo) {
      var el = $(id); if (!el) return;
      el.innerHTML = photo && (photo.thumb || photo.url) ? '<div class="thumb" style="background-image:url(\'' + (photo.thumb || '') + '\')"></div>' +
        (photo.check && photo.check !== 'OK' && !/UPLOAD TIME/.test(photo.check) ? '<span class="pill bad">' + esc(flagL(photo.check)) + '</span>' : photo.check === 'OK' || (photo.check && /UPLOAD TIME/.test(photo.check)) ? '<span class="pill neutral">⏱ ' + esc(hhmm(photo.captureTime) || '') + '</span>' : '') : '';
    }
    one('thumbOpen', draft.openingPhoto); one('thumbClose', draft.closingPhoto); one('thumbBill', draft.billPhoto);
  }

  function maybeOcr(slot, kind) {
    if (kind !== 'open' && kind !== 'close') return;
    var typed = kind === 'open' ? (($('openingOdo') && $('openingOdo').value) || draft.openingOdo) : (($('closingOdo') && $('closingOdo').value) || draft.closingOdo);
    var photo = draft[slot];
    if (!photo || !photo.id || !typed) return;
    VenusAPI.post({ action: 'ocrPhoto', fileId: photo.id, typed: typed }).then(function (r) {
      if (!r || !r.compare) return;
      photo.ocr = r.compare;
      if (r.flag === 'OCR_MISMATCH') toast(T('ocr_mismatch', { o: r.compare.ocr, t: r.compare.typed }));
      renderThumbs();
    }).catch(function () {});
  }

  function getGps() {
    return new Promise(function (ok, bad) {
      if (!navigator.geolocation) { bad(new Error(T('gps_none'))); return; }
      navigator.geolocation.getCurrentPosition(function (p) {
        ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy), time: istNow() });
      }, function (e) {
        bad(new Error(e && e.code === 1
          ? T('gps_denied')
          : T('gps_fail')));
      }, { enableHighAccuracy: true, timeout: 25000, maximumAge: 15000 });
    });
  }

  function sendOrQueue(action, body) {
    body.action = action;
    body.appVersion = body.appVersion || window.VENUS_VERSION || '';
    if (!navigator.onLine) return VenusSync.enqueue(action, body).then(function (q) { toast(T('saved_offline')); return q; });
    return VenusAPI.post(body).catch(function (e) {
      return VenusSync.enqueue(action, body).then(function (q) { toast(T('net_queued')); return q; });
    });
  }

  function saveStart() {
    draft.openingOdo = ($('openingOdo') && $('openingOdo').value) || draft.openingOdo;
    draft.startPlace = ($('startPlace') && $('startPlace').value) || draft.startPlace;
    var own = ownVehicleDraft();
    var needsOdo = own && !draft.skipOdo;
    if (needsOdo && !draft.openingOdo) { toast(T('need_opening_odo')); return; }
    if (needsOdo && !(draft.openingPhoto && (draft.openingPhoto.url || draft.openingPhoto.dataUrl))) { toast(T('need_opening_photo')); return; }
    // v19: planned destination is asked AFTER Trip Start (running-trip popup), never required here.
    if (companyMissing()) { toast(T('company_required')); openCompanyPicker(); return; }
    var btn = $('saveStart'); btn.disabled = true; btn.textContent = T('getting_gps_btn');
    var body = null;
    var srcSnap = draft.startPlaceSource || '';
    // Bike/Car: GPS required (as before). Auto/Taxi and other optional-start modes: silent GPS, never blocks Start.
    var gpsP = own ? getGps() : silentGps(8000);
    gpsP.then(function (g) {
      draft.startGps = g || draft.startGpsLive || null;
      if (!draft.startPlace && draft.startGps && T19) { draft.startPlace = T19.nearText(draft.startGps); srcSnap = 'coords'; }
      btn.textContent = T('saving');
      // v13: Start and End are separate actions with separate client ids (the server keys idempotency by email+action+id).
      draft.startClientId = draft.startClientId || ('st-' + uuid());
      body = { action: 'startTrip', clientId: draft.startClientId, trip: {
        vehicle: draft.vehicle || draft.mode, date: (draft.capturedAt || B.today).slice(0, 10), openingOdo: own ? draft.openingOdo : '',
        startPlace: draft.startPlace, destination: '', openingPhoto: own ? photoRef(draft.openingPhoto) : null, thumb: own && draft.openingPhoto && draft.openingPhoto.thumb, startGps: draft.startGps,
        ongoing: !!draft.ongoing, startPlaceSource: srcSnap, companyId: draft.companyId || '', companyName: draft.companyName || ''
      } };
      if (draft.fixOf) body.fixOf = draft.fixOf;
      return sendOrQueue('startTrip', body);
    }).then(function (res) {
      btn.disabled = false; btn.textContent = T('trip_start_btn');
      var r = res.result || res;
      if (r && r.ok && r.trip && body.clientId && body.fixOf) VenusSync.resolveFix(body.fixOf).catch(function () {});
      if (r && r.ok && r.trip) { B.pendingTrip = r.trip; draft = {}; if (route.split('/')[0] === 'start') go('home'); showRunningSheet(); }
      else if (res.queued) {
        // v13: keep the started trip on the phone so End works offline; reconciled with the server after sync.
        var lt = { local: true, clientId: body.clientId, vehicle: body.trip.vehicle, openingOdo: body.trip.openingOdo, startLocation: body.trip.startPlace,
          destination: '', plannedDestination: '', startPlaceSource: body.trip.startPlaceSource, startedAt: draft.capturedAt || istNow(), date: body.trip.date, startGps: body.trip.startGps,
          companyId: body.trip.companyId, companyName: body.trip.companyName,
          openingPhotoThumb: body.trip.thumb || '' };
        B.pendingTrip = lt; draft = {};
        VenusDB.set('localTrip', lt).then(function () { VenusDB.get('boot').then(function (cb) { if (cb) { cb.pendingTrip = lt; VenusDB.set('boot', cb); } }); });
        if (route.split('/')[0] === 'start') go('home'); showRunningSheet();
      }
      else toast(((r && r.errors) || [T('not_saved')]).join(' '));
    }).catch(function (e) { btn.disabled = false; btn.textContent = T('trip_start_btn'); toast(e.message); });
  }

  function photoRef(p) { return p ? { url: p.url, id: p.id, captureTime: p.captureTime, check: p.check, dataUrl: p.url ? undefined : p.dataUrl } : null; }

  function submitPublic() {
    draft.capturedAt = draft.capturedAt || istNow();
    ['startPlace', 'endPlace', 'customerName', 'customerPlace', 'customerPhone', 'customerEmail', 'amount', 'closingOdo'].forEach(function (k) { if ($(k)) draft[k] = $(k).value; });
    var trip = {
      clientId: draft.clientId || uuid(), mode: draft.mode, startPlace: draft.startPlace, endPlace: draft.endPlace,
      customer: { id: draft.customerId, name: draft.customerName, place: draft.customerPlace, phone: draft.customerPhone, email: draft.customerEmail },
      amount: draft.amount, capturedAt: draft.capturedAt,
      closingOdo: draft.closingOdo, openingPhoto: photoRef(draft.openingPhoto), closingPhoto: photoRef(draft.closingPhoto), billPhoto: photoRef(draft.billPhoto)
    };
    var pt = B.pendingTrip;
    var own = draft.mode === 'Bike' || draft.mode === 'Car';
    if (!pt) {
      if (companyMissing()) { toast(T('company_required')); openCompanyPicker(); return; }
      trip.companyId = draft.companyId || ''; trip.companyName = draft.companyName || '';
    }
    if (draft.ticketId) { trip.ticketId = draft.ticketId; if (draft.amountEdited) trip.amountEdited = true; }
    if (draft.companyBooked) { trip.companyBooked = true; trip.amount = ''; trip.billPhoto = null; }
    if (draft.fixOf) trip.fixOf = draft.fixOf;
    if (pt) {
      trip.plannedDestination = pt.plannedDestination || '';
      if (!trip.endPlace && pt.plannedDestination) trip.endPlace = pt.plannedDestination; // planned used only when GPS/typed end is empty
    }
    if (pt && pt.local) { // v13: offline-started trip: send the opening facts too, in case the server copy is missing
      trip.openingOdo = pt.openingOdo; trip.startPlace = trip.startPlace || pt.startLocation; trip.endPlace = trip.endPlace || pt.plannedDestination || pt.destination;
      trip.startClientId = pt.clientId;
    }
    if (own && pt) {
      var oc = T19 ? T19.closingCheck(pt.openingOdo, draft.closingOdo, 1000) : { ok: true };
      if (oc.reason === 'empty') { toast(T('need_closing_odo')); return; }
      if (oc.reason === 'low') { toast(T('odo_low')); return; }
      if (!(draft.closingPhoto && (draft.closingPhoto.url || draft.closingPhoto.dataUrl))) { toast(T('need_closing_photo')); return; }
    }
    if (/^(Auto|Taxi)$/.test(draft.mode) && draft.billAttachment) {
      trip.billAttachment = draft.billAttachment.url ? { url: draft.billAttachment.url, id: draft.billAttachment.id } : { dataUrl: draft.billAttachment.dataUrl, name: draft.billAttachment.name };
    }
    var btn = $('submitTrip'); if (btn) { btn.disabled = true; btn.textContent = T('getting_gps_btn'); }
    // Bike/Car: end GPS required (as before). Other modes: silent, never blocks End.
    (own ? getGps() : silentGps(10000).then(function (g) { return g || draft.endGpsLive || null; })).then(function (g) {
      trip.endGps = g || draft.endGpsLive || null; trip.startGps = draft.startGps || (B.pendingTrip && B.pendingTrip.startGps) || draft.oneStartGps || g || null;
      if (btn) btn.textContent = T('saving');
      return maybeSaveCustomer().then(function () { return sendOrQueue('submitTrip', { action: 'submitTrip', clientId: trip.clientId, trip: trip }); });
    }).then(function (res) {
      if (btn) { btn.disabled = false; btn.textContent = T('submit_trip'); }
      var r = res.result || res;
      if (r && r.ok) {
        if (trip.fixOf) VenusSync.resolveFix(trip.fixOf).catch(function () {});
        B.pendingTrip = null; draft = {}; VenusDB.set('localTrip', null); B.todayTripCount = r.todayTripCount || (B.todayTripCount || 0) + 1;
        toast(T('saved_amt', { a: inr(r.charge) }) + (r.flags && r.flags.length ? ' · ' + r.flags.map(flagL).join(', ') : ''));
        go('home'); boot();
      } else if (res.queued) { toast(T('saved_offline')); B.pendingTrip = null; draft = {}; VenusDB.set('localTrip', null); go('home'); }
      else toast(((r && r.errors) || [T('not_saved')]).join('\n'));
    }).catch(function (e) { if (btn) { btn.disabled = false; btn.textContent = T('submit_trip'); } toast(e.message); });
  }

  function maybeSaveCustomer() {
    if (draft.customerId || !draft.customerName) return Promise.resolve();
    return sendOrQueue('saveCustomer', { action: 'saveCustomer', clientId: 'cu-' + uuid(), customer: { name: draft.customerName, place: draft.customerPlace, phone: draft.customerPhone, email: draft.customerEmail } })
      .then(function (res) {
        var r = res.result || res;
        if (r && r.duplicate && r.customer) {
          if (confirm(T('similar_customer', { n: r.customer.name, r: (r.matches[0].reasons || []).join(', ') }))) {
            draft.customerId = r.customer.id; draft.customerName = r.customer.name;
          } else {
            return VenusAPI.post({ action: 'saveCustomer', forceNew: true, customer: { name: draft.customerName, place: draft.customerPlace, phone: draft.customerPhone, email: draft.customerEmail } })
              .then(function (s) { if (s.customer) draft.customerId = s.customer.id; });
          }
        } else if (r && r.customer) draft.customerId = r.customer.id;
      });
  }

  // ======================= v12: languages, splash/welcome, status, profile photo, forced update =======================
  var I = window.VenusI18n || { t: function (k) { return k; }, nudge: function () { return ''; }, get: function () { return 'ta'; }, set: function () {},
    info: function () { return { machine: false }; }, select: function () { return ''; }, has: function () { return false; },
    label: function (p, v) { return String(v == null ? '' : v); }, flag: function (f) { return String(f || ''); }, unsynced: function () { return false; }, markSynced: function () {} };
  /** v15: every engineer-facing string goes through T (key + params) in the chosen language (Tamil = default). */
  function T(k, p) { return I.t(k, p); }
  function TE(k, p) { return esc(I.t(k, p)); }
  function modeL(m) { return I.label('mode_', m); }
  function pmL(m) { return I.label('pm_', m); }
  function stL(s) { return s ? I.label('stat_', s) : ''; }
  function flagL(f) { return I.flag(f); }
  function clarityL(list) { return (list || []).map(function (x) { return T({ blurry: 'cl_blurry', 'too dark': 'cl_dark', 'too bright': 'cl_bright' }[x] || x); }).join(', '); }
  var PHOTO_MAX_PX = 1280, PHOTO_JPEG_Q = 0.7;
  var QCOUNT = 0, QTODAY = 0, PROFILE = '', UPDATE = null;
  var SHELL_FILES = ['./', './index.html', './styles.css', './config.js', './api.js', './db.js', './sync.js', './camera.js', './i18n.js', './app.js', './icons/logo.svg'];
  function langDir() { return 'ltr'; }
  /** v15: the machine-drafted note shows for Telugu and Hindi only. */
  function langNote() { return (I.info() || {}).machine ? '<div class="hint">' + TE('machine_note') + '</div>' : ''; }
  /** v15: language picker card (welcome, home, login, Google check, PIN screens). */
  function langCard(id, card) {
    var inner = '<label class="f w-lang" style="margin-top:14px"><span>🌐 ' + TE('language') + '</span>' + I.select(id) + '</label>' + langNote();
    return card ? '<div class="card">' + inner + '</div>' : inner;
  }
  function bindLang(id, rerender) {
    var el = $(id); if (!el) return;
    el.onchange = function () {
      I.set(this.value);
      document.documentElement.lang = I.get();
      applyNavLabels();
      if (window.VenusAPI && VenusAPI.syncLanguage) VenusAPI.syncLanguage(I.get()).then(function (ok) { if (ok) toast(T('lang_saved')); }).catch(function () {});
      if (rerender) rerender();
    };
  }
  function applyNavLabels() {
    var map = { home: ['🏠', 'nav_today'], trip: ['➕', 'nav_trip'], day: ['📊', 'nav_summary'], reports: ['📈', 'nav_reports'] };
    Array.prototype.forEach.call(document.querySelectorAll('.nav button[data-go]'), function (b) {
      var m = map[b.getAttribute('data-go')]; if (!m) return;
      b.innerHTML = '<span>' + m[0] + '</span>' + TE(m[1]);
    });
    var tg = document.querySelector('header p, .top p'); if (tg) tg.textContent = T('app_tagline');
    if (lastBadge) window.VenusApp.setSyncBadge(lastBadge[0], lastBadge[1], lastBadge[2]);
  }
  function prettyDate(iso) {
    try {
      var code = I.get(), loc = code === 'te' ? 'te-IN' : code === 'hi' ? 'hi-IN' : 'en-IN'; // Tamil (Tanglish) uses English dates
      return new Date(String(iso).slice(0, 10) + 'T12:00:00').toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    } catch (e) { return String(iso || ''); }
  }
  function initials(name) { var p = String(name || '?').trim().split(/\s+/); return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase(); }
  function hueOf(s) { var h = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; }
  /** Photo when we have one, else coloured initials. Only JPEG data URLs are rendered. */
  function avatarHtml(name, key, photo, size) {
    size = size || 44;
    var st = 'width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size * 0.38) + 'px';
    if (photo && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo)) return '<span class="avatar" style="' + st + ';background-image:url(' + photo + ')"></span>';
    return '<span class="avatar ini" style="' + st + ';background:hsl(' + hueOf(key || name) + ',55%,38%)">' + esc(initials(name)) + '</span>';
  }
  function myPhoto() { return PROFILE || (B && B.profileThumb) || ''; }
  function todayState() {
    if (B && B.pendingTrip) return 'in-trip';
    var s = (B && B.todayStatus && B.todayStatus.state) || ((B && B.todayTripCount) ? 'submitted' : 'pending');
    if (s !== 'submitted' && QTODAY > 0) return 'queued';
    return s;
  }
  function nudgeKey(st) { return st === 'submitted' ? 'nudge_submitted' : st === 'in-trip' ? 'nudge_trip' : st === 'queued' ? 'nudge_offline' : 'nudge_pending'; }
  function statusCardHtml() {
    var st = todayState(), ts = (B && B.todayStatus) || {};
    var lab = T({ submitted: 'st_submitted', pending: 'st_pending', 'in-trip': 'st_trip', queued: 'st_queued' }[st] || 'st_pending');
    var cls = st === 'submitted' ? 'ok' : st === 'pending' ? 'bad' : 'warn';
    return '<div class="card status-card ' + cls + '" id="statusCard"><div class="sc-row">' + avatarHtml(B.employee.name, B.employee.email, myPhoto(), 48) +
      '<div style="flex:1" dir="' + langDir() + '"><div class="hint">' + esc(T('status_title')) + ' · ' + esc(prettyDate(B.today)) + '</div><b class="sc-state">' + esc(lab) + '</b>' +
      '<div class="hint">' + (ts.entries != null ? ts.entries : (B.todayTripCount || 0)) + ' ' + esc(T('entries')) + (ts.amount ? ' · ' + inr(ts.amount) : '') + (QCOUNT ? ' · 📤 ' + QCOUNT : '') + '</div></div></div>' +
      '<div class="sc-nudge">' + esc(I.nudge(st)) + '</div></div>';
  }
  function viewWelcome() {
    var st = todayState();
    app.innerHTML = '<div class="welcome">' +
      '<button class="av-btn w-avatar" id="wAv" title="' + TE('profile_photo') + '">' + avatarHtml(B.employee.name, B.employee.email, myPhoto(), 104) + '<span class="w-cam">📷</span></button>' +
      '<div dir="' + langDir() + '"><div class="w-hello">' + esc(T('hello')) + ',</div><h2 class="w-name">' + esc(B.employee.name) + '</h2>' +
      '<div class="w-date">' + esc(prettyDate(B.today)) + '</div></div>' +
      '<div class="w-nudge ' + st + '">' + esc(I.nudge(st)) + '</div>' +
      '<button class="btn lime" id="wStart" style="margin-top:22px">' + esc(T('start')) + ' →</button>' +
      langCard('wLang') + '</div>';
    $('wStart').onclick = function () { go('home'); };
    bindLang('wLang', render);
    $('wAv').onclick = profilePhotoSheet;
  }
  function hideSplash() { var s = $('splash'); if (s && !s.classList.contains('gone')) { s.classList.add('gone'); setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 450); } }
  function loadProfile() {
    return VenusDB.get('profilePhoto').then(function (p) { PROFILE = (p && p.dataUrl) || ''; }).catch(function () {});
  }
  function refreshLocal() {
    return VenusDB.allQueue().then(function (rows) {
      QCOUNT = rows.length;
      QTODAY = rows.filter(function (r) { return /^(submitTrip|submitExpense|startTrip)$/.test(r.action); }).length;
      var sc = $('statusCard'); if (sc && B) sc.outerHTML = statusCardHtml();
    }).catch(function () {});
  }
  function requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then(function (on) { if (!on) return navigator.storage.persist(); }).catch(function () {});
    } catch (e) {}
  }
  window.__v12Badge = function (online, pending) {
    var before = QCOUNT; QCOUNT = pending || 0;
    if (before !== QCOUNT) refreshLocal();
    if (online && !pending && UPDATE && !UPDATE.block) checkUpdate(); // queue drained: the waiting update can install now
  };

  // ---------- profile photo: local (IndexedDB) + 128 px thumbnail synced in the background ----------
  function profilePhotoSheet() {
    var d = document.createElement('div'); d.className = 'sheet';
    d.innerHTML = '<div class="sheet-card"><h2>' + esc(T('profile_photo')) + '</h2>' +
      '<div class="hint">' + TE('profile_hint') + '</div>' +
      '<div class="row" style="margin-top:12px"><label class="btn navy">📷 ' + esc(T('camera')) + '<input type="file" accept="image/*" capture="user" id="ppCam" hidden></label>' +
      '<label class="btn ghost">🖼 ' + esc(T('gallery')) + '<input type="file" accept="image/*" id="ppGal" hidden></label></div>' +
      '<button class="btn ghost" id="ppClose" style="margin-top:8px">' + TE('close') + '</button></div>';
    document.body.appendChild(d);
    function done() { if (d.parentNode) d.parentNode.removeChild(d); }
    d.querySelector('#ppClose').onclick = done;
    d.onclick = function (e) { if (e.target === d) done(); };
    ['ppCam', 'ppGal'].forEach(function (id) {
      d.querySelector('#' + id).onchange = function () { var f = this.files && this.files[0]; if (f) setProfilePhoto(f).then(done); };
    });
  }
  function loadImage(src) { return new Promise(function (ok, bad) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = bad; i.src = src; }); }
  function squareJpeg(img, size, q) {
    var c = document.createElement('canvas'); c.width = c.height = size;
    var s = Math.min(img.width, img.height), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, size, size);
    x.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
    return c.toDataURL('image/jpeg', q);
  }
  function setProfilePhoto(file) {
    var url = URL.createObjectURL(file);
    return loadImage(url).then(function (img) {
      URL.revokeObjectURL(url);
      var local = squareJpeg(img, 384, 0.8), thumb = squareJpeg(img, 128, 0.7);
      PROFILE = local;
      return VenusDB.set('profilePhoto', { dataUrl: local, at: istNow() }).then(function () {
        render(); toast('✓ ' + T('profile_photo'));
        VenusSync.enqueue('uploadProfileThumb', { dataUrl: thumb, clientId: 'pt-' + uuid() }).catch(function () {}); // background; never blocks
      });
    }).catch(function () { toast(T('photo_read_fail')); });
  }

  // ---------- forced update: never skippable, but never blocks offline / unsynced / mid-trip ----------
  function updateDecision(current, latest, state) {
    state = state || {};
    if (!latest || latest === current) return { update: false, block: false, reason: 'up-to-date' };
    if (!state.online) return { update: true, block: false, reason: 'offline' };
    if ((Number(state.queued) || 0) > 0) return { update: true, block: false, reason: 'queue' };
    if (state.tripInProgress) return { update: true, block: false, reason: 'trip' };
    return { update: true, block: true, reason: 'ready' };
  }
  function checkUpdate() {
    if (!window.fetch || !navigator.onLine) return Promise.resolve();
    return fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
      if (!v || !v.version) return;
      return VenusDB.pendingCount().then(function (n) {
        var midTrip = !!(B && B.pendingTrip) || /^(trip|start|end|backdate)/.test(route);
        var d = updateDecision(window.VENUS_VERSION, v.version, { online: navigator.onLine, queued: n, tripInProgress: midTrip });
        var tries = Number(sessionStorage.getItem('venusUpdTries') || 0);
        if (d.block && tries >= 3) d = { update: true, block: false, reason: 'retry-later' }; // avoid a reload loop on a stale CDN copy
        UPDATE = d.update ? { latest: v.version, block: d.block, reason: d.reason } : null;
        showUpdate();
      });
    }).catch(function () {});
  }
  function showUpdate() {
    var o = $('updOverlay'), b = $('updBanner');
    if (o) o.parentNode.removeChild(o);
    if (b) b.parentNode.removeChild(b);
    if (!UPDATE) return;
    if (UPDATE.block) {
      o = document.createElement('div'); o.id = 'updOverlay'; o.className = 'upd-overlay';
      o.innerHTML = '<div class="sheet-card" dir="' + langDir() + '" style="text-align:center"><img src="icons/logo.svg" alt="Venus" style="width:84px;border-radius:14px">' +
        '<h2>' + esc(T('update_title')) + '</h2><p>' + esc(T('update_body')) + '</p><div class="hint">' + esc(window.VENUS_VERSION || '') + ' → ' + esc(UPDATE.latest) + '</div>' +
        '<button class="btn lime" id="updGo" style="margin-top:12px">' + esc(T('update_btn')) + '</button></div>';
      document.body.appendChild(o);
      $('updGo').onclick = doUpdate;
    } else {
      b = document.createElement('div'); b.id = 'updBanner'; b.className = 'banner info upd-banner'; b.setAttribute('dir', langDir());
      b.textContent = '⬆ ' + T('update_wait');
      app.parentNode.insertBefore(b, app);
    }
  }
  function doUpdate() {
    var btn = $('updGo'); if (btn) { btn.disabled = true; btn.textContent = '…'; }
    sessionStorage.setItem('venusUpdTries', String(Number(sessionStorage.getItem('venusUpdTries') || 0) + 1));
    var clear = window.caches ? caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }) : Promise.resolve();
    clear.then(function () { // refresh the browser HTTP cache too, so the reload cannot pick up stale files
      return Promise.all(SHELL_FILES.map(function (u) { return fetch(u, { cache: 'reload' }).catch(function () {}); }));
    }).then(function () { return navigator.serviceWorker ? navigator.serviceWorker.getRegistration() : null; })
      .then(function (reg) { if (reg) return reg.update().catch(function () {}).then(function () { if (reg.waiting) reg.waiting.postMessage({ type: 'skip-waiting' }); }); })
      .catch(function () {}).then(function () { setTimeout(function () { location.reload(); }, 500); });
  }

  // ---------- admin: backup + audit log ----------
  function adminBackup() {
    $('adminBody').innerHTML = '<div class="card"><h2>Daily Drive backup</h2><div class="hint">Loading…</div></div>';
    VenusAPI.post({ action: 'adminBackupStatus' }).then(function (r) {
      $('adminBody').innerHTML = '<div class="card"><h2>Daily Drive backup</h2>' +
        '<div class="hint">Every day at about 02:00 IST a dated copy of this Google Sheet and an Audit Log CSV are saved in your Drive folder “Venus Backups” (not shared). Copies older than 30 days go to the Drive trash.</div>' +
        '<div class="banner info" style="margin-top:8px">Last backup: ' + esc(r.last || 'not yet') + '</div>' +
        (r.folderUrl ? '<div class="hint"><a href="' + esc(r.folderUrl) + '" target="_blank">Open “Venus Backups” (owner sign-in)</a></div>' : '') +
        '<button class="btn navy" id="bkNow" style="margin-top:8px">Back up now</button></div>';
      $('bkNow').onclick = function () {
        this.disabled = true; this.textContent = 'Backing up…';
        VenusAPI.post({ action: 'adminBackupNow' }).then(function (x) { toast(x.ok ? 'Backup done ' + (x.sheetCopy || '') : (x.errors || []).join(' ')); adminBackup(); });
      };
    }).catch(function (e) { toast(e.message); });
  }
  function adminAudit() {
    $('adminBody').innerHTML = '<div class="card"><h2>Audit log</h2><div class="hint">Loading…</div></div>';
    VenusAPI.post({ action: 'auditLog' }).then(function (r) {
      if (!r.ok) { $('adminBody').innerHTML = '<div class="card"><div class="banner bad">' + esc((r.errors || []).join(' ')) + '</div></div>'; return; }
      $('adminBody').innerHTML = '<div class="card"><h2>Audit log (' + r.total + ')</h2><div class="hint">Append-only. Newest first (last 300). The sheet tab is protected; a CSV copy goes to Drive daily.</div>' +
        '<button ' + small('ghost') + ' id="auCsv">Download CSV</button><div class="list">' +
        (r.rows.map(function (x) { return '<div class="item" style="display:block"><b>' + esc(x[4]) + '</b> · ' + esc(x[1]) + ' <small>' + esc(x[0]) + '</small><small>' + esc(x[5] ? 'Target: ' + x[5] + ' · ' : '') + esc(x[7]) + '</small><small class="muted" style="word-break:break-all">' + esc(x[6]) + '</small></div>'; }).join('') || '<div class="hint">No entries yet.</div>') + '</div></div>';
      $('auCsv').onclick = function () { downloadBlob('venus-audit-log.csv', 'text/csv', toCsv(r.headers, r.rows)); };
    }).catch(function (e) { toast(e.message); });
  }

  $('nav').addEventListener('click', function (e) {
    var b = e.target.closest('[data-go]'); if (!b) return;
    go(b.getAttribute('data-go'));
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () {});
  }

  // v14: capture #att=... (back from the Google check) before the hash is replaced, so it never stays in the URL/history
  var ATT_HASH = (/^#att=([A-Za-z0-9_.=-]+)$/.exec(location.hash || '') || [])[1] || '';
  // v15: first paint in the chosen language (default Tamil)
  try {
    document.documentElement.lang = I.get();
    var stt = document.querySelector('.splash-title'); if (stt) stt.textContent = T('travelling_report');
    watchReveals(app); bindPressFeedback(app); // v16
    var tg0 = document.querySelector('header p'); if (tg0) tg0.textContent = T('app_tagline');
    if (!app.firstElementChild || /muted/.test(app.firstElementChild.className)) app.innerHTML = '<div class="card muted">' + TE('loading') + '</div>';
  } catch (e) {}
  route = 'welcome'; // v12: welcome screen after the splash on every open
  try { history.replaceState({ venus: 1, route: 'welcome', depth: 0 }, '', location.pathname + location.search + '#welcome'); } catch (e) {}
  requestPersistentStorage();
  var splashAt = Date.now();
  // v19: the sync runner starts as soon as a login exists (not only after a successful bootstrap - an app opened offline syncs too)
  readLink().then(loadProfile).then(function () { try { if (VenusAPI.hasLogin()) VenusSync.start(); } catch (e) {} }).then(boot).then(function () { VenusSync.start(); refreshLocal(); checkUpdate(); tripKeepAlive(); })
    .catch(function () {}).then(function () { setTimeout(hideSplash, Math.max(0, 900 - (Date.now() - splashAt))); });
  setTimeout(hideSplash, 6000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { VenusSync.run({ force: true }); refreshLocal(); checkUpdate(); tripKeepAlive(); }
  });
  window.addEventListener('pageshow', function () { VenusSync.run({ force: true }); });
  setInterval(checkUpdate, 15 * 60000);
  setInterval(tripKeepAlive, 5 * 60000); // v17: midnight rollover check + last-known location while a trip is open
})();
