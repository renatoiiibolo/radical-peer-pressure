// act2.js
//
// Act 2 of the lab: one bird, one error. 500 lone birds fly with a noisy compass and their sideways errors pile up.
(function () {
  'use strict';
  const P = window.Phys, S = window.Shared, $ = S.$, C = S.C, MONO = S.MONO, makePlot = S.makePlot;
  const M = 500, NMAX = 100, SEG = NMAX + 1;
  const state = { sigmaDeg: 26, n: 40, w: 2 };
  const KM = P.NIGHT_KM, km = function (nights) {
    const v = nights * KM;
    return v >= 1000 ? (v / 1000).toFixed(1) + ' thousand km' : Math.round(v) + ' km';
  };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let seed = 777, Z = new Float32Array(M * NMAX);
  const X = new Float32Array(M * SEG), Y = new Float32Array(M * SEG);
  let st = { s: 0, hit: 0, prog: 0, sTh: 0, hitTh: 0, progTh: 0 };
  const play = { t: state.n, anim: false };
  const ctx = $('a2Canvas').getContext('2d');
  let W = 600, H = 500, dirty = true, last = performance.now(), released = false;

  function drawNormals() {
    const nz = P.normalSampler(P.mulberry32(seed));
    for (let i = 0; i < Z.length; i++) Z[i] = nz();
  }
  const rad = function () {
    return state.sigmaDeg * Math.PI / 180;
  };

  // Every bird reuses the same standard-normal draws, scaled by sigma, so dragging the slider widens the cone smoothly.
  function simulate() {
    const s = rad(), n = state.n;
    for (let i = 0; i < M; i++) {
      let x = 0, y = 0;
      const b = i * SEG;
      X[b] = 0;
      Y[b] = 0;
      for (let t = 0; t < NMAX; t++) {
        const e = s * Z[i * NMAX + t];
        x += Math.cos(e);
        y += Math.sin(e);
        X[b + t + 1] = x;
        Y[b + t + 1] = y;
      }
    }
    let sy = 0, syy = 0, sx = 0, hits = 0;
    for (let i = 0; i < M; i++) {
      const y = Y[i * SEG + n], dx = X[i * SEG + n] - n;
      sy += y;
      syy += y * y;
      sx += X[i * SEG + n];
      if (dx * dx + y * y <= state.w * state.w) hits++;
    }
    const mean = sy / M;
    st.s = Math.sqrt(Math.max(0, syy / M - mean * mean));
    st.hit = hits / M;
    st.prog = sx / (M * n);
    st.sTh = Math.sqrt(P.lateralVariance(n, s));
    st.hitTh = P.diskHitProbability(n, s, state.w);
    st.progTh = P.progressPerNight(s);
  }
  function stdAt(t) {
    let a = 0, b = 0;
    for (let i = 0; i < M; i++) {
      const y = Y[i * SEG + t];
      a += y;
      b += y * y;
    }
    const m = a / M;
    return Math.sqrt(Math.max(0, b / M - m * m));
  }

  // The stage
  function fitStage() {
    const el = $('a2Stage');
    W = el.clientWidth;
    H = el.clientHeight;
    const d = Math.min(2, window.devicePixelRatio || 1), cv = $('a2Canvas');
    cv.width = Math.round(W * d);
    cv.height = Math.round(H * d);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    dirty = true;
  }
  function geom() {
    const ml = 44, mr = 30, mt = 66, mb = 34, n = state.n, ymax = Math.max(state.w * 1.7, 3.3 * st.sTh, 2);
    return { ml: ml, mr: mr, mt: mt, mb: mb, ymax: ymax, X: function (x) {
      return ml + x / (n * 1.02) * (W - ml - mr);
    }, Y: function (y) {
      return mt + (ymax - y) / (2 * ymax) * (H - mt - mb);
    }
    };
  }
  function drawStage() {
    const c = ctx, g = geom(), n = state.n, w = state.w, t = play.t, ft = Math.floor(t);
    const bgd = c.createLinearGradient(0, 0, 0, H);
    bgd.addColorStop(0, '#060a1c');
    bgd.addColorStop(1, '#0d1842');
    c.fillStyle = bgd;
    c.fillRect(0, 0, W, H);
    // grid and labels
    c.font = MONO;
    c.lineWidth = 1;
    c.strokeStyle = 'rgba(120,140,220,0.14)';
    c.fillStyle = C.dim;
    const ys = g.ymax > 12 ? 5 : g.ymax > 6 ? 2 : 1;
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    for (let v = -Math.floor(g.ymax / ys) * ys; v <= g.ymax; v += ys) {
      c.beginPath();
      c.moveTo(g.ml, g.Y(v) + 0.5);
      c.lineTo(W - g.mr, g.Y(v) + 0.5);
      c.stroke();
      c.fillText(String(v), g.ml - 6, g.Y(v));
    }
    const xs = n > 60 ? 20 : 10;
    c.textAlign = 'center';
    c.textBaseline = 'top';
    for (let v = 0; v <= n; v += xs) {
      c.beginPath();
      c.moveTo(g.X(v) + 0.5, g.mt);
      c.lineTo(g.X(v) + 0.5, H - g.mb);
      c.stroke();
      c.fillText(String(v), g.X(v), H - g.mb + 6);
    }
    c.textBaseline = 'bottom';
    c.fillText('nights flown', (g.ml + W - g.mr) / 2, H - 4);
    c.save();
    c.translate(11, (g.mt + H - g.mb) / 2);
    c.rotate(-Math.PI / 2);
    c.textBaseline = 'top';
    c.fillText('sideways offset (1 night ≈ ' + KM + ' km)', 0, 0);
    c.restore();
    c.setLineDash([6, 5]);
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.beginPath();
    c.moveTo(g.X(0), g.Y(0));
    c.lineTo(g.X(n), g.Y(0));
    c.stroke();
    c.setLineDash([]);
    // theory envelope: one and two standard deviations
    [1, 2].forEach(function (k) {
      c.strokeStyle = k === 1 ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.35)';
      c.lineWidth = 1.4;
      c.setLineDash([5, 4]);
      [1, -1].forEach(function (sg) {
        c.beginPath();
        for (let u = 0; u <= n; u += 0.5) {
          const yy = sg * k * Math.sqrt(P.lateralVariance(u, rad()));
          if (u === 0) c.moveTo(g.X(u), g.Y(yy));
          else c.lineTo(g.X(u), g.Y(yy));
        }
        c.stroke();
      });
    });
    c.setLineDash([]);
    // paths up to the current night
    c.strokeStyle = 'rgba(255,191,71,0.07)';
    c.lineWidth = 1;
    c.beginPath();
    for (let i = 0; i < M; i++) {
      const b = i * SEG;
      c.moveTo(g.X(0), g.Y(0));
      for (let u = 1; u <= ft; u++) c.lineTo(g.X(X[b + u]), g.Y(Y[b + u]));
      if (ft < n) {
        const f = t - ft;
        c.lineTo(g.X(X[b + ft] + f * (X[b + ft + 1] - X[b + ft])), g.Y(Y[b + ft] + f * (Y[b + ft + 1] - Y[b + ft])));
      }
    }
    c.stroke();
    // the target at the end of the route
    // the target is a disk of radius w around the goal; the sideways axis is stretched, so it is drawn as an ellipse
    const tx = g.X(n), ty = g.Y(0), rx = w * (W - g.ml - g.mr) / (n * 1.02), ry = w * (H - g.mt - g.mb) / (2 * g.ymax);
    c.fillStyle = 'rgba(123,224,166,0.2)';
    c.strokeStyle = C.ok;
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(tx, ty, rx, ry, 0, 0, 6.283);
    c.fill();
    c.stroke();
    c.fillStyle = C.ok;
    c.textAlign = 'center';
    c.textBaseline = 'bottom';
    c.fillText('target', tx, ty - ry - 4);
    // bird heads: green inside the target at the end, amber otherwise
    for (let i = 0; i < M; i++) {
      const b = i * SEG;
      let x, y;
      if (ft >= n) {
        x = X[b + n];
        y = Y[b + n];
      } else {
        const f = t - ft;
        x = X[b + ft] + f * (X[b + ft + 1] - X[b + ft]);
        y = Y[b + ft] + f * (Y[b + ft + 1] - Y[b + ft]);
      }
      c.fillStyle = ft >= n && (x - n) * (x - n) + y * y <= w * w ? C.ok : C.pole;
      c.globalAlpha = ft >= n ? 0.85 : 0.9;
      c.beginPath();
      c.arc(g.X(x), g.Y(y), 1.9, 0, 6.283);
      c.fill();
    }
    c.globalAlpha = 1;
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(g.X(0), g.Y(0), 4, 0, 6.283);
    c.fill();
    c.fillStyle = C.dim;
    c.textAlign = 'left';
    c.textBaseline = 'top';
    c.fillText('start', g.X(0) - 2, g.Y(0) + 9);
  }

  // The three charts
  function drawCharts() {
    const n = state.n, w = state.w, sig = rad();
    // (a) landing positions
    (function () {
      const hm = Math.max(3.4 * st.sTh, w * 1.4), bins = 36, bw = 2 * hm / bins, cnt = new Array(bins).fill(0);
      for (let i = 0; i < M; i++) {
        const k = Math.floor((Y[i * SEG + n] + hm) / bw);
        if (k >= 0 && k < bins) cnt[k]++;
      }
      const dens = cnt.map(function (v) {
        return v / (M * bw);
      }), peak = 1 / (st.sTh * Math.sqrt(2 * Math.PI));
      const top = Math.max(Math.max.apply(null, dens), peak) * 1.2, xt = [];
      const step = hm > 12 ? 5 : hm > 6 ? 2 : 1;
      for (let v = -Math.floor(hm / step) * step; v <= hm; v += step) xt.push(v);
      const p = makePlot($('a2ChHist'), { x0: -hm, x1: hm, y0: 0, y1: top, xt: xt, yt: [0, { v: top / 2, t: (top / 2).toFixed(2) }, { v: top * 0.999, t: top.toFixed(2) }], xl: 'sideways landing position' });
      const c = p.ctx;
      c.fillStyle = 'rgba(123,224,166,0.18)';
      c.fillRect(p.X(-w), p.m.t, p.X(w) - p.X(-w), p.ph);
      c.fillStyle = 'rgba(255,191,71,0.6)';
      dens.forEach(function (d, k) {
        c.fillRect(p.X(-hm + k * bw) + 0.5, p.Y(d), p.X(-hm + (k + 1) * bw) - p.X(-hm + k * bw) - 1, p.Y(0) - p.Y(d));
      });
      c.strokeStyle = '#fff';
      c.lineWidth = 1.8;
      c.setLineDash([6, 4]);
      c.beginPath();
      for (let k = 0; k <= 160; k++) {
        const x = -hm + 2 * hm * k / 160, y = peak * Math.exp(-x * x / (2 * st.sTh * st.sTh));
        if (k === 0) c.moveTo(p.X(x), p.Y(y));
        else c.lineTo(p.X(x), p.Y(y));
      }
      c.stroke();
      c.setLineDash([]);
      p.done();
    })();
    // (b) spread against night
    (function () {
      const sims = [];
      let top = 0;
      for (let t = 1; t <= n; t++) {
        const v = stdAt(t);
        sims.push(v);
        top = Math.max(top, v, Math.sqrt(P.lateralVariance(t, sig)));
      }
      top = Math.max(1, Math.ceil(top * 1.15 * 2) / 2);
      const p = makePlot($('a2ChSpread'), { x0: 0, x1: n, y0: 0, y1: top, xt: (function () {
        const a = [], s = n > 60 ? 20 : 10;
        for (let v = 0; v <= n; v += s) a.push(v);
        return a;
      })(), yt: [0, { v: top / 2, t: (top / 2).toFixed(1) }, top], xl: 'nights flown' });
      const c = p.ctx;
      c.strokeStyle = C.pole;
      c.lineWidth = 2;
      c.beginPath();
      sims.forEach(function (v, k) {
        if (k === 0) c.moveTo(p.X(k + 1), p.Y(v));
        else c.lineTo(p.X(k + 1), p.Y(v));
      });
      c.stroke();
      c.strokeStyle = '#fff';
      c.lineWidth = 1.8;
      c.setLineDash([6, 4]);
      c.beginPath();
      for (let u = 0; u <= n; u += 0.5) {
        const v = Math.sqrt(P.lateralVariance(u, sig));
        if (u === 0) c.moveTo(p.X(u), p.Y(v));
        else c.lineTo(p.X(u), p.Y(v));
      }
      c.stroke();
      c.setLineDash([]);
      p.done();
    })();
    // (c) hit rate against compass error
    (function () {
      const p = makePlot($('a2ChHit'), { x0: 0, x1: 180, y0: 0, y1: 1.02, xt: [0, 30, 60, 90, 120, 150, 180], yt: [0, 0.5, 1], xl: 'compass error σ (°)' });
      const c = p.ctx;
      c.strokeStyle = '#fff';
      c.lineWidth = 1.8;
      c.beginPath();
      for (let d = 1; d <= 180; d++) {
        const y = P.diskHitProbability(n, d * Math.PI / 180, w);
        if (d === 1) c.moveTo(p.X(d), p.Y(y));
        else c.lineTo(p.X(d), p.Y(y));
      }
      c.stroke();
      c.strokeStyle = 'rgba(255,191,71,0.4)';
      c.setLineDash([3, 4]);
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(p.X(state.sigmaDeg), p.m.t);
      c.lineTo(p.X(state.sigmaDeg), p.m.t + p.ph);
      c.stroke();
      c.setLineDash([]);
      c.beginPath();
      c.arc(p.X(state.sigmaDeg), p.Y(st.hit), 6, 0, 6.283);
      c.strokeStyle = C.pole;
      c.lineWidth = 2.2;
      c.stroke();
      p.done();
    })();
  }

  function readouts() {
    $('a2Spread').textContent = st.s.toFixed(2);
    $('a2TSigma').textContent = state.sigmaDeg.toFixed(0) + '°';
    $('a2TSpread').textContent = st.s.toFixed(2);
    $('a2TSpreadS').textContent = 'about ' + km(st.s) + '; theory ' + st.sTh.toFixed(2) + ' = √(n(1−e^(−2σ²))/2)';
    $('a2THit').textContent = (100 * st.hit).toFixed(0) + '%';
    $('a2THitS').textContent = 'Gaussian theory ' + (100 * st.hitTh).toFixed(0) + '%, within ' + km(state.w) + ' of the goal';
    $('a2TProg').textContent = st.prog.toFixed(3);
    $('a2TProgS').textContent = 'theory ' + st.progTh.toFixed(3) + ' = e^(−σ²/2)';
  }

  function refresh() {
    simulate();
    readouts();
    drawCharts();
  }
  function release() {
    play.t = reduceMotion ? state.n : 0;
    play.anim = !reduceMotion;
    dirty = true;
  }

  // Controls
  function syncControls() {
    $('rngA2Sigma').value = state.sigmaDeg;
    $('outA2Sigma').textContent = state.sigmaDeg.toFixed(0) + '°';
    $('rngA2N').value = state.n;
    $('outA2N').textContent = state.n + ' nights · ' + km(state.n);
    $('rngA2W').value = state.w;
    $('outA2W').textContent = state.w + ' nights · ' + km(state.w);
  }
  function wire() {
    S.bindRange('rngA2Sigma', 'outA2Sigma', function (v) {
      return v.toFixed(0) + '°';
    }, function (v) {
      state.sigmaDeg = v;
      refresh();
      play.t = state.n;
      play.anim = false;
      dirty = true;
    });
    S.bindRange('rngA2N', 'outA2N', function (v) {
      return v + ' nights · ' + km(v);
    }, function (v) {
      state.n = v;
      refresh();
      play.t = state.n;
      play.anim = false;
      dirty = true;
    });
    S.bindRange('rngA2W', 'outA2W', function (v) {
      return v + ' nights · ' + km(v);
    }, function (v) {
      state.w = v;
      refresh();
      dirty = true;
    });
    $('btnA2Release').addEventListener('click', function () {
      release();
    });
    $('btnA2New').addEventListener('click', function () {
      seed = (seed * 1103515245 + 12345) >>> 0;
      drawNormals();
      refresh();
      release();
    });
    window.addEventListener('resize', function () {
      drawCharts();
    });
    S.onSigmaDeg(function (v) {
      state.sigmaDeg = v;
      syncControls();
      refresh();
      release();
    });
    if (window.ResizeObserver) new ResizeObserver(fitStage).observe($('a2Stage'));
    else window.addEventListener('resize', fitStage);
    // fly once when the stage first scrolls into view
    if ('IntersectionObserver' in window && !reduceMotion) {
      const io = new IntersectionObserver(function (es) {
        if (!released && es[0].isIntersecting) {
          released = true;
          release();
          io.disconnect();
        }
      }, { threshold: 0.5 });
      io.observe($('a2Stage'));
    }
  }

  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (S.view !== 'lab') {
      requestAnimationFrame(frame);
      return;
    }
    if (play.anim) {
      play.t += dt * Math.max(state.n / 3.2, 8);
      if (play.t >= state.n) {
        play.t = state.n;
        play.anim = false;
      }
      dirty = true;
    }
    if (dirty) {
      drawStage();
      dirty = false;
    }
    requestAnimationFrame(frame);
  }
  function start(saved) {
    ['sigmaDeg', 'n', 'w'].forEach(function (k) {
      if (saved && typeof saved[k] === 'number' && isFinite(saved[k])) state[k] = saved[k];
    });
    play.t = state.n;
    syncControls();
    wire();
    drawNormals();
    fitStage();
    refresh();
    requestAnimationFrame(frame);
  }
  S.register('act2', function () {
    return { sigmaDeg: state.sigmaDeg, n: state.n, w: state.w };
  }, start);
})();
