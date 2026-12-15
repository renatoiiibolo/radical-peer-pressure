// scene.js
//
// The guided scene: one flock flies poleward along the curve of the Earth under the field lines. Two controls drive the
// whole chain, a noise slider and a switch for following neighbors:
//   radio-frequency noise -> disturbance d -> compass heading error sigma
//     (binomial counting; radical pair calibrated to Hiscock et al. 2019)
//   -> lone-bird alignment m1 = exp(-sigma^2/2) = tanh(h/T)
//   -> Ising flock, with coupling J = 0 (alone) or J = 1 (following neighbors)
// The physics is in physics.js. This file draws it and connects the controls.
(function () {
  'use strict';
  const P = window.Phys, S = window.Shared, $ = S.$, C = S.C, MONO = S.MONO;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const LAT0 = 8, GOAL = 65, STEP = P.NIGHT_DEG;  // start latitude, goal latitude, and degrees of latitude per night at m = 1 (150 km)
  const NB = 450, KNN = 7, SWEEPS = 2;        // birds, neighbors each bird follows, Metropolis sweeps per night
  const T_SOCIAL = 3.2, T_HOT = 8;  // flock temperature: calm and heated. The cue energy h = (h/T) T_SOCIAL stays fixed when T changes, so heating weakens the cue relative to the noise.
  const state = { storm: 0, social: false, T: T_SOCIAL, pairsLog: 3, sensor: 'trp14', rate: 6, running: !reduceMotion, moving: true };

  const rng = P.mulberry32(20261204);
  const layout = P.flockLayout(NB, rng, 2.1), graph = P.buildGraph(layout.x, layout.y, KNN), ising = P.createIsing(graph, rng);
  const motion = P.createMotion(layout.x, layout.y, P.mulberry32(4242));    // moving birds: positions that follow their headings
  let rebuildClock = 0;
  const U = new Float32Array(NB), ph1 = new Float32Array(NB), ph2 = new Float32Array(NB), ph3 = new Float32Array(NB);
  // Only about 60% of the birds are drawn, so each one can be drawn larger. All 450 take part in the physics and the readouts;
  // the drawn birds are a fixed, evenly scattered sample (a hash of the index, so the random stream is untouched).
  const SHOW = 0.62, shown = new Uint8Array(NB);
  for (let i = 0; i < NB; i++) shown[i] = ((Math.imul(i + 1, 2654435761) >>> 0) / 4294967296) < SHOW ? 1 : 0;
  let maxX = 1, maxY = 1;
  for (let i = 0; i < NB; i++) {
    ph1[i] = rng() * 6.283;
    ph2[i] = rng() * 6.283;
    ph3[i] = rng() * 6.283;
    maxX = Math.max(maxX, Math.abs(layout.x[i]));
    maxY = Math.max(maxY, Math.abs(layout.y[i]));
  }
  const stars = [];
  for (let i = 0; i < 130; i++) stars.push({ x: Math.random(), y: Math.random() * 0.8, r: Math.random() * 1.1 + 0.3, a: Math.random() * 0.5 + 0.25, z: Math.random() * 0.8 + 0.2 });
  const zs = [];
  {
    const zr = P.normalSampler(P.mulberry32(77));
    for (let i = 0; i < 72; i++) zs.push(zr());
  }
  const FEET = [7, 14, 21, 28, 35, 42, 49, 56, 63, 70, 77, 84];    // field-line footpoints (degrees of magnetic latitude)

  const KMN = P.NIGHT_KM, WIN = 60;                    // speed plot: km per night at m = 1, and the nights shown
  const hist = [], events = [];
  let sampN = 0, lastNoiseT = 0, lastHeatT = 0;
  let pred = { phase: 'none' };
  let curGraph = graph;
  let cur = { B: 45, d: 0, sigma: 0.03, m1: 1, hT: 5 };
  let flockLat = LAT0, night = 0, mEma = 0, toastOff = 0, acc = 0;
  let cv, ctx, W = 800, H = 450, sc = 12, birdL = 6, winRad = 0.6, R = 800, last = performance.now(), hudClock = 1, anim = null;

  // From noise to cue
  function cue() {
    const B = P.fieldStrengthUT(flockLat), d = P.rfNoiseToDisturbance(state.storm, state.sensor), kap = P.sensorKappa(state.sensor, B);
    const sigma = P.sensorSigma(state.sensor, B, d, Math.pow(10, state.pairsLog)), c = P.cueFromSigma(sigma);
    return { B: B, d: d, kappa: kap, dEff: 1 - kap * (1 - d), dEff0: 1 - kap, sigma: sigma, m1: c.m1, hT: c.hOverT };
  }
  function drawNight() {
    cur = cue();
    if (state.social) {
      for (let k = 0; k < SWEEPS; k++) ising.sweep(state.T, cur.hT * T_SOCIAL, 1);
    }
    else ising.resample((1 + cur.m1) / 2);
    const m = ising.m();
    mEma += (m - mEma) * 0.08;
    hist.push({ v: mEma * KMN, a: cur.m1 * KMN });
    if (hist.length > 400) hist.shift();
    sampN++;
    if (pred.phase === 'wait' && !anim && ++pred.count >= 40) revealPred();
    // The flight never stops: on arrival a small note appears and the next flight starts at once, so every setting can be played with.
    flockLat = Math.max(-8, flockLat + STEP * m);
    night++;
    if (flockLat >= GOAL) {
      const lone = Math.round((GOAL - LAT0) / (STEP * Math.max(cur.m1, 0.02)));
      $('scBannerT').textContent = 'Arrived: ' + night + ' nights, ' + (Math.round((GOAL - LAT0) * 111.2 / 100) * 100).toLocaleString('en-US') + ' km';
      $('scBannerS').textContent = state.social ? 'Alone with this compass: about ' + (lone > 999 ? 'over 1000' : lone) + ' nights.' : 'Flying alone with this compass.';
      $('scBanner').classList.add('on');
      toastOff = performance.now() + 5000;
      flockLat = LAT0;
      night = 0;
    }
  }
  // Birds move: positions follow headings, and every tenth of a second or so each bird's neighbors are
  // found again from where the birds now are.
  function stepMotion(dt) {
    motion.step(curGraph, U, Math.min(dt, 0.05));
    rebuildClock += dt;
    if (rebuildClock > 0.12) {
      rebuildClock = 0;
      curGraph = P.buildGraph(motion.x, motion.y, KNN);
      ising.setGraph(curGraph);
    }
  }
  // Let the flock settle into its natural shape before anyone looks (about 25 s of flight, a fraction of a second to compute).
  function warmUp() {
    const u = new Float32Array(NB).fill(1);
    let g = P.buildGraph(motion.x, motion.y, KNN);
    for (let st = 0; st < 800; st++) {
      if (st % 4 === 0) g = P.buildGraph(motion.x, motion.y, KNN);
      motion.step(g, u, 0.03);
    }
  }
  function setMoving(on) {
    state.moving = on;
    rebuildClock = 0;
    if (!on) motion.reset();
    else warmUp();
    curGraph = on ? P.buildGraph(motion.x, motion.y, KNN) : graph;
    ising.setGraph(curGraph);
    syncControls();
  }
  function restart() {
    flockLat = LAT0;
    night = 0;
    toastOff = 0;
    $('scBanner').classList.remove('on');
    cur = cue();    // the flock keeps its heading: a new flight starts from where the last one ended, so the speed plot shows only what you changed
  }

  // Sizing
  function resize() {
    const s = S.setupCanvas(cv);
    ctx = s.ctx;
    W = s.w;
    H = s.h;
    R = Math.max(W * 0.9, H * 1.25);
    winRad = Math.atan2(W / 2 + 90, R);
    sc = Math.min(W * (W < 520 ? 0.36 : 0.31) / maxX, H * 0.225 / maxY);   // a larger flock, so each cartoon bird has room
    birdL = Math.max(4, Math.min(17, sc * 0.7));
  }

  // Drawing the stage
  function poleOrEq(v) {
    return v >= 0 ? v + '°N' : -v + '°S';
  }
  function drawSky(t) {
    const g = ctx, grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#05081a');
    grad.addColorStop(1, '#101c4a');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#cfd8ff';
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i], x = (((s.x * W - flockLat * s.z * 7) % W) + W) % W;
      g.globalAlpha = s.a * (0.8 + 0.2 * Math.sin(t * 1.3 + i));
      g.beginPath();
      g.arc(x, s.y * H, s.r, 0, 6.283);
      g.fill();
    }
    g.globalAlpha = 1;
    // radio-frequency noise: wavy bands of static that grow with the noise level
    if (state.storm > 0.02) {
      const st = state.storm;
      g.lineWidth = 1.6;
      for (let i = 0; i < 7; i++) {
        const y0 = H * (0.08 + 0.095 * i), amp = (5 + 11 * st) * (0.6 + 0.4 * Math.sin(t * 0.7 + i)), k = 0.02 + 0.006 * i, w = t * (2.2 + 0.35 * i);
        g.strokeStyle = 'rgba(' + (i % 2 ? '255,93,143' : '177,132,255') + ',' + (0.55 * st * (0.5 + 0.5 * Math.sin(t * 0.9 + i * 1.9))).toFixed(3) + ')';
        g.beginPath();
        for (let x = 0; x <= W; x += 6) {
          const y = y0 + amp * Math.sin(x * k - w) * (1 + 0.5 * Math.sin(x * 0.011 + i));
          if (x === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
    }
  }
  function drawEarth(t) {
    const g = ctx, cx = W / 2, surfY = H * 0.82, cy = surfY + R;
    const body = g.createLinearGradient(0, surfY, 0, H);
    body.addColorStop(0, '#0d1a47');
    body.addColorStop(1, '#050816');
    g.fillStyle = body;
    g.beginPath();
    g.arc(cx, cy, R, 0, 6.283);
    g.fill();
    g.save();
    g.shadowColor = 'rgba(70,194,255,0.8)';
    g.shadowBlur = 18;
    g.strokeStyle = 'rgba(120,205,255,0.7)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx, cy, R, 0, 6.283);
    g.stroke();
    g.restore();
    // latitude ticks and labels
    g.font = MONO;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const lo = Math.floor((flockLat - winRad * 57.3) / 5) * 5, hi = Math.ceil((flockLat + winRad * 57.3) / 5) * 5;
    for (let L = lo; L <= hi; L += 5) {
      const a = (L - flockLat) * Math.PI / 180, sn = Math.sin(a), cs = Math.cos(a), big = L % 10 === 0;
      g.strokeStyle = big ? 'rgba(152,163,204,0.7)' : 'rgba(152,163,204,0.4)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(cx + R * sn, cy - R * cs);
      g.lineTo(cx + (R - (big ? 9 : 5)) * sn, cy - (R - (big ? 9 : 5)) * cs);
      g.stroke();
      if (big && L >= 0) {
        g.fillStyle = 'rgba(152,163,204,0.85)';
        g.fillText(poleOrEq(L), cx + (R - 24) * sn, cy - (R - 24) * cs);
      }
    }
    // start and goal markers
    [[LAT0, 'start', C.dim], [GOAL, 'breeding grounds', C.pole]].forEach(function (mk) {
      const a = (mk[0] - flockLat) * Math.PI / 180;
      if (Math.abs(a) > winRad) return;
      const sn = Math.sin(a), cs = Math.cos(a), bx = cx + R * sn, by = cy - R * cs;
      g.strokeStyle = mk[2];
      g.fillStyle = mk[2];
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(bx + 30 * sn, by - 30 * cs);
      g.stroke();
      if (mk[0] === GOAL) {
        g.beginPath();
        g.moveTo(bx + 30 * sn, by - 30 * cs);
        g.lineTo(bx + 30 * sn + 16 * cs, by - 30 * cs - 16 * sn - 5);
        g.lineTo(bx + 30 * sn, by - 22 * cs);
        g.closePath();
        g.fill();
      }
      g.textAlign = 'center';
      g.fillText(mk[1] + (mk[0] === GOAL ? ' · ' + GOAL + '°N' : ''), bx + 52 * sn, by - 52 * cs);
    });
  }
  function drawFieldLines(t) {
    const g = ctx, cx = W / 2, cy = H * 0.82 + R, st = state.storm, dash = -t * 38;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let k = 0; k < FEET.length; k++) {
      const lam0 = FEET[k] * Math.PI / 180, L = 1 / (Math.cos(lam0) * Math.cos(lam0));
      let pen = false;
      const path = new Path2D();
      for (let lam = -lam0; lam <= lam0 + 1e-6; lam += 0.011) {
        const a = lam - flockLat * Math.PI / 180, c = Math.cos(lam), r = L * c * c;
        if (Math.abs(a) > winRad + 0.12) {
          pen = false;
          continue;
        }
        let x = cx + r * R * Math.sin(a), y = cy - r * R * Math.cos(a);
        if (st > 0.01) {
          x += st * 8 * Math.sin(t * 2.1 + lam * 17 + k);
          y += st * 9 * Math.sin(t * 1.7 + lam * 23 + k * 2);
        }
        if (y > H + 40) {
          pen = false;
          continue;
        }
        if (!pen) {
          path.moveTo(x, y);
          pen = true;
        } else path.lineTo(x, y);
      }
      g.setLineDash([]);
      g.strokeStyle = 'rgba(120,140,255,' + (0.1 + 0.05 * st).toFixed(3) + ')';
      g.lineWidth = 6;
      g.stroke(path);
      g.setLineDash([3, 12 + 8 * st]);
      g.lineDashOffset = dash * (1 - 0.6 * st);
      g.strokeStyle = st > 0.4 ? 'rgba(255,170,215,0.6)' : 'rgba(200,215,255,0.62)';
      g.lineWidth = 1.5;
      g.stroke(path);
    }
    g.setLineDash([]);
    g.lineDashOffset = 0;
  }
  // Each bird is a small cartoon bird in side view: a round body, a head with a cream beak and a dark eye, a tail, and a
  // leaf-shaped wing that beats up and down. A dark outline keeps neighbors apart in the dense flock. The body bobs with the
  // wingbeat, and each bird has its own beat rate and phase, so the flock never flaps in step. Now and then a bird glides with
  // its wing held out. Each bird also jitters in position and heading from three sines of different speeds. None of this
  // moves the underlying Ising lattice. With reduced motion set, the jitter is a quarter as large and the wings beat at half speed.
  function drawBirds(t, dt) {
    const g = ctx, s = ising.s, fx = W / 2, fy = H * 0.46 + 4 * Math.sin(t * 0.8), L = birdL * 1.05;
    const jit = reduceMotion ? 0.25 : 1, wob = 0.3 * sc * jit, turn = 0.2 * jit, rate = reduceMotion ? 0.5 : 1;
    const zoom = state.moving ? 1.25 : 1, k = Math.min(1, dt * 7), PX = state.moving ? motion.x : layout.x, PY = state.moving ? motion.y : layout.y;
    for (let i = 0; i < NB; i++) U[i] += (s[i] - U[i]) * k;
    const cols = [C.pole, '#dfe6ff', C.equa], ink = 'rgba(7,11,25,0.8)', big = L >= 5;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let b = 0; b < 3; b++) {
      g.globalCompositeOperation = 'source-over';
      const far = new Path2D(), body = new Path2D(), beak = new Path2D(), eye = new Path2D(), near = new Path2D(), streak = new Path2D();
      for (let i = 0; i < NB; i++) {
        if (!shown[i]) continue;
        const u = U[i], bk = u > 0.33 ? 0 : (u < -0.33 ? 2 : 1);
        if (bk !== b) continue;
        const p1 = ph1[i], p2 = ph2[i], p3 = ph3[i];
        const phi = (1 - u) * 1.5708 + turn * (Math.sin(t * 3.1 + p2) + 0.5 * Math.sin(t * 7.3 + p1)), hx = Math.cos(phi), hy = -Math.sin(phi);
        // up is the screen-up direction perpendicular to the heading, so a bird is never upside down
        let ux = -hy, uy = hx;
        if (uy > 0) { ux = -ux; uy = -uy; }
        const beat = t * (9 + 3 * Math.sin(p1)) * rate + p3;       // each bird beats at its own rate (6 to 12 rad/s)
        const glide = Math.sin(t * 0.35 + p2) > 0.8 ? 1 : 0;       // now and then a bird glides with its wing held out
        const f = glide ? 0.25 : Math.sin(beat);                   // +1 top of the upstroke, -1 bottom of the downstroke
        const bob = 0.12 * L * f;                                  // the body rises as the wings come down
        const x = fx + PX[i] * sc * zoom + wob * (Math.sin(t * 0.9 + p1) + 0.6 * Math.sin(t * 2.3 + 1.7 * p2) + 0.4 * Math.sin(t * 5.1 + p3)) - ux * bob;
        const y = fy + PY[i] * sc * zoom + wob * (Math.sin(t * 1.2 + p2) + 0.6 * Math.sin(t * 2.9 + 1.3 * p3) + 0.4 * Math.sin(t * 4.7 + p1)) - uy * bob;
        const rot = Math.atan2(hy, hx);
        // body: an egg-shaped ellipse along the heading
        body.moveTo(x + hx * 0.6 * L, y + hy * 0.6 * L);
        body.ellipse(x, y, 0.6 * L, 0.36 * L, rot, 0, 6.2832);
        // head: a circle at the front and a little above the body line
        const cx = x + hx * 0.62 * L + ux * 0.14 * L, cy = y + hy * 0.62 * L + uy * 0.14 * L, hr = 0.3 * L;
        body.moveTo(cx + hr, cy);
        body.arc(cx, cy, hr, 0, 6.2832);
        // tail: a small wedge that flicks with the beat
        body.moveTo(x - hx * 0.45 * L + ux * 0.2 * L, y - hy * 0.45 * L + uy * 0.2 * L);
        body.lineTo(x - hx * 1.15 * L + ux * (0.22 + 0.12 * f) * L, y - hy * 1.15 * L + uy * (0.22 + 0.12 * f) * L);
        body.lineTo(x - hx * 0.45 * L - ux * 0.1 * L, y - hy * 0.45 * L - uy * 0.1 * L);
        body.closePath();
        // beak and eye
        beak.moveTo(cx + hx * 0.22 * L + ux * 0.1 * L, cy + hy * 0.22 * L + uy * 0.1 * L);
        beak.lineTo(cx + hx * 0.7 * L - ux * 0.02 * L, cy + hy * 0.7 * L - uy * 0.02 * L);
        beak.lineTo(cx + hx * 0.22 * L - ux * 0.12 * L, cy + hy * 0.22 * L - uy * 0.12 * L);
        beak.closePath();
        if (big) {
          const er = Math.max(0.6, 0.075 * L), ex0 = cx + hx * 0.1 * L + ux * 0.08 * L, ey0 = cy + hy * 0.1 * L + uy * 0.08 * L;
          eye.moveTo(ex0 + er, ey0);
          eye.arc(ex0, ey0, er, 0, 6.2832);
        }
        // wings: the near one over the body, the far one peeking out behind it (a little shorter, a little behind in phase)
        const sx = x + hx * 0.05 * L, sy = y + hy * 0.05 * L + 0.0;
        for (let w = 0; w < 2; w++) {
          const ff = w ? (glide ? 0.2 : Math.sin(beat - 0.6)) : f;
          const gam = 0.3 + 1.1 * ff, wl = (w ? 0.95 : 1.15) * L;
          const dv = -Math.cos(gam), uv = Math.sin(gam);
          const ex = sx + (hx * dv + ux * uv) * wl, ey = sy + (hy * dv + uy * uv) * wl;
          const mx = (sx + ex) / 2, my = (sy + ey) / 2, nxp = -(ey - sy), nyp = ex - sx;   // normal to the wing axis
          const nl = Math.hypot(nxp, nyp) || 1, wd = 0.42 * wl / nl;                       // leaf width
          const path = w ? far : near;
          path.moveTo(sx, sy);
          path.quadraticCurveTo(mx + nxp * wd * (uv >= 0 ? 1 : -1) * 0.8, my + nyp * wd * (uv >= 0 ? 1 : -1) * 0.8, ex, ey);
          path.quadraticCurveTo(mx - nxp * wd * (uv >= 0 ? 1 : -1) * 0.3, my - nyp * wd * (uv >= 0 ? 1 : -1) * 0.3, sx, sy);
          path.closePath();
        }
        streak.moveTo(x - hx * 1.2 * L, y - hy * 1.2 * L);
        streak.lineTo(x - hx * 3.4 * L, y - hy * 3.4 * L);
      }
      const lw = Math.max(0.7, 0.09 * L);
      g.globalAlpha = 0.95;
      g.lineWidth = lw;
      g.strokeStyle = ink;
      g.fillStyle = cols[b];
      g.globalAlpha = 0.7;
      g.fill(far);
      g.globalAlpha = 1;
      g.stroke(far);
      g.fillStyle = cols[b];
      g.fill(body);
      g.stroke(body);
      g.fillStyle = '#fff1c9';
      g.fill(beak);
      if (big) { g.fillStyle = '#070b19'; g.fill(eye); }
      g.fillStyle = cols[b];
      g.fill(near);
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.fill(near);
      g.strokeStyle = ink;
      g.stroke(near);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.16;
      g.lineWidth = 1.2;
      g.strokeStyle = cols[b];
      g.stroke(streak);
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }

  // The live speed plot. It has its own canvas inside the stage.
  function mark(kind, label, debounce) {
    const now = performance.now(), e = events[events.length - 1];
    if (debounce && e && e.kind === kind && (now - (kind === 'noise' ? lastNoiseT : lastHeatT) < 700 || (anim && anim.key === (kind === 'noise' ? 'storm' : 'T')))) e.label = label;
    else {
      events.push({ n: sampN, kind: kind, label: label });
      if (events.length > 40) events.shift();
    }
    if (kind === 'noise') lastNoiseT = now;
    else if (kind === 'heat') lastHeatT = now;
  }
  function drawSpeed() {
    const sp = S.setupCanvas($('scSpeed')), g = sp.ctx, w = sp.w, h = sp.h, small = w < 520;
    const rw = small ? 92 : 150, L = 30, T = 22, B = 14, pw = w - L - rw, ph = h - T - B, y0 = -15, y1 = KMN * 1.06;
    const X = function (i) {
      return L + (i - (sampN - WIN)) / WIN * pw;
    }, Y = function (v) {
      return T + ph - (Math.max(y0, Math.min(y1, v)) - y0) / (y1 - y0) * ph;
    };
    g.clearRect(0, 0, w, h);
    g.font = '10.5px ' + MONO.split("px ")[1];
    g.textBaseline = 'middle';
    g.fillStyle = C.dim;
    g.textAlign = 'left';
    g.fillText(small ? 'SPEED TOWARD THE GOAL, km per night' : 'SPEED TOWARD THE GOAL, km per night, last ' + WIN + ' nights', 10, 10);
    // grid: zero and a perfect compass
    g.strokeStyle = 'rgba(120,140,220,0.18)';
    g.lineWidth = 1;
    g.textAlign = 'right';
    [0, KMN].forEach(function (v) {
      g.beginPath();
      g.moveTo(L, Y(v) + 0.5);
      g.lineTo(L + pw, Y(v) + 0.5);
      g.stroke();
      g.fillText(String(v), L - 5, Y(v));
    });
    g.setLineDash([2, 4]);
    g.fillStyle = 'rgba(152,163,204,0.7)';
    g.textAlign = 'right';
    if (!small) g.fillText('perfect compass', L + pw - 4, Y(KMN) - 7);
    g.setLineDash([]);
    const base = sampN - hist.length, n = hist.length;
    g.save();
    g.beginPath();
    g.rect(L, 0, pw + 1, h);
    g.clip();
    // event ticks
    let lastRight = -1e9;
    g.textAlign = 'left';
    events.forEach(function (e) {
      const x = X(e.n);
      if (x < L - 2) return;
      g.strokeStyle = 'rgba(255,255,255,0.28)';
      g.setLineDash([2, 3]);
      g.beginPath();
      g.moveTo(x + 0.5, T - 6);
      g.lineTo(x + 0.5, T + ph);
      g.stroke();
      g.setLineDash([]);
      const tw = g.measureText(e.label).width;
      if (x + 4 > lastRight + 4 && x + 4 + tw < L + pw + 40) {
        g.fillStyle = '#fff';
        g.globalAlpha = 0.9;
        g.fillText(e.label, x + 4, T - 8 + 12);
        g.globalAlpha = 1;
        lastRight = x + 4 + tw;
      }
    });
    if (n > 1) {
      // lone bird with this compass (dashed white)
      g.strokeStyle = 'rgba(255,255,255,0.8)';
      g.lineWidth = 1.5;
      g.setLineDash([5, 4]);
      g.beginPath();
      for (let k = 0; k < n; k++) {
        const x = X(base + k), y = Y(hist[k].a);
        if (k === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      g.setLineDash([]);
      // this flock (amber, filled)
      g.beginPath();
      g.moveTo(X(base), Y(0));
      for (let k = 0; k < n; k++) g.lineTo(X(base + k), Y(hist[k].v));
      g.lineTo(X(base + n - 1), Y(0));
      g.closePath();
      g.fillStyle = 'rgba(255,191,71,0.14)';
      g.fill();
      g.strokeStyle = C.pole;
      g.lineWidth = 2;
      g.beginPath();
      for (let k = 0; k < n; k++) {
        const x = X(base + k), y = Y(hist[k].v);
        if (k === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.restore();
    // live numbers
    const v = n ? hist[n - 1].v : 0, a = n ? hist[n - 1].a : 0, rx = L + pw + 12;
    g.textAlign = 'left';
    g.fillStyle = C.pole;
    g.font = (small ? '22px ' : '28px ') + MONO.split('px ')[1];
    g.fillText(Math.round(Math.max(0, v)), rx, T + 10);
    g.font = '10.5px ' + MONO.split('px ')[1];
    g.fillStyle = C.dim;
    g.fillText(small ? 'km/night' : 'km/night, flock', rx, T + 30);
    g.fillStyle = '#fff';
    g.fillText('alone: ' + Math.round(Math.max(0, a)), rx, T + 46);
  }

  // The three cards under the stage
  function drawYieldLens() {
    const B = cur.B, d = cur.dEff, d0 = cur.dEff0;
    let lo = 100, hi = 0;
    for (let t = 0; t <= 180; t += 5) {
      const y = P.disturbedYield(t, B, d0) * 100;
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
    const swing0 = hi - lo, dig = swing0 < 0.05 ? 3 : swing0 < 0.5 ? 2 : 1, pad = 0.3 * (hi - lo) + 1e-6;
    const p = S.makePlot($('lnYield'), { x0: 0, x1: 180, y0: lo - pad, y1: hi + pad, xt: [0, 90, 180], yt: [{ v: lo, t: lo.toFixed(dig + 1) }, { v: hi, t: hi.toFixed(dig + 1) }], xl: 'angle to the field line (°)', ml: 54 });
    const g = p.ctx;
    function curve(dd, col, dashed, wd) {
      g.setLineDash(dashed ? [5, 4] : []);
      g.strokeStyle = col;
      g.lineWidth = wd;
      g.beginPath();
      for (let t = 0; t <= 180; t += 3) {
        const y = P.disturbedYield(t, B, dd) * 100;
        if (t === 0) g.moveTo(p.X(t), p.Y(y));
        else g.lineTo(p.X(t), p.Y(y));
      }
      g.stroke();
      g.setLineDash([]);
    }
    curve(d0, C.dim, true, 1.2);
    curve(d, C.pole, false, 2.4);
    const th = P.bestAngleDeg(B);
    g.fillStyle = '#fff';
    [th, 180 - th].forEach(function (a) {
      g.beginPath();
      g.arc(p.X(a), p.Y(P.disturbedYield(a, B, d) * 100), 4, 0, 6.283);
      g.fill();
    });
    p.done();
    const now = swing0 * (1 - cur.d), f = function (v) {
      return v < 0.01 ? v.toFixed(4) : v < 0.1 ? v.toFixed(3) : v < 1 ? v.toFixed(2) : v.toFixed(1);
    };
    $('lnYieldCap').innerHTML = 'Yield swing <b>' + f(swing0) + '%</b> calm, <b>' + f(now) + '%</b> now. White dots: where the bird reads best.';
  }
  function drawDialLens() {
    const s = S.setupCanvas($('lnDial')), g = s.ctx, w = s.w, h = s.h, cx = w / 2, cy = h / 2 + 4, r = Math.min(w, h) / 2 - 22;
    g.clearRect(0, 0, w, h);
    g.strokeStyle = C.line;
    g.lineWidth = 1;
    g.beginPath();
    g.arc(cx, cy, r, 0, 6.283);
    g.stroke();
    const sg = Math.min(cur.sigma, Math.PI);
    g.fillStyle = 'rgba(255,191,71,0.14)';
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, r, -1.5708 - sg, -1.5708 + sg);
    g.closePath();
    g.fill();
    for (let i = 0; i < zs.length; i++) {
      const a = zs[i] * cur.sigma, x = cx + r * (0.8 + 0.2 * ((i * 37) % 10) / 10) * Math.sin(a), y = cy - r * (0.8 + 0.2 * ((i * 37) % 10) / 10) * Math.cos(a);
      g.fillStyle = Math.abs(((a + Math.PI) % 6.2832 + 6.2832) % 6.2832 - Math.PI) < 1.5708 ? C.pole : C.equa;
      g.globalAlpha = 0.85;
      g.beginPath();
      g.arc(x, y, 2.6, 0, 6.283);
      g.fill();
    }
    g.globalAlpha = 1;
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx, cy - r + 2);
    g.stroke();
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(cx, cy - r - 3);
    g.lineTo(cx - 5, cy - r + 8);
    g.lineTo(cx + 5, cy - r + 8);
    g.closePath();
    g.fill();
    g.font = MONO;
    g.fillStyle = C.dim;
    g.textAlign = 'center';
    g.textBaseline = 'bottom';
    g.fillText('true poleward', cx, cy - r - 6);
    const dg = cur.sigma * 180 / Math.PI;
    $('lnDialCap').innerHTML = 'Each dot is one reading. Spread <b>σ = ' + (dg < 10 ? dg.toFixed(1) : Math.round(dg)) + '°</b>. Cyan dots point the wrong way.';
  }
  function updateFlockLens(tripLone, tripFlock) {
    const pl = (1 + cur.m1) / 2 * 100, pf = (1 + mEma) / 2 * 100;
    $('barLone').style.width = pl.toFixed(1) + '%';
    $('barLoneV').textContent = Math.round(pl) + '%';
    $('barFlock').style.width = pf.toFixed(1) + '%';
    $('barFlockV').textContent = Math.round(pf) + '%';
    $('lnFlockCap').innerHTML = 'Trip to ' + GOAL + '°N: alone <b>' + fmtNights(tripLone) + '</b>, this flock <b>' + fmtNights(tripFlock) + '</b>.';
  }
  function fmtNights(n) {
    return n > 999 ? 'over 1000 nights' : '~' + Math.round(n) + ' nights';
  }

  // Readouts
  function updateReadouts() {
    const pf = Math.round((1 + mEma) / 2 * 100);
    $('scAlign').textContent = pf + '%';
    $('scLat').textContent = Math.max(0, flockLat).toFixed(0) + '°N';
    $('scDip').textContent = P.dipAngleDeg(flockLat).toFixed(0) + '°';
    $('scB').textContent = cur.B.toFixed(0) + ' µT';
    $('scNight').textContent = night;
    $('scKm').textContent = Math.round(Math.max(0, flockLat - LAT0) * 111.2 / 10) * 10;
    const trip = function (m) {
      return (GOAL - LAT0) / (STEP * Math.max(m, 0.02));
    };
    updateFlockLens(trip(cur.m1), trip(Math.max(mEma, 0.02)));
    const dg = cur.sigma * 180 / Math.PI;
    $('scChain').innerHTML = 'RF noise <b>' + Math.round(state.storm * 100) + '%</b> → yield swing ÷ <b>' + (1 / (1 - cur.d)).toFixed(1) + '</b> → compass error σ = <b>' + (dg < 10 ? dg.toFixed(1) : Math.round(dg)) + '°</b> → a lone bird points the right way <b>' + Math.round((1 + cur.m1) / 2 * 100) + '%</b> of nights (m₁ = ' + cur.m1.toFixed(2) + ', h/T = ' + cur.hT.toFixed(2) + ') → this flock: <b>' + pf + '%</b> (m = ' + mEma.toFixed(2) + ')';
    drawYieldLens();
    drawDialLens();
    drawSpeed();
  }

  // Controls
  function fmtPct(f) {
    const p = f * 100;
    return (p >= 10 ? p.toFixed(0) : p >= 1 ? p.toFixed(1) : p.toFixed(2)) + '%';
  }
  function fmtPow(x) {
    const e = Math.floor(x + 1e-9), m = Math.pow(10, x - e);
    return (m < 1.05 ? '' : m.toFixed(1) + ' × ') + '10' + String(e).replace(/\d/g, function (c) {
      return '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c];
    });
  }
  function syncControls() {
    $('scStorm').value = Math.round(state.storm * 100);
    $('scStormOut').textContent = Math.round(state.storm * 100) + '%' + (window.innerWidth < 520 ? ' · signal left ' : ' · compass signal left ') + fmtPct(1 - cur.d);
    $('scSocial').setAttribute('aria-checked', state.social ? 'true' : 'false');
    $('scT').value = state.T;
    $('scTOut').textContent = (state.T / curGraph.meanDegree).toFixed(2) + ' mean-field T_c';
    $('scPairs').value = state.pairsLog;
    $('scPairsOut').textContent = fmtPow(state.pairsLog);
    $('scSensor').value = state.sensor;
    $('scRate').value = state.rate;
    $('scRateOut').textContent = state.rate + ' nights/s';
    $('scPause').textContent = state.running ? 'Pause' : 'Play';
    $('scHeat').textContent = state.T > 4.5 ? 'Cool the flock' : 'Heat the flock';
    $('scMove').setAttribute('aria-checked', state.moving ? 'true' : 'false');
  }
  function setStorm(v, byUser) {
    const nv = Math.max(0, Math.min(1, v));
    if (Math.abs(nv - state.storm) > 1e-6) mark('noise', 'noise ' + Math.round(nv * 100) + '%', true);
    state.storm = nv;
    cur = cue();
    syncControls();
    if (byUser !== false) guideEvent('storm');
  }
  function setSocial(on) {
    if (on !== state.social) mark('social', on ? 'neighbors on' : 'neighbors off', false);
    state.social = on;
    syncControls();
    guideEvent('social');
  }
  function setT(v) {
    if (Math.abs(v - state.T) > 1e-6) mark('heat', 'flock ' + (v / curGraph.meanDegree).toFixed(2) + ' mean-field T_c', true);
    state.T = v;
    syncControls();
    guideEvent('T');
  }
  function animate(key, to, dur) {
    anim = { key: key, from: state[key], to: to, t0: performance.now(), dur: dur };
  }
  function stepAnim(now) {
    if (!anim) return;
    const f = Math.min(1, (now - anim.t0) / anim.dur), e = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2, v = anim.from + (anim.to - anim.from) * e;
    if (anim.key === 'storm') setStorm(v);
    else setT(v);
    if (f >= 1) anim = null;
  }

  // The guide: look, predict, then check the prediction on the plot
  const kmNow = function () {
    return Math.round(Math.max(0, mEma) * KMN);
  };
  const BUCKETS = [
    { label: 'Under 40 km/night', ok: function (v) {
      return v < 40;
    }
    },
    { label: '40 to 100 km/night', ok: function (v) {
      return v >= 40 && v < 100;
    }
    },
    { label: 'Over 100 km/night', ok: function (v) {
      return v >= 100;
    }
    }
  ];
  const mv = function (b, a) {
    return a > b + 10 ? 'rose from ' + b + ' to ' + a : a < b - 10 ? 'fell from ' + b + ' to ' + a : 'stayed near ' + a;
  };
  const steps = [
    { t: 'Watch the flock. Amber birds fly poleward along the curve of the Earth. The glowing lines are Earth’s magnetic field, and each bird reads it with a chemical compass in its eye. The plot at the bottom shows how fast the flock is getting there.', b: 'Next', go: function () {
      setStep(1);
    }
    },
    { q: function () {
      return 'Add radio-frequency noise, the weak electromagnetic static that disorients robins in the lab, until about a quarter of the compass signal is left. The flock flies about ' + kmNow() + ' km a night now. How fast will it fly with the noisy compasses?';
    },
    go: function () {
      animate('storm', 1, 2600);
    },
    reveal: function (b, a) {
      return 'Speed ' + mv(b, a) + ' km a night. A lone bird now points the right way on ' + Math.round((1 + cur.m1) / 2 * 100) + '% of nights, and a bird that picks wrong wastes its night.';
    }
    },
    { q: function () {
      return 'The compasses are still jammed. Now let each bird copy its neighbors. How fast will the flock fly?';
    },
    go: function () {
      setSocial(true);
    },
    reveal: function (b, a) {
      return 'Speed ' + mv(b, a) + ' km a night with the same compasses. Birds that copy each other average out their individual errors, and the amber line rises above the dashed lone-bird line.';
    }
    },
    { q: function () {
      return 'Neighbors only help while the flock is calm. Heat the flock past its critical temperature. How fast will it fly now?';
    },
    go: function () {
      animate('T', T_HOT, 1800);
    },
    reveal: function (b, a) {
      return 'Speed ' + mv(b, a) + ' km a night. Once birds ignore their neighbors about half the time, the order melts and the amber line sinks toward the dashed lone-bird line.';
    }
    },
    { t: 'Your turn. Cool the flock, then find the noise level where flying alone stops working but the flock still gets through. The plot shows the answer as a gap between the amber and dashed lines.', b: 'Cool the flock and explore', go: function () {
      animate('T', T_SOCIAL, 1400);
      guideOn = false;
      renderCoach();
    }
    }
  ];
  let step = 0, guideOn = true;
  function setStep(i) {
    step = i;
    pred = steps[i].q ? { phase: 'ask', count: 0 } : { phase: 'none' };
    renderCoach();
  }
  function choose(k) {
    pred = { phase: 'wait', guess: k, before: kmNow(), count: 0, t0: performance.now() };
    steps[step].go();
    renderCoach();
  }
  function revealPred() {
    if (pred.phase !== 'wait') return;
    pred.after = kmNow();
    pred.phase = 'reveal';
    renderCoach();
  }
  function renderCoach() {
    $('scCoach').classList.toggle('off', !guideOn);
    $('scReplay').hidden = guideOn;
    if (!guideOn) return;
    const st = steps[step], btn = $('scCoachBtn'), opts = $('scCoachOpts');
    opts.innerHTML = '';
    btn.hidden = false;
    btn.disabled = false;
    if (pred.phase === 'ask') {
      $('scCoachText').textContent = st.q();
      btn.hidden = true;
      BUCKETS.forEach(function (bk, k) {
        const o = document.createElement('button');
        o.type = 'button';
        o.textContent = bk.label;
        o.addEventListener('click', function () {
          choose(k);
        });
        opts.appendChild(o);
      });
    } else if (pred.phase === 'wait') {
      $('scCoachText').textContent = 'You guessed “' + BUCKETS[pred.guess].label + '”. Watch the amber line on the plot…';
      btn.textContent = 'Watching…';
      btn.disabled = true;
    } else if (pred.phase === 'reveal') {
      const right = BUCKETS[pred.guess].ok(pred.after);
      $('scCoachText').textContent = (right ? 'Good call. ' : 'Not quite: you said “' + BUCKETS[pred.guess].label + '”. ') + st.reveal(pred.before, pred.after);
      btn.textContent = 'Next';
    } else {
      $('scCoachText').textContent = st.t;
      btn.textContent = st.b;
    }
    $('scCoachStep').textContent = (step + 1) + ' of ' + steps.length;
    const dots = $('scDots');
    if (dots.children.length !== steps.length) dots.innerHTML = steps.map(function () {
      return '<span></span>';
    }).join('');
    for (let i = 0; i < dots.children.length; i++) dots.children[i].className = i === step ? 'on' : i < step ? 'done' : '';
  }
  function guideEvent() {}
  // Switching between the scene and the lab
  S.wantView = function () {
    return /^#(lab|act\d)/.test(location.hash) ? 'lab' : 'scene';
  };
  S.showView = function (v, force) {
    if (!force && S.view === v) return;
    S.view = v;
    $('scene').hidden = v !== 'scene';
    $('lab').hidden = v !== 'lab';
    if (v === 'lab') S.startLab();
    else if (!force) window.scrollTo(0, 0);
    if (v === 'scene') resize();
  };

  // Animation loop
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (S.view !== 'scene') return;
    stepAnim(now);
    if (pred.phase === 'wait' && now - pred.t0 > 14000) revealPred();
    if (state.running) {
      acc += dt * state.rate;
      let n = 0;
      while (acc >= 1 && n < 6) {
        drawNight();
        acc -= 1;
        n++;
      }
      if (acc > 1) acc = 1;
    }
    if (toastOff && now > toastOff) {
      toastOff = 0;
      $('scBanner').classList.remove('on');
    }
    if (state.running && state.moving) stepMotion(dt);
    const t = now / 1000;
    drawSky(t);
    drawEarth(t);
    drawFieldLines(t);
    drawBirds(t, dt);
    hudClock += dt;
    if (hudClock > 0.09) {
      hudClock = 0;
      updateReadouts();
    }
  }

  function wire() {
    $('scStorm').addEventListener('input', function (e) {
      anim = null;
      setStorm(parseFloat(e.target.value) / 100);
    });
    $('scSocial').addEventListener('click', function () {
      setSocial(!state.social);
    });
    $('scRestart').addEventListener('click', function () {
      mark('restart', 'restart', false);
      restart();
    });
    $('scPause').addEventListener('click', function () {
      state.running = !state.running;
      syncControls();
    });
    $('scT').addEventListener('input', function (e) {
      anim = null;
      setT(parseFloat(e.target.value));
    });
    $('scPairs').addEventListener('input', function (e) {
      state.pairsLog = parseFloat(e.target.value);
      cur = cue();
      syncControls();
    });
    $('scSensor').addEventListener('change', function (e) {
      mark('sensor', 'radical pair', false);
      state.sensor = e.target.value;
      cur = cue();
      syncControls();
    });
    $('scRate').addEventListener('input', function (e) {
      state.rate = parseFloat(e.target.value);
      syncControls();
    });
    $('scHeat').addEventListener('click', function () {
      animate('T', state.T > 4.5 ? T_SOCIAL : T_HOT, 1400);
    });
    $('scMove').addEventListener('click', function () {
      setMoving(!state.moving);
    });
    $('scCoachBtn').addEventListener('click', function () {
      if (pred.phase === 'reveal') setStep(step + 1);
      else steps[step].go();
    });
    $('scCoachSkip').addEventListener('click', function () {
      guideOn = false;
      renderCoach();
    });
    $('scReplay').addEventListener('click', function () {
      guideOn = true;
      state.storm = 0;
      state.social = false;
      state.T = T_SOCIAL;
      anim = null;
      mark('restart', 'replay', false);
      syncControls();
      restart();
      setStep(0);
    });
    ['openLab', 'openLab2'].forEach(function (id) {
      $(id).addEventListener('click', function (e) {
        e.preventDefault();
        history.pushState(null, '', '#lab');
        S.showView('lab');
      });
    });
    $('backScene').addEventListener('click', function (e) {
      e.preventDefault();
      history.pushState(null, '', location.pathname + location.search);
      S.showView('scene');
    });
    window.addEventListener('hashchange', function () {
      S.showView(S.wantView());
    });
    if (window.ResizeObserver) new ResizeObserver(resize).observe($('scStage'));
    else window.addEventListener('resize', resize);
  }

  function start(saved) {
    ['storm', 'T', 'pairsLog', 'rate'].forEach(function (k) {
      if (saved && typeof saved[k] === 'number' && isFinite(saved[k])) state[k] = saved[k];
    });
    if (saved && typeof saved.sensor === 'string' && P.SENSORS.some(function (z) {
      return z.id === saved.sensor;
    })) state.sensor = saved.sensor;
    state.pairsLog = Math.max(2, Math.min(5, state.pairsLog));
    if (saved && typeof saved.social === 'boolean') state.social = saved.social;
    if (saved && typeof saved.moving === 'boolean') state.moving = saved.moving;
    cv = $('scCanvas');
    resize();
    cur = cue();
    syncControls();
    wire();
    setMoving(state.moving);
    cur = cue();
    ising.resample((1 + cur.m1) / 2);
    mEma = ising.m();
    for (let i = 0; i < NB; i++) U[i] = ising.s[i];
    renderCoach();
    updateReadouts();
    const t = performance.now() / 1000;
    drawSky(t);
    drawEarth(t);
    drawFieldLines(t);
    drawBirds(t, 0.016);
    requestAnimationFrame(frame);
  }
  S.register('scene', function () {
    return { storm: state.storm, social: state.social, T: state.T, pairsLog: state.pairsLog, sensor: state.sensor, rate: state.rate, moving: state.moving };
  }, start);
})();
