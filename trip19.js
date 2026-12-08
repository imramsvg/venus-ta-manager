/* v19 batch 1: trip Start / End helpers (pure, no DOM) — shared by Bike and Car (own vehicle) and by Auto/Taxi (silent GPS). */
(function (root) {
  'use strict';
  function gpsPoint(g) {
    if (!g) return null;
    if (typeof g === 'string') { var m = g.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/); if (!m) return null; g = { lat: Number(m[1]), lng: Number(m[2]) }; }
    var lat = Number(g.lat), lng = Number(g.lng);
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
    return { lat: lat, lng: lng, acc: g.acc };
  }
  function r1(n) { return Math.round(n * 10) / 10; }
  function haversineKm(a, b) {
    a = gpsPoint(a); b = gpsPoint(b); if (!a || !b) return null;
    var R = 6371, rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return r1(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
  }
  function isOwnVehicle(mode) { return mode === 'Bike' || mode === 'Car'; }
  function isAutoTaxi(mode) { return mode === 'Auto' || mode === 'Taxi'; }
  /** Numbers only: keep digits and one dot. */
  function numbersOnly(s) {
    s = String(s == null ? '' : s).replace(/[^\d.]/g, '');
    var i = s.indexOf('.');
    if (i >= 0) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, '');
    return s;
  }
  /** Closing odometer check: { ok, km, reason: '' | 'empty' | 'low' | 'jump' } (jump = soft warning). */
  function closingCheck(opening, closing, maxJump) {
    maxJump = maxJump || 1000;
    var c = String(closing == null ? '' : closing).trim();
    if (!c) return { ok: false, km: null, reason: 'empty' };
    var o = Number(opening), k = Number(c);
    if (!isFinite(k)) return { ok: false, km: null, reason: 'empty' };
    if (isFinite(o) && k < o) return { ok: false, km: r1(k - o), reason: 'low' };
    var km = isFinite(o) ? r1(k - o) : null;
    if (km !== null && km > maxJump) return { ok: true, km: km, reason: 'jump' };
    return { ok: true, km: km, reason: '' };
  }
  /** GPS km: road (server) when known else straight-line. { km, source } */
  function gpsKm(startGps, endGps, roadKm) {
    var straight = haversineKm(startGps, endGps);
    if (roadKm !== undefined && roadKm !== null && roadKm !== '' && isFinite(Number(roadKm)) && Number(roadKm) >= 0) return { km: r1(Number(roadKm)), source: 'road', straightKm: straight };
    if (straight === null) return { km: null, source: 'none', straightKm: null };
    return { km: straight, source: 'straight', straightKm: straight };
  }
  function nearText(g) { g = gpsPoint(g); return g ? 'Near ' + g.lat.toFixed(4) + ', ' + g.lng.toFixed(4) : ''; }
  /** Should an auto-filled place overwrite the field? Manual edits always win unless this is an explicit refresh. */
  function mayAutofill(state, refresh) { return !!refresh || !state || state.source !== 'manual' || !String(state.value || '').trim(); }
  /** Bill attachment (Auto/Taxi only): image or PDF, PDF <= 5 MB. */
  function attachmentCheck(mode, file) {
    if (!isAutoTaxi(mode)) return { ok: false, reason: 'mode' };
    if (!file) return { ok: false, reason: 'none' };
    var type = String(file.type || '');
    if (!/^image\//.test(type) && type !== 'application/pdf') return { ok: false, reason: 'type' };
    if (type === 'application/pdf' && file.size > 5 * 1024 * 1024) return { ok: false, reason: 'big' };
    return { ok: true, pdf: type === 'application/pdf' };
  }
  var api = { gpsPoint: gpsPoint, haversineKm: haversineKm, isOwnVehicle: isOwnVehicle, isAutoTaxi: isAutoTaxi, numbersOnly: numbersOnly,
    closingCheck: closingCheck, gpsKm: gpsKm, nearText: nearText, mayAutofill: mayAutofill, attachmentCheck: attachmentCheck };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.VenusTrip19 = api;
})(typeof window !== 'undefined' ? window : this);
