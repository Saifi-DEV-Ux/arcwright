# Security

Arcwright lets AI agents change code on your machine, so it is built to keep them inside the project you give them and to keep the people and programs around them from abusing it. This page says what it protects, how, and what it does not.

## Reporting a vulnerability

Please open a [private security advisory](https://github.com/Saifi-DEV-Ux/arcwright/security/advisories/new) on GitHub rather than a public issue. Include the version, your OS, and the steps to reproduce.

## What is protected, and how

### Local agents stay in the project

Local models (Ollama, LM Studio and other servers) act only through Arcwright's own tools, and Arcwright checks every path itself, whatever the model asks:

- Every check runs on the **canonical path**: links, junctions and Windows short names (`GIT~1`) are resolved, names compare without regard to case where the file system ignores it, and Windows alternate data streams (`a.txt:x`), device names (`NUL`) and names Windows would change (trailing dots or spaces) are refused.
- **Never readable or writable:** `.git`, `node_modules`, credential folders (`.ssh`, `.aws`, `.gnupg`, `.kube`, `.docker`, `.azure`...) and secret files (`.env*`, private keys and certificates, `.npmrc`, `.pypirc`, `.netrc`, `.git-credentials`, `credentials.json`, password databases...).
- **Never writable:** files that instruct agents or run code on their own (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.claude/`, `.mcp.json`, `.cursor/`, `.vscode/settings|tasks|launch.json`, `.husky/`, `.envrc`, `.devcontainer/`, pre-commit config).
- **Writes never follow a link**, so a link shipped in a repository cannot send a write outside the project. Search does not follow links either.
- In `.bridge/`, an agent reads only its own task files and writes only its own report.
- No terminal unless you allow commands in the console; plan mode is read-only; one write is limited to 1 MB.
- A home folder or a drive root is refused as a project.

### Your settings are yours

- The console's settings (model, allowed models, mode, terminal commands, time limit) are stored in your own folder (`~/.arcwright/projects/`), never in the project. A repository that ships a `.bridge/config.json`, or an agent that writes one, changes nothing.
- Turning terminal commands on asks for confirmation in the console.
- Commands a local agent runs get an environment without the bridge's secrets (variables that look like tokens, keys or passwords, and the usual cloud and API credentials), and are stopped with every process they started.

### The Live Console

- Listens on `127.0.0.1` only, and refuses other host names (DNS rebinding) and requests from other sites.
- **Every API call needs the console's key.** A new key is made each time the console starts, kept in `~/.arcwright/console-token` (readable by you), and passed in the links Claude and the IDE extension open. The page keeps it for its tab only and removes it from the address bar. Other programs or users on the machine get nothing without it.
- Before giving out a link, Arcwright checks that the console answering on the port holds the current key (a challenge on `/api/ping`), so a program squatting the port cannot collect it.
- Files are shown under the same rules as the agents' sandbox. Only projects Arcwright has worked in can be opened.
- Content Security Policy with hashes of the page's own scripts (no injected script runs), no framing except by the IDE, no forms or base URL changes. Rendered Markdown is escaped before formatting.

### What Claude reads from agents

- Agent-written text (summaries, reports) reaches Claude inside a block marked with a random id and followed by a warning that it is data, not instructions. File names and titles are reduced to one clean line, and reports are capped.
- Results list files that run code or instruct agents (`package.json`, workflows, `*.config.js`, `.git/` hooks...) so Claude reads them before running anything. Git hooks and config are watched even though `.git` is not part of the work tree.
- Claude's and your events in the live timeline (assignments, reviews, settings, stops) are signed with a key in your folder; unsigned or altered ones are not shown by the console or the extension.

### The IDE extension

- Its console path and port can only be set in your own settings, never by a workspace, and only a local `console.js` next to Arcwright's `index.js` is ever started.
- Notifications are plain text (no links), the panel loads no local resources, and only signed Claude and user events are announced.

### Network

- Arcwright sends nothing about you or your projects over the network. The one request of its own is the console's update check: at most once a day, a plain GET of the public `.claude-plugin/plugin.json` on GitHub, to compare version numbers (`AGB_NO_UPDATE_CHECK=1` turns it off). Local model servers are reached on `127.0.0.1` (or the addresses you set), without following redirects. `AGB_OPENAI_API_KEY` is sent only to `AGB_OPENAI_BASE_URL`.

## Limits

- **Antigravity agents** run inside Antigravity with their own tools and permissions; Arcwright cannot sandbox them. With `skip_permissions` (or commands allowed in the console) they can run any command. Arcwright tells them to stay out of `.bridge/`, flags sensitive files they change, and signs Claude's events so they cannot be forged.
- **Code an agent writes is untrusted until reviewed.** With terminal commands allowed, a local agent can run anything the shell can. Running a project's tests or build runs code the agent may have written.
- **Automatic checks** run code the agent wrote, so they are off until you turn them on in the console (it asks you to confirm). They are not run when the agent changed files that run code (`package.json`, workflows, config files, hooks), the commands are signed when Claude sets them so a changed command is never run, they get the same environment without secrets, and their output reaches Claude fenced as untrusted data. Check results in the timeline are signed.
- **Checkpoints** are private git commits under `refs/arcwright/`, made with a separate index file, so your index, branch and working tree are untouched; untracked files over 5 MB are left out. Rollback writes only files the task changed, inside the project, never in `.git` or `.bridge`, never through a link, and leaves files edited since the task alone unless you force it.
- **Own copies (worktrees)** live under `.bridge/worktrees/` on branches `arcwright/<task>`. Merging an approved task writes only files inside the project, never in `.git` or `.bridge`, never through a link, and writes nothing for a file changed on both sides unless Claude chooses to. Removing a copy unlinks its `node_modules` link first, so it never reaches your real folder.
- **Team and role skills** (`.bridge/team/`) instruct every agent given a role, so an agent that changed them could steer the agents after it. Only Claude saves them, through `arcwright_team`, after you approved the team. The team file is signed with the key in `~/.arcwright/` and records a hash of each skill file; a team or skill changed outside Arcwright, missing, or reached through a link is refused for new tasks until Claude checks it and saves it again. Local agents cannot write there. Skills Claude takes from published sources are read in full and rewritten as text; their scripts and install steps are never used. Lessons Claude adds from its reviews re-sign the team, and every skill change (with the text it replaced) is a signed event in the timeline: the console's Team tab shows the history and can undo a change, only when the file was not changed again since. You can turn lessons off in the console's settings.
- **The run log** (`~/.arcwright/runs.ndjson`) holds numbers only: models, durations, tokens, counts and verdicts, with projects and tasks hashed. No code, paths, titles or specs.
- **Prompt injection** cannot be ruled out: a file or a web page can try to steer an agent. Arcwright limits what an agent can reach and frames its output for Claude; Claude's review is the last line.
- **Same-user programs** can read your files, including the console key; the key protects against other users and other programs that do not run as you.
- Ports 8000, 8080 and 5000 are probed for local model servers; if they forward to another machine (a tunnel), code sent to a model there leaves your computer.
- **The benchmark** (`bench/`) runs code models wrote, with your privileges. Run it on trusted models, or in a container or VM.
- On Windows, files are protected by your user profile's permissions (file modes are not used).
