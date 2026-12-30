// Shared helpers for the board page and the print/PDF view.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : null);
export const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
export const num = (id) => (String(id).match(/\d+/) || ['0'])[0].replace(/^0+(?=\d{2})/, '');
export const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
export const fmtN = (n) => {
  n = Number(n);
  if (!Number.isFinite(n)) return '—';
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.round(n));
};
export const fmtRatio = (r) => (r == null ? '' : `${r >= 10 ? Math.round(r) : r}×`);
export function ago(ts) {
  const d = (Date.now() - Date.parse(ts)) / 1000;
  if (!isFinite(d)) return '';
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
export function ratioOf(m) {
  if (!m || typeof m !== 'object') return null;
  if (typeof m.ratio === 'number') return m.ratio;
  const v = Number(m.views), b = Number(m.channel_median) || Number(m.subs);
  return v > 0 && b > 0 ? Math.round((v / b) * 10) / 10 : null;
}
// One-line metrics for an evidence item or signal: "38× subs · 412k views · 3mo".
export function metricLine(m) {
  if (!m || typeof m !== 'object') return '';
  const r = ratioOf(m);
  const parts = [];
  if (r != null) parts.push(`${fmtRatio(r)} ${m.ratio_basis === 'median' || (m.channel_median && !m.ratio_basis) ? 'median' : 'subs'}`);
  if (m.views != null) parts.push(`${fmtN(m.views)} views`);
  if (m.subs != null) parts.push(`${fmtN(m.subs)} subs`);
  if (m.age_days != null) parts.push(m.age_days >= 60 ? `${Math.round(m.age_days / 30.4)}mo old` : `${m.age_days}d old`);
  if (m.monthly != null) parts.push(`${fmtN(m.monthly)}/mo`);
  if (m.upvotes != null) parts.push(`${fmtN(m.upvotes)} upvotes`);
  if (m.likes != null) parts.push(`${fmtN(m.likes)} likes`);
  return parts.join(' · ');
}

// Tiny markdown renderer for notes. Input is escaped first; links must be http(s).
export function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (m, t, u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`)
    .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, (m, pre, u) => `${pre}<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
}
export function md(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  let out = '';
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) {
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out += `<pre><code>${esc(buf.join('\n'))}</code></pre>`;
    } else if (/^#{1,6}\s/.test(l)) {
      const n = Math.min(4, l.match(/^#+/)[0].length);
      out += `<h${n}>${inline(l.replace(/^#+\s*/, ''))}</h${n}>`;
      i++;
    } else if (/^>\s?/.test(l)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      out += `<blockquote>${inline(buf.join(' '))}</blockquote>`;
    } else if (/^\s*[-*]\s+/.test(l)) {
      out += '<ul>';
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) out += `<li>${inline(lines[i++].replace(/^\s*[-*]\s+/, ''))}</li>`;
      out += '</ul>';
    } else if (/^\s*\d+[.)]\s+/.test(l)) {
      out += '<ol>';
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) out += `<li>${inline(lines[i++].replace(/^\s*\d+[.)]\s+/, ''))}</li>`;
      out += '</ol>';
    } else if (/^\|.*\|\s*$/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = rows.filter((r) => !/^\|[\s:|-]+\|$/.test(r.trim()));
      out += '<table>';
      body.forEach((r, k) => {
        const tag = k === 0 && rows.length > 1 && /^\|[\s:|-]+\|$/.test((rows[1] || '').trim()) ? 'th' : 'td';
        out += `<tr>${cells(r).map((c) => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`;
      });
      out += '</table>';
    } else if (!l.trim()) {
      i++;
    } else {
      const buf = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|>|```|\s*[-*]\s+|\s*\d+[.)]\s+|\|)/.test(lines[i])) buf.push(lines[i++]);
      out += `<p>${inline(buf.join(' '))}</p>`;
    }
  }
  return out;
}

// ---------- one section list for the board drawer and the PDF ----------
// Both number sections from this list, skipping the ones a topic does not have,
// so the board and the PDF always show the same sections in the same order.
export const SECTIONS = [
  ['topic', 'The topic'],
  ['opportunity', 'Opportunity'],
  ['packaging', 'Packaging'],
  ['demand', 'Expected views'],
  ['existing', 'Existing videos'],
  ['outline', 'Outline'],
  ['questions', 'Open questions'],
  ['evidence', 'Evidence'],
  ['scorecard', 'Scorecard'],
  ['gate', 'Gate'],
  ['published', 'Published'],
  ['findings', 'Findings'],
];

export const GATE = [
  ['profile', 'Fits creator profile'],
  ['specific_viewer', 'A specific viewer wants it'],
  ['can_make', 'Makeable with current capacity'],
  ['fresh_angle', 'Has an angle the top videos lack'],
];

export function topicFacts(p) {
  return [['Viewer', p.viewer], ['When they look', p.trigger], ['Niche', p.niche], ['Format', p.format], ['Angle', p.angle],
    ['Summary', p.summary], ['Why now', p.why_now], ['Case against', p.precheck?.against],
    ['Expected views', p.precheck?.expected_views != null ? `≈ ${fmtN(p.precheck.expected_views)} in 28 days (pre-check)` : null], ['Next step', p.next_step]].filter(([, v]) => v);
}

// ---------- opportunity: rising demand over thin supply ----------
const rowScore = (p, ...names) => {
  for (const n of names) {
    const r = (p.score?.rows || []).find((x) => String(x.criterion || '').toLowerCase() === n);
    if (r && Number.isFinite(Number(r.score))) return Number(r.score);
  }
  return null;
};
const TREND_FROM = { rising: 4, spike: 4, steady: 3, falling: 1 };
const COMP_FROM = { empty: 5, thin: 4, open: 5, moderate: 3, contested: 3, crowded: 1 };

// trend: 1–5 (5 = rising fast) · competition: 1–5 (5 = nobody has made it) · demand: weighted 1–5 index
// of trend, outliers, search and requests. null when the topic has no evidence for it.
export function opportunity(p) {
  const trend = rowScore(p, 'trend momentum') ?? TREND_FROM[p.trend?.direction] ?? rowScore(p, 'shelf life');
  const competition = rowScore(p, 'low competition') ?? COMP_FROM[p.competition?.level] ?? rowScore(p, 'gap in existing videos', 'gap') ?? COMP_FROM[p.existing?.level] ?? null;
  const parts = [[trend, 4], [rowScore(p, 'proven demand'), 3], [rowScore(p, 'search pull'), 2], [rowScore(p, 'viewer want'), 2]].filter(([v]) => v != null);
  const w = parts.reduce((a, [, k]) => a + k, 0);
  const demand = w ? parts.reduce((a, [v, k]) => a + v * k, 0) / w : null;
  return { trend, competition, demand, sweet: demand != null && competition != null && demand >= 3.6 && competition >= 4 };
}
export const trendLabel = (v) => (v == null ? null : v >= 4 ? 'rising' : v >= 3 ? 'steady' : 'flat');
export const competitionLabel = (v) => (v == null ? null : v >= 5 ? 'no competition' : v >= 4 ? 'few videos' : v >= 3 ? 'some competition' : 'crowded');

// The facts shown in the Opportunity section (board drawer and PDF).
export function opportunityFacts(p) {
  const t = p.trend || {}, c = p.competition || {};
  const age = c.top10_median_age_days != null ? (c.top10_median_age_days >= 365 ? `${(c.top10_median_age_days / 365).toFixed(1)} years` : `${c.top10_median_age_days} days`) : null;
  return [
    ['Trend', [t.direction, t.summary].filter(Boolean).join(' · ')],
    ...(t.inputs || []).map((i) => [i.name, i.value, i.source]),
    ['Competition', [c.level, c.summary].filter(Boolean).join(' · ')],
    ['Searched', c.query ? `"${c.query}"${c.checked ? ` on ${c.checked}` : ''}${c.results ? ` · top ${c.results} results` : ''}` : null],
    ['New videos', c.recent_12m != null ? `${c.recent_12m} in the last 12 months${c.recent_90d != null ? ` · ${c.recent_90d} in the last 90 days` : ''}` : null],
    ['Top 10', [c.top10_big_channels != null ? `${c.top10_big_channels} from 1M+ channels` : null, age ? `median age ${age}` : null].filter(Boolean).join(' · ')],
    ['Breakouts', c.small_channel_outliers != null ? `${c.small_channel_outliers} small channel${c.small_channel_outliers === 1 ? '' : 's'} (<50k) at 3×+ in the top 10` : null],
  ].filter(([, v]) => v);
}

// key -> { n: '01', title } for every section this topic has, in order.
export function sectionIndex(p) {
  const pk = p.packaging || {};
  const has = {
    topic: topicFacts(p).length > 0,
    opportunity: !!(p.trend || p.competition),
    packaging: !!(pk.hook || (pk.titles || []).length || (pk.thumbnails || []).length),
    demand: !!p.demand?.summary,
    existing: !!p.existing?.level,
    outline: (p.outline || []).length > 0,
    questions: (p.open_questions || []).length > 0,
    evidence: true,
    scorecard: (p.score?.rows || []).length > 0,
    gate: true,
    published: !!p.published?.url,
    findings: (p.notes || []).length > 0,
  };
  const out = new Map();
  for (const [key, title] of SECTIONS) {
    if (has[key]) out.set(key, { n: String(out.size + 1).padStart(2, '0'), title });
  }
  return out;
}
