/* v19: Venus target-reticle loader + thin top progress bar.
 * - shown when a navigation renders, or when any API request is pending for more than 150 ms
 * - after 8 s: "still loading…" + Retry
 * - pointer-events: none (never blocks taps); the retry button re-enables pointer events
 * - prefers-reduced-motion: static pulsing reticle in the centre */
(function (w) {
  var SHOW_DELAY = 150, SLOW_AFTER = 8000;
  var pending = 0, navHolds = 0, showTimer = null, slowTimer = null, jumpTimer = null, visible = false, retryFn = null;
  var root = null, reticle = null, bar = null, text = null, slow = null;
  function reduced() { try { return !!(w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }
  function tr(k) { try { return w.VenusI18n ? w.VenusI18n.t(k) : k; } catch (e) { return k; } }
  function build() {
    if (root) return;
    bar = document.createElement('div'); bar.id = 'v19Bar'; bar.className = 'v19-bar'; bar.setAttribute('aria-hidden', 'true');
    root = document.createElement('div'); root.id = 'v19Loader'; root.className = 'v19-loader'; root.setAttribute('aria-hidden', 'true');
    reticle = document.createElement('div'); reticle.className = 'v19-reticle';
    reticle.innerHTML = '<svg viewBox="0 0 100 100" width="72" height="72" aria-hidden="true">' +
      '<path d="M50 50 L50 8 A42 42 0 0 0 8 50 Z" fill="#1890d0"/>' +
      '<path d="M50 50 L92 50 A42 42 0 0 0 50 8 Z" fill="#78b840"/>' +
      '<path d="M50 50 L50 92 A42 42 0 0 0 92 50 Z" fill="#1890d0"/>' +
      '<path d="M50 50 L8 50 A42 42 0 0 0 50 92 Z" fill="#78b840"/>' +
      '<line x1="50" y1="0" x2="50" y2="100" stroke="#fff" stroke-width="3"/>' +
      '<line x1="0" y1="50" x2="100" y2="50" stroke="#fff" stroke-width="3"/>' +
      '<circle cx="50" cy="50" r="43" fill="none" stroke="#fff" stroke-width="2" opacity=".9"/></svg>';
    text = document.createElement('div'); text.className = 'v19-loadtext'; text.setAttribute('role', 'status'); text.setAttribute('aria-live', 'polite');
    slow = document.createElement('div'); slow.className = 'v19-slow'; slow.hidden = true;
    root.appendChild(reticle); root.appendChild(text); root.appendChild(slow);
    document.body.appendChild(bar); document.body.appendChild(root);
  }
  function place() {
    if (reduced()) { reticle.style.left = '50%'; reticle.style.top = '45%'; return; }
    var hdr = document.querySelector('header.app'), nav = document.getElementById('nav');
    var top = (hdr ? hdr.getBoundingClientRect().bottom : 0) + 50;
    var bottom = (nav && !nav.hidden ? nav.getBoundingClientRect().top : w.innerHeight) - 60;
    if (bottom < top + 20) bottom = top + 20;
    var x = 50 + Math.random() * Math.max(10, w.innerWidth - 100);
    var y = top + Math.random() * (bottom - top);
    reticle.style.left = Math.round(x) + 'px'; reticle.style.top = Math.round(y) + 'px';
  }
  function active() { return pending > 0 || navHolds > 0; }
  function show() {
    build();
    if (visible) return;
    visible = true;
    text.textContent = tr('loading');
    root.classList.toggle('reduced', reduced());
    root.classList.add('on'); bar.classList.add('on');
    place();
    clearInterval(jumpTimer);
    if (!reduced()) jumpTimer = setInterval(function () { reticle.classList.remove('jump'); void reticle.offsetWidth; reticle.classList.add('jump'); place(); }, 900);
    clearTimeout(slowTimer);
    slowTimer = setTimeout(function () {
      if (!visible) return;
      slow.hidden = false;
      slow.innerHTML = '<span>' + tr('still_loading') + '</span>' + (retryFn ? ' <button type="button" class="btn ghost v19-retry" id="v19Retry">' + tr('retry') + '</button>' : '');
      var b = document.getElementById('v19Retry');
      if (b) b.onclick = function () { var f = retryFn; hide(true); if (f) try { f(); } catch (e) {} };
    }, SLOW_AFTER);
  }
  function hide(force) {
    if (!force && active()) return;
    clearTimeout(showTimer); showTimer = null;
    clearTimeout(slowTimer); clearInterval(jumpTimer);
    if (!root) return;
    visible = false;
    root.classList.remove('on'); bar.classList.remove('on'); slow.hidden = true;
  }
  function schedule() {
    build();
    if (active()) { if (!visible && !showTimer) showTimer = setTimeout(function () { showTimer = null; if (active()) show(); }, SHOW_DELAY); }
    else hide();
  }
  w.VenusLoader = {
    begin: function () { pending++; schedule(); },
    end: function () { pending = Math.max(0, pending - 1); schedule(); },
    /** A navigation: show the reticle at once (no 150 ms wait), hold briefly so the new screen paints. */
    nav: function (ms) {
      navHolds++; build(); show();
      setTimeout(function () { navHolds = Math.max(0, navHolds - 1); schedule(); }, ms || 250);
    },
    setRetry: function (fn) { retryFn = fn; },
    isVisible: function () { return visible; },
    pending: function () { return pending; }
  };
})(window);
