// Header art: a 1-bit pixel TV with rabbit-ear antennas. Signal dots drift in from the left and
// are caught by the antenna (rings pulse out). The screen cycles through a bar chart with one
// tall accent "outlier" bar, a play button and a waveform, with static between them. Now and
// then a crow drops by and sits on the TV. Same dither and palette as the footer scene.
import { PERCH, PECK, WING_UP, WING_DOWN } from './scene.js';

const S = 3;
const TOP = 20; // headroom above the antenna so the rings are never clipped
const W = 112, H = 46 + TOP;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const on = (x, y, level) => BAYER[((y & 3) << 2) | (x & 3)] < level * 16;
const rand = (a, b) => a + Math.random() * (b - a);

// Layout (scene pixels)
const TV = { x: 62, y: 16 + TOP, w: 36, h: 25 };
const SCR = { x: TV.x + 3, y: TV.y + 3, w: 24, h: 19 };
const BASE = { x: TV.x + 18, y: TV.y - 1 };
const TIPS = [{ x: TV.x + 8, y: 3 + TOP }, { x: TV.x + 31, y: 1 + TOP }];
const GROUND = TV.y + TV.h + 3;
const PERCH_AT = { x: TV.x + 28, y: TV.y - 1 };
const MODES = ['chart', 'play', 'wave'];

export function mountHeadArt(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'headart__canvas';
  canvas.width = W; canvas.height = H;
  canvas.style.width = `${W * S}px`; canvas.style.height = `${H * S}px`;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Pixel TV catching signals with its antenna');
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  const buf = new Uint32Array(img.data.buffer);

  const css = getComputedStyle(document.documentElement);
  const abgr = (hex) => { const n = parseInt(hex.replace('#', ''), 16); return (255 << 24) | ((n & 255) << 16) | (((n >> 8) & 255) << 8) | (n >> 16); };
  const INK = abgr(css.getPropertyValue('--ink').trim() || '#11100E');
  const BRIGHT = abgr(css.getPropertyValue('--paper-bright').trim() || '#FAF8F4');
  const ACCENT = abgr(css.getPropertyValue('--accent').trim() || '#0067A5');
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const px = (x, y, c = INK) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && x < W && y >= 0 && y < H) buf[y * W + x] = c; };
  const rect = (x, y, w, h, c = INK) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c); };
  function line(x0, y0, x1, y1, c = INK) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) { px(x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
  }
  const sprite = (rows, x, y, face) => rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') px(x + (face > 0 ? i : row.length - 1 - i), y + j); });

  let t = 0;
  let mode = 0, modeT = 0, staticT = 0.6;
  let signals = [], rings = [], nextSignal = 0.4, caught = 0;
  let bars = makeBars();
  const crow = { state: 'away', x: -8, y: 10, face: 1, wing: 0, flap: 0, next: rand(6, 12), stay: 0, peck: 0, idle: 1 };
  const tufts = Array.from({ length: 16 }, () => ({ x: Math.round(rand(TV.x - 14, W - 1)), h: Math.round(rand(1, 4)), p: rand(0, 6) }));

  function makeBars() {
    const n = 5, hot = Math.floor(rand(1, n));
    return Array.from({ length: n }, (_, i) => ({ h: i === hot ? SCR.h - 5 : Math.round(rand(3, 7)), hot: i === hot }));
  }

  // ---------- update ----------
  function update(dt) {
    t += dt;
    // screen
    if (staticT > 0) staticT -= dt;
    else if ((modeT += dt) > 4.5) { modeT = 0; staticT = 0.45; mode = (mode + 1) % MODES.length; if (MODES[mode] === 'chart') bars = makeBars(); }

    // signals drift in from the left on a gentle wave and fly into an antenna tip
    if ((nextSignal -= dt) <= 0) {
      nextSignal = rand(0.5, 1.4);
      const tip = TIPS[Math.random() < 0.5 ? 0 : 1];
      signals.push({ x: -2, y0: rand(TOP, GROUND - 6), tip, p: rand(0, 6), v: rand(14, 22), kind: Math.floor(rand(0, 4)), accent: Math.random() < 0.15 });
    }
    for (const s of signals) {
      s.x += s.v * dt;
      const u = Math.min(1, s.x / s.tip.x);
      s.y = s.y0 + (s.tip.y - s.y0) * u * u + Math.sin(t * 3 + s.p) * 2 * (1 - u);
      if (s.x >= s.tip.x - 0.5) { s.done = true; rings.push({ x: s.tip.x, y: s.tip.y, age: 0, accent: s.accent }); caught++; }
    }
    signals = signals.filter((s) => !s.done);
    for (const r of rings) r.age += dt;
    rings = rings.filter((r) => r.age < 1.1);

    // crow
    const c = crow;
    if (c.state === 'away') {
      if ((c.next -= dt) <= 0) { c.state = 'in'; c.face = Math.random() < 0.5 ? 1 : -1; c.x = c.face > 0 ? -8 : W + 8; c.y = rand(4, TOP + 6); }
    } else if (c.state === 'in' || c.state === 'out') {
      const tx = c.state === 'in' ? PERCH_AT.x : c.face > 0 ? W + 10 : -10;
      const ty = c.state === 'in' ? PERCH_AT.y - 2 : -6;
      const dx = tx - c.x, dy = ty - c.y, d = Math.hypot(dx, dy) || 1;
      const spd = c.state === 'in' ? Math.min(18, 3 + d * 1.2) : 20;
      c.x += (dx / d) * spd * dt; c.y += (dy / d) * spd * dt;
      if (Math.abs(dx) > 0.5) c.face = dx > 0 ? 1 : -1;
      if ((c.flap += dt) > (c.state === 'in' && d < 8 ? 0.45 : 0.13)) { c.flap = 0; c.wing ^= 1; }
      if (c.state === 'in' && d < 0.8) { c.state = 'sit'; c.x = PERCH_AT.x; c.y = PERCH_AT.y; c.stay = rand(5, 10); }
      if (c.state === 'out' && (c.x < -9 || c.x > W + 9)) { c.state = 'away'; c.next = rand(12, 25); }
    } else if (c.state === 'sit') {
      c.peck = Math.max(0, c.peck - dt);
      if ((c.idle -= dt) <= 0) { c.idle = rand(0.8, 2.5); if (Math.random() < 0.5) c.face *= -1; else c.peck = 0.45; }
      if ((c.stay -= dt) <= 0) { c.state = 'out'; c.face = Math.random() < 0.5 ? 1 : -1; }
    }
  }

  // ---------- draw ----------
  function drawScreen() {
    const { x, y, w, h } = SCR;
    rect(x, y, w, h, BRIGHT);
    if (staticT > 0) {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (Math.random() < 0.45) px(x + i, y + j);
      return;
    }
    const m = MODES[mode];
    if (m === 'chart') {
      const grow = Math.min(1, modeT / 1.2);
      bars.forEach((b, i) => {
        const bh = Math.max(1, Math.round(b.h * (b.hot ? Math.min(1, grow * 1.1) : grow)));
        const bx = x + 3 + i * 4;
        rect(bx, y + h - 2 - bh, 3, bh, b.hot ? ACCENT : INK);
      });
      line(x + 2, y + h - 2, x + w - 3, y + h - 2);
      const hot = bars.findIndex((b) => b.hot);
      if (grow >= 1 && Math.floor(t * 3) % 2) { const bx = x + 4 + hot * 4; px(bx, y + 1, ACCENT); px(bx, y + 2, ACCENT); }
    } else if (m === 'play') {
      const cx = x + 10, cy = y + 8;
      for (let j = -4; j <= 4; j++) for (let i = 0; i <= Math.round((4 - Math.abs(j)) * 1.5); i++) px(cx + i, cy + j);
      line(x + 3, y + h - 3, x + w - 4, y + h - 3, INK);
      const p = Math.round((x + 3) + (w - 7) * ((modeT / 4.5) % 1));
      rect(x + 3, y + h - 4, p - x - 2, 3, ACCENT);
    } else {
      for (let i = 2; i < w - 2; i++) {
        const v = Math.sin((i + t * 14) * 0.45) * 4 * (0.6 + 0.4 * Math.sin(t * 1.3 + i * 0.1));
        px(x + i, y + h / 2 + v);
      }
    }
    // scanline sweeping down the screen
    const sy = y + Math.floor((t * 9) % h);
    for (let i = 0; i < w; i += 3) if (buf[sy * W + x + i] !== INK) px(x + i, sy);
  }

  function draw() {
    buf.fill(0); // transparent: the art may overlap the navbar
    // ground, shadow and grass
    for (let x = TV.x - 16; x < W; x += 2) px(x, GROUND);
    for (let y = GROUND + 1; y < H; y++) for (let x = TV.x - 2; x < TV.x + TV.w + 3; x++) if (on(x, y, 0.35 - (y - GROUND) * 0.08)) px(x, y);
    for (const g of tufts) {
      const off = Math.round(Math.sin(t * 2 + g.p) * 0.8);
      for (let k = 0; k <= g.h; k++) px(g.x + (k === g.h ? off : 0), GROUND - k);
    }

    // antenna
    line(BASE.x, BASE.y, TIPS[0].x, TIPS[0].y);
    line(BASE.x + 1, BASE.y, TIPS[1].x, TIPS[1].y);
    rect(BASE.x - 2, BASE.y - 1, 6, 2);
    for (const tip of TIPS) rect(tip.x - 1, tip.y - 1, 2, 2);

    // rings from caught signals
    for (const r of rings) {
      const rad = 2 + r.age * 11, level = 0.9 * (1 - r.age / 1.1);
      for (let a = 0; a < Math.PI * 2; a += 0.6 / rad) {
        const X = Math.round(r.x + Math.cos(a) * rad), Y = Math.round(r.y + Math.sin(a) * rad * 0.8);
        if (on(X, Y, level)) px(X, Y, r.accent ? ACCENT : INK);
      }
    }

    // TV body: solid ink cabinet, screen on the left, light control panel on the right
    rect(TV.x + 1, TV.y, TV.w - 2, TV.h);
    rect(TV.x, TV.y + 1, TV.w, TV.h - 2);
    drawScreen();
    const kx = SCR.x + SCR.w + 2, kw = TV.x + TV.w - 2 - kx;
    rect(kx, SCR.y, kw, SCR.h, BRIGHT);
    for (const [ky, dir] of [[SCR.y + 2, 1], [SCR.y + 8, -1]]) {
      const cx = kx + kw / 2 - 0.5, cy = ky + 2;
      for (let a = 0; a < 6.28; a += 0.4) px(cx + Math.cos(a) * 2, cy + Math.sin(a) * 2);
      const a = t * 0.8 * dir;
      px(cx + Math.cos(a) * 1, cy + Math.sin(a) * 1);
    }
    for (let j = SCR.y + 13; j < SCR.y + SCR.h - 3; j += 2) rect(kx + 1, j, kw - 2, 1);
    px(kx + kw - 2, SCR.y + SCR.h - 2, caught % 2 ? ACCENT : INK); // power light, blinks on each catch
    // legs
    line(TV.x + 5, TV.y + TV.h, TV.x + 3, GROUND - 1);
    line(TV.x + TV.w - 6, TV.y + TV.h, TV.x + TV.w - 4, GROUND - 1);

    // signals: four evidence kinds, told apart by shape
    for (const s of signals) {
      const c = s.accent ? ACCENT : INK, X = Math.round(s.x), Y = Math.round(s.y);
      if (s.kind === 0) rect(X, Y, 2, 2, c);
      else if (s.kind === 1) { px(X, Y, c); px(X + 1, Y + 1, c); }
      else if (s.kind === 2) { px(X + 1, Y, c); px(X, Y + 1, c); px(X + 2, Y + 1, c); px(X + 1, Y + 2, c); }
      else { px(X, Y, c); px(X + 2, Y, c); px(X + 1, Y + 1, c); }
      if (Math.floor(t * 10 + s.p) % 2) px(X - 2, Y, c); // trail
    }

    // crow
    const c = crow;
    if (c.state === 'sit') sprite(c.peck > 0 && c.peck < 0.3 ? PECK : PERCH, Math.round(c.x) - 3, Math.round(c.y) - 4, c.face);
    else if (c.state !== 'away') sprite(c.wing ? WING_UP : WING_DOWN, Math.round(c.x) - 3, Math.round(c.y) - 2, c.face);

    ctx.putImageData(img, 0, 0);
  }

  // ---------- loop ----------
  let last = 0, raf = 0, visible = true;
  function tick(ts) {
    raf = 0;
    if (!visible || document.hidden) { last = 0; return; }
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0.016;
    last = ts;
    update(dt); draw();
    raf = requestAnimationFrame(tick);
  }
  const wake = () => { if (!REDUCED && !raf && visible && !document.hidden) raf = requestAnimationFrame(tick); };

  if (REDUCED) { staticT = 0; modeT = 4; draw(); return; }
  update(0.016); draw();
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); }).observe(host);
  document.addEventListener('visibilitychange', wake);
  canvas.addEventListener('click', () => { staticT = 0.45; modeT = 0; mode = (mode + 1) % MODES.length; if (MODES[mode] === 'chart') bars = makeBars(); });
  wake();
}
