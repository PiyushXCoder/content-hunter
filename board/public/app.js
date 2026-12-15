// Content Hunter: live board for topics found by the content-hunt skill.
import { esc, safeUrl, clip, num, host, ago, md, sectionIndex, topicFacts, fmtN, fmtRatio, metricLine, ratioOf, GATE } from '/shared.js';
const $ = (s, el = document) => el.querySelector(s);
let TOKEN = $('meta[name="content-token"]').content;

// Authenticated request. The token changes when the server restarts: fetch the fresh one
// from our own page (same origin) and retry once.
async function api(path, opts = {}) {
  const go = () => fetch(path, { ...opts, headers: { ...(opts.headers || {}), 'x-content-token': TOKEN } });
  let r = await go();
  if (r.status === 403) {
    const html = await (await fetch('/', { cache: 'no-store' })).text();
    const m = html.match(/name="content-token" content="([a-f0-9]+)"/);
    if (m && m[1] !== TOKEN) { TOKEN = m[1]; r = await go(); }
  }
  return r;
}
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

const S = {
  topics: new Map(),
  signals: [],
  asks: [],
  runs: [],
  meta: { actions: {} },
  filter: 'all',
  format: 'all',
  sort: 'score',
  q: '',
  openId: null,
  cursor: -1,
  loaded: false,
  fresh: new Set(),
  noteSeen: new Map(),
  unread: 0,
};

const EVIDENCE = ['outlier', 'search', 'request', 'gap'];
const VERDICT_LABEL = { make: 'make it', research: 'research more', drop: 'drop' };
const STATUS_GLYPH = { new: 'N', researched: 'R', scripted: 'S', published: 'P', killed: 'K' };
const ACTION_LABELS = {
  investigate: 'Investigate deeper',
  outliers: 'Find outliers',
  audit: 'Audit existing videos',
  package: 'Titles & thumbnails',
  outline: 'Outline the video',
  challenge: 'Argue against it',
};
const ASK_STATE_LABEL = { sent: 'waiting', delivered: 'with Claude', claimed: 'with Claude', working: 'Claude working', done: 'done', failed: 'failed' };
const OPEN_ASK = new Set(['sent', 'delivered', 'claimed', 'working']);
const WAITING_ASK = new Set(['sent', 'delivered', 'claimed']);
const ordinal = (n) => `${n}${(n % 100 >= 11 && n % 100 <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')}`;
function queuePos() {
  const waiting = S.asks.filter((a) => WAITING_ASK.has(a.status)).sort((a, b) => (a.ts < b.ts ? -1 : 1));
  return new Map(waiting.map((a, i) => [a.id, i + 1]));
}
function askLabel(a, pos = queuePos()) {
  const retry = a.retries ? ` · retry ${a.retries}` : '';
  if (WAITING_ASK.has(a.status)) return `${ordinal(pos.get(a.id) || 1)} in queue${retry}`;
  return (ASK_STATE_LABEL[a.status] || a.status) + retry;
}

// ---------- utils ----------
const tag = (t, label = t) => `<span class="tag tag--${esc(t)}"><i></i>${esc(label)}</span>`;
const ratioBadge = (r) => (r == null ? '' : `<span class="ratio ${r >= 10 ? 'ratio--hot' : ''}" title="best outlier: views ÷ channel baseline">${esc(fmtRatio(r))}</span>`);
function bestQuote(p) {
  const outl = p.evidence.filter((e) => e.type === 'outlier').sort((a, b) => (ratioOf(b.metrics) ?? 0) - (ratioOf(a.metrics) ?? 0))[0];
  return (outl || p.evidence.find((e) => e.type === 'request') || p.evidence[0] || {}).quote || p.summary || '';
}
const asksFor = (id) => S.asks.filter((a) => a.topicId === id);

// ---------- data ----------
function visible() {
  const q = S.q.toLowerCase();
  let list = [...S.topics.values()]
    .filter((p) => (S.filter === 'all' ? true : p.status === S.filter))
    .filter((p) => (S.format === 'all' ? true : p.format === S.format));
  if (q) {
    list = list.filter((p) => [p.id, p.title, p.viewer, p.niche, p.angle, p.summary, ...p.evidence.map((e) => `${e.quote} ${e.org || ''}`)]
      .join(' ').toLowerCase().includes(q));
  }
  const created = (p) => p.created || p._mtime || '';
  list.sort((a, b) => (S.sort === 'score'
    ? (b.score.total ?? -1) - (a.score.total ?? -1) || created(b).localeCompare(created(a))
    : S.sort === 'outlier'
      ? (b.bestRatio ?? -1) - (a.bestRatio ?? -1) || (b.score.total ?? -1) - (a.score.total ?? -1)
      : created(b).localeCompare(created(a))));
  return list;
}

// ---------- render: stats ----------
function setStat(id, value) {
  const el = $(id);
  if (el.textContent === String(value)) return;
  el.textContent = value;
  if (S.loaded && !REDUCED) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
}
function renderStats() {
  const ps = [...S.topics.values()];
  setStat('#st-topics', ps.length);
  setStat('#st-signals', S.signals.length);
  setStat('#st-make', ps.filter((p) => (p.score.total ?? 0) >= 75 && p.status !== 'killed').length);
  setStat('#st-asks', S.asks.filter((a) => OPEN_ASK.has(a.status)).length);
  for (const b of document.querySelectorAll('#filters button')) {
    const f = b.dataset.filter;
    const n = f === 'all' ? ps.length : ps.filter((p) => p.status === f).length;
    const label = b.dataset.label || (b.dataset.label = b.textContent.trim());
    b.innerHTML = `${esc(label)}${n ? `<sup>${n}</sup>` : ''}`;
  }
  const runs = S.runs.length;
  $('#colophon-data').textContent = `data · ${S.meta.dataDir || 'topics'}/ · ${runs} hunt${runs === 1 ? '' : 's'} on file`;
  const live = S.runs.find((r) => r.live);
  const tr = $('#ticker-run');
  tr.textContent = live ? `hunting · ${live.name}` : S.runs[0] ? `last · ${S.runs[0].name}` : 'no hunt yet';
  tr.classList.toggle('is-live', !!live);
}

// ---------- render: records ----------
function recordHTML(p, i) {
  const total = p.score.total;
  const open = asksFor(p.id).filter((a) => OPEN_ASK.has(a.status));
  const chips = EVIDENCE.filter((t) => p.evidenceCounts?.[t]).map((t) => tag(t, `${t}${p.evidenceCounts[t] > 1 ? ` ×${p.evidenceCounts[t]}` : ''}`)).join('');
  let asking = '';
  if (open.length) {
    const pos = queuePos();
    const shown = open.find((a) => a.status === 'working') || open.slice().sort((a, b) => (pos.get(a.id) || 99) - (pos.get(b.id) || 99))[0];
    asking = `<span class="asking"><i></i>${esc(askLabel(shown, pos))}${open.length > 1 ? ` · ${open.length} open` : ''}</span>`;
  }
  return `<li class="record ${p.status === 'killed' ? 'is-killed' : ''} ${S.fresh.has(p.id) ? 'is-fresh' : ''} ${S.openId === p.id ? 'is-open' : ''} ${S.cursor === i ? 'is-cursor' : ''}" data-id="${esc(p.id)}" tabindex="0">
    <div class="record__index"><span class="record__num">${esc(num(p.id).padStart(2, '0'))}</span><span class="record__id">${esc(p.id)}</span></div>
    <div class="record__meta">
      <span class="record__viewer">${esc(p.viewer || '—')}</span>
      ${p.niche ? `<span class="record__niche">${esc(p.niche)}</span>` : ''}
      <span class="record__badges">${p.format ? `<span class="fmt">${esc(p.format)}</span>` : ''}<span class="status status--${esc(p.status)}">${esc(p.status)}</span></span>
    </div>
    <div class="record__body">
      <h3 class="record__title">${esc(p.title)}</h3>
      ${bestQuote(p) ? `<p class="record__quote">${esc(bestQuote(p))}</p>` : ''}
      <div class="record__chips">${ratioBadge(p.bestRatio)}${p.verdict?.call ? `<span class="tag tag--verdict-${esc(p.verdict.call)}">${esc(VERDICT_LABEL[p.verdict.call] || p.verdict.call)}</span>` : ''}${p.existing?.level ? `<span class="space space--${esc(p.existing.level)}">${esc(p.existing.level)}</span>` : ''}${chips}<span class="sources">${p.sourceCount} source${p.sourceCount === 1 ? '' : 's'} · ${esc(ago(p.updated || p.created || p._mtime))}</span>${asking}</div>
    </div>
    <div class="score band--${esc(p.score.band)}">
      <span class="score__num">${total == null ? '—' : total}<small>/100</small></span>
      <span class="score__bar"><span style="--w:${total ?? 0}%"></span></span>
      <span class="score__band">${esc(p.score.band)}</span>
    </div>
  </li>`;
}
function renderRecords() {
  const list = visible();
  $('#records').innerHTML = list.map(recordHTML).join('');
  $('#empty').hidden = S.topics.size > 0;
  if (S.fresh.size) setTimeout(() => S.fresh.clear(), 1500);
}

// ---------- render: dithered signal field ----------
// A heightfield of three ridges rendered at low resolution and thresholded with a 4×4 Bayer
// matrix, so every pixel is either ink or paper. The sun is the one accent.
const canvas = $('#field-canvas');
const ctx = canvas.getContext('2d');
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const CELL = 3; // css px per dither pixel
const INK = [17, 16, 14], PAPER = [244, 241, 234], ACCENT = [200, 90, 50];
let mouse = { x: 0.5, y: 0.5 };
const off = document.createElement('canvas');
const octx = off.getContext('2d');

function ridgeY(x, layer, w, h, shift = 0) {
  const t = x / w + shift;
  const seed = [1.3, 2.7, 4.1][layer];
  const base = h * [0.42, 0.58, 0.74][layer];
  const amp = h * [0.2, 0.16, 0.11][layer];
  const y = Math.sin(t * Math.PI * (2 + layer) + seed) * 0.5
    + Math.sin(t * Math.PI * (5.3 + layer * 1.7) + seed * 2) * 0.28
    + Math.sin(t * Math.PI * (11.7 + layer * 3) + seed * 3) * 0.12
    + Math.sin(t * Math.PI * 29 + seed * 5) * 0.05;
  return base - y * amp;
}
function fieldGeometry() {
  return { w: canvas.clientWidth, h: canvas.clientHeight, px: mouse.x - 0.5 };
}
function drawField() {
  const { w, h, px } = fieldGeometry();
  if (!w || !h) return;
  const gw = Math.ceil(w / CELL), gh = Math.ceil(h / CELL);
  if (off.width !== gw || off.height !== gh) { off.width = gw; off.height = gh; }
  const img = octx.createImageData(gw, gh);
  const d = img.data;
  const shifts = [-px * 0.03, -px * 0.015, 0];
  const sunX = w * (0.8 - px * 0.03), sunY = h * (0.26 - (mouse.y - 0.5) * 0.04), sunR = Math.min(44, h * 0.15);
  // precompute ridge heights per column
  const ridges = [0, 1, 2].map((k) => Float32Array.from({ length: gw }, (_, gx) => ridgeY(gx * CELL, k, w, h, shifts[k])));
  for (let gy = 0; gy < gh; gy++) {
    const y = gy * CELL;
    for (let gx = 0; gx < gw; gx++) {
      const x = gx * CELL;
      const th = BAYER[(gy & 3) * 4 + (gx & 3)];
      let cov = 0; // ink coverage 0..1
      let col = INK;
      // sky: faint grain near the horizon
      cov = Math.max(0, (y / h - 0.1)) * 0.1;
      // sun disc with a dithered rim
      const ds = Math.hypot(x - sunX, y - sunY);
      if (ds < sunR + 10) {
        const s = ds < sunR ? 0.9 : 0.9 * (1 - (ds - sunR) / 10) * 0.45;
        if (s > cov) { cov = s; col = ACCENT; }
      }
      // ridges, far to near; each one hides what is behind it, and fades into mist below its crest
      for (let k = 0; k < 3; k++) {
        const top = ridges[k][gx];
        if (y >= top) {
          const depth = (y - top) / (h - top + 1);
          const base = [0.22, 0.42, 0.78][k];
          const mist = k < 2 ? depth * 0.75 : depth * 0.35;
          cov = Math.max(0.02, base * (1 - mist) + (k === 2 ? 0.08 * Math.sin(x * 0.05) : 0));
          col = INK;
        }
      }
      const on = cov > th;
      const c = on ? col : PAPER;
      const o = (gy * gw + gx) * 4;
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    }
  }
  // crisp stepped contour on the near ridge
  for (let gx = 0; gx < gw; gx++) {
    const gy = Math.round(ridges[2][gx] / CELL);
    if (gy >= 0 && gy < gh) { const o = (gy * gw + gx) * 4; d[o] = INK[0]; d[o + 1] = INK[1]; d[o + 2] = INK[2]; }
  }
  octx.putImageData(img, 0, 0);
  const dpr = Math.min(2, devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(off, 0, 0, gw, gh, 0, 0, gw * CELL * dpr, gh * CELL * dpr);
}
let drawQueued = false;
function queueDraw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => { drawQueued = false; drawField(); });
}
const measureCtx = document.createElement('canvas').getContext('2d');
function labelWidth(t, title) {
  measureCtx.font = '700 11px "JetBrains Mono", monospace';
  const a = measureCtx.measureText(t).width + 12 + 7;
  measureCtx.font = '500 12px "Space Grotesk", sans-serif';
  return a + measureCtx.measureText(title).width + 9;
}
function renderMarkers() {
  const box = $('#markers');
  const { w, h } = fieldGeometry();
  const ps = [...S.topics.values()].sort((a, b) => (a.created || a._mtime || '').localeCompare(b.created || b._mtime || '') || a.id.localeCompare(b.id));
  const pad = Math.max(48, w * 0.05);
  const geo = new Map();
  ps.forEach((p, i) => {
    const x = Math.round(ps.length === 1 ? w * 0.42 : pad + (i / (ps.length - 1)) * (w - pad * 2 - 100));
    const y = Math.round(ridgeY(x, 2, w, h));
    const stem = Math.round(14 + ((p.score.total ?? 10) / 100) * h * 0.55);
    geo.set(p.id, { x, y, stem });
  });
  // Greedy label placement: highest scores first, skip any label that would collide.
  const labelled = new Map(); // id -> side
  // Marker heads are obstacles too, so a label never hides another marker.
  const boxes = [...geo.values()].map(({ x, y, stem }) => ({ l: x - 9, r: x + 9, t: y - stem - 3, b: y - stem + 14, stem: x }));
  for (const p of [...ps].sort((a, b) => (b.score.total ?? 0) - (a.score.total ?? 0))) {
    const { x, y, stem } = geo.get(p.id);
    const lw = labelWidth(`${p.id} · ${p.score.total ?? '—'}`, clip(p.title, 38));
    const top = y - stem - 4;
    // Try the preferred side first (left near the right edge), then the other one.
    const sides = x > w * 0.62 ? ['left', 'right'] : ['right', 'left'];
    for (const side of sides) {
      const left = side === 'left' ? x - 18 - lw : x + 18;
      const r = { l: left - 4, r: left + lw + 4, t: top - 2, b: top + 24 };
      if (r.l < 0 || r.r > w) continue;
      if (boxes.some((o) => o.stem !== x && r.l < o.r && r.r > o.l && r.t < o.b && r.b > o.t)) continue;
      boxes.push(r);
      labelled.set(p.id, side);
      break;
    }
  }
  const existing = new Map([...box.children].map((el) => [el.dataset.id, el]));
  ps.forEach((p) => {
    const { x, y, stem } = geo.get(p.id);
    let el = existing.get(p.id);
    if (!el) {
      el = document.createElement('button');
      el.dataset.id = p.id;
      el.innerHTML = '<span class="marker__label"></span>';
      box.appendChild(el);
    }
    existing.delete(p.id);
    el.className = `marker marker--${p.score.band} ${labelled.has(p.id) ? 'marker--labelled' : ''} ${(labelled.get(p.id) || (x > w * 0.62 ? 'left' : 'right')) === 'left' ? 'marker--left' : ''} ${S.openId === p.id ? 'is-active' : ''}`;
    el.style.setProperty('--x', `${x}px`);
    el.style.setProperty('--y', `${y - stem}px`);
    el.style.setProperty('--h', `${stem}px`);
    el.setAttribute('aria-label', `${p.id}: ${p.title}, score ${p.score.total ?? 'unscored'}`);
    $('.marker__label', el).innerHTML = `<b>${esc(p.id)} · ${p.score.total ?? '—'}</b>${esc(clip(p.title, 38))}`;
  });
  for (const el of existing.values()) el.remove();
}

// ---------- render: ticker ----------
const lane = $('#ticker-lane');
const track = $('#ticker-track');
const T = { offset: 0, last: 0, paused: false, speed: REDUCED ? 0 : 0.045 };
function signalEl(s, fresh) {
  const a = document.createElement(safeUrl(s.url) ? 'a' : 'span');
  a.className = `signal${fresh ? ' is-fresh' : ''}`;
  if (safeUrl(s.url)) { a.href = s.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  const type = EVIDENCE.includes(s.evidence) ? s.evidence : 'request';
  const r = ratioOf(s.metrics);
  a.innerHTML = `${tag(type)}${r != null ? `<span class="signal__m">${esc(fmtRatio(r))}</span>` : ''} “${esc(clip(s.quote, 140))}” <span class="micro">${esc(clip(s.org || s.who || host(s.url || ''), 36))}</span>`;
  return a;
}
let firstWidth = 0;
function fillTicker() {
  firstWidth = 0;
  if (!S.signals.length) {
    lane.innerHTML = '<span class="ticker__empty">Waiting for the first signal. Quotes and outliers appear here as Claude finds them.</span>';
    T.offset = 0;
    lane.style.transform = 'none';
    return;
  }
  if (lane.querySelector('.ticker__empty')) lane.innerHTML = '';
  if (!lane.children.length) S.signals.slice(-40).reverse().forEach((s) => lane.appendChild(signalEl(s)));
  let guard = 0;
  while (lane.scrollWidth < track.clientWidth * 2 && guard++ < 80) {
    lane.appendChild(signalEl(S.signals[guard % S.signals.length]));
  }
}
function pushSignal(s) {
  firstWidth = 0;
  if (lane.querySelector('.ticker__empty')) lane.innerHTML = '';
  const el = signalEl(s, true);
  const tw = track.clientWidth;
  const after = [...lane.children].find((c) => c.offsetLeft + T.offset > tw);
  lane.insertBefore(el, after || null);
  while (lane.children.length > 70) lane.lastElementChild === el ? lane.firstElementChild.remove() : lane.lastElementChild.remove();
  fillTicker();
}
// ~30 fps, only while visible. Widths are measured only when an item is recycled.
let tickerVisible = true;
new IntersectionObserver((entries) => { tickerVisible = entries[0].isIntersecting; }).observe(track);
function tickerFrame(ts) {
  requestAnimationFrame(tickerFrame);
  if (T.paused || !tickerVisible || document.hidden) { T.last = ts; return; }
  if (ts - T.last < 33) return;
  const dt = T.last ? Math.min(100, ts - T.last) : 33;
  T.last = ts;
  const first = lane.firstElementChild;
  if (!first || !first.classList.contains('signal')) return;
  if (!firstWidth) firstWidth = first.offsetWidth;
  T.offset -= T.speed * dt;
  if (-T.offset > firstWidth) {
    T.offset += firstWidth;
    lane.appendChild(first);
    first.classList.remove('is-fresh');
    firstWidth = lane.firstElementChild.offsetWidth;
  }
  lane.style.transform = `translate3d(${Math.round(T.offset)}px,0,0)`; // whole pixels: no blur
}
track.addEventListener('mouseenter', () => { T.paused = true; });
track.addEventListener('mouseleave', () => { T.paused = false; });

// ---------- drawer ----------
const drawer = $('#drawer');
const pips = (n) => `<span class="pips ${n >= 4 ? 'high' : ''}">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= n ? 'on' : ''}"></i>`).join('')}</span>`;
const gateHTML = (g) => `<ul class="gate">${GATE.map(([k, label]) => {
  const v = g[k];
  return `<li class="${v === true ? 'ok' : v === false ? 'no' : 'unk'}">${esc(label)}</li>`;
}).join('')}</ul>`;
const link = (u, label) => (safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>` : esc(label));

function drawerHTML(p) {
  const rows = p.score.rows || [];
  const asks = asksFor(p.id).slice().reverse();
  const notes = [...p.notes].reverse();
  const seenCount = S.noteSeen.get(p.id) ?? p.notes.length;
  const facts = topicFacts(p);
  const idx = sectionIndex(p);
  const pk = p.packaging || {};
  const sec = (key, extra, body) => {
    const it = idx.get(key);
    if (!it) return '';
    return `<section class="dsec" id="sec-${key}"><h3 data-n="${it.n}">${esc(it.title)}${extra ? `<span class="micro">${extra}</span>` : ''}</h3>${body}</section>`;
  };
  const counts = EVIDENCE.filter((t) => p.evidenceCounts?.[t]).map((t) => tag(t, `${t} ×${p.evidenceCounts[t]}`)).join('');
  return `<div class="drawer__inner">
    <div class="drawer__tools">
      <span class="eyebrow">${esc(p.id)} · ${esc(p.status)}${p.format ? ` · ${esc(p.format)}` : ''}</span>
      <button class="drawer__export" data-export title="Export this topic as a PDF">PDF ↓</button>
      <button class="drawer__close" data-close aria-label="Close">ESC ✕</button>
    </div>
    <header class="drawer__head">
      <span class="micro">filed ${esc(ago(p.created || p._mtime))}${p.updated ? ` · updated ${esc(ago(p.updated))}` : ''}</span>
      <h2 class="drawer__title">${esc(p.title)}</h2>
      <div class="drawer__sub">
        <span class="score band--${esc(p.score.band)}"><span class="score__num">${p.score.total ?? '—'}<small>/100</small></span><span class="score__band">${esc(p.score.band)}</span></span>
        ${ratioBadge(p.bestRatio)}${counts}
      </div>
    </header>
    ${p.verdict?.call ? `<div class="verdict verdict--${esc(p.verdict.call)}">
      <div class="verdict__call"><span class="micro">Verdict</span><b>${esc(VERDICT_LABEL[p.verdict.call] || p.verdict.call)}</b>${p.verdict.at ? `<span class="micro">${esc(ago(p.verdict.at))}</span>` : ''}</div>
      <div class="verdict__body"><p>${esc(p.verdict.reason || '')}</p>${p.verdict.next ? `<p class="verdict__next"><span class="micro">Next</span>${esc(p.verdict.next)}</p>` : ''}</div>
    </div>` : ''}

    <div class="ask" id="ask">
      <div class="ask__head micro"><span>Ask Claude</span><span>request → running session</span></div>
      <div class="ask__actions">${Object.entries(ACTION_LABELS).map(([k, l]) => {
        const queued = asks.some((a) => a.action === k && OPEN_ASK.has(a.status));
        return `<button data-action="${k}" ${queued ? 'disabled data-queued' : ''} title="${esc(queued ? 'Already queued for Claude' : S.meta.actions?.[k] || '')}">${esc(l)}${queued ? ' · queued' : ''}</button>`;
      }).join('')}</div>
      <div class="ask__row">
        <textarea id="ask-text" rows="2" placeholder="Or ask anything about this topic…  (Ctrl + Enter)"></textarea>
        <button class="ask__send" data-send>Send →</button>
      </div>
      <div class="ask__hint">If Claude is watching the board it picks this up straight away. If not, it gets the request with your next message in Claude Code.</div>
      ${asks.length ? `<ul class="ask__log">${asks.map((a) => `<li><span class="aid">${esc(a.id)}</span><span>${esc(a.question || ACTION_LABELS[a.action] || a.action)}${a.note ? ` <span class="micro">· ${esc(a.note)}</span>` : ''}</span><span class="astate astate--${esc(a.status)}">${esc(askLabel(a))}</span></li>`).join('')}</ul>` : ''}
    </div>

    ${sec('topic', '', `<dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`)}

    ${sec('packaging', 'before scripting', `
      ${pk.hook ? `<blockquote class="hook"><span class="micro">Hook · first 15 seconds</span>${esc(pk.hook)}</blockquote>` : ''}
      ${(pk.titles || []).length ? `<ol class="titles">${pk.titles.map((t) => `<li><span>${esc(t)}</span><span class="len ${String(t).length > 70 ? 'over' : ''}">${String(t).length}c</span></li>`).join('')}</ol>` : ''}
      ${(pk.thumbnails || []).length ? `<div class="thumbs">${pk.thumbnails.map((t, k) => `<div class="thumb"><div class="thumb__plate"><span>THUMB ${String.fromCharCode(65 + k)}</span></div><p>${esc(t)}</p></div>`).join('')}</div>` : ''}`)}

    ${sec('demand', 'estimate', p.demand ? `<p class="est">${esc(p.demand.summary)}</p>${(p.demand.inputs || []).length ? `<table class="grid"><thead><tr><th>Input</th><th>Value</th><th>Basis</th></tr></thead><tbody>${p.demand.inputs.map((i) => `<tr><td class="crit">${esc(i.name)}</td><td class="n">${esc(i.value)}</td><td class="w"><span class="basis basis--${esc(i.basis)}">${esc(i.basis)}</span>${safeUrl(i.source) ? ` ${link(i.source, `${host(i.source)} ↗`)}` : ''}</td></tr>`).join('')}</tbody></table>` : ''}` : '')}

    ${sec('existing', p.existing ? `<span class="space space--${esc(p.existing.level)}">${esc(p.existing.level)}</span>` : '', p.existing ? `${p.existing.summary ? `<p>${esc(p.existing.summary)}</p>` : ''}${(p.existing.videos || []).length ? `<table class="grid"><thead><tr><th>Video</th><th>Views</th><th>Subs</th><th>×</th><th>Age</th><th>What it misses</th></tr></thead><tbody>${p.existing.videos.map((v) => `<tr><td>${link(v.url, v.title)}<br><span class="micro">${esc(v.channel || host(v.url))}</span></td><td class="n">${esc(fmtN(v.views))}</td><td class="n">${esc(fmtN(v.subs))}</td><td class="n">${esc(fmtRatio(ratioOf(v)))}</td><td class="n">${esc(v.published || '')}</td><td class="why">${esc(v.gap || '')}</td></tr>`).join('')}</tbody></table>` : ''}` : '')}

    ${sec('outline', `${(p.outline || []).length} beats`, `<ol class="outline">${(p.outline || []).map((b) => `<li>${esc(b)}</li>`).join('')}</ol>`)}

    ${sec('questions', 'only the creator or viewers can answer', `<ol class="questions">${(p.open_questions || []).map((q) => `<li>${esc(q)}</li>`).join('')}</ol>`)}

    ${sec('evidence', `${p.sourceCount} source${p.sourceCount === 1 ? '' : 's'}`, `<ul class="evidence">${p.evidence.map((e) => `<li class="ev--${esc(EVIDENCE.includes(e.type) ? e.type : 'request')}"><div class="ev__body">
        <blockquote>“${esc(e.quote)}”</blockquote>
        ${metricLine(e.metrics) ? `<p class="metrics">${esc(metricLine(e.metrics))}</p>` : ''}
        <div class="src">${tag(EVIDENCE.includes(e.type) ? e.type : 'request')}${e.check ? `<span class="check check--${esc(e.check)}">${esc(e.check)}</span>` : ''}${e.flag ? `<span class="check check--flag">${esc(e.flag)}</span>` : ''}${e.org ? `<span>${esc(e.org)}</span>` : ''}${e.who ? `<span>${esc(e.who)}</span>` : ''}${e.date ? `<span>${esc(e.date)}</span>` : ''}${safeUrl(e.url) ? link(e.url, `${host(e.url)} ↗`) : ''}</div>
      </div></li>`).join('') || '<li><div class="ev__body">No evidence recorded.</div></li>'}</ul>`)}

    ${sec('scorecard', 'score × weight', `<table class="grid"><thead><tr><th>Criterion</th><th>Score</th><th>Wt</th><th>Why</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td class="crit">${esc(r.criterion)}${r.confidence ? `<span class="conf conf--${esc(r.confidence)}" title="confidence">${esc(r.confidence)}</span>` : ''}</td><td>${pips(r.score)}</td><td class="w">×${r.weight} = ${r.weighted}</td><td class="why">${esc(r.reason || '')}</td></tr>`).join('')}
        </tbody><tfoot><tr><td>Total</td><td></td><td colspan="2">${p.score.total ?? '—'} / 100 · ${esc(p.score.band)}</td></tr></tfoot></table>`)}

    ${sec('gate', '', gateHTML(p.gate))}

    ${sec('published', p.published?.date ? esc(p.published.date) : '', p.published ? `<p>${link(p.published.url, p.published.url)}</p>${(p.published.stats || []).length ? `<table class="grid"><thead><tr><th>At</th><th>Views</th><th>CTR</th><th>Avg view</th><th>Note</th></tr></thead><tbody>${p.published.stats.map((s) => `<tr><td class="w">${esc(s.at || '')}</td><td class="n">${esc(fmtN(s.views))}</td><td class="n">${esc(s.ctr ?? '')}</td><td class="n">${esc(s.avd ?? '')}</td><td class="why">${esc(s.note || '')}</td></tr>`).join('')}</tbody></table>` : ''}` : '')}

    ${sec('findings', `${notes.length} note${notes.length === 1 ? '' : 's'}`, `<ol class="notes">${notes.map((nt, k) => `<li class="note ${k < p.notes.length - seenCount ? 'is-fresh' : ''}">
        <div class="note__head"><h4>${esc(nt.title || 'Note')}</h4><span class="tag tag--plain">${esc(nt.kind || 'note')}</span>${nt.ask ? `<span class="micro">${esc(nt.ask)}</span>` : ''}<span class="micro">${esc(ago(nt.at))}</span></div>
        <div class="md">${md(nt.body)}</div></li>`).join('')}</ol>`)}

    <p class="micro file">file · ${esc(S.meta.dataDir || 'topics')}/${esc(p._file)}</p>
  </div>`;
}
function renderDrawer() {
  const p = S.topics.get(S.openId);
  if (!p) { closeDrawer(); return; }
  const ta = $('#ask-text', drawer);
  const keep = ta ? { v: ta.value, s: ta.selectionStart, e: ta.selectionEnd, f: document.activeElement === ta } : null;
  const scroll = drawer.scrollTop;
  drawer.innerHTML = drawerHTML(p);
  S.noteSeen.set(p.id, p.notes.length);
  drawer.scrollTop = scroll;
  const nta = $('#ask-text', drawer);
  if (keep && nta) {
    nta.value = keep.v;
    if (keep.f) { nta.focus(); nta.setSelectionRange(keep.s, keep.e); }
  }
}
function openDrawer(id) {
  if (!S.topics.has(id)) return;
  S.openId = id;
  S.noteSeen.set(id, S.topics.get(id).notes.length);
  renderDrawer();
  drawer.classList.add('is-open');
  drawer.setAttribute('aria-hidden', 'false');
  $('#scrim').hidden = false;
  drawer.scrollTop = 0;
  history.replaceState(null, '', `#${id}`);
  document.querySelectorAll('.record').forEach((el) => el.classList.toggle('is-open', el.dataset.id === id));
  renderMarkers();
  setTimeout(() => drawer.focus({ preventScroll: true }), 50);
}
function closeDrawer() {
  if (!S.openId) return;
  const id = S.openId;
  S.openId = null;
  drawer.classList.remove('is-open');
  drawer.setAttribute('aria-hidden', 'true');
  $('#scrim').hidden = true;
  history.replaceState(null, '', location.pathname);
  document.querySelectorAll('.record').forEach((el) => el.classList.remove('is-open'));
  renderMarkers();
  document.querySelector(`.record[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}

async function sendAsk(action, question = '') {
  const id = S.openId;
  if (!id) return;
  drawer.querySelectorAll('.ask button').forEach((b) => { b.disabled = true; });
  try {
    const r = await api('/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ topicId: id, action, question }),
    });
    if (r.status === 403) { toast('!', 'Request refused', 'Reload the page and try again.'); return; }
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    const ask = await r.json();
    const ta = $('#ask-text', drawer);
    if (ta && question) ta.value = '';
    if (ask.duplicate) toast('=', `Already queued · ${ask.id}`, `${askLabel(ask)}. Not sent again.`, id);
    else toast('→', `Sent to Claude · ${ask.id}`, question ? clip(question, 80) : ACTION_LABELS[action], id);
  } catch (e) {
    toast('!', 'Could not send', e.message);
  } finally {
    drawer.querySelectorAll('.ask button:not([data-queued])').forEach((b) => { b.disabled = false; });
  }
}

drawer.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) { closeDrawer(); return; }
  if (e.target.closest('[data-export]')) { exportPdf([S.openId]); return; }
  const act = e.target.closest('[data-action]');
  if (act) { sendAsk(act.dataset.action, ($('#ask-text', drawer)?.value || '').trim()); return; }
  if (e.target.closest('[data-send]')) {
    const q = ($('#ask-text', drawer)?.value || '').trim();
    if (q) sendAsk('ask', q); else $('#ask-text', drawer)?.focus();
  }
});
drawer.addEventListener('keydown', (e) => {
  if (e.target.id === 'ask-text' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    const q = e.target.value.trim();
    if (q) sendAsk('ask', q);
  }
});
$('#scrim').addEventListener('click', closeDrawer);

// ---------- PDF export ----------
let exporting = false;
async function exportPdf(ids) {
  if (exporting || !ids.length) return;
  exporting = true;
  const label = ids.length === 1 ? ids[0] : `${ids.length} topics`;
  toast('↓', `Preparing PDF · ${label}`, 'Rendering with headless Chrome…');
  try {
    const r = await api(`/api/export.pdf?ids=${ids.map(encodeURIComponent).join(',')}`);
    if (r.status === 501) {
      window.open(`/print?ids=${ids.join(',')}&auto=1`, '_blank', 'noopener');
      toast('↓', 'Use “Save as PDF”', 'No headless Chrome found, so the print dialog opened instead.');
      return;
    }
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    const name = (r.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'content-hunter.pdf';
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast('↓', 'PDF ready', name);
  } catch (e) {
    toast('!', 'Export failed', e.message);
  } finally {
    exporting = false;
  }
}
$('#export-all').addEventListener('click', () => exportPdf(visible().map((p) => p.id)));

// ---------- toasts ----------
function toast(glyph, title, text, openId) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<div class="toast__seal">${esc(glyph)}</div><div><b>${esc(title)}</b><span>${esc(text || '')}</span></div>`;
  if (openId) el.addEventListener('click', () => openDrawer(openId));
  $('#toasts').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 200); }, 5200);
  while ($('#toasts').children.length > 4) $('#toasts').firstElementChild.remove();
}

// ---------- full render ----------
function renderAll() {
  renderStats();
  renderRecords();
  queueDraw();
  renderMarkers();
  if (S.openId) renderDrawer();
}

// ---------- events from the page ----------
$('#records').addEventListener('click', (e) => {
  const rec = e.target.closest('.record');
  if (rec) openDrawer(rec.dataset.id);
});
$('#records').addEventListener('keydown', (e) => {
  const rec = e.target.closest('.record');
  if (rec && e.key === 'Enter') openDrawer(rec.dataset.id);
});
$('#markers').addEventListener('click', (e) => {
  const m = e.target.closest('.marker');
  if (m) openDrawer(m.dataset.id);
});
$('#filters').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  S.filter = b.dataset.filter;
  S.cursor = -1;
  document.querySelectorAll('#filters button').forEach((x) => x.classList.toggle('is-active', x === b));
  renderRecords();
});
$('#format').addEventListener('change', (e) => { S.format = e.target.value; S.cursor = -1; renderRecords(); });
const SORTS = ['score', 'outlier', 'newest'];
$('#sort').addEventListener('click', () => {
  S.sort = SORTS[(SORTS.indexOf(S.sort) + 1) % SORTS.length];
  $('#sort').innerHTML = `Sort · <b>${S.sort}</b>`;
  renderRecords();
});
$('#search').addEventListener('input', (e) => { S.q = e.target.value; S.cursor = -1; renderRecords(); });

document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (e.key === 'Escape') {
    if (typing) document.activeElement.blur();
    else closeDrawer();
    return;
  }
  if (typing) return;
  if (e.key === '/') { e.preventDefault(); $('#search').focus(); return; }
  if (S.openId) return;
  const list = visible();
  if (e.key === 'j' || e.key === 'k') {
    S.cursor = Math.max(0, Math.min(list.length - 1, S.cursor + (e.key === 'j' ? 1 : -1)));
    renderRecords();
    document.querySelectorAll('.record')[S.cursor]?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter' && list[S.cursor]) {
    openDrawer(list[S.cursor].id);
  }
});

window.addEventListener('resize', () => { queueDraw(); renderMarkers(); fillTicker(); });
$('.field__stage').addEventListener('mousemove', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  mouse = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  if (!REDUCED) queueDraw();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { S.unread = 0; document.title = 'Content Hunter'; }
});

// ---------- live connection ----------
function flashLive() {
  const el = $('#live');
  el.classList.add('is-flash');
  clearTimeout(flashLive.t);
  flashLive.t = setTimeout(() => el.classList.remove('is-flash'), 160);
}
function setLive(state) {
  const el = $('#live');
  el.dataset.state = state;
  $('#live-label').textContent = { live: 'LIVE', offline: 'RECONNECTING', connecting: 'CONNECTING' }[state];
}
async function loadState() {
  const r = await fetch('/api/state', { cache: 'no-store' });
  const st = await r.json();
  S.topics = new Map(st.topics.map((p) => [p.id, p]));
  S.signals = st.signals;
  S.asks = st.asks;
  S.runs = st.runs;
  S.meta = st.meta;
  if (st.meta.demo) {
    const eb = $('#hero-eyebrow');
    eb.textContent = 'Demo data · illustrative examples, not real evidence';
    eb.style.color = 'var(--accent)';
    $('#brand-ed').textContent = 'DEMO · NOT REAL EVIDENCE';
  }
  lane.innerHTML = '';
  fillTicker();
  renderAll();
}
function connect() {
  const es = new EventSource('/api/events');
  let wasDown = false;
  es.onopen = () => {
    setLive('live');
    if (wasDown) { wasDown = false; loadState(); }
  };
  es.onerror = () => { setLive('offline'); wasDown = true; };
  es.addEventListener('topic', (e) => {
    flashLive();
    const p = JSON.parse(e.data);
    const isNew = !S.topics.has(p.id);
    S.topics.set(p.id, p);
    if (isNew) {
      S.fresh.add(p.id);
      toast(STATUS_GLYPH.new, `New topic filed · ${p.id}`, clip(p.title, 90), p.id);
      if (document.hidden) { S.unread++; document.title = `(${S.unread}) Content Hunter`; }
    }
    renderStats();
    renderRecords();
    renderMarkers();
    if (S.openId === p.id) renderDrawer();
  });
  es.addEventListener('topic-removed', (e) => {
    const { id } = JSON.parse(e.data);
    S.topics.delete(id);
    if (S.openId === id) closeDrawer();
    renderAll();
  });
  es.addEventListener('signal', (e) => {
    flashLive();
    const s = JSON.parse(e.data);
    S.signals.push(s);
    if (S.signals.length > 1000) S.signals = S.signals.slice(-800);
    pushSignal(s);
    renderStats();
  });
  es.addEventListener('runs', (e) => { S.runs = JSON.parse(e.data); renderStats(); });
  es.addEventListener('inbox', (e) => {
    flashLive();
    const prev = new Map(S.asks.map((a) => [a.id, a.status]));
    S.asks = JSON.parse(e.data);
    for (const a of S.asks) {
      const before = prev.get(a.id);
      if (before && before !== a.status) {
        if (a.status === 'working') toast('…', `Claude is on it · ${a.id}`, clip(a.title, 80), a.topicId);
        if (a.status === 'done') toast('✓', `Claude finished · ${a.id}`, a.note || clip(a.title, 80), a.topicId);
        if (a.status === 'failed') toast('!', `Claude could not finish · ${a.id}`, a.note || '', a.topicId);
      }
    }
    renderStats();
    renderRecords();
    if (S.openId) renderDrawer();
  });
}

(async function boot() {
  try {
    await loadState();
  } catch {
    setLive('offline');
  }
  S.loaded = true;
  $('#records').classList.add('intro');
  setTimeout(() => $('#records').classList.remove('intro'), 1200);
  connect();
  document.fonts?.ready.then(() => { renderMarkers(); fillTicker(); });
  requestAnimationFrame(tickerFrame);
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash && S.topics.has(hash)) openDrawer(hash);
})();
