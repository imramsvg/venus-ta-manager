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
    }
  };

  function go(name) { route = name; history.replaceState(null, '', '#' + name); render(); }
  window.addEventListener('hashchange', function () { route = (location.hash || '#home').replace(/^#/, '') || 'home'; render(); });

  function readLink() {
    var q = new URLSearchParams(location.search);
    var e = q.get('e') || '', k = q.get('k') || '';
    if (e && k) {
      AUTH = { e: e, k: k };
      window.VENUS_AUTH = AUTH;
      try { localStorage.setItem('venusAuth', JSON.stringify(AUTH)); } catch (err) {}
      history.replaceState(null, '', location.pathname + location.hash);
      return Promise.resolve(AUTH);
    }
    try {
      var saved = JSON.parse(localStorage.getItem('venusAuth') || 'null');
      if (saved && saved.e && saved.k) AUTH = saved;
    } catch (err) {}
    if (window.VENUS_AUTH && window.VENUS_AUTH.e && window.VENUS_AUTH.k) AUTH = window.VENUS_AUTH;
    window.VENUS_AUTH = AUTH;
    if (AUTH.e && AUTH.k) return Promise.resolve(AUTH);
    return VenusDB.get('auth').then(function (a) {
      if (a && a.e && a.k) AUTH = a;
      window.VENUS_AUTH = AUTH;
      return AUTH;
    });
  }

  function boot() {
    if (!AUTH.e || !AUTH.k) { renderLogin(); return Promise.resolve(); }
    return VenusAPI.get('bootstrap').then(function (b) {
      if (!b || !b.ok) throw new Error((b && b.errors && b.errors[0]) || 'Could not load');
      B = b;
      VenusDB.set('auth', AUTH);
      VenusDB.set('boot', b);
      $('nav').hidden = false;
      $('navAdmin').hidden = !b.employee.admin;
      render();
    }).catch(function (e) {
      return VenusDB.get('boot').then(function (cached) {
        if (cached) { B = cached; B._offline = true; $('nav').hidden = false; $('navAdmin').hidden = !cached.employee.admin; render(); toast('Offline — using last saved data / இணையம் இல்லை'); }
        else renderLogin(e.message);
      });
    });
  }

  function renderLogin(err) {
    $('nav').hidden = true;
    app.innerHTML = '<div class="card login"><div class="logo">V</div><h2>Venus TA Manager</h2>' +
      '<p class="hint">Open the personal link that the office sent you (it has your name token). The link is saved on this phone after the first open. / அலுவலகம் அனுப்பிய தனிப்பட்ட இணைப்பைத் திறக்கவும்.</p>' +
      (err ? '<div class="banner bad">' + esc(err) + '</div>' : '') + '</div>';
  }

  function render() {
    if (!B && route !== 'login') { /* still booting */ return; }
    var map = { home: viewHome, trip: viewTrip, start: viewStart, end: viewEnd, queue: viewQueue, day: viewDay, admin: viewAdmin };
    var key = route.split('/')[0];
    (map[key] || viewHome)();
    Array.prototype.forEach.call(document.querySelectorAll('.nav button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-go') === (key === 'start' || key === 'end' ? 'trip' : key));
    });
  }

  function viewHome() {
    var late = B.lateApproval, pend = B.pendingTrip, trips = B.todayTrips || [];
    app.innerHTML =
      (B._offline ? '<div class="banner warn">You are offline. Trips will be saved on this phone and synced later. / இணையம் இல்லை — பயணங்கள் பின்னர் அனுப்பப்படும்.</div>' : '') +
      (late ? '<div class="banner info"><b>Late entry approved for ' + esc(late.date) + '</b> until ' + esc(hhmm(late.expiresAt) || late.expiresAt) + '. New trips can be attached to that date. / தாமத அனுமதி உண்டு.</div>' : '') +
      (pend ? '<div class="banner trip"><b>🟢 Trip started at ' + esc(hhmm(pend.startedAt)) + ', add closing odometer</b><small style="color:#cbd5e1">' + esc(pend.vehicle) + ' · opening ' + esc(pend.openingOdo) + ' km' + (pend.destination ? ' · → ' + esc(pend.destination) : '') + '</small><div style="margin-top:10px"><button class="btn lime" id="goEnd">End trip / பயணம் முடி</button></div></div>' : '') +
      '<div class="card welcome-ish"><div style="display:flex;align-items:center;gap:12px">' +
      '<div style="width:44px;height:44px;border-radius:50%;background:var(--navy);color:var(--lime);display:flex;align-items:center;justify-content:center;font-weight:800">' + esc((B.employee.name || 'V').charAt(0)) + '</div>' +
      '<div><b>' + esc(B.employee.name) + '</b><div class="hint">' + esc(B.employee.designation || B.employee.role) + ' · ' + esc(B.employee.email) + '</div></div></div>' +
      '<div class="kpi"><div><b>' + (B.todayTripCount || 0) + ' / ' + (B.settings.MAX_TRIPS || 10) + '</b><span class="hint">Trips today</span></div>' +
      '<div><b>' + inr((trips || []).reduce(function (s, t) { return s + (Number(t.amount) || 0); }, 0)) + '</b><span class="hint">Today claim</span></div>' +
      '<div><b>₹' + B.rates.Bike + '/₹' + B.rates.Car + '</b><span class="hint">Bike / Car km</span></div></div>' +
      (B.money ? '<div class="money"><div><b>' + inr((B.money.advances && B.money.advances.balance) || 0) + '</b><span class="hint">Advance balance (advances − claims)</span></div><div><b>' + inr((B.money.ev && B.money.ev.balance) || 0) + '</b><span class="hint">EV credit balance</span></div></div>' : '') +
      ((B.deviceBinding && B.deviceBinding.required && !B.deviceBinding.ok) ? '<div class="banner warn">' + esc((B.deviceBinding.errors && B.deviceBinding.errors[0]) || 'This device is waiting for super-admin approval. Binding is soft (stored on the phone).') + '</div>' : '') +
      '</div>' +
      '<div class="card"><h2>Today · ' + esc(B.today) + '</h2><div class="list" id="tripList">' +
      (trips.length ? trips.map(tripRow).join('') : '<div class="hint">No trips yet. Tap + Trip after each visit. / இன்னும் பயணம் இல்லை.</div>') +
      '</div><button class="btn lime" id="goTrip" style="margin-top:12px">+ New trip / புதிய பயணம்</button></div>';
    var gt = $('goTrip'); if (gt) gt.onclick = function () { go(pend ? 'end' : 'trip'); };
    var ge = $('goEnd'); if (ge) ge.onclick = function () { go('end'); };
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
      evLocation: draft.evLocation, evUnits: draft.evUnits, daState: draft.daState, date: (draft.attachYesterday && B.lateApproval) ? B.lateApproval.date : B.today,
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
    draft.mode = p.vehicle; draft.clientId = draft.clientId || uuid(); draft.capturedAt = draft.capturedAt || istNow();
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
      sendOrQueue('cancelTrip', { action: 'cancelTrip' }).then(function () { B.pendingTrip = null; toast('Trip cancelled'); go('home'); boot(); });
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
      }).join('') : '<div class="hint">No days yet.</div>') + '</div></div>';
  }

  function viewAdmin() {
    if (!B.employee.admin) { app.innerHTML = '<div class="card">Admin only.</div>'; return; }
    app.innerHTML = '<div class="card"><h2>Admin</h2>' +
      '<button class="btn navy" id="aEmp">Employees / ஊழியர்கள்</button>' +
      '<button class="btn ghost" id="aSet" style="margin-top:8px">Rates & settings / கட்டணம்</button>' +
      '<button class="btn ghost" id="aLate" style="margin-top:8px">Late-entry approvals / தாமத அனுமதி</button>' +
      '<button class="btn ghost" id="aAppr" style="margin-top:8px">Approvals / ஒப்புதல்</button>' +
      '<button class="btn ghost" id="aMore" style="margin-top:8px">Advances, EV, DA, lodge, company tickets, devices</button>' +
      '<button class="btn ghost" id="aRep" style="margin-top:8px">Download Excel / month report</button></div>' +
      '<div id="adminBody"></div>';
    $('aEmp').onclick = adminEmployees;
    $('aSet').onclick = adminSettings;
    $('aLate').onclick = adminLate;
    $('aAppr').onclick = adminApprovals;
    $('aRep').onclick = adminReports;
    $('aMore').onclick = adminMore;
  }

  function adminEmployees() {
    VenusAPI.post({ action: 'adminEmployees' }).then(function (r) {
      var rows = (r.employees || []);
      $('adminBody').innerHTML = '<div class="card"><h2>Employees</h2><div class="list">' + rows.map(function (e) {
        return '<div class="item"><div><b>' + esc(e.name) + '</b><small>' + esc(e.email) + ' · ' + esc(e.mobile || '') + ' · ' + esc(e.role) + '</small></div></div>';
      }).join('') + '</div>' +
        '<h2 style="margin-top:16px">Add / edit</h2>' +
        '<label class="f"><span>Name</span><input id="en"></label><label class="f"><span>Email</span><input id="ee"></label>' +
        '<label class="f"><span>Mobile</span><input id="em" placeholder="+91..."></label>' +
        '<label class="f"><span>Designation</span><input id="ed"></label>' +
        '<label class="f"><span>Role</span><select id="er"><option value="service_engineer">Service Engineer</option><option value="service_manager">Service Manager</option><option value="accounts">Accounts</option><option value="technical_head">Technical Head</option></select></label>' +
        '<label class="f"><span>Manager email</span><input id="eman"></label>' +
        '<button class="btn lime" id="esave" style="margin-top:12px">Save employee</button>' +
        '<div class="hint" id="elink"></div></div>';
      $('esave').onclick = function () {
        VenusAPI.post({ action: 'adminSaveEmployee', employee: { name: $('en').value, email: $('ee').value, mobile: $('em').value, designation: $('ed').value, role: $('er').value, manager_email: $('eman').value, active: 'Y', remind: 'Y' } })
          .then(function (res) {
            if (!res.ok) { toast((res.errors || []).join(' ')); return; }
            $('elink').innerHTML = 'Personal PWA link (send only to this person):<br><input readonly value="' + esc(res.pwaUrl) + '" onclick="this.select()">';
            toast('Saved');
          });
      };
    }).catch(function (e) { toast(e.message); });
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
      $('adminBody').innerHTML = '<div class="card"><h2>Approvals</h2><div class="list">' + (r.rows || []).map(function (x) {
        return '<div class="item"><div><b>' + esc(x.name) + '</b><small>' + esc(x.date) + ' · ' + inr(x.total) + '</small></div>' +
          (x.status === 'PENDING' ? '<div><button class="btn lime" data-a="approve" data-id="' + esc(x.id) + '" style="min-height:40px;padding:8px 10px;width:auto">✓</button> ' +
            '<button class="btn danger" data-a="reject" data-id="' + esc(x.id) + '" style="min-height:40px;padding:8px 10px;width:auto">✕</button></div>'
            : '<span class="pill ' + (x.status === 'APPROVED' ? 'ok' : 'bad') + '">' + esc(x.status) + '</span>') + '</div>';
      }).join('') + '</div></div>';
      $('adminBody').onclick = function (e) {
        var b = e.target.closest('[data-a]'); if (!b) return;
        VenusAPI.post({ action: b.getAttribute('data-a') === 'reject' ? 'rejectDay' : 'approveDay', submissionId: b.getAttribute('data-id') })
          .then(function (res) { toast(res.ok ? res.status : (res.errors || []).join(' ')); adminApprovals(); });
      };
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
        (B.employee.superAdmin ? '<div class="card"><h2>Block / archive engineer</h2><div class="hint">History is copied to Archive tabs and live sheets are renamed, not deleted. The token stops working. A later hire with the same mobile gets a new employee ID and new sheets.</div>' +
        '<label class="f"><span>Engineer</span><select id="blE">' + empOpts + '</select></label>' +
        '<label class="f"><span>Resignation date</span><input id="blD" type="date"></label>' +
        '<label class="f"><span>Reason</span><input id="blR"></label>' +
        '<button class="btn danger" id="blS" style="margin-top:8px">Block and archive</button></div>' +
        '<div class="card"><h2>Roles</h2><div class="hint">Super admin can add or remove super admins and admins. Admins still sign in only with their personal link.</div>' +
        '<label class="f"><span>Engineer</span><select id="rlE">' + empOpts + '</select></label>' +
        '<label class="f"><span>Role</span><select id="rlR"><option value="">(keep)</option><option>service_engineer</option><option>service_manager</option><option>accounts</option><option>technical_head</option><option>owner</option></select></label>' +
        '<label class="f"><span>Admin</span><select id="rlA"><option value="">(keep)</option><option value="Y">Yes</option><option value="N">No</option></select></label>' +
        '<label class="f"><span>Super admin</span><select id="rlS"><option value="">(keep)</option><option value="Y">Yes</option><option value="N">No</option></select></label>' +
        '<button class="btn lime" id="rlGo" style="margin-top:8px">Save role</button></div>' +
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
      if ($('rlGo')) $('rlGo').onclick = function () {
        postA({ action: 'adminSetRole', targetEmail: $('rlE').value, role: $('rlR').value, admin: $('rlA').value, superAdmin: $('rlS').value });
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
      var max = 1600, k = Math.min(1, max / Math.max(img.width, img.height));
      var c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      var resized = c.toDataURL('image/jpeg', 0.8);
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
    getGps().then(function (g) {
      draft.startGps = g; btn.textContent = 'Saving…';
      var body = { action: 'startTrip', clientId: draft.clientId || uuid(), trip: {
        vehicle: draft.vehicle || draft.mode, date: (draft.capturedAt || B.today).slice(0, 10), openingOdo: draft.openingOdo,
        startPlace: draft.startPlace, destination: draft.endPlace, openingPhoto: photoRef(draft.openingPhoto), thumb: draft.openingPhoto && draft.openingPhoto.thumb, startGps: g
      } };
      return sendOrQueue('startTrip', body);
    }).then(function (res) {
      btn.disabled = false; btn.textContent = '💾 Save trip (temporary) / பயணம் சேமி';
      var r = res.result || res;
      if (r && r.ok && r.trip) { B.pendingTrip = r.trip; toast('Trip saved. Reopen to add closing. / பயணம் சேமிக்கப்பட்டது'); go('home'); }
      else if (res.queued) { toast('Start saved offline'); go('home'); }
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
    var btn = $('submitTrip'); if (btn) { btn.disabled = true; btn.textContent = '📍 Getting GPS…'; }
    getGps().then(function (g) {
      trip.endGps = g; trip.startGps = draft.startGps || (B.pendingTrip && B.pendingTrip.startGps) || g;
      if (btn) btn.textContent = 'Saving…';
      return maybeSaveCustomer().then(function () { return sendOrQueue('submitTrip', { action: 'submitTrip', clientId: trip.clientId, trip: trip }); });
    }).then(function (res) {
      if (btn) { btn.disabled = false; btn.textContent = 'Submit trip / சமர்ப்பி'; }
      var r = res.result || res;
      if (r && r.ok) {
        B.pendingTrip = null; B.todayTripCount = r.todayTripCount || (B.todayTripCount || 0) + 1;
        toast('Saved ' + inr(r.charge) + (r.flags && r.flags.length ? ' · ' + r.flags.join(', ') : ''));
        go('home'); boot();
      } else if (res.queued) { toast('Saved offline'); B.pendingTrip = null; go('home'); }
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

  $('nav').addEventListener('click', function (e) {
    var b = e.target.closest('[data-go]'); if (!b) return;
    go(b.getAttribute('data-go'));
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () {});
  }

  route = (location.hash || '#home').replace(/^#/, '') || 'home';
  readLink().then(boot).then(function () { VenusSync.start(); });
})();
