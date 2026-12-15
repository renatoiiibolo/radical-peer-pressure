// shared.js
//
// Small helpers used by the scene and the lab: colors, canvas plots, start-up, and passing state between the parts.
(function () {
  'use strict';
  const $ = function (id) {
    return document.getElementById(id);
  };
  const rs = getComputedStyle(document.documentElement);
  const C = {};
  ['pole', 'equa', 'ink', 'dim', 'line', 'panel', 'ok'].forEach(function (k) {
    C[k] = rs.getPropertyValue('--' + k).trim();
  });
  const MONO = "11px 'IBM Plex Mono', ui-monospace, Menlo, monospace";

  function setupCanvas(cv) {
    const r = cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(10, Math.round(r.width)), h = Math.max(10, Math.round(r.height));
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) {
      cv.width = Math.round(w * d);
      cv.height = Math.round(h * d);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(d, 0, 0, d, 0, 0);
    return { ctx: ctx, w: w, h: h };
  }

  // Draws the frame of a plot (grid, ticks, labels) and returns functions that map data to pixels.
  // Ticks are numbers or {v, t} objects, where t is the label. Options: x0 x1 y0 y1, xt yt, xl,
  // ylog (log10 scale on y) and ml (left margin). Call p.done() after drawing the data.
  function makePlot(cv, o) {
    const s = setupCanvas(cv), ctx = s.ctx, w = s.w, h = s.h;
    const m = { l: o.ml || 40, r: 10, t: 10, b: 32 }, pw = w - m.l - m.r, ph = h - m.t - m.b;
    const ly0 = o.ylog ? Math.log10(o.y0) : o.y0, ly1 = o.ylog ? Math.log10(o.y1) : o.y1;
    const X = function (x) {
      return m.l + (x - o.x0) / (o.x1 - o.x0) * pw;
    };
    const Y = function (y) {
      const v = o.ylog ? Math.log10(Math.max(y, o.y0 * 1e-3)) : y;
      return m.t + ph - (v - ly0) / (ly1 - ly0) * ph;
    };
    const val = function (t) {
      return typeof t === 'object' ? t.v : t;
    }, lab = function (t) {
      return typeof t === 'object' ? t.t : String(t);
    };
    ctx.clearRect(0, 0, w, h);
    ctx.font = MONO;
    ctx.fillStyle = C.dim;
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    (o.xt || []).forEach(function (t) {
      const v = val(t);
      ctx.beginPath();
      ctx.moveTo(X(v) + 0.5, m.t);
      ctx.lineTo(X(v) + 0.5, m.t + ph);
      ctx.stroke();
      ctx.fillText(lab(t), X(v), m.t + ph + 5);
    });
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    (o.yt || []).forEach(function (t) {
      const v = val(t);
      ctx.beginPath();
      ctx.moveTo(m.l, Y(v) + 0.5);
      ctx.lineTo(m.l + pw, Y(v) + 0.5);
      ctx.stroke();
      ctx.fillText(lab(t), m.l - 6, Y(v));
    });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(o.xl || '', m.l + pw / 2, h - 1);
    ctx.save();
    ctx.beginPath();
    ctx.rect(m.l, m.t, pw, ph);
    ctx.clip();
    return { ctx: ctx, X: X, Y: Y, m: m, pw: pw, ph: ph, w: w, h: h, done: function () {
      ctx.restore();
    }
    };
  }

  function bindRange(id, outId, fmt, onInput) {
    const el = $(id), out = $(outId);
    el.addEventListener('input', function () {
      const v = parseFloat(el.value);
      out.textContent = fmt(v);
      onInput(v);
    });
  }

  // Act 1 passes its compass error on to Act 2, and Act 3 can use it to set its cue.
  const S = { $: $, C: C, MONO: MONO, setupCanvas: setupCanvas, makePlot: makePlot, bindRange: bindRange, parts: {}, a1SigmaDeg: 2 };

  S.sigmaSubs = [];
  S.onSigmaDeg = function (fn) {
    S.sigmaSubs.push(fn);
  };
  S.sigmaDegNow = 26;
  S.setSigmaDeg = function (v) {
    S.sigmaDegNow = v;
    S.sigmaSubs.forEach(function (fn) {
      fn(v);
    });
  };

  // Each part registers a function that returns its state (so a live reload can keep it) and a function that starts it.
  // The scene starts right away. The lab starts the first time it is opened.
  S.view = 'scene';
  S.saved = {};
  S.started = {};
  S.register = function (name, getState, start) {
    S.parts[name] = { getState: getState, start: start };
  };
  S.start = function (name) {
    if (S.started[name] || !S.parts[name]) return;
    S.started[name] = true;
    S.parts[name].start(S.saved[name] || {});
  };
  S.startLab = function () {
    ['act1', 'act2', 'act3'].forEach(S.start);
  };
  S.init = function () {
    const hot = window.claude && window.claude.hot;
    function go(data) {
      S.saved = data || {};
      S.start('scene');
      if (S.showView) S.showView(S.wantView(), true);
    }
    if (hot && hot.snapshot) hot.snapshot(function () {
      const o = {};
      Object.keys(S.started).forEach(function (n) {
        o[n] = S.parts[n].getState();
      });
      return o;
    });
    if (hot && hot.ready) hot.ready(go);
    else go(hot && hot.data ? hot.data : {});
  };

  // Cartoon birds, shared by the scene and the lab. A bird is drawn in side view: an egg-shaped body, a head with a cream beak and
  // a dark eye, a tail wedge, and a leaf-shaped wing that beats. (hx, hy) is the unit heading; "up" is the screen-up direction
  // perpendicular to it, so a bird is never upside down. addBird adds one bird to a path set P (from birdSet), and paintBirds
  // paints the whole set in one color: far wing, body with a dark outline, beak, eye, near wing, then a faint motion trail.
  // beat is the wingbeat phase in radians, and glide = 1 holds the wing out.
  S.birdSet = function () {
    return { far: new Path2D(), body: new Path2D(), beak: new Path2D(), eye: new Path2D(), near: new Path2D(), streak: new Path2D() };
  };
  S.addBird = function (P, x, y, hx, hy, L, beat, glide, big) {
    let ux = -hy, uy = hx;
    if (uy > 0) { ux = -ux; uy = -uy; }
    const f = glide ? 0.25 : Math.sin(beat), bob = 0.12 * L * f, rot = Math.atan2(hy, hx), TAU = 6.2832;
    x -= ux * bob;
    y -= uy * bob;
    const B = P.body;
    B.moveTo(x + hx * 0.6 * L, y + hy * 0.6 * L);
    B.ellipse(x, y, 0.6 * L, 0.36 * L, rot, 0, TAU);                                       // body
    const cx = x + hx * 0.62 * L + ux * 0.14 * L, cy = y + hy * 0.62 * L + uy * 0.14 * L, hr = 0.3 * L;
    B.moveTo(cx + hr, cy);
    B.arc(cx, cy, hr, 0, TAU);                                                              // head
    B.moveTo(x - hx * 0.45 * L + ux * 0.2 * L, y - hy * 0.45 * L + uy * 0.2 * L);           // tail, which flicks with the beat
    B.lineTo(x - hx * 1.15 * L + ux * (0.22 + 0.12 * f) * L, y - hy * 1.15 * L + uy * (0.22 + 0.12 * f) * L);
    B.lineTo(x - hx * 0.45 * L - ux * 0.1 * L, y - hy * 0.45 * L - uy * 0.1 * L);
    B.closePath();
    const K = P.beak;
    K.moveTo(cx + hx * 0.22 * L + ux * 0.1 * L, cy + hy * 0.22 * L + uy * 0.1 * L);
    K.lineTo(cx + hx * 0.7 * L - ux * 0.02 * L, cy + hy * 0.7 * L - uy * 0.02 * L);
    K.lineTo(cx + hx * 0.22 * L - ux * 0.12 * L, cy + hy * 0.22 * L - uy * 0.12 * L);
    K.closePath();
    if (big) {
      const er = Math.max(0.6, 0.075 * L), ex0 = cx + hx * 0.1 * L + ux * 0.08 * L, ey0 = cy + hy * 0.1 * L + uy * 0.08 * L;
      P.eye.moveTo(ex0 + er, ey0);
      P.eye.arc(ex0, ey0, er, 0, TAU);
    }
    const sx = x + hx * 0.05 * L, sy = y + hy * 0.05 * L;
    for (let w = 0; w < 2; w++) {                                                           // near wing, and a far wing a little behind in phase
      const ff = w ? (glide ? 0.2 : Math.sin(beat - 0.6)) : f;
      const gam = 0.3 + 1.1 * ff, wl = (w ? 0.95 : 1.15) * L, dv = -Math.cos(gam), uv = Math.sin(gam);
      const ex = sx + (hx * dv + ux * uv) * wl, ey = sy + (hy * dv + uy * uv) * wl;
      const mx = (sx + ex) / 2, my = (sy + ey) / 2, nxp = -(ey - sy), nyp = ex - sx, nl = Math.hypot(nxp, nyp) || 1, wd = 0.42 * wl / nl, sg = uv >= 0 ? 1 : -1;
      const path = w ? P.far : P.near;
      path.moveTo(sx, sy);
      path.quadraticCurveTo(mx + nxp * wd * sg * 0.8, my + nyp * wd * sg * 0.8, ex, ey);
      path.quadraticCurveTo(mx - nxp * wd * sg * 0.3, my - nyp * wd * sg * 0.3, sx, sy);
      path.closePath();
    }
    P.streak.moveTo(x - hx * 1.2 * L, y - hy * 1.2 * L);
    P.streak.lineTo(x - hx * 3.4 * L, y - hy * 3.4 * L);
  };
  S.paintBirds = function (g, P, color, L, big) {
    const ink = 'rgba(7,11,25,0.8)';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = Math.max(0.7, 0.09 * L);
    g.strokeStyle = ink;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = color;
    g.globalAlpha = 0.7;
    g.fill(P.far);
    g.globalAlpha = 1;
    g.stroke(P.far);
    g.fill(P.body);
    g.stroke(P.body);
    g.fillStyle = '#fff1c9';
    g.fill(P.beak);
    if (big) { g.fillStyle = '#070b19'; g.fill(P.eye); }
    g.fillStyle = color;
    g.fill(P.near);
    g.fillStyle = 'rgba(255,255,255,0.28)';
    g.fill(P.near);
    g.stroke(P.near);
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.16;
    g.lineWidth = 1.2;
    g.strokeStyle = color;
    g.stroke(P.streak);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  };
  window.Shared = S;
})();
