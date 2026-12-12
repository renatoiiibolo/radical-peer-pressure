// physics.js
//
// All the physics for the flock and the compass, with no drawing code, so the same file runs in the page and in the tests.
//
// Units: k_B = 1 and J = 1, so the temperature T and the cue h are measured in units of J.
// Each bird is a spin s = +1 (flies poleward tonight) or -1 (flies equatorward), and the energy is
//   E = -J sum_<ij> s_i s_j - h sum_i s_i
// where h is the pull of the compass toward the pole.
//
// Section numbers below refer to Gould and Tobochnik, Statistical and Thermal Physics (2010):
// 3.5 binomial distribution, 3.7 central limit theorem, 5.2 non-interacting moments,
// 5.6.2 Metropolis algorithm, 5.7 mean-field theory.
(function (root) {
  'use strict';

  // Small seeded random number generator, so a reset gives the same flock every time.
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Flock layout: a slightly jittered hexagonal lattice, keeping the N points nearest the center
  // (distance is stretched along x to make an oval). Neighbor spacing is about 1.
  function flockLayout(N, rng, aspect) {
    aspect = aspect || 1.2;
    const R = Math.ceil(Math.sqrt(N)) + 4;
    const pts = [];
    for (let j = -R; j <= R; j++) {
      for (let i = -R; i <= R; i++) {
        const x = i + 0.5 * j + (rng() - 0.5) * 0.44;
        const y = j * 0.8660254 + (rng() - 0.5) * 0.44;
        pts.push({ x: x, y: y, r2: (x / aspect) * (x / aspect) + y * y });
      }
    }
    pts.sort(function (a, b) {
      return a.r2 - b.r2;
    });
    const x = new Float64Array(N), y = new Float64Array(N);
    let mx = 0, my = 0;
    for (let n = 0; n < N; n++) {
      x[n] = pts[n].x;
      y[n] = pts[n].y;
      mx += x[n];
      my += y[n];
    }
    mx /= N;
    my /= N;
    for (let n = 0; n < N; n++) {
      x[n] -= mx;
      y[n] -= my;
    }
    return { x: x, y: y };
  }

  // Neighbor graph. Each bird listens to its k nearest birds, and a link counts if either bird lists the other,
  // so the graph is undirected. It is stored in compressed form.
  function buildGraph(x, y, k) {
    const N = x.length;
    const sets = new Array(N);
    for (let i = 0; i < N; i++) sets[i] = new Set();
    const kk = Math.min(k, N - 1);
    const bd = new Float64Array(Math.max(kk, 1)), bj = new Int32Array(Math.max(kk, 1));
    for (let i = 0; i < N && kk > 0; i++) {
      // keep the kk smallest distances by insertion, which is cheaper than sorting all N
      for (let n = 0; n < kk; n++) {
        bd[n] = Infinity;
        bj[n] = -1;
      }
      for (let j = 0; j < N; j++) {
        if (j === i) continue;
        const dx = x[i] - x[j], dy = y[i] - y[j], dd = dx * dx + dy * dy;
        if (dd >= bd[kk - 1]) continue;
        let n = kk - 1;
        while (n > 0 && bd[n - 1] > dd) {
          bd[n] = bd[n - 1];
          bj[n] = bj[n - 1];
          n--;
        }
        bd[n] = dd;
        bj[n] = j;
      }
      for (let n = 0; n < kk; n++) {
        sets[i].add(bj[n]);
        sets[bj[n]].add(i);
      }
    }
    const off = new Int32Array(N + 1);
    for (let i = 0; i < N; i++) off[i + 1] = off[i] + sets[i].size;
    const list = new Int32Array(off[N]);
    for (let i = 0; i < N; i++) {
      let p = off[i];
      sets[i].forEach(function (j) {
        list[p++] = j;
      });
    }
    return { N: N, off: off, list: list, meanDegree: off[N] / N };
  }

  // Ising spins updated with the Metropolis rule. One sweep is N single-spin trials,
  // and the app counts one sweep as one night.
  function createIsing(graph, rng) {
    const N = graph.N;
    let off = graph.off, list = graph.list;
    const s = new Int8Array(N);
    let sum = 0;
    function scatter() {
      sum = 0;
      for (let i = 0; i < N; i++) {
        s[i] = rng() < 0.5 ? 1 : -1;
        sum += s[i];
      }
    }
    function setAll(v) {
      for (let i = 0; i < N; i++) s[i] = v;
      sum = v * N;
    }
    // Independent birds: each takes +1 with probability p, whatever its neighbors do.
    function resample(p) {
      sum = 0;
      for (let i = 0; i < N; i++) {
        s[i] = rng() < p ? 1 : -1;
        sum += s[i];
      }
    }
    function sweep(T, h, J) {
      J = J === undefined ? 1 : J;
      for (let n = 0; n < N; n++) {
        const i = (rng() * N) | 0;
        let nb = 0;
        for (let e = off[i]; e < off[i + 1]; e++) nb += s[list[e]];
        const dE = 2 * s[i] * (J * nb + h);
        if (dE <= 0 || rng() < Math.exp(-dE / T)) {
          sum -= 2 * s[i];
          s[i] = -s[i];
        }
      }
    }
    // Swap in a new neighbor graph with the same N, for a flock whose neighbors change as the birds move.
    function setGraph(g) {
      off = g.off;
      list = g.list;
    }
    scatter();
    return { N: N, s: s, setGraph: setGraph, sweep: sweep, scatter: scatter, setAll: setAll, resample: resample, m: function () {
      return sum / N;
    }
    };
  }

  // Moving birds. Each bird has a position and a heading choice u between -1 and 1 (+1 poleward, -1 equatorward).
  // In the flock's own frame a bird drifts along x in proportion to its heading minus the flock average, is pulled toward
  // the center of its neighbors, is pushed away if it gets closer than r0, is held in a loose oval, and is jostled by noise.
  // The motion is overdamped, so there is no momentum. The camera follows the flock, so the centroid is kept at the origin.
  // How far the flock really travels is set by the mean heading.
  function createMotion(x0, y0, rng, prm) {
    const N = x0.length;
    const q = { drift: 0.7, katt: 0.6, krep: 9.0, r0: 0.9, r1: 1.25, kx: 0.016, ky: 0.075, noise: 0.08, speedSd: 0.4, speedTau: 3, wave: 4, lam: 24, omega: 0.5, breath: 0.4 };
    if (prm) for (const key in prm) q[key] = prm[key];
    const x = Float64Array.from(x0), y = Float64Array.from(y0), fx = new Float64Array(N), fy = new Float64Array(N);
    const gauss = normalSampler(rng), vb = new Float64Array(N);
    let clock = 0;
    for (let i = 0; i < N; i++) vb[i] = q.speedSd * gauss();
    function step(graph, u, dt) {
      clock += dt;
      const aOU = Math.exp(-dt / q.speedTau), bOU = q.speedSd * Math.sqrt(1 - aOU * aOU);
      const off = graph.off, list = graph.list;
      let ub = 0;
      for (let i = 0; i < N; i++) ub += u[i];
      ub /= N;
      for (let i = 0; i < N; i++) {
        let sx = 0, sy = 0;
        for (let e = off[i]; e < off[i + 1]; e++) {
          const j = list[e], dx = x[j] - x[i], dy = y[j] - y[i], d2 = dx * dx + dy * dy;
          if (d2 < 1e-12) {
            sx -= 0.5 * (i < j ? 1 : -1);
            continue;
          }
          const d = Math.sqrt(d2);
          // too close: push apart; too far: pull together; in between: leave alone
          const f = d < q.r0 ? -q.krep * (q.r0 - d) / d : d > q.r1 ? q.katt * (d - q.r1) / d : 0;
          sx += f * dx;
          sy += f * dy;
        }
        vb[i] = aOU * vb[i] + bOU * gauss();  // each bird's own slowly changing speed relative to the flock
        fx[i] = q.drift * (u[i] - ub) + vb[i] + sx - q.kx * (1 + q.breath * Math.sin(0.37 * clock)) * x[i];
        fy[i] = sy - q.ky * (y[i] - q.wave * Math.sin(6.2832 * x[i] / q.lam - q.omega * clock));  // a slow ribbon-like wave
      }
      const sd = Math.sqrt(2 * q.noise * dt);
      let mx = 0, my = 0;
      for (let i = 0; i < N; i++) {
        x[i] += fx[i] * dt + sd * gauss();
        y[i] += fy[i] * dt + sd * gauss();
        mx += x[i];
        my += y[i];
      }
      mx /= N;
      my /= N;
      for (let i = 0; i < N; i++) {
        x[i] -= mx;
        y[i] -= my;
      }
    }
    function reset() {
      x.set(x0);
      y.set(y0);
    }
    return { N: N, x: x, y: y, step: step, reset: reset, params: q };
  }

  // A lone bird is a non-interacting two-state moment in a field (G&T 5.2).
  function loneM(T, h) {
    return Math.tanh(h / T);
  }

  // Mean-field flock (G&T Eq. 5.108): m = tanh[(q m + h)/T]. Iterating from m = 1 converges to the largest root,
  // which is the stable one when h >= 0.
  function meanFieldM(T, q, h, maxIt) {
    if (h < 0) return -meanFieldM(T, q, -h, maxIt);
    let m = 1;
    const cap = maxIt || 40000;
    for (let it = 0; it < cap; it++) {
      const mn = Math.tanh((q * m + h) / T);
      if (Math.abs(mn - m) < 1e-13) {
        m = mn;
        break;
      }
      m = mn;
    }
    return m;
  }

  // Susceptibility dm/dh, from differentiating the mean-field equation: chi = (1 - m^2)/(T - q(1 - m^2)).
  // For h = 0 and T > Tc it reduces to the Curie-Weiss law 1/(T - Tc).
  function meanFieldChi(T, q, h, maxIt) {
    const m = meanFieldM(T, q, h, maxIt), a = 1 - m * m, den = T - q * a;
    return den > 1e-9 ? a / den : Infinity;
  }

  // Random walk of the flock's latitude (G&T 3.7). Each night a bird moves +a or -a with average s = m,
  // so after n nights the mean is n a m and the variance is n a^2 (1 - m^2).
  function walkStats(n, m, trials, rng) {
    const p = (1 + m) / 2;
    let s1 = 0, s2 = 0;
    for (let t = 0; t < trials; t++) {
      let x = 0;
      for (let i = 0; i < n; i++) x += rng() < p ? 1 : -1;
      s1 += x;
      s2 += x * x;
    }
    const mean = s1 / trials;
    return { mean: mean, variance: s2 / trials - mean * mean };
  }

  // Dipole field: tan(I) = 2 tan(latitude). Returns the dip angle in degrees.
  function dipAngleDeg(latDeg) {
    const r = latDeg * Math.PI / 180;
    return Math.atan(2 * Math.tan(r)) * 180 / Math.PI;
  }

  // The radical-pair compass

  const B0_UT = 31;  // field at the equator, microtesla
  const SIGMA_MAX = 1.8;  // radians; roughly the standard deviation of a heading chosen at random

  // Dipole field strength at geomagnetic latitude lat: B = B0 sqrt(1 + 3 sin^2 lat).
  function fieldStrengthUT(latDeg) {
    const s = Math.sin(latDeg * Math.PI / 180);
    return B0_UT * Math.sqrt(1 + 3 * s * s);
  }

  // Even Legendre polynomials P0, P2, ..., P8 of x = cos(theta), and their derivatives.
  function legendreEven(x) {
    const x2 = x * x, x4 = x2 * x2, x6 = x4 * x2, x8 = x4 * x4;
    return [1, (3 * x2 - 1) / 2, (35 * x4 - 30 * x2 + 3) / 8, (231 * x6 - 315 * x4 + 105 * x2 - 5) / 16,
    (6435 * x8 - 12012 * x6 + 6930 * x4 - 1260 * x2 + 35) / 128];
  }
  function legendreEvenDx(x) {
    const x2 = x * x, x3 = x2 * x, x5 = x3 * x2, x7 = x5 * x2;
    return [0, 3 * x, (140 * x3 - 60 * x) / 8, (1386 * x5 - 1260 * x3 + 210 * x) / 16, (51480 * x7 - 72072 * x5 + 27720 * x3 - 2520 * x) / 128];
  }
  // Legendre coefficients at field strength B, interpolated linearly between the tabulated fields.
  function yieldCoefs(B) {
    const T = root.YieldTable, Bs = T.Bs;
    if (B <= Bs[0]) return T.coef[0];
    if (B >= Bs[Bs.length - 1]) return T.coef[Bs.length - 1];
    let i = 0;
    while (Bs[i + 1] < B) i++;
    const f = (B - Bs[i]) / (Bs[i + 1] - Bs[i]);
    return T.coef[i].map(function (a, j) {
      return a + f * (T.coef[i + 1][j] - a);
    });
  }
  // Singlet yield of the model radical pair at angle theta (degrees) between the field and the molecule's axis.
  function yieldPhi(thetaDeg, B) {
    const a = yieldCoefs(B), p = legendreEven(Math.cos(thetaDeg * Math.PI / 180));
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * p[i];
    return s;
  }
  // d(yield)/d(theta), per radian.
  function yieldDPhi(thetaDeg, B) {
    const th = thetaDeg * Math.PI / 180, a = yieldCoefs(B), d = legendreEvenDx(Math.cos(th));
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * d[i];
    return -Math.sin(th) * s;
  }
  // The angle-averaged yield is the l = 0 coefficient.
  function yieldMean(B) {
    return yieldCoefs(B)[0];
  }

  // Radio-frequency noise (a disturbance d between 0 and 1) flattens the angle dependence:
  // yield_d = mean + (1 - d)(yield - mean). This is a modeling choice, not something derived.
  function disturbedYield(thetaDeg, B, d) {
    const m = yieldMean(B);
    return m + (1 - d) * (yieldPhi(thetaDeg, B) - m);
  }
  function disturbedDPhi(thetaDeg, B, d) {
    return (1 - d) * yieldDPhi(thetaDeg, B);
  }

  // Heading error from counting singlet products among N independent pairs. The count is binomial with p = yield,
  // so the estimate of p has standard deviation sqrt(p(1-p)/N) (G&T 3.5). Dividing by the slope d(yield)/d(theta)
  // turns that into an angle. In radians.
  function headingError(phi, dphi, N) {
    const s = Math.sqrt(phi * (1 - phi) / N) / Math.abs(dphi);
    return isFinite(s) ? Math.min(SIGMA_MAX, s) : SIGMA_MAX;
  }
  // Angle between the field line and the receptor axis, between 0 and 90 degrees. The field points north and downward
  // at dip angle I. The axis starts vertical and is tilted by tau toward the pole, so cos(angle) = sin(tau - I).
  // The angle is 90 + I - tau, folded back because a line has no direction.
  function fieldAxisAngleDeg(dipDeg, tauDeg) {
    const raw = (((90 + dipDeg - tauDeg) % 180) + 180) % 180;
    return raw > 90 ? 180 - raw : raw;
  }

  // Heading errors add up

  // Each night a bird flies one unit along its heading plus an error e, drawn from Normal(0, sigma^2).
  // After n nights the sideways displacement is a sum of n independent terms sin(e), with mean 0 and mean square
  // (1 - exp(-2 sigma^2))/2. By the central limit theorem (G&T 3.7) it is Gaussian with variance n (1 - exp(-2 sigma^2))/2.
  function lateralVariance(n, sigma) {
    return n * (1 - Math.exp(-2 * sigma * sigma)) / 2;
  }
  // Average progress per night is <cos e> = exp(-sigma^2/2). For a lone bird this is its alignment,
  // the counterpart of m in the flock.
  function progressPerNight(sigma) {
    return Math.exp(-sigma * sigma / 2);
  }
  // The compass error sigma that gives a lone bird the alignment m1 (the inverse of the line above).
  function equivalentSigma(m1) {
    return m1 >= 1 ? 0 : (m1 <= 0 ? Infinity : Math.sqrt(-2 * Math.log(m1)));
  }
  // Error function, Abramowitz and Stegun 7.1.26 (absolute error below 1.5e-7).
  function erf(x) {
    const s = x < 0 ? -1 : 1, t = 1 / (1 + 0.3275911 * Math.abs(x)), y = Math.abs(x);
    const p = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-y * y);
    return s * p;
  }
  // Chance of landing on target. A bird is on target if it ends within w of the goal, a distance n straight ahead.
  // Its position is a sum of n independent steps (cos e, sin e), so by the central limit theorem it is Gaussian
  // (s stands for sigma):
  //   forward: mean n exp(-s^2/2), variance n [(1 + exp(-2 s^2))/2 - exp(-s^2)]
  //   sideways: mean 0, variance n (1 - exp(-2 s^2))/2, independent of the forward part.
  // The probability of falling inside the disk of radius w is integrated over the forward error z (standard normal),
  // with the sideways part done exactly using erf.
  function diskHitProbability(n, sigma, w) {
    const m1 = Math.exp(-sigma * sigma / 2), e2 = Math.exp(-2 * sigma * sigma);
    const mx = n * (m1 - 1), sx = Math.sqrt(Math.max(1e-14, n * ((1 + e2) / 2 - m1 * m1))), sy = Math.sqrt(Math.max(1e-14, n * (1 - e2) / 2));
    let p = 0;
    const dz = 0.025;
    for (let z = -7; z <= 7; z += dz) {
      const u = mx + sx * z;
      if (Math.abs(u) >= w) continue;
      p += Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * erf(Math.sqrt(w * w - u * u) / (Math.SQRT2 * sy)) * dz;
    }
    return Math.min(1, p);
  }
  // Standard normal samples (Box-Muller).
  function normalSampler(rng) {
    let spare = null;
    return function () {
      if (spare !== null) {
        const v = spare;
        spare = null;
        return v;
      }
      let u = 0;
      while (u < 1e-12) u = rng();
      const r = Math.sqrt(-2 * Math.log(u)), a = 6.283185307179586 * rng();
      spare = r * Math.sin(a);
      return r * Math.cos(a);
    };
  }

  // From noise to flock, as used by the guided scene

  // The angle at which the bird reads its compass best, where the yield changes fastest with angle.
  const bestCache = {};
  function bestAngleDeg(B) {
    const key = Math.round(B);
    if (bestCache[key] !== undefined) return bestCache[key];
    let best = 45, top = -1;
    for (let t = 2; t <= 88; t += 0.5) {
      const sl = Math.abs(yieldDPhi(t, key));
      if (sl > top) {
        top = sl;
        best = t;
      }
    }
    bestCache[key] = best;
    return best;
  }
  // An older noise scale: strength s between 0 and 1 multiplies the yield swing by 10^(-2s).
  // The calibrated radical pairs below use rfNoiseToDisturbance instead.
  function stormToDisturbance(s) {
    return 1 - Math.pow(10, -2 * Math.max(0, Math.min(1, s)));
  }
  // Heading error (radians) for a bird holding its receptor at the best angle, with field strength B (microtesla),
  // disturbance d and N counted pairs.
  function compassSigma(B, d, pairs) {
    const th = bestAngleDeg(B);
    return headingError(disturbedYield(th, B, d), disturbedDPhi(th, B, d), pairs);
  }
  // A heading error sigma gives a lone bird the average alignment m1 = exp(-sigma^2/2). A two-state bird in a field h
  // at temperature T has m = tanh(h/T), so setting the two equal gives h/T. Returns m1 and h/T.
  function cueFromSigma(sigma) {
    const m1 = Math.exp(-sigma * sigma / 2);
    return { m1: m1, hOverT: Math.atanh(Math.min(m1, 0.9999)) };
  }

  // Calibrated radical pairs.
  // Our own one-nucleus yield curve swings by about 0.15 between its best and worst angle, much more than realistic flavin
  // radicals. To stay honest, the angular part of our curve is rescaled to the swing published for each radical pair
  // (Hiscock et al. 2019, Table 1, 1 microsecond lifetime, about 50 microtesla). The shape of the real curves is different
  // and we do not have it. How many independent reactions inform a heading is then pinned by a single anchor: Hiscock's
  // lower-bound error of 26 degrees for the 14-spin flavin-tryptophan pair at N = 1000 photons per grouped receptor cell.
  // That gives one shared factor g, the effective number of independent cells, which every radical pair reuses.
  const SENSORS = [
    { id: 'trp14', name: 'Flavin + tryptophan (14 nuclear spins)', dPhi: 1.27e-3 },
    { id: 'trp27', name: 'Flavin + tryptophan (27 nuclear spins)', dPhi: 9.77e-5 },
    { id: 'asc', name: 'Flavin + ascorbate radical', dPhi: 6.66e-2 },
    { id: 'ideal', name: 'Idealised one-nucleus pair', dPhi: null }
  ];
  const ANCHOR = { sensor: 'trp14', B: 50, N: 1000, sigmaDeg: 26 };
  const swingCache = {};
  function ourSwing(B) {
    const key = Math.round(B);
    if (swingCache[key] === undefined) {
      let lo = 1, hi = 0;
      for (let t = 0; t <= 180; t += 1) {
        const y = yieldPhi(t, key);
        if (y < lo) lo = y;
        if (y > hi) hi = y;
      }
      swingCache[key] = hi - lo;
    }
    return swingCache[key];
  }
  function sensorById(id) {
    for (let i = 0; i < SENSORS.length; i++) if (SENSORS[i].id === id) return SENSORS[i];
    return SENSORS[0];
  }
  // How much a sensor's swing is scaled compared with our one-nucleus curve.
  function sensorKappa(id, B) {
    const sn = sensorById(id);
    return sn.dPhi === null ? 1 : sn.dPhi / ourSwing(B);
  }
  let gCache = null;
  function retinaFactor() {
    if (gCache === null) {
      const eff = sensorKappa(ANCHOR.sensor, ANCHOR.B), th = bestAngleDeg(ANCHOR.B);
      const phi = disturbedYield(th, ANCHOR.B, 1 - eff), dphi = disturbedDPhi(th, ANCHOR.B, 1 - eff);
      const big = 1e12, sigmaBig = headingError(phi, dphi, big);  // far below the cap
      const sigmaAt1000 = sigmaBig * Math.sqrt(big / ANCHOR.N);  // sigma scales as 1/sqrt(N)
      const target = ANCHOR.sigmaDeg * Math.PI / 180;
      gCache = (sigmaAt1000 / target) * (sigmaAt1000 / target);
    }
    return gCache;
  }
  // Heading error (radians) for a radical pair at field B (microtesla), with a disturbance d between 0 and 1
  // that scales the swing by (1 - d), and N photons per grouped cell. Capped at SIGMA_MAX.
  function sensorSigma(id, B, d, N) {
    const eff = sensorKappa(id, B) * (1 - d);
    return compassSigma(B, 1 - eff, retinaFactor() * N);
  }
  // The same, for a receptor axis at thetaDeg from the field line instead of the best angle.
  function sensorSigmaAt(id, B, thetaDeg, d, N) {
    const dEff = 1 - sensorKappa(id, B) * (1 - d);
    return headingError(disturbedYield(thetaDeg, B, dEff), disturbedDPhi(thetaDeg, B, dEff), retinaFactor() * N);
  }
  // A songbird covers roughly 100 to 300 km in a night. We use 150 km, which is 1.35 degrees of latitude.
  const NIGHT_KM = 150, NIGHT_DEG = NIGHT_KM / 111.2;
  // The noise slider is relative. 100% is just enough radio-frequency noise to flatten this radical pair's angle
  // dependence until its heading error reaches the random-heading limit at N_REF = 1000 photons per cell (the Hiscock
  // anchor). The swing then falls geometrically with the slider: swing x (1 - dMax)^s.
  const N_REF = 1e3;
  const dMaxCache = {};
  function dMaxFor(id) {
    if (dMaxCache[id] === undefined) {
      const target = 0.98 * SIGMA_MAX;
      if (sensorSigma(id, ANCHOR.B, 0, N_REF) >= target) {
        dMaxCache[id] = 0.5;
        return 0.5;
      }
      // already jammed when calm
      let lo = 0, hi = 0.999999;
      for (let i = 0; i < 60; i++) {
        const mid = 0.5 * (lo + hi);
        if (sensorSigma(id, ANCHOR.B, mid, N_REF) < target) lo = mid;
        else hi = mid;
      }
      dMaxCache[id] = hi;
    }
    return dMaxCache[id];
  }
  function rfNoiseToDisturbance(s, id) {
    const sc = Math.max(0, Math.min(1, s));
    return 1 - Math.pow(1 - dMaxFor(id), sc);
  }

  const api = {
    SENSORS: SENSORS, ANCHOR: ANCHOR, sensorKappa: sensorKappa, retinaFactor: retinaFactor, sensorSigma: sensorSigma, sensorSigmaAt: sensorSigmaAt, NIGHT_KM: NIGHT_KM, NIGHT_DEG: NIGHT_DEG, dMaxFor: dMaxFor, N_REF: N_REF, rfNoiseToDisturbance: rfNoiseToDisturbance, ourSwing: ourSwing,
    createMotion: createMotion, bestAngleDeg: bestAngleDeg, stormToDisturbance: stormToDisturbance, compassSigma: compassSigma, cueFromSigma: cueFromSigma,
    mulberry32: mulberry32, flockLayout: flockLayout, buildGraph: buildGraph, createIsing: createIsing,
    loneM: loneM, meanFieldM: meanFieldM, meanFieldChi: meanFieldChi, walkStats: walkStats, dipAngleDeg: dipAngleDeg,
    B0_UT: B0_UT, SIGMA_MAX: SIGMA_MAX, fieldStrengthUT: fieldStrengthUT, yieldPhi: yieldPhi, yieldDPhi: yieldDPhi, yieldMean: yieldMean,
    disturbedYield: disturbedYield, disturbedDPhi: disturbedDPhi, headingError: headingError, fieldAxisAngleDeg: fieldAxisAngleDeg,
    lateralVariance: lateralVariance, progressPerNight: progressPerNight, equivalentSigma: equivalentSigma,
    erf: erf, diskHitProbability: diskHitProbability, normalSampler: normalSampler
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Phys = api;
})(typeof self !== 'undefined' ? self : globalThis);
