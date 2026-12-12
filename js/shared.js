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
  window.Shared = S;
})();
