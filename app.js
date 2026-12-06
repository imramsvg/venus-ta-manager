(function () {
  var $ = function (id) { return document.getElementById(id); };
  var app = $('app'), toastEl = $('toast');
  var B = null, AUTH = { e: '', k: '' }, route = 'home', draft = {};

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
    setSyncBadge: function (online, pending) {
      var el = $('syncBadge'); if (!el) return;
      if (!online) { el.className = 'sync off'; el.textContent = 'Offline' + (pending ? ' · ' + pending : ''); }
      else if (pending) { el.className = 'sync pend'; el.textContent = 'Syncing · ' + pending; }
      else { el.className = 'sync ok'; el.textContent = 'Online'; }
      if (window.__v12Badge) window.__v12Badge(online, pending);
    },
    // v13: after queued items reach the server, refresh (server pending trip replaces the phone copy) when not mid-form
    onSynced: function () { if (B && /^(home|day|queue)$/.test(route)) boot(); }
  };

  function go(name) { route = name; history.replaceState(null, '', '#' + name); render(); }
  window.addEventListener('hashchange', function () { route = (location.hash || '#home').replace(/^#/, '') || 'home'; render(); });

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

  function boot() {
    if (!VenusAPI.hasLogin()) { renderLogin(); return Promise.resolve(); }
    return VenusAPI.ensureSession().catch(function () { return null; }).then(function (x) {
      if (x && x.needGoogle) return { _google: x };
      return VenusAPI.post({ action: 'bootstrap' }, { noPrompt: true });
    }).then(function (b) {
      if (b && b._google) { renderGoogle(b._google); return; }
      if (b && b.needGoogle) { renderGoogle(b); return; }
      if (b && b.pinGate) { renderPinGate(b); return; }
      if (!b || !b.ok) { var er = new Error((b && b.errors && b.errors[0]) || 'Could not load'); er.auth = b && b.auth; throw er; }
      return reconcileLocalTrip(b).then(function () {
        B = b;
        AUTH = { e: b.employee.email };
        VenusDB.set('boot', b);
        $('nav').hidden = false;
        $('navAdmin').hidden = !b.employee.admin;
        render();
      });
    }).catch(function (e) {
      if (e && e.auth) { renderLogin(e.message); return; }
      return VenusDB.get('boot').then(function (cached) {
        if (cached) {
          return VenusDB.get('localTrip').then(function (lt) {
            B = cached; B._offline = true;
            if (lt && !B.pendingTrip) B.pendingTrip = lt;
            $('nav').hidden = false; $('navAdmin').hidden = !cached.employee.admin; render(); toast('Offline — using last saved data / இணையம் இல்லை');
          });
        }
        renderLogin(e.message);
      });
    });
  }

  /** v13 offline Start: a trip started offline lives on the phone until its startTrip syncs; then the server copy wins. */
  function reconcileLocalTrip(b) {
    return VenusDB.get('localTrip').then(function (lt) {
      if (!lt) return;
      if (b.pendingTrip) return VenusDB.set('localTrip', null);
      return VenusDB.allQueue().then(function (rows) {
        var stillQueued = rows.some(function (r) { return r.clientId === lt.clientId && (r.status === 'pending' || r.status === 'error'); });
        if (stillQueued) b.pendingTrip = lt; else return VenusDB.set('localTrip', null);
      });
    });
  }

  function renderLogin(err) {
    $('nav').hidden = true;
    app.innerHTML = '<div class="card login"><div class="logo">V</div><h2>Venus TA Manager</h2>' +
      '<p class="hint">Open the personal link that the office sent you. The first open logs this phone in; after that the app stays logged in (it stays signed in). If the phone is not used for 60 days, open the link again. / அலுவலகம் அனுப்பிய தனிப்பட்ட இணைப்பைத் திறக்கவும்.</p>' +
      (err ? '<div class="banner bad">' + esc(err) + '</div>' : '') + '</div>';
  }

  /** v14: a new phone must confirm the Google account (Gmail) assigned to this person before it is logged in. */
  function renderGoogle(x) {
    $('nav').hidden = true;
    var who = x.email || VenusAPI.email() || '';
    var mismatch = x.googleCode === 'MISMATCH';
    var reverify = x.googleCode === 'REVERIFY';
    app.innerHTML = '<div class="card login"><div class="logo">V</div><h2>Confirm your Google account</h2>' +
      '<p class="hint">' + (reverify ? 'The office asked every phone to confirm its Google account again. ' : 'For safety, a new phone is logged in only after you confirm the Google account (Gmail) assigned to you') +
      (who ? ': <b>' + esc(who) + '</b>' : '') + '. / புதிய போனில் உள்நுழைய, உங்களுக்கு ஒதுக்கிய Gmail கணக்கை உறுதிசெய்யவும்.</p>' +
      (mismatch ? '<div class="banner bad">This link is for <b>' + esc(who) + '</b>, but you are signed in to Google as <b>' + esc(x.googleEmail || '?') + '</b>. Login refused. Tap below and choose <b>' + esc(who) + '</b>. / தவறான Gmail — சரியான கணக்கைத் தேர்வுசெய்யவும்.</div>'
        : (x.googleCode && x.googleCode !== 'NO_ATT' && x.errors && x.errors[0] ? '<div class="banner warn">' + esc(x.errors[0]) + '</div>' : '')) +
      (x.attestUrl ? '<button class="btn lime" id="gGo">Continue with Google / Google மூலம் தொடரவும்</button>' +
        '<p class="hint" style="margin-top:10px">Google shows your email to Venus only. If several Google accounts are signed in on this phone, pick ' + esc(who || 'yours') + '.</p>'
        : '<div class="banner bad">Google check is not set up yet. Ask Ramachandran.</div>') + '</div>';
    if ($('gGo')) $('gGo').onclick = function () { location.href = VenusAPI.googleUrl(x.attestUrl); };
  }

  // ---------- v13: PIN sheet (4 digits; set twice, or verify) ----------
  window.VenusOnAuthLost = function (reason) { B = null; renderLogin(reason === 'REVOKED' ? 'This phone was removed by the office. Open your personal link again. / இந்த சாதனம் நீக்கப்பட்டது.' : reason === 'EXPIRED' ? 'Login expired after 60 days without use. Open your personal link again.' : reason === 'BLOCKED' ? 'This account is blocked. Contact the office.' : 'Please open your personal link again.'); };
  window.VenusPinPrompt = function (mode, msg) {
    return new Promise(function (resolve) {
      var old = $('pinSheet'); if (old) old.parentNode.removeChild(old);
      var o = document.createElement('div'); o.id = 'pinSheet'; o.className = 'upd-overlay';
      var title = mode === 'SET' ? 'Set your 4-digit app PIN / PIN அமைக்கவும்' : mode === 'LOCKED' ? 'PIN locked / PIN பூட்டப்பட்டது' : 'Enter your PIN / PIN உள்ளிடவும்';
      var inp = function (id, ph) { return '<input id="' + id + '" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="' + ph + '" style="font-size:28px;letter-spacing:12px;text-align:center">'; };
      o.innerHTML = '<div class="sheet-card" style="text-align:center"><h2>🔒 ' + esc(title) + '</h2>' +
        (msg ? '<div class="banner ' + (mode === 'LOCKED' ? 'bad' : 'warn') + '">' + esc(msg) + '</div>' : '') +
        (mode === 'LOCKED' ? '<p class="hint">Ask the super admin to reset your PIN.</p>' :
          '<label class="f">' + inp('pin1', '••••') + '</label>' + (mode === 'SET' ? '<label class="f"><span>Again / மீண்டும்</span>' + inp('pin2', '••••') + '</label><div class="hint">Not 0000, 1111 or 1234. Needed on a new phone and for money/role changes.</div>' : '')) +
        (mode === 'LOCKED' ? '' : '<button class="btn lime" id="pinOk" style="margin-top:12px">OK</button>') +
        '<button class="btn ghost" id="pinNo" style="margin-top:8px">' + (mode === 'LOCKED' ? 'Close' : 'Cancel') + '</button></div>';
      document.body.appendChild(o);
      function done(v) { if (o.parentNode) o.parentNode.removeChild(o); resolve(v); }
      $('pinNo').onclick = function () { done(null); };
      if ($('pinOk')) {
        setTimeout(function () { if ($('pin1')) $('pin1').focus(); }, 50);
        $('pinOk').onclick = function () {
          var a = $('pin1').value, b2 = $('pin2') ? $('pin2').value : a;
          if (!/^\d{4}$/.test(a)) { toast('4 digits / 4 எண்கள்'); return; }
          if (a !== b2) { toast('PINs do not match / PIN பொருந்தவில்லை'); return; }
          done({ pin: a });
        };
      }
    });
  };
  function renderPinGate(b) {
    $('nav').hidden = true;
    var mode = b.pinGate;
    app.innerHTML = '<div class="card login"><div class="logo">V</div><h2>' + esc(b.employee && b.employee.name || 'Venus') + '</h2>' +
      '<p class="hint">' + (mode === 'SET' ? 'Your role needs a 4-digit app PIN on this phone. Set it once. / உங்கள் பங்கிற்கு PIN தேவை.' : mode === 'LOCKED' ? 'Your PIN is locked after 5 wrong tries. Ask the super admin to reset it.' : 'New phone: enter your app PIN once. / புதிய சாதனம்: PIN உள்ளிடவும்.') + '</p>' +
      (mode === 'LOCKED' ? '' : '<button class="btn lime" id="pinGo">' + (mode === 'SET' ? 'Set PIN' : 'Enter PIN') + '</button>') + '</div>';
    if ($('pinGo')) $('pinGo').onclick = function () { VenusAPI.pinFlow(mode).then(function (ok) { if (ok) boot(); }); };
  }

  function render() {
    if (!B && route !== 'login') { /* still booting */ return; }
    var map = { home: viewHome, trip: viewTrip, start: viewStart, end: viewEnd, queue: viewQueue, day: viewDay, admin: viewAdmin,
      notes: viewNotes, backdate: viewBackdate, dash: viewDash, places: viewPlaces, super: viewSuper, welcome: viewWelcome };
    app.onclick = null;
    var key = route.split('/')[0];
    $('nav').hidden = key === 'welcome';
    applyNavLabels();
    (map[key] || viewHome)();
    Array.prototype.forEach.call(document.querySelectorAll('.nav button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-go') === (key === 'start' || key === 'end' ? 'trip' : key));
    });
  }

  function viewHome() {
    var late = B.lateApproval, pend = B.pendingTrip, trips = B.todayTrips || [];
    app.innerHTML =
      (B._offline ? '<div class="banner warn">' + esc(L('offline_banner', 'You are offline. Trips will be saved on this phone and synced later. / இணையம் இல்லை — பயணங்கள் பின்னர் அனுப்பப்படும்.')) + '</div>' : '') +
      statusCardHtml() +
      (late ? '<div class="banner info"><b>Late entry approved for ' + esc(late.date) + '</b> until ' + esc(hhmm(late.expiresAt) || late.expiresAt) + '. New trips can be attached to that date. / தாமத அனுமதி உண்டு.</div>' : '') +
      (pend ? '<div class="banner trip"><b>🟢 Trip started at ' + esc(hhmm(pend.startedAt)) + ', add closing odometer</b><small style="color:#cbd5e1">' + esc(pend.vehicle) + ' · opening ' + esc(pend.openingOdo) + ' km' + (pend.destination ? ' · → ' + esc(pend.destination) : '') + '</small><div style="margin-top:10px"><button class="btn lime" id="goEnd">' + esc(L('end_trip', 'End trip / பயணம் முடி')) + '</button></div></div>' : '') +
      '<div class="card welcome-ish"><div style="display:flex;align-items:center;gap:12px">' +
      '<button class="av-btn" id="homeAv" title="Profile photo">' + avatarHtml(B.employee.name, B.employee.email, myPhoto(), 44) + '</button>' +
      '<div><b>' + esc(B.employee.name) + '</b><div class="hint">' + esc(B.employee.designation || B.employee.role) + ' · ' + esc(B.employee.email) + '</div></div></div>' +
      '<div class="kpi"><div><b>' + (B.todayTripCount || 0) + ' / ' + (B.settings.MAX_TRIPS || 10) + '</b><span class="hint">' + esc(L('trips_today', 'Trips today')) + '</span></div>' +
      '<div><b>' + inr((trips || []).reduce(function (s, t) { return s + (Number(t.amount) || 0); }, 0)) + '</b><span class="hint">' + esc(L('today_claim', 'Today claim')) + '</span></div>' +
      '<div><b>₹' + B.rates.Bike + '/₹' + B.rates.Car + '</b><span class="hint">Bike / Car km</span></div></div>' +
      (B.money ? '<div class="money"><div><b>' + inr((B.money.advances && B.money.advances.balance) || 0) + '</b><span class="hint">Advance balance (advances − approved claims)</span></div><div><b>' + inr((B.money.ev && B.money.ev.balance) || 0) + '</b><span class="hint">EV credit balance</span></div></div>' : '') +
      ((B.deviceBinding && B.deviceBinding.required && !B.deviceBinding.ok) ? '<div class="banner warn">' + esc((B.deviceBinding.errors && B.deviceBinding.errors[0]) || 'This device is waiting for super-admin approval. Binding is soft (stored on the phone).') + '</div>' : '') +
      '</div>' +
      v11HomeCards() +
      '<div class="card"><h2>' + esc(L('today', 'Today')) + ' · ' + esc(B.today) + '</h2><div class="list" id="tripList">' +
      (trips.length ? trips.map(tripRow).join('') : '<div class="hint">' + esc(L('no_trips', 'No trips yet. Tap + Trip after each visit. / இன்னும் பயணம் இல்லை.')) + '</div>') +
      '</div><button class="btn lime" id="goTrip" style="margin-top:12px">+ ' + esc(L('new_trip', 'New trip / புதிய பயணம்')) + '</button></div>' +
      '<div class="card"><label class="f" style="margin:0"><span>🌐 ' + esc(T('language')) + '</span>' + I.select('hLang') + '</label>' + langNote() + '</div>' +
      securityCardHtml();
    var gt = $('goTrip'); if (gt) gt.onclick = function () { go(pend ? 'end' : 'trip'); };
    var ge = $('goEnd'); if (ge) ge.onclick = function () { go('end'); };
    if ($('homeAv')) $('homeAv').onclick = profilePhotoSheet;
    if ($('hLang')) $('hLang').onchange = function () { I.set(this.value); render(); };
    bindV11Home();
    bindSecurityCard();
  }
  function tripRow(t) {
    return '<div class="item"><div><b>' + esc(t.mode) + (t.customer ? ' · ' + esc(t.customer) : '') + '</b><small>' +
      esc([t.from, t.to].filter(Boolean).join(' → ')) + (t.capturedAt ? ' · ' + esc(hhmm(t.capturedAt)) : '') + '</small></div>' +
      '<div style="text-align:right"><b>' + inr(t.amount) + '</b><br><span class="pill ' + (t.status === 'APPROVED' ? 'ok' : 'warn') + '">' + esc(t.status || '') + '</span></div></div>';
  }

  function viewTrip() {
    if (B.pendingTrip) { go('end'); return; }
    if ((B.todayTripCount || 0) >= (B.settings.MAX_TRIPS || 10) && !B.lateApproval) {
      app.innerHTML = '<div class="card"><div class="banner bad">Maximum 10 trips today. / இன்று 10 பயணங்கள் முடிந்தன.</div><button class="btn ghost" id="back">Back</button></div>';
      $('back').onclick = function () { go('home'); };
      return;
    }
    draft = { clientId: uuid(), capturedAt: istNow(), mode: '', startPlace: '', endPlace: '', customerName: '', customerPlace: '', customerPhone: '', customerEmail: '', amount: '', attachYesterday: !!(B.lateApproval) };
    app.innerHTML = '<div class="card"><h2>New trip / புதிய பயணம்</h2>' +
      '<div class="lab">Mode / பயண முறை</div><div class="chips" id="modes"></div>' +
      '<div class="hint">Date & time are locked to now (device): <b>' + esc(draft.capturedAt) + ' IST</b>. They cannot be edited. / தேதி நேரம் மாற்ற முடியாது.</div>' +
      (B.lateApproval ? '<label class="f" style="display:flex;align-items:center;justify-content:space-between"><span>Attach to ' + esc(B.lateApproval.date) + ' (late approval)</span><input type="checkbox" id="lateBox" checked style="width:auto;min-height:0"></label>' : '') +
      '<div id="formArea"></div></div>';
    var box = $('modes');
    var modeList = (B.modes || []).concat(B.expenseTypes || []).filter(function (m, i, a) { return a.indexOf(m) === i; });
    if (!modeList.length) modeList = ['Bike', 'Car', 'Auto', 'Taxi', 'Bus', 'Train', 'Flight', 'Petrol', 'EV Charging', 'Lodge', 'Food', 'DA', 'Other', 'EXTRA'];
    modeList.forEach(function (m) {
      var b = document.createElement('button'); b.className = 'chip'; b.type = 'button'; b.textContent = m; b.onclick = function () { draft.mode = m; paintModes(); formForMode(); };
      box.appendChild(b);
    });
    function paintModes() { Array.prototype.forEach.call(box.children, function (c) { c.classList.toggle('on', c.textContent === draft.mode); }); }
  }

  function formForMode() {
    var area = $('formArea'); if (!area) return;
    var optionalStart = /^(Auto|Taxi|Bus|Train|Flight|Petrol|EV Charging)$/.test(draft.mode);
    if (draft.mode === 'Bike' || draft.mode === 'Car') {
      area.innerHTML = '<div class="banner info">For ' + esc(draft.mode) + ', first start the trip with destination and a live opening odometer photo. At the site, end the trip with the closing photo. / முதலில் Start trip, தளத்தில் End trip.</div>' +
        '<button class="btn navy" id="toStart">Start ' + esc(draft.mode) + ' trip</button>';
      $('toStart').onclick = function () { draft.vehicle = draft.mode; go('start'); };
      return;
    }
    if (optionalStart) {
      area.innerHTML = '<div class="banner info">Optional: start the trip now to lock GPS, then end it later with the bill. Or enter it in one step below. / விருப்ப தொடக்கம்.</div>' +
        '<button class="btn navy" id="toStart" style="margin-bottom:10px">Start trip (GPS) / பயணம் தொடங்கு</button>' +
        fieldsHtml(false) + '<button class="btn lime" id="submitTrip">Save in one step / ஒரே படி</button>';
      $('toStart').onclick = function () { draft.vehicle = draft.mode; draft.skipOdo = true; go('start'); };
      bindFields(area, false);
      $('submitTrip').onclick = function () { submitPublic(); };
      return;
    }
    area.innerHTML = expenseHtml() + '<button class="btn lime" id="submitTrip">Save expense / செலவு சேமி</button>';
    bindExpense();
    $('submitTrip').onclick = function () { submitExpense(); };
  }
  function payModeHtml() {
    var modes = B.payModes || ['Own money', 'Company cash', 'Company credit card'];
    draft.payMode = draft.payMode || 'Own money';
    return '<div class="lab">Pay mode / செலுத்தும் முறை</div><div class="chips" id="payModes">' + modes.map(function (m) {
      return '<button class="chip' + (m === draft.payMode ? ' on' : '') + '" type="button" data-pm="' + esc(m) + '">' + esc(m) + '</button>';
    }).join('') + '</div><div class="hint">Only <b>Own money</b> is claimable reimbursement. Company cash / credit card are shown as company-paid. / சொந்த பணம் மட்டுமே கோரல்.</div>';
  }
  function expenseHtml() {
    var evOpts = (B.evRates || []).map(function (r) { return '<option value="' + esc(r.location) + '"' + (draft.evLocation === r.location ? ' selected' : '') + '>' + esc(r.location) + ' · ₹' + esc(r.rate) + '/unit</option>'; }).join('');
    var stOpts = (B.states || []).map(function (s) { return '<option' + (draft.daState === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
    var people = ((B._adminEmployees) || (B.colleagues) || []).concat([B.employee]).filter(function (e, i, a) { return e && a.findIndex(function (x) { return x.email === e.email; }) === i; });
    return payModeHtml() +
      (draft.mode === 'EV Charging' ? '<label class="f"><span>Charging location</span><select id="evLocation"><option value="">Select / தேர்வு</option>' + evOpts + '</select></label>' +
        '<label class="f"><span>Units</span><input id="evUnits" inputmode="decimal" value="' + esc(draft.evUnits || '') + '"></label><div class="hint" id="evHint"></div>' :
       draft.mode === 'DA' ? '<label class="f"><span>State / UT</span><select id="daState"><option value="">Select state</option>' + stOpts + '</select></label><div class="hint">Your DA rate is filled automatically. / DA வீதம் தானாக வரும்.</div>' :
       '<label class="f"><span>Amount ₹ (numbers only)</span><input id="amount" inputmode="decimal" value="' + esc(draft.amount || '') + '"></label>') +
      ((draft.mode === 'Lodge' || draft.mode === 'Food') ? '<div class="lab">Shared stay? / பகிர்ந்த தங்குமிடம்</div><label class="f" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="sharedOn" style="width:auto;min-height:0"' + (draft.sharedOn ? ' checked' : '') + '> Yes, lodge/food was shared</label><div id="shareBox" class="share-list"></div>' : '') +
      '<label class="f"><span>Notes</span><input id="notes" value="' + esc(draft.notes || '') + '"></label>' +
      ((draft.mode === 'Lodge' && B.lodgeLimit) ? '<div class="hint">Your lodge limit: ₹' + esc(B.lodgeLimit) + '</div>' : '');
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
    if (loc && u) h.textContent = 'Amount = ' + u + ' × ₹' + loc.rate + ' = ₹' + Math.round(u * loc.rate * 100) / 100;
    else h.textContent = loc ? 'Rate ₹' + loc.rate + ' / unit' : 'Pick a location set by admin.';
  }
  function renderShare() {
    var box = $('shareBox'); if (!box) return;
    if (!draft.sharedOn) { box.innerHTML = ''; return; }
    VenusAPI.post({ action: 'adminEmployees' }).then(function (r) {
      var rows = (r && r.employees) || [];
      B.colleagues = rows;
      box.innerHTML = '<div class="hint">Who is sharing, and who paid? The payer claims the full amount; others get a company-paid / shared info row they cannot claim.</div>' +
        rows.map(function (e) {
          return '<label><input type="checkbox" data-share="' + esc(e.email) + '" ' + ((draft.sharers || []).indexOf(e.email) >= 0 ? 'checked' : '') + '> ' + esc(e.name) + '</label>';
        }).join('') +
        '<label class="f"><span>Who paid?</span><select id="payerEmail">' + rows.map(function (e) {
          return '<option value="' + esc(e.email) + '"' + ((draft.payerEmail || B.employee.email) === e.email ? ' selected' : '') + '>' + esc(e.name) + '</option>';
        }).join('') + '</select></label>';
      box.onchange = function (ev) {
        var t = ev.target;
        if (t && t.getAttribute('data-share')) {
          draft.sharers = Array.prototype.map.call(box.querySelectorAll('[data-share]:checked'), function (c) { return c.getAttribute('data-share'); });
        }
        if ($('payerEmail')) draft.payerEmail = $('payerEmail').value;
      };
    }).catch(function () { box.innerHTML = '<div class="hint">Could not load employees for sharing (admin list). You can still save without sharing.</div>'; });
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
    var body = { action: 'submitExpense', clientId: draft.clientId || uuid(), expense: {
      type: draft.mode, amount: draft.amount, payMode: draft.payMode || 'Own money', notes: draft.notes, capturedAt: draft.capturedAt || istNow(),
      evLocation: draft.evLocation, evUnits: draft.evUnits, daState: draft.daState, date: (draft.attachYesterday && B.lateApproval) ? B.lateApproval.date : '',
      sharers: (draft.sharedOn && draft.sharers) ? (B.colleagues || []).filter(function (e) { return draft.sharers.indexOf(e.email) >= 0; }) : [],
      payerEmail: draft.payerEmail
    } };
    sendOrQueue('submitExpense', body).then(function (res) {
      var r = res.result || res;
      if (r && r.ok) { toast('Saved ' + inr(r.charge || r.amount) + (r.warnings && r.warnings.length ? ' · ' + r.warnings.join(', ') : '')); go('home'); boot(); }
      else if (res.queued) { toast('Saved offline'); go('home'); }
      else toast(((r && r.errors) || ['Not saved']).join('\n'));
    }).catch(function (e) { toast(e.message); });
  }

  function fieldsHtml(isEnd) {
    return '<label class="f"><span>Start place / தொடக்கம்</span><input id="startPlace" value="' + esc(draft.startPlace || (B.pendingTrip && B.pendingTrip.startLocation) || '') + '"' + (isEnd && B.pendingTrip ? ' readonly class="lock"' : '') + '></label>' +
      '<label class="f"><span>End place / முடிவு</span><input id="endPlace" value="' + esc(draft.endPlace || (B.pendingTrip && B.pendingTrip.destination) || '') + '"></label>' +
      '<label class="f"><span>Customer / site / வாடிக்கையாளர்</span><input id="customerName" value="' + esc(draft.customerName || '') + '" autocomplete="off"><div class="suggest hide" id="custSug"></div></label>' +
      '<div class="row"><label class="f"><span>Place</span><input id="customerPlace" value="' + esc(draft.customerPlace || '') + '"></label>' +
      '<label class="f"><span>Phone</span><input id="customerPhone" inputmode="tel" value="' + esc(draft.customerPhone || '') + '"></label></div>' +
      '<label class="f"><span>Email</span><input id="customerEmail" inputmode="email" value="' + esc(draft.customerEmail || '') + '"></label>' +
      (isEnd || (draft.mode !== 'Bike' && draft.mode !== 'Car') ? '<label class="f"><span>Bill amount ₹ (numbers only)</span><input id="amount" inputmode="decimal" value="' + esc(draft.amount || '') + '"><div class="hint" id="amtHint"></div></label>' +
        '<div class="lab">Bill photo (live camera) / பில் புகைப்படம்</div><div class="photo"><button class="cam" type="button" id="camBill">📷 Take photo</button><input id="fileBill" type="file" accept="image/*" capture="environment" hidden><div id="thumbBill"></div></div>' +
        '<div class="hint">Please use the live camera. A photo picked from the gallery may be flagged if it is old (the phone often still allows the library — we cannot fully block it on iOS/Android). / நேரடி கேமராவைப் பயன்படுத்தவும்.</div>' : '') +
      payModeHtml() + '<div class="hint" id="gpsHint"></div>';
  }
  function bindFields(root, isEnd) {
    ['startPlace', 'endPlace', 'customerName', 'customerPlace', 'customerPhone', 'customerEmail', 'amount'].forEach(function (k) {
      var el = $(k); if (!el) return;
      el.addEventListener('input', function () {
        draft[k] = el.value;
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
    if (draft.mode === 'Taxi' && n > (B.settings.TAXI_WARN_ABOVE || 1000)) h.innerHTML = '<span class="pill warn">Warning: above ₹' + B.settings.TAXI_WARN_ABOVE + ' (not blocked)</span>';
    else if (draft.mode === 'Auto' && n > (B.settings.AUTO_WARN_ABOVE || 500)) h.innerHTML = '<span class="pill warn">Warning: above ₹' + B.settings.AUTO_WARN_ABOVE + ' (not blocked)</span>';
    else h.textContent = draft.mode === 'Taxi' || draft.mode === 'Auto' ? 'Warning only, never a block.' : 'Entered as on the bill.';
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

  function viewStart() {
    draft.vehicle = draft.vehicle || draft.mode || 'Bike';
    draft.capturedAt = draft.capturedAt || istNow();
    app.innerHTML = '<div class="card"><h2>Step 1 · Start ' + esc(draft.vehicle) + ' trip</h2>' +
      '<div class="hint">Locked time: <b>' + esc(draft.capturedAt) + ' IST</b></div>' +
      '<label class="f"><span>Opening odometer km</span><input id="openingOdo" inputmode="decimal" value="' + esc(draft.openingOdo || '') + '"></label>' +
      '<div class="lab">Opening photo (live camera) / தொடக்க புகைப்படம்</div><div class="photo"><button class="cam" type="button" id="camOpen">📷 Opening photo</button><input id="fileOpen" type="file" accept="image/*" capture="environment" hidden><div id="thumbOpen"></div></div>' +
      '<label class="f"><span>Start place</span><input id="startPlace" value="' + esc(draft.startPlace || '') + '"></label>' +
      '<label class="f"><span>Destination / சேருமிடம்</span><input id="endPlace" value="' + esc(draft.endPlace || '') + '"></label>' +
      '<div class="hint">GPS is required. If you deny Location, the trip cannot be saved. / GPS கட்டாயம்.</div>' +
      '<button class="btn navy" id="saveStart" style="margin-top:14px">💾 Save trip (temporary) / பயணம் சேமி</button>' +
      '<button class="btn ghost" id="back" style="margin-top:8px">Back</button></div>';
    $('camOpen').onclick = function () { takePhoto('open'); };
    $('fileOpen').addEventListener('change', function () { if (this.files[0]) ingestFile(this.files[0], 'open', 'file-fallback'); this.value = ''; });
    $('openingOdo').oninput = function () { draft.openingOdo = this.value; };
    $('startPlace').oninput = function () { draft.startPlace = this.value; };
    $('endPlace').oninput = function () { draft.endPlace = this.value; };
    $('back').onclick = function () { go('trip'); };
    $('saveStart').onclick = saveStart;
    renderThumbs();
  }

  function viewEnd() {
    var p = B.pendingTrip;
    if (!p) { app.innerHTML = '<div class="card"><div class="banner warn">No saved trip. Start with Save trip first. / முதலில் Save trip செய்யவும்.</div><button class="btn ghost" id="back">Back</button></div>'; $('back').onclick = function () { go('home'); }; return; }
    if (draft.startClientId) draft = {}; // v13: never reuse the Start draft (its id and time) for End
    draft.mode = p.vehicle; draft.clientId = draft.clientId || ('en-' + uuid()); draft.capturedAt = draft.capturedAt || istNow();
    draft.startPlace = p.startLocation || draft.startPlace; draft.endPlace = p.destination || draft.endPlace;
    app.innerHTML = '<div class="banner trip"><b>🟢 Trip started at ' + esc(hhmm(p.startedAt)) + ', add closing odometer</b><small style="color:#cbd5e1">' + esc(p.vehicle) + ' · opening ' + esc(p.openingOdo) + ' km</small></div>' +
      '<div class="card"><h2>Step 2 · End trip</h2>' +
      '<label class="f"><span>Closing odometer km</span><input id="closingOdo" inputmode="decimal" value="' + esc(draft.closingOdo || '') + '"></label>' +
      '<div class="lab">Closing photo (live camera)</div><div class="photo"><button class="cam" type="button" id="camClose">📷 Closing photo</button><input id="fileClose" type="file" accept="image/*" capture="environment" hidden><div id="thumbClose"></div></div>' +
      fieldsHtml(true) +
      '<button class="btn lime" id="submitTrip">Submit trip / சமர்ப்பி</button>' +
      '<button class="btn danger" id="cancelTrip" style="margin-top:8px">Cancel trip / ரத்து</button></div>';
    bindFields(app, true);
    $('closingOdo').oninput = function () { draft.closingOdo = this.value; };
    $('camClose').onclick = function () { takePhoto('close'); };
    $('fileClose').addEventListener('change', function () { if (this.files[0]) ingestFile(this.files[0], 'close', 'file-fallback'); this.value = ''; });
    $('submitTrip').onclick = submitPublic;
    $('cancelTrip').onclick = function () {
      if (!confirm('Cancel this saved trip?')) return;
      var lp = B.pendingTrip;
      var done = function () { B.pendingTrip = null; draft = {}; VenusDB.set('localTrip', null); toast('Trip cancelled'); go('home'); if (navigator.onLine) boot(); };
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

  function viewQueue() {
    VenusDB.allQueue().then(function (rows) {
      app.innerHTML = '<div class="card"><h2>Offline queue / நிலுவை</h2>' +
        '<div class="hint">' + (navigator.onLine ? 'Online — retrying automatically.' : 'Offline — items stay on this phone until you have data.') + '</div>' +
        '<div class="list">' + (rows.length ? rows.map(function (r) {
          return '<div class="item"><div><b>' + esc(r.action) + '</b><small>' + esc(r.clientId) + (r.lastError ? ' · ' + esc(r.lastError) : '') + '</small></div>' +
            '<span class="pill ' + (r.status === 'pending' ? 'warn' : r.status === 'error' ? 'bad' : 'ok') + '">' + esc(r.status) + '</span></div>';
        }).join('') : '<div class="hint">Queue is empty. / நிலுவை இல்லை.</div>') + '</div>' +
        '<button class="btn navy" id="retry" style="margin-top:12px">Retry sync now</button></div>';
      $('retry').onclick = function () { VenusSync.run().then(function () { toast('Sync tried'); viewQueue(); }); };
    });
  }

  function viewDay() {
    var rec = B.recent || [];
    app.innerHTML = '<div class="card"><h2>Daily summary / தினசரி சுருக்கம்</h2>' +
      '<div class="hint">The day closes at 00:00 IST. A midnight job builds the approval row. / நள்ளிரவில் நாள் மூடும்.</div>' +
      '<div class="list">' + (rec.length ? rec.map(function (d) {
        return '<div class="item"><div><b>' + esc(d.date) + '</b><small>' + esc(d.trips) + ' trips · ' + esc(d.km) + ' km</small></div>' +
          '<div style="text-align:right"><b>' + inr(d.total) + '</b><br><span class="pill ' + (d.status === 'APPROVED' ? 'ok' : 'warn') + '">' + esc(d.status || '') + '</span></div></div>';
      }).join('') : '<div class="hint">No days yet.</div>') + '</div></div>' + decisionsHtml();
    bindDecisions();
  }

  function viewAdmin() {
    if (!B.employee.admin) { app.innerHTML = '<div class="card">Admin only.</div>'; return; }
    app.innerHTML = '<div class="card"><h2>Admin</h2>' +
      '<button class="btn navy" id="aEmp">Employees / ஊழியர்கள்</button>' +
      '<button class="btn ghost" id="aSet" style="margin-top:8px">Rates & settings / கட்டணம்</button>' +
      '<button class="btn ghost" id="aLate" style="margin-top:8px">Late-entry approvals / தாமத அனுமதி</button>' +
      '<button class="btn ghost" id="aAppr" style="margin-top:8px">Approvals / ஒப்புதல்</button>' +
      '<button class="btn ghost" id="aMore" style="margin-top:8px">Advances, EV, DA, lodge, company tickets, devices</button>' +
      '<button class="btn navy" id="aDash" style="margin-top:8px">Manager dashboard (all uploads, engineer pages)</button>' +
      '<button class="btn ghost" id="aOv" style="margin-top:8px">All employees overview (charts)</button>' +
      '<button class="btn ghost" id="aBd" style="margin-top:8px">Backdate / re-edit requests</button>' +
      '<button class="btn ghost" id="aEnt" style="margin-top:8px">Admin entry / forgotten bill</button>' +
      '<button class="btn ghost" id="aPl" style="margin-top:8px">Frequent places (GST review)</button>' +
      '<button class="btn ghost" id="aFiles" style="margin-top:8px">Engineer Google Sheet files</button>' +
      (B.employee.superAdmin ? '<button class="btn ghost" id="aSup" style="margin-top:8px">Super admin: company-booked & flags</button>' : '') +
      '<button class="btn ghost" id="aBak" style="margin-top:8px">Daily Drive backup (status / run now)</button>' +
      (B.employee.superAdmin ? '<button class="btn ghost" id="aAud" style="margin-top:8px">Audit log (super admin)</button>' : '') +
      '<button class="btn ghost" id="aRep" style="margin-top:8px">Download Excel / month report</button></div>' +
      '<div id="adminBody"></div>';
    $('aEmp').onclick = adminEmployees;
    $('aSet').onclick = adminSettings;
    $('aLate').onclick = adminLate;
    $('aAppr').onclick = adminApprovals;
    $('aRep').onclick = adminReports;
    $('aMore').onclick = adminMore;
    $('aDash').onclick = function () { go('dash'); };
    $('aOv').onclick = adminOverview;
    $('aBd').onclick = adminBackdates;
    $('aEnt').onclick = adminEntry;
    $('aPl').onclick = function () { go('places'); };
    $('aFiles').onclick = adminFiles;
    if ($('aSup')) $('aSup').onclick = function () { go('super'); };
    $('aBak').onclick = adminBackup;
    if ($('aAud')) $('aAud').onclick = adminAudit;
  }

  function adminEmployees() {
    var sup = !!B.employee.superAdmin;
    VenusAPI.post({ action: 'adminEmployees' }).then(function (r) {
      var rows = (r.employees || []);
      $('adminBody').innerHTML = '<div class="card"><h2>Employees</h2><div class="hint">Tap 📱 to see a person\'s logged-in phones (revoke one), reset their invite link, or (super admin) reset their PIN.</div><div class="list">' + rows.map(function (e) {
        return '<div class="item"><div><b>' + esc(e.name) + '</b><small>' + esc(e.email) + ' · ' + esc(e.role) + (e.status && e.status !== 'ACTIVE' ? ' · ' + esc(e.status) : '') + '</small></div>' +
          '<button ' + small('ghost') + ' data-act="empdev" data-e="' + esc(e.email) + '" data-n="' + esc(e.name) + '">📱</button></div>';
      }).join('') + '</div><div id="devBox"></div>' +
        '<h2 style="margin-top:16px">' + (sup ? 'Add / edit' : 'Edit') + '</h2>' +
        '<div class="hint">' + (sup ? 'Only you (super admin) can add employees, set their Gmail, manager, role and blocks. Login is only with the assigned Gmail (Google check on a new phone). Block/unblock and limits are in “Advances, EV, DA…”.' : 'Admins can edit only the name, designation and reminders of existing engineers. Adding people, Gmail/email, manager assignment, role and blocks: Ramachandran (super admin) only.') + '</div>' +
        '<label class="f"><span>Name</span><input id="en"></label><label class="f"><span>Email (Gmail — the login)</span><input id="ee" type="email"></label>' +
        '<label class="f"><span>Designation</span><input id="ed"></label>' +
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
        b.onclick = function () { adminDevicesFor(b.getAttribute('data-e'), b.getAttribute('data-n')); };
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
    return '<div class="card"><h2>🔒 Login & PIN</h2><div class="hint">This phone stays signed in. ' +
      (a.expiresAt ? 'It renews every time you use the app; it expires only after 60 days without use (now ' + esc(String(a.expiresAt).slice(0, 10)) + ').' : '') + '</div>' +
      '<div class="hint">PIN: <b>' + esc(a.pin === 'SET' ? 'set' : a.pin === 'LOCKED' ? 'locked' : 'not set') + '</b>' + (a.pinRequired ? ' (required for your role)' : ' (optional)') + '</div>' +
      '<button ' + small('navy') + ' id="secPin">' + (a.pin === 'SET' ? 'Change PIN' : 'Set PIN') + '</button> <button ' + small('ghost') + ' id="secDev">My phones</button><div id="secOut"></div></div>';
  }
  function bindSecurityCard() {
    if ($('secPin')) $('secPin').onclick = function () {
      var a = (B && B.auth) || {};
      var first = a.pin === 'SET' ? window.VenusPinPrompt('VERIFY', 'Current PIN') : Promise.resolve({ pin: '' });
      first.then(function (cur) {
        if (!cur) return;
        return window.VenusPinPrompt('SET', 'New PIN').then(function (nw) {
          if (!nw) return;
          return VenusAPI.post({ action: 'setPin', pin: nw.pin, currentPin: cur.pin }, { noPrompt: true }).then(function (r) { toast(r.ok ? 'PIN saved / PIN சேமிக்கப்பட்டது' : (r.errors || []).join(' ')); if (r.ok) boot(); });
        });
      });
    };
    if ($('secDev')) $('secDev').onclick = function () {
      VenusAPI.post({ action: 'myDevices' }).then(function (r) {
        $('secOut').innerHTML = '<div class="list">' + (r.rows || []).filter(function (d) { return d.session; }).map(function (d) {
          return '<div class="item"><div><b>' + esc(d.name || d.deviceId) + (d.deviceId === r.current ? ' (this phone)' : '') + '</b><small>' + esc(d.status) + ' · last seen ' + esc(d.lastSeen) + '</small></div></div>';
        }).join('') + '</div>';
      });
    };
  }
  function adminSettings() {
    var s = B.settings;
    $('adminBody').innerHTML = '<div class="card"><h2>Settings (editable anytime)</h2>' +
      ['BIKE_RATE_PER_KM', 'CAR_RATE_PER_KM', 'TAXI_WARN_ABOVE', 'AUTO_WARN_ABOVE', 'MAX_TRIPS', 'LATE_SYNC_HOURS', 'CLOCK_SKEW_MINUTES', 'LATE_APPROVAL_HOURS'].map(function (k) {
        return '<label class="f"><span>' + k + '</span><input data-k="' + k + '" inputmode="decimal" value="' + esc(s[k]) + '"></label>';
      }).join('') + '<button class="btn lime" id="ssave" style="margin-top:12px">Save settings</button></div>';
    $('ssave').onclick = function () {
      var values = {};
      Array.prototype.forEach.call(document.querySelectorAll('[data-k]'), function (i) { values[i.getAttribute('data-k')] = i.value; });
      VenusAPI.post({ action: 'adminSettings', values: values }).then(function (r) { if (r.ok) { toast('Settings saved'); boot(); } else toast((r.errors || []).join(' ')); });
    };
  }
  function adminLate() {
    $('adminBody').innerHTML = '<div class="card"><h2>Late-entry approval</h2>' +
      '<div class="hint">After midnight, a trip can be attached to yesterday only if you enable this for that engineer + date. Single-use, expires in LATE_APPROVAL_HOURS. / நள்ளிரவுக்குப் பிறகு நேற்று தேதிக்கு இது தேவை.</div>' +
      '<label class="f"><span>Employee email</span><input id="le"></label>' +
      '<label class="f"><span>Date (yyyy-mm-dd)</span><input id="ld" placeholder="2026-12-04"></label>' +
      '<button class="btn lime" id="lon" style="margin-top:12px">Enable late entry</button>' +
      '<button class="btn danger" id="loff" style="margin-top:8px">Cancel approval</button>' +
      '<div id="llist" class="list" style="margin-top:12px"></div></div>';
    function refresh() {
      VenusAPI.post({ action: 'adminLateList' }).then(function (r) {
        $('llist').innerHTML = (r.rows || []).slice().reverse().slice(0, 20).map(function (x) {
          return '<div class="item"><div><b>' + esc(x.name || x.email) + '</b><small>' + esc(x.date) + ' · exp ' + esc(x.expiresAt) + '</small></div><span class="pill">' + esc(x.status) + '</span></div>';
        }).join('') || '<div class="hint">None yet.</div>';
      });
    }
    refresh();
    $('lon').onclick = function () {
      VenusAPI.post({ action: 'adminLateApproval', targetEmail: $('le').value, date: $('ld').value }).then(function (r) {
        toast(r.ok ? 'Enabled until ' + r.expiresAt : (r.errors || []).join(' ')); refresh();
      });
    };
    $('loff').onclick = function () {
      VenusAPI.post({ action: 'adminLateApproval', targetEmail: $('le').value, date: $('ld').value, cancel: true }).then(function () { toast('Cancelled'); refresh(); });
    };
  }
  function adminApprovals() {
    VenusAPI.post({ action: 'adminApprovals' }).then(function (r) {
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
    if (unread.length) out += '<div class="banner info"><b>🔔 ' + unread.length + ' new message' + (unread.length > 1 ? 's' : '') + '</b> — ' + esc(unread[0].title) + ' <button ' + small('navy') + ' id="goNotes">Open</button></div>';
    var active = (B.backdates || []).filter(function (g) { return g.active; })[0];
    if (active) out += '<div class="banner trip"><b>' + esc(active.kind === 'REEDIT' ? 'Re-edit' : 'Backdated entry') + ' allowed for ' + esc(active.date) + '</b><small style="color:#cbd5e1">until ' + esc(hhmm(active.expiresAt)) + ' IST · no location needed · travel only</small><div style="margin-top:10px"><button class="btn lime" id="goBackdate">Add backdated entry</button></div></div>';
    var needJ = (B.decisions || []).filter(function (d) { return (d.status === 'PARTIAL' || d.status === 'REJECTED') && !d.justification; });
    if (needJ.length) out += '<div class="banner bad"><b>' + esc(needJ[0].date) + ': ' + esc(needJ[0].status === 'REJECTED' ? 'rejected' : 'part approved (minus ' + inr(needJ[0].minus) + ')') + '</b><br>Reason: ' + esc(needJ[0].reason || '') + ' <button ' + small('navy') + ' id="goJustify">Add justification</button></div>';
    out += '<div class="card"><div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button ' + small('ghost') + ' id="goBdReq">Request backdate / re-edit (' + (B.backdateUsed || []).length + '/' + (B.backdateLimit || 3) + ' used this month)</button>' +
      (B.isManager ? '<button ' + small('navy') + ' id="goDash">Manager dashboard</button>' : '') +
      (B.canReviewPlaces ? '<button ' + small('ghost') + ' id="goPlaces">Frequent places</button>' : '') +
      (B.employee.superAdmin ? '<button ' + small('ghost') + ' id="goSuper">Super admin</button>' : '') + '</div></div>';
    return out;
  }
  function bindV11Home() {
    var m = { goNotes: 'notes', goBackdate: 'backdate', goBdReq: 'backdate', goJustify: 'day', goDash: 'dash', goPlaces: 'places', goSuper: 'super' };
    Object.keys(m).forEach(function (id) { var el = $(id); if (el) el.onclick = function () { go(m[id]); }; });
  }

  function viewNotes() {
    var rows = B.notifications || [];
    app.innerHTML = '<div class="card"><h2>Messages / செய்திகள்</h2><div class="list">' + (rows.length ? rows.map(function (n) {
      return '<div class="item"><div><b>' + (n.read ? '' : '🔵 ') + esc(n.title) + '</b><small>' + esc(n.at) + '</small><div style="white-space:pre-wrap;font-size:13px">' + esc(n.body) + '</div></div></div>';
    }).join('') : '<div class="hint">No messages.</div>') + '</div><button class="btn ghost" id="nRead" style="margin-top:10px">Mark all read</button></div>';
    $('nRead').onclick = function () { VenusAPI.post({ action: 'markNotificationsRead' }).then(function () { toast('Done'); boot(); }); };
  }

  function viewBackdate() {
    var active = (B.backdates || []).filter(function (g) { return g.active; });
    var types = B.backdateTypes || ['Bike', 'Car', 'Auto', 'Taxi', 'Bus', 'Train', 'Flight'];
    var html = '';
    if (active.length) {
      var g = active[0];
      html += '<div class="card"><h2>Backdated entry · ' + esc(g.date) + '</h2><div class="hint">Allowed until ' + esc(g.expiresAt) + ' IST. No location is recorded. Bills (lodge, food, other) can only be added by the office.</div>' +
        '<label class="f"><span>Mode</span><select id="bdMode">' + types.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('') + '</select></label>' +
        '<label class="f"><span>From</span><input id="bdFrom"></label><label class="f"><span>To / site</span><input id="bdTo" list="placeList"></label>' +
        '<div id="bdOdo"><label class="f"><span>Opening KM</span><input id="bdO" inputmode="numeric"></label><label class="f"><span>Closing KM</span><input id="bdC" inputmode="numeric"></label></div>' +
        '<div id="bdAmt" hidden><label class="f"><span>Amount ₹</span><input id="bdA" inputmode="decimal"></label></div>' +
        (g.kind === 'REEDIT' ? '<label class="f"><span>Actual time (HH:MM)</span><input id="bdT" placeholder="09:30"></label>' : '') +
        '<label class="f"><span>Notes</span><input id="bdN"></label>' +
        '<button class="btn lime" id="bdSave" style="margin-top:10px">Save backdated entry</button></div>';
    }
    html += '<div class="card"><h2>Request backdate / re-edit</h2><div class="hint">Max ' + (B.backdateLimit || 3) + ' days per month (used: ' + esc((B.backdateUsed || []).join(', ') || 'none') + '). The admin opens a 1–60 minute window. Re-edit: once a month, only for 3+ missed entries or one fully skipped day.</div>' +
      '<label class="f"><span>Date</span><input id="rqD" type="date"></label>' +
      '<label class="f"><span>Type</span><select id="rqK"><option value="BACKDATE">Backdated entry (missed trip)</option><option value="REEDIT">Re-edit with time adjustment</option></select></label>' +
      '<div id="rqRe" hidden><label class="f"><span>Missed entries that day</span><input id="rqM" inputmode="numeric" placeholder="3"></label>' +
      '<label class="f" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="rqS" style="width:auto;min-height:0"> Whole day skipped</label></div>' +
      '<label class="f"><span>Reason</span><input id="rqR" placeholder="Phone off / no network ..."></label>' +
      '<button class="btn navy" id="rqGo" style="margin-top:10px">Send request</button></div>' +
      '<div class="card"><h2>My requests</h2><div class="list">' + ((B.backdates || []).map(function (r) {
        return '<div class="item"><div><b>' + esc(r.date) + ' · ' + esc(r.kind) + '</b><small>' + esc(r.reason || '') + (r.note ? ' · ' + esc(r.note) : '') + '</small></div><span class="pill ' + (r.active ? 'ok' : r.status === 'DENIED' ? 'bad' : 'neutral') + '">' + esc(r.active ? 'OPEN NOW' : r.status) + '</span></div>';
      }).join('') || '<div class="hint">None.</div>') + '</div></div>' +
      '<datalist id="placeList">' + (B.places || []).map(function (p) { return '<option value="' + esc(p.name) + '">'; }).join('') + '</datalist>';
    app.innerHTML = html;
    $('rqK').onchange = function () { $('rqRe').hidden = this.value !== 'REEDIT'; };
    $('rqGo').onclick = function () {
      VenusAPI.post({ action: 'requestBackdate', date: $('rqD').value, kind: $('rqK').value, reason: $('rqR').value, missedCount: $('rqM').value, skippedDay: $('rqS').checked })
        .then(function (r) { toast(r.ok ? 'Request sent to the office' : (r.errors || []).join('\n')); if (r.ok) boot(); });
    };
    if (active.length) {
      var paint = function () { var m = $('bdMode').value, bike = m === 'Bike' || m === 'Car'; $('bdOdo').hidden = !bike; $('bdAmt').hidden = bike; };
      $('bdMode').onchange = paint; paint();
      $('bdSave').onclick = function () {
        var body = { action: 'submitBackdated', clientId: uuid(), entry: { date: active[0].date, mode: $('bdMode').value, from: $('bdFrom').value, to: $('bdTo').value,
          openingOdo: $('bdO').value, closingOdo: $('bdC').value, amount: $('bdA').value, notes: $('bdN').value, adjustedTime: $('bdT') ? $('bdT').value : '' } };
        VenusAPI.post(body).then(function (r) { toast(r.ok ? 'Saved ' + inr(r.charge) + ' for ' + r.date : (r.errors || []).join('\n')); if (r.ok) boot(); });
      };
    }
  }

  function decisionsHtml() {
    var ds = B.decisions || [];
    if (!ds.length) return '';
    return '<div class="card"><h2>Approvals of my days</h2><div class="list">' + ds.map(function (d) {
      var canJ = (d.status === 'PARTIAL' || d.status === 'REJECTED') && !d.justification;
      return '<div class="item" style="display:block"><div style="display:flex;justify-content:space-between"><b>' + esc(d.date) + ' · ' + inr(d.total) + '</b><span class="pill ' + (/APPROVED/.test(d.status) ? 'ok' : /REJECT|PARTIAL/.test(d.status) ? 'bad' : 'warn') + '">' + esc(d.status) + '</span></div>' +
        (d.reason ? '<small>Reason: ' + esc(d.reason) + (d.approvedAmount !== '' && d.approvedAmount != null ? ' · approved ' + inr(Number(d.approvedAmount)) + ' · minus ' + inr(Number(d.minus) || 0) : '') + '</small>' : '') +
        (d.justification ? '<small>My justification: ' + esc(d.justification) + '</small>' : '') +
        (canJ ? '<label class="f"><span>Justification (e.g. festival season, no bus)</span><input data-j="' + esc(d.id) + '"></label><button ' + small('navy') + ' data-js="' + esc(d.id) + '">Send justification</button>' : '') + '</div>';
    }).join('') + '</div></div>';
  }
  function bindDecisions() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-js]'), function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-js'), inp = document.querySelector('[data-j="' + id + '"]');
        VenusAPI.post({ action: 'justifyDay', submissionId: id, text: inp ? inp.value : '' }).then(function (r) { toast(r.ok ? 'Sent to your manager' : (r.errors || []).join(' ')); if (r.ok) boot(); });
      };
    });
  }

  // ---------- approvals with allowable / partial / reject (reason mandatory) / final after justification ----------
  function approvalItem(x) {
    var pend = /^PENDING/.test(x.status), just = x.status === 'JUSTIFIED';
    var over = x.allowable != null && x.dayTotal != null && Number(x.allowable) < Number(x.dayTotal);
    return '<div class="item" style="display:block"><div style="display:flex;justify-content:space-between"><div><b>' + esc(x.name) + '</b><small>' + esc(x.date) + ' · claimed ' + inr(x.dayTotal != null ? x.dayTotal : x.total) +
      (x.allowable != null ? ' · allowable ' + inr(x.allowable) + (over ? ' · <b style="color:#b91c1c">minus ' + inr(x.minusIfAllowable) + '</b>' : '') : '') + '</small></div>' +
      '<span class="pill ' + (/APPROVED/.test(x.status) ? 'ok' : /REJECT|PARTIAL/.test(x.status) ? 'bad' : 'warn') + '">' + esc(x.status) + '</span></div>' +
      (x.reason ? '<small>Reason: ' + esc(x.reason) + '</small>' : '') + (x.justification ? '<small>Justification: ' + esc(x.justification) + '</small>' : '') +
      (pend ? '<label class="f"><span>Reason (required for partial / reject)</span><input data-r="' + esc(x.id) + '"></label>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' + (over ? '' : '<button ' + small('lime') + ' data-d="approve" data-id="' + esc(x.id) + '">✓ Approve</button>') +
        '<button ' + small('navy') + ' data-d="partial" data-id="' + esc(x.id) + '">Approve allowable' + (x.allowable != null ? ' ' + inr(x.allowable) : '') + '</button>' +
        '<button ' + small('danger') + ' data-d="reject" data-id="' + esc(x.id) + '">✕ Reject (flag)</button></div>' : '') +
      (just ? '<label class="f"><span>Amount to approve (blank = full)</span><input data-fa="' + esc(x.id) + '" inputmode="decimal"></label><div style="display:flex;gap:6px;margin-top:6px">' +
        '<button ' + small('lime') + ' data-f="1" data-id="' + esc(x.id) + '">Accept justification</button><button ' + small('danger') + ' data-f="0" data-id="' + esc(x.id) + '">Not accepted</button></div>' : '') + '</div>';
  }
  function bindApprovalActions(root, after) {
    root.onclick = function (e) {
      var b = e.target.closest('[data-d],[data-f]'); if (!b) return;
      var id = b.getAttribute('data-id');
      if (b.hasAttribute('data-d')) {
        var r = root.querySelector('[data-r="' + id + '"]');
        VenusAPI.post({ action: 'decideDay', submissionId: id, decision: b.getAttribute('data-d'), reason: r ? r.value : '' })
          .then(function (res) { toast(res.ok ? res.status + (res.minus ? ' · minus ' + inr(res.minus) : '') : (res.errors || []).join(' ')); after(); });
      } else {
        var a = root.querySelector('[data-fa="' + id + '"]');
        VenusAPI.post({ action: 'finalDecision', submissionId: id, accept: b.getAttribute('data-f') === '1', amount: a ? a.value : '' })
          .then(function (res) { toast(res.ok ? res.status : (res.errors || []).join(' ')); after(); });
      }
    };
  }

  // ---------- manager dashboard + engineer report ----------
  function viewDash() {
    var parts = route.split('/'), sub = parts[1], email = decodeURIComponent(parts[2] || '');
    if (sub === 'eng' && email) return viewEngineer(email);
    app.innerHTML = '<div class="card"><h2>Manager dashboard</h2><div class="hint">Loading uploads…</div></div>';
    VenusAPI.post({ action: 'managerDashboard', from: B._dashFrom || '', to: B._dashTo || '' }).then(function (r) {
      if (!r.ok) { app.innerHTML = '<div class="card"><div class="banner bad">' + esc((r.errors || []).join(' ')) + '</div></div>'; return; }
      app.innerHTML = '<div class="card"><h2>Manager dashboard</h2>' +
        '<div style="display:flex;gap:8px"><label class="f" style="flex:1"><span>From</span><input type="date" id="dF" value="' + esc(r.from) + '"></label><label class="f" style="flex:1"><span>To</span><input type="date" id="dT" value="' + esc(r.to) + '"></label></div>' +
        '<button ' + small('ghost') + ' id="dGo">Refresh</button></div>' +
        '<div class="card"><h2>Waiting for decision (' + r.approvals.length + ')</h2><div class="list" id="dAppr">' + (r.approvals.map(approvalItem).join('') || '<div class="hint">Nothing pending.</div>') + '</div></div>' +
        '<div class="card"><h2>Engineers</h2><div class="chips">' + r.engineers.map(function (e) { return '<button class="chip chip-av" data-eng="' + esc(e.email) + '">' + avatarHtml(e.name, e.email, (r.thumbs || {})[e.email], 26) + ' ' + esc(e.name) + '</button>'; }).join('') + '</div></div>' +
        '<div class="card"><h2>All uploads (' + r.uploads.length + (r.truncated ? '+' : '') + ')</h2><div class="list">' + r.uploads.map(function (u) {
          return '<div class="item"><div style="display:flex;gap:8px;align-items:flex-start">' + avatarHtml(u.name, u.email, (r.thumbs || {})[u.email], 30) + '<div><b>' + esc(u.name) + ' · ' + esc(u.type) + '</b><small>' + esc(u.date) + ' ' + esc(hhmm(u.at)) + ' · ' + esc([u.from, u.to].filter(Boolean).join(' → ')) +
            (u.source && u.source !== 'NORMAL' ? ' · <b>' + esc(u.source) + '</b>' : '') + (u.flags ? ' · ⚠ ' + esc(u.flags) : '') + (u.bill ? ' · <a href="' + esc(u.bill) + '" target="_blank">bill</a>' : '') + '</small></div></div>' +
            '<div style="text-align:right"><b>' + inr(u.claim) + '</b><br><small>' + esc(u.payMode || '') + '</small><span class="pill">' + esc(u.status) + '</span></div></div>';
        }).join('') + '</div></div>';
      $('dGo').onclick = function () { B._dashFrom = $('dF').value; B._dashTo = $('dT').value; viewDash(); };
      Array.prototype.forEach.call(document.querySelectorAll('[data-eng]'), function (b) { b.onclick = function () { go('dash/eng/' + encodeURIComponent(b.getAttribute('data-eng'))); }; });
      bindApprovalActions($('dAppr'), viewDash);
    }).catch(function (e) { toast(e.message); });
  }

  function viewEngineer(email) {
    var month = B._engMonth || (B.today || '').slice(0, 7);
    app.innerHTML = '<div class="card"><h2>Engineer report</h2><div class="hint">Loading…</div></div>';
    VenusAPI.post({ action: 'engineerReport', targetEmail: email, month: month }).then(function (r) {
      if (!r.ok) { app.innerHTML = '<div class="card"><div class="banner bad">' + esc((r.errors || []).join(' ')) + '</div></div>'; return; }
      var total = r.breakdown.reduce(function (s, x) { return s + (Number(x[6]) || 0); }, 0);
      app.innerHTML = '<div class="card"><button ' + small('ghost') + ' id="eBack">← Dashboard</button><h2 style="margin-top:10px">' + esc(r.engineer.name) + ' · ' + esc(r.engineer.employeeId) + '</h2>' +
        '<label class="f"><span>Month (yyyy-MM or yyyy)</span><input id="eM" value="' + esc(r.month) + '"></label>' +
        '<div class="kpi"><div><b>' + inr(total) + '</b><span class="hint">Claims</span></div><div><b>' + r.days.length + '</b><span class="hint">Days</span></div><div><b>' + inr((r.money && r.money.advances && r.money.advances.balance) || 0) + '</b><span class="hint">Advance bal.</span></div></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button ' + small('lime') + ' id="eCsv">Excel (CSV)</button><button ' + small('navy') + ' id="ePdf">PDF</button>' +
        (r.fileUrl ? '<a ' + small('ghost') + ' href="' + esc(r.fileUrl) + '" target="_blank">Engineer Google Sheet (owner sign-in)</a>' : '') + '</div></div>' +
        '<div class="card"><h2>Per-date breakdown</h2><div class="list">' + (r.breakdown.map(function (x) {
          return '<div class="item"><div><b>' + esc(x[0]) + ' · ' + esc(x[1]) + '</b><small>' + esc([x[2], x[3]].filter(Boolean).join(' → ')) + (x[4] ? ' · ' + esc(x[4]) + ' km' : '') + (x[9] ? ' · ' + esc(x[9]) : '') + '</small></div><div style="text-align:right"><b>' + inr(x[6]) + '</b><br><small>' + esc(x[7]) + ' · ' + esc(x[8]) + '</small></div></div>';
        }).join('') || '<div class="hint">No entries.</div>') + '</div></div>';
      $('eBack').onclick = function () { go('dash'); };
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
    VenusAPI.post({ action: 'listPlaces' }).then(function (r) {
      if (!r.ok) { app.innerHTML = '<div class="card"><div class="banner bad">' + esc((r.errors || []).join(' ')) + '</div></div>'; return; }
      app.innerHTML = '<div class="card"><h2>Frequent places</h2><div class="hint">Saved automatically from engineer entries. Check the GST number/details and approve. No super-admin step.</div></div>' +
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
    VenusAPI.post({ action: 'superCompanyBooked' }).then(function (r) {
      if (!r.ok) { app.innerHTML = '<div class="card"><div class="banner bad">' + esc((r.errors || []).join(' ')) + '</div></div>'; return; }
      var months = Object.keys(r.byMonth).sort().map(function (k) { return { key: k, value: r.byMonth[k] }; });
      var types = Object.keys(r.byType).map(function (k) { return { key: k, value: r.byType[k] }; }).sort(function (a, b) { return b.value - a.value; });
      app.innerHTML = '<div class="card"><h2>Super admin · company-booked tickets</h2><div class="hint">Counted in totals, blocked from engineer claims. Add new tickets in Admin → Advances, EV, …, company tickets.</div>' +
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
    VenusAPI.post({ action: 'adminBackdateList' }).then(function (r) {
      $('adminBody').innerHTML = '<div class="card"><h2>Backdate / re-edit requests</h2><div class="hint">Grant a 1–60 minute window. Max 3 days per engineer per month (checked again on grant). Forgotten bills: use Admin entry.</div><div class="list" id="bdl">' +
        ((r.rows || []).map(function (x) {
          var open = String(x.status).toUpperCase() === 'REQUESTED';
          return '<div class="item" style="display:block"><div style="display:flex;justify-content:space-between"><b>' + esc(x.name) + ' · ' + esc(x.date) + ' · ' + esc(x.kind) + '</b><span class="pill ' + (open ? 'warn' : 'neutral') + '">' + esc(x.status) + '</span></div>' +
            '<small>' + esc(x.reason || '') + ' · used this month ' + x.usedThisMonth + '/3' + (x.expiresAt ? ' · until ' + esc(x.expiresAt) : '') + '</small>' +
            (open ? '<div style="display:flex;gap:6px;align-items:center;margin-top:6px"><input data-min="' + esc(x.id) + '" inputmode="numeric" value="15" style="width:70px"> min <button ' + small('lime') + ' data-g="' + esc(x.id) + '">Grant</button><button ' + small('danger') + ' data-x="' + esc(x.id) + '">Deny</button></div>' : '') + '</div>';
        }).join('') || '<div class="hint">No requests.</div>') + '</div></div>' +
        '<div class="card"><h2>Grant directly</h2><label class="f"><span>Engineer email</span><input id="gE"></label><label class="f"><span>Date</span><input id="gD" type="date"></label>' +
        '<label class="f"><span>Minutes (1–60)</span><input id="gM" value="15" inputmode="numeric"></label><button class="btn navy" id="gGo" style="margin-top:8px">Grant window</button></div>';
      $('bdl').onclick = function (e) {
        var g = e.target.closest('[data-g]'), x = e.target.closest('[data-x]');
        if (g) { var id = g.getAttribute('data-g'); VenusAPI.post({ action: 'adminGrantBackdate', id: id, minutes: Number(document.querySelector('[data-min="' + id + '"]').value) }).then(function (res) { toast(res.ok ? 'Open until ' + res.expiresAt : (res.errors || []).join(' ')); adminBackdates(); }); }
        if (x) { var note = prompt('Reason for denying?') || ''; VenusAPI.post({ action: 'adminDenyBackdate', id: x.getAttribute('data-x'), note: note }).then(function () { adminBackdates(); }); }
      };
      $('gGo').onclick = function () { VenusAPI.post({ action: 'adminGrantBackdate', targetEmail: $('gE').value, date: $('gD').value, minutes: Number($('gM').value) }).then(function (res) { toast(res.ok ? 'Open until ' + res.expiresAt : (res.errors || []).join(' ')); adminBackdates(); }); };
    });
  }

  function adminEntry() {
    var types = ['Bike', 'Car', 'Auto', 'Taxi', 'Bus', 'Train', 'Flight', 'Petrol', 'EV Charging', 'Lodge', 'Food', 'DA', 'Other', 'EXTRA'];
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
        toast('Live camera unavailable — using the phone camera capture (gallery cannot be fully blocked). This will be flagged.');
        fallbackFile(kind);
      });
    } else fallbackFile(kind);
  }
  function fallbackFile(kind) {
    var id = kind === 'open' ? 'fileOpen' : kind === 'close' ? 'fileClose' : 'fileBill';
    var el = $(id); if (el) el.click(); else toast('Camera not available');
  }
  function ingestFile(file, kind, source) {
    var reader = new FileReader();
    reader.onload = function () {
      var url = reader.result;
      var meta = { exifTime: '', fileTime: file.lastModified ? new Date(file.lastModified + 330 * 60000).toISOString().slice(0, 19).replace('T', ' ') : istNow(), photoSource: source || (window.VenusCamera && VenusCamera.flagFallback()) || 'file-fallback' };
      if (window.VenusCamera) {
        VenusCamera.metricsFromDataUrl(url, function (m) {
          if (!m.ok && !m.skipped) { toast('Photo unclear (' + m.reasons.join(', ') + '), retake / புகைப்படம் தெளிவாக இல்லை, மீண்டும் எடுக்கவும்.'); return; }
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
          else { draft[slot].uploading = false; toast('Photo upload failed'); }
          renderThumbs();
        });
    };
    img.src = dataUrl;
  }
  function renderThumbs() {
    function one(id, photo) {
      var el = $(id); if (!el) return;
      el.innerHTML = photo && (photo.thumb || photo.url) ? '<div class="thumb" style="background-image:url(\'' + (photo.thumb || '') + '\')"></div>' +
        (photo.check && photo.check !== 'OK' && !/UPLOAD TIME/.test(photo.check) ? '<span class="pill bad">' + esc(photo.check) + '</span>' : photo.check === 'OK' || (photo.check && /UPLOAD TIME/.test(photo.check)) ? '<span class="pill neutral">⏱ ' + esc(hhmm(photo.captureTime) || '') + '</span>' : '') : '';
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
      if (r.flag === 'OCR_MISMATCH') toast('OCR reading ' + r.compare.ocr + ' does not match the typed ' + r.compare.typed + ' — please check (OCR is not perfect).');
      renderThumbs();
    }).catch(function () {});
  }

  function getGps() {
    return new Promise(function (ok, bad) {
      if (!navigator.geolocation) { bad(new Error('GPS not available / GPS இல்லை')); return; }
      navigator.geolocation.getCurrentPosition(function (p) {
        ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy), time: istNow() });
      }, function (e) {
        bad(new Error(e && e.code === 1
          ? 'Location permission is required. Allow Location for this site and try again. / இருப்பிட அனுமதி கட்டாயம்.'
          : 'Could not get GPS. Turn on Location and try again. / GPS கிடைக்கவில்லை.'));
      }, { enableHighAccuracy: true, timeout: 25000, maximumAge: 15000 });
    });
  }

  function sendOrQueue(action, body) {
    body.action = action;
    if (!navigator.onLine) return VenusSync.enqueue(action, body).then(function (q) { toast('Saved offline — will sync when online / ஆஃப்லைனில் சேமிக்கப்பட்டது'); return q; });
    return VenusAPI.post(body).catch(function (e) {
      return VenusSync.enqueue(action, body).then(function (q) { toast('Network error — queued / பிணையம் இல்லை, வரிசையில்'); return q; });
    });
  }

  function saveStart() {
    draft.openingOdo = ($('openingOdo') && $('openingOdo').value) || draft.openingOdo;
    draft.startPlace = ($('startPlace') && $('startPlace').value) || draft.startPlace;
    draft.endPlace = ($('endPlace') && $('endPlace').value) || draft.endPlace;
    var needsOdo = !draft.skipOdo && (draft.vehicle === 'Bike' || draft.vehicle === 'Car' || draft.mode === 'Bike' || draft.mode === 'Car');
    if (needsOdo && !draft.openingOdo) { toast('Opening odometer required'); return; }
    if (needsOdo && !(draft.openingPhoto && (draft.openingPhoto.url || draft.openingPhoto.dataUrl))) { toast('Opening photo required'); return; }
    if (needsOdo && !draft.endPlace) { toast('Destination / site required'); return; }
    var btn = $('saveStart'); btn.disabled = true; btn.textContent = '📍 Getting GPS…';
    var body = null;
    getGps().then(function (g) {
      draft.startGps = g; btn.textContent = 'Saving…';
      // v13: Start and End are separate actions with separate client ids (the server keys idempotency by email+action+id).
      draft.startClientId = draft.startClientId || ('st-' + uuid());
      body = { action: 'startTrip', clientId: draft.startClientId, trip: {
        vehicle: draft.vehicle || draft.mode, date: (draft.capturedAt || B.today).slice(0, 10), openingOdo: draft.openingOdo,
        startPlace: draft.startPlace, destination: draft.endPlace, openingPhoto: photoRef(draft.openingPhoto), thumb: draft.openingPhoto && draft.openingPhoto.thumb, startGps: g
      } };
      return sendOrQueue('startTrip', body);
    }).then(function (res) {
      btn.disabled = false; btn.textContent = '💾 Save trip (temporary) / பயணம் சேமி';
      var r = res.result || res;
      if (r && r.ok && r.trip) { B.pendingTrip = r.trip; draft = {}; toast('Trip saved. Reopen to add closing. / பயணம் சேமிக்கப்பட்டது'); go('home'); }
      else if (res.queued) {
        // v13: keep the started trip on the phone so End works offline; reconciled with the server after sync.
        var lt = { local: true, clientId: body.clientId, vehicle: body.trip.vehicle, openingOdo: body.trip.openingOdo, startLocation: body.trip.startPlace,
          destination: body.trip.destination, startedAt: draft.capturedAt || istNow(), date: body.trip.date, startGps: body.trip.startGps,
          openingPhotoThumb: body.trip.thumb || '' };
        B.pendingTrip = lt; draft = {};
        VenusDB.set('localTrip', lt).then(function () { VenusDB.get('boot').then(function (cb) { if (cb) { cb.pendingTrip = lt; VenusDB.set('boot', cb); } }); });
        toast('Start saved offline — you can end the trip offline too / ஆஃப்லைனில் சேமிக்கப்பட்டது'); go('home');
      }
      else toast(((r && r.errors) || ['Not saved']).join(' '));
    }).catch(function (e) { btn.disabled = false; btn.textContent = '💾 Save trip (temporary) / பயணம் சேமி'; toast(e.message); });
  }

  function photoRef(p) { return p ? { url: p.url, id: p.id, captureTime: p.captureTime, check: p.check, dataUrl: p.url ? undefined : p.dataUrl } : null; }

  function submitPublic() {
    draft.capturedAt = draft.capturedAt || istNow();
    ['startPlace', 'endPlace', 'customerName', 'customerPlace', 'customerPhone', 'customerEmail', 'amount', 'closingOdo'].forEach(function (k) { if ($(k)) draft[k] = $(k).value; });
    var trip = {
      clientId: draft.clientId || uuid(), mode: draft.mode, startPlace: draft.startPlace, endPlace: draft.endPlace,
      customer: { id: draft.customerId, name: draft.customerName, place: draft.customerPlace, phone: draft.customerPhone, email: draft.customerEmail },
      amount: draft.amount, capturedAt: draft.capturedAt, requestedDate: ($('lateBox') && $('lateBox').checked && B.lateApproval) ? B.lateApproval.date : '',
      closingOdo: draft.closingOdo, openingPhoto: photoRef(draft.openingPhoto), closingPhoto: photoRef(draft.closingPhoto), billPhoto: photoRef(draft.billPhoto)
    };
    var pt = B.pendingTrip;
    if (pt && pt.local) { // v13: offline-started trip: send the opening facts too, in case the server copy is missing
      trip.openingOdo = pt.openingOdo; trip.startPlace = trip.startPlace || pt.startLocation; trip.endPlace = trip.endPlace || pt.destination;
      trip.startClientId = pt.clientId;
    }
    var btn = $('submitTrip'); if (btn) { btn.disabled = true; btn.textContent = '📍 Getting GPS…'; }
    getGps().then(function (g) {
      trip.endGps = g; trip.startGps = draft.startGps || (B.pendingTrip && B.pendingTrip.startGps) || g;
      if (btn) btn.textContent = 'Saving…';
      return maybeSaveCustomer().then(function () { return sendOrQueue('submitTrip', { action: 'submitTrip', clientId: trip.clientId, trip: trip }); });
    }).then(function (res) {
      if (btn) { btn.disabled = false; btn.textContent = 'Submit trip / சமர்ப்பி'; }
      var r = res.result || res;
      if (r && r.ok) {
        B.pendingTrip = null; draft = {}; VenusDB.set('localTrip', null); B.todayTripCount = r.todayTripCount || (B.todayTripCount || 0) + 1;
        toast('Saved ' + inr(r.charge) + (r.flags && r.flags.length ? ' · ' + r.flags.join(', ') : ''));
        go('home'); boot();
      } else if (res.queued) { toast('Saved offline'); B.pendingTrip = null; draft = {}; VenusDB.set('localTrip', null); go('home'); }
      else toast(((r && r.errors) || ['Not saved']).join('\n'));
    }).catch(function (e) { if (btn) { btn.disabled = false; btn.textContent = 'Submit trip / சமர்ப்பி'; } toast(e.message); });
  }

  function maybeSaveCustomer() {
    if (draft.customerId || !draft.customerName) return Promise.resolve();
    return sendOrQueue('saveCustomer', { action: 'saveCustomer', clientId: 'cu-' + uuid(), customer: { name: draft.customerName, place: draft.customerPlace, phone: draft.customerPhone, email: draft.customerEmail } })
      .then(function (res) {
        var r = res.result || res;
        if (r && r.duplicate && r.customer) {
          if (confirm('A similar customer already exists: ' + r.customer.name + ' (' + (r.matches[0].reasons || []).join(', ') + '). Use the existing record? / ஏற்கனவே உள்ள வாடிக்கையாளரைப் பயன்படுத்தவா?')) {
            draft.customerId = r.customer.id; draft.customerName = r.customer.name;
          } else {
            return VenusAPI.post({ action: 'saveCustomer', forceNew: true, customer: { name: draft.customerName, place: draft.customerPlace, phone: draft.customerPhone, email: draft.customerEmail } })
              .then(function (s) { if (s.customer) draft.customerId = s.customer.id; });
          }
        } else if (r && r.customer) draft.customerId = r.customer.id;
      });
  }

  // ======================= v12: languages, splash/welcome, status, profile photo, forced update =======================
  var I = window.VenusI18n || { t: function (k) { return k; }, nudge: function () { return ''; }, get: function () { return 'en'; }, set: function () {},
    info: function () { return { dir: 'ltr', quality: 'reviewed' }; }, select: function () { return ''; } };
  var PHOTO_MAX_PX = 1280, PHOTO_JPEG_Q = 0.7;
  var QCOUNT = 0, QTODAY = 0, PROFILE = '', UPDATE = null;
  var SHELL_FILES = ['./', './index.html', './styles.css', './config.js', './api.js', './db.js', './sync.js', './camera.js', './i18n.js', './app.js', './icons/logo.svg'];
  function T(k) { return I.t(k); }
  /** Engineer strings: English keeps the original bilingual text; other languages use the dictionary (English fallback). */
  function L(k, original) { return I.get() === 'en' ? original : I.t(k); }
  function langDir() { return (I.info() || {}).dir || 'ltr'; }
  function langNote() {
    var q = (I.info() || {}).quality;
    if (!q || q === 'reviewed') return '';
    return '<div class="hint">⚠ Machine-drafted translation' + (q === 'partial' ? ' (partial — some text stays in English)' : '') + '. Admin screens and reports stay in English. Please tell the office about mistakes.</div>';
  }
  function applyNavLabels() {
    var map = { home: ['🏠', 'nav_today', 'Today'], trip: ['➕', 'nav_trip', 'Trip'], queue: ['📤', 'nav_queue', 'Queue'], day: ['📊', 'nav_summary', 'Summary'] };
    Array.prototype.forEach.call(document.querySelectorAll('.nav button[data-go]'), function (b) {
      var m = map[b.getAttribute('data-go')]; if (!m) return;
      b.innerHTML = '<span>' + m[0] + '</span>' + esc(L(m[1], m[2]));
    });
  }
  function prettyDate(iso) {
    try {
      var code = I.get(), loc = code === 'en' || code === 'tanglish' ? 'en-IN' : code + '-IN';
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
    var lab = { submitted: T('st_submitted'), pending: T('st_pending'), 'in-trip': T('st_trip'), queued: T('st_queued') }[st];
    var cls = st === 'submitted' ? 'ok' : st === 'pending' ? 'bad' : 'warn';
    return '<div class="card status-card ' + cls + '" id="statusCard"><div class="sc-row">' + avatarHtml(B.employee.name, B.employee.email, myPhoto(), 48) +
      '<div style="flex:1" dir="' + langDir() + '"><div class="hint">' + esc(T('status_title')) + ' · ' + esc(prettyDate(B.today)) + '</div><b class="sc-state">' + esc(lab) + '</b>' +
      '<div class="hint">' + (ts.entries != null ? ts.entries : (B.todayTripCount || 0)) + ' ' + esc(T('entries')) + (ts.amount ? ' · ' + inr(ts.amount) : '') + (QCOUNT ? ' · 📤 ' + QCOUNT : '') + '</div></div></div>' +
      '<div class="sc-nudge">' + esc(I.nudge(st)) + '</div></div>';
  }
  function viewWelcome() {
    var st = todayState(), code = I.get();
    app.innerHTML = '<div class="welcome">' +
      '<button class="av-btn w-avatar" id="wAv" title="Profile photo">' + avatarHtml(B.employee.name, B.employee.email, myPhoto(), 104) + '<span class="w-cam">📷</span></button>' +
      '<div dir="' + langDir() + '"><div class="w-hello">' + esc(T('hello')) + ',</div><h2 class="w-name">' + esc(B.employee.name) + '</h2>' +
      '<div class="w-date">' + esc(prettyDate(B.today)) + '</div></div>' +
      '<div class="w-nudge ' + st + '">' + esc(I.nudge(st)) + '</div>' +
      (code !== 'en' && code !== 'tanglish' && I.has && I.has(nudgeKey(st)) ? '<div class="hint" dir="' + langDir() + '" style="margin-top:6px">' + esc(T(nudgeKey(st))) + '</div>' : '') +
      '<button class="btn lime" id="wStart" style="margin-top:22px">' + esc(T('start')) + ' →</button>' +
      '<label class="f w-lang"><span>🌐 ' + esc(T('language')) + '</span>' + I.select('wLang') + '</label>' + langNote() + '</div>';
    $('wStart').onclick = function () { go('home'); };
    $('wLang').onchange = function () { I.set(this.value); render(); };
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
      '<div class="hint">Saved on this phone. A small copy (128 px) is backed up to the company Drive in the background so the office can see it.</div>' +
      '<div class="row" style="margin-top:12px"><label class="btn navy">📷 ' + esc(T('camera')) + '<input type="file" accept="image/*" capture="user" id="ppCam" hidden></label>' +
      '<label class="btn ghost">🖼 ' + esc(T('gallery')) + '<input type="file" accept="image/*" id="ppGal" hidden></label></div>' +
      '<button class="btn ghost" id="ppClose" style="margin-top:8px">Close</button></div>';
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
    }).catch(function () { toast('Could not read that photo'); });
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
  route = 'welcome'; // v12: welcome screen after the splash on every open
  try { history.replaceState(null, '', location.pathname + location.search + '#welcome'); } catch (e) {}
  requestPersistentStorage();
  var splashAt = Date.now();
  readLink().then(loadProfile).then(boot).then(function () { VenusSync.start(); VenusSync.run(); refreshLocal(); checkUpdate(); })
    .catch(function () {}).then(function () { setTimeout(hideSplash, Math.max(0, 900 - (Date.now() - splashAt))); });
  setTimeout(hideSplash, 6000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { VenusSync.run(); refreshLocal(); checkUpdate(); }
  });
  window.addEventListener('pageshow', function () { VenusSync.run(); });
  setInterval(checkUpdate, 15 * 60000);
})();
