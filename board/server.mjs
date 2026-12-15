#!/usr/bin/env node
// Content board server: serves the page, watches topics/ and pushes changes over SSE.
// Usage: node board/server.mjs [--demo] [--open] [--port 4488]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import {
  ROOT, setDataDir, paths, topicFiles, normalizeTopic, inboxState, appendJsonl,
  openBrowser, health, ACTIONS, findDuplicate, findChrome, renderPdf, exportName, criteriaStatus,
} from './lib.mjs';

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };

const DEMO = flag('--demo');
if (DEMO) setDataDir(path.join(ROOT, 'board', 'demo'));
const P = paths();
fs.mkdirSync(P.runs, { recursive: true });

const PUB = path.join(ROOT, 'board', 'public');
const TOKEN = crypto.randomBytes(18).toString('hex');
const STARTED = new Date().toISOString();
let port = Number(opt('--port', process.env.CONTENT_PORT || 4488));

// ---------- state ----------
const topics = new Map(); // id -> { data, mtime, file }
const fileIndex = new Map(); // file -> id
let signals = [];
const offsets = new Map(); // run file -> bytes read
const runMeta = new Map(); // run name -> { name, count, first, last }
let inboxSize = -1;
let asks = [];
const clients = new Set();

function send(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}

function scanTopics(emit) {
  const files = topicFiles(P.dir);
  const present = new Set(files);
  for (const f of files) {
    const full = path.join(P.dir, f);
    let st;
    try { st = fs.statSync(full); } catch { continue; }
    const prevId = fileIndex.get(f);
    const prev = prevId && topics.get(prevId);
    if (prev && prev.mtime === st.mtimeMs) continue;
    let raw;
    try { raw = JSON.parse(fs.readFileSync(full, 'utf8')); } catch { continue; } // half-written: retry next tick
    const data = normalizeTopic(raw, f);
    data._mtime = new Date(st.mtimeMs).toISOString();
    if (prevId && prevId !== data.id) {
      topics.delete(prevId);
      if (emit) send('topic-removed', { id: prevId });
    }
    topics.set(data.id, { data, mtime: st.mtimeMs, file: f });
    fileIndex.set(f, data.id);
    if (emit) send('topic', data);
  }
  for (const [f, id] of fileIndex) {
    if (present.has(f)) continue;
    fileIndex.delete(f);
    if (topics.get(id)?.file === f) {
      topics.delete(id);
      if (emit) send('topic-removed', { id });
    }
  }
}

function scanRuns(emit) {
  let files;
  try { files = fs.readdirSync(P.runs).filter((f) => f.endsWith('.jsonl')).sort(); } catch { return; }
  for (const f of files) {
    const full = path.join(P.runs, f);
    let size;
    try { size = fs.statSync(full).size; } catch { continue; }
    let off = offsets.get(f) ?? 0;
    if (size < off) off = 0; // file was truncated or replaced
    if (size === off) continue;
    const buf = Buffer.alloc(size - off);
    const fd = fs.openSync(full, 'r');
    try { fs.readSync(fd, buf, 0, buf.length, off); } finally { fs.closeSync(fd); }
    const text = buf.toString('utf8');
    const lastNl = text.lastIndexOf('\n');
    if (lastNl < 0) continue; // no complete line yet
    offsets.set(f, off + Buffer.byteLength(text.slice(0, lastNl + 1)));
    const run = f.replace(/\.jsonl$/, '');
    for (const line of text.slice(0, lastNl).split('\n')) {
      if (!line.trim()) continue;
      let s;
      try { s = JSON.parse(line); } catch { continue; }
      s = { ...s, run, ts: s.ts || new Date().toISOString() };
      signals.push(s);
      const m = runMeta.get(run) || { name: run, count: 0, first: s.ts, last: s.ts };
      m.count++;
      m.last = s.ts;
      runMeta.set(run, m);
      if (emit) send('signal', s);
    }
  }
  if (signals.length > 1500) signals = signals.slice(-1000);
}

function scanInbox(emit) {
  let size = 0;
  try { size = fs.statSync(P.inbox).size; } catch { /* no inbox yet */ }
  if (size === inboxSize) return;
  inboxSize = size;
  asks = inboxState(P.inbox);
  if (emit) send('inbox', asks);
}

function runsList() {
  return [...runMeta.values()]
    .map((r) => ({ ...r, live: Date.now() - Date.parse(r.last) < 3 * 60 * 1000 }))
    .sort((a, b) => (a.last < b.last ? 1 : -1));
}

scanTopics(false);
scanRuns(false);
scanInbox(false);
let lastRunsJson = JSON.stringify(runsList());
setInterval(() => {
  scanTopics(true);
  scanRuns(true);
  scanInbox(true);
  const rj = JSON.stringify(runsList());
  if (rj !== lastRunsJson) { lastRunsJson = rj; send('runs', runsList()); }
}, 500);
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20000);

// ---------- http ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

function json(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = 20000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function state() {
  return {
    topics: [...topics.values()].map((p) => p.data),
    signals: signals.slice(-400),
    asks,
    runs: runsList(),
    meta: { demo: DEMO, dataDir: path.relative(ROOT, P.dir) || '.', started: STARTED, actions: ACTIONS, criteria: criteriaStatus() },
  };
}

const server = http.createServer(async (req, res) => {
  // Only answer to localhost names, which blocks DNS-rebinding pages from reaching the API.
  const host = req.headers.host || '';
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) { res.writeHead(403); res.end('forbidden host'); return; }
  const url = new URL(req.url, `http://${host}`);

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    const html = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8').replace('__CONTENT_TOKEN__', TOKEN);
    res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' });
    res.end(html);
    return;
  }
  if (req.method === 'GET' && (url.pathname === '/print' || url.pathname === '/print.html')) {
    res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' });
    fs.createReadStream(path.join(PUB, 'print.html')).pipe(res);
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/export.pdf') {
    if (req.headers['x-content-token'] !== TOKEN) { json(res, 403, { error: 'forbidden' }); return; }
    const ids = (url.searchParams.get('ids') || '').split(',').filter((id) => /^T-\d+$/.test(id));
    const list = ids.length ? ids.map((id) => topics.get(id)?.data).filter(Boolean) : [...topics.values()].map((p) => p.data);
    if (!list.length) { json(res, 404, { error: 'no topics to export' }); return; }
    const chrome = findChrome();
    if (!chrome) { json(res, 501, { error: 'no-chrome' }); return; }
    const out = path.join(os.tmpdir(), `content-export-${process.pid}-${Date.now()}.pdf`);
    try {
      await renderPdf(chrome, `http://127.0.0.1:${port}/print?ids=${list.map((p) => p.id).join(',')}`, out);
      const name = exportName(list);
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store' });
      fs.createReadStream(out).on('close', () => fs.rm(out, () => {})).pipe(res);
    } catch (e) {
      json(res, 500, { error: e.message });
    }
    return;
  }
  if (req.method === 'GET' && /^\/[a-z0-9-]+\.(js|css|svg)$/.test(url.pathname)) {
    const file = path.join(PUB, url.pathname.slice(1));
    if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)], 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/health') {
    json(res, 200, { app: 'content-board', pid: process.pid, port, dataDir: P.dir, demo: DEMO });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/state') { json(res, 200, state()); return; }
  if (req.method === 'GET' && url.pathname === '/api/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write('retry: 1500\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/ask') {
    // Only the page we served may post: same origin plus the token embedded in it.
    const origin = req.headers.origin;
    if ((origin && origin !== `http://${host}`) || req.headers['x-content-token'] !== TOKEN) {
      json(res, 403, { error: 'forbidden' });
      return;
    }
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { json(res, 400, { error: 'bad json' }); return; }
    const topic = topics.get(body.topicId);
    const action = ACTIONS[body.action] ? body.action : 'ask';
    const question = String(body.question || '').trim().slice(0, 4000);
    if (!topic) { json(res, 404, { error: 'unknown topic' }); return; }
    if (action === 'ask' && !question) { json(res, 400, { error: 'empty question' }); return; }
    const dup = findDuplicate(inboxState(P.inbox), { topicId: topic.data.id, action, question });
    if (dup) { json(res, 200, { ...dup, duplicate: true }); return; }
    const ask = {
      type: 'ask',
      id: `A-${String(inboxState(P.inbox).length + 1).padStart(3, '0')}`,
      ts: new Date().toISOString(),
      topicId: topic.data.id,
      title: topic.data.title,
      file: path.relative(ROOT, path.join(P.dir, topic.file)),
      action,
      question,
    };
    appendJsonl(P.inbox, ask);
    scanInbox(true);
    json(res, 201, ask);
    return;
  }
  res.writeHead(404);
  res.end('not found');
});

function onListening() {
  const url = `http://127.0.0.1:${port}`;
  fs.writeFileSync(P.board, JSON.stringify({ url, port, pid: process.pid, dataDir: P.dir, demo: DEMO, started: STARTED }, null, 2));
  console.log(`content board → ${url}${DEMO ? '  (demo data)' : ''}`);
  if (flag('--open')) openBrowser(url);
}

let tries = 0;
server.on('error', async (err) => {
  if (err.code !== 'EADDRINUSE' || tries++ > 10) { console.error(err.message); process.exit(1); }
  const h = await health(port);
  if (h && h.dataDir === P.dir) {
    const url = `http://127.0.0.1:${port}`;
    console.log(`content board already running → ${url}`);
    if (flag('--open')) openBrowser(url);
    process.exit(0);
  }
  port += 1;
  server.listen(port, '127.0.0.1');
});
server.on('listening', onListening);
server.listen(port, '127.0.0.1');

function cleanup() {
  try {
    const b = JSON.parse(fs.readFileSync(P.board, 'utf8'));
    if (b.pid === process.pid) fs.unlinkSync(P.board);
  } catch { /* already gone */ }
  process.exit(0);
}
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
