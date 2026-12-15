// Footer scene: a 1-bit dot-art landscape drawn into a low-res pixel buffer and scaled up 3×
// with crisp edges. A tree drops leaves, grass moves with the wind, a steam train passes now and
// then, and the crows on the wire and the branch take off when it comes and settle once it's gone.
// Click the scene to startle them. Ink + paper only; the accent is the headlight and the odd leaf.

const S = 3; // screen pixels per scene pixel
const H = 62; // scene height in scene pixels
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const on = (x, y, level) => BAYER[((y & 3) << 2) | (x & 3)] < level * 16; // level 0..1
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Crow sprites, facing right. '#' = ink.
export const PERCH = ['...##.', '######', '.####.', '..#.#.'];
export const PECK = ['......', '#####.', '.#####', '..#.##'];
export const WING_UP = ['#.....#', '.#...#.', '..####.', '......#'];
export const WING_DOWN = ['.......', '..####.', '.#...##', '#.....#'];

export function mountScene(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'scene__canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Pixel landscape: a tree, a railway and crows on a telegraph wire');
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  const css = getComputedStyle(document.documentElement);
  const abgr = (hex) => {
    const n = parseInt(hex.replace('#', ''), 16);
    return (255 << 24) | ((n & 255) << 16) | (((n >> 8) & 255) << 8) | (n >> 16);
  };
  const INK = abgr(css.getPropertyValue('--ink').trim() || '#11100E');
  const PAPER = abgr(css.getPropertyValue('--paper').trim() || '#F4F1EA');
  const ACCENT = abgr(css.getPropertyValue('--accent').trim() || '#0067A5');
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const G = H - 13; // ground line
  const R = G - 1; // rail row
  let W = 0, buf, img;
  let tree, tree2, poles = [], slots = [], hills = [], blades = [], clouds = [];
  let crows = [], leaves = [], smoke = [];
  let train = null, nextTrain = 6, gust = 0, t = 0;

  // ---------- drawing primitives ----------
  function px(x, y, c = INK) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    buf[y * W + x] = c;
  }
  function line(x0, y0, x1, y1, c = INK) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      px(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function rect(x, y, w, h, c = INK) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c); }
  function dither(x, y, w, h, level) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const X = Math.round(x + i), Y = Math.round(y + j);
      if (on(X, Y, level)) px(X, Y);
    }
  }
  function disc(cx, cy, r, level) {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r && on(x, y, level)) px(x, y);
    }
  }
  function sprite(rows, x, y, face) {
    const w = rows[0].length;
    rows.forEach((row, j) => { for (let i = 0; i < w; i++) if (row[i] === '#') px(x + (face > 0 ? i : w - 1 - i), y + j); });
  }

  // ---------- layout ----------
  function makeTree(x, scale) {
    const lobes = [[0, -30, 15, 10], [-10, -25, 9, 7], [10, -28, 10, 6], [2, -38, 9, 6]]
      .map(([cx, cy, rx, ry]) => [cx * scale, cy * scale, rx * scale, ry * scale]);
    const crown = [];
    const top = Math.min(...lobes.map((l) => l[1] - l[3]));
    const bottom = Math.max(...lobes.map((l) => l[1] + l[3]));
    for (let dy = Math.floor(top); dy <= bottom; dy++) for (let dx = -Math.ceil(22 * scale); dx <= 22 * scale; dx++) {
      let v = 0;
      for (const [cx, cy, rx, ry] of lobes) v = Math.max(v, 1 - Math.hypot((dx - cx) / rx, (dy - cy) / ry));
      if (v <= 0) continue;
      const shade = clamp(0.22 + v * 1.7 + (dy - top) / (bottom - top) * 0.35 - (dx < 0 ? 0.08 : 0), 0, 1);
      crown.push([dx, dy, shade, clamp((top - dy) / (top + 14 * scale) + 1, 0, 1)]);
    }
    return { x, scale, crown, top: Math.round(top) };
  }

  function layout() {
    W = Math.max(160, Math.ceil(host.clientWidth / S));
    canvas.width = W; canvas.height = H;
    canvas.style.width = `${W * S}px`; canvas.style.height = `${H * S}px`;
    img = ctx.createImageData(W, H);
    buf = new Uint32Array(img.data.buffer);

    tree = makeTree(Math.round(clamp(W * 0.1, 34, 120)), 1);
    tree2 = W > 420 ? makeTree(Math.round(W - clamp(W * 0.07, 30, 80)), 0.62) : null;

    hills = Array.from({ length: W }, (_, x) => Math.round(G - 9 - 4 * Math.sin(x * 0.021) - 3 * Math.sin(x * 0.057 + 1.3) - 2 * Math.sin(x * 0.11 + 4)));
    blades = [];
    // Tufts scattered through the foreground: nearer (lower) ones are taller.
    for (let x = 0; x < W; x++) {
      if (Math.random() > 0.42) continue;
      const base = Math.round(rand(G + 4, H));
      const depth = (base - G) / (H - G);
      blades.push({ x, base, h: Math.max(1, Math.round(rand(1, 2.5 + depth * 4))), p: Math.random() * 6 });
    }
    clouds = Array.from({ length: Math.max(2, Math.round(W / 220)) }, () => ({ x: rand(0, W), y: rand(4, 14), w: rand(14, 26), v: rand(0.8, 1.8) }));

    poles = [];
    const stop = tree2 ? tree2.x - 26 : W - 10;
    for (let x = tree.x + 46; x < stop; x += 104) poles.push(x);
    slots = [];
    const top = G - 27, sag = 4;
    for (let i = 0; i < poles.length - 1; i++) {
      for (const u of [0.28, 0.5, 0.72]) {
        const x = Math.round(poles[i] + (poles[i + 1] - poles[i]) * u);
        slots.push({ x, y: Math.round(top + sag * 4 * u * (1 - u)), kind: 'wire', taken: null });
      }
    }
    // Bare branch on the main tree and the top of each crown.
    slots.push({ x: tree.x + 15, y: G - 17, kind: 'tree', taken: null });
    slots.push({ x: tree.x + 21, y: G - 18, kind: 'tree', taken: null });
    slots.push({ x: tree.x + 1, y: G + tree.top - 1, kind: 'tree', taken: null });
    if (tree2) slots.push({ x: tree2.x + 1, y: G + tree2.top - 1, kind: 'tree', taken: null });

    const n = clamp(Math.round(W / 130), 3, 8);
    crows = [];
    const free = slots.slice().sort(() => Math.random() - 0.5);
    for (let i = 0; i < Math.min(n, free.length); i++) crows.push(perch(newCrow(), free[i]));
    leaves = []; smoke = [];
  }

  function wireY(x) {
    for (let i = 0; i < poles.length - 1; i++) {
      if (x >= poles[i] && x <= poles[i + 1]) { const u = (x - poles[i]) / (poles[i + 1] - poles[i]); return G - 27 + 4 * 4 * u * (1 - u); }
    }
    return null;
  }

  // ---------- crows ----------
  function newCrow() { return { x: 0, y: 0, vx: 0, vy: 0, face: Math.random() < 0.5 ? 1 : -1, state: 'perched', slot: null, idle: rand(1, 5), hop: 0, peck: 0, flap: 0, wing: 0, mode: 'wander', tx: 0, ty: 0, returnAt: 0, scareAt: null }; }
  function perch(c, slot) {
    slot.taken = c; c.slot = slot; c.state = 'perched';
    c.x = slot.x; c.y = slot.y; c.vx = c.vy = 0; c.scareAt = null;
    return c;
  }
  function takeOff(c, away = 0) {
    if (c.state !== 'perched') return;
    c.slot.taken = null; c.slot = null; c.state = 'fly'; c.mode = 'wander';
    c.vx = (away || (Math.random() < 0.5 ? -1 : 1)) * rand(10, 16); c.vy = -rand(10, 16);
    skyTarget(c, away);
    c.returnAt = t + rand(2, 6);
  }
  function skyTarget(c, away = 0) {
    c.tx = clamp(c.x + rand(-70, 70) + away * 40, 8, W - 8);
    c.ty = rand(3, 16);
  }
  function landOn(c, slot) { slot.taken = c; c.slot = slot; c.mode = 'land'; c.tx = slot.x; c.ty = slot.y - 2; }

  function updateCrows(dt) {
    for (const c of crows) {
      if (c.state === 'perched') {
        if (c.scareAt != null && t >= c.scareAt) {
          const away = train ? (c.x < train.x0 + train.L / 2 ? -1 : 1) : 0;
          takeOff(c, away);
          continue;
        }
        c.hop = Math.max(0, c.hop - dt); c.peck = Math.max(0, c.peck - dt);
        if ((c.idle -= dt) <= 0) {
          c.idle = rand(1.5, 6);
          const r = Math.random();
          if (r < 0.35) c.face *= -1;
          else if (r < 0.6) c.hop = 0.18;
          else if (r < 0.85) c.peck = 0.5;
          else if (!train && r < 0.93) {
            const free = slots.filter((s) => !s.taken);
            if (free.length) { const s = free[Math.floor(Math.random() * free.length)]; takeOff(c); landOn(c, s); }
          }
        }
        continue;
      }
      // flying
      if (c.mode !== 'land' && !train && t >= c.returnAt) {
        const free = slots.filter((s) => !s.taken);
        if (free.length) {
          free.sort((a, b) => Math.abs(a.x - c.x) - Math.abs(b.x - c.x));
          landOn(c, free[Math.floor(Math.random() * Math.min(3, free.length))]);
        }
      }
      if (train && c.mode === 'land') { if (c.slot) c.slot.taken = null; c.slot = null; c.mode = 'wander'; skyTarget(c); c.returnAt = t + rand(1, 4); }
      const dx = c.tx - c.x, dy = c.ty - c.y, d = Math.hypot(dx, dy) || 1;
      const spd = c.mode === 'land' ? Math.min(20, 4 + d * 1.4) : 21;
      const k = Math.min(1, dt * (c.mode === 'land' ? 3.5 : 1.8));
      c.vx += ((dx / d) * spd - c.vx) * k;
      c.vy += ((dy / d) * spd - c.vy) * k;
      c.x += c.vx * dt; c.y += c.vy * dt;
      if (Math.abs(c.vx) > 1) c.face = c.vx > 0 ? 1 : -1;
      c.flap += dt;
      const period = c.mode === 'land' && d < 10 ? 0.5 : 0.13;
      if (c.flap > period) { c.flap = 0; c.wing ^= 1; }
      if (c.mode === 'land' && d < 0.9) perch(c, c.slot);
      else if (c.mode !== 'land' && d < 4) skyTarget(c);
    }
  }
  function drawCrows() {
    for (const c of crows) {
      if (c.state === 'perched') {
        const rows = c.peck > 0 && c.peck < 0.35 ? PECK : PERCH;
        sprite(rows, Math.round(c.x) - 3, Math.round(c.y) - 5 - (c.hop > 0 ? 1 : 0), c.face);
      } else {
        sprite(c.mode === 'land' && Math.hypot(c.tx - c.x, c.ty - c.y) < 4 ? WING_DOWN : c.wing ? WING_UP : WING_DOWN, Math.round(c.x) - 3, Math.round(c.y) - 2, c.face);
      }
    }
  }

  // ---------- train ----------
  const CAR = 24, GAP = 2, CARS = 4, LOCO = 33;
  function startTrain() {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const L = CARS * (CAR + GAP) + LOCO;
    train = { dir, L, x0: dir > 0 ? -L - 6 : W + 6, speed: rand(30, 38), puff: 0 };
  }
  function updateTrain(dt) {
    if (!train) {
      if (t >= nextTrain) startTrain();
      return;
    }
    train.x0 += train.dir * train.speed * dt;
    // Crows near the line get nervous as the train comes.
    for (const c of crows) {
      if (c.state !== 'perched' || c.scareAt != null) continue;
      const near = Math.min(Math.abs(c.x - train.x0), Math.abs(c.x - (train.x0 + train.L)));
      const inside = c.x > train.x0 && c.x < train.x0 + train.L;
      if (inside || near < (c.slot.kind === 'wire' ? 55 : 35)) c.scareAt = t + rand(0, 0.5);
    }
    if ((train.puff -= dt) <= 0) {
      train.puff = 0.09;
      const lx = CARS * (CAR + GAP) + 24;
      const x = train.dir > 0 ? train.x0 + lx : train.x0 + train.L - 1 - lx;
      smoke.push({ x, y: R - 17, vx: -train.dir * rand(2, 6), vy: -rand(5, 8), age: 0, life: rand(1.8, 2.8) });
    }
    if ((train.dir > 0 && train.x0 > W + 8) || (train.dir < 0 && train.x0 + train.L < -8)) {
      train = null;
      nextTrain = t + rand(22, 45);
    }
  }
  function drawTrain() {
    if (!train) return;
    const { dir, L } = train;
    const x0 = Math.round(train.x0);
    const P = (lx, y, c = INK) => px(dir > 0 ? x0 + lx : x0 + L - 1 - lx, y, c);
    const box = (lx, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) P(lx + i, y + j, c); };
    const wheel = (lx) => {
      const spin = Math.floor((train.x0 * dir) / 2) & 3;
      const ring = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
      ring.forEach(([i, j], k) => { if (k % 4 !== spin) P(lx + i, R - 2 + j); });
    };
    for (let i = 0; i < CARS; i++) {
      const lx = i * (CAR + GAP);
      box(lx, R - 13, CAR, 2, INK); // roof
      for (let j = R - 11; j <= R - 5; j++) for (let k = 0; k < CAR; k++) {
        const edge = k === 0 || k === CAR - 1 || j === R - 5;
        const win = j >= R - 10 && j <= R - 8 && k % 5 >= 2 && k % 5 <= 4 && k > 1 && k < CAR - 2;
        const X = dir > 0 ? x0 + lx + k : x0 + L - 1 - lx - k;
        if (edge || (!win && on(X, j, 0.5))) P(lx + k, j);
      }
      [3, 7, CAR - 8, CAR - 4].forEach((w) => wheel(lx + w));
      box(lx + CAR, R - 6, GAP, 1, INK); // coupler
    }
    const lx = CARS * (CAR + GAP);
    // cab
    box(lx - 1, R - 16, 11, 1, INK);
    for (let j = R - 15; j <= R - 5; j++) for (let k = 0; k < 9; k++) {
      const win = j >= R - 13 && j <= R - 11 && k >= 2 && k <= 6;
      if (!win) P(lx + k, j);
    }
    // boiler
    for (let j = R - 11; j <= R - 5; j++) for (let k = 9; k < 29; k++) {
      const X = dir > 0 ? x0 + lx + k : x0 + L - 1 - lx - k;
      const band = k === 14 || k === 21;
      if (j === R - 11 || j === R - 5 || band || k === 28 || on(X, j, 0.72)) P(lx + k, j);
    }
    box(lx + 16, R - 13, 3, 2, INK); // dome
    box(lx + 23, R - 15, 3, 4, INK); // chimney
    box(lx + 22, R - 16, 5, 1, INK);
    for (let j = 0; j < 4; j++) box(lx + 29 + j, R - 5 + j, 1, Math.max(1, 3 - j), INK); // cowcatcher
    box(lx + 29, R - 9, 2, 2, ACCENT); // headlight
    [4, 13, 19, 25].forEach((w) => wheel(lx + w));
    if (Math.floor(t * 4) % 2) P(lx + 32, R - 9, ACCENT); // headlight glint
  }
  function updateSmoke(dt, wind) {
    for (const s of smoke) { s.age += dt; s.x += (s.vx + wind * 2) * dt; s.y += s.vy * dt; s.vy *= 1 - dt * 0.6; }
    smoke = smoke.filter((s) => s.age < s.life);
  }
  function drawSmoke() {
    for (const s of smoke) { const a = s.age / s.life; disc(s.x, s.y, 1 + a * 4.5, 0.75 * (1 - a) + 0.05); }
  }

  // ---------- leaves ----------
  function dropLeaf(tr, burst) {
    if (!tr) return;
    const cand = tr.crown[Math.floor(Math.random() * tr.crown.length)];
    leaves.push({ x: tr.x + cand[0], y: G + cand[1], p: Math.random() * 6, landed: false, rest: rand(G + 2, H - 3), life: 0, vy: burst ? rand(3, 7) : rand(3.5, 6), accent: Math.random() < 0.08 });
  }
  function updateLeaves(dt, wind, windDir) {
    const rate = 0.35 + gust * 2.5;
    if (Math.random() < rate * dt) dropLeaf(tree);
    if (tree2 && Math.random() < rate * 0.4 * dt) dropLeaf(tree2);
    for (const l of leaves) {
      if (l.landed) { l.life -= dt; continue; }
      l.x += (wind * 4 * windDir + Math.sin(t * 2.6 + l.p) * 5) * dt;
      l.y += l.vy * dt;
      if (l.y >= l.rest) { l.y = l.rest; l.landed = true; l.life = rand(7, 14); }
    }
    leaves = leaves.filter((l) => !l.landed || l.life > 0);
    if (leaves.length > 70) leaves.splice(0, leaves.length - 70);
  }
  function drawLeaves(landed) {
    for (const l of leaves) {
      if (l.landed !== landed) continue;
      const c = l.accent ? ACCENT : INK;
      const X = Math.round(l.x), Y = Math.round(l.y);
      if (landed) { if (l.life > 1.5 || on(X, Y, l.life / 1.5)) px(X, Y, c); continue; }
      px(X, Y, c);
      if (Math.sin(t * 7 + l.p) > 0) px(X + 1, Y, c); else px(X, Y + 1, c);
    }
  }

  // ---------- static-ish layers ----------
  function drawTree(tr, sway) {
    if (!tr) return;
    const { x, scale } = tr;
    const g = G + 1;
    const trunkTop = Math.round(-22 * scale);
    for (let dy = 1; dy >= trunkTop; dy--) {
      const w = dy > -2 ? 5 : dy > -14 * scale ? 3 : 2;
      for (let i = 0; i < w; i++) px(x - Math.floor(w / 2) + i, g + dy);
    }
    line(x - 1, g - 15 * scale, x - 9 * scale, g - 23 * scale);
    line(x + 1, g - 12 * scale, x + 8 * scale, g - 22 * scale);
    if (scale === 1) { line(x + 2, g - 15, x + 24, g - 20); px(x + 24, g - 21); px(x + 19, g - 20); }
    for (const [dx, dy, shade, hr] of tr.crown) {
      const X = x + dx, Y = G + dy;
      if (on(X, Y, shade)) px(X + Math.round(sway * hr * scale), Y);
    }
  }
  function drawBackdrop() {
    // sun
    const sx = Math.round(W * 0.66), sy = 13;
    for (let y = sy - 7; y <= sy + 7; y++) for (let x = sx - 7; x <= sx + 7; x++) {
      const d = Math.hypot(x - sx, y - sy);
      if ((d <= 6.4 && on(x, y, 0.45)) || (d > 6.4 && d <= 7.2)) px(x, y);
    }
    for (const c of clouds) {
      const x = Math.round(c.x);
      for (let i = 0; i < c.w; i++) {
        const h = Math.round(3 * Math.sin((i / c.w) * Math.PI) + (i > c.w * 0.3 && i < c.w * 0.6 ? 2 : 0));
        for (let j = 0; j <= h; j++) {
          const X = (x + i) % (W + 40) - 20, Y = Math.round(c.y) - j;
          if (j === h || on(X, Y, 0.18)) px(X, Y, j === h ? INK : INK);
        }
        px((x + i) % (W + 40) - 20, Math.round(c.y) + 1);
      }
    }
    for (let x = 0; x < W; x++) {
      if (x % 2 === 0) px(x, hills[x]);
      for (let y = hills[x] + 1; y < G - 1; y++) if (on(x, y, 0.1 + (y - hills[x]) * 0.012)) px(x, y);
    }
    // poles and wire
    for (const p of poles) {
      line(p, G, p, G - 29);
      line(p - 4, G - 27, p + 4, G - 27);
      px(p - 3, G - 28); px(p + 3, G - 28);
    }
    for (let i = 0; i < poles.length - 1; i++) for (let x = poles[i]; x <= poles[i + 1]; x++) px(x, wireY(x));
  }
  function drawGround(wind) {
    for (let x = 0; x < W; x++) {
      px(x, R);
      if (x % 4 < 2) px(x, G);
      if (x % 2 === 0) px(x, G + 2);
    }
    for (let y = G + 3; y < H; y++) for (let x = 0; x < W; x++) if (on(x, y, 0.04 + ((y - G) / (H - G)) * 0.2)) px(x, y);
    for (const b of blades) {
      const off = Math.round(Math.sin(t * 2.1 + b.x * 0.13 + b.p * 0.2) * wind);
      for (let k = 0; k <= b.h; k++) {
        const top = k >= b.h - (b.h > 3 ? 1 : 0);
        px(b.x + (k === b.h ? off : top ? Math.round(off / 2) : 0), b.base - k);
      }
    }
  }

  // ---------- loop ----------
  function frame(dt) {
    t += dt;
    const near = train && Math.abs(train.x0 + train.L / 2 - tree.x) < 140 ? 1.4 : 0;
    gust += (near - gust) * Math.min(1, dt * 1.5);
    const breeze = 0.55 + 0.35 * Math.sin(t * 0.23) + 0.2 * Math.sin(t * 0.71);
    const wind = breeze + gust;
    const windDir = train && gust > 0.3 ? train.dir : 1;

    for (const c of clouds) c.x += c.v * dt;
    updateTrain(dt);
    updateCrows(dt);
    updateSmoke(dt, wind * windDir);
    updateLeaves(dt, wind, windDir);

    buf.fill(PAPER);
    drawBackdrop();
    const sway = Math.sin(t * 1.15) * wind * 1.1 * windDir;
    drawTree(tree2, sway);
    drawTree(tree, sway);
    drawTrain();
    drawSmoke();
    drawCrows();
    drawLeaves(false);
    drawGround(wind);
    drawLeaves(true);
    ctx.putImageData(img, 0, 0);
  }

  let last = 0, visible = true, raf = 0;
  function tick(ts) {
    raf = 0;
    if (!visible || document.hidden) { last = 0; return; }
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0.016;
    last = ts;
    frame(dt);
    raf = requestAnimationFrame(tick);
  }
  const wake = () => { if (!REDUCED && !raf && visible && !document.hidden) raf = requestAnimationFrame(tick); };

  layout();
  frame(0.016);
  if (REDUCED) return;

  new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); }).observe(host);
  document.addEventListener('visibilitychange', wake);
  let rw = host.clientWidth;
  new ResizeObserver(() => {
    if (Math.abs(host.clientWidth - rw) < S) return;
    rw = host.clientWidth;
    layout();
    frame(0.016);
  }).observe(host);
  canvas.addEventListener('click', () => {
    for (const c of crows) if (c.state === 'perched') c.scareAt = t + rand(0, 0.35);
    for (let i = 0; i < 10; i++) dropLeaf(tree, true);
    gust = Math.max(gust, 1);
  });
  wake();
}
