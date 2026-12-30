// Content Hunter: live board for topics found by the content-hunt skill.
import { mountScene } from './scene.js';
import { mountHeadArt } from './headart.js';
import { esc, safeUrl, clip, num, host, ago, md, sectionIndex, topicFacts, fmtN, fmtRatio, metricLine, ratioOf, GATE, opportunity, opportunityFacts, trendLabel, competitionLabel } from '/shared.js';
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
  const outl = p.evidence.filter((e) => e.type === 'outlier' && (e.fit ? e.fit === 'direct' : !e.flag)).sort((a, b) => (ratioOf(b.metrics) ?? 0) - (ratioOf(a.metrics) ?? 0))[0];
  return (outl || p.evidence.find((e) => e.type === 'request') || p.evidence[0] || {}).quote || p.summary || '';
}
// A "make" from the hunt is only a guess until the topic has been pre-checked.
const verdictLabel = (p) => (p.score.provisional && p.verdict.call === 'make' ? 'Looks good · check first' : VERDICT_LABEL[p.verdict.call] || p.verdict.call);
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
  const alive = ps.filter((p) => p.status !== 'killed');
  setStat('#st-make', alive.filter((p) => p.score.band === 'make').length);
  setStat('#st-pipeline', alive.filter((p) => p.score.band === 'pipeline').length);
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
  const tr = $('#run-state');
  tr.textContent = live ? `hunting · ${live.name} · ${live.count} signals` : S.runs[0] ? `last hunt · ${S.runs[0].name}` : 'no hunt yet';
  tr.classList.toggle('is-live', !!live);
  $('#feed-run').textContent = live ? 'live' : S.signals.length ? `${S.signals.length} total` : '—';
}

// ---------- opportunity chips: is it rising, and how many people have made it? ----------
function oppChips(p) {
  const o = opportunity(p);
  const out = [];
  if (o.sweet) out.push('<span class="opp opp--sweet" title="Rising demand, few videos: make it before the gap closes">sweet spot</span>');
  if (o.trend != null) out.push(`<span class="opp opp--trend-${o.trend >= 4 ? 'up' : o.trend >= 3 ? 'flat' : 'down'}" title="Trend momentum ${o.trend}/5">${esc(trendLabel(o.trend))}</span>`);
  if (o.competition != null) out.push(`<span class="opp opp--comp-${o.competition >= 4 ? 'low' : o.competition >= 3 ? 'mid' : 'high'}" title="Low competition ${o.competition}/5${p.competition?.recent_12m != null ? ` · ${p.competition.recent_12m} videos in the last 12 months` : ''}">${esc(competitionLabel(o.competition))}</span>`);
  return out.join('');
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
    <div class="record__body">
      <h3 class="record__title">${esc(p.title)}</h3>
      <div class="record__line">${p.viewer ? `<span>${esc(p.viewer)}</span>` : ''}${p.format ? `<span class="fmt">${esc(p.format)}</span>` : ''}<span class="status status--${esc(p.status)}">${esc(p.status)}</span>${p.niche ? `<span class="micro">${esc(p.niche)}</span>` : ''}</div>
      ${bestQuote(p) ? `<p class="record__quote">${esc(bestQuote(p))}</p>` : ''}
      <div class="record__chips">${p.score.provisional ? '<span class="opp opp--provisional" title="Not pre-checked: nobody has looked for reasons against it yet">unchecked</span>' : ''}${oppChips(p)}${ratioBadge(p.bestRatio)}${p.verdict?.call ? `<span class="tag tag--verdict-${esc(p.score.provisional && p.verdict.call === 'make' ? 'research' : p.verdict.call)}">${esc(verdictLabel(p))}</span>` : ''}${chips}<span class="sources">${p.sourceCount} source${p.sourceCount === 1 ? '' : 's'} · ${esc(ago(p.updated || p.created || p._mtime))}</span>${asking}</div>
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
  $('#nomatch').hidden = !S.topics.size || list.length > 0;
  if (!S.topics.size) renderOnboard();
  if (S.fresh.size) setTimeout(() => S.fresh.clear(), 1500);
}

// ---------- render: opportunity map ----------
// y = demand (trend momentum, outliers, search and requests, 1–5), x = competition, from
// "nobody has made it" on the left to "crowded" on the right. The sweet spot (demand ≥ 3.6,
// competition ≥ 4: rising and thin) is the accent-dithered corner top-left.
const pct = (v) => `${(v * 100).toFixed(2)}%`;
const hash = (str) => { let h = 0; for (const ch of String(str)) h = (h * 31 + ch.charCodeAt(0)) | 0; return h; };
const mapX = (comp) => (5 - comp) / 4; // 5 (empty) → 0, 1 (crowded) → 1
const mapY = (dem) => 1 - (dem - 1) / 4; // 5 → top
function renderMap() {
  const plot = $('#map-plot');
  const ps = [...S.topics.values()];
  const placed = ps.map((p) => ({ p, o: opportunity(p) })).filter(({ o }) => o.demand != null && o.competition != null);
  const unplaced = ps.length - placed.length;
  const xs = mapX(4), ys = mapY(3.6);
  let html = `
    <div class="map__zone map__zone--make" style="left:0;top:0;width:${pct(xs)};height:${pct(ys)}"></div>
    <div class="map__zone map__zone--drop" style="left:${pct(mapX(2.5))};right:0;top:${pct(mapY(2.5))};bottom:0"></div>
    <div class="map__rule map__rule--h" style="top:${pct(ys)}"></div>
    <div class="map__rule map__rule--v" style="left:${pct(xs)}"></div>
    <span class="map__corner map__corner--tl">rising · few videos</span>
    <span class="map__corner map__corner--br">flat · crowded</span>
    ${[[5, 'high'], [3, ''], [1, 'low']].map(([v, l]) => `<span class="map__tick map__tick--y" style="top:${pct(mapY(v))}">${l}</span>`).join('')}
    ${[[5, 'none', 'start'], [3, 'some', ''], [1, 'crowded', 'end']].map(([v, l, k]) => `<span class="map__tick map__tick--x ${k ? `map__tick--${k}` : ''}" style="left:${pct(mapX(v))}">${l}</span>`).join('')}`;
  if (!ps.length) html += '<div class="map__empty"><span>Topics land here by demand and competition. Top-left is the best: rising, and few people have made it.</span></div>';
  else if (!placed.length) html += '<div class="map__empty"><span>No topic has trend and competition scores yet.</span></div>';
  // Spread topics that share a cell a little, deterministically.
  const pos = new Map(placed.map(({ p, o }) => {
    const h = hash(p.id);
    const jx = ((h & 255) / 255 - 0.5) * 0.07, jy = (((h >> 8) & 255) / 255 - 0.5) * 0.07;
    return [p.id, { x: Math.min(0.97, Math.max(0.03, mapX(o.competition) + jx)), y: Math.min(0.97, Math.max(0.03, mapY(o.demand) + jy)) }];
  }));
  const w = plot.clientWidth || 300, h = plot.clientHeight || 220;
  const boxes = [];
  const labelled = new Map();
  for (const { p } of [...placed].sort((a, b) => (b.p.score.total ?? 0) - (a.p.score.total ?? 0)).slice(0, 7)) {
    const { x: fx, y: fy } = pos.get(p.id);
    const x = fx * w, y = fy * h, lw = p.id.length * 6.5 + 14;
    for (const side of x > w * 0.6 ? ['left', 'right'] : ['right', 'left']) {
      const l = side === 'right' ? x + 10 : x - 10 - lw;
      const r = { l, r: l + lw, t: y - 8, b: y + 8 };
      if (r.l < -30 || r.r > w + 4) continue;
      if (boxes.some((o) => r.l < o.r && r.r > o.l && r.t < o.b && r.b > o.t)) continue;
      boxes.push(r);
      labelled.set(p.id, side);
      break;
    }
  }
  html += placed.map(({ p, o }) => {
    const band = p.status === 'killed' ? 'killed' : p.score.band;
    const side = labelled.get(p.id);
    const { x, y } = pos.get(p.id);
    return `<button class="pt pt--${esc(band)} ${side ? 'pt--labelled' : ''} ${side === 'left' ? 'pt--left' : ''} ${S.openId === p.id ? 'is-active' : ''}" data-id="${esc(p.id)}"
      style="left:${pct(x)};top:${pct(y)}"
      aria-label="${esc(`${p.id}: ${p.title}. Demand ${o.demand.toFixed(1)} of 5, ${competitionLabel(o.competition)}, score ${p.score.total ?? 'unscored'}`)}"
      title="${esc(`${p.id} · score ${p.score.total ?? '—'}\n${p.title}\ndemand ${o.demand.toFixed(1)}/5 · ${trendLabel(o.trend) || 'trend unknown'} · ${competitionLabel(o.competition)}`)}"><span class="pt__label">${esc(p.id)}</span></button>`;
  }).join('');
  plot.innerHTML = html;
  $('#map-note').textContent = unplaced ? `${unplaced} not plotted (no trend or competition score)` : '';
}

// ---------- render: pipeline ----------
const PIPE = ['new', 'researched', 'scripted', 'published', 'killed'];
function renderPipeline() {
  const ps = [...S.topics.values()];
  const counts = Object.fromEntries(PIPE.map((k) => [k, ps.filter((p) => p.status === k).length]));
  $('#pipe-total').textContent = `${ps.length} topic${ps.length === 1 ? '' : 's'}`;
  $('#pipe').innerHTML = `<div class="pipe__bar" aria-hidden="true">${PIPE.filter((k) => counts[k]).map((k) => `<span class="st--${k}" style="flex:${counts[k]}" title="${k}: ${counts[k]}"></span>`).join('')}</div>
    <ul class="pipe__rows">${PIPE.map((k) => `<li><button data-filter="${k}" class="${S.filter === k ? 'is-active' : ''}"><i class="st--${k}"></i>${k}<b>${counts[k]}</b></button></li>`).join('')}</ul>`;
}
$('#pipe').addEventListener('click', (e) => {
  const b = e.target.closest('[data-filter]');
  if (b) setFilter(S.filter === b.dataset.filter ? 'all' : b.dataset.filter);
});

// ---------- render: live signals feed ----------
const feed = $('#feed');
function feedItem(s, fresh) {
  const type = EVIDENCE.includes(s.evidence) ? s.evidence : 'request';
  const r = ratioOf(s.metrics);
  const inner = `<div class="feed__top">${tag(type)}${r != null ? `<span class="ratio ${r >= 10 ? 'ratio--hot' : ''}">${esc(fmtRatio(r))}</span>` : ''}<span class="feed__meta">${esc(ago(s.ts))}</span></div>
    <p class="feed__q">${esc(s.quote)}</p>
    <div class="feed__meta">${esc(clip(s.org || s.who || host(s.url || ''), 40))}${metricLine(s.metrics) ? ` · ${esc(metricLine(s.metrics))}` : ''}</div>`;
  return `<li class="${fresh ? 'is-fresh' : ''}">${safeUrl(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : `<div class="feed__item">${inner}</div>`}</li>`;
}
function renderFeed() {
  if (!S.signals.length) {
    feed.innerHTML = '<li class="feed__empty">Waiting for the first signal. Outliers, searches, requests and gaps appear here the moment Claude finds them.</li>';
    return;
  }
  feed.innerHTML = S.signals.slice(-60).reverse().map((s) => feedItem(s)).join('');
}
function pushSignal(s) {
  if (feed.querySelector('.feed__empty')) feed.innerHTML = '';
  feed.insertAdjacentHTML('afterbegin', feedItem(s, true));
  while (feed.children.length > 60) feed.lastElementChild.remove();
}

// ---------- render: getting started (empty board) ----------
function renderOnboard() {
  const c = S.meta.criteria || { state: 'missing', blank: [] };
  const profileDone = c.state === 'complete';
  const hunting = S.runs.some((r) => r.live) || S.signals.length > 0;
  const cmd = (text) => `<div class="cmd"><code>${esc(text)}</code><button class="btn" data-copy="${esc(text)}">Copy</button></div>`;
  const stateLabel = profileDone ? 'done' : c.state === 'incomplete' ? `${c.blank.length} blank` : 'not started';
  $('#empty').innerHTML = `
    <div class="onboard__head"><h2>No topics yet.</h2><br><p>Three steps in Claude Code, and topics start landing here as they're scored.</p></div>
    <ol class="steps">
      <li class="step ${profileDone ? 'is-done' : 'is-next'}"><span class="step__n"></span><div>
        <h3>Fill in your creator profile <span class="state">${esc(stateLabel)}</span></h3>
        <p>${profileDone ? 'Your edge, niche, viewer and capacity are set in <code>criteria.md</code>. Run it again any time to update them.' : `Claude asks about your edge, niche, viewer and capacity. Until then "My edge" scores 1 on every topic${c.state === 'incomplete' ? ` (blank: ${esc(c.blank.slice(0, 4).join(', '))}${c.blank.length > 4 ? '…' : ''})` : ''}.`}</p>
        ${cmd('/fill-criteria')}</div></li>
      <li class="step ${hunting ? 'is-done' : profileDone ? 'is-next' : ''}"><span class="step__n"></span><div>
        <h3>Plan a hunt</h3>
        <p>Claude turns your niche into searches across YouTube outliers, autocomplete, Reddit and comments, filed as tickets. For a narrow niche, use <code>/content-hunt find topics in &lt;niche&gt;</code> to do it in one go.</p>
        ${cmd('/content-hunt plan <your niche>')}</div></li>
      <li class="step ${hunting ? 'is-next' : ''}"><span class="step__n"></span><div>
        <h3>Paste the /goal line Claude prints</h3>
        <p>Claude works through every search ticket, streams signals into the feed on the right, then scores and files each topic here.</p></div></li>
    </ol>
    <div class="onboard__foot">Just looking? Preview with sample topics: <code>node board/cli.mjs stop && node board/cli.mjs start --demo</code></div>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Select ↑'; }
  setTimeout(() => { b.textContent = 'Copy'; }, 1400);
});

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
        ${p.score.provisional ? '<span class="opp opp--provisional">unchecked</span>' : ''}${ratioBadge(p.bestRatio)}${counts}
      </div>
    </header>
    ${p.verdict?.call ? `<div class="verdict verdict--${esc(p.verdict.call)}">
      <div class="verdict__call"><span class="micro">Verdict</span><b>${esc(verdictLabel(p))}</b>${p.verdict.at ? `<span class="micro">${esc(ago(p.verdict.at))}</span>` : ''}</div>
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

    ${sec('opportunity', (() => { const o = opportunity(p); return [o.trend != null ? `<span class="opp opp--trend-${o.trend >= 4 ? 'up' : o.trend >= 3 ? 'flat' : 'down'}">${esc(trendLabel(o.trend))}</span>` : '', o.competition != null ? `<span class="opp opp--comp-${o.competition >= 4 ? 'low' : o.competition >= 3 ? 'mid' : 'high'}">${esc(competitionLabel(o.competition))}</span>` : ''].join(' '); })(), opportunityFacts(p).length ? `<dl class="facts">${opportunityFacts(p).map(([k, v, src]) => `<dt>${esc(k)}</dt><dd>${esc(v)}${safeUrl(src) ? ` ${link(src, `${host(src)} ↗`)}` : ''}</dd>`).join('')}</dl>` : '')}
    ${sec('demand', 'estimate', p.demand ? `<p class="est">${esc(p.demand.summary)}</p>${(p.demand.inputs || []).length ? `<table class="grid"><thead><tr><th>Input</th><th>Value</th><th>Basis</th></tr></thead><tbody>${p.demand.inputs.map((i) => `<tr><td class="crit">${esc(i.name)}</td><td class="n">${esc(i.value)}</td><td class="w"><span class="basis basis--${esc(i.basis)}">${esc(i.basis)}</span>${safeUrl(i.source) ? ` ${link(i.source, `${host(i.source)} ↗`)}` : ''}</td></tr>`).join('')}</tbody></table>` : ''}` : '')}

    ${sec('existing', p.existing ? `<span class="space space--${esc(p.existing.level)}">${esc(p.existing.level)}</span>` : '', p.existing ? `${p.existing.summary ? `<p>${esc(p.existing.summary)}</p>` : ''}${(p.existing.videos || []).length ? `<table class="grid"><thead><tr><th>Video</th><th>Views</th><th>Subs</th><th>×</th><th>Age</th><th>What it misses</th></tr></thead><tbody>${p.existing.videos.map((v) => `<tr><td>${link(v.url, v.title)}<br><span class="micro">${esc(v.channel || host(v.url))}</span></td><td class="n">${esc(fmtN(v.views))}</td><td class="n">${esc(fmtN(v.subs))}</td><td class="n">${esc(fmtRatio(ratioOf(v)))}</td><td class="n">${esc(v.published || '')}</td><td class="why">${esc(v.gap || '')}</td></tr>`).join('')}</tbody></table>` : ''}` : '')}

    ${sec('outline', `${(p.outline || []).length} beats`, `<ol class="outline">${(p.outline || []).map((b) => `<li>${esc(b)}</li>`).join('')}</ol>`)}

    ${sec('questions', 'only the creator or viewers can answer', `<ol class="questions">${(p.open_questions || []).map((q) => `<li>${esc(q)}</li>`).join('')}</ol>`)}

    ${sec('evidence', `${p.sourceCount} source${p.sourceCount === 1 ? '' : 's'}`, `<ul class="evidence">${p.evidence.map((e) => `<li class="ev--${esc(EVIDENCE.includes(e.type) ? e.type : 'request')}"><div class="ev__body">
        <blockquote>“${esc(e.quote)}”</blockquote>
        ${metricLine(e.metrics) ? `<p class="metrics">${esc(metricLine(e.metrics))}</p>` : ''}
        <div class="src">${tag(EVIDENCE.includes(e.type) ? e.type : 'request')}${e.check ? `<span class="check check--${esc(e.check)}">${esc(e.check)}</span>` : ''}${e.fit && e.fit !== 'direct' ? `<span class="check check--flag">${esc(e.fit)}: not counted</span>` : ''}${e.flag ? `<span class="check check--flag">${esc(e.flag)}</span>` : ''}${e.org ? `<span>${esc(e.org)}</span>` : ''}${e.who ? `<span>${esc(e.who)}</span>` : ''}${e.date ? `<span>${esc(e.date)}</span>` : ''}${safeUrl(e.url) ? link(e.url, `${host(e.url)} ↗`) : ''}</div>
      </div></li>`).join('') || '<li><div class="ev__body">No evidence recorded.</div></li>'}</ul>`)}

    ${sec('scorecard', 'score × weight', `<table class="grid"><thead><tr><th>Criterion</th><th>Score</th><th>Wt</th><th>Why</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td class="crit">${esc(r.criterion)}${r.confidence ? `<span class="conf conf--${esc(r.confidence)}" title="confidence">${esc(r.confidence)}</span>` : ''}</td><td>${pips(r.score)}</td><td class="w">×${r.weight} = ${r.weighted}</td><td class="why">${r.capped ? `<b>Capped from ${r.claimed}: ${esc(r.capped)}.</b> ` : ''}${esc(r.reason || '')}</td></tr>`).join('')}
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
  renderMap();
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
  renderMap();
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
  renderMap();
  renderPipeline();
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
function setFilter(f) {
  S.filter = f;
  S.cursor = -1;
  document.querySelectorAll('#filters button').forEach((x) => x.classList.toggle('is-active', x.dataset.filter === f));
  renderRecords();
  renderPipeline();
}
$('#filters').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) setFilter(b.dataset.filter);
});
$('#map-plot').addEventListener('click', (e) => {
  const m = e.target.closest('.pt');
  if (m) openDrawer(m.dataset.id);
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

window.addEventListener('resize', () => { renderMap(); });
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
  renderFeed();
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
    renderMap();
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
    if (!S.topics.size) renderOnboard();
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
  document.fonts?.ready.then(() => renderMap());
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash && S.topics.has(hash)) openDrawer(hash);
})();

mountScene($('#scene'));
mountHeadArt($('#headart'));
const headart = $('#headart');
const underNav = () => headart.classList.toggle('is-under', window.scrollY > 4);
window.addEventListener('scroll', underNav, { passive: true });
underNav();
