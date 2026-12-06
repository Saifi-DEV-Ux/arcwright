'use strict';
// Update notice. Claude Code does not update plugins from third-party marketplaces on
// its own unless the user turns auto-update on, so users may never hear of a new
// version. Once a day the console reads the version of the plugin on GitHub (a plain
// GET of a public file: nothing about the user or their projects is sent) and, when it
// is newer, the console and Claude say so.
//
// Off with AGB_NO_UPDATE_CHECK=1, and with Claude Code's own switches for
// non-essential traffic (CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, DISABLE_UPDATES).

const fs = require('fs');
const path = require('path');

const SOURCE = 'https://raw.githubusercontent.com/Saifi-DEV-Ux/arcwright/main/.claude-plugin/plugin.json';
const RELEASES = 'https://github.com/Saifi-DEV-Ux/arcwright/releases';
const DAY = 24 * 60 * 60 * 1000;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/;

function disabled(env = process.env) {
  return ['AGB_NO_UPDATE_CHECK', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', 'DISABLE_UPDATES']
    .some((k) => env[k] && env[k] !== '0' && env[k].toLowerCase() !== 'false');
}

// True when version a is newer than version b.
function newer(a, b) {
  if (!VERSION.test(String(a)) || !VERSION.test(String(b))) return false;
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

function cacheFile(dir) { return path.join(dir, 'update-check.json'); }
function readCache(dir) {
  try {
    const c = JSON.parse(fs.readFileSync(cacheFile(dir), 'utf8'));
    return c && Date.parse(c.checked_at) ? { latest: VERSION.test(String(c.latest)) ? c.latest : null, checked_at: c.checked_at } : null;
  } catch { return null; }
}

// What the console and Claude show: { current, latest, update_available, url }.
function status(dir, current) {
  const c = disabled() ? null : readCache(dir);
  const latest = c && c.latest;
  return { current, latest: latest || null, update_available: Boolean(latest && newer(latest, current)), url: RELEASES };
}

// Ask GitHub at most once a day (a failed try also waits a day), then report.
async function check(dir, current, { force = false, url = process.env.AGB_UPDATE_URL || SOURCE } = {}) {
  if (disabled()) return status(dir, current);
  const c = readCache(dir);
  if (!force && c && Date.now() - Date.parse(c.checked_at) < DAY) return status(dir, current);
  let latest = c ? c.latest : null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { redirect: 'error', signal: controller.signal, headers: { accept: 'application/json' } });
    if (res.ok) {
      const text = await res.text();
      const v = text.length < 20000 ? JSON.parse(text).version : null;
      if (VERSION.test(String(v))) latest = v;
    }
  } catch { /* offline or blocked: try again tomorrow */ } finally { clearTimeout(timer); }
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(cacheFile(dir), JSON.stringify({ latest, checked_at: new Date().toISOString() }));
  } catch { /* the notice is a convenience */ }
  return status(dir, current);
}

// One line for Claude to pass on to the user, or '' when up to date.
function noticeForClaude(dir, current) {
  const s = status(dir, current);
  if (!s.update_available) return '';
  return `Note for the user: Arcwright ${s.latest} is available (installed: ${current}). Tell the user once, in one line: in Claude Code, /plugin, then Marketplaces, then arcwright, to update it, and turn on auto-update there so later versions install on their own. If they use the Arcwright extension in Antigravity IDE, it must be updated too: after the plugin update, offer to run "node <newest plugin folder>/scripts/package-extension.js --install" (the plugin folder is under ~/.claude/plugins/cache/arcwright/arcwright/), then they reload the editor window. What's new: ${RELEASES}`;
}

module.exports = { check, status, newer, disabled, noticeForClaude, RELEASES, SOURCE };
