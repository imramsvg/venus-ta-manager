/* Live in-app camera (getUserMedia). File-picker with capture=environment is only a fallback and is flagged. */
(function (w) {
  var overlay, video, stream, lastSource = 'live-camera';
  function tr(k, p) { return w.VenusI18n ? w.VenusI18n.t(k, p) : k; } // v15: chosen language

  function laplacianVariance(data, w, h) {
    var gray = new Float32Array(w * h), i, x, y, s = 0, s2 = 0, n = 0;
    for (i = 0; i < w * h; i++) {
      var o = i * 4;
      gray[i] = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
    }
    for (y = 1; y < h - 1; y++) {
      for (x = 1; x < w - 1; x++) {
        var v = -gray[(y - 1) * w + x] - gray[(y + 1) * w + x] - gray[y * w + (x - 1)] - gray[y * w + (x + 1)] + 4 * gray[y * w + x];
        s += v; s2 += v * v; n++;
      }
    }
    if (!n) return 0;
    var mean = s / n;
    return (s2 / n) - mean * mean;
  }
  function brightnessOf(data) {
    var t = 0, n = data.length / 4, i;
    for (i = 0; i < data.length; i += 4) t += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    return t / n;
  }
  function metricsFromDataUrl(dataUrl, cb) {
    var img = new Image();
    img.onload = function () {
      var c = document.createElement('canvas');
      var max = 320, sc = Math.min(1, max / Math.max(img.width, img.height));
      c.width = Math.max(8, Math.round(img.width * sc));
      c.height = Math.max(8, Math.round(img.height * sc));
      var ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, c.width, c.height);
      var pix = ctx.getImageData(0, 0, c.width, c.height).data;
      var lap = laplacianVariance(pix, c.width, c.height);
      var br = brightnessOf(pix);
      var reasons = [];
      if (lap < 80) reasons.push('blurry');
      if (br < 40) reasons.push('too dark');
      if (br > 230) reasons.push('too bright');
      cb({ ok: reasons.length === 0, laplacian: Math.round(lap * 10) / 10, brightness: Math.round(br * 10) / 10, reasons: reasons });
    };
    img.onerror = function () { cb({ ok: true, laplacian: 0, brightness: 0, reasons: [], skipped: true }); };
    img.src = dataUrl;
  }

  function closeCam() {
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null; video = null;
  }

  function openLive(onCapture, onFail) {
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { onFail('unsupported'); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }).then(function (s) {
      stream = s;
      overlay = document.createElement('div');
      overlay.className = 'cam-overlay';
      overlay.innerHTML = '<video playsinline autoplay muted></video><div class="cam-bar">' +
        '<button type="button" class="btn ghost" data-act="cancel">' + tr('cancel') + '</button>' +
        '<button type="button" class="btn lime" data-act="shot">' + tr('cam_capture') + '</button></div>' +
        '<div class="cam-msg hint">' + tr('cam_hint') + '</div>';
      document.body.appendChild(overlay);
      video = overlay.querySelector('video');
      video.srcObject = s;
      video.play && video.play();
      overlay.addEventListener('click', function (e) {
        var act = e.target.getAttribute('data-act');
        if (act === 'cancel') { closeCam(); }
        if (act === 'shot') {
          var c = document.createElement('canvas');
          c.width = video.videoWidth || 1280;
          c.height = video.videoHeight || 720;
          c.getContext('2d').drawImage(video, 0, 0);
          var url = c.toDataURL('image/jpeg', 0.85);
          metricsFromDataUrl(url, function (m) {
            if (!m.ok) {
              var msg = overlay.querySelector('.cam-msg');
              msg.className = 'cam-msg err';
              msg.textContent = tr('photo_unclear', { r: m.reasons.map(function (x) { return tr({ blurry: 'cl_blurry', 'too dark': 'cl_dark', 'too bright': 'cl_bright' }[x] || x); }).join(', ') });
              return;
            }
            closeCam();
            lastSource = 'live-camera';
            onCapture(url, m, 'live-camera');
          });
        }
      });
    }).catch(function () { onFail('denied'); });
  }

  w.VenusCamera = {
    lastSource: function () { return lastSource; },
    metricsFromDataUrl: metricsFromDataUrl,
    take: function (onCapture, onFallbackNeeded) {
      openLive(onCapture, function () {
        lastSource = 'file-fallback';
        onFallbackNeeded();
      });
    },
    flagFallback: function () { lastSource = 'file-fallback'; return 'file-fallback'; }
  };
})(window);
