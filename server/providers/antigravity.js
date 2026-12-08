'use strict';
// Antigravity provider: drives the Antigravity CLI (agy) headlessly with
// `--output-format stream-json` and turns its stream into timeline events.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');

function findAgy() {
  if (process.env.AGY_PATH && fs.existsSync(process.env.AGY_PATH)) return process.env.AGY_PATH;
  const exe = process.platform === 'win32' ? 'agy.exe' : 'agy';
  const home = path.join(os.homedir(), '.gemini', 'bin', exe);
  if (fs.existsSync(home)) return home;
  // Search PATH ourselves: Windows "where" would look in the current folder first,
  // which a project could use to plant an agy.exe.
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir) || path.resolve(dir) === path.resolve(process.cwd())) continue;
    const p = path.join(dir, exe);
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Antigravity CLI (agy) not found. Install Antigravity, or set AGY_PATH to agy.exe.');
}

// AGY_PATH may point at a .js file (used by the test suite's fake agy).
function command(agy, args) {
  return agy.endsWith('.js') ? [process.execPath, [agy, ...args]] : [agy, args];
}

const MAX_PARAM_CHARS = 600;
function trimParams(params) {
  if (!params || typeof params !== 'object') return undefined;
  const out = {};
  for (const [k, v] of Object.entries(params)) {
    const s = typeof v === 'string' ? v : JSON.stringify(v);
    out[k] = s && s.length > MAX_PARAM_CHARS ? `${s.slice(0, MAX_PARAM_CHARS)}…` : v;
  }
  return out;
}

// Turn one `agy --output-format stream-json` line into a compact timeline event.
function streamToTimeline(e) {
  if (e.event === 'init') {
    return { kind: 'init', conversation_id: e.conversation_id, permission_mode: e.init?.permission_mode };
  }
  if (e.event === 'step_update') {
    const s = e.step_update || {};
    const base = { step: s.step_index, state: s.state, duration: s.duration_seconds, usage: s.usage };
    if (s.step_type === 'user_input') return null;
    if (s.step_type === 'agent_response') {
      return s.text_delta ? { kind: 'text', ...base, text: s.text_delta } : { kind: 'thinking', ...base };
    }
    // A hand-off to a sub-agent comes as its own step type; it is shown and counted like a tool.
    if (s.step_type === 'tool' || s.step_type === 'subagent') {
      // Which sub-agents it started (their profile name and the part they got), for the
      // console's org chart; their prompts are left out.
      const subs = s.step_type === 'subagent' && Array.isArray(s.subagent_info?.subagents)
        ? s.subagent_info.subagents.slice(0, 8).map((x) => ({ name: String(x?.type_name || '').slice(0, 60), role: String(x?.role || '').slice(0, 80) }))
        : undefined;
      return { kind: 'tool', ...base, tool: s.tool_name || s.tool_info?.name || (s.step_type === 'subagent' ? 'invoke_subagent' : undefined), params: trimParams(s.tool_info?.parameters), subagents: subs };
    }
    return { kind: 'step', ...base, step_type: s.step_type };
  }
  if (e.event === 'result') {
    const r = e.result || {};
    return {
      kind: 'result', status: r.status, response: r.response, usage: r.usage,
      duration: r.duration_seconds, denied: r.denied_actions, error: r.error,
    };
  }
  return { kind: 'raw', event: e.event };
}

// The path a write/edit tool step acted on, if any (agy's tools name it differently).
function writtenPath(tool, params) {
  if (!params || !/write|edit|replace|create|sed_file/.test(tool || '')) return null;
  const raw = params.Path || params.AbsolutePath || params.TargetFile || params.File || params.FilePath;
  return typeof raw === 'string' ? raw.replace(/…$/, '') : null;
}

// Why this provider cannot run here, or null when it can.
function unavailable() {
  try { findAgy(); return null; } catch (e) { return e.message; }
}
function available() { return !unavailable(); }

// `agy models` as plain text, for the arcwright_models tool.
function modelsText() {
  const [cmd, args] = command(findAgy(), ['models']);
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  return (r.stdout || r.stderr || '').trim();
}

// `agy models` parsed into [{ id, name }], for the console's model picker.
function listModels() {
  return new Promise((resolve) => {
    let agy; try { agy = findAgy(); } catch { resolve([]); return; }
    const [cmd, args] = command(agy, ['models']);
    const child = spawn(cmd, args, { windowsHide: true });
    let out = '';
    const timer = setTimeout(() => child.kill(), 60000);
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', () => {
      clearTimeout(timer);
      resolve(out.split(/\r?\n/).map((l) => l.split('\t')).filter((x) => x.length >= 2 && /^[\w.:-]+$/.test(x[0].trim()))
        .map(([id, name]) => ({ id: id.trim(), name: name.trim() })));
    });
    child.on('error', () => { clearTimeout(timer); resolve([]); });
  });
}

// Run one task turn. ctx: { projectDir, run, model, logRel, log(text), emit(event), setPid(pid), credit(path) }.
// Resolves to { ok, status, conversation_id, response, usage, denied_actions, error, exit_code, streamed, diagnostics }.
async function run(ctx) {
  const { projectDir, run: r, model } = ctx;
  const agy = findAgy();
  const args = ['-p', r.prompt, '--output-format', 'stream-json', '--print-timeout', `${r.timeout_minutes * 60}s`];
  if (model) args.push('--model', model);
  if (r.mode) args.push('--mode', r.mode);
  if (r.skip_permissions) args.push('--dangerously-skip-permissions');
  if (r.conversation_id) args.push('--conversation', r.conversation_id);
  ctx.log(`[${new Date().toISOString()}] ${agy} ${args.map((a) => JSON.stringify(a)).join(' ')}\n`);

  const [cmd, cmdArgs] = command(agy, args);
  const child = spawn(cmd, cmdArgs, { cwd: projectDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  ctx.setPid(child.pid);

  // Stream events line by line: each one goes to the live timeline as it arrives.
  let stdout = '';
  let pending = '';
  let parsed = null;
  let streamed = false;
  // What agy printed outside its event stream (stderr, plain lines): a usage-limit
  // message often only shows up there.
  let diag = '';
  const note = (text) => { diag = (diag + text).slice(-8000); };
  const onLine = (line) => {
    const t = line.trim();
    if (!t.startsWith('{')) { if (t) note(`${t}\n`); return; }
    let e; try { e = JSON.parse(t); } catch { note(`${t.slice(0, 500)}\n`); return; }
    if (e.event) {
      streamed = true;
      if (e.event === 'result') parsed = e.result;
      const ev = streamToTimeline(e);
      if (ev) {
        if (ev.kind === 'tool') {
          const written = writtenPath(ev.tool, e.step_update?.tool_info?.parameters);
          if (written) ctx.credit(written);
        }
        ctx.emit(ev);
      }
    } else if (e.status) {
      parsed = e; // plain `--output-format json` result (older agy builds, test stand-in)
    }
  };
  child.stdout.on('data', (d) => {
    stdout += d; pending += d;
    let i;
    while ((i = pending.indexOf('\n')) >= 0) { onLine(pending.slice(0, i)); pending = pending.slice(i + 1); }
  });
  child.stderr.on('data', (d) => {
    ctx.log(d);
    note(String(d));
    ctx.emit({ kind: 'stderr', text: String(d).slice(0, 2000) });
  });

  const code = await new Promise((resolve) => {
    child.on('error', (e) => { ctx.log(`spawn error: ${e.message}\n`); resolve(-1); });
    child.on('close', resolve);
  });
  if (pending) onLine(pending);
  ctx.log(`\n[exit ${code}]\nSTDOUT:\n${stdout}\n`);

  const ok = Boolean(parsed) && String(parsed.status).toUpperCase() === 'SUCCESS';
  return {
    ok,
    status: parsed?.status ?? null,
    conversation_id: parsed?.conversation_id ?? null,
    response: parsed?.response ?? (parsed ? null : stdout.slice(-4000)),
    usage: parsed?.usage ?? null,
    denied_actions: parsed?.denied_actions ?? undefined,
    error: ok ? undefined : (parsed?.error || `agy exited with code ${code}; see ${ctx.logRel}`),
    exit_code: code,
    streamed,
    diagnostics: diag,
  };
}

module.exports = {
  name: 'antigravity',
  label: 'Antigravity',
  available, unavailable, modelsText, listModels, run,
  findAgy, streamToTimeline,
};
