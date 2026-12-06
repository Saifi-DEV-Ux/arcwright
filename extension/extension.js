'use strict';
// Arcwright for Antigravity IDE / VS Code.
// Follows .bridge/timeline.ndjson in each open folder and shows the work live:
// status bar, Live Console panel, files opened as they are edited, changed
// lines highlighted, notifications, and a plain-text live log.

const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const POLL_MS = 400;
const HIGHLIGHT_MS = 12000;
// Antigravity's own names include edit_file, replace_file_content, multi_replace_file_content, write_to_file.
const EDIT_TOOLS = /^(write_to_file|write_file|create_file)$|edit|replace_file_content|multi_replace|sed_file/;
const WRITE_TOOLS = /^(write_to_file|write_file|create_file)$/;

let output;
let status;
let panel;
let panelProject;
let highlight;
const trackers = new Map();
const cfg = () => vscode.workspace.getConfiguration('arcwright');

// ---------- helpers ----------

function verbFor(tool) {
  if (WRITE_TOOLS.test(tool)) return 'Writing';
  if (EDIT_TOOLS.test(tool)) return 'Editing';
  if (/^(view_file|read_file)$/.test(tool)) return 'Reading';
  if (/^(list_dir|find_by_name)$/.test(tool)) return 'Browsing';
  if (/search/.test(tool)) return 'Searching';
  if (/^(run_command|send_command_input|command_status)$/.test(tool)) return 'Running';
  if (/browser/.test(tool)) return 'Using the browser';
  return tool || 'Working';
}

function targetOf(params) {
  const p = params || {};
  const t = p.Path || p.AbsolutePath || p.TargetFile || p.File || p.FilePath || p.CommandLine || p.Command
    || p.Query || p.DirectoryPath || p.SearchPath || p.Url || '';
  return typeof t === 'string' ? t : '';
}

function relTo(root, p) {
  if (!p) return '';
  const r = path.relative(root, p);
  return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.split(path.sep).join('/') : p;
}

function insideProject(root, file) {
  if (!file || !path.isAbsolute(file)) return false;
  const r = path.relative(root, file);
  if (!r || r.startsWith('..') || path.isAbsolute(r)) return false;
  return !r.split(path.sep).some((x) => x === '.bridge' || x === '.git' || x === 'node_modules');
}

function readTextSafe(file) { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } }

// Messages carry text from agents and task titles: strip anything a notification could
// render as a link (VS Code turns [label](command:...) into a clickable command).
const plain = (s, max = 220) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/[[\]()<>`]/g, '').slice(0, max);
function notify(kind, message, ...actions) {
  if (!cfg().get('notifications')) return Promise.resolve(undefined);
  const fn = kind === 'warn' ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
  return fn(plain(message), ...actions);
}

// Claude's and the user's events are signed by the bridge (timeline-key in the user's
// folder); unsigned or forged ones, which an agent could append, are ignored.
let timelineKeyCache;
function timelineKey() {
  if (timelineKeyCache === undefined) {
    const k = readTextSafe(path.join(os.homedir(), '.arcwright', 'timeline-key')) || readTextSafe(path.join(os.homedir(), '.antigravity-bridged', 'timeline-key'));
    timelineKeyCache = k && /^[a-f0-9]{64}$/.test(k.trim()) ? k.trim() : null;
  }
  return timelineKeyCache;
}
function trustedEvent(ev) {
  if (!ev || typeof ev !== 'object') return false;
  if (ev.actor !== 'claude' && ev.actor !== 'user' && ev.actor !== 'arcwright') return true;
  const key = timelineKey(); if (!key || typeof ev.sig !== 'string') return false;
  const { sig, ...body } = ev;
  return sig === require('crypto').createHmac('sha256', key).update(JSON.stringify(body)).digest('hex').slice(0, 32);
}

// ---------- status bar ----------

function setIdle(text) {
  status.text = `$(broadcast) ${text || 'Bridge'}`;
  status.tooltip = 'Arcwright: idle. Click to open the Live Console.';
  status.backgroundColor = undefined;
  status.show();
}

function setBusy(text, tooltip) {
  status.text = `$(sync~spin) ${text}`;
  status.tooltip = tooltip || 'An agent is working. Click to watch it in the Live Console.';
  status.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
  status.show();
}

// ---------- Live Console (server + panel) ----------

function port() { return Number(cfg().get('consolePort')) || 4590; }

// The console is up and accepts the key on disk: it answers a nonce with an HMAC under
// its key. A console whose key differs would show the panel empty and Offline.
function ping() {
  return new Promise((resolve) => {
    const nonce = require('crypto').randomBytes(16).toString('hex');
    const req = http.get({ host: '127.0.0.1', port: port(), path: `/api/ping?nonce=${nonce}`, headers: { host: `127.0.0.1:${port()}` }, timeout: 2000 }, (res) => {
      let b = ''; res.on('data', (d) => { b += d; });
      res.on('end', () => {
        try {
          const j = JSON.parse(b), key = consoleKey();
          resolve(j.app === 'arcwright-console' && Boolean(key) && j.proof === require('crypto').createHmac('sha256', key).update(nonce).digest('hex'));
        } catch { resolve(false); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

// A console script is only run if it is a local console.js next to the bridge's index.js
// (never a network path: on Windows that would also leak the user's credentials).
function okScript(p) {
  if (!p || typeof p !== 'string' || /^(\\\\|\/\/)/.test(p) || !path.isAbsolute(p)) return false;
  return path.basename(p) === 'console.js' && fs.existsSync(p) && fs.existsSync(path.join(path.dirname(p), 'index.js'));
}
function findConsoleScript() {
  const set = cfg().get('serverPath');
  if (okScript(set)) return set;
  // Installed as a Claude Code plugin: the newest cached version.
  const cache = path.join(os.homedir(), '.claude', 'plugins', 'cache', 'arcwright', 'arcwright');
  try {
    const vers = fs.readdirSync(cache).filter((v) => /^\d+\.\d+\.\d+$/.test(v))
      .sort((a, b) => a.split('.').map(Number).reduce((r, x, i) => r || x - b.split('.').map(Number)[i], 0)).reverse();
    for (const v of vers) { const c = path.join(cache, v, 'server', 'console.js'); if (okScript(c)) return c; }
  } catch { /* not installed as a plugin */ }
  // Claude Code keeps MCP servers in ~/.claude.json: find the bridge's index.js there.
  const claudeJson = readTextSafe(path.join(os.homedir(), '.claude.json'));
  if (claudeJson) {
    try {
      const stack = [JSON.parse(claudeJson)];
      while (stack.length) {
        const o = stack.pop();
        if (!o || typeof o !== 'object') continue;
        const srv = o.mcpServers && o.mcpServers['arcwright'];
        const idx = srv && Array.isArray(srv.args) && srv.args.find((a) => /index\.js$/.test(a));
        if (idx) {
          const c = path.join(path.dirname(idx), 'console.js');
          if (okScript(c)) return c;
        }
        for (const v of Object.values(o)) if (v && typeof v === 'object') stack.push(v);
      }
    } catch { /* fall through */ }
  }
  return null;
}

async function ensureConsole() {
  if (await ping()) return true;
  const script = findConsoleScript();
  if (!script) return false;
  const child = spawn('node', [script], {
    detached: true, windowsHide: true, stdio: 'ignore',
    env: { ...process.env, AGB_CONSOLE_PORT: String(port()) },
  });
  child.on('error', () => {});
  child.unref();
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (await ping()) return true;
  }
  return false;
}

async function openConsole(projectDir, { reveal = true } = {}) {
  if (!(await ensureConsole())) {
    const pick = await vscode.window.showErrorMessage(
      'Arcwright: the Live Console is not running and console.js was not found.',
      'Set server path',
    );
    if (pick) vscode.commands.executeCommand('workbench.action.openSettings', 'arcwright.serverPath');
    return;
  }
  const local = vscode.Uri.parse(consoleUrl(projectDir));
  const url = (await vscode.env.asExternalUri(local)).toString(true);
  if (panel) {
    if ((projectDir && projectDir !== panelProject) || panelTheme !== ideTheme()) { panelProject = projectDir || panelProject; panelTheme = ideTheme(); panel.webview.html = panelHtml(url); }
    if (reveal) panel.reveal(vscode.ViewColumn.Beside, true);
    return;
  }
  panel = vscode.window.createWebviewPanel('arcwright.console', 'Arcwright · Live',
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] });
  panelProject = projectDir;
  panelTheme = ideTheme();
  panel.webview.html = panelHtml(url);
  panel.onDidDispose(() => { panel = undefined; panelProject = undefined; });
}

// The console follows the editor's theme rather than the OS setting.
let panelTheme;
function ideTheme() {
  const k = vscode.window.activeColorTheme && vscode.window.activeColorTheme.kind;
  return k === 1 || k === 4 ? 'light' : 'dark'; // 1 Light, 4 HighContrastLight
}
// The console's key, written by the bridge to ~/.arcwright/console-token.
function consoleKey() {
  try {
    const t = fs.readFileSync(path.join(os.homedir(), '.arcwright', 'console-token'), 'utf8').trim();
    return /^[a-f0-9]{48}$/.test(t) ? t : '';
  } catch { return ''; }
}
function consoleUrl(projectDir) {
  const q = new URLSearchParams({ theme: ideTheme() });
  if (projectDir) q.set('project', projectDir);
  const key = consoleKey(); if (key) q.set('t', key);
  return `http://localhost:${port()}/?${q}`;
}

function panelHtml(url) {
  const origin = new URL(url).origin;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<!DOCTYPE html><html><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${origin} http://localhost:${port()} http://127.0.0.1:${port()}; style-src 'unsafe-inline';">
<style>html,body{margin:0;padding:0;height:100%;overflow:hidden;background:${ideTheme() === 'light' ? '#f5f6f8' : '#1a1c20'}}iframe{border:0;width:100%;height:100vh;display:block}</style>
</head><body><iframe src="${esc(url)}" title="Arcwright Live Console"></iframe></body></html>`;
}

// ---------- follow edits ----------

async function showEdit(tracker, file, before) {
  const after = readTextSafe(file);
  if (after === null) return;
  let doc;
  try { doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file)); } catch { return; }
  const column = panel && panel.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One;
  const editor = await vscode.window.showTextDocument(doc, { viewColumn: column, preserveFocus: true, preview: false });

  // Changed region: trim the common head and tail of the old and new text.
  const a = before === null ? [] : before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const first = Math.min(head, Math.max(doc.lineCount - 1, 0));
  const last = Math.max(first, Math.min(b.length - tail - 1, doc.lineCount - 1));
  if (before !== null && head === a.length && head === b.length) return; // nothing changed

  const range = new vscode.Range(first, 0, last, Number.MAX_SAFE_INTEGER);
  editor.setDecorations(highlight, [{ range, hoverMessage: `Changed by an agent (${tracker.label})` }]);
  editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  clearTimeout(tracker.hlTimer);
  tracker.hlTimer = setTimeout(() => editor.setDecorations(highlight, []), HIGHLIGHT_MS);
}

// ---------- per-folder tracker ----------

class Tracker {
  constructor(folder) {
    this.root = folder.uri.fsPath;
    this.label = folder.name;
    this.file = path.join(this.root, '.bridge', 'timeline.ndjson');
    this.offset = -1;
    this.carry = '';
    this.before = new Map();
    this.titles = new Map();
    this.agents = new Map();
    this.timer = setInterval(() => this.poll(), POLL_MS);
    this.restore();
    this.poll();
  }

  dispose() { clearInterval(this.timer); clearTimeout(this.hlTimer); }

  // On start, pick up a run that is already going (without replaying old events).
  restore() {
    const dir = path.join(this.root, '.bridge', 'tasks');
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => /^\d{3,}-.*\.json$/.test(f)); } catch { return; }
    for (const f of files) {
      try {
        const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        this.titles.set(m.id, m.title);
        if (m.status === 'running') setBusy(`${m.agent || 'An agent'} is working · ${m.title}`);
      } catch { /* skip */ }
    }
    if (!files.length) return;
    if (status.text.indexOf('sync~spin') < 0) setIdle();
  }

  poll() {
    let st;
    try { st = fs.statSync(this.file); } catch { return; }
    if (this.offset < 0) { this.offset = st.size; return; } // start at the end; restore() set the status
    if (st.size < this.offset) { this.offset = 0; this.carry = ''; }
    if (st.size === this.offset) return;
    const fd = fs.openSync(this.file, 'r');
    try {
      const buf = Buffer.alloc(st.size - this.offset);
      fs.readSync(fd, buf, 0, buf.length, this.offset);
      this.offset = st.size;
      const lines = (this.carry + buf.toString('utf8')).split('\n');
      this.carry = lines.pop();
      for (const l of lines) {
        if (!l.trim()) continue;
        let ev; try { ev = JSON.parse(l); } catch { continue; }
        if (!trustedEvent(ev)) continue;
        try { this.handle(ev); } catch (e) { output.appendLine(`! ${e.message}`); }
      }
    } finally { fs.closeSync(fd); }
  }

  log(who, text) {
    const t = new Date().toLocaleTimeString();
    output.appendLine(`[${t}] ${who.padEnd(11)} ${text}`);
  }

  handle(ev) {
    const task = ev.task || '';
    const title = this.titles.get(task) || task;
    if (ev.actor === 'claude') {
      if (ev.kind === 'spec') {
        this.titles.set(task, ev.title || task);
        if (ev.agent) this.agents.set(task, ev.agent);
        this.log('Claude', `sent task ${task}: ${ev.title}`);
        if (cfg().get('autoOpenConsole')) openConsole(this.root, { reveal: true });
        notify('info', `Claude assigned ${ev.agent ? `the ${ev.agent}` : 'an agent'}: ${ev.title}`, 'Watch live').then((a) => a && openConsole(this.root));
      } else if (ev.kind === 'followup') {
        this.log('Claude', `asked for fixes on ${task}`);
        notify('info', `Claude asked ${this.agents.has(task) ? `the ${this.agents.get(task)}` : 'the agent'} for fixes on "${title}".`, 'Watch live').then((a) => a && openConsole(this.root));
      } else if (ev.kind === 'review') {
        const ok = ev.verdict === 'approved';
        this.log('Claude', `${ok ? 'approved' : 'requested changes on'} ${task}${ev.text ? `: ${ev.text}` : ''}`);
        notify('info', ok ? `✓ Claude approved "${title}".` : `Claude requested changes on "${title}".`);
        if (ok) setIdle(`Approved · ${title}`);
      }
      return;
    }
    if (ev.actor === 'user' && ev.kind === 'config') { this.log('You', `changed the agent settings: ${JSON.stringify(ev.config)}`); return; }
    // The task's checks, run by Arcwright when the agent finished.
    if (ev.actor === 'arcwright') {
      if (ev.kind === 'check' && ev.state === 'ACTIVE') setBusy(`Checking · ${ev.name}`, `Running ${ev.command}`);
      else if (ev.kind === 'check') {
        const ok = ev.state === 'PASSED';
        this.log('Arcwright', `check ${ev.name} ${ok ? 'passed' : 'failed'} on ${title}${ev.duration ? ` (${ev.duration}s)` : ''}`);
        if (!ok) setIdle(`Check failed · ${title}`);
      } else if (ev.kind === 'autofix') {
        this.log('Arcwright', `sent the failed checks on ${title} back to the agent`);
      }
      return;
    }
    if (ev.kind === 'cancel') { this.log(ev.actor === 'user' ? 'You' : 'Claude', `stopped ${task}`); return; }
    if (ev.actor !== 'antigravity') return;

    // The agent's role name (given by Claude) when there is one.
    if (ev.agent) this.agents.set(task, ev.agent);
    const who = this.agents.get(task) || 'Agent';
    switch (ev.kind) {
      case 'run_start':
        this.log(who, ev.takeover_from
          ? `took over ${title} from ${ev.takeover_from} (model ${ev.model || 'default'})`
          : `started ${ev.run > 1 ? `fix ${ev.run - 1}` : 'working'} on ${title} (model ${ev.model || 'default'})`);
        if (ev.takeover_from) notify('info', `${who} took over "${title}" on ${ev.model}, after ${ev.takeover_from} stopped.`);
        setBusy(`${who} is working · ${title}`);
        if (cfg().get('autoOpenConsole')) openConsole(this.root, { reveal: false });
        break;
      case 'wait':
        setBusy(`${who}: waiting for ${ev.server} · ${title}`, `Another agent is using ${ev.server}; this one starts when it is free.`);
        this.log(who, `waits for ${ev.server} (another agent is using it)`);
        break;
      case 'thinking':
        setBusy(`${who}: thinking… · ${title}`);
        break;
      case 'tool': {
        const target = targetOf(ev.params);
        const shown = relTo(this.root, target);
        const verb = verbFor(ev.tool);
        if (ev.state === 'ERROR') { this.before.delete(target); break; } // a failed step is over, not running
        if (ev.state === 'ACTIVE') {
          setBusy(`${who}: ${verb} ${path.basename(shown) || ''}`.trim(), `${verb} ${shown}`);
          if (EDIT_TOOLS.test(ev.tool) && insideProject(this.root, target)) this.before.set(target, readTextSafe(target));
        } else {
          this.log(who, `${verb} ${shown}${ev.duration ? ` (${ev.duration.toFixed(1)}s)` : ''}`);
          if (EDIT_TOOLS.test(ev.tool) && insideProject(this.root, target) && cfg().get('followEdits')) {
            const before = this.before.has(target) ? this.before.get(target) : null;
            this.before.delete(target);
            setTimeout(() => showEdit(this, target, before), 150);
          }
        }
        break;
      }
      case 'text':
        this.reply = (this.reply || '') + ev.text;
        break;
      case 'result':
        if (this.reply) { this.log(who, `says: ${this.reply.trim().replace(/\s+/g, ' ').slice(0, 400)}`); this.reply = ''; }
        if (ev.denied && ev.denied.length) {
          notify('warn', `${who} was blocked from running a terminal command. You can allow commands in the Live Console.`, 'Open console')
            .then((a) => a && openConsole(this.root));
        }
        break;
      case 'run_end': {
        const ch = ev.changes || {};
        const files = [...(ch.added || []), ...(ch.modified || []), ...(ch.deleted || [])].filter((f) => !f.startsWith('.bridge/'));
        this.log(who, `${ev.status === 'done' ? 'finished' : ev.status} ${task} in ${ev.duration}s · ${files.length} file(s) changed`);
        if (ev.limit && typeof ev.limit.model === 'string') {
          setIdle(`Usage limit reached · ${title}`);
          notify('warn', `${ev.limit.model} reached its usage limit on "${title}". Claude hands the task to another model.`, 'Open console')
            .then((a) => a && openConsole(this.root));
        } else if (ev.status === 'done') {
          setIdle(`Waiting for Claude's review · ${title}`);
          notify('info', `${who} finished "${title}" (${files.length} file${files.length === 1 ? '' : 's'} changed). Claude is reviewing it.`, 'Open console')
            .then((a) => a && openConsole(this.root));
        } else {
          setIdle(`${ev.status} · ${title}`);
          notify('warn', `${who}: run ${ev.status} on "${title}".${ev.error ? ` ${ev.error}` : ''}`, 'Open console')
            .then((a) => a && openConsole(this.root));
        }
        break;
      }
      default:
        break;
    }
  }
}

function syncFolders() {
  const folders = vscode.workspace.workspaceFolders || [];
  const want = new Set(folders.map((f) => f.uri.fsPath));
  for (const [k, t] of trackers) if (!want.has(k)) { t.dispose(); trackers.delete(k); }
  for (const f of folders) if (f.uri.scheme === 'file' && !trackers.has(f.uri.fsPath)) trackers.set(f.uri.fsPath, new Tracker(f));
}

function currentProject() {
  const active = vscode.window.activeTextEditor && vscode.workspace.getWorkspaceFolder(vscode.window.activeTextEditor.document.uri);
  if (active) return active.uri.fsPath;
  const withBridge = (vscode.workspace.workspaceFolders || []).find((f) => fs.existsSync(path.join(f.uri.fsPath, '.bridge')));
  return withBridge ? withBridge.uri.fsPath : (vscode.workspace.workspaceFolders || [])[0]?.uri.fsPath;
}

// ---------- updates from the Claude Code plugin ----------
// This extension is installed from a VSIX, so the editor never updates it on its own.
// The Claude Code plugin carries the extension's latest source (and updates itself when
// the user turned auto-update on): when it holds a newer version than this one, offer to
// install it. The VSIX is built on this machine from the plugin's files; nothing is
// downloaded.

const PLUGIN_CACHE = path.join(os.homedir(), '.claude', 'plugins', 'cache', 'arcwright', 'arcwright');
const VER = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/;
function cmpVer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}
// The newest plugin version that carries this extension and the VSIX builder.
function pluginExtension() {
  let vers = [];
  try { vers = fs.readdirSync(PLUGIN_CACHE).filter((v) => VER.test(v)).sort(cmpVer).reverse(); } catch { return null; }
  for (const v of vers) {
    const dir = path.join(PLUGIN_CACHE, v);
    const builder = path.join(dir, 'scripts', 'vsix.js');
    if (!fs.existsSync(builder)) continue;
    let pkg = null;
    try { pkg = JSON.parse(readTextSafe(path.join(dir, 'extension', 'package.json')) || 'null'); } catch { /* skip */ }
    if (pkg && pkg.name === 'arcwright' && pkg.publisher === 'saifi-dev-ux' && VER.test(String(pkg.version))) return { dir, version: pkg.version, builder };
  }
  return null;
}

async function checkExtensionUpdate(context, manual = false) {
  const mine = String(context.extension.packageJSON.version);
  const found = pluginExtension();
  if (!found || cmpVer(found.version, mine) <= 0) {
    if (manual) vscode.window.showInformationMessage(`Arcwright: the extension is up to date (${mine}).`);
    return;
  }
  const later = 'arcwright.update.later';
  if (!manual && context.globalState.get(later) === found.version) return;
  const pick = await vscode.window.showInformationMessage(
    `Arcwright ${found.version} is ready for the editor (you have ${mine}). It came with the Claude Code plugin.`, 'Update', 'Later');
  if (pick === 'Later') { await context.globalState.update(later, found.version); return; }
  if (pick !== 'Update') return;
  try {
    const { buildVsix } = require(found.builder);
    const built = buildVsix(path.join(found.dir, 'extension'));
    const file = path.join(os.tmpdir(), built.name);
    fs.writeFileSync(file, built.data);
    await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(file));
    if (output) output.appendLine(`Installed the Arcwright extension ${found.version} from the Claude Code plugin.`);
    const again = await vscode.window.showInformationMessage(`Arcwright ${found.version} is installed. Reload the window to use it.`, 'Reload');
    if (again === 'Reload') vscode.commands.executeCommand('workbench.action.reloadWindow');
  } catch (e) {
    vscode.window.showWarningMessage(`Arcwright: could not update the extension (${String(e.message).slice(0, 200)}). Run "node scripts/package-extension.js --install" in ${found.dir} instead.`);
  }
}

// ---------- activation ----------

function activate(context) {
  output = vscode.window.createOutputChannel('Arcwright');
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.command = 'arcwright.openConsole';
  highlight = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: 'rgba(90, 168, 255, 0.16)',
    overviewRulerColor: 'rgba(90, 168, 255, 0.9)',
    overviewRulerLane: vscode.OverviewRulerLane.Left,
    borderWidth: '0 0 0 3px', borderStyle: 'solid', borderColor: 'rgba(90, 168, 255, 0.9)',
  });
  setIdle();

  context.subscriptions.push(
    output, status, highlight,
    vscode.commands.registerCommand('arcwright.openConsole', () => openConsole(currentProject())),
    vscode.commands.registerCommand('arcwright.showLog', () => output.show(true)),
    vscode.commands.registerCommand('arcwright.updateExtension', () => checkExtensionUpdate(context, true)),
    vscode.commands.registerCommand('arcwright.toggleFollow', async () => {
      const next = !cfg().get('followEdits');
      await cfg().update('followEdits', next, vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage(`Arcwright: follow edits ${next ? 'on' : 'off'}.`);
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(syncFolders),
    vscode.window.onDidChangeActiveColorTheme(() => { if (panel) openConsole(panelProject, { reveal: false }); }),
    { dispose: () => { for (const t of trackers.values()) t.dispose(); trackers.clear(); } },
  );
  syncFolders();
  output.appendLine('Arcwright is watching this workspace. Activity from Claude and the agents appears here live.');

  // A newer extension in the plugin: checked shortly after start, then every few hours
  // (Claude Code may update the plugin while the editor stays open).
  const first = setTimeout(() => checkExtensionUpdate(context).catch(() => {}), 8000);
  const every = setInterval(() => checkExtensionUpdate(context).catch(() => {}), 6 * 60 * 60 * 1000);
  context.subscriptions.push({ dispose: () => { clearTimeout(first); clearInterval(every); } });
}

function deactivate() {}

module.exports = { activate, deactivate, _test: { checkExtensionUpdate, pluginExtension } };
