/* Apps Script JSON API client. text/plain POST avoids a CORS preflight. Follow redirects. */
(function (w) {
  function auth() { return w.VENUS_AUTH || { e: '', k: '' }; }
  function deviceId() {
    try {
      var id = localStorage.getItem('venusDeviceId');
      if (!id) { id = (crypto.randomUUID && crypto.randomUUID()) || ('dev-' + Date.now() + '-' + Math.random().toString(16).slice(2)); localStorage.setItem('venusDeviceId', id); }
      return id;
    } catch (e) { return ''; }
  }
  function parse(text) {
    try { return JSON.parse(text); }
    catch (e) { throw new Error('Server did not return JSON. If you see a Google sign-in page, the web-app access may not be “Anyone, even anonymous” yet.'); }
  }
  function get(action, extra) {
    var q = Object.assign({ api: 1, action: action, e: auth().e, k: auth().k, deviceId: deviceId() }, extra || {});
    var usp = new URLSearchParams();
    Object.keys(q).forEach(function (k) { if (q[k] != null && q[k] !== '') usp.set(k, q[k]); });
    return fetch(w.VENUS_API + '?' + usp.toString(), { method: 'GET', credentials: 'omit', redirect: 'follow' })
      .then(function (r) { return r.text(); }).then(parse);
  }
  function post(body) {
    body = Object.assign({ e: auth().e, k: auth().k, deviceId: deviceId(), userAgent: (navigator.userAgent || '').slice(0, 180) }, body || {});
    return fetch(w.VENUS_API, {
      method: 'POST', credentials: 'omit', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(function (r) { return r.text(); }).then(parse);
  }
  w.VenusAPI = { get: get, post: post };
})(window);
