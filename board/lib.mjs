// Shared helpers for the content board server and CLI. No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { spawn } from 'node:child_process';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let DATA = process.env.CONTENT_DATA ? path.resolve(process.env.CONTENT_DATA) : path.join(ROOT, 'topics');
export function setDataDir(d) { DATA = path.resolve(d); }

export function paths() {
  return {
    dir: DATA,
    runs: path.join(DATA, 'runs'),
    inbox: path.join(DATA, 'inbox.jsonl'),
    board: path.join(DATA, '.board.json'),
    log: path.join(DATA, '.board.log'),
  };
}

// Scorecard weights (criteria.md, Part 3). They add up to 20, so the maximum is 100.
// Weights from criteria.md Part 3. The scorecard is built around one question: is demand rising
// while few people are making videos on it? The last block keeps old topic files scoring.
export const WEIGHTS = {
  'trend momentum': 4,
  'proven demand': 3,
  'low competition': 4,
  'search pull': 2,
  'viewer want': 2,
  'my edge': 2,
  'producibility': 1,
  'packaging': 1,
  'shelf life': 1,
  // older scorecard
  'gap in existing videos': 2,
  'gap': 2,
  'series potential': 2,
  'monetization': 1,
};

export const STATUSES = ['new', 'researched', 'scripted', 'published', 'killed'];
export const EVIDENCE_TYPES = ['outlier', 'search', 'request', 'gap'];
export const FORMATS = ['long', 'short', 'series', 'live'];

export const ACTIONS = {
  investigate: 'Investigate deeper (follow the skill\'s 10-step protocol): audit every evidence item, pin down the viewer and the moment they search, measure demand with an expected-views estimate, audit the top existing videos, counter-evidence, fresh evidence, packaging, re-score with confidence, open questions, and a verdict.',
  outliers: 'Find more outlier videos on this topic: videos that beat their channel\'s size by 3x or more in the last 2 years. Add them as evidence with metrics.',
  audit: 'Audit the existing videos: the top 8-12 results for the topic\'s searches, with views, channel size, age, outlier ratio and what each one misses. Rate the space open, contested or crowded.',
  package: 'Package the topic before anything is scripted: 5-8 title options, 3 thumbnail concepts, and the first 15 seconds (the hook). Base them on what the outliers did.',
  outline: 'Outline the video: the promise, the hook, 4-7 beats with the retention device for each, the payoff and the next-video link. Fit it to the creator\'s format and capacity.',
  challenge: 'Argue against this topic: the strongest reasons not to make it. Re-score honestly.',
  ask: 'Answer the user\'s question about this topic.',
};

export function readJSON(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

export function writeJSONAtomic(file, obj) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

export function readJsonl(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* skip a bad or half-written line */ }
  }
  return out;
}

export function appendJsonl(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(obj) + '\n');
}

export function topicFiles(dir = paths().dir) {
  try { return fs.readdirSync(dir).filter((f) => /^T-\d+.*\.json$/.test(f)).sort(); } catch { return []; }
}

export function findTopicFile(id, dir = paths().dir) {
  for (const f of topicFiles(dir)) {
    const data = readJSON(path.join(dir, f));
    if (data && data.id === id) return path.join(dir, f);
  }
  const byName = topicFiles(dir).find((f) => f === `${id}.json` || f.startsWith(`${id}-`));
  return byName ? path.join(dir, byName) : null;
}

export function nextTopicId(dir = paths().dir) {
  let max = 0;
  for (const f of topicFiles(dir)) {
    const m = f.match(/^T-(\d+)/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `T-${String(max + 1).padStart(3, '0')}`;
}

export function band(total) {
  if (total == null) return 'unscored';
  if (total >= 75) return 'make';
  if (total >= 55) return 'pipeline';
  return 'drop';
}

// Outlier ratio: views divided by the channel baseline (median views if known, else subscribers).
export function outlierRatio(m) {
  if (!m || typeof m !== 'object') return null;
  if (typeof m.ratio === 'number' && isFinite(m.ratio)) return m.ratio;
  const views = Number(m.views);
  const base = Number(m.channel_median) || Number(m.subs);
  if (!(views > 0) || !(base > 0)) return null;
  return Math.round((views / base) * 10) / 10;
}

// ---------- Evidence caps ----------
// A score can't be higher than its evidence supports (criteria.md, Part 3 "Evidence caps"). The hunt
// tends to score the hopeful reading of a signal; without caps the first honest look (Investigate
// deeper) is what brings the score down.
export const EVIDENCE_FITS = ['direct', 'adjacent', 'promotional', 'off'];
const MAX_AGE_DAYS = 730;
const MIN_OUTLIER_VIEWS = 10000;

// Does this item speak for this topic? Files without `fit` fall back to: nobody flagged a problem with it.
export const countsForTopic = (e) => (e.fit ? e.fit === 'direct' : !e.flag);

// Age is read against the day the topic was last checked, so a score doesn't drift as the file gets older.
function ageAt(e, ref) {
  const t = Date.parse(e.date);
  return Number.isFinite(t) && Number.isFinite(ref) ? (ref - t) / 86400000 : null;
}

export function provenOutliers(topic) {
  const ref = refDate(topic);
  return (topic.evidence || []).filter((e) => {
    const age = ageAt(e, ref);
    return e.type === 'outlier' && e.check === 'verified' && countsForTopic(e)
      && (outlierRatio(e.metrics) ?? 0) >= 3 && Number(e.metrics?.views) >= MIN_OUTLIER_VIEWS
      && age != null && age <= MAX_AGE_DAYS;
  });
}
const refDate = (t) => Date.parse(t.precheck?.at || t.verdict?.at || t.updated || t.created || new Date().toISOString());

// Highest score each criterion may have, with the reason. Criteria that aren't listed have no cap.
export function evidenceCaps(topic) {
  const caps = {};
  const n = provenOutliers(topic).length;
  if (n < 2) caps['proven demand'] = { max: n ? 4 : 3, why: `${n || 'no'} verified on-topic outlier${n ? '' : 's'} (≥3×, 10k+ views, last 2 years)` };

  const dir = topic.trend?.direction;
  const inputs = (topic.trend?.inputs || []).filter((i) => i.source).length;
  if (dir === 'falling') caps['trend momentum'] = { max: 2, why: 'measured trend is falling' };
  else if (dir !== 'rising') caps['trend momentum'] = { max: 3, why: dir ? `measured trend is ${dir}, not rising` : 'no measured trend' };
  else if (inputs < 2) caps['trend momentum'] = { max: inputs ? 4 : 3, why: `rising, but backed by ${inputs || 'no'} sourced measurement${inputs === 1 ? '' : 's'}` };

  const c = topic.competition;
  if (!c?.checked) caps['low competition'] = { max: 3, why: 'no yt competition run' };
  else if (c.suggested_score >= 1 && c.suggested_score < 5) caps['low competition'] = { max: c.suggested_score, why: `yt competition suggests ${c.suggested_score}` };

  const ref = refDate(topic);
  const asks = (topic.evidence || []).filter((e) => {
    const age = ageAt(e, ref);
    return ['request', 'gap'].includes(e.type) && (e.fit ? e.fit === 'direct' : true) && age != null && age <= MAX_AGE_DAYS;
  }).length;
  if (asks < 2) caps['viewer want'] = { max: 4, why: `${asks || 'no'} dated ask${asks === 1 ? '' : 's'} from the last 2 years` };
  return caps;
}

// Filed straight from the hunt, with nobody having argued against it yet.
export const isProvisional = (t) => (t.status || 'new') === 'new' && !t.precheck;

// Fill defaults and recompute derived fields so the page never trusts a hand-typed total.
export function normalizeTopic(raw, file) {
  const p = { ...raw };
  p.id = typeof p.id === 'string' && p.id ? p.id : (file.match(/^T-\d+/) || [file])[0];
  p.title = p.title || '(untitled topic)';
  p.status = STATUSES.includes(p.status) ? p.status : 'new';
  p.format = FORMATS.includes(p.format) ? p.format : (p.format ? String(p.format) : null);
  p.evidence = Array.isArray(p.evidence) ? p.evidence : [];
  p.notes = Array.isArray(p.notes) ? p.notes : [];
  p.gate = p.gate && typeof p.gate === 'object' ? p.gate : {};
  const score = p.score && typeof p.score === 'object' ? { ...p.score } : {};
  const rows = Array.isArray(score.rows) ? score.rows : [];
  const caps = evidenceCaps(p);
  score.rows = rows.map((r) => {
    const weight = Number(r.weight ?? WEIGHTS[String(r.criterion || '').toLowerCase()] ?? 1);
    const claimed = Math.max(0, Math.min(5, Number(r.score) || 0));
    const cap = caps[String(r.criterion || '').toLowerCase()];
    const s = cap ? Math.min(claimed, cap.max) : claimed;
    return { ...r, score: s, weight, weighted: s * weight, ...(s < claimed ? { claimed, capped: cap.why } : {}) };
  });
  if (score.rows.length) {
    const maxPossible = score.rows.reduce((a, r) => a + r.weight * 5, 0);
    const got = score.rows.reduce((a, r) => a + r.weighted, 0);
    score.total = maxPossible === 100 ? got : Math.round((got / maxPossible) * 100);
  } else if (typeof score.total !== 'number') {
    score.total = null;
  }
  score.provisional = score.total != null && isProvisional(p);
  score.band = band(score.total);
  if (score.provisional && score.band === 'make') score.band = 'pipeline'; // "make" needs a pre-check
  p.score = score;
  const counts = Object.fromEntries(EVIDENCE_TYPES.map((t) => [t, 0]));
  for (const e of p.evidence) if (counts[e.type] != null) counts[e.type]++;
  p.evidenceCounts = counts;
  p.sourceCount = new Set(p.evidence.map((e) => e.url).filter(Boolean)).size;
  const ratios = p.evidence.filter(countsForTopic).map((e) => outlierRatio(e.metrics)).filter((x) => x != null);
  p.bestRatio = ratios.length ? Math.max(...ratios) : null;
  p._file = file;
  return p;
}

export function validateTopic(raw, file) {
  const errs = [];
  if (!raw || typeof raw !== 'object') return ['not a JSON object'];
  if (!/^T-\d{3,}$/.test(raw.id || '')) errs.push('id must look like T-001');
  else if (file && !path.basename(file).startsWith(raw.id)) errs.push(`file name should start with ${raw.id}`);
  if (!raw.title) errs.push('missing title');
  if (raw.status && !STATUSES.includes(raw.status)) errs.push(`status must be one of ${STATUSES.join(', ')}`);
  if (raw.format && !FORMATS.includes(raw.format)) errs.push(`format must be one of ${FORMATS.join(', ')}`);
  if (!Array.isArray(raw.evidence) || raw.evidence.length === 0) errs.push('needs at least one evidence item');
  (raw.evidence || []).forEach((e, i) => {
    if (!e.url) errs.push(`evidence[${i}] missing url`);
    if (!e.quote) errs.push(`evidence[${i}] missing quote`);
    if (e.type && !EVIDENCE_TYPES.includes(e.type)) errs.push(`evidence[${i}].type must be one of ${EVIDENCE_TYPES.join(', ')}`);
    if (e.check && !['verified', 'partial', 'unreachable'].includes(e.check)) errs.push(`evidence[${i}].check must be verified, partial or unreachable`);
    if (e.fit && !EVIDENCE_FITS.includes(e.fit)) errs.push(`evidence[${i}].fit must be one of ${EVIDENCE_FITS.join(', ')}`);
    if (e.metrics != null && typeof e.metrics !== 'object') errs.push(`evidence[${i}].metrics must be an object`);
  });
  (raw.score?.rows || []).forEach((r, i) => {
    const s = Number(r.score);
    if (!(s >= 1 && s <= 5)) errs.push(`score.rows[${i}] score must be 1-5`);
    if (!r.reason) errs.push(`score.rows[${i}] (${r.criterion}) needs a reason`);
    if (r.confidence && !['high', 'medium', 'low'].includes(r.confidence)) errs.push(`score.rows[${i}].confidence must be high, medium or low`);
  });
  if (raw.precheck) {
    if (!Number.isFinite(Date.parse(raw.precheck.at))) errs.push('precheck.at must be a date');
    if (!raw.precheck.against) errs.push('precheck.against is missing: the strongest reason not to make it');
    if (!Number.isFinite(raw.precheck.expected_views)) errs.push('precheck.expected_views must be a number');
  }
  if (raw.verdict && !['make', 'research', 'drop'].includes(raw.verdict.call)) errs.push('verdict.call must be make, research or drop');
  if (raw.existing && !['open', 'contested', 'crowded'].includes(raw.existing.level)) errs.push('existing.level must be open, contested or crowded');
  (raw.existing?.videos || []).forEach((v, i) => { if (!v.title || !v.url) errs.push(`existing.videos[${i}] needs title and url`); });
  if (raw.packaging) {
    if (raw.packaging.titles && !Array.isArray(raw.packaging.titles)) errs.push('packaging.titles must be a list');
    if (raw.packaging.thumbnails && !Array.isArray(raw.packaging.thumbnails)) errs.push('packaging.thumbnails must be a list');
  }
  if (raw.outline && !Array.isArray(raw.outline)) errs.push('outline must be a list');
  if (raw.open_questions && !Array.isArray(raw.open_questions)) errs.push('open_questions must be a list');
  if (raw.published && !raw.published.url) errs.push('published needs a url');
  return errs;
}

// Is the creator profile (Part 1 of criteria.md) filled in?
// Returns { state: 'missing' | 'incomplete' | 'complete', blank: ['C1', 'Maximum hours per video', …] }.
export function criteriaStatus(file = path.join(ROOT, 'criteria.md')) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return { state: 'missing', blank: [] }; }
  const blank = [];
  for (let i = 1; i <= 8; i++) {
    const row = text.match(new RegExp(`^\\|\\s*C${i}\\s*\\|[^\\n]*$`, 'm'));
    const answer = row ? row[0].split('|').slice(3, -1).join('|').trim() : '';
    if (!answer) blank.push(`C${i}`);
  }
  const filters = [...text.matchAll(/^- (.+?):\s*(.*)$/gm)]
    .filter((m) => /sources\.md|hours per video|view target/i.test(m[1]))
    .filter((m) => !m[2].replace(/_+/g, '').replace(/\(from [^)]*\)/i, '').trim())
    .map((m) => m[1].replace(/`/g, ''));
  blank.push(...filters);
  return { state: blank.length ? 'incomplete' : 'complete', blank };
}

// Inbox: append-only events. {type:'ask', id, ...} creates, {type:'status', id, status} moves it on.
// A status of 'sent' after the ask means it was put back in the queue (a retry).
export const OPEN_STATUSES = ['sent', 'delivered', 'claimed', 'working'];
export const WAITING_STATUSES = ['sent', 'delivered', 'claimed'];
export const STALE_MINUTES = { delivered: 30, claimed: 30, working: 45 };

export function inboxState(file = paths().inbox) {
  const asks = new Map();
  for (const ev of readJsonl(file)) {
    if (ev.type === 'ask' && ev.id) {
      asks.set(ev.id, { ...ev, status: 'sent', updated: ev.ts, retries: 0, history: [{ status: 'sent', ts: ev.ts }] });
    } else if (ev.type === 'status' && asks.has(ev.id)) {
      const a = asks.get(ev.id);
      if (ev.status === 'sent') a.retries++;
      a.status = ev.status;
      if (ev.note) a.note = ev.note;
      a.updated = ev.ts;
      a.history.push({ status: ev.status, ts: ev.ts, note: ev.note });
    }
  }
  return [...asks.values()];
}

// Queue position (1-based) for every waiting ask, oldest first.
export function queuePositions(asks) {
  const waiting = asks.filter((a) => WAITING_STATUSES.includes(a.status)).sort((a, b) => (a.ts < b.ts ? -1 : 1));
  return new Map(waiting.map((a, i) => [a.id, i + 1]));
}

// An open ask that is the same request as a new one: same topic and action, and for free-text
// questions the same question.
export function findDuplicate(asks, { topicId, action, question }) {
  const q = String(question || '').trim().toLowerCase();
  return asks.find((a) => OPEN_STATUSES.includes(a.status)
    && a.topicId === topicId
    && a.action === action
    && String(a.question || '').trim().toLowerCase() === q) || null;
}

// Asks handed out but not finished for too long: the session probably ended mid-job.
export function staleAsks(asks, now = Date.now()) {
  return asks.filter((a) => {
    const limit = STALE_MINUTES[a.status];
    return limit && now - Date.parse(a.updated || a.ts) > limit * 60 * 1000;
  });
}

export function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  } catch { /* no browser available; the URL is printed anyway */ }
}

export async function health(port) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 800);
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return null;
    const j = await r.json();
    return j.app === 'content-board' ? j : null;
  } catch { return null; }
}

// ---------- PDF export (headless Chrome / Chromium) ----------
export function findChrome() {
  const env = process.env.CONTENT_CHROME;
  if (env && fs.existsSync(env)) return env;
  const names = ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser', 'brave'];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    for (const n of names) {
      const f = path.join(dir, n);
      if (dir && fs.existsSync(f)) return f;
    }
  }
  for (const f of ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium']) {
    if (fs.existsSync(f)) return f;
  }
  // Chromium downloaded by Playwright, newest first.
  const pw = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    const dirs = fs.readdirSync(pw).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const d of dirs) {
      for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
        const f = path.join(pw, d, sub);
        if (fs.existsSync(f)) return f;
      }
    }
  } catch { /* no playwright cache */ }
  return null;
}

// Print a URL to a PDF file with headless Chrome. Resolves with the output path.
export function renderPdf(chrome, url, out, { timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'content-pdf-'));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    try { fs.unlinkSync(out); } catch { /* not there yet */ }
    const args = [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', `--user-data-dir=${profile}`, '--no-pdf-header-footer',
      '--virtual-time-budget=10000', `--print-to-pdf=${out}`, url,
    ];
    const child = spawn(chrome, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    const done = () => {
      clearTimeout(timer);
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
      if (fs.existsSync(out) && fs.statSync(out).size > 0) resolve(out);
      else reject(new Error(`Chrome did not produce a PDF${err ? `: ${err.split('\n').filter(Boolean).slice(-2).join(' ')}` : ''}`));
    };
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', done);
  });
}

export function exportName(topics) {
  if (topics.length === 1) {
    const p = topics[0];
    const slug = (p._file || '').replace(/\.json$/, '') || p.id;
    return `${slug}.pdf`;
  }
  return `content-hunter-${new Date().toISOString().slice(0, 10)}-${topics.length}-topics.pdf`;
}
