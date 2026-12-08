/*
 * Apps Script JSON API client. text/plain POST avoids a CORS preflight. Follow redirects.
 * v13 device login: the personal link (?e=&k=) is only an INVITE. On first open it is exchanged for a random
 * per-device token (the server stores only its SHA-256). The token goes in the POST body, never in a URL.
 * Phones that still hold a v12 link (localStorage venusAuth) are exchanged silently on the first v13 open.
 * v14: a NEW device login also needs a Google account check. The app sends the person to the "Venus Google check"
 * page (Apps Script, runs as the signed-in Google user); it returns here with #att=<signed attestation>, which is sent
 * with the invite exchange. The server refuses it unless the Google account equals the employee email on the link.
 * The pending invite + one-time nonce survive that round trip in localStorage for at most 30 minutes.
 */
(function (w) {
  var LS_SESSION = 'venusSession', LS_LEGACY = 'venusAuth';
  var S = null;        // { dt, e, deviceId, expiresAt }
  var LEGACY = null;   // { e, k } from a v12 install (migration only)
  var INVITE = null;   // { e, k } from the URL of THIS page load (kept in memory only)
  var exchanging = null;
  var AUTH_LOST = { INVALID: 1, REVOKED: 1, EXPIRED: 1, BLOCKED: 1, NONE: 1, DEVICE_REQUIRED: 1 };
  var LS_PENDING = 'venusPendingInvite', LS_NONCE = 'venusAttNonce', PENDING_MS = 30 * 60 * 1000;
  var ATT = '';        // attestation from the Google check page (this page load only)

  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function idb(k, v) { if (!w.VenusDB) return Promise.resolve(null); return (arguments.length > 1 ? w.VenusDB.set(k, v) : w.VenusDB.get(k)).catch(function () { return null; }); }

  /** Old v12 local device id: sent once at exchange so a super admin's existing soft binding carries over. */
  function tr(k, p) { return w.VenusI18n ? w.VenusI18n.t(k, p) : k; }
  function curLang() { return w.VenusI18n ? w.VenusI18n.get() : 'ta'; }
  function legacyDeviceId() { try { return localStorage.getItem('venusDeviceId') || ''; } catch (e) { return ''; } }
  function deviceName() {
    var ua = navigator.userAgent || '';
    var os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Device';
    var br = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    return os + ' · ' + br;
  }
  function parse(text) {
    try { return JSON.parse(text); }
    catch (e) { throw new Error(tr('srv_not_json')); }
  }
  function raw(body) {
    return fetch(w.VENUS_API, {
      method: 'POST', credentials: 'omit', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ lang: curLang() }, body)) // v15: server messages come back in this language
    }).then(function (r) { return r.text(); }).then(parse);
  }
  function saveSession(s) {
    S = s; lsSet(LS_SESSION, s); idb('session', s);
    LEGACY = null; lsSet(LS_LEGACY, null); idb('auth', null); // the link is never kept after the exchange
  }

  /** Load a saved session (localStorage, then IndexedDB for iOS storage resets) and any v12 link to migrate. */
  function init() {
    S = lsGet(LS_SESSION);
    LEGACY = lsGet(LS_LEGACY);
    restorePending();
    if (LEGACY && !(LEGACY.e && LEGACY.k)) LEGACY = null;
    if (S && S.dt) return Promise.resolve(S);
    return idb('session').then(function (s) {
      if (s && s.dt) { S = s; lsSet(LS_SESSION, s); return S; }
      if (LEGACY) return null;
      return idb('auth').then(function (a) { if (a && a.e && a.k) LEGACY = a; return null; });
    });
  }
  function setInvite(e, k) {
    if (!(e && k)) return;
    INVITE = { e: String(e).trim().toLowerCase(), k: String(k).trim() };
    lsSet(LS_PENDING, { e: INVITE.e, k: INVITE.k, at: Date.now() });
  }
  function clearPending() { lsSet(LS_PENDING, null); lsSet(LS_NONCE, null); ATT = ''; }
  /** v14: restore an invite that is waiting for the Google check (same browser, within 30 minutes). */
  function restorePending() {
    var p = lsGet(LS_PENDING);
    if (!p || !p.e || !p.k || !(Date.now() - (p.at || 0) < PENDING_MS)) { if (p) lsSet(LS_PENDING, null); return; }
    if (!INVITE) INVITE = { e: p.e, k: p.k };
  }
  function setAtt(a) { ATT = String(a || '').trim(); }
  function hasAtt() { return !!ATT; }
  function nonce() {
    var n = lsGet(LS_NONCE);
    if (n && n.v && Date.now() - (n.at || 0) < PENDING_MS) return n.v;
    var b = new Uint8Array(24); (w.crypto || w.msCrypto).getRandomValues(b);
    var v = btoa(String.fromCharCode.apply(null, b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    lsSet(LS_NONCE, { v: v, at: Date.now() });
    return v;
  }
  /** URL of the Google check page for the current invite/session (fresh one-time nonce). */
  function googleUrl(attestUrl) {
    lsSet(LS_NONCE, null);
    var inv = INVITE || LEGACY;
    if (inv) lsSet(LS_PENDING, { e: inv.e, k: inv.k, at: Date.now() });
    return attestUrl + (attestUrl.indexOf('?') >= 0 ? '&' : '?') + 'n=' + encodeURIComponent(nonce()) + '&e=' + encodeURIComponent(email());
  }
  function attFields() { var n = lsGet(LS_NONCE); return ATT ? { att: ATT, nonce: (n && n.v) || '' } : {}; }
  function hasLogin() { return !!((S && S.dt) || INVITE || LEGACY); }
  function session() { return S; }
  function email() { return (S && S.e) || (INVITE && INVITE.e) || (LEGACY && LEGACY.e) || ''; }

  /** Exchange an invite (URL link or old v12 link) for a device token. Network errors keep the invite for later. */
  function exchange(inv) {
    if (exchanging) return exchanging;
    var body = Object.assign({ action: 'exchangeInvite', e: inv.e, k: inv.k, legacyDeviceId: legacyDeviceId(), deviceName: deviceName(), userAgent: (navigator.userAgent || '').slice(0, 180) }, attFields());
    ATT = ''; // an attestation is single-use
    exchanging = raw(body)
      .then(function (res) {
        if (res && res.ok && res.token) {
          saveSession({ dt: res.token, e: (res.employee && res.employee.email) || inv.e, deviceId: res.deviceId, expiresAt: res.expiresAt, at: Date.now() });
          if (inv === INVITE) INVITE = null;
          clearPending();
          return { ok: true, session: S, pinGate: res.pinGate, carriedOver: res.carriedOver };
        }
        // v14: Google check needed / wrong Google account: keep the invite so the person can (re)do the check.
        if (res && res.needGoogle) return res;
        clearPending();
        if (inv === LEGACY) { LEGACY = null; lsSet(LS_LEGACY, null); idb('auth', null); }
        if (inv === INVITE) INVITE = null;
        return res || { ok: false, errors: [tr('login_failed')] };
      })
      .finally(function () { exchanging = null; });
    return exchanging;
  }
  /** Make sure we have a device token: a fresh URL invite wins (switch person), then the v12 link (migration). */
  function ensureSession() {
    if (INVITE && (!S || !S.dt || S.e !== INVITE.e)) return exchange(INVITE);
    if (INVITE && S && S.dt && S.e === INVITE.e) { INVITE = null; lsSet(LS_PENDING, null); }
    if (S && S.dt && ATT) return reverify();
    if (S && S.dt) return Promise.resolve({ ok: true, session: S });
    if (LEGACY) return exchange(LEGACY);
    return Promise.resolve({ ok: false, auth: 'NONE' });
  }
  /** v14: the super admin forced a re-check: send this device's fresh attestation. */
  function reverify() {
    var b = Object.assign({ action: 'reverifyDevice', dt: S.dt, userAgent: (navigator.userAgent || '').slice(0, 180) }, attFields());
    ATT = '';
    return raw(b).then(function (res) {
      if (res && res.ok) { lsSet(LS_NONCE, null); return { ok: true, session: S, reverified: true }; }
      if (res && res.auth && AUTH_LOST[res.auth]) forget(res.auth);
      return res || { ok: false };
    });
  }
  function forget(reason) {
    S = null; lsSet(LS_SESSION, null); idb('session', null);
    if (w.VenusOnAuthLost) try { w.VenusOnAuthLost(reason); } catch (e) {}
  }

  /** Ask for the PIN (UI hook from app.js), verify/set it, then the caller retries. */
  function pinFlow(mode, msg) {
    if (!w.VenusPinPrompt) return Promise.resolve(false);
    return w.VenusPinPrompt(mode, msg).then(function (ans) {
      if (!ans) return false;
      var body = mode === 'SET' ? { action: 'setPin', pin: ans.pin } : { action: 'verifyPin', pin: ans.pin };
      return post(body, { noPrompt: true }).then(function (r) {
        if (r && r.ok) return true;
        return pinFlow(r && r.needPin === 'LOCKED' ? 'LOCKED' : mode, (r && r.errors && r.errors[0]) || tr('try_again'));
      });
    });
  }

  /**
   * POST with the device token. opts.noPrompt: never open the PIN sheet (background sync).
   * Auth loss: a fresh URL invite is re-exchanged once; otherwise the app shows "open your link again".
   */
  function post(body, opts) {
    opts = opts || {};
    body = body || {};
    // v19: every API call counts for the global loader (shown after 150 ms, hidden when the last one ends)
    var counted = false;
    if (w.VenusLoader && !opts.silentLoader) { counted = true; w.VenusLoader.begin(); }
    var done = function (x) { if (counted) { counted = false; w.VenusLoader.end(); } return x; };
    return ensureSession().catch(function () { return null; }).then(function () {
      var b = Object.assign({}, body, { userAgent: (navigator.userAgent || '').slice(0, 180) });
      if (S && S.dt) b.dt = S.dt;
      else if (LEGACY) { b.e = LEGACY.e; b.k = LEGACY.k; } // offline-migration fallback only (server grace period, engineers)
      delete b.deviceId;
      return raw(b).then(function (res) {
        if (res && res.auth && AUTH_LOST[res.auth]) {
          if (INVITE && b.dt) { S = null; return exchange(INVITE).then(function (x) { return x && x.ok ? post(body, opts) : res; }); }
          if (b.dt || res.auth === 'BLOCKED') forget(res.auth);
          return res;
        }
        if (res && res.needPin && !opts.noPrompt && !opts._retried) {
          return pinFlow(res.needPin, res.errors && res.errors[0]).then(function (done) {
            return done ? post(body, Object.assign({}, opts, { _retried: true })) : res;
          });
        }
        return res;
      });
    }).then(done, function (e) { done(); throw e; });
  }
  /** v15: save the language on the account (Employees 'language' column) so a new phone and the daily reminder use it.
   *  Without a login (or offline) the choice stays marked "unsynced" on this phone and is sent after the next login. */
  function syncLanguage(code) {
    if (!(S && S.dt) || !navigator.onLine) return Promise.resolve(false);
    return post({ action: 'setLanguage', lang: code }, { noPrompt: true }).then(function (r) {
      if (r && r.ok && w.VenusI18n && w.VenusI18n.get() === code) w.VenusI18n.markSynced();
      return !!(r && r.ok);
    }).catch(function () { return false; });
  }
  /** Kept for old call sites: everything is POST now (no token in any URL). */
  function get(action, extra) { return post(Object.assign({ action: action }, extra || {})); }

  w.VenusAPI = { init: init, setInvite: setInvite, hasLogin: hasLogin, session: session, email: email, ensureSession: ensureSession,
    exchange: exchange, post: post, get: get, pinFlow: pinFlow, forget: forget, setAtt: setAtt, hasAtt: hasAtt, googleUrl: googleUrl, reverify: reverify, syncLanguage: syncLanguage };
})(window);
