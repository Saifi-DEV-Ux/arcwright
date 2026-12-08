'use strict';
// Teams: the roles Claude staffs a project with, and the skills each role always gets.
//
// .bridge/team/team.json lists the roles (name, default model, files it owns, skill
// files, sub-agent profiles); .bridge/team/skills/ holds the skill files. Only Claude
// writes them, through arcwright_team, after the user approved the team. Agents work in
// the same folder and could change these files to steer every later agent, so the team
// file is signed with the user's timeline key and records a hash of every skill file:
// a team changed outside Arcwright is refused until Claude checks it and saves it again.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROLE_ID = /^[a-z][a-z0-9-]{0,29}$/;
// A skill file: a plain name in skills/, or in skills/shared/. No other folders, no "..".
const SKILL_PATH = /^(shared\/)?[a-z0-9][a-z0-9_-]{0,60}\.md$/;
const MODEL_ID = /^[\w.:/@-]{1,120}$/;
const MAX_ROLES = 6;
const MAX_SUBAGENTS = 6;
const MAX_SKILLS_PER_ROLE = 8;
const MAX_SKILL_CHARS = 12000; // one file, about 300 lines
const MAX_ROLE_CHARS = 40000; // everything one role reads, refused above this
const WARN_ROLE_CHARS = 16000; // about 400 lines: every task for the role pays for it

const dirOf = (projectDir) => path.join(projectDir, '.bridge', 'team');
const teamFile = (projectDir) => path.join(dirOf(projectDir), 'team.json');
const skillsDir = (projectDir) => path.join(dirOf(projectDir), 'skills');
const skillFile = (projectDir, rel) => path.join(skillsDir(projectDir), ...rel.split('/'));
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const sign = (key, body) => crypto.createHmac('sha256', key).update(`team\n${JSON.stringify(body)}`).digest('hex');
const isLink = (p) => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };

const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

function cleanSkillList(list, where) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) throw new Error(`${where}: skills must be a list of skill file names, e.g. ["frontend.md", "shared/testing.md"].`);
  if (list.length > MAX_SKILLS_PER_ROLE) throw new Error(`${where}: at most ${MAX_SKILLS_PER_ROLE} skill files.`);
  const out = [];
  for (const s of list) {
    if (typeof s !== 'string' || !SKILL_PATH.test(s)) throw new Error(`${where}: "${String(s).slice(0, 60)}" is not a skill file name. Use lowercase names ending in .md, in skills/ or skills/shared/ (e.g. "frontend.md", "shared/testing.md").`);
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

// The roles as Claude sent them, checked and reduced to the known fields.
function cleanRoles(input) {
  if (!Array.isArray(input) || !input.length) throw new Error('roles must be a non-empty list of roles.');
  if (input.length > MAX_ROLES) throw new Error(`A team has at most ${MAX_ROLES} roles: more roles cost more prompts, more conflicts and more reviews. Merge roles, or give small tasks to a general "Engineer" role.`);
  const seen = new Set();
  return input.map((r, i) => {
    if (!r || typeof r !== 'object') throw new Error(`Role ${i + 1} is not an object.`);
    const id = String(r.id || '');
    if (!ROLE_ID.test(id)) throw new Error(`Role ${i + 1}: id "${id.slice(0, 40)}" must be lowercase letters, digits and dashes, starting with a letter (e.g. "frontend").`);
    if (seen.has(id)) throw new Error(`Two roles have the id "${id}".`);
    seen.add(id);
    const name = text(r.name, 40);
    if (!name) throw new Error(`Role ${id}: a name is required (e.g. "Front-end engineer").`);
    const role = { id, name };
    if (r.model !== undefined && r.model !== null && r.model !== '') {
      if (typeof r.model !== 'string' || !MODEL_ID.test(r.model) || r.model.startsWith('-')) throw new Error(`Role ${id}: invalid model id.`);
      role.model = r.model;
    }
    if (r.owns !== undefined) {
      if (!Array.isArray(r.owns) || r.owns.length > 20 || r.owns.some((g) => typeof g !== 'string' || !g.trim() || g.length > 200)) throw new Error(`Role ${id}: owns must be a list of up to 20 file globs (e.g. ["src/ui/**"]).`);
      role.owns = r.owns.map((g) => g.trim().replace(/\\/g, '/'));
    }
    role.skills = cleanSkillList(r.skills, `Role ${id}`);
    if (r.subagents !== undefined) {
      if (!Array.isArray(r.subagents) || r.subagents.length > MAX_SUBAGENTS) throw new Error(`Role ${id}: subagents must be a list of up to ${MAX_SUBAGENTS} profiles.`);
      const names = new Set();
      role.subagents = r.subagents.map((s, j) => {
        const sname = text(s && s.name, 40);
        if (!sname) throw new Error(`Role ${id}: sub-agent profile ${j + 1} needs a name.`);
        if (names.has(sname.toLowerCase())) throw new Error(`Role ${id}: two sub-agent profiles are named "${sname}".`);
        names.add(sname.toLowerCase());
        const sk = cleanSkillList(s.skills, `Role ${id}, sub-agent ${sname}`);
        if (!sk.length) throw new Error(`Role ${id}, sub-agent ${sname}: give it at least one skill file.`);
        return { name: sname, skills: sk };
      });
    }
    return role;
  });
}

const referenced = (roles) => [...new Set(roles.flatMap((r) => [...r.skills, ...(r.subagents || []).flatMap((s) => s.skills)]))].sort();

// Folders and files the team lives in must be real folders and files: writing or reading
// through a link could reach outside the project.
function checkNoLinks(projectDir, rel) {
  const chain = [path.join(projectDir, '.bridge'), dirOf(projectDir), skillsDir(projectDir)];
  if (rel && rel.startsWith('shared/')) chain.push(path.join(skillsDir(projectDir), 'shared'));
  if (rel) chain.push(skillFile(projectDir, rel));
  for (const p of chain) if (isLink(p)) throw new Error(`${path.relative(projectDir, p)} is a link; team files are never read or written through links.`);
}

// Saves the team the user approved. skills: { "frontend.md": "markdown", ... } writes
// those files; every skill a role names must be given now or be on disk already.
// Returns { roles, files, warnings, changes } (changes: skill files rewritten, with their
// text before, for the timeline).
function save(projectDir, key, { roles, skills, approved_by_user: approved } = {}, writeJson) {
  if (approved !== true) throw new Error('Show the team (roles, models, files each one owns, skills and where outside skills come from) to the user first, and save it only once they approve: pass approved_by_user: true.');
  const clean = cleanRoles(roles);
  const given = skills === undefined || skills === null ? {} : skills;
  if (typeof given !== 'object' || Array.isArray(given)) throw new Error('skills must be an object: { "frontend.md": "markdown text", ... }.');
  const toWrite = [];
  for (const [rel, body] of Object.entries(given)) {
    if (!SKILL_PATH.test(rel)) throw new Error(`"${rel.slice(0, 60)}" is not a skill file name (lowercase, ending in .md, in skills/ or skills/shared/).`);
    if (typeof body !== 'string' || !body.trim()) throw new Error(`Skill ${rel} is empty.`);
    if (body.length > MAX_SKILL_CHARS) throw new Error(`Skill ${rel} has ${body.length} characters; keep one skill under ${MAX_SKILL_CHARS} (about 300 lines). Condense it: agents follow short instructions better, and every task for the role pays for it.`);
    toWrite.push([rel, body.endsWith('\n') ? body : `${body}\n`]);
  }
  const refs = referenced(clean);
  const missing = refs.filter((rel) => !toWrite.some(([w]) => w === rel) && !fs.existsSync(skillFile(projectDir, rel)));
  if (missing.length) throw new Error(`These skills are named by a role but not given in skills and not saved yet: ${missing.join(', ')}.`);
  for (const rel of refs) checkNoLinks(projectDir, rel);
  for (const [rel] of toWrite) checkNoLinks(projectDir, rel);
  fs.mkdirSync(skillsDir(projectDir), { recursive: true });
  const changes = [];
  for (const [rel, body] of toWrite) {
    const file = skillFile(projectDir, rel);
    let old = null;
    try { old = fs.readFileSync(file, 'utf8'); } catch { /* a new skill */ }
    if (old === body) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
    changes.push({ file: rel, before: old, after_hash: sha(Buffer.from(body)) });
  }
  const files = {};
  const size = {};
  for (const rel of refs) {
    const buf = fs.readFileSync(skillFile(projectDir, rel));
    files[rel] = sha(buf);
    size[rel] = buf.toString('utf8').length;
  }
  const warnings = [];
  for (const r of clean) {
    const all = [...new Set([...r.skills, ...(r.subagents || []).flatMap((s) => s.skills)])];
    const chars = all.reduce((n, rel) => n + size[rel], 0);
    if (chars > MAX_ROLE_CHARS) throw new Error(`Role ${r.id} would read ${chars} characters of skills; the limit is ${MAX_ROLE_CHARS}. Condense its skills.`);
    if (chars > WARN_ROLE_CHARS) warnings.push(`Role ${r.id} reads ${chars} characters of skills (about ${Math.round(chars / 40)} lines) on every task: consider condensing them.`);
  }
  const body = { version: 1, roles: clean, files };
  writeJson(teamFile(projectDir), { ...body, saved_at: new Date().toISOString(), sig: sign(key, body) });
  return { roles: clean, files, warnings, changes };
}

// The saved team, checked. null when the project has no team. Otherwise
// { roles, files, ok, problems }: ok is false when team.json or a skill file was changed
// outside Arcwright (or is missing, or became a link).
function load(projectDir, key) {
  const file = teamFile(projectDir);
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return null; }
  let t;
  try { t = JSON.parse(raw); } catch { return { roles: [], files: {}, ok: false, problems: ['team.json is not valid JSON'] }; }
  const roles = Array.isArray(t.roles) ? t.roles : [];
  const files = t.files && typeof t.files === 'object' && !Array.isArray(t.files) ? t.files : {};
  const problems = [];
  if (isLink(file) || isLink(dirOf(projectDir))) problems.push('team.json is reached through a link');
  if (t.sig !== sign(key, { version: t.version, roles: t.roles, files: t.files })) problems.push('team.json was changed outside Arcwright');
  for (const [rel, hash] of Object.entries(files)) {
    if (!SKILL_PATH.test(rel)) { problems.push(`${rel} is not a skill file name`); continue; }
    try { checkNoLinks(projectDir, rel); } catch (e) { problems.push(e.message); continue; }
    let buf;
    try { buf = fs.readFileSync(skillFile(projectDir, rel)); } catch { problems.push(`skills/${rel} is missing`); continue; }
    if (sha(buf) !== hash) problems.push(`skills/${rel} was changed outside Arcwright`);
  }
  return { roles, files, ok: problems.length === 0, problems, saved_at: typeof t.saved_at === 'string' ? t.saved_at : undefined };
}

function refusal(problems) {
  return `The project's team was changed outside Arcwright (${problems.join('; ')}), so its roles are not used until it is checked. Call arcwright_team to see the team, read the skill files, and save it again with arcwright_team (action "save") once you are sure every skill is yours or the user's. If an agent changed them, tell the user.`;
}

// The role a dispatch names, from a team that checks out. Throws with what to do.
function role(projectDir, key, id) {
  const t = load(projectDir, key);
  if (!t) throw new Error(`This project has no team yet, so there is no role "${String(id).slice(0, 40)}". Propose a team to the user and save it with arcwright_team, or dispatch with agent (a role name) instead of role.`);
  if (!t.ok) throw new Error(refusal(t.problems));
  const r = t.roles.find((x) => x.id === id);
  if (!r) throw new Error(`The team has no role "${String(id).slice(0, 40)}". Roles: ${t.roles.map((x) => x.id).join(', ')}.`);
  return { team: t, role: r };
}

// The role brief an agent reads at the start of a task: the role's skills, then its
// sub-agent profiles, each with its own skills. Written fresh for every run from files
// whose hashes match the signed team, so an edit made since the check is never passed on.
function brief(projectDir, key, id) {
  const { team: t, role: r } = role(projectDir, key, id);
  const read = (rel) => {
    const buf = fs.readFileSync(skillFile(projectDir, rel));
    if (sha(buf) !== t.files[rel]) throw new Error(refusal([`skills/${rel} was changed outside Arcwright`]));
    return buf.toString('utf8').trim();
  };
  const out = [
    `# Role: ${r.name}`,
    '',
    'The architect chose these skills for your role on this team, and the user approved them. Follow them in this task; the task spec wins where they disagree.',
  ];
  if (r.owns && r.owns.length) out.push('', `Files this role normally changes: ${r.owns.join(', ')}. Stay within the task's files.`);
  for (const rel of r.skills) out.push('', `## Skill: ${rel}`, '', read(rel));
  const subs = r.subagents || [];
  if (subs.length) {
    out.push('', '## Sub-agent profiles', '', 'When you hand part of the task to one of these sub-agents, give it that name and put its whole profile (everything between its "profile start" and "profile end" lines) in its SystemPrompt, then add its part of the task.');
    for (const s of subs) {
      out.push('', `----- profile start: ${s.name} -----`, `You are the ${s.name} working for the ${r.name}.`);
      for (const rel of s.skills) out.push('', read(rel));
      out.push(`----- profile end: ${s.name} -----`);
    }
  }
  return { text: `${out.join('\n')}\n`, role: r };
}

// ---------- lessons and history ----------
//
// After a review, Claude can add one lesson to a role's first skill file, so the next task
// for the role does not repeat a mistake. Every change to a skill file (a lesson, or a
// save that rewrote it) is returned to the caller, which logs it in the timeline with the
// text before it, so the user can see it and undo it from the console.

const MAX_LESSONS = 15;
const lessonCount = (body) => {
  const m = /^## Lessons[ \t]*$/m.exec(body);
  if (!m) return 0;
  const rest = body.slice(m.index + m[0].length);
  const end = rest.search(/^## /m);
  return (end < 0 ? rest : rest.slice(0, end)).split('\n').filter((l) => /^- /.test(l)).length;
};

// Rewrites team.json with new hashes for some skill files, signed again. Only called
// with a team that checked out, so nothing changed outside Arcwright is signed.
function resign(projectDir, key, t, hashes, writeJson) {
  const body = { version: 1, roles: t.roles, files: { ...t.files, ...hashes } };
  writeJson(teamFile(projectDir), { ...body, saved_at: t.saved_at || new Date().toISOString(), sig: sign(key, body) });
}

function addLesson(projectDir, key, roleId, lesson, taskId, writeJson) {
  const { team: t, role: r } = role(projectDir, key, roleId);
  if (!r.skills.length) throw new Error(`Role ${r.id} has no skill file to add a lesson to. Give it one with arcwright_team.`);
  const entryText = text(lesson, 300);
  if (!entryText) throw new Error('The lesson is empty.');
  const rel = r.skills[0];
  checkNoLinks(projectDir, rel);
  const file = skillFile(projectDir, rel);
  const before = fs.readFileSync(file, 'utf8');
  if (sha(Buffer.from(before)) !== t.files[rel]) throw new Error(refusal([`skills/${rel} was changed outside Arcwright`]));
  if (lessonCount(before) >= MAX_LESSONS) throw new Error(`Role ${r.id} already has ${MAX_LESSONS} lessons in ${rel}. Merge them into its conventions, shorter, and save the team again with arcwright_team before adding more.`);
  const entry = `- ${new Date().toISOString().slice(0, 10)}, task ${taskId}: ${entryText}`;
  const m = /^## Lessons[ \t]*$/m.exec(before);
  let after;
  if (!m) after = `${before.trimEnd()}\n\n## Lessons\n\n${entry}\n`;
  else {
    const start = m.index + m[0].length;
    const rest = before.slice(start);
    const end = rest.search(/^## /m);
    const section = end < 0 ? rest : rest.slice(0, end);
    const tail = end < 0 ? '' : rest.slice(end);
    after = `${before.slice(0, start)}${section.trimEnd()}\n${entry}\n${tail ? `\n${tail}` : ''}`;
  }
  if (after.length > MAX_SKILL_CHARS) throw new Error(`Adding the lesson would take ${rel} over ${MAX_SKILL_CHARS} characters. Condense the skill and save the team again first.`);
  fs.writeFileSync(file, after);
  resign(projectDir, key, t, { [rel]: sha(Buffer.from(after)) }, writeJson);
  return { role: r.id, file: rel, entry, before, after_hash: sha(Buffer.from(after)), lessons: lessonCount(after) };
}

// Puts a skill file back as it was before a logged change, if nothing changed it since.
function restore(projectDir, key, rel, before, afterHash, writeJson) {
  const t = load(projectDir, key);
  if (!t) throw new Error('This project has no team.');
  if (!t.ok) throw new Error(`The team was changed outside Arcwright (${t.problems.join('; ')}). Ask Claude to check it and save it again first.`);
  if (!SKILL_PATH.test(rel) || !t.files[rel]) throw new Error(`${rel} is not one of the team's skill files any more.`);
  if (typeof before !== 'string') throw new Error('This change created the file: there is no earlier version to put back.');
  if (t.files[rel] !== afterHash) throw new Error(`skills/${rel} was changed again since; undo the later changes first.`);
  checkNoLinks(projectDir, rel);
  const current = fs.readFileSync(skillFile(projectDir, rel), 'utf8');
  fs.writeFileSync(skillFile(projectDir, rel), before);
  resign(projectDir, key, t, { [rel]: sha(Buffer.from(before)) }, writeJson);
  return { file: rel, before: current, after_hash: sha(Buffer.from(before)) };
}

// What the console shows: the roles, each skill file's size and lesson count, and whether
// the team checks out. Skill text itself is read on demand (skillText).
function summary(projectDir, key) {
  const t = load(projectDir, key);
  if (!t) return null;
  const skills = {};
  for (const rel of Object.keys(t.files)) {
    if (!SKILL_PATH.test(rel)) continue;
    let body = '';
    try { if (!isLink(skillFile(projectDir, rel))) body = fs.readFileSync(skillFile(projectDir, rel), 'utf8'); } catch { /* missing: a problem already */ }
    skills[rel] = { chars: body.length, lessons: lessonCount(body), hash: t.files[rel] };
  }
  const roles = t.roles.filter((r) => r && typeof r === 'object' && ROLE_ID.test(String(r.id))).map((r) => ({
    id: r.id, name: text(r.name, 40), model: typeof r.model === 'string' ? r.model.slice(0, 120) : undefined,
    owns: Array.isArray(r.owns) ? r.owns.filter((g) => typeof g === 'string').map((g) => g.slice(0, 200)).slice(0, 20) : [],
    skills: Array.isArray(r.skills) ? r.skills.filter((s) => SKILL_PATH.test(s)) : [],
    subagents: Array.isArray(r.subagents) ? r.subagents.filter((s) => s && typeof s.name === 'string').map((s) => ({ name: text(s.name, 40), skills: Array.isArray(s.skills) ? s.skills.filter((x) => SKILL_PATH.test(x)) : [] })).slice(0, MAX_SUBAGENTS) : [],
  }));
  return { roles, skills, ok: t.ok, problems: t.problems, saved_at: t.saved_at };
}

function skillText(projectDir, rel) {
  if (typeof rel !== 'string' || !SKILL_PATH.test(rel)) throw new Error('Not a skill file name.');
  checkNoLinks(projectDir, rel);
  return fs.readFileSync(skillFile(projectDir, rel), 'utf8').slice(0, MAX_SKILL_CHARS * 2);
}

module.exports = { save, load, role, brief, addLesson, restore, summary, skillText, lessonCount, cleanRoles, teamFile, skillsDir, SKILL_PATH, ROLE_ID, MAX_ROLES, MAX_LESSONS };
