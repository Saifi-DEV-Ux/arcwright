#!/usr/bin/env node
'use strict';
// Arcwright Live Console: a local web page that shows Claude and
// Antigravity working together in real time, and lets the user steer the agent.
// Zero dependencies. Listens on 127.0.0.1 only.
//
//   node server/console.js            (port 4590, or AGB_CONSOLE_PORT)

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bridge = require('./bridge');
const providers = require('./providers');
const { makeSandbox } = require('./harness');
const updates = require('./updates');
const team = require('./team');
const pkg = require('../package.json');

const PORT = Number(process.env.AGB_CONSOLE_PORT) || 4590;
const HOST = '127.0.0.1';
const UI_FILE = path.join(__dirname, 'console.html');
const MAX_FILE_BYTES = 400 * 1024;
const MAX_BODY_BYTES = 16 * 1024;
const MAX_STREAMS = 32;
const MAX_HISTORY_BYTES = Number(process.env.AGB_CONSOLE_HISTORY_BYTES) || 4 * 1024 * 1024;
let streams = 0;
// The page's inline scripts are allowed by hash, so no injected script could run.
const UI_HTML = fs.readFileSync(UI_FILE);
const SCRIPT_HASHES = [...UI_HTML.toString('utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map((m) => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`).join(' ');
const CSP = `default-src 'self'; script-src ${SCRIPT_HASHES}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'self' vscode-webview: vscode-file:`;

// ---------- helpers ----------

function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function allowedHosts() {
  return new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
}

// Blocks DNS rebinding (Host) and cross-site requests (Origin) so that no web
// page can read the user's code or flip agent permissions through this server.
function trusted(req, { write = false } = {}) {
  if (!allowedHosts().has(String(req.headers.host || '').toLowerCase())) return false;
  const origin = req.headers.origin;
  if (origin) {
    try { if (!allowedHosts().has(new URL(origin).host.toLowerCase())) return false; } catch { return false; }
  } else if (write) {
    return false; // browsers always send Origin on POST from a page
  }
  return true;
}

// The key from bridge.consoleToken(), in the X-AGB-Token header or (for the event
// stream, which cannot send headers) the t query parameter. Compared in constant time.
const TOKEN = bridge.newConsoleToken();
function authorized(req, url) {
  const got = String(req.headers['x-agb-token'] || url.searchParams.get('t') || '');
  const a = Buffer.from(got), b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Only projects the bridge has worked in can be opened.
function projectFrom(url) {
  const want = url.searchParams.get('project');
  if (!want) return null;
  const hit = bridge.listProjects().find((p) => path.resolve(p.dir) === path.resolve(want));
  return hit ? path.resolve(hit.dir) : null;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) { reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('Bad JSON')); }
    });
    req.on('error', reject);
  });
}

function projectState(projectDir) {
  const tasks = bridge.listTaskIds(projectDir).map((id) => {
    let m; try { m = bridge.loadMeta(projectDir, id); } catch { return null; }
    const p = bridge.paths(projectDir, id);
    const followups = fs.existsSync(p.tasks)
      ? fs.readdirSync(p.tasks).filter((f) => f.startsWith(`${id}.followup-`)).length : 0;
    return {
      id, title: m.title, agent: m.agent || null, role: typeof m.role === 'string' && team.ROLE_ID.test(m.role) ? m.role : undefined,
      status: m.status, created_at: m.created_at, updated_at: m.updated_at,
      depends_on: Array.isArray(m.depends_on) ? m.depends_on.filter((d) => typeof d === 'string') : undefined,
      queued_model: m.queue && m.queue.opts && typeof m.queue.opts.model === 'string' ? m.queue.opts.model : undefined,
      isolation: m.isolation === 'worktree' ? 'worktree' : undefined, merged: m.merged ? true : undefined, discarded: m.discarded ? true : undefined,
      conversation_id: m.conversation_id || null, followups,
      has_report: fs.existsSync(p.report),
      runs: m.runs.map((r) => ({
        n: r.n, kind: r.kind, status: r.status, model: r.model || 'default', mode: r.mode,
        allow_commands: Boolean(r.skip_permissions), settings_from: r.settings_from || 'claude',
        started_at: r.started_at, finished_at: r.finished_at, duration_seconds: r.duration_seconds,
        changes: r.changes, error: r.error,
        takeover_from: typeof r.takeover_from === 'string' ? r.takeover_from : undefined,
        limit: r.limit && typeof r.limit.model === 'string' ? { model: r.limit.model, kind: r.limit.kind === 'quota' ? 'quota' : 'rate', until: String(r.limit.until || '') } : undefined,
        auto: r.auto === true || undefined,
        has_checkpoint: Boolean(r.checkpoint && r.checkpoint.before),
        lines_added: Number.isInteger(r.lines_added) ? r.lines_added : undefined,
        lines_removed: Number.isInteger(r.lines_removed) ? r.lines_removed : undefined,
        tokens: Number.isFinite(r.tokens) ? r.tokens : undefined,
      })),
      notes: m.notes || [],
    };
  }).filter(Boolean);
  return { project: { dir: projectDir, name: path.basename(projectDir) }, config: bridge.readConfig(projectDir), tasks, team: teamState(projectDir) };
}

// The team for the console: roles, skill sizes and lesson counts, whether it checks out,
// and the history of skill changes (newest first), each marked when it can be undone.
function teamState(projectDir) {
  let t;
  try { t = team.summary(projectDir, bridge.timelineKey()); } catch { t = null; }
  if (!t) return null;
  const history = bridge.skillChanges(projectDir).slice(0, 100).map((e) => ({
    change: e.change, ts: e.ts, actor: e.actor, reason: e.reason, role: e.role, file: e.file, task: e.task, line: e.line, undo_of: e.undo_of,
    undoable: t.ok && typeof e.before === 'string' && Boolean(t.skills[e.file]) && t.skills[e.file].hash === e.after_hash,
  }));
  return { ...t, history };
}

function stateSignature(projectDir) {
  const dir = bridge.paths(projectDir).tasks;
  let sig = '';
  try {
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.endsWith('.json')) continue;
      const st = fs.statSync(path.join(dir, f)); sig += `${f}:${st.mtimeMs};`;
    }
  } catch { /* none yet */ }
  try { sig += `cfg:${fs.statSync(bridge.configFile(projectDir)).mtimeMs}`; } catch { /* none */ }
  try { sig += `team:${fs.statSync(team.teamFile(projectDir)).mtimeMs}`; } catch { /* no team */ }
  return sig;
}

// ---------- models (cached; listing them can take a few seconds) ----------

let modelCache = null;
let modelCacheAt = 0;
async function getModels() {
  if (modelCache && Date.now() - modelCacheAt < 10 * 60 * 1000) return modelCache;
  const list = await providers.listModels();
  if (list.length) { modelCache = list; modelCacheAt = Date.now(); }
  return list;
}

// ---------- history backfill ----------
// Tasks dispatched before the timeline existed (or by an older bridge) have no
// Claude events in it. Their specs, follow-ups and review notes are on disk, so
// rebuild those events from the task files, marked `from_files: true`.

function backfill(projectDir, events) {
  const seen = new Set(events.filter((e) => e.actor === 'claude').map((e) => `${e.kind}|${e.task}|${e.n || ''}`));
  const runStarts = new Map();
  for (const e of events) if (e.kind === 'run_start') runStarts.set(`${e.task}#${e.run}`, e.ts);
  const out = [];
  for (const id of bridge.listTaskIds(projectDir)) {
    let meta; try { meta = bridge.loadMeta(projectDir, id); } catch { continue; }
    const p = bridge.paths(projectDir, id);
    const at = (iso, fallback) => (iso ? new Date(new Date(iso).getTime() - 1).toISOString() : fallback);
    if (!seen.has(`spec|${id}|`) && !events.some((e) => e.actor === 'claude' && e.kind === 'spec' && e.task === id)) {
      const text = bridge.readText(p.spec);
      if (text) {
        out.push({
          ts: at(runStarts.get(`${id}#1`) || meta.runs[0]?.started_at, meta.created_at), actor: 'claude', kind: 'spec',
          task: id, title: meta.title, agent: meta.agent, text: text.replace(/^# .*\r?\n+/, ''), from_files: true,
        });
      }
    }
    // Runs from before the live feed: rebuild their start and outcome from the task record.
    for (const r of meta.runs) {
      if (runStarts.has(`${id}#${r.n}`) || !r.started_at) continue;
      const base = { actor: 'antigravity', task: id, run: r.n, from_files: true };
      out.push({ ...base, ts: r.started_at, kind: 'run_start', model: r.model || 'default', agent: meta.agent, mode: r.mode, allow_commands: Boolean(r.skip_permissions) });
      if (r.finished_at) {
        out.push({
          ...base, ts: r.finished_at, kind: 'run_end', status: r.status === 'done' || r.status === 'awaiting_review' ? 'done' : r.status,
          duration: r.duration_seconds, changes: r.changes, error: r.error,
        });
      }
    }
    for (const r of meta.runs) {
      if (r.kind !== 'followup') continue;
      if (events.some((e) => e.actor === 'claude' && e.kind === 'followup' && e.task === id && e.ts <= (runStarts.get(`${id}#${r.n}`) || r.started_at) && e.ts >= (meta.runs[r.n - 2]?.started_at || ''))) continue;
      const text = bridge.readText(path.join(p.tasks, `${id}.followup-${r.n}.md`));
      if (text) out.push({ ts: at(runStarts.get(`${id}#${r.n}`) || r.started_at), actor: 'claude', kind: 'followup', task: id, text: text.replace(/^# .*\r?\n+/, ''), from_files: true });
    }
    for (const n of meta.notes || []) {
      if (n.status !== 'approved' && n.status !== 'changes_requested') continue;
      if (events.some((e) => e.actor === 'claude' && e.kind === 'review' && e.task === id && Math.abs(new Date(e.ts) - new Date(n.at)) < 5000)) continue;
      out.push({ ts: n.at, actor: 'claude', kind: 'review', task: id, verdict: n.status, text: n.note || '', from_files: true });
    }
  }
  return [...events, ...out].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
}

// ---------- live stream (Server-Sent Events) ----------

function stream(req, res, projectDir) {
  if (streams >= MAX_STREAMS) return json(res, 503, { error: 'Too many open consoles' });
  streams++;
  req.on('close', () => { streams--; });
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const file = bridge.timelineFile(projectDir);
  // A long-lived project's timeline can grow large: a new viewer gets its latest part
  // only (older tasks are rebuilt from their task files), starting at a whole line.
  let offset = 0;
  try { offset = Math.max(0, fs.statSync(file).size - MAX_HISTORY_BYTES); } catch { /* no timeline yet */ }
  let skipPartial = offset > 0;
  let carry = '';
  let lastSig = '';
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const key = bridge.timelineKey();

  const pump = () => {
    let st; try { st = fs.statSync(file); } catch { return; }
    if (st.size < offset) { offset = 0; carry = ''; send('reset', {}); }
    if (st.size === offset) return;
    const fd = fs.openSync(file, 'r');
    try {
      const len = st.size - offset;
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, offset);
      offset = st.size;
      const text = carry + buf.toString('utf8');
      const lines = text.split('\n');
      carry = lines.pop();
      if (skipPartial) { lines.shift(); skipPartial = false; }
      const events = [];
      for (const l of lines) { if (l.trim()) { try { const e = JSON.parse(l); if (bridge.trustedEvent(e, key)) { if (e.kind === 'skill_change') delete e.before; events.push(e); } } catch { /* skip */ } } }
      if (events.length) send('timeline', events);
    } finally { fs.closeSync(fd); }
  };
  const pushState = () => {
    const sig = stateSignature(projectDir);
    if (sig !== lastSig) { lastSig = sig; send('state', projectState(projectDir)); }
  };

  pushState();
  // First batch: the whole history, with Claude's older messages rebuilt from files.
  try {
    const st = fs.statSync(file);
    const text = fs.readFileSync(file, 'utf8').slice(0, st.size);
    offset = Buffer.byteLength(text, 'utf8');
    const events = [];
    for (const l of text.split('\n')) { if (l.trim()) { try { const e = JSON.parse(l); if (bridge.trustedEvent(e, key)) { if (e.kind === 'skill_change') delete e.before; events.push(e); } } catch { /* skip */ } } }
    send('timeline', backfill(projectDir, events));
  } catch {
    send('timeline', backfill(projectDir, []));
  }
  send('ready', { version: pkg.version });
  const tick = setInterval(() => { try { pump(); pushState(); } catch { /* keep streaming */ } }, 400);
  const ping = setInterval(() => res.write(': ping\n\n'), 15000);
  req.on('close', () => { clearInterval(tick); clearInterval(ping); });
}

// ---------- files the agent touched ----------

// Same rules as the agents' sandbox: canonical real path inside the project, no .git,
// node_modules or secret files under any spelling (case, short names, streams, links).
function readHead(file, size) {
  const n = Math.min(size, MAX_FILE_BYTES), buf = Buffer.alloc(n);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, buf, 0, n, 0); } finally { fs.closeSync(fd); }
  return buf;
}
function readProjectFile(projectDir, rel) {
  if (!rel || typeof rel !== 'string') throw new Error('path is required');
  let r;
  try { r = makeSandbox(projectDir).resolve(rel, 'read'); } catch (e) { throw new Error(/outside/.test(e.message) ? 'Path is outside the project' : 'This file is not shown'); }
  let st; try { st = fs.statSync(r.abs); } catch { throw new Error('No such file'); }
  if (!st.isFile()) throw new Error('Not a file');
  const buf = readHead(r.abs, st.size);
  if (buf.includes(0)) return { path: r.rel, binary: true, size: st.size };
  return { path: r.rel, size: st.size, truncated: st.size > MAX_FILE_BYTES, text: buf.toString('utf8') };
}

function readDoc(projectDir, taskId, which) {
  const id = bridge.resolveTaskId(projectDir, taskId);
  const p = bridge.paths(projectDir, id);
  let file;
  if (which === 'spec') file = p.spec;
  else if (which === 'report') file = p.report;
  else if (/^followup-\d+$/.test(which)) file = path.join(p.tasks, `${id}.${which}.md`);
  else throw new Error('Unknown document');
  let r;
  try { r = makeSandbox(projectDir).resolve(path.relative(projectDir, file), 'read'); } catch { throw new Error('This document is not shown'); }
  let st; try { st = fs.statSync(r.abs); } catch { throw new Error('Not written yet'); }
  if (!st.isFile()) throw new Error('Not written yet');
  return { task: id, which, text: readHead(r.abs, st.size).toString('utf8') };
}

// ---------- server ----------

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const write = req.method !== 'GET' && req.method !== 'HEAD';
  if (!trusted(req, { write })) return json(res, 403, { error: 'Forbidden' });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');

  try {
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': CSP });
      return res.end(UI_HTML);
    }
    if (url.pathname === '/api/ping') {
      // With a nonce, answer with an HMAC of it under the key: whoever started us can tell
      // this is the real console, not another program squatting the port.
      const nonce = url.searchParams.get('nonce');
      const proof = nonce && /^[a-f0-9]{16,64}$/.test(nonce) ? crypto.createHmac('sha256', TOKEN).update(nonce).digest('hex') : undefined;
      return json(res, 200, { ok: true, app: 'arcwright-console', version: pkg.version, proof });
    }
    if (!authorized(req, url)) return json(res, 401, { error: 'This console needs its key. Open it from Claude (arcwright_console) or the IDE extension.', code: 'key' });
    if (url.pathname === '/api/projects') return json(res, 200, { projects: bridge.listProjects() });
    if (url.pathname === '/api/models') {
      // Models that reached a usage limit, keyed by model (all levels of an Antigravity model share it).
      const limits = Object.values(bridge.activeLimits()).map((l) => ({ key: require('./limits').limitKey(l.model), kind: l.kind, until: l.until }));
      // Each model's record on this machine: tasks reviewed, approved on the first try.
      const records = {};
      for (const [m, r] of Object.entries(bridge.trackRecord())) if (r.reviewed) records[m] = { reviewed: r.reviewed, approved: r.approved, first_try: r.first_try, runs: r.runs };
      return json(res, 200, { models: await getModels(), limits, records });
    }
    if (url.pathname === '/api/update') return json(res, 200, updates.status(bridge.userDir(), pkg.version));

    const projectDir = projectFrom(url);
    if (!projectDir) return json(res, 404, { error: 'Unknown project' });

    if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, projectState(projectDir));
    if (req.method === 'GET' && url.pathname === '/api/stream') return stream(req, res, projectDir);
    if (req.method === 'GET' && url.pathname === '/api/file') return json(res, 200, readProjectFile(projectDir, url.searchParams.get('path')));
    if (req.method === 'GET' && url.pathname === '/api/doc') {
      return json(res, 200, readDoc(projectDir, String(url.searchParams.get('task') || ''), String(url.searchParams.get('which') || '')));
    }
    if (req.method === 'POST' && url.pathname === '/api/config') {
      const body = await readBody(req);
      return json(res, 200, { config: bridge.writeConfig(projectDir, body) });
    }
    if (req.method === 'GET' && url.pathname === '/api/export') {
      const id = bridge.resolveTaskId(projectDir, String(url.searchParams.get('task') || ''));
      const { html } = bridge.exportTask(projectDir, id);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': `attachment; filename="${id}.html"`, 'Cache-Control': 'no-store' });
      return res.end(html);
    }
    if (req.method === 'POST' && url.pathname === '/api/revert') {
      const body = await readBody(req);
      const id = bridge.resolveTaskId(projectDir, String(body.task || ''));
      return json(res, 200, bridge.rollback(projectDir, id, { by: 'user' }));
    }
    if (req.method === 'GET' && url.pathname === '/api/team/skill') {
      return json(res, 200, { text: team.skillText(projectDir, String(url.searchParams.get('path') || '')) });
    }
    if (req.method === 'POST' && url.pathname === '/api/team/undo') {
      const body = await readBody(req);
      if (typeof body.change !== 'string' || !/^[a-f0-9]{12}$/.test(body.change)) return json(res, 400, { error: 'Unknown change' });
      return json(res, 200, bridge.undoSkillChange(projectDir, body.change));
    }
    if (req.method === 'POST' && url.pathname === '/api/cancel') {
      const body = await readBody(req);
      const id = bridge.resolveTaskId(projectDir, String(body.task || ''));
      return json(res, 200, { message: bridge.cancel(projectDir, id, 'user') });
    }
    return json(res, 404, { error: 'Not found' });
  } catch (e) {
    const msg = String(e.message || e).replace(/[A-Za-z]:\\[^'"\s]*|\/(?:Users|home|private|var|tmp)\/[^'"\s]*/g, '<path>');
    return json(res, 400, { error: msg });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.error(`Port ${PORT} is busy (the console may already be running).`); process.exit(0); }
  console.error(e); process.exit(1);
});
server.listen(PORT, HOST, () => {
  // The key is saved only now that this console owns the port: a start that found it
  // taken exits above without touching the running console's key.
  bridge.saveConsoleToken(TOKEN);
  console.log(`Arcwright console: http://localhost:${PORT}/?t=${TOKEN}`);
  // An older version of this file still saves its key before it finds the port taken.
  // Put ours back, so Claude and the IDE extension keep opening the console with a key
  // it accepts.
  setInterval(() => { if (bridge.readConsoleToken() !== TOKEN) bridge.saveConsoleToken(TOKEN); }, 2000).unref();
});

// Is there a newer Arcwright? Asked at start and twice a day (GitHub is asked at most
// once a day; see updates.js).
const checkUpdate = () => updates.check(bridge.userDir(), pkg.version).catch(() => {});
checkUpdate();
setInterval(checkUpdate, 12 * 60 * 60 * 1000).unref();
