// Print / PDF view: /print?ids=T-001,T-003 (or no ids for every topic). &auto=1 opens the print dialog.
import { esc, safeUrl, host, md, sectionIndex, topicFacts, fmtN, fmtRatio, ratioOf, metricLine, GATE } from '/shared.js';
import { opportunityFacts } from '/shared.js';

const params = new URLSearchParams(location.search);
const wanted = (params.get('ids') || '').split(',').map((s) => s.trim()).filter(Boolean);
const fmtDate = (ts) => { const d = new Date(ts); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
const pips = (n) => `<span class="pips">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= n ? 'on' : ''}"></i>`).join('')}</span>`;
const tag = (t, label = t) => `<span class="tag tag--${esc(t)}"><i></i>${esc(label)}</span>`;
const EVIDENCE = ['outlier', 'search', 'request', 'gap'];

const scoreBlock = (p) => `<div class="score band--${esc(p.score.band)}"><span class="score__num">${p.score.total ?? '—'}</span><span class="score__of">/100</span><span class="score__band">${esc(p.score.band)}</span></div>`;

function cover(topics, meta) {
  const ranked = [...topics].sort((a, b) => (b.score.total ?? -1) - (a.score.total ?? -1));
  return `<section class="cover">
    <div class="plate"></div>
    <p class="eyebrow">Content Hunter · Topic report${meta.demo ? ' · demo data, not real evidence' : ''}</p>
    <h1>Videos worth<br/><em>making</em>.</h1>
    <p class="lede">${topics.length} topic${topics.length === 1 ? '' : 's'} backed by outlier videos, searches, viewer requests and gaps, each scored against the creator profile in <code>criteria.md</code> (max 100: 75+ make it, 55–74 keep in the pipeline, below 55 drop).</p>
    <dl class="cover__meta">
      <div><dt>Generated</dt><dd>${esc(fmtDate(new Date()))}</dd></div>
      <div><dt>Topics</dt><dd>${topics.length}</dd></div>
      <div><dt>Sources cited</dt><dd>${new Set(topics.flatMap((p) => p.evidence.map((e) => e.url))).size}</dd></div>
    </dl>
    <table class="grid toc">
      <thead><tr><th>ID</th><th>Topic</th><th>Viewer</th><th>Format</th><th>Status</th><th class="r">Best ×</th><th class="r">Score</th></tr></thead>
      <tbody>${ranked.map((p) => `<tr><td class="mono">${esc(p.id)}</td><td>${esc(p.title)}</td><td class="muted">${esc(p.viewer || '')}</td><td class="mono">${esc(p.format || '')}</td><td class="mono">${esc(p.status)}</td><td class="r mono">${esc(fmtRatio(p.bestRatio))}</td><td class="r"><b class="band--${esc(p.score.band)}">${p.score.total ?? '—'}</b></td></tr>`).join('')}</tbody>
    </table>
  </section>`;
}

function topicPage(p) {
  const facts = topicFacts(p);
  const idx = sectionIndex(p);
  const pk = p.packaging || {};
  const h = (key, extra = '') => { const it = idx.get(key); return it ? `<h3><span>${it.n}</span>${esc(it.title)}${extra ? ` <small class="mono muted">${extra}</small>` : ''}</h3>` : ''; };
  const counts = EVIDENCE.filter((t) => p.evidenceCounts?.[t]);
  return `<article class="topic">
    <header class="topic__head">
      <div class="topic__titles">
        <p class="eyebrow">${esc(p.id)} · ${esc(p.status)}${p.format ? ` · ${esc(p.format)}` : ''} · filed ${esc(fmtDate(p.created || p._mtime))}${p.updated ? ` · updated ${esc(fmtDate(p.updated))}` : ''}</p>
        <h2>${esc(p.title)}</h2>
        <p class="tags">${p.bestRatio != null ? `<span class="ratio">${esc(fmtRatio(p.bestRatio))}</span>` : ''}${counts.map((t) => tag(t, `${t} ×${p.evidenceCounts[t]}`)).join('')}<span class="mono muted">${p.sourceCount} source${p.sourceCount === 1 ? '' : 's'}</span></p>
      </div>
      ${scoreBlock(p)}
    </header>

    ${p.verdict?.call ? `<div class="verdict verdict--${esc(p.verdict.call)}"><p class="call">${esc({ make: 'Make it', research: 'Research more', drop: 'Drop' }[p.verdict.call])}</p><div><p>${esc(p.verdict.reason || '')}</p>${p.verdict.next ? `<p><b>Next:</b> ${esc(p.verdict.next)}</p>` : ''}</div></div>` : ''}

    ${facts.length ? `${h('topic')}<dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}

    ${idx.has('opportunity') ? `${h('opportunity', 'rising demand · thin supply')}<dl class="facts">${opportunityFacts(p).map(([k, v, src]) => `<dt>${esc(k)}</dt><dd>${esc(v)}${src ? ` <span class="mono muted">${esc(host(src))}</span>` : ''}</dd>`).join('')}</dl>` : ''}

    ${idx.has('packaging') ? `${h('packaging', 'before scripting')}
      ${pk.hook ? `<blockquote class="hook"><span class="mono muted">HOOK</span> ${esc(pk.hook)}</blockquote>` : ''}
      ${(pk.titles || []).length ? `<ol class="titles">${pk.titles.map((t) => `<li>${esc(t)} <span class="mono muted">${String(t).length}c</span></li>`).join('')}</ol>` : ''}
      ${(pk.thumbnails || []).length ? `<ol class="thumbs" type="A">${pk.thumbnails.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}` : ''}

    ${p.demand?.summary ? `${h('demand', 'estimate')}<p class="est">${esc(p.demand.summary)}</p>${(p.demand.inputs || []).length ? `<table class="grid"><thead><tr><th>Input</th><th>Value</th><th>Basis</th></tr></thead><tbody>${p.demand.inputs.map((i) => `<tr><td class="crit">${esc(i.name)}</td><td class="mono">${esc(i.value)}</td><td class="mono">${esc(i.basis || '')}${safeUrl(i.source) ? ` · ${esc(host(i.source))}` : ''}</td></tr>`).join('')}</tbody></table>` : ''}` : ''}

    ${p.existing?.level ? `${h('existing', `${esc(p.existing.level)} space`)}${p.existing.summary ? `<p>${esc(p.existing.summary)}</p>` : ''}${(p.existing.videos || []).length ? `<table class="grid"><thead><tr><th>Video</th><th class="r">Views</th><th class="r">Subs</th><th class="r">×</th><th>Published</th><th>What it misses</th></tr></thead><tbody>${p.existing.videos.map((v) => `<tr><td class="crit">${esc(v.title)}<br/><span class="mono muted">${esc(v.channel || host(v.url || ''))}</span></td><td class="r mono">${esc(fmtN(v.views))}</td><td class="r mono">${esc(fmtN(v.subs))}</td><td class="r mono">${esc(fmtRatio(ratioOf(v)))}</td><td class="mono">${esc(v.published || '')}</td><td class="why">${esc(v.gap || '')}</td></tr>`).join('')}</tbody></table>` : ''}` : ''}

    ${(p.outline || []).length ? `${h('outline', `${p.outline.length} beats`)}<ol class="outline">${p.outline.map((b) => `<li>${esc(b)}</li>`).join('')}</ol>` : ''}

    ${(p.open_questions || []).length ? `${h('questions')}<ol class="questions">${p.open_questions.map((q) => `<li>${esc(q)}</li>`).join('')}</ol>` : ''}

    ${h('evidence', `${p.sourceCount} source${p.sourceCount === 1 ? '' : 's'}`)}
    <ol class="evidence">${p.evidence.map((e) => `<li class="ev--${esc(EVIDENCE.includes(e.type) ? e.type : 'request')}">
      <blockquote>“${esc(e.quote)}”</blockquote>
      ${metricLine(e.metrics) ? `<p class="metrics mono">${esc(metricLine(e.metrics))}</p>` : ''}
      <p class="src">${tag(EVIDENCE.includes(e.type) ? e.type : 'request')}${e.check ? `<span class="tag">${esc(e.check)}</span>` : ''}${e.flag ? `<span class="tag">${esc(e.flag)}</span>` : ''} ${[e.org, e.who, e.date].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join(' · ')}${safeUrl(e.url) ? `<br/><a href="${esc(e.url)}">${esc(e.url)}</a>` : ''}</p>
    </li>`).join('')}</ol>

    ${p.score.rows?.length ? `${h('scorecard', 'score × weight')}
    <table class="grid"><thead><tr><th>Criterion</th><th>Score</th><th>Weight</th><th>Why</th></tr></thead><tbody>
      ${p.score.rows.map((r) => `<tr><td class="crit">${esc(r.criterion)}${r.confidence ? ` <span class="mono muted">${esc(r.confidence)}</span>` : ''}</td><td>${pips(r.score)}</td><td class="mono">×${r.weight} = ${r.weighted}</td><td class="why">${r.capped ? `<b>Capped from ${r.claimed}: ${esc(r.capped)}.</b> ` : ''}${esc(r.reason || '')}</td></tr>`).join('')}
      <tr class="total"><td>Total</td><td></td><td colspan="2">${p.score.total ?? '—'} / 100 · ${esc(p.score.band)}</td></tr>
    </tbody></table>` : ''}

    ${h('gate')}
    <ul class="gate">${GATE.map(([k, l]) => { const v = p.gate?.[k]; return `<li class="${v === true ? 'ok' : v === false ? 'no' : 'unk'}">${esc(l)}${v == null ? ' <span class="muted">(needs you)</span>' : ''}</li>`; }).join('')}</ul>

    ${p.published?.url ? `${h('published', esc(p.published.date || ''))}<p><a href="${esc(p.published.url)}">${esc(p.published.url)}</a></p>${(p.published.stats || []).length ? `<table class="grid"><thead><tr><th>At</th><th class="r">Views</th><th class="r">CTR</th><th class="r">Avg view</th><th>Note</th></tr></thead><tbody>${p.published.stats.map((s) => `<tr><td class="mono">${esc(s.at || '')}</td><td class="r mono">${esc(fmtN(s.views))}</td><td class="r mono">${esc(s.ctr ?? '')}</td><td class="r mono">${esc(s.avd ?? '')}</td><td class="why">${esc(s.note || '')}</td></tr>`).join('')}</tbody></table>` : ''}` : ''}

    ${p.notes?.length ? `${h('findings', `${p.notes.length} note${p.notes.length === 1 ? '' : 's'}`)}${[...p.notes].reverse().map((n) => `<section class="note">
      <p class="note__head"><b>${esc(n.title || 'Note')}</b> <span class="tag">${esc(n.kind || 'note')}</span> <span class="mono muted">${esc(fmtDate(n.at))}${n.ask ? ` · ${esc(n.ask)}` : ''}</span></p>
      <div class="md">${md(n.body)}</div></section>`).join('')}` : ''}
    <p class="file mono muted">${esc(p._file || '')}</p>
  </article>`;
}

(async function render() {
  const st = await (await fetch('/api/state', { cache: 'no-store' })).json();
  let topics = st.topics;
  if (wanted.length) topics = wanted.map((id) => topics.find((p) => p.id === id)).filter(Boolean);
  else topics = [...topics].sort((a, b) => (b.score.total ?? -1) - (a.score.total ?? -1));
  const root = document.getElementById('report');
  if (!topics.length) { root.innerHTML = '<p class="loading">No topics to export.</p>'; return; }
  document.title = topics.length === 1 ? `${topics[0].id} · ${topics[0].title}` : `Content Hunter · ${topics.length} topics`;
  root.innerHTML = (topics.length > 1 ? cover(topics, st.meta) : '') + topics.map(topicPage).join('');
  for (const a of root.querySelectorAll('a[href^="http"]')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  await document.fonts?.ready;
  document.body.dataset.ready = '1';
  if (params.get('auto') === '1') setTimeout(() => window.print(), 300);
})();
