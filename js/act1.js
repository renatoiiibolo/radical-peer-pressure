// act1.js
//
// Act 1 of the lab: Earth's field lines, the dip angle, and the radical-pair compass.
(function () {
  'use strict';
  const P = window.Phys, S = window.Shared, $ = S.$, C = S.C, MONO = S.MONO, makePlot = S.makePlot;
  const state = { lat: 40, tau: 0, logN: 3, dist: 0, sensor: 'trp14', reversed: false };
  const ctx = $('a1Earth').getContext('2d');
  let W = 600, H = 500, dpr = 1, dirty = true, R = 100, cx = 300, cy = 260;
  const SUP = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];
  const stars = [];
  for (let i = 0; i < 90; i++) stars.push({ x: Math.random(), y: Math.random(), r: Math.random() * 1.1 + 0.3, a: Math.random() * 0.5 + 0.25 });

  function fmtN(logN) {
    const e = Math.floor(logN + 1e-9), m = Math.pow(10, logN - e);
    return m.toFixed(1) + '×10' + String(e).split('').map(function (d) {
      return SUP[+d];
    }).join('');
  }
  function sgnDeg(v) {
    return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + '°';
  }

  // Everything on this page follows from a few numbers. The radical pair fixes how far the yield swings with angle
  // (Hiscock et al. 2019, Table 1), the noise slider shrinks that swing, and N counts photons per receptor cell.
  function compute() {
    const dip = P.dipAngleDeg(state.lat), B = P.fieldStrengthUT(state.lat), th = P.fieldAxisAngleDeg(dip, state.tau), sid = state.sensor;
    const kap = P.sensorKappa(sid, B), dn = P.rfNoiseToDisturbance(state.dist / 100, sid), dEff = 1 - kap * (1 - dn), N = Math.pow(10, state.logN);
    const phi = P.disturbedYield(th, B, dEff), dphi = P.disturbedDPhi(th, B, dEff);
    return { dip: dip, B: B, th: th, d: dEff, d0: 1 - kap, dn: dn, phi: phi, dphi: dphi, N: N, sigma: P.sensorSigmaAt(sid, B, th, dn, N), contrast: (1 - dEff) * (P.yieldPhi(0, B) - P.yieldPhi(90, B)) };
  }
  const deg = function (r) {
    return r * 180 / Math.PI;
  };

  // The stage: a cross-section of Earth in the meridian plane
  function fitStage() {
    const st = $('a1Stage');
    W = st.clientWidth;
    H = st.clientHeight;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const cv = $('a1Earth');
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    R = H * 0.23;
    cx = W * 0.5;
    cy = H * 0.5;
    dirty = true;
  }
  function arrow(c, x0, y0, x1, y1, head) {
    const a = Math.atan2(y1 - y0, x1 - x0);
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x1, y1);
    c.stroke();
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x1 - head * Math.cos(a - 0.45), y1 - head * Math.sin(a - 0.45));
    c.lineTo(x1 - head * Math.cos(a + 0.45), y1 - head * Math.sin(a + 0.45));
    c.closePath();
    c.fill();
  }
  function drawEarth(k) {
    const c = ctx, lam = state.lat * Math.PI / 180, sL = Math.sin(lam), cL = Math.cos(lam);
    const grad = c.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#060a1c');
    grad.addColorStop(1, '#0d1842');
    c.fillStyle = grad;
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#cfd8ff';
    stars.forEach(function (s) {
      c.globalAlpha = s.a;
      c.beginPath();
      c.arc(s.x * W, s.y * H, s.r, 0, 6.283);
      c.fill();
    });
    c.globalAlpha = 1;

    // field lines r = L cos^2(latitude), drawn on both sides, with arrows pointing north at the equator
    c.lineWidth = 1.3;
    c.strokeStyle = 'rgba(110,150,255,0.5)';
    c.fillStyle = 'rgba(110,150,255,0.7)';
    [1.25, 1.55, 2.0, 2.5].forEach(function (L) {
      const le = Math.acos(1 / Math.sqrt(L));
      [1, -1].forEach(function (side) {
        c.beginPath();
        for (let a = -le; a <= le + 1e-9; a += 0.02) {
          const r = L * Math.cos(a) * Math.cos(a), x = cx + side * R * r * Math.cos(a), y = cy - R * r * Math.sin(a);
          if (a === -le) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();
        arrow(c, cx + side * R * L, cy + 5, cx + side * R * L, cy - 7, 7);
      });
    });
    // the field line through the bird
    const Lb = Math.min(40, 1 / (cL * cL));
    c.strokeStyle = C.pole;
    c.lineWidth = 2.4;
    c.beginPath();
    for (let a = -lam; a <= lam + 1e-9; a += 0.01) {
      const r = Lb * Math.cos(a) * Math.cos(a), x = cx + R * r * Math.cos(a), y = cy - R * r * Math.sin(a);
      if (a === -lam) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();

    // Earth
    const eg = c.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R);
    eg.addColorStop(0, '#1d4a6f');
    eg.addColorStop(1, '#0a213d');
    c.fillStyle = eg;
    c.beginPath();
    c.arc(cx, cy, R, 0, 6.283);
    c.fill();
    c.strokeStyle = 'rgba(152,163,204,0.6)';
    c.lineWidth = 1.5;
    c.stroke();
    c.setLineDash([5, 5]);
    c.strokeStyle = 'rgba(152,163,204,0.4)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(cx - R, cy);
    c.lineTo(cx + R, cy);
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = C.dim;
    c.font = MONO;
    c.textAlign = 'center';
    c.textBaseline = 'bottom';
    c.fillText('N', cx, cy - R - 6);
    c.textBaseline = 'top';
    c.fillText('S', cx, cy + R + 6);
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText('equator', cx - R + 8, cy - 9);

    // bird, local horizontal, field vector and dip angle
    const bx = cx + R * cL, by = cy - R * sL;
    const north = [-sL, -cL], up = [cL, -sL];                                   // unit vectors in screen coordinates
    const bv = [-3 * sL * cL, 2 * sL * sL - cL * cL], bn = Math.hypot(bv[0], bv[1]), b = [bv[0] / bn, bv[1] / bn];
    const sign = state.reversed ? -1 : 1, len = Math.min(96, R * 0.95);
    c.strokeStyle = 'rgba(255,255,255,0.55)';
    c.lineWidth = 1.2;
    c.setLineDash([4, 4]);
    c.beginPath();
    c.moveTo(bx - north[0] * 30, by - north[1] * 30);
    c.lineTo(bx + north[0] * (len + 6), by + north[1] * (len + 6));
    c.stroke();
    c.setLineDash([]);
    // dip arc between the local horizontal (north) and the field direction
    const a0 = Math.atan2(north[1], north[0]), a1 = Math.atan2(b[1], b[0]);
    let da = a1 - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    c.strokeStyle = 'rgba(255,255,255,0.8)';
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(bx, by, 38, a0, a0 + da, da < 0);
    c.stroke();
    const am = a0 + da / 2;
    c.fillStyle = '#fff';
    c.font = "12px 'IBM Plex Mono', monospace";
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('I = ' + k.dip.toFixed(0) + '°', bx + Math.cos(am) * 62, by + Math.sin(am) * 62);
    // receptor axis, tilted by tau toward the north
    const tr = state.tau * Math.PI / 180, ax = Math.cos(tr) * up[0] + Math.sin(tr) * north[0], ay = Math.cos(tr) * up[1] + Math.sin(tr) * north[1];
    c.strokeStyle = '#fff';
    c.lineWidth = 3;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(bx - ax * 26, by - ay * 26);
    c.lineTo(bx + ax * 26, by + ay * 26);
    c.stroke();
    c.lineCap = 'butt';
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(bx + ax * 26, by + ay * 26, 3.5, 0, 6.283);
    c.fill();
    // field vector
    c.strokeStyle = C.pole;
    c.fillStyle = C.pole;
    c.lineWidth = 3.2;
    arrow(c, bx - sign * b[0] * len * 0.5, by - sign * b[1] * len * 0.5, bx + sign * b[0] * len * 0.5, by + sign * b[1] * len * 0.5, 11);
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(bx, by, 4.5, 0, 6.283);
    c.fill();
    c.fillStyle = C.dim;
    c.font = MONO;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText('receptor axis', bx + ax * 30 + 6, by + ay * 30 - (ay < 0 ? 4 : -4));
  }

  // The three charts
  function niceTicks(lo, hi) {
    const step = (hi - lo) > 12 ? 5 : 2;
    const t = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) t.push(v);
    return t;
  }
  function drawCharts(k) {
    const B = k.B, d = k.d, thMirror = 180 - k.th, shown = state.reversed ? thMirror : k.th, other = state.reversed ? k.th : thMirror;
    // (a) singlet yield against angle
    (function () {
      let lo = 100, hi = 0;
      for (let t = 0; t <= 180; t += 2) {
        const y = 100 * P.disturbedYield(t, B, k.d0);
        if (y < lo) lo = y;
        if (y > hi) hi = y;
      }
      const sw = hi - lo, pad = 0.3 * sw + 1e-9, dg = sw < 0.05 ? 3 : sw < 0.5 ? 2 : 1;
      const p = makePlot($('a1ChYield'), { x0: 0, x1: 180, y0: lo - pad, y1: hi + pad, xt: [0, 45, 90, 135, 180], yt: [{ v: lo, t: lo.toFixed(dg + 1) }, { v: hi, t: hi.toFixed(dg + 1) }], xl: 'angle θ (°)', ml: 54 });
      const c = p.ctx;
      c.strokeStyle = 'rgba(255,255,255,0.35)';
      c.setLineDash([3, 4]);
      c.beginPath();
      c.moveTo(p.X(90), p.m.t);
      c.lineTo(p.X(90), p.m.t + p.ph);
      c.stroke();
      c.setLineDash([]);
      if (state.dist > 0) {
        c.strokeStyle = 'rgba(255,191,71,0.3)';
        c.setLineDash([4, 4]);
        c.lineWidth = 1.3;
        c.beginPath();
        for (let t = 0; t <= 180; t += 2) {
          const y = 100 * P.disturbedYield(t, B, k.d0);
          if (t === 0) c.moveTo(p.X(t), p.Y(y));
          else c.lineTo(p.X(t), p.Y(y));
        }
        c.stroke();
        c.setLineDash([]);
      }
      c.strokeStyle = C.pole;
      c.lineWidth = 2;
      c.beginPath();
      for (let t = 0; t <= 180; t += 2) {
        const y = 100 * P.disturbedYield(t, B, d);
        if (t === 0) c.moveTo(p.X(t), p.Y(y));
        else c.lineTo(p.X(t), p.Y(y));
      }
      c.stroke();
      const yy = 100 * k.phi;
      c.strokeStyle = 'rgba(255,255,255,0.6)';
      c.setLineDash([2, 3]);
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(p.X(k.th), p.Y(yy));
      c.lineTo(p.X(thMirror), p.Y(yy));
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = '#fff';
      c.font = MONO;
      c.textAlign = 'center';
      c.textBaseline = 'bottom';
      c.fillText('same yield', p.X(90), p.Y(yy) - 5);
      c.beginPath();
      c.arc(p.X(shown), p.Y(yy), 5.5, 0, 6.283);
      c.fillStyle = C.pole;
      c.fill();
      c.strokeStyle = '#0e1530';
      c.lineWidth = 1.5;
      c.stroke();
      c.beginPath();
      c.arc(p.X(other), p.Y(yy), 5, 0, 6.283);
      c.strokeStyle = C.pole;
      c.lineWidth = 2;
      c.stroke();
      p.done();
    })();
    // (b) heading error against angle
    (function () {
      const p = makePlot($('a1ChErr'), { x0: 0, x1: 180, y0: 0.1, y1: 200, ylog: true, xt: [0, 45, 90, 135, 180], yt: [{ v: 0.1, t: '0.1°' }, { v: 1, t: '1°' }, { v: 10, t: '10°' }, { v: 100, t: '100°' }], xl: 'angle θ (°)' });
      const c = p.ctx, cap = deg(P.SIGMA_MAX);
      c.strokeStyle = 'rgba(255,255,255,0.35)';
      c.setLineDash([3, 4]);
      c.beginPath();
      c.moveTo(p.m.l, p.Y(cap));
      c.lineTo(p.m.l + p.pw, p.Y(cap));
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = C.dim;
      c.font = MONO;
      c.textAlign = 'right';
      c.textBaseline = 'bottom';
      c.fillText('no information', p.m.l + p.pw - 4, p.Y(cap) - 3);
      c.strokeStyle = C.pole;
      c.lineWidth = 2;
      c.beginPath();
      for (let t = 0.5; t <= 180; t += 0.5) {
        const e = deg(P.sensorSigmaAt(state.sensor, B, t, k.dn, k.N));
        if (t === 0.5) c.moveTo(p.X(t), p.Y(e));
        else c.lineTo(p.X(t), p.Y(e));
      }
      c.stroke();
      const ey = deg(k.sigma);
      [shown, other].forEach(function (t, i) {
        c.beginPath();
        c.arc(p.X(t), p.Y(ey), 5, 0, 6.283);
        if (i === 0) {
          c.fillStyle = C.pole;
          c.fill();
          c.strokeStyle = '#0e1530';
          c.lineWidth = 1.5;
        } else {
          c.strokeStyle = C.pole;
          c.lineWidth = 2;
        }
        c.stroke();
      });
      p.done();
    })();
    // (c) heading error against photons per cell
    (function () {
      const p = makePlot($('a1ChN'), { x0: 2, x1: 6, y0: 0.1, y1: 200, ylog: true, xt: [2, 3, 4, 5, 6].map(function (e) {
        return { v: e, t: '10' + SUP[e] };
      }), yt: [{ v: 0.1, t: '0.1°' }, { v: 1, t: '1°' }, { v: 10, t: '10°' }, { v: 100, t: '100°' }], xl: 'photons per receptor cell N', ml: 46 });
      const c = p.ctx, cap = deg(P.SIGMA_MAX);
      c.strokeStyle = 'rgba(255,255,255,0.35)';
      c.setLineDash([3, 4]);
      c.beginPath();
      c.moveTo(p.m.l, p.Y(cap));
      c.lineTo(p.m.l + p.pw, p.Y(cap));
      c.stroke();
      c.setLineDash([]);
      c.strokeStyle = C.pole;
      c.lineWidth = 2;
      c.beginPath();
      const g = P.retinaFactor();
      for (let e = 2; e <= 6.001; e += 0.1) {
        const s = deg(P.headingError(k.phi, k.dphi, g * Math.pow(10, e)));
        if (e === 2) c.moveTo(p.X(e), p.Y(s));
        else c.lineTo(p.X(e), p.Y(s));
      }
      c.stroke();
      c.fillStyle = '#fff';
      c.font = MONO;
      c.textAlign = 'left';
      c.textBaseline = 'bottom';
      c.fillText('slope −½', p.X(4.6), p.Y(deg(P.headingError(k.phi, k.dphi, g * 1e4))) - 8);
      c.beginPath();
      c.arc(p.X(state.logN), p.Y(deg(k.sigma)), 5.5, 0, 6.283);
      c.fillStyle = C.pole;
      c.fill();
      c.strokeStyle = '#0e1530';
      c.lineWidth = 1.5;
      c.stroke();
      p.done();
    })();
  }

  // Readouts
  function readouts(k) {
    const blind = k.sigma >= P.SIGMA_MAX - 1e-9;
    $('a1Dip').textContent = k.dip.toFixed(0) + '°';
    $('a1Lat').textContent = state.lat.toFixed(0) + '°N';
    $('a1B').textContent = k.B.toFixed(0) + ' µT';
    $('a1TB').textContent = k.B.toFixed(0) + ' µT';
    $('a1TBs').textContent = 'dipole field at ' + state.lat.toFixed(0) + '°N';
    $('a1TTheta').textContent = (state.reversed ? 180 - k.th : k.th).toFixed(0) + '°';
    $('a1TContrast').textContent = (100 * k.contrast < 0.1 ? (100 * k.contrast).toFixed(3) : (100 * k.contrast).toFixed(1)) + '%';
    $('a1TSigma').textContent = blind ? 'blind' : (deg(k.sigma) < 10 ? deg(k.sigma).toFixed(2) : deg(k.sigma).toFixed(0)) + '°';
    $('a1TSigmas').textContent = blind ? 'the yield does not change with heading here' : 'standard deviation of one heading reading';
    $('a1Fly').textContent = 'Fly with this compass (' + (blind ? '103°' : deg(k.sigma).toFixed(deg(k.sigma) < 10 ? 1 : 0) + '°') + ')';
    S.a1SigmaDeg = deg(k.sigma);
  }

  function refresh() {
    const k = compute();
    readouts(k);
    drawEarth(k);
    drawCharts(k);
    dirty = false;
  }

  // Controls
  function distText(v) {
    const f = 1 - P.rfNoiseToDisturbance(v / 100, state.sensor), p = f * 100;
    return v + '% · signal left ' + (p >= 10 ? p.toFixed(0) : p >= 1 ? p.toFixed(1) : p.toFixed(2)) + '%';
  }
  function syncControls() {
    $('rngA1Lat').value = state.lat;
    $('outA1Lat').textContent = state.lat.toFixed(0) + '°N';
    $('rngA1Tau').value = state.tau;
    $('outA1Tau').textContent = sgnDeg(state.tau);
    $('rngA1N').value = state.logN;
    $('outA1N').textContent = fmtN(state.logN);
    $('rngA1Dist').value = state.dist;
    $('outA1Dist').textContent = distText(state.dist);
    $('selA1Sensor').value = state.sensor;
    $('btnA1Rev').setAttribute('aria-pressed', String(state.reversed));
    $('btnA1Rev').textContent = state.reversed ? 'Field reversed' : 'Reverse the field';
  }
  function wire() {
    S.bindRange('rngA1Lat', 'outA1Lat', function (v) {
      return v.toFixed(0) + '°N';
    }, function (v) {
      state.lat = v;
      dirty = true;
    });
    S.bindRange('rngA1Tau', 'outA1Tau', sgnDeg, function (v) {
      state.tau = v;
      dirty = true;
    });
    S.bindRange('rngA1N', 'outA1N', fmtN, function (v) {
      state.logN = v;
      dirty = true;
    });
    S.bindRange('rngA1Dist', 'outA1Dist', distText, function (v) {
      state.dist = v;
      dirty = true;
    });
    $('selA1Sensor').addEventListener('change', function (e) {
      state.sensor = e.target.value;
      syncControls();
      dirty = true;
    });
    $('btnA1Rev').addEventListener('click', function () {
      state.reversed = !state.reversed;
      syncControls();
      dirty = true;
    });
    $('btnA1Reset').addEventListener('click', function () {
      state.lat = 40;
      state.tau = 0;
      state.logN = 3;
      state.dist = 0;
      state.sensor = 'trp14';
      state.reversed = false;
      syncControls();
      dirty = true;
    });
    $('a1Fly').addEventListener('click', function () {
      S.setSigmaDeg(Math.min(180, Math.max(1, Math.round(S.a1SigmaDeg))));
    });
    // drag the bird along the surface (mouse and pen only, so touch scrolling keeps working)
    const cv = $('a1Earth');
    let drag = false;
    function setFromPointer(e) {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      state.lat = Math.max(0, Math.min(85, Math.round(Math.atan2(cy - y, Math.abs(x - cx)) * 180 / Math.PI)));
      syncControls();
      dirty = true;
    }
    cv.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch') return;
      drag = true;
      cv.setPointerCapture(e.pointerId);
      setFromPointer(e);
    });
    cv.addEventListener('pointermove', function (e) {
      if (drag) setFromPointer(e);
    });
    cv.addEventListener('pointerup', function () {
      drag = false;
    });
    if (window.ResizeObserver) new ResizeObserver(fitStage).observe($('a1Stage'));
    else window.addEventListener('resize', fitStage);
  }

  function loop() {
    if (dirty) refresh();
    requestAnimationFrame(loop);
  }
  function start(saved) {
    ['lat', 'tau', 'logN', 'dist'].forEach(function (key) {
      if (saved && typeof saved[key] === 'number' && isFinite(saved[key])) state[key] = saved[key];
    });
    if (saved && typeof saved.reversed === 'boolean') state.reversed = saved.reversed;
    if (saved && typeof saved.sensor === 'string' && P.SENSORS.some(function (z) {
      return z.id === saved.sensor;
    })) state.sensor = saved.sensor;
    state.logN = Math.max(2, Math.min(6, state.logN));
    state.dist = Math.max(0, Math.min(100, state.dist));
    syncControls();
    wire();
    fitStage();
    refresh();
    requestAnimationFrame(loop);
  }
  S.register('act1', function () {
    return { lat: state.lat, tau: state.tau, logN: state.logN, dist: state.dist, sensor: state.sensor, reversed: state.reversed };
  }, start);
})();
