/*
 * Apps Script JSON API client. text/plain POST avoids a CORS preflight. Follow redirects.
 * v13 device login: the personal link (?e=&k=) is only an INVITE. On first open it is exchanged for a random
 * per-device token (the server stores only its SHA-256). The token goes in the POST body, never in a URL.
 * Phones that still hold a v12 link (localStorage venusAuth) are exchanged silently on the first v13 open.
 */
(function (w) {
  var LS_SESSION = 'venusSession', LS_LEGACY = 'venusAuth';
  var S = null;        // { dt, e, deviceId, expiresAt }
  var LEGACY = null;   // { e, k } from a v12 install (migration only)
  var INVITE = null;   // { e, k } from the URL of THIS page load (kept in memory only)
  var exchanging = null;
  var AUTH_LOST = { INVALID: 1, REVOKED: 1, EXPIRED: 1, BLOCKED: 1, NONE: 1, DEVICE_REQUIRED: 1 };

  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function idb(k, v) { if (!w.VenusDB) return Promise.resolve(null); return (arguments.length > 1 ? w.VenusDB.set(k, v) : w.VenusDB.get(k)).catch(function () { return null; }); }

  /** Old v12 local device id: sent once at exchange so a super admin's existing soft binding carries over. */
  function legacyDeviceId() { try { return localStorage.getItem('venusDeviceId') || ''; } catch (e) { return ''; } }
  function deviceName() {
    var ua = navigator.userAgent || '';
    var os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Device';
    var br = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    return os + ' · ' + br;
  }
  function parse(text) {
    try { return JSON.parse(text); }
    catch (e) { throw new Error('Server did not return JSON. If you see a Google sign-in page, the web-app access may not be “Anyone, even anonymous” yet.'); }
  }
  function raw(body) {
    return fetch(w.VENUS_API, {
      method: 'POST', credentials: 'omit', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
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
    if (LEGACY && !(LEGACY.e && LEGACY.k)) LEGACY = null;
    if (S && S.dt) return Promise.resolve(S);
    return idb('session').then(function (s) {
      if (s && s.dt) { S = s; lsSet(LS_SESSION, s); return S; }
      if (LEGACY) return null;
      return idb('auth').then(function (a) { if (a && a.e && a.k) LEGACY = a; return null; });
    });
  }
  function setInvite(e, k) { if (e && k) INVITE = { e: String(e).trim().toLowerCase(), k: String(k).trim() }; }
  function hasLogin() { return !!((S && S.dt) || INVITE || LEGACY); }
  function session() { return S; }
  function email() { return (S && S.e) || (INVITE && INVITE.e) || (LEGACY && LEGACY.e) || ''; }

  /** Exchange an invite (URL link or old v12 link) for a device token. Network errors keep the invite for later. */
  function exchange(inv) {
    if (exchanging) return exchanging;
    exchanging = raw({ action: 'exchangeInvite', e: inv.e, k: inv.k, legacyDeviceId: legacyDeviceId(), deviceName: deviceName(), userAgent: (navigator.userAgent || '').slice(0, 180) })
      .then(function (res) {
        if (res && res.ok && res.token) {
          saveSession({ dt: res.token, e: (res.employee && res.employee.email) || inv.e, deviceId: res.deviceId, expiresAt: res.expiresAt, at: Date.now() });
          if (inv === INVITE) INVITE = null;
          return { ok: true, session: S, pinGate: res.pinGate, carriedOver: res.carriedOver };
        }
        if (inv === LEGACY) { LEGACY = null; lsSet(LS_LEGACY, null); idb('auth', null); }
        if (inv === INVITE) INVITE = null;
        return res || { ok: false, errors: ['Login failed'] };
      })
      .finally(function () { exchanging = null; });
    return exchanging;
  }
  /** Make sure we have a device token: a fresh URL invite wins (switch person), then the v12 link (migration). */
  function ensureSession() {
    if (INVITE && (!S || !S.dt || S.e !== INVITE.e)) return exchange(INVITE);
    if (S && S.dt) return Promise.resolve({ ok: true, session: S });
    if (LEGACY) return exchange(LEGACY);
    return Promise.resolve({ ok: false, auth: 'NONE' });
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
        return pinFlow(r && r.needPin === 'LOCKED' ? 'LOCKED' : mode, (r && r.errors && r.errors[0]) || 'Try again');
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
    });
  }
  /** Kept for old call sites: everything is POST now (no token in any URL). */
  function get(action, extra) { return post(Object.assign({ action: action }, extra || {})); }

  w.VenusAPI = { init: init, setInvite: setInvite, hasLogin: hasLogin, session: session, email: email, ensureSession: ensureSession,
    exchange: exchange, post: post, get: get, pinFlow: pinFlow, forget: forget };
})(window);
