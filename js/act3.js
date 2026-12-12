// act3.js
//
// Act 3 of the lab: stage, controls and charts for the Ising flock. The physics is in physics.js.
(function () {
  'use strict';
  const P = window.Phys, S = window.Shared, $ = S.$, C = S.C, MONO = S.MONO;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const LAT0 = 8, GOAL = 65, STEP = P.NIGHT_DEG;    // degrees of latitude per night when m = 1 (150 km)
  const HIST_LEN = 360;
  const SWEEP_T0 = 0.6, SWEEP_T1 = 7.5, SWEEP_DT = 0.3, EQ_SWEEPS = 150, MEAS_SWEEPS = 800, MAX_SWEEPS_PER_FRAME = 120, FRAME_BUDGET_MS = 12;

  const state = { T: 4.1, h: 0.05, k: 7, N: 500, rate: 6, running: !reduceMotion, trails: true };
  let rng = P.mulberry32(20261203);
  let layout, graph, ising;
  let bx, by, ph1, ph2, ph3, sc = 10, birdL = 6;
  let flockLat = LAT0, loneLat = LAT0, night = 0, mEma = 0, mLast = 0;
  let arrived = false, arrivedAt = 0;
  const hist = [];
  let sweepRun = null, sweepData = [], sweepSavedT = 4.1;
  let W = 600, H = 500, dpr = 1;
  const stars = [];
  for (let i = 0; i < 110; i++) stars.push({ x: Math.random(), y: Math.random(), r: Math.random() * 1.1 + 0.3, a: Math.random() * 0.5 + 0.25 });

  const bg = $('cvBg').getContext('2d'), fg = $('cvFg').getContext('2d'), dipCtx = $('cvDip').getContext('2d');

  // Building the flock and laying it out
  function rebuild(newLayout) {
    if (newLayout || !layout) layout = P.flockLayout(state.N, rng);
    graph = P.buildGraph(layout.x, layout.y, state.k);
    ising = P.createIsing(graph, rng);
    for (let i = 0; i < 250; i++) ising.sweep(state.T, state.h);
    ph1 = new Float32Array(state.N);
    ph2 = new Float32Array(state.N);
    ph3 = new Float32Array(state.N);
    for (let i = 0; i < state.N; i++) {
      ph1[i] = rng() * 6.283;
      ph2[i] = rng() * 6.283;
      ph3[i] = rng() * 6.283;
    }
    mLast = mEma = ising.m();
    hist.length = 0;
    layoutScreen();
  }
  function layoutScreen() {
    let hw = 0, hh = 0;
    for (let i = 0; i < layout.x.length; i++) {
      hw = Math.max(hw, Math.abs(layout.x[i]));
      hh = Math.max(hh, Math.abs(layout.y[i]));
    }
    sc = Math.min(W * 0.70 / (2 * hw + 1), H * 0.66 / (2 * hh + 1));
    birdL = Math.max(3.2, Math.min(11, 0.5 * sc));
    const cx = W * 0.46, cy = H * 0.52;
    bx = new Float32Array(state.N);
    by = new Float32Array(state.N);
    for (let i = 0; i < state.N; i++) {
      bx[i] = cx + layout.x[i] * sc;
      by[i] = cy + layout.y[i] * sc;
    }
  }
  function fitStage() {
    const st = $('stage');
    W = st.clientWidth;
    H = st.clientHeight;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    [$('cvBg'), $('cvFg')].forEach(function (cv) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    });
    bg.setTransform(dpr, 0, 0, dpr, 0, 0);
    fg.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (layout) layoutScreen();
  }

  // One night of dynamics
  function nightStep() {
    ising.sweep(state.T, state.h);
    const m = ising.m();
    mLast = m;
    mEma = mEma * 0.97 + m * 0.03;
    pushHist(m);
    if (!arrived) {
      flockLat = Math.max(0, Math.min(GOAL, flockLat + STEP * m));
      loneLat = Math.max(0, Math.min(GOAL, loneLat + STEP * P.loneM(state.T, state.h)));
      night++;
      if (flockLat >= GOAL) {
        arrived = true;
        arrivedAt = performance.now();
        $('bannerSub').textContent = 'The flock took ' + night + ' nights. A lone bird with the same cue would be at ' + loneLat.toFixed(0) + '°N.';
        $('banner').classList.add('on');
      }
    }
  }
  function pushHist(m) {
    hist.push(m);
    if (hist.length > HIST_LEN) hist.shift();
  }
  function restartRoute() {
    flockLat = loneLat = LAT0;
    night = 0;
    arrived = false;
    $('banner').classList.remove('on');
  }

  // Temperature sweep
  function tText(T) {
    return T.toFixed(2) + (graph ? ' · ' + (T / graph.meanDegree).toFixed(2) + ' mean-field T_c' : '');
  }
  function setT(T) {
    state.T = T;
    $('rngT').value = T;
    $('outT').textContent = tText(T);
  }
  function startSweep() {
    sweepSavedT = state.T;
    const Ts = [];
    for (let T = SWEEP_T0; T <= SWEEP_T1 + 1e-9; T += SWEEP_DT) Ts.push(Math.round(T * 100) / 100);
    sweepRun = { Ts: Ts, i: 0, phase: 0, count: 0, a1: 0, a2: 0, sign: state.h < 0 ? -1 : 1, h: state.h, k: state.k, N: state.N };
    sweepData = [];
    ising.setAll(sweepRun.sign);
    setT(Ts[0]);
    $('btnSweep').disabled = true;
    $('btnSweep').textContent = 'Sweeping…';
    $('sweepNote').textContent = 'Heating an ordered flock. Each temperature: ' + EQ_SWEEPS + ' nights to settle, then ' + MEAS_SWEEPS + ' to measure.';
  }
  function stepSweep() {
    const r = sweepRun, t0 = performance.now();
    for (let b = 0; b < MAX_SWEEPS_PER_FRAME && sweepRun; b++) {
      if (b > 0 && performance.now() - t0 > FRAME_BUDGET_MS) break;
      const T = r.Ts[r.i];
      ising.sweep(T, state.h);
      const m = ising.m();
      mLast = m;
      mEma = mEma * 0.97 + m * 0.03;
      pushHist(m);
      if (r.phase === 0) {
        if (++r.count >= EQ_SWEEPS) {
          r.phase = 1;
          r.count = 0;
          r.a1 = 0;
          r.a2 = 0;
        }
      } else {
        const x = state.h === 0 ? Math.abs(m) : r.sign * m;
        r.a1 += x;
        r.a2 += x * x;
        if (++r.count >= MEAS_SWEEPS) {
          const a1 = r.a1 / MEAS_SWEEPS, a2 = r.a2 / MEAS_SWEEPS;
          sweepData.push({ T: T, m: a1, chi: r.N * Math.max(0, a2 - a1 * a1) / T });
          r.i++;
          r.phase = 0;
          r.count = 0;
          if (r.i >= r.Ts.length) {
            finishSweep();
            return;
          }
          setT(r.Ts[r.i]);
        }
      }
    }
  }
  function finishSweep() {
    sweepRun = null;
    setT(sweepSavedT);
    $('btnSweep').disabled = false;
    $('btnSweep').textContent = 'Run temperature sweep';
    const pk = sweepData.reduce(function (a, d) {
      return d.chi > a.chi ? d : a;
    }, { chi: -1, T: 0 });
    $('sweepNote').textContent = 'Sweep done at h = ' + state.h.toFixed(2) + ', q = ' + graph.meanDegree.toFixed(1) + '. Sensitivity peaks near T = ' + pk.T.toFixed(1) + ', below the mean-field T_c = ' + graph.meanDegree.toFixed(1) + '.';
  }
  function clearSweep() {
    if (sweepRun) return;
    if (sweepData.length) {
      sweepData = [];
      $('sweepNote').textContent = 'Parameters changed, so the sweep dots were cleared. Run the sweep again to compare with mean-field theory.';
    }
  }

  // Drawing the stage
  function drawStage(t) {
    // background: night sky with scrolling latitude lines
    const g = bg;
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#060a1c');
    grad.addColorStop(1, '#0d1842');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    const drift = flockLat * 0.9;
    g.fillStyle = '#cfd8ff';
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i], y = ((s.y * H + drift) % H + H) % H;
      g.globalAlpha = s.a;
      g.beginPath();
      g.arc(s.x * W, y, s.r, 0, 6.283);
      g.fill();
    }
    g.globalAlpha = 1;
    const ppd = H / 56;
    g.font = MONO;
    g.textBaseline = 'bottom';
    const lines = [];
    for (let L = 0; L <= 80; L += 10) if (Math.abs(L - GOAL) > 4) lines.push(L);
    lines.push(GOAL);
    for (let li = 0; li < lines.length; li++) {
      const L = lines[li];
      const y = H * 0.5 - (L - flockLat) * ppd;
      if (y < -12 || y > H + 12) continue;
      const goal = L === GOAL;
      g.strokeStyle = goal ? 'rgba(255,191,71,0.6)' : 'rgba(120,140,220,0.15)';
      g.lineWidth = goal ? 1.5 : 1;
      g.setLineDash(goal ? [6, 5] : []);
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = goal ? C.pole : 'rgba(152,163,204,0.7)';
      g.textAlign = 'right';
      g.fillText(L < 0 ? '' : (L + '°N'), W - 74, y - 3);
      if (goal) {
        g.textAlign = 'left';
        g.fillText('breeding grounds', 14, y - 3);
      }
    }
    // latitude ruler with flock and lone-bird markers
    const rx = W - 42, top = 40, bot = H - 36;
    const ry = function (L) {
      return bot - (Math.max(0, Math.min(GOAL, L)) / GOAL) * (bot - top);
    };
    g.strokeStyle = 'rgba(152,163,204,0.6)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(rx, top);
    g.lineTo(rx, bot);
    g.stroke();
    g.fillStyle = C.dim;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(String(GOAL), rx + 7, top);
    g.fillText('0', rx + 7, bot);
    g.fillStyle = C.pole;
    g.beginPath();
    g.moveTo(rx - 3, ry(flockLat));
    g.lineTo(rx - 13, ry(flockLat) - 6);
    g.lineTo(rx - 13, ry(flockLat) + 6);
    g.closePath();
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(rx, ry(loneLat), 4.5, 0, 6.283);
    g.stroke();
    g.fillStyle = '#fff';
    g.textAlign = 'right';
    g.fillText('flock', rx - 16, ry(flockLat) + (ry(flockLat) - ry(loneLat) > 0 ? 12 : -12));
    g.fillText('lone', rx - 9, ry(loneLat) + (ry(loneLat) - ry(flockLat) > 0 ? 12 : -12));

    // birds
    fg.globalCompositeOperation = 'destination-out';
    fg.fillStyle = 'rgba(0,0,0,' + (state.trails ? 0.2 : 1) + ')';
    fg.fillRect(0, 0, W, H);
    const s = ising.s, N = state.N, wob = 0.12 * sc, L = birdL * 0.8;
    for (let pass = 0; pass < 2; pass++) {
      const sgn = pass === 0 ? 1 : -1, dir = sgn > 0 ? -1 : 1;
      fg.globalCompositeOperation = 'source-over';
      fg.beginPath();
      for (let i = 0; i < N; i++) {
        if (s[i] !== sgn) continue;
        const x = bx[i] + wob * Math.sin(t * 0.9 + ph1[i]), y = by[i] + wob * Math.sin(t * 1.2 + ph2[i]);
        const w = L * (0.52 + 0.2 * Math.sin(t * 8 + ph3[i]));
        fg.moveTo(x, y + dir * L);
        fg.lineTo(x + w, y - dir * 0.7 * L);
        fg.lineTo(x, y - dir * 0.2 * L);
        fg.lineTo(x - w, y - dir * 0.7 * L);
        fg.closePath();
      }
      fg.globalAlpha = 0.95;
      fg.fillStyle = sgn > 0 ? C.pole : C.equa;
      fg.fill();
      fg.globalCompositeOperation = 'lighter';
      fg.beginPath();
      for (let i = 0; i < N; i++) {
        if (s[i] !== sgn) continue;
        const x = bx[i] + wob * Math.sin(t * 0.9 + ph1[i]), y = by[i] + wob * Math.sin(t * 1.2 + ph2[i]);
        fg.moveTo(x, y - dir * 0.9 * L);
        fg.lineTo(x, y - dir * 3.1 * L);
      }
      fg.globalAlpha = 0.18;
      fg.lineWidth = 1.2;
      fg.strokeStyle = sgn > 0 ? C.pole : C.equa;
      fg.stroke();
    }
    fg.globalAlpha = 1;
    fg.globalCompositeOperation = 'source-over';
  }

  function drawDip() {
    const I = P.dipAngleDeg(flockLat) * Math.PI / 180, c = dipCtx, s = 104, cx = s / 2, cy = s / 2, r = 36;
    c.clearRect(0, 0, s, s);
    c.strokeStyle = 'rgba(152,163,204,0.5)';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(cx, cy, r, 0, 6.283);
    c.stroke();
    c.setLineDash([4, 5]);
    c.beginPath();
    c.moveTo(cx - r, cy);
    c.lineTo(cx + r, cy);
    c.stroke();
    c.setLineDash([]);
    const dx = Math.cos(I) * r, dy = -Math.sin(I) * r;
    c.strokeStyle = C.pole;
    c.fillStyle = C.pole;
    c.lineWidth = 3.5;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(cx - dx, cy - dy);
    c.lineTo(cx + dx, cy + dy);
    c.stroke();
    const a = Math.atan2(dy, dx), hx = cx + dx, hy = cy + dy;
    c.beginPath();
    c.moveTo(hx, hy);
    c.lineTo(hx - 12 * Math.cos(a - 0.45), hy - 12 * Math.sin(a - 0.45));
    c.lineTo(hx - 12 * Math.cos(a + 0.45), hy - 12 * Math.sin(a + 0.45));
    c.closePath();
    c.fill();
  }

  // Charts
  const makePlot = S.makePlot;
  let mfCache = { key: '', T: [], m: [], chi: [] };
  function mfCurves(q, h) {
    const key = q.toFixed(3) + '|' + h.toFixed(3);
    if (mfCache.key !== key) {
      const Ts = [], mm = [], cc = [];
      for (let T = 0.4; T <= 8.0001; T += 0.1) {
        Ts.push(T);
        mm.push(Math.abs(P.meanFieldM(T, q, h, 3000)));
        cc.push(P.meanFieldChi(T, q, h, 3000));
      }
      mfCache = { key: key, T: Ts, m: mm, chi: cc };
    }
    return mfCache;
  }
  function pathXY(ctx, xs, ys, X, Y, ymax) {
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i < xs.length; i++) {
      const y = ys[i];
      if (!isFinite(y) || (ymax !== undefined && y > ymax)) {
        if (pen && isFinite(y)) ctx.lineTo(X(xs[i]), Y(ymax));
        pen = false;
        continue;
      }
      if (!pen && i > 0 && ymax !== undefined && ys[i - 1] > ymax) ctx.moveTo(X(xs[i]), Y(ymax));
      else if (!pen) ctx.moveTo(X(xs[i]), Y(y));
      else ctx.lineTo(X(xs[i]), Y(y));
      if (!pen) pen = true;
    }
    ctx.stroke();
  }
  function marker(ctx, X, T, p) {
    ctx.strokeStyle = 'rgba(255,191,71,0.35)';
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(X(T), p.m.t);
    ctx.lineTo(X(T), p.m.t + p.ph);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  function tcLabel(p, q) {
    const x = p.X(q);
    p.ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    p.ctx.setLineDash([2, 3]);
    p.ctx.beginPath();
    p.ctx.moveTo(x, p.m.t);
    p.ctx.lineTo(x, p.m.t + p.ph);
    p.ctx.stroke();
    p.ctx.setLineDash([]);
    p.ctx.fillStyle = 'rgba(255,255,255,0.7)';
    p.ctx.font = MONO;
    p.ctx.textAlign = 'right';
    p.ctx.textBaseline = 'top';
    p.ctx.fillText('T_c mean-field', x - 4, p.m.t + 2);
  }

  function drawCharts() {
    const q = graph.meanDegree, h = state.h, T = state.T;
    // strip chart of heading versus night
    (function () {
      const p = makePlot($('chStrip'), { x0: 0, x1: HIST_LEN - 1, y0: -1, y1: 1, xt: [], yt: [-1, 0, 1], xl: 'older  ←  night  →  now' });
      const c = p.ctx;
      c.strokeStyle = 'rgba(255,255,255,0.35)';
      c.beginPath();
      c.moveTo(p.m.l, p.Y(0) + 0.5);
      c.lineTo(p.m.l + p.pw, p.Y(0) + 0.5);
      c.stroke();
      const off = HIST_LEN - hist.length;
      if (hist.length > 1) {
        c.beginPath();
        c.moveTo(p.X(off), p.Y(0));
        for (let i = 0; i < hist.length; i++) c.lineTo(p.X(off + i), p.Y(hist[i]));
        c.lineTo(p.X(HIST_LEN - 1), p.Y(0));
        c.closePath();
        c.fillStyle = 'rgba(255,191,71,0.16)';
        c.fill();
        c.beginPath();
        for (let i = 0; i < hist.length; i++) {
          if (i) c.lineTo(p.X(off + i), p.Y(hist[i]));
          else c.moveTo(p.X(off), p.Y(hist[0]));
        }
        c.strokeStyle = C.pole;
        c.lineWidth = 1.5;
        c.stroke();
      }
      const mf = P.meanFieldM(T, q, h, 3000), lone = P.loneM(T, h);
      c.lineWidth = 1.6;
      c.strokeStyle = '#fff';
      c.setLineDash([6, 4]);
      c.beginPath();
      c.moveTo(p.m.l, p.Y(mf));
      c.lineTo(p.m.l + p.pw, p.Y(mf));
      c.stroke();
      c.strokeStyle = C.equa;
      c.setLineDash([2, 3]);
      c.beginPath();
      c.moveTo(p.m.l, p.Y(lone));
      c.lineTo(p.m.l + p.pw, p.Y(lone));
      c.stroke();
      c.setLineDash([]);
      p.done();
    })();
    // order parameter versus temperature
    const mf = mfCurves(q, h);
    (function () {
      const p = makePlot($('chMT'), { x0: 0, x1: 8, y0: 0, y1: 1.05, xt: [0, 2, 4, 6, 8], yt: [0, 0.5, 1], xl: 'temperature T (units of J)' });
      const c = p.ctx;
      marker(c, p.X, T, p);
      tcLabel(p, q);
      c.lineWidth = 1.8;
      c.strokeStyle = '#fff';
      pathXY(c, mf.T, mf.m, p.X, p.Y);
      const lx = [], ly = [];
      for (let t = 0.4; t <= 8.001; t += 0.1) {
        lx.push(t);
        ly.push(Math.abs(P.loneM(t, h)));
      }
      c.strokeStyle = C.equa;
      c.setLineDash([2, 3]);
      pathXY(c, lx, ly, p.X, p.Y);
      c.setLineDash([]);
      sweepData.forEach(function (d) {
        c.beginPath();
        c.arc(p.X(d.T), p.Y(d.m), 3.6, 0, 6.283);
        c.fillStyle = C.pole;
        c.fill();
        c.strokeStyle = '#0e1530';
        c.lineWidth = 1;
        c.stroke();
      });
      c.beginPath();
      c.arc(p.X(T), p.Y(Math.min(1.04, Math.abs(mEma))), 6, 0, 6.283);
      c.strokeStyle = C.pole;
      c.lineWidth = 2;
      c.stroke();
      p.done();
    })();
    // susceptibility versus temperature
    (function () {
      let top = 4;
      sweepData.forEach(function (d) {
        top = Math.max(top, d.chi * 1.2);
      });
      top = Math.ceil(top);
      const p = makePlot($('chChi'), { x0: 0, x1: 8, y0: 0, y1: top, xt: [0, 2, 4, 6, 8], yt: [0, Math.round(top / 2), top], xl: 'temperature T (units of J)' });
      const c = p.ctx;
      marker(c, p.X, T, p);
      tcLabel(p, q);
      c.lineWidth = 1.8;
      c.strokeStyle = '#fff';
      pathXY(c, mf.T, mf.chi, p.X, p.Y, top);
      const lx = [], ly = [];
      for (let t = 0.4; t <= 8.001; t += 0.1) {
        lx.push(t);
        const lm = P.loneM(t, h);
        ly.push((1 - lm * lm) / t);
      }
      c.strokeStyle = C.equa;
      c.setLineDash([2, 3]);
      pathXY(c, lx, ly, p.X, p.Y);
      c.setLineDash([]);
      sweepData.forEach(function (d) {
        c.beginPath();
        c.arc(p.X(d.T), p.Y(Math.min(top, d.chi)), 3.6, 0, 6.283);
        c.fillStyle = C.pole;
        c.fill();
        c.strokeStyle = '#0e1530';
        c.stroke();
      });
      p.done();
    })();
  }

  // Readouts
  function sgn(v, n) {
    return (v < -0.0049 ? '−' : '+') + Math.abs(v).toFixed(n);
  }
  function updateReadouts() {
    const q = graph.meanDegree, lone = P.loneM(state.T, state.h);
    $('hudM').textContent = sgn(mLast, 2);
    $('hudM').style.color = mLast >= 0 ? C.pole : C.equa;
    $('hudLat').textContent = flockLat.toFixed(1) + '°N';
    $('hudDip').textContent = P.dipAngleDeg(flockLat).toFixed(0) + '°';
    $('hudNight').textContent = night;
    $('tM').textContent = sgn(mEma, 2);
    $('tL').textContent = sgn(lone, 2);
    $('tLs').textContent = Math.abs(lone) < 0.004 ? 'same cue, no neighbors' : 'as weak as a compass error of ' + Math.min(180, P.equivalentSigma(Math.abs(lone)) * 180 / Math.PI).toFixed(0) + '° in Act 2';
    $('tA').textContent = Math.abs(lone) < 0.004 ? '–' : Math.min(99, mEma / lone).toFixed(1) + '×';
    $('tC').textContent = q.toFixed(1) + ' J';
    drawDip();
  }

  // Controls
  function updateCompassBtn() {
    $('btnCompass').textContent = 'Cue from the compass (σ = ' + Math.round(S.sigmaDegNow) + '°)';
  }
  function bind(id, outId, fmt, onInput) {
    const el = $(id), out = $(outId);
    el.addEventListener('input', function () {
      const v = parseFloat(el.value);
      out.textContent = fmt(v);
      onInput(v);
    });
  }
  function syncControls() {
    $('rngT').value = state.T;
    $('outT').textContent = tText(state.T);
    $('rngH').value = state.h;
    $('outH').textContent = sgn(state.h, 2);
    $('rngK').value = state.k;
    $('outK').textContent = state.k;
    $('rngN').value = state.N;
    $('outN').textContent = state.N;
    $('rngRate').value = state.rate;
    $('outRate').textContent = state.rate + ' nights/s';
    $('btnPause').textContent = state.running ? 'Pause' : 'Resume';
  }
  function wire() {
    bind('rngT', 'outT', tText, function (v) {
      if (sweepRun) {
        $('rngT').value = state.T;
        return;
      }
      state.T = v;
    });
    bind('rngH', 'outH', function (v) {
      return sgn(v, 2);
    }, function (v) {
      state.h = v;
      clearSweep();
    });
    bind('rngK', 'outK', function (v) {
      return String(v);
    }, function (v) {
      if (sweepRun) return;
      state.k = v;
      clearSweep();
      rebuild(false);
    });
    bind('rngN', 'outN', function (v) {
      return String(v);
    }, function (v) {
      if (sweepRun) return;
      state.N = v;
      clearSweep();
      rebuild(true);
    });
    bind('rngRate', 'outRate', function (v) {
      return v + ' nights/s';
    }, function (v) {
      state.rate = v;
    });
    $('btnPause').addEventListener('click', function () {
      state.running = !state.running;
      $('btnPause').textContent = state.running ? 'Pause' : 'Resume';
    });
    $('btnTrails').addEventListener('click', function () {
      state.trails = !state.trails;
      $('btnTrails').textContent = state.trails ? 'Trails on' : 'Trails off';
      $('btnTrails').setAttribute('aria-pressed', String(state.trails));
    });
    $('btnScatter').addEventListener('click', function () {
      if (!sweepRun) {
        ising.scatter();
        mEma = ising.m();
      }
    });
    $('btnAlign').addEventListener('click', function () {
      if (!sweepRun) {
        ising.setAll(1);
        mEma = 1;
      }
    });
    $('btnFlip').addEventListener('click', function () {
      if (sweepRun) return;
      state.h = -state.h;
      $('rngH').value = state.h;
      $('outH').textContent = sgn(state.h, 2);
      clearSweep();
    });
    $('btnCompass').addEventListener('click', function () {
      if (sweepRun) return;
      const m1 = Math.exp(-S.sigmaDegNow * S.sigmaDegNow * Math.PI * Math.PI / (2 * 180 * 180));
      state.h = Math.max(-8, Math.min(8, Math.round(20 * state.T * Math.atanh(Math.min(m1, 0.995))) / 20));
      syncControls();
      clearSweep();
    });
    $('btnReset').addEventListener('click', restartRoute);
    $('btnSweep').addEventListener('click', function () {
      if (!sweepRun) startSweep();
    });
    if (window.ResizeObserver) new ResizeObserver(function () {
      fitStage();
    }).observe($('stage'));
    else window.addEventListener('resize', fitStage);
  }

  // Main loop
  let last = performance.now(), acc = 0, hudClock = 1;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (S.view !== 'lab') {
      requestAnimationFrame(frame);
      return;
    }
    if (sweepRun) stepSweep();
    else if (state.running) {
      acc += dt * state.rate;
      let n = 0;
      while (acc >= 1 && n < 8) {
        nightStep();
        acc -= 1;
        n++;
      }
      if (acc > 1) acc = 1;
    }
    if (arrived && now - arrivedAt > 3200) restartRoute();
    drawStage(now / 1000);
    hudClock += dt;
    if (hudClock > 0.1) {
      hudClock = 0;
      updateReadouts();
      drawCharts();
    }
    requestAnimationFrame(frame);
  }

  function start(saved) {
    ['T', 'h', 'k', 'N', 'rate'].forEach(function (key) {
      if (saved && typeof saved[key] === 'number' && isFinite(saved[key])) state[key] = saved[key];
    });
    fitStage();
    rebuild(true);
    syncControls();
    wire();
    updateCompassBtn();
    S.onSigmaDeg(function () {
      updateCompassBtn();
    });
    updateReadouts();
    drawCharts();
    requestAnimationFrame(frame);
  }
  S.register('act3', function () {
    return { T: state.T, h: state.h, k: state.k, N: state.N, rate: state.rate };
  }, start);
})();
