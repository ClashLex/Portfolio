/* =====================================================================
   Zero-Lag WebGL2 InkBleed Frontier + View Transitions API
   No html2canvas DOM cloning lag; starts instantaneously at button (x,y)
   ===================================================================== */
(function (global) {
  'use strict';
  const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
  const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uDpr;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uTime;
uniform float uRef;
uniform vec2 uSeed;
uniform mat2 uSeedRot;
uniform vec3 uRimColor;
uniform vec3 uInkColor;
uniform sampler2D uNoise;
out vec4 outColor;

const float INV_CELLS = 1.0 / 32.0;
const mat2 OCT = mat2(0.8, 0.6, -0.6, 0.8) * 2.03;

float gnoise(vec2 p) { return textureLod(uNoise, p * INV_CELLS, 0.0).r * 2.0 - 1.0; }
float gnoise2(vec2 p) { return textureLod(uNoise, p * INV_CELLS, 0.0).g * 2.0 - 1.0; }
float fbm3(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * gnoise(p); p = OCT * p + 17.13; a *= 0.5; }
  return s / 0.875;
}

void main() {
  vec2 css = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  vec2 rel = css - uCenter;
  float d = length(rel);
  float R = uRadius;

  // Only shade a tight organic band around the expanding radius R
  float band = max(48.0, R * 0.28);
  if (abs(d - R) > band) { outColor = vec4(0.0); return; }

  vec2 p = rel / uRef;
  vec2 dir = uSeedRot * (rel / max(d, 1e-3));
  vec2 q = p * 2.4 + uSeed;
  vec2 w = vec2(fbm3(q + vec2(0.0, 0.31 * uTime)), fbm3(q + vec2(5.2, 1.3) - vec2(0.27 * uTime, 0.0)));
  float blob = fbm3(q + 2.1 * w);
  float lobes = gnoise(dir * 0.9 + uSeed.yx * 0.37);
  float f = d - R * clamp(1.0 + 0.18 * lobes + 0.18 * blob, 0.68, 1.32);

  // Tendrils
  float gate = smoothstep(-0.35, 0.4, gnoise(dir * 1.6 + uSeed * 0.61 + 3.7));
  float n = fbm3(dir * 2.2 + (d / uRef) * vec2(2.6, -1.9) + 1.1 * w + uSeed * 1.7);
  float ridgePx = abs(n) * max(d, 20.0) / 4.0;
  float L = 0.22 * R * gate * (0.5 + 0.5 * gnoise(dir * 3.1 + uSeed * 0.43));
  float along = clamp(f / max(L, 1.0), 0.0, 1.0);
  float width = clamp(R * 0.022, 1.5, 8.0) * (1.0 - along * along) * gate;
  float ft = max(f - L, ridgePx - width);
  float hh = clamp(0.5 + 0.5 * (ft - f) / 6.0, 0.0, 1.0);
  f = mix(ft, f, hh) - 6.0 * hh * (1.0 - hh);
  f += gnoise2(css * 0.34 + uSeed * 13.0) * 1.6;

  // Pigment rim + speckles right along the frontier
  float rim = exp(-pow(f / 4.2, 2.0));
  float speck = 0.0;
  if (f > 0.0 && f < 16.0) {
    float sn = gnoise2(css * 0.55 + uSeed * 7.0) * 0.5 + 0.5;
    speck = smoothstep(0.83, 0.93, sn) * (1.0 - f / 16.0) * 0.75;
  }
  float alpha = clamp(rim * 0.85 + speck, 0.0, 1.0);
  vec3 col = mix(uInkColor, uRimColor, rim);
  outColor = vec4(col, alpha);
}`;

  const NOISE_SIZE = 256, NOISE_CELLS = 32;
  function createNoiseTexture(gl) {
    let a = 0x1b1eed;
    const rand = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const mk = () => {
      const gx = new Float32Array(NOISE_CELLS * NOISE_CELLS), gy = new Float32Array(NOISE_CELLS * NOISE_CELLS);
      for (let i = 0; i < gx.length; i++) { const ang = rand() * Math.PI * 2; gx[i] = Math.cos(ang); gy[i] = Math.sin(ang); }
      const step = NOISE_SIZE / NOISE_CELLS, out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
      const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
      const at = (cx, cy) => ((cy + NOISE_CELLS) % NOISE_CELLS) * NOISE_CELLS + ((cx + NOISE_CELLS) % NOISE_CELLS);
      for (let y = 0; y < NOISE_SIZE; y++) {
        const py = (y + 0.5) / step, cy = Math.floor(py), fy = py - cy, v = fade(fy);
        for (let x = 0; x < NOISE_SIZE; x++) {
          const px = (x + 0.5) / step, cx = Math.floor(px), fx = px - cx, u = fade(fx);
          const i00 = at(cx, cy), i10 = at(cx + 1, cy), i01 = at(cx, cy + 1), i11 = at(cx + 1, cy + 1);
          const n00 = gx[i00] * fx + gy[i00] * fy, n10 = gx[i10] * (fx - 1) + gy[i10] * fy;
          const n01 = gx[i01] * fx + gy[i01] * (fy - 1), n11 = gx[i11] * (fx - 1) + gy[i11] * (fy - 1);
          out[y * NOISE_SIZE + x] = Math.max(-1, Math.min(1, (n00 + (n10 - n00) * u + ((n01 + (n11 - n01) * u) - (n00 + (n10 - n00) * u)) * v) * 1.45));
        }
      }
      return out;
    };
    const r = mk(), g = mk(), data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
    for (let i = 0; i < NOISE_SIZE * NOISE_SIZE; i++) {
      data[i * 4] = Math.round((r[i] * 0.5 + 0.5) * 255);
      data[i * 4 + 1] = Math.round((g[i] * 0.5 + 0.5) * 255);
      data[i * 4 + 2] = 128; data[i * 4 + 3] = 255;
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, NOISE_SIZE, NOISE_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return tex;
  }

  class InkBleed {
    constructor() {
      this.canvas = document.createElement('canvas');
      Object.assign(this.canvas.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', display: 'block', opacity: '0', pointerEvents: 'none', zIndex: '2147483000' });
      document.body.appendChild(this.canvas);
      this.gl = this.canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
      this.raf = 0; this.active = null;
      if (this.gl) this.initGL();
    }
    initGL() {
      const gl = this.gl;
      const comp = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null; };
      const vs = comp(gl.VERTEX_SHADER, VERT), fs = comp(gl.FRAGMENT_SHADER, FRAG);
      if (!vs || !fs) { this.gl = null; return; }
      this.prog = gl.createProgram();
      gl.attachShader(this.prog, vs); gl.attachShader(this.prog, fs); gl.linkProgram(this.prog);
      this.vao = gl.createVertexArray();
      this.noiseTex = createNoiseTexture(gl);
      this.u = {};
      ['uRes', 'uDpr', 'uCenter', 'uRadius', 'uTime', 'uRef', 'uSeed', 'uSeedRot', 'uRimColor', 'uInkColor', 'uNoise']
        .forEach(n => { this.u[n] = gl.getUniformLocation(this.prog, n); });
    }
    trigger(update, origin, goingDark) {
      const cx = origin.x, cy = origin.y;
      document.documentElement.style.setProperty('--ink-x', `${cx}px`);
      document.documentElement.style.setProperty('--ink-y', `${cy}px`);

      // Native View Transitions API for zero-lag GPU DOM cross-clip
      if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const transition = document.startViewTransition(update);
        // A newer transition can skip the animation; the theme update still runs.
        transition.ready.catch(() => {});
      } else {
        update();
      }

      if (!this.gl || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      cancelAnimationFrame(this.raf);
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      this.canvas.width = Math.max(1, Math.round(innerWidth * dpr));
      this.canvas.height = Math.max(1, Math.round(innerHeight * dpr));

      const maxDist = Math.max(Math.hypot(cx, cy), Math.hypot(innerWidth - cx, cy), Math.hypot(cx, innerHeight - cy), Math.hypot(innerWidth - cx, innerHeight - cy)) * 1.1;
      this.active = {
        cx, cy, dpr, maxDist,
        dur: 1.35,
        start: performance.now(),
        seed: { x: Math.random() * 64 - 32, y: Math.random() * 64 - 32, angle: Math.random() * Math.PI * 2 },
        rim: goingDark ? [1.0, 0.42, 0.173] : [0.29, 0.435, 0.89],
        ink: goingDark ? [0.11, 0.08, 0.07] : [0.914, 0.894, 0.839]
      };
      this.tick(this.active.start);
      this.canvas.style.opacity = '1';
    }
    tick(now) {
      if (!this.active) return;
      const a = this.active;
      const elapsed = (now - a.start) / 1000;
      const p = Math.min(1, elapsed / a.dur);
      // Matches CSS cubic-bezier(.22,.61,.36,1) roughly for tight visual sync
      const ease = 1 - Math.pow(1 - p, 2.6);

      const gl = this.gl, u = this.u;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.prog);
      gl.bindVertexArray(this.vao);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.noiseTex);
      gl.uniform1i(u.uNoise, 0);
      gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
      gl.uniform1f(u.uDpr, a.dpr);
      gl.uniform2f(u.uCenter, a.cx, a.cy);
      gl.uniform1f(u.uRadius, ease * a.maxDist);
      gl.uniform1f(u.uTime, elapsed);
      gl.uniform1f(u.uRef, Math.max(innerWidth, innerHeight));
      gl.uniform2f(u.uSeed, a.seed.x, a.seed.y);
      const c = Math.cos(a.seed.angle), s = Math.sin(a.seed.angle);
      gl.uniformMatrix2fv(u.uSeedRot, false, [c, s, -s, c]);
      gl.uniform3fv(u.uRimColor, a.rim);
      gl.uniform3fv(u.uInkColor, a.ink);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (p >= 1) {
        this.active = null;
        this.canvas.style.opacity = '0';
        return;
      }
      this.raf = requestAnimationFrame(t => this.tick(t));
    }
  }
  global.InkBleed = InkBleed;
})(window);

/* =====================================================================
   Shared site interactions and portfolio views
   ===================================================================== */
(() => {
  const C = '#f7f1e3', B = '#4a6fe3', BR = '#5b3a2c', HL = '#ebe3d0', O = '#ff6b2c', INK = '#1c1512';
  const F = `fill="${C}" stroke="none"`;
  const $ = id => document.getElementById(id);
  const isPortfolio = Boolean($('view-home'));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /* Tab icons are often rasterized to a single frame, so supply each pose explicitly. */
  const stampIcon = document.querySelector('link[data-stamp-icon]');
  if (stampIcon) {
    const restingIcon = stampIcon.href;
    fetch(restingIcon).then(response => response.ok ? response.text() : null).then(svg => {
      if (!svg?.startsWith('<svg ')) return;
      const frameUrls = ['lift', 'drop', 'impact', 'bounce', 'ink'].map(frame => {
        const still = svg.replace('<svg ', `<svg data-frame="${frame}" `);
        return `data:image/svg+xml,${encodeURIComponent(still)}`;
      });
      const interval = 5_000;
      const frameDuration = 180;
      let timer;

      function showFrame(index = 0) {
        if (index === frameUrls.length) {
          stampIcon.href = restingIcon;
          timer = setTimeout(showFrame, interval - frameDuration * frameUrls.length);
          return;
        }
        stampIcon.href = frameUrls[index];
        timer = setTimeout(() => showFrame(index + 1), frameDuration);
      }

      const reset = () => {
        clearTimeout(timer);
        stampIcon.href = restingIcon;
        if (!document.hidden && !reduceMotion.matches) timer = setTimeout(showFrame, interval);
      };
      document.addEventListener('visibilitychange', reset);
      reduceMotion.addEventListener('change', reset);
      reset();
    }).catch(() => { /* The linked icons still work if frame loading fails. */ });
  }

  let t = 0;
  const live = [], visible = new Set();
  const renderStamp = L => {
    const i = t + L.o;
    L.mv.innerHTML = L.sc.m ? L.sc.m(i) : '';
    L.bl.innerHTML = lay(L.sc.b ? L.sc.b(i) : '');
  };
  // Only animate stamps that are actually on screen (hidden views and offscreen cards cost nothing)
  const io = isPortfolio && 'IntersectionObserver' in window ? new IntersectionObserver(entries => entries.forEach(e => {
    const L = e.target._L; if (!L) return;
    if (e.isIntersecting) { visible.add(L); renderStamp(L); } else visible.delete(L);
  }), { rootMargin: '120px' }) : null;
  let inkBleed = null;

  const P = (w, h, s, r) => {
    const nx = Math.round(w / s), ny = Math.round(h / s), sx = w / nx, sy = h / ny, x1 = 10 + w, y1 = 10 + h;
    let d = 'M10,10', i, j;
    for (i = 0; i < nx; i++) { const x = 10 + sx * (i + .5); d += `L${x - r},10A${r},${r} 0 0 0 ${x + r},10`; }
    d += `L${x1},10`;
    for (j = 0; j < ny; j++) { const y = 10 + sy * (j + .5); d += `L${x1},${y - r}A${r},${r} 0 0 0 ${x1},${y + r}`; }
    d += `L${x1},${y1}`;
    for (i = nx - 1; i >= 0; i--) { const x = 10 + sx * (i + .5); d += `L${x + r},${y1}A${r},${r} 0 0 0 ${x - r},${y1}`; }
    d += `L10,${y1}`;
    for (j = ny - 1; j >= 0; j--) { const y = 10 + sy * (j + .5); d += `L10,${y + r}A${r},${r} 0 0 0 10,${y - r}`; }
    return d + 'Z';
  };
  const lay = s => `<g transform="translate(-4.5 4)" color="${BR}">${s}</g><g transform="translate(4.5 -3.5)" color="${HL}">${s}</g><g color="${B}">${s}</g>`;

  function stamp(host, sc, label, w = 300, aria) {
    const h = w * .75, k = w / 400, a = 'stroke-linecap="round" stroke-linejoin="round"';
    /* Animated .mv/.bl layers stay OUTSIDE the rough filter so frame updates don't
       re-run feTurbulence/feDisplacementMap; static art keeps the filter and the
       animated layers keep the same transform and paint order. */
    host.innerHTML = `<svg viewBox="0 0 ${w + 20} ${h + 20}" role="img" aria-label="${aria || label}"><g filter="url(#rough)"><path d="${P(w, h, 20, 7)}" fill="${O}" filter="url(#gr)"/></g><g filter="url(#rough)" transform="translate(10 10) scale(${k})"><g fill="none" stroke="${C}" stroke-width="5" ${a}>${sc.s || ''}</g></g><g transform="translate(10 10) scale(${k})"><g class="mv" fill="none" stroke="${C}" stroke-width="3" ${a}></g><g class="bl" fill="none" stroke="currentColor" stroke-width="9" ${a}></g></g><g filter="url(#rough2)"><text x="${10 + 40 * k}" y="${10 + 254 * k}" fill="${INK}" font-family="'Barlow Semi Condensed','Arial Narrow',sans-serif" font-weight="700" font-size="${17 * k}" letter-spacing="${3.6 * k}">${label}</text></g></svg>`;
    const L = { sc, mv: host.querySelector('.mv'), bl: host.querySelector('.bl'), o: live.length * 3 };
    live.push(L); host._L = L; renderStamp(L);
    if (io) io.observe(host); else visible.add(L);
  }

  const SL = '#3d2c24';
  function mini(t, fs = 13, ls = 1.6) {
    const w = Math.round(t.length * (fs * .62 + ls) + 26), h = 36;
    return `<svg width="${w + 20}" height="${h + 20}" viewBox="0 0 ${w + 20} ${h + 20}" role="img" aria-label="${t}"><g filter="url(#rough)"><path class="pill-plate" d="${P(w, h, 11, 3.5)}" fill="${SL}" filter="url(#gr)"/></g><g filter="url(#rough2)"><text x="${w / 2 + 10}" y="${h / 2 + 14}" text-anchor="middle" fill="${C}" font-family="'Barlow Semi Condensed','Arial Narrow',sans-serif" font-weight="600" font-size="${fs}" letter-spacing="${ls}">${t}</text></g></svg>`;
  }

  function tipStamp(txt) {
    const label = txt.toUpperCase(), fs = 12, ls = 1.6;
    const w = Math.round(label.length * (fs * .56 + ls) + 24), h = 26, d = P(w, h, 9, 3);
    return `<svg width="${w + 20}" height="${h + 20}" viewBox="0 0 ${w + 20} ${h + 20}" aria-hidden="true"><g filter="url(#rough2)"><path d="${d}" fill="${BR}" transform="translate(-2.5 2)"/><path d="${d}" fill="${B}" transform="translate(2.5 -2)"/><path d="${d}" fill="${SL}" filter="url(#gr)"/></g><g filter="url(#rough2)"><text x="${w / 2 + 10}" y="${h / 2 + 14.2}" text-anchor="middle" fill="${C}" font-family="'Barlow Semi Condensed','Arial Narrow',sans-serif" font-weight="700" font-size="${fs}" letter-spacing="${ls}">${label}</text></g></svg>`;
  }
  document.querySelectorAll('.dock-tip').forEach(el => { el.innerHTML = tipStamp(el.textContent.trim()); });

  /* Dock tooltips: shown on hover, keyboard focus, or touch tap. */
  const tipTargets = '.dock-btn, .icon-pill, .contact-stamp-btn';
  let tipBtn = null, tipTimer = 0, tipLock = null, lastPtr = 'mouse', quietUntil = 0;
  const hideTip = () => { clearTimeout(tipTimer); if (tipBtn) { tipBtn.classList.remove('tip-on'); tipBtn = null; } };
  const showTip = btn => { if (tipLock === btn) return; hideTip(); tipBtn = btn; btn.classList.add('tip-on'); };
  const dismissPops = () => { hideTip(); document.querySelectorAll('.stamp-toast').forEach(n => n.remove()); };
  document.querySelectorAll(tipTargets).forEach(btn => {
    btn.addEventListener('pointerenter', e => {
      if (e.pointerType === 'touch') return;
      clearTimeout(tipTimer);
      tipTimer = setTimeout(() => showTip(btn), 40);
    });
    btn.addEventListener('pointerleave', e => { if (e.pointerType === 'touch') return; if (tipLock === btn) tipLock = null; hideTip(); });
    btn.addEventListener('pointerdown', e => { lastPtr = e.pointerType; hideTip(); if (e.pointerType !== 'touch') tipLock = btn; });
    btn.addEventListener('click', () => {
      tipLock = null;
      quietUntil = performance.now() + 1500;
      setTimeout(() => {
        showTip(btn);
        if (lastPtr === 'touch' || !btn.matches(':hover')) tipTimer = setTimeout(hideTip, 1400);
      }, 30);
    });
    btn.addEventListener('pointercancel', hideTip);
    btn.addEventListener('focus', () => { if (btn.matches(':focus-visible')) showTip(btn); });
    btn.addEventListener('blur', hideTip);
  });
  addEventListener('scroll', () => { if (performance.now() < quietUntil) return; dismissPops(); }, { passive: true, capture: true });
  addEventListener('wheel', dismissPops, { passive: true });
  addEventListener('touchmove', dismissPops, { passive: true });
  addEventListener('blur', dismissPops);
  document.addEventListener('visibilitychange', dismissPops);
  document.addEventListener('pointerdown', e => { if (!e.target.closest(tipTargets)) dismissPops(); }, true);
  document.addEventListener('keydown', e => { if (e.key !== 'Shift' && e.key !== 'Tab') dismissPops(); });

  /* Theme: saved choice > system preference; InkBleed is built on the first motion-allowed toggle. */
  const root = document.documentElement;
  const toggleBtn = $('theme-toggle');
  const schemeMq = matchMedia('(prefers-color-scheme: dark)');
  let storedTheme = null;
  try { storedTheme = localStorage.getItem('theme'); } catch (_) {}
  const applyTheme = dark => {
    root.classList.toggle('dark', dark);
    const tc = document.querySelector('meta[name=theme-color]'); if (tc) tc.content = dark ? '#1c1512' : '#e9e4d6';
    toggleBtn.setAttribute('aria-pressed', String(dark));
    const drop = $('dock-drop');
    if (drop) drop.setAttribute('fill', dark ? '#f7f1e3' : '#4a6fe3');
  };
  applyTheme(storedTheme ? storedTheme === 'dark' : schemeMq.matches);
  toggleBtn.hidden = false;
  const dockSeparator = toggleBtn.previousElementSibling;
  if (dockSeparator?.classList.contains('dock-sep')) dockSeparator.hidden = false;
  if (schemeMq.addEventListener) schemeMq.addEventListener('change', e => { if (!storedTheme) applyTheme(e.matches); });
  toggleBtn.addEventListener('click', e => {
    // The requested theme may be ahead of the DOM during a view transition.
    const goingDark = storedTheme ? storedTheme !== 'dark' : !root.classList.contains('dark');
    storedTheme = goingDark ? 'dark' : 'light';
    try { localStorage.setItem('theme', storedTheme); } catch (_) {}
    const update = () => applyTheme(storedTheme === 'dark');
    if (reduceMotion.matches) { update(); return; }

    const rect = toggleBtn.getBoundingClientRect();
    const origin = {
      x: (e.clientX && e.clientX > 0) ? e.clientX : rect.left + rect.width / 2,
      y: (e.clientY && e.clientY > 0) ? e.clientY : rect.top + rect.height / 2
    };
    if (!inkBleed) inkBleed = new window.InkBleed();
    inkBleed.trigger(update, origin, goingDark);
  });

  const ansilStampEl = $('hero-ansil-stamp');
  if (ansilStampEl) {
    ansilStampEl.classList.add('ansil-stamp-target');
    ansilStampEl.setAttribute('role', 'button');
    ansilStampEl.setAttribute('aria-label', 'Ansil — stamp');
    ansilStampEl.setAttribute('aria-pressed', 'false');
    ansilStampEl.tabIndex = 0;
    const hw = 136, hh = 56, hd = P(hw, hh, 11, 3.5);
    const svgWrap = ansilStampEl.querySelector('.ansil-svg');
    if (svgWrap) {
      svgWrap.innerHTML = `<svg viewBox="0 0 ${hw + 20} ${hh + 20}" aria-hidden="true"><defs><path id="ansil-warp-path" d="M 20,52 Q 78,41 136,52"/></defs><g filter="url(#rough)"><path d="${hd}" fill="${BR}" transform="translate(-2.5 2)"/><path d="${hd}" fill="${B}" transform="translate(2.5 -2)"/><path d="${hd}" fill="${O}" filter="url(#gr)"/></g><g filter="url(#rough2)" fill="none" stroke="${C}" stroke-opacity=".42" stroke-width="1.6"><rect x="17" y="17" width="${hw - 14}" height="${hh - 14}" rx="1.5" stroke-dasharray="3 3"/></g><g filter="url(#rough2)" font-family="'Barlow Semi Condensed','Arial Narrow',sans-serif" font-weight="700" font-size="29" letter-spacing="3.2"><text fill="${B}" fill-opacity=".65" transform="translate(1.8 -1.5)"><textPath href="#ansil-warp-path" startOffset="50%" text-anchor="middle">ANSIL</textPath></text><text fill="${C}"><textPath href="#ansil-warp-path" startOffset="50%" text-anchor="middle">ANSIL</textPath></text></g></svg>`;
    }
    const toggleAnsilStamp = () => {
      const on = ansilStampEl.classList.toggle('stamped');
      ansilStampEl.setAttribute('aria-pressed', String(on));
    };
    ansilStampEl.addEventListener('click', toggleAnsilStamp);
    ansilStampEl.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleAnsilStamp(); }
    });
  }

  /* Secret word: type it, or tap the ANSIL name five times quickly. */
  const SECRET = 'bankai';
  let typed = '', taps = [];
  const release = () => {
    if (document.querySelector('.bankai')) return;
    const el = document.createElement('div');
    el.className = 'bankai'; el.setAttribute('role', 'status');
    el.innerHTML = '<b>BANKAI</b>';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1900);
  };
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    typed = (typed + e.key.toLowerCase()).slice(-SECRET.length);
    if (typed === SECRET) { typed = ''; release(); }
  });
  ansilStampEl?.addEventListener('click', () => {
    const now = performance.now();
    taps = taps.filter(x => now - x < 2000).concat(now);
    if (taps.length >= 5) { taps = []; release(); }
  });

  console.log('%c ANSIL %c Reading the source? Say hi: github.com/ClashLex. Try typing "' + SECRET + '" on the page.', 'background:#ff6b2c;color:#1c1512;font-weight:700;padding:3px 6px', 'padding:3px 6px');

  // The 404 uses the shared controls but does not initialize portfolio views or the activity feed.
  if (!isPortfolio) return;

  function postmarkAvatar(txt) {
    return `<svg viewBox="0 0 100 100" aria-hidden="true"><g filter="url(#rough)" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="3.5"><circle cx="50" cy="50" r="42"/><circle cx="50" cy="50" r="35" stroke-width="1.6"/></g><g filter="url(#rough2)" fill="currentColor" font-family="'Barlow Semi Condensed','Arial Narrow',sans-serif" font-weight="700" font-size="22" letter-spacing="1" text-anchor="middle"><text x="50" y="57">${txt}</text></g></svg>`;
  }

  const gear = (cx, cy, R, n, rot) => {
    const p = [], q = 6.2832 / n;
    for (let k = 0; k < n; k++) {
      const a = rot + k * q;
      [[-.32, R - 12], [-.2, R], [.2, R], [.32, R - 12]].forEach(([o, r]) => p.push(`${(cx + r * Math.cos(a + o * q * 1.2)).toFixed(1)},${(cy + r * Math.sin(a + o * q * 1.2)).toFixed(1)}`));
    }
    return `<path d="M${p.join('L')}Z"/>`;
  };

  const S = {
    humangit: (() => {
      /* Pose skeleton (webcam tracking) -> dotted link -> commit graph with a branch.
         The waving arm is the "movement"; the blue node is the commit it just produced. */
      const commits = [[290, 56], [290, 104], [332, 140], [290, 200]];
      const arm = [[172, 112, 192, 94], [170, 96, 190, 72], [172, 112, 192, 94], [170, 126, 196, 134]];
      const joints = [[130, 98], [130, 142], [102, 120], [90, 146], [114, 174], [148, 174], [108, 208], [156, 208]];
      return {
        s: `<circle cx="130" cy="64" r="17" stroke-width="5"/>`
          + `<path d="M130,84V142M112,98H148M130,142L114,174L108,208M130,142L148,174L156,208M112,98L102,120L90,146" stroke-width="5"/>`
          + joints.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5.5" ${F}/>`).join('')
          + `<path d="M152,64H276" stroke-width="3" stroke-dasharray="1 10"/>`
          + `<path d="M290,56V200M290,104C290,128 332,116 332,140V160C332,184 290,176 290,200" stroke-width="5"/>`
          + [[290, 56], [290, 104], [290, 152], [290, 200], [332, 140]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="10" ${F}/>`).join(''),
        m: i => { const [x, y] = commits[i % 4]; return `<circle cx="${x}" cy="${y}" r="18" stroke-width="3"/>`; },
        b: i => { const [ex, ey, hx, hy] = arm[i % 4], [x, y] = commits[i % 4]; return `<path d="M142,98L${ex},${ey}L${hx},${hy}" stroke-width="9"/><circle cx="${x}" cy="${y}" r="9" fill="currentColor" stroke-width="2.5"/>`; }
      };
    })(),
    aqua: {
      /* Water line + vertical probe gauge (pH / TDS style ticks); the drop falls, ripples spread, the reading wobbles */
      s: `<path d="M50,205q30,-14 60,0t60,0t60,0t60,0" stroke-width="4"/><path d="M335,60V200" stroke-width="3.5"/>`
        + [0, 1, 2, 3, 4, 5].map(k => `<path d="M${k % 5 === 0 ? 321 : 325},${60 + k * 28}H335" stroke-width="3"/>`).join(''),
      m: i => [0, 1].map(k => { const p = (i + k * 2) % 4; return `<ellipse cx="200" cy="206" rx="${26 + p * 22}" ry="${6 + p * 3}" stroke-width="3" stroke-opacity="${[1, .8, .5, .25][p]}"/>`; }).join('')
        + `<circle cx="335" cy="${[116, 88, 102, 74][i % 4]}" r="7" ${F}/>`,
      b: i => `<path transform="translate(0 ${[-16, -8, 0, -8][i % 4]})" fill="currentColor" stroke-width="3" d="M200,50C172,100 150,128 150,156A50,50 0 0 0 250,156C250,128 228,100 200,50Z"/>`
    },
    twin: (() => {
      /* Physical gear (cream) meshed with its digital twin (blue), RUL telemetry trace underneath with a live blue reading */
      const A = { x: 150, y: 128, R: 56, n: 10 }, Bn = { R: 44, n: 8 };
      const d = A.R + Bn.R - 10, phi = -.52;
      const B = { x: A.x + d * Math.cos(phi), y: A.y + d * Math.sin(phi) };
      const qB = 6.2832 / Bn.n, step = .1;
      const rotA = i => phi + i * step, rotB = i => phi + Math.PI - qB / 2 - i * step * A.n / Bn.n;
      const tr = [[170, 210], [214, 210], [224, 188], [236, 230], [246, 200], [254, 210], [360, 210]];
      const yAt = x => { for (let k = 1; k < tr.length; k++) if (x <= tr[k][0]) { const [x0, y0] = tr[k - 1], [x1, y1] = tr[k]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); } return 210; };
      return {
        s: `<path d="M${tr.map(p => p.join(',')).join('L')}" stroke-width="4"/>`,
        m: i => gear(A.x, A.y, A.R, A.n, rotA(i))
          + `<circle cx="${A.x}" cy="${A.y}" r="16" stroke-width="4"/>`
          + [0, 1, 2].map(k => { const a = rotA(i) + k * 2.0944 + .5; return `<path d="M${(A.x + 16 * Math.cos(a)).toFixed(1)},${(A.y + 16 * Math.sin(a)).toFixed(1)}L${(A.x + 40 * Math.cos(a)).toFixed(1)},${(A.y + 40 * Math.sin(a)).toFixed(1)}" stroke-width="3"/>`; }).join(''),
        b: i => { const x = 170 + (i % 10) * 20; return gear(B.x, B.y, Bn.R, Bn.n, rotB(i))
          + `<circle cx="${B.x.toFixed(1)}" cy="${B.y.toFixed(1)}" r="11" stroke-width="6"/>`
          + `<circle cx="${x}" cy="${yAt(x).toFixed(1)}" r="9" fill="currentColor" stroke-width="2.5"/>`; }
      };
    })(),
    valen: {
      s: `<path d="M158,196L138,216" stroke-width="5"/>`,
      m: i => [[96, 172, 0], [304, 186, 2], [350, 128, 4]].map(([x, y, o]) => `<circle cx="${x}" cy="${y - ((i + o) % 6) * 14}" r="${6 + (o % 3) * 2}" stroke-width="3"/>`).join(''),
      b: i => `<g transform="rotate(${[0, -3, 0, 3][i % 4]} 158 196)"><path fill="currentColor" stroke-width="3" d="M158,196C112,128 148,66 268,50C292,128 244,200 158,196Z"/><g fill="none" stroke="#ff6b2c" stroke-width="4"><path d="M158,196Q212,140 258,66"/><path d="M191,158L162,135M191,158L222,176M219,122L185,100M219,122L254,138M240,90L216,76M240,90L268,106"/></g></g>`
    },
    clean: {
      s: `<rect x="100" y="36" width="100" height="172" rx="16" stroke-width="5"/><path d="M138,50H162M138,198H162" stroke-width="4"/>`
        + [64, 94, 124].map(y => `<rect x="114" y="${y}" width="72" height="18" rx="3" stroke-width="3"/>`).join('')
        + `<rect x="114" y="160" width="72" height="10" rx="4" stroke-width="3"/>`,
      m: i => `<rect x="114" y="160" width="${[64, 52, 40, 52][i % 4]}" height="10" rx="4" ${F}/>`
        + [0, 1, 2].map(k => { const p = (i + k * 2) % 6; return `<circle cx="${206 + p * 10}" cy="${130 + ((k * 37 + p * 11) % 40)}" r="${[4, 3, 2.5][k]}" ${F}/>`; }).join(''),
      b: i => `<g transform="rotate(${[0, -8, 0, 8][i % 4]} 330 50)"><path d="M330,50L262,150" stroke-width="7"/><path fill="currentColor" stroke-width="3" d="M244,144L282,168L268,190L230,164Z"/></g>`
    }
  };

  $('pm-kmea').innerHTML = postmarkAvatar('KMEA');

  const volunteerData = [
    {
      abbr: 'GSA',
      org: 'Google Student Ambassador',
      role: 'Ambassador (GID 3212) · Team Gemini & Communique India',
      date: 'May 2026 — Present',
      detail: 'Serving as Google Student Ambassador since May 2026. Hosted "Game On: Imagine the Impossible" live prototyping session (Nov 29, 2026) with Gemini & Nano Banana, alongside Google Play Arena and Side Quest initiatives.'
    },
    {
      abbr: 'GFG',
      org: 'GeeksforGeeks',
      role: 'Campus Mantri',
      date: 'May 2026 — Nov 2026',
      detail: 'GeeksforGeeks Campus Mantri, May to November 2026.'
    },
    {
      abbr: 'IEDC',
      org: 'IEDC · TinkerHub · Research & Idea Cafe',
      role: 'Active member',
      date: 'Present',
      detail: 'Member of IEDC, TinkerHub, and Research & Idea Cafe (AICTE-affiliated).'
    }
  ];

  function renderResumeCards(list, entries, initiallyOpen = false) {
    list.innerHTML = entries.map((entry, index) => {
      const detailsId = `${list.id}-${index + 1}-details`;
      return `
        <div class="resume-card accordion-card">
          <button type="button" class="resume-toggle" aria-expanded="${initiallyOpen}" aria-controls="${detailsId}">
            <span class="pm-avatar">${postmarkAvatar(entry.abbr)}</span>
            <span class="card-body">
              <span class="card-top">
                <span class="card-org">${entry.org}
                  <svg class="chevron" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5 3l6 5-6 5z"/></svg>
                </span>
                <span class="card-date">${entry.date}</span>
              </span>
              <span class="card-role">${entry.role}</span>
            </span>
          </button>
          <div class="card-details" id="${detailsId}"${initiallyOpen ? '' : ' hidden'}>${entry.detail}${entry.result ? ` <strong>${entry.result}</strong>` : ''}</div>
        </div>`;
    }).join('');
    list.querySelectorAll('.resume-toggle').forEach(button => {
      const details = $(button.getAttribute('aria-controls'));
      button.addEventListener('click', () => {
        const open = details.hidden;
        details.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
      });
    });
  }

  renderResumeCards($('volunteer-list'), volunteerData);

  const skillData = [
    { title: 'Languages', items: ['C', 'Python', 'JavaScript', 'TypeScript', 'Kotlin', 'HTML'] },
    { title: 'Frameworks', items: ['React', 'Three.js', 'Node.js', 'Jetpack Compose'] },
    { title: 'Tools', items: ['GitHub Actions', 'Cloudflare Pages'] }
  ];
  $('skill-groups').innerHTML = skillData.map(g => `
    <div class="skill-group">
      <div class="skill-head">
        <span class="cat-label">${g.title}</span>
      </div>
      <div class="skill-pills">
        ${g.items.map(name => mini(name, 15, 1.4)).join('')}
      </div>
    </div>
  `).join('');

  const projectsData = [
    { cat: 'iot', k: 'twin', lb: 'RESILITWIN', title: 'ResiliTwin', desc: '3D Digital Twin industrial safety platform streaming live sensor telemetry, Remaining Useful Life predictions, and an AI maintenance assistant.', tags: 'TypeScript · React · Three.js · WebSockets · Express', url: 'https://resilitwin.pages.dev/', ln: 'Open live demo', src: 'https://github.com/ClashLex/RESILITWIN' },
    { cat: 'iot', k: 'aqua', lb: 'AQUASENSE', title: 'AquaSense 2.0', desc: 'Real-time smart water quality monitoring platform tracking pH, turbidity, temperature, dissolved oxygen, and TDS with anomaly detection and linear-regression forecasts.', tags: 'React 19 · TypeScript · Tailwind · Recharts', url: 'https://aquasense.clashlex.workers.dev/', ln: 'Open live demo', src: 'https://github.com/ClashLex/Aqua-Sense' },
    { cat: 'app', k: 'clean', lb: 'SMART CLEANER', title: 'Smart Storage Cleaner', desc: 'Privacy-conscious Android storage cleaner with local-first workflows, a Node.js/Express REST API, web admin telemetry dashboard, and on-device AI analysis.', tags: 'Kotlin · Jetpack Compose · Node.js · MongoDB · TFLite', url: '', ln: '', src: 'https://github.com/ClashLex/Smart-storage-cleaner-' },
    { cat: 'web', k: 'valen', lb: 'VALENQUOTIENT', title: 'ValenQuotient', desc: 'Interactive climate awareness and carbon-footprint telemetry platform modeling commutes, diet, and residential grids for PromptWars Virtual 2026.', tags: 'React 19 · TypeScript · Tailwind v4 · Firebase · Cloudflare Pages', url: 'https://valenquotient.pages.dev/', ln: 'Open live demo', src: 'https://github.com/ClashLex/ValenQuotient' },
    { cat: 'web', k: 'humangit', lb: 'HUMAN.GIT', title: 'human.git', desc: 'Version control for humans: tracks your webcam pose in the browser, turns movements into commits, and lets you run log, checkout, diff, branch, and merge on yourself.', tags: 'JavaScript · Three.js · MediaPipe · GitHub Pages', url: 'https://clashlex.github.io/useless_project_temp/', ln: 'Open live demo', src: 'https://github.com/ClashLex/useless_project_temp' }
  ];

  const projectCard = p => {
    const el = document.createElement('article');
    el.className = 'proj-entry';
    el.dataset.cat = p.cat;
    el.innerHTML = `<div></div><h3 class="proj-title">${p.title}</h3><p class="proj-desc">${p.desc}</p><div class="proj-tags">${p.tags}</div><div class="proj-links">${p.url ? `<a class="proj-link" href="${p.url}" target="_blank" rel="noopener">${p.ln} ↗</a>` : ''}${p.src ? `<a class="proj-link" href="${p.src}" target="_blank" rel="noopener">Source ↗</a>` : ''}</div>`;
    stamp(el.firstChild, S[p.k], p.lb, 300, p.title);
    return el;
  };
  const pg = $('projects-grid');
  projectsData.forEach(p => pg.appendChild(projectCard(p)));
  /* Home page picks, by project key */
  ['twin', 'humangit'].forEach(k => $('featured-grid').appendChild(projectCard(projectsData.find(p => p.k === k))));

  const hackData = [
    { abbr: 'ADK', org: 'Gen AI Academy APAC Hackathon', role: 'Karakura Protocol — Multi-Agent System', date: '2026', detail: 'Sequential and parallel Agent Development Kit architecture with a citizen-facing liaison app.' },
    { abbr: 'PW', org: 'PromptWars Virtual 2026', role: 'ValenQuotient — Carbon Footprint Platform', date: '2026', detail: 'Carbon-footprint platform built for PromptWars Virtual 2026.' }
  ];

  renderResumeCards($('hackathons-list'), hackData, true);

  /* Resume link: set RESUME_URL to a real file (e.g. 'resume.pdf') and the button appears in Contact */
  const RESUME_URL = '';
  if (RESUME_URL) {
    const a = document.createElement('a');
    a.className = 'blue-link';
    a.href = RESUME_URL; a.target = '_blank'; a.rel = 'noopener';
    a.textContent = 'Resume (PDF)';
    $('contact').appendChild(a);
  }

  /* Hash-routed views: #home, #work, #hackathons (back button + shareable links) */
  const views = { home: $('view-home'), work: $('view-projects'), hackathons: $('view-hackathons') };
  const titles = { home: 'Ansil (ClashLex) — Portfolio', work: 'Work — Ansil (ClashLex)', hackathons: 'Hackathons — Ansil (ClashLex)' };
  const dockBtns = document.querySelectorAll('.dock-btn[data-view]');
  let currentView = null;
  const viewFromHash = () => {
    const hash = location.hash.slice(1);
    return Object.prototype.hasOwnProperty.call(views, hash) ? hash : 'home';
  };
  const showView = name => {
    if (name === currentView) return;
    Object.entries(views).forEach(([k, v]) => v.classList.toggle('active', k === name));
    dockBtns.forEach(b => {
      const on = b.dataset.view === name;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    document.title = titles[name];
    if (currentView !== null) {
      views[name].querySelector('h1').focus({ preventScroll: true });
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    currentView = name;
  };
  dockBtns.forEach(btn => btn.addEventListener('click', () => {
    const target = btn.dataset.view;
    if (location.hash.slice(1) !== target) location.hash = target; else showView(target);
  }));
  window.addEventListener('hashchange', () => showView(viewFromHash()));
  showView(viewFromHash());

  /* Project filter tabs share a panel named by the selected tab. */
  const tabs = [...document.querySelectorAll('.tab-btn[data-cat]')];
  const selectTab = btn => {
    const cat = btn.dataset.cat;
    tabs.forEach(b => {
      const on = b === btn;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    pg.setAttribute('aria-labelledby', btn.id);
    pg.querySelectorAll('.proj-entry').forEach(card => {
      card.classList.toggle('hidden', cat !== 'all' && card.dataset.cat !== cat);
    });
  };
  tabs.forEach((btn, i) => {
    btn.addEventListener('click', () => selectTab(btn));
    btn.addEventListener('keydown', e => {
      let next;
      switch (e.key) {
        case 'ArrowRight': next = tabs[(i + 1) % tabs.length]; break;
        case 'ArrowLeft': next = tabs[(i + tabs.length - 1) % tabs.length]; break;
        case 'Home': next = tabs[0]; break;
        case 'End': next = tabs[tabs.length - 1]; break;
        default: return;
      }
      e.preventDefault();
      selectTab(next);
      next.focus();
    });
  });

  /* Copy email: Clipboard API with a working fallback */
  $('copy-mail-btn').addEventListener('click', async () => {
    const btn = $('copy-mail-btn'), email = 'ansilmuhammed919@gmail.com';
    const done = ok => {
      document.querySelectorAll('.stamp-toast').forEach(n => n.remove());
      const el = document.createElement('div');
      el.className = 'stamp-toast';
      el.setAttribute('role', 'status');
      const msg = ok ? 'Copied' : 'Copy failed';
      el.innerHTML = tipStamp(msg) + `<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">${msg}</span>`;
      document.body.appendChild(el);
      setTimeout(() => el.classList.add('out'), 1500);
      setTimeout(() => el.remove(), 1700);
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(email); return done(true); }
    } catch (_) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = email; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:-100px;opacity:0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); done(ok);
    } catch (_) { done(false); }
  });

  document.querySelectorAll('.blur-fade').forEach((el, idx) => setTimeout(() => el.classList.add('in'), 50 + idx * 75));

  const lowEnd = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
  setInterval(() => {
    if (document.hidden || reduceMotion.matches) return;
    t++; visible.forEach(renderStamp);
  }, lowEnd ? 320 : 200);
  const clk = () => { $('clk').textContent = new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }); };
  clk();
  setInterval(clk, 15000);

  /* ---- GitHub activity: orange perforated stamp, same edge and grain as the project stamps ----
     Data: github-contributions-api.jogruber.de (public, no token). Cached 6h in localStorage.
     Add ?ghmock to the URL to preview with fake data. */
  const GH_USER = 'ClashLex';
  const ghHost = $('gh-graph'), ghNote = $('gh-note');
  const ghTip = document.createElement('div');
  ghTip.className = 'gh-tip'; ghTip.setAttribute('aria-hidden', 'true');
  document.body.appendChild(ghTip);
  let ghDays = null, ghNarrow = null, ghTipTimer = 0, ghIsSnap = false;
  const GH_LINK = `<a class="proj-link" href="https://github.com/${GH_USER}" target="_blank" rel="noopener">@${GH_USER} ↗</a>`;
  const monShort = m => new Date(2000, m - 1, 1).toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
  const dayLabel = iso => new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  function ghMock() {
    const out = [], d = new Date();
    d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 365);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 366; i++) {
      const wd = d.getDay(), count = rnd() < .42 ? 0 : Math.floor(rnd() * (wd % 6 === 0 ? 4 : 13));
      const level = count === 0 ? 0 : count < 3 ? 1 : count < 6 ? 2 : count < 9 ? 3 : 4;
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      out.push({ date: iso, count, level });
      d.setDate(d.getDate() + 1);
    }
    return out;
  }

  /* Saved copy of the real data (generated Dec 7, 2026). Used only when the live API can't be reached. */
  function ghSnapshot() {
    try {
      const j = JSON.parse(document.getElementById('gh-snapshot').textContent);
      const max = Math.max(1, ...j.counts), d = new Date(j.start + 'T00:00:00');
      return j.counts.map(n => {
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        d.setDate(d.getDate() + 1);
        const q = n / max;
        return { date: iso, count: n, level: n === 0 ? 0 : q <= .25 ? 1 : q <= .5 ? 2 : q <= .75 ? 3 : 4 };
      });
    } catch (_) { return null; }
  }

  async function ghLoad() {
    if (new URLSearchParams(location.search).has('ghmock')) return ghMock();
    const key = 'gh-days-v1';
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) {}
    if (cached && Date.now() - cached.t < 6 * 3600e3) return cached.d;
    try {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 8000);
      const r = await fetch(`https://github-contributions-api.jogruber.de/v4/${GH_USER}?y=last`, { signal: ctl.signal });
      clearTimeout(to);
      if (!r.ok) throw new Error('http ' + r.status);
      const j = await r.json();
      if (!Array.isArray(j.contributions) || !j.contributions.length) throw new Error('empty');
      try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), d: j.contributions })); } catch (_) {}
      return j.contributions;
    } catch (err) {
      console.warn('[gh-graph] live fetch failed (' + (err && err.message) + '). On file:// the browser often blocks it; serve the folder over http or deploy.');
      if (cached) return cached.d;   // stale data beats an empty panel
      const snap = ghSnapshot();
      if (snap) { ghIsSnap = true; return snap; }
      throw err;
    }
  }

  /* ---- Reveal: the graph is a heatmap, so it reveals like one. While the data is on its way a cold
     scan drifts over the grid. When the year is ready and on screen, a heat front sweeps left to right in
     time order: each day flashes from blue to white-hot (hotter days flash bigger and longer) and cools to
     its resting shade, while the counter adds up what the front has passed. Reduced motion: static. ---- */
  const ghFx = !reduceMotion.matches && typeof Element.prototype.animate === 'function';
  const GH_SWEEP = 1900;                                   /* ms for the front to cross the year */
  const GH_HOT = ['', '#ffd7a3', '#ffe6bd', '#fff0d6', '#fff8ea'];
  const OP = [.18, .42, .75, 1];
  let ghStage = 'done', ghSeenAt = 0;                      /* done | wait (skeleton up) | run */

  function ghSetNote() {
    const total = ghDays.reduce((a, d) => a + d.count, 0), last = ghDays[ghDays.length - 1].date;
    ghNote.innerHTML = ghIsSnap
      ? `${total} contributions · snapshot from ${new Date(last + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · ${GH_LINK}`
      : `${total} contributions in the last year · ${GH_LINK}`;
  }

  function renderGH(mode) {
    ghNarrow = innerWidth < 560;
    const n = ghNarrow ? 27 : 53, cell = 10, pitch = 13, padX = 24, top = 40;
    const W = padX * 2 + n * pitch - 3, H = top + 7 * pitch - 3 + 54;
    const fy = H - 18, xr = W - padX;
    const txt = `fill="${INK}" font-family="'Barlow Semi Condensed','Arial Narrow',sans-serif" font-weight="600"`;
    const rect = (L, x, y, extra = '') => L >= 4
      ? `<rect ${extra} x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2" fill="${B}" stroke="${C}" stroke-width="1.4"/>`
      : `<rect ${extra} x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2" fill="${C}" fill-opacity="${OP[L]}"/>`;
    const plate = `<g filter="url(#rough)"><path d="${P(W, H, 20, 6)}" fill="${O}" filter="url(#gr)"/></g>`;
    let body, label = `${n} weeks`;

    if (mode === 'skeleton') {
      let cells = '';
      for (let ci = 0; ci < n; ci++) for (let r = 0; r < 7; r++) {
        const h = ((ci * 7 + r + 1) * 2654435761 >>> 0) / 4294967296;      /* stable per-cell random */
        cells += `<rect class="gh-sk" style="animation-delay:${(-(ci * .09 + r * .13 + h * 1.4)).toFixed(2)}s;--p:${(.28 + h * .5).toFixed(2)}" x="${padX + ci * pitch}" y="${top + r * pitch}" width="${cell}" height="${cell}" rx="2" fill="${h > .94 ? C : B}"/>`;
      }
      body = `${cells}<text class="gh-load" x="${padX}" y="${fy + 1}" ${txt} font-size="13" letter-spacing="2.6">LOADING</text>`;
      ghHost.innerHTML = `<svg viewBox="0 0 ${W + 20} ${H + 20}" role="img" aria-label="Loading GitHub contribution graph">${plate}<g filter="url(#rough2)" transform="translate(10 10)">${body}</g></svg>`;
      return;
    }

    const dow = new Date(ghDays[0].date + 'T00:00:00').getDay(), cols = [];
    ghDays.forEach((d, i) => { const k = i + dow; (cols[(k / 7) | 0] = cols[(k / 7) | 0] || [])[k % 7] = d; });
    const shown = cols.slice(-n);
    let cells = '', shownTotal = 0;
    shown.forEach((col, ci) => {
      for (let r = 0; r < 7; r++) {
        const d = col[r]; if (!d) continue;
        shownTotal += d.count;
        const L = Math.min(4, d.level | 0);
        cells += rect(L, padX + ci * pitch, top + r * pitch, `class="gh-cell" data-d="${d.date}" data-n="${d.count}" data-l="${L}" data-c="${ci}" data-r="${r}"`);
      }
    });

    const cand = []; let lastM = -1;
    shown.forEach((col, ci) => { const d = col.find(Boolean), m = +d.date.slice(5, 7); if (m !== lastM) { cand.push([ci, m]); lastM = m; } });
    if (cand.length > 1 && cand[1][0] - cand[0][0] < 3) cand.shift();
    const months = cand.map(([ci, m]) => `<text x="${padX + ci * pitch}" y="28" ${txt} font-size="10.5" letter-spacing="1.6">${monShort(m)}</text>`).join('');

    let legend = '';
    if (!ghNarrow) {
      const cs = xr - 48 - (5 * pitch - 3);
      legend = `<text x="${cs - 8}" y="${fy}" text-anchor="end" ${txt} font-size="10" letter-spacing="1.6">LESS</text>`
        + [0, 1, 2, 3, 4].map(L => rect(L, cs + L * pitch, fy - 9)).join('')
        + `<text x="${xr}" y="${fy}" text-anchor="end" ${txt} font-size="10" letter-spacing="1.6">MORE</text>`;
    }
    const total = ghDays.reduce((a, d) => a + d.count, 0);
    const front = mode === 'ignite'
      ? `<defs><linearGradient id="ghfr"><stop offset="0" stop-color="#fff3de" stop-opacity="0"/><stop offset=".72" stop-color="#fff3de" stop-opacity=".5"/><stop offset="1" stop-color="#fff3de" stop-opacity="0"/></linearGradient></defs>`
        + `<rect class="gh-front" x="${padX - 50}" y="${top - 8}" width="72" height="${7 * pitch + 13}" fill="url(#ghfr)" opacity="0"/>`
      : '';
    ghHost.innerHTML = `<svg viewBox="0 0 ${W + 20} ${H + 20}" role="img" aria-label="GitHub contribution graph for ${GH_USER}: ${total} contributions in the last year">${plate}<g filter="url(#rough2)" transform="translate(10 10)"><g class="gh-months">${months}</g>${cells}${front}<g class="gh-legend">${legend}</g><text id="gh-total" data-final="${shownTotal} CONTRIBUTIONS" x="${padX}" y="${fy + 1}" ${txt} font-size="13" letter-spacing="2.6">${mode === 'ignite' ? '0 CONTRIBUTIONS' : shownTotal + ' CONTRIBUTIONS'}</text></g></svg>`;
    if (mode !== 'ignite') ghStage = 'done';
  }

  /* The sweep: one Web Animation per cell, delayed by its week so the front moves in real time order */
  function ghIgnite() {
    const svg = ghHost.querySelector('svg'), cells = [...ghHost.querySelectorAll('.gh-cell')];
    const cols = cells.reduce((m, c) => Math.max(m, +c.dataset.c + 1), 1), step = GH_SWEEP / cols;
    const cum = new Array(cols).fill(0);
    cells.forEach(c => { cum[+c.dataset.c] += +c.dataset.n; });
    for (let i = 1; i < cols; i++) cum[i] += cum[i - 1];

    cells.forEach(c => {
      const L = +c.dataset.l, ci = +c.dataset.c, ri = +c.dataset.r, h = L / 4;
      const delay = ci * step + ((ci * 31 + ri * 17) % 7) * 13;            /* slight scatter: a front, not a ruler line */
      const rest = L >= 4 ? { fill: B, fillOpacity: 1 } : { fill: C, fillOpacity: OP[L] };
      const frames = L === 0
        ? [{ fillOpacity: 0 }, { fillOpacity: OP[0] }]
        : [
            { fill: '#2c4cb8', fillOpacity: 0, transform: 'scale(.2)' },
            { fill: B, fillOpacity: 1, transform: `scale(${1.2 + .35 * h})`, offset: .28 },
            { fill: GH_HOT[L], fillOpacity: 1, transform: `scale(${1.05 + .2 * h})`, offset: .55 },
            { ...rest, transform: 'scale(1)' }
          ];
      c.animate(frames, { duration: 650 + L * 190, delay, easing: 'ease-out', fill: 'backwards' });
    });

    const fade = (sel, delay, dur) => { const el = svg.querySelector(sel); if (el) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur, delay, fill: 'backwards' }); };
    fade('.gh-months', 0, 700);
    fade('.gh-legend', GH_SWEEP * .8, 600);

    const front = svg.querySelector('.gh-front');
    if (front) front.animate(
      [{ transform: 'translateX(0)', opacity: 0 }, { opacity: .85, offset: .1 }, { opacity: .85, offset: .85 }, { transform: `translateX(${cols * 13}px)`, opacity: 0 }],
      { duration: GH_SWEEP + 200, easing: 'linear' }
    ).onfinish = () => front.remove();

    const tot = svg.querySelector('#gh-total'), t0 = performance.now();
    const tick = now => {
      const el = now - t0, col = Math.min(cols - 1, Math.floor(el / step));
      if (el < GH_SWEEP + step) { tot.textContent = `${col < 0 ? 0 : cum[col]} CONTRIBUTIONS`; requestAnimationFrame(tick); }
      else tot.textContent = tot.dataset.final;
    };
    requestAnimationFrame(tick);

    setTimeout(() => {                                                      /* cooled down: settle into the normal, resizable graph */
      ghStage = 'done';
      if ((innerWidth < 560) !== ghNarrow) renderGH();
      ghSetNote();
    }, GH_SWEEP + 1300);
  }

  /* Plays once the data is in and the graph has been on screen a beat */
  function ghMaybePlay() {
    if (ghStage !== 'wait' || !ghDays || !ghSeenAt) return;
    ghStage = 'run';
    setTimeout(() => {
      renderGH('ignite');
      ghNote.textContent = 'Revealing contributions…';
      ghIgnite();
    }, Math.max(0, ghSeenAt + 700 - performance.now()));
  }

  const ghHide = () => { clearTimeout(ghTipTimer); ghTip.style.display = 'none'; };
  const ghShow = el => {
    const n = +el.dataset.n, day = dayLabel(el.dataset.d);
    ghTip.innerHTML = tipStamp(n ? `${n} contribution${n === 1 ? '' : 's'} · ${day}` : `No contributions · ${day}`);
    ghTip.style.display = 'block';
    const r = el.getBoundingClientRect(), w = ghTip.offsetWidth;
    ghTip.style.left = Math.min(Math.max(r.left + r.width / 2, w / 2 + 6), innerWidth - w / 2 - 6) + 'px';
    ghTip.style.top = (r.top + 2) + 'px';
  };
  ghHost.addEventListener('pointerover', e => { if (e.pointerType === 'touch') return; const c = e.target.closest('.gh-cell'); if (c) ghShow(c); });
  ghHost.addEventListener('pointerout', e => { if (e.pointerType === 'touch') return; if (e.target.closest('.gh-cell')) ghHide(); });
  ghHost.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') return;
    const c = e.target.closest('.gh-cell');
    if (c) { ghShow(c); clearTimeout(ghTipTimer); ghTipTimer = setTimeout(ghHide, 1600); } else ghHide();
  });
  addEventListener('scroll', ghHide, { passive: true, capture: true });
  let ghRz = 0;
  addEventListener('resize', () => {
    clearTimeout(ghRz);
    ghRz = setTimeout(() => {
      if ((innerWidth < 560) === ghNarrow) return;
      if (ghStage === 'wait') renderGH('skeleton'); else if (ghStage === 'done' && ghDays) renderGH();
    }, 150);
  }, { passive: true });

  if (ghFx) {
    ghStage = 'wait';
    renderGH('skeleton');
    if ('IntersectionObserver' in window) {
      const seen = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { seen.disconnect(); ghSeenAt = performance.now(); ghMaybePlay(); } }, { threshold: .5 });
      seen.observe(ghHost);
    } else ghSeenAt = performance.now();
  }
  ghLoad().then(d => {
    ghDays = d;
    if (ghFx) ghMaybePlay();
    else {
      renderGH();
      ghSetNote();
    }
  })
    .catch(() => { ghStage = 'done'; ghHost.innerHTML = ''; ghNote.innerHTML = `Contribution graph is unavailable right now. See ${GH_LINK}.`; });

})();
