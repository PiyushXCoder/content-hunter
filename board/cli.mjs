#!/usr/bin/env node
// Content board CLI, used by Claude (the content-hunt skill) and by the prompt hook.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import {
  ROOT, setDataDir, paths, readJSON, writeJSONAtomic, readJsonl, appendJsonl, topicFiles,
  findTopicFile, nextTopicId, validateTopic, inboxState, openBrowser, health, ACTIONS, EVIDENCE_TYPES,
  staleAsks, queuePositions, findChrome, renderPdf, exportName, criteriaStatus, normalizeTopic,
} from './lib.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const flag = (n) => rest.includes(n);
const opt = (n, d) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : d; };
const VALUE_FLAGS = ['--title', '--kind', '--ask', '--note', '--port', '--out', '--run', '--label', '--n', '--months', '--lang', '--ticket', '--min-ratio'];
const opts = (n) => rest.flatMap((a, i) => (a === n && rest[i + 1] != null ? [rest[i + 1]] : []));
const positional = rest.filter((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(rest[i - 1]));
if (flag('--demo')) setDataDir(path.join(ROOT, 'board', 'demo'));
const P = paths();
const rel = (f) => path.relative(ROOT, f);
const oneLine = (s, n = 400) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

function readStdin() {
  try { return fs.readFileSync(0, 'utf8'); } catch { return ''; }
}

// ---- git-bug tickets (local only: never pushed) ----
const TICKET_KINDS = ['hunt', 'search', 'topic'];
const RUN_RE = /^[\w.-]+$/;

function gitBug(args, input) {
  try {
    return execFileSync('git-bug', args, { cwd: ROOT, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (e) {
    if (e.code === 'ENOENT') { console.error('git-bug is not installed (https://github.com/git-bug/git-bug)'); process.exit(1); }
    console.error(`git-bug ${args.join(' ')}: ${(e.stderr || e.message).trim()}`);
    process.exit(1);
  }
}

// git-bug refuses to write without an identity: create one from the git user name (no email).
function ensureIdentity() {
  if (JSON.parse(gitBug(['user', '-f', 'json']) || '[]').length) return;
  let name = 'content-hunter';
  try { name = execFileSync('git', ['config', 'user.name'], { cwd: ROOT, encoding: 'utf8' }).trim() || name; } catch {}
  gitBug(['user', 'new', '--non-interactive', '-n', name]);
}

function listTickets(labels = [], status) {
  const args = ['bug', ...labels.flatMap((l) => ['-l', l]), '-f', 'json'];
  if (status) args.push('-s', status);
  return JSON.parse(gitBug(args) || '[]').map((b) => ({
    id: b.human_id, status: b.status, title: b.title, labels: b.labels || [],
    kind: (b.labels || []).find((l) => TICKET_KINDS.includes(l)) || '-',
    run: ((b.labels || []).find((l) => l.startsWith('run:')) || '').slice(4),
  }));
}

async function running() {
  const b = readJSON(P.board);
  if (!b) return null;
  const h = await health(b.port);
  return h && h.pid === b.pid ? b : null;
}

// ---- YouTube and demand helpers ----
const median = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const fmtN = (n) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : String(n));
const daysSince = (iso) => (iso ? Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 86400000)) : null);
const ytdlpDate = (d) => (d && /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null);
const isoDur = (s) => { const m = String(s || '').match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/); return m ? ((+m[1] || 0) * 86400) + ((+m[2] || 0) * 3600) + ((+m[3] || 0) * 60) + (+m[4] || 0) : null; };

function hasYtDlp() {
  try { execFileSync('yt-dlp', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; }
}
function ytdlpJsonLines(args) {
  const out = execFileSync('yt-dlp', ['--skip-download', '--no-warnings', '--ignore-errors', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  return out.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
async function ytApi(endpoint, params) {
  const key = process.env.YT_API_KEY || process.env.YOUTUBE_API_KEY;
  const u = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  for (const [k, v] of Object.entries({ ...params, key })) if (v != null) u.searchParams.set(k, v);
  const r = await fetch(u);
  const j = await r.json();
  if (!r.ok) throw new Error(`YouTube API ${endpoint}: ${j.error?.message || r.status}`);
  return j;
}
const apiKey = () => process.env.YT_API_KEY || process.env.YOUTUBE_API_KEY;

async function searchVideos(q, n, months) {
  if (apiKey()) {
    const after = months ? new Date(Date.now() - months * 30.44 * 86400000).toISOString() : undefined;
    const s = await ytApi('search', { part: 'snippet', type: 'video', maxResults: Math.min(50, n), q, publishedAfter: after, order: 'relevance' });
    const ids = s.items.map((i) => i.id.videoId).filter(Boolean);
    if (!ids.length) return [];
    const v = await ytApi('videos', { part: 'snippet,statistics,contentDetails', id: ids.join(',') });
    const chIds = [...new Set(v.items.map((i) => i.snippet.channelId))];
    const ch = await ytApi('channels', { part: 'statistics', id: chIds.join(',') });
    const subs = new Map(ch.items.map((c) => [c.id, c.statistics.hiddenSubscriberCount ? null : Number(c.statistics.subscriberCount)]));
    return v.items.map((i) => ({
      title: i.snippet.title, url: `https://www.youtube.com/watch?v=${i.id}`, channel: i.snippet.channelTitle,
      channel_id: i.snippet.channelId, channel_url: `https://www.youtube.com/channel/${i.snippet.channelId}`,
      views: Number(i.statistics.viewCount) || null, subs: subs.get(i.snippet.channelId) ?? null,
      published: i.snippet.publishedAt.slice(0, 10), duration_s: isoDur(i.contentDetails.duration),
      comments: Number(i.statistics.commentCount) || null,
    }));
  }
  if (hasYtDlp()) {
    // Ask only for the fields we use: the full --dump-json (with every format) can pass 64 MB per search.
    const fields = 'id,title,webpage_url,channel,uploader,channel_id,channel_url,view_count,channel_follower_count,upload_date,duration,comment_count';
    return ytdlpJsonLines(['--print', `%(.{${fields}})j`, `ytsearch${n}:${q}`]).map((v) => ({
      title: v.title, url: v.webpage_url || `https://www.youtube.com/watch?v=${v.id}`, channel: v.channel || v.uploader,
      channel_id: v.channel_id, channel_url: v.channel_url, views: v.view_count ?? null, subs: v.channel_follower_count ?? null,
      published: ytdlpDate(v.upload_date), duration_s: v.duration ?? null, comments: v.comment_count ?? null,
    }));
  }
  throw new Error('No way to query YouTube: install yt-dlp (pipx install yt-dlp) or set YT_API_KEY (YouTube Data API v3).');
}

async function channelBaseline(ref, n = 30) {
  if (apiKey() && /^UC[\w-]{20,}$/.test(ref)) {
    const ch = await ytApi('channels', { part: 'contentDetails,statistics,snippet', id: ref });
    const c = ch.items[0];
    if (!c) throw new Error(`no channel ${ref}`);
    const pl = await ytApi('playlistItems', { part: 'contentDetails', playlistId: c.contentDetails.relatedPlaylists.uploads, maxResults: Math.min(50, n) });
    const ids = pl.items.map((i) => i.contentDetails.videoId);
    const v = ids.length ? await ytApi('videos', { part: 'statistics', id: ids.join(',') }) : { items: [] };
    const views = v.items.map((i) => Number(i.statistics.viewCount));
    return { channel: c.snippet.title, subs: c.statistics.hiddenSubscriberCount ? null : Number(c.statistics.subscriberCount), n: views.length, median: median(views), views };
  }
  if (hasYtDlp()) {
    const url = /^https?:/.test(ref) ? ref : /^UC[\w-]{20,}$/.test(ref) ? `https://www.youtube.com/channel/${ref}` : `https://www.youtube.com/${ref.startsWith('@') ? ref : `@${ref}`}`;
    const [j] = ytdlpJsonLines(['--flat-playlist', '--dump-single-json', '--playlist-end', String(n), `${url.replace(/\/(videos|shorts|streams)?\/?$/, '')}/videos`]);
    if (!j) throw new Error(`could not read channel ${ref}`);
    const views = (j.entries || []).map((e) => e.view_count).filter((x) => Number.isFinite(x));
    return { channel: j.channel || j.uploader || j.title, subs: j.channel_follower_count ?? null, n: views.length, median: median(views), views };
  }
  throw new Error('No way to query YouTube: install yt-dlp (pipx install yt-dlp) or set YT_API_KEY, or pass a channel id (UC…) with YT_API_KEY.');
}

function withRatios(videos, medians = new Map()) {
  return videos.map((v) => {
    const age = daysSince(v.published);
    const base = medians.get(v.channel_id || v.channel_url) ?? null;
    const denom = base || v.subs;
    return {
      ...v,
      channel_median: base,
      ratio: v.views && denom ? Math.round((v.views / denom) * 10) / 10 : null,
      ratio_basis: base ? 'median' : v.subs ? 'subs' : null,
      age_days: age,
      views_per_day: v.views && age ? Math.round(v.views / age) : null,
    };
  });
}

// How crowded is a query? Looks at what a viewer sees for it (top results by relevance) and
// counts the fresh supply. Returns the numbers plus a suggested 1–5 "Low competition" score.
function competition(rows) {
  const top10 = rows.slice(0, 10);
  const recent = (d) => rows.filter((v) => v.age_days != null && v.age_days <= d).length;
  const ages = top10.map((v) => v.age_days).filter(Number.isFinite);
  const big = top10.filter((v) => (v.subs ?? 0) >= 1e6).length;
  const mid = top10.filter((v) => (v.subs ?? 0) >= 1e5 && (v.subs ?? 0) < 1e6).length;
  const smallWinners = top10.filter((v) => v.subs != null && v.subs < 5e4 && (v.ratio ?? 0) >= 3);
  const hot = rows.filter((v) => v.age_days != null && v.age_days <= 90 && (v.ratio ?? 0) >= 3);
  const m = {
    results: rows.length,
    recent_90d: recent(90),
    recent_12m: recent(365),
    top10_median_age_days: median(ages),
    top10_big_channels: big,
    top10_mid_channels: mid,
    top10_median_views: median(top10.map((v) => v.views)),
    small_channel_outliers: smallWinners.length,
    recent_outliers_90d: hot.length,
  };
  // Start from "empty" and take points off for each sign of a crowded space.
  let score = 5;
  const why = [];
  const share12 = rows.length ? m.recent_12m / rows.length : 0;
  if (share12 >= 0.6) { score -= 2; why.push(`${m.recent_12m}/${rows.length} results are from the last 12 months`); }
  else if (share12 >= 0.3) { score -= 1; why.push(`${m.recent_12m}/${rows.length} results from the last 12 months`); }
  else why.push(`only ${m.recent_12m}/${rows.length} results from the last 12 months`);
  if (big >= 4) { score -= 2; why.push(`${big} of the top 10 are 1M+ channels`); }
  else if (big + mid >= 5) { score -= 1; why.push(`${big + mid} of the top 10 are 100k+ channels`); }
  if (m.top10_median_age_days != null && m.top10_median_age_days > 730) why.push(`top 10 are old (median ${Math.round(m.top10_median_age_days / 365 * 10) / 10} years)`);
  else if (m.top10_median_age_days != null && m.top10_median_age_days < 180) { score -= 1; why.push(`top 10 are fresh (median ${m.top10_median_age_days} days)`); }
  // A strong, recent video is a wall whatever the channel size (e.g. 250k views on a 500k channel last quarter).
  const walls = top10.filter((v) => v.age_days != null && v.age_days <= 365 && (v.views ?? 0) >= 50000);
  m.top10_recent_strong = walls.length;
  if (walls.length >= 2) { score -= 2; why.push(`${walls.length} videos in the top 10 from the last 12 months with 50k+ views`); }
  else if (walls.length === 1) { score -= 1; why.push(`1 video in the top 10 from the last 12 months with 50k+ views (${walls[0].channel})`); }
  if (smallWinners.length) { score += 1; why.push(`${smallWinners.length} small channel(s) under 50k subs at 3×+ in the top 10: viewers aren't being served`); }
  m.suggested_score = Math.max(1, Math.min(5, score));
  m.level = m.suggested_score >= 5 ? 'empty' : m.suggested_score >= 4 ? 'thin' : m.suggested_score >= 3 ? 'moderate' : 'crowded';
  m.why = why;
  return m;
}

const commands = {
  async start() {
    let b = await running();
    if (!b) {
      fs.mkdirSync(P.dir, { recursive: true });
      const log = fs.openSync(P.log, 'a');
      const args = [path.join(ROOT, 'board', 'server.mjs')];
      if (flag('--demo')) args.push('--demo');
      if (opt('--port')) args.push('--port', opt('--port'));
      const child = spawn(process.execPath, args, { detached: true, stdio: ['ignore', log, log] });
      child.unref();
      for (let i = 0; i < 50 && !b; i++) {
        await new Promise((r) => setTimeout(r, 120));
        b = await running();
      }
      if (!b) { console.error(`board did not start; see ${rel(P.log)}`); process.exit(1); }
    }
    if (!flag('--no-open')) openBrowser(b.url);
    console.log(`content board → ${b.url}${b.demo ? '  (demo data)' : ''}`);
  },

  async stop() {
    const b = await running();
    if (!b) { console.log('board is not running'); return; }
    process.kill(b.pid, 'SIGTERM');
    console.log(`stopped board (pid ${b.pid})`);
  },

  async status() {
    const b = await running();
    const asks = inboxState(P.inbox);
    console.log(b ? `running → ${b.url}` : 'not running');
    console.log(`topics: ${topicFiles(P.dir).length} · asks waiting: ${asks.filter((a) => ['sent', 'delivered', 'claimed'].includes(a.status)).length}`);
  },

  // Follow the inbox and print one line per new ask. Meant for Claude's Monitor tool.
  watch() {
    // A session that ended mid-job leaves asks stuck as delivered/working: put them back in the queue.
    for (const a of staleAsks(inboxState(P.inbox))) {
      appendJsonl(P.inbox, { type: 'status', id: a.id, status: 'sent', note: `requeued: no progress while ${a.status}`, ts: new Date().toISOString() });
    }
    const delivered = new Map(); // id -> number of times delivered by this watcher
    const tick = () => {
      for (const a of inboxState(P.inbox)) {
        if (a.status !== 'sent') continue;
        if ((delivered.get(a.id) || 0) > a.retries) continue; // already handed out at this retry count
        delivered.set(a.id, a.retries + 1);
        appendJsonl(P.inbox, { type: 'status', id: a.id, status: 'delivered', ts: new Date().toISOString() });
        console.log(`TOPIC-ASK ${a.id}${a.retries ? ` (retry ${a.retries})` : ''} | ${a.topicId} "${oneLine(a.title, 120)}" | file: ${a.file} | action: ${a.action} | ${oneLine(ACTIONS[a.action], 200)}${a.question ? ` | question: "${oneLine(a.question)}"` : ''} | first run: node board/cli.mjs ack ${a.id} working`);
      }
    };
    tick();
    setInterval(tick, 600);
  },

  // For the UserPromptSubmit hook: hand any asks the Monitor did not deliver to Claude as context.
  pending() {
    const waiting = inboxState(P.inbox).filter((a) => a.status === 'sent');
    if (!waiting.length) return;
    const lines = [`[content board] The user sent ${waiting.length} request(s) from the topic board. Handle them with the content-hunt skill (mode: board ask):`];
    for (const a of waiting) {
      lines.push(`- ${a.id} on ${a.topicId} "${oneLine(a.title, 120)}" (${a.file}): action=${a.action}: ${ACTIONS[a.action]}${a.question ? ` Question: "${oneLine(a.question, 1000)}"` : ''}`);
      if (flag('--claim')) appendJsonl(P.inbox, { type: 'status', id: a.id, status: 'claimed', ts: new Date().toISOString() });
    }
    lines.push('Mark each one: node board/cli.mjs ack <id> working, and finish with node board/cli.mjs note <topic-id> --ask <id> ... (marks it done).');
    console.log(lines.join('\n'));
  },

  ack() {
    const [id, status = 'working'] = positional;
    if (!['working', 'done', 'failed', 'claimed', 'delivered'].includes(status)) { console.error('status must be working|done|failed'); process.exit(1); }
    const current = inboxState(P.inbox).find((a) => a.id === id);
    if (!current) { console.error(`no ask ${id}`); process.exit(1); }
    if (status === 'working' && ['done', 'failed'].includes(current.status)) {
      console.error(`${id} is already ${current.status}; skip it`);
      process.exit(2);
    }
    appendJsonl(P.inbox, { type: 'status', id, status, note: opt('--note'), ts: new Date().toISOString() });
    console.log(`${id} → ${status}`);
  },

  // Append a markdown note (body on stdin) to a topic. With --ask, also marks that ask done.
  note() {
    const [id] = positional;
    const file = id && findTopicFile(id, P.dir);
    if (!file) { console.error(`no topic ${id}`); process.exit(1); }
    const body = readStdin().trim();
    if (!body) { console.error('note body is empty (pipe markdown on stdin)'); process.exit(1); }
    const data = readJSON(file);
    if (!data) { console.error(`${rel(file)} is not valid JSON`); process.exit(1); }
    const ask = opt('--ask');
    const note = { at: new Date().toISOString(), kind: opt('--kind', 'note'), title: opt('--title', 'Note'), body };
    if (ask) note.ask = ask;
    data.notes = [...(Array.isArray(data.notes) ? data.notes : []), note];
    data.updated = note.at;
    writeJSONAtomic(file, data);
    if (ask && inboxState(P.inbox).some((a) => a.id === ask)) {
      appendJsonl(P.inbox, { type: 'status', id: ask, status: 'done', note: note.title, ts: new Date().toISOString() });
    }
    console.log(`note added to ${data.id}${ask ? ` · ${ask} → done` : ''}`);
  },

  // Append raw signals (JSON objects, one per line on stdin) to a hunt run. They stream onto the board.
  signal() {
    const [run] = positional;
    if (!run || !/^[\w.-]+$/.test(run)) { console.error('usage: signal <run-name>  (letters, digits, - _ .)'); process.exit(1); }
    const file = path.join(P.runs, `${run}.jsonl`);
    let n = 0;
    for (const line of readStdin().split('\n')) {
      if (!line.trim()) continue;
      let s;
      try { s = JSON.parse(line); } catch { console.error(`skipped (not JSON): ${line.slice(0, 80)}`); continue; }
      if (!s.quote || !s.url) { console.error(`skipped (needs quote and url): ${line.slice(0, 80)}`); continue; }
      if (s.evidence && !EVIDENCE_TYPES.includes(s.evidence)) s.evidence = 'request';
      appendJsonl(file, { ts: new Date().toISOString(), ...s });
      n++;
    }
    console.log(`${n} signal(s) → ${rel(file)}`);
  },

  validate() {
    const files = positional.length ? positional : topicFiles(P.dir).map((f) => path.join(P.dir, f));
    let bad = 0;
    for (const f of files) {
      const raw = readJSON(f);
      const errs = validateTopic(raw, f);
      if (raw && !errs.length) {
        // Not errors: the board already applies the caps. Shown so the file and its reasons can be fixed.
        const { id, score } = normalizeTopic(raw, path.basename(f));
        for (const r of score.rows.filter((x) => x.capped)) console.log(`! ${id} ${r.criterion}: ${r.claimed} counts as ${r.score} (${r.capped})`);
        if (score.provisional) console.log(`! ${id} is provisional: no pre-check, so it can't be "make" (score ${score.total})`);
      }
      if (errs.length) { bad++; console.log(`✗ ${rel(path.resolve(f))}\n  - ${errs.join('\n  - ')}`); }
    }
    console.log(bad ? `${bad} file(s) with problems` : `✓ ${files.length} topic file(s) valid`);
    if (bad) process.exit(1);
  },

  'next-id'() { console.log(nextTopicId(P.dir)); },

  // Export topics to PDF: `export` (all), `export T-001 T-003`, `--out file.pdf`.
  async export() {
    const chrome = findChrome();
    if (!chrome) { console.error('No Chrome/Chromium found. Install one, or set CONTENT_CHROME=/path/to/chrome.'); process.exit(1); }
    if (!(await running())) { rest.push('--no-open'); await commands.start(); }
    const b = await running();
    const st = await (await fetch(`${b.url}/api/state`)).json();
    const ids = positional.filter((x) => x !== 'all');
    const list = ids.length ? ids.map((id) => st.topics.find((p) => p.id === id)).filter(Boolean) : st.topics;
    const missing = ids.filter((id) => !st.topics.some((p) => p.id === id));
    if (missing.length) console.error(`not found: ${missing.join(', ')}`);
    if (!list.length) { console.error('nothing to export'); process.exit(1); }
    const out = path.resolve(opt('--out', path.join(ROOT, 'exports', exportName(list))));
    await renderPdf(chrome, `${b.url}/print${ids.length ? `?ids=${list.map((p) => p.id).join(',')}` : ''}`, out);
    console.log(`${list.length} topic(s) → ${rel(out)}`);
  },

  asks() {
    const asks = inboxState(P.inbox);
    const pos = queuePositions(asks);
    for (const a of asks) {
      const where = pos.has(a.id) ? `#${pos.get(a.id)} in queue` : a.status;
      console.log(`${a.id}\t${where}\t${a.topicId}\t${a.action}${a.retries ? `\tretry ${a.retries}` : ''}\t${oneLine(a.question, 80)}`);
    }
  },

  // YouTube lookups: `yt search "<query>"` and `yt channel <@handle|url|UC…>`.
  async yt() {
    const [sub, ...args] = positional;
    const q = args.join(' ').trim();
    try {
      if (sub === 'search' && q) {
        const n = Math.max(1, Math.min(50, Number(opt('--n', 20))));
        const months = Number(opt('--months', 0)) || 0;
        let videos = await searchVideos(q, n, months);
        if (months) videos = videos.filter((v) => !v.published || daysSince(v.published) <= months * 30.44);
        const medians = new Map();
        if (flag('--median')) {
          for (const v of videos) {
            const key = v.channel_id || v.channel_url;
            if (!key || medians.has(key)) continue;
            try { medians.set(key, (await channelBaseline(v.channel_id && apiKey() ? v.channel_id : v.channel_url || v.channel_id, 30)).median); } catch { medians.set(key, null); }
          }
        }
        const rows = withRatios(videos, medians).sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1));
        const minRatio = Number(opt('--min-ratio', 3));
        if (flag('--json')) { console.log(JSON.stringify(rows, null, 2)); return; }
        if (flag('--signals')) {
          // Outliers only, ready to pipe into `node board/cli.mjs signal <run>`.
          for (const v of rows.filter((r) => (r.ratio ?? 0) >= minRatio)) {
            console.log(JSON.stringify({ quote: v.title, url: v.url, evidence: 'outlier', org: v.channel, who: 'YouTube video', date: v.published || 'undated', ...(opt('--ticket') ? { ticket: opt('--ticket') } : {}), metrics: { views: v.views, subs: v.subs, channel_median: v.channel_median, ratio: v.ratio, ratio_basis: v.ratio_basis, age_days: v.age_days, views_per_day: v.views_per_day, duration_s: v.duration_s } }));
          }
          return;
        }
        console.log(`yt search "${q}" · ${rows.length} videos · ratio = views ÷ ${flag('--median') ? 'channel median (subs if unknown)' : 'subscribers'} · ★ = ratio ≥ ${minRatio}`);
        console.log(['ratio', 'views', 'subs', 'age', 'v/day', 'len', 'channel', 'title', 'url'].join('\t'));
        for (const v of rows) {
          const len = v.duration_s ? `${Math.floor(v.duration_s / 60)}:${String(v.duration_s % 60).padStart(2, '0')}` : '—';
          console.log([`${(v.ratio ?? 0) >= minRatio ? '★' : ' '}${v.ratio ?? '—'}`, fmtN(v.views), fmtN(v.subs), v.age_days ? `${v.age_days}d` : '—', fmtN(v.views_per_day), len, oneLine(v.channel, 28), oneLine(v.title, 80), v.url].join('\t'));
        }
      } else if (sub === 'competition' && q) {
        const n = Math.max(10, Math.min(50, Number(opt('--n', 30))));
        const videos = await searchVideos(q, n, 0); // no date filter: what a viewer actually sees
        const medians = new Map();
        if (flag('--median')) {
          for (const v of videos.slice(0, 10)) {
            const key = v.channel_id || v.channel_url;
            if (!key || medians.has(key)) continue;
            try { medians.set(key, (await channelBaseline(v.channel_id && apiKey() ? v.channel_id : v.channel_url || v.channel_id, 30)).median); } catch { medians.set(key, null); }
          }
        }
        const rows = withRatios(videos, medians);
        const c = { query: q, checked: new Date().toISOString().slice(0, 10), ...competition(rows) };
        if (flag('--json')) { console.log(JSON.stringify({ ...c, top10: rows.slice(0, 10) }, null, 2)); return; }
        console.log(`yt competition "${q}" · top ${rows.length} results by relevance · checked ${c.checked}`);
        console.log(`supply   last 90 days: ${c.recent_90d} · last 12 months: ${c.recent_12m} · top-10 median age: ${c.top10_median_age_days ?? '—'} days`);
        console.log(`who      top 10: ${c.top10_big_channels} channels at 1M+ subs, ${c.top10_mid_channels} at 100k–1M · top-10 median views: ${fmtN(c.top10_median_views)}`);
        console.log(`signals  small channels (<50k) at 3×+ in top 10: ${c.small_channel_outliers} · outliers from the last 90 days: ${c.recent_outliers_90d} · recent 50k+ videos in top 10: ${c.top10_recent_strong}`);
        console.log(`→ Low competition: ${c.suggested_score}/5 (${c.level}) · ${c.why.join('; ')}`);
        console.log(['age', 'views', 'subs', 'ratio', 'channel', 'title'].join('\t'));
        for (const v of rows.slice(0, 10)) console.log([v.age_days ? `${v.age_days}d` : '—', fmtN(v.views), fmtN(v.subs), v.ratio ?? '—', oneLine(v.channel, 28), oneLine(v.title, 70)].join('\t'));
      } else if (sub === 'channel' && q) {
        const b = await channelBaseline(q, Number(opt('--n', 30)));
        if (flag('--json')) { console.log(JSON.stringify(b, null, 2)); return; }
        console.log(`${b.channel} · subs ${fmtN(b.subs)} · last ${b.n} videos · median views ${fmtN(b.median)} · outlier line (3×) ${fmtN(b.median ? b.median * 3 : null)}`);
      } else {
        console.error('usage: yt search "<query>" [--n 20] [--months 24] [--median] [--json | --signals [--ticket id] [--min-ratio 3]]\n       yt competition "<query>" [--n 30] [--median] [--json]\n       yt channel <@handle | channel url | UC… id> [--n 30] [--json]');
        process.exit(1);
      }
    } catch (e) { console.error(e.message); process.exit(1); }
  },

  // Autocomplete suggestions (what people type). --yt for YouTube search, --expand for "<q> a…z".
  async suggest() {
    const q = positional.join(' ').trim();
    if (!q) { console.error('usage: suggest "<query>" [--yt] [--expand] [--lang en]'); process.exit(1); }
    const lang = opt('--lang', 'en');
    const one = async (term) => {
      const u = new URL('https://suggestqueries.google.com/complete/search');
      u.searchParams.set('client', 'firefox');
      u.searchParams.set('hl', lang);
      u.searchParams.set('q', term);
      if (flag('--yt')) u.searchParams.set('ds', 'yt');
      const r = await fetch(u);
      if (!r.ok) throw new Error(`suggest: HTTP ${r.status}`);
      const j = JSON.parse(new TextDecoder('utf-8').decode(await r.arrayBuffer()));
      return Array.isArray(j[1]) ? j[1].map(String) : [];
    };
    try {
      const terms = flag('--expand') ? [q, ...'abcdefghijklmnopqrstuvwxyz'.split('').map((c) => `${q} ${c}`), `how ${q}`, `why ${q}`, `${q} vs`] : [q];
      const seen = new Set();
      for (const t of terms) {
        for (const s of await one(t)) if (!seen.has(s)) { seen.add(s); console.log(s); }
      }
      console.error(`${seen.size} suggestion(s) · source: https://suggestqueries.google.com (${flag('--yt') ? 'YouTube' : 'Google'})`);
    } catch (e) { console.error(e.message); process.exit(1); }
  },

  // Wikipedia monthly pageviews: a free, quotable measure of how many people look a subject up.
  async pageviews() {
    const article = positional.join('_').trim();
    if (!article) { console.error('usage: pageviews <Wikipedia_Article_Title> [--months 24] [--lang en]'); process.exit(1); }
    const months = Math.max(2, Number(opt('--months', 24)));
    // Full months only: the current month is partial and would drag the trend down.
    const now = new Date();
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)); // last day of last month
    const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - months + 1, 1));
    const f = (d) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}00`;
    const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${opt('--lang', 'en')}.wikipedia/all-access/user/${encodeURIComponent(article)}/monthly/${f(start)}/${f(end)}`;
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'content-hunter/1.0 (local research tool)' } });
      if (!r.ok) throw new Error(`pageviews: HTTP ${r.status} (check the exact article title)`);
      const items = (await r.json()).items || [];
      for (const it of items) console.log(`${it.timestamp.slice(0, 4)}-${it.timestamp.slice(4, 6)}\t${it.views}`);
      const half = Math.floor(items.length / 2);
      const avg = (xs) => (xs.length ? Math.round(xs.reduce((a, x) => a + x.views, 0) / xs.length) : 0);
      const pct = (a, b) => (a ? `${b >= a ? '+' : ''}${Math.round(((b - a) / a) * 100)}%` : 'n/a');
      const a = avg(items.slice(0, half)), b = avg(items.slice(half));
      console.log(`avg/month: ${a} → ${b} (${pct(a, b)}) · ${url}`);
      // Momentum: is it rising right now? Last 3 full months vs the 3 before, and vs the same months a year ago.
      if (items.length >= 6) {
        const last3 = avg(items.slice(-3)), prev3 = avg(items.slice(-6, -3));
        const yoy = items.length >= 15 ? avg(items.slice(-15, -12)) : null;
        console.log(`momentum: last 3 months ${last3}/month vs prior 3 ${prev3} (${pct(prev3, last3)})${yoy != null ? ` · vs same months last year ${yoy} (${pct(yoy, last3)})` : ''}`);
      }
    } catch (e) { console.error(e.message); process.exit(1); }
  },

  // Tickets in git-bug: ticket new|comment|done|list. Labels: <kind>, run:<run>, plus any --label.
  ticket() {
    const [sub, id] = positional;
    if (sub === 'new') {
      const kind = opt('--kind'), run = opt('--run'), title = oneLine(opt('--title'), 200);
      if (!TICKET_KINDS.includes(kind) || !run || !RUN_RE.test(run) || !title) {
        console.error(`usage: ticket new --kind ${TICKET_KINDS.join('|')} --run <run> --title T [--label L ...]  (body on stdin)`);
        process.exit(1);
      }
      ensureIdentity();
      const body = readStdin().trim();
      const out = gitBug(['bug', 'new', '--non-interactive', '--title', title, '--message', body || title]);
      const hid = out.trim().split(/\s+/)[0];
      const labels = [kind, `run:${run}`, ...opts('--label').map((l) => l.trim().replace(/\s+/g, '-')).filter(Boolean)];
      gitBug(['bug', 'label', 'new', hid, ...labels]);
      console.log(`${hid} ${kind} "${title}" [${labels.join(', ')}]`);
    } else if (sub === 'comment' || sub === 'done') {
      if (!id) { console.error(`usage: ticket ${sub} <id>  (comment on stdin${sub === 'done' ? ', optional' : ''})`); process.exit(1); }
      ensureIdentity();
      const body = readStdin().trim();
      if (sub === 'comment' && !body) { console.error('ticket comment: empty comment on stdin'); process.exit(1); }
      if (body) gitBug(['bug', 'comment', 'new', id, '--non-interactive', '-F', '-'], body);
      if (sub === 'done') gitBug(['bug', 'status', 'close', id]);
      console.log(`${id}${body ? ' commented' : ''}${sub === 'done' ? ' · closed' : ''}`);
    } else if (sub === 'list') {
      const labels = [...(opt('--kind') ? [opt('--kind')] : []), ...(opt('--run') ? [`run:${opt('--run')}`] : []), ...opts('--label')];
      const rows = listTickets(labels, flag('--open') ? 'open' : undefined);
      for (const t of rows) console.log(`${t.id}  ${t.status.padEnd(6)}  ${t.kind.padEnd(6)}  ${t.title}  [${t.labels.filter((l) => l !== t.kind).join(', ')}]`);
      if (!rows.length) console.log('no tickets');
    } else {
      console.error('usage: ticket new|comment|done|list ...');
      process.exit(1);
    }
  },

  // Progress of one hunt (or all hunts). The last line, "state: ...", is what a /goal condition checks.
  hunt() {
    const [run] = positional;
    if (!run) {
      const hunts = listTickets(['hunt']);
      for (const h of hunts) console.log(`${h.run.padEnd(36)} ${h.status.padEnd(6)} ${h.title}`);
      if (!hunts.length) console.log('no hunts yet: /content-hunt plan <niche>');
      return;
    }
    if (!RUN_RE.test(run)) { console.error('usage: hunt [run-name]'); process.exit(1); }
    const all = listTickets([`run:${run}`]);
    const of = (k) => all.filter((t) => t.kind === k);
    const open = (ts) => ts.filter((t) => t.status === 'open').length;
    const hunt = of('hunt')[0], search = of('search'), tops = of('topic');
    const signals = readJsonl(path.join(P.runs, `${run}.jsonl`)).length;
    const snow = search.filter((t) => t.labels.includes('snowball')).length;
    const state = !hunt ? 'planning' : hunt.status === 'closed' ? 'done' : open(search) ? 'searching' : 'collecting';
    console.log(`hunt ${run}`);
    console.log(`  hunt ticket:    ${hunt ? `${hunt.id} ${hunt.status} "${hunt.title}"` : 'none'}`);
    console.log(`  search tickets: ${search.length} (open ${open(search)}, closed ${search.length - open(search)}; snowball ${snow})`);
    console.log(`  signals:        ${signals}`);
    console.log(`  topic tickets:  ${tops.length}${tops.length ? ` (${tops.map((t) => t.labels.find((l) => /^T-\d+$/.test(l)) || t.id).join(', ')})` : ''}`);
    console.log(`state: ${state}`);
  },

  criteria() {
    // Is the creator profile in criteria.md filled in? Exit 0 if complete, 2 if not.
    const c = criteriaStatus();
    if (c.state === 'missing') { console.log('criteria.md: missing (template: .criteria.md). Run the fill-criteria skill.'); process.exit(2); }
    if (c.state === 'complete') { console.log('criteria.md: complete'); return; }
    console.log(`criteria.md: incomplete. Blank: ${c.blank.map((b) => (/^C\d$/.test(b) ? b : `"${b}"`)).join(', ')}. Run the fill-criteria skill.`);
    process.exit(2);
  },
};

if (!commands[cmd]) {
  console.log(`content board cli
  start [--demo] [--no-open]    start the board (if needed) and open it in the browser
  stop | status                 stop the board / show whether it is running
  watch                         stream new board asks, one line each (for Claude's Monitor)
  pending [--claim]             print asks not yet delivered (for the prompt hook)
  ack <ask-id> <working|done|failed> [--note text]
  note <topic-id> --title T --kind K [--ask A-001]   markdown body on stdin
  signal <run-name>             JSON signals on stdin, one per line
  validate [files]              check topic JSON files
  next-id                       next free topic id
  export [T-001 ...] [--out f]  export one, several or all topics to PDF (default: exports/)
  asks                          list asks and their status
  criteria                      check that the creator profile in criteria.md is filled in
  yt search "<q>" [--n 20] [--months 24] [--median] [--json|--signals]   videos ranked by outlier ratio
  yt competition "<q>" [--n 30] [--median]  how crowded the query is: fresh supply, big channels, suggested score
  yt channel <@handle|url|UC…> [--n 30]    a channel's median views (the outlier baseline)
  suggest "<q>" [--yt] [--expand]          autocomplete suggestions (Google or YouTube)
  pageviews <Wikipedia_Title> [--months 24]   monthly Wikipedia pageviews and trend
  ticket new --kind hunt|search|topic --run R --title T [--label L ...]   git-bug ticket, body on stdin
  ticket comment|done <id>      comment on stdin; done also closes the ticket
  ticket list [--run R] [--kind K] [--label L] [--open]
  hunt [run]                    progress of a hunt (last line: state: planning|searching|collecting|done)`);
  process.exit(cmd ? 1 : 0);
}
await commands[cmd]();
